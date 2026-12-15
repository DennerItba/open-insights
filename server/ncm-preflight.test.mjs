import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import postgres from "postgres";

import { createAnsgTransactionalExecutor } from "./ansg-writer.mjs";
import { loadProtectedPassword } from "./dpapi.mjs";
import { revertExecution } from "./erp-writer.mjs";
import {
  computeNcmCorrectionSummary,
  evaluatePostNcmIbsCbsRecommendation,
  executeNcmCorrectionItems,
  exportNcmCorrectionCsv,
  loadLatestNcmAnalysis,
  syncLatestNcmAnalysisAfterApply,
} from "./ncm-correction-jobs.mjs";
import {
  assessProductNcm,
  computeProductShareScopeHash,
  loadApprovedNcmRules,
  NCM_DEFECT_CODES,
  NCM_TREATMENT_LEVELS,
  normalizeNcmPreflightPolicy,
  saveApprovedNcmRule,
  validateNcmPreflight,
} from "./ncm-preflight.mjs";
import { getDataDir, loadConfig } from "./store.mjs";

const REF_DATE = "2026-12-15";

const OFFICIAL_CATALOG = {
  published: "15/12/2026",
  act: "Resolução GECEX 800/2025",
  entries: [
    {
      code: "01012100",
      formatted: "0101.21.00",
      description: "Reprodutores de raça pura (cavalos)",
      validFrom: "2025-01-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 800/2025",
    },
    {
      code: "01012900",
      formatted: "0101.29.00",
      description: "Outros cavalos (vigência futura)",
      validFrom: "2027-01-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 850/2026",
    },
    {
      code: "10063021",
      formatted: "1006.30.21",
      description: "Arroz semibranqueado ou branqueado, polido ou brunido",
      validFrom: "2022-04-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 272/2021",
    },
    {
      code: "39232190",
      formatted: "3923.21.90",
      description: "Outros sacos de polímeros de etileno e sacolas plásticas",
      validFrom: "2022-04-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 272/2021",
    },
    {
      code: "39232990",
      formatted: "3923.29.90",
      description: "Sacos e sacolas de outros plásticos",
      validFrom: "2022-04-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 272/2021",
    },
    {
      code: "48119090",
      formatted: "4811.90.90",
      description: "Outros papéis, cartões e bobinas térmicas revestidos",
      validFrom: "2022-04-01",
      validTo: "9999-12-31",
      act: "Resolução GECEX 272/2021",
    },
    {
      code: "99980001",
      formatted: "9998.00.01",
      description: "Código NCM extinto para teste",
      validFrom: "2020-01-01",
      validTo: "2025-12-31",
      act: "Resolução GECEX 100/2020",
    },
  ],
};

const grade = [
  { field: "cstIbsCbs", afterValue: "000" },
  { field: "cClassTrib", afterValue: "000001" },
];
const ncm = (afterValue) => ({ field: "ncm", afterValue });
const check = (current, changes, cat = OFFICIAL_CATALOG) =>
  validateNcmPreflight({ changes, currentRecord: { ncm: current }, catalog: cat, referenceDate: REF_DATE });

// 1. Testes originais preservados (regressão)
test("NCM vigente permite avaliar IBS/CBS", () => assert.equal(check("01012100", grade).target, "01012100"));
test("NCM ausente, zerado, inválido, futuro, extinto ou inexistente bloqueia IBS/CBS", () => {
  for (const code of ["", "00000000", "abc", "01012900", "99980001", "99999999"]) {
    assert.throws(() => check(code, grade), /NCM ausente/);
  }
});
test("Correção isolada aceita referência vigente", () => assert.equal(check("", [ncm("01012100")]).expectedNcm, ""));
test("Correção sem referência vigente é bloqueada", () => assert.throws(() => check("", [ncm("01012900")]), /NCM ausente/));
test("Alteração simultânea exige nova análise IBS/CBS", () =>
  assert.throws(() => check("99999999", [ncm("01012100"), ...grade]), /primeiro/),
);
test("Sem catálogo não autoriza gravação", () => assert.throws(() => check("01012100", grade, null), /indisponível/));
test("Campos não relacionados não exigem preflight", () => assert.equal(check("", [{ field: "cest" }], null), null));

