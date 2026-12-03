import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/configuracoes")({
  component: ConnectionSettings,
  head: () => ({ meta: [{ title: "Configurações | WDTECH Fiscal Manager" }] }),
});

const storageKey = "wdtech.fiscal.ansg.connection";
const defaultPort = "5432";
const fieldClass = "h-12 w-full min-w-0 rounded-none border-b border-input bg-transparent px-1 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground";
const companySchema = z.object({ id: z.string().min(1).max(1024), name: z.string().min(1).max(512) });
const companyResponse = z.object({ companies: companySchema.array().max(200) });
type Company = z.infer<typeof companySchema>;

const localOnlyMessage = "Abra o aplicativo pelo endereço http://127.0.0.1 exibido por npm run dev -- --host 127.0.0.1. A conexão não está disponível no preview online.";
const connectionErrors: Readonly<Record<string, string>> = {
  local_only: localOnlyMessage,
  connection_config: "Configure a conexão PostgreSQL do ANSG no terminal que inicia o aplicativo.",
  local_config: "Confira as variáveis de conexão local do ANSG e reinicie o aplicativo.",
  emp_config: "Configure o schema e os nomes reais das colunas de código e nome da tabela emp no terminal local.",
  emp_endpoint: "O IP e a porta não correspondem ao PostgreSQL configurado no executor local.",
  emp_columns: "Não encontramos a tabela emp ou uma das colunas configuradas. Confira o schema e os nomes das colunas.",
  emp_rows: "A tabela emp retornou códigos duplicados, dados vazios ou valores longos demais.",
  emp_limit: "Foram encontradas mais de 200 empresas. Restrinja a leitura às empresas autorizadas.",
  source_unavailable: "Não foi possível conectar ao PostgreSQL. Confira se o servidor está em execução, as credenciais e a configuração de TLS.",
  source_query: "Não foi possível consultar a tabela emp. Confira a permissão de leitura e a disponibilidade do banco.",
  invalid_data: "O banco consultado não corresponde ao banco ANSG configurado.",
  invalid_endpoint: "Confira o IP e a porta informados.",
  busy: "Já há uma consulta em andamento. Aguarde e tente novamente.",
};

function validIp(value: string) {
  return /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(value)
    && value.split(".").every((part) => Number(part) <= 255 && String(Number(part)) === part);
}

