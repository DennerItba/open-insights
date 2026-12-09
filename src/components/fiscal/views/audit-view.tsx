import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck, Download, Play } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type AuditBatchResult } from "@/services/local-api";

export function AuditView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState("todos");
  const [pageSize, setPageSize] = useState(50);
  const [report, setReport] = useState<AuditBatchResult | null>(null);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });

  async function handleRunAudit() {
    if (running) return;
    setRunning(true);
    try {
      const res = await localApi.runAuditBatch({ filter, page: 1, pageSize });
      setReport(res);
      toast.success(`Triagem cadastral concluída para ${res.total} produto(s).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao executar auditoria local.");
    } finally {
      setRunning(false);
    }
  }

  function handleExportJson() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `auditoria-fiscal-local-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const ncmOk = report ? report.rows.filter((r) => r.ncm.status === "consta_na_referencia").length : 0;
  const ncmProblema = report ? report.rows.filter((r) => r.ncm.status !== "consta_na_referencia").length : 0;
  const gtinInvalido = report
    ? report.rows.filter((r) => r.gtin.status === "digito_invalido" || r.gtin.status === "formato_invalido").length
    : 0;

  return (
    <div className="space-y-6">
      {!healthQuery.data?.configured ? (
        <Alert>
          <AlertTriangle className="size-4" />
          <AlertTitle>Conexão ANSG necessária</AlertTitle>
          <AlertDescription className="mt-2 flex items-center justify-between gap-3">
            <span>Configure a conexão ANSG e sincronize a tabela NCM oficial para executar a auditoria cadastral.</span>
            <Button size="sm" onClick={onOpenSettings}>Ir para Configurações</Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck className="size-4 text-primary" />
              Auditoria Cadastral em Lote (Local — Somente Leitura)
            </CardTitle>
            <CardDescription>
              Executa o motor local de triagem comparando produtos reais do ANSG com a última tabela NCM oficial do Classif. Nenhum produto é enviado à internet e nenhuma escrita é feita no ERP.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-xs font-medium">
                <span>Recorte</span>
                <select
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="todos">Todos os produtos ativos</option>
                  <option value="sem_ncm">Somente sem NCM</option>
                  <option value="sem_ean">Somente sem EAN</option>
                  <option value="sem_cest">Somente sem CEST</option>
                  <option value="sem_ibscbs">Somente sem IBS/CBS</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Tamanho do lote</span>
                <select
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                >
                  <option value={25}>25 produtos</option>
                  <option value={50}>50 produtos</option>
                  <option value={100}>100 produtos</option>
                </select>
              </label>
              <Button type="button" onClick={() => void handleRunAudit()} disabled={running}>
                <Play className="size-4" />
                {running ? "Auditando lote..." : "Executar auditoria local"}
              </Button>
              {report && (
                <Button type="button" variant="outline" onClick={handleExportJson}>
                  <Download className="size-4" />
                  Exportar relatório JSON
                </Button>
              )}
            </div>

            {report && (
              <div className="space-y-4 pt-2">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Auditados no lote</p>
                    <p className="text-2xl font-semibold tabular-nums">{report.total}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">NCM consta no Classif</p>
                    <p className="text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{ncmOk}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">NCM ausente ou fora</p>
                    <p className="text-2xl font-semibold tabular-nums text-destructive">{ncmProblema}</p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">GTIN inválido</p>
                    <p className="text-2xl font-semibold tabular-nums">{gtinInvalido}</p>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  Referência: {report.reference.published} ({report.reference.act}) · {report.notice}
                </p>

                <div className="max-h-96 overflow-auto rounded-md border">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Cód.</th>
                        <th className="px-3 py-2">Produto</th>
                        <th className="px-3 py-2">NCM</th>
                        <th className="px-3 py-2">Status NCM</th>
                        <th className="px-3 py-2">GTIN</th>
                        <th className="px-3 py-2">Decisão</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {report.rows.map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2 font-mono text-xs">{row.id}</td>
                          <td className="max-w-xs truncate px-3 py-2 text-xs font-medium">{row.description}</td>
                          <td className="px-3 py-2 font-mono text-xs">{row.cadastro.ncm || "—"}</td>
                          <td className="px-3 py-2">
                            <Badge variant={row.ncm.status === "consta_na_referencia" ? "default" : "destructive"}>
                              {row.ncm.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{row.gtin.status}</td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{row.decisao}</td>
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
    </div>
  );
}
