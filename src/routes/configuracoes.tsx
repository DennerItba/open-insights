import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/configuracoes")({
  component: ConnectionSettings,
  head: () => ({ meta: [{ title: "Configurações | WDTECH Fiscal Manager" }] }),
});

const storageKey = "wdtech.fiscal.ansg.connection";
const defaultPort = "5432";
const fieldClass = "h-12 w-full min-w-0 rounded-none border-b border-input bg-transparent px-1 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:text-muted-foreground";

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
  const [error, setError] = useState<{ message: string; field?: "ip" | "port" }>();
  const [showInstructions, setShowInstructions] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (!saved) return;
      const settings = JSON.parse(saved);
      if (typeof settings?.ip === "string" && validIp(settings.ip)) setIp(settings.ip);
      if (typeof settings?.port === "string" && validPort(settings.port)) setPort(settings.port);
    } catch {
      // Invalid or unavailable local storage does not prevent editing the form.
    }
  }, []);

  function validate() {
    const cleanIp = ip.trim();
    const cleanPort = port.trim();
    if (!validIp(cleanIp)) {
      setError({ field: "ip", message: "Informe um endereço IPv4 válido, como 192.168.0.10." });
      return null;
    }
    if (!validPort(cleanPort)) {
      setError({ field: "port", message: "Informe uma porta entre 1 e 65535." });
      return null;
    }
    setError(undefined);
    return { ip: cleanIp, port: String(Number(cleanPort)) };
  }

  function save() {
    const settings = validate();
    if (!settings) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch {
      setError({ message: "Não foi possível salvar as configurações neste navegador." });
      return;
    }
    toast.success("IP e porta salvos neste navegador.");
    void navigate({ to: "/" });
  }

  function clearFeedback() {
    setError(undefined);
    setShowInstructions(false);
  }

  return (
    <div className="min-h-screen bg-muted/40 text-foreground">
      <main className="mx-auto max-w-xl sm:px-4 sm:py-8">
        <form
          noValidate
          className="min-h-screen bg-background sm:min-h-0 sm:overflow-hidden sm:rounded-lg sm:border"
          onSubmit={(event) => {
            event.preventDefault();
            setShowInstructions(Boolean(validate()));
          }}
        >
          <header className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 border-b px-3 py-2 sm:px-4">
            <Button asChild variant="ghost" size="icon" className="size-10">
              <Link to="/" aria-label="Fechar sem salvar" title="Fechar sem salvar">
                <X aria-hidden="true" className="size-5" />
              </Link>
            </Button>
            <h1 className="text-center text-lg font-semibold tracking-tight">Configurações</h1>
            <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Salvar configurações" title="Salvar configurações" onClick={save}>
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
                placeholder="192.168.x.x"
                value={ip}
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
                aria-invalid={error?.field === "port"}
                aria-describedby={error?.field === "port" ? "ansg-settings-error" : undefined}
                onChange={(event) => { setPort(event.target.value); clearFeedback(); }}
                required
              />
            </label>

            <Button type="submit" variant="secondary" className="h-11 w-full" aria-describedby="ansg-connect-hint">
              Conectar
            </Button>
            <p id="ansg-connect-hint" className="text-xs text-muted-foreground">
              O teste de conexão é feito pelo utilitário local, não pelo navegador.
            </p>

            <label className="block space-y-1 text-sm font-medium">
              <span>Empresa</span>
              <select className={fieldClass} defaultValue="" disabled aria-describedby="ansg-company-hint">
                <option value="">Nenhuma empresa carregada</option>
              </select>
            </label>
            <p id="ansg-company-hint" className="text-xs text-muted-foreground">
              A seleção de empresa depende da integração com o serviço local do ANSG.
            </p>

            {error && (
              <Alert id="ansg-settings-error" variant="destructive">
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            )}
            {showInstructions && (
              <Alert className="[overflow-wrap:anywhere]">
                <AlertTitle>Teste a conexão no servidor do ANSG</AlertTitle>
                <AlertDescription>
                  <p>Na máquina que hospeda o PostgreSQL, configure a conexão local da CLI com a porta {Number(port)} em <code>FISCAL_ANSG_LOCAL_PORT</code> e execute <code>npm run fiscal:ansg -- check</code>. A CLI usa <code>127.0.0.1</code> nesse modo. O teste não consulta produtos nem altera o ERP.</p>
                </AlertDescription>
              </Alert>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
