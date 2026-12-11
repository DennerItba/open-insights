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
