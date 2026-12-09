import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm, open, stat } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { NCM_OFFICIAL_URL, NCM_MAX_BYTES, parseNcmCatalog, searchNcm } from "./fiscal-reference.ts";
import { auditProducts } from "./fiscal-local-core.js";

const root=process.env.WDTECH_FISCAL_DATA_DIR || join(process.env.LOCALAPPDATA || homedir(), "WDTECH", "Fiscal");
const versions=join(root,"ncm");
const pointer=join(root,"ncm-current.json");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
async function bounded(path,limit){
  const s=await stat(path);
  if(!s.isFile()||s.size>limit)throw Error("Arquivo inválido ou superior ao limite.");
  const bytes=await readFile(path);
  if(bytes.length>limit)throw Error("Arquivo superior ao limite.");
  return bytes;
}
const parse=bytes=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
async function atomic(path,bytes){
  const tmp=path+"."+randomUUID()+".tmp";
  try{await writeFile(tmp,bytes,{flag:"wx",mode:0o600});await rename(tmp,path);}
  finally{await rm(tmp,{force:true}).catch(()=>{});}
}
async function fetchOfficialNcm() {
  const allowedOrigin = new URL(NCM_OFFICIAL_URL).origin;
  const allowedPrefix = "/classif/api/publico/nomenclatura/";
  let currentUrl = NCM_OFFICIAL_URL;
  for (let hops = 0; hops <= 2; hops++) {
    const res = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(45000),
      headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.0" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hops === 2) throw Error("Redirecionamento oficial inválido.");
      const next = new URL(location, currentUrl);
      if (next.protocol !== "https:" || next.origin !== allowedOrigin || !next.pathname.startsWith(allowedPrefix)) {
        throw Error("Redirecionamento fora da origem oficial bloqueado.");
      }
      currentUrl = next.href;
      continue;
    }
    return res;
  }
  throw Error("Limite de redirecionamentos excedido.");
}

async function sync(){
  await mkdir(versions,{recursive:true,mode:0o700});
  const lockPath=join(root,"ncm-sync.lock");
  let lock;
  try{lock=await open(lockPath,"wx",0o600);}catch(e){if(e.code==="EEXIST")throw Error("Sincronização já iniciada. Se houve interrupção, confira o lock antes de removê-lo.");throw e;}
  try{
    const res=await fetchOfficialNcm();
    if(!res.ok||!res.body)throw Error("Fonte oficial indisponível: HTTP "+res.status);
    const type=res.headers.get("content-type")||"";
    if(!/^(application\/(json|octet-stream)|text\/plain)(?:;|$)/i.test(type))throw Error("Formato HTTP inesperado.");
    const reader=res.body.getReader(),chunks=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>NCM_MAX_BYTES)throw Error("Tabela acima do limite.");chunks.push(Buffer.from(value));}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    const bytes=Buffer.concat(chunks),catalog=parseNcmCatalog(parse(bytes));
    // Não promove uma resposta evidentemente parcial como tabela nacional.
    if(catalog.entries.length<1000)throw Error("Tabela nacional incompleta ou formato alterado.");
    const sha256=digest(bytes),file=join(versions,sha256+".json");
    try{const old=await bounded(file,NCM_MAX_BYTES);if(digest(old)!==sha256)throw Error("Versão local adulterada.");}
    catch(e){if(e.code!=="ENOENT")throw e;await atomic(file,bytes);}
    const snapshot={schemaVersion:1,sha256,source:NCM_OFFICIAL_URL,checkedAt:new Date().toISOString(),count:catalog.entries.length};
    await atomic(pointer,JSON.stringify(snapshot,null,2));
    return {...snapshot,published:catalog.published,act:catalog.act};
  }finally{await lock.close();await rm(lockPath,{force:true});}
}
async function load(){
  const snapshot=parse(await bounded(pointer,8192));
  if(snapshot.schemaVersion!==1||snapshot.source!==NCM_OFFICIAL_URL||!/^([a-f0-9]{64})$/.test(snapshot.sha256)||!Number.isFinite(Date.parse(snapshot.checkedAt)))throw Error("Manifesto local inválido.");
  const bytes=await bounded(join(versions,snapshot.sha256+".json"),NCM_MAX_BYTES);
  if(digest(bytes)!==snapshot.sha256)throw Error("Hash da versão local diverge.");
  const catalog=parseNcmCatalog(parse(bytes));
  if(catalog.entries.length<1000||catalog.entries.length!==snapshot.count)throw Error("Quantidade de códigos diverge.");
  return {snapshot,catalog};
}
async function main(){
  const [cmd,arg]=process.argv.slice(2);
  if(cmd==="sync-ncm")return sync();
  if(!["status","catalog","lookup","audit"].includes(cmd))throw Error("Uso: sync-ncm | status | lookup <NCM ou descrição> | audit <arquivo JSON>");
  const {snapshot,catalog}=await load();
  if(cmd==="catalog")return {snapshot,catalog};
  if(cmd==="status")return {...snapshot,published:catalog.published,act:catalog.act,ageHours:Math.max(0,(Date.now()-Date.parse(snapshot.checkedAt))/3600000)};
  if(!arg)throw Error("Informe o parâmetro da consulta.");
  if(cmd==="lookup")return {reference:snapshot,results:searchNcm(catalog,arg),notice:"Tabela observada na data indicada; não certifica classificação."};
  return auditProducts(catalog,parse(await bounded(arg,32*1024*1024)),snapshot);
}
try{console.log(JSON.stringify(await main(),null,2));}
catch(e){console.error("WDTECH Fiscal: "+(e instanceof Error?e.message:"Falha operacional"));process.exitCode=1;}
