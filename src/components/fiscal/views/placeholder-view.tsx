import { Construction, ExternalLink, Lock } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MODULE_STATUS_META, type FiscalModule } from "@/components/fiscal/modules";
import { NCM_OFFICIAL_URL, RTC_OFFICIAL_URL } from "@/services/fiscal-reference";

export function PlaceholderView({ module }: { module: FiscalModule }) {
  const isBlocked = module.status === "bloqueado";
  const statusMeta = MODULE_STATUS_META[module.status];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            {isBlocked ? <Lock className="size-5 text-destructive" /> : <Construction className="size-5 text-primary" />}
            {module.order}. {module.label}
          </CardTitle>
          <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
        </div>
        <CardDescription>{module.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert variant={isBlocked ? "destructive" : "default"}>
          <AlertTitle>
            {isBlocked
              ? "Módulo deliberadamente bloqueado nesta entrega (Somente leitura no ANSG)"
              : "Módulo ainda não implementado — previsto para a próxima etapa"}
          </AlertTitle>
          <AlertDescription className="mt-1">
            {isBlocked
              ? "Por política de segurança da Missão 01, nenhuma gravação fiscal no banco ANSG é permitida antes de mapeamento completo de tabelas, aprovação formal, backup verificado e rotina de reversão testada."
              : "Este módulo está estruturado na navegação do WDTECH Fiscal Manager, porém não exibe dados simulados ou cálculos fictícios. Sua implementação ocorrerá após a validação da base de leitura e integração dos catálogos oficiais."}
          </AlertDescription>
        </Alert>

        <div className="space-y-2 rounded-md border bg-muted/30 p-4 text-xs text-muted-foreground">
          <p className="font-semibold text-foreground">Referências oficiais verificadas:</p>
          <div className="flex flex-col gap-1.5">
            <a href={NCM_OFFICIAL_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline">
              Receita Federal / Siscomex Classif — Tabela NCM Vigente (JSON) <ExternalLink className="size-3" />
            </a>
            <a href={RTC_OFFICIAL_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline">
              Portal NF-e — Documentos Diversos e Tabelas IBS/CBS (LC 214/25) <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
