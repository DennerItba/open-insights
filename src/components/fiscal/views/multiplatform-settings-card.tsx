import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Globe, KeyRound, Power, QrCode, Smartphone, UserPlus, Users, Wifi } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { wdtechPrompt } from "@/components/fiscal/wdtech-dialog";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../ui/card";
import { localApi, type LocalSession } from "../../../services/local-api";

const inputClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function MultiplatformSettingsCard() {
  const queryClient = useQueryClient();
  const remoteQuery = useQuery({ queryKey: ["local", "remote-access"], queryFn: localApi.getRemoteAccess });
  const usersQuery = useQuery({ queryKey: ["local", "auth-users"], queryFn: localApi.listAuthUsers });

  const [qrMode, setQrMode] = useState<"external" | "lan">("external");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);

  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<LocalSession["role"]>("analista_fiscal");
  const [creatingUser, setCreatingUser] = useState(false);

  const externalUrl = remoteQuery.data?.tunnel.publicUrl || "";
  const lanUrl = remoteQuery.data?.network.primaryLanUrl || "";
  const activeQrUrl = qrMode === "external" && externalUrl ? externalUrl : lanUrl || remoteQuery.data?.network.localhostUrl || "";

  useEffect(() => {
    if (!activeQrUrl) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(activeQrUrl, { width: 180, margin: 1, color: { dark: "#0b1630", light: "#ffffff" } })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [activeQrUrl]);

  async function handleToggleConfig(patch: { lanAccessEnabled?: boolean; requireAuth?: boolean; autoStartWindows?: boolean }) {
    setSavingCfg(true);
    try {
      await localApi.saveRemoteAccessConfig(patch);
      toast.success("Configuração de acesso multiplataforma atualizada.");
      await queryClient.invalidateQueries({ queryKey: ["local", "remote-access"] });
      await queryClient.invalidateQueries({ queryKey: ["local", "auth-me"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar configuração.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleTunnel(action: "start" | "stop") {
    setTunnelBusy(true);
    try {
      const res = action === "start" ? await localApi.startExternalTunnel() : await localApi.stopExternalTunnel();
      if (action === "start") {
        toast.success(
          res.tunnel.publicUrl
            ? `Acesso externo HTTPS ativo: ${res.tunnel.publicUrl}`
            : "Túnel HTTPS iniciado. Aguarde alguns segundos e atualize.",
        );
        setQrMode("external");
      } else {
        toast.info("Túnel HTTPS externo encerrado.");
      }
      await queryClient.invalidateQueries({ queryKey: ["local", "remote-access"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao controlar túnel HTTPS.");
    } finally {
      setTunnelBusy(false);
    }
  }

  async function handleCreateUser() {
    if (!newUsername.trim() || !newPassword) {
      toast.warning("Informe usuário e senha (mínimo 6 caracteres).");
      return;
    }
    setCreatingUser(true);
    try {
      await localApi.createAuthUser({
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || newUsername.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      toast.success("Usuário criado com sucesso.");
      await queryClient.invalidateQueries({ queryKey: ["local", "auth-users"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar usuário.");
    } finally {
      setCreatingUser(false);
    }
  }

  const remote = remoteQuery.data;

  return (
    <div className="space-y-6">
      {/* Acesso Multiplataforma, Rede Local, Túnel HTTPS e QR Code */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Smartphone className="size-4 text-primary" />
                Acesso Multiplataforma (Windows, Android, iPhone, Tablet e Web)
              </CardTitle>
              <CardDescription>
                PWA instalável com acesso pela rede local e túnel HTTPS externo gratuito (sem expor a porta 5432 do PostgreSQL).
              </CardDescription>
            </div>
            <Badge variant={remote?.tunnel.status === "running" ? "default" : "secondary"}>
              {remote?.tunnel.status === "running" ? "HTTPS Externo Ativo" : "Apenas Rede Local"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1fr_220px]">
            <div className="space-y-3 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="min-w-0 rounded-md border p-2.5">
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <Wifi className="size-3.5 shrink-0" /> Endereço na Rede Local (Wi-Fi)
                  </p>
                  <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono font-semibold" title={lanUrl || ""}>
                      {lanUrl || "Não detectado"}
                    </span>
                    {lanUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 shrink-0 px-2"
                        onClick={() => {
                          void navigator.clipboard.writeText(lanUrl);
                          toast.success("Endereço local copiado.");
                        }}
                      >
                        <Copy className="size-3" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="min-w-0 rounded-md border p-2.5">
                  <p className="flex items-center gap-1.5 text-muted-foreground">
                    <Globe className="size-3.5 shrink-0" /> Endereço Externo (Internet HTTPS)
                  </p>
                  <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono font-semibold" title={externalUrl || ""}>
                      {externalUrl || "Desativado"}
                    </span>
                    {externalUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 shrink-0 px-2"
                        onClick={() => {
                          void navigator.clipboard.writeText(externalUrl);
                          toast.success("Endereço HTTPS externo copiado.");
                        }}
                      >
                        <Copy className="size-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {remote?.tunnel.status === "running" ? (
                  <Button type="button" size="sm" variant="destructive" disabled={tunnelBusy} onClick={() => void handleTunnel("stop")}>
                    <Power className="size-3.5" /> Encerrar túnel HTTPS externo
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={tunnelBusy || !remote?.cloudflaredAvailable || remote?.externalAccessAllowed === false}
                    title={remote?.externalAccessBlockedReason || "Ativar túnel HTTPS gratuito"}
                    onClick={() => void handleTunnel("start")}
                  >
                    <Globe className="size-3.5" /> {tunnelBusy ? "Iniciando túnel HTTPS..." : "Ativar acesso externo HTTPS gratuito"}
                  </Button>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingCfg}
                  onClick={() => void handleToggleConfig({ autoStartWindows: !remote?.autoStart.enabled })}
                >
                  Inicialização com Windows: {remote?.autoStart.enabled ? "Ativada" : "Desativada"}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingCfg}
                  onClick={() => void handleToggleConfig({ requireAuth: !remote?.config.requireAuth })}
                >
                  Login individual local: {remote?.config.requireAuth ? "Obrigatório" : "Opcional"}
                </Button>
              </div>

              <div className="rounded-md border bg-muted/25 p-3 space-y-1 text-[11px] text-muted-foreground">
                <p className="font-semibold text-foreground">Como instalar no celular e tablet:</p>
                <p>• <strong>Android (Chrome):</strong> Escaneie o QR Code → toque no menu ⋮ → <em>Adicionar à tela inicial / Instalar aplicativo</em>.</p>
                <p>• <strong>iPhone / iPad (Safari):</strong> Escaneie o QR Code → toque em <em>Compartilhar</em> → <em>Adicionar à Tela de Início</em>.</p>
                <p>• <strong>Segurança:</strong> Acesso externo e de rede local exige usuário e senha individuais. O banco PostgreSQL (porta 5432) permanece restrito ao servidor Windows.</p>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-md border bg-background p-3 text-center">
              <div className="mb-2 flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={qrMode === "external" && externalUrl ? "default" : "outline"}
                  className="h-6 px-2 text-[10px]"
                  disabled={!externalUrl}
                  onClick={() => setQrMode("external")}
                >
                  HTTPS Externo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={qrMode === "lan" || !externalUrl ? "default" : "outline"}
                  className="h-6 px-2 text-[10px]"
                  onClick={() => setQrMode("lan")}
                >
                  Rede Local
                </Button>
              </div>
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR Code de acesso WDTECH Fiscal" className="size-40 rounded border p-1 bg-white" />
              ) : (
                <div className="flex size-40 items-center justify-center rounded border text-xs text-muted-foreground">
                  <QrCode className="size-8 opacity-40" />
                </div>
              )}
              <p className="mt-1.5 max-w-[190px] truncate font-mono text-[10px] text-muted-foreground" title={activeQrUrl}>
                {activeQrUrl || "—"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Gestão de Usuários e Permissões Individuais */}
      {usersQuery.data && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" />
              Usuários e Sessões Individuais ({usersQuery.data.users.length})
            </CardTitle>
            <CardDescription>
              Cada operador acessa com login e senha próprios e permissões verificadas no servidor.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Usuário (ex: maria.fiscal)"
                className={inputClass}
              />
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Nome completo"
                className={inputClass}
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Senha (mín. 6 caracteres)"
                className={inputClass}
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as LocalSession["role"])}
                className={inputClass}
              >
                <option value="administrador">Administrador</option>
                <option value="analista_fiscal">Analista Fiscal</option>
                <option value="aprovador_fiscal">Aprovador Fiscal</option>
                <option value="operador_autorizado">Operador Autorizado</option>
                <option value="auditor">Auditor</option>
              </select>
              <Button type="button" size="sm" disabled={creatingUser} onClick={() => void handleCreateUser()}>
                <UserPlus className="size-3.5" /> Cadastrar usuário
              </Button>
            </div>

            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Usuário</th>
                    <th className="px-3 py-2">Nome</th>
                    <th className="px-3 py-2">Perfil</th>
                    <th className="px-3 py-2">Situação</th>
                    <th className="px-3 py-2 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {usersQuery.data.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2 font-mono font-semibold">{u.username}</td>
                      <td className="px-3 py-2">{u.displayName}</td>
                      <td className="px-3 py-2">
                        <Badge variant="outline">{u.roleLabel}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={u.active ? "default" : "secondary"}>{u.active ? "Ativo" : "Inativo"}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={async () => {
                              const np = await wdtechPrompt({
                                title: `Redefinir senha — ${u.username}`,
                                message: `Informe a nova senha para o usuário "${u.displayName}" (${u.username}).`,
                                placeholder: "Digite a nova senha (mínimo 6 caracteres)",
                                inputType: "password",
                                minLength: 6,
                                confirmLabel: "Salvar nova senha",
                                tone: "default",
                              });
                              if (!np) return;
                              try {
                                await localApi.updateAuthUser(u.id, { newPassword: np });
                                toast.success(`Senha de ${u.username} atualizada.`);
                                await queryClient.invalidateQueries({ queryKey: ["local", "auth-users"] });
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Erro ao atualizar senha.");
                              }
                            }}
                          >
                            <KeyRound className="size-3" /> Senha
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-[11px]"
                            onClick={async () => {
                              try {
                                await localApi.updateAuthUser(u.id, { active: !u.active });
                                toast.success(`Usuário ${u.username} ${u.active ? "desativado" : "ativado"}.`);
                                await queryClient.invalidateQueries({ queryKey: ["local", "auth-users"] });
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Erro ao atualizar usuário.");
                              }
                            }}
                          >
                            {u.active ? "Desativar" : "Ativar"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
