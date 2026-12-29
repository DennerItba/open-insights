import postgres from "postgres";

function connectAnsg(connParams, { readOnly = true } = {}) {
  const ssl =
    connParams.sslMode === "require"
      ? { rejectUnauthorized: true }
      : connParams.sslMode === "prefer"
        ? "prefer"
        : false;
  return postgres({
    host: String(connParams.host || "127.0.0.1").trim(),
    port: Number(connParams.port) || 5432,
    database: String(connParams.database || "ansg").trim(),
    username: String(connParams.user || "postgres").trim(),
    password: String(connParams.password ?? ""),
    ssl,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    idle_timeout: 10,
    connection: {
      statement_timeout: 20000,
      lock_timeout: 4000,
      application_name: readOnly ? "WDTECH_FISCAL_MANAGER_RO" : "ANSETUP",
    },
  });
}

function toBigIntId(v) {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  if (!/^\d+$/.test(s)) return null;
  return s;
}

// ==================== METADADOS CAMPOS IBS/CBS ====================
const AVISO_CAMPOS_META = {
  tipo_aliquota: {
    label: "Forma de cobrança",
    explicacao:
      'Diz como a alíquota de IBS/CBS se aplica a este código (Padrão, Fixa, Uniforme ou Sem Alíquota). "Padrão" usa a alíquota normal, com a redução do código se houver; "Sem Alíquota" faz o sistema zerar IBS e CBS dos produtos com este código.',
    tipo: "text",
    critico: true,
    impacto: "Mudou a forma de cobrança deste código: o valor de IBS/CBS das próximas vendas vai mudar.",
  },
  p_red_ibs: {
    label: "Redução de alíquota IBS",
    explicacao: "Percentual de redução aplicado sobre a alíquota do IBS para produtos vinculados a este código.",
    tipo: "pct",
    critico: true,
    impacto: "Mudou o percentual de redução do IBS: o imposto calculado nas próximas vendas vai mudar.",
  },
  p_red_cbs: {
    label: "Redução de alíquota CBS",
    explicacao: "Percentual de redução aplicado sobre a alíquota da CBS para produtos vinculados a este código.",
    tipo: "pct",
    critico: true,
    impacto: "Mudou o percentual de redução da CBS: o imposto calculado nas próximas vendas vai mudar.",
  },
  cst: {
    label: "CST IBS/CBS",
    explicacao: "Código de Situação Tributária do IBS/CBS que define a natureza tributária enviada no XML.",
    tipo: "text",
    critico: true,
    impacto: "Mudou o CST IBS/CBS associado a este código: revise a tributação dos documentos fiscais.",
  },
  dt_fin_vigencia: {
    label: "Fim da vigência",
    explicacao: "Data limite em que o governo aceita este código em documentos fiscais eletrônicos.",
    tipo: "date",
    critico: true,
    impacto: "Mudou a data de fim de vigência: este código pode deixar de ser aceito pela SEFAZ.",
  },
  dfimvig: {
    label: "Fim da vigência",
    explicacao: "Data limite em que o governo aceita este código de crédito presumido.",
    tipo: "date",
    critico: true,
    impacto: "Mudou o fim de vigência deste crédito presumido: verifique se ainda é válido.",
  },
  dt_ini_vigencia: {
    label: "Início da vigência",
    explicacao: "Data a partir da qual este código passa a valer na tabela oficial do governo.",
    tipo: "date",
    critico: false,
  },
  dinivig: {
    label: "Início da vigência",
    explicacao: "Data a partir da qual este crédito presumido passa a valer na tabela oficial.",
    tipo: "date",
    critico: true,
    impacto: "Mudou o início da vigência deste crédito presumido na tabela oficial.",
  },
  dt_atualizacao: {
    label: "Data de publicação",
    explicacao: "Data em que o governo alterou este código pela última vez. Só informativo.",
    tipo: "date",
    critico: false,
  },
  nome_classtrib: {
    label: "Nome da classificação",
    explicacao: "Título resumido da classificação tributária publicado pela Receita/SVRS. Só informativo.",
    tipo: "text",
    critico: false,
  },
  descricao_classtrib: {
    label: "Descrição da classificação",
    explicacao: "Texto explicativo oficial da LC 214/2025 para este cClassTrib. Só informativo.",
    tipo: "text",
    critico: false,
  },
  descricao_cst: {
    label: "Descrição do CST",
    explicacao: "Descrição oficial do CST IBS/CBS. Só informativo.",
    tipo: "text",
    critico: false,
  },
  descricao: {
    label: "Descrição oficial",
    explicacao: "Texto oficial publicado pelo governo para este código. Só informativo.",
    tipo: "text",
    critico: false,
  },
  lc_redacao: {
    label: "Redação LC 214/25",
    explicacao: "Trecho da Lei Complementar 214/2025 vinculado a este código. Só informativo.",
    tipo: "text",
    critico: false,
  },
  lc_214_25: {
    label: "Artigo LC 214/25",
    explicacao: "Referência legal na Lei Complementar 214/2025. Só informativo.",
    tipo: "text",
    critico: false,
  },
  anexo: {
    label: "Anexo LC 214/25",
    explicacao: "Número do anexo da LC 214/2025 onde o benefício ou regra está listado.",
    tipo: "text",
    critico: false,
  },
  link: {
    label: "Link legal",
    explicacao: "Endereço oficial da legislação de referência. Só informativo.",
    tipo: "text",
    critico: false,
  },
  ind_nfe: {
    label: "Aceito em NF-e",
    explicacao: "Indica se este código pode ser usado na emissão de Nota Fiscal Eletrônica (modelo 55).",
    tipo: "bool",
    critico: true,
    impacto: "Mudou a permissão de uso em NF-e (mod. 55): verifique os produtos que usam este código.",
  },
  ind_nfce: {
    label: "Aceito em NFC-e",
    explicacao: "Indica se este código pode ser usado na emissão de Cupom Fiscal Eletrônico (modelo 65).",
    tipo: "bool",
    critico: true,
    impacto: "Mudou a permissão de uso em NFC-e (mod. 65): verifique os produtos vendidos no PDV.",
  },
  ind_cte: { label: "Aceito em CT-e", explicacao: "Diz se o código pode ser usado em CT-e.", tipo: "bool", critico: false },
  ind_cte_os: { label: "Aceito em CT-e OS", explicacao: "Diz se o código pode ser usado em CT-e Outros Serviços.", tipo: "bool", critico: false },
  ind_nfse: { label: "Aceito em NFS-e", explicacao: "Diz se o código pode ser usado em NFS-e.", tipo: "bool", critico: false },
  ind_nfse_via: { label: "Aceito em NFS-e Via", explicacao: "Diz se o código pode ser usado em NFS-e Via. Só informativo.", tipo: "bool", critico: false },
  ind_bpe: { label: "Aceito em BP-e", explicacao: "Diz se o código pode ser usado nesse documento fiscal. O Nereus não emite esse documento: só informativo.", tipo: "bool", critico: false },
  ind_bpe_ta: { label: "Aceito em BP-e TA", explicacao: "Diz se o código pode ser usado nesse documento fiscal. O Nereus não emite esse documento: só informativo.", tipo: "bool", critico: false },
  ind_bpe_tm: { label: "Aceito em BP-e TM", explicacao: "Diz se o código pode ser usado nesse documento fiscal. O Nereus não emite esse documento: só informativo.", tipo: "bool", critico: false },
  ind_nf3e: { label: "Aceito em NF3-e", explicacao: "Diz se o código pode ser usado em NF3-e. Só informativo.", tipo: "bool", critico: false },
  ind_nfcom: { label: "Aceito em NFCom", explicacao: "Diz se o código pode ser usado em NFCom. Só informativo.", tipo: "bool", critico: false },
  ind_nfgas: { label: "Aceito em NFGás", explicacao: "Diz se o código pode ser usado em NFGás. Só informativo.", tipo: "bool", critico: false },
  ind_dere: { label: "Aceito em DeRE", explicacao: "Diz se o código pode ser usado em DeRE. Só informativo.", tipo: "bool", critico: false },
  ind_nfe_abi: { label: "Aceito em NF-e ABI", explicacao: "Diz se o código pode ser usado em NF-e ABI. Só informativo.", tipo: "bool", critico: false },
  ind_gtrib_regular: {
    label: "Exige tributação regular",
    explicacao: "Obriga informar o grupo de tributação regular no XML quando a condição resolutória não for cumprida.",
    tipo: "bool",
    critico: true,
    impacto: "Mudou a exigência de grupo de tributação regular no XML para este código.",
  },
  ind_gcred_pres_oper: {
    label: "Permite crédito presumido",
    explicacao: "Indica se a operação permite destacar crédito presumido de IBS/CBS.",
    tipo: "bool",
    critico: true,
    impacto: "Mudou a permissão de crédito presumido deste código.",
  },
  ind_gmono_padrao: {
    label: "Tributação monofásica padrão",
    explicacao: "Indica se o código utiliza o grupo de tributação monofásica padrão.",
    tipo: "bool",
    critico: true,
    impacto: "Mudou o indicador de tributação monofásica padrão deste código.",
  },
  ind_mono_reten: { label: "Monofásico com retenção", explicacao: "Indica retenção de IBS/CBS em regime monofásico.", tipo: "bool", critico: true },
  ind_mono_ret: { label: "Monofásico retido anteriormente", explicacao: "Indica imposto já retido anteriormente em regime monofásico.", tipo: "bool", critico: true },
  ind_mono_dif: { label: "Monofásico com diferimento", explicacao: "Indica diferimento em operação sob regime monofásico.", tipo: "bool", critico: true },
  ind_gestorno_cred: { label: "Estorno de crédito", explicacao: "Indica obrigatoriedade do grupo de estorno de crédito.", tipo: "bool", critico: true },
  ind_gibscbs: { label: "Incide IBS/CBS", explicacao: "Define se o grupo principal de IBS e CBS deve ser gerado no XML.", tipo: "bool", critico: true },
  ind_gibscbsmono: { label: "Incide IBS/CBS Monofásico", explicacao: "Define se o CST usa o grupo de tributação monofásica.", tipo: "bool", critico: true },
  ind_gred: { label: "Permite redução de alíquota", explicacao: "Define se este CST aceita percentuais de redução.", tipo: "bool", critico: true },
  ind_gdif: { label: "Permite diferimento", explicacao: "Define se este CST aceita diferimento.", tipo: "bool", critico: true },
  ind_redutor_bc: { label: "Redutor de base de cálculo", explicacao: "Define se este CST permite redução da base de cálculo.", tipo: "bool", critico: true },
  apropriavianf: { label: "Apropriação via NF-e", explicacao: "Indica se o crédito presumido pode ser apropriado diretamente na Nota Fiscal.", tipo: "bool", critico: true },
  apropriaviaevento: { label: "Apropriação via evento", explicacao: "Indica se o crédito presumido pode ser apropriado via evento fiscal.", tipo: "bool", critico: true },
  ind_gibscredpres: { label: "Crédito presumido IBS", explicacao: "Indica se gera crédito presumido de IBS.", tipo: "bool", critico: true },
  ind_gcbscredpres: { label: "Crédito presumido CBS", explicacao: "Indica se gera crédito presumido de CBS.", tipo: "bool", critico: true },
  ind_deduzcredpres: { label: "Deduz crédito presumido", explicacao: "Indica se o crédito presumido deduz do valor do imposto devido.", tipo: "bool", critico: true },
};

