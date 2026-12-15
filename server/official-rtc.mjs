import { randomUUID } from "node:crypto";

// Contratos oficiais ReceitaFederal/calculadora-rtc-{regime-regular,simples-nacional}, consultados em 11/12/2026.
// Somente serviços no próprio computador; nenhuma credencial ou cadastro de cliente é enviado.
const origins = { regular: "http://127.0.0.1:8080", simples: "http://127.0.0.1:8082" };
const regular = "/api/calculadora";
const dataRoot = regular + "/dados-abertos";
export function calculatorFor(regime) {
  if (regime === "simples_nacional") return "simples";
  if (["lucro_real","lucro_presumido","simples_nacional_regular_ibscbs"].includes(regime)) return "regular";
  return null;
}
function dateValue(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value) throw new Error("Data de referência inválida.");
  return value;
}
function digits(value, n) {
  const s = String(value ?? "").trim();
  if (!new RegExp("^\\d{" + n + "}$").test(s)) throw new Error("Código fiscal inválido (" + n + " dígitos).");
  return s;
}
function decimal(value, label) {
  const s = String(value ?? "").trim();
  if (!/^\d{1,13}(?:\.\d{1,34})?$/.test(s) || !Number.isFinite(Number(s))) throw new Error(label + " deve ser informado em formato decimal.");
  return s;
}
function percentage(value, label) {
  const s = decimal(value,label);
  if (Number(s) > 100) throw new Error(label + " fora de 0 a 100%.");
  return s;
}
export function createOfficialRtcClient({ fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  async function request(engine,path, { query, body, bodyType = "json", responseType = "json" } = {}) {
    const url = new URL(origins[engine] + path);
    for (const [k,v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k,String(v));
    let response;
    try {
      response = await fetchImpl(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Accept: responseType === "text" ? "application/xml, text/xml;q=0.9" : "application/json",
          ...(body === undefined ? {} : { "Content-Type": bodyType === "xml" ? "application/xml" : "application/json" }),
        },
        ...(body === undefined ? {} : { body: bodyType === "xml" ? String(body) : JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs), redirect: "error", cache: "no-store",
      });
    } catch { throw new Error("Calculadora RFB " + engine + " indisponível na máquina local."); }
    if (!response.ok) throw Object.assign(new Error("Calculadora RFB " + engine + ": HTTP " + response.status), { status: response.status });
    const contentType = response.headers.get("content-type") || "";
    let result;
    if (responseType === "text") {
      if (!/(xml|text)/i.test(contentType)) throw new Error("Resposta da calculadora não é XML/texto.");
      result = await response.text();
      if (!result.trim()) throw new Error("A calculadora retornou XML vazio.");
    } else {
      if (!contentType.includes("json")) throw new Error("Resposta da calculadora não é JSON.");
      result = await response.json();
    }
    return { result, simulated: Boolean(response.headers.get("x-warning-dados-simulados")), version: response.headers.get("x-versao-aplicacao") || null };
  }
  async function status() {
    const entries = await Promise.all(Object.keys(origins).map(async engine => {
      try {
        const {result} = await request(engine,engine==="regular"?dataRoot+"/versao":"/api/versao");
        if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Versão inválida.");
        return [engine,{ available:true, version:result }];
      } catch (err) { return [engine,{ available:false,error:err.message }]; }
    }));
    return Object.fromEntries(entries);
  }
  async function inspect({ ncm, cst, cClassTrib, referenceDate, regime, documentType = "55", cAtivSN, anexos }) {
    ncm = digits(ncm,8); const data = dateValue(referenceDate);
    const engine = calculatorFor(regime);
    const ncmInfo = await request("regular",dataRoot+"/ncm",{query:{ncm,data}});
    if (typeof ncmInfo.result?.tributadoPeloImpostoSeletivo !== "boolean") throw new Error("Contrato NCM inesperado.");
    const output = { engine, referenceDate:data, ncm, regime, ncmInfo:ncmInfo.result, simulatedData:ncmInfo.simulated, classification:null, activities:null, status:"classificacao_pendente", reason:"Informe CST e cClassTrib para validar a classificação." };
    if (!engine) return {...output,status:"regime_pendente",reason:"Regime não confirmado ou fora do escopo das calculadoras."};
    if (!cst || !cClassTrib) return output;
    cst = digits(cst,3); cClassTrib=digits(cClassTrib,6);
    if (!cClassTrib.startsWith(cst)) return {...output,status:"divergencia",reason:"CST incompatível com cClassTrib."};
    let classification;
    try { classification = await request("regular",dataRoot+"/classificacoes-tributarias/cbs-ibs/class-trib/"+cClassTrib,{query:{data}}); }
    catch(err) { if(err.status===404) return {...output,status:"divergencia",reason:"cClassTrib ausente ou fora de vigência na RFB."}; throw err; }
    if (classification.result?.codigo !== cClassTrib) throw new Error("Contrato cClassTrib inesperado.");
    output.classification=classification.result;
    if (Array.isArray(classification.result.tiposDfeClassificacao) && !classification.result.tiposDfeClassificacao.some(d => String(d.tipo) === documentType)) return {...output,status:"divergencia",reason:"cClassTrib não admitido para o documento fiscal selecionado."};
    output.simulatedData ||= classification.simulated;
    const pair=await request("regular",dataRoot+"/classificacoes-tributarias/ncm-aplicavel",{query:{cClassTrib,ncm,dataOcorrenciaFatoGerador:data}});
    if (typeof pair.result?.valido !== "boolean" || pair.result?.ncm !== ncm || pair.result?.cClassTrib !== cClassTrib) throw new Error("Contrato de validação NCM inesperado.");
    if (!pair.result.valido) return {...output,status:"divergencia",reason:"NCM não aplicável à classificação informada segundo a RFB."};
    if (engine==="simples" && data >= "2027-01-01") {
      const sn=await request("simples",regular+"/simples-nacional/atividades",{query:{data,tpDoc:documentType,cClassTrib,anexos}});
      if(!Array.isArray(sn.result)) throw new Error("Contrato de atividades SN inesperado.");
      output.activities=sn.result.filter(a=>a.disponivel===true && a.compativelComClassTrib===true && a.admissivelNoDocumento===true);
      if(output.activities.length===0) return {...output,status:"divergencia",reason:"Nenhuma atividade SN disponível para o documento e classificação."};
      if(cAtivSN && !output.activities.some(a=>String(a.codigo)===String(cAtivSN))) return {...output,status:"divergencia",reason:"Atividade SN incompatível."};
    }
    return {...output,status:"par_compativel",reason:"Par NCM/cClassTrib aceito pela RFB; incidência, operação e características ainda precisam ser confirmadas."};
  }
  async function candidates({ ncm, referenceDate, documentType="55", cst, regime, query="" }) {
    ncm=digits(ncm,8); const data=dateValue(referenceDate);
    const engine=calculatorFor(regime);
    if(!engine) throw new Error("Confirme o regime da empresa antes de pesquisar classificações.");
    if(!["55","65"].includes(documentType)) throw new Error("Documento inválido.");
    if(cst) cst=digits(cst,3);
    const ncmRecord=await request("regular",dataRoot+"/ncm",{query:{ncm,data}});
    if(typeof ncmRecord.result?.tributadoPeloImpostoSeletivo!=="boolean") throw new Error("NCM não confirmado na base oficial.");
    const catalog=await request("regular",dataRoot+"/classificacoes-tributarias/cbs-ibs"+(cst?"/"+cst:""),{query:{data}});
    if(!Array.isArray(catalog.result)) throw new Error("Catálogo oficial inválido.");
    const search=String(query||"").trim().toLocaleLowerCase("pt-BR");
    const filtered=catalog.result.filter(c=>/^\d{6}$/.test(String(c.codigo)) &&
       Array.isArray(c.tiposDfeClassificacao) && c.tiposDfeClassificacao.some(d=>String(d.tipo)===documentType) &&
       (engine!=="simples" || c.tipoReceitaBrutaSimplesNacional!==9) &&
       (!search || [c.codigo,c.descricao,c.descricaoTratamentoTributario].some(v=>String(v||"").toLocaleLowerCase("pt-BR").includes(search))));
    // Limite explícito: resultados não são exaustivos quando há muitas opções.
    const limit=80, batch=8, result=[];let failed=0;
    for(let i=0;i<Math.min(filtered.length,limit);i+=batch){
      const items=await Promise.allSettled(filtered.slice(i,Math.min(i+batch,limit)).map(async c=>{
        const pair=await request("regular",dataRoot+"/classificacoes-tributarias/ncm-aplicavel",{query:{cClassTrib:c.codigo,ncm,dataOcorrenciaFatoGerador:data}});
        if(typeof pair.result?.valido!=="boolean"||pair.result.ncm!==ncm||pair.result.cClassTrib!==c.codigo) throw new Error("Resposta inesperada.");
        return pair.result.valido?{...c,cst:String(c.codigo).slice(0,3)}:null;
      }));
      for(const item of items){if(item.status==="rejected") failed++;else if(item.value) result.push(item.value);}
    }
    return {engine,ncm,referenceDate:data,items:result,truncated:filtered.length>limit,failed,reason:"Candidatos compatíveis com o NCM e documento. Classes sem anexo específico também podem ser aceitas pela RFB; confirme a operação e o fundamento legal antes de escolher."};
  }
  async function calculate({ regime, crt, referenceDate, documentType="55", ncm, cst, cClassTrib, baseCalculo, uf, municipio, quantidade, unidade, aliquotasNominais, impostoSeletivo, cAtivSN, pIBSSN, pCBSSN, valorImpostoSeletivo }) {
    const engine=calculatorFor(regime);
    if(!engine) throw new Error("Regime fiscal não confirmado ou não abrangido pela calculadora.");
    const data=dateValue(referenceDate);
    ncm=digits(ncm,8); cst=digits(cst,3); cClassTrib=digits(cClassTrib,6);
    if(!cClassTrib.startsWith(cst)) throw new Error("CST incompatível com cClassTrib.");
    if(!["55","65"].includes(documentType)) throw new Error("Informe NF-e ou NFC-e.");
    const id=randomUUID().replaceAll("-","");
    let body,path;
    if(engine==="simples"){
      if(!["1","2"].includes(String(crt))) throw new Error("CRT incompatível com Simples pelo DAS.");
      if(data<"2027-01-01") return {engine,status:"fora_da_vigencia",items:[],reason:"Simples Nacional dispensado da fase de teste de 2026."};
      const item={numero:1,ncm,cClassTrib,baseCalculo:decimal(baseCalculo,"Base de cálculo"),valorImpostoSeletivo:decimal(valorImpostoSeletivo,"Valor do IS"),cAtivSN:digits(cAtivSN,2)};
      if(pIBSSN!==undefined && pIBSSN!=="") item.pIBSSN=percentage(pIBSSN,"IBS efetivo PGDAS");
      if(pCBSSN!==undefined && pCBSSN!=="") item.pCBSSN=percentage(pCBSSN,"CBS efetiva PGDAS");
      body={id,versao:"2.0.0",data,tpDoc:documentType,CRT:String(crt),itens:[item]};
      path=regular+"/observabilidade/simples-nacional";
    }else{
      if(!/^[A-Z]{2}$/.test(String(uf)) || !/^\d{7}$/.test(String(municipio))) throw new Error("Informe UF e município IBGE da operação.");
      const item={numero:1,ncm,cst,cClassTrib,baseCalculo:Number(decimal(baseCalculo,"Base de cálculo"))};
      if(quantidade!==undefined && quantidade!=="") item.quantidade=Number(decimal(quantidade,"Quantidade"));
      if(unidade) item.unidade=String(unidade).slice(0,6);
      if(data>="2027-01-01"){
        item.aliquotasNominais={cbs:Number(percentage(aliquotasNominais?.cbs,"CBS nominal")),ibsEstadual:Number(percentage(aliquotasNominais?.ibsEstadual,"IBS estadual nominal")),ibsMunicipal:Number(percentage(aliquotasNominais?.ibsMunicipal,"IBS municipal nominal"))};
      }
      if(impostoSeletivo){
        if(data<"2027-01-01") throw new Error("IS ainda não vigente.");
        const isCst=digits(impostoSeletivo.cst,3), isClass=digits(impostoSeletivo.cClassTrib,6);
        if(!isClass.startsWith(isCst)) throw new Error("CST/ classificação IS incompatíveis.");
        item.impostoSeletivo={cst:isCst,cClassTrib:isClass,baseCalculo:Number(decimal(impostoSeletivo.baseCalculo,"Base IS")),quantidade:Number(decimal(impostoSeletivo.quantidade,"Quantidade IS")),unidade:String(impostoSeletivo.unidade || ""),impostoInformado:Number(decimal(impostoSeletivo.impostoInformado,"Valor IS informado"))};
        if(!item.impostoSeletivo.unidade) throw new Error("Unidade do IS obrigatória.");
        const isRates=aliquotasNominais?.impostoSeletivo;
        if(isRates) {
          item.aliquotasNominais.impostoSeletivo={};
          if(isRates.adValorem!==undefined && isRates.adValorem!=="") item.aliquotasNominais.impostoSeletivo.adValorem=Number(percentage(isRates.adValorem,"IS ad valorem"));
          if(isRates.adRem!==undefined && isRates.adRem!=="") item.aliquotasNominais.impostoSeletivo.adRem=Number(decimal(isRates.adRem,"IS ad rem"));
        }
      }
      body={id,versao:"1.0.0",dhFatoGerador:data+"T12:00:00-03:00",uf,municipio:Number(municipio),tpDoc:Number(documentType),itens:[item]};
      path=regular+"/observabilidade/regime-geral";
    }
    const out=await request(engine,path,{body});
    const items=out.result?.objetos;
    if(!Array.isArray(items)||items.length!==1||typeof items[0]?.estadoItem!=="string") throw new Error("Contrato de cálculo RFB inesperado; nenhum resultado aprovado.");
    const state=items[0].estadoItem;
    return {engine,status:state==="CALCULADO"&&!out.simulated?"calculado":state==="CALCULO_SIMULADO"||out.simulated&&state==="CALCULADO"?"simulado":"revisar",items,total:out.result.total??null,simulatedData:out.simulated||state==="CALCULO_SIMULADO",version:out.version};
  }
  function buildRegularInput({ referenceDate, documentType = "55", ncm, cst, cClassTrib, baseCalculo, uf, municipio, quantidade, unidade, aliquotasNominais, impostoSeletivo }) {
    const data = dateValue(referenceDate);
    ncm = digits(ncm,8); cst = digits(cst,3); cClassTrib = digits(cClassTrib,6);
    if (!cClassTrib.startsWith(cst)) throw new Error("CST incompatível com cClassTrib.");
    if (!["55","65"].includes(documentType)) throw new Error("Informe NF-e ou NFC-e.");
    if (!/^[A-Z]{2}$/.test(String(uf))) throw new Error("Informe a UF da operação.");
    if (!/^\d{7}$/.test(String(municipio))) throw new Error("Informe o município IBGE da operação.");
    const item = { numero:1, ncm, cst, cClassTrib, baseCalculo:Number(decimal(baseCalculo,"Base de cálculo")) };
    if (quantidade !== undefined && quantidade !== "") item.quantidade = Number(decimal(quantidade,"Quantidade"));
    if (unidade) item.unidade = String(unidade).slice(0,6);
    if (data >= "2027-01-01") {
      item.aliquotasNominais = {
        cbs:Number(percentage(aliquotasNominais?.cbs,"CBS nominal")),
        ibsEstadual:Number(percentage(aliquotasNominais?.ibsEstadual,"IBS estadual nominal")),
        ibsMunicipal:Number(percentage(aliquotasNominais?.ibsMunicipal,"IBS municipal nominal")),
      };
    }
    if (impostoSeletivo) {
      if (data < "2027-01-01") throw new Error("IS ainda não vigente.");
      const isCst = digits(impostoSeletivo.cst,3), isClass = digits(impostoSeletivo.cClassTrib,6);
      if (!isClass.startsWith(isCst)) throw new Error("CST/classificação IS incompatíveis.");
      item.impostoSeletivo = {
        cst:isCst, cClassTrib:isClass,
        baseCalculo:Number(decimal(impostoSeletivo.baseCalculo,"Base IS")),
        quantidade:Number(decimal(impostoSeletivo.quantidade,"Quantidade IS")),
        unidade:String(impostoSeletivo.unidade || ""),
        impostoInformado:Number(decimal(impostoSeletivo.impostoInformado,"Valor IS informado")),
      };
      if (!item.impostoSeletivo.unidade) throw new Error("Unidade do IS obrigatória.");
      const isRates = aliquotasNominais?.impostoSeletivo;
      if (isRates) {
        item.aliquotasNominais ||= {};
        item.aliquotasNominais.impostoSeletivo = {};
        if (isRates.adValorem !== undefined && isRates.adValorem !== "") item.aliquotasNominais.impostoSeletivo.adValorem = Number(percentage(isRates.adValorem,"IS ad valorem"));
        if (isRates.adRem !== undefined && isRates.adRem !== "") item.aliquotasNominais.impostoSeletivo.adRem = Number(decimal(isRates.adRem,"IS ad rem"));
      }
    }
    return {
      id:randomUUID().replaceAll("-",""),
      versao:"1.0.0",
      dhFatoGerador:data+"T12:00:00-03:00",
      uf,
      municipio:Number(municipio),
      tpDoc:Number(documentType),
      itens:[item],
    };
  }

  async function calculateUnifiedBase(payload, kind = "nf-e") {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Informe os dados da base unificada.");
    const isNfse = kind === "nfse";
    if (!isNfse && kind !== "nf-e") throw new Error("Tipo de base unificada inválido.");
    const path = isNfse
      ? regular + "/base-calculo/base-calculo-unificada-nfse"
      : regular + "/base-calculo/base-calculo-unificada";
    const out = await request("regular",path,{body:payload});
    if (!out.result || typeof out.result !== "object" || Array.isArray(out.result)) throw new Error("Contrato de base unificada inesperado.");
    return { ...out.result, simulatedData:out.simulated, version:out.version };
  }

  async function getError(engine, code) {
    if (!["regular","simples"].includes(engine)) throw new Error("Motor oficial inválido.");
    const normalized = String(code || "").trim().toUpperCase();
    if (!/^(REG|CAL|VAL|VSN)-\d{3}$/.test(normalized)) throw new Error("Código de erro inválido. Use REG, CAL, VAL ou VSN seguido de três dígitos.");
    if (engine === "simples" && !normalized.startsWith("VSN-")) throw new Error("Para o Simples Nacional, use um código VSN.");
    if (engine === "regular" && normalized.startsWith("VSN-")) throw new Error("Códigos VSN pertencem ao Simples Nacional.");
    const path = engine === "simples"
      ? regular + "/observabilidade/simples-nacional/erros"
      : regular + "/observabilidade/erros";
    const out = await request(engine,path,{query:{codigo:normalized}});
    if (!out.result || out.result.codigo !== normalized) throw new Error("A calculadora não retornou a descrição esperada para o código.");
    return out.result;
  }

  async function getLegalBases({ referenceDate }) {
    const data = dateValue(referenceDate);
    const out = await request("regular",dataRoot + "/fundamentacoes-legais",{query:{data}});
    if (!Array.isArray(out.result)) throw new Error("Contrato de fundamentações legais inesperado.");
    return { referenceDate:data, items:out.result, simulatedData:out.simulated, version:out.version };
  }

  async function getReferenceRates({ referenceDate, ufCode, municipalityCode }) {
    const data = dateValue(referenceDate);
    if (ufCode && !/^\d{1,2}$/.test(String(ufCode))) throw new Error("Código IBGE da UF inválido.");
    if (municipalityCode && !/^\d{7}$/.test(String(municipalityCode))) throw new Error("Código IBGE do município inválido.");
    async function optional(path, query) {
      try {
        const out = await request("regular",dataRoot + path,{query});
        return { available:true, value:out.result, simulatedData:out.simulated };
      } catch (err) {
        return { available:false, value:null, error:err.message, status:err.status || null };
      }
    }
    const [uniao,uf,municipio] = await Promise.all([
      optional("/aliquota-uniao",{data}),
      ufCode ? optional("/aliquota-uf",{data,codigoUf:ufCode}) : Promise.resolve({available:false,value:null,error:"Informe o código IBGE da UF."}),
      municipalityCode ? optional("/aliquota-municipio",{data,codigoMunicipio:municipalityCode}) : Promise.resolve({available:false,value:null,error:"Informe o código IBGE do município."}),
    ]);
    const requested = [uniao, ...(ufCode ? [uf] : []), ...(municipalityCode ? [municipio] : [])];
    const warnings = requested.filter(x=>!x.available && x.error).map(x=>x.error);
    return { referenceDate:data, uniao, uf, municipio, warnings };
  }

  async function generateXml(operation) {
    if (calculatorFor(operation?.regime) !== "regular") throw new Error("A geração oficial de XML RTC está disponível pelo motor do Regime Regular; o motor do Simples não publica esse endpoint.");
    const documentType = operation.documentType === "65" ? "nfce" : operation.documentType === "55" ? "nfe" : "";
    if (!documentType) throw new Error("A geração de XML suporta NF-e (55) ou NFC-e (65).");
    const input = buildRegularInput(operation);
    const calculated = await request("regular",regular + "/regime-geral",{body:input});
    if (calculated.simulated) throw new Error("A calculadora sinalizou dados simulados. O XML não será gerado para evitar uso fiscal de resultado simulado.");
    if (!calculated.result || typeof calculated.result !== "object" || !Array.isArray(calculated.result.objetos)) throw new Error("A resposta do cálculo oficial não pode ser usada para gerar XML.");
    const generated = await request("regular",regular + "/xml/generate",{query:{tipo:documentType},body:calculated.result,responseType:"text"});
    return { documentType, xml:generated.result, simulatedData:false, version:generated.version || calculated.version, calculation:calculated.result };
  }

  async function validateXml({ xml, documentType = "nfe", subtype = "grupo" }) {
    const allowedTypes = ["nfe","nfce","nfse","cte","cte-simplificado","bpe","bpe-tm","nf3e"];
    if (!allowedTypes.includes(documentType)) throw new Error("Tipo de documento XML não suportado.");
    if (!["grupo","nota"].includes(subtype)) throw new Error("Subtipo XML inválido. Use grupo ou nota.");
    if (typeof xml !== "string" || !xml.trim() || xml.length > 5_000_000) throw new Error("Informe um XML válido com até 5 MB.");
    const out = await request("regular",regular + "/xml/validate",{query:{tipo:documentType,subtipo:subtype},body:xml,bodyType:"xml"});
    if (typeof out.result !== "boolean") throw new Error("Contrato de validação XML inesperado.");
    return { valid:out.result, documentType, subtype, simulatedData:out.simulated, version:out.version };
  }

  async function getXmlTypes(action = "generate") {
    if (!["generate","validate"].includes(action)) throw new Error("Ação XML inválida.");
    const out = await request("regular",regular + "/xml/" + action);
    if (!Array.isArray(out.result)) throw new Error("Contrato de tipos XML inesperado.");
    return out.result;
  }

  return {status,inspect,candidates,calculate,calculateUnifiedBase,getError,getLegalBases,getReferenceRates,generateXml,validateXml,getXmlTypes};
}
