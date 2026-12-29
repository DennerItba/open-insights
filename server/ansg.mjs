import postgres from "postgres";
import { inspectFiscalCodes } from "../src/services/fiscal-reference.ts";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";

function sanitizeHost(host) {
  const clean = String(host || "").trim();
  if (!clean || clean.length > 253 || /[\s/\\@:?#]/.test(clean)) {
    throw new Error("Informe um IP ou hostname válido para o servidor PostgreSQL.");
  }
  return clean;
}

function sanitizePort(port) {
  const num = Number(port);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error("Informe uma porta válida entre 1 e 65535.");
  }
  return num;
}

function sanitizeDatabase(database) {
  const clean = String(database || "").trim();
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(clean)) {
    throw new Error("Nome de banco de dados inválido.");
  }
  return clean;
}

function createReadOnlyClient({ host, port, database, user, password, sslMode }) {
  const cleanHost = sanitizeHost(host);
  const cleanPort = sanitizePort(port);
  const cleanDb = sanitizeDatabase(database);
  const cleanUser = String(user || "").trim();
  if (!cleanUser || cleanUser.includes("\0")) {
    throw new Error("Informe o usuário PostgreSQL.");
  }
  if (typeof password !== "string" || password.includes("\0")) {
    throw new Error("Senha PostgreSQL inválida.");
  }
  const ssl = sslMode === "require" ? { rejectUnauthorized: true } : sslMode === "prefer" ? "prefer" : false;
  return postgres({
    host: cleanHost,
    port: cleanPort,
    database: cleanDb,
    username: cleanUser,
    password,
    ssl,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    idle_timeout: 10,
    connection: {
      statement_timeout: 12000,
      lock_timeout: 3000,
      application_name: "WDTECH_FISCAL_MANAGER_RO",
    },
  });
}

async function withReadOnlyTx(connParams, fn) {
  const sql = createReadOnlyClient(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      return await fn(tx);
    });
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "28P01" || code === "28000") {
      throw new Error("Falha de autenticação no PostgreSQL. Confira usuário e senha.");
    }
    if (code === "3D000") {
      throw new Error(`Banco de dados "${connParams.database}" não encontrado no servidor PostgreSQL.`);
    }
    if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ENOTFOUND" || code === "EHOSTUNREACH") {
      throw new Error(`Não foi possível alcançar o servidor PostgreSQL em ${connParams.host}:${connParams.port}.`);
    }
    if (code === "42501") {
      throw new Error("Usuário PostgreSQL sem permissão de leitura nas tabelas do ANSG.");
    }
    if (code === "42P01") {
      throw new Error("Tabela esperada do ANSG não encontrada neste banco de dados.");
    }
    throw new Error(error instanceof Error ? error.message : "Erro ao consultar o banco PostgreSQL ANSG.");
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function testAnsgConnection(connParams) {
  return withReadOnlyTx(connParams, async (tx) => {
    const [meta] = await tx`
      SELECT
        pg_catalog.current_database() AS database,
        pg_catalog.version() AS server_version,
        (r.rolname = 'postgres' OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AS privileged
      FROM pg_catalog.pg_roles r
      WHERE r.rolname = session_user
    `;

    const [hasCgEmp] = await tx`SELECT to_regclass('public.cg_emp') IS NOT NULL AS ok`;
    if (!hasCgEmp?.ok) {
      throw new Error("Tabela public.cg_emp não encontrada. Confirme se o banco selecionado é o ANSG.");
    }

    const [hasAtivoCol] = await tx`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cg_emp' AND column_name = 'ativo'
      ) AS ok
    `;

    const empRows = hasAtivoCol?.ok
      ? await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          WHERE UPPER(BTRIM(COALESCE(ativo::text, ''))) IN ('SIM', 'ATIVO', 'S', '1', 'TRUE', 'T')
          ORDER BY id_emp ASC
          LIMIT 200
        `
      : await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          ORDER BY id_emp ASC
          LIMIT 200
        `;

    const companies = empRows.map((row) => ({
      id: String(row.id_emp),
      razao: String(row.razao || "").trim(),
      fantasia: String(row.fantasia || "").trim(),
      nome: `${row.id_emp} - ${String(row.fantasia || row.razao || "").trim()}`,
      cnpj: String(row.cnpj || "").trim(),
      crt: row.crt === null || row.crt === undefined ? null : Number(row.crt),
    }));

    return {
      ok: true,
      readOnlyVerified: true,
      database: meta?.database || connParams.database,
      serverVersion: String(meta?.server_version || "").split(",")[0],
      privilegedLogin: Boolean(meta?.privileged),
      companies,
    };
  });
}