const AVISO_PK_MAP = {
  tb_classtrib: "id_classtrib",
  tb_cst_ibs_cbs: "id_cst_ibs_cbs",
  tb_ccredpres: "id_ccredpres",
};

function parseJsonSeguro(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function normalizarDataIso(val) {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    if (val.getUTCHours() === 0 && val.getUTCMinutes() === 0 && val.getUTCSeconds() === 0) {
      return val.toISOString().slice(0, 10);
    }
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "string") {
    const m = val.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  return null;
}

function normalizarComparacao(val, tipo) {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date || tipo === "date") {
    const iso = normalizarDataIso(val);
    if (iso) return iso;
  }
  if (tipo === "bool") {
    if (val === true || val === 1 || val === "1" || String(val).toUpperCase() === "SIM") return 1;
    if (val === false || val === 0 || val === "0" || String(val).toUpperCase() === "NAO") return 0;
  }
  if (tipo === "pct" || typeof val === "number") {
    const n = Number(val);
    if (Number.isFinite(n)) return Number(n.toFixed(6));
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (/^-?\d+(\.\d+)?$/.test(s) && (tipo === "pct" || tipo === "bool")) {
      return Number(Number(s).toFixed(6));
    }
    return s;
  }
  return val;
}

function formatarValorAviso(val, tipo) {
  if (val === null || val === undefined || val === "") return "Não informado";
  if (val instanceof Date || tipo === "date") {
    const iso = normalizarDataIso(val);
    if (iso) return iso;
  }
  if (tipo === "bool") {
    if (val === true || val === 1 || val === "1" || String(val).toUpperCase() === "SIM") return "Sim";
    if (val === false || val === 0 || val === "0" || String(val).toUpperCase() === "NAO") return "Não";
  }
  if (tipo === "pct") {
    const n = Number(val);
    if (Number.isFinite(n)) return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  }
  return String(val).trim();
}

export function calcularMudancasDetalhe(operacao, tabela, antesRaw, depoisRaw) {
  const antes = parseJsonSeguro(antesRaw) || {};
  const depois = parseJsonSeguro(depoisRaw) || {};
  const pkCol = AVISO_PK_MAP[tabela];
  const mudancas = [];

  if (operacao === "I") {
    const chavesDestaque =
      tabela === "tb_classtrib"
        ? ["cst", "tipo_aliquota", "p_red_ibs", "p_red_cbs", "nome_classtrib", "dt_ini_vigencia"]
        : tabela === "tb_cst_ibs_cbs"
          ? ["cst", "descricao", "ind_gibscbs", "ind_gred", "ind_gdif"]
          : ["ccredpres", "descricao", "dinivig", "apropriavianf", "apropriaviaevento"];

    for (const campo of chavesDestaque) {
      if (depois[campo] === undefined || depois[campo] === null || depois[campo] === "") continue;
      const meta = AVISO_CAMPOS_META[campo] || {
        label: campo,
        explicacao: "Novo campo incluído pela tabela oficial do governo.",
        tipo: "text",
        critico: false,
      };
      mudancas.push({
        campo,
        label: meta.label,
        explicacao: meta.explicacao,
        antes: "Novo código",
        agora: formatarValorAviso(depois[campo], meta.tipo),
        critico: false,
      });
    }
    return mudancas;
  }

  for (const campo of Object.keys(depois)) {
    if (campo === pkCol) continue;
    const meta = AVISO_CAMPOS_META[campo] || {
      label: campo,
      explicacao: "Campo atualizado a partir da publicação oficial do governo.",
      tipo: campo.startsWith("ind_") ? "bool" : "text",
      critico: false,
    };

    const vAntesNorm = normalizarComparacao(antes[campo], meta.tipo);
    const vDepoisNorm = normalizarComparacao(depois[campo], meta.tipo);
    if (vAntesNorm === vDepoisNorm) continue;

    if (
      (campo === "descricao" || campo === "nome_classtrib" || campo === "descricao_classtrib") &&
      typeof vAntesNorm === "string" &&
      typeof vDepoisNorm === "string" &&
      vAntesNorm.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() ===
        vDepoisNorm.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    ) {
      continue;
    }

    mudancas.push({
      campo,
      label: meta.label,
      explicacao: meta.explicacao,
      antes: formatarValorAviso(antes[campo], meta.tipo),
      agora: formatarValorAviso(depois[campo], meta.tipo),
      critico: !!meta.critico,
      impacto: meta.impacto || null,
    });
  }
  return mudancas;
}

function tituloTabelaAviso(tabela, codigo) {
  if (tabela === "tb_classtrib") return `cClassTrib ${codigo}`;
  if (tabela === "tb_cst_ibs_cbs") return `CST IBS/CBS ${codigo}`;
  if (tabela === "tb_ccredpres") return `cCredPres ${codigo}`;
  return `${tabela} ${codigo}`;
}

function resumirUsoTexto(uso) {
  if (!uso || uso.itens.length === 0) return "";
  const partes = [];
  if (uso.cfgCount > 0) partes.push(`${uso.cfgCount} ${uso.cfgCount === 1 ? "configuração" : "configurações"}`);
  if (uso.empCount > 0) partes.push(`${uso.empCount} ${uso.empCount === 1 ? "empresa" : "empresas"}`);
  if (uso.gradeCount > 0) partes.push(`${uso.gradeCount} ${uso.gradeCount === 1 ? "grade" : "grades"}`);
  return partes.join(", ");
}

export function validarGtinGs1(raw) {
  const s = String(raw || "").trim();
  if (!s || /^SEM\s*GTIN$/i.test(s)) {
    return { valido: false, motivo: "VAZIO", detalhe: "Campo EAN vazio ou SEM GTIN gravado na tabela de códigos." };
  }
  if (!/^\d+$/.test(s)) {
    return { valido: false, motivo: "CARACTERE_INVALIDO", detalhe: "Contém letras ou símbolos (não é código de barras GS1)." };
  }
  if (/^0+$/.test(s)) {
    return { valido: false, motivo: "ZEROS", detalhe: "Código preenchido apenas com zeros." };
  }
  if (![8, 12, 13, 14].includes(s.length)) {
    return {
      valido: false,
      motivo: "TAMANHO_INVALIDO",
      detalhe: `Possui ${s.length} dígito(s); GTIN oficial exige 8, 12, 13 ou 14 dígitos.`,
    };
  }
  if (/^(2\d{12}|2\d{7})$/.test(s)) {
    return {
      valido: false,
      motivo: "USO_INTERNO_PREFIXO_2",
      detalhe: "Prefixo 2 é reservado para balança/uso interno; SEFAZ rejeita na tag <cEAN>.",
    };
  }
  const digits = s.split("").map(Number);
  const atual = digits[digits.length - 1];
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 2; i >= 0; i--) {
    sum += digits[i] * weight;
    weight = weight === 3 ? 1 : 3;
  }
  const esperado = (10 - (sum % 10)) % 10;
  if (esperado !== atual) {
    return {
      valido: false,
      motivo: "DV_INVALIDO",
      detalhe: `Dígito verificador inválido (atual ${atual}, esperado ${esperado}). Conferir na embalagem ou NF-e de compra.`,
      dvAtual: atual,
      dvEsperado: esperado,
    };
  }
  return { valido: true, motivo: "VALIDO", detalhe: "GTIN GS1 válido." };
}

