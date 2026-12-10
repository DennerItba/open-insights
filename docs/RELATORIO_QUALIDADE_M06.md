# Relatório Técnico de Qualidade — WDTECH Fiscal Manager (Missão 06)

- **Aplicação:** WDTECH Fiscal Manager — Inteligência Tributária Nacional
- **Versão Testada:** `v1.0.0` (MIT `2.0.0-MIT-Reforma`)
- **Branch / Repositório:** `feat/fiscal-pesquisa-oficial` (`DennerItba/open-insights`)
- **Data da Validação:** 2026-12-10
- **Situação da Liberação de Gravação no ANSG:** **BLOQUEADA POR SEGURANÇA (`ERP_WRITE_ENABLED=false`)**

---

## 1. Resumo da Validação Automatizada

| Validação | Resultado | Observações |
| :--- | :--- | :--- |
| TypeScript (`npm run typecheck`) | **APROVADA** (`0` erros) | `strict: true`, `exactOptionalPropertyTypes: true` |
| Suíte Unitária e Integração (`npm test`) | **APROVADA** (`61` passaram, `0` falharam) | `2` skips externos dependentes de `FISCAL_TEST_*` |
| Build de Produção (`npm run build`) | **APROVADA** | Vite 8 SPA independente (sem Lovable/Nitro) |
| Instalador Windows (`ISCC.exe`) | **APROVADA** | `release/WDTECH-Fiscal-Manager-Setup.exe` + instalação silenciosa validada |
| Validação E2E no Navegador (`127.0.0.1:3170`) | **APROVADA** | `0` erros de console e `0` erros HTTP |

---

## 2. Classificação por Funcionalidade

| Módulo / Capacidade | Classificação | Justificativa Objetiva |
| :--- | :--- | :--- |
| Backend local independente (`127.0.0.1`) | **APROVADA** | Isolado em loopback, sem exposição à internet |
| Proteção de credenciais (Windows DPAPI) | **APROVADA** | Testado com round-trip real; nenhuma senha em texto claro ou em logs |
| RBAC 5 perfis + Segregação de funções | **APROVADA** | Validado no backend (`administrador`, `analista_fiscal`, `aprovador_fiscal`, `operador_autorizado`, `auditor`) + bloqueio de autoaprovação por IA |
| Base Nacional NCM (Classif / RFB) | **APROVADA** | Download real de **10.516 códigos**, hierarquia completa, SHA-256, histórico e diff |
| Tabela Oficial Municípios IBGE (`cMun`) | **APROVADA** | Download real de **5.571 municípios**, SHA-256 e notificação deduplicada |
| MIT — Consulta Fiscal & Ficha 6 Abas | **APROVADA** | Preserva zeros à esquerda, comparativo 8 colunas e 7 estados |
| Simulador Tributário (`BigInt`) | **APROVADA** | Aritmética decimal exata sem float; bloqueia 2027 sem alíquota oficial |
| Central de Notificações & Agendamento | **APROVADA** | Deduplicação validada, agendamento diário, cancelamento e recuperação |
| Biblioteca Digital & Processador Normativo | **APROVADA** | Extração com marcação obrigatória `Aguardando revisão humana` |
| Relatórios Profissionais (PDF/Excel/CSV) | **APROVADA** | 11 relatórios com cabeçalho WDTECH, fundamento legal e limitações |
| Diagnóstico Automático do Sistema | **APROVADA** | Verifica backend, DPAPI, disco, backups SHA-256, fontes e permissões sem vazar senhas |
| Backup Obrigatório SHA-256 & Reversão | **APROVADA COM RESTRIÇÕES** | Validado integralmente em ambiente descartável; requer conexão real ANSG + backup PostgreSQL completo antes de ativar escrita |
| Conexão Leitura Real PostgreSQL ANSG | **APROVADA COM RESTRIÇÕES** | Consultas `SET TRANSACTION READ ONLY` parametrizadas e mapeamento real implementados; aguarda inserção da senha PostgreSQL pelo proprietário em `19. Configurações` |
| Escrita Controlada em Produção ANSG | **APROVADA COM RESTRIÇÕES** | Mantida desativada (`ERP_WRITE_ENABLED=false`) até homologação da rotina de escrita Nereus e autorização explícita do proprietário |
| Fontes SEFAZ Estaduais / NESH / GS1 CCG | **APROVADA COM RESTRIÇÕES** | Sem API JSON pública unificada (ou exigem ICP-Brasil/licença); tratadas transparentemente como importação assistida |

---

## 3. Resultados Medidos de Desempenho (`scripts/benchmark-performance.mjs`)

| Volume Sintético | Tempo Auditoria | Vazão (itens/s) | Export CSV (até 10k) | Heap Utilizado |
| ---: | ---: | ---: | ---: | ---: |
| 1.000 produtos | 16,7 ms | 59.979 /s | 73,0 ms | 10 MB |
| 5.000 produtos | 30,8 ms | 162.202 /s | 11,8 ms | 12 MB |
| 10.000 produtos | 49,3 ms | 202.769 /s | 29,9 ms | 17 MB |
| 50.000 produtos | 187,3 ms | 266.935 /s | 23,0 ms | 36 MB |
| 100.000 produtos | 441,0 ms | 226.756 /s | 26,3 ms | 65 MB |

---

## 4. Auditoria de Segurança e Credenciais

- **Código-fonte (`server/`, `src/`):** nenhuma senha PostgreSQL ou chave privada hardcoded encontrada.
- **Arquivo `.env` legado (upstream):** contém exclusivamente URL e chave pública (`publishable/anon`) do projeto Supabase herdado do template inicial (sem senha de banco nem `service_role`). Recomendação: caso o projeto Supabase legado não seja utilizado, revogar a chave pública no painel do Supabase e remover o `.env` em commit dedicado.
- **Trava de gravação:** `ERP_WRITE_ENABLED=false` ativo por padrão no backend; impossível contornar pela interface.
- **Limitações Tributárias:** o sistema não declara conformidade fiscal integral com base apenas em presença de códigos nas tabelas e não inventa alíquotas futuras de IBS/CBS/IS ainda pendentes de ato oficial.
