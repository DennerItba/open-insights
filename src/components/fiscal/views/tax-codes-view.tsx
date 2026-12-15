import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, CloudDownload, Database, ExternalLink, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { inspectFiscalCodes, RTC_OFFICIAL_URL } from "@/services/fiscal-reference";
import { localApi } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const rtcLabels: Record<string, string> = {
  ausente: "Não informado",
  incompleto_ou_invalido: "Informe CST de 3 dígitos e cClassTrib de 6 dígitos",
  prefixo_compativel: "Prefixo compatível (enquadramento tributário exige regra revisada)",
  prefixo_incompativel: "CST e prefixo do cClassTrib incompatíveis",
};

export function TaxCodesView({
  kind,
  onOpenSettings,
}: {
  kind: "cest" | "cst-csosn" | "ibs-cbs" | "cclasstrib";
  onOpenSettings: () => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [cstFilter, setCstFilter] = useState("");
  const [rtcTab, setRtcTab] = useState<"oficial-ct" | "oficial-cst" | "ansg">("oficial-ct");
  const [syncingOfficial, setSyncingOfficial] = useState(false);
  const [togglingAuto, setTogglingAuto] = useState(false);
  const [cstCheck, setCstCheck] = useState("");
  const [classCheck, setClassCheck] = useState("");
  const [cestCheck, setCestCheck] = useState("");

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const configured = Boolean(healthQuery.data?.configured);

  const cestQuery = useQuery({
    queryKey: ["local", "ansg-cest", query],
    queryFn: () => localApi.searchCest(query),
    enabled: configured && kind === "cest",
  });

  const isIbsCbsView = kind === "ibs-cbs" || kind === "cclasstrib";

  const officialRtcQuery = useQuery({
    queryKey: ["local", "rtc-catalog", query, cstFilter],
    queryFn: () => localApi.getRtcCatalog({ q: query, cst: cstFilter }),
    enabled: isIbsCbsView,
  });

  const ibsCbsQuery = useQuery({
    queryKey: ["local", "ansg-ibscbs", query],
    queryFn: () => localApi.searchIbsCbs(query),
    enabled: configured && isIbsCbsView,
  });

  const rtcResult = inspectFiscalCodes("", cstCheck, classCheck);

  async function handleSyncOfficial() {
    if (syncingOfficial) return;
    setSyncingOfficial(true);
    try {
      const res = await localApi.syncRtcOfficial();
      await queryClient.invalidateQueries({ queryKey: ["local", "rtc-catalog"] });
      await queryClient.invalidateQueries({ queryKey: ["local", "central-summary"] });
      await queryClient.invalidateQueries({ queryKey: ["local", "reforma-overview"] });
      const origemLabel = res.origin === "rfb_online" ? "Receita Federal Online" : "Base RFB Local (offline)";
      const diffMsg = res.diff.initialSync
        ? `${res.diff.addedCsts} CSTs e ${res.diff.addedClassTribs} cClassTribs carregados.`
        : res.diff.changed
          ? `+${res.diff.addedClassTribs} novos, ${res.diff.updatedClassTribs} atualizados, -${res.diff.removedClassTribs} removidos.`
          : "Nenhuma alteração desde a última versão.";
      toast.success(`Tabelas IBS/CBS sincronizadas (${res.version})`, {
        description: `${origemLabel} · ${diffMsg}`,
      });
    } catch (err) {
      toast.error("Falha ao atualizar tabelas IBS/CBS da Receita Federal", {
        description: err instanceof Error ? err.message : "Tente novamente.",
      });
    } finally {
      setSyncingOfficial(false);
    }
  }

  async function handleToggleAutoSync() {
    if (togglingAuto) return;
    setTogglingAuto(true);
    try {
      const currentEnabled = Boolean(officialRtcQuery.data?.autoSync?.enabled);
      const summary = await localApi.getCentralSummary();
      const currentSources = Array.isArray(summary.updateConfig.enabledSources)
        ? summary.updateConfig.enabledSources
        : ["ncm", "ibs_cbs", "municipios_ibge", "fontes_oficiais"];
      const nextSources = currentEnabled
        ? currentSources.filter((s) => s !== "ibs_cbs")
        : Array.from(new Set([...currentSources, "ibs_cbs"]));
      await localApi.saveUpdateConfig({
        autoUpdateEnabled: currentEnabled ? summary.updateConfig.autoUpdateEnabled : true,
        enabledSources: nextSources,
      });
      await queryClient.invalidateQueries({ queryKey: ["local", "rtc-catalog"] });
      await queryClient.invalidateQueries({ queryKey: ["local", "central-summary"] });
      toast.success(
        currentEnabled
          ? "Atualização automática diária de IBS/CBS pausada."
          : "Atualização automática diária de IBS/CBS ativada (direto da Receita Federal).",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar o agendamento.");
    } finally {
      setTogglingAuto(false);
    }
  }

  if (kind === "cest") {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Validação Estrutural e Consulta CEST</CardTitle>
              <Badge variant="secondary">Leitura ANSG</Badge>
            </div>
            <CardDescription>
              Validação de formato (7 dígitos) e consulta somente leitura à tabela <code>public.tb_cest</code> do ANSG.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                className={`${inputClass} max-w-xs font-mono`}
                value={cestCheck}
                onChange={(e) => setCestCheck(e.target.value)}
                placeholder="Validar código CEST (7 dígitos)"
                maxLength={9}
              />
              {cestCheck.trim() && (
                <Badge variant={/^[0-9]{7}$/.test(cestCheck.replace(/\D/g, "")) ? "default" : "destructive"}>
                  {/^[0-9]{7}$/.test(cestCheck.replace(/\D/g, ""))
                    ? "Formato válido (7 dígitos — aplicabilidade depende do NCM/UF)"
                    : "Formato inválido (esperado 7 dígitos)"}
                </Badge>
              )}
            </div>

            {!configured ? (
              <Alert>
                <AlertTitle>ANSG não conectado</AlertTitle>
                <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                  <span>Configure a conexão com o ANSG para consultar a tabela <code>tb_cest</code> cadastrada no ERP.</span>
                  <Button size="sm" onClick={onOpenSettings}>Configurações</Button>
                </AlertDescription>
              </Alert>
            ) : (
              <div className="space-y-3">
                <div className="relative max-w-md">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    className={`${inputClass} pl-9`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filtrar CEST por código ou descrição no ANSG..."
                  />
                </div>
                <div className="max-h-96 overflow-auto rounded-md border">
                  <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Código CEST</th>
                        <th className="px-3 py-2">Descrição (ANSG)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {cestQuery.data?.items.length ? (
                        cestQuery.data.items.map((row) => (
                          <tr key={row.id}>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold">{row.codigo}</td>
                            <td className="px-3 py-2 text-xs">{row.descricao}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={2} className="px-3 py-6 text-center text-muted-foreground">
                            {cestQuery.isFetching ? "Consultando tb_cest..." : "Nenhum registro CEST localizado."}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (kind === "cst-csosn") {
    return (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">CST e CSOSN — Conferência Estrutural</CardTitle>
            <Badge variant="secondary">Conferência Estrutural</Badge>
          </div>
          <CardDescription>
            Conferência imediata de prefixo entre CST IBS/CBS (3 dígitos) e cClassTrib (6 dígitos).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">
              <span>CST IBS/CBS (3 dígitos)</span>
              <input className={`${inputClass} font-mono`} value={cstCheck} onChange={(e) => setCstCheck(e.target.value)} maxLength={3} placeholder="Ex: 000 ou 200" />
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>cClassTrib (6 dígitos)</span>
              <input className={`${inputClass} font-mono`} value={classCheck} onChange={(e) => setClassCheck(e.target.value)} maxLength={6} placeholder="Ex: 200003" />
            </label>
          </div>
          <p className="text-sm">
            Validação estrutural: <strong>{rtcLabels[rtcResult.rtc]}</strong>
          </p>
          <a href={RTC_OFFICIAL_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline">
            Consultar tabelas oficiais no Portal NF-e <ExternalLink className="size-3.5" />
          </a>
        </CardContent>
      </Card>
    );
  }

  const snap = officialRtcQuery.data?.snapshot;
  const autoSync = officialRtcQuery.data?.autoSync;
  const officialCsts = officialRtcQuery.data?.csts ?? [];
  const officialClassTribs = officialRtcQuery.data?.classtribs ?? [];
  const ansgClassTribs = ibsCbsQuery.data?.classtribs ?? [];
  const ansgCtSet = new Set(ansgClassTribs.map((c) => c.classtrib));
  const missingInAnsgCount =
    configured && ibsCbsQuery.data?.available
      ? officialClassTribs.filter((ct) => !ansgCtSet.has(ct.cClassTrib)).length
      : 0;

  return (
    <div className="space-y-5">
      {/* Cartão de Sincronização Automática Direto da Receita Federal */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" />
                Tabelas Oficiais IBS/CBS e cClassTrib — Receita Federal (LC 214/2025)
              </CardTitle>
              <CardDescription>
                Atualização automática direto da API oficial de Dados Abertos da Receita Federal
                (<code>piloto-cbs.tributos.gov.br</code>), com versionamento SHA-256 e contingência offline automática.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={autoSync?.enabled ? "secondary" : "outline"}
                size="sm"
                disabled={togglingAuto}
                onClick={() => void handleToggleAutoSync()}
                title="Ativa ou pausa a atualização automática diária direto da Receita Federal"
              >
                <Clock className="size-3.5" />
                {autoSync?.enabled ? `Automática ativa (${autoSync.dailyTime})` : "Ativar automática"}
              </Button>
              <Button type="button" size="sm" disabled={syncingOfficial} onClick={() => void handleSyncOfficial()}>
                {syncingOfficial ? <RefreshCw className="size-4 animate-spin" /> : <CloudDownload className="size-4" />}
                {syncingOfficial ? "Atualizando da RFB..." : "Atualizar agora da Receita Federal"}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Status da versão sincronizada */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">Versão oficial RFB</p>
              <p className="mt-0.5 text-sm font-bold">{snap?.version || "Ainda não sincronizada"}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {snap?.sourceOrigin === "rfb_online"
                  ? "Fonte: Receita Federal Online"
                  : snap?.sourceOrigin === "rfb_local_fallback"
                    ? "Fonte: Base RFB Embarcada (Offline)"
                    : snap?.source || "Clique em Atualizar agora"}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">CSTs IBS/CBS</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums">{(snap?.cstCount ?? 0).toLocaleString("pt-BR")}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Situações tributárias oficiais</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">cClassTrib</p>
              <p className="mt-0.5 text-xl font-bold tabular-nums">
                {(snap?.cClassTribCount ?? 0).toLocaleString("pt-BR")}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Classificações LC 214/2025</p>
            </div>
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="text-[11px] text-muted-foreground">Última verificação</p>
              <p className="mt-0.5 text-sm font-semibold">
                {snap?.checkedAt ? new Date(snap.checkedAt).toLocaleString("pt-BR") : "—"}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {autoSync?.enabled && autoSync.nextRunAt
                  ? `Próxima automática: ${new Date(autoSync.nextRunAt).toLocaleString("pt-BR")}`
                  : "Sincronização automática pausada"}
              </p>
            </div>
          </div>

          {snap?.versionDescription && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <strong>Nota da versão RFB:</strong> {snap.versionDescription}
              </span>
            </div>
          )}

          {/* Conferência rápida de prefixo CST x cClassTrib */}
          <div className="grid gap-3 rounded-md border bg-muted/25 p-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <span>Conferir CST IBS/CBS (3 dígitos)</span>
              <input
                className={`${inputClass} h-9 font-mono text-xs`}
                value={cstCheck}
                onChange={(e) => setCstCheck(e.target.value)}
                maxLength={3}
                placeholder="Ex: 200"
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Conferir cClassTrib (6 dígitos)</span>
              <input
                className={`${inputClass} h-9 font-mono text-xs`}
                value={classCheck}
                onChange={(e) => setClassCheck(e.target.value)}
                maxLength={6}
                placeholder="Ex: 200003"
              />
            </label>
            {(cstCheck || classCheck) && (
              <p className="text-xs sm:col-span-2">
                Resultado: <strong>{rtcLabels[rtcResult.rtc]}</strong>
              </p>
            )}
          </div>

          {/* Sub-abas: Oficial RFB vs ANSG */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant={rtcTab === "oficial-ct" ? "default" : "outline"}
                onClick={() => setRtcTab("oficial-ct")}
              >
                cClassTrib Oficial RFB ({officialRtcQuery.data?.totalClassTribs ?? 0})
              </Button>
              <Button
                size="sm"
                variant={rtcTab === "oficial-cst" ? "default" : "outline"}
                onClick={() => setRtcTab("oficial-cst")}
              >
                CST IBS/CBS Oficial RFB ({officialCsts.length})
              </Button>
              <Button
                size="sm"
                variant={rtcTab === "ansg" ? "default" : "outline"}
                onClick={() => setRtcTab("ansg")}
              >
                <Database className="size-3.5" />
                Tabela no ANSG ({ansgClassTribs.length})
                {missingInAnsgCount > 0 && (
                  <Badge variant="secondary" className="ml-1 text-[10px]">
                    {missingInAnsgCount} novos na RFB
                  </Badge>
                )}
              </Button>
            </div>
            <a
              href={RTC_OFFICIAL_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              Portal Nacional NF-e <ExternalLink className="size-3" />
            </a>
          </div>

          {/* Barra de busca e filtro por CST */}
          {rtcTab !== "oficial-cst" && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  className={`${inputClass} h-9 pl-9 text-xs`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filtrar por código CST, cClassTrib, descrição ou artigo LC 214/2025..."
                />
              </div>
              {rtcTab === "oficial-ct" && officialCsts.length > 0 && (
                <select
                  aria-label="Filtrar por CST"
                  value={cstFilter}
                  onChange={(e) => setCstFilter(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="">Todos os CSTs ({officialCsts.length})</option>
                  {officialCsts.map((c) => (
                    <option key={c.cst} value={c.cst}>
                      CST {c.cst} — {c.descricao}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Conteúdo das sub-abas */}
          {rtcTab === "oficial-ct" && (
            !officialRtcQuery.data?.available ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                <p>Nenhuma tabela oficial IBS/CBS baixada ainda.</p>
                <Button size="sm" className="mt-3" disabled={syncingOfficial} onClick={() => void handleSyncOfficial()}>
                  <CloudDownload className="size-4" /> Baixar agora da Receita Federal
                </Button>
              </div>
            ) : (
              <div className="max-h-[440px] overflow-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b bg-muted/95 uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">CST</th>
                      <th className="px-3 py-2">cClassTrib</th>
                      <th className="px-3 py-2">Tratamento / Descrição Oficial RFB</th>
                      <th className="px-3 py-2">Red. IBS / CBS</th>
                      <th className="px-3 py-2">DF-e</th>
                      <th className="px-3 py-2">Fundamento</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {officialClassTribs.map((ct) => (
                      <tr key={ct.cClassTrib} className="hover:bg-muted/25">
                        <td className="px-3 py-2 font-mono">{ct.cst}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{ct.cClassTrib}</td>
                        <td className="max-w-md px-3 py-2">
                          <p className="font-medium text-foreground">{ct.nome}</p>
                          {ct.descricao && ct.descricao !== ct.nome && (
                            <p className="text-muted-foreground">{ct.descricao}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-mono">
                          {ct.reducaoIbs || ct.reducaoCbs ? `${ct.reducaoIbs ?? 0}% / ${ct.reducaoCbs ?? 0}%` : "0%"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <div className="flex gap-1">
                            {ct.indNfe && <Badge variant="outline" className="text-[10px]">NF-e</Badge>}
                            {ct.indNfce && <Badge variant="outline" className="text-[10px]">NFC-e</Badge>}
                          </div>
                        </td>
                        <td className="max-w-[200px] truncate px-3 py-2 text-muted-foreground" title={ct.fundamentoTexto || ct.lc214}>
                          {ct.lc214 || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {rtcTab === "oficial-cst" && (
            <div className="max-h-[440px] overflow-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b bg-muted/95 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">CST</th>
                    <th className="px-3 py-2">Descrição Oficial (Receita Federal)</th>
                    <th className="px-3 py-2">Características</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {officialCsts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">
                        Clique em "Atualizar agora da Receita Federal" para baixar os 18 CSTs oficiais.
                      </td>
                    </tr>
                  ) : (
                    officialCsts.map((c) => (
                      <tr key={c.cst} className="hover:bg-muted/25">
                        <td className="px-3 py-2 font-mono font-bold">{c.cst}</td>
                        <td className="px-3 py-2 font-medium">{c.descricao}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {c.indGIbsCbs && <Badge variant="default">Tributado</Badge>}
                            {c.indGRed && <Badge variant="secondary">Redução</Badge>}
                            {c.indGDif && <Badge variant="outline">Diferimento</Badge>}
                            {c.indGIbsCbsMono && <Badge variant="outline">Monofásico</Badge>}
                            {c.indGCredPres && <Badge variant="outline">Créd. Presumido</Badge>}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {rtcTab === "ansg" && (
            !configured ? (
              <Alert>
                <AlertTitle>ANSG não conectado</AlertTitle>
                <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                  <span>Configure a conexão ANSG para comparar as tabelas do ERP com a Receita Federal.</span>
                  <Button size="sm" onClick={onOpenSettings}>Configurações</Button>
                </AlertDescription>
              </Alert>
            ) : ibsCbsQuery.data && !ibsCbsQuery.data.available ? (
              <Alert>
                <AlertTitle>Tabelas IBS/CBS não encontradas no ANSG</AlertTitle>
                <AlertDescription>
                  As tabelas <code>tb_cst_ibs_cbs</code> e/ou <code>tb_classtrib</code> não estão presentes nesta instância do ANSG.
                </AlertDescription>
              </Alert>
            ) : (
              <div className="max-h-[440px] overflow-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b bg-muted/95 uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">CST</th>
                      <th className="px-3 py-2">cClassTrib</th>
                      <th className="px-3 py-2">Nome / Descrição (ANSG)</th>
                      <th className="px-3 py-2">LC 214/25</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {ansgClassTribs.map((ct) => (
                      <tr key={ct.id} className="hover:bg-muted/25">
                        <td className="px-3 py-2 font-mono">{ct.cst}</td>
                        <td className="px-3 py-2 font-mono font-semibold">{ct.classtrib}</td>
                        <td className="px-3 py-2">
                          <p className="font-medium">{ct.nome}</p>
                          <p className="text-muted-foreground">{ct.descricao}</p>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{ct.lc214 || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  );
}
