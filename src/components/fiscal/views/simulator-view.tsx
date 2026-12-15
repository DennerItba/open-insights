import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BookOpen, Calculator, CheckCircle2, Lock, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type OfficialRtcLegalBasis, type TaxSimulationResult } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

type LegalBasisGroup = "normas" | "tratamentos" | "rfb" | "biblioteca";

type LegalBasisOption = {
  key: string;
  group: LegalBasisGroup;
  label: string;
  value: string;
  detail?: string | undefined;
  reference?: string | undefined;
  cst?: string | undefined;
  cClassTrib?: string | undefined;
};

const DEFAULT_LEGAL_KEY = "norma:lc-214-2025-art-343";
const DEFAULT_LEGAL_VALUE = "LC 214/2025, art. 343 (fase de teste 2026)";

const DEFAULT_LEGAL_OPTION: LegalBasisOption = {
  key: DEFAULT_LEGAL_KEY,
  group: "normas",
  label: "LC 214/2025, art. 343 — Fase de teste 2026 (IBS 0,1% + CBS 0,9%)",
  value: DEFAULT_LEGAL_VALUE,
  detail: "Alíquotas de teste em 2026 (CBS 0,9% e IBS estadual 0,1%), compensáveis com PIS/COFINS ou dispensadas mediante cumprimento das obrigações acessórias.",
  reference: "Lei Complementar nº 214/2025 · Vigência 2026",
};

const FALLBACK_NORMAS: LegalBasisOption[] = [
  DEFAULT_LEGAL_OPTION,
  {
    key: "norma:ec-132-2023",
    group: "normas",
    label: "EC 132/2023 — Emenda Constitucional da Reforma Tributária",
    value: "Emenda Constitucional nº 132/2023",
    detail: "Altera o Sistema Tributário Nacional, institui IBS, CBS e Imposto Seletivo e define a transição 2026–2033.",
    reference: "Congresso Nacional / Planalto",
  },
  {
    key: "norma:lc-214-2025",
    group: "normas",
    label: "LC 214/2025 — Institui IBS, CBS e Imposto Seletivo (Regra Geral e Anexos I a XV)",
    value: "Lei Complementar nº 214/2025",
    detail: "Institui IBS, CBS e Imposto Seletivo; define fato gerador, base de cálculo, não cumulatividade plena, regimes diferenciados e específicos.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:lc-227-2026",
    group: "normas",
    label: "LC 227/2026 — Comitê Gestor do IBS (CGIBS), Contencioso e Ajustes LC 214 / LC 123",
    value: "Lei Complementar nº 227/2026",
    detail: "Institui o Comitê Gestor do IBS (CGIBS), regulamenta o contencioso administrativo do IBS e ajustes na LC 214/2025 e LC 123/2006.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:lc-123-2006",
    group: "normas",
    label: "LC 123/2006 — Estatuto do Simples Nacional (DAS / MEI / Opção Regular IBS-CBS)",
    value: "Lei Complementar nº 123/2006 (Simples Nacional)",
    detail: "Estatuto Nacional da Microempresa e da Empresa de Pequeno Porte; disciplina o recolhimento no DAS e a convivência com IBS/CBS.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:lc-87-1996",
    group: "normas",
    label: "LC 87/1996 (Lei Kandir) — Normas Gerais do ICMS na Transição 2026–2032",
    value: "Lei Complementar nº 87/1996 (Lei Kandir — ICMS)",
    detail: "Normas gerais do ICMS sobre circulação de mercadorias e serviços de transporte/comunicação, com redução escalonada entre 2029 e 2032.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:lc-116-2003",
    group: "normas",
    label: "LC 116/2003 — Normas Gerais do ISSQN na Transição 2026–2032",
    value: "Lei Complementar nº 116/2003 (ISSQN)",
    detail: "Normas gerais do Imposto Sobre Serviços de Qualquer Natureza (ISSQN), com redução progressiva de 2029 a 2032.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:dec-12955-2026",
    group: "normas",
    label: "Decreto nº 12.955/2026 — Regulamento da CBS",
    value: "Decreto nº 12.955/2026",
    detail: "Regulamenta a Contribuição sobre Bens e Serviços (CBS), fato gerador, créditos não cumulativos e ressarcimento.",
    reference: "Presidência da República / Planalto",
  },
  {
    key: "norma:res-cgsn-196-2026",
    group: "normas",
    label: "Resolução CGSN nº 196/2026 — Simples Nacional na Transição IBS/CBS 2027–2033",
    value: "Resolução CGSN nº 196/2026",
    detail: "Adapta as regras do Simples Nacional à transição IBS/CBS 2027–2033, limites de transferência de crédito e opção pelo regime regular.",
    reference: "Comitê Gestor do Simples Nacional (RFB)",
  },
];