export async function getAnsgSelectedCompany(connParams, companyId) {
  const empId = Number(companyId);
  if (!Number.isInteger(empId) || empId <= 0) {
    return null;
  }
  return withReadOnlyTx(connParams, async (tx) => {
    const [hasAtivoCol] = await tx`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cg_emp' AND column_name = 'ativo'
      ) AS ok
    `;
    const [emp] = hasAtivoCol?.ok
      ? await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          WHERE id_emp = ${empId}
            AND UPPER(BTRIM(COALESCE(ativo::text, ''))) IN ('SIM', 'ATIVO', 'S', '1', 'TRUE', 'T')
          LIMIT 1
        `
      : await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          WHERE id_emp = ${empId}
          LIMIT 1
        `;
    if (!emp) return null;
    const razao = String(emp.razao || "").trim();
    const fantasia = String(emp.fantasia || "").trim();
    const cnpjDigits = String(emp.cnpj || "").replace(/\D/g, "");
    const cnpjFormatted =
      cnpjDigits.length === 14
        ? `${cnpjDigits.slice(0, 2)}.${cnpjDigits.slice(2, 5)}.${cnpjDigits.slice(5, 8)}/${cnpjDigits.slice(8, 12)}-${cnpjDigits.slice(12, 14)}`
        : String(emp.cnpj || "").trim();
    return {
      id: String(emp.id_emp),
      razaoSocial: razao || fantasia,
      fantasia,
      cnpj: cnpjDigits,
      cnpjFormatado: cnpjFormatted,
      crt: emp.crt === null || emp.crt === undefined ? null : Number(emp.crt),
    };
  });
}

