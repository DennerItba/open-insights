# WDTECH Fiscal Manager

A tecnologia em suas mãos.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/bc5e373f-b403-4e63-b100-142afa52b6ad).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Acervo fiscal: monitoramento e importação revisada

### Implantação

1. Aplique primeiro as migrações fiscais existentes do Drizzle. Com uma conexão administrativa **do banco do aplicativo** em `FISCAL_APP_DATABASE_URL`, execute `npm run fiscal:archive -- migrate`. Esta migração incremental tem controle próprio no banco e não reexecuta as migrações do Drizzle. Valide em homologação antes de publicar. Nunca aponte o comando para o banco do ERP.
2. Para os comandos do dia a dia, use um login PostgreSQL dedicado e não privilegiado, membro somente do grupo `fiscal_archive_worker`, com herança das permissões desse grupo. Não use o login administrativo nem a chave de serviço da aplicação. Guarde a conexão fora do repositório, use TLS com validação de certificado e restrinja o acesso de rede do processo às origens oficiais e ao banco do aplicativo.
3. No catálogo já existente, cadastre uma `legal_sources` com URL HTTPS oficial. Use `monitor_url` se quiser consultar periodicamente aquele endereço, ou `manual` se quiser apenas importar documentos revisados. O validador admite caminhos de publicação do Planalto, Diário Oficial, CONFAZ e dos portais `gov.br` da Receita Federal e da Fazenda. Não segue redirecionamentos nem aceita URLs com consulta. Endpoints oficiais fora desse recorte precisam de validação e inclusão explícita no código antes do uso.

### Verificar uma fonte

```sh
npm run fiscal:archive -- monitor <uuid-da-empresa> <uuid-da-fonte>
```

O comando consulta somente o endereço cadastrado, registra o último estado e compara o SHA-256 dos bytes com a observação anterior. Registra uma publicação candidata ou uma diferença de conteúdo ainda não arquivada; a mesma transição não gera outro alerta. Falhas contínuas geram um alerta por incidente, rearmado após uma verificação bem-sucedida. A verificação não promove documentos nem deduz revogação ou mudanças tributárias a partir de HTML, diferenças binárias ou erros HTTP. É possível agendar esse comando externamente; não há serviço Windows ou agendamento embutido nesta etapa. Páginas com conteúdo dinâmico podem gerar diferenças que não são alterações legais; prefira artefatos oficiais estáveis.

### Importar uma versão

1. Cadastre um `legal_documents` da mesma empresa e fonte, informando URL oficial, referência legal literal e SHA-256 dos bytes oficiais em `content_hash`. Um aprovador diferente do autor deve verificar o documento pelo fluxo/RPC `verify_document` do catálogo existente. Registros de exemplo não são aceitos.
2. O revisor autorizado confere o documento oficial e seu hash, o fundamento legal, a série, a versão e as datas. Prepare um manifesto JSON com **todos** os campos: `companyId`, `sourceId`, `legalDocumentId` (UUIDs), `series` (identificador estável em minúsculas, sem espaços), `category`, `version`, `previousVersion` (rótulo anterior ou `null` na primeira importação), `event` (`publicacao` ou `revogacao`), `validFrom` (`AAAA-MM-DD`), `validTo` (`AAAA-MM-DD` ou `null`), `documentUrl`, `legalReference` e `sha256` (64 caracteres hexadecimais minúsculos). As categorias são `legislacao`, `nota_tecnica`, `ncm`, `cest`, `cst`, `cclasstrib`, `cfop`, `ibs`, `cbs`, `imposto_seletivo`, `tabela_tributaria`, `beneficio`, `reducao` e `regime_especial`. O manifesto não recebe conteúdo, tabelas, alíquotas ou anexos gerados localmente.
3. O revisor assina os **bytes exatos** do manifesto com sua chave privada Ed25519 mantida fora do executor. Exporte a assinatura binária como Base64 e configure no executor apenas o arquivo PEM da chave pública autorizada, via `FISCAL_ARCHIVE_REVIEW_PUBLIC_KEY_FILE`. Exemplo de assinatura em ambiente de revisão com OpenSSL:

   ```sh
   openssl pkeyutl -sign -rawin -inkey <chave-privada-do-revisor.pem> -in revisao.json -out assinatura.bin
   openssl base64 -A -in assinatura.bin -out assinatura.b64
   ```

