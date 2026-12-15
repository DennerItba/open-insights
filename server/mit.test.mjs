import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { testAnsgConnection } from "./ansg.mjs";
import { formatCnae, formatCnpj, interpretCrt } from "./company-profile.mjs";
import { cancelMassAuditJob, exportMassAuditCsv, getActiveMassAuditJob, getMassAuditJobView, loadPersistedCompanyAudit, startMassAuditJob } from "./audit-jobs.mjs";
import { importLocalCestCatalog, matchCestForNcm } from "./cest.mjs";
import { analyzeProductWithMit, classifyGtin } from "./mit.mjs";
import { diffNcmVersions, getNcmHierarchy, listNcmVersions, syncOfficialNcm } from "./ncm.mjs";
import { getOfficialSourcesStatus } from "./sources.mjs";

// Dados sintéticos claramente identificados para testes unitários
const syntheticCatalog = {
  published: "Vigente em 09/12/2026 (Sintético)",
  act: "Ato Sintético de Teste",
  entries: [
    { code: "01012100", description: "Cavalos reprodutores de raça pura", validFrom: "2026-01-01", validTo: "9999-12-31", act: "Ato Sintético" },
    { code: "04011010", description: "Leite UHT integral", validFrom: "2026-01-01", validTo: "9999-12-31", act: "Ato Sintético" },
    { code: "39232110", description: "Sacos e bolsas de polímeros de etileno", validFrom: "2026-01-01", validTo: "9999-12-31", act: "Ato Sintético" },
  ],
};

const syntheticHierarchy = new Map([
  ["01", { code: "01", formatted: "01", level: "capitulo", description: "Animais vivos", validFrom: "01/01/2026", validTo: "31/12/9999", act: "Ato Sintético" }],
  ["0101", { code: "0101", formatted: "01.01", level: "posicao", description: "Cavalos, asininos e muares, vivos", validFrom: "01/01/2026", validTo: "31/12/9999", act: "Ato Sintético" }],
  ["010121", { code: "010121", formatted: "0101.21", level: "subposicao", description: "Reprodutores de raça pura", validFrom: "01/01/2026", validTo: "31/12/9999", act: "Ato Sintético" }],
  ["01012100", { code: "01012100", formatted: "0101.21.00", level: "item", description: "Cavalos reprodutores de raça pura", validFrom: "01/01/2026", validTo: "31/12/9999", act: "Ato Sintético" }],
]);

test("MIT: pesquisa por EAN válido (preservando zeros) e EAN inválido", () => {
  const ean13 = classifyGtin("7891000100103");
  assert.equal(ean13.validCheckDigit, true);
  assert.equal(ean13.type, "EAN-13");

  const ean8Zero = classifyGtin("00123457");
  assert.equal(ean8Zero.raw, "00123457");
  assert.equal(ean8Zero.validCheckDigit, true);
  assert.equal(ean8Zero.type, "EAN-8");

  const invalid = classifyGtin("7891000100109");
  assert.equal(invalid.validCheckDigit, false);
  assert.equal(invalid.status, "digito_invalido");

  const mitInvalid = analyzeProductWithMit({
    product: { id: "001", descricao: "Produto sintético", ean: "7891000100109", ncm: "01012100" },
    ncmCatalog: syntheticCatalog,
    ncmHierarchy: syntheticHierarchy,
  });
  assert.equal(mitInvalid.classificacao, "divergencia_identificada");
  assert.equal(mitInvalid.autorizaEscritaAnsg, false);
});

test("MIT: pesquisa por NCM com hierarquia, NCM ausente, NCM não localizado e busca por descrição", () => {
  const ok = analyzeProductWithMit({
    product: { id: "002", descricao: "Cavalo reprodutor", ean: "7891000100103", ncm: "01012100" },
    ncmCatalog: syntheticCatalog,
    ncmHierarchy: syntheticHierarchy,
  });
  assert.equal(ok.classificacao, "referencia_oficial_localizada");
  assert.equal(ok.ncmHierarchy.length, 4);
  assert.equal(ok.ncmHierarchy[0].code, "01");
  assert.equal(ok.ibsCbs.ibsEstadual.aliquota, null);
  assert.equal(ok.ibsCbs.cbs.aliquota, null);

  const missing = analyzeProductWithMit({
    product: { id: "003", descricao: "Leite UHT integral", ean: "7891000100103", ncm: "" },
    ncmCatalog: syntheticCatalog,
  });
  assert.equal(missing.classificacao, "cadastro_incompleto");
  assert.ok(missing.ncmCandidatesByDescription.length >= 1);

  const notFound = analyzeProductWithMit({
    product: { id: "004", descricao: "Item desconhecido", ean: "7891000100103", ncm: "99999999" },
    ncmCatalog: syntheticCatalog,
  });
  assert.equal(notFound.classificacao, "divergencia_identificada");
});

