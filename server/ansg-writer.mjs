import postgres from "postgres";
import { createHash } from "node:crypto";
import { normalizeNullableBigIntId, normalizePositiveBigIntId } from "./ids.mjs";
import { computeProductShareScopeHash } from "./ncm-preflight.mjs";

const SAFE_SCHEMA_RE = /^[a-z_][a-z0-9_]*$/;

function connectAnsg(connParams) {
  return postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database,
    username: connParams.user,
    password: connParams.password,
    ssl: connParams.sslMode === "require" ? "require" : connParams.sslMode === "prefer" ? "prefer" : false,
    max: 1,
    connect_timeout: 8,
    idle_timeout: 5,
  });
}

function assertSafeSchema(schema) {
  const s = String(schema || "public").trim();
  if (!SAFE_SCHEMA_RE.test(s)) {
    throw new Error(`Schema PostgreSQL inválido: "${s}".`);
  }
  return s;
}

/**
 * Consulta a identidade imutável do banco ANSG (host:port/database:oid) e Cluster ID PostgreSQL.
 */
export async function getAnsgDatabaseIdentity(connParams) {
  const sql = connectAnsg(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [row] = await tx`
        SELECT
          d.oid::text AS db_oid,
          current_database() AS database,
          version() AS server_version,
          (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
        FROM pg_database d
        WHERE d.datname = current_database()
      `;
      return {
        dbOid: String(row.db_oid),
        clusterId: String(row.cluster_id || ""),
        database: String(row.database),
        serverVersion: String(row.server_version || ""),
        fingerprint: `${connParams.host}:${Number(connParams.port) || 5432}/${row.database}:${row.db_oid}`,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

/**
 * Executor transacional real para gravação controlada no ANSG (Nereus).
 * - Exige authorizedFingerprint e authorizedClusterId no schema public.
 * - Usa SET LOCAL application_name = 'ANSETUP' preservando integralmente triggers, FKs e logs nativos.
 * - Suporta NCM em eq_prod e IBS/CBS (cstIbsCbs / cClassTrib) na grade tributária fs_grade_trib_aliq
 *   com análise de compartilhamento, bloqueio FOR UPDATE em todas as linhas ativas e validação de compatibilidade.
 */
export function createAnsgTransactionalExecutor(
  connParams,
  {
    authorizedFingerprint = "",
    authorizedClusterId = "",
    schema = "public",
    skipFingerprintCheck = false,
  } = {},
) {
  const safeSchema = assertSafeSchema(schema);
  if (safeSchema === "public" && skipFingerprintCheck) {
    throw new Error("skipFingerprintCheck não é permitido no schema public.");
  }

  async function inspectGradeWithTx(tx, empId, prodId) {
    const [prodCom] = await tx`
      SELECT com.id_prod_com, com.id_emp, com.id_prod, com.id_grade_trib,
             g.descricao AS grade_descricao, g.ativo AS grade_ativo
      FROM ${tx(safeSchema)}.eq_prod_com com
      LEFT JOIN ${tx(safeSchema)}.fs_grade_trib g ON g.id_grade_trib = com.id_grade_trib
      WHERE com.id_emp = ${empId} AND com.id_prod = ${prodId}
      LIMIT 1
    `;
    if (!prodCom || !prodCom.id_grade_trib) {
      return null;
    }

    const idGradeTrib = normalizePositiveBigIntId(prodCom.id_grade_trib, "Identificador da grade tributária");

    const activeLines = await tx`
      SELECT
        a.id_grade_trib_aliq::text AS id_grade_trib_aliq,
        a.id_grade_trib::text AS id_grade_trib,
        a.ativo,
        a.id_cst_ibs_cbs::text AS id_cst_ibs_cbs,
        COALESCE(cb.cst, '') AS cst_ibscbs,
        a.id_classtrib::text AS id_classtrib,
        COALESCE(ct.classtrib, '') AS classtrib
      FROM ${tx(safeSchema)}.fs_grade_trib_aliq a
      LEFT JOIN ${tx(safeSchema)}.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
      LEFT JOIN ${tx(safeSchema)}.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
      WHERE a.id_grade_trib = ${prodCom.id_grade_trib}
        AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
      ORDER BY a.id_grade_trib_aliq ASC
    `;

    const [shareMeta] = await tx`
      SELECT
        COUNT(DISTINCT com.id_prod)::int AS total_produtos,
        COUNT(DISTINCT com.id_emp)::int AS total_empresas,
        ARRAY_AGG(DISTINCT com.id_emp::text) AS empresas,
        COUNT(DISTINCT COALESCE(TRIM(n.codigo), ''))::int AS distinct_ncms
      FROM ${tx(safeSchema)}.eq_prod_com com
      JOIN ${tx(safeSchema)}.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
      WHERE com.id_grade_trib = ${prodCom.id_grade_trib}
    `;

    const sharedSample = await tx`
      SELECT com.id_emp::text AS id_emp, p.id_prod::text AS id_prod,
             TRIM(COALESCE(p.descricao, '')) AS descricao,
             TRIM(COALESCE(n.codigo, '')) AS ncm
      FROM ${tx(safeSchema)}.eq_prod_com com
      JOIN ${tx(safeSchema)}.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
      WHERE com.id_grade_trib = ${prodCom.id_grade_trib}
      ORDER BY p.id_prod ASC
      LIMIT 20
    `;

    const members = await tx`
      SELECT com.id_emp::text AS id_emp, com.id_prod::text AS id_prod, COALESCE(TRIM(n.codigo),'') AS ncm
      FROM ${tx(safeSchema)}.eq_prod_com com
      JOIN ${tx(safeSchema)}.eq_prod p ON p.id_prod = com.id_prod
      LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
      WHERE com.id_grade_trib = ${prodCom.id_grade_trib}
      ORDER BY com.id_emp, com.id_prod, com.id_prod_com
    `;
    const scopeHash = createHash("sha256").update(JSON.stringify({idGradeTrib,members,lines:activeLines.map(l=>[l.id_grade_trib_aliq,l.id_cst_ibs_cbs,l.id_classtrib])})).digest("hex");
    const totalProdutos = Number(shareMeta?.total_produtos || 0);
    const totalEmpresas = Number(shareMeta?.total_empresas || 0);
    const distinctNcms = Number(shareMeta?.distinct_ncms || 0);

    return {
      idProdCom: String(prodCom.id_prod_com),
      idGradeTrib,
      gradeDescricao: String(prodCom.grade_descricao || "").trim(),
      activeLines: activeLines.map((l) => ({
        idGradeTribAliq: l.id_grade_trib_aliq,
        idGradeTrib: l.id_grade_trib,
        idCstIbsCbs: l.id_cst_ibs_cbs ? String(l.id_cst_ibs_cbs) : null,
        cstIbsCbs: String(l.cst_ibscbs || "").trim(),
        idClassTrib: l.id_classtrib ? String(l.id_classtrib) : null,
        cClassTrib: String(l.classtrib || "").trim(),
      })),
      sharedProductsCount: totalProdutos,
      sharedCompaniesCount: totalEmpresas,
      sharedCompanies: Array.isArray(shareMeta?.empresas) ? shareMeta.empresas.map(String) : [String(empId)],
      distinctNcmsCount: distinctNcms,
      isHomogeneousNcm: distinctNcms <= 1,
      sharedSample,
      scopeHash,
    };
  }

  return {
    async inspectGradeContext(companyId, productId) {
      const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
      const prodId = normalizePositiveBigIntId(productId, "Identificador do produto");
      const sql = connectAnsg(connParams);
      try {
        return await sql.begin(async (tx) => {
          await tx`SET TRANSACTION READ ONLY`;
          return inspectGradeWithTx(tx, empId, prodId);
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },

    async inspectProductShareContext(companyId, productId) {
      const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
      const prodId = normalizePositiveBigIntId(productId, "Identificador do produto");
      const sql = connectAnsg(connParams);
      try {
        return await sql.begin(async (tx) => {
          await tx`SET TRANSACTION READ ONLY`;
          const rows = await tx`
            SELECT DISTINCT com.id_emp::text AS id_emp
            FROM ${tx(safeSchema)}.eq_prod_com com
            WHERE com.id_prod = ${prodId}
            ORDER BY com.id_emp::text ASC
          `;
          const companies = rows.map((r) => String(r.id_emp));
          return {
            productId: prodId,
            companyId: empId,
            sharedCompaniesCount: companies.length,
            sharedCompanies: companies,
            scopeHash: computeProductShareScopeHash(prodId, companies),
          };
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },

    async readCurrentProduct(companyId, productId) {
      const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
      const prodId = normalizePositiveBigIntId(productId, "Identificador do produto");
      const sql = connectAnsg(connParams);
      try {
        return await sql.begin(async (tx) => {
          await tx`SET TRANSACTION READ ONLY`;
          const [row] = await tx`
            SELECT
              p.id_prod,
              p.id_ncm::text AS id_ncm,
              COALESCE(n.codigo, '') AS ncm,
              COALESCE(c.cd_cest, '') AS cest
            FROM ${tx(safeSchema)}.eq_prod p
            LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
            LEFT JOIN ${tx(safeSchema)}.tb_cest c ON c.id_cest = n.id_cest
            WHERE p.id_prod = ${prodId}
              AND EXISTS (SELECT 1 FROM ${tx(safeSchema)}.eq_prod_com com WHERE com.id_prod = p.id_prod AND com.id_emp = ${empId})
            LIMIT 1
          `;
          if (!row) return null;

          const grade = await inspectGradeWithTx(tx, empId, prodId);
          const cstSet = new Set((grade?.activeLines || []).map((l) => l.cstIbsCbs).filter(Boolean));
          const ctSet = new Set((grade?.activeLines || []).map((l) => l.cClassTrib).filter(Boolean));

          return {
            idNcm: row.id_ncm ? String(row.id_ncm) : null,
            ncm: String(row.ncm || "").trim(),
            cest: String(row.cest || "").trim(),
            cstIbsCbs: cstSet.size === 1 ? [...cstSet][0] : [...cstSet].join(","),
            cClassTrib: ctSet.size === 1 ? [...ctSet][0] : [...ctSet].join(","),
            idGradeTrib: grade?.idGradeTrib ?? null,
            activeGradeLinesCount: grade?.activeLines.length ?? 0,
          };
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },

    async applyInTransaction({
      companyId,
      productId,
      changes = [],
      expectedRows = 1,
      expectedNcm,
      officialNcm = null,
      allowCreateMissingNcm = false,
      allowSharedProductCompanies = false,
      authorizedProductScope = null,
      allowSharedGrade = false,
      authorizedGradeScope = null,
      revertGradeLines = null,
      revertNcmRecords = null,
    }) {
      const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
      const prodId = normalizePositiveBigIntId(productId, "Identificador do produto");
      if (!Number.isSafeInteger(expectedRows) || expectedRows < 1) {
        throw new Error("Quantidade esperada de linhas inválida para a atualização fiscal.");
      }
      if (Array.isArray(revertGradeLines)) {
        for (const line of revertGradeLines) {
          normalizePositiveBigIntId(line?.idGradeTribAliq, "Identificador da linha da grade tributária");
          normalizeNullableBigIntId(line?.restoreCstId, "Identificador CST IBS/CBS para reversão");
          normalizeNullableBigIntId(line?.restoreClassTribId, "Identificador cClassTrib para reversão");
        }
      }
      if (!skipFingerprintCheck && !authorizedFingerprint) {
        throw new Error("Identidade da base ANSG autorizada (authorizedFingerprint) não informada.");
      }

      const sql = connectAnsg(connParams);

      try {
        return await sql.begin(async (tx) => {
          await tx`SET LOCAL application_name = 'ANSETUP'`;

          if (!skipFingerprintCheck) {
            const [idRow] = await tx`
              SELECT
                d.oid::text AS db_oid,
                current_database() AS database,
                (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
              FROM pg_database d WHERE d.datname = current_database()
            `;
            const liveFingerprint = `${connParams.host}:${Number(connParams.port) || 5432}/${idRow.database}:${idRow.db_oid}`;
            const liveCluster = String(idRow.cluster_id || "");
            if (liveFingerprint !== authorizedFingerprint) {
              throw new Error(`Proteção de destino: banco conectado (${liveFingerprint}) difere da base autorizada (${authorizedFingerprint}).`);
            }
            if (authorizedClusterId && liveCluster !== authorizedClusterId) {
              throw new Error(`Proteção de cluster: cluster conectado (${liveCluster}) difere do cluster autorizado (${authorizedClusterId}).`);
            }
          }

          let totalAffectedRows = 0;
          let expectedAffectedRows = 0;
          let gradeAudit = null;
          let ncmAudit = null;

          // 0. Reversão exata de eq_prod.id_ncm (inclusive quando o valor original era NULL ou código inativo)
          if (Array.isArray(revertNcmRecords) && revertNcmRecords.length > 0) {
            for (const rec of revertNcmRecords) {
              const targetProdId = normalizePositiveBigIntId(rec.productId ?? prodId, "Identificador do produto para reversão de NCM");
              const [lockedProd] = await tx`
                SELECT p.id_prod::text AS id_prod, p.id_ncm::text AS id_ncm, COALESCE(TRIM(n.codigo), '') AS codigo
                FROM ${tx(safeSchema)}.eq_prod p
                LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
                WHERE p.id_prod = ${targetProdId}
                  AND EXISTS (SELECT 1 FROM ${tx(safeSchema)}.eq_prod_com c WHERE c.id_prod = p.id_prod AND c.id_emp = ${empId})
                FOR UPDATE OF p
              `;
              if (!lockedProd) {
                throw new Error(`Produto ${targetProdId} não localizado para reversão de NCM.`);
              }
              if (
                rec.expectedCurrentIdNcm !== undefined &&
                rec.expectedCurrentIdNcm !== null &&
                String(lockedProd.id_ncm ?? "") !== String(rec.expectedCurrentIdNcm)
              ) {
                throw new Error(`Conflito de concorrência no produto ${targetProdId}: id_ncm foi alterado posteriormente no ERP.`);
              }
              if (
                rec.expectedCurrentCode !== undefined &&
                String(lockedProd.codigo ?? "") !== String(rec.expectedCurrentCode ?? "").trim()
              ) {
                throw new Error(`Conflito de concorrência no produto ${targetProdId}: NCM foi alterado posteriormente no ERP.`);
              }
              const restoreId = normalizeNullableBigIntId(rec.restoreIdNcm, "Identificador id_ncm original para reversão");
              const res = await tx`
                UPDATE ${tx(safeSchema)}.eq_prod
                SET id_ncm = ${restoreId}
                WHERE id_prod = ${targetProdId}
              `;
              if (res.count !== 1) {
                throw new Error(`Divergência ao reverter id_ncm do produto ${targetProdId} (${res.count} != 1).`);
              }
              totalAffectedRows += res.count;
              expectedAffectedRows += 1;
            }
            return { affectedRows: totalAffectedRows, expectedAffectedRows };
          }

          // 1. Reversão exata por linha da grade tributária (restaurando IDs originais em fs_grade_trib_aliq)
          if (Array.isArray(revertGradeLines) && revertGradeLines.length > 0) {
            const affectedLines = [];
            for (const line of revertGradeLines) {
              const aliqId = normalizePositiveBigIntId(line.idGradeTribAliq, "Identificador da linha da grade tributária");
              const [locked] = await tx`
                SELECT id_grade_trib_aliq::text AS id_grade_trib_aliq,
                       id_grade_trib::text AS id_grade_trib,
                       id_cst_ibs_cbs::text AS id_cst_ibs_cbs,
                       id_classtrib::text AS id_classtrib
                FROM ${tx(safeSchema)}.fs_grade_trib_aliq
                WHERE id_grade_trib_aliq = ${aliqId}
                FOR UPDATE
              `;
              if (!locked) {
                throw new Error(`Linha da grade tributária ${aliqId} não encontrada para reversão.`);
              }
              if (
                line.expectedCurrentCstId !== undefined &&
                String(locked.id_cst_ibs_cbs ?? "") !== String(line.expectedCurrentCstId ?? "")
              ) {
                throw new Error(`Conflito de concorrência na linha ${aliqId}: id_cst_ibs_cbs foi alterado posteriormente no ERP.`);
              }
              if (
                line.expectedCurrentClassTribId !== undefined &&
                String(locked.id_classtrib ?? "") !== String(line.expectedCurrentClassTribId ?? "")
              ) {
                throw new Error(`Conflito de concorrência na linha ${aliqId}: id_classtrib foi alterado posteriormente no ERP.`);
              }

              const targetCstId = normalizeNullableBigIntId(line.restoreCstId, "Identificador CST IBS/CBS para reversão");
              const targetClassTribId = normalizeNullableBigIntId(line.restoreClassTribId, "Identificador cClassTrib para reversão");

              const res = await tx`
                UPDATE ${tx(safeSchema)}.fs_grade_trib_aliq
                SET id_cst_ibs_cbs = ${targetCstId},
                    id_classtrib = ${targetClassTribId}
                WHERE id_grade_trib_aliq = ${aliqId}
              `;
              if (res.count !== 1) {
                throw new Error(`Divergência ao reverter linha ${aliqId} de fs_grade_trib_aliq (${res.count} != 1).`);
              }
              totalAffectedRows += res.count;
              expectedAffectedRows += 1;
              affectedLines.push({
                idGradeTribAliq: String(aliqId),
                idGradeTrib: locked.id_grade_trib,
                restoredCstId: targetCstId !== null ? String(targetCstId) : null,
                restoredClassTribId: targetClassTribId !== null ? String(targetClassTribId) : null,
              });
            }
            return { affectedRows: totalAffectedRows, expectedAffectedRows, gradeAudit: { affectedLines } };
          }

          const [membership] = await tx`SELECT id_prod_com FROM ${tx(safeSchema)}.eq_prod_com WHERE id_emp = ${empId} AND id_prod = ${prodId} FOR UPDATE`;
          if (!membership) throw new Error("Produto não vinculado à empresa selecionada.");

          // 2. Separar campos de produto (ncm) e campos de grade tributária (cstIbsCbs / cClassTrib)
          const ncmChanges = changes.filter((c) => c.field === "ncm");
          const gradeChanges = changes.filter((c) => c.field === "cstIbsCbs" || c.field === "cClassTrib");
          const unsupported = changes.filter((c) => c.field !== "ncm" && c.field !== "cstIbsCbs" && c.field !== "cClassTrib");
          if (unsupported.length > 0) {
            throw new Error(`Escrita direta para o campo "${unsupported[0].field}" não possui rotina autorizada nesta versão.`);
          }

          if (expectedNcm !== undefined) {
            const [locked] = await tx`
              SELECT p.id_ncm::text AS id_ncm, COALESCE(TRIM(n.codigo), '') AS ncm
              FROM ${tx(safeSchema)}.eq_prod p
              LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm = p.id_ncm
              WHERE p.id_prod = ${prodId}
                AND EXISTS (SELECT 1 FROM ${tx(safeSchema)}.eq_prod_com c WHERE c.id_prod = p.id_prod AND c.id_emp = ${empId})
              FOR UPDATE OF p
            `;
            if (!locked || locked.ncm !== expectedNcm) throw new Error("NCM ou vínculo com a empresa alterado. Refaça a análise fiscal.");
            if (ncmChanges.length) {
              const empRows = await tx`
                SELECT DISTINCT id_emp::text AS id_emp FROM ${tx(safeSchema)}.eq_prod_com WHERE id_prod = ${prodId} ORDER BY id_emp::text ASC
              `;
              const companyIds = empRows.map((r) => String(r.id_emp));
              if (companyIds.length !== 1) {
                const liveScope = computeProductShareScopeHash(prodId, companyIds);
                if (!allowSharedProductCompanies || !authorizedProductScope || authorizedProductScope !== liveScope) {
                  throw new Error(`NCM compartilhado por várias empresas (${companyIds.join(", ")}): revisão de impacto e autorização explícita obrigatórias.`);
                }
              }
            }
          }

          // 2a. Aplicar NCM em eq_prod (nunca altera registro compartilhado em tb_ncm; apenas reaponta eq_prod.id_ncm)
          for (const ch of ncmChanges) {
            const targetCode = String(ch.afterValue || "").replace(/\D/g, "");
            if (!/^[0-9]{8}$/.test(targetCode) || /^0+$/.test(targetCode)) {
              throw new Error(`Código NCM de destino inválido ("${ch.afterValue}").`);
            }
            let [ncmRow] = await tx`
              SELECT id_ncm, valida FROM ${tx(safeSchema)}.tb_ncm
              WHERE codigo = ${targetCode}
              ORDER BY CASE WHEN COALESCE(UPPER(valida), 'NAO') = 'SIM' THEN 0 ELSE 1 END, id_ncm ASC
              LIMIT 1
            `;
            let createdTbNcmId = null;
            if (!ncmRow || String(ncmRow.valida ?? "NAO").trim().toUpperCase() !== "SIM") {
              if (!allowCreateMissingNcm || !officialNcm || officialNcm.code !== targetCode) {
                if (!ncmRow) {
                  throw new Error(`NCM ${targetCode} não encontrado na tabela tb_ncm do ANSG. Cadastre pela rotina nativa ou habilite inclusão verificada.`);
                }
                throw new Error(`NCM ${targetCode} está inativo no cadastro fiscal do ANSG (valida='NAO').`);
              }
              // Rotina nativa do Nereus para inclusão de NCM ausente em tb_ncm:
              // Requer sequence g_id_ncm e capítulo (2 dígitos) em tb_genero
              const [seqCheck] = await tx`SELECT to_regclass(${`${safeSchema}.g_id_ncm`}) IS NOT NULL AS has_seq, to_regclass(${`${safeSchema}.tb_genero`}) IS NOT NULL AS has_gen`;
              if (!seqCheck?.has_seq || !seqCheck?.has_gen) {
                throw new Error(`Rotina nativa de inclusão de NCM indisponível neste schema (sequência g_id_ncm ou tabela tb_genero ausente). Pendência bloqueada para cadastro manual no Nereus.`);
              }
              const chapter2 = targetCode.slice(0, 2);
              const [genRow] = await tx`
                SELECT id_genero FROM ${tx(safeSchema)}.tb_genero
                WHERE TRIM(codigo) = ${chapter2}
                ORDER BY id_genero ASC
                LIMIT 1
              `;
              if (!genRow?.id_genero) {
                throw new Error(`Capítulo/gênero "${chapter2}" não localizado em tb_genero para inclusão segura do NCM ${targetCode}.`);
              }
              const officialDesc = String(officialNcm.description || targetCode).trim().slice(0, 100);
              const [inserted] = await tx`
                INSERT INTO ${tx(safeSchema)}.tb_ncm (id_ncm, id_genero, id_cest, codigo, descricao, regfixo, valida, tipo_agro)
                VALUES (nextval(${`${safeSchema}.g_id_ncm`}), ${genRow.id_genero}, NULL, ${targetCode}, ${officialDesc}, 'NAO', 'SIM', NULL)
                RETURNING id_ncm, valida
              `;
              if (!inserted?.id_ncm) {
                throw new Error(`Falha ao cadastrar o NCM oficial ${targetCode} em tb_ncm.`);
              }
              ncmRow = inserted;
              createdTbNcmId = String(inserted.id_ncm);
            }
            const [currentNcm] = await tx`
              SELECT p.id_ncm::text AS id_ncm, COALESCE(TRIM(n.codigo),'') AS codigo FROM ${tx(safeSchema)}.eq_prod p
              LEFT JOIN ${tx(safeSchema)}.tb_ncm n ON n.id_ncm=p.id_ncm
              WHERE p.id_prod=${prodId} FOR UPDATE OF p
            `;
            if (String(currentNcm?.codigo ?? "") !== String(ch.beforeValue ?? "").trim()) throw new Error("NCM alterado após aprovação; gere nova proposta.");
            const res = await tx`
              UPDATE ${tx(safeSchema)}.eq_prod
              SET id_ncm = ${ncmRow.id_ncm}
              WHERE id_prod = ${prodId}
            `;
            if (res.count !== expectedRows) {
              throw new Error(`Divergência de linhas afetadas em eq_prod (${res.count} != ${expectedRows}). Rollback executado.`);
            }
            ncmAudit = {
              beforeIdNcm: currentNcm?.id_ncm ? String(currentNcm.id_ncm) : null,
              afterIdNcm: String(ncmRow.id_ncm),
              beforeCode: String(currentNcm?.codigo ?? ""),
              afterCode: targetCode,
              createdTbNcmId,
            };
            totalAffectedRows += res.count;
            expectedAffectedRows += expectedRows;
          }

          // 2b. Aplicar cstIbsCbs e/ou cClassTrib em TODAS as linhas ativas da grade tributária (fs_grade_trib_aliq)
          if (gradeChanges.length > 0) {
            const grade = await inspectGradeWithTx(tx, empId, prodId);
            if (!grade) {
              throw new Error(`Produto ${prodId} na empresa ${empId} não possui grade tributária (id_grade_trib) configurada em eq_prod_com.`);
            }
            if (grade.activeLines.length === 0) {
              throw new Error(`Grade tributária ${grade.idGradeTrib} não possui linhas ativas (ativo = 'SIM') em fs_grade_trib_aliq.`);
            }

            // Isolamento multi-empresa: nunca altera grade compartilhada por mais de uma empresa
            if (grade.sharedCompaniesCount > 1) {
              throw new Error(
                `Grade tributária ${grade.idGradeTrib} é compartilhada por ${grade.sharedCompaniesCount} empresas (${grade.sharedCompanies.join(", ")}). Gravação interrompida para preservar o isolamento entre empresas.`,
              );
            }

            if (authorizedGradeScope && (authorizedGradeScope !== grade.scopeHash || !grade.isHomogeneousNcm)) {
              throw new Error("A composição ou os valores da grade mudaram após a revisão. Gere nova proposta.");
            }
            if (safeSchema === "public" && allowSharedGrade && !authorizedGradeScope) throw new Error("A autorização da grade precisa estar vinculada ao escopo revisado.");
            // Mesmo NCM não comprova que os demais produtos tenham o mesmo tratamento fiscal.
            if (grade.sharedProductsCount > 1 && grade.isHomogeneousNcm && !allowSharedGrade) {
              throw new Error(`Grade tributária ${grade.idGradeTrib} compartilhada por ${grade.sharedProductsCount} produtos: revisão de impacto e autorização conjunta obrigatórias.`);
            }

            // Proteção de grade compartilhada por produtos heterogêneos (NCMs distintos)
            if (grade.sharedProductsCount > 1 && !grade.isHomogeneousNcm && !allowSharedGrade) {
              const sampleText = grade.sharedSample
                .slice(0, 5)
                .map((p) => `${p.id_prod} (${p.ncm || "sem NCM"} - ${p.descricao})`)
                .join("; ");
              throw new Error(
                `Grade tributária ${grade.idGradeTrib} é compartilhada por ${grade.sharedProductsCount} produtos com ${grade.distinctNcmsCount} NCMs distintos (${sampleText}). Como não há rotina automática de duplicação de grade no ERP, a escrita foi interrompida para evitar alteração indevida em outros produtos.`,
              );
            }

            const cstChange = gradeChanges.find((c) => c.field === "cstIbsCbs");
            const classTribChange = gradeChanges.find((c) => c.field === "cClassTrib");

            let targetCstRow = null;
            if (cstChange) {
              const cstCode = String(cstChange.afterValue || "").trim();
              const [foundCst] = await tx`
                SELECT id_cst_ibs_cbs::text AS id_cst_ibs_cbs, TRIM(cst) AS cst
                FROM ${tx(safeSchema)}.tb_cst_ibs_cbs
                WHERE TRIM(cst) = ${cstCode}
                ORDER BY id_cst_ibs_cbs ASC
                LIMIT 1
              `;
              if (!foundCst) {
                throw new Error(`CST IBS/CBS "${cstCode}" não localizado na tabela de referência tb_cst_ibs_cbs.`);
              }
              targetCstRow = foundCst;
            }

            let targetClassTribRow = null;
            if (classTribChange) {
              const ctCode = String(classTribChange.afterValue || "").trim();
              const [foundCt] = await tx`
                SELECT id_classtrib::text AS id_classtrib, TRIM(cst) AS cst, TRIM(classtrib) AS classtrib
                FROM ${tx(safeSchema)}.tb_classtrib
                WHERE TRIM(classtrib) = ${ctCode}
                ORDER BY id_classtrib ASC
                LIMIT 1
              `;
              if (!foundCt) {
                throw new Error(`cClassTrib "${ctCode}" não localizado na tabela de referência tb_classtrib.`);
              }
              targetClassTribRow = foundCt;
            }

            // Bloquear TODAS as linhas ativas da grade para atualização concorrente (FOR UPDATE)
            const gradeId = normalizePositiveBigIntId(grade.idGradeTrib, "Identificador da grade tributária");
            const lockedLines = await tx`
              SELECT
                a.id_grade_trib_aliq::text AS id_grade_trib_aliq,
                a.id_cst_ibs_cbs::text AS id_cst_ibs_cbs,
                COALESCE(TRIM(cb.cst), '') AS current_cst,
                a.id_classtrib::text AS id_classtrib,
                COALESCE(TRIM(ct.classtrib), '') AS current_classtrib,
                COALESCE(TRIM(ct.cst), '') AS current_classtrib_cst
              FROM ${tx(safeSchema)}.fs_grade_trib_aliq a
              LEFT JOIN ${tx(safeSchema)}.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
              LEFT JOIN ${tx(safeSchema)}.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
              WHERE a.id_grade_trib = ${gradeId}
                AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
              ORDER BY a.id_grade_trib_aliq ASC
              FOR UPDATE OF a
            `;

            const liveGrade = await inspectGradeWithTx(tx, empId, prodId);
            if (!liveGrade || liveGrade.scopeHash !== grade.scopeHash) throw new Error("Grade alterada durante a operação; transação cancelada.");
            for (const change of gradeChanges) {
              const field = change.field === "cstIbsCbs" ? "current_cst" : "current_classtrib";
              const values = [...new Set(lockedLines.map(l=>String(l[field]||"").trim()).filter(Boolean))].join(",");
              if (values !== String(change.beforeValue ?? "").trim()) throw new Error("Grade alterada após aprovação; gere nova proposta.");
            }
            const affectedLines = [];

            for (const line of lockedLines) {
              const lineAliqId = normalizePositiveBigIntId(line.id_grade_trib_aliq, "Identificador da linha da grade tributária");
              const finalCstId = targetCstRow ? targetCstRow.id_cst_ibs_cbs : line.id_cst_ibs_cbs;
              const finalCstCode = targetCstRow ? targetCstRow.cst : line.current_cst;
              const finalClassTribId = targetClassTribRow ? targetClassTribRow.id_classtrib : line.id_classtrib;
              const finalClassTribCode = targetClassTribRow ? targetClassTribRow.classtrib : line.current_classtrib;
              const finalClassTribExpectedCst = targetClassTribRow ? targetClassTribRow.cst : line.current_classtrib_cst;

              // Validar compatibilidade obrigatória CST × cClassTrib
              if (finalCstCode && finalClassTribCode && finalClassTribExpectedCst && finalCstCode !== finalClassTribExpectedCst) {
                throw new Error(
                  `Incompatibilidade tributária na linha ${line.id_grade_trib_aliq}: CST "${finalCstCode}" não é compatível com cClassTrib "${finalClassTribCode}" (esperado CST "${finalClassTribExpectedCst}"). Transação cancelada.`,
                );
              }

              const res = await tx`
                UPDATE ${tx(safeSchema)}.fs_grade_trib_aliq
                SET id_cst_ibs_cbs = ${normalizeNullableBigIntId(finalCstId, "Identificador CST IBS/CBS")},
                    id_classtrib = ${normalizeNullableBigIntId(finalClassTribId, "Identificador cClassTrib")}
                WHERE id_grade_trib_aliq = ${lineAliqId}
              `;
              if (res.count !== 1) {
                throw new Error(`Divergência de linhas afetadas em fs_grade_trib_aliq (linha ${line.id_grade_trib_aliq}: ${res.count} != 1).`);
              }

              // Verificação pós-gravação na própria transação
              const [verifyRow] = await tx`
                SELECT id_cst_ibs_cbs::text AS id_cst_ibs_cbs, id_classtrib::text AS id_classtrib
                FROM ${tx(safeSchema)}.fs_grade_trib_aliq
                WHERE id_grade_trib_aliq = ${lineAliqId}
              `;
              if (
                String(verifyRow?.id_cst_ibs_cbs ?? "") !== String(finalCstId ?? "") ||
                String(verifyRow?.id_classtrib ?? "") !== String(finalClassTribId ?? "")
              ) {
                throw new Error(`Verificação pós-gravação falhou na linha ${line.id_grade_trib_aliq} de fs_grade_trib_aliq.`);
              }

              totalAffectedRows += res.count;
              expectedAffectedRows += 1;
              affectedLines.push({
                idGradeTribAliq: line.id_grade_trib_aliq,
                idGradeTrib: grade.idGradeTrib,
                beforeCstId: line.id_cst_ibs_cbs,
                beforeCstCode: line.current_cst,
                beforeClassTribId: line.id_classtrib,
                beforeClassTribCode: line.current_classtrib,
                afterCstId: finalCstId,
                afterCstCode: finalCstCode,
                afterClassTribId: finalClassTribId,
                afterClassTribCode: finalClassTribCode,
              });
            }

            gradeAudit = {
              idGradeTrib: grade.idGradeTrib,
              gradeDescricao: grade.gradeDescricao,
              sharedProductsCount: grade.sharedProductsCount,
              sharedCompanies: grade.sharedCompanies,
              affectedLines,
            };
          }

          return {
            affectedRows: totalAffectedRows,
            expectedAffectedRows: expectedAffectedRows || expectedRows,
            gradeAudit,
            ncmAudit,
          };
        });
      } finally {
        await sql.end({ timeout: 3 }).catch(() => {});
      }
    },
  };
}
