# Atualizações do WDTECH Fiscal Manager pelo GitHub

O aplicativo consulta a última GitHub Release pública de `DennerItba/open-insights` pelo endpoint local `/api/app-update`.

## Comportamento no computador instalado

- A consulta é feita ao abrir o aplicativo.
- Enquanto o aplicativo estiver aberto, uma nova consulta ocorre a cada 6 horas e ao voltar o foco para a janela.
- O servidor local mantém a resposta do GitHub em cache por 15 minutos.
- Só existe aviso quando a versão da Release é superior à versão instalada e existe o instalador EXE com o nome exato da versão.
- O aviso exibido é **“Existe uma atualização disponível”**, com a ação **“Baixar atualização”**.
- O botão abre o instalador publicado na GitHub Release. O usuário executa o instalador para atualizar; o aplicativo não substitui arquivos nem reinicia processos fiscais silenciosamente.
- Se o GitHub estiver indisponível, o aplicativo continua funcionando e não apresenta um aviso falso.

## Como publicar uma nova versão

1. Atualize `version` em `package.json` e o campo de versão correspondente em `package-lock.json` (por exemplo, de `1.0.0` para `1.0.1`).
2. Faça merge do código validado na branch padrão `main`.
3. Publique a tag `v1.0.1` apontando para o commit aprovado; alternativamente, na aba **Actions**, execute **WDTECH Fiscal Manager - regressão e publicação** na branch atual e informe `1.0.1` em `release_version`.
4. O workflow executa TypeScript, testes, build, testes HTTP das calculadoras oficiais, prepara os runtimes, compila o instalador Windows e publica o EXE e o SHA256 como GitHub Release.
5. Quando a Release está publicada e contém `WDTECH-Fiscal-Manager-Setup-1.0.1.exe`, as instalações anteriores passam a detectar a versão mais recente.

A tag ou o campo `release_version` deve corresponder exatamente à versão em `package.json`. O workflow interrompe a publicação se houver divergência.

## Observações

- As Releases precisam ser públicas para que as instalações consultem e baixem o instalador sem token pessoal.
- Não coloque senhas, tokens ou credenciais do PostgreSQL na Release.
- A atualização do aplicativo não modifica nem migra automaticamente o banco ANSG. Qualquer migração de banco continua sendo uma operação separada, validada e protegida.
