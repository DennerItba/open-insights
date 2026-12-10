import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { checkDiskSpace } from "./backup.mjs";
import { runSystemDiagnostics } from "./diagnostics.mjs";
import { applyApprovedProposal } from "./erp-writer.mjs";
import { approveProposal, createProposal } from "./proposals.mjs";
import { loadSession, ROLE_PERMISSIONS, saveSession } from "./store.mjs";

test("RBAC 5 perfis e Segregação de Funções (backend + bloqueio de autoaprovação por IA)", async () => {
  assert.deepEqual(Object.keys(ROLE_PERMISSIONS).sort(), [
    "administrador",
    "analista_fiscal",
    "aprovador_fiscal",
    "auditor",
    "operador_autorizado",
  ]);

  const dir = await mkdtemp(join(tmpdir(), "wdtech-rbac-"));
  try {
    const auditor = await saveSession({ operatorName: "Audit1", role: "auditor" }, dir);
    assert.equal(auditor.permissions.createProposal, false);
    assert.equal(auditor.permissions.approveProposal, false);
    assert.equal(auditor.permissions.executeUpdate, false);

    const p = await createProposal({
      companyId: "1",
      productId: "700",
      changes: [{ field: "ncm", table: "public.eq_prod", beforeValue: "01012100", afterValue: "01012900" }],
    }, dir);

    // Analista Fiscal não pode aprovar
    await assert.rejects(approveProposal("1", p.id, { actor: "Ana", role: "analista_fiscal" }, dir), /Permissão negada/);
    // IA nunca pode aprovar
    await assert.rejects(approveProposal("1", p.id, { actor: "IA", role: "administrador", isAiProcess: true }, dir), /Segregação de funções/);

    // Aprovador Fiscal aprova com sucesso
    const approved = await approveProposal("1", p.id, { actor: "Carlos", role: "aprovador_fiscal" }, dir);
    assert.equal(approved.status, "aprovada");

    // Aprovador Fiscal não pode executar gravação
    const db = new Map([["1:700", { ncm: "01012100" }]]);
    const executor = {
      readCurrentProduct: async (c, id) => ({ ...db.get(`${c}:${id}`) }),
      applyInTransaction: async ({ companyId, productId, changes }) => {
        const cur = { ...db.get(`${companyId}:${productId}`) };
        for (const ch of changes) cur[ch.field] = ch.afterValue;
        db.set(`${companyId}:${productId}`, cur);
        return { affectedRows: 1 };
      },
    };
    await assert.rejects(
      applyApprovedProposal({
        companyId: "1",
        proposalId: p.id,
        actor: "Carlos",
        role: "aprovador_fiscal",
        executor,
        dataDir: dir,
        env: { ERP_WRITE_ENABLED: "true" },
      }),
      /Permissão negada/,
    );

    // Operador Autorizado aplica com sucesso
    const applied = await applyApprovedProposal({
      companyId: "1",
      proposalId: p.id,
      actor: "Op1",
      role: "operador_autorizado",
      executor,
      dataDir: dir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(applied.ok, true);

    // Tentativa de execução duplicada é bloqueada (idempotência)
    await assert.rejects(
      applyApprovedProposal({
        companyId: "1",
        proposalId: p.id,
        actor: "Op1",
        role: "operador_autorizado",
        executor,
        dataDir: dir,
        env: { ERP_WRITE_ENABLED: "true" },
      }),
      /Execução duplicada bloqueada/,
    );

    const loaded = await loadSession(dir);
    assert.equal(loaded.role, "auditor");
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Backup: verificação de espaço em disco insuficiente e Diagnóstico sem vazamento de senhas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-diag-"));
  try {
    const lowDisk = await checkDiskSpace(dir, Number.MAX_SAFE_INTEGER);
    assert.equal(lowDisk.ok, false);

    const diag = await runSystemDiagnostics({ dataDir: dir, appVersion: "1.0.0", commit: "test", checkSources: false });
    assert.equal(diag.backendStatus, "online");
    assert.equal(diag.erpWriteEnabled, false);
    const serialized = JSON.stringify(diag);
    assert.ok(!serialized.includes("password\":"));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
