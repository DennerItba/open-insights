import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Lock, Play, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function MassUpdateView() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("todos");
  const [busyId, setBusyId] = useState<string | null>(null);

  const proposalsQuery = useQuery({
    queryKey: ["local", "proposals", statusFilter],
    queryFn: () => localApi.getProposals(statusFilter),
  });

  async function handleAction(id: string, action: "approve" | "reject" | "simulate" | "apply") {
    setBusyId(id);
    try {
      if (action === "approve") {
        await localApi.approveProposal(id);
        toast.success("Proposta aprovada e pronta para aplicação controlada.");
      } else if (action === "reject") {
        await localApi.rejectProposal(id, "Rejeitada na fila de aprovação.");
        toast.info("Proposta rejeitada.");
      } else if (action === "simulate") {
        const sim = await localApi.simulateProposal(id);
        toast.success(sim.message);
      } else {
        const res = await localApi.applyProposal(id);
        toast.success(res.message || "Atualização aplicada e confirmada no PostgreSQL.");
      }
      await queryClient.invalidateQueries({ queryKey: ["local"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro na operação.");
    } finally {
      setBusyId(null);
    }
  }

  const data = proposalsQuery.data;
  const canApplyNow = Boolean(data?.canCurrentUserExecute);
  const blockReasons = data?.blockReasons ?? [];

  return (
    <div className="space-y-6">
      <Alert variant={canApplyNow ? "default" : "destructive"}>
        {canApplyNow ? <ShieldCheck className="size-4" /> : <Lock className="size-4" />}
        <AlertTitle>
          Fila de Aprovação e Atualização em Massa · {canApplyNow ? "Atualização fiscal autorizada" : "Gravação bloqueada (modo somente leitura)"}
        </AlertTitle>
        <AlertDescription>
          {canApplyNow
            ? "Identidade do banco, cluster e backup confirmados. Propostas aprovadas aguardam aplicação explícita e não alteram o ANSG até serem executadas."
            : blockReasons.length > 0
              ? blockReasons.join(" ")
              : "A gravação em massa permanece bloqueada até validação da base autorizada e backup em 19. Configurações."}
        </AlertDescription>
      </Alert>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "Total de propostas", value: data?.total ?? 0 },
          { label: "Aguardando aprovação", value: data?.counts?.["aguardando_aprovacao"] ?? 0 },
          { label: "Aprovadas (não gravadas)", value: data?.counts?.["aprovada"] ?? 0 },
          { label: "Aplicadas no ANSG", value: data?.counts?.["aplicada"] ?? 0 },
          { label: "Bloqueadas / Falha", value: (data?.counts?.["bloqueada"] ?? 0) + (data?.counts?.["falha"] ?? 0) },
        ].map((kpi) => (
          <Card key={kpi.label}>
            <CardHeader className="pb-1">
              <CardDescription>{kpi.label}</CardDescription>
              <CardTitle className="text-2xl tabular-nums">{kpi.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="size-4 text-primary" />
                Fila de Aprovação Fiscal
              </CardTitle>
              <CardDescription>Aprovação vinculada à versão exata da proposta, regra e valores anteriores no ANSG.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {["todos", "aguardando_aprovacao", "aprovada", "programada_vigencia_futura", "rejeitada", "bloqueada", "aplicada", "revertida"].map((st) => (
                <Button key={st} size="sm" variant={statusFilter === st ? "default" : "outline"} onClick={() => setStatusFilter(st)}>
                  {st}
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
                {data?.items.length ? (
                  data.items.map((p) => (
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
                          {p.status === "aprovada" ? "Aprovada (aguardando aplicação)" : p.status === "aplicada" ? "Aplicada no ANSG" : p.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          {p.status === "aguardando_aprovacao" && (
                            <>
                              <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => void handleAction(p.id, "approve")}>
                                <CheckCircle2 className="size-3.5" /> Aprovar
                              </Button>
                              <Button size="sm" variant="ghost" disabled={busyId === p.id} onClick={() => void handleAction(p.id, "reject")}>
                                <XCircle className="size-3.5" /> Rejeitar
                              </Button>
                            </>
                          )}
                          {p.status === "aprovada" && (
                            <>
                              <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => void handleAction(p.id, "simulate")}>
                                <Play className="size-3.5" /> Simular
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={!canApplyNow || busyId === p.id}
                                title={!canApplyNow ? blockReasons.join(" ") || "Gravação bloqueada" : "Aplicar alteração aprovada no ANSG"}
                                onClick={() => void handleAction(p.id, "apply")}
                              >
                                Aplicar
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
                      Nenhuma proposta na fila para o filtro selecionado. Crie propostas em <strong>15. Atualização Individual</strong>.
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