function validPort(value: string) {
  return /^[0-9]{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65535;
}

function ConnectionSettings() {
  const navigate = useNavigate({ from: "/configuracoes" });
  const [ip, setIp] = useState("");
  const [port, setPort] = useState(defaultPort);
  const [error, setError] = useState<{ message: string; field?: "ip" | "port" | "company" }>();
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (!saved) return;
      const settings = JSON.parse(saved);
      if (typeof settings?.ip === "string" && validIp(settings.ip) &&
          typeof settings?.port === "string" && validPort(settings.port)) {
        setIp(settings.ip);
        setPort(settings.port);
        if (typeof settings.companyId === "string" && settings.companyId.length <= 1024) {
          setCompanyId(settings.companyId);
        }
      }
    } catch {
      // Invalid or unavailable local storage does not prevent editing the form.
    }
  }, []);

  function validate() {
    const cleanIp = ip.trim();
    const cleanPort = port.trim();
    if (!validIp(cleanIp)) {
      setError({ field: "ip", message: "Informe um endereço IPv4 válido, como 127.0.0.1." });
      return null;
    }
    if (!validPort(cleanPort)) {
      setError({ field: "port", message: "Informe uma porta entre 1 e 65535." });
      return null;
    }
    setError(undefined);
    return { ip: cleanIp, port: String(Number(cleanPort)) };
  }

  async function connect() {
    if (connecting) return;
    const settings = validate();
    if (!settings) return;
    setCompanies(null);
    if (window.location.hostname !== "127.0.0.1" || window.location.protocol !== "http:") {
      setError({ message: localOnlyMessage });
      return;
    }

    setConnecting(true);
    try {
      const response = await fetch("/api/local/ansg/companies", {
        method: "POST",
        mode: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
        headers: { "x-wdtech-ansg-ip": settings.ip, "x-wdtech-ansg-port": settings.port },
      });
      if (response.status === 404) throw new Error(localOnlyMessage);
      const result: unknown = response.headers.get("content-type")?.includes("application/json")
        ? await response.json() : null;
      if (!response.ok) {
        const code = z.object({ error: z.string() }).safeParse(result);
        throw new Error(code.success && Object.hasOwn(connectionErrors, code.data.error)
          ? connectionErrors[code.data.error]
          : "Não foi possível consultar o executor local. Confira o terminal e tente novamente.");
      }
      const parsed = companyResponse.safeParse(result);
      if (!parsed.success) throw new Error("O executor local retornou uma resposta inválida.");
      const available = parsed.data.companies;
      setCompanies(available);
      setCompanyId((current) => available.some((company) => company.id === current) ? current : "");
    } catch (failure) {
      setError({ message: failure instanceof Error && failure.name === "Error"
        ? failure.message : "Não foi possível concluir a consulta local. Confira o servidor e tente novamente." });
    } finally {
      setConnecting(false);
    }
  }

  function save() {
    if (connecting) return;
    const settings = validate();
    if (!settings) return;
    if (!companies?.some((company) => company.id === companyId)) {
      setError({ field: "company", message: "Conecte-se ao ANSG e selecione uma empresa antes de salvar." });
      return;
    }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ ...settings, companyId }));
    } catch {
      setError({ message: "Não foi possível salvar as configurações neste navegador." });
      return;
    }
    toast.success("IP, porta e empresa salvos neste navegador.");
    void navigate({ to: "/" });
  }

  function clearFeedback() {
    setError(undefined);
    setCompanies(null);
    setCompanyId("");
  }

  return (
    <div className="min-h-screen bg-muted/40 text-foreground">
      <main className="mx-auto max-w-xl sm:px-4 sm:py-8">
        <form
          noValidate
          className="min-h-screen bg-background sm:min-h-0 sm:overflow-hidden sm:rounded-lg sm:border"
          onSubmit={(event) => {
            event.preventDefault();
            void connect();
          }}
        >
          <header className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 border-b px-3 py-2 sm:px-4">
            <Button asChild variant="ghost" size="icon" className="size-10">
              <Link to="/" aria-label="Fechar sem salvar" title="Fechar sem salvar">
                <X aria-hidden="true" className="size-5" />
              </Link>
            </Button>
            <h1 className="text-center text-lg font-semibold tracking-tight">Configurações</h1>
            <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Salvar configurações" title="Salvar configurações" disabled={connecting} onClick={save}>
              <Check aria-hidden="true" className="size-5" />
            </Button>
          </header>

          <div className="space-y-4 p-4 sm:p-5">
            <label className="block space-y-1 text-sm font-medium">
              <span>Servidor - IP</span>
              <input
                className={fieldClass}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder="127.0.0.1"
                value={ip}
                disabled={connecting}
                aria-invalid={error?.field === "ip"}
                aria-describedby={error?.field === "ip" ? "ansg-settings-error" : undefined}
                onChange={(event) => { setIp(event.target.value); clearFeedback(); }}
                required
              />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Servidor - Porta</span>
              <input
                className={fieldClass}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={port}
                disabled={connecting}
                aria-invalid={error?.field === "port"}
                aria-describedby={error?.field === "port" ? "ansg-settings-error" : undefined}
                onChange={(event) => { setPort(event.target.value); clearFeedback(); }}
                required
              />
            </label>

            <Button type="submit" variant="secondary" className="h-11 w-full" disabled={connecting} aria-describedby="ansg-connect-hint">
              {connecting ? "Consultando empresas…" : "Conectar"}
            </Button>
            <p id="ansg-connect-hint" className="text-xs text-muted-foreground">
              O executor local consulta a tabela emp em modo somente leitura. Não informe a senha nesta tela.
            </p>

            <label className="block space-y-1 text-sm font-medium">
              <span>Empresa</span>
              <select
                className={fieldClass}
                value={companies?.some((company) => company.id === companyId) ? companyId : ""}
                disabled={!companies?.length || connecting}
                aria-invalid={error?.field === "company"}
                aria-describedby={error?.field === "company" ? "ansg-company-hint ansg-settings-error" : "ansg-company-hint"}
                onChange={(event) => { setCompanyId(event.target.value); setError(undefined); }}
              >
                <option value="">{companies?.length ? "Selecione uma empresa" : "Nenhuma empresa carregada"}</option>
                {companies?.map((company) => <option key={company.id} value={company.id}>{company.name} · {company.id}</option>)}
              </select>
            </label>
            <p id="ansg-company-hint" className="text-xs text-muted-foreground" aria-live="polite">
              {connecting ? "Consultando a tabela emp…" : companies === null ? "Conecte-se ao ANSG para carregar as empresas."
                : companies.length ? "Selecione a empresa e clique no ícone de confirmação para salvar neste navegador."
                : "A conexão foi confirmada, mas o login não encontrou empresas na tabela emp."}
            </p>

            {error && (
              <Alert id="ansg-settings-error" variant="destructive">
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
