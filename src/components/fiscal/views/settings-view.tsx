import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, CheckCircle2, Database, Download, Eye, EyeOff, Lock, PlugZap, RefreshCw, Save, ShieldCheck, UserCog } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type AnsgCompany, type LocalSession } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

export function SettingsView({ onSaved }: { onSaved?: () => void }) {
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

  const diagQuery = useQuery({ queryKey: ["local", "diagnostics"], queryFn: () => localApi.getDiagnostics(false) });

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
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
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

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" />
                Política de Segurança — Produção
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p>• <strong>Escrita no ANSG:</strong> Controlada por <code>ERP_WRITE_ENABLED=false</code> por padrão.</p>
              <p>• <strong>Transações:</strong> Leitura em <code>SET TRANSACTION READ ONLY</code> e consultas parametrizadas.</p>
              <p>• <strong>Rede:</strong> Servidor local restrito a <code>127.0.0.1</code>, sem exposição à internet.</p>
              <p>• <strong>Privacidade:</strong> Senhas protegidas por Windows DPAPI; nunca exibidas em logs ou diagnósticos.</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Diagnóstico Automático do Sistema */}
      <Card>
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
  );
}
