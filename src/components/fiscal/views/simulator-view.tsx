import { AlertTriangle, Calculator, CheckCircle2, Lock } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type TaxSimulationResult } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SimulatorView() {
  const [valorUnitario, setValorUnitario] = useState("100.00");
  const [quantidade, setQuantidade] = useState("1");
  const [desconto, setDesconto] = useState("0.00");
  const [acrescimos, setAcrescimos] = useState("0.00");
  const [referenceDate, setReferenceDate] = useState("2026-12-09");
  const [regime, setRegime] = useState("lucro_real");
  const [cstIbsCbs, setCstIbsCbs] = useState("000");
  const [cClassTrib, setCClassTrib] = useState("000001");
  const [aliquotaIbsEstadual, setAliquotaIbsEstadual] = useState("0.10");
  const [aliquotaIbsMunicipal, setAliquotaIbsMunicipal] = useState("0.00");
  const [aliquotaCbs, setAliquotaCbs] = useState("0.90");
  const [reducaoIbsPercentual, setReducaoIbsPercentual] = useState("0");
  const [reducaoCbsPercentual, setReducaoCbsPercentual] = useState("0");
  const [diferimentoPercentual, setDiferimentoPercentual] = useState("0");
  const [creditoPresumidoPercentual, setCreditoPresumidoPercentual] = useState("0");
  const [fundamentoLegal, setFundamentoLegal] = useState("LC 214/2025, art. 343 (fase de teste 2026)");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaxSimulationResult | null>(null);

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await localApi.simulateReforma({
        valorUnitario,
        quantidade,
        desconto,
        acrescimos,
        referenceDate,
        regime,
        cstIbsCbs,
        cClassTrib,
        aliquotaIbsEstadual,
        aliquotaIbsMunicipal,
        aliquotaCbs,
        reducaoIbsPercentual,
        reducaoCbsPercentual,
        diferimentoPercentual,
        creditoPresumidoPercentual,
        fundamentoLegal,
      });
      setResult(res);
      if (res.bloqueado) {
        toast.warning("Simulação bloqueada: confira as pendências informadas.");
      } else {
        toast.success("Simulação calculada com aritmética decimal exata (BigInt).");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao simular tributação.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calculator className="size-4 text-primary" />
                Simulador Tributário — IBS e CBS (Precisão Decimal Exata via BigInt)
              </CardTitle>
              <CardDescription>
                Zero ponto flutuante em valores monetários. Bloqueia cálculo conclusivo quando faltam parâmetros obrigatórios ou alíquotas futuras não definidas oficialmente.
              </CardDescription>
            </div>
            <Badge variant="outline" className="gap-1">
              <Lock className="size-3" /> Não altera parâmetros do ANSG
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSimulate} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-medium">
                <span>Valor unitário (R$)</span>
                <input className={`${inputClass} font-mono`} value={valorUnitario} onChange={(e) => setValorUnitario(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Quantidade</span>
                <input className={`${inputClass} font-mono`} value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Desconto (R$)</span>
                <input className={`${inputClass} font-mono`} value={desconto} onChange={(e) => setDesconto(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Acréscimos / Frete / Despesas (R$)</span>
                <input className={`${inputClass} font-mono`} value={acrescimos} onChange={(e) => setAcrescimos(e.target.value)} />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-medium">
                <span>Data de referência</span>
                <input type="date" className={`${inputClass} font-mono`} value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Regime tributário</span>
                <select className={inputClass} value={regime} onChange={(e) => setRegime(e.target.value)}>
                  <option value="lucro_real">Lucro Real</option>
                  <option value="lucro_presumido">Lucro Presumido</option>
                  <option value="simples_nacional_regular_ibscbs">Simples Nacional (Regular IBS/CBS)</option>
                  <option value="simples_nacional">Simples Nacional (DAS)</option>
                  <option value="mei">MEI</option>
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>CST IBS/CBS (3 dígitos)</span>
                <input className={`${inputClass} font-mono`} value={cstIbsCbs} maxLength={3} onChange={(e) => setCstIbsCbs(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>cClassTrib (6 dígitos)</span>
                <input className={`${inputClass} font-mono`} value={cClassTrib} maxLength={6} onChange={(e) => setCClassTrib(e.target.value)} />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-7">
              <label className="space-y-1 text-xs font-medium">
                <span>IBS UF (%)</span>
                <input className={`${inputClass} font-mono`} value={aliquotaIbsEstadual} onChange={(e) => setAliquotaIbsEstadual(e.target.value)} placeholder="Ex: 0.10" />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>IBS Mun. (%)</span>
                <input className={`${inputClass} font-mono`} value={aliquotaIbsMunicipal} onChange={(e) => setAliquotaIbsMunicipal(e.target.value)} placeholder="Ex: 0.00" />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>CBS (%)</span>
                <input className={`${inputClass} font-mono`} value={aliquotaCbs} onChange={(e) => setAliquotaCbs(e.target.value)} placeholder="Ex: 0.90" />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Red. IBS (%)</span>
                <input className={`${inputClass} font-mono`} value={reducaoIbsPercentual} onChange={(e) => setReducaoIbsPercentual(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Red. CBS (%)</span>
                <input className={`${inputClass} font-mono`} value={reducaoCbsPercentual} onChange={(e) => setReducaoCbsPercentual(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Diferimento (%)</span>
                <input className={`${inputClass} font-mono`} value={diferimentoPercentual} onChange={(e) => setDiferimentoPercentual(e.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">
                <span>Créd. Pres. (%)</span>
                <input className={`${inputClass} font-mono`} value={creditoPresumidoPercentual} onChange={(e) => setCreditoPresumidoPercentual(e.target.value)} />
              </label>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[260px] flex-1 space-y-1 text-xs font-medium">
                <span>Fundamento legal da simulação</span>
                <input className={inputClass} value={fundamentoLegal} onChange={(e) => setFundamentoLegal(e.target.value)} />
              </label>
              <Button type="submit" disabled={busy}>
                <Calculator className="size-4" />
                {busy ? "Calculando..." : "Simular tributação"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {result && result.bloqueado && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Cálculo conclusivo bloqueado — pendências detectadas</AlertTitle>
          <AlertDescription className="mt-2 space-y-1">
            {result.pendencias.map((p, i) => (
              <p key={i}>• {p}</p>
            ))}
          </AlertDescription>
        </Alert>
      )}

      {result && !result.bloqueado && result.resultado && (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                Resultado da Simulação Tributária ({result.stage.periodo})
              </CardTitle>
              <Badge variant="secondary">{result.regime.nome}</Badge>
            </div>
            <CardDescription>{result.avisoSimulacao}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Base de Cálculo</p>
                <p className="font-mono text-xl font-bold">R$ {result.resultado.baseCalculo}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">IBS Estadual ({result.resultado.aliquotaEfetivaIbsEstadual}%)</p>
                <p className="font-mono text-xl font-bold">R$ {result.resultado.valorIbsEstadual}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">IBS Municipal ({result.resultado.aliquotaEfetivaIbsMunicipal}%)</p>
                <p className="font-mono text-xl font-bold">R$ {result.resultado.valorIbsMunicipal}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">CBS ({result.resultado.aliquotaEfetivaCbs}%)</p>
                <p className="font-mono text-xl font-bold">R$ {result.resultado.valorCbs}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Valor Diferido</p>
                <p className="font-mono text-lg font-semibold">R$ {result.resultado.valorDiferido}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Crédito Presumido</p>
                <p className="font-mono text-lg font-semibold">R$ {result.resultado.valorCreditoPresumido}</p>
              </div>
              <div className="rounded-md border border-primary/40 bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">Total Líquido IBS + CBS</p>
                <p className="font-mono text-xl font-bold text-primary">R$ {result.resultado.totalTributosIbsCbs}</p>
              </div>
              <div className="rounded-md border p-3">
                <p className="text-xs text-muted-foreground">Total com Tributos</p>
                <p className="font-mono text-xl font-bold">R$ {result.resultado.valorTotalComTributos}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              <strong>Fundamento legal:</strong> {result.fundamentoLegal} · <strong>CST / cClassTrib:</strong> {result.cstIbsCbs} / {result.cClassTrib} · <strong>Vigência:</strong> {result.referenceDate}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
