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
