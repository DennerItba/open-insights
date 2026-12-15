import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calculator, Database, Layers, Package, RefreshCw, Settings, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import type { ModuleId } from "@/components/fiscal/modules";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function DashboardView({ onNavigate }: { onNavigate: (id: ModuleId) => void }) {
  const queryClient = useQueryClient();
  const [syncingNcm, setSyncingNcm] = useState(false);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const ncmQuery = useQuery({ queryKey: ["local", "ncm-status"], queryFn: localApi.getNcmStatus });
  const rtcQuery = useQuery({ queryKey: ["local", "official-rtc-status"], queryFn: localApi.getOfficialRtcStatus, retry: false });
  const dashboardQuery = useQuery({
    queryKey: ["local", "ansg-dashboard"],
    queryFn: localApi.getDashboard,
    enabled: Boolean(healthQuery.data?.configured),
  });
  const nereusQuery = useQuery({
    queryKey: ["local", "nereus-config-trib"],
    queryFn: () => localApi.getNereusConfigTrib(),
    enabled: Boolean(healthQuery.data?.configured),
    retry: false,
  });

  async function handleQuickSyncNcm() {
    if (syncingNcm) return;
    setSyncingNcm(true);
    try {
      const res = await localApi.syncNcm();
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Tabela NCM atualizada (${res.snapshot.count.toLocaleString("pt-BR")} códigos).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao atualizar tabela NCM.");
    } finally {
      setSyncingNcm(false);
    }
  }

  const ind = dashboardQuery.data?.indicadores;
  const pct = (part: number, total: number) => (total > 0 ? `${((part / total) * 100).toFixed(1)}%` : "0%");
  const rfbRegularOk = Boolean(rtcQuery.data?.regular?.available);
  const rfbSimplesOk = Boolean(rtcQuery.data?.simples?.available);

  return (
    <div className="space-y-6">
      {!healthQuery.data?.configured && (
        <Alert>
          <Settings className="size-4" />
          <AlertTitle>Conexão com o banco ANSG não configurada</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span>Configure a conexão PostgreSQL e escolha a empresa para iniciar.</span>
            <Button size="sm" onClick={() => onNavigate("configuracoes")}>
              Abrir Configurações
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {dashboardQuery.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Erro ao ler o banco ANSG</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span>{dashboardQuery.error instanceof Error ? dashboardQuery.error.message : "Verifique a conexão em Configurações."}</span>
            <Button size="sm" variant="outline" onClick={() => onNavigate("configuracoes")}>
              Configurações
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {ind && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Produtos Ativos</span>
                <Package className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{ind.totalAtivos.toLocaleString("pt-BR")}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Com EAN: {ind.comEan.toLocaleString("pt-BR")} ({pct(ind.comEan, ind.totalAtivos)})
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
                <span>IBS/CBS no Nereus</span>
                <Layers className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">
                {nereusQuery.data ? `${nereusQuery.data.total} regras` : pct(ind.comIbsCbs, ind.totalAtivos)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {nereusQuery.data
                ? `${nereusQuery.data.resumo.cobertosConfigTrib.toLocaleString("pt-BR")} produtos cobertos · ${nereusQuery.data.resumo.gradesComIbsCbs.toLocaleString("pt-BR")} grades`
                : `Grades ativas: ${ind.totalGrades}`}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between">
                <span>Calculadoras RFB</span>
                <Calculator className="size-4 text-primary" />
              </CardDescription>
              <CardTitle className="text-2xl">
                {rfbRegularOk && rfbSimplesOk ? "Conectadas" : rfbRegularOk || rfbSimplesOk ? "Parcial" : "Offline"}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5 text-xs">
              <Badge variant={rfbRegularOk ? "default" : "secondary"} className="text-[11px]">
                Regular {rfbRegularOk ? "OK" : "Off"}
              </Badge>
              <Badge variant={rfbSimplesOk ? "default" : "secondary"} className="text-[11px]">
                Simples {rfbSimplesOk ? "OK" : "Off"}
              </Badge>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Ações diretas */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Button variant="outline" className="h-auto justify-start gap-3 p-4 text-left" onClick={() => onNavigate("produtos")}>
          <Package className="size-5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-semibold">Consultar Produtos</p>
            <p className="text-xs text-muted-foreground">EAN, NCM, edição e auditoria</p>
          </div>
        </Button>

        <Button variant="outline" className="h-auto justify-start gap-3 p-4 text-left" onClick={() => onNavigate("atualizacao-massa")}>
          <Layers className="size-5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-semibold">Atualizar Nereus</p>
            <p className="text-xs text-muted-foreground">Regras IBS/CBS no banco ANSG</p>
          </div>
        </Button>

        <Button variant="outline" className="h-auto justify-start gap-3 p-4 text-left" onClick={() => onNavigate("simulacao-tributaria")}>
          <Calculator className="size-5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-semibold">Simulador e Tabelas</p>
            <p className="text-xs text-muted-foreground">IBS/CBS, NCM, CEST e LCs</p>
          </div>
        </Button>

        <Button variant="outline" className="h-auto justify-start gap-3 p-4 text-left" onClick={() => onNavigate("configuracoes")}>
          <Settings className="size-5 shrink-0 text-primary" />
          <div>
            <p className="text-sm font-semibold">Configurações</p>
            <p className="text-xs text-muted-foreground">Banco ANSG, empresa e acesso</p>
          </div>
        </Button>
      </div>

      {/* Status resumido da Tabela NCM */}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
          <div className="flex items-center gap-3">
            <Database className="size-5 text-primary" />
            <div>
              <p className="text-sm font-semibold">
                Tabela NCM Oficial{" "}
                <Badge variant={ncmQuery.data?.available ? "default" : "outline"} className="ml-1.5 text-[11px]">
                  {ncmQuery.data?.available ? `${ncmQuery.data.count?.toLocaleString("pt-BR")} códigos` : "Não carregada"}
                </Badge>
              </p>
              <p className="text-xs text-muted-foreground">
                {ncmQuery.data?.available
                  ? `${ncmQuery.data.published} · ${ncmQuery.data.act}`
                  : "Clique em atualizar para baixar a tabela oficial do Siscomex."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void handleQuickSyncNcm()} disabled={syncingNcm}>
              <RefreshCw className={`size-4 ${syncingNcm ? "animate-spin" : ""}`} />
              {syncingNcm ? "Atualizando..." : "Atualizar NCM"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => onNavigate("classificacao-ncm")}>
              Abrir Tabela
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
