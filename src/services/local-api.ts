export type HealthInfo = {
  ok: boolean;
  app: string;
  subtitle: string;
  slogan: string;
  version: string;
  commit: string;
  ansgWriteEnabled: boolean;
  configured: boolean;
  connected: boolean;
  companyRazaoSocial: string;
  companyCnpj: string;
  companyName: string;
  companyId: string;
  ncmAvailable: boolean;
};

export type AppUpdateStatus = {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  canAutoApply?: boolean;
  message?: string | null;
  downloadUrl: string | null;
  packageName?: string | null;
  packageUrl?: string | null;
  packageSize?: number | null;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string | null;
  assetSize?: number | null;
  checkedAt?: string | null;
  repository?: string;
  errorReason?: string | null;
  noStableRelease?: boolean;
  checkFailed?: boolean;
};

export type InAppUpdateJob = {
  id: string;
  status: "running" | "restarting" | "failed";
  stage: "checking" | "downloading" | "verifying" | "extracting" | "applying" | "restarting" | "failed";
  stageLabel: string;
  progress: number;
  currentVersion: string;
  targetVersion: string | null;
  downloadedBytes: number;
  totalBytes: number;
  sha256: string | null;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
};

export type InAppUpdateStatusResponse = {
  job: InAppUpdateJob | null;
  lastResult: {
    ok: boolean;
    rolledBack?: boolean;
    version: string;
    appliedAt: string;
    error?: string;
    message?: string;
  } | null;
};