// 2. Motor inteligente de identificação e 4 níveis de tratamento
test("Motor NCM: classifica NCM correto como VALIDADO e liberado para IBS/CBS", () => {
  const res = assessProductNcm({
    product: { id: "10", descricao: "BOBINA TERMICA 80MM X 40M", ean: "7891000100103", ncm: "48119090", idNcm: "100" },
    catalog: OFFICIAL_CATALOG,
    referenceDate: REF_DATE,
  });
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.VALIDADO);
  assert.equal(res.liberadoParaIbsCbs, true);
  assert.equal(res.defects.length, 0);
});

test("Motor NCM: detecta NCM ausente, zerado, inválido, inexistente, extinto e vigência futura", () => {
  const cases = [
    { ncm: "", idNcm: null, defect: NCM_DEFECT_CODES.VAZIO },
    { ncm: "00000000", idNcm: "1", defect: NCM_DEFECT_CODES.ZERADO },
    { ncm: "4811", idNcm: "2", defect: NCM_DEFECT_CODES.INVALIDO },
    { ncm: "88887777", idNcm: "3", defect: NCM_DEFECT_CODES.INEXISTENTE },
    { ncm: "99980001", idNcm: "4", defect: NCM_DEFECT_CODES.EXTINTO },
    { ncm: "01012900", idNcm: "5", defect: NCM_DEFECT_CODES.VIGENCIA_FUTURA },
  ];
  for (const c of cases) {
    const res = assessProductNcm({
      product: { id: "20", descricao: "BOBINA TERMICA 80MM", ean: "", ncm: c.ncm, idNcm: c.idNcm },
      catalog: OFFICIAL_CATALOG,
      referenceDate: REF_DATE,
    });
    assert.ok(res.defects.includes(c.defect), `Esperado defeito ${c.defect} para NCM "${c.ncm}"`);
    assert.equal(res.liberadoParaIbsCbs, false);
  }
});

test("Motor NCM: detecta NCM válido na tabela oficial mas incompatível com a mercadoria", () => {
  const res = assessProductNcm({
    product: { id: "30", descricao: "BOBINA TERMICA 80MM PAPEL", ean: "", ncm: "01012100", idNcm: "10" },
    catalog: OFFICIAL_CATALOG,
    referenceDate: REF_DATE,
  });
  assert.ok(res.defects.includes(NCM_DEFECT_CODES.INCOMPATIVEL_MERCADORIA));
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA);
  assert.equal(res.liberadoParaIbsCbs, false);
  assert.ok(res.alternativas.some((a) => a.code === "48119090"));
});

test("Motor NCM: produto sem EAN e com descrição insuficiente é BLOQUEADO", () => {
  const res = assessProductNcm({
    product: { id: "40", descricao: "XX", ean: "", ncm: "00000000", idNcm: null },
    catalog: OFFICIAL_CATALOG,
    referenceDate: REF_DATE,
  });
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.BLOQUEADO);
  assert.ok(res.defects.includes(NCM_DEFECT_CODES.DESCRICAO_INSUFICIENTE));
  assert.equal(res.liberadoParaIbsCbs, false);
});

test("Motor NCM: múltiplas sugestões de NCM exigem REVISAO_NECESSARIA e nunca autorizam gravação automática", () => {
  const res = assessProductNcm({
    product: { id: "41", descricao: "SACOLA PLASTICA REFORCADA", ean: "", ncm: "", idNcm: null },
    catalog: OFFICIAL_CATALOG,
    referenceDate: REF_DATE,
  });
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA);
  assert.ok(res.alternativas.length >= 2);
  assert.equal(res.permiteCorrecaoMassa, false);
});

