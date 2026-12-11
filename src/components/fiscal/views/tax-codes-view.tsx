import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Search } from "lucide-react";
import { useState } from "react";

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
  const [query, setQuery] = useState("");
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

  const ibsCbsQuery = useQuery({
    queryKey: ["local", "ansg-ibscbs", query],
    queryFn: () => localApi.searchIbsCbs(query),
    enabled: configured && (kind === "ibs-cbs" || kind === "cclasstrib"),
  });

  const rtcResult = inspectFiscalCodes("", cstCheck, classCheck);

  if (kind === "cest") {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Validação Estrutural e Consulta CEST</CardTitle>
              <Badge variant="secondary">Parcial — Leitura ANSG</Badge>
            </div>
            <CardDescription>
              Validação de formato (7 dígitos) e consulta somente leitura à tabela <code>public.tb_cest</code> do ANSG. A importação oficial direta do Convênio ICMS 142/2018 (CONFAZ) está prevista na Etapa 2.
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
            <Badge variant="secondary">Parcial — Catálogo oficial na Etapa 2</Badge>
          </div>
          <CardDescription>
            Não utilizamos tabelas fictícias. O catálogo oficial versionado de CST ICMS/PIS/COFINS/IPI e CSOSN com validação por regime tributário e UF será integrado na Etapa 2.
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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {kind === "ibs-cbs" ? "IBS e CBS — Tabelas Cadastradas no ANSG" : "cClassTrib — Classificação Tributária (LC 214/25)"}
            </CardTitle>
            <Badge variant="secondary">Parcial — Somente leitura</Badge>
          </div>
          <CardDescription>
            Leitura direta das tabelas <code>tb_cst_ibs_cbs</code> e <code>tb_classtrib</code> existentes no ANSG, sem inferência automática de alíquotas e sem gravação no ERP.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 rounded-md border bg-muted/30 p-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <span>Conferir CST IBS/CBS (3 dígitos)</span>
              <input className={`${inputClass} font-mono`} value={cstCheck} onChange={(e) => setCstCheck(e.target.value)} maxLength={3} placeholder="Ex: 200" />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Conferir cClassTrib (6 dígitos)</span>
              <input className={`${inputClass} font-mono`} value={classCheck} onChange={(e) => setClassCheck(e.target.value)} maxLength={6} placeholder="Ex: 200003" />
            </label>
            <p className="text-xs sm:col-span-2">
              Conferência de prefixo: <strong>{rtcLabels[rtcResult.rtc]}</strong>
            </p>
          </div>

          {!configured ? (
            <Alert>
              <AlertTitle>ANSG não conectado</AlertTitle>
              <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                <span>Configure a conexão ANSG para visualizar as tabelas IBS/CBS e cClassTrib do banco.</span>
                <Button size="sm" onClick={onOpenSettings}>Configurações</Button>
              </AlertDescription>
            </Alert>
          ) : ibsCbsQuery.data && !ibsCbsQuery.data.available ? (
            <Alert>
              <AlertTitle>Tabelas IBS/CBS não encontradas neste banco ANSG</AlertTitle>
              <AlertDescription>
                As tabelas <code>tb_cst_ibs_cbs</code> e/ou <code>tb_classtrib</code> não estão presentes nesta instância do ANSG.
              </AlertDescription>
            </Alert>
          ) : kind === "ibs-cbs" ? (
            <div className="max-h-96 overflow-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">CST</th>
                    <th className="px-3 py-2">Descrição</th>
                    <th className="px-3 py-2">Flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {ibsCbsQuery.data?.csts.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">{c.cst}</td>
                      <td className="px-3 py-2 text-xs">{c.descricao}</td>
                      <td className="px-3 py-2 text-xs">
                        <div className="flex flex-wrap gap-1">
                          {c.tributado && <Badge variant="default">Tributado</Badge>}
                          {c.reducao && <Badge variant="secondary">Redução</Badge>}
                          {c.diferimento && <Badge variant="outline">Diferimento</Badge>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  className={`${inputClass} pl-9`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filtrar cClassTrib por código, nome ou descrição..."
                />
              </div>
              <div className="max-h-96 overflow-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 border-b bg-muted/90 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">CST</th>
                      <th className="px-3 py-2">cClassTrib</th>
                      <th className="px-3 py-2">Nome / Descrição</th>
                      <th className="px-3 py-2">LC 214/25</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {ibsCbsQuery.data?.classtribs.map((ct) => (
                      <tr key={ct.id}>
                        <td className="px-3 py-2 font-mono text-xs">{ct.cst}</td>
                        <td className="px-3 py-2 font-mono text-xs font-semibold">{ct.classtrib}</td>
                        <td className="px-3 py-2 text-xs">
                          <p className="font-medium">{ct.nome}</p>
                          <p className="text-muted-foreground">{ct.descricao}</p>
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{ct.lc214 || "—"}</td>
                      </tr>
                    ))}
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
