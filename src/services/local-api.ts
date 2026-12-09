export type HealthInfo = {
  ok: boolean;
  app: string;
  subtitle: string;
  slogan: string;
  version: string;
  commit: string;
  ansgWriteEnabled: boolean;
  configured: boolean;
  companyName: string;
  companyId: string;
  ncmAvailable: boolean;
};

export type LocalSession = {
  operatorName: string;
  role: "leitura" | "auditoria" | "administrador";
  permissions: {
    readAnsg: boolean;
    syncOfficialTables: boolean;
    runAudit: boolean;
    configureConnection: boolean;
    writeAnsg: boolean;
  };
  ansgWritePolicy: string;
};

export type ConnectionConfig = {
  host: string;
  port: number;
  database: string;
  user: string;
  sslMode: "disable" | "prefer" | "require";
  companyId: string;
  companyName: string;
  companyCnpj: string;
  updatedAt: string | null;
  hasSavedPassword: boolean;
};

export type AnsgCompany = {
  id: string;
  razao: string;
  fantasia: string;
  nome: string;
  cnpj: string;
  crt: number | null;
};

export type TestConnectionResult = {
  ok: boolean;
  readOnlyVerified: boolean;
  database: string;
  serverVersion: string;
  privilegedLogin: boolean;
  companies: AnsgCompany[];
};

export type AnsgDashboardData = {
  empresa: {
    id: string;
    razao: string;
    fantasia: string;
    cnpj: string;
    crt: number | null;
  };
  indicadores: {
    totalAtivos: number;
    comNcm: number;
    semNcm: number;
    comEan: number;
    semEan: number;
    comCest: number;
    semCest: number;
    comIbsCbs: number;
    semIbsCbs: number;
    totalGrades: number;
  };
};

export type ProductDivergence = {
  campo: string;
  severidade: "alta" | "media" | "baixa";
  mensagem: string;
};

export type AnsgProduct = {
  id: string;
  descricao: string;
  cdAuxiliar: string;
  ean: string;
  eans?: string[];
  situacao: string;
  ncm: string;
  ncmDescricaoErp: string;
  ncmValidaErp: boolean;
  ncmOficial: {
    code: string;
    description: string;
    validFrom: string;
    validTo: string;
    act: string;
  } | null;
  ncmStatus: "ausente" | "formato_invalido" | "nao_verificado" | "consta_na_referencia" | "nao_consta_na_referencia";
  cest: string;
  cestDescricao: string;
  gradeId: string;
  gradeSigla: string;
  gradeDescricao: string;
  cstIbsCbs: string;
  cClassTrib: string;
  gtinStatus: string;
  rtcStatus: string;
  divergencias: ProductDivergence[];
  autorizaEscrita: false;
};

export type ProductSearchResult = {
  total: number;
  page: number;
  pageSize: number;
  items: AnsgProduct[];
};

export type NcmStatus = {
  available: boolean;
  sha256?: string;
  source: string;
  checkedAt?: string;
  count?: number;
  published?: string;
  act?: string;
  ageHours?: number;
  error?: string;
};

export type NcmSearchResult = {
  snapshot: {
    sha256: string;
    checkedAt: string;
    count: number;
    source: string;
  };
  published: string;
  act: string;
  results: Array<{
    code: string;
    description: string;
    validFrom: string;
    validTo: string;
    act: string;
  }>;
};

export type AuditLogEntry = {
  id: string;
  timestamp: string;
  level: string;
  category: string;
  action: string;
  status: string;
  actor: string;
  message: string;
  meta?: Record<string, unknown>;
};

export type AuditBatchResult = {
  schemaVersion: number;
  reference: {
    sha256: string;
    checkedAt: string;
    count: number;
    published: string;
    act: string;
  };
  notice: string;
  total: number;
  totalEmpresa: number;
  page: number;
  pageSize: number;
  rows: Array<{
    id: string;
    description: string;
    cadastro: { ncm: string; gtin: string; cest: string; cst: string; cClassTrib: string };
    ncm: { status: string; reference: { code: string; description: string; validFrom: string; validTo: string; act: string } | null };
    cest: { status: string };
    gtin: { status: string; identidade_confirmada: boolean };
    rtc: { status: string; enquadramento_confirmado: boolean };
    decisao: string;
    autoriza_escrita: false;
  }>;
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(body.error || `Falha na requisição (HTTP ${res.status}).`);
  }
  return body as T;
}

export const localApi = {
  health: () => requestJson<HealthInfo>("/api/health"),
  getSession: () => requestJson<LocalSession>("/api/session"),
  saveSession: (payload: { operatorName: string; role: LocalSession["role"] }) =>
    requestJson<LocalSession>("/api/session", { method: "POST", body: JSON.stringify(payload) }),
  getConfig: () => requestJson<ConnectionConfig>("/api/config"),
  testAnsg: (payload: {
    host: string;
    port: number;
    database: string;
    user: string;
    password?: string;
    useSavedPassword?: boolean;
    sslMode?: string;
  }) => requestJson<TestConnectionResult>("/api/ansg/test", { method: "POST", body: JSON.stringify(payload) }),
  saveConfig: (payload: {
    host: string;
    port: number;
    database: string;
    user: string;
    password?: string;
    sslMode?: string;
    companyId: string;
    companyName: string;
    companyCnpj?: string;
  }) => requestJson<{ ok: boolean; config: ConnectionConfig }>("/api/config/save", { method: "POST", body: JSON.stringify(payload) }),
  getDashboard: () => requestJson<AnsgDashboardData>("/api/ansg/dashboard"),
  searchProducts: (params: { q?: string; filter?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.filter) qs.set("filter", params.filter);
    if (params.page) qs.set("page", String(params.page));
    if (params.pageSize) qs.set("pageSize", String(params.pageSize));
    return requestJson<ProductSearchResult>(`/api/ansg/products?${qs.toString()}`);
  },
  getProductDetail: (id: string) => requestJson<AnsgProduct>(`/api/ansg/products/${encodeURIComponent(id)}`),
  searchCest: (q = "") => requestJson<{ items: Array<{ id: string; codigo: string; descricao: string }> }>(`/api/ansg/cest?q=${encodeURIComponent(q)}`),
  searchIbsCbs: (q = "", cst = "") =>
    requestJson<{
      available: boolean;
      csts: Array<{ id: string; cst: string; descricao: string; tributado: boolean; reducao: boolean; diferimento: boolean }>;
      classtribs: Array<{
        id: string;
        cst: string;
        classtrib: string;
        nome: string;
        descricao: string;
        lc214: string;
        reducaoIbs: number | null;
        reducaoCbs: number | null;
        inicioVigencia: string | null;
        fimVigencia: string | null;
      }>;
    }>(`/api/ansg/ibscbs?q=${encodeURIComponent(q)}&cst=${encodeURIComponent(cst)}`),
  getNcmStatus: () => requestJson<NcmStatus>("/api/fiscal/ncm/status"),
  syncNcm: () => requestJson<{ ok: boolean; snapshot: NcmSearchResult["snapshot"]; published: string; act: string }>("/api/fiscal/ncm/sync", { method: "POST" }),
  searchNcm: (q: string, limit = 50) =>
    requestJson<NcmSearchResult>(`/api/fiscal/ncm/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  runAuditBatch: (payload: { q?: string; filter?: string; page?: number; pageSize?: number }) =>
    requestJson<AuditBatchResult>("/api/fiscal/audit/batch", { method: "POST", body: JSON.stringify(payload) }),
  getLogs: (limit = 100) => requestJson<{ logs: AuditLogEntry[] }>(`/api/logs?limit=${limit}`),
};
