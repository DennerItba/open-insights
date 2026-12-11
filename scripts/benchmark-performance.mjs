import { performance } from "node:perf_hooks";
import { evaluateAuditRow } from "../server/audit-jobs.mjs";
import { buildReportMeta, generateCsvReport } from "../server/reports.mjs";

const sizes = [1_000, 5_000, 10_000, 50_000, 100_000];
const ncmByCode = new Map([
  ["01012100", { code: "01012100", description: "Cavalos reprodutores" }],
  ["39232110", { code: "39232110", description: "Sacos de etileno" }],
  ["04011010", { code: "04011010", description: "Leite UHT" }],
]);

const results = [];
for (const size of sizes) {
  const products = Array.from({ length: size }, (_, i) => ({
    id: String(i + 1),
    descricao: `Produto Sintetico ${i + 1}`,
    ean: i % 5 === 0 ? "7891000100109" : "7891000100103",
    ncm: i % 10 === 0 ? "" : i % 7 === 0 ? "99999999" : "01012100",
    cest: i % 4 === 0 ? "1701600" : "",
    cstIbsCbs: "000",
    cClassTrib: "000001",
  }));

  const t0 = performance.now();
  let divergencias = 0;
  for (const p of products) {
    const res = evaluateAuditRow(p, ncmByCode, null);
    if (res.metrics.temDivergencia) divergencias += 1;
  }
  const auditMs = performance.now() - t0;

  const t1 = performance.now();
  const sampleCsv = generateCsvReport(
    buildReportMeta({ title: `Benchmark ${size}`, companyName: "Sintética" }),
    [{ key: "id", label: "ID" }, { key: "descricao", label: "Descrição" }, { key: "ncm", label: "NCM" }],
    products.slice(0, Math.min(size, 10_000)),
  );
  const csvMs = performance.now() - t1;

  const heapMB = Math.round(process.memoryUsage().heapUsed / (1024 * 1024));
  results.push({
    produtos: size,
    auditoriaMs: Number(auditMs.toFixed(1)),
    itensPorSegundo: Math.round(size / (auditMs / 1000)),
    divergencias,
    csvAte10kMs: Number(csvMs.toFixed(1)),
    csvBytes: sampleCsv.length,
    heapMB,
  });
}

console.log(JSON.stringify(results, null, 2));