export async function getAnsgDashboard(connParams, companyId) {
  const empId = Number(companyId);
  if (!Number.isInteger(empId) || empId <= 0) {
    throw new Error("Selecione uma empresa válida nas Configurações.");
  }

  return withReadOnlyTx(connParams, async (tx) => {
    const [hasAtivoCol] = await tx`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cg_emp' AND column_name = 'ativo'
      ) AS ok
    `;
    const [emp] = hasAtivoCol?.ok
      ? await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          WHERE id_emp = ${empId}
            AND UPPER(BTRIM(COALESCE(ativo::text, ''))) IN ('SIM', 'ATIVO', 'S', '1', 'TRUE', 'T')
          LIMIT 1
        `
      : await tx`
          SELECT id_emp, razao, fantasia, cnpj, crt
          FROM public.cg_emp
          WHERE id_emp = ${empId}
          LIMIT 1
        `;
    if (!emp) {
      throw new Error(`Empresa ${empId} não encontrada em public.cg_emp.`);
    }

    const [stats] = await tx`
      SELECT
        COUNT(*) AS total_ativos,
        COUNT(*) FILTER (WHERE NULLIF(BTRIM(COALESCE(n.codigo, '')), '') IS NOT NULL) AS com_ncm,
        COUNT(*) FILTER (WHERE NULLIF(BTRIM(COALESCE(n.codigo, '')), '') IS NULL) AS sem_ncm,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM public.eq_prod_ean e
          WHERE e.id_prod = p.id_prod AND NULLIF(BTRIM(COALESCE(e.ean13, '')), '') IS NOT NULL
        )) AS com_ean,
        COUNT(*) FILTER (WHERE NULLIF(BTRIM(COALESCE(c.cd_cest, '')), '') IS NOT NULL) AS com_cest,
        COUNT(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM public.fs_grade_trib_aliq a
          WHERE a.id_grade_trib = com.id_grade_trib
            AND a.ativo = 'SIM'
            AND a.id_cst_ibs_cbs IS NOT NULL
            AND a.id_classtrib IS NOT NULL
        )) AS com_ibscbs
      FROM public.eq_prod_com com
      JOIN public.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
      LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
      LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
      WHERE com.id_emp = ${empId}
        AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
    `;

    const [grades] = await tx`
      SELECT COUNT(DISTINCT g.id_grade_trib) AS total_grades
      FROM public.fs_grade_trib g
      JOIN public.fs_grade_trib_emp ge ON ge.id_grade_trib = g.id_grade_trib
      WHERE ge.id_emp = ${empId} AND g.ativo = 'SIM'
    `;

    const totalAtivos = Number(stats?.total_ativos || 0);
    const comNcm = Number(stats?.com_ncm || 0);
    const comEan = Number(stats?.com_ean || 0);
    const comCest = Number(stats?.com_cest || 0);
    const comIbsCbs = Number(stats?.com_ibscbs || 0);

    return {
      empresa: {
        id: String(emp.id_emp),
        razao: String(emp.razao || "").trim(),
        fantasia: String(emp.fantasia || "").trim(),
        cnpj: String(emp.cnpj || "").trim(),
        crt: emp.crt === null || emp.crt === undefined ? null : Number(emp.crt),
      },
      indicadores: {
        totalAtivos,
        comNcm,
        semNcm: Number(stats?.sem_ncm || 0),
        comEan,
        semEan: Math.max(0, totalAtivos - comEan),
        comCest,
        semCest: Math.max(0, totalAtivos - comCest),
        comIbsCbs,
        semIbsCbs: Math.max(0, totalAtivos - comIbsCbs),
        totalGrades: Number(grades?.total_grades || 0),
      },
    };
  });
}

function buildProductAnalysis(row, ncmByCode) {
  const ncmRaw = String(row.ncm_codigo || "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);
  const officialNcm = ncmNorm && ncmByCode ? ncmByCode.get(ncmNorm) ?? null : null;
  const ean = String(row.ean13 || "").trim();
  const cest = String(row.cd_cest || "").trim();
  const cstIbsCbs = String(row.cst_ibscbs || "").trim();
  const cClassTrib = String(row.classtrib || "").trim();
  const codes = inspectFiscalCodes(ean, cstIbsCbs, cClassTrib);

  const divergencias = [];
  if (!ncmRaw) {
    divergencias.push({ campo: "NCM", severidade: "alta", mensagem: "NCM não informado no cadastro do ERP." });
  } else if (!ncmNorm) {
    divergencias.push({ campo: "NCM", severidade: "alta", mensagem: `Formato de NCM inválido (${ncmRaw}).` });
  } else if (ncmByCode && !officialNcm) {
    divergencias.push({ campo: "NCM", severidade: "alta", mensagem: `NCM ${ncmNorm} não consta na tabela oficial vigente do Classif.` });
  }
  if (row.ncm_valida === "NAO") {
    divergencias.push({ campo: "NCM", severidade: "media", mensagem: "NCM marcada como inválida na tabela interna do ERP." });
  }
  if (codes.barcode === "formato_invalido" || codes.barcode === "digito_invalido") {
    divergencias.push({ campo: "EAN/GTIN", severidade: "media", mensagem: `EAN/GTIN ${ean} com estrutura ou dígito verificador inválido.` });
  }
  if (cest && !/^[0-9]{7}$/.test(cest)) {
    divergencias.push({ campo: "CEST", severidade: "media", mensagem: `CEST ${cest} fora do padrão de 7 dígitos.` });
  }
  if (codes.rtc === "incompleto_ou_invalido" || codes.rtc === "prefixo_incompativel") {
    divergencias.push({ campo: "IBS/CBS", severidade: "media", mensagem: "CST IBS/CBS e cClassTrib incompletos ou com prefixo incompatível." });
  }

  return {
    id: String(row.id_prod),
    descricao: String(row.descricao || "").trim(),
    cdAuxiliar: String(row.cd_auxiliar || "").trim(),
    ean,
    situacao: String(row.situacao || "ATIVO"),
    ncm: ncmRaw,
    ncmDescricaoErp: String(row.ncm_descricao || "").trim(),
    ncmValidaErp: row.ncm_valida !== "NAO",
    ncmOficial: officialNcm,
    ncmStatus: !ncmRaw ? "ausente" : !ncmNorm ? "formato_invalido" : !ncmByCode ? "nao_verificado" : officialNcm ? "consta_na_referencia" : "nao_consta_na_referencia",
    cest,
    cestDescricao: String(row.cest_descricao || "").trim(),
    gradeId: row.id_grade_trib ? String(row.id_grade_trib) : "",
    gradeSigla: String(row.grade_sigla || "").trim(),
    gradeDescricao: String(row.grade_descricao || "").trim(),
    cstIbsCbs,
    cClassTrib,
    gtinStatus: codes.barcode,
    rtcStatus: codes.rtc,
    divergencias,
    autorizaEscrita: false,
  };
}

export async function searchAnsgProducts(connParams, companyId, options = {}, ncmByCode = null) {
  const empId = Number(companyId);
  if (!Number.isInteger(empId) || empId <= 0) {
    throw new Error("Selecione uma empresa válida nas Configurações.");
  }
  const q = String(options.q || "").trim().slice(0, 120);
  const filter = String(options.filter || "todos");
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(Math.max(Number(options.pageSize) || 25, 1), 100);
  const offset = (page - 1) * pageSize;
  const digits = q.replace(/\D/g, "");
  const likeTerm = `%${q}%`;
  const ncmPrefix = digits ? `${digits}%` : "";

  return withReadOnlyTx(connParams, async (tx) => {
    const whereParts = [
      tx`com.id_emp = ${empId}`,
      tx`COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'`,
    ];

    if (q) {
      whereParts.push(tx`(
        CAST(p.id_prod AS TEXT) = ${q}
        OR COALESCE(p.cd_auxiliar, '') = ${q}
        OR p.descricao ILIKE ${likeTerm}
        OR (${digits !== ""} AND COALESCE(n.codigo, '') LIKE ${ncmPrefix})
        OR EXISTS (
          SELECT 1 FROM public.eq_prod_ean e
          WHERE e.id_prod = p.id_prod AND (e.ean13 = ${q} OR (${digits !== ""} AND e.ean13 = ${digits}))
        )
        OR EXISTS (
          SELECT 1 FROM public.eq_prod_ref r
          WHERE r.id_prod = p.id_prod AND r.codigo = ${q}
        )
      )`);
    }

    if (filter === "sem_ncm") {
      whereParts.push(tx`NULLIF(BTRIM(COALESCE(n.codigo, '')), '') IS NULL`);
    } else if (filter === "sem_ean") {
      whereParts.push(tx`NOT EXISTS (
        SELECT 1 FROM public.eq_prod_ean e
        WHERE e.id_prod = p.id_prod AND NULLIF(BTRIM(COALESCE(e.ean13, '')), '') IS NOT NULL
      )`);
    } else if (filter === "sem_cest") {
      whereParts.push(tx`NULLIF(BTRIM(COALESCE(c.cd_cest, '')), '') IS NULL`);
    } else if (filter === "sem_ibscbs") {
      whereParts.push(tx`NOT EXISTS (
        SELECT 1 FROM public.fs_grade_trib_aliq a
        WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
          AND a.id_cst_ibs_cbs IS NOT NULL AND a.id_classtrib IS NOT NULL
      )`);
    }

    const whereClause = whereParts.reduce((acc, part) => tx`${acc} AND ${part}`);

    const [countRow] = await tx`
      SELECT COUNT(*) AS total
      FROM public.eq_prod_com com
      JOIN public.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
      LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
      LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
      WHERE ${whereClause}
    `;

    const rows = await tx`
      SELECT
        p.id_prod,
        p.descricao,
        p.cd_auxiliar,
        COALESCE((
          SELECT e.ean13 FROM public.eq_prod_ean e
          WHERE e.id_prod = p.id_prod ORDER BY e.id_prod_ean ASC LIMIT 1
        ), '') AS ean13,
        n.codigo AS ncm_codigo,
        n.descricao AS ncm_descricao,
        n.valida AS ncm_valida,
        c.cd_cest,
        c.descricao AS cest_descricao,
        com.id_grade_trib,
        g.sigla AS grade_sigla,
        g.descricao AS grade_descricao,
        COALESCE(UPPER(ts.descricao), 'ATIVO') AS situacao,
        (
          SELECT cb.cst FROM public.fs_grade_trib_aliq a
          JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
          WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
          ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
        ) AS cst_ibscbs,
        (
          SELECT ct.classtrib FROM public.fs_grade_trib_aliq a
          JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
          WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
          ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
        ) AS classtrib
      FROM public.eq_prod_com com
      JOIN public.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
      LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
      LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
      LEFT JOIN public.fs_grade_trib g ON g.id_grade_trib = com.id_grade_trib
      WHERE ${whereClause}
      ORDER BY p.id_prod ASC
      LIMIT ${pageSize}
      OFFSET ${offset}
    `;

    return {
      total: Number(countRow?.total || 0),
      page,
      pageSize,
      items: rows.map((row) => buildProductAnalysis(row, ncmByCode)),
    };
  });
}

