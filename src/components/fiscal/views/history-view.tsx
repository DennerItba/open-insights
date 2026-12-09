import { useQuery } from "@tanstack/react-query";
import { History, RefreshCw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function HistoryView() {
  const logsQuery = useQuery({ queryKey: ["local", "logs", 100], queryFn: () => localApi.getLogs(100) });

  return (
    <div className="space-y-6">
      <Alert>
        <History className="size-4" />
        <AlertTitle>Trilha Técnica Operacional · Reversão de Escrita na Etapa 3</AlertTitle>
        <AlertDescription>
          Todos os eventos locais (testes de conexão, sincronização NCM e auditorias) são registrados abaixo. O módulo de reversão de alterações no ERP será ativado somente após a liberação controlada de escrita no ANSG.
        </AlertDescription>
      </Alert>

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
