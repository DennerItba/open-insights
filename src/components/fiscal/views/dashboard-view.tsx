import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Barcode, CheckCircle2, Database, Layers, Package, RefreshCw, Settings, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ModuleId } from "@/components/fiscal/modules";
import { localApi } from "@/services/local-api";

export function DashboardView({ onNavigate }: { onNavigate: (id: ModuleId) => void }) {
  const queryClient = useQueryClient();
  const [syncingNcm, setSyncingNcm] = useState(false);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const ncmQuery = useQuery({ queryKey: ["local", "ncm-status"], queryFn: localApi.getNcmStatus });
  const logsQuery = useQuery({ queryKey: ["local", "logs", 8], queryFn: () => localApi.getLogs(8) });
  const dashboardQuery = useQuery({
    queryKey: ["local", "ansg-dashboard"],
    queryFn: localApi.getDashboard,
    enabled: Boolean(healthQuery.data?.configured),
  });

  async function handleQuickSyncNcm() {
    if (syncingNcm) return;
    setSyncingNcm(true);
    try {
      const res = await localApi.syncNcm();
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Tabela NCM oficial atualizada (${res.snapshot.count.toLocaleString("pt-BR")} códigos).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar tabela NCM oficial.");
    } finally {
      setSyncingNcm(false);
    }
  }

  const ind = dashboardQuery.data?.indicadores;
  const pct = (part: number, total: number) => (total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "0%");

  return (
    <div className="space-y-6">
      {!healthQuery.data?.configured && (
        <Alert>
          <Settings className="size-4" />
          <AlertTitle>Conexão com o banco ANSG ainda não configurada</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span>
              Configure o servidor PostgreSQL, usuário, senha (DPAPI) e empresa para carregar os indicadores reais de produtos.
            </span>
            <Button size="sm" onClick={() => onNavigate("configuracoes")}>
              Configurar conexão ANSG
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {dashboardQuery.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Não foi possível ler indicadores do ANSG</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span>{dashboardQuery.error instanceof Error ? dashboardQuery.error.message : "Verifique a conexão em Configurações."}</span>
            <Button size="sm" variant="outline" onClick={() => onNavigate("configuracoes")}>
              Revisar Configurações
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {ind && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Produtos Ativos no ANSG</span>
                <Package className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{ind.totalAtivos.toLocaleString("pt-BR")}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Empresa {dashboardQuery.data?.empresa.id} — {dashboardQuery.data?.empresa.fantasia || dashboardQuery.data?.empresa.razao}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Cobertura NCM</span>
                <Tag className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{pct(ind.comNcm, ind.totalAtivos)}</CardTitle>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Com NCM: {ind.comNcm.toLocaleString("pt-BR")}</span>
              <span className={ind.semNcm > 0 ? "font-medium text-destructive" : ""}>
                Sem NCM: {ind.semNcm.toLocaleString("pt-BR")}
              </span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Cobertura EAN / GTIN</span>
                <Barcode className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{pct(ind.comEan, ind.totalAtivos)}</CardTitle>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Com EAN: {ind.comEan.toLocaleString("pt-BR")}</span>
              <span>Sem EAN: {ind.semEan.toLocaleString("pt-BR")}</span>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Grades com IBS/CBS (ANSG)</span>
                <Layers className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{pct(ind.comIbsCbs, ind.totalAtivos)}</CardTitle>
            </CardHeader>
            <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Grades ativas: {ind.totalGrades}</span>
              <span>Com CEST: {ind.comCest.toLocaleString("pt-BR")}</span>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4 text-primary" />
                Tabela NCM Oficial (Receita Federal / Classif)
              </CardTitle>
              <Badge variant={ncmQuery.data?.available ? "default" : "outline"}>
                {ncmQuery.data?.available ? "Sincronizada" : "Não carregada"}
              </Badge>
            </div>
            <CardDescription>
              Base auxiliar local versionada com verificação de integridade SHA-256.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {ncmQuery.data?.available ? (
              <div className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-sm">
                <p className="font-semibold tabular-nums">
                  {ncmQuery.data.count?.toLocaleString("pt-BR")} códigos NCM vigentes · {ncmQuery.data.published}
                </p>
                <p className="text-xs text-muted-foreground">Ato legal: {ncmQuery.data.act}</p>
                <p className="text-xs text-muted-foreground">
                  Última consulta: {ncmQuery.data.checkedAt ? new Date(ncmQuery.data.checkedAt).toLocaleString("pt-BR") : "—"}
                </p>
                <p className="break-all font-mono text-[11px] text-muted-foreground">
                  SHA-256: {ncmQuery.data.sha256}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nenhuma versão local carregada. Clique abaixo para baixar diretamente do Portal Único Siscomex / Receita Federal.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void handleQuickSyncNcm()} disabled={syncingNcm}>
                <RefreshCw className={`size-4 ${syncingNcm ? "animate-spin" : ""}`} />
                {syncingNcm ? "Atualizando..." : "Atualizar tabela oficial"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => onNavigate("classificacao-ncm")}>
                Abrir Classificação NCM
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckCircle2 className="size-4 text-primary" />
                Logs Técnicos e Auditoria Recente
              </CardTitle>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("historico-reversao")}>
                Ver tudo
              </Button>
            </div>
            <CardDescription>Registros reais gravados localmente em <code>logs/audit.jsonl</code>.</CardDescription>
          </CardHeader>
          <CardContent>
            {logsQuery.data?.logs.length ? (
              <div className="space-y-2">
                {logsQuery.data.logs.slice(0, 5).map((log) => (
                  <div key={log.id} className="flex items-start justify-between gap-3 rounded-md border p-2.5 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-foreground">{log.message}</p>
                      <p className="text-muted-foreground">
                        {log.category} · {log.action} · {log.actor}
                      </p>
                    </div>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      {new Date(log.timestamp).toLocaleTimeString("pt-BR")}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum evento registrado ainda nesta instalação.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
