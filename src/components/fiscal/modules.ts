import {
  Barcode,
  BookOpen,
  Calculator,
  ClipboardCheck,
  Database,
  FileBarChart2,
  FileCheck2,
  FileSearch,
  History,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  Package,
  RefreshCw,
  Scale,
  Settings,
  ShieldAlert,
  Tag,
  type LucideIcon,
} from "lucide-react";

export type ModuleId =
  | "dashboard"
  | "consulta-fiscal"
  | "produtos"
  | "pesquisa-ean"
  | "classificacao-ncm"
  | "cest"
  | "cst-csosn"
  | "ibs-cbs"
  | "cclasstrib"
  | "reforma-tributaria"
  | "legislacao"
  | "tabelas-governamentais"
  | "auditoria-fiscal"
  | "simulacao-tributaria"
  | "atualizacao-individual"
  | "atualizacao-massa"
  | "historico-reversao"
  | "relatorios"
  | "configuracoes";

export type ModuleStatus = "operacional" | "parcial" | "bloqueado" | "nao_implementado";

export type FiscalModule = {
  id: ModuleId;
  order: number;
  label: string;
  shortLabel: string;
  group: "Principal" | "Catálogos Fiscais" | "Reforma e Normas" | "Auditoria e Escrita" | "Sistema";
  icon: LucideIcon;
  status: ModuleStatus;
  description: string;
};