function ehApenasNomenclaturaSvrs(mudancas) {
  const criticas = mudancas.filter((m) => m.critico);
  if (criticas.length !== 1) return false;
  const c = criticas[0];
  if (c.campo !== "tipo_aliquota") return false;
  const a = String(c.antes || "").trim().toLowerCase();
  const d = String(c.agora || "").trim().toLowerCase();
  return d.endsWith(`- ${a}`) || d.endsWith(` ${a}`);
}

async function montarMapaUsoIbsCbs(tx, empId) {
  const [cfgs, empPars, grades, empresas] = await Promise.all([
    tx`
      SELECT ct.id_config_trib, ct.descricao, ct.ativo,
             ct.id_classtrib, ct.id_classtrib_reg,
             ct.id_cst_ibs_cbs, ct.id_cst_ibs_cbs_reg,
             ct.id_ccredpres
      FROM public.fs_config_trib ct
      ORDER BY ct.id_config_trib ASC
    `.catch(() => []),
    tx`
      SELECT p.id_emp, e.razao, e.fantasia,
             p.id_classtrib, p.id_classtrib_reg,
             p.id_cst_ibs_cbs, p.id_cst_ibs_cbs_reg,
             p.id_ccredpres
      FROM public.cg_emp_par p
      JOIN public.cg_emp e ON e.id_emp = p.id_emp
      WHERE UPPER(BTRIM(COALESCE(e.ativo::text, 'SIM'))) IN ('SIM', 'ATIVO', 'S', '1', 'TRUE', 'T')
      ORDER BY p.id_emp ASC
    `.catch(() => []),
    tx`
      SELECT a.id_classtrib, a.id_cst_ibs_cbs, a.id_ccredpres,
             COUNT(DISTINCT a.id_grade_trib)::int AS qtd_grades,
             COUNT(DISTINCT c.id_prod)::int AS qtd_produtos
      FROM public.fs_grade_trib_aliq a
      LEFT JOIN public.eq_prod_com c ON c.id_grade_trib = a.id_grade_trib AND c.id_emp = ${empId}
      WHERE a.ativo = 'SIM'
        AND (a.id_classtrib IS NOT NULL OR a.id_cst_ibs_cbs IS NOT NULL OR a.id_ccredpres IS NOT NULL)
      GROUP BY a.id_classtrib, a.id_cst_ibs_cbs, a.id_ccredpres
    `.catch(() => []),
    tx`
      SELECT id_emp, razao, fantasia
      FROM public.cg_emp
      WHERE UPPER(BTRIM(COALESCE(ativo::text, 'SIM'))) IN ('SIM', 'ATIVO', 'S', '1', 'TRUE', 'T')
    `.catch(() => []),
  ]);

  const empMap = new Map(empresas.map((e) => [String(e.id_emp), e.razao || e.fantasia || `Empresa ${e.id_emp}`]));
  const usoPorChave = new Map();

  const addUso = (tabela, idReg, item, counters) => {
    if (!idReg) return;
    const key = `${tabela}:${String(idReg)}`;
    if (!usoPorChave.has(key)) {
      usoPorChave.set(key, { itens: [], cfgCount: 0, empCount: 0, gradeCount: 0, prodCount: 0 });
    }
    const b = usoPorChave.get(key);
    b.itens.push(item);
    if (counters.cfg) b.cfgCount += counters.cfg;
    if (counters.emp) b.empCount += counters.emp;
    if (counters.grade) b.gradeCount += counters.grade;
    if (counters.prod) b.prodCount += counters.prod;
  };

  for (const c of cfgs) {
    const baseItem = {
      tipo: "CONFIG_TRIB",
      id: String(c.id_config_trib),
      titulo: `Configuração tributária ${c.id_config_trib} - ${c.descricao || "Sem descrição"}${c.ativo === false ? " (Inativa)" : ""}`,
      ativo: c.ativo !== false,
      acaoModule: "atualizacao-massa",
    };
    const seen = new Set();
    for (const [tb, val] of [
      ["tb_classtrib", c.id_classtrib],
      ["tb_classtrib", c.id_classtrib_reg],
      ["tb_cst_ibs_cbs", c.id_cst_ibs_cbs],
      ["tb_cst_ibs_cbs", c.id_cst_ibs_cbs_reg],
      ["tb_ccredpres", c.id_ccredpres],
    ]) {
      if (!val) continue;
      const k = `${tb}:${val}`;
      if (seen.has(k)) continue;
      seen.add(k);
      addUso(tb, val, baseItem, { cfg: 1 });
    }
  }

  for (const p of empPars) {
    const nomeEmp = empMap.get(String(p.id_emp)) || p.razao || p.fantasia || `Empresa ${p.id_emp}`;
    const baseItem = {
      tipo: "EMPRESA_PARAM",
      id: String(p.id_emp),
      titulo: `Parâmetros da empresa ${p.id_emp} - ${nomeEmp}`,
      ativo: true,
      acaoModule: "configuracoes",
    };
    const seen = new Set();
    for (const [tb, val] of [
      ["tb_classtrib", p.id_classtrib],
      ["tb_classtrib", p.id_classtrib_reg],
      ["tb_cst_ibs_cbs", p.id_cst_ibs_cbs],
      ["tb_cst_ibs_cbs", p.id_cst_ibs_cbs_reg],
      ["tb_ccredpres", p.id_ccredpres],
    ]) {
      if (!val) continue;
      const k = `${tb}:${val}`;
      if (seen.has(k)) continue;
      seen.add(k);
      addUso(tb, val, baseItem, { emp: 1 });
    }
  }

  const gradeAgg = new Map();
  for (const g of grades) {
    const qg = Number(g.qtd_grades || 0);
    const qp = Number(g.qtd_produtos || 0);
    for (const [tb, val] of [
      ["tb_classtrib", g.id_classtrib],
      ["tb_cst_ibs_cbs", g.id_cst_ibs_cbs],
      ["tb_ccredpres", g.id_ccredpres],
    ]) {
      if (!val) continue;
      const k = `${tb}:${val}`;
      const cur = gradeAgg.get(k) || { tb, val, qg: 0, qp: 0 };
      cur.qg += qg;
      cur.qp += qp;
      gradeAgg.set(k, cur);
    }
  }
  for (const v of gradeAgg.values()) {
    if (v.qg <= 0) continue;
    addUso(
      v.tb,
      v.val,
      {
        tipo: "GRADE_TRIB",
        id: String(v.val),
        titulo: `Grades tributárias ativas: ${v.qg} grade(s) • ${v.qp} produto(s) na empresa ${empId}`,
        ativo: true,
        acaoModule: "atualizacao-massa",
      },
      { grade: v.qg, prod: v.qp },
    );
  }

  return usoPorChave;
}

