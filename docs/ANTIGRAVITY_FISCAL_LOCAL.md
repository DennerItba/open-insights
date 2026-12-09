# WDTECH Fiscal: serviço de referência local
Execução pelo terminal do Antigravity (Windows, Node.js 22.13+). Não requer Lovable, Supabase, servidor web, créditos ou dependências npm para este módulo.
```powershell
node --experimental-strip-types --test src/services/fiscal-reference.test.js src/services/fiscal-local-core.test.js
npm run fiscal:local -- sync-ncm
npm run fiscal:local -- status
npm run fiscal:local -- lookup "0101"
npm run fiscal:local -- audit produtos.json
```
O comando sync-ncm consulta exclusivamente o endpoint publicado pela Receita Federal: https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/download-ncm-nomenclatura-comum-do-mercosul . A tabela vigente não é histórico completo. Guarda bytes oficiais por SHA-256 em %LOCALAPPDATA%/WDTECH/Fiscal/ncm e substitui atomicamente um manifesto de referência. Falhas preservam a referência anterior; status informa a idade da observação. Hash detecta alteração acidental dos bytes, não protege contra adulteração simultânea do manifesto e do arquivo por pessoa com acesso local. A atualização ainda não é agendada e não promove regras legais aprovadas. O limite mínimo de 1000 códigos é uma proteção heurística contra respostas parciais, não prova completude.
O comando audit lê um JSON local com campos textuais, sem transmitir produtos à internet. Exemplo sintético (não usar como classificação):
```json
[{"id":"001","description":"Produto exemplo","gtin":"","ncm":"01012100","cest":"","cst":"","cClassTrib":""}]
```
Não envia dados ao ERP; retorna divergências de formato e presença na tabela observada, sem concluir conformidade nem calcular IBS/CBS. Não presume dispensa de GTIN/CEST. Não interpreta ausência na tabela como revogação. O caminho de dados pode ser configurado em WDTECH_FISCAL_DATA_DIR; mantenha permissões locais restritas. Se precisar exportar o relatório, use redirecionamento para arquivo em pasta protegida. Não versionar produtos, credenciais ou resultados.
## Critérios de próxima entrega
- Validar download real e estrutura integral do arquivo no Windows.
- Importar e versionar tabelas oficiais CST/cClassTrib e CEST; vincular a atos e vigências.
- Integrar ao painel e ao agente ANSG de leitura, sem substituir o ERP.
- Remover dependências legadas da Lovable após build independente; não remover autenticação/isolamento sem substituição validada.
- Antes de qualquer escrita: mapeamento real de tabelas, aprovação, revalidação, backup e reversão.
