import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NCM_OFFICIAL_URL, RTC_OFFICIAL_URL, NCM_MAX_BYTES, parseNcmCatalog, searchNcm, inspectFiscalCodes, type NcmCatalog } from "@/services/fiscal-reference";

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
  const rows = catalog ? searchNcm(catalog, query) : [];
  const codes = inspectFiscalCodes(gtin, cst, cClassTrib);

  async function load(file: File) {
    setBusy(true); setError(""); setCatalog(null); setFileName("");
    try {
      if (file.size > NCM_MAX_BYTES) throw new Error("Arquivo superior a 16 MiB.");
      const parsed = parseNcmCatalog(JSON.parse(await file.text()));
      setCatalog(parsed); setFileName(file.name);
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
        <a className="text-sm font-medium text-primary underline" href={NCM_OFFICIAL_URL} target="_blank" rel="noreferrer">Baixar tabela NCM oficial (JSON)</a>
        <label className="block text-sm font-medium" htmlFor="ncm-file">Importar arquivo baixado</label>
        <input id="ncm-file" type="file" accept=".json,application/json" disabled={busy} className="block max-w-full text-sm" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void load(file); }} />
        {busy && <p role="status" className="text-sm">Lendo tabela…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {catalog && <div className="rounded-md border p-3 text-sm">
          <p className="font-medium">{catalog.entries.length.toLocaleString("pt-BR")} códigos completos · {catalog.published}</p>
          <p>{catalog.act}</p><p className="break-all text-muted-foreground">{fileName}</p>
          <p className="text-muted-foreground">Arquivo local não autenticado; confira origem e versão. Não é uma base histórica completa.</p>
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
