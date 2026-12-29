import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Bell,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LoginScreen } from "@/components/fiscal/login-screen";
import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { FISCAL_MODULES, PRIMARY_NAV_MODULES, type ModuleId, type PrimaryNavItem } from "@/components/fiscal/modules";
import { useFiscalNavigation } from "@/components/fiscal/navigation-history";
import { CentralAvisosView } from "@/components/fiscal/views/central-avisos-view";
import { DashboardView } from "@/components/fiscal/views/dashboard-view";
import { MassUpdateView } from "@/components/fiscal/views/mass-update-view";
import { NcmCorrectionView } from "@/components/fiscal/views/ncm-correction-view";
import { ProductsHubView, type ProductsHubTab } from "@/components/fiscal/views/products-hub-view";
import { SettingsView } from "@/components/fiscal/views/settings-view";
import { SimulatorTablesHubView, type SimulatorHubTab } from "@/components/fiscal/views/simulator-tables-hub-view";
import { Button } from "@/components/ui/button";
import { localApi, type InAppUpdateJob } from "@/services/local-api";

const THEME_KEY = "wdtech.fiscal.theme";
const MODULE_IDS = FISCAL_MODULES.map((module) => module.id);
const FORM_PROTECTED_MODULES = new Set<ModuleId>([
  "configuracoes",
  "atualizacao-individual",
  "simulacao-tributaria",
  "legislacao",
]);

function resolvePrimarySection(id: ModuleId): PrimaryNavItem["id"] {
  switch (id) {
    case "dashboard":
      return "dashboard";
    case "central-avisos":
      return "central-avisos";
    case "produtos":
    case "consulta-fiscal":
    case "pesquisa-ean":
    case "atualizacao-individual":
    case "auditoria-fiscal":
    case "relatorios":
      return "produtos";
    case "atualizacao-massa":
    case "historico-reversao":
      return "atualizacao-massa";
    case "correcao-ncm":
      return "correcao-ncm";
    case "simulacao-tributaria":
    case "classificacao-ncm":
    case "cest":
    case "cst-csosn":
    case "ibs-cbs":
    case "cclasstrib":
    case "reforma-tributaria":
    case "legislacao":
    case "tabelas-governamentais":
      return "simulacao-tributaria";
    case "configuracoes":
      return "configuracoes";
  }
}

function resolveProductsTab(id: ModuleId): ProductsHubTab {
  if (id === "atualizacao-individual" || id === "consulta-fiscal") return "individual";
  if (id === "auditoria-fiscal") return "auditoria";
  if (id === "relatorios") return "relatorios";
  return "catalogo";
}

function resolveSimulatorTab(id: ModuleId): SimulatorHubTab {
  if (id === "classificacao-ncm") return "ncm";
  if (id === "ibs-cbs" || id === "cclasstrib" || id === "cst-csosn") return "ibscbs";
  if (id === "cest") return "cest";
  if (id === "reforma-tributaria") return "reforma";
  if (id === "legislacao" || id === "tabelas-governamentais") return "legislacao";
  return "simulador";
}

