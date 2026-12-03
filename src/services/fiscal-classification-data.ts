import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { classificationRows, type FiscalCatalog, type FiscalSubject } from "./fiscal-classification";

const pageSize = 200;
const catalogLimit = 5_000;
const contextLimit = 1_000;
export const classificationProductPage = 12;

function checkScope<T extends { company_id: string }>(rows: T[], companyId: string) {
  if (rows.some((row) => row.company_id !== companyId)) throw new Error("A consulta retornou dados fora da empresa selecionada.");
  return rows;
}

async function collect<T>(load: (from: number, to: number) => Promise<T[]>, limit: number) {
  const result: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const items = await load(offset, offset + pageSize - 1);
    result.push(...items);
    if (result.length > limit) throw new Error("O limite seguro de registros foi excedido. A análise não foi realizada com dados parciais.");
    if (items.length < pageSize) return result;
  }
}

export async function loadClassificationCatalog(database: SupabaseClient, companyId: string, signal: AbortSignal): Promise<FiscalCatalog> {
  const scope = z.string().uuid().parse(companyId);
  const [companyResponse, rules, archive] = await Promise.all([
    database.from("companies").select("id,uf,regime").eq("id", scope).abortSignal(signal).single(),
    collect(async (from, to) => {
      const { data, error } = await database.from("tax_rules")
        .select("id,company_id,code,version,tax,scope,outputs,status,valid_from,valid_to,document_id,justification,created_by,approved_by,approved_at")
        .eq("company_id", scope).eq("is_example", false).in("status", ["aprovada", "revogada"])
        .order("id").range(from, to).abortSignal(signal);
      if (error) throw new Error("Não foi possível consultar as regras aprovadas ou revogadas.");
      return checkScope(classificationRows.rule.array().parse(data), scope);
    }, catalogLimit),
    collect(async (from, to) => {
      const { data, error } = await database.from("fiscal_archive_versions")
        .select("id,company_id,source_id,previous_id,series,version,event,valid_from,valid_to,legal_reference,document_url,sha256")
        .eq("company_id", scope).order("id").range(from, to).abortSignal(signal);
      if (error) throw new Error("Não foi possível consultar o acervo revisado. Confira a migração e as permissões.");
      return checkScope(classificationRows.archive.array().parse(data), scope);
    }, catalogLimit),
  ]);
  if (companyResponse.error) throw new Error("Não foi possível consultar o perfil tributário da empresa.");
  const company = classificationRows.company.parse(companyResponse.data);
  if (company.id !== scope) throw new Error("Perfil tributário fora da empresa selecionada.");

  const ids = [...new Set(rules.flatMap((rule) => rule.document_id ? [rule.document_id] : []))];
  const documents: FiscalCatalog["documents"] = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const requested = ids.slice(offset, offset + 100);
    const { data, error } = await database.from("legal_documents")
      .select("id,company_id,source_id,url,reference,content_hash,created_by,verified_by,verified_at,is_example")
      .eq("company_id", scope).in("id", requested).abortSignal(signal);
    if (error) throw new Error("Não foi possível conferir a documentação legal das regras.");
    const rows = checkScope(classificationRows.document.array().parse(data), scope);
    if (rows.some((row) => !requested.includes(row.id))) throw new Error("Documentação fora do escopo solicitado.");
    documents.push(...rows);
  }
  return { company, rules, archive, documents };
}

export async function loadClassificationProducts(database: SupabaseClient, companyId: string, page: number, signal: AbortSignal) {
  const scope = z.string().uuid().parse(companyId);
  const start = z.number().int().min(0).max(Math.floor((2_147_483_647 - classificationProductPage) / classificationProductPage)).parse(page) * classificationProductPage;
  const { data, error } = await database.from("products")
    .select("id,company_id,description,ncm,cest,gtin,origem,fiscal,synced_at")
    .eq("company_id", scope).eq("is_example", false).order("id").range(start, start + classificationProductPage).abortSignal(signal);
  if (error) throw new Error("Não foi possível consultar os produtos do espelho fiscal.");
  const products = checkScope(classificationRows.product.array().parse(data), scope);
  const visible = products.slice(0, classificationProductPage);
  const ids = visible.map((row) => row.id);
  const contexts = ids.length ? await collect(async (from, to) => {
    const response = await database.from("product_tax_contexts")
      .select("id,company_id,product_id,context,fiscal,synced_at")
      .eq("company_id", scope).in("product_id", ids).order("id").range(from, to).abortSignal(signal);
    if (response.error) throw new Error("Não foi possível consultar os contextos tributários dos produtos desta página.");
    const rows = checkScope(classificationRows.context.array().parse(response.data), scope);
    if (rows.some((row) => !ids.includes(row.product_id))) throw new Error("Contexto fora dos produtos solicitados.");
    return rows;
  }, contextLimit) : [];
  const subjects: FiscalSubject[] = visible.map((product) => ({
    product, contexts: contexts.filter((row) => row.product_id === product.id),
  }));
  return { subjects, hasNext: products.length > classificationProductPage };
}