test("Motor NCM: XML de entrada do fornecedor atua apenas como evidência auxiliar (nunca comprovação definitiva)", () => {
  const res = assessProductNcm({
    product: { id: "42", descricao: "PRODUTO GENERICO DIVERSO", ean: "", ncm: "", idNcm: null },
    catalog: OFFICIAL_CATALOG,
    entryXmlEvidence: { ncms: [{ ncm: "48119090", count: 3, lastDocDate: "2026-11-10" }] },
    referenceDate: REF_DATE,
  });
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA);
  assert.equal(res.permiteCorrecaoMassa, false);
  assert.ok(res.evidencias.some((e) => e.tipo.includes("NF-e") && e.auxiliar === true));
  assert.equal(res.ncmSugerido, "48119090");
});

test("Motor NCM: regra previamente aprovada e vigente gera CORRECAO_SEGURA e sinaliza NCM ausente no ANSG", async () => {
  const tmpDir = await mkdtemp(join(tmpdir(), "wdtech-ncm-rules-"));
  try {
    await saveApprovedNcmRule(
      {
        companyId: "1",
        descricao: "ARROZ TIPO 1 FARDO 30KG",
        categoria: "ALIMENTOS",
        ean: "",
        targetNcm: "10063021",
        officialDescription: "Arroz semibranqueado ou branqueado",
        legalBasis: "Tabela NCM Oficial Classif · RGI 1",
        validFrom: "2022-04-01",
        validTo: "9999-12-31",
        approvedBy: "administrador",
      },
      tmpDir,
    );
    const rules = await loadApprovedNcmRules(tmpDir);
    const ansgMap = new Map([["48119090", "1"]]); // 10063021 ausente em tb_ncm
    const res = assessProductNcm({
      product: { id: "43", descricao: "ARROZ TIPO 1 FARDO 30KG", categoria: "ALIMENTOS", ean: "", ncm: "00000000", idNcm: null },
      catalog: OFFICIAL_CATALOG,
      ansgNcmMap: ansgMap,
      approvedRules: rules,
      referenceDate: REF_DATE,
    });
    assert.equal(res.situacao, NCM_TREATMENT_LEVELS.CORRECAO_SEGURA);
    assert.equal(res.ncmSugerido, "10063021");
    assert.equal(res.ncmAusenteAnsg, true);
    assert.ok(res.defects.includes(NCM_DEFECT_CODES.AUSENTE_ANSG));
    assert.equal(res.permiteCorrecaoMassa, true);
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Motor NCM: falha na fonte oficial bloqueia avaliação e impede IBS/CBS", () => {
  const res = assessProductNcm({
    product: { id: "44", descricao: "BOBINA TERMICA", ncm: "48119090", idNcm: "100" },
    catalog: null,
    referenceDate: REF_DATE,
  });
  assert.equal(res.situacao, NCM_TREATMENT_LEVELS.BLOQUEADO);
  assert.ok(res.defects.includes(NCM_DEFECT_CODES.FONTE_INDISPONIVEL));
  assert.equal(res.liberadoParaIbsCbs, false);
});

test("Política de validação: invariantes obrigatórias jamais podem ser desativadas", () => {
  const pol = normalizeNcmPreflightPolicy({
    validateNcmBeforeIbsCbs: false,
    blockIbsCbsOnInvalidNcm: false,
    mandatoryBackupBeforeWrite: false,
    recordAuditHistory: false,
    revalidateAfterWrite: false,
    autoSyncOfficialNcm: false,
  });
  assert.equal(pol.validateNcmBeforeIbsCbs, true);
  assert.equal(pol.blockIbsCbsOnInvalidNcm, true);
  assert.equal(pol.mandatoryBackupBeforeWrite, true);
  assert.equal(pol.recordAuditHistory, true);
  assert.equal(pol.revalidateAfterWrite, true);
  assert.equal(pol.autoSyncOfficialNcm, false);
});

test("Reanálise de IBS/CBS pós-correção calcula novo CST/cClassTrib com base no NCM corrigido e regime", () => {
  const recNormal = evaluatePostNcmIbsCbsRecommendation({
    ncm: "10063021",
    regimePolicy: { estrategia: "regime_normal", regimeLabel: "Lucro Presumido" },
    referenceDate: REF_DATE,
  });
  assert.equal(recNormal.elegivel, true);
  assert.equal(recNormal.cst, "200");
  assert.equal(recNormal.cClassTrib, "200003");

  const recSimples = evaluatePostNcmIbsCbsRecommendation({
    ncm: "10063021",
    regimePolicy: { estrategia: "simples_das_2026", regimeLabel: "Simples Nacional" },
    referenceDate: REF_DATE,
  });
  assert.equal(recSimples.cst, "410");
  assert.equal(recSimples.cClassTrib, "410029");

  const csv = exportNcmCorrectionCsv({
    items: [
      {
        productId: "10",
        ean: "7891000100103",
        descricao: "ARROZ",
        categoria: "ALIMENTOS",
        ncmAtual: "00000000",
        ncmSugerido: "10063021",
        descricaoOficialSugerido: "Arroz semibranqueado",
        cstAtual: "",
        cstSugerido: "200",
        cClassTribAtual: "",
        cClassTribSugerido: "200003",
        fundamentoLegal: "LC 214/2025",
        situacao: "CORRECAO_SEGURA",
        liberadoParaIbsCbs: false,
        motivo: "Teste",
      },
    ],
  });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("10063021"));
  const sum = computeNcmCorrectionSummary([{ situacao: "VALIDADO", liberadoParaIbsCbs: true, ncmAtual: "48119090" }], 1, 0);
  assert.equal(sum.ncmsValidos, 1);
  assert.equal(sum.produtosLiberadosIbsCbs, 1);
});

