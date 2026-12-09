// Pesquisa de referência. Não concede autorização de escrita nem prova enquadramento.
export const NCM_OFFICIAL_URL = "https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json";
export const RTC_OFFICIAL_URL = "https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?AspxAutoDetectCookieSupport=1&tipoConteudo=%2FNJarYc9nus%3D";
export const NCM_MAX_BYTES = 16 * 1024 * 1024;
export type NcmEntry = { code: string; description: string; validFrom: string; validTo: string; act: string };
export type NcmCatalog = { published: string; act: string; entries: NcmEntry[] };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Estrutura de tabela inválida.");
  return value as Record<string, unknown>;
}
function required(value: unknown, max = 4096): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Campo obrigatório inválido.");
  return value.trim();
}
function dateBR(value: unknown): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(required(value, 10));
  if (!m) throw new Error("Data de vigência inválida.");
  const iso = m[3] + "-" + m[2] + "-" + m[1];
  const d = new Date(iso + "T00:00:00Z");
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error("Data de vigência inválida.");
  return iso;
}
export function parseNcmCatalog(input: unknown): NcmCatalog {
  const root = object(input);
  const published = required(root["Data_Ultima_Atualizacao_NCM"], 200);
  const act = required(root["Ato"], 500);
  const nomenclaturas = root["Nomenclaturas"];
  if (!Array.isArray(nomenclaturas) || !nomenclaturas.length || nomenclaturas.length > 50000) throw new Error("Lista Nomenclaturas inválida.");
  const entries: NcmEntry[] = [];
  const seen = new Set<string>();
  for (const raw of nomenclaturas) {
    const row = object(raw);
    const formatted = required(row["Codigo"], 20);
    if (!/^(?:\d{2}|\d{2}\.\d{2}|\d{4}\.\d{1,2}|\d{4}\.\d{2}\.\d{1,2}|\d{4,8})$/.test(formatted)) throw new Error("Código da nomenclatura inválido.");
    const code = formatted.replace(/\./g, "");
    if (code.length !== 8) continue; // capítulos e posições não são NCM completas
    const description = required(row["Descricao"]);
    const validFrom = dateBR(row["Data_Inicio"]), validTo = dateBR(row["Data_Fim"]);
    if (validTo < validFrom || seen.has(code)) throw new Error("Código duplicado ou vigência inconsistente.");
    seen.add(code);
    const rowAct = [row["Tipo_Ato_Ini"], row["Numero_Ato_Ini"], row["Ano_Ato_Ini"]]
      .map(v => typeof v === "string" ? v.trim() : "").filter(Boolean).join(" ");
    entries.push({ code, description, validFrom, validTo, act: rowAct || act });
  }
  if (!entries.length) throw new Error("A tabela não contém códigos NCM completos.");
  return { published, act, entries };
}
function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
}
export function searchNcm(catalog: NcmCatalog, query: string, limit = 50): NcmEntry[] {
  const q = query.trim();
  if (!q || q.length > 200 || !Number.isInteger(limit) || limit < 1 || limit > 100) return [];
  const numeric = /^[0-9.]+$/.test(q);
  const term = numeric ? q.replace(/\./g, "") : fold(q);
  if (!term) return [];
  return catalog.entries.filter(entry => numeric ? entry.code.startsWith(term) : fold(entry.description).includes(term)).slice(0, limit);
}
export function inspectFiscalCodes(gtin: string, cst: string, cClassTrib: string) {
  const g = gtin.trim(), c = cst.trim(), t = cClassTrib.trim();
  let barcode: "ausente" | "formato_invalido" | "digito_invalido" | "digito_valido" = "ausente";
  if (g) {
    if (!/^(?:\d{8}|\d{12,14})$/.test(g) || /^0+$/.test(g)) barcode = "formato_invalido";
    else {
      let sum = 0;
      for (let i = g.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(g[i]) * w;
      barcode = (10 - sum % 10) % 10 === Number(g.at(-1)) ? "digito_valido" : "digito_invalido";
    }
  }
  const rtc: "ausente" | "incompleto_ou_invalido" | "prefixo_compativel" | "prefixo_incompativel" = !c && !t ? "ausente" : !/^\d{3}$/.test(c) || !/^\d{6}$/.test(t) ? "incompleto_ou_invalido" : t.startsWith(c) ? "prefixo_compativel" : "prefixo_incompativel";
  return { barcode, rtc };
}
