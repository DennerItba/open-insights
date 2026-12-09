import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { hasProtectedPassword, loadProtectedPassword, protectSecret, saveProtectedPassword, unprotectSecret } from "./dpapi.mjs";
import { createFiscalServer } from "./index.mjs";
import { getNcmStatus, searchLocalNcm, syncOfficialNcm } from "./ncm.mjs";
import { appendAuditLog, loadConfig, loadSession, readAuditLogs, saveConfig, saveSession } from "./store.mjs";

test("DPAPI protege e recupera senha sem armazenar texto claro no disco", { skip: process.platform !== "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-dpapi-"));
  try {
    const secret = "S3nh@Teste#2026!";
    const protectedText = await protectSecret(secret);
    assert.notEqual(protectedText, secret);
    assert.ok(!protectedText.includes(secret));
    assert.equal(await unprotectSecret(protectedText), secret);

    const filePath = await saveProtectedPassword(dir, secret);
    const onDisk = await readFile(filePath, "utf8");
    assert.ok(!onDisk.includes(secret));
    assert.equal(await hasProtectedPassword(dir), true);
    assert.equal(await loadProtectedPassword(dir), secret);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("store persiste configuração, perfil somente leitura e logs de auditoria", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-store-"));
  try {
    const initial = await loadConfig(dir);
    assert.equal(initial.host, "127.0.0.1");
    assert.equal(initial.port, 5432);
    assert.equal(initial.database, "ansg");

    const saved = await saveConfig({ host: "192.168.0.10", port: 5432, database: "ansg", user: "leitor_fiscal", companyId: "1", companyName: "Empresa Teste" }, dir);
    assert.equal(saved.host, "192.168.0.10");
    assert.equal(saved.companyId, "1");

    const reloaded = await loadConfig(dir);
    assert.equal(reloaded.user, "leitor_fiscal");
    assert.equal(reloaded.companyName, "Empresa Teste");

    const session = await saveSession({ operatorName: "Denner", role: "administrador" }, dir);
    assert.equal(session.operatorName, "Denner");
    assert.equal(session.permissions.writeAnsg, false);
    assert.equal(session.ansgWritePolicy, "BLOQUEADO_ETAPA_1");

    await appendAuditLog({ category: "teste", action: "validar", message: "Registro de auditoria" }, dir);
    const logs = await readAuditLogs(10, dir);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, "validar");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ncm sync valida formato, preserva versão anterior em falha e permite busca", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-ncm-"));
  try {
    const entries = Array.from({ length: 1005 }, (_, i) => {
      const code = String(10000000 + i).padStart(8, "0");
      return {
        Codigo: `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6, 8)}`,
        Descricao: i === 0 ? "Arroz parboilizado tipo 1" : `Mercadoria sintetica ${i}`,
        Data_Inicio: "01/01/2026",
        Data_Fim: "31/12/9999",
        Tipo_Ato_Ini: "Resolução Gecex",
        Numero_Ato_Ini: "926",
        Ano_Ato_Ini: "2026",
      };
    });
    const payload = JSON.stringify({
      Data_Ultima_Atualizacao_NCM: "Vigente em 09/12/2026",
      Ato: "Resolução Gecex nº 926/2026",
      Nomenclaturas: entries,
    });

    const mockFetch = async () => new Response(payload, { status: 200, headers: { "content-type": "application/json" } });
    const synced = await syncOfficialNcm(dir, mockFetch);
    assert.equal(synced.snapshot.count, 1005);

    // Falha subsequente não pode destruir a versão anterior
    await assert.rejects(
      syncOfficialNcm(dir, async () => new Response("erro", { status: 503 })),
      /HTTP 503/,
    );
    const status = await getNcmStatus(dir);
    assert.equal(status.available, true);
    assert.equal(status.count, 1005);

    const found = await searchLocalNcm("arroz", 10, dir);
    assert.equal(found.results.length, 1);
    assert.equal(found.results[0].code, "10000000");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("servidor HTTP local responde endpoints de saúde, configuração, sessão e logs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-http-"));
  const server = createFiscalServer({ dataDir: dir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.app, "WDTECH Fiscal Manager");
    assert.equal(health.ansgWriteEnabled, false);

    const saveRes = await fetch(`${baseUrl}/api/config/save`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: "127.0.0.1", port: 5432, database: "ansg", user: "postgres", companyId: "1", companyName: "1 - Teste" }),
    });
    assert.equal(saveRes.status, 200);

    const cfgRes = await fetch(`${baseUrl}/api/config`);
    const cfg = await cfgRes.json();
    assert.equal(cfg.database, "ansg");
    assert.equal(cfg.companyId, "1");

    const logsRes = await fetch(`${baseUrl}/api/logs`);
    const logsBody = await logsRes.json();
    assert.ok(Array.isArray(logsBody.logs));
    assert.ok(logsBody.logs.length >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