4. Execute `npm run fiscal:archive -- import revisao.json assinatura.b64`. O importador busca novamente os bytes oficiais por HTTPS, limita o download a 16 MiB e só insere a versão se o SHA-256 coincidir com o manifesto assinado e com o documento verificado. Registra os bytes, origem, fundamento, vigência, relacionamento com a versão anterior e comprovante de revisão. Reexecutar o mesmo manifesto não cria registros ou alertas; reutilizar o mesmo rótulo com outros metadados é rejeitado.

Cadastre versões por série, em ordem não decrescente de início de vigência. Para revogar, use um ato oficial distinto, `event: "revogacao"`, a última publicação em `previousVersion`, a data de efeito em `validFrom` e `validTo: null`. A revogação é acrescentada ao histórico e não modifica nem apaga a publicação original. O painel exibe metadados recentes por empresa, sujeitos à RLS, e os alertas na seção existente. Relatórios de vigência consolidada, normalização do conteúdo das tabelas oficiais e conectores específicos por formato são etapas separadas. Os bytes e os comprovantes não são expostos pelo painel.

Execute `npm test` com Node.js 22.12+ para testar reimportação, conflitos de versão, revisão assinada, divergência de hash, revogação, rejeição de origem e deduplicação de alertas. Os testes do acervo usam rede e armazenamento simulados. Em um Supabase de homologação, valide adicionalmente a migração duas vezes, as permissões do login dedicado, a importação revisada com uma fonte oficial, o alerta no painel e o isolamento entre duas empresas antes de operar em produção.

## Classificação e simulação fiscal

No painel, selecione a empresa e um produto do espelho. Informe a data de referência e a data de comparação. Os resultados usam o **cadastro espelhado atual**, não uma reconstrução histórica do ANSG. O motor não atribui automaticamente tratamentos fiscais a partir do texto legal, não converte tipos de valores e não compara campos que não foram parametrizados. NCM e CEST são validados quanto ao formato; GTIN tem validação de formato e dígito verificador. Isso não confirma que um código exista ou seja permitido para o produto. Um CEST ausente bloqueia a minuta, pois o sistema não presume dispensa.

### Contrato de regras `schemaVersion: 1`

Parametrize regras em `tax_rules` usando o fluxo de cadastro e aprovação do banco do aplicativo (`approve_rule` por pessoa diferente do autor). A regra deve citar um `legal_documents` verificado, da mesma empresa, cujo ato, fonte, URL e hash correspondam à publicação revisada em `fiscal_archive_versions`. Em `scope`, grave:

- `schemaVersion: 1` e `archiveVersionId`: UUID da **publicação** revisada;
- `priority`: inteiro, sendo o maior prioritário dentro do mesmo tributo;
- `when`: objeto que associa cada campo a uma lista não vazia de valores escalares aceitos (todos os campos devem coincidir; `{}` significa todos os escopos da empresa);
- `exceptWhen`: lista de objetos não vazios no mesmo formato (qualquer exceção inteiramente satisfeita exclui a regra; use `[]` se não houver exceções).

Campos admitidos em `when` e `exceptWhen`: `empresa.uf`, `empresa.regime`, `produto.ncm`, `produto.cest`, `produto.gtin`, `produto.origem` e `contexto.<chave>` (nível superior de `product_tax_contexts.context`). Em `outputs`, associe os campos aos resultados escalares aprovados: `produto.ncm`, `produto.cest`, `produto.origem`, `produto.fiscal.<chave>` e `contexto.fiscal.<chave>`. Utilize as chaves reais do espelho acordadas com o operador, números ou textos conforme o tipo armazenado e texto para códigos com zeros à esquerda. Os campos de saída são apenas comparados; não são mapeamentos de escrita para o ERP.

A vigência é a interseção entre a regra e a publicação, com fim inclusivo. Um ato de revogação do acervo encerra a aplicação da publicação vinculada a partir da data de efeito do ato, inclusive. Regra marcada como revogada sem esse vínculo não serve de base para uma conclusão histórica. A maior prioridade resolve a concorrência dentro do tributo; empate, sobreposição de versões do mesmo código, decisões incompatíveis ou contexto indeterminado bloqueiam a minuta. Mudanças no cadastro geral exigem consenso de todos os contextos espelhados. Ao publicar uma nova versão, cadastre seus próprios parâmetros revisados e as vigências adequadas; a importação do acervo não cria nem aprova regras.