export const FISCAL_MODULES: readonly FiscalModule[] = [
  {
    id: "dashboard",
    order: 1,
    label: "Dashboard",
    shortLabel: "Dashboard",
    group: "Principal",
    icon: LayoutDashboard,
    status: "operacional",
    description: "Indicadores reais do cadastro ANSG, status da tabela NCM oficial e atividade recente.",
  },
  {
    id: "consulta-fiscal",
    order: 2,
    label: "Consulta Fiscal",
    shortLabel: "Consulta",
    group: "Principal",
    icon: FileSearch,
    status: "operacional",
    description: "Consulta unificada de produtos no ANSG com conferência simultânea de NCM, EAN, CEST e IBS/CBS.",
  },
  {
    id: "produtos",
    order: 3,
    label: "Produtos",
    shortLabel: "Produtos",
    group: "Principal",
    icon: Package,
    status: "operacional",
    description: "Leitura segura do cadastro de produtos da empresa selecionada no ANSG com filtros de pendências.",
  },
  {
    id: "pesquisa-ean",
    order: 4,
    label: "Pesquisa EAN/GTIN",
    shortLabel: "EAN/GTIN",
    group: "Principal",
    icon: Barcode,
    status: "operacional",
    description: "Validação estrutural de GTIN-8/12/13/14 (dígito verificador) e localização direta no ANSG.",
  },
  {
    id: "classificacao-ncm",
    order: 5,
    label: "Classificação NCM",
    shortLabel: "NCM",
    group: "Catálogos Fiscais",
    icon: Tag,
    status: "operacional",
    description: "Tabela NCM oficial da Receita Federal / Classif com sincronização, vigência, ato legal e busca local.",
  },
  {
    id: "cest",
    order: 6,
    label: "CEST",
    shortLabel: "CEST",
    group: "Catálogos Fiscais",
    icon: ListChecks,
    status: "parcial",
    description: "Consulta somente leitura à tabela CEST do ANSG e validação de 7 dígitos (catálogo CONFAZ na Etapa 2).",
  },
  {
    id: "cst-csosn",
    order: 7,
    label: "CST e CSOSN",
    shortLabel: "CST/CSOSN",
    group: "Catálogos Fiscais",
    icon: FileCheck2,
    status: "parcial",
    description: "Conferência estrutural de códigos CST; catálogo oficial completo ICMS/PIS/COFINS previsto na Etapa 2.",
  },
  {
    id: "ibs-cbs",
    order: 8,
    label: "IBS e CBS",
    shortLabel: "IBS/CBS",
    group: "Reforma e Normas",
    icon: Scale,
    status: "parcial",
    description: "Leitura da tabela tb_cst_ibs_cbs do ANSG e conferência preliminar de formato (regras LC 214/25 na Etapa 2).",
  },
  {
    id: "cclasstrib",
    order: 9,
    label: "cClassTrib",
    shortLabel: "cClassTrib",
    group: "Reforma e Normas",
    icon: Layers,
    status: "parcial",
    description: "Leitura da tabela tb_classtrib do ANSG e validação de prefixo com CST IBS/CBS.",
  },
  {
    id: "reforma-tributaria",
    order: 10,
    label: "Reforma Tributária",
    shortLabel: "Reforma",
    group: "Reforma e Normas",
    icon: Landmark,
    status: "operacional",
    description: "Cronograma 2026–2033, 16 tratamentos tributários, 17 segmentos, regimes (Simples/Normal) e mapeamento real ANSG.",
  },
  {
    id: "legislacao",
    order: 11,
    label: "Legislação e Normativas",
    shortLabel: "Legislação",
    group: "Reforma e Normas",
    icon: BookOpen,
    status: "operacional",
    description: "Base legal oficial atualizada: EC 132/2023, LC 214/2025, LC 227/2026, Decreto 12.955/2026, Res. CGSN 196/2026 e Portal NF-e.",
  },
  {
    id: "tabelas-governamentais",
    order: 12,
    label: "Tabelas Governamentais",
    shortLabel: "Tabelas Gov.",
    group: "Reforma e Normas",
    icon: Database,
    status: "operacional",
    description: "Gestão de downloads oficiais com verificação SHA-256 (NCM Classif operacional; demais tabelas na Etapa 2).",
  },
  {
    id: "auditoria-fiscal",
    order: 13,
    label: "Auditoria Fiscal",
    shortLabel: "Auditoria",
    group: "Auditoria e Escrita",
    icon: ClipboardCheck,
    status: "operacional",
    description: "Triagem cadastral em lote comparando produtos reais do ANSG com a tabela NCM oficial vigente.",
  },
  {
    id: "simulacao-tributaria",
    order: 14,
    label: "Simulação Tributária",
    shortLabel: "Simulação",
    group: "Auditoria e Escrita",
    icon: Calculator,
    status: "operacional",
    description: "Simulador IBS/CBS com aritmética decimal exata (BigInt), reduções, diferimento, crédito presumido e vigência 2026–2033.",
  },
  {
    id: "atualizacao-individual",
    order: 15,
    label: "Atualização Individual",
    shortLabel: "Atual. Indiv.",
    group: "Auditoria e Escrita",
    icon: RefreshCw,
    status: "parcial",
    description: "Comparador 3 colunas, propostas, aprovação e simulação operacionais; escrita ANSG bloqueada por padrão (ERP_WRITE_ENABLED=false).",
  },
  {
    id: "atualizacao-massa",
    order: 16,
    label: "Atualização em Massa",
    shortLabel: "Atual. Massa",
    group: "Auditoria e Escrita",
    icon: ShieldAlert,
    status: "parcial",
    description: "Fila de aprovação fiscal (13 estados), vigência futura e governança em lote; gravação ANSG bloqueada por padrão.",
  },
  {
    id: "historico-reversao",
    order: 17,
    label: "Histórico e Reversão",
    shortLabel: "Histórico",
    group: "Sistema",
    icon: History,
    status: "parcial",
    description: "Logs técnicos e trilha de auditoria local operacionais; reversão de escrita ERP prevista para a Etapa 3.",
  },
  {
    id: "relatorios",
    order: 18,
    label: "Relatórios",
    shortLabel: "Relatórios",
    group: "Sistema",
    icon: FileBarChart2,
    status: "operacional",
    description: "Exportação profissional em PDF (impressão), Excel (.xls) e CSV com cabeçalho WDTECH, fonte oficial e fundamento legal.",
  },
  {
    id: "configuracoes",
    order: 19,
    label: "Configurações",
    shortLabel: "Configurações",
    group: "Sistema",
    icon: Settings,
    status: "operacional",
    description: "Conexão somente leitura ao PostgreSQL ANSG, seleção de empresa, proteção DPAPI e perfil local.",
  },
] as const;

export const MODULE_STATUS_META: Record<ModuleStatus, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  operacional: { label: "Operacional", variant: "default" },
  parcial: { label: "Parcial (Leitura)", variant: "secondary" },
  bloqueado: { label: "Bloqueado (Etapa 1)", variant: "destructive" },
  nao_implementado: { label: "Etapa 2", variant: "outline" },
};
