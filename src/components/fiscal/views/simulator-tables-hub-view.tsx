import { BookOpen, Calculator, Landmark, Layers, ListChecks, ShieldCheck, Tag } from "lucide-react";
import { useEffect, useState } from "react";

import { DfeRulesView } from "@/components/fiscal/views/dfe-rules-view";
import { LegislacaoView } from "@/components/fiscal/views/legislacao-view";
import { NcmTablesView } from "@/components/fiscal/views/ncm-tables-view";
import { ReformaTributariaView } from "@/components/fiscal/views/reforma-tributaria-view";
import { SimulatorView } from "@/components/fiscal/views/simulator-view";
import { TaxCodesView } from "@/components/fiscal/views/tax-codes-view";
import { Button } from "@/components/ui/button";

export type SimulatorHubTab = "simulador" | "regras-dfe" | "ncm" | "ibscbs" | "cest" | "reforma" | "legislacao";

export function SimulatorTablesHubView({
  initialTab = "simulador",
  onOpenSettings,
}: {
  initialTab?: SimulatorHubTab;
  onOpenSettings: () => void;
}) {
  const [tab, setTab] = useState<SimulatorHubTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button size="sm" variant={tab === "simulador" ? "default" : "outline"} onClick={() => setTab("simulador")}>
          <Calculator className="size-4" /> Simulador IBS/CBS
        </Button>
        <Button size="sm" variant={tab === "regras-dfe" ? "default" : "outline"} onClick={() => setTab("regras-dfe")}>
          <ShieldCheck className="size-4" /> Regras DF-e &amp; NT 2026.008
        </Button>
        <Button size="sm" variant={tab === "ncm" ? "default" : "outline"} onClick={() => setTab("ncm")}>
          <Tag className="size-4" /> Tabela NCM
        </Button>
        <Button size="sm" variant={tab === "ibscbs" ? "default" : "outline"} onClick={() => setTab("ibscbs")}>
          <Layers className="size-4" /> IBS/CBS e cClassTrib
        </Button>
        <Button size="sm" variant={tab === "cest" ? "default" : "outline"} onClick={() => setTab("cest")}>
          <ListChecks className="size-4" /> CEST
        </Button>
        <Button size="sm" variant={tab === "reforma" ? "default" : "outline"} onClick={() => setTab("reforma")}>
          <Landmark className="size-4" /> Reforma 2026–2033
        </Button>
        <Button size="sm" variant={tab === "legislacao" ? "default" : "outline"} onClick={() => setTab("legislacao")}>
          <BookOpen className="size-4" /> Legislação
        </Button>
      </div>

      {tab === "simulador" && <SimulatorView />}
      {tab === "regras-dfe" && <DfeRulesView />}
      {tab === "ncm" && <NcmTablesView showGovMatrix={false} />}
      {tab === "ibscbs" && <TaxCodesView kind="cclasstrib" onOpenSettings={onOpenSettings} />}
      {tab === "cest" && <TaxCodesView kind="cest" onOpenSettings={onOpenSettings} />}
      {tab === "reforma" && <ReformaTributariaView onOpenSettings={onOpenSettings} />}
      {tab === "legislacao" && <LegislacaoView />}
    </div>
  );
}
