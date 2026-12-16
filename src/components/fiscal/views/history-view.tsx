import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Lock, Play, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function HistoryView() {
  const queryClient = useQueryClient();
  const [busyExecId, setBusyExecId] = useState<string | null>(null);
  const logsQuery = useQuery({ queryKey: ["local", "logs", 100], queryFn: () => localApi.getLogs(100) });
  const backupsQuery = useQuery({ queryKey: ["local", "backups"], queryFn: localApi.getBackups });
  const canRevertNow = Boolean(backupsQuery.data?.canCurrentUserExecute);
  const blockReasons = backupsQuery.data?.blockReasons ?? [];

  async function handleRevert(executionId: string, simulate: boolean) {
    if (!simulate) {
      const ok = await wdtechConfirm({
        title: "Confirmar reversão de backup",
        message: "Deseja reverter esta execução para os valores anteriores preservados no backup SHA-256?",
        confirmLabel: "Reverter agora",
        tone: "destructive",
      });
      if (!ok) return;
    }
    setBusyExecId(executionId);
    try {
      const res = simulate ? await localApi.simulateRevert(executionId) : await localApi.applyRevert(executionId);
      toast.success(res.message || (simulate ? "Simulação de reversão concluída sem conflitos." : "Reversão aplicada com sucesso."));
      await queryClient.invalidateQueries({ queryKey: ["local"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível executar a reversão.");
    } finally {
      setBusyExecId(null);
    }
  }

  return (
    <div className="space-y-6">
      <Alert variant={canRevertNow ? "default" : "destructive"}>
        {canRevertNow ? <History className="size-4" /> : <Lock className="size-4" />}
        <AlertTitle>
          Backups de Segurança e Reversão Controlada · {canRevertNow ? "Reversão autorizada nesta base" : "Reversão bloqueada (modo somente leitura)"}
        </AlertTitle>
        <AlertDescription>
          {canRevertNow
            ? "Cada execução de atualização preserva os valores anteriores antes de gravar no banco. A reversão verifica alterações posteriores feitas no ERP antes de restaurar os dados."
            : blockReasons.length > 0
              ? blockReasons.join(" ")
              : "A reversão no ANSG exige gravação autorizada e backup validado em 19. Configurações."}
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" />
            Backups Obrigatórios e Execuções Auditáveis ({backupsQuery.data?.backups.length ?? 0})
          </CardTitle>
          <CardDescription>Registros preservados localmente com integridade verificada para restauração segura.</CardDescription>
        </CardHeader>
        <CardContent>
          {backupsQuery.data?.backups.length ? (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Execução</th>
                    <th className="px-3 py-2">Operação</th>
                    <th className="px-3 py-2">Responsável</th>
                    <th className="px-3 py-2">Registros</th>
                    <th className="px-3 py-2">Integridade</th>
                    <th className="px-3 py-2">Data/Hora</th>
                    <th className="px-3 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {backupsQuery.data.backups.map((b) => (
                    <tr key={b.executionId}>
                      <td className="px-3 py-2 font-mono">{b.executionId.slice(0, 12)}…</td>
                      <td className="px-3 py-2">{b.operationType}</td>
                      <td className="px-3 py-2">{b.actor}</td>
                      <td className="px-3 py-2 font-mono">{b.recordCount}</td>
                      <td className="px-3 py-2">
                        <Badge variant={b.integrityValid ? "default" : "destructive"}>
                          {b.integrityValid ? "Íntegro" : "Corrompido"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">{new Date(b.createdAt).toLocaleString("pt-BR")}</td>
                      <td className="px-3 py-2 text-right">
                        {b.operationType === "atualizacao" && (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!b.integrityValid || busyExecId === b.executionId}
                              onClick={() => void handleRevert(b.executionId, true)}
                            >
                              <Play className="size-3.5" /> Simular
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={!canRevertNow || !b.integrityValid || busyExecId === b.executionId}
                              title={!canRevertNow ? blockReasons.join(" ") || "Reversão bloqueada" : "Reverter valores anteriores"}
                              onClick={() => void handleRevert(b.executionId, false)}
                            >
                              <RotateCcw className="size-3.5" /> Reverter
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma execução de atualização registrada nesta empresa até o momento.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Histórico de Auditoria e Operações</CardTitle>
              <CardDescription>Registro cronológico das consultas, sincronizações, aprovações e atualizações realizadas.</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => void logsQuery.refetch()} disabled={logsQuery.isFetching}>
              <RefreshCw className={`size-4 ${logsQuery.isFetching ? "animate-spin" : ""}`} />
              Atualizar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="max-h-[480px] overflow-auto rounded-md border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Data / Hora</th>
                  <th className="px-3 py-2">Categoria</th>
                  <th className="px-3 py-2">Ação</th>
                  <th className="px-3 py-2">Operador</th>
                  <th className="px-3 py-2">Mensagem</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {logsQuery.data?.logs.length ? (
                  logsQuery.data.logs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                        {new Date(log.timestamp).toLocaleString("pt-BR")}
                      </td>
                      <td className="px-3 py-2 text-xs">{log.category}</td>
                      <td className="px-3 py-2 font-mono text-xs">{log.action}</td>
                      <td className="px-3 py-2 text-xs">{log.actor}</td>
                      <td className="px-3 py-2 text-xs">{log.message}</td>
                      <td className="px-3 py-2">
                        <Badge variant={log.status === "erro" ? "destructive" : "secondary"}>{log.status}</Badge>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                      Nenhum log registrado até o momento.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