export function FiscalManagerApp() {
  const queryClient = useQueryClient();
  const { activeId, navigate: rawNavigate, goBack: rawGoBack, canGoBack } = useFiscalNavigation(MODULE_IDS);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const notifiedAppUpdateVersion = useRef("");

  const hasOngoingOperation = useCallback(() => {
    if (queryClient.isMutating() > 0) return true;
    const el = mainRef.current;
    if (!el) return false;
    return Boolean(el.querySelector('[aria-busy="true"], button:disabled .animate-spin'));
  }, [queryClient]);

  const confirmLeaveIfNeeded = useCallback(async () => {
    if (hasOngoingOperation()) {
      return wdtechConfirm({
        title: "Operação fiscal em andamento",
        message: "Há uma operação fiscal em andamento nesta tela. Deseja realmente sair antes da conclusão?",
        confirmLabel: "Sair mesmo assim",
        cancelLabel: "Continuar aqui",
        tone: "warning",
      });
    }
    if (hasUnsavedChanges) {
      return wdtechConfirm({
        title: "Alterações não salvas",
        message: "Existem alterações ainda não salvas neste formulário. Deseja sair desta tela e descartar as alterações?",
        confirmLabel: "Descartar e sair",
        cancelLabel: "Continuar editando",
        tone: "warning",
      });
    }
    return true;
  }, [hasOngoingOperation, hasUnsavedChanges]);

  const setActiveId = useCallback(
    (nextId: ModuleId) => {
      if (nextId === activeId) return;
      void (async () => {
        if (!(await confirmLeaveIfNeeded())) return;
        setHasUnsavedChanges(false);
        rawNavigate(nextId);
      })();
    },
    [activeId, confirmLeaveIfNeeded, rawNavigate],
  );

  const goBack = useCallback(() => {
    if (!canGoBack) return;
    void (async () => {
      if (!(await confirmLeaveIfNeeded())) return;
      setHasUnsavedChanges(false);
      rawGoBack();
    })();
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
      if (
        !result ||
        typeof result.authenticated !== "boolean" ||
        typeof result.requireAuth !== "boolean" ||
        typeof result.isRemoteRequest !== "boolean" ||
        typeof result.viaTunnel !== "boolean"
      ) {
        throw new Error("O servidor não retornou uma resposta de autenticação válida.");
      }
      return result;
    },
  });

  useEffect(() => {
    const onAuthRequired = () => {
      void queryClient.invalidateQueries({ queryKey: ["local", "auth-me"] });
    };
    window.addEventListener("wdtech:auth-required", onAuthRequired);
    return () => window.removeEventListener("wdtech:auth-required", onAuthRequired);
  }, [queryClient]);

  const appUpdateQuery = useQuery({
    queryKey: ["local", "app-update"],
    queryFn: () => localApi.getAppUpdate(false),
    staleTime: 15 * 60 * 1000,
    refetchInterval: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const centralAvisosBadgeQuery = useQuery({
    queryKey: ["local", "central-avisos", "abertos", ""],
    queryFn: () => localApi.getCentralAvisos("abertos", ""),
    enabled: Boolean(authMeQuery.data && (!authMeQuery.data.requireAuth || authMeQuery.data.authenticated)),
    staleTime: 60_000,
    retry: false,
  });
  const avisosAbertosCount = centralAvisosBadgeQuery.data?.contadores?.abertos || 0;

  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [inAppJob, setInAppJob] = useState<InAppUpdateJob | null>(null);
  const [showExitModal, setShowExitModal] = useState(false);
  const [exitingApp, setExitingApp] = useState(false);
  const [appExited, setAppExited] = useState(false);

  const isAdminUser = authMeQuery.data?.user?.role === "administrador";
  const canTriggerInAppUpdate =
    isAdminUser || Boolean(authMeQuery.data && !authMeQuery.data.requireAuth && !authMeQuery.data.isRemoteRequest);

  const handleApplyInAppUpdate = useCallback(async () => {
    if (applyingUpdate) return;
    setApplyingUpdate(true);
    setDismissedUpdateVersion(null);
    try {
      const started = await localApi.applyAppUpdate();
      setInAppJob(started);
      const targetVersion = started.targetVersion || appUpdateQuery.data?.latestVersion || null;

      // Polling em tempo real durante download/SHA-256/extração/reinício
      let restartingReached = false;
      for (let i = 0; i < 160; i += 1) {
        await new Promise((r) => window.setTimeout(r, 500));
        try {
          const st = await localApi.getAppUpdateStatus();
          if (st.job) {
            setInAppJob(st.job);
            if (st.job.status === "failed") {
              toast.error("Falha ao aplicar atualização", {
                description: st.job.error || "A versão anterior foi preservada.",
              });
              setApplyingUpdate(false);
              return;
            }
            if (st.job.status === "restarting") {
              restartingReached = true;
            }
          }
          if (restartingReached || st.lastResult?.version === targetVersion) {
            const h = await localApi.health().catch(() => null);
            if (h?.ok && targetVersion && h.version === targetVersion) {
              toast.success(`Sistema atualizado para v${targetVersion}!`, {
                description: "Recarregando a interface na nova versão...",
              });
              window.setTimeout(() => window.location.reload(), 900);
              return;
            }
          }
        } catch {
          // Queda esperada durante os ~2s em que o servidor reinicia na nova versão
          restartingReached = true;
          setInAppJob((prev) =>
            prev
              ? {
                  ...prev,
                  status: "restarting",
                  stage: "restarting",
                  stageLabel: `Reiniciando servidor na versão v${targetVersion || ""}...`,
                  progress: 96,
                }
              : prev,
          );
          const h = await localApi.health().catch(() => null);
          if (h?.ok && (!targetVersion || h.version === targetVersion)) {
            toast.success(`Sistema atualizado para v${h.version}!`, {
              description: "Recarregando a interface na nova versão...",
            });
            window.setTimeout(() => window.location.reload(), 900);
            return;
          }
        }
      }

      // Verifica se houve rollback automático
      const finalSt = await localApi.getAppUpdateStatus().catch(() => null);
      if (finalSt?.lastResult?.rolledBack) {
        toast.warning("Atualização revertida automaticamente", {
          description: finalSt.lastResult.message || "A versão anterior foi restaurada com segurança.",
        });
      } else {
        toast.info("Atualização em finalização", {
          description: "Recarregue a página (Ctrl + F5) para carregar a nova versão.",
        });
      }
      setApplyingUpdate(false);
    } catch (err) {
      toast.error("Não foi possível iniciar a atualização automática", {
        description: err instanceof Error ? err.message : "Erro ao acionar o atualizador.",
      });
      setApplyingUpdate(false);
    }
  }, [applyingUpdate, appUpdateQuery.data?.latestVersion]);

  const handleCheckUpdates = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const fresh = await localApi.getAppUpdate(true);
      queryClient.setQueryData(["local", "app-update"], fresh);
      if (fresh.updateAvailable && fresh.latestVersion && fresh.canAutoApply) {
        setDismissedUpdateVersion(null);
        const canAuto = Boolean(fresh.canAutoApply && canTriggerInAppUpdate);
        toast.info(`Existe uma atualização disponível: v${fresh.latestVersion}`, {
          description: canAuto
            ? `Versão instalada: v${fresh.currentVersion}. Clique em Atualizar agora para atualizar automaticamente pelo sistema.`
            : `Versão instalada: v${fresh.currentVersion}. Faça login como Administrador para aplicar a atualização pelo sistema.`,
          duration: 20000,
          action: canAuto
            ? {
                label: "Atualizar agora",
                onClick: () => void handleApplyInAppUpdate(),
              }
            : undefined,
        });
      } else if (fresh.checkFailed) {
        toast.warning("Não foi possível verificar atualizações agora", {
          description: fresh.errorReason || "Verifique sua conexão com a internet e tente novamente.",
        });
      } else if (fresh.noStableRelease) {
        toast.info(`Você está na versão v${fresh.currentVersion}`, {
          description: "Nenhuma nova release estável foi publicada ainda no GitHub.",
        });
      } else {
        toast.success(`Aplicativo atualizado (v${fresh.currentVersion})`, {
          description: fresh.latestVersion
            ? `Última versão publicada no GitHub: v${fresh.latestVersion}.`
            : "Nenhuma atualização pendente.",
        });
      }
    } catch (err) {
      toast.error("Erro ao verificar atualizações", {
        description: err instanceof Error ? err.message : "Falha na consulta ao servidor local.",
      });
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, handleApplyInAppUpdate, canTriggerInAppUpdate, queryClient]);

  const [portalUrl, setPortalUrl] = useState("");
  const isHostedPortal = window.location.hostname.endsWith(".vercel.app");
  const authUnavailable = authMeQuery.isError || !authMeQuery.data;
  const validPortalUrl = (() => {
    try {
      const u = new URL(portalUrl.trim());
      return u.protocol === "https:" &&
        /^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname) &&
        !u.username &&
        !u.password &&
        !u.port &&
        u.pathname === "/" &&
        !u.search &&
        !u.hash
        ? u.origin
        : "";
    } catch {
      return "";
    }
  })();

  const needsBootstrap = Boolean(authMeQuery.data?.needsBootstrap);
  const mustChangePassword = Boolean(authMeQuery.data?.authenticated && authMeQuery.data?.user?.mustChangePassword);
  const isAuthBlocked = needsBootstrap || mustChangePassword || Boolean(authMeQuery.data?.requireAuth && !authMeQuery.data?.authenticated);
  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health, enabled: !isAuthBlocked && !authUnavailable });

  useEffect(() => {
    if (!authMeQuery.isFetched) return;
    const update = appUpdateQuery.data;
    if (!update?.updateAvailable || !update.latestVersion || !update.canAutoApply) return;
    if (notifiedAppUpdateVersion.current === update.latestVersion) return;

    notifiedAppUpdateVersion.current = update.latestVersion;
    const canAuto = Boolean(update.canAutoApply && canTriggerInAppUpdate);
    toast.info("Existe uma atualização disponível", {
      description: canAuto
        ? `A versão v${update.latestVersion} está pronta para atualização automática direto pelo sistema (atual: v${update.currentVersion}).`
        : `A versão v${update.latestVersion} está disponível (atual: v${update.currentVersion}). Entre como Administrador para atualizar pelo sistema.`,
      duration: 20000,
      action: canAuto
        ? {
            label: "Atualizar agora",
            onClick: () => void handleApplyInAppUpdate(),
          }
        : undefined,
    });
  }, [appUpdateQuery.data, authMeQuery.isFetched, handleApplyInAppUpdate, canTriggerInAppUpdate]);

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

  useEffect(() => {
    if (!isAuthBlocked && !authUnavailable && healthQuery.data && !healthQuery.data.configured && activeId === "dashboard") {
      setActiveId("configuracoes");
    }
  }, [isAuthBlocked, authUnavailable, healthQuery.data, activeId, setActiveId]);

  const activePrimaryId = resolvePrimarySection(activeId);
  const activePrimary = PRIMARY_NAV_MODULES.find((m) => m.id === activePrimaryId) ?? PRIMARY_NAV_MODULES[0]!;

  function renderContent() {
    switch (activePrimaryId) {
      case "dashboard":
        return <DashboardView onNavigate={setActiveId} />;
      case "central-avisos":
        return <CentralAvisosView onNavigate={setActiveId} />;
      case "produtos":
        return (
          <ProductsHubView
            initialTab={resolveProductsTab(activeId)}
            onNavigate={setActiveId}
            onOpenSettings={() => setActiveId("configuracoes")}
          />
        );
      case "correcao-ncm":
        return <NcmCorrectionView onNavigate={setActiveId} />;
      case "atualizacao-massa":
        return <MassUpdateView initialTab={activeId === "historico-reversao" ? "historico" : "nereus"} onNavigate={setActiveId} />;
      case "simulacao-tributaria":
        return (
          <SimulatorTablesHubView
            initialTab={resolveSimulatorTab(activeId)}
            onOpenSettings={() => setActiveId("configuracoes")}
          />
        );
      case "configuracoes":
        return <SettingsView onSaved={() => setActiveId("dashboard")} onNavigate={setActiveId} />;
    }
  }

  if (authUnavailable) {
    return (
      <main lang="pt-BR" className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-md space-y-4 rounded-xl border bg-card p-6 shadow-sm">
          <img src="/branding/wdtech-logo-v2.png" alt="Logo WDTECH" className="mx-auto size-20 object-contain" />
          <h1 className="text-center text-xl font-bold">WDTECH Fiscal Manager</h1>
          <p role="status" className="text-sm text-muted-foreground">
            {authMeQuery.isPending ? "Verificando a conexão segura..." : "Servidor fiscal indisponível."}
          </p>
          {!authMeQuery.isPending && (
            <>
              {isHostedPortal && (
                <div className="space-y-3">
                  <p className="text-sm">Informe o endereço HTTPS do conector da sua empresa.</p>
                  <label htmlFor="portal-url" className="block text-sm font-medium">
                    Endereço do conector
                  </label>
                  <input
                    id="portal-url"
                    type="url"
                    value={portalUrl}
                    onChange={(event) => setPortalUrl(event.target.value)}
                    placeholder="https://...trycloudflare.com"
                    className="w-full rounded-md border bg-background p-2 text-sm"
                  />
                  <Button
                    className="w-full"
                    disabled={!validPortalUrl}
                    onClick={() => {
                      if (validPortalUrl) window.location.assign(validPortalUrl);
                    }}
                  >
                    Abrir servidor da empresa
                  </Button>
                </div>
              )}
              <Button variant="outline" className="w-full" onClick={() => void authMeQuery.refetch()}>
                Tentar novamente
              </Button>
            </>
          )}
        </section>
      </main>
    );
  }

  if (isAuthBlocked) {
    return (
      <LoginScreen
        mode={needsBootstrap ? "bootstrap" : mustChangePassword ? "change_password" : "login"}
        {...(authMeQuery.data?.user?.username ? { usernameHint: authMeQuery.data.user.username } : {})}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["local"] });
        }}
      />
    );
  }

  if (appExited) {
    return (
      <div className="pwa-safe-top pwa-safe-bottom pwa-safe-x flex min-h-dvh w-full items-center justify-center bg-sidebar px-4 py-8 text-sidebar-foreground">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-sidebar-border bg-card p-6 text-center text-card-foreground shadow-2xl">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full border border-border bg-sidebar p-2 shadow-sm">
            <img src="/branding/wdtech-logo-v2.png" alt="Logo WDTECH" className="size-12 object-contain" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-bold tracking-tight">WDTECH Fiscal Manager encerrado</h1>
            <p className="text-xs text-muted-foreground">
              O servidor local foi finalizado com segurança. Você já pode fechar esta janela.
            </p>
          </div>
          <Button type="button" className="w-full" onClick={() => window.close()}>
            Fechar janela
          </Button>
        </div>
      </div>
    );
  }

  const writeActive = Boolean(healthQuery.data?.ansgWriteEnabled);

  return (
    <div className="flex min-h-dvh w-full max-w-full overflow-x-clip bg-background text-foreground">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Barra lateral super enxuta — 5 telas essenciais */}
      <aside
        className={`pwa-safe-top pwa-safe-bottom fixed inset-y-0 left-0 z-40 flex h-dvh max-w-[85vw] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200 lg:sticky lg:top-0 lg:max-w-none lg:translate-x-0 ${
          mobileMenuOpen ? "w-64 translate-x-0" : "-translate-x-full lg:translate-x-0"
        } ${collapsed ? "lg:w-[72px]" : "lg:w-64"}`}
      >
        <div className="flex items-center justify-between border-b border-sidebar-border px-3 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/branding/wdtech-logo-v2.png"
              alt="Logo WDTECH"
              className="size-9 shrink-0 rounded-full object-contain"
            />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-bold tracking-tight text-white">WDTECH Fiscal</p>
                <p className="truncate text-[11px] text-sidebar-foreground/70">Gestão Tributária</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-md p-1.5 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:inline-flex"
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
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

        <nav className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-4" aria-label="Menu principal">
          {PRIMARY_NAV_MODULES.map((mod) => {
            const Icon = mod.icon;
            const isActive = mod.id === activePrimaryId;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => {
                  setActiveId(mod.id);
                  setMobileMenuOpen(false);
                }}
                title={mod.label}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-xs"
                    : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                }`}
              >
                <Icon className="size-4 shrink-0" />
                {!collapsed && <span className="min-w-0 flex-1 truncate">{mod.label}</span>}
                {!collapsed && mod.id === "central-avisos" && avisosAbertosCount > 0 && (
                  <span className="shrink-0 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {avisosAbertosCount > 99 ? "99+" : avisosAbertosCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-sidebar-border px-2.5 py-3 text-[11px] text-sidebar-foreground/75">
          {appUpdateQuery.data?.updateAvailable &&
            appUpdateQuery.data.latestVersion &&
            appUpdateQuery.data.canAutoApply && (
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={() => {
                  setDismissedUpdateVersion(null);
                  if (canTriggerInAppUpdate) {
                    void handleApplyInAppUpdate();
                  } else {
                    toast.info("Faça login como Administrador para aplicar a atualização pelo sistema.");
                  }
                }}
                title={`Atualizar agora para v${appUpdateQuery.data.latestVersion} direto pelo sistema`}
                className={`flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-2 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-70 ${
                  collapsed ? "px-1" : ""
                }`}
              >
                {applyingUpdate ? (
                  <RefreshCw className="size-3.5 shrink-0 animate-spin" />
                ) : (
                  <Download className="size-3.5 shrink-0" />
                )}
                {!collapsed && (
                  <span className="truncate">
                    {applyingUpdate ? "Atualizando..." : `Atualizar v${appUpdateQuery.data.latestVersion}`}
                  </span>
                )}
              </button>
            )}
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdates()}
            title="Verificar se existe uma nova versão no GitHub"
            className={`flex w-full items-center gap-1.5 rounded-md border border-sidebar-border/80 bg-sidebar-accent/40 px-2 py-1.5 text-[11px] font-medium text-sidebar-foreground/90 transition-colors hover:bg-sidebar-accent disabled:opacity-60 ${
              collapsed ? "justify-center px-1" : "justify-between"
            }`}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <RefreshCw className={`size-3 shrink-0 ${checkingUpdate ? "animate-spin" : ""}`} />
              {!collapsed && <span className="truncate">{checkingUpdate ? "Verificando..." : "Verificar atualizações"}</span>}
            </span>
            {!collapsed && (
              <span className="shrink-0 font-mono text-[10px] opacity-75">v{healthQuery.data?.version || "1.0.1"}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              void (async () => {
                if (!(await confirmLeaveIfNeeded())) return;
                setMobileMenuOpen(false);
                setShowExitModal(true);
              })();
            }}
            title={authMeQuery.data?.isRemoteRequest ? "Sair da conta" : "Sair e fechar o aplicativo"}
            className={`flex w-full items-center gap-1.5 rounded-md border border-sidebar-border/80 px-2 py-1.5 text-[11px] font-medium text-sidebar-foreground/85 transition-colors hover:border-destructive/50 hover:bg-destructive/20 hover:text-white ${
              collapsed ? "justify-center px-1" : "justify-start"
            }`}
          >
            <LogOut className="size-3.5 shrink-0" />
            {!collapsed && <span className="truncate">Sair</span>}
          </button>
          {collapsed && (
            <p className="text-center font-mono text-[10px] opacity-70">v{healthQuery.data?.version || "1.0"}</p>
          )}
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip">
        <header
          className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-card/95 px-3 pb-2.5 backdrop-blur sm:px-6 sm:pb-3"
          style={{
            paddingTop: "max(0.65rem, env(safe-area-inset-top, 0px))",
            paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
            paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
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
            {canGoBack && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 shrink-0 gap-1.5 px-2 sm:px-2.5"
                onClick={() => {
                  setMobileMenuOpen(false);
                  goBack();
                }}
                aria-label="Voltar à tela anterior"
              >
                <ArrowLeft className="size-4" />
                <span className="hidden sm:inline">Voltar</span>
              </Button>
            )}
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold tracking-tight sm:text-lg">{activePrimary.label}</h1>
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setActiveId("configuracoes")}
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-background px-2.5 py-1.5 text-left transition-colors hover:bg-accent sm:gap-2.5 sm:px-3"
              title="Abrir Configurações"
            >
              {healthQuery.data?.connected ? (
                <>
                  <span className="max-w-[120px] truncate text-xs font-semibold text-foreground sm:max-w-[220px]">
                    {healthQuery.data.companyRazaoSocial || healthQuery.data.companyName}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium sm:px-2 sm:text-[11px] ${
                      writeActive
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {writeActive ? <ShieldCheck className="size-3" /> : <Lock className="size-3" />}
                    <span className="hidden sm:inline">{writeActive ? "Escrita ativa" : "Somente leitura"}</span>
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="size-2 rounded-full bg-muted-foreground/50" />
                  Desconectado
                </span>
              )}
            </button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="relative"
              onClick={() => setActiveId("central-avisos")}
              aria-label="Abrir Central de Avisos e Saneamento"
              title="Central de Avisos & Saneamento EAN/Fiscal"
            >
              <Bell className="size-4" />
              {avisosAbertosCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                  {avisosAbertosCount > 99 ? "99+" : avisosAbertosCount}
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

        {appUpdateQuery.data?.updateAvailable &&
          appUpdateQuery.data.latestVersion &&
          appUpdateQuery.data.canAutoApply &&
          (applyingUpdate || dismissedUpdateVersion !== appUpdateQuery.data.latestVersion) && (
            <div
              role="status"
              className="border-b border-emerald-500/30 bg-emerald-600/10 px-4 py-2.5 text-xs text-foreground sm:px-6"
            >
              <div className="mx-auto max-w-7xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Sparkles className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <p className="min-w-0">
                      <strong className="font-semibold text-emerald-800 dark:text-emerald-300">
                        Existe uma atualização disponível: v{appUpdateQuery.data.latestVersion}
                      </strong>{" "}
                      <span className="text-muted-foreground">
                        (instalada: v{appUpdateQuery.data.currentVersion}
                        {appUpdateQuery.data.packageSize
                          ? ` · ${(appUpdateQuery.data.packageSize / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`
                          : ""}
                        )
                      </span>
                      {appUpdateQuery.data.releaseNotes && !applyingUpdate && (
                        <span className="ml-2 hidden text-muted-foreground md:inline">
                          — {appUpdateQuery.data.releaseNotes.split(/\r?\n/).find((l) => l.trim())?.slice(0, 110)}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={applyingUpdate}
                      className="h-7 gap-1.5 bg-emerald-600 px-3 text-xs text-white hover:bg-emerald-700"
                      onClick={() => {
                        if (canTriggerInAppUpdate) {
                          void handleApplyInAppUpdate();
                        } else {
                          toast.info("Faça login como Administrador para aplicar a atualização pelo sistema.");
                        }
                      }}
                    >
                      {applyingUpdate ? (
                        <RefreshCw className="size-3.5 animate-spin" />
                      ) : (
                        <Download className="size-3.5" />
                      )}
                      {applyingUpdate ? "Atualizando..." : "Atualizar agora"}
                    </Button>
                    {appUpdateQuery.data.releaseUrl && !applyingUpdate && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2 text-xs"
                        onClick={() => window.open(appUpdateQuery.data!.releaseUrl, "_blank", "noopener,noreferrer")}
                      >
                        Notas <ExternalLink className="size-3" />
                      </Button>
                    )}
                    {!applyingUpdate && (
                      <button
                        type="button"
                        onClick={() => setDismissedUpdateVersion(appUpdateQuery.data!.latestVersion)}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label="Ocultar aviso de atualização"
                        title="Ocultar aviso (permanece disponível no rodapé do menu)"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {applyingUpdate && inAppJob && (
                  <div className="space-y-1 pt-0.5">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{inAppJob.stageLabel}</span>
                      <span className="font-mono tabular-nums">{inAppJob.progress}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-950/15 dark:bg-emerald-100/15">
                      <div
                        className="h-full bg-emerald-600 transition-all duration-300"
                        style={{ width: `${inAppJob.progress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

        <main
          ref={mainRef}
          className="mx-auto w-full min-w-0 max-w-7xl flex-1 overflow-x-clip px-3 py-4 sm:p-6"
          style={{
            paddingBottom: "max(1.5rem, env(safe-area-inset-bottom, 0px))",
            paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
            paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
          }}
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

      {showExitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wdtech-exit-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!exitingApp) setShowExitModal(false);
          }}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b bg-sidebar px-5 py-4 text-white">
              <img
                src="/branding/wdtech-logo-v2.png"
                alt="Logo WDTECH"
                className="size-10 shrink-0 rounded-full object-contain"
              />
              <div className="min-w-0">
                <h2 id="wdtech-exit-dialog-title" className="font-display text-sm font-bold tracking-tight">
                  Sair do WDTECH Fiscal Manager
                </h2>
                <p className="text-[11px] text-white/75">Inteligência Tributária Nacional</p>
              </div>
            </div>

            <div className="space-y-4 p-5">
              <p className="text-xs leading-relaxed text-muted-foreground">
                {authMeQuery.data?.isRemoteRequest
                  ? "Deseja encerrar sua sessão atual e voltar para a tela de login?"
                  : "Deseja encerrar o WDTECH Fiscal Manager com segurança e fechar o sistema?"}
              </p>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={exitingApp}
                  onClick={() => setShowExitModal(false)}
                >
                  Cancelar
                </Button>

                {!authMeQuery.data?.isRemoteRequest && authMeQuery.data?.authenticated && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={exitingApp}
                    onClick={async () => {
                      setExitingApp(true);
                      try {
                        await localApi.logout();
                        setShowExitModal(false);
                        await queryClient.invalidateQueries();
                      } finally {
                        setExitingApp(false);
                      }
                    }}
                  >
                    Trocar usuário
                  </Button>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={exitingApp}
                  className="gap-1.5"
                  onClick={async () => {
                    setExitingApp(true);
                    try {
                      if (authMeQuery.data?.isRemoteRequest) {
                        await localApi.logout();
                        setShowExitModal(false);
                        await queryClient.invalidateQueries();
                        return;
                      }
                      await localApi.exitLocalApp();
                      setShowExitModal(false);
                      setAppExited(true);
                      window.close();
                      window.setTimeout(() => window.close(), 250);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Não foi possível encerrar o aplicativo.");
                    } finally {
                      setExitingApp(false);
                    }
                  }}
                >
                  {exitingApp ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <LogOut className="size-3.5" />
                  )}
                  {exitingApp
                    ? "Encerrando..."
                    : authMeQuery.data?.isRemoteRequest
                      ? "Sair da conta"
                      : "Sair e fechar"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