// ==================== 1. CENTRAL DE AVISOS ====================
export async function getCentralAvisos(connParams, { aba = "abertos", q = "" } = {}) {
  const empId = Number(connParams.companyId) || 1;
  const abaFiltro = String(aba || "abertos").toLowerCase();
  const termo = String(q || "").trim().toLowerCase();

  const sql = connectAnsg(connParams, { readOnly: true });
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const [latestAtuRows, detRows, cgAvisoRows, ncmInvRows, mapaUso] = await Promise.all([
        tx`
          SELECT id_tab_ibscbs_atu, dt_hr_consulta, dt_hr_publicacao, sucesso, estrutura, mensagem
          FROM public.fs_tab_ibscbs_atu
          ORDER BY id_tab_ibscbs_atu DESC
          LIMIT 1
        `.catch(() => []),
        tx`
          SELECT d.id_tab_ibscbs_atu_det, d.id_tab_ibscbs_atu, d.tabela, d.codigo, d.id_registro,
                 d.operacao, d.dados_antes, d.dados_depois, d.situacao, d.manter_anterior,
                 d.dt_hr_resolucao, d.obs_resolucao,
                 a.dt_hr_consulta, a.dt_hr_publicacao
          FROM public.fs_tab_ibscbs_atu_det d
          JOIN public.fs_tab_ibscbs_atu a ON a.id_tab_ibscbs_atu = d.id_tab_ibscbs_atu
          WHERE d.situacao IN ('A', 'E')
             OR (d.situacao = 'R' AND COALESCE(d.dt_hr_resolucao, a.dt_hr_consulta) >= NOW() - INTERVAL '90 days')
          ORDER BY d.id_tab_ibscbs_atu_det DESC
          LIMIT 600
        `.catch(() => []),
        tx`
          SELECT id_aviso, id_emp, origem, chave, titulo, texto, gravidade,
                 dt_hr_criacao, dt_hr_atualizacao, situacao, dt_hr_resolucao, obs_resolucao
          FROM public.cg_aviso
          WHERE (id_emp IS NULL OR id_emp = ${empId})
            AND (situacao IN ('A', 'E') OR (situacao = 'R' AND COALESCE(dt_hr_resolucao, dt_hr_criacao) >= NOW() - INTERVAL '90 days'))
          ORDER BY id_aviso DESC
          LIMIT 200
        `.catch(() => []),
        tx`
          SELECT p.id_prod, p.descricao, n.codigo AS ncm
          FROM public.eq_prod p
          JOIN public.eq_prod_com c ON c.id_prod = p.id_prod AND c.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO' AND n.valida = 'NAO'
          ORDER BY p.id_prod DESC
          LIMIT 15
        `.catch(() => []),
        montarMapaUsoIbsCbs(tx, empId),
      ]);

      const estadosSinteticos = new Map();
      const avisosNativos = [];
      for (const a of cgAvisoRows) {
        if (a.origem === "WDTECH_CENTRAL" && a.chave) estadosSinteticos.set(a.chave, a);
        else avisosNativos.push(a);
      }

      const todosAvisos = [];

      // 1. Estrutura da tabela oficial
      const latestAtu = latestAtuRows[0] || null;
      if (latestAtu && latestAtu.estrutura) {
        const camposEst = parseJsonSeguro(latestAtu.estrutura);
        if (Array.isArray(camposEst) && camposEst.length > 0) {
          const avisoId = `estrutura:${latestAtu.id_tab_ibscbs_atu}`;
          const estPersist = estadosSinteticos.get(avisoId);
          const situacao = estPersist?.situacao || "A";
          todosAvisos.push({
            id: avisoId,
            origem: "ESTRUTURA",
            tabela: "fs_tab_ibscbs_atu",
            codigo: "ESTRUTURA",
            titulo: "Estrutura da tabela oficial",
            resumo: `${camposEst.length} campo(s) diferente(s) do esperado`,
            badge: "Ação",
            exigeAcao: true,
            situacao,
            categoria: situacao === "R" ? "resolvidos" : situacao === "E" ? "espera" : "abertos",
            dataEvento: latestAtu.dt_hr_consulta,
            dataPublicacao: latestAtu.dt_hr_publicacao,
            dataResolucao: estPersist?.dt_hr_resolucao || null,
            obsResolucao: estPersist?.obs_resolucao || null,
            alertaImpacto:
              "A publicação oficial da Receita/SVRS trouxe novos campos ainda não mapeados na estrutura local. As tabelas foram importadas normalmente, mas recomenda-se revisar se há atualização do ERP.",
            mudancas: camposEst.map((c) => ({
              campo: `${c.nivel}.${c.chave}`,
              label: `${c.nivel} • ${c.chave}`,
              explicacao:
                c.tipo === "N"
                  ? "Campo novo presente no JSON oficial da SVRS que ainda não possui coluna correspondente no banco local."
                  : "Diferença estrutural detectada entre o layout oficial e a tabela local.",
              antes: c.coluna ? `Coluna ${c.coluna}` : "Não existia",
              agora: c.tipo === "N" ? "Novo campo oficial" : String(c.tipo || "Alterado"),
              critico: true,
            })),
            ondeUsado: [
              {
                tipo: "TABELA_OFICIAL",
                id: String(latestAtu.id_tab_ibscbs_atu),
                titulo: "Sincronização oficial IBS/CBS (tb_cst_ibs_cbs, tb_classtrib, tb_ccredpres)",
                ativo: true,
                acaoModule: "simulacao-tributaria",
                acaoFiltro: "",
              },
            ],
            usoResumo: "",
            podeReverter: false,
            manterAnterior: false,
          });
        }
      }

      // 2. Produtos ativos com NCM inválido
      if (ncmInvRows.length > 0) {
        const avisoId = `ncm_inv:${empId}`;
        const estPersist = estadosSinteticos.get(avisoId);
        const situacao = estPersist?.situacao || "A";
        todosAvisos.push({
          id: avisoId,
          origem: "NCM_INVALIDO",
          tabela: "tb_ncm",
          codigo: "NCM",
          titulo: "Produtos ativos com NCM inválido",
          resumo: `${ncmInvRows.length}+ produto(s) ativo(s) com NCM rejeitado pela SEFAZ`,
          badge: "Ação",
          exigeAcao: true,
          situacao,
          categoria: situacao === "R" ? "resolvidos" : situacao === "E" ? "espera" : "abertos",
          dataEvento: new Date().toISOString(),
          dataPublicacao: null,
          dataResolucao: estPersist?.dt_hr_resolucao || null,
          obsResolucao: estPersist?.obs_resolucao || null,
          alertaImpacto: "Produtos com NCM inválido no banco ANSG podem gerar rejeição na emissão de NF-e e NFC-e.",
          mudancas: ncmInvRows.slice(0, 10).map((p) => ({
            campo: String(p.id_prod),
            label: `Produto ${p.id_prod} - ${p.descricao}`,
            explicacao: "NCM vigente marcado como INVÁLIDO na tabela tb_ncm.",
            antes: `NCM ${p.ncm}`,
            agora: "Requer atualização",
            critico: true,
          })),
          ondeUsado: ncmInvRows.slice(0, 8).map((p) => ({
            tipo: "PRODUTOS_NCM",
            id: String(p.id_prod),
            titulo: `Produto ${p.id_prod} - ${p.descricao} (NCM ${p.ncm})`,
            ativo: true,
            acaoModule: "correcao-ncm",
            acaoFiltro: String(p.id_prod),
          })),
          usoResumo: `${ncmInvRows.length}+ produto(s)`,
          podeReverter: false,
          manterAnterior: false,
        });
      }

      // 3. Alterações IBS/CBS em fs_tab_ibscbs_atu_det
      for (const d of detRows) {
        const mudancas = calcularMudancasDetalhe(d.operacao, d.tabela, d.dados_antes, d.dados_depois);
        const uso = mapaUso.get(`${d.tabela}:${String(d.id_registro)}`) || {
          itens: [],
          cfgCount: 0,
          empCount: 0,
          gradeCount: 0,
          prodCount: 0,
        };
        const mudancaCritica = mudancas.find((m) => m.critico) || null;
        const emUso = uso.itens.length > 0;
        const exigeAcao = (!!mudancaCritica && emUso) || (d.operacao === "D" && emUso);

        let resumo = "";
        if (d.operacao === "I") {
          const dep = parseJsonSeguro(d.dados_depois) || {};
          resumo = `Novo código oficial${dep.nome_classtrib ? `: ${String(dep.nome_classtrib).slice(0, 70)}` : ""}`;
        } else if (mudancaCritica) {
          resumo = `${mudancaCritica.label}: de ${mudancaCritica.antes} para ${mudancaCritica.agora}`;
        } else if (mudancas.length > 0) {
          resumo = `${mudancas[0].label}: de ${mudancas[0].antes} para ${mudancas[0].agora}`;
        } else {
          resumo = "Atualização textual/metadados na tabela oficial";
        }

        const situacao = d.situacao || "A";
        const categoria =
          situacao === "R" ? "resolvidos" : situacao === "E" ? "espera" : exigeAcao ? "abertos" : "informativos";

        todosAvisos.push({
          id: `det:${d.id_tab_ibscbs_atu_det}`,
          origem: "IBSCBS_DET",
          tabela: d.tabela,
          codigo: String(d.codigo || ""),
          idRegistro: String(d.id_registro || ""),
          operacao: d.operacao,
          titulo: tituloTabelaAviso(d.tabela, d.codigo),
          resumo,
          badge: exigeAcao ? "Ação" : "Informativo",
          exigeAcao,
          situacao,
          categoria,
          dataEvento: d.dt_hr_consulta,
          dataPublicacao: d.dt_hr_publicacao,
          dataResolucao: d.dt_hr_resolucao || null,
          obsResolucao: d.obs_resolucao || null,
          alertaImpacto: mudancaCritica
            ? mudancaCritica.impacto || `Alteração em "${mudancaCritica.label}": verifique o impacto no cálculo de IBS/CBS.`
            : null,
          mudancas,
          ondeUsado: uso.itens.map((u) => ({ ...u, acaoFiltro: String(d.codigo || "") })),
          usoResumo: resumirUsoTexto(uso),
          podeReverter: d.operacao === "U" && !d.manter_anterior && !!d.dados_antes && !!AVISO_PK_MAP[d.tabela],
          manterAnterior: d.manter_anterior === true,
        });
      }

      // 4. Avisos nativos cg_aviso
      for (const a of avisosNativos) {
        const exigeAcao = /^(A|C|E|CRIT|ALTO|ACAO)/i.test(String(a.gravidade || ""));
        const situacao = a.situacao || "A";
        const categoria =
          situacao === "R" ? "resolvidos" : situacao === "E" ? "espera" : exigeAcao ? "abertos" : "informativos";
        todosAvisos.push({
          id: `aviso:${a.id_aviso}`,
          origem: "CG_AVISO",
          tabela: "cg_aviso",
          codigo: String(a.chave || a.id_aviso),
          titulo: a.titulo || "Aviso do sistema",
          resumo: String(a.texto || "").slice(0, 90),
          badge: exigeAcao ? "Ação" : "Informativo",
          exigeAcao,
          situacao,
          categoria,
          dataEvento: a.dt_hr_atualizacao || a.dt_hr_criacao,
          dataPublicacao: null,
          dataResolucao: a.dt_hr_resolucao || null,
          obsResolucao: a.obs_resolucao || null,
          alertaImpacto: exigeAcao ? a.texto : null,
          mudancas: a.texto
            ? [{ campo: "mensagem", label: a.origem || "Detalhes", explicacao: a.texto, antes: "-", agora: a.gravidade || "Aviso", critico: exigeAcao }]
            : [],
          ondeUsado: [],
          usoResumo: "",
          podeReverter: false,
          manterAnterior: false,
        });
      }

      const contadores = {
        abertos: todosAvisos.filter((x) => x.categoria === "abertos").length,
        exigemAcao: todosAvisos.filter((x) => x.categoria === "abertos" && x.exigeAcao).length,
        informativos: todosAvisos.filter((x) => x.categoria === "informativos").length,
        espera: todosAvisos.filter((x) => x.categoria === "espera").length,
        resolvidos: todosAvisos.filter((x) => x.categoria === "resolvidos").length,
      };

      let filtrados = abaFiltro === "todos" ? todosAvisos : todosAvisos.filter((x) => x.categoria === abaFiltro);
      if (termo) {
        filtrados = filtrados.filter(
          (x) =>
            x.titulo.toLowerCase().includes(termo) ||
            x.codigo.toLowerCase().includes(termo) ||
            x.resumo.toLowerCase().includes(termo) ||
            (x.alertaImpacto || "").toLowerCase().includes(termo) ||
            x.mudancas.some(
              (m) =>
                m.label.toLowerCase().includes(termo) ||
                m.antes.toLowerCase().includes(termo) ||
                m.agora.toLowerCase().includes(termo),
            ) ||
            x.ondeUsado.some((u) => u.titulo.toLowerCase().includes(termo)),
        );
      }

      filtrados.sort((a, b) => {
        if (a.origem === "ESTRUTURA" && b.origem !== "ESTRUTURA") return -1;
        if (b.origem === "ESTRUTURA" && a.origem !== "ESTRUTURA") return 1;
        if (a.exigeAcao !== b.exigeAcao) return a.exigeAcao ? -1 : 1;
        if (a.ondeUsado.length !== b.ondeUsado.length) return b.ondeUsado.length - a.ondeUsado.length;
        return new Date(b.dataEvento || 0).getTime() - new Date(a.dataEvento || 0).getTime();
      });

      return {
        sucesso: true,
        atualizadoEm: new Date().toISOString(),
        ultimaSyncOficial: latestAtu?.dt_hr_consulta || null,
        contadores,
        avisos: filtrados.slice(0, 250),
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function updateAvisoStatus(connParams, { id, situacao, obs = null }) {
  const avisoId = String(id || "").trim();
  const sit = String(situacao || "").trim().toUpperCase();
  const empId = Number(connParams.companyId) || 1;
  if (!["A", "E", "R"].includes(sit)) {
    throw new Error("Situação inválida. Use A (Aberto), E (Em espera) ou R (Resolvido).");
  }

  const sql = connectAnsg(connParams, { readOnly: false });
  try {
    return await sql.begin(async (tx) => {
      await tx`SET LOCAL application_name = 'ANSETUP'`;

      if (avisoId.startsWith("det:")) {
        const detId = toBigIntId(avisoId.slice(4));
        if (!detId) throw new Error("ID de detalhe inválido.");
        const updated = await tx`
          UPDATE public.fs_tab_ibscbs_atu_det
          SET situacao = ${sit},
              dt_hr_resolucao = CASE WHEN ${sit} = 'R' THEN NOW() ELSE NULL END,
              obs_resolucao = COALESCE(${obs}, obs_resolucao)
          WHERE id_tab_ibscbs_atu_det = ${detId}::bigint
          RETURNING id_tab_ibscbs_atu_det
        `;
        if (updated.length === 0) throw new Error("Aviso não encontrado em fs_tab_ibscbs_atu_det.");
      } else if (avisoId.startsWith("aviso:")) {
        const numId = toBigIntId(avisoId.slice(6));
        if (!numId) throw new Error("ID de aviso inválido.");
        await tx`
          UPDATE public.cg_aviso
          SET situacao = ${sit},
              dt_hr_atualizacao = NOW(),
              dt_hr_resolucao = CASE WHEN ${sit} = 'R' THEN NOW() ELSE NULL END,
              obs_resolucao = COALESCE(${obs}, obs_resolucao)
          WHERE id_aviso = ${numId}::bigint
        `;
      } else if (avisoId.startsWith("estrutura:") || avisoId.startsWith("ncm_inv:")) {
        const ex = await tx`
          SELECT id_aviso FROM public.cg_aviso
          WHERE origem = 'WDTECH_CENTRAL' AND chave = ${avisoId}
          LIMIT 1
        `;
        if (ex.length > 0) {
          await tx`
            UPDATE public.cg_aviso
            SET situacao = ${sit},
                dt_hr_atualizacao = NOW(),
                dt_hr_resolucao = CASE WHEN ${sit} = 'R' THEN NOW() ELSE NULL END,
                obs_resolucao = COALESCE(${obs}, obs_resolucao)
            WHERE id_aviso = ${ex[0].id_aviso}
          `;
        } else {
          const [{ nid }] = await tx`SELECT COALESCE(MAX(id_aviso), 0) + 1 AS nid FROM public.cg_aviso`;
          const titulo = avisoId.startsWith("estrutura:") ? "Estrutura da tabela oficial" : "Produtos ativos com NCM inválido";
          const texto = obs || "Status atualizado pela Central de Avisos WDTECH Fiscal Manager";
          await tx`
            INSERT INTO public.cg_aviso
              (id_aviso, id_emp, origem, chave, titulo, texto, gravidade, dt_hr_criacao, dt_hr_atualizacao, situacao, dt_hr_resolucao, obs_resolucao)
            VALUES
              (${nid}, ${empId}, 'WDTECH_CENTRAL', ${avisoId}, ${titulo}, ${texto}, 'A', NOW(), NOW(), ${sit},
               CASE WHEN ${sit} = 'R' THEN NOW() ELSE NULL END, ${obs})
          `;
        }
      } else {
        throw new Error("Formato de ID de aviso não suportado.");
      }

      const rotulo = sit === "R" ? "resolvido" : sit === "E" ? "colocado em espera" : "reaberto";
      return { sucesso: true, id: avisoId, situacao: sit, mensagem: `Aviso marcado como ${rotulo} no banco ANSG!` };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function revertAvisoVersion(connParams, { id, dryRun = true }) {
  const avisoId = String(id || "").trim();
  if (!avisoId.startsWith("det:")) {
    throw new Error("Apenas alterações de tabelas IBS/CBS podem ser revertidas.");
  }
  const detId = toBigIntId(avisoId.slice(4));
  if (!detId) throw new Error("ID inválido.");

  const sql = connectAnsg(connParams, { readOnly: Boolean(dryRun) });
  try {
    return await sql.begin(async (tx) => {
      if (dryRun) await tx`SET TRANSACTION READ ONLY`;
      else await tx`SET LOCAL application_name = 'ANSETUP'`;

      const detRows = await tx`
        SELECT id_tab_ibscbs_atu_det, tabela, codigo, id_registro, operacao, dados_antes, dados_depois, manter_anterior
        FROM public.fs_tab_ibscbs_atu_det
        WHERE id_tab_ibscbs_atu_det = ${detId}::bigint
      `;
      if (detRows.length === 0) throw new Error("Registro de alteração não encontrado.");
      const det = detRows[0];
      const pkCol = AVISO_PK_MAP[det.tabela];
      if (!pkCol) throw new Error(`Tabela "${det.tabela}" não suportada para reversão automática.`);
      if (det.operacao !== "U") throw new Error("Apenas alterações de atualização possuem versão anterior.");

      const dadosAntes = parseJsonSeguro(det.dados_antes);
      if (!dadosAntes || typeof dadosAntes !== "object") {
        throw new Error("Snapshot da versão anterior indisponível neste registro.");
      }

      const colRows = await tx`
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${det.tabela}
      `;
      const colunasValidas = new Set(colRows.map((r) => r.column_name));

      const atualRows = await tx`SELECT * FROM ${tx(`public.${det.tabela}`)} WHERE ${tx(pkCol)} = ${det.id_registro}`;
      if (atualRows.length === 0) throw new Error(`Registro ${det.id_registro} não encontrado em ${det.tabela}.`);
      const atual = atualRows[0];

      const camposParaRestaurar = [];
      const patchObj = {};

      for (const [col, valAntes] of Object.entries(dadosAntes)) {
        if (col === pkCol || !colunasValidas.has(col)) continue;
        const meta = AVISO_CAMPOS_META[col] || { label: col, tipo: col.startsWith("ind_") ? "bool" : "text" };
        if (normalizarComparacao(atual[col], meta.tipo) === normalizarComparacao(valAntes, meta.tipo)) continue;
        camposParaRestaurar.push({
          campo: col,
          label: meta.label,
          atual: formatarValorAviso(atual[col], meta.tipo),
          restaurado: formatarValorAviso(valAntes, meta.tipo),
        });
        patchObj[col] = valAntes;
      }

      if (dryRun) {
        return {
          sucesso: true,
          simulacao: true,
          tabela: det.tabela,
          codigo: det.codigo,
          camposParaRestaurar,
          mensagem:
            camposParaRestaurar.length > 0
              ? `${camposParaRestaurar.length} campo(s) serão restaurados para a versão anterior em ${det.tabela}.`
              : "O registro no banco já está igual à versão anterior.",
        };
      }

      if (Object.keys(patchObj).length > 0) {
        await tx`UPDATE ${tx(`public.${det.tabela}`)} SET ${tx(patchObj)} WHERE ${tx(pkCol)} = ${det.id_registro}`;
      }

      await tx`
        UPDATE public.fs_tab_ibscbs_atu_det
        SET manter_anterior = true,
            situacao = 'R',
            dt_hr_resolucao = NOW(),
            obs_resolucao = 'Revertido para versão anterior via WDTECH Fiscal Manager'
        WHERE id_tab_ibscbs_atu_det = ${detId}::bigint
      `;

      return {
        sucesso: true,
        simulacao: false,
        tabela: det.tabela,
        codigo: det.codigo,
        camposRestaurados: camposParaRestaurar.length,
        mensagem: `${tituloTabelaAviso(det.tabela, det.codigo)} revertido para a versão anterior com sucesso (${camposParaRestaurar.length} campo(s))!`,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

// ==================== 2. SANEAMENTO & AUDITORIA (EAN + DIVERGÊNCIAS) ====================
async function buscarSugestoesEanCompra(tx, prodIds) {
  if (!Array.isArray(prodIds) || prodIds.length === 0) return new Map();
  const rows = await tx`
    SELECT id_prod, ean13
    FROM public.mv_ldcto_prod
    WHERE id_prod = ANY(${prodIds}::bigint[])
      AND ean13 IS NOT NULL
      AND length(trim(ean13)) IN (8, 12, 13, 14)
    ORDER BY id_ldcto_prod DESC
  `.catch(() => []);

  const mapa = new Map();
  for (const r of rows) {
    const pid = String(r.id_prod);
    if (mapa.has(pid)) continue;
    const cand = String(r.ean13 || "").trim();
    if (validarGtinGs1(cand).valido) mapa.set(pid, cand);
  }
  return mapa;
}

export async function getSaneamentoAuditoria(connParams, { motivo = "", q = "" } = {}) {
  const empId = Number(connParams.companyId) || 1;
  const motivoFiltro = String(motivo || "").trim().toUpperCase();
  const termo = String(q || "").trim().toLowerCase();

  const sql = connectAnsg(connParams, { readOnly: true });
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const [empRows, prodsRows, bloqNfceRows, detAbertosRows, cfgsRows, semIbsRows] = await Promise.all([
        tx`
          SELECT e.id_emp, e.razao, e.fantasia, e.cnpj, e.crt,
                 par.id_cst_ibs_cbs, cb.cst AS padrao_cst, cb.descricao AS padrao_cst_desc,
                 par.id_classtrib, ct.classtrib AS padrao_classtrib, ct.nome_classtrib AS padrao_classtrib_nome
          FROM public.cg_emp e
          LEFT JOIN public.cg_emp_par par ON par.id_emp = e.id_emp
          LEFT JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = par.id_cst_ibs_cbs
          LEFT JOIN public.tb_classtrib ct ON ct.id_classtrib = par.id_classtrib
          WHERE e.id_emp = ${empId}
          LIMIT 1
        `.catch(() => []),
        tx`
          SELECT p.id_prod, p.descricao, COALESCE(p.cd_auxiliar, '') AS cd_auxiliar,
                 COALESCE(n.codigo, '') AS ncm, COALESCE(g.sigla, '') AS grade_sigla,
                 COALESCE((
                   SELECT json_agg(json_build_object('id', e.id_prod_ean, 'ean13', e.ean13) ORDER BY e.id_prod_ean ASC)
                   FROM public.eq_prod_ean e WHERE e.id_prod = p.id_prod
                 ), '[]'::json) AS eans
          FROM public.eq_prod p
          JOIN public.eq_prod_com c ON c.id_prod = p.id_prod AND c.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
          LEFT JOIN public.fs_grade_trib g ON g.id_grade_trib = c.id_grade_trib
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
          ORDER BY p.id_prod ASC
        `,
        tx`
          SELECT g.id_grade_trib, g.sigla, g.descricao AS grade_desc,
                 ct.id_classtrib, ct.classtrib, ct.cst, ct.nome_classtrib,
                 COUNT(DISTINCT p.id_prod)::int AS qtd_produtos,
                 COALESCE(json_agg(DISTINCT jsonb_build_object(
                   'idProd', p.id_prod,
                   'descricao', p.descricao,
                   'ncm', COALESCE(n.codigo, '')
                 )) FILTER (WHERE p.id_prod IS NOT NULL), '[]'::json) AS produtos
          FROM public.fs_grade_trib_aliq a
          JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
          JOIN public.fs_grade_trib g ON g.id_grade_trib = a.id_grade_trib
          JOIN public.eq_prod_com c ON c.id_grade_trib = g.id_grade_trib AND c.id_emp = ${empId}
          JOIN public.eq_prod p ON p.id_prod = c.id_prod
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
          WHERE a.ativo = 'SIM'
            AND COALESCE(ct.ind_nfce, 1) = 0
            AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
          GROUP BY g.id_grade_trib, g.sigla, g.descricao, ct.id_classtrib, ct.classtrib, ct.cst, ct.nome_classtrib
          ORDER BY qtd_produtos DESC
        `.catch(() => []),
        tx`
          SELECT id_tab_ibscbs_atu_det, tabela, codigo, operacao, dados_antes, dados_depois
          FROM public.fs_tab_ibscbs_atu_det
          WHERE situacao = 'A' AND operacao = 'U'
        `.catch(() => []),
        tx`
          SELECT ct.id_config_trib, ct.ativo
          FROM public.fs_config_trib ct
          JOIN public.fs_config_trib_emp ce ON ce.id_config_trib = ct.id_config_trib AND ce.id_emp = ${empId}
        `.catch(() => []),
        tx`
          SELECT COUNT(DISTINCT c.id_prod)::int AS qtd
          FROM public.eq_prod_com c
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          WHERE c.id_emp = ${empId} AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
            AND NOT EXISTS (
              SELECT 1 FROM public.fs_grade_trib_aliq a
              WHERE a.id_grade_trib = c.id_grade_trib AND a.ativo = 'SIM'
                AND a.id_cst_ibs_cbs IS NOT NULL AND a.id_classtrib IS NOT NULL
            )
        `.catch(() => [{ qtd: 0 }]),
      ]);

      const empRow = empRows[0] || null;
      const crtNum = empRow?.crt === null || empRow?.crt === undefined ? 0 : Number(empRow.crt);
      const simplesNacional = crtNum === 0 || crtNum === 1;
      const perfil = empRow
        ? {
            id: String(empRow.id_emp),
            razao: empRow.razao || "",
            fantasia: empRow.fantasia || "",
            cnpj: empRow.cnpj || "",
            crt: crtNum,
            regime: simplesNacional
              ? "Simples Nacional"
              : crtNum === 2
                ? "Simples Nacional (Excesso Sublimite)"
                : "Regime Normal (Lucro Presumido / Real)",
            simplesNacional,
            padraoIbsCbs:
              empRow.id_cst_ibs_cbs && empRow.id_classtrib
                ? {
                    idCstIbsCbs: String(empRow.id_cst_ibs_cbs),
                    cst: empRow.padrao_cst,
                    cstDescricao: empRow.padrao_cst_desc,
                    idClassTrib: String(empRow.id_classtrib),
                    classtrib: empRow.padrao_classtrib,
                    nome: empRow.padrao_classtrib_nome,
                  }
                : null,
          }
        : null;

      const porMotivo = {
        VAZIO: 0,
        ZEROS: 0,
        TAMANHO_INVALIDO: 0,
        CARACTERE_INVALIDO: 0,
        USO_INTERNO_PREFIXO_2: 0,
        DV_INVALIDO: 0,
      };
      let validos = 0;
      let semEan = 0;
      let comInvalido = 0;
      const eansInvalidosTodos = [];
      const eanValidoMapa = new Map();
      const prodIdsParaSugestao = new Set();

      for (const p of prodsRows) {
        const eans = Array.isArray(p.eans) ? p.eans : [];
        if (eans.length === 0) {
          semEan += 1;
          continue;
        }
        let temValido = false;
        let temInvalido = false;

        for (const e of eans) {
          const raw = String(e.ean13 || "").trim();
          const v = validarGtinGs1(raw);
          if (v.valido) {
            temValido = true;
            const arr = eanValidoMapa.get(raw) || [];
            arr.push({
              idProdEan: String(e.id),
              idProd: String(p.id_prod),
              descricao: p.descricao || "",
              ncm: p.ncm || "",
              gradeSigla: p.grade_sigla || "",
            });
            eanValidoMapa.set(raw, arr);
          } else {
            temInvalido = true;
            if (porMotivo[v.motivo] !== undefined) porMotivo[v.motivo] += 1;
            if (v.motivo === "DV_INVALIDO") prodIdsParaSugestao.add(String(p.id_prod));
            eansInvalidosTodos.push({
              idProdEan: String(e.id),
              idProd: String(p.id_prod),
              descricao: p.descricao || "",
              cdAuxiliarAtual: p.cd_auxiliar || "",
              ncm: p.ncm || "",
              eanAtual: raw,
              motivo: v.motivo,
              detalhe: v.detalhe,
              eanSugeridoCompra: null,
            });
          }
        }
        if (temValido) validos += 1;
        if (temInvalido) comInvalido += 1;
      }

      const mapaSugestoes = await buscarSugestoesEanCompra(tx, Array.from(prodIdsParaSugestao));
      let totalSugestoesCompra = 0;
      for (const it of eansInvalidosTodos) {
        if (it.motivo === "DV_INVALIDO") {
          const sug = mapaSugestoes.get(it.idProd) || null;
          if (sug) {
            it.eanSugeridoCompra = sug;
            totalSugestoesCompra += 1;
          }
        }
      }

      const eansDuplicados = [];
      for (const [ean, lista] of eanValidoMapa.entries()) {
        const uniqueProds = new Set(lista.map((x) => x.idProd));
        if (uniqueProds.size > 1) {
          eansDuplicados.push({ ean, qtdProdutos: uniqueProds.size, produtos: lista });
        }
      }

      let eansFiltrados = eansInvalidosTodos;
      if (motivoFiltro && motivoFiltro !== "TODOS") {
        eansFiltrados = eansFiltrados.filter((x) => x.motivo === motivoFiltro);
      }
      if (termo) {
        eansFiltrados = eansFiltrados.filter(
          (x) =>
            x.idProd.toLowerCase().includes(termo) ||
            x.descricao.toLowerCase().includes(termo) ||
            x.eanAtual.toLowerCase().includes(termo) ||
            (x.eanSugeridoCompra || "").toLowerCase().includes(termo),
        );
      }

      const avisosNomenclatura = [];
      for (const d of detAbertosRows) {
        const muds = calcularMudancasDetalhe(d.operacao, d.tabela, d.dados_antes, d.dados_depois);
        if (ehApenasNomenclaturaSvrs(muds)) {
          const crit = muds.find((m) => m.critico);
          avisosNomenclatura.push({
            id: `det:${d.id_tab_ibscbs_atu_det}`,
            codigo: String(d.codigo || ""),
            antes: crit?.antes || "",
            agora: crit?.agora || "",
          });
        }
      }

      const bloqueadosNfce = bloqNfceRows.map((r) => ({
        idGrade: String(r.id_grade_trib),
        sigla: r.sigla || "",
        gradeDescricao: r.grade_desc || "",
        idClassTrib: String(r.id_classtrib),
        classtrib: r.classtrib || "",
        cst: r.cst || "",
        nomeClassTrib: r.nome_classtrib || "",
        qtdProdutos: Number(r.qtd_produtos || 0),
        produtos: (Array.isArray(r.produtos) ? r.produtos : []).slice(0, 10).map((p) => ({
          idProd: String(p.idProd),
          descricao: p.descricao || "",
          ncm: p.ncm || "",
        })),
      }));

      const recomendacaoPadrao = simplesNacional
        ? { cst: "410", classtrib: "410031", motivo: "Simples Nacional (CRT 0/1) — período anterior ao início de vigência / transição 2026" }
        : { cst: "000", classtrib: "000001", motivo: "Regime Normal (Lucro Presumido / Real) — tributação integral padrão LC 214/25" };

      return {
        sucesso: true,
        atualizadoEm: new Date().toISOString(),
        perfilEmpresa: perfil,
        resumoEan: {
          totalProdutosAtivos: prodsRows.length,
          validos,
          semEan,
          comInvalido,
          totalRegistrosInvalidos: eansInvalidosTodos.length,
          duplicados: eansDuplicados.length,
          totalSugestoesCompra,
          porMotivo,
        },
        eansInvalidos: eansFiltrados.slice(0, 150),
        eansDuplicados,
        divergenciasFiscais: {
          bloqueadosNfce,
          totalProdutosBloqueadosNfce: bloqueadosNfce.reduce((acc, g) => acc + g.qtdProdutos, 0),
          avisosNomenclatura,
          padraoEmpresaConfigurado: !!perfil?.padraoIbsCbs,
          padraoEmpresaAtual: perfil?.padraoIbsCbs || null,
          recomendacaoPadrao,
          produtosSemIbsCbs: Number(semIbsRows[0]?.qtd || 0),
          configsAtivas: cfgsRows.filter((c) => c.ativo !== false).length,
          configsInativas: cfgsRows.filter((c) => c.ativo === false).length,
        },
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function applyEanSanitization(connParams, body = {}) {
  const empId = Number(connParams.companyId) || 1;
  const acao = String(body.acao || "").trim().toUpperCase();
  const dryRun = body.dryRun !== false;

  const sql = connectAnsg(connParams, { readOnly: dryRun });
  try {
    return await sql.begin(async (tx) => {
      if (dryRun) await tx`SET TRANSACTION READ ONLY`;
      else await tx`SET LOCAL application_name = 'ANSETUP'`;

      if (acao === "LIMPAR_VAZIOS") {
        const rows = await tx`
          SELECT e.id_prod_ean, COALESCE(e.ean13, '') AS ean13
          FROM public.eq_prod_ean e
          JOIN public.eq_prod_com c ON c.id_prod = e.id_prod AND c.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
        `;
        const idsRemover = rows
          .filter((r) => {
            const v = validarGtinGs1(r.ean13);
            return v.motivo === "VAZIO" || v.motivo === "ZEROS";
          })
          .map((r) => String(r.id_prod_ean));

        if (!dryRun && idsRemover.length > 0) {
          await tx`DELETE FROM public.eq_prod_ean WHERE id_prod_ean = ANY(${idsRemover}::bigint[])`;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: idsRemover.length,
          mensagem: dryRun
            ? `${idsRemover.length} linha(s) de EAN vazio/zeros serão removidas de eq_prod_ean (zero impacto no PDV).`
            : `${idsRemover.length} linha(s) de EAN vazio/zeros removidas com sucesso!`,
        };
      }

      if (acao === "MOVER_INTERNOS_AUXILIAR") {
        const rows = await tx`
          SELECT e.id_prod_ean, e.id_prod, COALESCE(e.ean13, '') AS ean13, COALESCE(p.cd_auxiliar, '') AS cd_auxiliar, p.descricao
          FROM public.eq_prod_ean e
          JOIN public.eq_prod p ON p.id_prod = e.id_prod
          JOIN public.eq_prod_com c ON c.id_prod = e.id_prod AND c.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
          ORDER BY e.id_prod_ean ASC
        `;
        const motivosAlvo = new Set(["TAMANHO_INVALIDO", "CARACTERE_INVALIDO", "USO_INTERNO_PREFIXO_2"]);
        const linhas = rows.filter((r) => motivosAlvo.has(validarGtinGs1(r.ean13).motivo));

        let preservadosAuxiliar = 0;
        const jaPreenchidos = new Set();
        const exemplos = [];

        for (const r of linhas) {
          const codigoLimpo = String(r.ean13 || "").trim().slice(0, 40);
          const prodKey = String(r.id_prod);
          const temAux = String(r.cd_auxiliar || "").trim().length > 0 || jaPreenchidos.has(prodKey);
          if (!temAux && codigoLimpo) {
            preservadosAuxiliar += 1;
            jaPreenchidos.add(prodKey);
            if (!dryRun) {
              await tx`UPDATE public.eq_prod SET cd_auxiliar = ${codigoLimpo} WHERE id_prod = ${r.id_prod}`;
            }
          }
          if (exemplos.length < 10) {
            exemplos.push({
              idProd: prodKey,
              descricao: r.descricao,
              eanAntigo: codigoLimpo,
              movidoParaAuxiliar: !temAux && !!codigoLimpo,
            });
          }
        }

        const idsRemover = linhas.map((r) => String(r.id_prod_ean));
        if (!dryRun && idsRemover.length > 0) {
          await tx`DELETE FROM public.eq_prod_ean WHERE id_prod_ean = ANY(${idsRemover}::bigint[])`;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: idsRemover.length,
          preservadosAuxiliar,
          exemplos,
          mensagem: dryRun
            ? `${idsRemover.length} código(s) interno(s)/curto(s)/alfanumérico(s) serão removidos de eq_prod_ean para o XML sair como SEM GTIN (${preservadosAuxiliar} serão preservados em cd_auxiliar para continuar funcionando no PDV).`
            : `${idsRemover.length} EAN(s) interno(s) saneados! ${preservadosAuxiliar} preservado(s) em Código Auxiliar.`,
        };
      }

      if (acao === "APLICAR_SUGESTOES_COMPRA") {
        const rows = await tx`
          SELECT e.id_prod_ean, e.id_prod, COALESCE(e.ean13, '') AS ean13, p.descricao
          FROM public.eq_prod_ean e
          JOIN public.eq_prod p ON p.id_prod = e.id_prod
          JOIN public.eq_prod_com c ON c.id_prod = e.id_prod AND c.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = c.id_tipo_situacao
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
        `;
        const dvInvalidos = rows.filter((r) => validarGtinGs1(r.ean13).motivo === "DV_INVALIDO");
        const mapaSug = await buscarSugestoesEanCompra(tx, Array.from(new Set(dvInvalidos.map((r) => String(r.id_prod)))));

        const aplicaveis = [];
        for (const r of dvInvalidos) {
          const sug = mapaSug.get(String(r.id_prod));
          if (!sug) continue;
          aplicaveis.push({
            idProdEan: String(r.id_prod_ean),
            idProd: String(r.id_prod),
            descricao: r.descricao,
            eanAntigo: String(r.ean13 || "").trim(),
            eanNovo: sug,
          });
        }

        if (!dryRun) {
          for (const it of aplicaveis) {
            await tx`UPDATE public.eq_prod_ean SET ean13 = ${it.eanNovo} WHERE id_prod_ean = ${it.idProdEan}::bigint`;
          }
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: aplicaveis.length,
          exemplos: aplicaveis.slice(0, 12),
          mensagem: dryRun
            ? aplicaveis.length > 0
              ? `${aplicaveis.length} EAN(s) com DV inválido possuem GTIN GS1 oficial encontrado nas NF-es de compra e serão atualizados.`
              : "Nenhum EAN com DV inválido possui sugestão automática nas NF-es de compra."
            : `${aplicaveis.length} EAN(s) corrigido(s) com o GTIN oficial das NF-es de compra!`,
        };
      }

      if (acao === "EDITAR_INDIVIDUAL") {
        const idProdEan = toBigIntId(body.idProdEan);
        const remover = body.remover === true;
        const moverParaAuxiliar = body.moverParaAuxiliar === true;
        const novoEan = String(body.novoEan || "").trim();
        if (!idProdEan) throw new Error("idProdEan obrigatório.");

        const curRows = await tx`
          SELECT e.id_prod_ean, e.id_prod, COALESCE(e.ean13, '') AS ean13, COALESCE(p.cd_auxiliar, '') AS cd_auxiliar
          FROM public.eq_prod_ean e
          JOIN public.eq_prod p ON p.id_prod = e.id_prod
          WHERE e.id_prod_ean = ${idProdEan}::bigint
        `;
        if (curRows.length === 0) throw new Error("Registro de EAN não encontrado.");
        const cur = curRows[0];

        if (remover) {
          if (!dryRun) {
            if (moverParaAuxiliar && !String(cur.cd_auxiliar || "").trim() && String(cur.ean13 || "").trim()) {
              await tx`UPDATE public.eq_prod SET cd_auxiliar = ${String(cur.ean13).trim().slice(0, 40)} WHERE id_prod = ${cur.id_prod}`;
            }
            await tx`DELETE FROM public.eq_prod_ean WHERE id_prod_ean = ${idProdEan}::bigint`;
          }
          return {
            sucesso: true,
            simulacao: dryRun,
            acao,
            afetados: 1,
            mensagem: dryRun
              ? `O EAN "${cur.ean13}" será removido do produto ${cur.id_prod} (XML sairá como SEM GTIN).`
              : `EAN "${cur.ean13}" removido do produto ${cur.id_prod}!`,
          };
        }

        const val = validarGtinGs1(novoEan);
        if (!val.valido) throw new Error(`Novo EAN inválido: ${val.detalhe}`);
        if (!dryRun) {
          await tx`UPDATE public.eq_prod_ean SET ean13 = ${novoEan} WHERE id_prod_ean = ${idProdEan}::bigint`;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: 1,
          mensagem: dryRun
            ? `EAN do produto ${cur.id_prod} será atualizado de "${cur.ean13}" para "${novoEan}" (GS1 válido).`
            : `EAN do produto ${cur.id_prod} atualizado para ${novoEan}!`,
        };
      }

      throw new Error(`Ação de saneamento EAN desconhecida: ${acao}`);
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function applyDivergenciasFix(connParams, body = {}) {
  const empId = Number(connParams.companyId) || 1;
  const acao = String(body.acao || "").trim().toUpperCase();
  const dryRun = body.dryRun !== false;

  const sql = connectAnsg(connParams, { readOnly: dryRun });
  try {
    return await sql.begin(async (tx) => {
      if (dryRun) await tx`SET TRANSACTION READ ONLY`;
      else await tx`SET LOCAL application_name = 'ANSETUP'`;

      if (acao === "CORRIGIR_BLOQUEADOS_NFCE") {
        const targetCst = String(body.cstDestino || "000").trim();
        const targetCt = String(body.classtribDestino || "000001").trim();
        const gradeIdsFiltro = Array.isArray(body.gradeIds) ? body.gradeIds.map(toBigIntId).filter(Boolean) : [];

        const [cstDest, ctDest] = await Promise.all([
          tx`SELECT id_cst_ibs_cbs, cst FROM public.tb_cst_ibs_cbs WHERE cst = ${targetCst} LIMIT 1`,
          tx`SELECT id_classtrib, classtrib FROM public.tb_classtrib WHERE classtrib = ${targetCt} LIMIT 1`,
        ]);
        if (cstDest.length === 0 || ctDest.length === 0) {
          throw new Error(`Destino CST ${targetCst} / cClassTrib ${targetCt} não encontrado.`);
        }

        const gradesAlvo = await tx`
          SELECT DISTINCT a.id_grade_trib_aliq, a.id_grade_trib
          FROM public.fs_grade_trib_aliq a
          JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
          WHERE a.ativo = 'SIM'
            AND COALESCE(ct.ind_nfce, 1) = 0
            AND (${gradeIdsFiltro.length === 0} OR a.id_grade_trib = ANY(${gradeIdsFiltro}::bigint[]))
        `;

        const aliqIds = gradesAlvo.map((r) => String(r.id_grade_trib_aliq));
        const gradeIdsUnicos = Array.from(new Set(gradesAlvo.map((r) => String(r.id_grade_trib))));

        if (!dryRun && aliqIds.length > 0) {
          await tx`
            UPDATE public.fs_grade_trib_aliq
            SET id_cst_ibs_cbs = ${cstDest[0].id_cst_ibs_cbs}, id_classtrib = ${ctDest[0].id_classtrib}
            WHERE id_grade_trib_aliq = ANY(${aliqIds}::bigint[])
          `;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          gradesAfetadas: gradeIdsUnicos.length,
          cenariosAfetados: aliqIds.length,
          destino: `CST ${cstDest[0].cst} / cClassTrib ${ctDest[0].classtrib}`,
          mensagem: dryRun
            ? `${gradeIdsUnicos.length} grade(s) (${aliqIds.length} cenário(s)) bloqueadas em NFC-e serão migradas para CST ${cstDest[0].cst} / cClassTrib ${ctDest[0].classtrib}.`
            : `${gradeIdsUnicos.length} grade(s) (${aliqIds.length} cenário(s)) migradas com sucesso para CST ${cstDest[0].cst} / cClassTrib ${ctDest[0].classtrib}!`,
        };
      }

      if (acao === "DEFINIR_PADRAO_EMPRESA") {
        const [empRow] = await tx`SELECT crt FROM public.cg_emp WHERE id_emp = ${empId} LIMIT 1`;
        const simples = empRow ? Number(empRow.crt || 0) <= 1 : true;
        const cstCode = String(body.cst || (simples ? "410" : "000")).trim();
        const ctCode = String(body.classtrib || (simples ? "410031" : "000001")).trim();

        const [cstRow, ctRow] = await Promise.all([
          tx`SELECT id_cst_ibs_cbs, cst FROM public.tb_cst_ibs_cbs WHERE cst = ${cstCode} LIMIT 1`,
          tx`SELECT id_classtrib, classtrib, nome_classtrib FROM public.tb_classtrib WHERE classtrib = ${ctCode} LIMIT 1`,
        ]);
        if (cstRow.length === 0 || ctRow.length === 0) {
          throw new Error(`Regra CST ${cstCode} / cClassTrib ${ctCode} não encontrada no banco.`);
        }

        if (!dryRun) {
          await tx`
            UPDATE public.cg_emp_par
            SET id_cst_ibs_cbs = ${cstRow[0].id_cst_ibs_cbs}, id_classtrib = ${ctRow[0].id_classtrib}
            WHERE id_emp = ${empId}
          `;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: 1,
          mensagem: dryRun
            ? `Parâmetros da empresa ${empId} (cg_emp_par) receberão o padrão CST ${cstRow[0].cst} / cClassTrib ${ctRow[0].classtrib} (${ctRow[0].nome_classtrib}).`
            : `Padrão IBS/CBS da empresa ${empId} gravado: CST ${cstRow[0].cst} / cClassTrib ${ctRow[0].classtrib}!`,
        };
      }

      if (acao === "RESOLVER_NOMENCLATURA") {
        const detRows = await tx`
          SELECT id_tab_ibscbs_atu_det, tabela, codigo, operacao, dados_antes, dados_depois
          FROM public.fs_tab_ibscbs_atu_det
          WHERE situacao = 'A' AND operacao = 'U'
        `;
        const idsAlvo = [];
        for (const d of detRows) {
          const muds = calcularMudancasDetalhe(d.operacao, d.tabela, d.dados_antes, d.dados_depois);
          if (ehApenasNomenclaturaSvrs(muds)) idsAlvo.push(String(d.id_tab_ibscbs_atu_det));
        }

        if (!dryRun && idsAlvo.length > 0) {
          await tx`
            UPDATE public.fs_tab_ibscbs_atu_det
            SET situacao = 'R',
                dt_hr_resolucao = NOW(),
                obs_resolucao = 'Nomenclatura oficial SVRS (2 - Padrão / 3 - Sem Alíquota) validada via WDTECH Fiscal Manager'
            WHERE id_tab_ibscbs_atu_det = ANY(${idsAlvo}::bigint[])
          `;
        }
        return {
          sucesso: true,
          simulacao: dryRun,
          acao,
          afetados: idsAlvo.length,
          mensagem: dryRun
            ? `${idsAlvo.length} aviso(s) abertos apenas por mudança de nomenclatura SVRS ("Padrão" → "2 - Padrão" / "Sem Alíquota" → "3 - Sem Alíquota") serão marcados como Resolvido.`
            : `${idsAlvo.length} aviso(s) de nomenclatura SVRS marcados como resolvidos!`,
        };
      }

      throw new Error(`Ação de divergência desconhecida: ${acao}`);
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}