/**
 * Varredura rápida somente leitura de TODOS os produtos ativos da empresa para auditoria completa.
 * Usa uma única transação READ ONLY com paginação por chave (id_prod > lastId) e pré-carrega
 * regras ativas de fs_config_trib (Nereus) e fs_grade_trib_aliq para cobertura IBS/CBS real.
 */
export async function scanAnsgActiveProductsForAudit(
  connParams,
  companyId,
  { batchSize = 1000, onBatch, shouldCancel } = {},
) {
  const empId = Number(companyId);
  if (!Number.isInteger(empId) || empId <= 0) {
    throw new Error("Selecione uma empresa válida nas Configurações.");
  }
  const limit = Math.min(Math.max(Number(batchSize) || 1000, 100), 2500);

  return withReadOnlyTx(connParams, async (tx) => {
    const [countRow] = await tx`
      SELECT COUNT(*)::int AS total
      FROM public.eq_prod_com com
      JOIN public.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
      WHERE com.id_emp = ${empId}
        AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
    `;
    const total = Number(countRow?.total || 0);
    if (total === 0) {
      if (typeof onBatch === "function") {
        await onBatch({ total: 0, items: [] });
      }
      return { total: 0, scanned: 0 };
    }

    // Pré-carrega regras ativas de Configuração Tributária (fs_config_trib) da empresa
    const configByProd = new Map();
    const configByNcm = new Map();
    try {
      const cfgRows = await tx.savepoint(async (sp) => sp`
        SELECT
          d.id_prod,
          d.id_ncm,
          COALESCE(TRIM(cb.cst), '') AS cst,
          COALESCE(TRIM(cl.classtrib), '') AS classtrib,
          COALESCE(ct.descricao, '') AS descricao
        FROM public.fs_config_trib ct
        JOIN public.fs_config_trib_emp ce
          ON ce.id_config_trib = ct.id_config_trib AND ce.id_emp = ${empId}
        JOIN public.fs_config_trib_det d
          ON d.id_config_trib = ct.id_config_trib
        LEFT JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = ct.id_cst_ibs_cbs
        LEFT JOIN public.tb_classtrib cl ON cl.id_classtrib = ct.id_classtrib
        WHERE COALESCE(ct.ativo, true) = true
          AND (d.id_prod IS NOT NULL OR d.id_ncm IS NOT NULL)
        ORDER BY ct.id_config_trib DESC
      `);
      for (const r of cfgRows) {
        const entry = {
          cst: String(r.cst || "").trim(),
          classtrib: String(r.classtrib || "").trim(),
          descricao: String(r.descricao || "").trim(),
        };
        if (!entry.cst && !entry.classtrib) continue;
        if (r.id_prod !== null && r.id_prod !== undefined) {
          const k = String(r.id_prod);
          if (!configByProd.has(k)) configByProd.set(k, entry);
        }
        if (r.id_ncm !== null && r.id_ncm !== undefined) {
          const k = String(r.id_ncm);
          if (!configByNcm.has(k)) configByNcm.set(k, entry);
        }
      }
    } catch {
      // Tabelas fs_config_trib podem não existir em versões antigas do Nereus
    }

    // Pré-carrega alíquotas/códigos IBS/CBS das grades tributárias ativas da empresa
    const gradeIbsCbs = new Map();
    try {
      const gradeRows = await tx.savepoint(async (sp) => sp`
        SELECT DISTINCT ON (a.id_grade_trib)
          a.id_grade_trib,
          COALESCE(TRIM(cb.cst), '') AS cst,
          COALESCE(TRIM(cl.classtrib), '') AS classtrib
        FROM public.fs_grade_trib_aliq a
        JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
        JOIN public.tb_classtrib cl ON cl.id_classtrib = a.id_classtrib
        WHERE a.ativo = 'SIM'
          AND a.id_cst_ibs_cbs IS NOT NULL
          AND a.id_classtrib IS NOT NULL
        ORDER BY a.id_grade_trib ASC, a.id_grade_trib_aliq ASC
      `);
      for (const g of gradeRows) {
        gradeIbsCbs.set(String(g.id_grade_trib), {
          cst: String(g.cst || "").trim(),
          classtrib: String(g.classtrib || "").trim(),
        });
      }
    } catch {
      // Ignora se estrutura de grade não tiver colunas IBS/CBS
    }

    let lastId = null;
    let scanned = 0;

    for (;;) {
      if (typeof shouldCancel === "function" && shouldCancel()) break;

      const cursorFilter = lastId === null ? tx`TRUE` : tx`p.id_prod > ${lastId}`;
      const rows = await tx`
        SELECT
          p.id_prod,
          p.descricao,
          p.cd_auxiliar,
          p.id_ncm,
          COALESCE(e.ean13, '') AS ean13,
          COALESCE(n.codigo, '') AS ncm_codigo,
          COALESCE(n.descricao, '') AS ncm_descricao,
          n.valida AS ncm_valida,
          COALESCE(c.cd_cest, '') AS cd_cest,
          COALESCE(c.descricao, '') AS cest_descricao,
          com.id_grade_trib
        FROM public.eq_prod_com com
        JOIN public.eq_prod p ON p.id_prod = com.id_prod
        LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
        LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
        LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
        LEFT JOIN LATERAL (
          SELECT e1.ean13
          FROM public.eq_prod_ean e1
          WHERE e1.id_prod = p.id_prod
          ORDER BY e1.id_prod_ean ASC
          LIMIT 1
        ) e ON TRUE
        WHERE com.id_emp = ${empId}
          AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
          AND ${cursorFilter}
        ORDER BY p.id_prod ASC
        LIMIT ${limit}
      `;

      if (rows.length === 0) break;

      const items = rows.map((row) => {
        const prodKey = String(row.id_prod);
        const ncmKey = row.id_ncm !== null && row.id_ncm !== undefined ? String(row.id_ncm) : "";
        const gradeKey = row.id_grade_trib !== null && row.id_grade_trib !== undefined ? String(row.id_grade_trib) : "";

        let cstIbsCbs = "";
        let cClassTrib = "";
        let origemIbsCbs = "ausente";

        const byProd = configByProd.get(prodKey);
        if (byProd) {
          cstIbsCbs = byProd.cst;
          cClassTrib = byProd.classtrib;
          origemIbsCbs = "config_trib_prod";
        } else if (ncmKey && configByNcm.has(ncmKey)) {
          const byNcm = configByNcm.get(ncmKey);
          cstIbsCbs = byNcm.cst;
          cClassTrib = byNcm.classtrib;
          origemIbsCbs = "config_trib_ncm";
        } else if (gradeKey && gradeIbsCbs.has(gradeKey)) {
          const byGrade = gradeIbsCbs.get(gradeKey);
          cstIbsCbs = byGrade.cst;
          cClassTrib = byGrade.classtrib;
          origemIbsCbs = "grade_trib";
        }

        return {
          id: prodKey,
          descricao: String(row.descricao || "").trim(),
          cdAuxiliar: String(row.cd_auxiliar || "").trim(),
          ean: String(row.ean13 || "").trim(),
          ncm: String(row.ncm_codigo || "").trim(),
          ncmDescricaoErp: String(row.ncm_descricao || "").trim(),
          ncmValidaErp: row.ncm_valida !== "NAO",
          cest: String(row.cd_cest || "").trim(),
          cestDescricao: String(row.cest_descricao || "").trim(),
          cstIbsCbs,
          cClassTrib,
          origemIbsCbs,
        };
      });

      scanned += items.length;
      lastId = rows[rows.length - 1].id_prod;

      if (typeof onBatch === "function") {
        await onBatch({ total, items });
      }
      if (rows.length < limit) break;
    }

    return { total, scanned };
  });
}