A análise de impacto usa somente os produtos da página e compara o dia anterior à alteração do acervo com a data de efeito; ela exige vínculo com as regras das publicações pertinentes. A minuta JSON, disponível apenas para divergências sem bloqueios na data atual (horário de Brasília), registra valores, contexto, versão da regra, justificativa, URL, referência e hash do ato. Trata-se de um arquivo para revisão, não de uma proposta persistida, autorização de escrita ou registro de execução. Guarde-o como dado interno da empresa. Nenhuma consulta vai ao ANSG diretamente ou busca conteúdo de produtos em serviços externos.

O painel limita cada catálogo a 5.000 regras e 5.000 versões de acervo e a leitura de contextos a 1.000 registros por página de produtos; não usa resultados truncados para classificar. Utilize `npm test` com Node.js 22.12+ para os cenários determinísticos de vigência, revogação, conflitos, contexto e campos ausentes. Em homologação, valide o fluxo com um espelho autorizado, atos revisados e duas empresas com operadores distintos. A simulação não substitui a conferência do cadastro e da regra antes de uma futura execução.

## ANSG Database Adapter: leitura incremental em homologação

Execute o adaptador no ambiente autorizado, fora do servidor web. Ele usa duas conexões: uma de **leitura** para o ERP e outra de **escrita restrita** para o espelho no banco do aplicativo. Não use produção antes de validar o isolamento, o impacto das consultas e a permissão para transportar os campos. Use Node.js 22.12+, TLS com certificado validado e segredos fornecidos pelo ambiente ou pelo gerenciador de credenciais. Se necessário, configure a CA confiável no Node. Use URLs PostgreSQL com host, banco e login explícitos, sem parâmetros de consulta. Não registre URLs completas nem versionе os mapeamentos preenchidos.

### Descoberta e aprovação

1. No ERP, use um login não proprietário, sem permissões de DDL ou DML, sem `BYPASSRLS` e com `USAGE`/`SELECT` apenas no schema e nas tabelas autorizadas. Restrinja as linhas do login à empresa no ERP quando a instalação oferecer esse controle. Configure a origem em `FISCAL_ANSG_DATABASE_URL`.
2. Execute `npm run fiscal:ansg -- discover <schema>`. A descoberta lê o catálogo, não os produtos. Os nomes candidatos são sugestões; uma coluna com nome de empresa sinaliza uma tabela possivelmente compartilhada, e a ausência desse indício não certifica que ela seja exclusiva. O operador deve confirmar a coluna e o valor da empresa, inclusive quando a tabela aparenta ser dedicada. Sem um discriminador de empresa verificável, não sincronize a tabela nesta etapa. A descoberta é limitada a 200 tabelas legíveis; `truncated` indica que o resultado não é exaustivo.
3. Crie um conector de homologação para a empresa no banco do aplicativo pelo fluxo administrativo já existente. Prepare um arquivo JSON local com `companyId`, `connectorId` (UUIDs), `schema`, `table`, `primaryKey` (lista ordenada de colunas da PK real, até seis), `tenantColumn`, `tenantValue` (texto), e `fields` (objeto com `description`, `gtin`, `ncm`, `cest` e, opcionalmente, `origem`; cada valor é o nome da coluna de origem). Só são aceitas tabelas comuns, sem herança ou particionamento, e identificadores SQL simples. A PK deve ser estável; as chaves podem usar inteiros nativos, UUID ou texto/varchar. Os códigos fiscais devem ser textuais para preservar zeros à esquerda; EAN é mapeado para `gtin`. O adaptador não deduz campos nem converte códigos numéricos. Confira também, no ERP de homologação, se o plano de consulta por empresa e PK usa um índice adequado; o adaptador não cria índices.
4. Execute `npm run fiscal:ansg -- validate <mapa.json>`. O comando valida tipos, PK e escopo, e imprime `mappingHash`, `streamHash` e `signature` para aprovação, sem ler produtos. A assinatura cobre a relação mapeada, colunas, tipos, valores padrão, PK, restrições, índices e políticas RLS; não tenta inferir a versão comercial do ANSG.
5. Com uma conexão administrativa **do banco do aplicativo** em `FISCAL_ANSG_APP_DATABASE_URL`, execute `npm run fiscal:ansg -- migrate`. A migração pode ser repetida e não substitui as migrações existentes. Provisione um login dedicado por conector, membro apenas de `fiscal_ansg_worker` com herança, sem logins intermediários que alterem `session_user`. Somente o administrador do banco do aplicativo deve aprovar o vínculo. Após conferir manualmente a correspondência entre empresa, registro do conector, login e mapeamento, cadastre-o usando os valores revisados:

   ```sql
   insert into fiscal_ansg.bindings
     (connector_id, company_id, worker_login, stream_hash, mapping_hash, schema_hash, active)
   values
     ('<uuid-conector>', '<uuid-empresa>', '<login-dedicado>', '<streamHash>', '<mappingHash>', '<signature>', true);
   ```

   O login de execução não tem grants diretos nas tabelas do espelho ou de vínculos. As funções do banco verificam o login real, o conector, a empresa, a aprovação, a revogação e a revisão do cursor antes de confirmar um lote. Ao revisar uma nova assinatura ou um mapeamento, desative o vínculo, confira novamente o escopo e aplique a aprovação com `checkpoint = null` e `revision = revision + 1`, reativando-o só depois da revisão. Use outro conector quando mudar a identidade da fonte, a empresa no ERP ou a chave primária. Não misture extrações do mesmo cadastro em múltiplos conectores ativos.