test("MIT e CEST: consulta de CEST e detecção de múltiplos enquadramentos fiscais", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-cest-"));
  try {
    const imported = await importLocalCestCatalog(
      [
        { cest: "1701600", ncm: "04011010", description: "Leite longa vida (UHT) embalagem >= 1L" },
        { cest: "1701601", ncm: "04011010", description: "Leite longa vida (UHT) embalagem < 1L" },
      ],
      { act: "Convênio ICMS 142/2018 (Sintético)" },
      dir,
    );
    assert.equal(imported.count, 2);

    const match = matchCestForNcm("04011010", imported);
    assert.equal(match.multipleMatches, true);
    assert.equal(match.candidates.length, 2);
    assert.equal(match.candidates[0].segmentCode, "17");

    const mitMulti = analyzeProductWithMit({
      product: { id: "005", descricao: "Leite UHT", ean: "7891000100103", ncm: "04011010", cest: "" },
      ncmCatalog: syntheticCatalog,
      cestLocalCatalog: imported,
    });
    assert.equal(mitMulti.classificacao, "multiplos_enquadramentos");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("MIT e Fontes Oficiais: indisponibilidade de fonte e preservação da última tabela NCM + diff de versões", async () => {
  const unavailable = analyzeProductWithMit({
    product: { id: "006", descricao: "Teste offline", ean: "7891000100103", ncm: "01012100" },
    ncmCatalog: null,
  });
  assert.equal(unavailable.classificacao, "fonte_indisponivel");

  const sourcesDown = await getOfficialSourcesStatus({
    force: true,
    fetchImpl: async () => {
      throw new Error("Sem acesso à internet");
    },
  });
  assert.equal(sourcesDown.sources.length, 9);
  assert.ok(sourcesDown.sources.some((s) => s.availability === "indisponivel"));
  assert.ok(sourcesDown.sources.some((s) => s.id === "gs1_ccg_gtin" && s.availability === "requer_credenciamento"));

  const dir = await mkdtemp(join(tmpdir(), "wdtech-ncm-diff-"));
  try {
    const makePayload = (extraDesc) =>
      JSON.stringify({
        Data_Ultima_Atualizacao_NCM: "Vigente em 09/12/2026",
        Ato: "Ato Teste",
        Nomenclaturas: [
          { Codigo: "01", Descricao: "Animais vivos", Data_Inicio: "01/01/2026", Data_Fim: "31/12/9999" },
          { Codigo: "01.01", Descricao: "Cavalos", Data_Inicio: "01/01/2026", Data_Fim: "31/12/9999" },
          ...Array.from({ length: 1005 }, (_, i) => {
            const code = String(1010000 + i).padStart(8, "0");
            return {
              Codigo: `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6, 8)}`,
              Descricao: i === 0 ? extraDesc : `Item sintético ${i}`,
              Data_Inicio: "01/01/2026",
              Data_Fim: "31/12/9999",
            };
          }),
        ],
      });

    const v1 = await syncOfficialNcm(dir, async () => new Response(makePayload("Descrição V1"), { status: 200, headers: { "content-type": "application/json" } }));
    const v2 = await syncOfficialNcm(dir, async () => new Response(makePayload("Descrição V2"), { status: 200, headers: { "content-type": "application/json" } }));
    const versions = await listNcmVersions(dir);
    assert.equal(versions.length, 2);

    const diff = await diffNcmVersions(v1.snapshot.sha256, v2.snapshot.sha256, dir);
    assert.equal(diff.summary.changed, 1);

    const hier = await getNcmHierarchy("01010000", dir);
    assert.ok(hier.levels.length >= 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ANSG: tratamento seguro de falha de conexão PostgreSQL", async () => {
  await assert.rejects(
    testAnsgConnection({ host: "127.0.0.1", port: 59999, database: "ansg", user: "postgres", password: "x", sslMode: "disable" }),
    /Não foi possível alcançar|Falha de autenticação|Erro ao consultar/,
  );
});

test("Auditoria em massa: progresso, cancelamento, métricas e isolamento estrito entre empresas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-audit-"));
  try {
    const fakeProducts = [
      { id: "1", descricao: "Produto OK", ean: "7891000100103", ncm: "01012100", cest: "", cstIbsCbs: "", cClassTrib: "" },
      { id: "2", descricao: "Sem NCM", ean: "7891000100109", ncm: "", cest: "", cstIbsCbs: "", cClassTrib: "" },
      { id: "3", descricao: "NCM Fora", ean: "", ncm: "99999999", cest: "123", cstIbsCbs: "", cClassTrib: "" },
    ];

    const started = startMassAuditJob({
      companyId: "10",
      ncmCatalog: syntheticCatalog,
      ncmSnapshot: { sha256: "a".repeat(64), checkedAt: new Date().toISOString(), count: 3 },
      dataDir: dir,
      chunkSize: 2,
      fetchPage: async (page, size) => ({
        total: fakeProducts.length,
        items: fakeProducts.slice((page - 1) * size, page * size),
      }),
    });

    // Aguardar conclusão
    for (let i = 0; i < 30; i++) {
      const current = getActiveMassAuditJob(started.id, "10");
      if (current?.status === "completed") break;
      await new Promise((r) => setTimeout(r, 25));
    }

    // Isolamento entre empresas: empresa 99 NÃO pode ver o job nem a auditoria persistida da empresa 10
    assert.equal(getActiveMassAuditJob(started.id, "99"), null);
    assert.equal(await loadPersistedCompanyAudit("99", dir), null);

    const job10 = getActiveMassAuditJob(started.id, "10");
    assert.equal(job10.status, "completed");
    const view = getMassAuditJobView(job10, { filter: "divergencias", page: 1, pageSize: 10 });
    assert.equal(view.metrics.totalProdutos, 3);
    assert.equal(view.metrics.produtosAnalisados, 3);
    assert.equal(view.metrics.semNcm, 1);
    assert.equal(view.metrics.ncmNaoLocalizado, 1);
    assert.equal(view.metrics.eanInvalido, 1);
    assert.equal(view.metrics.divergenciasIdentificadas, 2);
    assert.equal(view.filteredTotal, 2);

    // Teste de cancelamento
    const slow = startMassAuditJob({
      companyId: "10",
      ncmCatalog: syntheticCatalog,
      ncmSnapshot: { sha256: "a".repeat(64), checkedAt: new Date().toISOString(), count: 3 },
      dataDir: dir,
      fetchPage: async () => {
        await new Promise((r) => setTimeout(r, 150));
        return { total: 1000, items: fakeProducts };
      },
    });
    const cancelled = cancelMassAuditJob(slow.id);
    assert.equal(cancelled.status, "cancelled");

    // Regressão: quando fetchPage limita pageSize a 100 e chunkSize é 200, deve auditar TODOS os 250 produtos (não parar em 100)
    const manyProducts = Array.from({ length: 250 }, (_, idx) => ({
      id: String(idx + 1),
      descricao: `Produto ${idx + 1}`,
      ean: "7891000100103",
      ncm: "01012100",
      cest: "",
      cstIbsCbs: idx % 2 === 0 ? "410" : "",
      cClassTrib: idx % 2 === 0 ? "410031" : "",
      origemIbsCbs: idx % 2 === 0 ? "config_trib_ncm" : "ausente",
    }));

    const fullJob = startMassAuditJob({
      companyId: "20",
      ncmCatalog: syntheticCatalog,
      ncmSnapshot: { sha256: "b".repeat(64), checkedAt: new Date().toISOString(), count: 3 },
      dataDir: dir,
      chunkSize: 200,
      fetchPage: async (page, size) => {
        const capped = Math.min(size, 100);
        const start = (page - 1) * capped;
        return {
          total: manyProducts.length,
          page,
          pageSize: capped,
          items: manyProducts.slice(start, start + capped),
        };
      },
    });

    for (let i = 0; i < 60; i++) {
      const current = getActiveMassAuditJob(fullJob.id, "20");
      if (current?.status === "completed") break;
      await new Promise((r) => setTimeout(r, 20));
    }

    const done20 = getActiveMassAuditJob(fullJob.id, "20");
    assert.equal(done20.status, "completed");
    assert.equal(done20.metrics.totalProdutos, 250);
    assert.equal(done20.metrics.produtosAnalisados, 250);
    assert.equal(done20.metrics.cobertosIbsCbs, 125);
    assert.equal(done20.metrics.semIbsCbs, 125);
    assert.equal(done20.metrics.conformes, 250);

    const csv = exportMassAuditCsv(done20, { filter: "sem_ibscbs" });
    assert.ok(csv.startsWith("\uFEFFCodigo;Descricao;"));
    assert.equal(csv.trim().split(/\r?\n/).length, 126); // cabeçalho + 125 linhas

    // Caminho rápido scanBatches: garante varredura completa em múltiplos lotes sem truncar
    const batchJob = startMassAuditJob({
      companyId: "21",
      companyRegime: "simples_nacional",
      referenceDate: "2026-12-15",
      ncmCatalog: syntheticCatalog,
      ncmSnapshot: { sha256: "c".repeat(64), checkedAt: new Date().toISOString(), count: 3 },
      dataDir: dir,
      scanBatches: async ({ onBatch, shouldCancel }) => {
        const total = 1500;
        for (let offset = 0; offset < total; offset += 500) {
          if (shouldCancel()) break;
          const items = Array.from({ length: 500 }, (_, i) => {
            const n = offset + i + 1;
            return {
              id: String(n),
              descricao: `Item Lote ${n}`,
              ean: n % 10 === 0 ? "7891000100109" : "7891000100103",
              ncm: n % 15 === 0 ? "99999999" : "01012100",
              cest: "",
              cstIbsCbs: "410",
              cClassTrib: "410031",
              origemIbsCbs: "config_trib_ncm",
            };
          });
          await onBatch({ total, items });
        }
      },
    });

    for (let i = 0; i < 60; i++) {
      const current = getActiveMassAuditJob(batchJob.id, "21");
      if (current?.status === "completed") break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const done21 = getActiveMassAuditJob(batchJob.id, "21");
    assert.equal(done21.status, "completed");
    assert.equal(done21.metrics.totalProdutos, 1500);
    assert.equal(done21.metrics.produtosAnalisados, 1500);
    assert.equal(done21.metrics.cobertosIbsCbs, 1500);
    assert.equal(done21.metrics.eanInvalido, 150);
    assert.equal(done21.metrics.ncmNaoLocalizado, 100);
    assert.equal(done21.context.regimeId, "simples_nacional");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Perfil Fiscal da Empresa (CNPJ/CNAE/Regime) integrado ao MIT", () => {
  assert.equal(formatCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(formatCnae("4713004"), "4713-0/04");
  assert.equal(interpretCrt("1", true, false).codigo, "SIMPLES_NACIONAL");
  assert.equal(interpretCrt("3", false, false).codigo, "REGIME_NORMAL");
  assert.equal(interpretCrt("0", true, true).codigo, "MEI");

  const analysis = analyzeProductWithMit({
    product: { id: "100", descricao: "PRODUTO SINTETICO", ean: "7896035102283", ncm: "01012100", cest: "" },
    ncmCatalog: syntheticCatalog,
    companyProfile: {
      cnpj: "11222333000181",
      cnpjFormatado: "11.222.333/0001-81",
      razaoSocial: "EMPRESA SINTETICA LTDA",
      uf: "SP",
      municipio: "SAO PAULO",
      regimeTributario: { codigo: "SIMPLES_NACIONAL", descricao: "Simples Nacional (CRT 1)" },
      cnaePrincipal: { codigo: "4713004", codigoFormatado: "4713-0/04", descricaoOficialIbge: "LOJAS DE DEPARTAMENTOS" },
      cnaesSecundarios: [{ codigo: "4789099" }],
    },
  });

  assert.ok(analysis.contextoEmpresa);
  assert.equal(analysis.contextoEmpresa.cnpj, "11.222.333/0001-81");
  assert.equal(analysis.contextoEmpresa.uf, "SP");
  assert.equal(analysis.contextoEmpresa.cnaePrincipal.codigo, "4713-0/04");
  assert.equal(analysis.contextoEmpresa.cnaesSecundariosCount, 1);
  assert.equal(analysis.autorizaEscritaAnsg, false);
});
