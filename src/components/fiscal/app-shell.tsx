import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, ChevronLeft, ChevronRight, Lock, LogOut, Menu, Moon, Sun, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { LoginScreen } from "@/components/fiscal/login-screen";
import { FISCAL_MODULES, MODULE_STATUS_META, type ModuleId } from "@/components/fiscal/modules";
import { useFiscalNavigation } from "@/components/fiscal/navigation-history";
import { AuditView } from "@/components/fiscal/views/audit-view";
import { CentralGovView } from "@/components/fiscal/views/central-gov-view";
import { ConsultaMitView } from "@/components/fiscal/views/consulta-mit-view";
import { DashboardView } from "@/components/fiscal/views/dashboard-view";
import { HistoryView } from "@/components/fiscal/views/history-view";
import { IndividualUpdateView } from "@/components/fiscal/views/individual-update-view";
import { LegislacaoView } from "@/components/fiscal/views/legislacao-view";
import { MassUpdateView } from "@/components/fiscal/views/mass-update-view";
import { NcmTablesView } from "@/components/fiscal/views/ncm-tables-view";
import { PlaceholderView } from "@/components/fiscal/views/placeholder-view";
import { ProductsView } from "@/components/fiscal/views/products-view";
import { ReformaTributariaView } from "@/components/fiscal/views/reforma-tributaria-view";
import { ReportsView } from "@/components/fiscal/views/reports-view";
import { SettingsView } from "@/components/fiscal/views/settings-view";
import { SimulatorView } from "@/components/fiscal/views/simulator-view";
import { TaxCodesView } from "@/components/fiscal/views/tax-codes-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { localApi } from "@/services/local-api";

const THEME_KEY = "wdtech.fiscal.theme";
const MODULE_IDS = FISCAL_MODULES.map((module) => module.id);
const GROUPS = ["Principal", "Catálogos Fiscais", "Reforma e Normas", "Auditoria e Escrita", "Sistema"] as const;
const FORM_PROTECTED_MODULES = new Set<ModuleId>([
  "configuracoes",
  "atualizacao-individual",
  "simulacao-tributaria",
  "legislacao",
]);

