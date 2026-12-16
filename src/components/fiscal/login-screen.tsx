import { KeyRound, Lock, LogIn, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { localApi } from "../../services/local-api";

type LoginScreenProps = {
  mode: "login" | "bootstrap" | "change_password";
  usernameHint?: string;
  onSuccess: () => void;
};

export function LoginScreen({ mode, usernameHint = "admin", onSuccess }: LoginScreenProps) {
  const [username, setUsername] = useState(usernameHint);
  const [displayName, setDisplayName] = useState("Administrador WDTECH");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (mode === "bootstrap") {
      if (newPassword !== confirmPassword) {
        setErrorMsg("A confirmação de senha não confere.");
        return;
      }
      setSubmitting(true);
      try {
        await localApi.bootstrapAdmin({
          username: username.trim(),
          displayName: displayName.trim() || "Administrador WDTECH",
          password: newPassword,
        });
        toast.success("Administrador inicial provisionado com segurança.");
        onSuccess();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao provisionar administrador.";
        setErrorMsg(msg);
        toast.error(msg);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === "change_password") {
      if (newPassword !== confirmPassword) {
        setErrorMsg("A confirmação da nova senha não confere.");
        return;
      }
      setSubmitting(true);
      try {
        await localApi.changeOwnPassword(password, newPassword);
        toast.success("Senha alterada com segurança. Acesso liberado.");
        onSuccess();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Erro ao alterar senha.";
        setErrorMsg(msg);
        toast.error(msg);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await localApi.login(username.trim(), password);
      toast.success("Acesso autorizado.");
      onSuccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Usuário ou senha inválidos.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      lang="pt-BR"
      className="pwa-safe-top pwa-safe-bottom pwa-safe-x flex min-h-dvh w-full items-center justify-center bg-sidebar px-4 py-8"
    >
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
            {mode === "bootstrap" && (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
                <p className="font-semibold text-primary">Primeiro Acesso — Provisionamento Seguro</p>
                <p className="mt-1 text-muted-foreground">
                  Defina o usuário e uma senha forte (mínimo 8 caracteres, com letras e números) para o Administrador inicial. Nenhuma senha padrão fixa é utilizada.
                </p>
              </div>
            )}

            {mode === "change_password" && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <p className="font-semibold text-amber-700 dark:text-amber-400">Alteração Obrigatória de Senha</p>
                <p className="mt-1 text-muted-foreground">
                  Por segurança, substitua a senha padrão antes de acessar o painel ou habilitar o acesso externo.
                </p>
              </div>
            )}

            {mode !== "change_password" && (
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
            )}

            {mode === "bootstrap" && (
              <label className="block space-y-1.5 text-xs font-medium">
                <span>Nome do Administrador</span>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            )}

            {mode !== "bootstrap" && (
              <label className="block space-y-1.5 text-xs font-medium">
                <span>{mode === "change_password" ? "Senha atual" : "Senha"}</span>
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
            )}

            {mode !== "login" && (
              <>
                <label className="block space-y-1.5 text-xs font-medium">
                  <span>Nova senha segura (mín. 8 caracteres, letras e números)</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    placeholder="Defina uma senha forte"
                  />
                </label>

                <label className="block space-y-1.5 text-xs font-medium">
                  <span>Confirmar nova senha</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    placeholder="Repita a nova senha"
                  />
                </label>
              </>
            )}

            {errorMsg && (
              <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errorMsg}
              </p>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              {mode === "bootstrap" ? (
                <>
                  <ShieldCheck className="size-4" /> {submitting ? "Criando administrador..." : "Criar Administrador e Entrar"}
                </>
              ) : mode === "change_password" ? (
                <>
                  <KeyRound className="size-4" /> {submitting ? "Atualizando senha..." : "Salvar Nova Senha e Continuar"}
                </>
              ) : (
                <>
                  <LogIn className="size-4" /> {submitting ? "Verificando credenciais..." : "Entrar"}
                </>
              )}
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
