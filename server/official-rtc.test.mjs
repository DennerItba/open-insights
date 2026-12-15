import assert from "node:assert/strict";
import test from "node:test";
import { createOfficialRtcClient, calculatorFor } from "./official-rtc.mjs";
const json = (obj,headers={},status=200) => new Response(JSON.stringify(obj),{status,headers:{"content-type":"application/json",...headers}});
function fixture({valid=true, itemState="CALCULADO", activities=[{codigo:"01",disponivel:true,compativelComClassTrib:true,admissivelNoDocumento:true}], simulate=false}={}) {
 const calls=[];
 const client=createOfficialRtcClient({fetchImpl:async(url,init)=>{
   calls.push({url:new URL(url),init});
   const p=url.pathname;
   if(p.endsWith("/versao")) return json({versao:"test"});
   if(p.endsWith("/ncm-aplicavel"))return json({valido:valid,ncm:url.searchParams.get("ncm"),cClassTrib:url.searchParams.get("cClassTrib")});
   if(p.endsWith("/ncm"))return json({tributadoPeloImpostoSeletivo:true,temAliquotaAdValorem:true});
   if(/\/classificacoes-tributarias\/cbs-ibs(?:\/\d{3})?$/.test(p))return json([{codigo:"000001",descricao:"Integral",tiposDfeClassificacao:[{tipo:55}],tipoReceitaBrutaSimplesNacional:1},{codigo:"200001",descricao:"Outro",tiposDfeClassificacao:[{tipo:65}],tipoReceitaBrutaSimplesNacional:1}]);
   if(p.includes("/class-trib/"))return json({codigo:p.split("/").pop(),tiposDfeClassificacao:[{tipo:55}]});
   if(p.endsWith("/atividades"))return json(activities);
   if(p.endsWith("/fundamentacoes-legais"))return json([{codigoClassificacaoTributaria:"000001",textoCurto:"Fundamento de teste",referenciaNormativa:"LC 214/2025"}]);
   if(p.endsWith("/aliquota-uniao")||p.endsWith("/aliquota-uf")||p.endsWith("/aliquota-municipio"))return json({aliquotaReferencia:8.8,aliquotaPropria:0,formaAplicacao:"ACRESCIMO"});
   if(p.endsWith("/base-calculo-unificada"))return json({baseRG:870,baseIS:840,baseSN:1060,avisos:[]});
   if(p.endsWith("/base-calculo-unificada-nfse"))return json({baseRG:950,baseSN:1000,avisos:[],erros:[]});
   if(p.endsWith("/observabilidade/simples-nacional/erros"))return json({codigo:"VSN-001",titulo:"Erro SN",descricao:"Descrição do erro SN."});
   if(p.endsWith("/observabilidade/erros"))return json({codigo:"REG-011",titulo:"NCM não vinculada",descricao:"Descrição do erro regular."});
   if(p.endsWith("/regime-geral") && !p.includes("/observabilidade/"))return json({oper:{},objetos:[{tribCalc:{IBSCBS:{}}}],total:{}},simulate?{"x-warning-dados-simulados":"true"}:{});
   if(p.endsWith("/xml/generate") && init.method === "GET")return json([{nome:"NFe",mnemonico:"nfe",versaoNotaTecnica:"v1.36"}]);
   if(p.endsWith("/xml/generate"))return new Response("<IBSCBS></IBSCBS>",{headers:{"content-type":"application/xml"}});
   if(p.endsWith("/xml/validate"))return json(true);
   if(p.includes("/observabilidade/"))return json({objetos:[{estadoItem:itemState}],total:{}},simulate?{"x-warning-dados-simulados":"true"}:{});
   throw new Error("unexpected route "+p);
 }});
 return {client,calls};
}
const base={referenceDate:"2027-01-01",ncm:"22030000",cst:"000",cClassTrib:"000001",documentType:"55"};
test("RTC: regime real, presumido e híbrido usam regular; DAS usa simples; MEI não inventa cálculo",()=>{
 assert.equal(calculatorFor("lucro_real"),"regular");assert.equal(calculatorFor("lucro_presumido"),"regular");
 assert.equal(calculatorFor("simples_nacional_regular_ibscbs"),"regular");assert.equal(calculatorFor("simples_nacional"),"simples");
 assert.equal(calculatorFor("mei"),null);assert.equal(calculatorFor(null),null);
});
test("RTC: status local, validade do par, documento e atividade SN",async()=>{
 const {client,calls}=fixture();
 assert.equal((await client.status()).regular.available,true);
 const out=await client.inspect({...base,regime:"simples_nacional",cAtivSN:"01"});
 assert.equal(out.status,"par_compativel");assert.equal(out.activities.length,1);
 assert.equal(out.ncmInfo.tributadoPeloImpostoSeletivo,true);
 assert.ok(calls.some(x=>x.url.port==="8082"&&x.url.pathname.endsWith("/atividades")));
 assert.ok(calls.every(x=>x.url.hostname==="127.0.0.1"));
 assert.equal((await client.inspect({...base,regime:"lucro_real",documentType:"65"})).status,"divergencia");
 assert.equal((await fixture({valid:false}).client.inspect({...base,regime:"lucro_real"})).status,"divergencia");
 assert.equal((await fixture({activities:[]}).client.inspect({...base,regime:"simples_nacional"})).status,"divergencia");
});
test("RTC: dados de 2027 exigem alíquotas explícitas e resultado simulado não vira aprovação",async()=>{
 const {client,calls}=fixture({itemState:"CALCULO_SIMULADO"});
 const op={...base,regime:"simples_nacional_regular_ibscbs",crt:"1",uf:"MG",municipio:"3170404",baseCalculo:"100.00"};
 await assert.rejects(client.calculate(op),/CBS nominal/);
 const out=await client.calculate({...op,aliquotasNominais:{cbs:"8.8",ibsEstadual:"0.05",ibsMunicipal:"0.05",impostoSeletivo:{adValorem:"10"}},impostoSeletivo:{cst:"000",cClassTrib:"000001",baseCalculo:"100",quantidade:"1",unidade:"LT",impostoInformado:"10"}});
 assert.equal(out.status,"simulado");
 const body=JSON.parse(calls.at(-1).init.body);
 assert.equal(body.itens[0].impostoSeletivo.cClassTrib,"000001");
 assert.equal(calls.at(-1).url.port,"8080");
});
test("RTC: Simples usa contrato de PGDAS, não calcula em 2026 e não aceita erro por item como sucesso",async()=>{
 const {client,calls}=fixture({itemState:"NAO_CALCULADO"});
 const op={...base,regime:"simples_nacional",crt:"1",cAtivSN:"01",baseCalculo:"100.00",valorImpostoSeletivo:"0.00",pIBSSN:"1.25",pCBSSN:"2.75"};
 assert.equal((await client.calculate({...op,referenceDate:"2026-12-11"})).status,"fora_da_vigencia");
 assert.equal(calls.length,0);
 assert.equal((await client.calculate(op)).status,"revisar");
 const body=JSON.parse(calls.at(-1).init.body);
 assert.equal(body.CRT,"1");assert.equal(body.itens[0].pIBSSN,"1.25");assert.equal(calls.at(-1).url.port,"8082");
});
test("RTC: indisponibilidade ou HTML jamais produz resultado fiscal",async()=>{
 const client=createOfficialRtcClient({fetchImpl:async()=>new Response("<html>",{headers:{"content-type":"text/html"}})});
 assert.equal((await client.status()).regular.available,false);
 await assert.rejects(client.inspect({...base,regime:"lucro_real"}),/JSON/);
});

