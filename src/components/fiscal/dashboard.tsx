import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { Bell, Building2, ClipboardList, Library, Plug, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { ClassificationWorkspace } from "@/components/fiscal/classification-workspace";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { fiscalArchiveFeed, fiscalFeedLimit, fiscalFeeds, listFiscalCompanies } from "@/services/fiscal-dashboard";

const database = supabase as SupabaseClient;
const queryOptions = { gcTime: 0, retry: false } as const;
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const fieldClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const sourceLabels = {
  nao_verificado: "Não verificada",
  disponivel: "Disponível",
  indisponivel: "Indisponível",
  alterado: "Alterada",
};
const severityLabels = { baixa: "Baixa", media: "Média", alta: "Alta" };
const connectorLabels = {
  aguardando: "Aguardando",
  online: "Online",
  offline: "Offline",
  erro: "Erro",
  revogado: "Revogado",
};

type Access =
  | { status: "loading" | "unconfigured" | "error" | "signed-out" }
  | { status: "signed-in"; userId: string };

function useFiscalAccess() {
  const [access, setAccess] = useState<Access>({ status: "loading" });

  useEffect(() => {
    let auth: typeof supabase.auth;
    try {
      auth = supabase.auth;
    } catch {
      setAccess({ status: "unconfigured" });
      return;
    }

    let active = true;
    let observedChange = false;
    const updateAccess = (userId?: string) => {
      if (!active) return;
      setAccess(userId ? { status: "signed-in", userId } : { status: "signed-out" });
    };
    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      observedChange = true;
      updateAccess(session?.user.id);
    });

    const showSessionError = () => {
      if (active && !observedChange) setAccess({ status: "error" });
    };
    void auth
      .getSession()
      .then(({ data, error }) => {
        if (!active || observedChange) return;
        if (error) showSessionError();
        else updateAccess(data.session?.user.id);
      })
      .catch(showSessionError);

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return access;
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setFailed(false);
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: String(fields.get("email") ?? "").trim(),
        password: String(fields.get("password") ?? ""),
      });
      setFailed(Boolean(error));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>Entrar no painel</CardTitle>
        <CardDescription>Use sua conta de operador para consultar as empresas vinculadas a ela.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit}>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>E-mail</span>
            <input className={fieldClass} name="email" type="email" autoComplete="username" required />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Senha</span>
            <input className={fieldClass} name="password" type="password" autoComplete="current-password" required />
          </label>
          {failed && (
            <Alert variant="destructive">
              <AlertDescription>Não foi possível entrar. Confira as credenciais e a conexão.</AlertDescription>
            </Alert>
          )}
          <Button className="w-full" type="submit" disabled={busy}>
            {busy ? "Entrando…" : "Entrar"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function SignOut() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setBusy(true);
    setFailed(false);
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      setFailed(Boolean(error));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1 sm:text-right">
      <Button type="button" variant="outline" disabled={busy} onClick={signOut}>
        {busy ? "Saindo…" : "Sair"}
      </Button>
      {failed && <p role="alert" className="text-sm text-destructive">Não foi possível encerrar a sessão.</p>}
    </div>
  );
}

export function FiscalDashboard() {
  const access = useFiscalAccess();

  return (
    <div lang="pt-BR" className="min-h-screen bg-muted/40 text-foreground">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShieldCheck aria-hidden="true" className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-semibold tracking-tight">WDTECH Fiscal Manager</p>
              <p className="text-xs text-muted-foreground">A tecnologia em suas mãos.</p>
            </div>
          </div>
          {access.status === "signed-in" && <SignOut key={access.userId} />}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="space-y-2">
          <Badge variant="secondary">Somente leitura</Badge>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Painel fiscal</h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe fontes, pendências, alertas e conectores por empresa. Este painel não grava alterações no ERP.
          </p>
        </div>
        {access.status === "loading" && <p role="status">Verificando sessão…</p>}
        {access.status === "unconfigured" && (
          <Alert>
            <AlertTitle>Supabase não configurado</AlertTitle>
            <AlertDescription>Confira a URL e a chave pública do projeto antes de consultar dados.</AlertDescription>
          </Alert>
        )}
        {access.status === "error" && (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível verificar a sessão</AlertTitle>
            <AlertDescription>Verifique a conexão e recarregue a página para tentar novamente.</AlertDescription>
          </Alert>
        )}
        {access.status === "signed-out" && <SignIn />}
        {access.status === "signed-in" && <CompanyDashboard key={access.userId} userId={access.userId} />}
      </main>
    </div>
  );
}

