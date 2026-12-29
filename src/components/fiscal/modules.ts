import {
  Barcode,
  Bell,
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
  | "correcao-ncm"
  | "central-avisos"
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
    status: "operacional",
    description: "Consulta à tabela CEST, segmentos CONFAZ e conferência de enquadramento por NCM.",
  },
  {
    id: "cst-csosn",
    order: 7,
    label: "CST e CSOSN",
    shortLabel: "CST/CSOSN",
    group: "Catálogos Fiscais",
    icon: FileCheck2,
    status: "operacional",
    description: "Consulta e conferência de códigos CST e CSOSN conforme o regime tributário da empresa.",
  },
  {
    id: "ibs-cbs",
    order: 8,
    label: "IBS e CBS",
    shortLabel: "IBS/CBS",
    group: "Reforma e Normas",
    icon: Scale,
    status: "operacional",
    description: "Consulta aos códigos CST de IBS e CBS e regras da Reforma Tributária do Consumo.",
  },
  {
    id: "cclasstrib",
    order: 9,
    label: "cClassTrib",
    shortLabel: "cClassTrib",
    group: "Reforma e Normas",
    icon: Layers,
    status: "operacional",
    description: "Consulta aos códigos cClassTrib oficiais e compatibilidade com CST de IBS/CBS.",
  },
  {
    id: "reforma-tributaria",
    order: 10,
    label: "Reforma Tributária",
    shortLabel: "Reforma",
    group: "Reforma e Normas",
    icon: Landmark,
    status: "operacional",
    description: "Cronograma 2026–2033, tratamentos tributários, segmentos, regimes (Simples/Normal) e regras oficiais.",
  },
  {
    id: "legislacao",
    order: 11,
    label: "Legislação e Normativas",
    shortLabel: "Legislação",
    group: "Reforma e Normas",
    icon: BookOpen,
    status: "operacional",
    description: "Biblioteca digital tributária: EC 132/2023, LC 214/2025, LC 227/2026, decretos, resoluções e notas técnicas.",
  },
  {
    id: "tabelas-governamentais",
    order: 12,
    label: "Tabelas Governamentais",
    shortLabel: "Tabelas Gov.",
    group: "Reforma e Normas",
    icon: Database,
    status: "operacional",
    description: "Central de monitoramento, agendamento e sincronização de tabelas oficiais e notificações fiscais.",
  },
  {
    id: "auditoria-fiscal",
    order: 13,
    label: "Auditoria Fiscal",
    shortLabel: "Auditoria",
    group: "Auditoria e Escrita",
    icon: ClipboardCheck,
    status: "operacional",
    description: "Auditoria em lote comparando o cadastro de produtos da empresa com as referências fiscais vigentes.",
  },
  {
    id: "simulacao-tributaria",
    order: 14,
    label: "Simulação Tributária",
    shortLabel: "Simulação",
    group: "Auditoria e Escrita",
    icon: Calculator,
    status: "operacional",
    description: "Simulador IBS/CBS com precisão decimal exata, reduções, diferimento, crédito presumido e vigência 2026–2033.",
  },
  {
    id: "atualizacao-individual",
    order: 15,
    label: "Atualização Individual",
    shortLabel: "Atual. Indiv.",
    group: "Auditoria e Escrita",
    icon: RefreshCw,
    status: "operacional",
    description: "Comparativo fiscal por produto, geração de propostas, aprovação, simulação e atualização controlada.",
  },
  {
    id: "atualizacao-massa",
    order: 16,
    label: "Atualização em Massa",
    shortLabel: "Atual. Massa",
    group: "Auditoria e Escrita",
    icon: ShieldAlert,
    status: "operacional",
    description: "Fila de aprovação fiscal, vigência futura e processamento controlado em lote.",
  },
  {
    id: "historico-reversao",
    order: 17,
    label: "Histórico e Reversão",
    shortLabel: "Histórico",
    group: "Sistema",
    icon: History,
    status: "operacional",
    description: "Histórico de execuções, backups de segurança e reversão controlada de alterações fiscais.",
  },
  {
    id: "relatorios",
    order: 18,
    label: "Relatórios",
    shortLabel: "Relatórios",
    group: "Sistema",
    icon: FileBarChart2,
    status: "operacional",
    description: "Exportação profissional em PDF (impressão), Excel (.xls) e CSV com identidade WDTECH e fundamento legal.",
  },
  {
    id: "configuracoes",
    order: 19,
    label: "Configurações",
    shortLabel: "Configurações",
    group: "Sistema",
    icon: Settings,
    status: "operacional",
    description: "Conexão com o ANSG, perfil fiscal da empresa (CNPJ/CNAE), segurança, diagnóstico e permissões.",
  },
  {
    id: "correcao-ncm",
    order: 20,
    label: "Correção de NCM",
    shortLabel: "Correção NCM",
    group: "Auditoria e Escrita",
    icon: Tag,
    status: "operacional",
    description: "Verificação obrigatória, pesquisa oficial Siscomex/Classif, aprovação e correção segura de NCM integrada ao IBS/CBS.",
  },
  {
    id: "central-avisos",
    order: 21,
    label: "Central de Avisos & Saneamento",
    shortLabel: "Avisos",
    group: "Auditoria e Escrita",
    icon: Bell,
    status: "operacional",
    description: "Central de avisos sincronizada com o Nereus (O que mudou, Onde é usado, reversão) e Saneamento de EAN + Divergências IBS/CBS.",
  },
] as const;

export const MODULE_STATUS_META: Record<ModuleStatus, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  operacional: { label: "Operacional", variant: "default" },
  parcial: { label: "Em consulta", variant: "secondary" },
  bloqueado: { label: "Protegido", variant: "destructive" },
  nao_implementado: { label: "Em breve", variant: "outline" },
};

export type PrimaryNavItem = {
  id:
    | "dashboard"
    | "central-avisos"
    | "produtos"
    | "correcao-ncm"
    | "atualizacao-massa"
    | "simulacao-tributaria"
    | "configuracoes";
  label: string;
  icon: LucideIcon;
  description: string;
};

export const PRIMARY_NAV_MODULES: readonly PrimaryNavItem[] = [
  {
    id: "dashboard",
    label: "Início",
    icon: LayoutDashboard,
    description: "Resumo do cadastro ANSG e atalhos principais.",
  },
  {
    id: "central-avisos",
    label: "Central de Avisos",
    icon: Bell,
    description: "Avisos Nereus (IBS/CBS), Saneamento de EAN inválido e Divergências fiscais.",
  },
  {
    id: "produtos",
    label: "Produtos",
    icon: Package,
    description: "Pesquisa, edição individual, auditoria e relatórios.",
  },
  {
    id: "correcao-ncm",
    label: "Correção de NCM",
    icon: Tag,
    description: "Validação oficial, pesquisa fundamentada e correção de NCM integrada ao IBS/CBS.",
  },
  {
    id: "atualizacao-massa",
    label: "Atualização Nereus",
    icon: Layers,
    description: "Configuração Tributária IBS/CBS, propostas e histórico.",
  },
  {
    id: "simulacao-tributaria",
    label: "Simulador e Tabelas",
    icon: Calculator,
    description: "Simulador IBS/CBS, NCM, CEST e legislação.",
  },
  {
    id: "configuracoes",
    label: "Configurações",
    icon: Settings,
    description: "Conexão ANSG, empresa, gravação e usuários.",
  },
] as const;