export function FiscalManagerApp() {
  const queryClient = useQueryClient();
  const { activeId, navigate: rawNavigate, goBack: rawGoBack, canGoBack } = useFiscalNavigation(MODULE_IDS);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  const hasOngoingOperation = useCallback(() => {
    if (queryClient.isMutating() > 0) return true;
    const el = mainRef.current;
    if (!el) return false;
    return Boolean(el.querySelector('[aria-busy="true"], button:disabled .animate-spin'));
  }, [queryClient]);

  const confirmLeaveIfNeeded = useCallback(() => {
    if (hasOngoingOperation()) {
      return window.confirm(
        "Há uma operação fiscal em andamento nesta tela. Deseja realmente sair antes da conclusão?",
      );
    }
    if (hasUnsavedChanges) {
      return window.confirm(
        "Existem alterações ainda não salvas neste formulário. Deseja sair desta tela e descartar as alterações?",
      );
    }
    return true;
  }, [hasOngoingOperation, hasUnsavedChanges]);

  const setActiveId = useCallback(
    (nextId: ModuleId) => {
      if (nextId === activeId) return;
      if (!confirmLeaveIfNeeded()) return;
      setHasUnsavedChanges(false);
      rawNavigate(nextId);
    },
    [activeId, confirmLeaveIfNeeded, rawNavigate],
  );

  const goBack = useCallback(() => {
    if (!canGoBack) return;
    if (!confirmLeaveIfNeeded()) return;
    setHasUnsavedChanges(false);
    rawGoBack();
  }, [canGoBack, confirmLeaveIfNeeded, rawGoBack]);

  useEffect(() => {
    setHasUnsavedChanges(false);
  }, [activeId]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges || hasOngoingOperation()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges, hasOngoingOperation]);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(THEME_KEY) === "dark";
    } catch {
      return false;
    }
  });

  const authMeQuery = useQuery({
    queryKey: ["local", "auth-me"],
    queryFn: async () => {
      const result = await localApi.getAuthMe();
      if (!result || typeof result.authenticated !== "boolean" || typeof result.requireAuth !== "boolean" ||
          typeof result.isRemoteRequest !== "boolean" || typeof result.viaTunnel !== "boolean") {
        throw new Error("O servidor não retornou uma resposta de autenticação válida.");
      }
      return result;
    },
  });
  const [portalUrl, setPortalUrl] = useState("");
  const [companyCode, setCompanyCode] = useState("");
  const [registryBusy, setRegistryBusy] = useState(false);
  const [registryError, setRegistryError] = useState("");
  const registryBase = String(import.meta.env.VITE_WDTECH_REGISTRY_URL || "");
  async function openCompany() {
    if (registryBusy || !/^[A-Z0-9]{8,32}$/.test(companyCode.trim().toUpperCase())) return;
    setRegistryBusy(true);
    setRegistryError("");
    try {
      const base = new URL(registryBase);
      if (base.protocol !== "https:" || base.username || base.password || base.port || base.pathname !== "/" || base.search || base.hash) throw new Error("Registro indisponível");
      const response = await fetch(new URL("/v1/resolve", base), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyCode: companyCode.trim().toUpperCase() }),
        signal: AbortSignal.timeout(10000),
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Servidor indisponível");
      const result = await response.json();
      const target = new URL(result.publicUrl);
      if (target.protocol !== "https:" || target.username || target.password || target.port || target.pathname !== "/" || target.search || target.hash ||
          typeof result.expiresAt !== "number" || result.expiresAt <= Date.now()) throw new Error("Endereço inválido");
      window.location.assign(target.origin);
    } catch {
      setRegistryError("Servidor indisponível ou código inválido. Confira o código e tente novamente.");
    } finally {
      setRegistryBusy(false);
    }
  }
  const isHostedPortal = window.location.hostname.endsWith(".vercel.app");
  const authUnavailable = authMeQuery.isError || !authMeQuery.data;
  const validPortalUrl = (() => {
    try {
      const u = new URL(portalUrl.trim());
      return u.protocol === "https:" && /^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname) &&
        !u.username && !u.password && !u.port && u.pathname === "/" && !u.search && !u.hash ? u.origin : "";
    } catch { return ""; }
  })();
  const needsBootstrap = Boolean(authMeQuery.data?.needsBootstrap);
  const mustChangePassword = Boolean(authMeQuery.data?.authenticated && authMeQuery.data?.user?.mustChangePassword);
  const isAuthBlocked = needsBootstrap || mustChangePassword || Boolean(authMeQuery.data?.requireAuth && !authMeQuery.data?.authenticated);
  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health, enabled: !isAuthBlocked && !authUnavailable });
  const notifsQuery = useQuery({
    queryKey: ["local", "notifications"],
    queryFn: () => localApi.getNotifications(true),
    enabled: !isAuthBlocked && !authUnavailable,
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      window.localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  // Em nova instalação sem banco/empresa configurados, abre automaticamente a tela universal de Configurações
  useEffect(() => {
    if (!isAuthBlocked && !authUnavailable && healthQuery.data && !healthQuery.data.configured && activeId === "dashboard") {
      setActiveId("configuracoes");
    }
  }, [isAuthBlocked, healthQuery.data, activeId]);

  const activeModule = FISCAL_MODULES.find((m) => m.id === activeId) ?? FISCAL_MODULES[0]!;
  const statusMeta = MODULE_STATUS_META[activeModule.status];

  function renderContent() {
    switch (activeId) {
      case "dashboard":
        return <DashboardView onNavigate={setActiveId} />;
      case "consulta-fiscal":
        return <ConsultaMitView onOpenSettings={() => setActiveId("configuracoes")} />;
      case "produtos":
        return <ProductsView mode="produtos" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "pesquisa-ean":
        return <ProductsView mode="ean" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "classificacao-ncm":
        return <NcmTablesView showGovMatrix={false} />;
      case "tabelas-governamentais":
        return <CentralGovView />;
      case "relatorios":
        return <ReportsView />;
      case "cest":
        return <TaxCodesView kind="cest" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "cst-csosn":
        return <TaxCodesView kind="cst-csosn" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "ibs-cbs":
        return <TaxCodesView kind="ibs-cbs" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "cclasstrib":
        return <TaxCodesView kind="cclasstrib" onOpenSettings={() => setActiveId("configuracoes")} />;
      case "reforma-tributaria":
        return <ReformaTributariaView onOpenSettings={() => setActiveId("configuracoes")} />;
      case "legislacao":
        return <LegislacaoView />;
      case "simulacao-tributaria":
        return <SimulatorView />;
      case "auditoria-fiscal":
        return <AuditView onOpenSettings={() => setActiveId("configuracoes")} />;
      case "atualizacao-individual":
        return <IndividualUpdateView onNavigate={setActiveId} />;
      case "atualizacao-massa":
        return <MassUpdateView />;
      case "historico-reversao":
        return <HistoryView />;
      case "configuracoes":
        return <SettingsView onSaved={() => setActiveId("dashboard")} onNavigate={setActiveId} />;
      default:
        return <PlaceholderView module={activeModule} />;
    }
  }

  if (authUnavailable) {
    return (
      <main lang="pt-BR" className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-md space-y-4 rounded-xl border bg-card p-6 shadow-sm">
          <img src="/branding/wdtech-logo-v2.png" alt="Logo WDTECH" className="mx-auto size-20 object-contain" />
          <h1 className="text-center text-xl font-bold">WDTECH Fiscal Manager</h1>
          <p role="status" className="text-sm text-muted-foreground">
            {authMeQuery.isPending ? "Verificando a conexão segura..." : "Servidor fiscal indisponível. Nenhuma sessão foi autenticada."}
          </p>
          {!authMeQuery.isPending && (
            <>
              {isHostedPortal && (
                <div className="space-y-3">
                  {registryBase ? (
                    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void openCompany(); }}>
                      <p className="text-sm">Informe o código fornecido pela WDTECH. O usuário e a senha serão solicitados diretamente pelo servidor da empresa.</p>
                      <label htmlFor="company-code" className="block text-sm font-medium">Código da empresa</label>
                      <input id="company-code" value={companyCode} onChange={(event) => setCompanyCode(event.target.value.toUpperCase())} maxLength={32} autoComplete="off" className="w-full rounded-md border bg-background p-2 text-sm" />
                      <Button type="submit" className="w-full" disabled={registryBusy || !/^[A-Z0-9]{8,32}$/.test(companyCode.trim())}>{registryBusy ? "Localizando servidor..." : "Continuar para o login"}</Button>
                      {registryError && <p role="alert" className="text-sm text-destructive">{registryError}</p>}
                    </form>
                  ) : (
                    <>
                  <p className="text-sm">Informe o endereço HTTPS do túnel gerado em 19. Configurações na instalação WDTECH da sua empresa. O login será realizado diretamente nesse servidor, não neste portal.</p>
                  <label htmlFor="portal-url" className="block text-sm font-medium">Endereço do conector da empresa</label>
                  <input id="portal-url" type="url" value={portalUrl} onChange={(event) => setPortalUrl(event.target.value)} placeholder="https://...trycloudflare.com" className="w-full rounded-md border bg-background p-2 text-sm" />
                  <Button className="w-full" disabled={!validPortalUrl} onClick={() => { if (validPortalUrl) window.location.assign(validPortalUrl); }}>Abrir servidor da empresa</Button>
                  <p className="text-xs text-muted-foreground">Use somente o endereço fornecido pelo responsável pela instalação da sua empresa.</p>
                    </>
                  )}
                </div>
              )}
              <Button variant="outline" className="w-full" onClick={() => void authMeQuery.refetch()}>Tentar novamente</Button>
            </>
          )}
        </section>
      </main>
    );
  }

  if (isAuthBlocked) {
    const screenMode = needsBootstrap ? "bootstrap" : mustChangePassword ? "change_password" : "login";
    return (
      <LoginScreen
        mode={screenMode}
        usernameHint={authMeQuery.data?.user?.username || "admin"}
        onSuccess={() => void queryClient.invalidateQueries()}
      />
    );
  }

  return (
    <div lang="pt-BR" className="flex min-h-screen bg-background text-foreground">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar corporativa azul-marinho recolhível (responsiva para mobile/tablet/desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200 lg:sticky lg:top-0 lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0 w-72" : "-translate-x-full lg:translate-x-0"
        } ${collapsed ? "lg:w-[72px]" : "lg:w-72"}`}
      >
        <div className="flex items-center justify-between border-b border-sidebar-border px-3 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/branding/wdtech-logo-v2.png"
              alt="Logo WDTECH"
              className="size-10 shrink-0 rounded-full object-contain"
            />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold tracking-tight text-white">WDTECH Fiscal Manager</p>
                <p className="truncate text-[11px] text-sidebar-foreground/75">Inteligência Tributária Nacional</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-md p-1.5 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:inline-flex"
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1.5 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:hidden"
            aria-label="Fechar menu"
          >
            <X className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3" aria-label="Menu principal">
          {GROUPS.map((group) => {
            const items = FISCAL_MODULES.filter((m) => m.group === group);
            return (
              <div key={group} className="space-y-1">
                {!collapsed && (
                  <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                    {group}
                  </p>
                )}
                {items.map((mod) => {
                  const Icon = mod.icon;
                  const isActive = mod.id === activeId;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => {
                        setActiveId(mod.id);
                        setMobileMenuOpen(false);
                      }}
                      title={`${mod.order}. ${mod.label} (${MODULE_STATUS_META[mod.status].label})`}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                        isActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-xs"
                          : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <Icon className="size-4 shrink-0" />
                      {!collapsed && (
                        <>
                          <span className="min-w-0 flex-1 truncate">
                            {mod.order}. {mod.label}
                          </span>
                          {mod.status === "bloqueado" && <Lock className="size-3 shrink-0 opacity-75" />}
                          {mod.status === "nao_implementado" && (
                            <span className="shrink-0 rounded bg-sidebar-accent px-1.5 py-0.5 text-[9px] text-sidebar-foreground/70">
                              E2
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border px-3 py-3 text-[11px] text-sidebar-foreground/65">
          {!collapsed ? (
            <div className="space-y-0.5">
              <p className="font-medium text-sidebar-foreground/90">A tecnologia em suas mãos.</p>
              <p className="font-mono text-[10px]">v{healthQuery.data?.version || "1.0.0"}</p>
            </div>
          ) : (
            <p className="text-center font-mono text-[10px]">v{healthQuery.data?.version || "1.0"}</p>
          )}
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-card/95 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="shrink-0 lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 shrink-0 gap-1.5 px-2.5"
              disabled={!canGoBack}
              onClick={() => {
                setMobileMenuOpen(false);
                goBack();
              }}
              aria-label="Voltar à tela anterior"
              title={canGoBack ? "Voltar à tela anterior" : "Nenhuma tela anterior no aplicativo"}
            >
              <ArrowLeft className="size-4" />
              <span>Voltar</span>
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-base font-bold tracking-tight sm:text-lg">
                  {activeModule.order}. {activeModule.label}
                </h1>
                <Badge variant={statusMeta.variant} className="hidden sm:inline-flex">{statusMeta.label}</Badge>
              </div>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">{activeModule.description}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveId("configuracoes")}
              className="inline-flex items-center gap-3 rounded-lg border bg-background px-3.5 py-1.5 text-left transition-colors hover:bg-accent"
              title="Gerenciar conexão da empresa em Configurações"
            >
              {healthQuery.data?.connected ? (
                <>
                  <div className="min-w-0 leading-tight">
                    <p className="max-w-[260px] truncate text-xs font-semibold text-foreground">
                      {healthQuery.data.companyRazaoSocial || healthQuery.data.companyName}
                    </p>
                    {healthQuery.data.companyCnpj && (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        CNPJ {healthQuery.data.companyCnpj}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    Empresa conectada
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="size-2 rounded-full bg-muted-foreground/50" />
                  Empresa desconectada
                </span>
              )}
            </button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="relative"
              onClick={() => setActiveId("tabelas-governamentais")}
              aria-label="Central de notificações fiscais"
              title="Central de notificações fiscais"
            >
              <Bell className="size-4" />
              {(notifsQuery.data?.unreadCount ?? 0) > 0 && (
                <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-white">
                  {Math.min(9, notifsQuery.data?.unreadCount ?? 0)}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setDark((v) => !v)}
              aria-label={dark ? "Ativar tema claro" : "Ativar tema escuro"}
              title={dark ? "Tema claro" : "Tema escuro"}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            {authMeQuery.data?.authenticated && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                title={`Sair (${authMeQuery.data.user?.displayName || authMeQuery.data.user?.username})`}
                onClick={async () => {
                  await localApi.logout();
                  await queryClient.invalidateQueries();
                }}
              >
                <LogOut className="size-3.5" />
                <span className="hidden sm:inline">Sair</span>
              </Button>
            )}
          </div>
        </header>

        <main
          ref={mainRef}
          className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6"
          onInput={(e) => {
            if (!FORM_PROTECTED_MODULES.has(activeId)) return;
            const target = e.target as HTMLElement | null;
            if (!target) return;
            const placeholder = (target.getAttribute("placeholder") || "").toLowerCase();
            if (placeholder.includes("pesquis") || placeholder.includes("código interno") || placeholder.includes("digite código")) {
              return;
            }
            setHasUnsavedChanges(true);
          }}
          onSubmit={() => setHasUnsavedChanges(false)}
          onClick={(e) => {
            const btn = (e.target as HTMLElement | null)?.closest("button");
            if (!btn) return;
            const txt = (btn.textContent || "").toLowerCase();
            if (txt.includes("salvar") || txt.includes("cadastrar") || txt.includes("aplicar") || txt.includes("aprovar")) {
              setHasUnsavedChanges(false);
            }
          }}
        >
          {renderContent()}
        </main>
      </div>
    </div>
  );
}