function CompanyDashboard({ userId }: { userId: string }) {
  const [selection, setSelection] = useState<string>();
  const companies = useQuery({
    ...queryOptions,
    queryKey: ["fiscal-dashboard", userId, "companies"],
    queryFn: ({ signal }) => listFiscalCompanies(database, signal),
  });

  if (companies.isFetching) return <p role="status">Consultando empresas autorizadas…</p>;
  if (companies.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Não foi possível consultar as empresas</AlertTitle>
        <AlertDescription>Confira a conexão, a sessão e se as migrações fiscais foram aplicadas.</AlertDescription>
        <Button className="mt-3" type="button" variant="outline" size="sm" onClick={() => void companies.refetch()}>
          Tentar novamente
        </Button>
      </Alert>
    );
  }
  if (!companies.data) return <p role="status">Consultando empresas autorizadas…</p>;

  const available = companies.data;
  const selected = available.find((item) => item.id === selection) ?? available[0];
  if (!selected) {
    return (
      <Alert>
        <AlertTitle>Nenhuma empresa disponível</AlertTitle>
        <AlertDescription>Solicite ao administrador o vínculo da sua conta com uma empresa.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <label className="flex w-full min-w-0 flex-col gap-2 text-sm font-medium sm:max-w-sm">
            <span className="flex items-center gap-2">
              <Building2 aria-hidden="true" className="size-4" /> Empresa consultada
            </span>
            <select className={fieldClass} value={selected.id} onChange={(event) => setSelection(event.target.value)}>
              {available.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <p className="text-sm text-muted-foreground">Até {fiscalFeedLimit} registros recentes por seção.</p>
        </CardContent>
      </Card>
      <CompanyFeeds key={selected.id} companyId={selected.id} userId={userId} />
      <ClassificationWorkspace key={selected.id} database={database} companyId={selected.id} userId={userId} />
    </div>
  );
}

type AnsgReadRun = {
  id: string;
  company_id: string;
  status: string;
  rows_received: number;
  started_at: string;
  cursor: { new?: number; changed?: number; cycle_complete?: boolean; failure?: string } | null;
};

const ansgReadFailures: Readonly<Record<string, string>> = {
  source_unavailable: "Falha de conexão ou autenticação no ANSG.",
  source_query: "Falha na consulta de leitura do ANSG.",
  schema_drift: "Estrutura divergente. Revise o mapeamento; a escrita do conector foi desabilitada.",
  mapping_invalid: "O mapeamento precisa de revisão.",
  invalid_data: "Dados incompatíveis; o cursor não avançou.",
};

function CompanyFeeds({ companyId, userId }: { companyId: string; userId: string }) {
  const scope = ["fiscal-dashboard", userId, "company", companyId] as const;
  const sources = useQuery({
    ...queryOptions,
    queryKey: [...scope, "sources"],
    queryFn: ({ signal }) => fiscalFeeds.sources(database, companyId, signal),
  });
  const pending = useQuery({
    ...queryOptions,
    queryKey: [...scope, "pending"],
    queryFn: ({ signal }) => fiscalFeeds.pending(database, companyId, signal),
  });
  const alerts = useQuery({
    ...queryOptions,
    queryKey: [...scope, "alerts"],
    queryFn: ({ signal }) => fiscalFeeds.alerts(database, companyId, signal),
  });
  const connectors = useQuery({
    ...queryOptions,
    queryKey: [...scope, "connectors"],
    queryFn: ({ signal }) => fiscalFeeds.connectors(database, companyId, signal),
  });
  const archive = useQuery({
    ...queryOptions,
    queryKey: [...scope, "archive"],
    queryFn: ({ signal }) => fiscalArchiveFeed(database, companyId, signal),
  });
  const ansgReads = useQuery({
    ...queryOptions,
    queryKey: [...scope, "ansg-reads"],
    queryFn: async ({ signal }) => {
      const { data, error } = await database.from("sync_runs")
        .select("id,company_id,status,rows_received,started_at,cursor")
        .eq("company_id", companyId).contains("cursor", { adapter: "ansg-v1" })
        .order("started_at", { ascending: false }).order("id", { ascending: false })
        .limit(fiscalFeedLimit).abortSignal(signal).returns<AnsgReadRun[]>();
      if (error || !data || data.some((row) => row.company_id !== companyId)) throw new Error("Leituras ANSG indisponíveis");
      return data;
    },
  });

  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <FeedCard
        title="Fontes fiscais"
        description="Fontes cadastradas e último estado de verificação registrado."
        icon={<Library aria-hidden="true" className="size-5" />}
        query={sources}
        empty="Nenhuma fonte fiscal configurada para esta empresa."
        render={(row) => (
          <FeedRow title={row.name} detail={row.authority} status={sourceLabels[row.availability]} danger={row.availability === "indisponivel"}>
            {row.last_checked_at ? `Última verificação: ${formatDate(row.last_checked_at)}` : "Sem verificação registrada"}
          </FeedRow>
        )}
      />
      <FeedCard
        title="Pendências fiscais"
        description="Inconsistências abertas ou incluídas em proposta."
        icon={<ClipboardList aria-hidden="true" className="size-5" />}
        query={pending}
        empty="Nenhuma pendência aberta ou em proposta para esta empresa."
        render={(row) => (
          <FeedRow title={row.message} detail={`Campo: ${row.logical_field}`} status={`${row.status === "aberta" ? "Aberta" : "Em proposta"} · ${severityLabels[row.severity]}`} danger={row.severity === "alta"}>
            Detectada em {formatDate(row.detected_at)}
          </FeedRow>
        )}
      />
      <FeedCard
        title="Alertas fiscais"
        description="Alertas registrados pelas fontes fiscais desta empresa."
        icon={<Bell aria-hidden="true" className="size-5" />}
        query={alerts}
        empty="Nenhum alerta fiscal registrado para esta empresa."
        render={(row) => (
          <FeedRow title={row.message} detail={row.kind.replace(/_/g, " ")} status={row.acknowledged_at ? "Ciente" : "Não lido"}>
            Registrado em {formatDate(row.created_at)}
          </FeedRow>
        )}
      />
      <FeedCard
        title="Conectores ANSG"
        description="Último estado e horário de comunicação registrados."
        icon={<Plug aria-hidden="true" className="size-5" />}
        query={connectors}
        empty="Nenhum conector ANSG configurado para esta empresa."
        render={(row) => (
          <FeedRow title={row.name} detail={row.environment === "producao" ? "Produção" : "Homologação"} status={connectorLabels[row.status]} danger={row.status === "erro" || row.status === "offline"}>
            {row.last_heartbeat_at ? `Última comunicação: ${formatDate(row.last_heartbeat_at)}` : "Sem comunicação registrada"}
          </FeedRow>
        )}
      />
      <FeedCard
        title="Acervo fiscal"
        description="Versões e revogações revisadas. A lista é histórica e não indica, por si só, quais regras estão vigentes hoje."
        icon={<Library aria-hidden="true" className="size-5" />}
        query={archive}
        empty="Nenhuma versão oficial revisada foi registrada para esta empresa."
        render={(row) => (
          <FeedRow
            title={`${row.series} · ${row.version}`}
            detail={row.legal_reference}
            status={row.event === "revogacao" ? "Revogação" : "Publicação"}
          >
            {`${row.event === "revogacao" ? "Efeito em" : "Início de vigência:"} ${formatArchiveDate(row.valid_from)}`}
            {row.valid_to ? ` até ${formatArchiveDate(row.valid_to)}` : ""}
          </FeedRow>
        )}
      />
      <FeedCard
        title="Leituras incrementais do ANSG"
        description="Lotes do adaptador local que abastecem o espelho utilizado na classificação fiscal. Nenhuma gravação no ERP."
        icon={<Plug aria-hidden="true" className="size-5" />}
        query={ansgReads}
        empty="Nenhum lote do adaptador foi registrado para esta empresa."
        render={(row) => {
          const failed = row.status === "falhou";
          const code = row.cursor?.failure ?? "";
          const failure = Object.hasOwn(ansgReadFailures, code) ? ansgReadFailures[code] : "Não foi possível ler o lote.";
          return (
            <FeedRow
              title={failed ? "Leitura interrompida" : `${row.rows_received} produto(s) lido(s)`}
              detail={failed ? failure : `${row.cursor?.new ?? 0} novo(s) · ${row.cursor?.changed ?? 0} com alteração de NCM, CEST ou GTIN`}
              status={failed ? "Falha" : row.cursor?.cycle_complete ? "Passagem concluída" : "Lote concluído"}
              danger={failed}
            >
              Registrado em {formatDate(row.started_at)}
            </FeedRow>
          );
        }}
      />
    </div>
  );
}

