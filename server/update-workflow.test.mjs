import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { listBackups, verifyBackupIntegrity } from "./backup.mjs";
import { applyApprovedProposal, isErpWriteEnabled, revertExecution } from "./erp-writer.mjs";
import { approveProposal, createProposal, getProposalById, listProposals, rejectProposal } from "./proposals.mjs";

// Executor descartável em memória para testar escrita transacional, rollback e conflitos sem tocar o ANSG real
function createDisposableExecutor(initialData) {
  const db = new Map(Object.entries(initialData).map(([k, v]) => [k, { ...v }]));
  return {
    db,
    async readCurrentProduct(companyId, productId) {
      const row = db.get(`${companyId}:${productId}`);
      return row ? { ...row } : null;
    },
    async applyInTransaction({ companyId, productId, changes, expectedRows = 1 }) {
      const key = `${companyId}:${productId}`;
      const existing = db.get(key);
      if (!existing) return { affectedRows: 0 };
      const next = { ...existing };
      for (const c of changes) next[c.field] = c.afterValue;
      db.set(key, next);
      return { affectedRows: expectedRows };
    },
  };
}

test("Propostas: dependências obrigatórias, permissões, rejeição, conflito e vigência futura", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-prop-"));
  try {
    // Bloqueia correção parcial incompatível (CST sem cClassTrib)
    await assert.rejects(
      createProposal({ companyId: "1", productId: "100", changes: [{ field: "cstIbsCbs", beforeValue: "", afterValue: "200" }] }, dir),
      /Dependência tributária obrigatória/,
    );

    // Vigência futura fica programada e bloqueada antes da data
    const future = await createProposal({
      companyId: "1",
      productId: "100",
      changes: [{ field: "ncm", beforeValue: "01012100", afterValue: "01012900" }],
      effectiveDate: "2027-01-01",
    }, dir);
    assert.equal(future.status, "programada_vigencia_futura");

    // Conflito gera proposta bloqueada que não pode ser aprovada
    const conflict = await createProposal({
      companyId: "1",
      productId: "101",
      changes: [{ field: "ncm", beforeValue: "01012100", afterValue: "01012900" }],
      conflictingRules: true,
    }, dir);
    assert.equal(conflict.status, "bloqueada");
    await assert.rejects(approveProposal("1", conflict.id, { actor: "Admin", role: "administrador" }, dir), /bloqueada/);

    // Perfil leitura não pode aprovar
    const p1 = await createProposal({
      companyId: "1",
      productId: "102",
      changes: [{ field: "ncm", beforeValue: "01012100", afterValue: "01012900" }],
    }, dir);
    await assert.rejects(approveProposal("1", p1.id, { actor: "Leitor", role: "leitura" }, dir), /Permissão negada/);

    // Rejeição auditada
    const rejected = await rejectProposal("1", p1.id, { actor: "Revisor", reason: "NCM incorreto" }, dir);
    assert.equal(rejected.status, "rejeitada");
    assert.equal(rejected.rejectionReason, "NCM incorreto");

    // Isolamento entre empresas
    assert.equal((await listProposals("2", {}, dir)).total, 0);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Escrita controlada: ERP_WRITE_ENABLED=false, detecção de alteração simultânea, backup SHA-256, reversão e conflito de reversão", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-write-"));
  try {
    assert.equal(isErpWriteEnabled({}), false);
    const executor = createDisposableExecutor({
      "1:500": { ncm: "01012100", cest: "", cstIbsCbs: "000", cClassTrib: "000001" },
    });

    const p = await createProposal({
      companyId: "1",
      productId: "500",
      productDescription: "Produto Descartável Teste",
      changes: [{ field: "ncm", table: "public.eq_prod", beforeValue: "01012100", afterValue: "01012900" }],
      legalBasis: "Resolução Gecex Teste",
    }, dir);

    await approveProposal("1", p.id, { actor: "Denner", role: "administrador" }, dir);

    // 1. Simulação (dryRun) passa sem gravar
    const sim = await applyApprovedProposal({
      companyId: "1",
      proposalId: p.id,
      actor: "Denner",
      role: "administrador",
      executor,
      dryRun: true,
      dataDir: dir,
      env: { ERP_WRITE_ENABLED: "false" },
    });
    assert.equal(sim.ok, true);
    assert.equal(executor.db.get("1:500").ncm, "01012100");

    // 2. Hard lock bloqueia gravação real quando ERP_WRITE_ENABLED=false
    await assert.rejects(
      applyApprovedProposal({
        companyId: "1",
        proposalId: p.id,
        actor: "Denner",
        role: "administrador",
        executor,
        dryRun: false,
        dataDir: dir,
        env: { ERP_WRITE_ENABLED: "false" },
      }),
      /ERP_WRITE_ENABLED=false/,
    );

    // 3. Execução real em ambiente descartável autorizado gera backup SHA-256 e grava
    const applied = await applyApprovedProposal({
      companyId: "1",
      proposalId: p.id,
      actor: "Denner",
      role: "administrador",
      executor,
      dryRun: false,
      dataDir: dir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(applied.ok, true);
    assert.equal(executor.db.get("1:500").ncm, "01012900");
    assert.equal((await getProposalById("1", p.id, dir)).status, "aplicada");

    const backups = await listBackups("1", dir);
    assert.equal(backups.length, 1);
    assert.equal(backups[0].integrityValid, true);
    assert.equal((await verifyBackupIntegrity(applied.executionId, dir)).valid, true);

    // 4. Conflito de reversão: se o ERP alterar o produto depois, reversão automática é BLOQUEADA
    executor.db.get("1:500").ncm = "01013000";
    const conflictRevert = await revertExecution({
      executionId: applied.executionId,
      companyId: "1",
      actor: "Denner",
      role: "administrador",
      executor,
      dryRun: false,
      dataDir: dir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(conflictRevert.blockedByConflict, true);
    assert.equal(executor.db.get("1:500").ncm, "01013000");

    // 5. Sem conflito posterior, reversão restaura valor anterior e preserva histórico
    executor.db.get("1:500").ncm = "01012900";
    const reverted = await revertExecution({
      executionId: applied.executionId,
      companyId: "1",
      actor: "Denner",
      role: "administrador",
      executor,
      dryRun: false,
      dataDir: dir,
      env: { ERP_WRITE_ENABLED: "true" },
    });
    assert.equal(reverted.ok, true);
    assert.equal(executor.db.get("1:500").ncm, "01012100");
    assert.equal((await listBackups("1", dir)).length, 2); // backup original + registro da reversão

    // 6. Alteração simultânea após aprovação bloqueia gravação
    const p2 = await createProposal({
      companyId: "1",
      productId: "500",
      changes: [{ field: "ncm", table: "public.eq_prod", beforeValue: "01012100", afterValue: "01019000" }],
    }, dir);
    await approveProposal("1", p2.id, { actor: "Denner", role: "administrador" }, dir);
    executor.db.get("1:500").ncm = "99999999"; // Nereus alterou simultaneamente
    await assert.rejects(
      applyApprovedProposal({
        companyId: "1",
        proposalId: p2.id,
        actor: "Denner",
        role: "administrador",
        executor,
        dryRun: false,
        dataDir: dir,
        env: { ERP_WRITE_ENABLED: "true" },
      }),
      /Cadastro alterado após a aprovação/,
    );
    assert.equal((await getProposalById("1", p2.id, dir)).status, "aguardando_revisao");

    // 7. Backup adulterado falha na verificação SHA-256
    const bkPath = join(dir, "backups", `exec-${applied.executionId}.json`);
    const tampered = (await readFile(bkPath, "utf8")).replace("01012100", "00000000");
    await writeFile(bkPath, tampered, "utf8");
    await assert.rejects(verifyBackupIntegrity(applied.executionId, dir), /SHA-256/);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
