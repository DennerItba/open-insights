import { Lock, LogIn } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { localApi } from "../../services/local-api";

export function LoginScreen({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await localApi.login(username.trim(), password);
      toast.success("Acesso autorizado.");
      onLoggedIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Usuário ou senha inválidos.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div lang="pt-BR" className="flex min-h-screen items-center justify-center bg-sidebar px-4 py-8">
      <Card className="w-full max-w-md border-border/60 shadow-2xl">
        <CardHeader className="items-center space-y-3 text-center">
          <img
            src="/branding/wdtech-logo-v2.png"
            alt="Logo WDTECH"
            className="size-16 rounded-full object-contain shadow-sm"
          />
          <div>
            <CardTitle className="font-display text-xl font-bold tracking-tight">
              WDTECH Fiscal Manager
            </CardTitle>
            <CardDescription className="text-xs">
              Inteligência Tributária Nacional · A tecnologia em suas mãos.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <label className="block space-y-1.5 text-xs font-medium">
              <span>Usuário</span>
              <input
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="Digite seu usuário"
              />
            </label>

            <label className="block space-y-1.5 text-xs font-medium">
              <span>Senha</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="Digite sua senha"
              />
            </label>

            {errorMsg && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errorMsg}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              <LogIn className="size-4" />
              {submitting ? "Verificando credenciais..." : "Entrar"}
            </Button>

            <p className="flex items-center justify-center gap-1.5 pt-2 text-center text-[11px] text-muted-foreground">
              <Lock className="size-3" /> Sessão protegida e permissões verificadas no servidor
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
