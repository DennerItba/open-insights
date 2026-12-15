import { normalizeNcm } from "../src/services/fiscal-local-core.js";

export function requiresNcmPreflight(changes = []) {
  return changes.some(c => ["ncm", "cstIbsCbs", "cClassTrib"].includes(c.field));
}
export function validateNcmPreflight({ changes, currentRecord, catalog, referenceDate }) {
  if (!requiresNcmPreflight(changes)) return null;
  if (!catalog?.entries?.length) throw new Error("Tabela NCM oficial indisponível. Sincronize antes da atualização fiscal.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) throw new Error("Data de referência NCM inválida.");
  const ncmChanges = changes.filter(c => c.field === "ncm");
  if (ncmChanges.length > 1) throw new Error("A proposta contém mais de uma alteração de NCM.");
  const current = normalizeNcm(String(currentRecord?.ncm ?? "").trim());
  const target = ncmChanges.length ? normalizeNcm(String(ncmChanges[0].afterValue ?? "").trim()) : current;
  const official = target && catalog.entries.find(e => e.code === target && e.validFrom <= referenceDate && e.validTo >= referenceDate);
  if (!official) throw new Error("NCM ausente, inválido ou não vigente na tabela oficial. Corrija e aprove o NCM antes de atualizar IBS/CBS.");
  if (changes.some(c => c.field === "cstIbsCbs" || c.field === "cClassTrib") && ncmChanges.length && current !== target) {
    throw new Error("Aplique primeiro a correção de NCM e refaça a análise IBS/CBS com o novo código.");
  }
  return { expectedNcm: String(currentRecord?.ncm ?? "").trim(), target, official };
}