export async function getAnsgProductDetail(connParams, companyId, productId, ncmByCode = null) {
  const empId = Number(companyId);
  const prodId = Number(productId);
  if (!Number.isInteger(empId) || empId <= 0 || !Number.isInteger(prodId) || prodId <= 0) {
    throw new Error("Identificador de empresa ou produto inválido.");
  }

  return withReadOnlyTx(connParams, async (tx) => {
    const [row] = await tx`
      SELECT
        p.id_prod,
        p.descricao,
        p.cd_auxiliar,
        COALESCE((
          SELECT e.ean13 FROM public.eq_prod_ean e
          WHERE e.id_prod = p.id_prod ORDER BY e.id_prod_ean ASC LIMIT 1
        ), '') AS ean13,
        n.codigo AS ncm_codigo,
        n.descricao AS ncm_descricao,
        n.valida AS ncm_valida,
        c.cd_cest,
        c.descricao AS cest_descricao,
        com.id_grade_trib,
        g.sigla AS grade_sigla,
        g.descricao AS grade_descricao,
        COALESCE(UPPER(ts.descricao), 'ATIVO') AS situacao,
        (
          SELECT cb.cst FROM public.fs_grade_trib_aliq a
          JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
          WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
          ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
        ) AS cst_ibscbs,
        (
          SELECT ct.classtrib FROM public.fs_grade_trib_aliq a
          JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
          WHERE a.id_grade_trib = com.id_grade_trib AND a.ativo = 'SIM'
          ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
        ) AS classtrib
      FROM public.eq_prod p
      LEFT JOIN public.eq_prod_com com ON com.id_prod = p.id_prod AND com.id_emp = ${empId}
      LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
      LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
      LEFT JOIN public.tb_cest c ON c.id_cest = n.id_cest
      LEFT JOIN public.fs_grade_trib g ON g.id_grade_trib = com.id_grade_trib
      WHERE p.id_prod = ${prodId}
      LIMIT 1
    `;
    if (!row) return null;

    const eans = await tx`
      SELECT ean13 FROM public.eq_prod_ean
      WHERE id_prod = ${prodId}
      ORDER BY id_prod_ean ASC
      LIMIT 20
    `;

    const analysis = buildProductAnalysis(row, ncmByCode);
    return {
      ...analysis,
      eans: eans.map((e) => String(e.ean13 || "").trim()).filter(Boolean),
    };
  });
}

