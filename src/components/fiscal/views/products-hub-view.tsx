import { ClipboardCheck, FileBarChart2, Package, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import type { ModuleId } from "@/components/fiscal/modules";
import { AuditView } from "@/components/fiscal/views/audit-view";
import { IndividualUpdateView } from "@/components/fiscal/views/individual-update-view";
import { ProductsView } from "@/components/fiscal/views/products-view";
import { ReportsView } from "@/components/fiscal/views/reports-view";
import { Button } from "@/components/ui/button";

export type ProductsHubTab = "catalogo" | "individual" | "auditoria" | "relatorios";

export function ProductsHubView({
  initialTab = "catalogo",
  onNavigate,
  onOpenSettings,
}: {
  initialTab?: ProductsHubTab;
  onNavigate: (id: ModuleId) => void;
  onOpenSettings: () => void;
}) {
  const [tab, setTab] = useState<ProductsHubTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button size="sm" variant={tab === "catalogo" ? "default" : "outline"} onClick={() => setTab("catalogo")}>
          <Package className="size-4" /> Catálogo e EAN
        </Button>
        <Button size="sm" variant={tab === "individual" ? "default" : "outline"} onClick={() => setTab("individual")}>
          <RefreshCw className="size-4" /> Edição Individual e RFB
        </Button>
        <Button size="sm" variant={tab === "auditoria" ? "default" : "outline"} onClick={() => setTab("auditoria")}>
          <ClipboardCheck className="size-4" /> Auditoria
        </Button>
        <Button size="sm" variant={tab === "relatorios" ? "default" : "outline"} onClick={() => setTab("relatorios")}>
          <FileBarChart2 className="size-4" /> Relatórios
        </Button>
      </div>

      {tab === "catalogo" && <ProductsView mode="produtos" onOpenSettings={onOpenSettings} />}
      {tab === "individual" && <IndividualUpdateView onNavigate={onNavigate} />}
      {tab === "auditoria" && <AuditView onOpenSettings={onOpenSettings} onNavigate={onNavigate} />}
      {tab === "relatorios" && <ReportsView />}
    </div>
  );
}
