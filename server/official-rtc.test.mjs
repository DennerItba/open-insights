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