export type LocalSession = {
  operatorName: string;
  role: "administrador" | "analista_fiscal" | "aprovador_fiscal" | "operador_autorizado" | "auditor";
  roleLabel?: string;
  permissions: {
    readAnsg: boolean;
    syncOfficialTables: boolean;
    runAudit: boolean;
    createProposal?: boolean;
    approveProposal?: boolean;
    executeUpdate?: boolean;
    requestRevert?: boolean;
    configureConnection: boolean;
    manageUsers?: boolean;
    viewHistory?: boolean;
    exportReports?: boolean;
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

function getConnectorBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem("wdtech.connector.url");
    if (saved && /^https?:\/\//i.test(saved.trim())) {
      return saved.trim().replace(/\/+$/, "");
    }
  } catch {
    // ignore
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.["VITE_CONNECTOR_URL"];
  return envUrl ? envUrl.trim().replace(/\/+$/, "") : "";
}

function getConnectorToken(): string {
  try {
    return (window.localStorage.getItem("wdtech.connector.token") || "").trim();
  } catch {
    return "";
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const base = getConnectorBaseUrl();
  const fullUrl = base && url.startsWith("/") ? `${base}${url}` : url;
  const token = getConnectorToken();
  const res = await fetch(fullUrl, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      ...(token ? { "x-wdtech-connector-token": token } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; authRequired?: boolean } & T;
  if (!res.ok) {
    if (res.status === 401 && body.authRequired && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("wdtech:auth-required"));
    }
    throw new Error(body.error || `Falha na requisição (HTTP ${res.status}).`);
  }
  return body as T;
}

export type OfficialSourceStatus = {
  id: string;
  name: string;
  authority: string;
  url: string;
  format: string;
  access: string;
  integrated: boolean;
  availability: "disponivel" | "indisponivel" | "requer_credenciamento" | "sem_api_publica";
  httpStatus: number | null;
  latencyMs: number | null;
  checkedAt: string;
  notes: string;
  error?: string;
};

export type NcmHierarchyNode = {
  code: string;
  formatted: string;
  level: string;
  description: string;
  validFrom: string;
  validTo: string;
  act: string;
};

export type NcmVersionItem = {
  sha256: string;
  active: boolean;
  published: string;
  act: string;
  count: number;
  sizeBytes: number;
  savedAt: string;
};

export type OfficialRtcInspection = {
  status: string;
  reason: string;
  engine?: "regular" | "simples" | null;
  simulatedData?: boolean;
  referenceDate?: string;
  ncmInfo?: { tributadoPeloImpostoSeletivo: boolean; temAliquotaAdValorem?: boolean; temAliquotaAdRem?: boolean; aliquotaAdValorem?: number; aliquotaAdRem?: number };
  classification?: { codigo: string; descricao?: string; descricaoTratamentoTributario?: string; percentualReducaoCbs?: number; percentualReducaoIbsUf?: number; percentualReducaoIbsMun?: number } | null;
  activities?: Array<{ codigo?: string; descricao?: string; disponivel?: boolean }> | null;
};
export type OfficialRtcOperation = {
  referenceDate: string; documentType: "55" | "65"; ncm: string; cst: string; cClassTrib: string;
  baseCalculo: string; uf?: string; municipio?: string; quantidade?: string; unidade?: string;
  aliquotasNominais?: { cbs: string; ibsEstadual: string; ibsMunicipal: string; impostoSeletivo?: { adValorem?: string; adRem?: string } };
  impostoSeletivo?: { cst: string; cClassTrib: string; baseCalculo: string; quantidade: string; unidade: string; impostoInformado: string };
  cAtivSN?: string; pIBSSN?: string; pCBSSN?: string; valorImpostoSeletivo?: string;
};
export type OfficialRtcCalculation = { engine: string; status: string; items: unknown[]; total?: unknown; simulatedData?: boolean; reason?: string };
export type OfficialRtcXmlOperation = OfficialRtcOperation & { regime: string };
export type OfficialRtcErrorDescription = { codigo: string; titulo: string; descricao: string };
export type OfficialRtcLegalBasis = {
  codigoClassificacaoTributaria?: string;
  descricaoClassificacaoTributaria?: string;
  codigoSituacaoTributaria?: string;
  descricaoSituacaoTributaria?: string;
  conjuntoTributo?: string;
  texto?: string;
  textoCurto?: string;
  referenciaNormativa?: string;
};
export type OfficialRtcReferenceRate = { aliquotaReferencia?: number | string; aliquotaPropria?: number | string; formaAplicacao?: string };
export type OfficialRtcReferenceRates = {
  referenceDate: string;
  uniao: { available: boolean; value: OfficialRtcReferenceRate | null; error?: string; status?: number | null };
  uf: { available: boolean; value: OfficialRtcReferenceRate | null; error?: string; status?: number | null };
  municipio: { available: boolean; value: OfficialRtcReferenceRate | null; error?: string; status?: number | null };
  warnings: string[];
};
export type OfficialRtcXmlType = { nome: string; mnemonico: string; versaoNotaTecnica: string };
export type OfficialRtcXmlResult = { documentType: string; xml: string; simulatedData: false; version?: string | null; calculation: unknown };
export type OfficialRtcXmlValidation = { valid: boolean; documentType: string; subtype: string; simulatedData: boolean; version?: string | null };
export type MitAnalysisResult = {
  produto: {
    id: string;
    descricao: string;
    ean: string;
    marca: string;
    fabricante: string;
    unidade: string;
    ncmAtual: string;
    cestAtual: string;
    cstAtual: string;
    csosnAtual: string;
    cstIbsCbsAtual: string;
    cClassTribAtual: string;
  };
  referenceDate: string;
  classificacao:
    | "referencia_oficial_localizada"
    | "divergencia_identificada"
    | "cadastro_incompleto"
    | "multiplos_enquadramentos"
    | "fonte_indisponivel"
    | "revisao_especializada"
    | "validada_regra_aprovada";
  classificacaoLabel: string;
  ncmOficial: { code: string; description: string; validFrom: string; validTo: string; act: string } | null;
  ncmHierarchy: NcmHierarchyNode[];
  ncmCandidatesByDescription: Array<{ code: string; description: string; validFrom: string; validTo: string; act: string }>;
  ncmSnapshot: { sha256: string; checkedAt: string; count: number } | null;
  gtin: { raw: string; status: string; type: string | null; validCheckDigit: boolean; identityConfirmed: boolean; note: string };
  cest: {
    ncm: string;
    candidates: Array<{
      cest: string;
      formatted: string;
      segmentCode: string;
      segmentName: string;
      description: string;
      act: string;
      source: string;
    }>;
    multipleMatches: boolean;
    legalNotice: string;
  };
  ibsCbs: {
    cstIbsCbs: string;
    cClassTrib: string;
    ibsEstadual: { aliquota: number | null; status: string };
    ibsMunicipal: { aliquota: number | null; status: string };
    cbs: { aliquota: number | null; status: string };
    reducaoAliquota: { ibsPercentual: number | null; cbsPercentual: number | null; fundamento: string | null };
    aliquotaZero: boolean | null;
    imunidade: boolean | null;
    suspensao: boolean | null;
    diferimento: boolean | null;
    creditoPresumido: boolean | null;
    regimeDiferenciado: string | null;
    impostoSeletivo: { aplicavel: boolean | null; fundamento: string | null };
    aviso: string;
  };
  comparativo: Array<{
    campo: string;
    atualAnsg: string;
    encontrado: string;
    divergencia: string;
    fundamentoLegal: string;
    fonteOficial: string;
    vigencia: string;
    situacaoValidacao: string;
  }>;
  officialRtc?: OfficialRtcInspection | null;
  matchedProducts?: Array<{ id: string; descricao: string; ean: string; ncm: string; cest: string }>;
  contextoEmpresa?: {
    cnpj: string;
    razaoSocial: string;
    uf: string;
    municipio: string;
    regimeTributario: string;
    cnaePrincipal: { codigo: string; descricao: string } | null;
    cnaesSecundariosCount: number;
    aviso: string;
  } | null;
  autorizaEscritaAnsg: false;
  avisoConformidade: string;
};

export type MassAuditJobView = {
  id: string;
  companyId: string;
  status: "running" | "completed" | "cancelled" | "failed";
  startedAt: string;
  finishedAt: string | null;
  elapsedMs?: number;
  error: string | null;
  progress: number;
  context?: {
    regimeId: string | null;
    regimeLabel: string | null;
    referenceDate: string;
  } | null;
  reference: { sha256: string; checkedAt: string; count: number; published: string; act: string } | null;
  metrics: {
    totalProdutos: number;
    produtosAnalisados: number;
    conformes?: number;
    revisaoEspecializada?: number;
    semNcm: number;
    ncmFormatoInvalido: number;
    ncmNaoLocalizado: number;
    ncmInvalidaErp?: number;
    eanInvalido: number;
    semEan?: number;
    cestPendente: number;
    cobertosIbsCbs?: number;
    semIbsCbs?: number;
    isCandidatos?: number;
    classificacaoInsuficiente: number;
    divergenciasIdentificadas: number;
    aguardandoRevisao: number;
  };
  filteredTotal: number;
  page: number;
  pageSize: number;
  items: Array<{
    id: string;
    descricao: string;
    ean: string;
    ncm: string;
    ncmOficialDesc: string;
    cest: string;
    cstIbsCbs?: string;
    cClassTrib?: string;
    origemIbsCbs?: string;
    status: string;
    flags: string[];
    problemas?: string[];
  }>;
};

export type ReformaOverview = {
  legalBase: Array<{
    id: string;
    norma: string;
    publicacao: string;
    vigencia: string;
    orgao: string;
    url: string;
    resumo: string;
  }>;
  schedule: Array<{
    periodo: string;
    startYear: number;
    endYear: number;
    fase: string;
    tipoAliquota: string;
    cbsTestePercentual: number | null;
    ibsEstadualTestePercentual: number | null;
    ibsMunicipalTestePercentual: number | null;
    icmsIssReducaoPercentual: number;
    pisCofinsExtinto: boolean;
    impostoSeletivoAtivo: boolean;
    regras: string;
  }>;
  treatments: Array<{
    id: string;
    nome: string;
    cstTipico: string;
    fundamento: string;
    condicoes: string;
    excecoes: string;
  }>;
  segments: Array<{
    id: string;
    nome: string;
    anexos: string[];
    alerta: string;
  }>;
  regimes: Array<{
    id: string;
    nome: string;
    recolheIbsCbsForaDas: boolean;
    observacao: string;
  }>;
  rtcStatus: {
    available: boolean;
    sha256?: string;
    source?: string;
    version?: string;
    publishedAt?: string;
    checkedAt?: string;
    cstCount: number;
    cClassTribCount: number;
    totalCount: number;
    message?: string;
  };
};

export type TaxSimulationResult = {
  bloqueado: boolean;
  pendencias: string[];
  referenceDate: string;
  stage: ReformaOverview["schedule"][number];
  regime: ReformaOverview["regimes"][number];
  cstIbsCbs: string;
  cClassTrib: string;
  fundamentoLegal: string;
  avisoSimulacao?: string;
  resultado: {
    valorBruto: string;
    desconto: string;
    acrescimos: string;
    baseCalculo: string;
    aliquotaEfetivaIbsEstadual: string;
    aliquotaEfetivaIbsMunicipal: string;
    aliquotaEfetivaCbs: string;
    valorIbsEstadual: string;
    valorIbsMunicipal: string;
    valorCbs: string;
    valorDiferido: string;
    valorCreditoPresumido: string;
    totalTributosIbsCbs: string;
    valorTotalComTributos: string;
  } | null;
};

export type AnsgCatalogMap = {
  database: string;
  inspectedAt: string;
  readOnly: boolean;
  totalColumnsMapped: number;
  totalTriggersFound: number;
  domains: Array<{
    domain: string;
    availableInAnsg: boolean;
    matchedCount: number;
    sampleFields: Array<{ table: string; column: string; type: string }>;
  }>;
  missingDomains: string[];
  notice: string;
};

export type CentralSummary = {
  tables: {
    totalMonitoradas: number;
    operacionais: number;
    atualizadas: number;
    pendentes: number;
    rows: Array<{
      id: string;
      nome: string;
      fonte: string;
      url: string;
      tipo: string;
      tributo: string;
      frequenciaPadrao: string;
      versaoAtual: string;
      ultimaConsulta: string | null;
      ultimaAtualizacao: string | null;
      quantidadeRegistros: number;
      sha256: string | null;
      situacao: string;
      operacional: boolean;
    }>;
  };
  updateConfig: {
    autoUpdateEnabled: boolean;
    dailyTime: string;
    checkOnStartup: boolean;
    runWithWindows: boolean;
    timeoutMs: number;
    notificationsEnabled: boolean;
    retentionPolicy: string;
    dataDir: string;
    enabledSources: string[];
    lastRunAt: string | null;
    nextRunAt: string | null;
  };
  notificationsUnread: number;
  normativasTotal: number;
  normativasAguardandoRevisao: number;
};

export type UpdateRunView = {
  id: string;
  status: "running" | "completed" | "completed_with_errors" | "cancelled";
  startedAt: string;
  finishedAt: string | null;
  totalSteps: number;
  completedSteps: number;
  progress: number;
  currentTarget: string | null;
  results: Array<{ target: string; status: string; count: number; detail: string; durationMs: number }>;
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  priority: "alta" | "media" | "baixa";
  tributo: string;
  companyId: string;
  read: boolean;
  createdAt: string;
};

export type DigitalLibraryItem = {
  id: string;
  tipo: string;
  norma: string;
  orgao: string;
  publicacao: string;
  vigencia: string;
  vigenciaEstado: string;
  tributo: string;
  url: string | null;
  resumo: string;
  ncms: string[];
  cests: string[];
  sha256?: string;
  revisaoHumanaObrigatoria: boolean;
};

export type FiscalProposal = {
  id: string;
  companyId: string;
  productId: string;
  productDescription: string;
  ean: string;
  changes: Array<{ field: string; table: string; beforeValue: string; afterValue: string }>;
  sharedGroupImpact: string[];
  legalBasis: string;
  source: string;
  ruleVersion: string;
  effectiveDate: string;
  status: string;
  proposalHash: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approval: { approvalId: string; approvedBy: string; approvedAt: string; boundProposalHash: string } | null;
  rejectionReason: string | null;
  executionId: string | null;
};

export type BackupRecordView = {
  executionId: string;
  companyId: string;
  approvalId: string;
  actor: string;
  legalBasis: string;
  ruleVersion: string;
  operationType: string;
  createdAt: string;
  recordCount: number;
  sha256: string;
  integrityValid: boolean;
};

export type SystemDiagnostics = {
  checkedAt: string;
  appVersion: string;
  mitVersion: string;
  auxiliaryDbVersion: string;
  commit: string;
  backendStatus: string;
  writeMode: string;
  erpWriteEnabled: boolean;
  connection: {
    host: string;
    port: number;
    database: string;
    user: string;
    hasSavedPassword: boolean;
    companyId: string;
    companyName: string;
  };
  session: {
    operatorName: string;
    role: string;
    roleLabel: string;
    permissions: Record<string, boolean | string>;
  };
  disk: { ok: boolean; freeMB: number | null; totalMB: number | null };
  backups: { total: number; corrupted: number };
  tables: { totalMonitoradas: number; operacionais: number; atualizadas: number; ncmCount: number; rtcCount: number };
  sources: { total: number; available: number; unavailable: number };
  lastUpdateAt: string | null;
  nextUpdateAt: string | null;
  recentErrors: Array<{ id: string; timestamp: string; action: string; message: string }>;
  checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
  overallHealthy: boolean;
};

export const localApi = {
  health: () => requestJson<HealthInfo>("/api/health"),
  getAppUpdate: (force = false) => requestJson<AppUpdateStatus>(force ? "/api/app-update?force=1" : "/api/app-update"),
  applyAppUpdate: () => requestJson<InAppUpdateJob>("/api/app-update/apply", { method: "POST" }),
  getAppUpdateStatus: () => requestJson<InAppUpdateStatusResponse>("/api/app-update/status"),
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
  getOfficialSources: (refresh = false) =>
    requestJson<{ checkedAt: string; cached: boolean; sources: OfficialSourceStatus[] }>(
      `/api/sources${refresh ? "?refresh=1" : ""}`,
    ),
  getNcmHierarchy: (code: string) =>
    requestJson<{ code: string; levels: NcmHierarchyNode[] }>(`/api/fiscal/ncm/hierarchy?code=${encodeURIComponent(code)}`),
  getNcmVersions: () => requestJson<{ versions: NcmVersionItem[] }>("/api/fiscal/ncm/versions"),
  diffNcmVersions: (base: string, target: string) =>
    requestJson<{
      summary: { added: number; removed: number; changed: number };
      notice: string;
      added: Array<{ code: string; description: string }>;
      removed: Array<{ code: string; description: string }>;
      changed: Array<{ code: string; before: { description: string }; after: { description: string } }>;
    }>(`/api/fiscal/ncm/diff?base=${encodeURIComponent(base)}&target=${encodeURIComponent(target)}`),
  lookupCest: (ncm: string) =>
    requestJson<{
      ncm: string;
      candidates: MitAnalysisResult["cest"]["candidates"];
      multipleMatches: boolean;
      legalNotice: string;
      segments: Record<string, string>;
      localCatalog: { count: number; act: string; importedAt: string; sha256: string } | null;
    }>(`/api/fiscal/cest/lookup?ncm=${encodeURIComponent(ncm)}`),
  getOfficialRtcStatus: () => requestJson<Record<"regular" | "simples", { available: boolean; version?: unknown; error?: string }>>("/api/rtc/official/status"),
  inspectOfficialRtc: (payload: Pick<OfficialRtcOperation, "ncm" | "cst" | "cClassTrib" | "referenceDate" | "documentType"> & { cAtivSN?: string; anexos?: string }) => requestJson<OfficialRtcInspection>("/api/rtc/official/inspect", { method: "POST", body: JSON.stringify(payload) }),
  getOfficialRtcCandidates: (payload: { ncm: string; referenceDate: string; documentType: "55" | "65"; cst?: string; query?: string }) =>
    requestJson<{ items: Array<{codigo:string;cst:string;descricao?:string;descricaoTratamentoTributario?:string}>; truncated:boolean; failed:number; reason:string }>("/api/rtc/official/candidates", { method: "POST", body: JSON.stringify(payload) }),
  calculateOfficialRtc: (payload: OfficialRtcOperation) => requestJson<OfficialRtcCalculation>("/api/rtc/official/calculate", { method: "POST", body: JSON.stringify(payload) }),
  getOfficialRtcError: (engine: "regular" | "simples", code: string) =>
    requestJson<OfficialRtcErrorDescription>(`/api/rtc/official/error?engine=${encodeURIComponent(engine)}&code=${encodeURIComponent(code)}`),
  getOfficialRtcLegalBases: (referenceDate: string) =>
    requestJson<{ referenceDate: string; items: OfficialRtcLegalBasis[]; simulatedData: boolean; version?: string | null }>(`/api/rtc/official/legal-bases?referenceDate=${encodeURIComponent(referenceDate)}`),
  getOfficialRtcReferenceRates: (payload: { referenceDate: string; ufCode?: string; municipalityCode?: string }) => {
    const query = new URLSearchParams({ referenceDate: payload.referenceDate });
    if (payload.ufCode) query.set("ufCode", payload.ufCode);
    if (payload.municipalityCode) query.set("municipalityCode", payload.municipalityCode);
    return requestJson<OfficialRtcReferenceRates>(`/api/rtc/official/reference-rates?${query.toString()}`);
  },
  calculateOfficialRtcUnifiedBase: (payload: { kind: "nf-e" | "nfse"; payload: Record<string, unknown> }) =>
    requestJson<Record<string, unknown> & { simulatedData?: boolean; version?: string | null }>("/api/rtc/official/base-unified", { method: "POST", body: JSON.stringify(payload) }),
  getOfficialRtcXmlTypes: (action: "generate" | "validate" = "generate") =>
    requestJson<OfficialRtcXmlType[]>(`/api/rtc/official/xml/types?action=${action}`),
  generateOfficialRtcXml: (payload: OfficialRtcXmlOperation) =>
    requestJson<OfficialRtcXmlResult>("/api/rtc/official/xml/generate", { method: "POST", body: JSON.stringify(payload) }),
  validateOfficialRtcXml: (payload: { xml: string; documentType: string; subtype: "grupo" | "nota" }) =>
    requestJson<OfficialRtcXmlValidation>("/api/rtc/official/xml/validate", { method: "POST", body: JSON.stringify(payload) }),
  analyzeMit: (payload: { query?: string; product?: Record<string, unknown>; referenceDate?: string }) =>
    requestJson<MitAnalysisResult>("/api/mit/analyze", { method: "POST", body: JSON.stringify(payload) }),
  startMassAudit: (referenceDate?: string) => requestJson<{ id: string; status: string; companyId: string }>("/api/audit/jobs", { method: "POST", body: JSON.stringify({ referenceDate }) }),
  getMassAuditJob: (id: string, params: { filter?: string; q?: string; page?: number; pageSize?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.filter) qs.set("filter", params.filter);
    if (params.q) qs.set("q", params.q);
    if (params.page) qs.set("page", String(params.page));
    if (params.pageSize) qs.set("pageSize", String(params.pageSize));
    return requestJson<MassAuditJobView>(`/api/audit/jobs/${encodeURIComponent(id)}?${qs.toString()}`);
  },
  cancelMassAuditJob: (id: string) =>
    requestJson<{ id: string; status: string }>(`/api/audit/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  getLatestMassAudit: (params: { filter?: string; q?: string; page?: number; pageSize?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.filter) qs.set("filter", params.filter);
    if (params.q) qs.set("q", params.q);
    if (params.page) qs.set("page", String(params.page));
    if (params.pageSize) qs.set("pageSize", String(params.pageSize));
    return requestJson<{ available: boolean; job: MassAuditJobView | null }>(`/api/audit/latest?${qs.toString()}`);
  },
  getMassAuditExportUrl: (params: { jobId?: string; filter?: string; q?: string; format?: "csv" | "json" } = {}) => {
    const qs = new URLSearchParams();
    if (params.jobId) qs.set("jobId", params.jobId);
    if (params.filter) qs.set("filter", params.filter);
    if (params.q) qs.set("q", params.q);
    if (params.format) qs.set("format", params.format);
    const base = getConnectorBaseUrl();
    const path = `/api/audit/export?${qs.toString()}`;
    return base ? `${base}${path}` : path;
  },
  getReformaOverview: () => requestJson<ReformaOverview>("/api/reforma/overview"),
  getRtcCatalog: (params: { q?: string; cst?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.cst) qs.set("cst", params.cst);
    return requestJson<{
      available: boolean;
      snapshot: {
        sha256: string;
        source: string;
        sourceOrigin?: string;
        version: string;
        versionDescription?: string;
        publishedAt: string;
        checkedAt: string;
        cstCount: number;
        cClassTribCount: number;
        totalCount: number;
      } | null;
      autoSync: {
        enabled: boolean;
        dailyTime: string;
        nextRunAt: string | null;
        lastRunAt: string | null;
      } | null;
      csts: Array<{
        cst: string;
        descricao: string;
        indGIbsCbs: boolean;
        indGIbsCbsMono: boolean;
        indGRed: boolean;
        indGDif: boolean;
        indGCredPres: boolean;
        validFrom: string;
        validTo: string;
      }>;
      classtribs: Array<{
        cst: string;
        cClassTrib: string;
        nome: string;
        descricao: string;
        lc214: string;
        fundamentoTexto?: string | null;
        tipoAliquota: string;
        reducaoIbs: number | null;
        reducaoIbsMun?: number | null;
        reducaoCbs: number | null;
        nomenclatura?: string | null;
        anexo: string | null;
        indNfe: boolean;
        indNfce: boolean;
        updatedAt?: string | null;
      }>;
      totalClassTribs: number;
    }>(`/api/rtc/catalog?${qs.toString()}`);
  },
  syncRtcOfficial: (referenceDate?: string) =>
    requestJson<{
      ok: boolean;
      origin: "rfb_online" | "rfb_local_fallback";
      fallbackUsed: boolean;
      version: string;
      publishedAt: string;
      description: string;
      snapshot: ReformaOverview["rtcStatus"];
      diff: {
        changed: boolean;
        initialSync: boolean;
        previousVersion: string | null;
        addedCsts: number;
        removedCsts: number;
        addedClassTribs: number;
        removedClassTribs: number;
        updatedClassTribs: number;
      };
    }>("/api/rtc/sync-official", {
      method: "POST",
      body: JSON.stringify(referenceDate ? { referenceDate } : {}),
    }),
  syncRtcFromAnsg: () =>
    requestJson<{ ok: boolean; snapshot: ReformaOverview["rtcStatus"] }>("/api/rtc/sync-ansg", { method: "POST" }),
  importRtcJson: (payload: Record<string, unknown>) =>
    requestJson<{ ok: boolean; snapshot: ReformaOverview["rtcStatus"] }>("/api/rtc/import", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  simulateReforma: (payload: Record<string, unknown>) =>
    requestJson<TaxSimulationResult>("/api/reforma/simulate", { method: "POST", body: JSON.stringify(payload) }),
  getAnsgCatalog: () => requestJson<AnsgCatalogMap>("/api/ansg/catalog"),
  getCentralSummary: () => requestJson<CentralSummary>("/api/central/summary"),
  saveUpdateConfig: (payload: Record<string, unknown>) =>
    requestJson<CentralSummary["updateConfig"]>("/api/central/update-config", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  startCentralUpdate: (targets?: string[]) =>
    requestJson<{ id: string; status: string; totalSteps: number }>("/api/central/update/run", {
      method: "POST",
      body: JSON.stringify({ targets }),
    }),
  getCentralUpdateRun: (id: string) => requestJson<UpdateRunView>(`/api/central/update/${encodeURIComponent(id)}`),
  cancelCentralUpdateRun: (id: string) =>
    requestJson<UpdateRunView>(`/api/central/update/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  syncIbge: () =>
    requestJson<{ ok: boolean; snapshot: { count: number; version: string; sha256: string } }>("/api/central/ibge/sync", {
      method: "POST",
    }),
  getNotifications: (unreadOnly = false) =>
    requestJson<{ total: number; unreadCount: number; items: NotificationItem[] }>(
      `/api/notifications${unreadOnly ? "?unreadOnly=1" : ""}`,
    ),
  markNotificationsRead: (id = "ALL") =>
    requestJson<{ ok: boolean }>("/api/notifications/read", { method: "POST", body: JSON.stringify({ id }) }),
  searchLibrary: (params: { q?: string; ncm?: string; vigenciaEstado?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.ncm) qs.set("ncm", params.ncm);
    if (params.vigenciaEstado) qs.set("vigenciaEstado", params.vigenciaEstado);
    return requestJson<{ total: number; items: DigitalLibraryItem[] }>(`/api/library?${qs.toString()}`);
  },
  processNormative: (payload: { fileName: string; format: string; content: string }) =>
    requestJson<{
      id: string;
      normaIdentificada: string;
      ncms: string[];
      artigos: string[];
      vigenciaEstado: string;
      sha256: string;
    }>("/api/library/process", { method: "POST", body: JSON.stringify(payload) }),
  getProposals: (status = "todos") =>
    requestJson<{
      total: number;
      counts: Record<string, number>;
      items: FiscalProposal[];
      erpWriteEnabled: boolean;
      canCurrentUserExecute?: boolean;
      blockReasons?: string[];
    }>(`/api/proposals?status=${encodeURIComponent(status)}`),
  getGradeImpact: (productId: string) => requestJson<{idGradeTrib:string;sharedProductsCount:number;sharedCompaniesCount:number;isHomogeneousNcm:boolean;scopeHash:string;sharedSample:Array<{id_prod:string;descricao:string;ncm:string}>}|null>("/api/ansg/grade-impact",{method:"POST",body:JSON.stringify({productId})}),
  getNereusConfigTrib: (referenceDate?: string) =>
    requestJson<NereusConfigTribListResponse>(
      `/api/ansg/config-trib${referenceDate ? `?referenceDate=${encodeURIComponent(referenceDate)}` : ""}`,
    ),
  generateNereusConfigTrib: (payload: {
    modo: "NCM" | "PRODUTO" | "AMBOS";
    dryRun: boolean;
    atualizarGrades?: boolean;
    validarComRfb?: boolean;
    referenceDate?: string;
    regimeOverride?: string | null;
  }) =>
    requestJson<NereusConfigTribGenerateResponse>("/api/ansg/config-trib/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  startNereusConfigTribJob: (payload: {
    modo: "NCM" | "PRODUTO" | "AMBOS";
    dryRun: boolean;
    atualizarGrades?: boolean;
    validarComRfb?: boolean;
    referenceDate?: string;
    regimeOverride?: string | null;
  }) =>
    requestJson<NereusConfigTribJobView>("/api/ansg/config-trib/jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getNereusConfigTribJob: (jobId: string) =>
    requestJson<NereusConfigTribJobView>(`/api/ansg/config-trib/jobs/${encodeURIComponent(jobId)}`),
  createProposal: (payload: Record<string, unknown>) =>
    requestJson<FiscalProposal>("/api/proposals", { method: "POST", body: JSON.stringify(payload) }),
  approveProposal: (id: string) =>
    requestJson<FiscalProposal>(`/api/proposals/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  rejectProposal: (id: string, reason: string) =>
    requestJson<FiscalProposal>(`/api/proposals/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  simulateProposal: (id: string) =>
    requestJson<{ ok: boolean; dryRun: boolean; message: string; erpWriteEnabled: boolean }>(
      `/api/proposals/${encodeURIComponent(id)}/simulate`,
      { method: "POST" },
    ),
  applyProposal: (id: string) =>
    requestJson<{ ok: boolean; executionId?: string; message?: string }>(
      `/api/proposals/${encodeURIComponent(id)}/apply`,
      { method: "POST" },
    ),
  getBackups: () =>
    requestJson<{
      backups: BackupRecordView[];
      erpWriteEnabled: boolean;
      canCurrentUserExecute?: boolean;
      blockReasons?: string[];
    }>("/api/backups"),
  simulateRevert: (executionId: string) =>
    requestJson<{ ok: boolean; dryRun: boolean; conflicts?: unknown[]; message?: string }>(
      `/api/revert/${encodeURIComponent(executionId)}/simulate`,
      { method: "POST" },
    ),
  applyRevert: (executionId: string) =>
    requestJson<{ ok: boolean; dryRun: boolean; message?: string }>(
      `/api/revert/${encodeURIComponent(executionId)}/apply`,
      { method: "POST" },
    ),
  getDiagnostics: (checkSources = false) =>
    requestJson<SystemDiagnostics>(`/api/diagnostics${checkSources ? "?sources=1" : ""}`),
  getWritePolicy: () => requestJson<WritePolicyStatus>("/api/write-policy"),
  verifyPgBackup: (forceNew = false) =>
    requestJson<PgBackupVerification>("/api/write-policy/verify-backup", {
      method: "POST",
      body: JSON.stringify({ forceNew }),
    }),
  enableWritePolicy: () =>
    requestJson<{ ok: boolean; policy: WritePolicyStatus["policy"]; identity: WritePolicyStatus["liveIdentity"] }>(
      "/api/write-policy/enable",
      { method: "POST" },
    ),
  disableWritePolicy: () =>
    requestJson<{ ok: boolean; policy: WritePolicyStatus["policy"] }>("/api/write-policy/disable", {
      method: "POST",
    }),
  getCompanyProfile: () =>
    requestJson<{ available: boolean; profile: CompanyFiscalProfile | null }>("/api/company/profile"),
  confirmCompanyFiscalRegime: (payload: { regime: string; validFrom: string; validTo: string }) =>
    requestJson<{ ok: boolean; profile: CompanyFiscalProfile }>("/api/company/regime", { method: "POST", body: JSON.stringify(payload) }),
  syncCompanyProfile: () =>
    requestJson<{ ok: boolean; profile: CompanyFiscalProfile }>("/api/company/profile/sync", { method: "POST" }),
  searchCnae: (q: string, limit = 20) =>
    requestJson<CnaeSearchResponse>(`/api/cnae/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  getAuthMe: () => requestJson<AuthMeResponse>("/api/auth/me"),
  login: (username: string, password: string) =>
    requestJson<{ ok: boolean; user: AuthUser }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  bootstrapAdmin: (payload: { username: string; displayName: string; password: string }) =>
    requestJson<{ ok: boolean; user: AuthUser }>("/api/auth/bootstrap", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean; user: AuthUser }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  logout: () => requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  listAuthUsers: () => requestJson<{ users: AuthUserSummary[] }>("/api/auth/users"),
  createAuthUser: (payload: { username: string; displayName: string; password: string; role: LocalSession["role"] }) =>
    requestJson<{ ok: boolean; user: AuthUserSummary }>("/api/auth/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateAuthUser: (
    userId: string,
    payload: { displayName?: string; role?: LocalSession["role"]; active?: boolean; newPassword?: string },
  ) =>
    requestJson<{ ok: boolean; user: AuthUserSummary }>(`/api/auth/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getRemoteAccess: () => requestJson<RemoteAccessStatus>("/api/remote-access"),
  saveRemoteAccessConfig: (payload: { lanAccessEnabled?: boolean; requireAuth?: boolean; autoStartWindows?: boolean }) =>
    requestJson<{ ok: boolean; config: RemoteAccessStatus["config"]; autoStart: RemoteAccessStatus["autoStart"] }>(
      "/api/remote-access/config",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  startExternalTunnel: () =>
    requestJson<{ ok: boolean; tunnel: RemoteAccessStatus["tunnel"] }>("/api/remote-access/tunnel/start", {
      method: "POST",
    }),
  stopExternalTunnel: () =>
    requestJson<{ ok: boolean; tunnel: RemoteAccessStatus["tunnel"] }>("/api/remote-access/tunnel/stop", {
      method: "POST",
    }),
  getConnectorIdentity: () =>
    requestJson<{
      installationId: string;
      connectorLabel: string;
      connectorTokenPreview: string;
      allowedOrigins: string[];
      createdAt: string;
    }>("/api/connector/identity"),
  rotateConnectorToken: () =>
    requestJson<{ ok: boolean; installationId: string; connectorToken: string; connectorTokenPreview: string }>(
      "/api/connector/rotate-token",
      { method: "POST" },
    ),
  getProductShareImpact: (productId: string) =>
    requestJson<{ productId: string; companyId: string; sharedCompaniesCount: number; sharedCompanies: string[]; scopeHash: string }>(
      "/api/ansg/product-share-impact",
      { method: "POST", body: JSON.stringify({ productId }) },
    ),
  getNcmCorrectionPolicy: () => requestJson<{ policy: NcmPreflightPolicy }>("/api/ncm-correction/policy"),
  saveNcmCorrectionPolicy: (policy: Partial<NcmPreflightPolicy>) =>
    requestJson<{ ok: boolean; policy: NcmPreflightPolicy }>("/api/ncm-correction/policy", {
      method: "PUT",
      body: JSON.stringify({ policy }),
    }),
  getNcmCorrectionLatest: () => requestJson<NcmCorrectionLatestResponse>("/api/ncm-correction/latest"),
  startNcmCorrectionAnalysis: (payload: { productIds?: string[]; referenceDate?: string } = {}) =>
    requestJson<NcmAnalysisJobView>("/api/ncm-correction/jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getNcmCorrectionJob: (jobId: string) =>
    requestJson<NcmAnalysisJobView | NcmApplyJobView>(`/api/ncm-correction/jobs/${encodeURIComponent(jobId)}`),
  cancelNcmCorrectionJob: (jobId: string) =>
    requestJson<NcmAnalysisJobView | NcmApplyJobView>(`/api/ncm-correction/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    }),
  researchProductNcm: (payload: { productId: string; customQuery?: string; referenceDate?: string }) =>
    requestJson<NcmResearchResponse>("/api/ncm-correction/research", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  applyNcmCorrections: (payload: {
    items: Array<{
      productId: string;
      targetNcm: string;
      descricao?: string;
      categoria?: string;
      ean?: string;
      legalBasis?: string;
      allowCreateMissingNcm?: boolean;
      authorizedProductScope?: string;
      authorizedGradeScope?: string;
    }>;
    referenceDate?: string;
    dryRun?: boolean;
    operatorApproved: boolean;
    allowCreateMissingNcm?: boolean;
    saveAsApprovedRule?: boolean;
    applyIbsCbsAfter?: boolean;
  }) =>
    requestJson<NcmApplyJobView>("/api/ncm-correction/apply", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getApprovedNcmRules: () => requestJson<{ total: number; rules: ApprovedNcmRuleItem[] }>("/api/ncm-correction/rules"),
  getNcmCorrectionExportUrl: (format: "csv" | "json" = "csv") => {
    const base = getConnectorBaseUrl();
    const path = `/api/ncm-correction/export?format=${format}`;
    return base ? `${base}${path}` : path;
  },
  getDfeRules: (referenceDate?: string) =>
    requestJson<DfeRulesResponse>(
      `/api/dfe-rules${referenceDate ? `?referenceDate=${encodeURIComponent(referenceDate)}` : ""}`,
    ),
  calculateNt2026008: (payload: Nt2026008CalculationInput) =>
    requestJson<Nt2026008CalculationResult>("/api/dfe-rules/calculate-nt2026008", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getRecentDfeXmls: (limit = 15) =>
    requestJson<{ total: number; items: RecentDfeXmlItem[] }>(`/api/dfe-rules/recent-xmls?limit=${limit}`),
  auditDfeXml: (payload: { xml?: string; idXml?: string; referenceDate?: string }) =>
    requestJson<DfeXmlAuditResponse>("/api/dfe-rules/audit-xml", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  exitLocalApp: () => requestJson<{ ok: boolean; message?: string }>("/api/app/exit", { method: "POST" }),
  getCentralAvisos: (aba: AbaAvisoCentral = "abertos", q = "") => {
    const sp = new URLSearchParams({ aba });
    if (q.trim()) sp.set("q", q.trim());
    return requestJson<CentralAvisosResponse>(`/api/central-avisos?${sp.toString()}`);
  },
  updateCentralAvisoStatus: (id: string, payload: { situacao: "A" | "E" | "R"; obs?: string }) =>
    requestJson<{ sucesso: boolean; id: string; situacao: string; mensagem: string }>(
      `/api/central-avisos/${encodeURIComponent(id)}/status`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  revertCentralAviso: (id: string, dryRun = true) =>
    requestJson<ReverterAvisoPreview>(`/api/central-avisos/${encodeURIComponent(id)}/reverter`, {
      method: "POST",
      body: JSON.stringify({ dryRun }),
    }),
  getSaneamentoAuditoria: (motivo = "", q = "") => {
    const sp = new URLSearchParams();
    if (motivo) sp.set("motivo", motivo);
    if (q.trim()) sp.set("q", q.trim());
    const qs = sp.toString();
    return requestJson<SaneamentoAuditoriaResponse>(`/api/saneamento/auditoria${qs ? `?${qs}` : ""}`);
  },
  corrigirEanSaneamento: (payload: {
    acao: "LIMPAR_VAZIOS" | "MOVER_INTERNOS_AUXILIAR" | "APLICAR_SUGESTOES_COMPRA" | "EDITAR_INDIVIDUAL";
    dryRun?: boolean;
    idProdEan?: string;
    novoEan?: string;
    remover?: boolean;
    moverParaAuxiliar?: boolean;
  }) =>
    requestJson<SaneamentoAcaoResponse>("/api/saneamento/ean/corrigir", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  corrigirDivergenciasSaneamento: (payload: {
    acao: "CORRIGIR_BLOQUEADOS_NFCE" | "DEFINIR_PADRAO_EMPRESA" | "RESOLVER_NOMENCLATURA";
    dryRun?: boolean;
    cstDestino?: string;
    classtribDestino?: string;
    gradeIds?: string[];
    cst?: string;
    classtrib?: string;
  }) =>
    requestJson<SaneamentoAcaoResponse>("/api/saneamento/divergencias/corrigir", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: LocalSession["role"];
  roleLabel: string;
  permissions: LocalSession["permissions"];
  mustChangePassword: boolean;
};

export type AuthUserSummary = {
  id: string;
  username: string;
  displayName: string;
  role: LocalSession["role"];
  roleLabel: string;
  active: boolean;
  mustChangePassword?: boolean;
};

export type AuthMeResponse = {
  authenticated: boolean;
  requireAuth: boolean;
  needsBootstrap?: boolean;
  hasPendingPasswordChange?: boolean;
  externalAccessAllowed?: boolean;
  externalAccessBlockedReason?: string | null;
  isRemoteRequest: boolean;
  viaTunnel: boolean;
  user: AuthUser | null;
};

export type RemoteAccessStatus = {
  config: {
    lanAccessEnabled: boolean;
    requireAuth: boolean;
    externalTunnelEnabled: boolean;
    autoStartWindows: boolean;
    updatedAt: string | null;
  };
  network: {
    localhostUrl: string;
    primaryLanUrl: string | null;
    lan: Array<{ interface: string; ip: string; url: string }>;
  };
  tunnel: {
    status: "stopped" | "starting" | "running" | "error";
    publicUrl: string | null;
    startedAt: string | null;
    lastError: string | null;
  };
  cloudflaredAvailable: boolean;
  autoStart: { supported: boolean; enabled: boolean };
  activeSessions: number;
  externalAccessAllowed?: boolean;
  externalAccessBlockedReason?: string | null;
};

export type CompanyCnaeItem = {
  codigo: string;
  codigoFormatado: string;
  descricao: string;
  descricaoOficialIbge?: string;
  secao?: string | null;
  divisao?: string | null;
  grupo?: string | null;
  classe?: string | null;
};

export type CompanyFiscalProfile = {
  companyId: string;
  updatedAt: string;
  cnpj: string;
  cnpjFormatado: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacaoCadastral: string;
  uf: string;
  municipio: string;
  codigoMunicipioIbge: string;
  crtAnsg: string;
  opcaoPeloSimples: boolean | null;
  opcaoPeloMei: boolean | null;
  regimeTributario: { codigo: string; descricao: string; origem: string };
  fiscalContext?: { regime: string | null; source: string; confirmed: boolean; crt: string; cnpj: string };
  regimeConfirmations?: { regime: string; validFrom: string; validTo: string }[];
  cnaePrincipal: CompanyCnaeItem | null;
  cnaesSecundarios: CompanyCnaeItem[];
  fonteCnpj: string | null;
  fonteIbgeCnae: string | null;
  avisoSincronizacao: string | null;
};

export type CnaeSearchResponse = {
  source: string;
  fetchedAt: string;
  totalCatalog: number;
  totalMatches: number;
  items: CompanyCnaeItem[];
};

export type WritePolicyStatus = {
  policy: {
    enabled: boolean;
    authorizedFingerprint: string;
    authorizedClusterId: string;
    authorizedDatabase: string;
    authorizedCompanyId: string;
    enabledBy: string | null;
    enabledAt: string | null;
    verifiedBackupPath: string | null;
    verifiedBackupAt: string | null;
    verifiedBackupTocEntries: number;
    updatedAt: string | null;
  };
  liveIdentity: {
    host: string;
    port: number;
    database: string;
    oid: string;
    clusterId: string;
    serverVersion: string;
    fingerprint: string;
  } | null;
  latestBackup: {
    fileName: string;
    fullPath: string;
    sizeMB: number;
    mtime: string;
  } | null;
  identityMatches: boolean;
  backupValid?: boolean;
  effectiveWriteEnabled: boolean;
  canCurrentUserExecute?: boolean;
  blockReasons?: string[];
};

export type PgBackupVerification = {
  ok: boolean;
  dumpFile: string;
  sizeMB: number;
  mtime: string;
  tocEntries: number;
  restorableVerified: boolean;
};

export type NereusConfigTribItem = {
  id: string;
  descricao: string;
  ativo: boolean;
  tributo: string;
  cst: string;
  cstDescricao: string;
  classtrib: string;
  nomeClassTrib: string;
  lc214: string;
  reducaoIbs: number | null;
  reducaoCbs: number | null;
  qtdNcm: number;
  qtdProd: number;
  qtdTipoDcto: number;
  qtdDcto: number;
};

export type NereusRegimePolicy = {
  regimeId: string;
  regimeLabel: string;
  origem: string;
  confirmed: boolean;
  referenceDate: string;
  estrategia: "mei_dispensa" | "simples_2026_dispensa" | "simples_2027_das" | "regime_regular";
  estrategiaLabel: string;
  fundamentoLegal: string;
  explicacao: string;
  permiteAtualizarGrades: boolean;
  usaValidacaoNcmRfb: boolean;
};

export type NereusConfigTribListResponse = {
  total: number;
  totalGeral?: number;
  regimePolicy?: NereusRegimePolicy | null;
  resumo: {
    totalAtivos: number;
    comNcm: number;
    comEan: number;
    cobertosConfigTrib: number;
    gradesLinhasAtivas: number;
    gradesComIbsCbs: number;
  };
  configuracoes: NereusConfigTribItem[];
  erpWriteEnabled: boolean;
  canCurrentUserExecute?: boolean;
  blockReasons?: string[];
};

export type NereusConfigTribRuleSummary = {
  idConfigTrib: string | null;
  cst: string;
  cstDescricao: string;
  classtrib: string;
  nomeClassTrib: string;
  lc214: string;
  descricao: string;
  reducaoIbs: number | null;
  reducaoCbs: number | null;
  motivo: string;
  validadoRfb: boolean;
  qtdProdutos: number;
  qtdNcms: number;
  amostra: Array<{
    idProd: string;
    descricao: string;
    ean: string;
    ncm: string;
    cstAtual: string;
  }>;
};

export type NereusConfigTribGenerateResponse = {
  ok: boolean;
  simulacao: boolean;
  modo: "NCM" | "PRODUTO" | "AMBOS";
  referenceDate: string;
  regimePolicy?: NereusRegimePolicy;
  rfbValidacaoAtiva: boolean;
  paresValidadosRfb: number;
  totalProdutosAtivos: number;
  produtosElegiveisIbsCbs?: number;
  bloqueadosPorNcmCount?: number;
  bloqueadosPorNcmAmostra?: Array<{
    idProd: string;
    descricao: string;
    ean: string;
    ncm: string;
    motivo: string;
  }>;
  perfilEmpresa: {
    id: string;
    razao: string;
    fantasia: string;
    cnpj: string;
    crt: number;
    regime: string;
    simplesNacional: boolean;
  };
  configsCriadas: number;
  configsReutilizadas: number;
  configsDesativadas?: number;
  detalhesProdInseridos: number;
  detalhesNcmInseridos: number;
  gradesAtualizadas: number;
  cenariosGradeAtualizados: number;
  resumoRegras: NereusConfigTribRuleSummary[];
  mensagem: string;
};

export type NereusConfigTribJobView = {
  jobId: string;
  status: "running" | "completed" | "failed";
  dryRun: boolean;
  modo: "NCM" | "PRODUTO" | "AMBOS";
  percent: number;
  stage: string;
  detail: string;
  startedAt: string;
  finishedAt: string | null;
  elapsedMs: number;
  result: NereusConfigTribGenerateResponse | null;
  error: string | null;
};

export type NcmTreatmentLevel = "VALIDADO" | "CORRECAO_SEGURA" | "REVISAO_NECESSARIA" | "BLOQUEADO";

export type NcmPreflightPolicy = {
  schemaVersion: number;
  validateNcmBeforeIbsCbs: boolean;
  autoSyncOfficialNcm: boolean;
  autoResearchNcmSuggestions: boolean;
  allowBulkCorrectionWithApproval: boolean;
  consultEntryXmlDocuments: boolean;
  blockIbsCbsOnInvalidNcm: boolean;
  mandatoryBackupBeforeWrite: boolean;
  recordAuditHistory: boolean;
  revalidateAfterWrite: boolean;
};

export type NcmCandidateAlternative = {
  code: string;
  formatted?: string;
  description: string;
  validFrom: string;
  validTo: string;
  act?: string;
  hierarchy?: string[];
  source: string;
  evidenciaTipo?: string;
  inAnsg?: boolean;
};

export type NcmCorrectionItem = {
  productId: string;
  ean: string;
  descricao: string;
  categoria: string;
  marca?: string;
  fabricante?: string;
  unidade?: string;
  idNcmAtual: string | null;
  ncmAnterior?: string;
  ncmAtual: string;
  ncmSugerido: string;
  corrigidoEm?: string;
  descricaoOficialAtual: string;
  descricaoOficialSugerido: string;
  hierarquia?: string[];
  ncmAusenteAnsg: boolean;
  situacao: NcmTreatmentLevel;
  defects: string[];
  motivo: string;
  fundamentoLegal: string;
  evidencias: Array<{ tipo: string; auxiliar: boolean; valor: string; nota: string }>;
  alternativas: NcmCandidateAlternative[];
  liberadoParaIbsCbs: boolean;
  permiteCorrecaoMassa: boolean;
  sharedCompaniesCount?: number;
  idGradeTrib?: string;
  cstAtual: string;
  cClassTribAtual: string;
  cstSugerido: string;
  cClassTribSugerido: string;
};

export type NcmCorrectionSummary = {
  totalProdutos: number;
  produtosAnalisados: number;
  ncmsValidos: number;
  ncmsIncorretos: number;
  ncmsAusentes: number;
  correcoesIdentificadas: number;
  correcoesRealizadas: number;
  pendenciasRevisao: number;
  produtosBloqueados: number;
  produtosLiberadosIbsCbs: number;
};

export type NcmAnalysisSnapshot = {
  schemaVersion: number;
  companyId: string;
  referenceDate: string;
  analyzedAt: string;
  company: { id: string; razao: string; fantasia: string; cnpj: string; crt: number | null } | null;
  regimePolicy: NereusRegimePolicy | null;
  ncmTableStatus: NcmStatus | null;
  summary: NcmCorrectionSummary;
  items: NcmCorrectionItem[];
};

export type NcmCorrectionLatestResponse = {
  available: boolean;
  analysis: NcmAnalysisSnapshot | null;
  ncmTableStatus: NcmStatus;
  policy: NcmPreflightPolicy;
  erpWriteEnabled: boolean;
  canCurrentUserExecute: boolean;
  blockReasons: string[];
};

export type NcmAnalysisJobView = {
  jobId: string;
  type: "analysis";
  companyId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  percent: number;
  stage: string;
  detail: string;
  processed: number;
  total: number;
  startedAt: string;
  finishedAt: string | null;
  elapsedMs: number;
  company: NcmAnalysisSnapshot["company"];
  regimePolicy: NereusRegimePolicy | null;
  ncmTableStatus: NcmStatus | null;
  summary: NcmCorrectionSummary;
  items: NcmCorrectionItem[];
  error: string | null;
};

export type NcmApplyItemResult = {
  productId: string;
  ok: boolean;
  dryRun: boolean;
  beforeNcm?: string;
  afterNcm?: string;
  targetNcm?: string;
  officialDescription?: string;
  executionId?: string | null;
  postIbsCbs?: {
    elegivel: boolean;
    cst: string;
    cClassTrib: string;
    nomeClassTrib: string;
    reducaoIbs: number | null;
    reducaoCbs: number | null;
    fundamentoLegal: string;
  };
  ibsCbsExecution?: {
    status: string;
    executionId?: string | null;
    cst?: string;
    cClassTrib?: string;
    message: string;
  } | null;
  message?: string;
  error?: string;
};

export type NcmApplyJobView = {
  jobId: string;
  type: "apply";
  companyId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  percent: number;
  stage: string;
  detail: string;
  processed: number;
  total: number;
  succeeded: number;
  failed: number;
  startedAt: string;
  finishedAt: string | null;
  elapsedMs: number;
  result: {
    ok: boolean;
    dryRun: boolean;
    total: number;
    processed: number;
    succeeded: number;
    failed: number;
    ibsCbsUpdated: number;
    ibsCbsPendingApproval: number;
    results: NcmApplyItemResult[];
  } | null;
  error: string | null;
};

export type NcmResearchResponse = {
  product: NcmCorrectionItem;
  company: NcmAnalysisSnapshot["company"];
  regimePolicy: NereusRegimePolicy | null;
  xmlEvidence: { ncms: Array<{ ncm: string; count: number; lastDocDate: string; chaveNfe: string; xProd: string }> } | null;
};

export type ApprovedNcmRuleItem = {
  id: string;
  companyId: string;
  descricaoNormalizada: string;
  categoriaNormalizada: string;
  ean: string;
  targetNcm: string;
  officialDescription: string;
  legalBasis: string;
  validFrom: string;
  validTo: string;
  approvedBy: string;
  approvedAt: string;
  active: boolean;
};

export type DfeRuleItem = {
  id: number;
  codigo: string;
  descricao: string;
  legislacao: string;
  modelo: string;
  categoria: string;
  escopo: string;
  resumo: string;
  vinculadaEmpresa: boolean;
  ativo: boolean;
  dtInicio: string | null;
  dtFinal: string | null;
  status: "vigente_ativa" | "vigencia_futura" | "inativa_uf" | "expirada";
  statusLabel: string;
  vigenteNaData: boolean;
  atendidaWdtech: boolean;
};

export type DfeEffectiveContext = {
  exigeCBenef: boolean;
  excluiIcmsPisCofins: boolean;
  monofasiaCombustiveisIcms: boolean;
  obrigaNfe55Cnpj: boolean;
  reformaTributariaRtc: boolean;
  vedaNfeRefNfce: boolean;
  vedaNfcePosSemIntegracao: boolean;
  exigeRefDevolucaoItem: boolean;
  monofasiaCombustiveisV150: boolean;
  sumCbsPorFora: boolean;
  sumIbsUfPorFora: boolean;
  sumIbsMunPorFora: boolean;
  exigeValorLiquidoSemTributos: boolean;
};

export type DfeRulesResponse = {
  source: "ansg" | "catalog_fallback";
  referenceDate: string;
  company: { id: string; razao: string; fantasia: string; cnpj: string; crt: number | null; uf: string };
  summary: {
    total: number;
    vigentesAtivas: number;
    vigenciaFutura: number;
    inativasUf: number;
    atendidasWdtech: number;
  };
  effectiveContext: DfeEffectiveContext;
  rules: DfeRuleItem[];
};

export type Nt2026008CalculationInput = {
  referenceDate?: string;
  useAnsgVigency?: boolean;
  quantidade?: number;
  valorUnitarioComercial?: number;
  desconto?: number;
  frete?: number;
  seguro?: number;
  outrasDespesas?: number;
  vIcms?: number;
  vPis?: number;
  vCofins?: number;
  vIss?: number;
  aliqCbs?: number;
  aliqIbsUf?: number;
  aliqIbsMun?: number;
  reducaoIbsPercent?: number;
  reducaoCbsPercent?: number;
  sumCbsPorFora?: boolean;
  sumIbsUfPorFora?: boolean;
  sumIbsMunPorFora?: boolean;
  exigeValorLiquidoSemTributos?: boolean;
};

export type Nt2026008CalculationResult = {
  referenceDate: string;
  regrasAplicadas: {
    regra11SomaCbsPorFora: boolean;
    regra12SomaIbsUfPorFora: boolean;
    regra13SomaIbsMunPorFora: boolean;
    regra14ValorLiquidoSemTributos: boolean;
  };
  totais: {
    vProdTot: number;
    vDescTot: number;
    vAcessoriosTot: number;
    tributosPorDentroTot: number;
    vProdLiqTot: number;
    vBCTot: number;
    vCBSTot: number;
    vIBSUFTot: number;
    vIBSMunTot: number;
    vIBSTot: number;
    vNFTotSemPorFora: number;
    acrescimoCbsPorFora: number;
    acrescimoIbsUfPorFora: number;
    acrescimoIbsMunPorFora: number;
    totalPorForaSomado: number;
    vNFTot: number;
  };
  items: Array<{
    nItem: number;
    descricao: string;
    quantidade: number;
    vUnCom: number;
    vProd: number;
    vDesc: number;
    tributosPorDentro: number;
    vUnComLiq: number;
    vProdLiq: number;
    vBC: number;
    aliqCbsEfetiva: number;
    aliqIbsUfEfetiva: number;
    aliqIbsMunEfetiva: number;
    vCBS: number;
    vIBSUF: number;
    vIBSMun: number;
    vIBS: number;
  }>;
  fundamentoLegal: string;
  xmlPreview: string;
};

export type RecentDfeXmlItem = {
  idXml: string;
  idLdcto: string;
  chave: string;
  modelo: string;
  numero: string;
  serie: string;
  dhEmi: string;
  vNF: string;
  statusSefaz: string;
  motivoSefaz: string;
};

export type DfeXmlAuditFinding = {
  id: number;
  codigo: string;
  descricao: string;
  legislacao: string;
  ativoNaUf: boolean;
  status: "conforme" | "violacao" | "alerta" | "nao_aplicavel";
  detail: string;
};

export type DfeXmlAuditResponse = {
  referenceDate: string;
  source?: { origin: string; idXml: string | null; chave: string | null };
  documento: {
    modelo: string;
    numero: string;
    serie: string;
    dhEmi: string;
    tpNF: string;
    finNFe: string;
    itens: number;
    vNF: number;
    vNFTot: number;
    vProdLiqTot: number | null;
  };
  summary: {
    totalRegras: number;
    conformes: number;
    violacoes: number;
    alertas: number;
    naoAplicaveis: number;
  };
  findings: DfeXmlAuditFinding[];
};

export type AbaAvisoCentral = "abertos" | "informativos" | "espera" | "resolvidos";

export type AvisoMudancaCampo = {
  campo: string;
  label: string;
  explicacao: string;
  antes: string;
  agora: string;
  critico: boolean;
  impacto?: string | null;
};

export type AvisoOndeUsadoItem = {
  tipo: string;
  id: string;
  titulo: string;
  ativo: boolean;
  acaoModule: string;
  acaoFiltro?: string;
};

export type AvisoCentralItem = {
  id: string;
  origem: "ESTRUTURA" | "NCM_INVALIDO" | "IBSCBS_DET" | "CG_AVISO";
  tabela: string;
  codigo: string;
  idRegistro?: string;
  operacao?: string;
  titulo: string;
  resumo: string;
  badge: "Ação" | "Informativo";
  exigeAcao: boolean;
  situacao: "A" | "E" | "R";
  categoria: AbaAvisoCentral;
  dataEvento: string | null;
  dataPublicacao: string | null;
  dataResolucao: string | null;
  obsResolucao: string | null;
  alertaImpacto: string | null;
  mudancas: AvisoMudancaCampo[];
  ondeUsado: AvisoOndeUsadoItem[];
  usoResumo: string;
  podeReverter: boolean;
  manterAnterior: boolean;
};

export type CentralAvisosResponse = {
  sucesso: boolean;
  atualizadoEm: string;
  ultimaSyncOficial: string | null;
  contadores: {
    abertos: number;
    exigemAcao: number;
    informativos: number;
    espera: number;
    resolvidos: number;
  };
  avisos: AvisoCentralItem[];
};

export type ReverterAvisoPreview = {
  sucesso: boolean;
  simulacao: boolean;
  tabela: string;
  codigo: string;
  camposParaRestaurar?: Array<{ campo: string; label: string; atual: string; restaurado: string }>;
  camposRestaurados?: number;
  mensagem: string;
};

export type MotivoEanInvalido =
  | "VAZIO"
  | "ZEROS"
  | "TAMANHO_INVALIDO"
  | "CARACTERE_INVALIDO"
  | "USO_INTERNO_PREFIXO_2"
  | "DV_INVALIDO";

export type EanInvalidoItem = {
  idProdEan: string;
  idProd: string;
  descricao: string;
  cdAuxiliarAtual: string;
  ncm: string;
  eanAtual: string;
  motivo: MotivoEanInvalido;
  detalhe: string;
  eanSugeridoCompra: string | null;
};

export type EanDuplicadoItem = {
  ean: string;
  qtdProdutos: number;
  produtos: Array<{
    idProdEan: string;
    idProd: string;
    descricao: string;
    ncm: string;
    gradeSigla: string;
  }>;
};

export type GradeBloqueadaNfce = {
  idGrade: string;
  sigla: string;
  gradeDescricao: string;
  idClassTrib: string;
  classtrib: string;
  cst: string;
  nomeClassTrib: string;
  qtdProdutos: number;
  produtos: Array<{ idProd: string; descricao: string; ncm: string }>;
};

export type SaneamentoAuditoriaResponse = {
  sucesso: boolean;
  atualizadoEm: string;
  perfilEmpresa: {
    id: string;
    razao: string;
    fantasia: string;
    cnpj: string;
    crt: number;
    regime: string;
    simplesNacional: boolean;
    padraoIbsCbs: {
      idCstIbsCbs: string;
      cst: string;
      cstDescricao: string;
      idClassTrib: string;
      classtrib: string;
      nome: string;
    } | null;
  } | null;
  resumoEan: {
    totalProdutosAtivos: number;
    validos: number;
    semEan: number;
    comInvalido: number;
    totalRegistrosInvalidos: number;
    duplicados: number;
    totalSugestoesCompra: number;
    porMotivo: Record<MotivoEanInvalido, number>;
  };
  eansInvalidos: EanInvalidoItem[];
  eansDuplicados: EanDuplicadoItem[];
  divergenciasFiscais: {
    bloqueadosNfce: GradeBloqueadaNfce[];
    totalProdutosBloqueadosNfce: number;
    avisosNomenclatura: Array<{ id: string; codigo: string; antes: string; agora: string }>;
    padraoEmpresaConfigurado: boolean;
    padraoEmpresaAtual: {
      idCstIbsCbs: string;
      cst: string;
      cstDescricao: string;
      idClassTrib: string;
      classtrib: string;
      nome: string;
    } | null;
    recomendacaoPadrao: { cst: string; classtrib: string; motivo: string };
    produtosSemIbsCbs: number;
    configsAtivas: number;
    configsInativas: number;
  };
};

export type SaneamentoAcaoResponse = {
  sucesso: boolean;
  simulacao: boolean;
  acao: string;
  afetados?: number;
  preservadosAuxiliar?: number;
  gradesAfetadas?: number;
  cenariosAfetados?: number;
  destino?: string;
  exemplos?: Array<Record<string, unknown>>;
  mensagem: string;
};
