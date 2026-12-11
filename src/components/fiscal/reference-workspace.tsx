import { useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NCM_OFFICIAL_URL, RTC_OFFICIAL_URL, NCM_MAX_BYTES, parseNcmCatalog, searchNcm, inspectFiscalCodes, type NcmCatalog } from "@/services/fiscal-reference";

const localCatalogSchema = z.object({
  snapshot: z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/), checkedAt: z.string().datetime(), count: z.number().int().min(1000), source: z.literal(NCM_OFFICIAL_URL) }),
  catalog: z.object({ published: z.string(), act: z.string(), entries: z.array(z.object({ code: z.string().regex(/^[0-9]{8}$/), description: z.string(), validFrom: z.string().date(), validTo: z.string().date(), act: z.string() })).min(1000).max(50000) }),
}).refine(value => value.snapshot.count === value.catalog.entries.length);

const field = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const barcodeLabels = { ausente: "Não informado — verificar aplicabilidade", formato_invalido: "Formato inválido", digito_invalido: "Dígito verificador inválido", digito_valido: "Dígito verificador válido; identidade não confirmada" };
const rtcLabels = { ausente: "Não informado", incompleto_ou_invalido: "Informe CST de 3 e cClassTrib de 6 dígitos", prefixo_compativel: "Prefixo compatível; existência e enquadramento ainda não verificados", prefixo_incompativel: "CST e prefixo de cClassTrib incompatíveis" };

