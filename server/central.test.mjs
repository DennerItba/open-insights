import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { getCentralTablesSummary, getIbgeStatus, MONITORED_TABLES, syncIbgeMunicipios } from "./central-catalog.mjs";
import { cancelImpactJob, classifyProductImpact, getImpactJob, startImpactAnalysisJob } from "./impact-engine.mjs";
import { extractNormativeMetadata, saveProcessedDocument, searchDigitalLibrary } from "./normative-processor.mjs";
import { createNotification, listNotifications, markNotificationRead } from "./notifications.mjs";
import { buildReportMeta, generateCsvReport, generateExcelXmlReport, generatePrintableHtmlReport } from "./reports.mjs";
import { cancelUpdateRun, computeNextRunIso, getUpdateRun, loadUpdateConfig, saveUpdateConfig, startUpdateRun } from "./update-engine.mjs";

test("Central Catalog: 35 domínios monitorados e sincronização IBGE com preservação em falha", async () => {
  assert.equal(MONITORED_TABLES.length, 35);
  const dir = await mkdtemp(join(tmpdir(), "wdtech-central-"));
  try {
    const fakeMunicipios = Array.from({ length: 5005 }, (_, i) => ({
      id: 3500000 + i,
      nome: `Município Sintético ${i}`,
      microrregiao: { mesorregiao: { UF: { sigla: "SP" } } },
    }));
    const synced = await syncIbgeMunicipios(
      dir,
      async () => new Response(JSON.stringify(fakeMunicipios), { status: 200, headers: { "content-type": "application/json" } }),
    );
    assert.equal(synced.snapshot.count, 5005);

    // Arquivo incompleto deve falhar preservando a versão válida anterior
    await assert.rejects(
      syncIbgeMunicipios(dir, async () => new Response(JSON.stringify([{ id: 1, nome: "X" }]), { status: 200 })),
      /incompleta/,
    );
    const status = await getIbgeStatus(dir);
    assert.equal(status.available, true);
    assert.equal(status.count, 5005);

    const summary = await getCentralTablesSummary(dir);
    assert.equal(summary.totalMonitoradas, 35);
    assert.ok(summary.atualizadas >= 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Notificações Fiscais: criação, prevenção de duplicidade, filtro e leitura", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-notifs-"));
  try {
    const n1 = await createNotification({ type: "alteracao_ncm", title: "NCM atualizada", message: "v1", priority: "alta", tributo: "NCM", companyId: "1", dedupeKey: "ncm:abc" }, dir);
    assert.equal(n1.created, true);

    const dup = await createNotification({ type: "alteracao_ncm", title: "NCM atualizada", message: "v1", priority: "alta", tributo: "NCM", companyId: "1", dedupeKey: "ncm:abc" }, dir);
    assert.equal(dup.created, false);
    assert.equal(dup.duplicate, true);

    const emp2 = await listNotifications({ companyId: "2" }, dir);
    assert.equal(emp2.total, 0);

    const emp1 = await listNotifications({ companyId: "1", unreadOnly: true }, dir);
    assert.equal(emp1.unreadCount, 1);

    await markNotificationRead("ALL", dir);
    assert.equal((await listNotifications({ companyId: "1", unreadOnly: true }, dir)).unreadCount, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Processador de Normativas e Biblioteca Digital: extração, vigência futura, revogação e revisão obrigatória", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-lib-"));
  try {
    const docFuture = extractNormativeMetadata(
      "Resolução GECEX nº 999/2026. Art. 1º Altera NCM 0101.21.00 e CEST 17.016.00 com redução de 60%. Entra em vigor em 01/01/2027.",
      { fileName: "res-999.txt", format: "txt" },
    );
    assert.equal(docFuture.vigenciaEstado, "vigencia_futura");
    assert.ok(docFuture.ncms.includes("01012100"));
    assert.ok(docFuture.cests.includes("1701600"));
    assert.equal(docFuture.revisaoHumanaObrigatoria, true);
    assert.equal(docFuture.aprovadaComoRegra, false);

    const docRevoked = extractNormativeMetadata("Fica revogada a Instrução Normativa nº 100/2025.", { fileName: "rev.txt", format: "txt" });
    assert.equal(docRevoked.vigenciaEstado, "revogada");

    await saveProcessedDocument(docFuture, "texto original", dir);
    const search = await searchDigitalLibrary({ ncm: "01012100" }, dir);
    assert.equal(search.total, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Motor de Atualização Automática: agendamento, cancelamento e recuperação", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-sched-"));
  try {
    const saved = await saveUpdateConfig({ autoUpdateEnabled: true, dailyTime: "06:30", notificationsEnabled: true }, { dataDir: dir });
    assert.equal(saved.dailyTime, "06:30");
    assert.ok(computeNextRunIso("06:30"));
    const loaded = await loadUpdateConfig(dir);
    assert.equal(loaded.dailyTime, "06:30");

    const started = startUpdateRun({
      targets: ["ncm", "municipios_ibge"],
      dataDir: dir,
      fetchImpl: async () => {
        await new Promise((r) => setTimeout(r, 150));
        throw new Error("Sem internet");
      },
    });
    const cancelled = cancelUpdateRun(started.id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(getUpdateRun(started.id).status, "cancelled");
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Motor de Impacto Tributário: 8 estados, desempenho em lote, cancelamento e isolamento entre empresas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-impact-"));
  try {
    assert.equal(classifyProductImpact({ ncm: "" }).status, "cadastro_insuficiente");
    assert.equal(classifyProductImpact({ ncm: "01012100" }, { sourceAvailable: false }).status, "fonte_indisponivel");
    assert.equal(classifyProductImpact({ ncm: "01012100" }, { futureNcms: new Set(["01012100"]) }).status, "alteracao_vigencia_futura");
    assert.equal(classifyProductImpact({ ncm: "01012100" }, { conflictingNcms: new Set(["01012100"]) }).status, "conflito_regras");

    const bigList = Array.from({ length: 1200 }, (_, i) => ({
      id: String(i + 1),
      descricao: `Item ${i + 1}`,
      ncm: i % 10 === 0 ? "01012100" : "39232110",
      ean: "",
    }));

    const started = startImpactAnalysisJob({
      companyId: "5",
      affectedNcms: ["01012100"],
      dataDir: dir,
      chunkSize: 300,
      fetchPage: async (page, size) => ({
        total: bigList.length,
        items: bigList.slice((page - 1) * size, page * size),
      }),
    });

    for (let i = 0; i < 40; i++) {
      const st = getImpactJob(started.id, "5");
      if (st?.status === "completed") break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(getImpactJob(started.id, "99"), null); // Isolamento entre empresas
    const done = getImpactJob(started.id, "5");
    assert.equal(done.status, "completed");
    assert.equal(done.analisados, 1200);
    assert.equal(done.counts.impacto_potencial, 120);

    const slow = startImpactAnalysisJob({
      companyId: "5",
      affectedNcms: ["01012100"],
      dataDir: dir,
      fetchPage: async () => {
        await new Promise((r) => setTimeout(r, 150));
        return { total: 5000, items: bigList.slice(0, 10) };
      },
    });
    assert.equal(cancelImpactJob(slow.id).status, "cancelled");
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Relatórios Profissionais: geração de CSV (BOM), Excel (.xls XML) e HTML/PDF com metadados WDTECH", () => {
  const meta = buildReportMeta({ title: "Teste Fiscal", companyName: "1 - Empresa Teste", analyst: "Denner" });
  const cols = [{ key: "codigo", label: "Código" }, { key: "desc", label: "Descrição" }];
  const rows = [{ codigo: "01012100", desc: "Cavalos reprodutores" }];

  const csv = generateCsvReport(meta, cols, rows);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("WDTECH Fiscal Manager"));
  assert.ok(csv.includes("01012100"));

  const xls = generateExcelXmlReport(meta, cols, rows);
  assert.ok(xls.includes("Workbook"));
  assert.ok(xls.includes("Empresa Teste"));

  const html = generatePrintableHtmlReport(meta, cols, rows);
  assert.ok(html.includes("<!doctype html>"));
  assert.ok(html.includes("Limitações da avaliação"));
});
