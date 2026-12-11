import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Clock, Database, ExternalLink, RefreshCw, Save, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function CentralGovView() {
  const queryClient = useQueryClient();
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(true);
  const [dailyTime, setDailyTime] = useState("07:00");
  const [checkOnStartup, setCheckOnStartup] = useState(false);
  const [runWithWindows, setRunWithWindows] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [timeoutMs, setTimeoutMs] = useState("45000");

  const summaryQuery = useQuery({ queryKey: ["local", "central-summary"], queryFn: localApi.getCentralSummary });
  const notifsQuery = useQuery({ queryKey: ["local", "notifications"], queryFn: () => localApi.getNotifications(false) });
  const runQuery = useQuery({
    queryKey: ["local", "central-run", activeRunId],
    queryFn: () => localApi.getCentralUpdateRun(activeRunId!),
    enabled: Boolean(activeRunId),
    refetchInterval: (q) => (q.state.data?.status === "running" ? 700 : false),
  });

  useEffect(() => {
    const cfg = summaryQuery.data?.updateConfig;
    if (!cfg) return;
    setAutoUpdateEnabled(cfg.autoUpdateEnabled);
    setDailyTime(cfg.dailyTime);
    setCheckOnStartup(cfg.checkOnStartup);
    setRunWithWindows(cfg.runWithWindows);
    setNotificationsEnabled(cfg.notificationsEnabled);
    setTimeoutMs(String(cfg.timeoutMs));
  }, [summaryQuery.data?.updateConfig]);

  useEffect(() => {
    if (runQuery.data && runQuery.data.status !== "running") {
      void queryClient.invalidateQueries({ queryKey: ["local"] });
    }
  }, [runQuery.data?.status, queryClient]);

  async function triggerUpdate(targets: string[]) {
    try {
      const started = await localApi.startCentralUpdate(targets);
      setActiveRunId(started.id);
      toast.info(`Atualização iniciada para: ${targets.join(", ")}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível iniciar a atualização.");
    }
  }

  async function handleCancelRun() {
    if (!activeRunId) return;
    await localApi.cancelCentralUpdateRun(activeRunId);
    toast.warning("Atualização cancelada pelo operador.");
  }

  async function handleSaveSchedule() {
    setSavingSchedule(true);
    try {
      await localApi.saveUpdateConfig({
        autoUpdateEnabled,
        dailyTime,
        checkOnStartup,
        runWithWindows,
        notificationsEnabled,
        timeoutMs: Number(timeoutMs) || 45000,
      });
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success("Configurações de agendamento e atualização salvas.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar agendamento.");
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleMarkAllRead() {
    await localApi.markNotificationsRead("ALL");
    await queryClient.invalidateQueries({ queryKey: ["local"] });
    toast.success("Notificações marcadas como lidas.");
  }

  const sum = summaryQuery.data;
  const run = runQuery.data;
  const isRunning = run?.status === "running";

  return (
    <div className="space-y-6">
      {/* KPIs Reais da Central Governamental */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Tabelas / Fontes Monitoradas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{sum?.tables.totalMonitoradas ?? 35}</CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            Operacionais: {sum?.tables.operacionais ?? 0} · Atualizadas: {sum?.tables.atualizadas ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Normativas na Biblioteca</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{sum?.normativasTotal ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            Aguardando revisão: {sum?.normativasAguardandoRevisao ?? 0}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Notificações Não Lidas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{sum?.notificationsUnread ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">Sem duplicidades</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Última Sincronização</CardDescription>
            <CardTitle className="text-sm font-mono">
              {sum?.updateConfig.lastRunAt ? new Date(sum.updateConfig.lastRunAt).toLocaleString("pt-BR") : "Ainda não executada"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">Execução local</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Próxima Programada</CardDescription>
            <CardTitle className="text-sm font-mono">
              {sum?.updateConfig.nextRunAt ? new Date(sum.updateConfig.nextRunAt).toLocaleString("pt-BR") : "Manual"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-[11px] text-muted-foreground">
            Horário diário: {sum?.updateConfig.dailyTime ?? "07:00"}
          </CardContent>
        </Card>
      </div>

      {/* Barra de Ação e Progresso */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4 text-primary" />
                Central Nacional de Atualizações Tributárias
              </CardTitle>
              <CardDescription>
                Atualize fontes oficiais diretamente pela interface (Siscomex Classif NCM, IBGE Municípios cMun e disponibilidade HTTP). Versões anteriores são sempre preservadas.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {!isRunning ? (
                <>
                  <Button size="sm" onClick={() => void triggerUpdate(["ncm", "municipios_ibge", "fontes_oficiais"])}>
                    <RefreshCw className="size-3.5" /> Atualizar todas agora
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void triggerUpdate(["ncm"])}>
                    Sincronizar NCM
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void triggerUpdate(["municipios_ibge"])}>
                    Sincronizar Municípios IBGE
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="destructive" onClick={() => void handleCancelRun()}>
                  <Square className="size-3.5" /> Cancelar
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        {run && (
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span>
                  Status: <Badge variant={run.status === "completed" ? "default" : "secondary"}>{run.status}</Badge>{" "}
                  {run.currentTarget ? `· Processando: ${run.currentTarget}` : ""}
                </span>
                <span className="font-mono">{run.progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${run.progress}%` }} />
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {run.results.map((r) => (
                <div key={r.target} className="rounded border p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold">{r.target}</span>
                    <Badge variant={r.status === "ok" ? "default" : "destructive"}>{r.status}</Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{r.detail}</p>
                </div>
              ))}
            </div>
          </CardContent>
        )}
      </Card>

      {/* Tabela das 35 Fontes/Domínios Monitorados */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tabelas e Domínios Tributários Monitorados ({sum?.tables.totalMonitoradas ?? 0})</CardTitle>
          <CardDescription>
            Status real de cada fonte: conectores automáticos ativos vs. fontes em importação assistida ou aguardando ato oficial (sem simulações).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-h-96 overflow-auto rounded-md border">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b bg-muted/90 uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Informação Monitorada</th>
                  <th className="px-3 py-2">Fonte Governamental</th>
                  <th className="px-3 py-2">Versão Atual</th>
                  <th className="px-3 py-2">Registros</th>
                  <th className="px-3 py-2">Situação</th>
                  <th className="px-3 py-2 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sum?.tables.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2 font-medium">{row.nome}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      <a href={row.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-primary hover:underline">
                        {row.fonte} <ExternalLink className="size-3" />
                      </a>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{row.versaoAtual}</td>
                    <td className="px-3 py-2 font-mono tabular-nums">{row.quantidadeRegistros.toLocaleString("pt-BR")}</td>
                    <td className="px-3 py-2">
                      <Badge variant={row.situacao === "atualizada" ? "default" : row.operacional ? "secondary" : "outline"}>
                        {row.situacao}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {(row.id === "ncm" || row.id === "municipios_ibge") && (
                        <Button size="sm" variant="ghost" disabled={isRunning} onClick={() => void triggerUpdate([row.id])}>
                          Atualizar
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Agendamento + Notificações */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 text-primary" />
              Configurações de Atualização e Agendamento
            </CardTitle>
            <CardDescription>Gerenciamento integral pela interface gráfica, sem PowerShell manual.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <label className="flex items-center justify-between gap-2">
              <span>Ativar atualização automática diária</span>
              <input type="checkbox" checked={autoUpdateEnabled} onChange={(e) => setAutoUpdateEnabled(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Horário diário das verificações</span>
              <input type="time" className="h-9 rounded border border-input bg-background px-2 font-mono text-xs" value={dailyTime} onChange={(e) => setDailyTime(e.target.value)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Verificar ao iniciar o aplicativo</span>
              <input type="checkbox" checked={checkOnStartup} onChange={(e) => setCheckOnStartup(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Executar serviço com o Windows (HKCU Run)</span>
              <input type="checkbox" checked={runWithWindows} onChange={(e) => setRunWithWindows(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Ativar notificações fiscais</span>
              <input type="checkbox" checked={notificationsEnabled} onChange={(e) => setNotificationsEnabled(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Tempo máximo de conexão (ms)</span>
              <input type="number" className="h-9 w-28 rounded border border-input bg-background px-2 font-mono text-xs" value={timeoutMs} onChange={(e) => setTimeoutMs(e.target.value)} />
            </label>
            <p className="text-xs text-muted-foreground">
              Diretório da base auxiliar: <code>{sum?.updateConfig.dataDir || "%LOCALAPPDATA%\\WDTECH\\Fiscal"}</code>
            </p>
            <Button size="sm" onClick={() => void handleSaveSchedule()} disabled={savingSchedule}>
              <Save className="size-3.5" /> {savingSchedule ? "Salvando..." : "Salvar agendamento"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="size-4 text-primary" />
                Central de Notificações Fiscais ({notifsQuery.data?.unreadCount ?? 0} não lidas)
              </CardTitle>
              <Button size="sm" variant="outline" onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="size-3.5" /> Marcar lidas
              </Button>
            </div>
            <CardDescription>Notificações deduplicadas de atualizações, falhas e impactos.</CardDescription>
          </CardHeader>
          <CardContent>
            {notifsQuery.data?.items.length ? (
              <div className="max-h-64 space-y-2 overflow-auto">
                {notifsQuery.data.items.slice(0, 15).map((n) => (
                  <div key={n.id} className={`rounded-md border p-2.5 text-xs ${n.read ? "opacity-65" : "border-primary/40 bg-primary/5"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{n.title}</span>
                      <Badge variant={n.priority === "alta" ? "destructive" : "secondary"}>{n.tributo}</Badge>
                    </div>
                    <p className="mt-1 text-muted-foreground">{n.message}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{new Date(n.createdAt).toLocaleString("pt-BR")}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Nenhuma notificação registrada até o momento.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