// 3. Testes transacionais reais em schema PostgreSQL descartável (NUNCA toca public!)
async function resolveDisposablePgConn() {
  if (process.env.TEST_PG_HOST && process.env.TEST_PG_PASSWORD) {
    return {
      host: process.env.TEST_PG_HOST,
      port: Number(process.env.TEST_PG_PORT) || 5432,
      database: process.env.TEST_PG_DATABASE || "ansg",
      user: process.env.TEST_PG_USER || "postgres",
      password: process.env.TEST_PG_PASSWORD,
      sslMode: "disable",
    };
  }
  try {
    const dataDir = getDataDir();
    const cfg = await loadConfig(dataDir);
    const pwd = await loadProtectedPassword(dataDir);
    if (cfg?.host && pwd) return { ...cfg, password: pwd };
  } catch {
    // ignore
  }
  return null;
}

async function seedLocalOfficialNcm(tmpDir) {
  const ncmDir = join(tmpDir, "ncm");
  await mkdir(ncmDir, { recursive: true, mode: 0o700 });
  const rawNcm = {
    Data_Ultima_Atualizacao_NCM: "15/12/2026",
    Ato: "Resolução GECEX 800/2025",
    Nomenclaturas: [
      ...OFFICIAL_CATALOG.entries.map((e) => ({
        Codigo: e.formatted,
        Descricao: e.description,
        Data_Inicio: e.validFrom.split("-").reverse().join("/"),
        Data_Fim: e.validTo === "9999-12-31" ? "31/12/9999" : e.validTo.split("-").reverse().join("/"),
        Tipo_Ato_Ini: "Resolução GECEX",
        Numero_Ato_Ini: "800",
        Ano_Ato_Ini: "2025",
      })),
      // Preencher até >= 1000 entradas válidas para satisfazer validação de integridade do catálogo local
      ...Array.from({ length: 1005 }, (_, i) => {
        const n = String(1000 + i).padStart(4, "0");
        return {
          Codigo: `8471.${n.slice(0, 2)}.${n.slice(2, 4)}`,
          Descricao: `Equipamento auxiliar teste ${i}`,
          Data_Inicio: "01/01/2022",
          Data_Fim: "31/12/9999",
          Tipo_Ato_Ini: "Resolução GECEX",
          Numero_Ato_Ini: "272",
          Ano_Ato_Ini: "2021",
        };
      }),
    ],
  };
  const bytes = Buffer.from(JSON.stringify(rawNcm), "utf8");
  const { createHash } = await import("node:crypto");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await writeFile(join(ncmDir, `${sha256}.json`), bytes);
  await writeFile(
    join(tmpDir, "ncm-current.json"),
    JSON.stringify({
      schemaVersion: 1,
      sha256,
      source: "https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json",
      checkedAt: new Date().toISOString(),
      count: 1005 + OFFICIAL_CATALOG.entries.length,
    }),
  );
}

