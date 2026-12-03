# Routes

TanStack Start uses **file-based routing**. Every `.tsx` file in this directory
defines a route. Do **not** create `src/pages/`, `src/routes/_app/index.tsx`, or
`app/layout.tsx` — those are Next.js / Remix conventions. The only root layout
is `src/routes/__root.tsx`.

## Conventions

| File | URL |
| --- | --- |
| `index.tsx` | `/` |
| `about.tsx` | `/about` |
| `users/index.tsx` | `/users` |
| `users/$id.tsx` | `/users/:id` (dynamic — bare `$`, no curly braces) |
| `posts/{-$category}.tsx` | `/posts/:category?` (optional segment) |
| `files/$.tsx` | `/files/*` (splat — read via `_splat` param, never `*`) |
| `_layout.tsx` | layout route (renders children via `<Outlet />`) |
| `__root.tsx` | app shell — wraps every page; preserve `<Outlet />` |

`routeTree.gen.ts` is auto-generated. Don't edit it by hand.

## Painel fiscal: configuração e testes

A rota `/` usa a autenticação Supabase já integrada. Configure a URL e a chave
pública do cliente (`VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`) e aplique
as migrações fiscais. O login exige uma conta existente; a lista de empresas
é definida pelos vínculos e pelas políticas de RLS no banco.

Execute `npm test` com Node.js 22.12+. Os testes locais verificam os filtros por
empresa, as colunas consultadas, o limite, o tratamento de falhas e a rejeição
de respostas fora do escopo. O teste de integração roda somente quando há
configuração por variáveis de ambiente; configuração parcial causa falha.

Use uma instância Supabase de teste com as migrações aplicadas. Configure
`FISCAL_TEST_SUPABASE_URL`, `FISCAL_TEST_SUPABASE_PUBLISHABLE_KEY` e, para cada
operador, `FISCAL_TEST_EMAIL_A`, `FISCAL_TEST_PASSWORD_A`, `FISCAL_TEST_COMPANY_A`
e as correspondentes com sufixo `_B`. Cada operador deve pertencer à sua
empresa de teste, sem vínculo com a outra. Em cada empresa, prepare ao menos
uma fonte, uma inconsistência aberta ou em proposta, um alerta e um conector.
O teste exige registros visíveis nos escopos permitidos para não aprovar o
isolamento com tabelas vazias. Não use dados de produção ou chaves privilegiadas
nem versione credenciais.
