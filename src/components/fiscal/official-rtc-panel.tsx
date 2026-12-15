import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { localApi, type OfficialRtcInspection, type OfficialRtcCalculation, type OfficialRtcOperation } from "@/services/local-api";
import { OfficialRtcExtendedTools } from "./official-rtc-extended-tools";

type Props = { ncm: string; cst: string; cClassTrib: string; referenceDate: string; initial?: OfficialRtcInspection | null | undefined; onSelect?: (cst:string,cClassTrib:string)=>void };
export function OfficialRtcPanel({ ncm, cst, cClassTrib, referenceDate, initial, onSelect }: Props) {
  const status = useQuery({ queryKey:["local","official-rtc-status"], queryFn:localApi.getOfficialRtcStatus, retry:false });
  const [doc,setDoc] = useState<"55"|"65">("55");
  const [fields,setFields] = useState<Record<string,string>>({});
  const [checked,setChecked] = useState<{key:string; result:OfficialRtcInspection}|null>(null);
  const [calculation,setCalculation] = useState<OfficialRtcCalculation|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [withIS,setWithIS] = useState(false);
  const [candidateSearch,setCandidateSearch] = useState("");
  const [candidateCst,setCandidateCst] = useState("");
  const [candidates,setCandidates] = useState<Awaited<ReturnType<typeof localApi.getOfficialRtcCandidates>>|null>(null);
  const [showExtended,setShowExtended] = useState(false);
  async function searchCandidates(){
    setBusy(true); setError(""); setCandidates(null);
    try { setCandidates(await localApi.getOfficialRtcCandidates({ncm,referenceDate,documentType:doc,cst:candidateCst,query:candidateSearch})); }
    catch(e){setError(e instanceof Error?e.message:"Falha na pesquisa de classificações.");}
    finally{setBusy(false);}
  }
  const key=[ncm,cst,cClassTrib,referenceDate,doc,fields["cAtivSN"],fields["anexos"]].join("|");
  const result=checked?.key===key?checked.result:null;
  const profile=useQuery({queryKey:["local","company-profile"],queryFn:localApi.getCompanyProfile});
  const engine=result?.engine || (profile.data?.profile?.fiscalContext?.regime==="simples_nacional"?"simples":null);
  function field(name:string,label:string,placeholder="") {
    return <label key={name} className="space-y-1 text-xs">{label}<input className="block w-full rounded border bg-background p-2" value={fields[name]||""} placeholder={placeholder} onChange={e=>{setFields(v=>({...v,[name]:e.target.value}));setCalculation(null);}} /></label>;
  }
  async function validate(){
    setBusy(true);setError("");setCalculation(null);
    try { const inspected=await localApi.inspectOfficialRtc({ncm,cst,cClassTrib,referenceDate,documentType:doc,cAtivSN:fields["cAtivSN"]||"",anexos:fields["anexos"]||""}); setChecked({key,result:inspected}); }
    catch(e){setError(e instanceof Error?e.message:"Falha na validação RFB.");setChecked(null);}
    finally{setBusy(false);}
  }
  async function calculate(){
    setBusy(true);setError("");setCalculation(null);
    try {
      const payload:OfficialRtcOperation={ncm,cst,cClassTrib,referenceDate,documentType:doc,baseCalculo:fields["baseCalculo"]||"",
        uf:fields["uf"]||"",municipio:fields["municipio"]||"",quantidade:fields["quantidade"]||"",unidade:fields["unidade"]||"",
        cAtivSN:fields["cAtivSN"]||"",pIBSSN:fields["pIBSSN"]||"",pCBSSN:fields["pCBSSN"]||"",valorImpostoSeletivo:fields["valorImpostoSeletivo"]||"",
        aliquotasNominais:{cbs:fields["cbs"]||"",ibsEstadual:fields["ibsUf"]||"",ibsMunicipal:fields["ibsMun"]||""}};
      if(withIS && engine==="regular"){
        payload.impostoSeletivo={cst:fields["isCst"]||"",cClassTrib:fields["isClass"]||"",baseCalculo:fields["isBase"]||"",quantidade:fields["isQty"]||"",unidade:fields["isUnit"]||"",impostoInformado:fields["isValue"]||""};
        payload.aliquotasNominais!.impostoSeletivo={adValorem:fields["isAdValorem"]||"",adRem:fields["isAdRem"]||""};
      }
      setCalculation(await localApi.calculateOfficialRtc(payload));
    }catch(e){setError(e instanceof Error?e.message:"Falha no cálculo RFB.");}
    finally{setBusy(false);}
  }
  const extendedOperation: OfficialRtcOperation = {
    ncm,
    cst,
    cClassTrib,
    referenceDate,
    documentType: doc,
    baseCalculo: fields["baseCalculo"] || "",
    uf: fields["uf"] || "",
    municipio: fields["municipio"] || "",
    quantidade: fields["quantidade"] || "",
    unidade: fields["unidade"] || "",
    cAtivSN: fields["cAtivSN"] || "",
    pIBSSN: fields["pIBSSN"] || "",
    pCBSSN: fields["pCBSSN"] || "",
    valorImpostoSeletivo: fields["valorImpostoSeletivo"] || "",
    aliquotasNominais: {
      cbs: fields["cbs"] || "",
      ibsEstadual: fields["ibsUf"] || "",
      ibsMunicipal: fields["ibsMun"] || "",
    },
  };
  if (withIS) {
    extendedOperation.impostoSeletivo = {
      cst: fields["isCst"] || "",
      cClassTrib: fields["isClass"] || "",
      baseCalculo: fields["isBase"] || "",
      quantidade: fields["isQty"] || "",
      unidade: fields["isUnit"] || "",
      impostoInformado: fields["isValue"] || "",
    };
    extendedOperation.aliquotasNominais!.impostoSeletivo = {
      adValorem: fields["isAdValorem"] || "",
      adRem: fields["isAdRem"] || "",
    };
  }
  const companyRegime = profile.data?.profile?.fiscalContext?.regime || null;

  return <><Card>
    <CardHeader><CardTitle className="text-base">Calculadoras oficiais da Receita Federal</CardTitle><CardDescription>Validação do enquadramento informado e cálculo por operação, usando o regime e a vigência do ANSG. Sem envio de dados à nuvem.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <div className="flex flex-wrap gap-3 text-xs">
        <span>Regime Regular: {status.data?.regular.available?"Conectado":status.isPending?"Consultando":"Indisponível"}</span>
        <span>Simples Nacional: {status.data?.simples.available?"Conectado":status.isPending?"Consultando":"Indisponível"}</span>
        <Button size="sm" variant="outline" onClick={()=>void status.refetch()}>Verificar conexão</Button>
      </div>
      {initial && <p className="text-xs">Consulta original: {initial.reason}</p>}
      <p className="text-sm">NCM {ncm||"—"} · CST {cst||"—"} · cClassTrib {cClassTrib||"—"} · {referenceDate}</p>
      <label className="text-xs">Documento <select className="ml-2 rounded border bg-background p-2" value={doc} onChange={e=>setDoc(e.target.value as "55"|"65")}><option value="55">NF-e</option><option value="65">NFC-e</option></select></label>
      <Button disabled={busy||!ncm||!cst||!cClassTrib} onClick={()=>void validate()} className="ml-2">Validar enquadramento RFB</Button>
      {onSelect&&<div className="space-y-2 rounded border p-3">
        <p className="text-sm font-medium">Pesquisar classificações candidatas</p>
        <div className="flex flex-wrap gap-2"><input aria-label="Filtrar CST" placeholder="CST (opcional)" maxLength={3} value={candidateCst} onChange={e=>setCandidateCst(e.target.value)} className="w-28 rounded border bg-background p-2 text-xs"/><input aria-label="Filtrar classificação" placeholder="Descrição ou código" value={candidateSearch} onChange={e=>setCandidateSearch(e.target.value)} className="flex-1 rounded border bg-background p-2 text-xs"/><Button disabled={busy||!ncm} onClick={()=>void searchCandidates()}>Pesquisar na RFB</Button></div>
        {candidates&&<><p className="text-xs">{candidates.reason}{candidates.truncated?" Resultado parcial; refine a pesquisa.":""}{candidates.failed?` ${candidates.failed} consultas falharam.`:""}</p><div className="max-h-64 space-y-2 overflow-auto">{candidates.items.map(c=><div key={c.codigo} className="flex items-center justify-between gap-3 border-b pb-2 text-xs"><span>{c.cst} / {c.codigo} · {c.descricaoTratamentoTributario||c.descricao}</span><Button size="sm" variant="outline" onClick={()=>{onSelect(c.cst,c.codigo);setCandidates(null);setChecked(null);setCalculation(null);}}>Selecionar</Button></div>)}</div></>}
      </div>}
      {result && <div className="rounded border p-3 text-xs space-y-1">
        <p><strong>{result.status}</strong> — {result.reason}</p>
        <p>{result.classification?.descricaoTratamentoTributario||result.classification?.descricao}</p>
        {result.classification && <p>Reduções da classificação: CBS {result.classification.percentualReducaoCbs??"—"}% · IBS UF {result.classification.percentualReducaoIbsUf??"—"}% · IBS Município {result.classification.percentualReducaoIbsMun??"—"}%</p>}
        {result.ncmInfo && <p>IS no catálogo: {result.ncmInfo.tributadoPeloImpostoSeletivo?"NCM candidato — confirmar incidência na operação":"Não indicado no catálogo"}{result.simulatedData?" · Dados simulados pela RFB":""}</p>}
        {result.activities && <p>Atividades SN compatíveis: {result.activities.map(a=>[a.codigo,a.descricao].filter(Boolean).join(" ")).join("; ")||"Nenhuma"}</p>}
      </div>}
      <div className="grid gap-2 sm:grid-cols-3">
        {field("baseCalculo","Base de cálculo da operação","100.00")}
        {engine==="simples"?<>{field("cAtivSN","Atividade SN oficial","01")}{field("anexos","Anexos confirmados","I,II")}{field("pIBSSN","IBS efetivo PGDAS (%)")}{field("pCBSSN","CBS efetiva PGDAS (%)")}{field("valorImpostoSeletivo","Valor IS já apurado (0 se não incidente)")}</>:<>
          {field("uf","UF da operação","MG")}{field("municipio","Município IBGE da operação")}{field("quantidade","Quantidade")}{field("unidade","Unidade")}
          {referenceDate>="2027-01-01"&&<>{field("cbs","CBS nominal (%)")}{field("ibsUf","IBS estadual nominal (%)")}{field("ibsMun","IBS municipal nominal (%)")}</>}
        </>}
      </div>
      {engine==="regular"&&referenceDate>="2027-01-01"&&<><label className="flex gap-2 text-sm"><input type="checkbox" checked={withIS} onChange={e=>setWithIS(e.target.checked)}/>Operação com incidência de IS confirmada</label>{withIS&&<div className="grid gap-2 sm:grid-cols-3">{field("isCst","CST IS")}{field("isClass","cClassTrib IS")}{field("isBase","Base IS")}{field("isQty","Quantidade IS")}{field("isUnit","Unidade IS")}{field("isValue","Valor IS informado")}{field("isAdValorem","Alíquota IS ad valorem (%)")}{field("isAdRem","Alíquota IS ad rem")}</div>}</>}
      <Button disabled={busy||result?.status!=="par_compativel"} onClick={()=>void calculate()}>Calcular pela Receita Federal</Button>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {calculation&&<div className="space-y-2 rounded border p-3"><p className="text-sm font-semibold">Resultado: {calculation.status} {calculation.simulatedData?"(simulado)":""}</p><p className="text-xs">{calculation.reason||"Resultado por operação. Não representa autorização automática para alterar a grade."}</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify({itens:calculation.items,total:calculation.total},null,2)}</pre></div>}
      <div className="pt-1">
        <Button type="button" size="sm" variant="ghost" onClick={() => setShowExtended((v) => !v)}>
          {showExtended ? "Ocultar ferramentas avançadas RFB" : "Ferramentas avançadas RFB (Base Unificada · Erros · Alíquotas · XML)"}
        </Button>
      </div>
    </CardContent>
  </Card>
  {showExtended && <OfficialRtcExtendedTools referenceDate={referenceDate} regime={companyRegime} operation={extendedOperation} />}
  </>;
}
