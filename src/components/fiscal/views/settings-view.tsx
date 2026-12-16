import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSearch,
  HardDrive,
  History,
  Lock,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  UserCog,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import type { FiscalModule } from "@/components/fiscal/modules";
import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { MultiplatformSettingsCard } from "@/components/fiscal/views/multiplatform-settings-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type AnsgCompany, type LocalSession } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

export function SettingsView({
  onSaved,
  onNavigate,
}: {
  onSaved?: () => void;
  onNavigate?: (id: FiscalModule["id"]) => void;
}) {
  const queryClient = useQueryClient();
  const configQuery = useQuery({ queryKey: ["local", "config"], queryFn: localApi.getConfig });
  const sessionQuery = useQuery({ queryKey: ["local", "session"], queryFn: localApi.getSession });

  const [host, setHost] = useState("127.0.0.1");
  const [port, setPort] = useState("5432");
  const [database, setDatabase] = useState("ansg");
  const [user, setUser] = useState("postgres");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sslMode, setSslMode] = useState<"disable" | "prefer" | "require">("disable");
  const [companyId, setCompanyId] = useState("");
  const [companies, setCompanies] = useState<AnsgCompany[]>([]);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testInfo, setTestInfo] = useState<{
    ok: boolean;
    message: string;
    serverVersion?: string;
    privilegedLogin?: boolean;
  } | null>(null);

  const [operatorName, setOperatorName] = useState("");
  const [role, setRole] = useState<LocalSession["role"]>("administrador");
  const [savingSession, setSavingSession] = useState(false);
  const [runningDiag, setRunningDiag] = useState(false);
  const [verifyingBackup, setVerifyingBackup] = useState(false);
  const [togglingWrite, setTogglingWrite] = useState(false);
  const [checkingIdentity, setCheckingIdentity] = useState(false);
  const [backupVerificationInfo, setBackupVerificationInfo] = useState<string | null>(null);
  const [syncingProfile, setSyncingProfile] = useState(false);
  const [fiscalRegime, setFiscalRegime] = useState("");
  const [regimeFrom, setRegimeFrom] = useState("");
  const [regimeTo, setRegimeTo] = useState("");
  const [savingRegime, setSavingRegime] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"conexao" | "empresa" | "gravacao" | "acesso">("conexao");
  const [cnaeQuery, setCnaeQuery] = useState("");
  const [cnaeSearchTerm, setCnaeSearchTerm] = useState("");

  const diagQuery = useQuery({ queryKey: ["local", "diagnostics"], queryFn: () => localApi.getDiagnostics(false) });
  const writePolicyQuery = useQuery({ queryKey: ["local", "write-policy"], queryFn: localApi.getWritePolicy });
  const ncmPolicyQuery = useQuery({ queryKey: ["local", "ncm-correction-policy"], queryFn: localApi.getNcmCorrectionPolicy });
  const [savingNcmPolicy, setSavingNcmPolicy] = useState(false);
  const companyProfileQuery = useQuery({ queryKey: ["local", "company-profile"], queryFn: localApi.getCompanyProfile });
  const cnaeSearchQuery = useQuery({
    queryKey: ["local", "cnae-search", cnaeSearchTerm],
    queryFn: () => localApi.searchCnae(cnaeSearchTerm, 15),
    enabled: cnaeSearchTerm.trim().length >= 2,
  });

  useEffect(() => {
    const cfg = configQuery.data;
    if (!cfg) return;
    setHost(cfg.host || "127.0.0.1");
    setPort(String(cfg.port || 5432));
    setDatabase(cfg.database || "ansg");
    setUser(cfg.user || "postgres");
    setSslMode(cfg.sslMode || "disable");
    setCompanyId(cfg.companyId || "");
  }, [configQuery.data]);

  useEffect(() => {
    const sess = sessionQuery.data;
    if (!sess) return;
    setOperatorName(sess.operatorName);
    setRole(sess.role);
  }, [sessionQuery.data]);

  const hasSavedPassword = Boolean(configQuery.data?.hasSavedPassword);

  async function handleTestConnection() {
    if (testing) return;
    setTesting(true);
    setTestInfo(null);
    try {
      const parsedPort = Number(port.trim());
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        throw new Error("Informe uma porta válida entre 1 e 65535.");
      }
      const res = await localApi.testAnsg({
        host: host.trim(),
        port: parsedPort,
        database: database.trim(),
        user: user.trim(),
        password,
        useSavedPassword: !password && hasSavedPassword,
        sslMode,
      });
      setCompanies(res.companies);
      if (res.companies.length > 0 && !res.companies.some((c) => c.id === companyId)) {
        const first = res.companies[0];
        if (first) setCompanyId(first.id);
      }
      setTestInfo({
        ok: true,
        message: `Conexão somente leitura confirmada no banco "${res.database}". ${res.companies.length} empresa(s) localizada(s) em public.cg_emp.`,
        serverVersion: res.serverVersion,
        privilegedLogin: res.privilegedLogin,
      });
      toast.success("Conexão com o ANSG confirmada em modo somente leitura.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível conectar ao PostgreSQL.";
      setTestInfo({ ok: false, message });
      toast.error(message);
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveConfig() {
    if (saving) return;
    setSaving(true);
    try {
      const parsedPort = Number(port.trim());
      if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        throw new Error("Informe uma porta válida entre 1 e 65535.");
      }
      const selectedCompany = companies.find((c) => c.id === companyId);
      const companyName = selectedCompany?.nome || configQuery.data?.companyName || (companyId ? `Empresa ${companyId}` : "");
      const companyCnpj = selectedCompany?.cnpj || configQuery.data?.companyCnpj || "";

      await localApi.saveConfig({
        host: host.trim(),
        port: parsedPort,
        database: database.trim(),
        user: user.trim(),
        ...(password ? { password } : {}),
        sslMode,
        companyId,
        companyName,
        companyCnpj,
      });
      setPassword("");
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success("Configuração salva com proteção DPAPI do Windows.");
      onSaved?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao salvar configuração.";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSession() {
    if (savingSession) return;
    setSavingSession(true);
    try {
      await localApi.saveSession({ operatorName, role });
      await queryClient.invalidateQueries({ queryKey: ["local", "session"] });
      toast.success("Perfil e permissões locais atualizados.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar perfil.");
    } finally {
      setSavingSession(false);
    }
  }

  async function handleRunDiagnostics(checkSources = false) {
    if (runningDiag) return;
    setRunningDiag(true);
    try {
      const fresh = await localApi.getDiagnostics(checkSources);
      queryClient.setQueryData(["local", "diagnostics"], fresh);
      toast.success(checkSources ? "Diagnóstico completo + fontes oficiais verificado." : "Diagnóstico técnico atualizado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao executar diagnóstico.");
    } finally {
      setRunningDiag(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button size="sm" variant={settingsTab === "conexao" ? "default" : "outline"} onClick={() => setSettingsTab("conexao")}>
          <Database className="size-4" /> Conexão ANSG
        </Button>
        <Button size="sm" variant={settingsTab === "empresa" ? "default" : "outline"} onClick={() => setSettingsTab("empresa")}>
          <Building2 className="size-4" /> Empresa
        </Button>
        <Button size="sm" variant={settingsTab === "gravacao" ? "default" : "outline"} onClick={() => setSettingsTab("gravacao")}>
          <ShieldCheck className="size-4" /> Gravação e Backup
        </Button>
        <Button size="sm" variant={settingsTab === "acesso" ? "default" : "outline"} onClick={() => setSettingsTab("acesso")}>
          <UserCog className="size-4" /> Usuários e Acesso
        </Button>
      </div>

      {settingsTab === "conexao" && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="size-5 text-primary" />
                <CardTitle>Conexão PostgreSQL — ERP ANSG</CardTitle>
              </div>
              <Badge variant={testInfo?.ok ? "default" : configQuery.data?.companyId && hasSavedPassword ? "secondary" : "outline"}>
                {testInfo?.ok
                  ? "Conectado (Somente leitura)"
                  : configQuery.data?.companyId && hasSavedPassword
                    ? `Configurado · ${configQuery.data.companyName || `Empresa ${configQuery.data.companyId}`}`
                    : "Não conectado"}
              </Badge>
            </div>
            <CardDescription>
              Conecta diretamente ao banco ANSG existente em transações <code>READ ONLY</code>. Não cria outro banco, não executa migrações e não grava alterações no ERP.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                <span>IP ou nome do servidor</span>
                <input
                  className={inputClass}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="127.0.0.1 ou servidor-ansg"
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span>Porta (padrão 5432)</span>
                <input
                  className={inputClass}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  inputMode="numeric"
                  placeholder="5432"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1.5 text-sm font-medium">
                <span>Banco de dados</span>
                <input
                  className={inputClass}
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  placeholder="ansg"
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span>Usuário PostgreSQL</span>
                <input
                  className={inputClass}
                  value={user}
                  onChange={(e) => setUser(e.target.value)}
                  placeholder="postgres ou leitor_fiscal"
                  autoComplete="off"
                />
              </label>
              <label className="space-y-1.5 text-sm font-medium">
                <span>TLS / SSL</span>
                <select
                  className={inputClass}
                  value={sslMode}
                  onChange={(e) => setSslMode(e.target.value as "disable" | "prefer" | "require")}
                >
                  <option value="disable">Desativado (Local)</option>
                  <option value="prefer">Preferencial</option>
                  <option value="require">Obrigatório (TLS)</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium" htmlFor="ansg-password">
                  Senha PostgreSQL
                </label>
                {hasSavedPassword && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                    <Lock className="size-3.5" /> Senha protegida salva via DPAPI do Windows
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  id="ansg-password"
                  type={showPassword ? "text" : "password"}
                  className={`${inputClass} pr-10`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={hasSavedPassword ? "Deixe em branco para manter a senha salva" : "Informe a senha do PostgreSQL"}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Mostrar ou ocultar senha"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                A senha é cifrada localmente com <strong>Windows DPAPI (CurrentUser)</strong> em <code>%LOCALAPPDATA%\WDTECH\Fiscal</code> e nunca é enviada a serviços externos.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => void handleTestConnection()} disabled={testing}>
                <PlugZap className="size-4" />
                {testing ? "Testando conexão..." : "Testar conexão"}
              </Button>
              <Button type="button" onClick={() => void handleSaveConfig()} disabled={saving}>
                <Save className="size-4" />
                {saving ? "Salvando..." : "Salvar configuração"}
              </Button>
            </div>

            {testInfo && (
              <Alert variant={testInfo.ok ? "default" : "destructive"}>
                <CheckCircle2 className="size-4" />
                <AlertTitle>{testInfo.ok ? "Conexão validada" : "Falha na conexão"}</AlertTitle>
                <AlertDescription className="space-y-1">
                  <p>{testInfo.message}</p>
                  {testInfo.serverVersion && <p className="text-xs opacity-80">Servidor: {testInfo.serverVersion}</p>}
                  {testInfo.privilegedLogin && (
                    <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                      Aviso de segurança: conta com privilégios administrativos detectada. Em produção, prefira um login dedicado somente leitura no ANSG.
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-2 border-t pt-4">
              <label className="block space-y-1.5 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <Building2 className="size-4 text-primary" />
                  Empresa ativa (tabela <code>public.cg_emp</code>)
                </span>
                <select
                  className={inputClass}
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                >
                  <option value="">
                    {companies.length > 0 ? "Selecione uma empresa" : configQuery.data?.companyName || "Clique em 'Testar conexão' para listar empresas"}
                  </option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome} {c.cnpj ? `· CNPJ ${c.cnpj}` : ""}
                    </option>
                  ))}
                  {companies.length === 0 && configQuery.data?.companyId && (
                    <option value={configQuery.data.companyId}>
                      {configQuery.data.companyName || `Empresa ${configQuery.data.companyId}`}
                    </option>
                  )}
                </select>
              </label>
              <p className="text-xs text-muted-foreground">
                Após selecionar a empresa, clique em <strong>Salvar configuração</strong> para persistir a escolha e liberar o Dashboard e a consulta de produtos.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {settingsTab === "acesso" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserCog className="size-4 text-primary" />
                Controle de Usuário e Permissões
              </CardTitle>
              <CardDescription>Identificação local do operador para trilha de auditoria.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Nome do operador</span>
                <input
                  className={inputClass}
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  placeholder="Operador Fiscal"
                />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Perfil de permissão (validado no backend)</span>
                <select
                  className={inputClass}
                  value={role}
                  onChange={(e) => setRole(e.target.value as LocalSession["role"])}
                >
                  <option value="administrador">ADMINISTRADOR (Configurações, usuários e integrações)</option>
                  <option value="analista_fiscal">ANALISTA FISCAL (Pesquisa, auditoria, simulação e propostas)</option>
                  <option value="aprovador_fiscal">APROVADOR FISCAL (Revisão e aprovação/rejeição)</option>
                  <option value="operador_autorizado">OPERADOR AUTORIZADO (Execução e reversão)</option>
                  <option value="auditor">AUDITOR (Somente históricos, relatórios e rastreabilidade)</option>
                </select>
              </label>
              <Button type="button" variant="outline" className="w-full" onClick={() => void handleSaveSession()} disabled={savingSession}>
                {savingSession ? "Salvando perfil..." : "Atualizar perfil local"}
              </Button>
            </CardContent>
          </Card>

          <MultiplatformSettingsCard />
        </div>
      )}

      {/* Perfil Fiscal da Empresa — CNPJ, CNAE (IBGE 2.3) e Regime Tributário */}
      {settingsTab === "empresa" && (
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="size-4 text-primary" />
                Perfil Fiscal da Empresa (CNPJ, CNAE e Regime Tributário)
              </CardTitle>
              <CardDescription>
                Consulta oficial de CNPJ (Receita Federal) e CNAE 2.3 (IBGE), integrada diretamente ao Motor de Inteligência Tributária (MIT).
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncingProfile}
              onClick={async () => {
                setSyncingProfile(true);
                try {
                  const res = await localApi.syncCompanyProfile();
                  toast.success(`Perfil fiscal sincronizado: ${res.profile.cnpjFormatado} (${res.profile.uf}/${res.profile.municipio}).`);
                  await queryClient.invalidateQueries({ queryKey: ["local", "company-profile"] });
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Erro ao sincronizar CNPJ/CNAE.");
                } finally {
                  setSyncingProfile(false);
                }
              }}
            >
              <RefreshCw className={`size-3.5 ${syncingProfile ? "animate-spin" : ""}`} />
              {syncingProfile ? "Consultando RFB/IBGE..." : "Sincronizar CNPJ/CNAE Oficial"}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {companyProfileQuery.data?.profile ? (
            <>
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">CNPJ / Situação</p>
                  <p className="font-mono font-semibold">{companyProfileQuery.data.profile.cnpjFormatado}</p>
                  <p className="text-[10px] text-muted-foreground">{companyProfileQuery.data.profile.situacaoCadastral}</p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Razão Social / Fantasia</p>
                  <p className="font-semibold truncate" title={companyProfileQuery.data.profile.razaoSocial}>
                    {companyProfileQuery.data.profile.razaoSocial}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">{companyProfileQuery.data.profile.nomeFantasia}</p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">UF / Município (IBGE)</p>
                  <p className="font-semibold">
                    {companyProfileQuery.data.profile.uf || "—"} / {companyProfileQuery.data.profile.municipio || "—"}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    IBGE: {companyProfileQuery.data.profile.codigoMunicipioIbge || "—"}
                  </p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Regime Tributário</p>
                  <p className="font-semibold">{companyProfileQuery.data.profile.regimeTributario.descricao}</p>
                  <p className="text-[10px] text-muted-foreground">{companyProfileQuery.data.profile.regimeTributario.origem}</p>
                </div>
              </div>

              <div className="space-y-3 rounded-md border p-3">
                <p className="text-sm font-semibold">Regime de apuração IBS/CBS e vigência</p>
                <p className="text-xs text-muted-foreground">{companyProfileQuery.data.profile.fiscalContext?.source || "Regime não confirmado"} · CRT {companyProfileQuery.data.profile.crtAnsg}</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="text-xs">Classificação confirmada
                    <select className="mt-1 w-full rounded-md border bg-background p-2" value={fiscalRegime} onChange={e => setFiscalRegime(e.target.value)}>
                      <option value="">Selecione</option>
                      {["1","2"].includes(companyProfileQuery.data.profile.crtAnsg) && <>
                        <option value="simples_nacional">Simples Nacional — DAS</option>
                        <option value="simples_nacional_regular_ibscbs">Simples Híbrido — IBS/CBS regular</option>
                      </>}
                      {companyProfileQuery.data.profile.crtAnsg === "3" && <>
                        <option value="lucro_real">Lucro Real</option>
                        <option value="lucro_presumido">Lucro Presumido</option>
                      </>}
                      {companyProfileQuery.data.profile.crtAnsg === "4" && <option value="mei">MEI</option>}
                    </select>
                  </label>
                  <label className="text-xs">Vigência inicial<input type="date" className="mt-1 w-full rounded-md border bg-background p-2" value={regimeFrom} onChange={e => setRegimeFrom(e.target.value)} /></label>
                  <label className="text-xs">Vigência final<input type="date" className="mt-1 w-full rounded-md border bg-background p-2" value={regimeTo} onChange={e => setRegimeTo(e.target.value)} /></label>
                </div>
                <Button type="button" disabled={savingRegime || !fiscalRegime || !regimeFrom || !regimeTo} onClick={async () => {
                  const okRegime = await wdtechConfirm({
                    title: "Confirmar regime tributário",
                    message: "Confirmar regime e período conforme a opção oficial e orientação da contabilidade?",
                    details: `Regime: ${fiscalRegime}\nVigência: ${regimeFrom} a ${regimeTo}`,
                    confirmLabel: "Salvar regime fiscal",
                    tone: "default",
                  });
                  if (!okRegime) return;
                  setSavingRegime(true);
                  try {
                    await localApi.confirmCompanyFiscalRegime({ regime: fiscalRegime, validFrom: regimeFrom, validTo: regimeTo });
                    await queryClient.invalidateQueries({ queryKey: ["local", "company-profile"] });
                    toast.success("Regime fiscal confirmado.");
                  } catch (err) { toast.error(err instanceof Error ? err.message : "Erro ao confirmar regime."); }
                  finally { setSavingRegime(false); }
                }}>Salvar regime fiscal</Button>
                {(companyProfileQuery.data.profile.regimeConfirmations || []).map(c => <p key={c.validFrom + c.validTo} className="text-xs">{c.regime} · {c.validFrom} a {c.validTo}</p>)}
                <p className="text-xs text-muted-foreground">CRT 3 não distingue Lucro Real de Presumido. Para o Simples a partir de 2027, confirme se IBS/CBS permanecem no DAS ou no regime regular.</p>
              </div>

              {companyProfileQuery.data.profile.cnaePrincipal && (
                <div className="rounded-md border p-3 text-xs space-y-2">
                  <div>
                    <Badge variant="default" className="mr-2 font-mono text-[10px]">
                      CNAE Principal {companyProfileQuery.data.profile.cnaePrincipal.codigoFormatado}
                    </Badge>
                    <span className="font-medium">
                      {companyProfileQuery.data.profile.cnaePrincipal.descricaoOficialIbge ||
                        companyProfileQuery.data.profile.cnaePrincipal.descricao}
                    </span>
                  </div>
                  {companyProfileQuery.data.profile.cnaesSecundarios.length > 0 && (
                    <div className="space-y-1 border-t pt-2">
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        CNAEs Secundários ({companyProfileQuery.data.profile.cnaesSecundarios.length}):
                      </p>
                      <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                        {companyProfileQuery.data.profile.cnaesSecundarios.map((c) => (
                          <p key={c.codigo} className="text-[11px]">
                            <span className="font-mono font-semibold">{c.codigoFormatado}</span> —{" "}
                            {c.descricaoOficialIbge || c.descricao}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Clique em "Sincronizar CNPJ/CNAE Oficial" para consultar os dados oficiais da empresa selecionada.
            </p>
          )}

          {/* Pesquisa Oficial por CNAE (IBGE 2.3) */}
          <div className="border-t pt-3 space-y-2">
            <p className="text-xs font-semibold">Pesquisa Oficial por CNAE (IBGE CNAE 2.3)</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={cnaeQuery}
                onChange={(e) => setCnaeQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setCnaeSearchTerm(cnaeQuery.trim());
                }}
                placeholder="Digite código CNAE (ex: 4686902) ou atividade (ex: embalagens, supermercado)..."
                className={inputClass}
              />
              <Button type="button" size="sm" onClick={() => setCnaeSearchTerm(cnaeQuery.trim())}>
                Pesquisar CNAE
              </Button>
            </div>
            {cnaeSearchQuery.data && (
              <div className="rounded-md border p-2.5 text-xs space-y-1.5">
                <p className="text-[11px] text-muted-foreground">
                  {cnaeSearchQuery.data.totalMatches} atividade(s) encontrada(s) no catálogo oficial IBGE (
                  {cnaeSearchQuery.data.totalCatalog.toLocaleString("pt-BR")} subclasses).
                </p>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {cnaeSearchQuery.data.items.map((item) => (
                    <div key={item.codigo} className="border-b pb-1 last:border-b-0">
                      <span className="font-mono font-semibold">{item.codigoFormatado}</span> — {item.descricao}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
      )}

      {/* Política de Validação e Correção Automática de NCM (Seção 10) */}
      {settingsTab === "gravacao" && ncmPolicyQuery.data?.policy && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" />
              Validação e Correção Automática de NCM (Pré-requisito IBS/CBS)
            </CardTitle>
            <CardDescription>
              Regras obrigatórias de segurança fiscal e preferências operacionais da pesquisa e correção de NCM antes de atualizar IBS/CBS.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {[
                { key: "validateNcmBeforeIbsCbs", label: "Validar NCM antes de atualizar IBS/CBS", locked: true },
                { key: "blockIbsCbsOnInvalidNcm", label: "Bloquear IBS/CBS quando o NCM estiver inválido", locked: true },
                { key: "mandatoryBackupBeforeWrite", label: "Gerar backup antes das alterações", locked: true },
                { key: "recordAuditHistory", label: "Registrar histórico das alterações", locked: true },
                { key: "revalidateAfterWrite", label: "Revalidar dados após gravação", locked: true },
                { key: "autoSyncOfficialNcm", label: "Atualizar tabela oficial NCM automaticamente", locked: false },
                { key: "autoResearchNcmSuggestions", label: "Pesquisar sugestões de NCM automaticamente", locked: false },
                { key: "allowBulkCorrectionWithApproval", label: "Permitir correção em massa mediante aprovação do operador", locked: false },
                { key: "consultEntryXmlDocuments", label: "Consultar documentos fiscais de entrada (evidência auxiliar)", locked: false },
              ].map((opt) => {
                const policy = ncmPolicyQuery.data.policy;
                const checked = Boolean(policy[opt.key as keyof typeof policy]);
                return (
                  <label
                    key={opt.key}
                    className={`flex items-center justify-between gap-3 rounded-md border p-2.5 ${opt.locked ? "bg-muted/30" : "cursor-pointer hover:border-primary/50"}`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={opt.locked || savingNcmPolicy}
                        onChange={async (e) => {
                          setSavingNcmPolicy(true);
                          try {
                            await localApi.saveNcmCorrectionPolicy({
                              ...policy,
                              [opt.key]: e.target.checked,
                            });
                            await queryClient.invalidateQueries({ queryKey: ["local", "ncm-correction-policy"] });
                            await queryClient.invalidateQueries({ queryKey: ["local", "ncm-correction-latest"] });
                            toast.success("Política de validação de NCM atualizada.");
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "Erro ao salvar política de NCM.");
                          } finally {
                            setSavingNcmPolicy(false);
                          }
                        }}
                      />
                      <span className="font-medium">{opt.label}</span>
                    </span>
                    <Badge variant={opt.locked ? "default" : "outline"} className="shrink-0 text-[10px]">
                      {opt.locked ? "Obrigatório" : checked ? "Ativado" : "Desativado"}
                    </Badge>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end pt-1">
              <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate?.("correcao-ncm")}>
                <ShieldCheck className="size-3.5" /> Abrir Correção de NCM
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Liberação Controlada de Gravação Fiscal (ANSG) */}
      {settingsTab === "gravacao" && (
      <Card className="border-primary/30">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                {writePolicyQuery.data?.effectiveWriteEnabled ? (
                  <Unlock className="size-4 text-emerald-600" />
                ) : (
                  <ShieldAlert className="size-4 text-amber-600" />
                )}
                Liberação Controlada de Gravação Fiscal (ANSG)
              </CardTitle>
              <CardDescription>
                Vincula a autorização de escrita exclusivamente à identidade real do banco PostgreSQL (host, porta, banco, OID e Cluster ID) e exige backup verificável via pg_restore.
              </CardDescription>
            </div>
            <Badge
              variant={writePolicyQuery.data?.effectiveWriteEnabled ? "default" : "secondary"}
              className={writePolicyQuery.data?.effectiveWriteEnabled ? "bg-emerald-600 text-white" : ""}
            >
              {writePolicyQuery.data?.effectiveWriteEnabled ? "Gravação Autorizada (Base Confirmada)" : "Bloqueado (Somente Leitura)"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md border p-2.5">
              <p className="text-muted-foreground">Identidade Real (Fingerprint)</p>
              <p className="font-mono font-semibold break-all">
                {writePolicyQuery.data?.liveIdentity?.fingerprint || "ANSG não conectado"}
              </p>
            </div>
            <div className="rounded-md border p-2.5">
              <p className="text-muted-foreground">Cluster ID PostgreSQL</p>
              <p className="font-mono font-semibold break-all">
                {writePolicyQuery.data?.liveIdentity?.clusterId || "—"}
              </p>
            </div>
            <div className="rounded-md border p-2.5">
              <p className="text-muted-foreground">Base Autorizada</p>
              <p className="font-mono font-semibold break-all">
                {writePolicyQuery.data?.policy.authorizedFingerprint || "Nenhuma base autorizada"}
              </p>
              {writePolicyQuery.data?.policy.authorizedClusterId && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Cluster: {writePolicyQuery.data.policy.authorizedClusterId}
                </p>
              )}
            </div>
            <div className="rounded-md border p-2.5">
              <p className="text-muted-foreground">Backup PostgreSQL (pg_dump)</p>
              <p className="font-mono font-semibold">
                {writePolicyQuery.data?.latestBackup
                  ? `${writePolicyQuery.data.latestBackup.sizeMB} MB`
                  : "Não localizado"}
              </p>
              <p className="truncate text-[10px] text-muted-foreground" title={writePolicyQuery.data?.latestBackup?.fileName || ""}>
                {writePolicyQuery.data?.latestBackup?.fileName || "Execute Verificar backup"}
              </p>
            </div>
          </div>

          {backupVerificationInfo && (
            <Alert>
              <CheckCircle2 className="size-4" />
              <AlertTitle>Backup PostgreSQL validado</AlertTitle>
              <AlertDescription className="text-xs">{backupVerificationInfo}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={checkingIdentity}
              onClick={async () => {
                setCheckingIdentity(true);
                try {
                  const res = await writePolicyQuery.refetch();
                  const live = res.data?.liveIdentity;
                  if (live) {
                    toast.success(`Identidade confirmada: ${live.fingerprint} (Cluster ${live.clusterId}).`);
                  } else {
                    toast.error("Não foi possível consultar a identidade do ANSG.");
                  }
                } finally {
                  setCheckingIdentity(false);
                }
              }}
            >
              <Database className="size-3.5" />
              {checkingIdentity ? "Verificando..." : "Verificar identidade do banco autorizado"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={verifyingBackup}
              onClick={async () => {
                setVerifyingBackup(true);
                try {
                  const res = await localApi.verifyPgBackup(false);
                  const shortName = res.dumpFile.split(/[\\/]/).pop() || res.dumpFile;
                  const msg = `Arquivo ${shortName} (${res.sizeMB} MB) validado pelo pg_restore --list com ${res.tocEntries} objetos recuperáveis.`;
                  setBackupVerificationInfo(msg);
                  toast.success(msg);
                  await queryClient.invalidateQueries({ queryKey: ["local", "write-policy"] });
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Falha ao verificar backup PostgreSQL.");
                } finally {
                  setVerifyingBackup(false);
                }
              }}
            >
              <HardDrive className="size-3.5" />
              {verifyingBackup ? "Validando pg_restore..." : "Verificar backup"}
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={togglingWrite || Boolean(writePolicyQuery.data?.effectiveWriteEnabled)}
              onClick={async () => {
                const live = writePolicyQuery.data?.liveIdentity;
                if (!live) {
                  toast.error("Conecte-se primeiro à base ANSG de testes.");
                  return;
                }
                const confirmed = await wdtechConfirm({
                  title: "Ativar gravação fiscal controlada",
                  message: "Confirmar ativação da gravação fiscal controlada EXCLUSIVAMENTE para a base ANSG identificada abaixo? Outros bancos continuarão estritamente bloqueados.",
                  details: `Banco: ${live.fingerprint}\nCluster ID: ${live.clusterId}`,
                  confirmLabel: "Ativar gravação fiscal",
                  tone: "destructive",
                });
                if (!confirmed) return;
                setTogglingWrite(true);
                try {
                  await localApi.enableWritePolicy();
                  toast.success(`Gravação fiscal ativada exclusivamente para ${live.fingerprint}.`);
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["local", "write-policy"] }),
                    queryClient.invalidateQueries({ queryKey: ["local", "health"] }),
                    queryClient.invalidateQueries({ queryKey: ["local", "diagnostics"] }),
                  ]);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Não foi possível ativar a gravação fiscal.");
                } finally {
                  setTogglingWrite(false);
                }
              }}
            >
              <Unlock className="size-3.5" /> Ativar gravação fiscal
            </Button>

            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={togglingWrite || !writePolicyQuery.data?.policy.enabled}
              onClick={async () => {
                setTogglingWrite(true);
                try {
                  await localApi.disableWritePolicy();
                  toast.success("Gravação fiscal bloqueada. Aplicativo em modo somente leitura.");
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["local", "write-policy"] }),
                    queryClient.invalidateQueries({ queryKey: ["local", "health"] }),
                    queryClient.invalidateQueries({ queryKey: ["local", "diagnostics"] }),
                  ]);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Erro ao bloquear gravação fiscal.");
                } finally {
                  setTogglingWrite(false);
                }
              }}
            >
              <Lock className="size-3.5" /> Bloquear gravação fiscal
            </Button>
          </div>

          <div className="flex flex-wrap gap-2 border-t pt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onNavigate?.("atualizacao-massa")}
            >
              <ClipboardCheck className="size-3.5" /> Consultar atualizações realizadas
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onNavigate?.("historico-reversao")}
            >
              <RotateCcw className="size-3.5" /> Reverter alterações
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onNavigate?.("auditoria-fiscal")}
            >
              <FileSearch className="size-3.5" /> Consultar auditoria
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigate?.("relatorios")}
            >
              <History className="size-3.5" /> Relatórios fiscais
            </Button>
          </div>
        </CardContent>
      </Card>
      )}

      {/* Política de Validação e Correção Automática de NCM (Seção 10) */}
      {settingsTab === "gravacao" && ncmPolicyQuery.data?.policy && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" />
              Validação e Correção Automática de NCM (Pré-requisito IBS/CBS)
            </CardTitle>
            <CardDescription>
              Regras obrigatórias de segurança fiscal e preferências operacionais da pesquisa e correção de NCM antes de atualizar IBS/CBS.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {[
                { key: "validateNcmBeforeIbsCbs", label: "Validar NCM antes de atualizar IBS/CBS", locked: true },
                { key: "blockIbsCbsOnInvalidNcm", label: "Bloquear IBS/CBS quando o NCM estiver inválido", locked: true },
                { key: "mandatoryBackupBeforeWrite", label: "Gerar backup antes das alterações", locked: true },
                { key: "recordAuditHistory", label: "Registrar histórico das alterações", locked: true },
                { key: "revalidateAfterWrite", label: "Revalidar dados após gravação", locked: true },
                { key: "autoSyncOfficialNcm", label: "Atualizar tabela oficial NCM automaticamente", locked: false },
                { key: "autoResearchNcmSuggestions", label: "Pesquisar sugestões de NCM automaticamente", locked: false },
                { key: "allowBulkCorrectionWithApproval", label: "Permitir correção em massa mediante aprovação do operador", locked: false },
                { key: "consultEntryXmlDocuments", label: "Consultar documentos fiscais de entrada (evidência auxiliar)", locked: false },
              ].map((opt) => {
                const policy = ncmPolicyQuery.data.policy;
                const checked = Boolean(policy[opt.key as keyof typeof policy]);
                return (
                  <label
                    key={opt.key}
                    className={`flex items-center justify-between gap-3 rounded-md border p-2.5 ${opt.locked ? "bg-muted/30" : "cursor-pointer hover:border-primary/50"}`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={opt.locked || savingNcmPolicy}
                        onChange={async (e) => {
                          setSavingNcmPolicy(true);
                          try {
                            await localApi.saveNcmCorrectionPolicy({
                              ...policy,
                              [opt.key]: e.target.checked,
                            });
                            await queryClient.invalidateQueries({ queryKey: ["local", "ncm-correction-policy"] });
                            await queryClient.invalidateQueries({ queryKey: ["local", "ncm-correction-latest"] });
                            toast.success("Política de validação de NCM atualizada.");
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "Erro ao salvar política de NCM.");
                          } finally {
                            setSavingNcmPolicy(false);
                          }
                        }}
                      />
                      <span className="font-medium">{opt.label}</span>
                    </span>
                    <Badge variant={opt.locked ? "default" : "outline"} className="shrink-0 text-[10px]">
                      {opt.locked ? "Obrigatório" : checked ? "Ativado" : "Desativado"}
                    </Badge>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end pt-1">
              <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate?.("correcao-ncm")}>
                <ShieldCheck className="size-3.5" /> Abrir Correção de NCM
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Diagnóstico Técnico (recolhido em Usuários e Acesso) */}
      {settingsTab === "acesso" && (
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-muted-foreground hover:text-foreground">
          Diagnóstico técnico avançado do sistema
        </summary>
        <div className="border-t p-4">
      <Card className="border-0 shadow-none">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="size-4 text-primary" />
                Diagnóstico Automático do Sistema
              </CardTitle>
              <CardDescription>
                Verifica backend, DPAPI, espaço em disco, integridade SHA-256 dos backups, fontes oficiais, permissões e últimos erros técnicos (sem expor senhas).
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => void handleRunDiagnostics(false)} disabled={runningDiag}>
                <RefreshCw className={`size-3.5 ${runningDiag ? "animate-spin" : ""}`} /> Executar diagnóstico
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => void handleRunDiagnostics(true)} disabled={runningDiag}>
                Verificar fontes
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = "/api/diagnostics/export";
                  a.download = "wdtech-diagnostico.json";
                  a.click();
                }}
              >
                <Download className="size-3.5" /> Exportar diagnóstico
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {diagQuery.data && (
            <>
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Versão App / MIT</p>
                  <p className="font-mono font-semibold">v{diagQuery.data.appVersion} · {diagQuery.data.commit}</p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Modo de Operação</p>
                  <p className="font-mono font-semibold">{diagQuery.data.writeMode}</p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Espaço em Disco Livre</p>
                  <p className="font-mono font-semibold">
                    {diagQuery.data.disk.freeMB !== null ? `${diagQuery.data.disk.freeMB.toLocaleString("pt-BR")} MB` : "—"}
                  </p>
                </div>
                <div className="rounded-md border p-2.5">
                  <p className="text-muted-foreground">Fontes / Tabelas</p>
                  <p className="font-mono font-semibold">
                    {diagQuery.data.tables.ncmCount.toLocaleString("pt-BR")} NCM · {diagQuery.data.sources.available}/{diagQuery.data.sources.total} fontes
                  </p>
                </div>
              </div>

              <div className="grid gap-2 md:grid-cols-2">
                {diagQuery.data.checks.map((chk) => (
                  <div key={chk.id} className="flex items-center justify-between gap-2 rounded-md border p-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold">{chk.label}</p>
                      <p className="truncate text-muted-foreground">{chk.detail}</p>
                    </div>
                    <Badge variant={chk.ok ? "default" : "destructive"}>{chk.ok ? "OK" : "Atenção"}</Badge>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
        </div>
      </details>
      )}
    </div>
  );
}
