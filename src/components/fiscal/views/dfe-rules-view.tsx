import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileCode2,
  FileSearch,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  localApi,
  type DfeXmlAuditResponse,
  type Nt2026008CalculationResult,
} from "@/services/local-api";

type DfeSubTab = "matriz" | "calculadora" | "auditor";

function fmtBRL(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function DfeRulesView() {
  const [subTab, setSubTab] = useState<DfeSubTab>("matriz");
  const [referenceDate, setReferenceDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Estado da Calculadora NT 2026.008 (IDs 11, 12, 13 e 14)
  const [quantidade, setQuantidade] = useState("10");
  const [vUnCom, setVUnCom] = useState("100.00");
  const [desconto, setDesconto] = useState("0");
  const [frete, setFrete] = useState("0");
  const [vIcms, setVIcms] = useState("180.00");
  const [vPis, setVPis] = useState("16.50");
  const [vCofins, setVCofins] = useState("76.00");
  const [vIss, setVIss] = useState("0");
  const [aliqCbs, setAliqCbs] = useState("0.9");
  const [aliqIbsUf, setAliqIbsUf] = useState("0.1");
  const [aliqIbsMun, setAliqIbsMun] = useState("0");
  const [redIbs, setRedIbs] = useState("0");
  const [redCbs, setRedCbs] = useState("0");
  const [calcResult, setCalcResult] = useState<Nt2026008CalculationResult | null>(null);
  const [calculating, setCalculating] = useState(false);

  // Estado do Auditor XML (13 regras)
  const [xmlInput, setXmlInput] = useState("");
  const [auditingXml, setAuditingXml] = useState(false);
  const [auditResult, setAuditResult] = useState<DfeXmlAuditResponse | null>(null);

  const rulesQuery = useQuery({
    queryKey: ["local", "dfe-rules", referenceDate],
    queryFn: () => localApi.getDfeRules(referenceDate),
    retry: false,
  });

  const recentXmlsQuery = useQuery({
    queryKey: ["local", "dfe-recent-xmls"],
    queryFn: () => localApi.getRecentDfeXmls(15),
    enabled: subTab === "auditor",
    retry: false,
  });

  useEffect(() => {
    // Ajusta alíquotas de exemplo automaticamente ao alternar entre 2026 (teste) e 2027+
    if (referenceDate >= "2027-01-01" && aliqCbs === "0.9" && aliqIbsUf === "0.1" && aliqIbsMun === "0") {
      setAliqCbs("8.8");
      setAliqIbsUf("0.05");
      setAliqIbsMun("0.05");
    }
  }, [referenceDate, aliqCbs, aliqIbsUf, aliqIbsMun]);

  async function handleCalculateNt2026008() {
    setCalculating(true);
    try {
      const res = await localApi.calculateNt2026008({
        referenceDate,
        useAnsgVigency: true,
        quantidade: Number(quantidade.replace(",", ".")) || 0,
        valorUnitarioComercial: Number(vUnCom.replace(",", ".")) || 0,
        desconto: Number(desconto.replace(",", ".")) || 0,
        frete: Number(frete.replace(",", ".")) || 0,
        vIcms: Number(vIcms.replace(",", ".")) || 0,
        vPis: Number(vPis.replace(",", ".")) || 0,
        vCofins: Number(vCofins.replace(",", ".")) || 0,
        vIss: Number(vIss.replace(",", ".")) || 0,
        aliqCbs: Number(aliqCbs.replace(",", ".")) || 0,
        aliqIbsUf: Number(aliqIbsUf.replace(",", ".")) || 0,
        aliqIbsMun: Number(aliqIbsMun.replace(",", ".")) || 0,
        reducaoIbsPercent: Number(redIbs.replace(",", ".")) || 0,
        reducaoCbsPercent: Number(redCbs.replace(",", ".")) || 0,
      });
      setCalcResult(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao calcular NT 2026.008.");
    } finally {
      setCalculating(false);
    }
  }

  async function handleAuditXml(payload: { xml?: string; idXml?: string }) {
    setAuditingXml(true);
    try {
      const res = await localApi.auditDfeXml({ ...payload, referenceDate });
      setAuditResult(res);
      if (res.summary.violacoes > 0) {
        toast.warning(`Auditoria concluída: ${res.summary.violacoes} violação(ões) e ${res.summary.alertas} alerta(s) encontrados.`);
      } else {
        toast.success(`Auditoria concluída: nenhuma violação nas regras vigentes (${res.summary.conformes} conforme(s)).`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao auditar XML DF-e.");
    } finally {
      setAuditingXml(false);
    }
  }

  const data = rulesQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <ShieldCheck className="size-5 text-primary" />
            Regras DF-e (Nereus / ANSG) &amp; NT 2026.008
          </h2>
          <p className="text-xs text-muted-foreground">
            Leitura em tempo real de <code>fs_regra_dfe</code> / <code>fs_regra_dfe_uf</code>, cálculo oficial de valor líquido sem tributos e soma por fora (NT 2026.008 v1.01/v1.02) e auditoria de XML para todas as 13 regras.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {data?.company && (
            <Badge variant="outline">
              {data.company.fantasia || data.company.razao} · UF: {data.company.uf || "—"}
            </Badge>
          )}
          <input
            type="date"
            aria-label="Data de vigência para avaliação das regras DF-e"
            className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs"
            value={referenceDate}
            onChange={(e) => setReferenceDate(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setReferenceDate("2027-01-01")}
            title="Simular vigência em 01/01/2027 (quando entram em vigor as regras 11, 12 e 13 por fora)"
          >
            Simular 2027
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rulesQuery.isFetching}
            onClick={() => void rulesQuery.refetch()}
          >
            <RefreshCw className={`size-3.5 ${rulesQuery.isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </div>

      {rulesQuery.isError && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Não foi possível consultar fs_regra_dfe no ANSG</AlertTitle>
          <AlertDescription className="text-xs">
            {rulesQuery.error instanceof Error ? rulesQuery.error.message : "Verifique a conexão com o ANSG em Configurações."}
          </AlertDescription>
        </Alert>
      )}

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">Regras DF-e no ANSG</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums">{data?.summary.total ?? 13}</p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">Ativas e vigentes em {referenceDate}</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {data?.summary.vigentesAtivas ?? 0}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">Vigência futura (ativadas na UF)</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {data?.summary.vigenciaFutura ?? 0}
          </p>
        </div>
        <div className="rounded-lg border bg-card p-3">
          <p className="text-[11px] text-muted-foreground">Cobertas pelo motor WDTECH</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-primary">
            {data?.summary.atendidasWdtech ?? 13} / {data?.summary.total ?? 13}
          </p>
        </div>
      </div>

      {/* Sub-abas */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={subTab === "matriz" ? "default" : "outline"} onClick={() => setSubTab("matriz")}>
          <ClipboardCheck className="size-3.5" /> Matriz das 13 Regras DF-e
        </Button>
        <Button size="sm" variant={subTab === "calculadora" ? "default" : "outline"} onClick={() => setSubTab("calculadora")}>
          <Calculator className="size-3.5" /> Calculadora NT 2026.008 (IDs 11–14)
        </Button>
        <Button size="sm" variant={subTab === "auditor" ? "default" : "outline"} onClick={() => setSubTab("auditor")}>
          <FileSearch className="size-3.5" /> Auditor de XML DF-e (13 Regras)
        </Button>
      </div>

      {/* Sub-aba 1: Matriz completa das 13 Regras */}
      {subTab === "matriz" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Regras DF-e configuradas no ANSG (UF {data?.company?.uf || "—"})</CardTitle>
            <CardDescription className="text-xs">
              Consulta em modo somente leitura de <code>public.fs_regra_dfe</code>, <code>fs_regra_dfe_emp</code> e <code>fs_regra_dfe_uf</code> avaliada para a data <strong>{referenceDate}</strong>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/50 text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2">ID</th>
                    <th className="min-w-[240px] px-2.5 py-2">Regra DF-e</th>
                    <th className="min-w-[180px] px-2.5 py-2">Legislação</th>
                    <th className="px-2.5 py-2">Modelo</th>
                    <th className="px-2.5 py-2">Vigência UF</th>
                    <th className="px-2.5 py-2">Status ANSG ({referenceDate})</th>
                    <th className="px-2.5 py-2">Motor WDTECH</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(data?.rules ?? []).map((rule) => (
                    <tr key={rule.id} className={rule.vigenteNaData ? "bg-emerald-500/5" : ""}>
                      <td className="px-2.5 py-2 font-mono font-bold">{rule.id}</td>
                      <td className="px-2.5 py-2">
                        <p className="font-medium leading-snug">{rule.descricao}</p>
                        {rule.resumo && <p className="mt-0.5 text-[11px] text-muted-foreground">{rule.resumo}</p>}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[11px]">{rule.legislacao}</td>
                      <td className="px-2.5 py-2 font-mono">{rule.modelo}</td>
                      <td className="px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                        {rule.dtInicio ? `${rule.dtInicio} → ${rule.dtFinal || "—"}` : "Sem registro na UF"}
                      </td>
                      <td className="px-2.5 py-2">
                        <Badge
                          variant={
                            rule.status === "vigente_ativa"
                              ? "default"
                              : rule.status === "vigencia_futura"
                                ? "secondary"
                                : "outline"
                          }
                          className={rule.status === "vigente_ativa" ? "bg-emerald-600 text-white" : ""}
                        >
                          {rule.statusLabel}
                        </Badge>
                      </td>
                      <td className="px-2.5 py-2">
                        <Badge variant="default" className="gap-1 bg-primary/90 text-[10px]">
                          <CheckCircle2 className="size-3" /> Atendida
                        </Badge>
                      </td>
                    </tr>
                  ))}
                  {!rulesQuery.isLoading && (data?.rules ?? []).length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                        Nenhuma regra DF-e localizada no ANSG.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Sub-aba 2: Calculadora NT 2026.008 (IDs 11, 12, 13 e 14) */}
      {subTab === "calculadora" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Parâmetros — NT 2026.008 (v1.01 e v1.02) · LC 214/2025 art. 12</CardTitle>
              <CardDescription className="text-xs">
                Aplica automaticamente as regras <strong>ID 11 (CBS)</strong>, <strong>ID 12 (IBS UF)</strong>, <strong>ID 13 (IBS Mun)</strong> e <strong>ID 14 (vUnComLiq/vProdLiq/vProdLiqTot)</strong> conforme a vigência em <strong>{referenceDate}</strong>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Quantidade</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">vUnCom (R$)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={vUnCom} onChange={(e) => setVUnCom(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Desconto (R$)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Frete/Acess. (R$)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={frete} onChange={(e) => setFrete(e.target.value)} />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-muted-foreground">ICMS por dentro</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={vIcms} onChange={(e) => setVIcms(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">PIS por dentro</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={vPis} onChange={(e) => setVPis(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">COFINS por dentro</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={vCofins} onChange={(e) => setVCofins(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">ISS por dentro</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={vIss} onChange={(e) => setVIss(e.target.value)} />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <label className="space-y-1">
                  <span className="text-muted-foreground">CBS (%)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={aliqCbs} onChange={(e) => setAliqCbs(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">IBS UF (%)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={aliqIbsUf} onChange={(e) => setAliqIbsUf(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">IBS Mun (%)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={aliqIbsMun} onChange={(e) => setAliqIbsMun(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Red. IBS (%)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={redIbs} onChange={(e) => setRedIbs(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Red. CBS (%)</span>
                  <input className="h-8 w-full rounded border bg-background px-2 font-mono" value={redCbs} onChange={(e) => setRedCbs(e.target.value)} />
                </label>
              </div>

              <Button type="button" size="sm" disabled={calculating} onClick={() => void handleCalculateNt2026008()}>
                <Calculator className="size-3.5" />
                {calculating ? "Calculando..." : "Calcular NT 2026.008"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Demonstrativo Oficial (Valor Líquido + Soma Por Fora)</CardTitle>
              <CardDescription className="text-xs">
                {calcResult ? calcResult.fundamentoLegal : "Clique em Calcular NT 2026.008 para visualizar os valores e a prévia XML."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {calcResult ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant={calcResult.regrasAplicadas.regra14ValorLiquidoSemTributos ? "default" : "outline"}>
                      ID 14 (vProdLiq): {calcResult.regrasAplicadas.regra14ValorLiquidoSemTributos ? "Vigente" : "Inativa"}
                    </Badge>
                    <Badge variant={calcResult.regrasAplicadas.regra11SomaCbsPorFora ? "default" : "outline"}>
                      ID 11 (CBS por fora): {calcResult.regrasAplicadas.regra11SomaCbsPorFora ? "Somando" : "Não soma em " + calcResult.referenceDate.slice(0, 4)}
                    </Badge>
                    <Badge variant={calcResult.regrasAplicadas.regra12SomaIbsUfPorFora ? "default" : "outline"}>
                      ID 12 (IBS UF): {calcResult.regrasAplicadas.regra12SomaIbsUfPorFora ? "Somando" : "Não soma"}
                    </Badge>
                    <Badge variant={calcResult.regrasAplicadas.regra13SomaIbsMunPorFora ? "default" : "outline"}>
                      ID 13 (IBS Mun): {calcResult.regrasAplicadas.regra13SomaIbsMunPorFora ? "Somando" : "Não soma"}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <div className="rounded border p-2">
                      <p className="text-[10px] text-muted-foreground">vUnComLiq (ID 14)</p>
                      <p className="font-mono text-sm font-bold text-primary">{calcResult.items[0]?.vUnComLiq.toFixed(4)}</p>
                    </div>
                    <div className="rounded border p-2">
                      <p className="text-[10px] text-muted-foreground">vProdLiq / vProdLiqTot (ID 14)</p>
                      <p className="font-mono text-sm font-bold text-primary">{fmtBRL(calcResult.totais.vProdLiqTot)}</p>
                    </div>
                    <div className="rounded border p-2">
                      <p className="text-[10px] text-muted-foreground">Base IBS/CBS (vBC)</p>
                      <p className="font-mono text-sm font-bold">{fmtBRL(calcResult.totais.vBCTot)}</p>
                    </div>
                    <div className="rounded border p-2">
                      <p className="text-[10px] text-muted-foreground">CBS / IBS UF / IBS Mun</p>
                      <p className="font-mono text-xs font-semibold">
                        {fmtBRL(calcResult.totais.vCBSTot)} / {fmtBRL(calcResult.totais.vIBSUFTot)} / {fmtBRL(calcResult.totais.vIBSMunTot)}
                      </p>
                    </div>
                    <div className="rounded border p-2">
                      <p className="text-[10px] text-muted-foreground">Acréscimo por fora (IDs 11–13)</p>
                      <p className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400">
                        + {fmtBRL(calcResult.totais.totalPorForaSomado)}
                      </p>
                    </div>
                    <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2">
                      <p className="text-[10px] text-muted-foreground">Total da Venda (vNFTot)</p>
                      <p className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                        {fmtBRL(calcResult.totais.vNFTot)}
                      </p>
                    </div>
                  </div>

                  <pre className="max-h-52 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed">
                    {calcResult.xmlPreview}
                  </pre>
                </>
              ) : (
                <p className="py-8 text-center text-muted-foreground">
                  Preencha os parâmetros à esquerda e clique em <strong>Calcular NT 2026.008</strong>.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sub-aba 3: Auditor de XML DF-e (todas as 13 regras) */}
      {subTab === "auditor" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FileCode2 className="size-4 text-primary" />
                  Colar ou carregar XML de NF-e / NFC-e
                </CardTitle>
                <CardDescription className="text-xs">
                  Verifica objetivamente todas as 13 regras DF-e (incluindo cBenef, MP 1.159, Combustíveis, SINIEF 11/25, SINIEF 32/25, POS IN 1608, VC02-14 e NT 2026.008).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                <textarea
                  className="h-40 w-full rounded-md border border-input bg-background p-2.5 font-mono text-[11px]"
                  placeholder="Cole aqui o conteúdo completo de um XML de NF-e (55) ou NFC-e (65)..."
                  value={xmlInput}
                  onChange={(e) => setXmlInput(e.target.value)}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={auditingXml || !xmlInput.trim()}
                    onClick={() => void handleAuditXml({ xml: xmlInput })}
                  >
                    <FileSearch className="size-3.5" />
                    {auditingXml ? "Auditando..." : "Auditar XML nas 13 Regras"}
                  </Button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs hover:bg-accent">
                    <span>Carregar arquivo .xml</span>
                    <input
                      type="file"
                      accept=".xml,text/xml"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        setXmlInput(text);
                        await handleAuditXml({ xml: text });
                      }}
                    />
                  </label>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Últimos XMLs gravados no ANSG (somente leitura)</CardTitle>
                <CardDescription className="text-xs">
                  Clique em <strong>Auditar</strong> para validar diretamente um XML recente de <code>mv_ldcto_xml</code>.
                </CardDescription>
              </CardHeader>
              <CardContent className="max-h-56 space-y-1.5 overflow-auto text-xs">
                {recentXmlsQuery.isLoading && <p className="text-muted-foreground">Carregando XMLs recentes do ANSG...</p>}
                {!recentXmlsQuery.isLoading && (recentXmlsQuery.data?.items ?? []).length === 0 && (
                  <p className="text-muted-foreground">Nenhum XML recente encontrado em mv_ldcto_xml para esta empresa.</p>
                )}
                {(recentXmlsQuery.data?.items ?? []).map((x) => (
                  <div key={x.idXml} className="flex items-center justify-between gap-2 rounded border p-2">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold">
                        Mod {x.modelo || "—"} · Nº {x.numero || x.idLdcto} · Série {x.serie || "—"}
                      </p>
                      <p className="truncate font-mono text-[10px] text-muted-foreground" title={x.chave}>
                        {x.chave || `ID XML ${x.idXml}`} {x.vNF ? `· R$ ${x.vNF}` : ""}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 px-2 text-[11px]"
                      disabled={auditingXml}
                      onClick={() => void handleAuditXml({ idXml: x.idXml })}
                    >
                      Auditar
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {auditResult && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm">
                      Resultado da Auditoria DF-e — Modelo {auditResult.documento.modelo} · Nº {auditResult.documento.numero} ({auditResult.documento.itens} item(ns))
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Data de referência: {auditResult.referenceDate} · vNF: {fmtBRL(auditResult.documento.vNF)} · vNFTot: {fmtBRL(auditResult.documento.vNFTot)}
                      {auditResult.documento.vProdLiqTot !== null ? ` · vProdLiqTot: ${fmtBRL(auditResult.documento.vProdLiqTot)}` : ""}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <Badge className="bg-emerald-600 text-white">{auditResult.summary.conformes} conforme(s)</Badge>
                    <Badge variant="destructive">{auditResult.summary.violacoes} violação(ões)</Badge>
                    <Badge variant="secondary">{auditResult.summary.alertas} alerta(s)</Badge>
                    <Badge variant="outline">{auditResult.summary.naoAplicaveis} N/A</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/50 text-[11px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2.5 py-2">ID</th>
                        <th className="px-2.5 py-2">Regra</th>
                        <th className="px-2.5 py-2">UF</th>
                        <th className="px-2.5 py-2">Resultado</th>
                        <th className="px-2.5 py-2">Detalhe técnico</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {auditResult.findings.map((f) => (
                        <tr key={f.id} className={f.status === "violacao" ? "bg-destructive/5" : ""}>
                          <td className="px-2.5 py-2 font-mono font-bold">{f.id}</td>
                          <td className="px-2.5 py-2">
                            <p className="font-medium">{f.descricao}</p>
                            <p className="font-mono text-[10px] text-muted-foreground">{f.legislacao}</p>
                          </td>
                          <td className="px-2.5 py-2">
                            <Badge variant={f.ativoNaUf ? "default" : "outline"} className="text-[10px]">
                              {f.ativoNaUf ? "Ativa" : "Inativa"}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-2">
                            {f.status === "conforme" && (
                              <Badge className="gap-1 bg-emerald-600 text-white">
                                <CheckCircle2 className="size-3" /> Conforme
                              </Badge>
                            )}
                            {f.status === "violacao" && (
                              <Badge variant="destructive" className="gap-1">
                                <XCircle className="size-3" /> Violação
                              </Badge>
                            )}
                            {f.status === "alerta" && (
                              <Badge variant="secondary" className="gap-1">
                                <AlertTriangle className="size-3" /> Alerta
                              </Badge>
                            )}
                            {f.status === "nao_aplicavel" && <Badge variant="outline">N/A</Badge>}
                          </td>
                          <td className="px-2.5 py-2 text-[11px] text-muted-foreground">{f.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
