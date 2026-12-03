import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck } from "lucide-react";
import { useMemo, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  archiveImpact, compareFiscalDates, createClassificationDraft, evaluateClassification,
} from "@/services/fiscal-classification";
import { loadClassificationCatalog, loadClassificationProducts } from "@/services/fiscal-classification-data";

const fieldClass = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const calendarDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const statuses = {
  bloqueada: "Análise bloqueada", sem_regra: "Sem regra aplicável", divergente: "Divergência identificada",
  sem_diferenca: "Sem divergência nos campos avaliados",
};
const impacts = {
  sem_recorte: "Sem publicação anterior com data comparável",
  sem_mapeamento: "Faltam regras parametrizadas vinculadas ao recorte",
  indeterminado: "Indeterminado: análise bloqueada em uma das datas",
  possivel_impacto: "Possível impacto associado a esta alteração",
  sem_diferenca: "Nenhuma diferença associada demonstrada",
};

function fiscalToday() {
  const parts = calendarDate.formatToParts(new Date());
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
}

function validDate(value: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function valueLabel(value: string | number | boolean | null | undefined) {
  return value === null ? "Não informado" : value === undefined ? "Não determinado" :
    typeof value === "boolean" ? value ? "Sim" : "Não" : String(value);
}

export function ClassificationWorkspace({ database, userId, companyId }: { database: SupabaseClient; userId: string; companyId: string }) {
  const [page, setPage] = useState(0);
  const [productId, setProductId] = useState("");
  const [archiveId, setArchiveId] = useState("");
  const [baseDate, setBaseDate] = useState(fiscalToday);
  const [comparisonDate, setComparisonDate] = useState(() => `${Number(fiscalToday().slice(0, 4)) + 1}-01-01`);
  const queryKey = ["fiscal-dashboard", userId, "company", companyId, "classification"] as const;
  const catalog = useQuery({
    queryKey: [...queryKey, "catalog"], gcTime: 0, retry: false,
    queryFn: ({ signal }) => loadClassificationCatalog(database, companyId, signal),
  });
  const products = useQuery({
    queryKey: [...queryKey, "products", page], gcTime: 0, retry: false,
    queryFn: ({ signal }) => loadClassificationProducts(database, companyId, page, signal),
  });
  const loading = catalog.isFetching || products.isFetching;
  const error = catalog.isError || products.isError;
  const active = !loading && !error;
  const data = active ? catalog.data : undefined;
  const productData = active ? products.data : undefined;
  const subject = productData?.subjects.find(({ product }) => product.id === productId) ?? productData?.subjects[0];
  const events = useMemo(() => data?.archive.filter((event) => event.previous_id !== null)
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from) || a.id.localeCompare(b.id)) ?? [], [data]);
  const selectedEvent = events.find((event) => event.id === archiveId);
  const base = useMemo(() => data && subject && validDate(baseDate) ? evaluateClassification(data, subject, baseDate) : null, [data, subject, baseDate]);
  const comparison = useMemo(() => data && subject && validDate(comparisonDate) ? evaluateClassification(data, subject, comparisonDate) : null, [data, subject, comparisonDate]);
  const impactByProduct = useMemo(() => data && selectedEvent && productData ? productData.subjects.map((item) => ({
    product: item.product, impact: archiveImpact(data, item, selectedEvent),
  })) : [], [data, selectedEvent, productData]);
  const crossDate = base && comparison && base.status !== "bloqueada" && comparison.status !== "bloqueada" ? compareFiscalDates(base, comparison) : null;
  const today = fiscalToday();
  const canExport = subject && base?.status === "divergente" && base.on === today;

  function exportDraft() {
    if (!subject || !base || !active) return;
    const draft = createClassificationDraft(subject, base, fiscalToday());
    if (!draft) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `minuta-fiscal-${draft.productId}-${draft.referenceDate}.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardCheck aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          <h2>Classificação e simulação fiscal</h2>
        </CardTitle>
        <CardDescription>Compare vigências usando o espelho atual dos cadastros. Não há gravação no ERP nem alteração de propostas existentes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && <p role="status" className="text-sm text-muted-foreground">Consultando catálogo e produtos…</p>}
        {!loading && error && (
          <Alert variant="destructive">
            <AlertDescription>
              Não foi possível carregar os dados completos da análise. Confira as permissões, a migração do acervo e os limites de consulta.
            </AlertDescription>
            <Button className="mt-3" type="button" size="sm" variant="outline" onClick={() => {
              void catalog.refetch(); void products.refetch();
            }}>Tentar novamente</Button>
          </Alert>
        )}
        {productData && data && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</Button>
              <span className="text-sm text-muted-foreground">Página {page + 1}</span>
              <Button type="button" size="sm" variant="outline" disabled={!productData.hasNext} onClick={() => setPage(page + 1)}>Próxima</Button>
            </div>
            {!subject ? <p className="text-sm text-muted-foreground">Nenhum produto do espelho nesta página.</p> : (
              <>
                <div className="grid min-w-0 gap-3 sm:grid-cols-3">
                  <label className="min-w-0 space-y-1 text-sm font-medium">
                    <span>Produto</span>
                    <select className={fieldClass} value={subject.product.id} onChange={(e) => setProductId(e.target.value)}>
                      {productData.subjects.map(({ product }) => <option key={product.id} value={product.id}>{product.description || "Sem descrição"} · {product.gtin || product.id}</option>)}
                    </select>
                  </label>
                  <label className="min-w-0 space-y-1 text-sm font-medium">
                    <span>Data de referência</span>
                    <input className={fieldClass} type="date" max="9999-12-31" value={baseDate} onChange={(e) => setBaseDate(e.target.value)} />
                  </label>
                  <label className="min-w-0 space-y-1 text-sm font-medium">
                    <span>Data de comparação</span>
                    <input className={fieldClass} type="date" max="9999-12-31" value={comparisonDate} onChange={(e) => setComparisonDate(e.target.value)} />
                  </label>
                </div>
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  NCM: {subject.product.ncm || "—"} · CEST: {subject.product.cest || "—"} · GTIN: {subject.product.gtin || "—"} · Contextos: {subject.contexts.length}
                </p>
                <div className="grid min-w-0 items-start gap-3 lg:grid-cols-2">
                  {[{ title: "Referência", result: base }, { title: "Comparação", result: comparison }].map(({ title, result }) => (
                    <div key={title} className="min-w-0 space-y-2 rounded-lg border p-4 text-sm [overflow-wrap:anywhere]">
                      <h3 className="font-semibold">{title}</h3>
                      {result ? <>
                        <Badge variant={result.status === "bloqueada" ? "destructive" : "secondary"}>{statuses[result.status]}</Badge>
                        {result.blockers.length > 0 && <ul className="list-disc space-y-1 pl-5">{result.blockers.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
                        {result.decisions.length > 0 && <ul className="space-y-2">
                          {result.decisions.map((item) => <li key={JSON.stringify([item.contextId, item.field])}>
                            <p>{item.field}: {valueLabel(item.current)} → {valueLabel(item.expected)}</p>
                            <p className="text-xs text-muted-foreground">{item.contextId ? `Contexto ${item.contextId}` : "Cadastro geral"}</p>
                          </li>)}
                        </ul>}
                        {result.candidates.length > 0 && <details>
                          <summary className="cursor-pointer font-medium">Enquadramentos e fundamentação</summary>
                          <ul className="mt-2 space-y-2">
                            {result.candidates.map(({ contextId, evidence, selected }) => <li key={JSON.stringify([contextId, evidence.ruleId])}>
                              <p>{evidence.tax} · {evidence.code} v{evidence.version} · prioridade {evidence.priority} · {selected ? "Selecionada" : "Não selecionada"}</p>
                              <p className="text-xs text-muted-foreground">{contextId ? `Contexto ${contextId}` : "Cadastro geral"} · {evidence.legalReference} · {evidence.series} {evidence.archiveVersion}</p>
                              <p className="text-xs text-muted-foreground">{evidence.justification}</p>
                            </li>)}
                          </ul>
                        </details>}
                      </> : <p className="text-muted-foreground">Informe uma data válida.</p>}
                    </div>
                  ))}
                </div>
                <div className="space-y-2 text-sm [overflow-wrap:anywhere]">
                  <h3 className="font-semibold">Diferenças entre as datas</h3>
                  {crossDate?.length ? <ul className="list-disc space-y-1 pl-5">
                    {crossDate.map(({ before, after }) => {
                      const item = before ?? after;
                      if (!item) return null;
                      return <li key={JSON.stringify([item.contextId, item.field])}>{item.field}{item.contextId ? ` (${item.contextId})` : ""}: {valueLabel(before?.expected)} → {valueLabel(after?.expected)}</li>;
                    })}
                  </ul> : <p className="text-muted-foreground">{crossDate ? "Nenhuma diferença nos resultados determinados." : "A comparação exige duas datas válidas e análises sem bloqueios."}</p>}
                  <p className="text-muted-foreground">A minuta não é executável: registra as diferenças, o cadastro consultado e a base legal para revisão. Só pode ser emitida para a data atual, sem bloqueios.</p>
                  <Button type="button" variant="outline" disabled={!canExport} onClick={exportDraft}>Exportar minuta fundamentada</Button>
                </div>
                <div className="space-y-2 border-t pt-4 text-sm [overflow-wrap:anywhere]">
                  <label className="block min-w-0 space-y-1 font-medium">
                    <span>Impacto de uma alteração do acervo nesta página</span>
                    <select className={fieldClass} value={selectedEvent?.id ?? ""} onChange={(e) => setArchiveId(e.target.value)}>
                      <option value="">{events.length ? "Selecione uma versão ou revogação" : "Nenhuma alteração encadeada no acervo"}</option>
                      {events.map((event) => <option key={event.id} value={event.id}>{event.valid_from} · {event.series} · {event.version} · {event.event === "revogacao" ? "Revogação" : "Publicação"}</option>)}
                    </select>
                  </label>
                  {selectedEvent && <>
                    <p className="text-muted-foreground">{selectedEvent.legal_reference}. Compara o dia anterior com o início informado no acervo. A associação depende de regras vinculadas e não demonstra causalidade nem cobertura de todo o catálogo.</p>
                    <ul className="divide-y">
                      {impactByProduct.map(({ product, impact }) => <li key={product.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                        <span className="min-w-0">{product.description || "Produto sem descrição"} · {product.gtin || product.id}</span>
                        <Badge className="max-w-full whitespace-normal" variant={impact === "possivel_impacto" ? "default" : "outline"}>{impacts[impact]}</Badge>
                      </li>)}
                    </ul>
                  </>}
                </div>
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
