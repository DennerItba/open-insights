# Missão de entrega local — WDTECH Fiscal Manager
Meta do proprietário: demonstração funcional na manhã de 10/12/2026. Não prometer disponibilidade integral sem testes. Executar esta missão no agente do Antigravity no workspace local, não pedir comandos PowerShell ao proprietário.

## Prioridade 0 — preservar e testar o existente
- Identifique repositório, branch, mudanças não salvas e versões reais. Integre os commits de feat/fiscal-pesquisa-oficial (PR #2) de modo não destrutivo. Preserve trabalho local divergente e não force push.
- Execute as suítes locais, lint/typecheck e build. Corrija as falhas reais. Registre os resultados, comandos executados e o commit. Confira o arquivo JSON real do Classif: fonte https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias/download-ncm-nomenclatura-comum-do-mercosul . Confira download, quantidade, descrição, vigência, hash, falha de rede e preservação da versão anterior.
- Abra a interface no navegador local e teste botões Atualizar tabela oficial, Carregar última versão, busca NCM/descrição e verificação GTIN/CST/cClassTrib. A ponte de desenvolvimento local não é instalador.

## Prioridade 1 — tornar o aplicativo autônomo e utilizável
- Remova dependências legadas de plataforma de desenvolvimento após configurar build independente e revalidar as funcionalidades. Não reescreva tudo. Preserve autenticação/isolamento até substituição local testada. Use armazenamento auxiliar local e proteja credenciais por mecanismos do Windows.
- Implemente serviço de produção local e launcher/atalho gráfico com inicialização e encerramento adequados. Não deixar o Vite como servidor de produção; não abrir PostgreSQL ou serviço local para a internet. Disponibilize um instalador se houver toolchain local e valide instalação limpa.
- Conexão ANSG: servidor IP/hostname, porta 5432, banco ansg, credenciais locais e seleção de empresa. Leitura com privilégios mínimos, identificação da PK e mapeamento real de tabelas/contextos. Não criar outro ANSG, não rodar migrações do aplicativo no ERP. Verificar conexão e pesquisar produtos reais por EAN/NCM/descrição na empresa selecionada. Sem exportar dados do cliente ao GitHub ou a terceiros.
- Tela única por produto: dados do ERP, referência fiscal, divergências, fonte, ato, vigência, status de revisão. Pesquisa em lote com progresso, cancelamento e resultados persistidos. Não confundir ausência com dispensa ou NCM encontrado com enquadramento correto.

## Prioridade 2 — regras tributárias confiáveis
- Integrar catálogos oficiais CST/cClassTrib, CEST e referências IBS/CBS, identificando formato real, versão e vigência. Não gerar tabela fictícia. Se uma fonte exigir autenticação/licença ou estiver indisponível, mostrar limitação e manter análise pendente.
- O EAN identifica produto, não define tributação. Considerar descrição técnica, UF, regime, operação, data, benefícios, exceções e contexto. Fonte oficial e regras revisadas são obrigatórias; não inferir valores de alíquotas por prefixo.
- Preparar proposta de correção com antes/depois e base legal. Manter escrita no ANSG desativada até autorização, mapeamento e backup/reversão testados. Não alterar documentos fiscais emitidos.

## Critérios da entrega da manhã
A demonstração mínima deve abrir sem terminal manual, conectar em leitura ao ANSG autorizado, atualizar NCM por botão, pesquisar produto e mostrar divergências reais, com erros claros e dados fictícios explicitamente separados. Não afirmar que IBS/CBS, atualização do ERP ou instalador estão completos se não passaram nos testes. Priorizar uma entrega parcial segura e funcional sobre funcionalidades simuladas.

O agente deve executar as ações que puder, corrigir erros e entregar: caminho ou URL local real do aplicativo aberto, versão/commit, evidência da compilação e testes, lista objetiva do que passou e do que falta. Pedir intervenção humana apenas para credenciais/autorizações que não estejam disponíveis. Não solicitar que o proprietário execute comandos de rotina.
