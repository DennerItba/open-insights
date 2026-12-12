import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type OfficialRtcLegalBasis, type OfficialRtcOperation, type OfficialRtcXmlOperation } from "@/services/local-api";

type Props = {
  referenceDate: string;
  regime?: string | null;
  operation: OfficialRtcOperation;
};

const nfeComponents = [
  ["vProd", "Produtos/serviços"],
  ["vFrete", "Frete"],
  ["vSeg", "Seguro"],
  ["vOutro", "Outras despesas"],
  ["vII", "Imposto de importação"],
  ["vIS", "Imposto Seletivo"],
  ["vDesc", "Desconto incondicional"],
  ["vPIS", "PIS"],
  ["vCOFINS", "COFINS"],
  ["vICMS", "ICMS"],
  ["vICMSUFDest", "ICMS UF destino"],
  ["vFCP", "FCP"],
  ["vFCPUFDest", "FCP UF destino"],
  ["vICMSMono", "ICMS monofásico"],
  ["vISSQN", "ISSQN"],
] as const;

const nfseComponents = [
  ["vServ", "Valor do serviço"],
  ["vDescIncond", "Desconto incondicional"],
  ["vISSQN", "ISSQN destacado"],
  ["vPIS", "PIS"],
  ["vCOFINS", "COFINS"],
] as const;

function numberValue(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value.replace(",", "."));
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error("Informe valores numéricos iguais ou maiores que zero.");
  return parsed;
}

function json(value: unknown) {
  return JSON.stringify(value, null, 2);
}

