import { FileBarChart2, FileSpreadsheet, FileText, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const REPORT_CATALOG = [
  { id: "historico_fontes", title: "Histórico e Situação das Fontes Governamentais", desc: "Todas as 35 tabelas monitoradas, versões vigentes, registros e situação real." },
  { id: "novas_normativas", title: "Novas Normativas e Base Legal", desc: "Leis, decretos, resoluções e documentos importados na Biblioteca Digital." },
  { id: "vigencia_futura", title: "Alterações com Vigência Futura / Transição", desc: "Normativas com vigência programada (2027–2033) sem antecipação indevida no ERP." },
  { id: "divergencias", title: "Divergências Fiscais Identificadas", desc: "Produtos auditados com divergência de NCM, EAN, CEST ou IBS/CBS." },
  { id: "produtos_afetados", title: "Produtos Potencialmente Afetados", desc: "Relação de produtos auditados da empresa selecionada que exigem revisão." },
  { id: "pendencias", title: "Pendências de Classificação Fiscal", desc: "Itens aguardando revisão especializada ou complemento cadastral." },
  { id: "propostas", title: "Alterações Fiscais Propostas", desc: "Todas as propostas criadas na fila de governança com valores antes/depois." },
  { id: "aprovadas", title: "Alterações Fiscais Aprovadas", desc: "Propostas formalmente aprovadas com rastreabilidade completa." },
  { id: "atualizados", title: "Produtos Atualizados", desc: "Produtos efetivamente atualizados após liberação controlada." },
  { id: "historico_reversao", title: "Histórico de Backups e Reversões", desc: "Execuções com backup de segurança obrigatório e reversões auditáveis." },
  { id: "falhas_sincronizacao", title: "Falhas de Sincronização e Logs Técnicos", desc: "Ocorrências da Central de Atualizações e trilha técnica de auditoria." },
];

export function ReportsView() {
  function downloadReport(type: string, format: "csv" | "xls" | "html") {
    const url = `/api/reports/export?type=${encodeURIComponent(type)}&format=${format}`;
    if (format === "html") {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = `wdtech-${type}.${format}`;
    a.click();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileBarChart2 className="size-4 text-primary" />
            Relatórios Profissionais — WDTECH Fiscal Manager
          </CardTitle>
          <CardDescription>
            Todos os relatórios incluem identidade visual WDTECH, empresa selecionada, data/hora, fonte oficial, fundamento legal, versão, responsável e limitações da análise.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {REPORT_CATALOG.map((rep) => (
            <div key={rep.id} className="flex flex-col justify-between gap-3 rounded-md border p-4">
              <div>
                <p className="font-semibold text-sm">{rep.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{rep.desc}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadReport(rep.id, "html")}>
                  <Printer className="size-3.5" /> PDF / Imprimir
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadReport(rep.id, "xls")}>
                  <FileSpreadsheet className="size-3.5" /> Excel (.xls)
                </Button>
                <Button size="sm" variant="outline" onClick={() => downloadReport(rep.id, "csv")}>
                  <FileText className="size-3.5" /> CSV
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
