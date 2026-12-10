import { randomUUID } from "node:crypto";
import { createMandatoryBackup, verifyBackupIntegrity } from "./backup.mjs";
import { computeProposalHash, getProposalById, updateProposalStatus } from "./proposals.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";

export function isErpWriteEnabled(env = process.env) {
  return String(env.ERP_WRITE_ENABLED || "false").toLowerCase() === "true";
}

/**
 * Executa a aplicação controlada de uma proposta aprovada (12 passos obrigatórios).
 * - Por padrão ERP_WRITE_ENABLED=false bloqueia qualquer gravação em produção.
 * - Aceita `executor` (real ou descartável em testes) e `dryRun` para simulação segura.
 */
export async function applyApprovedProposal({
  companyId,
  proposalId,
  actor,
  role,
  executor,
  dryRun = false,
  today = new Date().toISOString().slice(0, 10),
  dataDir = getDataDir(),
  env = process.env,
}) {
  const proposal = await getProposalById(companyId, proposalId, dataDir);
  if (!proposal) throw new Error("Proposta não encontrada para a empresa selecionada.");

  // 1. Verificar estado de aprovação, duplicidade e vigência futura
  if (proposal.status === "aplicada") {
    throw new Error(`Execução duplicada bloqueada: proposta ${proposalId.slice(0, 8)} já foi aplicada anteriormente (execução ${proposal.executionId}).`);
  }
  if (proposal.effectiveDate > today) {
    throw new Error(`Proposta programada para vigência futura (${proposal.effectiveDate}). Aplicação antecipada bloqueada.`);
  }
  if (proposal.status !== "aprovada" || !proposal.approval) {
    throw new Error(`Proposta precisa estar no estado "aprovada" antes da aplicação (estado atual: "${proposal.status}").`);
  }
  if (role !== "administrador" && role !== "operador_autorizado") {
    throw new Error("Permissão negada: apenas perfis 'operador_autorizado' ou 'administrador' podem aplicar atualizações.");
  }

  // 2. Revalidar integridade da aprovação (hash vinculado)
  const currentHash = computeProposalHash(proposal);
  if (currentHash !== proposal.approval.boundProposalHash) {
    await updateProposalStatus(companyId, proposalId, "aguardando_revisao", {
      actor,
      note: "Hash da proposta divergiu da aprovação original; nova aprovação exigida.",
    }, dataDir);
    throw new Error("A proposta divergiu do hash aprovado. Nova validação e aprovação são obrigatórias.");
  }

  // 3. Ler estado atual no ERP e detectar alterações simultâneas (drift)
  const currentRecord = await executor.readCurrentProduct(companyId, proposal.productId);
  if (!currentRecord) {
    throw new Error(`Produto ${proposal.productId} não localizado no ERP para revalidação.`);
  }

  const driftFields = [];
  for (const ch of proposal.changes) {
    const liveVal = String(currentRecord[ch.field] ?? "").trim();
    const expectedBefore = String(ch.beforeValue ?? "").trim();
    if (liveVal !== expectedBefore) {
      driftFields.push({ field: ch.field, expectedBefore, liveVal });
    }
  }

  if (driftFields.length > 0) {
    await updateProposalStatus(companyId, proposalId, "aguardando_revisao", {
      actor,
      note: `Alteração simultânea detectada no ERP antes da gravação (${driftFields.map((d) => d.field).join(", ")}).`,
    }, dataDir);
    throw new Error(
      `Cadastro alterado após a aprovação (conflito em: ${driftFields.map((d) => `${d.field} era "${d.expectedBefore}", agora "${d.liveVal}"`).join("; ")}). Nova aprovação obrigatória.`,
    );
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      proposalId,
      productId: proposal.productId,
      changes: proposal.changes,
      sharedGroupImpactCount: proposal.sharedGroupImpact?.length ?? 0,
      erpWriteEnabled: isErpWriteEnabled(env),
      message: "Simulação concluída sem divergências de concorrência. Nenhuma gravação foi executada.",
    };
  }

  // 4. Hard lock de segurança: ERP_WRITE_ENABLED=false
  if (!isErpWriteEnabled(env)) {
    throw new Error(
      "Gravação no ANSG bloqueada por segurança (ERP_WRITE_ENABLED=false). Libere apenas após validação formal, backup recuperável e autorização expressa do proprietário.",
    );
  }

  // 5. Backup obrigatório e verificação SHA-256 ANTES de tocar o banco
  const executionId = randomUUID();
  const backupMeta = await createMandatoryBackup(
    {
      executionId,
      companyId,
      approvalId: proposal.approval.approvalId,
      actor,
      legalBasis: proposal.legalBasis,
      ruleVersion: proposal.ruleVersion,
      operationType: "atualizacao_individual",
      records: proposal.changes.map((c) => ({
        productId: proposal.productId,
        table: c.table,
        primaryKey: { id_emp: companyId, id_prod: proposal.productId },
        field: c.field,
        beforeValue: c.beforeValue,
        afterValue: c.afterValue,
      })),
    },
    dataDir,
  );
  await verifyBackupIntegrity(executionId, dataDir);

  // 6. Executar em transação com validação de quantidade esperada de linhas afetadas
  await updateProposalStatus(companyId, proposalId, "em_execucao", { actor, executionId, note: "Transação iniciada." }, dataDir);

  try {
    const txResult = await executor.applyInTransaction({
      companyId,
      productId: proposal.productId,
      changes: proposal.changes,
      expectedRows: 1,
    });
    if (txResult.affectedRows !== 1) {
      throw new Error(`Quantidade inesperada de registros afetados (${txResult.affectedRows}, esperado 1). Transação revertida.`);
    }

    // 7. Conferir valores efetivamente gravados
    const afterRecord = await executor.readCurrentProduct(companyId, proposal.productId);
    for (const ch of proposal.changes) {
      if (String(afterRecord?.[ch.field] ?? "").trim() !== String(ch.afterValue ?? "").trim()) {
        throw new Error(`Verificação pós-gravação falhou para o campo ${ch.field}.`);
      }
    }

    await updateProposalStatus(companyId, proposalId, "aplicada", {
      actor,
      executionId,
      note: `Aplicada com sucesso. Backup SHA-256: ${backupMeta.sha256.slice(0, 12)}…`,
    }, dataDir);

    await appendAuditLog({
      category: "escrita_erp",
      action: "aplicar_proposta",
      actor,
      message: `Proposta ${proposalId.slice(0, 8)} aplicada ao produto ${proposal.productId} (execução ${executionId.slice(0, 8)}).`,
    }, dataDir);

    return {
      ok: true,
      dryRun: false,
      executionId,
      backupSha256: backupMeta.sha256,
      proposalId,
      productId: proposal.productId,
      affectedRows: txResult.affectedRows,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Falha na transação de gravação.";
    await updateProposalStatus(companyId, proposalId, "falha", { actor, executionId, note: msg }, dataDir);
    throw error;
  }
}

