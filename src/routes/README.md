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

## Produtos do ANSG instalado na própria máquina

Execute a CLI na máquina que hospeda o PostgreSQL do ANSG. O navegador não
acessa o PostgreSQL local: a CLI lê o ERP e sincroniza o espelho `products` no
banco do aplicativo, que o painel usa na seção **Classificação e simulação fiscal**.

No executor local, defina `FISCAL_ANSG_LOCAL_DATABASE` com o nome real do banco,
`FISCAL_ANSG_LOCAL_USER` e `FISCAL_ANSG_LOCAL_PASSWORD` com as credenciais obtidas
fora do repositório. Não combine essas variáveis com `FISCAL_ANSG_DATABASE_URL`.
O host é fixo em `127.0.0.1`; a porta padrão é `5432` e pode ser configurada por
`FISCAL_ANSG_LOCAL_PORT`. TLS validado é o padrão. Se a instância local não
oferecer TLS, `FISCAL_ANSG_LOCAL_ALLOW_PLAINTEXT=SIM` autoriza a conexão sem
TLS **somente** nesse endereço de loopback; a conexão com o banco do aplicativo
continua exigindo TLS validado.

1. Execute `npm run fiscal:ansg -- check` para testar autenticação e conexão em
   uma transação de somente leitura. Esse comando não consulta produtos nem
   precisa de acesso ao banco do aplicativo. Ele permite testar com `postgres`,
   mas a sincronização local recusa esse login e outros logins com atributos
   administrativos; para importar, use uma conta dedicada com `SELECT` apenas
   no cadastro autorizado, conforme as instruções do [adaptador](../../README.md#ansg-database-adapter-leitura-incremental-em-homologação).
2. Execute `npm run fiscal:ansg -- discover <schema>` e revise os candidatos.
   Confirme a tabela, a chave primária, o discriminador da empresa e as colunas
   de descrição, NCM, CEST e EAN/GTIN. Prepare o mapeamento local e execute
   `npm run fiscal:ansg -- validate <mapa.json>`. Se o endereço usado na aprovação
   anterior mudou, valide e aprove novamente o vínculo antes de sincronizar.
3. Com o vínculo aprovado e `FISCAL_ANSG_APP_DATABASE_URL` apontando para o banco
   do aplicativo com o login dedicado do conector, autorize a transferência com
   `FISCAL_ANSG_ALLOW_APP_SYNC=SIM`. Execute `npm run fiscal:ansg -- sync <mapa.json> 100`
   para ler um lote. Novas execuções continuam a partir do cursor registrado.
   No painel, selecione a mesma empresa e confira o lote em **Leituras incrementais
   do ANSG** e os produtos em **Classificação e simulação fiscal**. Nenhum desses
   comandos grava no banco do ERP.

### Carregar empresas da tabela `emp` em Configurações

1. No ambiente do terminal, configure as mesmas variáveis de conexão local
   acima. Defina `FISCAL_ANSG_EMP_ID_COLUMN` e `FISCAL_ANSG_EMP_NAME_COLUMN`
   com os nomes exatos das colunas de código único e nome em `emp`. Defina
   `FISCAL_ANSG_EMP_SCHEMA` se a tabela não estiver no schema `public`.
   Use um login de teste com leitura somente das colunas e empresas autorizadas.
2. Execute `npm run fiscal:ansg -- companies` para verificar se os códigos e
   nomes retornados correspondem ao cadastro. O comando consulta no máximo 201
   linhas e retorna erro se houver mais de 200 empresas visíveis; não apresenta
   uma lista parcial. Não precisa de uma conexão com o banco do aplicativo.
3. No mesmo terminal, execute `npm run dev -- --host 127.0.0.1` e abra o endereço
   `http://127.0.0.1:<porta-do-Vite>/configuracoes`. No formulário, informe
   `127.0.0.1` e a **porta do PostgreSQL**, clique em **Conectar**, escolha a
   empresa e confirme no ícone de seleção. Teste também com uma porta incorreta:
   a solicitação deve ser recusada sem tentar acessar outro destino.

O endpoint existe apenas nesse modo local de desenvolvimento. Não publique o
servidor de teste por proxy ou túnel. O IP e a porta da tela apenas confirmam a
origem configurada no executor; não substituem essa configuração. A senha não
vai ao navegador. A seleção salva o código da empresa neste navegador, sem
criar vínculos no Supabase, mudar a empresa autorizada no painel ou alterar o
mapeamento usado na sincronização de produtos.
