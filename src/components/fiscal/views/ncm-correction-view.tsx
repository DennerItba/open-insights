import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  Layers,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type { ModuleId } from "@/components/fiscal/modules";
import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  localApi,
  type NcmAnalysisJobView,
  type NcmApplyJobView,
  type NcmCorrectionItem,
  type NcmResearchResponse,
  type NcmTreatmentLevel,
} from "@/services/local-api";

const SITUATION_META: Record<
  NcmTreatmentLevel,
  { label: string; variant: "default" | "secondary" | "outline" | "destructive" }
> = {
  VALIDADO: { label: "VALIDADO", variant: "default" },
  CORRECAO_SEGURA: { label: "CORREÇÃO SEGURA", variant: "secondary" },
  REVISAO_NECESSARIA: { label: "REVISÃO NECESSÁRIA", variant: "outline" },
  BLOQUEADO: { label: "BLOQUEADO", variant: "destructive" },
};

const PAGE_SIZE = 50;

export function NcmCorrectionView({ onNavigate }: { onNavigate: (id: ModuleId) => void }) {
  const queryClient = useQueryClient();
  const [referenceDate, setReferenceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [approvedIds, setApprovedIds] = useState<string[]>([]);
  const [ncmOverrides, setNcmOverrides] = useState<Record<string, string>>({});
  const [allowCreateMissingNcm, setAllowCreateMissingNcm] = useState(true);

  // Filtros
  const [categoryFilter, setCategoryFilter] = useState("TODAS");
  const [ncmFilter, setNcmFilter] = useState("");
  const [descFilter, setDescFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("TODOS");
  const [page, setPage] = useState(1);

  // Jobs ativos (análise ou aplicação)
  const [activeJob, setActiveJob] = useState<NcmAnalysisJobView | NcmApplyJobView | null>(null);
  const [syncingNcm, setSyncingNcm] = useState(false);
  const [recentlyCorrectedIds, setRecentlyCorrectedIds] = useState<string[]>([]);
  const [lastApplyReport, setLastApplyReport] = useState<NcmApplyJobView["result"] | null>(null);

  // Painel de pesquisa detalhada de um produto
  const [researchTarget, setResearchTarget] = useState<NcmResearchResponse | null>(null);
  const [researchCustomQuery, setResearchCustomQuery] = useState("");
  const [researchingId, setResearchingId] = useState<string | null>(null);

  // Painel de restauração (backups)
  const [showRestorePanel, setShowRestorePanel] = useState(false);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  const latestQuery = useQuery({
    queryKey: ["local", "ncm-correction-latest"],
    queryFn: localApi.getNcmCorrectionLatest,
    retry: false,
  });

  const backupsQuery = useQuery({
    queryKey: ["local", "backups", "ncm-correction"],
    queryFn: localApi.getBackups,
    enabled: showRestorePanel,
  });

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) window.clearTimeout(pollTimerRef.current);
    };
  }, []);

  const analysis = latestQuery.data?.analysis ?? null;
  const items = analysis?.items ?? [];
  const summary = analysis?.summary ?? {
    totalProdutos: 0,
    produtosAnalisados: 0,
    ncmsValidos: 0,
    ncmsIncorretos: 0,
    ncmsAusentes: 0,
    correcoesIdentificadas: 0,
    correcoesRealizadas: 0,
    pendenciasRevisao: 0,
    produtosBloqueados: 0,
    produtosLiberadosIbsCbs: 0,
  };

  const canApplyNow = Boolean(latestQuery.data?.canCurrentUserExecute);
  const blockReasons = latestQuery.data?.blockReasons ?? [];
  const ncmTableStatus = latestQuery.data?.ncmTableStatus;
  const isJobRunning = activeJob?.status === "running";

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) {
      if (it.categoria) set.add(it.categoria);
    }
    return ["TODAS", ...[...set].sort((a, b) => a.localeCompare(b))];
  }, [items]);

  const filteredItems = useMemo(() => {
    const nq = ncmFilter.replace(/\D/g, "");
    const dq = descFilter.trim().toLowerCase();
    return items.filter((it) => {
      if (categoryFilter !== "TODAS" && it.categoria !== categoryFilter) return false;
      const isRecentlyCorrected = recentlyCorrectedIds.includes(it.productId);
      if (statusFilter === "CORRIGIDOS") {
        if (!it.corrigidoEm) return false;
      } else if (statusFilter === "PENDENCIAS") {
        if (!isRecentlyCorrected && it.situacao !== "REVISAO_NECESSARIA" && it.situacao !== "BLOQUEADO") return false;
      } else if (statusFilter === "DIVERGENTES") {
        if (!isRecentlyCorrected && it.situacao === "VALIDADO") return false;
      } else if (statusFilter === "AUSENTES") {
        if (!isRecentlyCorrected && it.ncmAtual) return false;
      } else if (statusFilter === "LIBERADOS") {
        if (!it.liberadoParaIbsCbs) return false;
      } else if (statusFilter !== "TODOS" && it.situacao !== statusFilter) {
        if (!isRecentlyCorrected || statusFilter === "VALIDADO") return false;
      }
      if (
        nq &&
        !it.ncmAtual.includes(nq) &&
        !it.ncmSugerido.includes(nq) &&
        !(it.ncmAnterior || "").includes(nq)
      ) {
        return false;
      }
      if (
        dq &&
        !it.descricao.toLowerCase().includes(dq) &&
        !it.productId.includes(dq) &&
        !it.ean.includes(dq)
      ) {
        return false;
      }
      return true;
    });
  }, [items, categoryFilter, ncmFilter, descFilter, statusFilter, recentlyCorrectedIds]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function getEffectiveTargetNcm(item: NcmCorrectionItem): string {
    const manual = ncmOverrides[item.productId];
    return (manual !== undefined ? manual : item.ncmSugerido || "").replace(/\D/g, "");
  }

  function pollJob(jobId: string, onDone?: (finalJob: NcmAnalysisJobView | NcmApplyJobView) => void) {
    const tick = async () => {
      try {
        const job = await localApi.getNcmCorrectionJob(jobId);
        setActiveJob(job);
        if (job.status === "running") {
          pollTimerRef.current = window.setTimeout(() => void tick(), 350);
          return;
        }
        if (job.status === "completed") {
          if (job.type === "apply" && job.result) {
            setLastApplyReport(job.result);
            const correctedIds = job.result.results
              .filter((r) => r.ok && !r.dryRun)
              .map((r) => String(r.productId));
            if (correctedIds.length > 0) {
              setRecentlyCorrectedIds((prev) => [...new Set([...prev, ...correctedIds])]);
              setNcmOverrides((prev) => {
                const next = { ...prev };
                for (const id of correctedIds) delete next[id];
                return next;
              });
              setSelectedIds((prev) => prev.filter((id) => !correctedIds.includes(id)));
              setApprovedIds((prev) => prev.filter((id) => !correctedIds.includes(id)));
            }
            toast.success(
              `Processamento concluído: ${job.result.succeeded} corrigido(s), ${job.result.failed} falha(s)${job.result.ibsCbsUpdated ? `, ${job.result.ibsCbsUpdated} IBS/CBS atualizado(s)` : ""}.`,
            );
            if (researchTarget && correctedIds.includes(researchTarget.product.productId)) {
              void handleResearchProduct(researchTarget.product.productId, researchCustomQuery);
            }
          } else {
            toast.success(job.detail || "Análise de NCM concluída.");
          }
          await queryClient.refetchQueries({ queryKey: ["local", "ncm-correction-latest"] });
          await queryClient.invalidateQueries({ queryKey: ["local"] });
        } else if (job.status === "cancelled") {
          toast.info("Processamento cancelado pelo operador.");
        } else if (job.status === "failed") {
          toast.error(job.error || "Erro durante o processamento de NCM.");
        }
        if (onDone) onDone(job);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Erro ao consultar progresso.");
      }
    };
    void tick();
  }

  async function handleSyncOfficialNcm() {
    if (syncingNcm) return;
    setSyncingNcm(true);
    try {
      const res = await localApi.syncNcm();
      toast.success(`Tabela oficial NCM atualizada: ${res.snapshot.count.toLocaleString("pt-BR")} códigos (${res.published}).`);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar tabela oficial NCM.");
    } finally {
      setSyncingNcm(false);
    }
  }

  async function handleAnalyzeAll() {
    if (isJobRunning) return;
    try {
      setLastApplyReport(null);
      const started = await localApi.startNcmCorrectionAnalysis({ referenceDate });
      setActiveJob(started);
      setPage(1);
      pollJob(started.jobId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível iniciar a análise de todos os produtos.");
    }
  }

  async function handleAnalyzeSelected() {
    if (isJobRunning) return;
    if (selectedIds.length === 0) {
      toast.warning("Selecione ao menos um produto na tabela para reanalisar.");
      return;
    }
    try {
      const started = await localApi.startNcmCorrectionAnalysis({
        productIds: selectedIds,
        referenceDate,
      });
      setActiveJob(started);
      pollJob(started.jobId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao analisar produtos selecionados.");
    }
  }

  async function handleCancelJob() {
    if (!activeJob || activeJob.status !== "running") return;
    try {
      const cancelled = await localApi.cancelNcmCorrectionJob(activeJob.jobId);
      setActiveJob(cancelled);
      toast.info("Solicitação de cancelamento enviada.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao cancelar processamento.");
    }
  }

  async function handleResearchProduct(productId: string, customQuery = "") {
    setResearchingId(productId);
    try {
      const res = await localApi.researchProductNcm({ productId, customQuery, referenceDate });
      setResearchTarget(res);
      setResearchCustomQuery(customQuery);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao pesquisar NCM do produto.");
    } finally {
      setResearchingId(null);
    }
  }

  function handleApproveSelected() {
    if (selectedIds.length === 0) {
      toast.warning("Selecione ao menos um produto com NCM sugerido válido para aprovar.");
      return;
    }
    const validToApprove: string[] = [];
    let skipped = 0;
    for (const id of selectedIds) {
      const item = items.find((x) => x.productId === id);
      if (!item) continue;
      const target = getEffectiveTargetNcm(item);
      if (item.situacao === "BLOQUEADO" && !/^\d{8}$/.test(target)) {
        skipped += 1;
        continue;
      }
      if (/^\d{8}$/.test(target) && !/^0+$/.test(target)) {
        validToApprove.push(id);
      } else {
        skipped += 1;
      }
    }
    if (validToApprove.length === 0) {
      toast.warning("Nenhum item selecionado possui um NCM alvo válido de 8 dígitos.");
      return;
    }
    setApprovedIds((prev) => [...new Set([...prev, ...validToApprove])]);
    toast.success(
      `${validToApprove.length} correção(ões) aprovada(s) para execução.${skipped > 0 ? ` ${skipped} item(ns) bloqueado(s) ou sem NCM válido foram mantidos fora.` : ""}`,
    );
  }

  async function runApply(targetItems: NcmCorrectionItem[], applyIbsCbsAfter: boolean) {
    if (isJobRunning) return;
    if (!canApplyNow) {
      toast.error("Gravação no ANSG bloqueada. Ative e valide a base em Configurações → Gravação e Backup.");
      return;
    }
    const payloadItems = [];
    for (const item of targetItems) {
      const targetNcm = getEffectiveTargetNcm(item);
      if (!/^\d{8}$/.test(targetNcm) || /^0+$/.test(targetNcm)) continue;

      let authorizedProductScope: string | undefined;
      if ((item.sharedCompaniesCount ?? 1) > 1) {
        const share = await localApi.getProductShareImpact(item.productId);
        const okShare = await wdtechConfirm({
          title: "Produto compartilhado entre empresas",
          message: `O produto ${item.productId} (${item.descricao}) é compartilhado por ${share.sharedCompaniesCount} empresas. Confirmar correção do NCM para ${targetNcm} em todas as empresas vinculadas?`,
          details: `Empresas vinculadas: ${share.sharedCompanies.join(", ")}`,
          confirmLabel: "Confirmar em todas",
          tone: "warning",
        });
        if (!okShare) continue;
        authorizedProductScope = share.scopeHash;
      }

      let authorizedGradeScope: string | undefined;
      if (applyIbsCbsAfter) {
        const grade = await localApi.getGradeImpact(item.productId).catch(() => null);
        if (grade && grade.sharedProductsCount > 1 && grade.isHomogeneousNcm && grade.sharedCompaniesCount === 1) {
          const okGrade = await wdtechConfirm({
            title: "Grade tributária compartilhada",
            message: `A grade tributária ${grade.idGradeTrib} do produto ${item.productId} é compartilhada por ${grade.sharedProductsCount} produtos com o mesmo NCM. Confirmar atualização de IBS/CBS na grade após a correção de NCM?`,
            confirmLabel: "Atualizar grade",
            tone: "warning",
          });
          if (okGrade) authorizedGradeScope = grade.scopeHash;
        }
      }

      payloadItems.push({
        productId: item.productId,
        targetNcm,
        descricao: item.descricao,
        categoria: item.categoria,
        ean: item.ean,
        legalBasis: item.fundamentoLegal,
        allowCreateMissingNcm,
        ...(authorizedProductScope ? { authorizedProductScope } : {}),
        ...(authorizedGradeScope ? { authorizedGradeScope } : {}),
      });
    }

    if (payloadItems.length === 0) {
      toast.warning("Nenhum produto elegível com NCM válido de 8 dígitos para gravar.");
      return;
    }

    const actionLabel = applyIbsCbsAfter
      ? `corrigir o NCM, reler do PostgreSQL, reanalisar e atualizar IBS/CBS`
      : `corrigir o NCM no ANSG (com backup automático e releitura)`;
    const confirmed = await wdtechConfirm({
      title: applyIbsCbsAfter ? "Corrigir NCM e atualizar IBS/CBS" : "Confirmar correção de NCM no ANSG",
      message: `Confirmar aprovação formal do operador para ${actionLabel} em ${payloadItems.length} produto(s)?`,
      confirmLabel: applyIbsCbsAfter ? "Corrigir e atualizar IBS/CBS" : "Gravar correção de NCM",
      tone: "default",
    });
    if (!confirmed) return;

    try {
      const started = await localApi.applyNcmCorrections({
        items: payloadItems,
        referenceDate,
        dryRun: false,
        operatorApproved: true,
        allowCreateMissingNcm,
        saveAsApprovedRule: true,
        applyIbsCbsAfter,
      });
      setActiveJob(started);
      pollJob(started.jobId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao executar correção no ANSG.");
    }
  }

  async function handleIndividualCorrect(item: NcmCorrectionItem, withIbsCbs = false) {
    await runApply([item], withIbsCbs);
  }

  async function handleMassCorrect(withIbsCbs: boolean) {
    const ids = approvedIds.length > 0 ? approvedIds : selectedIds;
    if (ids.length === 0) {
      toast.warning("Selecione e aprove os produtos desejados antes da correção em massa.");
      return;
    }
    const targetItems = items.filter((it) => ids.includes(it.productId));
    await runApply(targetItems, withIbsCbs);
  }

  async function handleRevertBackup(executionId: string) {
    setRevertingId(executionId);
    try {
      const sim = await localApi.simulateRevert(executionId);
      if (!sim.ok || (sim.conflicts && sim.conflicts.length > 0)) {
        toast.error(sim.message || "Reversão bloqueada por conflito posterior no ERP.");
        return;
      }
      const ok = await wdtechConfirm({
        title: `Restaurar backup ${executionId.slice(0, 8)}`,
        message: "Confirmar restauração desta atualização no ANSG?",
        details: sim.message || "Os registros retornarão exatamente ao valor original (inclusive id_ncm original).",
        confirmLabel: "Restaurar backup",
        tone: "destructive",
      });
      if (!ok) return;
      await localApi.applyRevert(executionId);
      toast.success(`Atualização ${executionId.slice(0, 8)} restaurada com sucesso no ANSG.`);
      setRecentlyCorrectedIds([]);
      const correctedInTable = items.filter((it) => Boolean(it.corrigidoEm)).map((it) => it.productId);
      if (correctedInTable.length > 0) {
        const started = await localApi.startNcmCorrectionAnalysis({
          productIds: correctedInTable,
          referenceDate,
        });
        setActiveJob(started);
        pollJob(started.jobId);
      } else {
        await queryClient.refetchQueries({ queryKey: ["local", "ncm-correction-latest"] });
      }
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      await backupsQuery.refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao restaurar atualização.");
    } finally {
      setRevertingId(null);
    }
  }

  function toggleSelect(productId: string) {
    setSelectedIds((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
  }

  function toggleSelectPage() {
    const pageIds = pageItems.map((p) => p.productId);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho e Status da Política */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <Tag className="size-5 text-primary" />
            Correção Inteligente de NCM Integrada ao IBS/CBS
          </h2>
          <p className="text-xs text-muted-foreground">
            Valida NCMs na tabela oficial Siscomex/Classif, pesquisa evidências fiscais, corrige o cadastro no ANSG com backup recuperável e recalcula IBS/CBS somente após NCM validado.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={ncmTableStatus?.available ? "default" : "destructive"}>
            Tabela NCM:{" "}
            {ncmTableStatus?.available
              ? `${ncmTableStatus.count?.toLocaleString("pt-BR")} códigos · ${ncmTableStatus.published || "vigente"}`
              : "Não sincronizada"}
          </Badge>
          {analysis?.company && (
            <Badge variant="outline">
              Empresa: {analysis.company.id} - {analysis.company.fantasia || analysis.company.razao}
            </Badge>
          )}
          <input
            type="date"
            aria-label="Data de vigência de referência"
            className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs"
            value={referenceDate}
            onChange={(e) => setReferenceDate(e.target.value)}
          />
        </div>
      </div>

      {!canApplyNow && (
        <Alert variant="destructive">
          <Lock className="size-4" />
          <AlertTitle>Gravação no ANSG em modo protegido</AlertTitle>
          <AlertDescription>
            {blockReasons.length > 0
              ? blockReasons.join(" ")
              : "Ative a gravação fiscal validada em Configurações → Gravação e Backup. Pesquisa, análise, revisão e exportação funcionam normalmente."}
          </AlertDescription>
        </Alert>
      )}

      {/* 10 Indicadores Obrigatórios — compactos com realce do filtro ativo */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium">Indicadores da análise (clique em qualquer cartão para filtrar a tabela)</span>
          {statusFilter !== "TODOS" && (
            <button
              type="button"
              onClick={() => {
                setRecentlyCorrectedIds([]);
                setStatusFilter("TODOS");
                setPage(1);
              }}
              className="font-medium text-primary hover:underline"
            >
              Limpar filtro ativo
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            { label: "Total de produtos", value: summary.totalProdutos, filter: "TODOS", cls: "" },
            { label: "Produtos analisados", value: summary.produtosAnalisados, filter: "TODOS", cls: "" },
            { label: "NCMs válidos", value: summary.ncmsValidos, filter: "VALIDADO", cls: "text-emerald-600 dark:text-emerald-400" },
            { label: "NCMs incorretos", value: summary.ncmsIncorretos, filter: "DIVERGENTES", cls: "text-amber-600 dark:text-amber-400" },
            { label: "NCMs ausentes", value: summary.ncmsAusentes, filter: "AUSENTES", cls: "text-destructive" },
            { label: "Correções identificadas", value: summary.correcoesIdentificadas, filter: "CORRECAO_SEGURA", cls: "text-primary" },
            { label: "Correções realizadas", value: summary.correcoesRealizadas, filter: "CORRIGIDOS", cls: "text-emerald-600 dark:text-emerald-400" },
            { label: "Pendências de revisão", value: summary.pendenciasRevisao, filter: "REVISAO_NECESSARIA", cls: "text-amber-600 dark:text-amber-400" },
            { label: "Produtos bloqueados", value: summary.produtosBloqueados, filter: "BLOQUEADO", cls: "text-destructive" },
            { label: "Liberados para IBS/CBS", value: summary.produtosLiberadosIbsCbs, filter: "LIBERADOS", cls: "text-emerald-600 dark:text-emerald-400" },
          ].map((kpi) => {
            const isActiveFilter = kpi.filter !== "TODOS" && statusFilter === kpi.filter;
            return (
              <button
                key={kpi.label}
                type="button"
                onClick={() => {
                  setRecentlyCorrectedIds([]);
                  setStatusFilter(kpi.filter);
                  setPage(1);
                }}
                className={`rounded-lg border bg-card px-3 py-2 text-left transition-colors hover:border-primary/60 ${
                  isActiveFilter ? "border-primary bg-primary/5 ring-1 ring-primary/40" : ""
                }`}
              >
                <p className="truncate text-[11px] text-muted-foreground">{kpi.label}</p>
                <p className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${kpi.cls}`}>
                  {kpi.value.toLocaleString("pt-BR")}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Central de Ações organizada por etapa do fluxo (3 blocos claros) */}
      <div className="grid gap-3 lg:grid-cols-3">
        {/* Etapa 1: Diagnóstico e Pesquisa */}
        <Card className="flex flex-col">
          <CardHeader className="pb-2 pt-3.5">
            <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
              <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 font-mono text-[11px] text-primary">
                1
              </span>
              Diagnóstico e Pesquisa
            </CardTitle>
            <CardDescription className="text-[11px]">
              Sincroniza a tabela oficial Siscomex e identifica divergências de NCM.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 pt-0">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <Button
                type="button"
                size="sm"
                className="justify-start"
                disabled={isJobRunning}
                onClick={() => void handleAnalyzeAll()}
              >
                {isJobRunning ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <Play className="size-3.5 shrink-0" />}
                <span className="truncate">Analisar todos</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={syncingNcm || isJobRunning}
                onClick={() => void handleSyncOfficialNcm()}
              >
                <RefreshCw className={`size-3.5 shrink-0 ${syncingNcm ? "animate-spin" : ""}`} />
                <span className="truncate">Atualizar tabela NCM</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="justify-start"
                disabled={isJobRunning || selectedIds.length === 0}
                onClick={() => void handleAnalyzeSelected()}
              >
                <Search className="size-3.5 shrink-0" />
                <span className="truncate">Analisar selecionados ({selectedIds.length})</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={selectedIds.length !== 1 || Boolean(researchingId)}
                onClick={() => {
                  if (selectedIds[0]) void handleResearchProduct(selectedIds[0]);
                }}
              >
                <Sparkles className="size-3.5 shrink-0" />
                <span className="truncate">Pesquisar NCM correto</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Etapa 2: Aprovação e Gravação no ANSG */}
        <Card className="flex flex-col border-primary/25">
          <CardHeader className="pb-2 pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-emerald-600/15 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  2
                </span>
                Aprovação e Gravação (ANSG)
              </CardTitle>
              <span className="font-mono text-[10px] text-muted-foreground">
                {selectedIds.length} sel. · {approvedIds.length} aprov.
              </span>
            </div>
            <CardDescription className="text-[11px]">
              Ações aplicadas aos produtos marcados na tabela abaixo.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 pt-0">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={selectedIds.length === 0}
                onClick={handleApproveSelected}
              >
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span className="truncate">Aprovar selecionados ({approvedIds.length})</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={!canApplyNow || isJobRunning || selectedIds.length !== 1}
                onClick={() => {
                  const it = items.find((x) => x.productId === selectedIds[0]);
                  if (it) void handleIndividualCorrect(it, false);
                }}
              >
                <ShieldCheck className="size-3.5 shrink-0" />
                <span className="truncate">Corrigir individual</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="justify-start"
                disabled={!canApplyNow || isJobRunning || (approvedIds.length === 0 && selectedIds.length === 0)}
                onClick={() => void handleMassCorrect(false)}
              >
                <Layers className="size-3.5 shrink-0" />
                <span className="truncate">Corrigir NCM em massa</span>
              </Button>

              <Button
                type="button"
                size="sm"
                className="justify-start"
                disabled={!canApplyNow || isJobRunning || (approvedIds.length === 0 && selectedIds.length === 0)}
                onClick={() => void handleMassCorrect(true)}
              >
                <Sparkles className="size-3.5 shrink-0" />
                <span className="truncate">Corrigir NCM + IBS/CBS</span>
              </Button>
            </div>

            <label className="mt-auto inline-flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-[11px] leading-snug text-muted-foreground">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={allowCreateMissingNcm}
                onChange={(e) => setAllowCreateMissingNcm(e.target.checked)}
              />
              <span>
                Cadastrar em <code>tb_ncm</code> (via <code>g_id_ncm</code> + <code>tb_genero</code>) se o NCM oficial não existir no ANSG
              </span>
            </label>
          </CardContent>
        </Card>

        {/* Etapa 3: Revisão, Relatórios e Segurança */}
        <Card className="flex flex-col">
          <CardHeader className="pb-2 pt-3.5">
            <CardTitle className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-foreground">
              <span className="inline-flex size-5 items-center justify-center rounded-full bg-muted font-mono text-[11px] text-foreground">
                3
              </span>
              Revisão, Relatórios e Backups
            </CardTitle>
            <CardDescription className="text-[11px]">
              Consulta de pendências, exportação, histórico e restauração segura.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 pt-0">
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <Button
                type="button"
                size="sm"
                variant={statusFilter === "PENDENCIAS" ? "default" : "outline"}
                className="justify-start"
                onClick={() => {
                  setRecentlyCorrectedIds([]);
                  setStatusFilter("PENDENCIAS");
                  setPage(1);
                }}
              >
                <AlertTriangle className="size-3.5 shrink-0" />
                <span className="truncate">Pendências ({summary.pendenciasRevisao + summary.produtosBloqueados})</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={!analysis}
                onClick={() => window.open(localApi.getNcmCorrectionExportUrl("csv"), "_blank", "noopener,noreferrer")}
              >
                <Download className="size-3.5 shrink-0" />
                <span className="truncate">Exportar relatório</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                onClick={() => onNavigate("historico-reversao")}
              >
                <History className="size-3.5 shrink-0" />
                <span className="truncate">Histórico de alterações</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant={showRestorePanel ? "secondary" : "outline"}
                className="justify-start"
                onClick={() => setShowRestorePanel((v) => !v)}
              >
                <RotateCcw className="size-3.5 shrink-0" />
                <span className="truncate">Restaurar atualização</span>
              </Button>
            </div>

            {isJobRunning && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="mt-auto w-full"
                onClick={() => void handleCancelJob()}
              >
                <XCircle className="size-3.5" />
                Cancelar processamento em andamento
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Barra de Progresso Real e Relatório de Execução (exibidos somente quando ativos) */}
      {(activeJob || lastApplyReport) && (
        <Card>
          <CardContent className="space-y-3 pt-4">
            {activeJob && (
              <div className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{activeJob.stage}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums">
                      {activeJob.processed.toLocaleString("pt-BR")} / {activeJob.total.toLocaleString("pt-BR")} · {activeJob.percent}%
                      {"succeeded" in activeJob ? ` · ${activeJob.succeeded} ok · ${activeJob.failed} falha(s)` : ""}
                    </span>
                    {isJobRunning && (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => void handleCancelJob()}
                      >
                        <XCircle className="size-3" /> Cancelar
                      </Button>
                    )}
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full transition-all duration-300 ${
                      activeJob.status === "failed"
                        ? "bg-destructive"
                        : activeJob.status === "completed"
                          ? "bg-emerald-600"
                          : "bg-primary"
                    }`}
                    style={{ width: `${activeJob.percent}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">{activeJob.detail}</p>
              </div>
            )}

            {lastApplyReport && (
              <div className="space-y-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    Relatório de Execução: {lastApplyReport.succeeded} corrigido(s), {lastApplyReport.failed} falha(s)
                    {lastApplyReport.ibsCbsUpdated > 0 ? `, ${lastApplyReport.ibsCbsUpdated} IBS/CBS atualizado(s)` : ""}
                    {lastApplyReport.ibsCbsPendingApproval > 0 ? `, ${lastApplyReport.ibsCbsPendingApproval} grade(s) pendente(s) de revisão` : ""}
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => setLastApplyReport(null)}>
                    Fechar
                  </Button>
                </div>
                <div className="max-h-40 space-y-1 overflow-auto font-mono text-[11px]">
                  {lastApplyReport.results.map((r) => (
                    <div key={`${r.productId}-${r.targetNcm || r.afterNcm}`} className={r.ok ? "text-emerald-700 dark:text-emerald-300" : "text-destructive"}>
                      Prod {r.productId}: {r.ok ? r.message : r.error}
                      {r.postIbsCbs?.elegivel ? ` | Novo IBS/CBS: CST ${r.postIbsCbs.cst} / ${r.postIbsCbs.cClassTrib}` : ""}
                      {r.ibsCbsExecution ? ` (${r.ibsCbsExecution.message})` : ""}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Painel de Restauração Rápida */}
      {showRestorePanel && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <RotateCcw className="size-4 text-primary" />
              Restaurar Atualização (Backups SHA-256 Verificáveis)
            </CardTitle>
            <CardDescription className="text-xs">
              Restaura exatamente o <code>id_ncm</code> original (inclusive quando era nulo ou inativo) e as linhas originais de grade tributária.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {backupsQuery.isPending && <p className="text-muted-foreground">Carregando backups...</p>}
            {!backupsQuery.isPending && (backupsQuery.data?.backups ?? []).length === 0 && (
              <p className="text-muted-foreground">Nenhum backup de execução registrado para esta empresa.</p>
            )}
            {(backupsQuery.data?.backups ?? []).slice(0, 8).map((b) => (
              <div key={b.executionId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
                <div className="space-y-0.5">
                  <p className="font-mono font-semibold">
                    Execução {b.executionId.slice(0, 8)} · {b.operationType} · {b.recordCount} registro(s)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(b.createdAt).toLocaleString("pt-BR")} · Por {b.actor} · {b.legalBasis}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canApplyNow || revertingId === b.executionId || !b.integrityValid}
                  onClick={() => void handleRevertBackup(b.executionId)}
                >
                  <RotateCcw className="size-3.5" />
                  {revertingId === b.executionId ? "Restaurando..." : "Restaurar"}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Painel de Pesquisa Detalhada de um Produto */}
      {researchTarget && (
        <Card className="border-primary/40">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">
                  Pesquisa Oficial NCM — Produto {researchTarget.product.productId} · {researchTarget.product.descricao}
                </CardTitle>
                <CardDescription className="text-xs">
                  NCM atual: <span className="font-mono">{researchTarget.product.ncmAtual || "Ausente"}</span> · EAN:{" "}
                  <span className="font-mono">{researchTarget.product.ean || "—"}</span> · Categoria: {researchTarget.product.categoria || "—"}
                </CardDescription>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setResearchTarget(null)}>
                Fechar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-2">
              <input
                className="h-9 min-w-[240px] flex-1 rounded-md border border-input bg-background px-3 text-xs"
                value={researchCustomQuery}
                onChange={(e) => setResearchCustomQuery(e.target.value)}
                placeholder="Refine a pesquisa oficial adicionando material, composição ou finalidade..."
              />
              <Button
                type="button"
                size="sm"
                disabled={Boolean(researchingId)}
                onClick={() => void handleResearchProduct(researchTarget.product.productId, researchCustomQuery)}
              >
                <Search className="size-3.5" /> Pesquisar novamente
              </Button>
            </div>

            {researchTarget.product.evidencias.length > 0 && (
              <div className="space-y-1 rounded-md border bg-muted/20 p-2.5">
                <p className="font-semibold">Evidências coletadas (documentos de entrada e EAN são auxiliares):</p>
                {researchTarget.product.evidencias.map((ev, idx) => (
                  <p key={idx} className="text-[11px] text-muted-foreground">
                    • <strong>{ev.tipo}:</strong> {ev.valor} — {ev.nota}
                  </p>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <p className="font-semibold">
                Alternativas oficiais vigentes na Receita Federal / Siscomex ({researchTarget.product.alternativas.length}):
              </p>
              {researchTarget.product.alternativas.length === 0 ? (
                <p className="text-muted-foreground">
                  Nenhuma alternativa localizada com os termos atuais. Refine os termos acima ou consulte o NCM oficial manualmente.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {researchTarget.product.alternativas.map((alt) => (
                    <div key={alt.code} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-mono font-bold">
                          {alt.code} — <span className="font-sans font-semibold">{alt.description}</span>
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {alt.source} · Vigência: {alt.validFrom} a {alt.validTo} ·{" "}
                          {alt.inAnsg ? "Presente em tb_ncm" : "Ausente em tb_ncm (será criado via rotina nativa)"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNcmOverrides((prev) => ({ ...prev, [researchTarget.product.productId]: alt.code }));
                          setSelectedIds((prev) => [...new Set([...prev, researchTarget.product.productId])]);
                          toast.success(`NCM ${alt.code} selecionado para o produto ${researchTarget.product.productId}.`);
                        }}
                      >
                        Selecionar NCM
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filtros + Tabela Completa de 14 Colunas */}
      <Card>
        <CardHeader className="space-y-2.5 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">Produtos analisados no ANSG</CardTitle>
              <CardDescription className="text-[11px]">
                Marque os itens desejados para usar os botões da Etapa 2 (Aprovação e Gravação) ou corrija diretamente na linha.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-xs">
              {selectedIds.length > 0 && (
                <Badge variant="secondary" className="font-mono">
                  {selectedIds.length} selecionado(s)
                </Badge>
              )}
              <span className="font-mono text-muted-foreground tabular-nums">
                {filteredItems.length.toLocaleString("pt-BR")} exibido(s)
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por categoria"
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  Categoria: {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por situação"
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
              value={statusFilter}
              onChange={(e) => {
                setRecentlyCorrectedIds([]);
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="TODOS">Situação: Todas</option>
              <option value="DIVERGENTES">Apenas divergentes / pendentes</option>
              <option value="CORRECAO_SEGURA">CORREÇÃO SEGURA</option>
              <option value="REVISAO_NECESSARIA">REVISÃO NECESSÁRIA</option>
              <option value="BLOQUEADO">BLOQUEADO</option>
              <option value="PENDENCIAS">Pendências (Revisão + Bloqueados)</option>
              <option value="AUSENTES">NCM Ausente</option>
              <option value="CORRIGIDOS">Corrigidos ({summary.correcoesRealizadas})</option>
              <option value="VALIDADO">VALIDADO</option>
              <option value="LIBERADOS">Liberados para IBS/CBS</option>
            </select>

            <input
              className="h-8 w-36 rounded-md border border-input bg-background px-2.5 font-mono text-xs"
              value={ncmFilter}
              onChange={(e) => {
                setNcmFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrar NCM..."
            />

            <input
              className="h-8 min-w-[200px] flex-1 rounded-md border border-input bg-background px-3 text-xs"
              value={descFilter}
              onChange={(e) => {
                setDescFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrar por código, EAN ou descrição..."
            />
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/50 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="w-9 px-2 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos da página"
                      checked={pageItems.length > 0 && pageItems.every((p) => selectedIds.includes(p.productId))}
                      onChange={toggleSelectPage}
                    />
                  </th>
                  <th className="whitespace-nowrap px-2 py-2.5">Código</th>
                  <th className="whitespace-nowrap px-2 py-2.5">EAN/GTIN</th>
                  <th className="min-w-[220px] px-2 py-2.5">Descrição</th>
                  <th className="whitespace-nowrap px-2 py-2.5">NCM atual</th>
                  <th className="whitespace-nowrap px-2 py-2.5">NCM sugerido</th>
                  <th className="min-w-[180px] px-2 py-2.5">Descrição oficial NCM</th>
                  <th className="whitespace-nowrap px-2 py-2.5">CST atual</th>
                  <th className="whitespace-nowrap px-2 py-2.5">CST sug.</th>
                  <th className="whitespace-nowrap px-2 py-2.5">cClassTrib atual</th>
                  <th className="whitespace-nowrap px-2 py-2.5">cClassTrib sug.</th>
                  <th className="min-w-[180px] px-2 py-2.5">Fundamentação legal</th>
                  <th className="whitespace-nowrap px-2 py-2.5">Situação</th>
                  <th className="whitespace-nowrap px-2 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pageItems.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="px-4 py-10 text-center text-muted-foreground">
                      {analysis
                        ? "Nenhum produto corresponde aos filtros selecionados."
                        : 'Clique em "Analisar todos os produtos" para validar todos os NCMs do ANSG contra a tabela oficial.'}
                    </td>
                  </tr>
                ) : (
                  pageItems.map((it) => {
                    const isSelected = selectedIds.includes(it.productId);
                    const isApproved = approvedIds.includes(it.productId);
                    const isCorrected = Boolean(it.corrigidoEm);
                    const targetNcm = getEffectiveTargetNcm(it);
                    const meta = SITUATION_META[it.situacao];
                    return (
                      <tr
                        key={it.productId}
                        className={
                          isCorrected
                            ? "bg-emerald-500/10"
                            : isApproved
                              ? "bg-emerald-500/10"
                              : isSelected
                                ? "bg-primary/5"
                                : ""
                        }
                      >
                        <td className="px-2 py-2">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(it.productId)}
                          />
                        </td>
                        <td className="px-2 py-2 font-mono font-semibold">{it.productId}</td>
                        <td className="px-2 py-2 font-mono text-[11px]">{it.ean || "—"}</td>
                        <td className="px-2 py-2">
                          <p className="font-medium leading-snug">{it.descricao || "(Sem descrição)"}</p>
                          {it.categoria && <p className="text-[10px] text-muted-foreground">{it.categoria}</p>}
                        </td>
                        <td className="px-2 py-2 font-mono">
                          <span
                            className={
                              isCorrected
                                ? "font-bold text-emerald-700 dark:text-emerald-400"
                                : it.situacao !== "VALIDADO"
                                  ? "font-bold text-destructive"
                                  : ""
                            }
                          >
                            {it.ncmAtual || "Ausente"}
                          </span>
                          {isCorrected && (
                            <p className="text-[10px] text-muted-foreground line-through">
                              Antes: {it.ncmAnterior || "Ausente"}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {it.situacao === "VALIDADO" ? (
                            <span className="font-mono text-emerald-700 dark:text-emerald-400">
                              {isCorrected ? `✓ ${it.ncmAtual}` : it.ncmSugerido}
                            </span>
                          ) : (
                            <input
                              className="h-7 w-24 rounded border border-input bg-background px-1.5 font-mono text-xs"
                              maxLength={8}
                              value={ncmOverrides[it.productId] ?? it.ncmSugerido}
                              onChange={(e) =>
                                setNcmOverrides((prev) => ({
                                  ...prev,
                                  [it.productId]: e.target.value.replace(/\D/g, ""),
                                }))
                              }
                              placeholder="8 dígitos"
                            />
                          )}
                          {it.ncmAusenteAnsg && (
                            <p className="text-[10px] text-amber-600">Ausente em tb_ncm</p>
                          )}
                        </td>
                        <td className="px-2 py-2 text-[11px] leading-snug text-muted-foreground">
                          {it.descricaoOficialSugerido || it.descricaoOficialAtual || "—"}
                        </td>
                        <td className="px-2 py-2 font-mono">{it.cstAtual || "—"}</td>
                        <td className="px-2 py-2 font-mono">{it.cstSugerido || "Após NCM"}</td>
                        <td className="px-2 py-2 font-mono">{it.cClassTribAtual || "—"}</td>
                        <td className="px-2 py-2 font-mono">{it.cClassTribSugerido || "Após NCM"}</td>
                        <td className="px-2 py-2 text-[11px] leading-snug text-muted-foreground" title={it.motivo}>
                          {it.fundamentoLegal}
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-col gap-1">
                            <Badge variant={meta.variant} className="w-fit text-[10px]">
                              {meta.label}
                            </Badge>
                            {isCorrected && (
                              <Badge variant="default" className="w-fit gap-1 bg-emerald-600 text-[10px] text-white">
                                <CheckCircle2 className="size-3" />
                                CORRIGIDO
                              </Badge>
                            )}
                            {isApproved && !isCorrected && (
                              <Badge variant="default" className="w-fit bg-emerald-600 text-[10px] text-white">
                                Aprovado
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px]"
                              disabled={researchingId === it.productId}
                              onClick={() => void handleResearchProduct(it.productId)}
                              title="Pesquisar NCM correto nas fontes oficiais"
                            >
                              <Search className="size-3" />
                            </Button>
                            {isCorrected ? (
                              <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" />
                                Corrigido
                              </span>
                            ) : (
                              it.situacao !== "VALIDADO" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 px-2 text-[11px]"
                                  disabled={!canApplyNow || isJobRunning || !/^\d{8}$/.test(targetNcm)}
                                  onClick={() => void handleIndividualCorrect(it, false)}
                                >
                                  Corrigir
                                </Button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Página {safePage} de {totalPages}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Anterior
                </Button>
                <Button size="sm" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Próxima
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
