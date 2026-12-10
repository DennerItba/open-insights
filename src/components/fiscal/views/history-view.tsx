import { useQuery } from "@tanstack/react-query";
import { History, RefreshCw, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function HistoryView() {
  const logsQuery = useQuery({ queryKey: ["local", "logs", 100], queryFn: () => localApi.getLogs(100) });
  const backupsQuery = useQuery({ queryKey: ["local", "backups"], queryFn: localApi.getBackups });

  return (
    <div className="space-y-6">
      <Alert>
        <History className="size-4" />
        <AlertTitle>Backups Obrigatórios SHA-256, Reversão Controlada e Trilha Técnica</AlertTitle>
        <AlertDescription>
          Cada execução de gravação gera backup íntegro SHA-256 antes de tocar o banco. A reversão verifica conflitos com alterações posteriores feitas no ERP antes de restaurar.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" />
            Backups Obrigatórios e Execuções Auditáveis ({backupsQuery.data?.backups.length ?? 0})
          </CardTitle>
          <CardDescription>Armazenados em <code>%LOCALAPPDATA%\WDTECH\Fiscal\backups\</code> com integridade SHA-256 verificada.</CardDescription>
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
                          {b.integrityValid ? "SHA-256 OK" : "Corrompido"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">{new Date(b.createdAt).toLocaleString("pt-BR")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Nenhuma execução de gravação registrada nesta empresa (ERP_WRITE_ENABLED=false).</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Logs Técnicos e de Auditoria Local</CardTitle>
              <CardDescription>Armazenados em <code>%LOCALAPPDATA%\WDTECH\Fiscal\logs\audit.jsonl</code> (sem senhas ou credenciais).</CardDescription>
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
