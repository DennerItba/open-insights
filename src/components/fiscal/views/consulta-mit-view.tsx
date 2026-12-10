import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Building2, Calendar, CheckCircle2, Layers, Lock, Scale, Search, ShieldAlert, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi, type MitAnalysisResult } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const statusVariant: Record<MitAnalysisResult["classificacao"], "default" | "secondary" | "destructive" | "outline"> = {
  referencia_oficial_localizada: "default",
  validada_regra_aprovada: "default",
  divergencia_identificada: "destructive",
  cadastro_incompleto: "destructive",
  multiplos_enquadramentos: "secondary",
  fonte_indisponivel: "outline",
  revisao_especializada: "secondary",
};

const situacaoLabels: Record<string, string> = {
  referencia_oficial_localizada: "Referência oficial localizada",
  divergencia_identificada: "Divergência identificada",
  cadastro_incompleto: "Cadastro incompleto",
  multiplos_enquadramentos: "Múltiplos enquadramentos",
  fonte_indisponivel: "Fonte indisponível",
  revisao_especializada: "Revisão especializada",
  validada_regra_aprovada: "Validada por regra aprovada",
};

export function ConsultaMitView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [query, setQuery] = useState("");
  const [filterHint, setFilterHint] = useState<"todos" | "codigo" | "ean" | "ncm" | "descricao">("todos");
  const [referenceDate, setReferenceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sheetTab, setSheetTab] = useState<
    "identificacao" | "tributacao_atual" | "reforma" | "fundamentacao" | "comparativo" | "historico"
  >("identificacao");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MitAnalysisResult | null>(null);

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const ncmQuery = useQuery({ queryKey: ["local", "ncm-status"], queryFn: localApi.getNcmStatus });

  async function runAnalyze(term: string) {
    const clean = term.trim();
    if (!clean || loading) return;
    setLoading(true);
    try {
      const res = await localApi.analyzeMit({ query: clean, referenceDate });
      setResult(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao executar consulta no MIT.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runAnalyze(query);
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Consulta Fiscal Inteligente */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-primary" />
                MIT — Motor de Inteligência Tributária WDTECH
              </CardTitle>
              <CardDescription>
                Pesquise por código interno, EAN-8/13, GTIN-12/14, NCM ou descrição. Preserva zeros à esquerda e confronta dados do ANSG com fontes oficiais sem gravar no ERP.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={healthQuery.data?.configured ? "secondary" : "outline"} className="gap-1">
                <Building2 className="size-3" />
                {healthQuery.data?.configured
                  ? healthQuery.data.companyName || `Empresa ${healthQuery.data.companyId}`
                  : "Modo consulta local (ANSG desconectado)"}
              </Badge>
              <Badge variant={ncmQuery.data?.available ? "default" : "destructive"}>
                {ncmQuery.data?.available
                  ? `NCM Classif: ${ncmQuery.data.count?.toLocaleString("pt-BR")} cód.`
                  : "Base NCM não carregada"}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-[1fr_180px_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className={`${inputClass} pl-9`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  filterHint === "ean"
                    ? "Digite o EAN-8, EAN-13, GTIN-12 ou GTIN-14..."
                    : filterHint === "ncm"
                      ? "Digite o NCM de 8 dígitos (ex: 01012100 ou 3923.21.10)..."
                      : filterHint === "codigo"
                        ? "Digite o código interno do produto no ANSG..."
                        : "Código interno, EAN/GTIN, NCM (ex: 01012100) ou descrição..."
                }
              />
            </div>
            <label className="relative flex items-center">
              <Calendar className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
              <input
                type="date"
                aria-label="Data de referência tributária"
                className={`${inputClass} pl-9 font-mono text-xs`}
                value={referenceDate}
                onChange={(e) => setReferenceDate(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={loading || !query.trim()}>
              {loading ? "Analisando..." : "Consultar MIT"}
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "todos", label: "Pesquisa unificada" },
                  { id: "codigo", label: "Código interno" },
                  { id: "ean", label: "EAN / GTIN" },
                  { id: "ncm", label: "NCM" },
                  { id: "descricao", label: "Descrição" },
                ] as const
              ).map((pill) => (
                <Button
                  key={pill.id}
                  type="button"
                  size="sm"
                  variant={filterHint === pill.id ? "default" : "outline"}
                  onClick={() => setFilterHint(pill.id)}
                >
                  {pill.label}
                </Button>
              ))}
            </div>
            {!healthQuery.data?.configured && (
              <Button type="button" size="sm" variant="link" onClick={onOpenSettings}>
                Conectar ao ANSG em Configurações
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result && (
        <div className="space-y-6">
          {/* Identificação do Produto + Classificação Consolidada */}
          <Card className="border-primary/35">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="font-mono">{result.produto.id || "Consulta"}</Badge>
                    <Badge variant={statusVariant[result.classificacao]}>{result.classificacaoLabel}</Badge>
                    <Badge variant="outline" className="gap-1">
                      <Lock className="size-3" /> Escrita bloqueada
                    </Badge>
                  </div>
                  <CardTitle className="text-lg">
                    {result.produto.descricao || result.ncmOficial?.description || "Consulta por código fiscal"}
                  </CardTitle>
                  <CardDescription>Data de referência tributária: {result.referenceDate}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 rounded-md border bg-muted/25 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <span className="text-muted-foreground">Código interno:</span>
                  <p className="font-mono font-semibold">{result.produto.id || "—"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">EAN / GTIN:</span>
                  <p className="font-mono font-semibold">{result.produto.ean || "Não informado"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">NCM atual:</span>
                  <p className="font-mono font-semibold">{result.produto.ncmAtual || "Não informado"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">CEST atual:</span>
                  <p className="font-mono font-semibold">{result.produto.cestAtual || "Não informado"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Marca:</span>
                  <p className="font-medium">{result.produto.marca || "Não informado no ANSG"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Fabricante:</span>
                  <p className="font-medium">{result.produto.fabricante || "Não informado no ANSG"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Unidade comercial:</span>
                  <p className="font-medium">{result.produto.unidade || "—"}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Validação GTIN:</span>
                  <p className="font-medium">{result.gtin.type || result.gtin.status}</p>
                </div>
              </div>

              {result.ncmHierarchy.length > 0 && (
                <div className="space-y-2 rounded-md border p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                    <Layers className="size-3.5" /> Hierarquia Oficial NCM (Classif / Receita Federal)
                  </p>
                  <div className="space-y-1.5">
                    {result.ncmHierarchy.map((node, i) => (
                      <div key={node.code} className="flex items-start gap-2 text-xs" style={{ paddingLeft: `${i * 12}px` }}>
                        <Badge variant="outline" className="shrink-0 font-mono text-[11px]">{node.formatted || node.code}</Badge>
                        <span className="text-muted-foreground uppercase text-[10px] pt-0.5">{node.level}:</span>
                        <span className="text-foreground">{node.description}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.contextoEmpresa && (
                <div className="rounded-md border border-primary/25 bg-primary/5 p-3 text-xs space-y-1">
                  <p className="font-semibold text-primary">
                    Contexto Fiscal da Empresa (MIT integrado a CNPJ/CNAE)
                  </p>
                  <p>
                    <strong>CNPJ:</strong> {result.contextoEmpresa.cnpj} · <strong>UF/Município:</strong>{" "}
                    {result.contextoEmpresa.uf}/{result.contextoEmpresa.municipio} · <strong>Regime:</strong>{" "}
                    {result.contextoEmpresa.regimeTributario}
                  </p>
                  {result.contextoEmpresa.cnaePrincipal && (
                    <p>
                      <strong>CNAE Principal:</strong>{" "}
                      <span className="font-mono">{result.contextoEmpresa.cnaePrincipal.codigo}</span> —{" "}
                      {result.contextoEmpresa.cnaePrincipal.descricao}{" "}
                      {result.contextoEmpresa.cnaesSecundariosCount > 0 && (
                        <span className="text-muted-foreground">
                          (+{result.contextoEmpresa.cnaesSecundariosCount} secundário(s))
                        </span>
                      )}
                    </p>
                  )}
                </div>
              )}

              <Alert>
                <ShieldAlert className="size-4" />
                <AlertTitle>Aviso de Governança Tributária</AlertTitle>
                <AlertDescription>{result.avisoConformidade}</AlertDescription>
              </Alert>

              {/* Ficha Tributária Completa do Produto — 6 Abas */}
              <div className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "identificacao", label: "IDENTIFICAÇÃO" },
                      { id: "tributacao_atual", label: "TRIBUTAÇÃO ATUAL" },
                      { id: "reforma", label: "REFORMA TRIBUTÁRIA" },
                      { id: "fundamentacao", label: "FUNDAMENTAÇÃO LEGAL" },
                      { id: "comparativo", label: "COMPARATIVO FISCAL" },
                      { id: "historico", label: "HISTÓRICO" },
                    ] as const
                  ).map((t) => (
                    <Button
                      key={t.id}
                      type="button"
                      size="sm"
                      variant={sheetTab === t.id ? "default" : "outline"}
                      onClick={() => setSheetTab(t.id)}
                    >
                      {t.label}
                    </Button>
                  ))}
                </div>

                {sheetTab === "identificacao" && (
                  <div className="grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div><strong>Código interno:</strong> <span className="font-mono">{result.produto.id || "—"}</span></div>
                    <div><strong>EAN / GTIN:</strong> <span className="font-mono">{result.produto.ean || "Não informado"}</span></div>
                    <div><strong>Descrição:</strong> {result.produto.descricao || "—"}</div>
                    <div><strong>Marca:</strong> {result.produto.marca || "Não informado"}</div>
                    <div><strong>Fabricante:</strong> {result.produto.fabricante || "Não informado"}</div>
                    <div><strong>NCM / CEST:</strong> <span className="font-mono">{result.produto.ncmAtual || "—"} / {result.produto.cestAtual || "—"}</span></div>
                  </div>
                )}

                {sheetTab === "tributacao_atual" && (
                  <div className="grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div><strong>ICMS / ICMS-ST:</strong> Conforme grade e UF no ANSG</div>
                    <div><strong>CST ICMS:</strong> <span className="font-mono">{result.produto.cstAtual || "Não informado"}</span></div>
                    <div><strong>CSOSN:</strong> <span className="font-mono">{result.produto.csosnAtual || "Não informado"}</span></div>
                    <div><strong>PIS / COFINS:</strong> Vigente em 2026 (extinção prevista em 2027)</div>
                    <div><strong>IPI / CFOP:</strong> Dependente da operação fiscal</div>
                    <div><strong>Benefícios fiscais:</strong> Exige verificação por UF e ato concessivo</div>
                  </div>
                )}

                {sheetTab === "reforma" && (
                  <div className="grid gap-2 rounded-md border p-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div><strong>CST IBS/CBS:</strong> <span className="font-mono">{result.ibsCbs.cstIbsCbs || "Pendente"}</span></div>
                    <div><strong>cClassTrib:</strong> <span className="font-mono">{result.ibsCbs.cClassTrib || "Pendente"}</span></div>
                    <div><strong>IBS Estadual / Municipal:</strong> Pendente de regra aprovada</div>
                    <div><strong>CBS:</strong> Pendente de regra aprovada</div>
                    <div><strong>Reduções / Tratamento:</strong> LC 214/2025 (sem inferência por NCM isolado)</div>
                    <div><strong>Imposto Seletivo / Vigência:</strong> {result.referenceDate}</div>
                  </div>
                )}

                {sheetTab === "fundamentacao" && (
                  <div className="space-y-1.5 rounded-md border p-3 text-xs">
                    <p><strong>Base Legal Principal:</strong> EC 132/2023 · LC 214/2025 · LC 227/2026 · Decreto 12.955/2026 · Res. CGSN 196/2026</p>
                    <p><strong>Ato Normativo NCM:</strong> {result.ncmOficial?.act || "Sem ato NCM localizado"}</p>
                    <p><strong>Fonte Oficial:</strong> Receita Federal / Siscomex Classif · Portal Nacional NF-e · Planalto</p>
                    <p><strong>Vigência NCM:</strong> {result.ncmOficial ? `${result.ncmOficial.validFrom} a ${result.ncmOficial.validTo}` : "Não verificada"}</p>
                    <p><strong>Justificativa:</strong> {result.avisoConformidade}</p>
                  </div>
                )}

                {sheetTab === "comparativo" && (
                  <div className="rounded-md border p-3 text-xs text-muted-foreground">
                    Consulte a tabela <strong>Comparativo Fiscal Detalhado</strong> abaixo com valor atual no ANSG, referência encontrada, divergência, evidência legal e situação de aprovação (gravação bloqueada nesta etapa).
                  </div>
                )}

                {sheetTab === "historico" && (
                  <div className="space-y-1 rounded-md border p-3 text-xs text-muted-foreground">
                    <p><strong>Referência NCM utilizada:</strong> {result.ncmSnapshot ? `SHA-256 ${result.ncmSnapshot.sha256.slice(0, 16)}… (${result.ncmSnapshot.count.toLocaleString("pt-BR")} códigos)` : "Não carregada"}</p>
                    <p><strong>Alterações propostas / aprovadas no ANSG:</strong> Nenhuma gravação executada (modo somente leitura ativo).</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Comparativo Fiscal */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Comparativo Fiscal Detalhado</CardTitle>
              <CardDescription>
                Confronto campo a campo entre o cadastro do ANSG e as referências oficiais verificadas.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/50 uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Campo tributário</th>
                      <th className="px-3 py-2.5">Atual no ANSG</th>
                      <th className="px-3 py-2.5">Referência encontrada</th>
                      <th className="px-3 py-2.5">Divergência / Observação</th>
                      <th className="px-3 py-2.5">Fundamento legal</th>
                      <th className="px-3 py-2.5">Fonte oficial</th>
                      <th className="px-3 py-2.5">Vigência</th>
                      <th className="px-3 py-2.5">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {result.comparativo.map((row, idx) => (
                      <tr key={idx}>
                        <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{row.campo}</td>
                        <td className="px-3 py-2.5 font-mono">{row.atualAnsg}</td>
                        <td className="max-w-xs px-3 py-2.5">{row.encontrado}</td>
                        <td className="max-w-xs px-3 py-2.5 text-muted-foreground">{row.divergencia}</td>
                        <td className="px-3 py-2.5">{row.fundamentoLegal}</td>
                        <td className="px-3 py-2.5 text-muted-foreground">{row.fonteOficial}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-muted-foreground">{row.vigencia}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          <Badge
                            variant={
                              row.situacaoValidacao === "divergencia_identificada" || row.situacaoValidacao === "cadastro_incompleto"
                                ? "destructive"
                                : row.situacaoValidacao === "referencia_oficial_localizada"
                                  ? "default"
                                  : "secondary"
                            }
                          >
                            {situacaoLabels[row.situacaoValidacao] || row.situacaoValidacao}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* CEST + Preparação IBS/CBS */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Enquadramento CEST (Convênio ICMS 142/2018)</CardTitle>
                <CardDescription>{result.cest.legalNotice}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {result.cest.multipleMatches && (
                  <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertTitle>Múltiplos enquadramentos possíveis</AlertTitle>
                    <AlertDescription>
                      Foram encontrados {result.cest.candidates.length} CESTs relacionados ao NCM. Analise descrição legal, segmento e legislação estadual.
                    </AlertDescription>
                  </Alert>
                )}
                {result.cest.candidates.length > 0 ? (
                  <div className="space-y-2">
                    {result.cest.candidates.map((c) => (
                      <div key={c.cest} className="rounded-md border p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{c.formatted}</span>
                          <Badge variant="outline">Seg. {c.segmentCode} — {c.segmentName}</Badge>
                        </div>
                        <p className="mt-1">{c.description}</p>
                        <p className="mt-0.5 text-muted-foreground">{c.act} · {c.source}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Nenhum CEST candidato localizado para o NCM informado na base atual. Ausência não comprova dispensa de ST.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Scale className="size-4 text-primary" />
                  Estrutura Preparada — IBS, CBS e Imposto Seletivo (LC 214/25)
                </CardTitle>
                <CardDescription>{result.ibsCbs.aviso}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded border p-2"><strong>CST IBS/CBS:</strong> <span className="font-mono">{result.ibsCbs.cstIbsCbs || "Pendente"}</span></div>
                  <div className="rounded border p-2"><strong>cClassTrib:</strong> <span className="font-mono">{result.ibsCbs.cClassTrib || "Pendente"}</span></div>
                  <div className="rounded border p-2"><strong>IBS Estadual:</strong> Pendente de regra</div>
                  <div className="rounded border p-2"><strong>IBS Municipal:</strong> Pendente de regra</div>
                  <div className="rounded border p-2"><strong>CBS:</strong> Pendente de regra</div>
                  <div className="rounded border p-2"><strong>Redução / Alíquota Zero:</strong> Pendente</div>
                  <div className="rounded border p-2"><strong>Imunidade / Suspensão:</strong> Pendente</div>
                  <div className="rounded border p-2"><strong>Diferimento / Créd. Presumido:</strong> Pendente</div>
                  <div className="rounded border p-2"><strong>Regime Diferenciado:</strong> Pendente</div>
                  <div className="rounded border p-2"><strong>Imposto Seletivo:</strong> Pendente</div>
                </div>
              </CardContent>
            </Card>
          </div>

          {result.matchedProducts && result.matchedProducts.length > 1 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Outros produtos encontrados no ANSG para esta pesquisa</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {result.matchedProducts.map((p) => (
                  <Button key={p.id} size="sm" variant="outline" onClick={() => void runAnalyze(p.id)}>
                    <CheckCircle2 className="size-3.5" /> {p.id} — {p.descricao.slice(0, 36)}
                  </Button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
