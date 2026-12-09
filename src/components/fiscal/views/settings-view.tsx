import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Database, Eye, EyeOff, Lock, PlugZap, Save, ShieldCheck, UserCog } from "lucide-react";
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
  const [role, setRole] = useState<LocalSession["role"]>("auditoria");
  const [savingSession, setSavingSession] = useState(false);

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
                <span>Perfil de permissão</span>
                <select
                  className={inputClass}
                  value={role}
                  onChange={(e) => setRole(e.target.value as LocalSession["role"])}
                >
                  <option value="leitura">Leitura (consulta apenas)</option>
                  <option value="auditoria">Auditoria (consulta + sincronização + triagem)</option>
                  <option value="administrador">Administrador local</option>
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
                Política de Segurança — Etapa 1
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p>• <strong>Escrita no ANSG:</strong> Desativada permanentemente nesta versão.</p>
              <p>• <strong>Transações:</strong> Todas as consultas usam <code>SET TRANSACTION READ ONLY</code> e parâmetros seguros.</p>
              <p>• <strong>Rede:</strong> Servidor local restrito a <code>127.0.0.1</code>, sem exposição à internet.</p>
              <p>• <strong>Privacidade:</strong> Nenhum dado de produto ou credencial é transmitido a servidores externos.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