test("RTC: search candidates filters document and NCM, without asserting tax applicability",async()=>{
 const found=await fixture().client.candidates({...base,regime:"lucro_real"});
 assert.deepEqual(found.items.map(x=>x.codigo),["000001"]);
 assert.equal(found.items[0].cst,"000");
 assert.equal(found.failed,0);
 assert.equal((await fixture({valid:false}).client.candidates({...base,regime:"lucro_real"})).items.length,0);
});

test("RTC: ferramentas auxiliares consultam base unificada, erro, fundamento legal e alíquotas oficiais",async()=>{
 const {client,calls}=fixture();
 const baseNfe=await client.calculateUnifiedBase({anoFatoGerador:2027,tipoDocumento:55,natureza:"BEM",vProd:1000},"nf-e");
 assert.equal(baseNfe.baseRG,870);
 const baseNfse=await client.calculateUnifiedBase({anoFatoGerador:2027,opSimpNac:1,situacao:"comum",vServ:1000},"nfse");
 assert.equal(baseNfse.baseSN,1000);
 assert.equal((await client.getError("regular","REG-011")).codigo,"REG-011");
 assert.equal((await client.getError("simples","VSN-001")).codigo,"VSN-001");
 const legal=await client.getLegalBases({referenceDate:"2027-01-01"});
 assert.equal(legal.items[0].codigoClassificacaoTributaria,"000001");
 const rates=await client.getReferenceRates({referenceDate:"2026-12-11",ufCode:"31",municipalityCode:"3106200"});
 assert.equal(rates.uniao.value.aliquotaReferencia,8.8);
 assert.equal(rates.uf.available,true);
 assert.equal(rates.municipio.available,true);
 assert.ok(calls.some(x=>x.url.pathname.endsWith("/base-calculo/base-calculo-unificada")));
 assert.ok(calls.some(x=>x.url.pathname.endsWith("/base-calculo/base-calculo-unificada-nfse")));
 assert.ok(calls.every(x=>x.url.hostname==="127.0.0.1"));
});