export async function searchAnsgCest(connParams, q = "") {
  const term = String(q || "").trim().slice(0, 100);
  const like = `%${term}%`;
  return withReadOnlyTx(connParams, async (tx) => {
    const rows = term
      ? await tx`
          SELECT id_cest, cd_cest, descricao
          FROM public.tb_cest
          WHERE cd_cest LIKE ${`${term.replace(/\D/g, "")}%`} OR descricao ILIKE ${like}
          ORDER BY cd_cest ASC
          LIMIT 60
        `
      : await tx`
          SELECT id_cest, cd_cest, descricao
          FROM public.tb_cest
          ORDER BY cd_cest ASC
          LIMIT 60
        `;
    return rows.map((r) => ({
      id: String(r.id_cest),
      codigo: String(r.cd_cest || "").trim(),
      descricao: String(r.descricao || "").trim(),
    }));
  });
}

export async function getAnsgCestByNcm(connParams, ncmDigits) {
  const digits = String(ncmDigits || "").replace(/\D/g, "");
  if (digits.length < 2) return [];
  return withReadOnlyTx(connParams, async (tx) => {
    const rows = await tx`
      SELECT DISTINCT c.id_cest, c.cd_cest, c.descricao
      FROM public.tb_ncm n
      JOIN public.tb_cest c ON c.id_cest = n.id_cest
      WHERE n.codigo LIKE ${`${digits}%`}
        AND NULLIF(BTRIM(COALESCE(c.cd_cest, '')), '') IS NOT NULL
      ORDER BY c.cd_cest ASC
      LIMIT 30
    `;
    return rows.map((r) => ({
      id: String(r.id_cest),
      codigo: String(r.cd_cest || "").trim(),
      descricao: String(r.descricao || "").trim(),
    }));
  });
}