function FeedCard<T extends { id: string }>({ title, description, icon, query, empty, render }: {
  title: string;
  description: string;
  icon: ReactNode;
  query: { isPending: boolean; isError: boolean; data?: T[]; refetch: () => unknown };
  empty: string;
  render: (row: T) => ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span className="shrink-0 text-muted-foreground">{icon}</span>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">Consultando registros…</p>
        ) : query.isError ? (
          <Alert variant="destructive">
            <AlertDescription>Não foi possível carregar os registros desta seção.</AlertDescription>
            <Button className="mt-3" type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </Alert>
        ) : query.data?.length ? (
          <ul className="divide-y">
            {query.data.map((row) => <li key={row.id} className="py-3 first:pt-0 last:pb-0">{render(row)}</li>)}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{empty}</p>
        )}
      </CardContent>
    </Card>
  );
}

function FeedRow({ title, detail, status, danger, children }: {
  title: string;
  detail: string;
  status: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1 basis-48 space-y-1 [overflow-wrap:anywhere]">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{detail}</p>
        <p className="text-xs text-muted-foreground">{children}</p>
      </div>
      <Badge variant={danger ? "destructive" : "outline"}>{status}</Badge>
    </div>
  );
}

function formatArchiveDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "data não informada" : dateFormat.format(date);
}
