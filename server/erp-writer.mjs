import { randomUUID } from "node:crypto";
import { createMandatoryBackup, verifyBackupIntegrity } from "./backup.mjs";
import { computeProposalHash, getProposalById, updateProposalStatus } from "./proposals.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";
import { normalizePositiveBigIntId } from "./ids.mjs";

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
  validateNcm = null,
  today = new Date().toISOString().slice(0, 10),
  dataDir = getDataDir(),
  env = process.env,
}) {
  companyId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
  const proposal = await getProposalById(companyId, proposalId, dataDir);
  if (!proposal) throw new Error("Proposta não encontrada para a empresa selecionada.");
  const proposalCompanyId = normalizePositiveBigIntId(proposal.companyId ?? companyId, "Identificador da empresa da proposta");
  if (proposalCompanyId !== companyId) throw new Error("A proposta pertence a uma empresa diferente da empresa selecionada.");
  normalizePositiveBigIntId(proposal.productId, "Identificador do produto da proposta");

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

  const ncmCheck = validateNcm ? await validateNcm({ changes: proposal.changes, currentRecord, referenceDate: today }) : null;

  // A simulação deve respeitar as mesmas limitações do gravador ANSG real.
  if (typeof executor.inspectGradeContext === "function") {
    const unsupported = proposal.changes.find((c) => !["ncm", "cstIbsCbs", "cClassTrib"].includes(c.field));
    if (unsupported) throw new Error(`Campo "${unsupported.field}" ainda não possui rotina de gravação ANSG autorizada.`);
    if (proposal.changes.some((c) => c.field === "cstIbsCbs" || c.field === "cClassTrib")) {
      const grade = await executor.inspectGradeContext(companyId, proposal.productId);
      if (!grade?.activeLines?.length) throw new Error("Produto sem grade tributária ativa.");
      if (grade.sharedCompaniesCount > 1 || (grade.sharedProductsCount > 1 && (!grade.isHomogeneousNcm || !proposal.authorizedGradeScope || proposal.authorizedGradeScope !== grade.scopeHash))) {
        throw new Error("Grade compartilhada: revisar todos os produtos atingidos antes de autorizar alterações.");
      }
      if (proposal.authorizedGradeScope && proposal.authorizedGradeScope !== grade.scopeHash) throw new Error("Escopo de grade alterado após aprovação.");
    }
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

  // 5. Inspecionar contexto de grade compartilhada (quando altera cstIbsCbs / cClassTrib) e criar backup obrigatório ANTES de tocar o banco
  const hasGradeChanges = proposal.changes.some((c) => c.field === "cstIbsCbs" || c.field === "cClassTrib");
  const preGradeContext =
    hasGradeChanges && typeof executor.inspectGradeContext === "function"
      ? await executor.inspectGradeContext(companyId, proposal.productId)
      : null;

  const backupRecords = [];
  for (const c of proposal.changes) {
    if ((c.field === "cstIbsCbs" || c.field === "cClassTrib") && preGradeContext?.activeLines?.length) {
      for (const line of preGradeContext.activeLines) {
        backupRecords.push({
          productId: proposal.productId,
          table: "public.fs_grade_trib_aliq",
          primaryKey: { id_grade_trib_aliq: line.idGradeTribAliq },
          field: c.field,
          beforeValue: c.field === "cstIbsCbs" ? line.cstIbsCbs : line.cClassTrib,
          afterValue: c.afterValue,
          idGradeTrib: preGradeContext.idGradeTrib,
          idGradeTribAliq: line.idGradeTribAliq,
          beforeCstId: line.idCstIbsCbs,
          beforeClassTribId: line.idClassTrib,
          sharedProductsCount: preGradeContext.sharedProductsCount,
          sharedCompanies: preGradeContext.sharedCompanies,
        });
      }
    } else {
      backupRecords.push({
        productId: proposal.productId,
        table: c.table,
        primaryKey: { id_emp: companyId, id_prod: proposal.productId },
        field: c.field,
        beforeValue: c.beforeValue,
        afterValue: c.afterValue,
        ...(c.field === "ncm" ? { beforeIdNcm: currentRecord.idNcm ?? null } : {}),
      });
    }
  }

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
      records: backupRecords,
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
      ...(ncmCheck ? { expectedNcm: ncmCheck.expectedNcm, officialNcm: ncmCheck.official } : {}),
      allowCreateMissingNcm: Boolean(proposal.allowCreateMissingNcm),
      allowSharedProductCompanies: Boolean(proposal.authorizedProductScope),
      authorizedProductScope: proposal.authorizedProductScope || null,
      allowSharedGrade: Boolean(proposal.authorizedGradeScope),
      authorizedGradeScope: proposal.authorizedGradeScope || null,
    });
    const expectedTotal = txResult.expectedAffectedRows ?? 1;
    if (txResult.affectedRows !== expectedTotal) {
      throw new Error(`Quantidade inesperada de registros afetados (${txResult.affectedRows}, esperado ${expectedTotal}). Transação revertida.`);
    }

    // 6b. Se houve alteração em grade tributária ou NCM, registrar os IDs posteriores reais no backup de confirmação
    if (txResult.gradeAudit?.affectedLines?.length || txResult.ncmAudit) {
      const enrichedRecords = backupRecords.map((rec) => {
        if (rec.field === "ncm" && txResult.ncmAudit) {
          return {
            ...rec,
            beforeIdNcm: txResult.ncmAudit.beforeIdNcm ?? rec.beforeIdNcm ?? null,
            afterIdNcm: txResult.ncmAudit.afterIdNcm ?? null,
            ...(txResult.ncmAudit.createdTbNcmId ? { createdTbNcmId: txResult.ncmAudit.createdTbNcmId } : {}),
          };
        }
        if (!rec.idGradeTribAliq) return rec;
        const match = txResult.gradeAudit?.affectedLines?.find((l) => l.idGradeTribAliq === rec.idGradeTribAliq);
        if (!match) return rec;
        return {
          ...rec,
          afterCstId: match.afterCstId,
          afterClassTribId: match.afterClassTribId,
        };
      });
      await createMandatoryBackup(
        {
          executionId,
          companyId,
          approvalId: proposal.approval.approvalId,
          actor,
          legalBasis: proposal.legalBasis,
          ruleVersion: proposal.ruleVersion,
          operationType: "atualizacao_individual",
          result: "aplicada_confirmada",
          records: enrichedRecords,
        },
        dataDir,
      );
      await verifyBackupIntegrity(executionId, dataDir);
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
      gradeAudit: txResult.gradeAudit ?? null,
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
  companyId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
  const verified = await verifyBackupIntegrity(executionId, dataDir);
  const backup = verified.body;
  normalizePositiveBigIntId(backup.companyId, "Identificador da empresa do backup");
  if (String(backup.companyId) !== String(companyId)) {
    throw new Error("Isolamento de empresa: este backup pertence a outra empresa.");
  }

  // Validar IDs do backup antes de consultar qualquer registro BIGINT no PostgreSQL.
  if (!Array.isArray(backup.records)) throw new Error("Backup inválido: lista de registros ausente.");
  for (const rec of backup.records) {
    normalizePositiveBigIntId(rec.productId, "Identificador do produto no backup");
    if (rec.idGradeTribAliq !== undefined && rec.idGradeTribAliq !== null) {
      normalizePositiveBigIntId(rec.idGradeTribAliq, "Identificador da linha da grade no backup");
    }
  }

  // Verificar conflitos posteriores no ERP (inclusive linha-a-linha em fs_grade_trib_aliq)
  const conflicts = [];
  const revertPlan = [];
  const gradeLineRevertMap = new Map();

  for (const rec of backup.records) {
    if (rec.idGradeTribAliq && typeof executor.inspectGradeContext === "function") {
      const gradeCtx = await executor.inspectGradeContext(companyId, rec.productId);
      const liveLine = gradeCtx?.activeLines?.find((l) => l.idGradeTribAliq === rec.idGradeTribAliq);
      const liveVal = liveLine ? String(rec.field === "cstIbsCbs" ? liveLine.cstIbsCbs : liveLine.cClassTrib).trim() : "";
      const expectedAfter = String(rec.afterValue ?? "").trim();
      if (!liveLine || liveVal !== expectedAfter) {
        conflicts.push({
          productId: rec.productId,
          idGradeTribAliq: rec.idGradeTribAliq,
          field: rec.field,
          expectedAfter,
          liveVal,
          originalBefore: rec.beforeValue,
        });
      } else {
        revertPlan.push({
          productId: rec.productId,
          table: rec.table,
          primaryKey: { id_grade_trib_aliq: rec.idGradeTribAliq },
          idGradeTrib: rec.idGradeTrib,
          idGradeTribAliq: rec.idGradeTribAliq,
          field: rec.field,
          beforeValue: liveVal,
          afterValue: rec.beforeValue,
        });
        if (!gradeLineRevertMap.has(rec.idGradeTribAliq)) {
          gradeLineRevertMap.set(rec.idGradeTribAliq, {
            idGradeTribAliq: rec.idGradeTribAliq,
            productId: rec.productId,
            restoreCstId: rec.beforeCstId ?? null,
            restoreClassTribId: rec.beforeClassTribId ?? null,
            expectedCurrentCstId: rec.afterCstId,
            expectedCurrentClassTribId: rec.afterClassTribId,
          });
        }
      }
      continue;
    }

    const current = await executor.readCurrentProduct(companyId, rec.productId);
    const liveVal = String(current?.[rec.field] ?? "").trim();
    const expectedAfter = String(rec.afterValue ?? "").trim();
    const idNcmMismatch =
      rec.field === "ncm" &&
      rec.afterIdNcm !== undefined &&
      rec.afterIdNcm !== null &&
      current?.idNcm !== undefined &&
      String(current.idNcm ?? "") !== String(rec.afterIdNcm);
    if (liveVal !== expectedAfter || idNcmMismatch) {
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
        primaryKey: { id_emp: companyId, id_prod: rec.productId },
        field: rec.field,
        beforeValue: liveVal,
        afterValue: rec.beforeValue,
        ...(rec.field === "ncm" && rec.beforeIdNcm !== undefined
          ? { restoreIdNcm: rec.beforeIdNcm, expectedCurrentIdNcm: rec.afterIdNcm ?? current?.idNcm ?? null }
          : {}),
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
        primaryKey: p.primaryKey || { id_emp: companyId, id_prod: p.productId },
        field: p.field,
        beforeValue: p.beforeValue,
        afterValue: p.afterValue,
        ...(p.idGradeTrib ? { idGradeTrib: p.idGradeTrib } : {}),
        ...(p.idGradeTribAliq ? { idGradeTribAliq: p.idGradeTribAliq } : {}),
      })),
    },
    dataDir,
  );

  // Reverter linhas de grade tributária (fs_grade_trib_aliq) pelos IDs exatos
  if (gradeLineRevertMap.size > 0) {
    const lines = [...gradeLineRevertMap.values()];
    const firstProdId = lines[0].productId;
    const tx = await executor.applyInTransaction({
      companyId,
      productId: firstProdId,
      revertGradeLines: lines,
    });
    const expectedTotal = tx.expectedAffectedRows ?? lines.length;
    if (tx.affectedRows !== expectedTotal) {
      throw new Error(`Falha ao reverter linhas da grade tributária: registros afetados divergentes (${tx.affectedRows} != ${expectedTotal}).`);
    }
  }

  // Reverter demais campos (ex: NCM em eq_prod) agrupados por produto
  const byProduct = new Map();
  for (const p of revertPlan) {
    if (p.idGradeTribAliq) continue;
    const arr = byProduct.get(p.productId) || [];
    arr.push(p);
    byProduct.set(p.productId, arr);
  }
  for (const [productId, changes] of byProduct) {
    const ncmRestoreChanges = changes.filter((ch) => ch.field === "ncm" && ch.restoreIdNcm !== undefined);
    const ncmRestoreRecords = ncmRestoreChanges.map((ch) => ({
      productId,
      restoreIdNcm: ch.restoreIdNcm,
      expectedCurrentIdNcm: ch.expectedCurrentIdNcm,
      expectedCurrentCode: ch.beforeValue,
    }));
    const otherChanges = changes.filter((ch) => !(ch.field === "ncm" && ch.restoreIdNcm !== undefined));
    if (ncmRestoreRecords.length > 0) {
      const tx = await executor.applyInTransaction({
        companyId,
        productId,
        changes: ncmRestoreChanges,
        revertNcmRecords: ncmRestoreRecords,
        expectedRows: ncmRestoreRecords.length,
      });
      if (tx.affectedRows !== ncmRestoreRecords.length) {
        throw new Error(`Falha ao reverter NCM do produto ${productId}: registros afetados divergentes.`);
      }
    }
    if (otherChanges.length > 0) {
      const tx = await executor.applyInTransaction({ companyId, productId, changes: otherChanges, expectedRows: 1 });
      if (tx.affectedRows !== 1) {
        throw new Error(`Falha ao reverter produto ${productId}: registros afetados divergentes.`);
      }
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
