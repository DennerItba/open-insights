// Motor de triagem local: não emite conclusão tributária nem grava no ERP.
import { inspectFiscalCodes } from "./fiscal-reference.ts";
export function normalizeNcm(value) {
  if (typeof value !== "string") return null;
  const v=value.trim();
  return /^(?:[0-9]{8}|[0-9]{4}\.[0-9]{2}\.[0-9]{2})$/.test(v) ? v.replace(/\./g,"") : null;
}
export function auditProducts(catalog, products, snapshot) {
  if (!Array.isArray(products) || products.length > 50000) throw Error("Informe uma lista de até 50.000 produtos.");
  if (!catalog || !Array.isArray(catalog.entries) || !catalog.entries.length || !snapshot || !/^[a-f0-9]{64}$/.test(snapshot.sha256)) throw Error("Referência NCM indisponível.");
  const byCode=new Map(catalog.entries.map(row=>[row.code,row]));
  const ids=new Set();
  const str=(v)=>v==null?"":typeof v==="string"&&v.length<=2048?v.trim():(()=>{throw Error("Campos fiscais devem ser textos, preservando zeros à esquerda.");})();
  const rows=products.map(p=>{
    if (!p || typeof p!=="object" || Array.isArray(p)) throw Error("Produto inválido.");
    const id=str(p.id);
    if (!id || ids.has(id)) throw Error("Identificador ausente ou duplicado.");
    ids.add(id);
    const ncm=str(p.ncm), gtin=str(p.gtin), cst=str(p.cst), cClassTrib=str(p.cClassTrib), cest=str(p.cest);
    const code=normalizeNcm(ncm);
    const reference=code?byCode.get(code):undefined;
    const codes=inspectFiscalCodes(gtin,cst,cClassTrib);
    return {id, description:str(p.description), cadastro:{ncm,gtin,cest,cst,cClassTrib},
      ncm:{status:!ncm?"ausente":!code?"formato_invalido":reference?"consta_na_referencia":"nao_consta_na_referencia",reference:reference??null},
      cest:{status:!cest?"aplicabilidade_nao_verificada":/^[0-9]{7}$/.test(cest)?"formato_valido":"formato_invalido"},
      gtin:{status:codes.barcode,identidade_confirmada:false},
      rtc:{status:codes.rtc,enquadramento_confirmado:false,ibs:null,cbs:null},
      decisao:"revisao_fiscal_necessaria",autoriza_escrita:false};
  });
  return {schemaVersion:1,reference:{...snapshot,published:catalog.published,act:catalog.act},notice:"Triagem cadastral; presença do NCM não comprova classificação. Não verifica vigência histórica nem tratamento IBS/CBS.",total:rows.length,rows};
}