export async function searchAnsgIbsCbs(connParams, { q = "", cst = "" } = {}) {
  const term = String(q || "").trim().slice(0, 100);
  const cstFilter = String(cst || "").trim().slice(0, 10);
  const like = `%${term}%`;
  return withReadOnlyTx(connParams, async (tx) => {
    const [hasCst] = await tx`SELECT to_regclass('public.tb_cst_ibs_cbs') IS NOT NULL AS ok`;
    const [hasClass] = await tx`SELECT to_regclass('public.tb_classtrib') IS NOT NULL AS ok`;
    if (!hasCst?.ok || !hasClass?.ok) {
      return { available: false, csts: [], classtribs: [] };
    }
    const csts = await tx`
      SELECT id_cst_ibs_cbs, cst, descricao, ind_gibscbs, ind_gred, ind_gdif
      FROM public.tb_cst_ibs_cbs
      ORDER BY cst ASC
      LIMIT 100
    `;
    const classtribs = await tx`
      SELECT id_classtrib, cst, descricao_cst, classtrib, nome_classtrib, descricao_classtrib,
             lc_214_25, p_red_ibs, p_red_cbs, dt_ini_vigencia::text AS dt_ini, dt_fin_vigencia::text AS dt_fin
      FROM public.tb_classtrib
      WHERE (${cstFilter === ""} OR cst = ${cstFilter})
        AND (${term === ""} OR classtrib ILIKE ${like} OR nome_classtrib ILIKE ${like} OR descricao_classtrib ILIKE ${like})
      ORDER BY cst ASC, classtrib ASC
      LIMIT ${term === "" ? 500 : 60}
    `;
    return {
      available: true,
      csts: csts.map((x) => ({
        id: String(x.id_cst_ibs_cbs),
        cst: String(x.cst || "").trim(),
        descricao: String(x.descricao || "").trim(),
        tributado: Number(x.ind_gibscbs) === 1,
        reducao: Number(x.ind_gred) === 1,
        diferimento: Number(x.ind_gdif) === 1,
      })),
      classtribs: classtribs.map((x) => ({
        id: String(x.id_classtrib),
        cst: String(x.cst || "").trim(),
        classtrib: String(x.classtrib || "").trim(),
        nome: String(x.nome_classtrib || "").trim(),
        descricao: String(x.descricao_classtrib || "").trim(),
        lc214: String(x.lc_214_25 || "").trim(),
        reducaoIbs: x.p_red_ibs == null ? null : Number(x.p_red_ibs),
        reducaoCbs: x.p_red_cbs == null ? null : Number(x.p_red_cbs),
        inicioVigencia: x.dt_ini || null,
        fimVigencia: x.dt_fin || null,
      })),
    };
  });
}
