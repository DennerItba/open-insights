import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardCheck, Download, Play, Search, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type MassAuditJobView } from "@/services/local-api";

export function AuditView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [filter, setFilter] = useState("todos");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [starting, setStarting] = useState(false);
  const [referenceDate, setReferenceDate] = useState(() => new Date().toISOString().slice(0, 10));

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });

  const latestQuery = useQuery({
    queryKey: ["local", "audit-latest", filter, search, page],
    queryFn: () => localApi.getLatestMassAudit({ filter, q: search, page, pageSize: 25 }),
    enabled: Boolean(healthQuery.data?.configured && !activeJobId),
  });

  const jobQuery = useQuery({
    queryKey: ["local", "audit-job", activeJobId, filter, search, page],
    queryFn: () => localApi.getMassAuditJob(activeJobId!, { filter, q: search, page, pageSize: 25 }),
    enabled: Boolean(activeJobId),
    refetchInterval: (query) => (query.state.data?.status === "running" ? 800 : false),
  });

  const job: MassAuditJobView | null = activeJobId ? jobQuery.data ?? null : latestQuery.data?.job ?? null;
  const isRunning = job?.status === "running";

  useEffect(() => {
    if (jobQuery.data?.status === "completed") {
      toast.success(`Auditoria em massa concluída (${jobQuery.data.metrics.produtosAnalisados.toLocaleString("pt-BR")} produtos).`);
    }
  }, [jobQuery.data?.status]);

  async function handleStart() {
    if (starting || isRunning) return;
    setStarting(true);
    try {
      const started = await localApi.startMassAudit(referenceDate);
      setActiveJobId(started.id);
      setPage(1);
      toast.info("Auditoria em massa iniciada em segundo plano (somente leitura no ANSG).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao iniciar auditoria em massa.");
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    if (!activeJobId) return;
    try {
      await localApi.cancelMassAuditJob(activeJobId);
      toast.warning("Auditoria em massa cancelada pelo operador.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível cancelar.");
    }
  }

  function handleExportJson() {
    if (!job) return;
    const blob = new Blob([JSON.stringify(job, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `auditoria-massa-empresa-${job.companyId}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const totalPages = job ? Math.max(1, Math.ceil(job.filteredTotal / job.pageSize)) : 1;

  return (
    <div className="space-y-6">
      {!healthQuery.data?.configured ? (
        <Alert>
          <AlertTriangle className="size-4" />
          <AlertTitle>Conexão ANSG necessária</AlertTitle>
          <AlertDescription className="mt-2 flex items-center justify-between gap-3">
            <span>Configure a conexão ANSG e selecione uma empresa para auditar todos os produtos cadastrados.</span>
            <Button size="sm" onClick={onOpenSettings}>Ir para Configurações</Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ClipboardCheck className="size-4 text-primary" />
                  Auditoria Fiscal em Massa — Empresa {healthQuery.data.companyName || healthQuery.data.companyId}
                </CardTitle>
                <CardDescription>
                  Analisa todos os produtos ativos da empresa selecionada em lotes assíncronos sem travar a interface, com barra de progresso, cancelamento e persistência isolada por empresa.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs">Data das regras fiscais<input type="date" value={referenceDate} disabled={Boolean(isRunning)} onChange={e => setReferenceDate(e.target.value)} className="mt-1 block rounded-md border bg-background p-2" /></label>
                {!isRunning ? (
                  <Button type="button" onClick={() => void handleStart()} disabled={starting || !referenceDate}>
                    <Play className="size-4" />
                    {starting ? "Iniciando..." : "Iniciar auditoria completa"}
                  </Button>
                ) : (
                  <Button type="button" variant="destructive" onClick={() => void handleCancel()}>
                    <Square className="size-4" /> Cancelar análise
                  </Button>
                )}
                {job && (
                  <Button type="button" variant="outline" onClick={handleExportJson}>
                    <Download className="size-4" /> Exportar JSON
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            {job && (
              <>
                {/* Barra de Progresso */}
                <div className="space-y-1.5 rounded-md border bg-muted/25 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      Status:{" "}
                      <Badge variant={job.status === "completed" ? "default" : job.status === "running" ? "secondary" : "destructive"}>
                        {job.status === "running"
                          ? "Processando..."
                          : job.status === "completed"
                            ? "Concluída"
                            : job.status === "cancelled"
                              ? "Cancelada"
                              : "Erro"}
                      </Badge>
                    </span>
                    <span className="font-mono tabular-nums">
                      {job.metrics.produtosAnalisados.toLocaleString("pt-BR")} / {job.metrics.totalProdutos.toLocaleString("pt-BR")} ({job.progress}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-primary transition-all duration-300"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  {job.error && <p className="text-xs text-destructive">{job.error}</p>}
                </div>

                {/* 10 Indicadores Obrigatórios */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  {[
                    { label: "Total de produtos", value: job.metrics.totalProdutos },
                    { label: "Produtos analisados", value: job.metrics.produtosAnalisados },
                    { label: "Sem NCM", value: job.metrics.semNcm, danger: job.metrics.semNcm > 0 },
                    { label: "NCM formato inválido", value: job.metrics.ncmFormatoInvalido, danger: job.metrics.ncmFormatoInvalido > 0 },
                    { label: "NCM não localizado", value: job.metrics.ncmNaoLocalizado, danger: job.metrics.ncmNaoLocalizado > 0 },
                    { label: "EAN inválido", value: job.metrics.eanInvalido, danger: job.metrics.eanInvalido > 0 },
                    { label: "CEST pendente", value: job.metrics.cestPendente },
                    { label: "Classif. insuficiente", value: job.metrics.classificacaoInsuficiente },
                    { label: "Divergências", value: job.metrics.divergenciasIdentificadas, danger: job.metrics.divergenciasIdentificadas > 0 },
                    { label: "Aguardando revisão", value: job.metrics.aguardandoRevisao },
                  ].map((kpi) => (
                    <div key={kpi.label} className="rounded-md border p-2.5">
                      <p className="text-[11px] text-muted-foreground">{kpi.label}</p>
                      <p className={`text-xl font-bold tabular-nums ${kpi.danger ? "text-destructive" : ""}`}>
                        {kpi.value.toLocaleString("pt-BR")}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Filtros e Pesquisa */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "todos", label: "Todos" },
                      { id: "divergencias", label: "Divergências" },
                      { id: "sem_ncm", label: "Sem NCM" },
                      { id: "ncm_nao_localizado", label: "NCM não localizado" },
                      { id: "ean_invalido", label: "EAN inválido" },
                      { id: "cest_pendente", label: "CEST pendente" },
                    ].map((chip) => (
                      <Button
                        key={chip.id}
                        size="sm"
                        variant={filter === chip.id ? "default" : "outline"}
                        onClick={() => {
                          setFilter(chip.id);
                          setPage(1);
                        }}
                      >
                        {chip.label}
                      </Button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-xs"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Filtrar resultado por código, NCM ou nome..."
                    />
                  </div>
                </div>

                {/* Tabela Paginada */}
                <div className="max-h-96 overflow-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b bg-muted/90 uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Cód.</th>
                        <th className="px-3 py-2">Descrição</th>
                        <th className="px-3 py-2">EAN</th>
                        <th className="px-3 py-2">NCM</th>
                        <th className="px-3 py-2">CEST</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {job.items.map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2 font-mono">{row.id}</td>
                          <td className="max-w-xs truncate px-3 py-2 font-medium">{row.descricao}</td>
                          <td className="px-3 py-2 font-mono">{row.ean || "—"}</td>
                          <td className="px-3 py-2 font-mono">{row.ncm || "—"}</td>
                          <td className="px-3 py-2 font-mono">{row.cest || "—"}</td>
                          <td className="px-3 py-2">
                            <Badge variant={row.status === "divergencia_identificada" ? "destructive" : "secondary"}>
                              {row.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Página {page} de {totalPages} ({job.filteredTotal.toLocaleString("pt-BR")} exibidos)
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      <ChevronLeft className="size-4" /> Anterior
                    </Button>
                    <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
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
