# Pesquisa fiscal — etapa 1
A pesquisa independente de empresa usa um arquivo JSON baixado pelo operador do Classif (link oficial publicado pelo Siscomex em https://www.gov.br/siscomex/pt-br/sistemas-de-comercio-exterior/integre-seu-sistema). A interface não envia o arquivo ou os códigos informados ao servidor e não altera o ERP. A tabela fica em memória até recarregar a página. A origem e integridade do arquivo local não são autenticadas; a pesquisa não promove dados para o acervo revisado. O parser espera o formato Nomenclaturas, Codigo, Descricao, Data_Inicio e Data_Fim e rejeita formatos inesperados. O arquivo de NCM vigente não é um histórico completo; ausência não prova revogação. 
A conferência de GTIN usa somente tamanho e dígito verificador. A conferência CST/cClassTrib usa somente formato e prefixo. Nenhuma determina a classificação legal; não há consulta ao CCG/GS1 nem importação automática de tabelas RTC nesta etapa. A referência oficial de RTC está no Portal NF-e, Documentos > Diversos e Informes Técnicos (IT 2025.002 v1.71, publicado em 30/10/2026). 
## Próximas etapas
- Integrar downloads em serviço local, com hash, versão, aprovação, persistência no acervo e atualização periódica.
- Normalizar CST/cClassTrib, CEST, alíquotas e normas por vigência; validar compatibilidade com documento, regime, operação e UF.
- Integrar pesquisa por EAN ao espelho ANSG e, quando autorizado, às fontes de identificação; não inferir tributação pelo EAN.
- Importar contextos tributários do ANSG. Tratar ausência de CEST/GTIN mediante evidência de aplicabilidade ou dispensa, mantendo os bloqueios do motor existente até haver essa evidência.
- Vincular divergências a propostas persistidas, aprovação independente, backup, escrita controlada e reversão. Não habilitar DML do ERP antes da validação real.
## Teste
Node 22+: npm test. Os testes desta etapa usam exemplos sintéticos, não códigos oficiais confirmados. Testar também a importação do JSON real e o build antes de publicar.
