import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Barcode, CheckCircle2, ChevronLeft, ChevronRight, Lock, Search, X } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { inspectFiscalCodes } from "@/services/fiscal-reference";
import { localApi, type AnsgProduct } from "@/services/local-api";

const inputClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const ncmStatusMeta: Record<AnsgProduct["ncmStatus"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  consta_na_referencia: { label: "Válida no Classif", variant: "default" },
  nao_consta_na_referencia: { label: "Fora do Classif", variant: "destructive" },
  ausente: { label: "Sem NCM", variant: "destructive" },
  formato_invalido: { label: "Formato inválido", variant: "destructive" },
  nao_verificado: { label: "NCM não verificada", variant: "outline" },
};

const gtinLabels: Record<string, string> = {
  ausente: "Não informado — verificar aplicabilidade",
  formato_invalido: "Formato inválido (esperado 8, 12, 13 ou 14 dígitos)",
  digito_invalido: "Dígito verificador inválido",
  digito_valido: "Dígito verificador válido (identidade comercial não verificada em base externa)",
};

export function ProductsView({
  mode,
  onOpenSettings,
}: {
  mode: "consulta" | "produtos" | "ean";
  onOpenSettings: () => void;
}) {
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [filter, setFilter] = useState("todos");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [eanCheckInput, setEanCheckInput] = useState("");

  const healthQuery = useQuery({ queryKey: ["local", "health"], queryFn: localApi.health });
  const productsQuery = useQuery({
    queryKey: ["local", "ansg-products", appliedQuery, filter, page],
    queryFn: () => localApi.searchProducts({ q: appliedQuery, filter, page, pageSize: 20 }),
    enabled: Boolean(healthQuery.data?.configured),
  });

  const detailQuery = useQuery({
    queryKey: ["local", "ansg-product-detail", selectedId],
    queryFn: () => localApi.getProductDetail(selectedId!),
    enabled: Boolean(selectedId && healthQuery.data?.configured),
  });

  const eanCheck = inspectFiscalCodes(eanCheckInput, "", "");

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  }

  const totalPages = productsQuery.data ? Math.max(1, Math.ceil(productsQuery.data.total / productsQuery.data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      {mode === "ean" && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Barcode className="size-4 text-primary" />
              Validador Estrutural EAN / GTIN (GS1)
            </CardTitle>
            <CardDescription>
              Confere formato e dígito verificador GTIN-8/12/13/14. O EAN identifica o item comercial, mas não define isoladamente a tributação.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                className={`${inputClass} max-w-sm font-mono`}
                value={eanCheckInput}
                onChange={(e) => setEanCheckInput(e.target.value)}
                placeholder="Digite o código EAN/GTIN (ex: 7891000100103)"
                maxLength={14}
                inputMode="numeric"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={!eanCheckInput.trim()}
                onClick={() => {
                  setSearchInput(eanCheckInput.trim());
                  setAppliedQuery(eanCheckInput.trim());
                  setPage(1);
                }}
              >
                Buscar no ANSG
              </Button>
            </div>
            <p className="text-sm">
              Resultado estrutural:{" "}
              <strong className={eanCheck.barcode === "digito_valido" ? "text-emerald-600 dark:text-emerald-400" : ""}>
                {gtinLabels[eanCheck.barcode]}
              </strong>
            </p>
          </CardContent>
        </Card>
      )}

      {!healthQuery.data?.configured ? (
        <Alert>
          <AlertTriangle className="size-4" />
          <AlertTitle>Conecte-se ao ANSG para pesquisar produtos reais</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span>Configure IP, porta, banco ANSG, credenciais e empresa para habilitar a leitura de produtos.</span>
            <Button size="sm" onClick={onOpenSettings}>
              Ir para Configurações
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  {mode === "consulta"
                    ? "Consulta Fiscal Unificada no ANSG"
                    : mode === "ean"
                      ? "Produtos localizados por EAN/GTIN no ANSG"
                      : "Cadastro de Produtos do ANSG (Somente leitura)"}
                </CardTitle>
                <CardDescription>
                  Pesquise por código interno, EAN/GTIN, NCM ou descrição. Clique em um produto para ver detalhes e divergências reais.
                </CardDescription>
              </div>
              {productsQuery.data && (
                <Badge variant="secondary" className="tabular-nums">
                  {productsQuery.data.total.toLocaleString("pt-BR")} produto(s)
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  className={`${inputClass} pl-9`}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Código interno, EAN, NCM (ex: 3923) ou descrição..."
                />
              </div>
              <Button type="submit" disabled={productsQuery.isFetching}>
                {productsQuery.isFetching ? "Pesquisando..." : "Pesquisar"}
              </Button>
              {appliedQuery && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearchInput("");
                    setAppliedQuery("");
                    setPage(1);
                  }}
                >
                  Limpar
                </Button>
              )}
            </form>

            <div className="flex flex-wrap gap-2">
              {[
                { id: "todos", label: "Todos" },
                { id: "sem_ncm", label: "Sem NCM" },
                { id: "sem_ean", label: "Sem EAN" },
                { id: "sem_cest", label: "Sem CEST" },
                { id: "sem_ibscbs", label: "Sem IBS/CBS" },
              ].map((chip) => (
                <Button
                  key={chip.id}
                  type="button"
                  size="sm"
                  variant={filter === chip.id ? "default" : "outline"}
                  onClick={() => {
                    setFilter(chip.id);
                    setPage(1);
                  }}
                >
                  {chip.label}
                </Button>
              ))}
            </div>

            {productsQuery.isError && (
              <Alert variant="destructive">
                <AlertTitle>Erro na consulta ao ANSG</AlertTitle>
                <AlertDescription>
                  {productsQuery.error instanceof Error ? productsQuery.error.message : "Falha ao consultar produtos."}
                </AlertDescription>
              </Alert>
            )}

            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Código</th>
                    <th className="px-3 py-2.5">Descrição</th>
                    <th className="px-3 py-2.5">EAN / GTIN</th>
                    <th className="px-3 py-2.5">NCM</th>
                    <th className="px-3 py-2.5">CEST</th>
                    <th className="px-3 py-2.5">Status NCM</th>
                    <th className="px-3 py-2.5 text-right">Divergências</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {productsQuery.data?.items.length ? (
                    productsQuery.data.items.map((item) => {
                      const st = ncmStatusMeta[item.ncmStatus];
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedId(item.id)}
                          className={`cursor-pointer transition-colors hover:bg-muted/40 ${selectedId === item.id ? "bg-accent/50" : ""}`}
                        >
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{item.id}</td>
                          <td className="max-w-xs truncate px-3 py-2.5 font-medium">{item.descricao}</td>
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{item.ean || "—"}</td>
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{item.ncm || "—"}</td>
                          <td className="px-3 py-2.5 font-mono text-xs tabular-nums">{item.cest || "—"}</td>
                          <td className="px-3 py-2.5">
                            <Badge variant={st.variant}>{st.label}</Badge>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {item.divergencias.length > 0 ? (
                              <Badge variant="destructive">{item.divergencias.length}</Badge>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="size-3.5" /> 0
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                        {productsQuery.isFetching ? "Carregando produtos do ANSG..." : "Nenhum produto encontrado com os filtros atuais."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {productsQuery.data && productsQuery.data.total > 0 && (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Página {page} de {totalPages} ({productsQuery.data.total.toLocaleString("pt-BR")} registros)
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    <ChevronLeft className="size-4" /> Anterior
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                    Próxima <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {selectedId && detailQuery.data && (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono">Cód. {detailQuery.data.id}</Badge>
                  <Badge variant="secondary">{detailQuery.data.situacao}</Badge>
                  <Badge variant="outline" className="gap-1">
                    <Lock className="size-3" /> Escrita bloqueada (Etapa 1)
                  </Badge>
                </div>
                <CardTitle className="mt-2 text-lg">{detailQuery.data.descricao}</CardTitle>
                <CardDescription>
                  Visão única do produto: dados lidos do ANSG comparados com a tabela NCM oficial vigente do Classif.
                </CardDescription>
              </div>
              <Button size="icon" variant="ghost" onClick={() => setSelectedId(null)} aria-label="Fechar detalhes">
                <X className="size-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-md border p-3 text-sm">
                <h4 className="font-semibold text-primary">Dados atuais no ERP (ANSG)</h4>
                <p><strong>Código Auxiliar:</strong> {detailQuery.data.cdAuxiliar || "—"}</p>
                <p><strong>EANs cadastrados:</strong> {detailQuery.data.eans?.length ? detailQuery.data.eans.join(", ") : "Não informado"}</p>
                <p><strong>NCM no ERP:</strong> <span className="font-mono">{detailQuery.data.ncm || "Não informado"}</span> {detailQuery.data.ncmDescricaoErp ? `— ${detailQuery.data.ncmDescricaoErp}` : ""}</p>
                <p><strong>CEST no ERP:</strong> <span className="font-mono">{detailQuery.data.cest || "Não informado"}</span> {detailQuery.data.cestDescricao ? `— ${detailQuery.data.cestDescricao}` : ""}</p>
                <p><strong>Grade Tributária:</strong> {detailQuery.data.gradeSigla ? `${detailQuery.data.gradeSigla} — ${detailQuery.data.gradeDescricao}` : "Não vinculada"}</p>
                <p><strong>IBS / CBS (Grade):</strong> CST {detailQuery.data.cstIbsCbs || "—"} · cClassTrib {detailQuery.data.cClassTrib || "—"}</p>
              </div>

              <div className="space-y-2 rounded-md border p-3 text-sm">
                <h4 className="font-semibold text-primary">Referência Oficial (Classif / Estrutural)</h4>
                {detailQuery.data.ncmOficial ? (
                  <>
                    <p><strong>NCM Oficial:</strong> <span className="font-mono">{detailQuery.data.ncmOficial.code}</span></p>
                    <p><strong>Descrição Oficial:</strong> {detailQuery.data.ncmOficial.description}</p>
                    <p><strong>Vigência:</strong> {detailQuery.data.ncmOficial.validFrom} a {detailQuery.data.ncmOficial.validTo}</p>
                    <p><strong>Ato Legal:</strong> {detailQuery.data.ncmOficial.act}</p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    {detailQuery.data.ncmStatus === "nao_verificado"
                      ? "Atualize a tabela NCM oficial para comparar este código."
                      : "NCM não localizada na tabela oficial vigente do Classif."}
                  </p>
                )}
                <p className="pt-1 text-xs text-muted-foreground">
                  <strong>GTIN:</strong> {gtinLabels[detailQuery.data.gtinStatus] ?? detailQuery.data.gtinStatus}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-semibold">Divergências cadastrais detectadas ({detailQuery.data.divergencias.length})</h4>
              {detailQuery.data.divergencias.length > 0 ? (
                <div className="space-y-2">
                  {detailQuery.data.divergencias.map((d, idx) => (
                    <Alert key={idx} variant={d.severidade === "alta" ? "destructive" : "default"}>
                      <AlertTriangle className="size-4" />
                      <AlertTitle>{d.campo}</AlertTitle>
                      <AlertDescription>{d.mensagem}</AlertDescription>
                    </Alert>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-emerald-600 dark:text-emerald-400">
                  Nenhuma divergência estrutural detectada nesta triagem. A revisão técnica humana continua obrigatória para enquadramento tributário definitivo.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
