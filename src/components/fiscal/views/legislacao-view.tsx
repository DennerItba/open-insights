import { useQuery } from "@tanstack/react-query";
import { BookOpen, ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { localApi } from "@/services/local-api";

export function LegislacaoView() {
  const overviewQuery = useQuery({ queryKey: ["local", "reforma-overview"], queryFn: localApi.getReformaOverview });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="size-4 text-primary" />
            Base Legal Oficial — Reforma Tributária do Consumo
          </CardTitle>
          <CardDescription>
            Normas verificadas em fontes governamentais oficiais (Planalto, Receita Federal, Portal NF-e e CGIBS). Nenhuma norma ou artigo é inventado.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {overviewQuery.data?.legalBase.map((item) => (
            <div key={item.id} className="rounded-md border p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
                  >
                    {item.norma} <ExternalLink className="size-3.5" />
                  </a>
                  <p className="text-xs text-muted-foreground">{item.orgao}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" className="font-mono text-[11px]">Pub.: {item.publicacao}</Badge>
                  <Badge variant="secondary" className="text-[11px]">Vigência: {item.vigencia}</Badge>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{item.resumo}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
