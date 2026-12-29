import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRightLeft,
  Barcode,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { ModuleId } from "@/components/fiscal/modules";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  localApi,
  type AbaAvisoCentral,
  type AvisoCentralItem,
  type EanInvalidoItem,
  type MotivoEanInvalido,
  type ReverterAvisoPreview,
  type SaneamentoAcaoResponse,
} from "@/services/local-api";

type Props = {
  onNavigate: (id: ModuleId) => void;
};

const MOTIVO_LABELS: Record<MotivoEanInvalido, string> = {
  VAZIO: "Vazio",
  ZEROS: "Só zeros",
  TAMANHO_INVALIDO: "Tamanho inv.",
  CARACTERE_INVALIDO: "Letras/símb.",
  USO_INTERNO_PREFIXO_2: "Prefixo 2",
  DV_INVALIDO: "DV inválido",
};

function tempoRelativo(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const min = Math.floor((Date.now() - dt.getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `há ${hrs} h`;
  const dias = Math.floor(hrs / 24);
  if (dias < 30) return `há ${dias} d`;
  return dt.toLocaleDateString("pt-BR");
}

function fmtDataHora(iso?: string | null): string {
  if (!iso) return "-";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtHora(iso?: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

type ConfirmacaoSaneamento =
  | {
      tipo: "EAN";
      titulo: string;
      payload: Parameters<typeof localApi.corrigirEanSaneamento>[0];
      preview: SaneamentoAcaoResponse;
    }
  | {
      tipo: "DIVERGENCIA";
      titulo: string;
      payload: Parameters<typeof localApi.corrigirDivergenciasSaneamento>[0];
      preview: SaneamentoAcaoResponse;
    };

export function CentralAvisosView({ onNavigate }: Props) {
  const queryClient = useQueryClient();
  const [mainTab, setMainTab] = useState<"avisos" | "saneamento">("avisos");

  // ---------- TAB 1: CENTRAL DE AVISOS ----------
  const [abaAviso, setAbaAviso] = useState<AbaAvisoCentral>("abertos");
  const [buscaAviso, setBuscaAviso] = useState("");
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [busyAvisoId, setBusyAvisoId] = useState<string | null>(null);
  const [reverterPreview, setReverterPreview] = useState<{ aviso: AvisoCentralItem; preview: ReverterAvisoPreview } | null>(null);
  const [revertendo, setRevertendo] = useState(false);

  const avisosQuery = useQuery({
    queryKey: ["local", "central-avisos", abaAviso, buscaAviso],
    queryFn: () => localApi.getCentralAvisos(abaAviso, buscaAviso),
    staleTime: 30_000,
  });

  useEffect(() => {
    const list = avisosQuery.data?.avisos || [];
    if (list.length === 0) {
      setSelecionadoId(null);
      return;
    }
    if (!selecionadoId || !list.some((a) => a.id === selecionadoId)) {
      setSelecionadoId(list[0]?.id ?? null);
    }
  }, [avisosQuery.data?.avisos, selecionadoId]);

  const avisoSel =
    avisosQuery.data?.avisos.find((a) => a.id === selecionadoId) || avisosQuery.data?.avisos[0] || null;

  async function handleStatusAviso(aviso: AvisoCentralItem, situacao: "A" | "E" | "R") {
    setBusyAvisoId(aviso.id);
    try {
      const res = await localApi.updateCentralAvisoStatus(aviso.id, { situacao });
      toast.success(res.mensagem);
      await queryClient.invalidateQueries({ queryKey: ["local", "central-avisos"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar aviso.");
    } finally {
      setBusyAvisoId(null);
    }
  }

  async function handleIniciarReversao(aviso: AvisoCentralItem) {
    setBusyAvisoId(aviso.id);
    try {
      const preview = await localApi.revertCentralAviso(aviso.id, true);
      setReverterPreview({ aviso, preview });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao simular reversão.");
    } finally {
      setBusyAvisoId(null);
    }
  }

  async function handleConfirmarReversao() {
    if (!reverterPreview) return;
    setRevertendo(true);
    try {
      const res = await localApi.revertCentralAviso(reverterPreview.aviso.id, false);
      toast.success(res.mensagem);
      setReverterPreview(null);
      await queryClient.invalidateQueries({ queryKey: ["local", "central-avisos"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao reverter versão anterior.");
    } finally {
      setRevertendo(false);
    }
  }

  // ---------- TAB 2: SANEAMENTO EAN & DIVERGÊNCIAS ----------
  const [subSaneamento, setSubSaneamento] = useState<"ean" | "divergencias">("ean");
  const [motivoEan, setMotivoEan] = useState<string>("TODOS");
  const [verDuplicados, setVerDuplicados] = useState(false);
  const [buscaEan, setBuscaEan] = useState("");
  const [busySaneamento, setBusySaneamento] = useState(false);
  const [confirmacao, setConfirmacao] = useState<ConfirmacaoSaneamento | null>(null);
  const [editEanItem, setEditEanItem] = useState<EanInvalidoItem | null>(null);
  const [novoEanVal, setNovoEanVal] = useState("");

  const saneamentoQuery = useQuery({
    queryKey: ["local", "saneamento-auditoria", motivoEan, buscaEan],
    queryFn: () => localApi.getSaneamentoAuditoria(motivoEan === "TODOS" ? "" : motivoEan, buscaEan),
    enabled: mainTab === "saneamento",
    staleTime: 30_000,
  });

  async function simularEan(titulo: string, payload: Parameters<typeof localApi.corrigirEanSaneamento>[0]) {
    setBusySaneamento(true);
    try {
      const preview = await localApi.corrigirEanSaneamento({ ...payload, dryRun: true });
      setConfirmacao({ tipo: "EAN", titulo, payload, preview });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao simular saneamento de EAN.");
    } finally {
      setBusySaneamento(false);
    }
  }

  async function simularDiv(titulo: string, payload: Parameters<typeof localApi.corrigirDivergenciasSaneamento>[0]) {
    setBusySaneamento(true);
    try {
      const preview = await localApi.corrigirDivergenciasSaneamento({ ...payload, dryRun: true });
      setConfirmacao({ tipo: "DIVERGENCIA", titulo, payload, preview });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao simular ajuste fiscal.");
    } finally {
      setBusySaneamento(false);
    }
  }

  async function confirmarSaneamento() {
    if (!confirmacao) return;
    setBusySaneamento(true);
    try {
      const res =
        confirmacao.tipo === "EAN"
          ? await localApi.corrigirEanSaneamento({ ...confirmacao.payload, dryRun: false })
          : await localApi.corrigirDivergenciasSaneamento({ ...confirmacao.payload, dryRun: false });
      toast.success(res.mensagem);
      setConfirmacao(null);
      setEditEanItem(null);
      await queryClient.invalidateQueries({ queryKey: ["local", "saneamento-auditoria"] });
      await queryClient.invalidateQueries({ queryKey: ["local", "central-avisos"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gravar no banco ANSG.");
    } finally {
      setBusySaneamento(false);
    }
  }

  const cont = avisosQuery.data?.contadores || { abertos: 0, exigemAcao: 0, informativos: 0, espera: 0, resolvidos: 0 };
  const san = saneamentoQuery.data;
  const totalVazios = (san?.resumoEan.porMotivo.VAZIO || 0) + (san?.resumoEan.porMotivo.ZEROS || 0);
  const totalInternos =
    (san?.resumoEan.porMotivo.TAMANHO_INVALIDO || 0) +
    (san?.resumoEan.porMotivo.CARACTERE_INVALIDO || 0) +
    (san?.resumoEan.porMotivo.USO_INTERNO_PREFIXO_2 || 0);
  const totalDivs =
    (san?.divergenciasFiscais.bloqueadosNfce.length || 0) +
    (san?.divergenciasFiscais.avisosNomenclatura.length || 0) +
    (san && !san.divergenciasFiscais.padraoEmpresaConfigurado ? 1 : 0);

  return (
    <div className="space-y-5">
      {/* Seletor principal: Central de Avisos vs Saneamento EAN & Divergências */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={mainTab === "avisos" ? "default" : "outline"}
            size="sm"
            className="gap-2"
            onClick={() => setMainTab("avisos")}
          >
            <Bell className="size-4" />
            Central de Avisos
            {cont.abertos > 0 && (
              <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {cont.abertos}
              </span>
            )}
          </Button>
          <Button
            type="button"
            variant={mainTab === "saneamento" ? "default" : "outline"}
            size="sm"
            className="gap-2"
            onClick={() => setMainTab("saneamento")}
          >
            <ShieldCheck className="size-4" />
            Saneamento EAN & Divergências IBS/CBS
          </Button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={avisosQuery.isFetching || saneamentoQuery.isFetching}
          onClick={() => {
            if (mainTab === "avisos") void avisosQuery.refetch();
            else void saneamentoQuery.refetch();
          }}
        >
          <RefreshCw className={`size-3.5 ${avisosQuery.isFetching || saneamentoQuery.isFetching ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </div>

      {/* ==================== ABA 1: CENTRAL DE AVISOS (MASTER-DETAIL) ==================== */}
      {mainTab === "avisos" && (
        <div className="space-y-4">
          {/* Cabeçalho e busca */}
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Bell className="size-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold tracking-tight">Central de avisos</h2>
                <p className="text-xs text-muted-foreground">
                  {cont.abertos} {cont.abertos === 1 ? "aberto" : "abertos"} · {cont.exigemAcao}{" "}
                  {cont.exigemAcao === 1 ? "exige ação" : "exigem ação"}
                  {avisosQuery.data?.atualizadoEm ? ` · atualizado às ${fmtHora(avisosQuery.data.atualizadoEm)}` : ""}
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={buscaAviso}
                onChange={(e) => setBuscaAviso(e.target.value)}
                placeholder="Buscar código ou descrição"
                className="h-9 w-full rounded-lg border bg-background pl-9 pr-8 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              {buscaAviso && (
                <button
                  type="button"
                  onClick={() => setBuscaAviso("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Pílulas de triagem */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "abertos", label: "Abertos", count: cont.abertos },
                { key: "informativos", label: "Informativos", count: cont.informativos },
                { key: "espera", label: "Em espera", count: cont.espera },
                { key: "resolvidos", label: "Resolvidos (90 dias)", count: cont.resolvidos },
              ] as Array<{ key: AbaAvisoCentral; label: string; count: number }>
            ).map((tab) => {
              const active = abaAviso === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setAbaAviso(tab.key)}
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-blue-600 text-white shadow-xs"
                      : "border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  {(tab.key !== "resolvidos" || tab.count > 0) && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {avisosQuery.error && (
            <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              <span>{avisosQuery.error instanceof Error ? avisosQuery.error.message : "Erro ao carregar avisos do banco ANSG."}</span>
            </div>
          )}

          {/* Layout Master-Detail */}
          <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
            {/* Lista esquerda */}
            <div className="max-h-[70vh] space-y-2.5 overflow-y-auto pr-1">
              {avisosQuery.isPending ? (
                <Card>
                  <CardContent className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                    <RefreshCw className="size-4 animate-spin" />
                    Consultando avisos no banco ANSG...
                  </CardContent>
                </Card>
              ) : (avisosQuery.data?.avisos.length || 0) === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
                    <CheckCircle2 className="size-7 text-emerald-500" />
                    <p className="text-sm font-semibold">Nenhum aviso nesta aba</p>
                    <p className="text-xs text-muted-foreground">Tudo em dia para o filtro selecionado.</p>
                  </CardContent>
                </Card>
              ) : (
                (avisosQuery.data?.avisos || []).map((av) => {
                  const sel = avisoSel?.id === av.id;
                  return (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => setSelecionadoId(av.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                        sel
                          ? "border-blue-600 bg-blue-500/5 ring-1 ring-blue-600/40"
                          : "bg-card hover:border-primary/40 hover:bg-accent/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-foreground">{av.titulo}</span>
                        <Badge
                          variant={av.exigeAcao ? "destructive" : "secondary"}
                          className="shrink-0 rounded-full text-[10px]"
                        >
                          {av.badge}
                        </Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{av.resumo}</p>
                      <p className="mt-2 text-[11px] text-muted-foreground/80">
                        {tempoRelativo(av.dataEvento)}
                        {av.usoResumo ? ` · ${av.usoResumo}` : ""}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {/* Painel de detalhes direito */}
            <div>
              {!avisoSel ? (
                <Card>
                  <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                    <CheckCircle2 className="size-10 text-emerald-500" />
                    <p className="text-sm font-semibold">Nenhum aviso selecionado</p>
                    <p className="text-xs text-muted-foreground">
                      Selecione um aviso à esquerda para ver o comparativo Antes/Agora e onde ele é usado.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <Card className="overflow-hidden">
                  <CardHeader className="border-b pb-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">{avisoSel.titulo}</CardTitle>
                      <Badge variant={avisoSel.exigeAcao ? "destructive" : "secondary"}>{avisoSel.badge}</Badge>
                      {avisoSel.manterAnterior && (
                        <Badge className="bg-emerald-600 text-white">Versão anterior mantida</Badge>
                      )}
                    </div>
                    <CardDescription>{avisoSel.resumo}</CardDescription>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-4">
                    {avisoSel.alertaImpacto && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs font-medium text-red-700 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                        <span>{avisoSel.alertaImpacto}</span>
                      </div>
                    )}

                    {/* O que mudou */}
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold">O que mudou</h3>
                      <div className="overflow-hidden rounded-xl border">
                        <div className="grid grid-cols-[1.4fr_1fr_1fr] border-b bg-muted/50 px-3.5 py-2 text-[11px] font-semibold text-muted-foreground">
                          <span>Campo</span>
                          <span>Antes</span>
                          <span>Agora</span>
                        </div>
                        {avisoSel.mudancas.length === 0 ? (
                          <div className="p-3.5 text-xs text-muted-foreground">
                            Alteração de metadados sem diferença numérica ou textual relevante.
                          </div>
                        ) : (
                          avisoSel.mudancas.map((m, idx) => (
                            <div
                              key={`${m.campo}-${idx}`}
                              className={`space-y-1 px-3.5 py-3 ${idx < avisoSel.mudancas.length - 1 ? "border-b" : ""}`}
                            >
                              <div className="grid grid-cols-[1.4fr_1fr_1fr] items-center gap-2 text-xs">
                                <div className="flex items-center gap-2 font-semibold">
                                  {m.critico && <span className="size-2 shrink-0 rounded-full bg-red-600" />}
                                  <span>{m.label}</span>
                                </div>
                                <span
                                  className={`text-muted-foreground ${m.antes !== "Novo código" ? "line-through" : ""}`}
                                >
                                  {m.antes}
                                </span>
                                <span className="font-bold text-foreground">{m.agora}</span>
                              </div>
                              {m.explicacao && (
                                <p className="text-[11px] leading-relaxed text-muted-foreground">{m.explicacao}</p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Onde é usado */}
                    <div className="space-y-2">
                      <div className="flex items-baseline gap-1.5">
                        <h3 className="text-sm font-bold">Onde é usado</h3>
                        <span className="text-xs font-semibold text-muted-foreground">· {avisoSel.ondeUsado.length}</span>
                      </div>
                      {avisoSel.ondeUsado.length === 0 ? (
                        <div className="rounded-xl border bg-muted/30 p-3 text-xs text-muted-foreground">
                          Este código não está vinculado a nenhuma configuração tributária, grade ativa ou parâmetro da empresa.
                        </div>
                      ) : (
                        <div className="divide-y overflow-hidden rounded-xl border">
                          {avisoSel.ondeUsado.map((u, idx) => (
                            <button
                              key={`${u.tipo}-${u.id}-${idx}`}
                              type="button"
                              onClick={() => onNavigate((u.acaoModule as ModuleId) || "atualizacao-massa")}
                              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium transition-colors hover:bg-accent/60"
                            >
                              <span className="min-w-0 flex-1">{u.titulo}</span>
                              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      Atualização de {fmtDataHora(avisoSel.dataEvento)}.
                      {avisoSel.dataResolucao ? ` Resolvido em ${fmtDataHora(avisoSel.dataResolucao)}.` : ""}
                    </p>

                    {/* Botões de ação */}
                    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                      {avisoSel.ondeUsado.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          className="gap-1.5 bg-blue-600 text-white hover:bg-blue-700"
                          onClick={() =>
                            onNavigate((avisoSel.ondeUsado[0]?.acaoModule as ModuleId) || "atualizacao-massa")
                          }
                        >
                          <ExternalLink className="size-3.5" />
                          Abrir configurações afetadas
                        </Button>
                      )}

                      {avisoSel.situacao !== "R" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyAvisoId === avisoSel.id}
                          className="gap-1.5"
                          onClick={() => void handleStatusAviso(avisoSel, "R")}
                        >
                          <CheckCircle2 className="size-3.5" />
                          Marcar como resolvido
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyAvisoId === avisoSel.id}
                          className="gap-1.5"
                          onClick={() => void handleStatusAviso(avisoSel, "A")}
                        >
                          <RefreshCw className="size-3.5" />
                          Reabrir aviso
                        </Button>
                      )}

                      {avisoSel.situacao === "A" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyAvisoId === avisoSel.id}
                          className="gap-1.5"
                          onClick={() => void handleStatusAviso(avisoSel, "E")}
                        >
                          <Clock className="size-3.5" />
                          Em espera
                        </Button>
                      )}

                      {avisoSel.situacao === "E" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyAvisoId === avisoSel.id}
                          className="gap-1.5"
                          onClick={() => void handleStatusAviso(avisoSel, "A")}
                        >
                          <RefreshCw className="size-3.5" />
                          Voltar p/ abertos
                        </Button>
                      )}

                      {avisoSel.podeReverter && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyAvisoId === avisoSel.id}
                          className="gap-1.5"
                          onClick={() => void handleIniciarReversao(avisoSel)}
                        >
                          <RotateCcw className="size-3.5" />
                          Voltar à versão anterior
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ABA 2: SANEAMENTO EAN & DIVERGÊNCIAS ==================== */}
      {mainTab === "saneamento" && (
        <div className="space-y-4">
          {saneamentoQuery.isPending && !san ? (
            <Card>
              <CardContent className="flex items-center justify-center gap-2 py-14 text-xs text-muted-foreground">
                <RefreshCw className="size-4 animate-spin" />
                Auditando EANs (GS1 Mod-10), notas de compra e divergências IBS/CBS no banco ANSG...
              </CardContent>
            </Card>
          ) : saneamentoQuery.error ? (
            <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              <span>{saneamentoQuery.error instanceof Error ? saneamentoQuery.error.message : "Erro na auditoria."}</span>
            </div>
          ) : san ? (
            <>
              {/* KPIs */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Produtos com EAN Inválido</CardDescription>
                    <CardTitle
                      className={`text-2xl tabular-nums ${san.resumoEan.comInvalido > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600"}`}
                    >
                      {san.resumoEan.comInvalido}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[11px] text-muted-foreground">
                    {san.resumoEan.totalRegistrosInvalidos} registro(s) inválido(s) · {san.resumoEan.totalSugestoesCompra} recuperáveis pela NF-e
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>EANs Válidos Duplicados</CardDescription>
                    <CardTitle
                      className={`text-2xl tabular-nums ${san.resumoEan.duplicados > 0 ? "text-amber-600" : "text-emerald-600"}`}
                    >
                      {san.resumoEan.duplicados}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[11px] text-muted-foreground">
                    Pares de produtos compartilhando o mesmo GTIN
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>Bloqueados na NFC-e (620001)</CardDescription>
                    <CardTitle
                      className={`text-2xl tabular-nums ${san.divergenciasFiscais.totalProdutosBloqueadosNfce > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600"}`}
                    >
                      {san.divergenciasFiscais.totalProdutosBloqueadosNfce}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[11px] text-muted-foreground">
                    {san.divergenciasFiscais.bloqueadosNfce.length} grade(s) ativa(s) com ind_nfce = 0
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="pb-1">
                    <CardDescription>EANs GS1 Válidos</CardDescription>
                    <CardTitle className="text-2xl tabular-nums text-emerald-600">
                      {san.resumoEan.validos}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-[11px] text-muted-foreground">
                    de {san.resumoEan.totalProdutosAtivos} ativos ({san.resumoEan.semEan} SEM GTIN)
                  </CardContent>
                </Card>
              </div>

              {/* Sub-abas Saneamento */}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={subSaneamento === "ean" ? "default" : "outline"}
                  className="gap-1.5"
                  onClick={() => setSubSaneamento("ean")}
                >
                  <Barcode className="size-4" />
                  Saneamento de EAN ({san.resumoEan.totalRegistrosInvalidos + san.resumoEan.duplicados})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={subSaneamento === "divergencias" ? "default" : "outline"}
                  className="gap-1.5"
                  onClick={() => setSubSaneamento("divergencias")}
                >
                  <Scale className="size-4" />
                  Divergências IBS/CBS ({totalDivs})
                </Button>
              </div>

              {/* Sub-aba EAN */}
              {subSaneamento === "ean" && (
                <div className="space-y-4">
                  {/* 3 Cards de saneamento seguro em lote */}
                  <div className="grid gap-3 lg:grid-cols-3">
                    <Card>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm">1. Limpar vazios e zeros</CardTitle>
                          <Badge variant="secondary">{totalVazios}</Badge>
                        </div>
                        <CardDescription className="text-xs">
                          Remove linhas em branco ou só zeros em eq_prod_ean (zero impacto no PDV).
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button
                          type="button"
                          size="sm"
                          className="w-full gap-1.5"
                          disabled={totalVazios === 0 || busySaneamento}
                          onClick={() => void simularEan("Limpar linhas vazias/zeros de EAN", { acao: "LIMPAR_VAZIOS" })}
                        >
                          <Trash2 className="size-3.5" />
                          Simular limpeza ({totalVazios})
                        </Button>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm">2. Mover internos p/ Cód. Auxiliar</CardTitle>
                          <Badge variant="destructive">{totalInternos}</Badge>
                        </div>
                        <CardDescription className="text-xs">
                          Salva códigos curtos, letras e prefixo 2 em cd_auxiliar (sem sobrescrever) e limpa do EAN para o XML sair como SEM GTIN.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button
                          type="button"
                          size="sm"
                          className="w-full gap-1.5 bg-blue-600 text-white hover:bg-blue-700"
                          disabled={totalInternos === 0 || busySaneamento}
                          onClick={() =>
                            void simularEan("Mover códigos internos para Código Auxiliar", {
                              acao: "MOVER_INTERNOS_AUXILIAR",
                            })
                          }
                        >
                          <ArrowRightLeft className="size-3.5" />
                          Simular migração segura ({totalInternos})
                        </Button>
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm">3. Recuperar GTIN pelas NF-es de compra</CardTitle>
                          <Badge className="bg-emerald-600 text-white">
                            {san.resumoEan.totalSugestoesCompra} / {san.resumoEan.porMotivo.DV_INVALIDO}
                          </Badge>
                        </div>
                        <CardDescription className="text-xs">
                          Cruza os {san.resumoEan.porMotivo.DV_INVALIDO} EANs com dígito verificador inválido com as notas de entrada (mv_ldcto_prod).
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button
                          type="button"
                          size="sm"
                          className="w-full gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                          disabled={san.resumoEan.totalSugestoesCompra === 0 || busySaneamento}
                          onClick={() =>
                            void simularEan("Aplicar GTIN oficial das NF-es de compra", {
                              acao: "APLICAR_SUGESTOES_COMPRA",
                            })
                          }
                        >
                          <Sparkles className="size-3.5" />
                          Simular recuperação ({san.resumoEan.totalSugestoesCompra})
                        </Button>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Fila individual + Duplicados */}
                  <Card>
                    <CardHeader className="pb-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <CardTitle className="text-sm">Fila de Auditoria Individual de EAN</CardTitle>
                          <CardDescription className="text-xs">
                            Corrija individualmente ou remova duplicidades com validação GS1 em tempo real.
                          </CardDescription>
                        </div>
                        <div className="relative w-full sm:w-64">
                          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <input
                            type="text"
                            value={buscaEan}
                            onChange={(e) => setBuscaEan(e.target.value)}
                            placeholder="Produto, código ou EAN..."
                            className="h-8 w-full rounded-lg border bg-background pl-8 pr-3 text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={!verDuplicados && motivoEan === "TODOS" ? "default" : "outline"}
                          className="h-7 rounded-full text-[11px]"
                          onClick={() => {
                            setVerDuplicados(false);
                            setMotivoEan("TODOS");
                          }}
                        >
                          Todos ({san.resumoEan.totalRegistrosInvalidos})
                        </Button>
                        {(
                          ["DV_INVALIDO", "TAMANHO_INVALIDO", "VAZIO", "CARACTERE_INVALIDO", "USO_INTERNO_PREFIXO_2"] as MotivoEanInvalido[]
                        ).map((m) => (
                          <Button
                            key={m}
                            type="button"
                            size="sm"
                            variant={!verDuplicados && motivoEan === m ? "default" : "outline"}
                            className="h-7 rounded-full text-[11px]"
                            onClick={() => {
                              setVerDuplicados(false);
                              setMotivoEan(m);
                            }}
                          >
                            {MOTIVO_LABELS[m]} ({san.resumoEan.porMotivo[m] || 0})
                          </Button>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant={verDuplicados ? "default" : "outline"}
                          className="h-7 rounded-full text-[11px]"
                          onClick={() => setVerDuplicados(true)}
                        >
                          Duplicados ({san.resumoEan.duplicados})
                        </Button>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-2.5">
                      {verDuplicados ? (
                        san.eansDuplicados.length === 0 ? (
                          <p className="py-6 text-center text-xs text-emerald-600">Nenhum EAN duplicado encontrado!</p>
                        ) : (
                          san.eansDuplicados.map((dup) => (
                            <div key={dup.ean} className="rounded-xl border p-3">
                              <div className="mb-2 flex items-center justify-between">
                                <span className="font-mono text-xs font-bold">EAN {dup.ean}</span>
                                <Badge variant="secondary">{dup.qtdProdutos} produtos</Badge>
                              </div>
                              <div className="divide-y">
                                {dup.produtos.map((p) => (
                                  <div key={p.idProdEan} className="flex flex-wrap items-center justify-between gap-2 py-2">
                                    <div>
                                      <p className="text-xs font-semibold">
                                        #{p.idProd} - {p.descricao}
                                      </p>
                                      <p className="text-[11px] text-muted-foreground">
                                        NCM {p.ncm || "-"} · Grade {p.gradeSigla || "-"}
                                      </p>
                                    </div>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="destructive"
                                      className="h-7 text-[11px]"
                                      onClick={() =>
                                        void simularEan(`Remover EAN duplicado do produto #${p.idProd}`, {
                                          acao: "EDITAR_INDIVIDUAL",
                                          idProdEan: p.idProdEan,
                                          remover: true,
                                          moverParaAuxiliar: false,
                                        })
                                      }
                                    >
                                      Remover daqui
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))
                        )
                      ) : san.eansInvalidos.length === 0 ? (
                        <p className="py-6 text-center text-xs text-emerald-600">
                          Nenhum EAN inválido encontrado para este filtro!
                        </p>
                      ) : (
                        san.eansInvalidos.slice(0, 60).map((it) => (
                          <div key={it.idProdEan} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold">
                                  #{it.idProd} - {it.descricao}
                                </span>
                                <Badge variant="destructive" className="text-[10px]">
                                  {MOTIVO_LABELS[it.motivo]}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                EAN atual: <strong className="font-mono text-foreground">{it.eanAtual || "(vazio)"}</strong>
                                {it.cdAuxiliarAtual ? ` · Auxiliar: ${it.cdAuxiliarAtual}` : ""}
                              </p>
                              <p className="text-[11px] text-muted-foreground">{it.detalhe}</p>
                              {it.eanSugeridoCompra && (
                                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                  Sugestão oficial (NF-e de compra): <span className="font-mono">{it.eanSugeridoCompra}</span>
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 gap-1 text-[11px]"
                                onClick={() => {
                                  setEditEanItem(it);
                                  setNovoEanVal(it.eanSugeridoCompra || "");
                                }}
                              >
                                <Edit3 className="size-3" />
                                {it.eanSugeridoCompra ? "Aplicar / Editar" : "Corrigir EAN"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() =>
                                  void simularEan(`Deixar produto #${it.idProd} como SEM GTIN`, {
                                    acao: "EDITAR_INDIVIDUAL",
                                    idProdEan: it.idProdEan,
                                    remover: true,
                                    moverParaAuxiliar: it.motivo !== "VAZIO" && it.motivo !== "ZEROS",
                                  })
                                }
                              >
                                SEM GTIN
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {/* Sub-aba Divergências Fiscais IBS/CBS */}
              {subSaneamento === "divergencias" && (
                <div className="space-y-4">
                  {/* 1. Bloqueados na NFC-e */}
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-sm">1. Códigos IBS/CBS bloqueados na NFC-e (mod. 65)</CardTitle>
                        <Badge variant={san.divergenciasFiscais.bloqueadosNfce.length > 0 ? "destructive" : "secondary"}>
                          {san.divergenciasFiscais.bloqueadosNfce.length > 0
                            ? `${san.divergenciasFiscais.bloqueadosNfce.length} grades · ${san.divergenciasFiscais.totalProdutosBloqueadosNfce} prod.`
                            : "Tudo liberado"}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs">
                        O cClassTrib 620001 (Combustíveis Monofásico — Art. 172) foi bloqueado para NFC-e. Itens como álcool gel/líquido doméstico, aguarrás, querosene e lubrificantes não são combustíveis de posto e devem usar CST 000 / cClassTrib 000001.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {san.divergenciasFiscais.bloqueadosNfce.length === 0 ? (
                        <p className="text-xs font-medium text-emerald-600">
                          Nenhuma grade ativa usando código bloqueado em NFC-e!
                        </p>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="gap-1.5"
                            disabled={busySaneamento}
                            onClick={() =>
                              void simularDiv("Migrar TODAS as grades bloqueadas na NFC-e para CST 000 / 000001", {
                                acao: "CORRIGIR_BLOQUEADOS_NFCE",
                                cstDestino: "000",
                                classtribDestino: "000001",
                              })
                            }
                          >
                            <Wrench className="size-3.5" />
                            Simular migração de TODAS ({san.divergenciasFiscais.bloqueadosNfce.length} grades) p/ CST 000 / 000001
                          </Button>

                          <div className="grid gap-2.5 md:grid-cols-2">
                            {san.divergenciasFiscais.bloqueadosNfce.map((g) => (
                              <div key={g.idGrade} className="space-y-2 rounded-xl border p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold">
                                    Grade {g.sigla} - {g.gradeDescricao}
                                  </span>
                                  <Badge variant="destructive" className="text-[10px]">
                                    CST {g.cst} / {g.classtrib} ({g.qtdProdutos})
                                  </Badge>
                                </div>
                                <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                                  {g.produtos.slice(0, 4).map((p) => (
                                    <li key={p.idProd}>
                                      • #{p.idProd} {p.descricao} (NCM {p.ncm})
                                    </li>
                                  ))}
                                </ul>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  onClick={() =>
                                    void simularDiv(`Migrar grade ${g.sigla} para CST 000 / 000001`, {
                                      acao: "CORRIGIR_BLOQUEADOS_NFCE",
                                      cstDestino: "000",
                                      classtribDestino: "000001",
                                      gradeIds: [g.idGrade],
                                    })
                                  }
                                >
                                  Migrar só esta grade p/ 000001
                                </Button>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>

                  {/* 2. Padrão IBS/CBS da Empresa */}
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-sm">2. Padrão IBS/CBS nos Parâmetros da Empresa (cg_emp_par)</CardTitle>
                        <Badge variant={san.divergenciasFiscais.padraoEmpresaConfigurado ? "secondary" : "destructive"}>
                          {san.divergenciasFiscais.padraoEmpresaConfigurado ? "Configurado" : "Não definido"}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs">
                        Regime: <strong>{san.perfilEmpresa?.regime || "-"}</strong> (CRT {san.perfilEmpresa?.crt ?? "-"}).{" "}
                        {san.divergenciasFiscais.padraoEmpresaAtual
                          ? `Padrão atual: CST ${san.divergenciasFiscais.padraoEmpresaAtual.cst} / cClassTrib ${san.divergenciasFiscais.padraoEmpresaAtual.classtrib}.`
                          : `Recomendação: CST ${san.divergenciasFiscais.recomendacaoPadrao.cst} / cClassTrib ${san.divergenciasFiscais.recomendacaoPadrao.classtrib} (${san.divergenciasFiscais.recomendacaoPadrao.motivo}).`}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="gap-1.5 bg-blue-600 text-white hover:bg-blue-700"
                        disabled={busySaneamento}
                        onClick={() =>
                          void simularDiv(
                            `Definir padrão recomendado (CST ${san.divergenciasFiscais.recomendacaoPadrao.cst} / ${san.divergenciasFiscais.recomendacaoPadrao.classtrib})`,
                            {
                              acao: "DEFINIR_PADRAO_EMPRESA",
                              cst: san.divergenciasFiscais.recomendacaoPadrao.cst,
                              classtrib: san.divergenciasFiscais.recomendacaoPadrao.classtrib,
                            },
                          )
                        }
                      >
                        <CheckCircle2 className="size-3.5" />
                        Gravar recomendado ({san.divergenciasFiscais.recomendacaoPadrao.cst}/
                        {san.divergenciasFiscais.recomendacaoPadrao.classtrib})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busySaneamento}
                        onClick={() =>
                          void simularDiv("Definir Regra Geral (CST 000 / 000001) nos parâmetros", {
                            acao: "DEFINIR_PADRAO_EMPRESA",
                            cst: "000",
                            classtrib: "000001",
                          })
                        }
                      >
                        Usar Regra Geral (000 / 000001)
                      </Button>
                    </CardContent>
                  </Card>

                  {/* 3. Avisos de nomenclatura SVRS */}
                  <Card>
                    <CardHeader className="pb-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-sm">3. Avisos de Nomenclatura Oficial SVRS</CardTitle>
                        <Badge variant="secondary">
                          {san.divergenciasFiscais.avisosNomenclatura.length} pendente(s)
                        </Badge>
                      </div>
                      <CardDescription className="text-xs">
                        A SVRS adicionou prefixo numérico ("Padrão" → "2 - Padrão" / "Sem Alíquota" → "3 - Sem Alíquota") sem mudar o cálculo real. Não deve reverter à versão anterior; resolva todos em lote com 1 clique.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {san.divergenciasFiscais.avisosNomenclatura.length === 0 ? (
                        <p className="text-xs font-medium text-emerald-600">
                          Todos os avisos de nomenclatura SVRS já foram resolvidos!
                        </p>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                          disabled={busySaneamento}
                          onClick={() =>
                            void simularDiv("Resolver avisos de nomenclatura SVRS em lote", {
                              acao: "RESOLVER_NOMENCLATURA",
                            })
                          }
                        >
                          <CheckCircle2 className="size-3.5" />
                          Simular resolução em lote ({san.divergenciasFiscais.avisosNomenclatura.length} avisos)
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* ==================== MODAL: CONFIRMAR REVERSÃO DE AVISO ==================== */}
      {reverterPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border bg-card p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold">Voltar à versão anterior?</h3>
              <button type="button" onClick={() => setReverterPreview(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">{reverterPreview.preview.mensagem}</p>
            <div className="max-h-60 space-y-2 overflow-y-auto">
              {(reverterPreview.preview.camposParaRestaurar || []).map((c) => (
                <div key={c.campo} className="rounded-lg border bg-muted/40 p-2.5 text-xs">
                  <p className="font-semibold">{c.label}</p>
                  <p className="text-muted-foreground">
                    Atual: <span className="line-through">{c.atual}</span> → Restaurar:{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">{c.restaurado}</strong>
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={revertendo} onClick={() => setReverterPreview(null)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" variant="destructive" disabled={revertendo} onClick={() => void handleConfirmarReversao()}>
                <RotateCcw className="mr-1.5 size-3.5" />
                {revertendo ? "Restaurando..." : "Confirmar reversão"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: EDITAR EAN INDIVIDUAL ==================== */}
      {editEanItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md space-y-3 rounded-2xl border bg-card p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold">Corrigir EAN — Produto #{editEanItem.idProd}</h3>
              <button type="button" onClick={() => setEditEanItem(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <p className="text-xs font-semibold">{editEanItem.descricao}</p>
            <p className="text-xs text-muted-foreground">
              EAN inválido: <span className="font-mono">{editEanItem.eanAtual || "(vazio)"}</span> — {editEanItem.detalhe}
            </p>
            {editEanItem.eanSugeridoCompra && (
              <button
                type="button"
                onClick={() => setNovoEanVal(editEanItem.eanSugeridoCompra || "")}
                className="flex w-full items-center gap-2 rounded-lg bg-emerald-500/10 p-2.5 text-left text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <Sparkles className="size-4 shrink-0" />
                Usar GTIN da NF-e de compra: {editEanItem.eanSugeridoCompra}
              </button>
            )}
            <input
              type="text"
              value={novoEanVal}
              onChange={(e) => setNovoEanVal(e.target.value)}
              placeholder="Digite ou bipe o GTIN-8/12/13/14 válido..."
              className="h-9 w-full rounded-lg border bg-background px-3 font-mono text-xs"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="outline" onClick={() => setEditEanItem(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!novoEanVal.trim() || busySaneamento}
                onClick={() =>
                  void simularEan(`Atualizar EAN do produto #${editEanItem.idProd}`, {
                    acao: "EDITAR_INDIVIDUAL",
                    idProdEan: editEanItem.idProdEan,
                    novoEan: novoEanVal.trim(),
                    remover: false,
                  })
                }
              >
                Validar e Simular
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: CONFIRMAR SANEAMENTO (DRY-RUN) ==================== */}
      {confirmacao && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg space-y-3 rounded-2xl border bg-card p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold">{confirmacao.titulo}</h3>
              <button type="button" onClick={() => setConfirmacao(null)} className="text-muted-foreground hover:text-foreground">
                <X className="size-4" />
              </button>
            </div>
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <p className="font-bold text-amber-800 dark:text-amber-300">Prévia da Simulação (banco ainda não alterado):</p>
              <p className="mt-1 text-foreground">{confirmacao.preview.mensagem}</p>
            </div>
            {Array.isArray(confirmacao.preview.exemplos) && confirmacao.preview.exemplos.length > 0 && (
              <div className="max-h-52 divide-y overflow-y-auto rounded-xl border">
                {confirmacao.preview.exemplos.map((ex, i) => (
                  <div key={i} className="p-2.5 text-xs">
                    <p className="font-semibold">
                      #{String(ex["idProd"] ?? "")} - {String(ex["descricao"] ?? "")}
                    </p>
                    <p className="text-muted-foreground">
                      {ex["eanNovo"]
                        ? `${String(ex["eanAntigo"] ?? "")} → ${String(ex["eanNovo"])}`
                        : `${String(ex["eanAntigo"] ?? "")} → SEM GTIN ${ex["movidoParaAuxiliar"] ? "(salvo em Cód. Auxiliar)" : ""}`}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" size="sm" variant="outline" disabled={busySaneamento} onClick={() => setConfirmacao(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                className="gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
                disabled={busySaneamento}
                onClick={() => void confirmarSaneamento()}
              >
                <CheckCircle2 className="size-3.5" />
                {busySaneamento ? "Gravando no ANSG..." : "Confirmar e Gravar"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