export function OfficialRtcExtendedTools({ referenceDate, regime, operation }: Props) {
  const [baseKind, setBaseKind] = useState<"nf-e" | "nfse">("nf-e");
  const [baseFields, setBaseFields] = useState<Record<string, string>>({});
  const [baseResult, setBaseResult] = useState<Record<string, unknown> | null>(null);
  const [baseError, setBaseError] = useState("");
  const [baseBusy, setBaseBusy] = useState(false);

  const [errorCode, setErrorCode] = useState(regime === "simples_nacional" ? "VSN-001" : "REG-011");
  const [errorResult, setErrorResult] = useState<{ codigo: string; titulo: string; descricao: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [errorBusy, setErrorBusy] = useState(false);
  useEffect(() => {
    setErrorCode(regime === "simples_nacional" ? "VSN-001" : "REG-011");
  }, [regime]);

  const [legalDate, setLegalDate] = useState(referenceDate);
  const [legalSearch, setLegalSearch] = useState("");
  const [legalItems, setLegalItems] = useState<OfficialRtcLegalBasis[] | null>(null);
  const [legalMessage, setLegalMessage] = useState("");
  const [legalBusy, setLegalBusy] = useState(false);

  const [rateDate, setRateDate] = useState(referenceDate);
  const [ufCode, setUfCode] = useState("");
  const [municipalityCode, setMunicipalityCode] = useState("");
  const [rates, setRates] = useState<Awaited<ReturnType<typeof localApi.getOfficialRtcReferenceRates>> | null>(null);
  const [rateMessage, setRateMessage] = useState("");
  const [rateBusy, setRateBusy] = useState(false);

  const [xmlType, setXmlType] = useState<"nfe" | "nfce" | "nfse">("nfe");
  const [xmlSubtype, setXmlSubtype] = useState<"grupo" | "nota">("grupo");
  const [xml, setXml] = useState("");
  const [xmlMessage, setXmlMessage] = useState("");
  const [xmlValidation, setXmlValidation] = useState<Awaited<ReturnType<typeof localApi.validateOfficialRtcXml>> | null>(null);
  const [xmlBusy, setXmlBusy] = useState(false);

  const canGenerateXml = ["lucro_real", "lucro_presumido", "simples_nacional_regular_ibscbs"].includes(regime || "");

  const filteredLegal = useMemo(() => {
    if (!legalItems) return [];
    const term = legalSearch.trim().toLocaleLowerCase("pt-BR");
    const items = term ? legalItems.filter((item) => [
      item.codigoClassificacaoTributaria,
      item.descricaoClassificacaoTributaria,
      item.codigoSituacaoTributaria,
      item.descricaoSituacaoTributaria,
      item.conjuntoTributo,
      item.textoCurto,
      item.texto,
      item.referenciaNormativa,
    ].some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term))) : legalItems;
    return items.slice(0, 30);
  }, [legalItems, legalSearch]);

  function setField(name: string, value: string) {
    setBaseFields((current) => ({ ...current, [name]: value }));
    setBaseResult(null);
  }

  async function calculateUnifiedBase() {
    setBaseBusy(true);
    setBaseError("");
    setBaseResult(null);
    try {
      const year = Number((baseFields["anoFatoGerador"] || referenceDate.slice(0, 4)));
      if (!Number.isInteger(year) || year < 2026 || year > 2100) throw new Error("Informe um ano de fato gerador válido.");
      let payload: Record<string, unknown>;
      if (baseKind === "nf-e") {
        payload = {
          anoFatoGerador: year,
          tipoDocumento: Number(baseFields["tipoDocumento"] || "55"),
          natureza: baseFields["natureza"] || "BEM",
        };
        for (const [name] of nfeComponents) {
          const value = numberValue(baseFields[name] || "");
          if (value !== undefined) payload[name] = value;
        }
      } else {
        payload = {
          anoFatoGerador: year,
          opSimpNac: Number(baseFields["opSimpNac"] || "1"),
          situacao: baseFields["situacao"] || "comum",
        };
        for (const [name] of nfseComponents) {
          const value = numberValue(baseFields[name] || "");
          if (value !== undefined) payload[name] = value;
        }
        if (baseFields["regApIBSCBSSN"]) payload["regApIBSCBSSN"] = Number(baseFields["regApIBSCBSSN"]);
        if (baseFields["documentos"]?.trim()) {
          const docs = JSON.parse(baseFields["documentos"]);
          if (!Array.isArray(docs)) throw new Error("Documentos de ajuste deve ser uma lista JSON.");
          payload["documentos"] = docs;
        }
        const locacaoKeys = ["pCopropriedade", "vTotOper", "vDescIncondTot", "somaAjustesLocImoveis"];
        const locacao: Record<string, number> = {};
        for (const key of locacaoKeys) {
          const value = numberValue(baseFields[key] || "");
          if (value !== undefined) locacao[key] = value;
        }
        if (Object.keys(locacao).length) payload["locacao"] = locacao;
      }
      const result = await localApi.calculateOfficialRtcUnifiedBase({ kind: baseKind, payload });
      setBaseResult(result);
    } catch (error) {
      setBaseError(error instanceof Error ? error.message : "Falha ao calcular a base unificada.");
    } finally {
      setBaseBusy(false);
    }
  }

  async function lookupError() {
    setErrorBusy(true);
    setErrorMessage("");
    setErrorResult(null);
    try {
      const engine = regime === "simples_nacional" ? "simples" : "regular";
      const result = await localApi.getOfficialRtcError(engine, errorCode);
      setErrorResult(result);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Falha ao consultar o catálogo de erros.");
    } finally {
      setErrorBusy(false);
    }
  }

  async function lookupLegalBases() {
    setLegalBusy(true);
    setLegalMessage("");
    setLegalItems(null);
    try {
      const result = await localApi.getOfficialRtcLegalBases(legalDate);
      setLegalItems(result.items);
      if (result.simulatedData) setLegalMessage("A fonte sinalizou dados simulados para esta data.");
    } catch (error) {
      setLegalMessage(error instanceof Error ? error.message : "Falha ao consultar as fundamentações legais.");
    } finally {
      setLegalBusy(false);
    }
  }

  async function lookupRates() {
    setRateBusy(true);
    setRateMessage("");
    setRates(null);
    try {
      const result = await localApi.getOfficialRtcReferenceRates({
        referenceDate: rateDate,
        ...(ufCode.trim() ? { ufCode: ufCode.trim() } : {}),
        ...(municipalityCode.trim() ? { municipalityCode: municipalityCode.trim() } : {}),
      });
      setRates(result);
      if (result.warnings.length) setRateMessage(result.warnings.join(" "));
    } catch (error) {
      setRateMessage(error instanceof Error ? error.message : "Falha ao consultar as alíquotas oficiais.");
    } finally {
      setRateBusy(false);
    }
  }

  async function generateXml() {
    setXmlBusy(true);
    setXmlMessage("");
    setXmlValidation(null);
    try {
      if (!regime) throw new Error("O regime tributário da empresa não está confirmado no ANSG.");
      if (xmlType === "nfse") throw new Error("A API oficial não oferece geração de XML NFS-e neste endpoint. Ela permite validar XML NFS-e.");
      const result = await localApi.generateOfficialRtcXml({
        ...operation,
        regime,
        documentType: xmlType === "nfce" ? "65" : "55",
      } as OfficialRtcXmlOperation);
      setXml(result.xml);
      setXmlType(result.documentType as "nfe" | "nfce");
      setXmlMessage("XML gerado pela calculadora oficial. Valide o grupo antes de utilizá-lo.");
    } catch (error) {
      setXmlMessage(error instanceof Error ? error.message : "Falha ao gerar XML oficial.");
    } finally {
      setXmlBusy(false);
    }
  }

  async function validateXml() {
    setXmlBusy(true);
    setXmlMessage("");
    setXmlValidation(null);
    try {
      const result = await localApi.validateOfficialRtcXml({ xml, documentType: xmlType, subtype: xmlSubtype });
      setXmlValidation(result);
      setXmlMessage(result.valid ? "XML aprovado pelo XSD oficial." : "XML reprovado pelo XSD oficial. Revise o conteúdo.");
    } catch (error) {
      setXmlMessage(error instanceof Error ? error.message : "Falha ao validar XML.");
    } finally {
      setXmlBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ferramentas complementares da Receita Federal</CardTitle>
        <CardDescription>Base unificada, fundamentação legal, alíquotas de referência, catálogo de erros e ferramentas XML oficiais. As consultas são feitas nas APIs locais.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Base de cálculo unificada</h3>
              <p className="text-xs text-muted-foreground">Cálculo oficial das bases do Regime Geral, Imposto Seletivo e Simples Nacional, conforme o tipo de documento.</p>
            </div>
            <select aria-label="Tipo de base unificada" className="rounded border bg-background p-2 text-xs" value={baseKind} onChange={(event) => { setBaseKind(event.target.value as "nf-e" | "nfse"); setBaseResult(null); }}>
              <option value="nf-e">NF-e / NFC-e</option>
              <option value="nfse">NFS-e</option>
            </select>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs">Ano do fato gerador<input className="block w-full rounded border bg-background p-2" type="number" min="2026" value={baseFields["anoFatoGerador"] || referenceDate.slice(0,4)} onChange={(event) => setField("anoFatoGerador",event.target.value)} /></label>
            {baseKind === "nf-e" ? (
              <>
                <label className="space-y-1 text-xs">Documento<select className="block w-full rounded border bg-background p-2" value={baseFields["tipoDocumento"] || "55"} onChange={(event) => setField("tipoDocumento",event.target.value)}><option value="55">NF-e (55)</option><option value="65">NFC-e (65)</option></select></label>
                <label className="space-y-1 text-xs">Natureza<select className="block w-full rounded border bg-background p-2" value={baseFields["natureza"] || "BEM"} onChange={(event) => setField("natureza",event.target.value)}><option value="BEM">Bem / mercadoria</option><option value="SERVICO">Serviço</option></select></label>
              </>
            ) : (
              <>
                <label className="space-y-1 text-xs">Opção pelo Simples Nacional<select className="block w-full rounded border bg-background p-2" value={baseFields["opSimpNac"] || "1"} onChange={(event) => setField("opSimpNac",event.target.value)}><option value="1">1 · Não optante</option><option value="2">2 · MEI</option><option value="3">3 · Optante ME/EPP</option><option value="4">4 · Optante pendente</option></select></label>
                <label className="space-y-1 text-xs">Situação da operação<select className="block w-full rounded border bg-background p-2" value={baseFields["situacao"] || "comum"} onChange={(event) => setField("situacao",event.target.value)}><option value="comum">Comum</option><option value="salaoParceiro">Salão parceiro</option><option value="locacao9903">Locação 99.03</option></select></label>
                <label className="space-y-1 text-xs">Regime IBS/CBS no SN<select className="block w-full rounded border bg-background p-2" value={baseFields["regApIBSCBSSN"] || ""} onChange={(event) => setField("regApIBSCBSSN",event.target.value)}><option value="">Não informado</option><option value="1">1 · IBS e CBS pelo SN</option><option value="2">2 · CBS pelo SN e IBS regular</option><option value="3">3 · Ambos regulares</option></select></label>
              </>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {(baseKind === "nf-e" ? nfeComponents : nfseComponents).map(([name,label]) => (
              <label key={name} className="space-y-1 text-xs">{label}<input className="block w-full rounded border bg-background p-2" type="number" min="0" step="0.01" value={baseFields[name] || ""} onChange={(event) => setField(name,event.target.value)} placeholder="0,00" /></label>
            ))}
          </div>
          {baseKind === "nfse" && (
            <div className="space-y-2 rounded border p-3">
              <p className="text-xs font-medium">Campos avançados opcionais da NFS-e</p>
              <div className="grid gap-2 sm:grid-cols-4">
                {(["pCopropriedade","vTotOper","vDescIncondTot","somaAjustesLocImoveis"] as const).map((name) => (
                  <label key={name} className="space-y-1 text-xs">{name}<input className="block w-full rounded border bg-background p-2" type="number" min="0" step="0.01" value={baseFields[name] || ""} onChange={(event) => setField(name,event.target.value)} /></label>
                ))}
              </div>
              <label className="block space-y-1 text-xs">Documentos de ajuste (JSON opcional)<textarea className="block min-h-20 w-full rounded border bg-background p-2 font-mono text-xs" value={baseFields["documentos"] || ""} onChange={(event) => setField("documentos",event.target.value)} placeholder='[{"tpAjusteBC":"101","vAjusteAplic":50.00}]' /></label>
            </div>
          )}
          <Button size="sm" disabled={baseBusy} onClick={() => void calculateUnifiedBase()}>{baseBusy ? "Calculando..." : "Calcular base unificada pela RFB"}</Button>
          {baseError && <p role="alert" className="text-xs text-destructive">{baseError}</p>}
          {baseResult && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded border p-3 text-xs">{json(baseResult)}</pre>}
        </section>

        <div className="border-t" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Geração e validação de XML</h3>
          <p className="text-xs text-muted-foreground">A geração executa primeiro o cálculo integral do Regime Regular. Resultados sinalizados como simulados são bloqueados para evitar gerar XML fiscal com valores não oficiais.</p>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Tipo de documento XML" className="rounded border bg-background p-2 text-xs" value={xmlType} onChange={(event) => setXmlType(event.target.value as "nfe" | "nfce" | "nfse")}>
              <option value="nfe">NF-e</option><option value="nfce">NFC-e</option><option value="nfse">NFS-e (somente validação)</option>
            </select>
            <select aria-label="Subtipo de XML" className="rounded border bg-background p-2 text-xs" value={xmlSubtype} onChange={(event) => setXmlSubtype(event.target.value as "grupo" | "nota")}>
              <option value="grupo">Grupo de tributação</option><option value="nota">Nota completa</option>
            </select>
            <Button size="sm" variant="outline" disabled={xmlBusy || !canGenerateXml || xmlType === "nfse"} onClick={() => void generateXml()}>{xmlBusy ? "Processando..." : "Calcular e gerar XML"}</Button>
            <Button size="sm" disabled={xmlBusy || !xml.trim()} onClick={() => void validateXml()}>{xmlBusy ? "Validando..." : "Validar XML"}</Button>
          </div>
          <textarea aria-label="XML para validação" className="block min-h-40 w-full rounded border bg-background p-3 font-mono text-xs" value={xml} onChange={(event) => { setXml(event.target.value); setXmlValidation(null); }} placeholder="O XML gerado aparecerá aqui. Também é possível colar um XML para validação." />
          {xmlMessage && <p className="text-xs">{xmlMessage}</p>}
          {xmlValidation && <p className={xmlValidation.valid ? "text-xs text-green-700" : "text-xs text-destructive"}>{xmlValidation.valid ? "Validação aprovada" : "Validação reprovada"} · {xmlValidation.documentType.toUpperCase()} · {xmlValidation.subtype}</p>}
        </section>

        <div className="border-t" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Catálogo oficial de erros</h3>
          <p className="text-xs text-muted-foreground">Consulta a descrição técnica e a orientação oficial do código de erro retornado pelo motor selecionado.</p>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Código de erro RFB" className="w-36 rounded border bg-background p-2 text-xs" value={errorCode} onChange={(event) => setErrorCode(event.target.value.toUpperCase())} placeholder={regime === "simples_nacional" ? "VSN-001" : "REG-011"} />
            <Button size="sm" variant="outline" disabled={errorBusy || !errorCode.trim()} onClick={() => void lookupError()}>{errorBusy ? "Consultando..." : "Consultar código"}</Button>
          </div>
          {errorMessage && <p role="alert" className="text-xs text-destructive">{errorMessage}</p>}
          {errorResult && <div className="space-y-1 rounded border p-3 text-xs"><p className="font-semibold">{errorResult.codigo} · {errorResult.titulo}</p><p>{errorResult.descricao}</p></div>}
        </section>

        <div className="border-t" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Fundamentação legal e alíquotas de referência</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs">Data de referência<input className="block w-full rounded border bg-background p-2" type="date" value={legalDate} onChange={(event) => setLegalDate(event.target.value)} /></label>
            <div className="flex items-end"><Button size="sm" variant="outline" disabled={legalBusy || !legalDate} onClick={() => void lookupLegalBases()}>{legalBusy ? "Consultando..." : "Consultar fundamentos legais"}</Button></div>
          </div>
          {legalItems && <div className="space-y-2">
            <input aria-label="Pesquisar fundamentação legal" className="w-full rounded border bg-background p-2 text-xs" value={legalSearch} onChange={(event) => setLegalSearch(event.target.value)} placeholder="Filtrar por CST, cClassTrib, texto ou referência normativa" />
            <p className="text-xs text-muted-foreground">{filteredLegal.length} registros exibidos (máximo de 30 nesta tela).</p>
            <div className="max-h-64 space-y-2 overflow-auto">{filteredLegal.map((item,index) => <div key={item.codigoClassificacaoTributaria || index} className="rounded border p-2 text-xs"><p className="font-semibold">{item.codigoSituacaoTributaria || "—"} / {item.codigoClassificacaoTributaria || "—"} · {item.conjuntoTributo || "Tributo não informado"}</p><p>{item.textoCurto || item.texto || item.referenciaNormativa || "Sem texto descritivo retornado."}</p>{item.referenciaNormativa && <p className="text-muted-foreground">{item.referenciaNormativa}</p>}</div>)}</div>
          </div>}
          {legalMessage && <p className="text-xs text-muted-foreground">{legalMessage}</p>}
          <div className="grid gap-2 sm:grid-cols-4">
            <label className="space-y-1 text-xs">Data das alíquotas<input className="block w-full rounded border bg-background p-2" type="date" value={rateDate} onChange={(event) => setRateDate(event.target.value)} /></label>
            <label className="space-y-1 text-xs">Código IBGE da UF<input className="block w-full rounded border bg-background p-2" value={ufCode} onChange={(event) => setUfCode(event.target.value.replace(/\D/g,"").slice(0,2))} placeholder="31" /></label>
            <label className="space-y-1 text-xs">Código IBGE do município<input className="block w-full rounded border bg-background p-2" value={municipalityCode} onChange={(event) => setMunicipalityCode(event.target.value.replace(/\D/g,"").slice(0,7))} placeholder="3106200" /></label>
            <div className="flex items-end"><Button size="sm" variant="outline" disabled={rateBusy || !rateDate} onClick={() => void lookupRates()}>{rateBusy ? "Consultando..." : "Consultar alíquotas"}</Button></div>
          </div>
          {rates && <div className="grid gap-2 sm:grid-cols-3 text-xs">
            {(["uniao","uf","municipio"] as const).map((key) => <div key={key} className="rounded border p-2"><p className="font-semibold">{key === "uniao" ? "União" : key === "uf" ? "UF" : "Município"}</p>{rates[key].available ? <pre className="whitespace-pre-wrap break-all">{json(rates[key].value)}</pre> : <p className="text-muted-foreground">{rates[key].error || "Não disponível"}</p>}</div>)}
          </div>}
          {rateMessage && <p className="text-xs text-muted-foreground">{rateMessage}</p>}
          <p className="text-xs text-muted-foreground">As alíquotas de referência da base oficial consultada estão cadastradas para 2026. Para outras vigências, o retorno indisponível é preservado; o aplicativo não inventa nem projeta alíquotas.</p>
        </section>
      </CardContent>
    </Card>
  );
}