function formatOfficialRfbBasisValue(item: OfficialRtcLegalBasis): string {
  const curto = String(item.textoCurto || "").trim();
  const cst = String(item.codigoSituacaoTributaria || "").trim();
  const cc = String(item.codigoClassificacaoTributaria || "").trim();
  const desc = String(item.descricaoClassificacaoTributaria || "").trim();
  const prefix = curto && /lc\s*214/i.test(curto) ? curto : curto ? `LC 214/2025 — ${curto}` : "LC 214/2025";
  const codes = cst && cc ? ` (CST ${cst} / cClassTrib ${cc})` : cc ? ` (cClassTrib ${cc})` : "";
  return desc ? `${prefix}${codes} — ${desc}` : `${prefix}${codes}`;
}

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
  const [selectedLegalKey, setSelectedLegalKey] = useState<string>(DEFAULT_LEGAL_KEY);
  const [fundamentoLegal, setFundamentoLegal] = useState(DEFAULT_LEGAL_VALUE);
  const [legalFilter, setLegalFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaxSimulationResult | null>(null);
  const regimeSyncedRef = useRef(false);

  const companyProfileQuery = useQuery({
    queryKey: ["local", "company-profile"],
    queryFn: localApi.getCompanyProfile,
    retry: false,
  });

  const detectedCompanyRegime = useMemo(() => {
    const p = companyProfileQuery.data?.profile;
    if (!p) return null;
    const fc = p.fiscalContext?.regime;
    if (fc && ["mei", "simples_nacional", "simples_nacional_regular_ibscbs", "lucro_presumido", "lucro_real"].includes(fc)) {
      return fc;
    }
    if (p.opcaoPeloMei === true || p.crtAnsg === "4") return "mei";
    if (["0", "1", "2"].includes(p.crtAnsg || "") || p.opcaoPeloSimples === true) return "simples_nacional";
    return null;
  }, [companyProfileQuery.data]);

  useEffect(() => {
    if (regimeSyncedRef.current || !detectedCompanyRegime) return;
    regimeSyncedRef.current = true;
    setRegime(detectedCompanyRegime);
    if (detectedCompanyRegime === "simples_nacional" || detectedCompanyRegime === "mei") {
      setSelectedLegalKey("norma:lc-123-2006");
      setFundamentoLegal("Lei Complementar nº 123/2006 (Simples Nacional) · Res. CGSN nº 196/2026");
    }
  }, [detectedCompanyRegime]);

  const overviewQuery = useQuery({
    queryKey: ["local", "reforma-overview"],
    queryFn: localApi.getReformaOverview,
  });

  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(referenceDate);
  const officialLegalQuery = useQuery({
    queryKey: ["local", "official-rtc-legal-bases", referenceDate],
    queryFn: () => localApi.getOfficialRtcLegalBases(referenceDate),
    enabled: validDate,
    retry: false,
  });

  const libraryQuery = useQuery({
    queryKey: ["local", "library", "simulator-legal-bases"],
    queryFn: () => localApi.searchLibrary({}),
    retry: false,
  });

  const allLegalOptions = useMemo<LegalBasisOption[]>(() => {
    const options: LegalBasisOption[] = [];

    // 1. Leis Complementares e Normas Gerais (sempre presentes)
    options.push(DEFAULT_LEGAL_OPTION);
    const legalBase = overviewQuery.data?.legalBase;
    if (legalBase && legalBase.length > 0) {
      for (const item of legalBase) {
        options.push({
          key: `norma:${item.id}`,
          group: "normas",
          label: `${item.norma} (${item.vigencia})`,
          value: item.norma,
          detail: item.resumo,
          reference: `${item.orgao} · Publicação: ${item.publicacao} · Vigência: ${item.vigencia}`,
        });
      }
    } else {
      options.push(...FALLBACK_NORMAS.slice(1));
    }

    // 2. Tratamentos Tributários (LC 214/2025 e CF/88)
    for (const tr of overviewQuery.data?.treatments ?? []) {
      const cst3 = /^\d{3}$/.test(tr.cstTipico) ? tr.cstTipico : undefined;
      options.push({
        key: `trat:${tr.id}`,
        group: "tratamentos",
        label: `${tr.fundamento} — ${tr.nome}${cst3 ? ` (CST ${cst3})` : ""}`,
        value: `${tr.fundamento} — ${tr.nome}`,
        detail: `${tr.condicoes} Exceções: ${tr.excecoes}`,
        reference: `Tratamento tributário · CST típico: ${tr.cstTipico}`,
        cst: cst3,
      });
    }

    // 3. Fundamentações Legais Oficiais da Calculadora RFB (por CST / cClassTrib)
    for (const [idx, item] of (officialLegalQuery.data?.items ?? []).entries()) {
      const cst = String(item.codigoSituacaoTributaria || "").trim();
      const cc = String(item.codigoClassificacaoTributaria || "").trim();
      const curto = String(item.textoCurto || "").trim();
      const desc = String(item.descricaoClassificacaoTributaria || "").trim();
      const trib = String(item.conjuntoTributo || "").trim();
      options.push({
        key: `rfb:${cc || idx}:${cst}`,
        group: "rfb",
        label: `CST ${cst || "---"} · cClassTrib ${cc || "------"} · ${curto || "LC 214/2025"} — ${desc}`,
        value: formatOfficialRfbBasisValue(item),
        detail: item.texto || desc,
        reference: [trib, item.descricaoSituacaoTributaria, item.referenciaNormativa?.replace(/\s*\n+\s*/g, " · ")].filter(Boolean).join(" | "),
        cst: /^\d{3}$/.test(cst) ? cst : undefined,
        cClassTrib: /^\d{6}$/.test(cc) ? cc : undefined,
      });
    }

    // 4. Biblioteca Digital (normativas importadas pelo contador)
    const knownNormas = new Set((overviewQuery.data?.legalBase ?? []).map((x) => x.norma.toLocaleLowerCase("pt-BR")));
    for (const doc of libraryQuery.data?.items ?? []) {
      if (knownNormas.has(String(doc.norma || "").toLocaleLowerCase("pt-BR"))) continue;
      options.push({
        key: `lib:${doc.id}`,
        group: "biblioteca",
        label: `${doc.norma} [${doc.vigenciaEstado}]`,
        value: doc.norma,
        detail: doc.resumo,
        reference: `${doc.orgao} · ${doc.tributo} · Vigência: ${doc.vigencia}`,
      });
    }

    return options;
  }, [overviewQuery.data, officialLegalQuery.data, libraryQuery.data]);

  const filteredLegalOptions = useMemo(() => {
    const q = legalFilter.trim().toLocaleLowerCase("pt-BR");
    if (!q) return allLegalOptions;
    return allLegalOptions.filter((opt) =>
      [opt.label, opt.value, opt.detail, opt.reference, opt.cst, opt.cClassTrib].some((v) =>
        String(v || "").toLocaleLowerCase("pt-BR").includes(q),
      ),
    );
  }, [allLegalOptions, legalFilter]);

  const groupedOptions = useMemo(() => {
    const byGroup: Record<LegalBasisGroup, LegalBasisOption[]> = {
      normas: [],
      tratamentos: [],
      rfb: [],
      biblioteca: [],
    };
    for (const opt of filteredLegalOptions) {
      byGroup[opt.group].push(opt);
    }
    return byGroup;
  }, [filteredLegalOptions]);

  const selectedOption = useMemo(
    () => allLegalOptions.find((opt) => opt.key === selectedLegalKey) ?? null,
    [allLegalOptions, selectedLegalKey],
  );

  function handleSelectLegalBasis(key: string) {
    setSelectedLegalKey(key);
    if (key === "custom") return;
    const found = allLegalOptions.find((opt) => opt.key === key);
    if (!found) return;
    setFundamentoLegal(found.value);
    if (found.cst && found.cClassTrib) {
      setCstIbsCbs(found.cst);
      setCClassTrib(found.cClassTrib);
    }
  }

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
        toast.success("Simulação tributária calculada com precisão decimal exata.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao simular tributação.");
    } finally {
      setBusy(false);
    }
  }

  const rfbCount = officialLegalQuery.data?.items.length ?? 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calculator className="size-4 text-primary" />
                Simulador Tributário — IBS e CBS
              </CardTitle>
              <CardDescription>
                Simulação de operações (2026–2033) com escolha da Lei Complementar, sem alterar o banco ANSG.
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
                <span className="flex items-center justify-between gap-1">
                  <span>Regime tributário</span>
                  {detectedCompanyRegime && (
                    <span className="text-[10px] font-normal text-primary">Auto: empresa conectada</span>
                  )}
                </span>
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

            <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <BookOpen className="size-4 text-primary" />
                  <span>Fundamento legal da simulação (escolha a LC, norma ou artigo oficial)</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="text-[11px]">
                    {filteredLegalOptions.length} de {allLegalOptions.length} fundamentos
                  </Badge>
                  {rfbCount > 0 && (
                    <Badge variant="outline" className="text-[11px]">
                      {rfbCount} oficiais RFB ({referenceDate})
                    </Badge>
                  )}
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <label className="space-y-1 text-xs font-medium">
                  <span>Filtrar LC / artigo / CST / cClassTrib</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      className={`${inputClass} pl-8`}
                      value={legalFilter}
                      onChange={(e) => setLegalFilter(e.target.value)}
                      placeholder="Ex: LC 214, LC 227, LC 123, art. 146, 200003..."
                    />
                  </div>
                </label>

                <label className="space-y-1 text-xs font-medium lg:col-span-2">
                  <span>Selecionar legislação / fundamento oficial</span>
                  <select
                    className={inputClass}
                    value={
                      selectedLegalKey !== "custom" && filteredLegalOptions.some((o) => o.key === selectedLegalKey)
                        ? selectedLegalKey
                        : selectedLegalKey === "custom"
                          ? "custom"
                          : ""
                    }
                    onChange={(e) => handleSelectLegalBasis(e.target.value)}
                  >
                    {selectedLegalKey !== "custom" && !filteredLegalOptions.some((o) => o.key === selectedLegalKey) && (
                      <option value="">Selecione um item filtrado abaixo...</option>
                    )}
                    {groupedOptions.normas.length > 0 && (
                      <optgroup label={`Leis Complementares e Normas Gerais (${groupedOptions.normas.length})`}>
                        {groupedOptions.normas.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groupedOptions.tratamentos.length > 0 && (
                      <optgroup label={`Tratamentos Tributários — LC 214/2025 (${groupedOptions.tratamentos.length})`}>
                        {groupedOptions.tratamentos.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groupedOptions.rfb.length > 0 && (
                      <optgroup label={`Fundamentações Oficiais RFB — CST / cClassTrib (${groupedOptions.rfb.length})`}>
                        {groupedOptions.rfb.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groupedOptions.biblioteca.length > 0 && (
                      <optgroup label={`Biblioteca Digital Importada (${groupedOptions.biblioteca.length})`}>
                        {groupedOptions.biblioteca.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <option value="custom">Personalizado (editar texto manualmente abaixo)</option>
                  </select>
                </label>
              </div>

              {selectedOption && (selectedOption.detail || selectedOption.reference) && (
                <div className="rounded-md border bg-background p-3 text-xs space-y-1">
                  {selectedOption.reference && (
                    <p className="font-medium text-foreground">{selectedOption.reference}</p>
                  )}
                  {selectedOption.detail && (
                    <p className="max-h-28 overflow-y-auto whitespace-pre-line text-muted-foreground">
                      {selectedOption.detail}
                    </p>
                  )}
                  {selectedOption.cst && selectedOption.cClassTrib && (
                    <p className="text-[11px] text-primary">
                      CST ({selectedOption.cst}) e cClassTrib ({selectedOption.cClassTrib}) preenchidos automaticamente conforme a fundamentação oficial selecionada.
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-[260px] flex-1 space-y-1 text-xs font-medium">
                  <span>Descrição do fundamento legal aplicada na simulação (editável)</span>
                  <input
                    className={inputClass}
                    value={fundamentoLegal}
                    onChange={(e) => {
                      setFundamentoLegal(e.target.value);
                      setSelectedLegalKey("custom");
                    }}
                  />
                </label>
                <Button type="submit" disabled={busy}>
                  <Calculator className="size-4" />
                  {busy ? "Calculando..." : "Simular tributação"}
                </Button>
              </div>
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