/**
 * Reversão controlada (simulação e aplicação) com detecção de conflitos posteriores.
 * Nunca sobrescreve silenciosamente alterações feitas posteriormente pelo ERP/Nereus.
 */
export async function revertExecution({
  executionId,
  companyId,
  actor,
  role,
  executor,
  dryRun = false,
  dataDir = getDataDir(),
  env = process.env,
}) {
  const verified = await verifyBackupIntegrity(executionId, dataDir);
  const backup = verified.body;
  if (String(backup.companyId) !== String(companyId)) {
    throw new Error("Isolamento de empresa: este backup pertence a outra empresa.");
  }

  // Verificar conflitos posteriores no ERP
  const conflicts = [];
  const revertPlan = [];
  for (const rec of backup.records) {
    const current = await executor.readCurrentProduct(companyId, rec.productId);
    const liveVal = String(current?.[rec.field] ?? "").trim();
    const expectedAfter = String(rec.afterValue ?? "").trim();
    if (liveVal !== expectedAfter) {
      conflicts.push({
        productId: rec.productId,
        field: rec.field,
        expectedAfter,
        liveVal,
        originalBefore: rec.beforeValue,
      });
    } else {
      revertPlan.push({
        productId: rec.productId,
        table: rec.table,
        field: rec.field,
        beforeValue: liveVal,
        afterValue: rec.beforeValue,
      });
    }
  }

  if (conflicts.length > 0) {
    return {
      ok: false,
      blockedByConflict: true,
      dryRun,
      executionId,
      conflicts,
      message: `Reversão bloqueada: ${conflicts.length} campo(s) foram alterados posteriormente no ERP. Revisão manual obrigatória.`,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      blockedByConflict: false,
      dryRun: true,
      executionId,
      revertPlan,
      message: "Simulação de reversão sem conflitos. Pronto para autorização.",
    };
  }

  if (role !== "administrador" && role !== "operador_autorizado") {
    throw new Error("Permissão negada: apenas 'operador_autorizado' ou 'administrador' podem executar reversões.");
  }
  if (!isErpWriteEnabled(env)) {
    throw new Error("Reversão no ANSG bloqueada por segurança (ERP_WRITE_ENABLED=false).");
  }

  const revertExecutionId = randomUUID();
  // Registrar a reversão como nova operação auditável (sem apagar histórico original)
  await createMandatoryBackup(
    {
      executionId: revertExecutionId,
      companyId,
      approvalId: `REVERT:${executionId}`,
      actor,
      legalBasis: `Reversão da execução ${executionId}`,
      ruleVersion: backup.ruleVersion,
      operationType: "reversao",
      records: revertPlan.map((p) => ({
        productId: p.productId,
        table: p.table,
        primaryKey: { id_emp: companyId, id_prod: p.productId },
        field: p.field,
        beforeValue: p.beforeValue,
        afterValue: p.afterValue,
      })),
    },
    dataDir,
  );

  // Agrupar por produto e reverter em transação
  const byProduct = new Map();
  for (const p of revertPlan) {
    const arr = byProduct.get(p.productId) || [];
    arr.push(p);
    byProduct.set(p.productId, arr);
  }
  for (const [productId, changes] of byProduct) {
    const tx = await executor.applyInTransaction({ companyId, productId, changes, expectedRows: 1 });
    if (tx.affectedRows !== 1) {
      throw new Error(`Falha ao reverter produto ${productId}: registros afetados divergentes.`);
    }
  }

  await appendAuditLog({
    category: "reversao",
    action: "reverter_execucao",
    actor,
    message: `Execução ${executionId.slice(0, 8)} revertida com sucesso (nova operação ${revertExecutionId.slice(0, 8)}).`,
  }, dataDir);

  return {
    ok: true,
    blockedByConflict: false,
    dryRun: false,
    originalExecutionId: executionId,
    revertExecutionId,
    revertedRecords: revertPlan.length,
  };
}