export function ReferenceWorkspace() {
  const [catalog, setCatalog] = useState<NcmCatalog | null>(null);
  const [query, setQuery] = useState("");
  const [gtin, setGtin] = useState("");
  const [cst, setCst] = useState("");
  const [cClassTrib, setClass] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");
  const [officialSnapshot, setOfficialSnapshot] = useState<z.infer<typeof localCatalogSchema>["snapshot"] | null>(null);
  const [localMessage, setLocalMessage] = useState("");
  const rows = catalog ? searchNcm(catalog, query) : [];
  const codes = inspectFiscalCodes(gtin, cst, cClassTrib);

  async function useLocalCatalog(update: boolean) {
    if (busy) return;
    setError(""); setLocalMessage(""); setBusy(true);
    try {
      if (window.location.hostname !== "127.0.0.1" || window.location.protocol !== "http:") {
        throw new Error("A central de referências requer o aplicativo local em execução.");
      }
      async function request(action: "sync" | "catalog") {
        const response = await fetch("/api/local/fiscal/ncm/" + action, {
          method: "POST", mode: "same-origin", cache: "no-store",
          headers: { "x-wdtech-local": "1" }, signal: AbortSignal.timeout(65000),
        });
        if (!response.ok) throw new Error(action === "sync" ?
          "Não foi possível atualizar a fonte oficial. A versão anterior foi preservada." :
          "Base local indisponível. Utilize Atualizar tabela oficial para a primeira carga.");
        return response.json();
      }
      if (update) await request("sync");
      const result = localCatalogSchema.parse(await request("catalog"));
      setCatalog(result.catalog); setOfficialSnapshot(result.snapshot); setFileName("");
      setLocalMessage(update ? "Tabela oficial atualizada e carregada." : "Última versão local carregada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao consultar a base local.");
    } finally { setBusy(false); }
  }

  async function load(file: File) {
    setBusy(true); setError(""); setLocalMessage("");
    try {
      if (file.size > NCM_MAX_BYTES) throw new Error("Arquivo superior a 16 MiB.");
      const parsed = parseNcmCatalog(JSON.parse(await file.text()));
      setCatalog(parsed); setOfficialSnapshot(null); setFileName(file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao importar tabela.");
    } finally { setBusy(false); }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Pesquisa de referências fiscais</CardTitle>
      <CardDescription>Consulte a nomenclatura do Classif e confira a estrutura dos códigos. Não altera o ANSG.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => void useLocalCatalog(true)}>Atualizar tabela oficial</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void useLocalCatalog(false)}>Carregar última versão</Button>
        </div>
        {localMessage && <p role="status" className="text-sm">{localMessage}</p>}
        <p className="text-xs text-muted-foreground">As consultas oficiais funcionam na execução local do aplicativo. Não enviam produtos ou credenciais ao governo.</p>
        <a className="text-sm font-medium text-primary underline" href={NCM_OFFICIAL_URL} target="_blank" rel="noreferrer">Baixar tabela NCM oficial (JSON)</a>
        <label className="block text-sm font-medium" htmlFor="ncm-file">Importar arquivo baixado</label>
        <input id="ncm-file" type="file" accept=".json,application/json" disabled={busy} className="block max-w-full text-sm" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void load(file); }} />
        {busy && <p role="status" className="text-sm">Processando tabela…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {catalog && <div className="rounded-md border p-3 text-sm">
          <p className="font-medium">{catalog.entries.length.toLocaleString("pt-BR")} códigos completos · {catalog.published}</p>
          <p>{catalog.act}</p><p className="break-all text-muted-foreground">{fileName}</p>
          {officialSnapshot ? <div className="space-y-1 text-xs text-muted-foreground">
            <p>Fonte: Receita Federal / Classif · Consulta: {new Date(officialSnapshot.checkedAt).toLocaleString("pt-BR")}</p>
            <p className="break-all">SHA-256: {officialSnapshot.sha256}</p>
            <p>O download não contém histórico completo. A presença de um código não confirma o enquadramento.</p>
          </div> : <p className="text-muted-foreground">Arquivo local não autenticado; confira origem e versão. Não é uma base histórica completa.</p>}
        </div>}
        <label className="block text-sm font-medium" htmlFor="ncm-query">NCM ou descrição</label>
        <input id="ncm-query" className={field} value={query} maxLength={200} disabled={!catalog} onChange={e => setQuery(e.target.value)} placeholder="Ex.: 0101.21.00 ou descrição da mercadoria" />
        {catalog && query.trim() && <div className="space-y-2" aria-live="polite">
          <p className="text-xs text-muted-foreground">Até 50 resultados. A descrição não prova a classificação.</p>
          {rows.length === 0 && <p className="text-sm">Nenhum código encontrado nesta versão da tabela.</p>}
          <div className="max-h-80 space-y-2 overflow-auto">
            {rows.map(row => <div key={row.code} className="rounded-md border p-3 text-sm">
              <p className="font-semibold tabular-nums">{row.code}</p><p>{row.description}</p>
              <p className="text-xs text-muted-foreground">Vigência: {row.validFrom} a {row.validTo} · {row.act}</p>
            </div>)}
          </div>
        </div>}
      </div>
      <div className="space-y-2 border-t pt-4">
        <h3 className="text-sm font-semibold">Conferência preliminar de códigos</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm">EAN / GTIN<input className={field} value={gtin} maxLength={14} inputMode="numeric" onChange={e => setGtin(e.target.value)} /></label>
          <label className="space-y-1 text-sm">CST IBS/CBS<input className={field} value={cst} maxLength={3} inputMode="numeric" onChange={e => setCst(e.target.value)} /></label>
          <label className="space-y-1 text-sm">cClassTrib<input className={field} value={cClassTrib} maxLength={6} inputMode="numeric" onChange={e => setClass(e.target.value)} /></label>
        </div>
        <p className="text-sm">GTIN: {barcodeLabels[codes.barcode]}</p>
        <p className="text-sm">IBS/CBS: {rtcLabels[codes.rtc]}</p>
        <a className="text-sm font-medium text-primary underline" href={RTC_OFFICIAL_URL} target="_blank" rel="noreferrer">Consultar tabelas oficiais de IBS/CBS no Portal NF-e</a>
        <p className="text-xs text-muted-foreground">A conferência estrutural não confirma a identidade comercial, a existência dos códigos, alíquotas ou a tributação da operação.</p>
      </div>
    </CardContent>
  </Card>;
}
