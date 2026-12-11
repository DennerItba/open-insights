import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarClock, Database, Landmark, RefreshCw, Scale, Store } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

type TabId = "cronograma" | "tratamentos" | "segmentos" | "regimes" | "catalogo-ansg";

export function ReformaTributariaView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>("cronograma");
  const [syncingRtc, setSyncingRtc] = useState(false);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const overviewQuery = useQuery({ queryKey: ["local", "reforma-overview"], queryFn: localApi.getReformaOverview });
  const catalogQuery = useQuery({
    queryKey: ["local", "ansg-catalog"],
    queryFn: localApi.getAnsgCatalog,
    enabled: Boolean(tab === "catalogo-ansg" && healthQuery.data?.configured),
  });

  async function handleSyncRtcFromAnsg() {
    if (syncingRtc) return;
    setSyncingRtc(true);
    try {
      const res = await localApi.syncRtcFromAnsg();
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Catálogo IBS/CBS versionado (${res.snapshot.cstCount} CSTs, ${res.snapshot.cClassTribCount} cClassTribs).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao sincronizar tabelas IBS/CBS do ANSG.");
    } finally {
      setSyncingRtc(false);
    }
  }

  const data = overviewQuery.data;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Landmark className="size-4 text-primary" />
                Motor da Reforma Tributária Brasileira — IBS, CBS e cClassTrib
              </CardTitle>
              <CardDescription>
                EC 132/2023 · LC 214/2025 · LC 227/2026 · Decreto 12.955/2026 · Resolução CGSN 196/2026. Sem alíquotas futuras inventadas.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={data?.rtcStatus.available ? "default" : "outline"}>
                {data?.rtcStatus.available
                  ? `Catálogo RTC: ${data.rtcStatus.cstCount} CST / ${data.rtcStatus.cClassTribCount} cClassTrib`
                  : "Catálogo RTC local pendente"}
              </Badge>
              {healthQuery.data?.configured && (
                <Button size="sm" variant="outline" onClick={() => void handleSyncRtcFromAnsg()} disabled={syncingRtc}>
                  <RefreshCw className={`size-3.5 ${syncingRtc ? "animate-spin" : ""}`} />
                  Versionar CST/cClassTrib do ANSG
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "cronograma", label: "Cronograma 2026–2033", icon: CalendarClock },
                { id: "tratamentos", label: "16 Tratamentos Tributários", icon: Scale },
                { id: "segmentos", label: "17 Segmentos Comerciais", icon: Store },
                { id: "regimes", label: "Simples & Regime Normal", icon: Building2 },
                { id: "catalogo-ansg", label: "Mapeamento Real ANSG", icon: Database },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <Button
                  key={item.id}
                  size="sm"
                  variant={tab === item.id ? "default" : "outline"}
                  onClick={() => setTab(item.id)}
                >
                  <Icon className="size-3.5" /> {item.label}
                </Button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {tab === "cronograma" && data && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.schedule.map((s) => (
            <Card key={s.periodo}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="font-mono text-lg">{s.periodo}</CardTitle>
                  <Badge variant={s.tipoAliquota === "aliquota_teste" ? "default" : "secondary"}>
                    {s.tipoAliquota === "aliquota_teste" ? "Alíquota teste legal" : "Ref. oficial pendente"}
                  </Badge>
                </div>
                <CardDescription className="font-medium text-foreground">{s.fase}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <p>{s.regras}</p>
                <div className="grid grid-cols-2 gap-1.5 pt-2 font-mono text-[11px] text-foreground">
                  <div className="rounded border p-1.5">CBS: {s.cbsTestePercentual !== null ? `${s.cbsTestePercentual}%` : "Ato oficial"}</div>
                  <div className="rounded border p-1.5">
                    IBS: {s.ibsEstadualTestePercentual !== null ? `${s.ibsEstadualTestePercentual}% UF / ${s.ibsMunicipalTestePercentual}% Mun` : "Por ente"}
                  </div>
                  <div className="rounded border p-1.5">PIS/COFINS: {s.pisCofinsExtinto ? "Extinto" : "Vigente"}</div>
                  <div className="rounded border p-1.5">Imp. Seletivo: {s.impostoSeletivoAtivo ? "Ativo" : "Não vigente"}</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "tratamentos" && data && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Tratamentos Tributários Parametrizados (LC 214/2025)</CardTitle>
            <CardDescription>Cada tratamento possui fundamento legal, condições de aplicação e exceções.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Tratamento</th>
                    <th className="px-3 py-2">CST Típico</th>
                    <th className="px-3 py-2">Fundamento Legal</th>
                    <th className="px-3 py-2">Condições</th>
                    <th className="px-3 py-2">Exceções</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.treatments.map((t) => (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{t.nome}</td>
                      <td className="px-3 py-2.5 font-mono">{t.cstTipico}</td>
                      <td className="px-3 py-2.5">{t.fundamento}</td>
                      <td className="max-w-xs px-3 py-2.5 text-muted-foreground">{t.condicoes}</td>
                      <td className="max-w-xs px-3 py-2.5 text-muted-foreground">{t.excecoes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === "segmentos" && data && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.segments.map((seg) => (
            <Card key={seg.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{seg.nome}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-1">
                  {seg.anexos.map((a) => (
                    <Badge key={a} variant="secondary" className="text-[10px]">{a}</Badge>
                  ))}
                </div>
                <p className="text-muted-foreground">{seg.alerta}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "regimes" && data && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.regimes.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{r.nome}</CardTitle>
                  <Badge variant={r.recolheIbsCbsForaDas ? "default" : "secondary"}>
                    {r.recolheIbsCbsForaDas ? "Recolhimento Regular IBS/CBS" : "Recolhimento via DAS/SIMEI"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">{r.observacao}</CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "catalogo-ansg" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Mapeamento Real do Catálogo PostgreSQL ANSG (Somente Leitura)</CardTitle>
            <CardDescription>
              Inspeciona tabelas, colunas e triggers reais em <code>information_schema</code> sem criar ou modificar campos no ERP.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!healthQuery.data?.configured ? (
              <Alert>
                <AlertTitle>Conecte-se ao ANSG para inspecionar o catálogo real</AlertTitle>
                <AlertDescription className="mt-2 flex items-center justify-between gap-3">
                  <span>Informe as credenciais em Configurações para mapear as 13 áreas fiscais do PostgreSQL ANSG.</span>
                  <Button size="sm" onClick={onOpenSettings}>Configurações</Button>
                </AlertDescription>
              </Alert>
            ) : catalogQuery.data ? (
              <>
                <Alert>
                  <AlertTitle>
                    Banco {catalogQuery.data.database} · {catalogQuery.data.totalColumnsMapped} colunas fiscais · {catalogQuery.data.totalTriggersFound} triggers
                  </AlertTitle>
                  <AlertDescription>{catalogQuery.data.notice}</AlertDescription>
                </Alert>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {catalogQuery.data.domains.map((d) => (
                    <div key={d.domain} className="rounded-md border p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">{d.domain}</span>
                        <Badge variant={d.availableInAnsg ? "default" : "destructive"}>
                          {d.availableInAnsg ? `${d.matchedCount} campo(s)` : "Ausente no ANSG"}
                        </Badge>
                      </div>
                      <div className="mt-2 space-y-0.5 font-mono text-[10px] text-muted-foreground">
                        {d.sampleFields.slice(0, 4).map((f, i) => (
                          <p key={i} className="truncate">{f.table}.{f.column} ({f.type})</p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Inspecionando catálogo PostgreSQL em modo somente leitura...</p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
