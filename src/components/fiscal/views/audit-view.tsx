import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Download,
  FileSpreadsheet,
  Play,
  Search,
  ShieldCheck,
  Square,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { ModuleId } from "@/components/fiscal/modules";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type MassAuditJobView } from "@/services/local-api";

const STATUS_META: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  referencia_oficial_localizada: { label: "Conforme", variant: "default" },
  divergencia_identificada: { label: "Divergência", variant: "destructive" },
  multiplos_enquadramentos: { label: "Múltiplos CESTs", variant: "secondary" },
  revisao_especializada: { label: "Revisão", variant: "outline" },
};

const ORIGEM_LABEL: Record<string, string> = {
  config_trib_prod: "Config. Prod.",
  config_trib_ncm: "Config. NCM",
  grade_trib: "Grade",
  ausente: "Sem regra",
};

function formatDuration(ms?: number | null): string {
  if (!ms || ms <= 0) return "0,0s";
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1).replace(".", ",")}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min}m ${String(rem).padStart(2, "0")}s`;
}

export function AuditView({
  onOpenSettings,
  onNavigate,
}: {
  onOpenSettings: () => void;
  onNavigate?: (id: ModuleId) => void;
}) {
  const queryClient = useQueryClient();
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [filter, setFilter] = useState("todos");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [starting, setStarting] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [referenceDate, setReferenceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const notifiedCompletedJob = useRef<string | null>(null);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });

  const latestQuery = useQuery({
    queryKey: ["local", "audit-latest", filter, search, page, pageSize],
    queryFn: () => localApi.getLatestMassAudit({ filter, q: search, page, pageSize }),
    enabled: Boolean(healthQuery.data?.configured && !activeJobId),
  });

  const jobQuery = useQuery({
    queryKey: ["local", "audit-job", activeJobId, filter, search, page, pageSize],
    queryFn: () => localApi.getMassAuditJob(activeJobId!, { filter, q: search, page, pageSize }),
    enabled: Boolean(activeJobId),
    refetchInterval: (query) => (query.state.data?.status === "running" ? 500 : false),
  });

  const job: MassAuditJobView | null = activeJobId ? jobQuery.data ?? null : latestQuery.data?.job ?? null;
  const isRunning = job?.status === "running";

  useEffect(() => {
    const completed = jobQuery.data;
    if (completed?.status === "completed" && notifiedCompletedJob.current !== completed.id) {
      notifiedCompletedJob.current = completed.id;
      toast.success(
        `Auditoria completa concluída: ${completed.metrics.produtosAnalisados.toLocaleString("pt-BR")} produtos analisados em ${formatDuration(completed.elapsedMs)}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["local", "audit-latest"] });
    }
  }, [jobQuery.data, queryClient]);

  async function handleStart() {
    if (starting || isRunning) return;
    setStarting(true);
    try {
      const started = await localApi.startMassAudit(referenceDate);
      setActiveJobId(started.id);
      setPage(1);
      toast.info("Auditoria completa iniciada em todos os produtos ativos (somente leitura no ANSG).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao iniciar auditoria completa.");
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    try {
      await localApi.cancelMassAuditJob(activeJobId);
      toast.warning("Auditoria completa cancelada pelo operador.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível cancelar.");
    }
  }

  async function handleExport(format: "csv" | "json") {
    if (!job || exporting) return;
    setExporting(format);
    try {
      const exportParams: { jobId?: string; filter?: string; q?: string; format?: "csv" | "json" } = {
        filter,
        q: search,
        format,
      };
      if (activeJobId) exportParams.jobId = activeJobId;
      const url = localApi.getMassAuditExportUrl(exportParams);
      const res = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Falha na exportação (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      const dateTag = new Date().toISOString().slice(0, 10);
      a.download = `auditoria-fiscal-emp${job.companyId}-${filter}-${dateTag}.${format}`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
      toast.success(
        `Exportado (${job.filteredTotal.toLocaleString("pt-BR")} produtos) em ${format === "csv" ? "Excel/CSV" : "JSON"}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao exportar auditoria.");
    } finally {
      setExporting(null);
    }
  }

  function applyFilter(nextFilter: string) {
    setFilter(nextFilter);
    setPage(1);
  }

  const totalPages = job ? Math.max(1, Math.ceil(job.filteredTotal / job.pageSize)) : 1;
  const m = job?.metrics;
  const totalAnalyzed = m?.produtosAnalisados ?? 0;
  const conformes = m?.conformes ?? Math.max(0, totalAnalyzed - (m?.divergenciasIdentificadas ?? 0));
  const revisao = m?.revisaoEspecializada ?? 0;
  const cobertosIbsCbs = m?.cobertosIbsCbs ?? 0;
  const semIbsCbs = m?.semIbsCbs ?? 0;
  const coberturaPct = totalAnalyzed > 0 ? Math.round((cobertosIbsCbs / totalAnalyzed) * 100) : 0;
  const ncmProblemas = (m?.semNcm ?? 0) + (m?.ncmFormatoInvalido ?? 0) + (m?.ncmNaoLocalizado ?? 0);
  const semEan = m?.semEan ?? 0;
  const isCandidatos = m?.isCandidatos ?? 0;

  return (
    <div className="space-y-5">
      {!healthQuery.data?.configured ? (
        <Alert>
          <AlertTriangle className="size-4" />
          <AlertTitle>Conexão ANSG necessária</AlertTitle>
          <AlertDescription className="mt-2 flex items-center justify-between gap-3">
            <span>Configure a conexão ANSG e selecione uma empresa para auditar todos os produtos cadastrados.</span>
            <Button size="sm" onClick={onOpenSettings}>
              Ir para Configurações
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  <ClipboardCheck className="size-4 text-primary" />
                  Auditoria Fiscal Completa — {healthQuery.data.companyName || `Empresa ${healthQuery.data.companyId}`}
                </CardTitle>
                <CardDescription>
                  Audita 100% dos produtos ativos do banco ANSG (NCM oficial, EAN/GTIN, CEST, cobertura IBS/CBS em
                  Configuração Tributária e Grades, e Imposto Seletivo).
                </CardDescription>
                {job?.context?.regimeLabel && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <Badge variant="secondary" className="gap-1">
                      <ShieldCheck className="size-3.5" />
                      {job.context.regimeLabel}
                    </Badge>
                    <span className="text-muted-foreground">Vigência: {job.context.referenceDate}</span>
                    {job.reference?.published && (
                      <span className="text-muted-foreground">· NCM oficial: {job.reference.published}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-muted-foreground">
                  Data das regras
                  <input
                    type="date"
                    value={referenceDate}
                    disabled={Boolean(isRunning)}
                    onChange={(e) => setReferenceDate(e.target.value)}
                    className="mt-1 block h-9 rounded-md border bg-background px-2.5 text-xs text-foreground"
                  />
                </label>
                {!isRunning ? (
                  <Button type="button" onClick={() => void handleStart()} disabled={starting || !referenceDate}>
                    <Play className="size-4" />
                    {starting ? "Iniciando..." : "Iniciar auditoria completa"}
                  </Button>
                ) : (
                  <Button type="button" variant="destructive" onClick={() => void handleCancel()}>
                    <Square className="size-4" /> Cancelar
                  </Button>
                )}
                {job && !isRunning && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={exporting !== null}
                      onClick={() => void handleExport("csv")}
                      title="Baixa todos os produtos do filtro atual em planilha CSV compatível com Excel"
                    >
                      <FileSpreadsheet className="size-4" />
                      {exporting === "csv" ? "Exportando..." : "Exportar Excel (CSV)"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={exporting !== null}
                      onClick={() => void handleExport("json")}
                      title="Baixa todos os produtos do filtro atual em JSON"
                    >
                      <Download className="size-4" />
                      {exporting === "json" ? "..." : "JSON"}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {!job && !latestQuery.isLoading && (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Nenhuma auditoria completa executada ainda para esta empresa. Clique em{" "}
                <strong className="text-foreground">Iniciar auditoria completa</strong> para analisar todos os produtos
                ativos.
              </div>
            )}

            {job && (
              <>
                {/* Barra de Progresso */}
                <div className="space-y-2 rounded-lg border bg-muted/25 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={
                          job.status === "completed"
                            ? "default"
                            : job.status === "running"
                              ? "secondary"
                              : "destructive"
                        }
                      >
                        {job.status === "running"
                          ? "Auditando todos os produtos..."
                          : job.status === "completed"
                            ? "Auditoria concluída"
                            : job.status === "cancelled"
                              ? "Cancelada"
                              : "Erro"}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-muted-foreground">
                        <Clock className="size-3.5" />
                        {formatDuration(job.elapsedMs)}
                      </span>
                      {job.finishedAt && (
                        <span className="text-muted-foreground">
                          · Última execução: {new Date(job.finishedAt).toLocaleString("pt-BR")}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-medium tabular-nums">
                      {job.metrics.produtosAnalisados.toLocaleString("pt-BR")} /{" "}
                      {job.metrics.totalProdutos.toLocaleString("pt-BR")} produtos ({job.progress}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full transition-all duration-300 ${
                        job.status === "failed"
                          ? "bg-destructive"
                          : job.status === "completed"
                            ? "bg-emerald-600"
                            : "bg-primary"
                      }`}
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  {job.error && <p className="text-xs text-destructive">{job.error}</p>}
                </div>

                {/* Alerta rápido para corrigir produtos sem regra IBS/CBS no Nereus */}
                {!isRunning && semIbsCbs > 0 && onNavigate && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs">
                    <span>
                      <strong>{semIbsCbs.toLocaleString("pt-BR")} produtos</strong> ainda estão sem regra IBS/CBS
                      configurada no Nereus ({coberturaPct}% cobertos).
                    </span>
                    <Button size="sm" variant="outline" onClick={() => onNavigate("atualizacao-massa")}>
                      Aplicar regras no Nereus <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                )}

                {/* Indicadores Clicáveis */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    {
                      id: "todos",
                      label: "Total auditado",
                      value: totalAnalyzed,
                      sub: `de ${job.metrics.totalProdutos.toLocaleString("pt-BR")} ativos`,
                      tone: "neutral" as const,
                    },
                    {
                      id: "conformes",
                      label: "Conformes",
                      value: conformes,
                      sub:
                        totalAnalyzed > 0
                          ? `${Math.round((conformes / totalAnalyzed) * 100)}% sem divergências`
                          : "—",
                      tone: "ok" as const,
                    },
                    {
                      id: "divergencias",
                      label: "Divergências",
                      value: job.metrics.divergenciasIdentificadas,
                      sub: "NCM, EAN, CEST ou IBS/CBS inválido",
                      tone: job.metrics.divergenciasIdentificadas > 0 ? ("danger" as const) : ("neutral" as const),
                    },
                    {
                      id: "sem_ibscbs",
                      label: "Cobertura IBS/CBS",
                      value: cobertosIbsCbs,
                      sub: `${coberturaPct}% cobertos · ${semIbsCbs.toLocaleString("pt-BR")} sem regra`,
                      tone: semIbsCbs > 0 ? ("warn" as const) : ("ok" as const),
                    },
                    {
                      id: "ncm_nao_localizado",
                      label: "Problemas de NCM",
                      value: ncmProblemas,
                      sub: `${job.metrics.semNcm} ausente · ${job.metrics.ncmNaoLocalizado} não localizado · ${job.metrics.ncmFormatoInvalido} inválido`,
                      tone: ncmProblemas > 0 ? ("danger" as const) : ("neutral" as const),
                    },
                    {
                      id: "ean_invalido",
                      label: "EAN inválido",
                      value: job.metrics.eanInvalido,
                      sub: `${semEan.toLocaleString("pt-BR")} sem EAN cadastrado`,
                      tone: job.metrics.eanInvalido > 0 ? ("danger" as const) : ("neutral" as const),
                    },
                    {
                      id: "cest_pendente",
                      label: "CEST pendente",
                      value: job.metrics.cestPendente,
                      sub: "CEST inválido ou múltiplos possíveis",
                      tone: job.metrics.cestPendente > 0 ? ("warn" as const) : ("neutral" as const),
                    },
                    {
                      id: "revisao",
                      label: "Revisão recomendada",
                      value: revisao,
                      sub:
                        isCandidatos > 0
                          ? `${isCandidatos.toLocaleString("pt-BR")} candidatos ao IS (2027+)`
                          : "Múltiplos CESTs ou pontos de atenção",
                      tone: revisao > 0 ? ("warn" as const) : ("neutral" as const),
                    },
                  ].map((kpi) => {
                    const active = filter === kpi.id;
                    return (
                      <button
                        key={kpi.id}
                        type="button"
                        onClick={() => applyFilter(kpi.id)}
                        className={`rounded-lg border p-3 text-left transition-colors hover:bg-muted/40 ${
                          active ? "border-primary bg-primary/5 ring-1 ring-primary" : "bg-card"
                        }`}
                      >
                        <p className="text-[11px] font-medium text-muted-foreground">{kpi.label}</p>
                        <p
                          className={`mt-0.5 text-2xl font-bold tabular-nums ${
                            kpi.tone === "danger"
                              ? "text-destructive"
                              : kpi.tone === "ok"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : kpi.tone === "warn"
                                  ? "text-amber-600 dark:text-amber-400"
                                  : ""
                          }`}
                        >
                          {kpi.value.toLocaleString("pt-BR")}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground" title={kpi.sub}>
                          {kpi.sub}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Filtros e Pesquisa */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "todos", label: "Todos", count: totalAnalyzed },
                      { id: "divergencias", label: "Divergências", count: job.metrics.divergenciasIdentificadas },
                      { id: "conformes", label: "Conformes", count: conformes },
                      { id: "revisao", label: "Revisão", count: revisao },
                      { id: "sem_ibscbs", label: "Sem IBS/CBS", count: semIbsCbs },
                      { id: "sem_ncm", label: "Sem NCM", count: job.metrics.semNcm },
                      { id: "ncm_nao_localizado", label: "NCM não localizado", count: job.metrics.ncmNaoLocalizado },
                      { id: "ean_invalido", label: "EAN inválido", count: job.metrics.eanInvalido },
                      { id: "sem_ean", label: "Sem EAN", count: semEan },
                      { id: "cest_pendente", label: "CEST pendente", count: job.metrics.cestPendente },
                      ...(isCandidatos > 0 ? [{ id: "is_revisar", label: "IS 2027+", count: isCandidatos }] : []),
                    ].map((chip) => (
                      <Button
                        key={chip.id}
                        size="sm"
                        variant={filter === chip.id ? "default" : "outline"}
                        onClick={() => applyFilter(chip.id)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        <span>{chip.label}</span>
                        <span className="rounded bg-background/20 px-1 font-mono text-[10px] tabular-nums">
                          {chip.count.toLocaleString("pt-BR")}
                        </span>
                      </Button>
                    ))}
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <div className="relative w-full sm:w-72">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                      <input
                        className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-xs"
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Buscar por código, produto, NCM, EAN ou problema..."
                      />
                    </div>
                    <select
                      aria-label="Itens por página"
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setPage(1);
                      }}
                      className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value={25}>25 / pág.</option>
                      <option value={50}>50 / pág.</option>
                      <option value={100}>100 / pág.</option>
                    </select>
                  </div>
                </div>

                {/* Tabela Paginada */}
                <div className="max-h-[460px] overflow-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b bg-muted/95 uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Cód.</th>
                        <th className="px-3 py-2">Produto</th>
                        <th className="px-3 py-2">EAN</th>
                        <th className="px-3 py-2">NCM</th>
                        <th className="px-3 py-2">IBS/CBS</th>
                        <th className="px-3 py-2">Situação</th>
                        <th className="px-3 py-2">Diagnóstico</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {job.items.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                            Nenhum produto encontrado para o filtro selecionado.
                          </td>
                        </tr>
                      ) : (
                        job.items.map((row) => {
                          const meta = STATUS_META[row.status] ?? { label: row.status, variant: "secondary" as const };
                          const problemas = Array.isArray(row.problemas) ? row.problemas : [];
                          const origemText = row.origemIbsCbs ? ORIGEM_LABEL[row.origemIbsCbs] || row.origemIbsCbs : "";
                          return (
                            <tr key={row.id} className="hover:bg-muted/25">
                              <td className="px-3 py-2 font-mono">{row.id}</td>
                              <td className="max-w-[240px] truncate px-3 py-2 font-medium" title={row.descricao}>
                                {row.descricao}
                              </td>
                              <td className="px-3 py-2 font-mono">{row.ean || "—"}</td>
                              <td className="px-3 py-2 font-mono" title={row.ncmOficialDesc || undefined}>
                                {row.ncm || "—"}
                              </td>
                              <td className="px-3 py-2">
                                {row.cstIbsCbs || row.cClassTrib ? (
                                  <div className="flex flex-col gap-0.5">
                                    <span className="font-mono font-medium">
                                      {row.cstIbsCbs || "—"} / {row.cClassTrib || "—"}
                                    </span>
                                    {origemText && (
                                      <span className="text-[10px] text-muted-foreground">{origemText}</span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-muted-foreground">Sem regra</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <Badge variant={meta.variant} className="whitespace-nowrap">
                                  {meta.label}
                                </Badge>
                              </td>
                              <td className="max-w-[300px] px-3 py-2 text-[11px] text-muted-foreground">
                                {problemas.length === 0 ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="size-3.5" /> OK nos campos avaliados
                                  </span>
                                ) : (
                                  <span className="line-clamp-2" title={problemas.join(" • ")}>
                                    {problemas.join(" · ")}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Página {page} de {totalPages.toLocaleString("pt-BR")} (
                    {job.filteredTotal.toLocaleString("pt-BR")} registros no filtro)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      <ChevronLeft className="size-4" /> Anterior
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Próxima <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
