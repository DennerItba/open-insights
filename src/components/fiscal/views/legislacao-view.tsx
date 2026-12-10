import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ExternalLink, Search, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function LegislacaoView() {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [ncm, setNcm] = useState("");
  const [vigenciaEstado, setVigenciaEstado] = useState("");
  const [uploading, setUploading] = useState(false);

  const libraryQuery = useQuery({
    queryKey: ["local", "library", q, ncm, vigenciaEstado],
    queryFn: () => localApi.searchLibrary({ q, ncm, vigenciaEstado }),
  });

  async function handleUploadNormative(file: File) {
    setUploading(true);
    try {
      const content = await file.text();
      const ext = file.name.split(".").pop()?.toLowerCase() || "txt";
      const res = await localApi.processNormative({ fileName: file.name, format: ext, content });
      await queryClient.invalidateQueries({ queryKey: ["local", "library"] });
      toast.success(`Normativa "${res.normaIdentificada}" processada (${res.ncms.length} NCMs, ${res.artigos.length} artigos) — aguardando revisão humana.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao processar documento.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <BookOpen className="size-4 text-primary" />
                Biblioteca Digital Tributária & Processador de Normativas
              </CardTitle>
              <CardDescription>
                Pesquise legislação vigente, futura ou em transição e importe documentos oficiais (JSON, XML, CSV, HTML, TXT) para extração controlada de artigos e NCMs.
              </CardDescription>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-xs font-medium hover:bg-accent">
              <Upload className="size-3.5 text-primary" />
              <span>{uploading ? "Processando..." : "Importar normativa"}</span>
              <input
                type="file"
                accept=".txt,.html,.htm,.xml,.csv,.json"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (f) void handleUploadNormative(f);
                }}
              />
            </label>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Lei, decreto, palavra-chave ou órgão..."
              />
            </div>
            <input
              className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm"
              value={ncm}
              onChange={(e) => setNcm(e.target.value)}
              placeholder="Filtrar por NCM mencionado..."
            />
            <select
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={vigenciaEstado}
              onChange={(e) => setVigenciaEstado(e.target.value)}
            >
              <option value="">Todas as vigências</option>
              <option value="vigente">Vigente</option>
              <option value="vigencia_futura">Vigência futura</option>
              <option value="transicao">Em transição</option>
              <option value="revogada">Revogada</option>
            </select>
          </div>

          <div className="space-y-3">
            {libraryQuery.data?.items.map((item) => (
              <div key={item.id} className="rounded-md border p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    {item.url ? (
                      <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
                        {item.norma} <ExternalLink className="size-3.5" />
                      </a>
                    ) : (
                      <p className="font-semibold">{item.norma}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{item.orgao}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline" className="font-mono text-[11px]">Pub.: {item.publicacao}</Badge>
                    <Badge variant={item.vigenciaEstado === "revogada" ? "destructive" : "secondary"} className="text-[11px]">
                      {item.vigenciaEstado}
                    </Badge>
                    {item.revisaoHumanaObrigatoria && <Badge variant="outline">Aguardando revisão humana</Badge>}
                  </div>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{item.resumo}</p>
                {item.ncms.length > 0 && (
                  <p className="mt-1.5 font-mono text-[11px] text-primary">NCMs citados: {item.ncms.slice(0, 10).join(", ")}</p>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
