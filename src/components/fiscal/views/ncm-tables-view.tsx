import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, ExternalLink, RefreshCw, Search, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NCM_MAX_BYTES, NCM_OFFICIAL_URL, parseNcmCatalog, RTC_OFFICIAL_URL, searchNcm, type NcmCatalog } from "@/services/fiscal-reference";
import { localApi } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function NcmTablesView({ showGovMatrix = false }: { showGovMatrix?: boolean }) {
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState("");
  const [manualCatalog, setManualCatalog] = useState<{ name: string; catalog: NcmCatalog } | null>(null);
  const [manualError, setManualError] = useState("");

  const statusQuery = useQuery({ queryKey: ["local", "ncm-status"], queryFn: localApi.getNcmStatus });
  const searchQuery = useQuery({
    queryKey: ["local", "ncm-search", query],
    queryFn: () => localApi.searchNcm(query, 50),
    enabled: Boolean(!manualCatalog && statusQuery.data?.available && query.trim().length >= 2),
  });

  async function handleSyncOfficial() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await localApi.syncNcm();
      setManualCatalog(null);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Tabela oficial atualizada: ${res.snapshot.count.toLocaleString("pt-BR")} códigos (${res.published}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível atualizar a fonte oficial. A versão anterior foi preservada.");
    } finally {
      setSyncing(false);
    }
  }

  async function handleLoadLatest() {
    setManualCatalog(null);
    const res = await statusQuery.refetch();
    if (res.data?.available) {
      toast.success(`Última versão local carregada (${res.data.count?.toLocaleString("pt-BR")} códigos).`);
    } else {
      toast.error("Nenhuma versão local encontrada. Clique em Atualizar tabela oficial.");
    }
  }

  async function handleManualFile(file: File) {
    setManualError("");
    try {
      if (file.size > NCM_MAX_BYTES) throw new Error("Arquivo superior ao limite de 16 MiB.");
      const parsed = parseNcmCatalog(JSON.parse(await file.text()));
      setManualCatalog({ name: file.name, catalog: parsed });
      toast.success(`Arquivo manual carregado em memória (${parsed.entries.length.toLocaleString("pt-BR")} códigos).`);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : "Falha ao importar JSON NCM.");
    }
  }

  const results = manualCatalog ? searchNcm(manualCatalog.catalog, query, 50) : searchQuery.data?.results ?? [];

  return (
    <div className="space-y-6">
      {showGovMatrix && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Situação das Tabelas Governamentais Oficiais</CardTitle>
            <CardDescription>
              Transparência sobre fontes oficiais integradas e fontes previstas para a próxima etapa. Nenhuma tabela é simulada.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Tabela</th>
                    <th className="px-3 py-2">Órgão / Fonte</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  <tr>
                    <td className="px-3 py-2.5 font-medium">NCM (Nomenclatura Comum do Mercosul)</td>
                    <td className="px-3 py-2.5">Receita Federal / Siscomex Classif</td>
                    <td className="px-3 py-2.5">
                      <Badge variant={statusQuery.data?.available ? "default" : "secondary"}>
                        {statusQuery.data?.available ? "Operacional (Local SHA-256)" : "Pronta para sincronizar"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {statusQuery.data?.available
                        ? `${statusQuery.data.count?.toLocaleString("pt-BR")} códigos · ${statusQuery.data.published}`
                        : "Clique em Atualizar tabela oficial abaixo."}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-medium">CEST (Convênio ICMS 142/2018)</td>
                    <td className="px-3 py-2.5">CONFAZ</td>
                    <td className="px-3 py-2.5"><Badge variant="secondary">Leitura ANSG / Etapa 2</Badge></td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">Consulta disponível via tb_cest do ANSG; catálogo externo CONFAZ na Etapa 2.</td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-medium">CST IBS/CBS & cClassTrib (LC 214/25)</td>
                    <td className="px-3 py-2.5">Portal NF-e / Fazenda</td>
                    <td className="px-3 py-2.5"><Badge variant="secondary">Leitura ANSG / Etapa 2</Badge></td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      Leitura via tb_cst_ibs_cbs e tb_classtrib do ANSG.{" "}
                      <a href={RTC_OFFICIAL_URL} target="_blank" rel="noreferrer" className="text-primary underline">
                        Portal NF-e
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 font-medium">TIPI (Tabela de Incidência do IPI)</td>
                    <td className="px-3 py-2.5">Receita Federal</td>
                    <td className="px-3 py-2.5"><Badge variant="outline">Etapa 2</Badge></td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">Importação versionada prevista na próxima etapa.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="size-4 text-primary" />
                Tabela NCM Oficial — Receita Federal / Classif
              </CardTitle>
              <CardDescription>
                Download direto da fonte governamental sem enviar produtos ou credenciais. Em falha de rede, a versão anterior é preservada.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => void handleSyncOfficial()} disabled={syncing}>
                <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Baixando fonte oficial..." : "Atualizar tabela oficial"}
              </Button>
              <Button type="button" variant="outline" onClick={() => void handleLoadLatest()} disabled={syncing}>
                Carregar última versão
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {statusQuery.data?.available && !manualCatalog ? (
            <div className="rounded-md border bg-muted/30 p-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-semibold tabular-nums">
                  {statusQuery.data.count?.toLocaleString("pt-BR")} códigos NCM completos · {statusQuery.data.published}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Ato legal: {statusQuery.data.act}</p>
              <p className="text-xs text-muted-foreground">
                Última verificação: {statusQuery.data.checkedAt ? new Date(statusQuery.data.checkedAt).toLocaleString("pt-BR") : "—"}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">SHA-256: {statusQuery.data.sha256}</p>
            </div>
          ) : manualCatalog ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3.5 text-sm">
              <p className="font-semibold">Arquivo manual carregado: {manualCatalog.name}</p>
              <p className="text-xs text-muted-foreground">
                {manualCatalog.catalog.entries.length.toLocaleString("pt-BR")} códigos · {manualCatalog.catalog.published} · {manualCatalog.catalog.act}
              </p>
            </div>
          ) : (
            <Alert>
              <AlertTitle>Nenhuma tabela NCM local carregada</AlertTitle>
              <AlertDescription>
                Clique em <strong>Atualizar tabela oficial</strong> para sincronizar os códigos vigentes do Siscomex Classif.
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="ncm-search-input">
              Pesquisar NCM por código ou descrição (mínimo 2 caracteres)
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="ncm-search-input"
                className={`${inputClass} pl-9`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                disabled={!statusQuery.data?.available && !manualCatalog}
                placeholder="Ex.: 3923.21.10, 0101 ou embalagem plástica"
              />
            </div>
          </div>

          {query.trim().length >= 2 && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Exibindo até 50 resultados. A correspondência textual não substitui a classificação fiscal formal.
              </p>
              <div className="max-h-96 overflow-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Código NCM</th>
                      <th className="px-3 py-2">Descrição Oficial</th>
                      <th className="px-3 py-2">Vigência</th>
                      <th className="px-3 py-2">Ato Legal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {results.length > 0 ? (
                      results.map((row) => (
                        <tr key={row.code}>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-semibold tabular-nums">{row.code}</td>
                          <td className="px-3 py-2 text-xs">{row.description}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">
                            {row.validFrom} a {row.validTo}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{row.act}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                          {searchQuery.isFetching ? "Pesquisando..." : "Nenhum código NCM encontrado para este termo."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4 text-xs text-muted-foreground">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-foreground">
              <Upload className="size-4 text-primary" />
              <span>Importar arquivo JSON NCM manual</span>
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (f) void handleManualFile(f);
                }}
              />
            </label>
            <a
              href={NCM_OFFICIAL_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary underline"
            >
              Fonte oficial Siscomex Classif (JSON) <ExternalLink className="size-3.5" />
            </a>
          </div>
          {manualError && <p className="text-xs text-destructive">{manualError}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