test("PostgreSQL descartável: correção individual/massa, NCM ausente em tb_ncm, produto compartilhado, grade compartilhada, concorrência e restauração de id_ncm NULL", async (t) => {
  const conn = await resolveDisposablePgConn();
  if (!conn) {
    t.skip("PostgreSQL local não disponível para teste de schema descartável.");
    return;
  }

  const schema = `wdtech_ncm_test_${randomBytes(5).toString("hex")}`;
  const tmpDir = await mkdtemp(join(tmpdir(), "wdtech-ncm-pg-"));
  const adminSql = postgres({
    host: conn.host,
    port: Number(conn.port) || 5432,
    database: conn.database,
    username: conn.user,
    password: conn.password,
    max: 1,
  });

  try {
    await seedLocalOfficialNcm(tmpDir);

    await adminSql.unsafe(`
      CREATE SCHEMA ${schema};
      CREATE SEQUENCE ${schema}.g_id_ncm START 500;
      CREATE TABLE ${schema}.tb_genero (
        id_genero BIGINT PRIMARY KEY,
        codigo VARCHAR(4) NOT NULL,
        descricao VARCHAR(120) NOT NULL,
        regfixo VARCHAR(3) NOT NULL DEFAULT 'SIM'
      );
      CREATE TABLE ${schema}.tb_cest (
        id_cest BIGINT PRIMARY KEY,
        cd_cest VARCHAR(10) NOT NULL,
        descricao VARCHAR(120) NOT NULL
      );
      CREATE TABLE ${schema}.tb_ncm (
        id_ncm BIGINT PRIMARY KEY,
        id_genero BIGINT NOT NULL REFERENCES ${schema}.tb_genero(id_genero),
        id_cest BIGINT REFERENCES ${schema}.tb_cest(id_cest),
        codigo VARCHAR(10) NOT NULL,
        descricao VARCHAR(100),
        regfixo VARCHAR(3) NOT NULL DEFAULT 'NAO',
        valida VARCHAR(3) DEFAULT 'SIM',
        tipo_agro BIGINT
      );
      CREATE TABLE ${schema}.eq_prod (
        id_prod BIGINT PRIMARY KEY,
        descricao VARCHAR(120) NOT NULL,
        id_ncm BIGINT REFERENCES ${schema}.tb_ncm(id_ncm)
      );
      CREATE TABLE ${schema}.fs_grade_trib (
        id_grade_trib BIGINT PRIMARY KEY,
        descricao VARCHAR(100),
        ativo VARCHAR(3) DEFAULT 'SIM'
      );
      CREATE TABLE ${schema}.eq_prod_com (
        id_prod_com BIGINT PRIMARY KEY,
        id_emp BIGINT NOT NULL,
        id_prod BIGINT NOT NULL REFERENCES ${schema}.eq_prod(id_prod),
        id_grade_trib BIGINT REFERENCES ${schema}.fs_grade_trib(id_grade_trib)
      );
      CREATE TABLE ${schema}.tb_cst_ibs_cbs (
        id_cst_ibs_cbs BIGINT PRIMARY KEY,
        cst VARCHAR(3) NOT NULL,
        descricao VARCHAR(120) NOT NULL
      );
      CREATE TABLE ${schema}.tb_classtrib (
        id_classtrib BIGINT PRIMARY KEY,
        cst VARCHAR(3) NOT NULL,
        classtrib VARCHAR(6) NOT NULL
      );
      CREATE TABLE ${schema}.fs_grade_trib_aliq (
        id_grade_trib_aliq BIGINT PRIMARY KEY,
        id_grade_trib BIGINT NOT NULL REFERENCES ${schema}.fs_grade_trib(id_grade_trib),
        ativo VARCHAR(3) DEFAULT 'SIM',
        id_cst_ibs_cbs BIGINT REFERENCES ${schema}.tb_cst_ibs_cbs(id_cst_ibs_cbs),
        id_classtrib BIGINT REFERENCES ${schema}.tb_classtrib(id_classtrib)
      );

      INSERT INTO ${schema}.tb_genero VALUES (10, '10', 'CEREAIS', 'SIM'), (48, '48', 'PAPEL E CARTAO', 'SIM'), (39, '39', 'PLASTICOS', 'SIM');
      INSERT INTO ${schema}.tb_ncm (id_ncm, id_genero, codigo, descricao, regfixo, valida) VALUES
        (1, 48, '48119090', 'BOBINAS TERMICAS', 'NAO', 'SIM'),
        (2, 48, '00000000', 'INVALIDO ZERADO', 'NAO', 'NAO');
      INSERT INTO ${schema}.tb_cst_ibs_cbs VALUES (1, '000', 'INTEGRAL'), (2, '200', 'REDUZIDA');
      INSERT INTO ${schema}.tb_classtrib VALUES (1, '000', '000001'), (2, '200', '200003');
      INSERT INTO ${schema}.fs_grade_trib VALUES (10, 'GRADE EXCLUSIVA P1', 'SIM'), (20, 'GRADE COMPARTILHADA', 'SIM');
      INSERT INTO ${schema}.fs_grade_trib_aliq VALUES (100, 10, 'SIM', NULL, NULL), (200, 20, 'SIM', NULL, NULL);

      -- Prod 1: originalmente id_ncm NULL (testa correção + restauração de NULL!)
      INSERT INTO ${schema}.eq_prod VALUES (1, 'ARROZ TIPO 1 FARDO 30KG', NULL);
      INSERT INTO ${schema}.eq_prod_com VALUES (1, 1, 1, 10);

      -- Prod 2: compartilhado por 2 empresas (testa proteção multi-empresa em eq_prod)
      INSERT INTO ${schema}.eq_prod VALUES (2, 'BOBINA TERMICA COMPARTILHADA', 2);
      INSERT INTO ${schema}.eq_prod_com VALUES (2, 1, 2, 20), (3, 2, 2, 20);

      -- Prod 3: compartilha grade 20 com NCM diferente (heterogênea)
      INSERT INTO ${schema}.eq_prod VALUES (3, 'OUTRO PRODUTO NA GRADE 20', 1);
      INSERT INTO ${schema}.eq_prod_com VALUES (4, 1, 3, 20);
    `);

    const executor = createAnsgTransactionalExecutor(conn, { schema, skipFingerprintCheck: true });
    const writeEnv = { ...process.env, ERP_WRITE_ENABLED: "true" };
    const normalRegime = { estrategia: "regime_normal", regimeLabel: "Lucro Presumido" };

    // A) Prod 1 com id_ncm NULL corrigido para 10063021 (AUSENTE em tb_ncm -> rotina nativa cria em tb_ncm via g_id_ncm + tb_genero!)
    //    e logo em seguida reanalisa e grava IBS/CBS (CST 200 / 200003) na grade exclusiva 10!
    const blockedWithoutCreate = await executeNcmCorrectionItems({
      companyId: "1",
      items: [{ productId: "1", targetNcm: "10063021", descricao: "ARROZ TIPO 1 FARDO 30KG" }],
      executor,
      actor: "admin",
      role: "administrador",
      referenceDate: REF_DATE,
      allowCreateMissingNcm: false,
      applyIbsCbsAfter: false,
      dataDir: tmpDir,
      env: writeEnv,
      regimePolicy: normalRegime,
    });
    assert.equal(blockedWithoutCreate.succeeded, 0);
    assert.match(blockedWithoutCreate.results[0].error, /não encontrado na tabela tb_ncm/i);

    const integrated = await executeNcmCorrectionItems({
      companyId: "1",
      items: [{ productId: "1", targetNcm: "10063021", descricao: "ARROZ TIPO 1 FARDO 30KG" }],
      executor,
      actor: "admin",
      role: "administrador",
      referenceDate: REF_DATE,
      allowCreateMissingNcm: true,
      applyIbsCbsAfter: true,
      dataDir: tmpDir,
      env: writeEnv,
      regimePolicy: normalRegime,
    });
    assert.equal(integrated.succeeded, 1);
    assert.equal(integrated.ibsCbsUpdated, 1);
    assert.equal(integrated.results[0].afterNcm, "10063021");
    assert.equal(integrated.results[0].postIbsCbs.cst, "200");
    assert.equal(integrated.results[0].postIbsCbs.cClassTrib, "200003");

    const afterProd1 = await executor.readCurrentProduct("1", "1");
    assert.equal(afterProd1.ncm, "10063021");
    assert.equal(afterProd1.cstIbsCbs, "200");
    assert.equal(afterProd1.cClassTrib, "200003");
    assert.ok(afterProd1.idNcm);

    // B) Reversão do NCM do Prod 1 deve restaurar EXATAMENTE id_ncm = NULL!
    const ncmExecId = integrated.results[0].executionId;
    const revNcm = await revertExecution({
      executionId: ncmExecId,
      companyId: "1",
      actor: "admin",
      role: "administrador",
      executor,
      dryRun: false,
      dataDir: tmpDir,
      env: writeEnv,
    });
    assert.equal(revNcm.ok, true);
    const restoredProd1 = await executor.readCurrentProduct("1", "1");
    assert.equal(restoredProd1.idNcm, null);
    assert.equal(restoredProd1.ncm, "");

    // C) Prod 2 compartilhado por 2 empresas (1 e 2): bloqueado sem authorizedProductScope
    const blockedSharedProd = await executeNcmCorrectionItems({
      companyId: "1",
      items: [{ productId: "2", targetNcm: "48119090", descricao: "BOBINA TERMICA COMPARTILHADA" }],
      executor,
      actor: "admin",
      role: "administrador",
      referenceDate: REF_DATE,
      applyIbsCbsAfter: true,
      dataDir: tmpDir,
      env: writeEnv,
      regimePolicy: normalRegime,
    });
    assert.equal(blockedSharedProd.succeeded, 0);
    assert.match(blockedSharedProd.results[0].error, /compartilhado por várias empresas/i);

    // Com authorizedProductScope explícito: corrige NCM, mas BLOQUEIA IBS/CBS na grade 20 (compartilhada por 2 empresas!)
    const shareCtx = await executor.inspectProductShareContext("1", "2");
    assert.equal(shareCtx.sharedCompaniesCount, 2);
    assert.equal(shareCtx.scopeHash, computeProductShareScopeHash("2", ["1", "2"]));
    const allowedSharedProd = await executeNcmCorrectionItems({
      companyId: "1",
      items: [
        {
          productId: "2",
          targetNcm: "48119090",
          descricao: "BOBINA TERMICA COMPARTILHADA",
          authorizedProductScope: shareCtx.scopeHash,
        },
      ],
      executor,
      actor: "admin",
      role: "administrador",
      referenceDate: REF_DATE,
      applyIbsCbsAfter: true,
      dataDir: tmpDir,
      env: writeEnv,
      regimePolicy: normalRegime,
    });
    assert.equal(allowedSharedProd.succeeded, 1);
    assert.equal(allowedSharedProd.ibsCbsUpdated, 0);
    assert.equal(allowedSharedProd.results[0].ibsCbsExecution.status, "bloqueado_grade_compartilhada");

    // D) Alteração simultânea pelo Nereus impede reversão silenciosa
    await adminSql.unsafe(`UPDATE ${schema}.eq_prod SET id_ncm = 2 WHERE id_prod = 2`);
    const conflictRevert = await revertExecution({
      executionId: allowedSharedProd.results[0].executionId,
      companyId: "1",
      actor: "admin",
      role: "administrador",
      executor,
      dryRun: false,
      dataDir: tmpDir,
      env: writeEnv,
    });
    assert.equal(conflictRevert.ok, false);
    assert.equal(conflictRevert.blockedByConflict, true);
  } finally {
    await adminSql.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await adminSql.end({ timeout: 3 }).catch(() => {});
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Motor NCM: syncLatestNcmAnalysisAfterApply atualiza snapshot salvo com NCM corrigido e indicadores", async () => {
  const tmpDir = await mkdtemp(join(tmpdir(), "wdtech-ncm-sync-"));
  try {
    const dir = join(tmpDir, "ncm-correction");
    await mkdir(dir, { recursive: true });
    const initialItems = [
      {
        productId: "1001",
        ean: "7891000100103",
        descricao: "ARROZ TIPO 1 5KG",
        categoria: "ALIMENTOS",
        idNcmAtual: "5",
        ncmAtual: "00000000",
        ncmSugerido: "10063021",
        descricaoOficialAtual: "",
        descricaoOficialSugerido: "Arroz semibranqueado ou branqueado",
        ncmAusenteAnsg: false,
        situacao: NCM_TREATMENT_LEVELS.CORRECAO_SEGURA,
        defects: [NCM_DEFECT_CODES.ZERADO],
        motivo: "NCM zerado",
        fundamentoLegal: "Tabela NCM Oficial",
        evidencias: [],
        alternativas: [],
        liberadoParaIbsCbs: false,
        permiteCorrecaoMassa: true,
        cstAtual: "",
        cClassTribAtual: "",
        cstSugerido: "",
        cClassTribSugerido: "",
      },
      {
        productId: "1002",
        ean: "",
        descricao: "BOBINA TERMICA 80MM",
        categoria: "PAPELARIA",
        idNcmAtual: "9",
        ncmAtual: "48119090",
        ncmSugerido: "48119090",
        descricaoOficialAtual: "Outros papéis e cartões",
        descricaoOficialSugerido: "Outros papéis e cartões",
        ncmAusenteAnsg: false,
        situacao: NCM_TREATMENT_LEVELS.VALIDADO,
        defects: [],
        motivo: "Válido",
        fundamentoLegal: "Tabela NCM Oficial",
        evidencias: [],
        alternativas: [],
        liberadoParaIbsCbs: true,
        permiteCorrecaoMassa: false,
        cstAtual: "000",
        cClassTribAtual: "000001",
        cstSugerido: "000",
        cClassTribSugerido: "000001",
      },
    ];
    await writeFile(
      join(dir, "company-1-latest.json"),
      JSON.stringify({
        schemaVersion: 1,
        companyId: "1",
        referenceDate: REF_DATE,
        analyzedAt: new Date().toISOString(),
        summary: computeNcmCorrectionSummary(initialItems, 2, 0),
        items: initialItems,
      }),
      "utf8",
    );

    await syncLatestNcmAnalysisAfterApply({
      companyId: "1",
      dataDir: tmpDir,
      applyResults: [
        {
          productId: "1001",
          ok: true,
          dryRun: false,
          beforeNcm: "00000000",
          afterNcm: "10063021",
          officialDescription: "Arroz semibranqueado ou branqueado",
          postIbsCbs: {
            elegivel: true,
            cst: "200",
            cClassTrib: "200003",
            fundamentoLegal: "Cesta Básica Nacional — LC 214/2025",
          },
          ibsCbsExecution: {
            status: "aplicado",
            cst: "200",
            cClassTrib: "200003",
          },
        },
      ],
    });

    const refreshed = await loadLatestNcmAnalysis("1", tmpDir);
    assert.ok(refreshed);
    const updated = refreshed.items.find((x) => x.productId === "1001");
    assert.equal(updated.ncmAnterior, "00000000");
    assert.equal(updated.ncmAtual, "10063021");
    assert.equal(updated.ncmSugerido, "10063021");
    assert.equal(updated.situacao, NCM_TREATMENT_LEVELS.VALIDADO);
    assert.equal(updated.liberadoParaIbsCbs, true);
    assert.equal(updated.cstAtual, "200");
    assert.equal(updated.cClassTribAtual, "200003");
    assert.ok(updated.corrigidoEm);
    assert.equal(refreshed.summary.ncmsValidos, 2);
    assert.equal(refreshed.summary.ncmsIncorretos, 0);
    assert.equal(refreshed.summary.correcoesRealizadas, 1);
    assert.equal(refreshed.summary.produtosLiberadosIbsCbs, 2);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
