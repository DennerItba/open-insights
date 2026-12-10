import { useQuery } from "@tanstack/react-query";
import { Bell, ChevronLeft, ChevronRight, Lock, Moon, ShieldCheck, Sun } from "lucide-react";
import { useEffect, useState } from "react";

import { FISCAL_MODULES, MODULE_STATUS_META, type ModuleId } from "@/components/fiscal/modules";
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
const GROUPS = ["Principal", "Catálogos Fiscais", "Reforma e Normas", "Auditoria e Escrita", "Sistema"] as const;

export function FiscalManagerApp() {
  const [activeId, setActiveId] = useState<ModuleId>("dashboard");
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(THEME_KEY) === "dark";
    } catch {
      return false;
    }
  });

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const notifsQuery = useQuery({ queryKey: ["local", "notifications"], queryFn: () => localApi.getNotifications(true) });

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

  return (
    <div lang="pt-BR" className="flex min-h-screen bg-background text-foreground">
      {/* Sidebar corporativa azul-marinho recolhível */}
      <aside
        className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200 ${
          collapsed ? "w-[72px]" : "w-72"
        }`}
      >
        <div className="flex items-center justify-between border-b border-sidebar-border px-3 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
              <ShieldCheck className="size-5" />
            </div>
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
            className="rounded-md p-1.5 text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            {collapsed ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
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
                      onClick={() => setActiveId(mod.id)}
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
              <p className="font-mono text-[10px]">
                v{healthQuery.data?.version || "1.0.0"} · {healthQuery.data?.commit || "local"}
              </p>
            </div>
          ) : (
            <p className="text-center font-mono text-[10px]">v{healthQuery.data?.version || "1.0"}</p>
          )}
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-card/95 px-6 py-3 backdrop-blur">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-lg font-bold tracking-tight">
                {activeModule.order}. {activeModule.label}
              </h1>
              <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">{activeModule.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveId("configuracoes")}
              className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs font-medium hover:bg-accent"
              title="Abrir Configurações de conexão ANSG"
            >
              <span
                className={`size-2 rounded-full ${
                  healthQuery.data?.configured ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span className="max-w-[200px] truncate">
                {healthQuery.data?.configured
                  ? healthQuery.data.companyName || `ANSG · Empresa ${healthQuery.data.companyId}`
                  : "ANSG não conectado"}
              </span>
            </button>

            <Badge
              variant={healthQuery.data?.ansgWriteEnabled ? "default" : "outline"}
              className={`gap-1 text-xs ${
                healthQuery.data?.ansgWriteEnabled
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : ""
              }`}
              title={
                healthQuery.data?.ansgWriteEnabled
                  ? "Gravação controlada autorizada exclusivamente para a base ANSG de testes confirmada"
                  : "Modo somente leitura ativo — gravação no ANSG bloqueada"
              }
            >
              {healthQuery.data?.ansgWriteEnabled ? (
                <>
                  <ShieldCheck className="size-3" /> Gravação controlada ANSG
                </>
              ) : (
                <>
                  <Lock className="size-3" /> Somente leitura ANSG
                </>
              )}
            </Badge>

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
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-6">{renderContent()}</main>
      </div>
    </div>
  );
}
