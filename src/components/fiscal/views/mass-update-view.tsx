import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Database, History, Layers, Loader2, Lock, Play, RefreshCw, ShieldAlert, Sparkles, Tag, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { ModuleId } from "@/components/fiscal/modules";
import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { HistoryView } from "@/components/fiscal/views/history-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type NereusConfigTribGenerateResponse, type NereusConfigTribJobView } from "@/services/local-api";

export type MassUpdateTab = "nereus" | "propostas" | "historico";

export function MassUpdateView({
  initialTab = "nereus",
  onNavigate,
}: {
  initialTab?: MassUpdateTab;
  onNavigate?: (id: ModuleId) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<MassUpdateTab>(initialTab);
  const [statusFilter, setStatusFilter] = useState("pendentes");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [batchResults, setBatchResults] = useState<{ id: string; ok: boolean; message: string }[]>([]);

  const [modoNereus, setModoNereus] = useState<"AMBOS" | "NCM" | "PRODUTO">("AMBOS");
  const [vigenciaNereus, setVigenciaNereus] = useState<string>(new Date().toISOString().slice(0, 10));
  const [validarComRfb, setValidarComRfb] = useState(true);
  const [atualizarGrades, setAtualizarGrades] = useState(true);
  const [busyNereus, setBusyNereus] = useState<"simular" | "gravar" | null>(null);
  const [nereusPreview, setNereusPreview] = useState<NereusConfigTribGenerateResponse | null>(null);
  const [nereusJob, setNereusJob] = useState<NereusConfigTribJobView | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; current: string } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const proposalsQuery = useQuery({
    queryKey: ["local", "proposals", "todos"],
    queryFn: () => localApi.getProposals("todos"),
  });

  const nereusConfigQuery = useQuery({
    queryKey: ["local", "nereus-config-trib", vigenciaNereus],
    queryFn: () => localApi.getNereusConfigTrib(vigenciaNereus),
    retry: false,
  });

  const regimePolicy = nereusConfigQuery.data?.regimePolicy ?? null;
  const permiteGrades = regimePolicy ? regimePolicy.permiteAtualizarGrades : true;

  async function runNereusJob(dryRun: boolean) {
    const modeLabel = dryRun ? "simular" : "gravar";
    setBusyNereus(modeLabel);
    try {
      const started = await localApi.startNereusConfigTribJob({
        modo: modoNereus,
        referenceDate: vigenciaNereus,
        dryRun,
        atualizarGrades: permiteGrades && atualizarGrades,
        validarComRfb,
      });
      setNereusJob(started);

      let latest = started;
      while (latest.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 300));
        latest = await localApi.getNereusConfigTribJob(started.jobId);
        setNereusJob(latest);
      }

      if (latest.status === "completed" && latest.result) {
        setNereusPreview(latest.result);
        toast.success(latest.result.mensagem);
        if (!dryRun) {
          await queryClient.invalidateQueries({ queryKey: ["local"] });
        }
      } else {
        throw new Error(latest.error || "Erro ao processar Configuração Tributária Nereus.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao processar Configuração Tributária Nereus.";
      setNereusJob((prev) =>
        prev
          ? { ...prev, status: "failed", stage: "Operação interrompida com erro", detail: msg, error: msg }
          : null,
      );
      toast.error(msg);
    } finally {
      setBusyNereus(null);
    }
  }

  async function handleSimularNereus() {
    if (busyNereus) return;
    await runNereusJob(true);
  }

  async function handleGravarNereus() {
    if (busyNereus || !canApplyNow) return;
    const resumoTxt = nereusPreview
      ? `${nereusPreview.configsCriadas} configuração(ões) a criar, ${nereusPreview.detalhesNcmInseridos} NCM(s) e ${nereusPreview.detalhesProdInseridos} produto(s) no modo ${modoNereus}`
      : `todas as regras IBS/CBS no modo ${modoNereus}`;
    const ok = await wdtechConfirm({
      title: "Confirmar gravação no ANSG (Nereus)",
      message: "Deseja gravar as regras IBS/CBS calculadas diretamente no banco ANSG?",
      details: `Regime aplicado: ${regimePolicy?.regimeLabel || "Regime da empresa"} (${vigenciaNereus.slice(0, 4)})\nEscopo: ${resumoTxt}${permiteGrades && atualizarGrades ? "\nGrades sem IBS/CBS também serão preenchidas." : ""}`,
      confirmLabel: "Gravar no ANSG",
      tone: "destructive",
    });
    if (!ok) return;
    await runNereusJob(false);
  }

  async function handleAction(id: string, action: "approve" | "reject" | "simulate" | "apply") {
    setBusyId(id);
    try {
      if (action === "approve") {
        await localApi.approveProposal(id);
        toast.success("Proposta aprovada.");
      } else if (action === "reject") {
        await localApi.rejectProposal(id, "Rejeitada na fila de aprovação.");
        toast.info("Proposta rejeitada.");
      } else if (action === "simulate") {
        const sim = await localApi.simulateProposal(id);
        toast.success(sim.message);
      } else {
        const res = await localApi.applyProposal(id);
        toast.success(res.message || "Atualização aplicada no ANSG.");
      }
      await queryClient.invalidateQueries({ queryKey: ["local"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro na operação.");
    } finally {
      setBusyId(null);
    }
  }

  const data = proposalsQuery.data;
  const canApplyNow = Boolean(data?.canCurrentUserExecute ?? nereusConfigQuery.data?.canCurrentUserExecute);
  const blockReasons = data?.blockReasons ?? nereusConfigQuery.data?.blockReasons ?? [];
  const allItems = data?.items ?? [];
  const pendingCount = (data?.counts?.["aguardando_aprovacao"] ?? 0) + (data?.counts?.["aprovada"] ?? 0);
  const visibleProposals =
    statusFilter === "pendentes"
      ? allItems.filter((p) => p.status === "aguardando_aprovacao" || p.status === "aprovada")
      : statusFilter === "todos"
        ? allItems
        : allItems.filter((p) => p.status === statusFilter);
  const approved = allItems.filter((p) => p.status === "aprovada");
  const batchIds = approved.filter((p) => selected.includes(p.id)).map((p) => p.id);

  async function applyBatch() {
    if (busyId || !canApplyNow || !batchIds.length) {
      return;
    }
    const confirmed = await wdtechConfirm({
      title: "Aplicar lote de propostas aprovadas",
      message: `Confirmar a gravação de ${batchIds.length} proposta(s) aprovada(s) no banco ANSG?`,
      confirmLabel: `Aplicar ${batchIds.length} proposta(s)`,
      tone: "destructive",
    });
    if (!confirmed) return;
    setBusyId("batch");
    setBatchResults([]);
    setBatchProgress({ done: 0, total: batchIds.length, current: "" });
    try {
      let done = 0;
      for (const id of batchIds) {
        setBatchProgress({ done, total: batchIds.length, current: id.slice(0, 8) });
        try {
          const res = await localApi.applyProposal(id);
          setBatchResults((old) => [...old, { id, ok: res.ok, message: res.message || (res.ok ? "Gravado" : "Não aplicado") }]);
        } catch (err) {
          setBatchResults((old) => [...old, { id, ok: false, message: err instanceof Error ? err.message : "Falha" }]);
        }
        done += 1;
        setBatchProgress({ done, total: batchIds.length, current: id.slice(0, 8) });
      }
      setSelected([]);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
    } finally {
      setBusyId(null);
    }
  }

  const nereusData = nereusConfigQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button size="sm" variant={tab === "nereus" ? "default" : "outline"} onClick={() => setTab("nereus")}>
          <Layers className="size-4" /> Configuração Tributária Nereus
        </Button>
        <Button size="sm" variant={tab === "propostas" ? "default" : "outline"} onClick={() => setTab("propostas")}>
          <ShieldAlert className="size-4" /> Propostas {pendingCount > 0 ? `(${pendingCount})` : ""}
        </Button>
        <Button size="sm" variant={tab === "historico" ? "default" : "outline"} onClick={() => setTab("historico")}>
          <History className="size-4" /> Histórico e Reversão
        </Button>
      </div>

      {!canApplyNow && tab !== "historico" && (
        <Alert variant="destructive">
          <Lock className="size-4" />
          <AlertTitle>Gravação no ANSG bloqueada</AlertTitle>
          <AlertDescription>
            {blockReasons.length > 0 ? blockReasons.join(" ") : "Ative a gravação fiscal em Configurações → Gravação e Backup."}
          </AlertDescription>
        </Alert>
      )}

      {tab === "nereus" && (
        <div className="space-y-4">
          {/* Cabeçalho no padrão Correção de NCM */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
                <Layers className="size-5 text-primary" />
                Atualização Tributária Nereus (IBS/CBS)
              </h2>
              <p className="text-xs text-muted-foreground">
                Classifica os produtos ativos da empresa por regime tributário, valida na RFB e grava em <code>fs_config_trib</code> (abas NCM e Produto do Nereus).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {regimePolicy && (
                <>
                  <Badge variant="default">{regimePolicy.regimeLabel}</Badge>
                  <Badge variant="outline">{regimePolicy.origem}</Badge>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    Vigência {regimePolicy.referenceDate.slice(0, 4)}
                  </Badge>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={nereusConfigQuery.isFetching}
                onClick={() => void nereusConfigQuery.refetch()}
              >
                <RefreshCw className={`size-3.5 ${nereusConfigQuery.isFetching ? "animate-spin" : ""}`} />
                Atualizar
              </Button>
            </div>
          </div>

          {/* Indicadores compactos (padrão Correção de NCM) */}
          {nereusData && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border bg-card px-3 py-2">
                <p className="truncate text-[11px] text-muted-foreground">Produtos ativos</p>
                <p className="mt-0.5 font-mono text-lg font-bold tabular-nums">
                  {nereusData.resumo.totalAtivos.toLocaleString("pt-BR")}
                </p>
              </div>
              <div className="rounded-lg border bg-card px-3 py-2">
                <p className="truncate text-[11px] text-muted-foreground">Regras no Nereus</p>
                <p className="mt-0.5 font-mono text-lg font-bold tabular-nums">{nereusData.total}</p>
              </div>
              <div className="rounded-lg border bg-card px-3 py-2">
                <p className="truncate text-[11px] text-muted-foreground">Produtos cobertos</p>
                <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {nereusData.resumo.cobertosConfigTrib.toLocaleString("pt-BR")}
                </p>
              </div>
              <div className="rounded-lg border bg-card px-3 py-2">
                <p className="truncate text-[11px] text-muted-foreground">Grades com IBS/CBS</p>
                <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-primary">
                  {nereusData.resumo.gradesComIbsCbs.toLocaleString("pt-BR")} / {nereusData.resumo.gradesLinhasAtivas.toLocaleString("pt-BR")}
                </p>
              </div>
            </div>
          )}

          {/* Central de Ações organizada em 3 blocos numerados (padrão Correção de NCM) */}
          <div className="grid gap-3 lg:grid-cols-3">
            {/* Etapa 1: Vigência e Regime */}
            <Card className="flex flex-col">
              <CardHeader className="pb-2 pt-3.5">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 font-mono text-[11px] text-primary">
                    1
                  </span>
                  Vigência e Regime Tributário
                </CardTitle>
                <CardDescription className="text-[11px]">
                  Escolha o período fiscal aplicado às regras da empresa.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-2.5 pt-0 text-xs">
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={vigenciaNereus < "2027-01-01" ? "default" : "outline"}
                    onClick={() => {
                      setVigenciaNereus(new Date().toISOString().slice(0, 10));
                      setNereusPreview(null);
                    }}
                  >
                    2026 (Ano-teste)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={vigenciaNereus >= "2027-01-01" ? "default" : "outline"}
                    onClick={() => {
                      setVigenciaNereus("2027-01-01");
                      setNereusPreview(null);
                    }}
                  >
                    2027+ (Efetiva)
                  </Button>
                </div>

                {regimePolicy && (
                  <div className="mt-auto space-y-1 rounded-md border border-primary/25 bg-primary/5 p-2.5 text-[11px] leading-snug">
                    <p className="font-semibold text-foreground">{regimePolicy.estrategiaLabel}</p>
                    <p className="text-muted-foreground">{regimePolicy.explicacao}</p>
                    <p className="text-[10px] text-muted-foreground">
                      <strong>Base legal:</strong> {regimePolicy.fundamentoLegal}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Etapa 2: Escopo e Validação */}
            <Card className="flex flex-col">
              <CardHeader className="pb-2 pt-3.5">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-emerald-600/15 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    2
                  </span>
                  Escopo e Validação
                </CardTitle>
                <CardDescription className="text-[11px]">
                  Define como as regras serão vinculadas em <code>fs_config_trib</code>.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-2 pt-0 text-xs">
                <div className="grid grid-cols-3 gap-1.5">
                  {(["AMBOS", "NCM", "PRODUTO"] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant={modoNereus === m ? "default" : "outline"}
                      className="px-2 text-[11px]"
                      onClick={() => {
                        setModoNereus(m);
                        setNereusPreview(null);
                      }}
                    >
                      {m === "AMBOS" ? "NCM + Prod." : m === "NCM" ? "Só NCM" : "Só Prod."}
                    </Button>
                  ))}
                </div>

                <label className="inline-flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] leading-snug text-foreground">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={validarComRfb}
                    onChange={(e) => {
                      setValidarComRfb(e.target.checked);
                      setNereusPreview(null);
                    }}
                  />
                  <span>Validar pares NCM / cClassTrib na Calculadora Oficial RFB</span>
                </label>

                <label
                  className={`mt-auto inline-flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] leading-snug ${
                    !permiteGrades ? "text-muted-foreground opacity-70" : "text-foreground"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    disabled={!permiteGrades}
                    checked={permiteGrades && atualizarGrades}
                    onChange={(e) => {
                      setAtualizarGrades(e.target.checked);
                      setNereusPreview(null);
                    }}
                  />
                  <span>
                    {permiteGrades
                      ? "Atualizar também grades tributárias sem IBS/CBS"
                      : "Grades protegidas (regime sem destaque fora do DAS/SIMEI)"}
                  </span>
                </label>
              </CardContent>
            </Card>

            {/* Etapa 3: Simulação e Gravação no ANSG */}
            <Card className="flex flex-col border-primary/25">
              <CardHeader className="pb-2 pt-3.5">
                <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-muted font-mono text-[11px] text-foreground">
                    3
                  </span>
                  Simulação e Gravação (ANSG)
                </CardTitle>
                <CardDescription className="text-[11px]">
                  Simule primeiro para conferir o impacto e depois grave com segurança.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-2 pt-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full justify-start"
                  disabled={busyNereus !== null}
                  onClick={() => void handleSimularNereus()}
                >
                  {busyNereus === "simular" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  {busyNereus === "simular" ? "Analisando produtos..." : "1. Simular regras (sem gravar)"}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="w-full justify-start"
                  disabled={busyNereus !== null || !canApplyNow}
                  title={!canApplyNow ? blockReasons.join(" ") || "Gravação bloqueada" : "Gravar regras IBS/CBS no ANSG"}
                  onClick={() => void handleGravarNereus()}
                >
                  {busyNereus === "gravar" ? <Loader2 className="size-3.5 animate-spin" /> : <Database className="size-3.5" />}
                  {busyNereus === "gravar" ? "Gravando no ANSG..." : "2. Gravar no banco ANSG (Nereus)"}
                </Button>

                {onNavigate && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="mt-auto w-full justify-start"
                    onClick={() => onNavigate("correcao-ncm")}
                  >
                    <Tag className="size-3.5" />
                    Validar / Corrigir NCM antes de gravar
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Progresso e Prévia da Simulação / Gravação (somente quando ativo) */}
          {(nereusJob || nereusPreview) && (
            <Card>
              <CardContent className="space-y-3 pt-4">
                {nereusJob && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`space-y-2 rounded-lg border p-3 text-xs ${
                      nereusJob.status === "completed"
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : nereusJob.status === "failed"
                          ? "border-destructive/40 bg-destructive/5"
                          : "border-primary/40 bg-primary/5"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-foreground">
                        {nereusJob.status === "running" && <Loader2 className="size-4 animate-spin text-primary" />}
                        {nereusJob.status === "completed" && <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />}
                        {nereusJob.status === "failed" && <AlertTriangle className="size-4 text-destructive" />}
                        <span>{nereusJob.stage}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="font-bold">{nereusJob.percent}%</span>
                        <span className="text-muted-foreground">
                          · {(nereusJob.elapsedMs / 1000).toFixed(1).replace(".", ",")}s
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          nereusJob.status === "completed"
                            ? "bg-emerald-600 dark:bg-emerald-500"
                            : nereusJob.status === "failed"
                              ? "bg-destructive"
                              : "bg-primary"
                        }`}
                        style={{ width: `${Math.max(3, Math.min(100, nereusJob.percent))}%` }}
                      />
                    </div>
                    {nereusJob.detail && <p className="text-[11px] text-muted-foreground">{nereusJob.detail}</p>}
                  </div>
                )}

                {nereusPreview && (
                  <div className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold">
                          {nereusPreview.simulacao ? "Prévia da Simulação" : "Gravação concluída no ANSG"}
                        </p>
                        <p className="text-xs text-muted-foreground">{nereusPreview.mensagem}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {nereusPreview.rfbValidacaoAtiva && (
                          <Badge variant="default">RFB validou {nereusPreview.paresValidadosRfb} pares NCM</Badge>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setNereusPreview(null)}>
                          Fechar
                        </Button>
                      </div>
                    </div>

                    {(nereusPreview.bloqueadosPorNcmCount ?? 0) > 0 && (
                      <Alert variant="destructive">
                        <AlertTriangle className="size-4" />
                        <AlertTitle>
                          {nereusPreview.bloqueadosPorNcmCount} produto(s) bloqueado(s) por NCM inválido, ausente ou fora da vigência
                        </AlertTitle>
                        <AlertDescription className="space-y-2 text-xs">
                          <p>
                            Nenhum produto com NCM inválido recebeu atualização de IBS/CBS. Corrija e aprove os NCMs primeiro na tela Correção de NCM.
                          </p>
                          {onNavigate && (
                            <Button type="button" size="sm" variant="outline" onClick={() => onNavigate("correcao-ncm")}>
                              Abrir Correção de NCM
                            </Button>
                          )}
                        </AlertDescription>
                      </Alert>
                    )}

                    <div className="overflow-x-auto rounded-md border bg-background">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/50 text-[11px] uppercase text-muted-foreground">
                          <tr>
                            <th className="whitespace-nowrap px-3 py-2">CST / cClassTrib</th>
                            <th className="whitespace-nowrap px-3 py-2">LC</th>
                            <th className="whitespace-nowrap px-3 py-2">Red. IBS/CBS</th>
                            <th className="whitespace-nowrap px-3 py-2 text-right">NCMs</th>
                            <th className="whitespace-nowrap px-3 py-2 text-right">Produtos</th>
                            <th className="min-w-[220px] px-3 py-2">Descrição</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {nereusPreview.resumoRegras.map((reg) => (
                            <tr key={`${reg.cst}-${reg.classtrib}`}>
                              <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">
                                {reg.cst} / {reg.classtrib}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">{reg.lc214}</td>
                              <td className="whitespace-nowrap px-3 py-2 font-mono">
                                {reg.reducaoIbs ?? 0}% / {reg.reducaoCbs ?? 0}%
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right font-mono">{reg.qtdNcms.toLocaleString("pt-BR")}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-semibold">
                                {reg.qtdProdutos.toLocaleString("pt-BR")}
                              </td>
                              <td className="px-3 py-2">{reg.descricao}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Tabela dedicada das regras gravadas no Nereus */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm">Regras gravadas no Nereus (<code>fs_config_trib</code>)</CardTitle>
                  <CardDescription className="text-[11px]">
                    Configurações tributárias IBS/CBS atualmente cadastradas no banco ANSG para esta empresa.
                  </CardDescription>
                </div>
                {nereusData && (
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {nereusData.configuracoes.length} regra(s) exibida(s)
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/50 text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-2.5">Cód.</th>
                      <th className="whitespace-nowrap px-3 py-2.5">Status</th>
                      <th className="min-w-[240px] px-3 py-2.5">Descrição</th>
                      <th className="whitespace-nowrap px-3 py-2.5">CST / cClassTrib</th>
                      <th className="whitespace-nowrap px-3 py-2.5">LC</th>
                      <th className="whitespace-nowrap px-3 py-2.5">Red. IBS/CBS</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">NCMs</th>
                      <th className="whitespace-nowrap px-3 py-2.5 text-right">Produtos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {nereusData && nereusData.configuracoes.length > 0 ? (
                      nereusData.configuracoes.map((c) => (
                        <tr key={c.id} className={!c.ativo ? "opacity-55" : ""}>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">{c.id}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <Badge variant={c.ativo ? "default" : "secondary"} className="text-[10px]">
                              {c.ativo ? "Ativa" : "Inativa"}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">{c.descricao}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">
                            {c.cst} / {c.classtrib}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{c.lc214}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">
                            {c.reducaoIbs ?? 0}% / {c.reducaoCbs ?? 0}%
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono">{c.qtdNcm.toLocaleString("pt-BR")}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono">{c.qtdProd.toLocaleString("pt-BR")}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                          {nereusConfigQuery.isLoading
                            ? "Carregando regras gravadas no ANSG..."
                            : "Nenhuma regra IBS/CBS gravada ainda em fs_config_trib. Use a Etapa 3 para simular e gravar."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "propostas" && (
        <div className="space-y-4">
          {approved.length > 0 && (
            <Card>
              <CardContent className="space-y-3 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" disabled={!!busyId} onClick={() => setSelected(approved.map((p) => p.id))}>
                    Selecionar aprovadas ({approved.length})
                  </Button>
                  <Button size="sm" disabled={!!busyId || !canApplyNow || !batchIds.length} onClick={() => void applyBatch()}>
                    {busyId === "batch" ? "Gravando..." : `Aplicar ${batchIds.length} selecionadas`}
                  </Button>
                </div>
                {approved.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      disabled={!!busyId}
                      checked={selected.includes(p.id)}
                      onChange={(e) => setSelected((old) => (e.target.checked ? [...old, p.id] : old.filter((id) => id !== p.id)))}
                    />
                    Produto {p.productId} — {p.productDescription}
                  </label>
                ))}
                {batchProgress && (
                  <div role="status" aria-live="polite" className="space-y-1.5 rounded-md border bg-muted/20 p-3 text-xs">
                    <div className="flex items-center justify-between font-medium">
                      <span>
                        {batchProgress.done < batchProgress.total
                          ? `Aplicando proposta ${batchProgress.done + 1} de ${batchProgress.total} (${batchProgress.current})...`
                          : `Lote concluído: ${batchProgress.done} de ${batchProgress.total} propostas processadas.`}
                      </span>
                      <span className="font-mono font-bold">
                        {Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-300"
                        style={{ width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
                {batchResults.map((res) => (
                  <p key={res.id} className={res.ok ? "text-xs" : "text-xs text-destructive"}>
                    {res.id.slice(0, 8)} · {res.ok ? "OK" : "Erro"}: {res.message}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Propostas Individuais</CardTitle>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: "pendentes", label: "Pendentes" },
                    { id: "aplicada", label: "Aplicadas" },
                    { id: "todos", label: "Todas" },
                  ].map((st) => (
                    <Button key={st.id} size="sm" variant={statusFilter === st.id ? "default" : "outline"} onClick={() => setStatusFilter(st.id)}>
                      {st.label}
                    </Button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2">Alterações</th>
                      <th className="px-3 py-2">Vigência</th>
                      <th className="px-3 py-2">Situação</th>
                      <th className="px-3 py-2 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visibleProposals.length ? (
                      visibleProposals.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2.5">
                            <p className="font-mono font-semibold">{p.productId}</p>
                            <p className="max-w-xs truncate text-muted-foreground">{p.productDescription}</p>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px]">
                            {p.changes.map((c, i) => (
                              <div key={i}>
                                {c.field}: {c.beforeValue || "—"} → <strong>{c.afterValue}</strong>
                              </div>
                            ))}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono">{p.effectiveDate}</td>
                          <td className="px-3 py-2.5">
                            <Badge variant={p.status === "aplicada" ? "default" : p.status === "bloqueada" || p.status === "rejeitada" ? "destructive" : "secondary"}>
                              {p.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="flex justify-end gap-1">
                              {p.status === "aguardando_aprovacao" && (
                                <>
                                  <Button size="sm" variant="outline" disabled={Boolean(busyId)} onClick={() => void handleAction(p.id, "approve")}>
                                    <CheckCircle2 className="size-3.5" /> Aprovar
                                  </Button>
                                  <Button size="sm" variant="ghost" disabled={Boolean(busyId)} onClick={() => void handleAction(p.id, "reject")}>
                                    <XCircle className="size-3.5" /> Rejeitar
                                  </Button>
                                </>
                              )}
                              {p.status === "aprovada" && (
                                <>
                                  <Button size="sm" variant="outline" disabled={Boolean(busyId)} onClick={() => void handleAction(p.id, "simulate")}>
                                    <Play className="size-3.5" /> Simular
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    disabled={!canApplyNow || Boolean(busyId)}
                                    onClick={() => void handleAction(p.id, "apply")}
                                  >
                                    Aplicar
                                  </Button>
                                  <Button size="sm" variant="ghost" disabled={Boolean(busyId)} onClick={() => void handleAction(p.id, "reject")}>
                                    <XCircle className="size-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                          Nenhuma proposta pendente.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "historico" && <HistoryView />}
    </div>
  );
}
