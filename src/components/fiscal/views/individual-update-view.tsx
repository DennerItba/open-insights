import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, History, Lock, Play, RotateCcw, Scale, Search, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { OfficialRtcPanel } from "@/components/fiscal/official-rtc-panel";
import { wdtechConfirm } from "@/components/fiscal/wdtech-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ModuleId } from "@/components/fiscal/modules";
import { localApi, type FiscalProposal, type MitAnalysisResult } from "@/services/local-api";

const POSTGRES_BIGINT_MAX = 9223372036854775807n;

function isPersistableAnsgProductId(value: string | undefined): boolean {
  const raw = String(value ?? "").trim();
  if (!/^\d+$/.test(raw)) return false;
  try {
    const id = BigInt(raw);
    return id > 0n && id <= POSTGRES_BIGINT_MAX;
  } catch {
    return false;
  }
}

export function IndividualUpdateView({ onNavigate }: { onNavigate: (id: ModuleId) => void }) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [mit, setMit] = useState<MitAnalysisResult | null>(null);

  const [proposedNcm, setProposedNcm] = useState("");
  const [proposedCest, setProposedCest] = useState("");
  const [proposedCst, setProposedCst] = useState("");
  const [proposedClassTrib, setProposedClassTrib] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [legalBasis, setLegalBasis] = useState("LC 214/2025 · Tabela NCM Oficial Classif");

  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({ ncm: true, cest: false, ibscbs: false });
  const [activeProposal, setActiveProposal] = useState<FiscalProposal | null>(null);
  const [busy, setBusy] = useState(false);

  const writePolicyQuery = useQuery({ queryKey: ["local", "write-policy"], queryFn: localApi.getWritePolicy });
  const writeAuthorized = Boolean(writePolicyQuery.data?.effectiveWriteEnabled);
  const canApplyNow = Boolean(writePolicyQuery.data?.canCurrentUserExecute);
  const blockReasons = writePolicyQuery.data?.blockReasons ?? [];
  const canCreateProposal = Boolean(mit && isPersistableAnsgProductId(mit.produto.id));

  async function handleSearch() {
    if (!query.trim() || searching) return;
    setSearching(true);
    try {
      const res = await localApi.analyzeMit({ query: query.trim(), referenceDate: effectiveDate });
      setMit(res);
      setProposedNcm(res.ncmOficial?.code || "");
      setSelectedFields({ ncm: true, cest: false, ibscbs: false });
      setProposedCest(res.cest.candidates[0]?.cest || res.produto.cestAtual || "");
      setProposedCst(res.produto.cstIbsCbsAtual || "");
      setProposedClassTrib(res.produto.cClassTribAtual || "");
      setActiveProposal(null);
      toast.success("Cadastro e referências fiscais carregados para comparação.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao pesquisar produto.");
    } finally {
      setSearching(false);
    }
  }

  async function handleCreateProposal() {
    if (!mit || busy) return;
    if (!isPersistableAnsgProductId(mit.produto.id)) {
      toast.error("A pesquisa não retornou um produto cadastrado no ANSG. Pesquise pelo código interno ou EAN de um produto antes de gerar uma proposta.");
      return;
    }
    const changes: Array<{ field: string; table: string; beforeValue: string; afterValue: string }> = [];
    if (selectedFields["ibscbs"] && (!mit.ncmOficial || mit.ncmOficial.validFrom > effectiveDate || mit.ncmOficial.validTo < effectiveDate || (selectedFields["ncm"] && proposedNcm.replace(/\D/g, "") !== mit.ncmOficial.code))) {
      toast.warning("Corrija e aplique o NCM primeiro. Depois pesquise novamente para atualizar IBS/CBS.");
      return;
    }
    if (selectedFields["ncm"] && proposedNcm.trim() && proposedNcm.trim() !== mit.produto.ncmAtual.trim()) {
      changes.push({ field: "ncm", table: "public.eq_prod", beforeValue: mit.produto.ncmAtual, afterValue: proposedNcm.replace(/\D/g, "") });
    }
    if (selectedFields["cest"] && proposedCest.trim()) {
      changes.push({ field: "cest", table: "public.tb_ncm", beforeValue: mit.produto.cestAtual, afterValue: proposedCest.replace(/\D/g, "") });
    }
    if (selectedFields["ibscbs"]) {
      changes.push({ field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: mit.produto.cstIbsCbsAtual, afterValue: proposedCst.trim() });
      changes.push({ field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: mit.produto.cClassTribAtual, afterValue: proposedClassTrib.trim() });
    }
    if (!changes.some(c=>c.beforeValue.trim()!==c.afterValue.trim())) {
      toast.warning("Selecione ao menos um campo divergente com valor proposto.");
      return;
    }
    setBusy(true);
    try {
      let authorizedGradeScope: string | undefined;
      if (selectedFields["ibscbs"]) {
        const impact = await localApi.getGradeImpact(mit.produto.id);
        if (!impact) throw new Error("Produto sem grade tributária.");
        if (impact.sharedProductsCount>1) {
          const sample=impact.sharedSample.map(p=>p.id_prod+" · "+p.descricao+" · "+p.ncm).join("\n");
          if (!impact.isHomogeneousNcm || impact.sharedCompaniesCount>1) throw new Error("Grade compartilhada com regras diferentes; separe as grades no Nereus.");
          const confirmedGrade = await wdtechConfirm({
            title: "Grade tributária compartilhada",
            message: `A grade ${impact.idGradeTrib} afeta ${impact.sharedProductsCount} produtos. Confirme que todos possuem a mesma regra tributária nesta operação antes de aplicar à grade inteira.`,
            details: sample,
            confirmLabel: "Aplicar à grade inteira",
            tone: "warning",
          });
          if (!confirmedGrade) return;
          authorizedGradeScope=impact.scopeHash;
        }
      }
      const created = await localApi.createProposal({
        productId: mit.produto.id,
        productDescription: mit.produto.descricao || mit.ncmOficial?.description || "Produto",
        ean: mit.produto.ean,
        changes,
        legalBasis,
        effectiveDate,
        multipleMatches: Boolean(selectedFields["cest"] && mit.cest.multipleMatches),
        ...(authorizedGradeScope ? {authorizedGradeScope} : {}),
      });
      setActiveProposal(created);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success(`Proposta ${created.id.slice(0, 8)} criada (${created.status}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar proposta.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    if (!activeProposal || busy) return;
    setBusy(true);
    try {
      const approved = await localApi.approveProposal(activeProposal.id);
      setActiveProposal(approved);
      await queryClient.invalidateQueries({ queryKey: ["local"] });
      toast.success("Proposta aprovada e pronta para aplicação controlada.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao aprovar proposta.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulate() {
    if (!activeProposal || busy) return;
    setBusy(true);
    try {
      const sim = await localApi.simulateProposal(activeProposal.id);
      toast.success(sim.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha na simulação.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApply() {
    if (!activeProposal || activeProposal.status !== "aprovada" || !canApplyNow || busy) return;
    setBusy(true);
    try {
      const res = await localApi.applyProposal(activeProposal.id);
      if (res.ok) {
        setActiveProposal((prev) => (prev ? { ...prev, status: "aplicada" } : prev));
        toast.success(res.message || "Atualização aplicada e confirmada no PostgreSQL.");
        await queryClient.invalidateQueries({ queryKey: ["local"] });
        if (query.trim()) {
          const refreshed = await localApi.analyzeMit({ query: query.trim(), referenceDate: effectiveDate });
          setMit(refreshed);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível aplicar a atualização.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Alert variant={canApplyNow ? "default" : "destructive"}>
        {canApplyNow ? <ShieldCheck className="size-4" /> : <Lock className="size-4" />}
        <AlertTitle>
          {canApplyNow
            ? "Atualização fiscal autorizada nesta base"
            : writeAuthorized
              ? "Gravação autorizada na base, porém perfil atual sem permissão de execução"
              : "Gravação bloqueada (modo somente leitura)"}
        </AlertTitle>
        <AlertDescription>
          {canApplyNow
            ? "Identidade do banco, cluster PostgreSQL e backup verificável confirmados. Propostas formalmente aprovadas podem ser simuladas e aplicadas com backup automático e reversão disponível."
            : blockReasons.length > 0
              ? `${blockReasons.join(" ")} O fluxo de pesquisa, comparação, geração de proposta, aprovação e simulação permanece disponível.`
              : "A gravação permanece bloqueada até validação da identidade do banco, cluster e backup em 19. Configurações."}
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Atualização Individual Controlada (Fluxo de 12 Etapas)</CardTitle>
          <CardDescription>
            Pesquise um produto ou código NCM/EAN, compare em 3 colunas, selecione os campos coerentes e submeta à fila de aprovação.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Código interno ANSG, EAN ou NCM (ex: 01012100)..."
              />
            </div>
            <input
              type="date"
              className="h-10 rounded-md border border-input bg-background px-3 font-mono text-xs"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
            <Button type="button" onClick={() => void handleSearch()} disabled={searching || !query.trim()}>
              <Search className="size-4" /> {searching ? "Pesquisando..." : "Pesquisar tributação"}
            </Button>
            <Button type="button" variant="outline" onClick={() => onNavigate("legislacao")}>
              <BookOpen className="size-4" /> Conferir legislação
            </Button>
            <Button type="button" variant="outline" onClick={() => onNavigate("historico-reversao")}>
              <History className="size-4" /> Consultar histórico
            </Button>
          </div>

          {mit && (
            <div className="space-y-4 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/25 p-3 text-xs">
                <div>
                  <span className="font-mono font-bold">{mit.produto.id}</span> ·{" "}
                  <span className="font-semibold">{mit.produto.descricao || mit.ncmOficial?.description}</span>
                </div>
                <Badge variant="secondary">{mit.classificacaoLabel}</Badge>
              </div>

              {!canCreateProposal && (
                <Alert variant="destructive">
                  <AlertTitle>Produto não localizado no cadastro do ANSG</AlertTitle>
                  <AlertDescription>
                    Esta consulta é apenas informativa. Não é possível gerar proposta ou gravar alterações sem um código interno numérico de produto retornado pelo ANSG.
                  </AlertDescription>
                </Alert>
              )}

              {(!mit.ncmOficial || mit.ncmOficial.validFrom > effectiveDate || mit.ncmOficial.validTo < effectiveDate) && (
                <Alert variant="destructive">
                  <AlertTitle>NCM exige correção antes de IBS/CBS</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>
                      Confirme a classificação fiscal. As opções por descrição abaixo são apenas sugestões e não comprovam enquadramento.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => onNavigate("correcao-ncm")}>
                        Abrir Correção Inteligente de NCM
                      </Button>
                    </div>
                    {mit.ncmCandidatesByDescription.filter(c => c.validFrom <= effectiveDate && c.validTo >= effectiveDate).map(c => (
                      <Button key={c.code} type="button" variant="outline" className="mt-2 block h-auto whitespace-normal text-left" onClick={() => { setProposedNcm(c.code); setSelectedFields({ ncm: true, cest: false, ibscbs: false }); }}>
                        {c.code} — {c.description}
                      </Button>
                    ))}
                  </AlertDescription>
                </Alert>
              )}
              <OfficialRtcPanel key={mit.produto.id} ncm={proposedNcm} cst={proposedCst} cClassTrib={proposedClassTrib} referenceDate={effectiveDate} initial={mit.officialRtc} onSelect={(cst,ct)=>{setProposedCst(cst);setProposedClassTrib(ct);setSelectedFields(old=>({...old,ibscbs:true}));setActiveProposal(null);}} />
              {/* Comparador em 3 Colunas */}
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                    <tr>
                      <th className="w-10 px-3 py-2">Sel.</th>
                      <th className="px-3 py-2">Campo Fiscal</th>
                      <th className="px-3 py-2">Cadastro Atual ANSG</th>
                      <th className="px-3 py-2">Proposta de Correção</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    <tr className={mit.produto.ncmAtual !== proposedNcm ? "bg-amber-500/10" : ""}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedFields["ncm"])}
                          onChange={(e) => setSelectedFields((s) => ({ ...s, ncm: e.target.checked }))}
                        />
                      </td>
                      <td className="px-3 py-2 font-semibold">NCM (8 dígitos)</td>
                      <td className="px-3 py-2 font-mono">{mit.produto.ncmAtual || "Não informado"}</td>
                      <td className="px-3 py-2">
                        <input className="h-8 w-40 rounded border border-input bg-background px-2 font-mono text-xs" value={proposedNcm} onChange={(e) => setProposedNcm(e.target.value)} />
                      </td>
                    </tr>
                    <tr className={mit.produto.cestAtual !== proposedCest ? "bg-amber-500/10" : ""}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedFields["cest"])}
                          onChange={(e) => setSelectedFields((s) => ({ ...s, cest: e.target.checked }))}
                        />
                      </td>
                      <td className="px-3 py-2 font-semibold">CEST (7 dígitos)</td>
                      <td className="px-3 py-2 font-mono">{mit.produto.cestAtual || "Não informado"}</td>
                      <td className="px-3 py-2">
                        <input className="h-8 w-40 rounded border border-input bg-background px-2 font-mono text-xs" value={proposedCest} onChange={(e) => setProposedCest(e.target.value)} />
                      </td>
                    </tr>
                    <tr className={mit.produto.cstIbsCbsAtual !== proposedCst || mit.produto.cClassTribAtual !== proposedClassTrib ? "bg-amber-500/10" : ""}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedFields["ibscbs"])}
                          onChange={(e) => setSelectedFields((s) => ({ ...s, ibscbs: e.target.checked }))}
                        />
                      </td>
                      <td className="px-3 py-2 font-semibold">CST IBS/CBS + cClassTrib (acoplados)</td>
                      <td className="px-3 py-2 font-mono">
                        {mit.produto.cstIbsCbsAtual || "—"} / {mit.produto.cClassTribAtual || "—"}
                      </td>
                      <td className="flex gap-2 px-3 py-2">
                        <input className="h-8 w-20 rounded border border-input bg-background px-2 font-mono text-xs" placeholder="CST" maxLength={3} value={proposedCst} onChange={(e) => setProposedCst(e.target.value)} />
                        <input className="h-8 w-28 rounded border border-input bg-background px-2 font-mono text-xs" placeholder="cClassTrib" maxLength={6} value={proposedClassTrib} onChange={(e) => setProposedClassTrib(e.target.value)} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <label className="block space-y-1 text-xs font-medium">
                <span>Fundamento legal da proposta</span>
                <input className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs" value={legalBasis} onChange={(e) => setLegalBasis(e.target.value)} />
              </label>

              {/* Botões obrigatórios do fluxo individual */}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void handleCreateProposal()}
                  disabled={busy || !canCreateProposal}
                  title={!canCreateProposal ? "Somente produtos com código numérico real do ANSG podem gerar propostas." : "Gerar proposta para o produto cadastrado no ANSG"}
                >
                  <Scale className="size-4" /> Selecionar alterações / Gerar proposta
                </Button>
                <Button type="button" variant="outline" onClick={() => void handleSimulate()} disabled={!activeProposal || busy}>
                  <Play className="size-4" /> Simular correção
                </Button>
                <Button type="button" onClick={() => void handleApprove()} disabled={!activeProposal || activeProposal.status !== "aguardando_aprovacao" || busy}>
                  <CheckCircle2 className="size-4" /> Aprovar proposta
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void handleApply()}
                  disabled={!activeProposal || activeProposal.status !== "aprovada" || !canApplyNow || busy}
                  title={
                    !canApplyNow
                      ? blockReasons.join(" ") || "Gravação bloqueada"
                      : activeProposal?.status !== "aprovada"
                        ? "A proposta precisa estar aprovada antes de ser aplicada"
                        : "Aplicar alteração aprovada com backup automático"
                  }
                >
                  <ShieldCheck className="size-4" /> Aplicar atualização
                </Button>
                <Button type="button" variant="outline" onClick={() => onNavigate("historico-reversao")}>
                  <RotateCcw className="size-4" /> Reverter atualização
                </Button>
              </div>

              {activeProposal && (
                <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-xs space-y-1">
                  <p className="font-semibold">
                    Proposta {activeProposal.id.slice(0, 8)} · Situação:{" "}
                    <Badge variant={activeProposal.status === "aplicada" ? "default" : "secondary"}>
                      {activeProposal.status === "aprovada"
                        ? "Aprovada (aguardando aplicação — ainda não gravada no ANSG)"
                        : activeProposal.status === "aplicada"
                          ? "Aplicada e confirmada no ANSG"
                          : activeProposal.status}
                    </Badge>{" "}
                    · Vigência: {activeProposal.effectiveDate}
                  </p>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
