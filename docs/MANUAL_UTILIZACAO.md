# Manual de Utilização — WDTECH Fiscal Manager 1.0.0

**Subtítulo:** Inteligência Tributária Nacional  
**Slogan:** A tecnologia em suas mãos.

> **Aviso fundamental:** O **WDTECH Fiscal Manager** NÃO é um ERP. Ele é uma ferramenta corporativa local, instalável no Windows, dedicada exclusivamente à pesquisa, classificação, auditoria, simulação e manutenção tributária controlada de produtos conectados ao banco PostgreSQL ANSG.

---

## 1. Instalação e Inicialização

1. Execute o instalador **`WDTECH-Fiscal-Manager-Setup-1.0.0.exe`**.
2. A instalação ocorre em `%LOCALAPPDATA%\Programs\WDTECH Fiscal Manager` sem exigir privilégios administrativos.
3. Atalhos são criados automaticamente no **Menu Iniciar** e na **Área de Trabalho** (`WDTECH Fiscal Manager`).
4. Ao abrir pelo atalho, o aplicativo inicia o servidor local exclusivamente em `http://127.0.0.1:3170` (sem exposição à internet) e abre a interface gráfica automaticamente no navegador padrão.

---

## 2. Configuração Inicial e Conexão com o ANSG

Acesse o módulo **19. Configurações**:

1. Informe **Servidor/IP** (ex.: `127.0.0.1`), **Porta** (`5432`), **Banco de Dados** (`ansg`), **Usuário PostgreSQL** e **Senha**.
2. Clique em **Testar conexão** (executa leitura segura em `SET TRANSACTION READ ONLY` e lista as empresas reais de `public.cg_emp`).
3. Selecione a **Empresa** desejada e clique em **Salvar configuração**.
   - A senha é protegida localmente via **Windows DPAPI** (`%LOCALAPPDATA%\WDTECH\Fiscal\credentials.dpapi`) e nunca é exibida em logs, relatórios ou diagnósticos.
4. No card **Perfil Fiscal da Empresa (CNPJ, CNAE e Regime Tributário)**, clique em **Sincronizar CNPJ/CNAE Oficial** para carregar CNPJ, UF, Município, Regime Tributário, CNAE Principal e CNAEs Secundários (Receita Federal + IBGE CNAE 2.3), integrando-os diretamente ao Motor de Inteligência Tributária (MIT).

---

## 3. Perfis de Acesso (RBAC Backend)

O aplicativo aplica segregação de funções diretamente no backend:

| Perfil | Permissões Principais |
| :--- | :--- |
| **ADMINISTRADOR** | Configurações, gestão de perfis, integrações, ativação/bloqueio de gravação fiscal. |
| **ANALISTA FISCAL** | Pesquisa de produtos, MIT, auditoria, simulação e elaboração de propostas. |
| **APROVADOR FISCAL** | Revisão de evidências legais e aprovação ou rejeição de propostas. |
| **OPERADOR AUTORIZADO** | Execução controlada das propostas aprovadas e solicitação/execução de reversão. |
| **AUDITOR** | Consulta de históricos, logs, backups e exportação de relatórios. |

---

## 4. Fluxo Operacional de Pesquisa, Auditoria e Atualização

1. **Dashboard (`1`):** Indicadores reais de produtos ativos, cobertura NCM/EAN/CEST/IBS-CBS e saúde das tabelas oficiais.
2. **Consulta Fiscal MIT (`2`):** Pesquise por código interno, EAN/GTIN, NCM ou descrição. Consulte a Ficha Tributária Completa (6 abas), hierarquia NCM oficial, contexto CNPJ/CNAE da empresa, CEST e comparativo ANSG.
3. **Produtos (`3`) e Pesquisa EAN/GTIN (`4`):** Navegação paginada e validação estrutural de códigos de barras preservando zeros à esquerda.
4. **Classificação NCM (`5`), CEST (`6`), CST/CSOSN (`7`), IBS/CBS (`8`), cClassTrib (`9`), Reforma Tributária (`10`):** Consulta às tabelas oficiais versionadas com hash SHA-256 e cronograma 2026–2033 (EC 132/2023, LC 214/2025, LC 227/2026).
5. **Legislação e Normativas (`11`) e Tabelas Governamentais (`12`):** Central Nacional de Atualizações com agendamento automático, comparação entre versões, análise de impacto e notificações fiscais.
6. **Auditoria Fiscal (`13`) e Simulação Tributária (`14`):** Auditoria em massa com progresso/cancelamento e simulador com aritmética decimal exata (`BigInt`).
7. **Atualização Individual (`15`), Atualização em Massa (`16`) e Histórico e Reversão (`17`):**
   - Toda nova instalação inicia com **`ERP_WRITE_ENABLED=false`** (modo somente leitura).
   - Para autorizar gravações em uma base específica, o **ADMINISTRADOR** deve acessar **19. Configurações → Liberação Controlada de Gravação Fiscal (ANSG)**, executar **Verificar identidade do banco autorizado**, **Verificar backup** (`pg_dump`/`pg_restore`) e confirmar **Ativar gravação fiscal**.
   - A autorização fica vinculada exclusivamente ao `Fingerprint` (`host:porta/banco:oid`) e ao `Cluster ID` (`pg_control_system()`) daquela instância PostgreSQL. Qualquer divergência bloqueia a transação automaticamente.
   - Antes de cada gravação, o sistema grava um backup individual SHA-256 em `%LOCALAPPDATA%\WDTECH\Fiscal\backups\`, executa a transação com `SET LOCAL application_name = 'ANSETUP'` (preservando triggers e logs nativos do Nereus) e permite reversão individual ou em lote com detecção de conflitos simultâneos.
8. **Relatórios (`18`):** Exportação em CSV (UTF-8 BOM), Excel (`.xls`) e HTML/PDF com identidade WDTECH.

---

## 5. Suporte e Diagnóstico Técnico

No módulo **19. Configurações → Diagnóstico Automático do Sistema**, clique em **Executar diagnóstico** ou **Exportar diagnóstico** para verificar backend, DPAPI, espaço em disco, integridade dos backups, fontes governamentais e últimos eventos técnicos sem necessidade de comandos de terminal.