### Ler e conferir um lote

Substitua `FISCAL_ANSG_APP_DATABASE_URL` pela conexão do **login dedicado**. Somente se houver autorização para transferir os dados ao banco do aplicativo configurado, defina `FISCAL_ANSG_ALLOW_APP_SYNC=SIM` e execute:

```sh
npm run fiscal:ansg -- sync <mapa.json> 100
```

Cada execução processa um lote de 1 a 200 produtos. A transação do ERP é somente leitura, com tempo de consulta e espera por bloqueio limitados. A primeira página estabelece um limite superior da PK no recorte da empresa. O cursor privado segue por chave, sem `OFFSET` nem dependência de `updated_at`; ao fechar a passagem, a próxima execução começa outra. A atualização de `products`, o cursor e o registro em `sync_runs` são confirmados na mesma transação do aplicativo. Um lote concorrente não confirma um cursor obsoleto. Em caso de erro no destino, a transação é revertida e a CLI falha sem imprimir os dados; se o destino estiver indisponível, o erro só pode ser registrado pelo executor local.

O cadastro mantém a identidade por empresa, conector e chave de origem. O painel de classificação lê o mesmo espelho e a seção **Leituras incrementais do ANSG** mostra novos produtos e mudanças observadas em NCM, CEST ou EAN/GTIN. A etapa carrega apenas o cadastro geral, não importa contextos tributários, não calcula enquadramentos a partir dos dados de origem e não emite propostas automaticamente. Não trate a ausência de contextos no espelho como prova de que o ERP não os possui. Mudanças atrás do cursor são observadas na próxima passagem. A varredura não é CDC: não captura alterações transitórias entre leituras nem exclusões, e não apaga ou desativa produtos do espelho. Uma falha da origem preserva o cursor, registra o motivo resumido e desabilita a escrita do conector no aplicativo; o adaptador nunca habilita escrita nem oferece operações de gravação no ANSG.

Execute `npm test` para a validação local. Para o cenário PostgreSQL, defina `FISCAL_ANSG_TEST_DATABASE_URL` **somente** em um banco descartável; o teste cria e remove um schema temporário de teste, e confirma isolamento em tabela compartilhada, paginação, identificação de alterações e bloqueio por deriva estrutural. Em homologação, valide também a migração em um banco do aplicativo separado, sincronize duas empresas com conectores e logins distintos, tente usar o login A para o vínculo B (deve ser recusado), confira os contadores no painel após alterar um código fiscal e valide a revogação e a interrupção após uma alteração estrutural autorizada no ERP de testes. Esses testes não substituem a verificação do plano de consulta e das permissões no ambiente real.
