import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, ExternalLink, GitCompare, History, Layers, RefreshCw, Search, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NCM_MAX_BYTES, NCM_OFFICIAL_URL, parseNcmCatalog, searchNcm, type NcmCatalog } from "@/services/fiscal-reference";
import { localApi, type NcmHierarchyNode } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const availabilityBadge: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  disponivel: { label: "Disponível", variant: "default" },
  indisponivel: { label: "Indisponível", variant: "destructive" },
  requer_credenciamento: { label: "Requer licença / ICP-Brasil", variant: "outline" },
  sem_api_publica: { label: "Sem API unificada", variant: "secondary" },
};

export function NcmTablesView({ showGovMatrix = false }: { showGovMatrix?: boolean }) {
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [checkingSources, setCheckingSources] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [hierarchyLevels, setHierarchyLevels] = useState<NcmHierarchyNode[]>([]);
  const [manualCatalog, setManualCatalog] = useState<{ name: string; catalog: NcmCatalog } | null>(null);
  const [manualError, setManualError] = useState("");
  const [diffSummary, setDiffSummary] = useState<{ added: number; removed: number; changed: number; notice: string } | null>(null);

  const statusQuery = useQuery({ queryKey: ["local", "ncm-status"], queryFn: localApi.getNcmStatus });
  const versionsQuery = useQuery({ queryKey: ["local", "ncm-versions"], queryFn: localApi.getNcmVersions });
  const sourcesQuery = useQuery({
    queryKey: ["local", "official-sources"],
    queryFn: () => localApi.getOfficialSources(false),
    enabled: showGovMatrix,
  });
  const searchQuery = useQuery({
    queryKey: ["local", "ncm-search", query],
    queryFn: () => localApi.searchNcm(query, 50),
    enabled: Boolean(!manualCatalog && statusQuery.data?.available && query.trim().length >= 2),
  });

  async function handleSyncOfficial() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await localApi.syncNcm();
      setManualCatalog(null);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Tabela oficial atualizada: ${res.snapshot.count.toLocaleString("pt-BR")} códigos (${res.published}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível atualizar a fonte oficial. A versão anterior foi preservada.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleLoadLatest() {
    setManualCatalog(null);
    const res = await statusQuery.refetch();
    if (res.data?.available) {
      toast.success(`Última versão local carregada (${res.data.count?.toLocaleString("pt-BR")} códigos).`);
    } else {
      toast.error("Nenhuma versão local encontrada. Clique em Atualizar tabela oficial.");
    }
  }

  async function handleInspectHierarchy(code: string) {
    setSelectedCode(code);
    try {
      const res = await localApi.getNcmHierarchy(code);
      setHierarchyLevels(res.levels);
    } catch {
      setHierarchyLevels([]);
    }
  }

  async function handleCompareLatestTwo() {
    const versions = versionsQuery.data?.versions ?? [];
    if (versions.length < 2) {
      toast.info("São necessárias ao menos 2 versões distintas arquivadas para comparar diferenças.");
      return;
    }
    try {
      const target = versions[0]!;
      const base = versions[1]!;
      const diff = await localApi.diffNcmVersions(base.sha256, target.sha256);
      setDiffSummary({ ...diff.summary, notice: diff.notice });
      toast.success("Comparação entre versões concluída.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao comparar versões NCM.");
    }
  }

  async function handleRefreshSources() {
    if (checkingSources) return;
    setCheckingSources(true);
    try {
      const fresh = await localApi.getOfficialSources(true);
      queryClient.setQueryData(["local", "official-sources"], fresh);
      toast.success("Disponibilidade das fontes oficiais verificada.");
    } catch {
      toast.error("Não foi possível consultar as fontes oficiais.");
    } finally {
      setCheckingSources(false);
    }
  }

  async function handleManualFile(file: File) {
    setManualError("");
    try {
      if (file.size > NCM_MAX_BYTES) throw new Error("Arquivo superior ao limite de 16 MiB.");
      const parsed = parseNcmCatalog(JSON.parse(await file.text()));
      setManualCatalog({ name: file.name, catalog: parsed });
      toast.success(`Arquivo manual carregado em memória (${parsed.entries.length.toLocaleString("pt-BR")} códigos).`);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : "Falha ao importar JSON NCM.");
    }
  }

  const results = manualCatalog ? searchNcm(manualCatalog.catalog, query, 50) : searchQuery.data?.results ?? [];

  return (
    <div className="space-y-6">
      {showGovMatrix && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Conectores de Fontes Governamentais Oficiais (9 Fontes)</CardTitle>
                <CardDescription>
                  Verificação real de endpoints públicos oficiais sem inventar APIs. Fontes que exigem certificado ICP-Brasil ou licença informam suas limitações e alternativas legítimas.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => void handleRefreshSources()} disabled={checkingSources}>
                <RefreshCw className={`size-4 ${checkingSources ? "animate-spin" : ""}`} />
                {checkingSources ? "Verificando..." : "Verificar fontes agora"}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Fonte Oficial</th>
                    <th className="px-3 py-2">Formato</th>
                    <th className="px-3 py-2">Disponibilidade</th>
                    <th className="px-3 py-2">Detalhes / Alternativa Legítima</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {sourcesQuery.data?.sources.map((src) => {
                    const badge = availabilityBadge[src.availability] ?? { label: src.availability, variant: "outline" as const };
                    return (
                      <tr key={src.id}>
                        <td className="px-3 py-2.5">
                          <a href={src.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                            {src.name} <ExternalLink className="size-3" />
                          </a>
                          <p className="text-[11px] text-muted-foreground">{src.authority}</p>
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{src.format}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {src.httpStatus && (
                            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                              HTTP {src.httpStatus} · {src.latencyMs}ms
                            </p>
                          )}
                        </td>
                        <td className="max-w-md px-3 py-2.5 text-muted-foreground">{src.notes}</td>
                      </tr>
                    );
                  })}
                  {!sourcesQuery.data && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                        Consultando disponibilidade das fontes oficiais...
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4 text-primary" />
                Base Nacional NCM — Receita Federal / Siscomex Classif
              </CardTitle>
              <CardDescription>
                Download oficial com hierarquia completa (Capítulo, Posição, Subposição e Item), vigência, ato legal e histórico de versões SHA-256.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => void handleSyncOfficial()} disabled={syncing}>
                <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Baixando fonte oficial..." : "Atualizar tabela oficial"}
              </Button>
              <Button type="button" variant="outline" onClick={() => void handleLoadLatest()} disabled={syncing}>
                Carregar última versão
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {statusQuery.data?.available && !manualCatalog ? (
            <div className="rounded-md border bg-muted/30 p-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-semibold tabular-nums">
                  {statusQuery.data.count?.toLocaleString("pt-BR")} códigos NCM completos · {statusQuery.data.published}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Ato legal: {statusQuery.data.act}</p>
              <p className="text-xs text-muted-foreground">
                Última verificação: {statusQuery.data.checkedAt ? new Date(statusQuery.data.checkedAt).toLocaleString("pt-BR") : "—"}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">SHA-256: {statusQuery.data.sha256}</p>
            </div>
          ) : manualCatalog ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3.5 text-sm">
              <p className="font-semibold">Arquivo manual carregado: {manualCatalog.name}</p>
              <p className="text-xs text-muted-foreground">
                {manualCatalog.catalog.entries.length.toLocaleString("pt-BR")} códigos · {manualCatalog.catalog.published} · {manualCatalog.catalog.act}
              </p>
            </div>
          ) : (
            <Alert>
              <AlertTitle>Nenhuma tabela NCM local carregada</AlertTitle>
              <AlertDescription>
                Clique em <strong>Atualizar tabela oficial</strong> para sincronizar os códigos vigentes do Siscomex Classif.
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ncm-search-input">
              Pesquisar NCM por código ou descrição (clique em um resultado para ver a hierarquia completa)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="ncm-search-input"
                className={`${inputClass} pl-9`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={!statusQuery.data?.available && !manualCatalog}
                placeholder="Ex.: 3923.21.10, 0101 ou embalagem plástica"
              />
            </div>
          </div>

          {selectedCode && hierarchyLevels.length > 0 && (
            <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                <Layers className="size-3.5" /> Hierarquia NCM para {selectedCode}
              </p>
              <div className="space-y-1.5">
                {hierarchyLevels.map((node, idx) => (
                  <div key={node.code} className="flex items-start gap-2 text-xs" style={{ paddingLeft: `${idx * 12}px` }}>
                    <Badge variant="outline" className="shrink-0 font-mono text-[11px]">{node.formatted || node.code}</Badge>
                    <span className="uppercase text-[10px] text-muted-foreground pt-0.5">{node.level}:</span>
                    <span>{node.description}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {query.trim().length >= 2 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Exibindo até 50 resultados. Clique em uma linha para inspecionar Capítulo, Posição, Subposição e Item.
              </p>
              <div className="max-h-96 overflow-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Código NCM</th>
                      <th className="px-3 py-2">Descrição Oficial</th>
                      <th className="px-3 py-2">Vigência</th>
                      <th className="px-3 py-2">Ato Legal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {results.length > 0 ? (
                      results.map((row) => (
                        <tr
                          key={row.code}
                          onClick={() => void handleInspectHierarchy(row.code)}
                          className={`cursor-pointer hover:bg-muted/40 ${selectedCode === row.code ? "bg-accent/50" : ""}`}
                        >
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold tabular-nums">{row.code}</td>
                          <td className="px-3 py-2 text-xs">{row.description}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                            {row.validFrom} a {row.validTo}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{row.act}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                          {searchQuery.isFetching ? "Pesquisando..." : "Nenhum código NCM encontrado para este termo."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Histórico de Versões Coletadas */}
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <History className="size-4 text-primary" /> Histórico de Versões NCM Arquivadas ({versionsQuery.data?.versions.length ?? 0})
              </p>
              <Button size="sm" variant="outline" onClick={() => void handleCompareLatestTwo()} disabled={(versionsQuery.data?.versions.length ?? 0) < 2}>
                <GitCompare className="size-3.5" /> Comparar últimas versões
              </Button>
            </div>
            {diffSummary && (
              <Alert>
                <AlertTitle>Comparação entre versões NCM</AlertTitle>
                <AlertDescription className="text-xs">
                  Adicionados: <strong>{diffSummary.added}</strong> · Ausentes na nova versão: <strong>{diffSummary.removed}</strong> · Alterados: <strong>{diffSummary.changed}</strong>. {diffSummary.notice}
                </AlertDescription>
              </Alert>
            )}
            {versionsQuery.data?.versions.length ? (
              <div className="space-y-1.5">
                {versionsQuery.data.versions.map((v) => (
                  <div key={v.sha256} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{v.published}</span>
                        <Badge variant={v.active ? "default" : "outline"}>{v.active ? "Ativa" : "Arquivada"}</Badge>
                        <span className="tabular-nums text-muted-foreground">{v.count.toLocaleString("pt-BR")} códigos</span>
                      </div>
                      <p className="text-muted-foreground">{v.act}</p>
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">{v.sha256.slice(0, 16)}…</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 text-xs text-muted-foreground">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-foreground">
              <Upload className="size-4 text-primary" />
              <span>Importar arquivo JSON NCM manual</span>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (f) void handleManualFile(f);
                }}
              />
            </label>
            <a href={NCM_OFFICIAL_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline">
              Fonte oficial Siscomex Classif (JSON) <ExternalLink className="size-3.5" />
            </a>
          </div>
          {manualError && <p className="text-xs text-destructive">{manualError}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