test("RTC: geração usa cálculo integral oficial e XML é validado pelo XSD local",async()=>{
 const {client,calls}=fixture();
 const operation={...base,referenceDate:"2026-12-11",regime:"lucro_real",uf:"MG",municipio:"3106200",baseCalculo:"100.00"};
 const generated=await client.generateXml(operation);
 assert.match(generated.xml,/<IBSCBS>/);
 assert.equal(generated.documentType,"nfe");
 const validation=await client.validateXml({xml:generated.xml,documentType:"nfe",subtype:"grupo"});
 assert.equal(validation.valid,true);
 const calculationCall=calls.find(x=>x.url.pathname.endsWith("/regime-geral"));
 assert.ok(calculationCall);
 assert.equal(calls.at(-1).init.headers["Content-Type"],"application/xml");
 assert.equal((await client.getXmlTypes("generate"))[0].mnemonico,"nfe");
});

test("RTC: geração XML bloqueia resultado simulado e motor do Simples",async()=>{
 const simulated=fixture({simulate:true}).client;
 await assert.rejects(simulated.generateXml({...base,regime:"lucro_real",referenceDate:"2027-01-01",uf:"MG",municipio:"3106200",baseCalculo:"100",aliquotasNominais:{cbs:"8.8",ibsEstadual:"0.05",ibsMunicipal:"0.05"}}),/dados simulados/);
 await assert.rejects(fixture().client.generateXml({...base,regime:"simples_nacional"}),/Regime Regular/);
});

test("RTC: alíquotas indisponíveis permanecem indisponíveis e não são estimadas",async()=>{
 const client=createOfficialRtcClient({fetchImpl:async(url)=>{
   if(url.pathname.endsWith("/aliquota-uniao"))return json({error:"not found"},{},404);
   if(url.pathname.endsWith("/aliquota-uf"))return json({error:"not found"},{},404);
   if(url.pathname.endsWith("/aliquota-municipio"))return json({error:"not found"},{},404);
   throw new Error("unexpected route");
 }});
 const rates=await client.getReferenceRates({referenceDate:"2027-01-01",ufCode:"31",municipalityCode:"3106200"});
 assert.equal(rates.uniao.available,false);
 assert.equal(rates.uf.value,null);
 assert.equal(rates.municipio.available,false);
 assert.equal(rates.warnings.length,3);
});
