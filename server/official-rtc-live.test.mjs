import test from "node:test";
import assert from "node:assert/strict";
import { createOfficialRtcClient } from "./official-rtc.mjs";

// Executado exclusivamente no runner que iniciou os JARs oficiais em loopback.
// Não consulta ANSG, CNPJ, credenciais, nem operações reais de clientes.
const client=createOfficialRtcClient({timeoutMs:30000});
const common={ncm:"39232190",cst:"000",cClassTrib:"000001",documentType:"55"};
test("RFB real: ambos os serviços respondem com suas versões",async()=>{
  const status=await client.status();
  assert.equal(status.regular.available,true,JSON.stringify(status.regular));
  assert.equal(status.simples.available,true,JSON.stringify(status.simples));
});
test("RFB real: validação NCM e cálculo no Regime Regular 2026",async()=>{
  const op={...common,regime:"lucro_real",referenceDate:"2026-12-11"};
  const check=await client.inspect(op);
  assert.equal(check.status,"par_compativel",JSON.stringify(check));
  const result=await client.calculate({...op,uf:"MG",municipio:"3106200",baseCalculo:"100.00"});
  assert.equal(result.status,"calculado",JSON.stringify(result));
});
test("RFB real: Simples 2027 consulta atividade oficial e calcula operação de referência",async()=>{
  const op={...common,regime:"simples_nacional",referenceDate:"2027-01-15",crt:"1"};
  const check=await client.inspect(op);
  assert.equal(check.status,"par_compativel",JSON.stringify(check));
  const activity=check.activities?.find(a=>String(a.codigo)==="01");
  assert.ok(activity,"Atividade 01 não consta no retorno oficial");
  const result=await client.calculate({...op,cAtivSN:"01",baseCalculo:"100.00",valorImpostoSeletivo:"0.00",pIBSSN:"1.25",pCBSSN:"2.75"});
  assert.ok(["calculado","simulado"].includes(result.status),JSON.stringify(result));
});

test("RFB real: base unificada NF-e/NFC-e e NFS-e",async()=>{
  const goods=await client.calculateUnifiedBase({
    anoFatoGerador:2026,
    tipoDocumento:55,
    natureza:"BEM",
    vProd:1000,
    vFrete:50,
    vSeg:20,
    vOutro:10,
    vDesc:50,
    vIS:30,
    vPIS:9.25,
    vCOFINS:46.25,
    vICMS:180,
    vFCP:10
  },"nf-e");
  assert.ok(Number.isFinite(Number(goods.baseRG)),JSON.stringify(goods));
  assert.ok(Array.isArray(goods.avisos),JSON.stringify(goods));
  const services=await client.calculateUnifiedBase({
    anoFatoGerador:2026,
    opSimpNac:1,
    situacao:"comum",
    vServ:1000,
    vDescIncond:50,
    vISSQN:30,
    vPIS:9.25,
    vCOFINS:46.25
  },"nfse");
  assert.ok(services && typeof services==="object",JSON.stringify(services));
  assert.ok("baseRG" in services,JSON.stringify(services));
});

test("RFB real: catálogo de erros, fundamentação legal e alíquotas de referência 2026",async()=>{
  const regularError=await client.getError("regular","REG-011");
  assert.equal(regularError.codigo,"REG-011");
  assert.ok(regularError.descricao);
  const simplesError=await client.getError("simples","VSN-001");
  assert.equal(simplesError.codigo,"VSN-001");
  assert.ok(simplesError.descricao);
  const legal=await client.getLegalBases({referenceDate:"2026-12-11"});
  assert.ok(Array.isArray(legal.items));
  const rates=await client.getReferenceRates({referenceDate:"2026-12-11",ufCode:"31",municipalityCode:"3106200"});
  assert.equal(rates.uniao.available,true,JSON.stringify(rates));
  assert.equal(rates.uf.available,true,JSON.stringify(rates));
  assert.equal(rates.municipio.available,true,JSON.stringify(rates));
});

test("RFB real: cálculo integral, geração e validação de XML NF-e",async()=>{
  const generated=await client.generateXml({
    ...common,
    regime:"lucro_real",
    referenceDate:"2026-12-11",
    documentType:"55",
    baseCalculo:"100.00",
    uf:"MG",
    municipio:"3106200"
  });
  assert.match(generated.xml,/<[A-Za-z0-9_:]*IBSCBS[ >]/);
  const checked=await client.validateXml({xml:generated.xml,documentType:"nfe",subtype:"grupo"});
  assert.equal(checked.valid,true,JSON.stringify(checked));
  const types=await client.getXmlTypes("generate");
  assert.ok(types.some(item=>item.mnemonico==="nfe"));
});
