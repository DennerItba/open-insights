# Relatório de Liberação Operacional — WDTECH Fiscal Manager `1.0.0-rc.1` (Missão 08)

- **Versão Candidata:** `1.0.0-rc.1`
- **Repositório / Branch:** `DennerItba/open-insights` · `feat/fiscal-pesquisa-oficial`
- **Data da Validação:** 2026-12-10
- **Base ANSG de Testes Autorizada:** `127.0.0.1:5432/ansg` (`oid=16398`, `PostgreSQL 16.16 64-bit`, Empresa `1 - DAMI EMBALAGENS`)
- **Política Padrão em Produção:** `ERP_WRITE_ENABLED=false` (escrita exige habilitação explícita + `ERP_AUTHORIZED_DB_FINGERPRINT` vinculado ao OID exato do banco)

---

## 1. Validação da Instalação Windows Independente
- **Instalador:** `D:\open-insights\release\WDTECH-Fiscal-Manager-Setup.exe` (`~2,39 MB`, compilado via Inno Setup 6.7.3).
- **Por que o instalador tem ~2,4 MB?** O frontend SPA minificado (`dist/` ~585 KB) + backend Node puro (`server/`) + driver puro JS `postgres` são compactos e sem dependências externas de nuvem; o runtime `node.exe` do Windows é reutilizado pelo inicializador gráfico `WDTECH-Fiscal-Manager.vbs`.
- **Instalação limpa validada:** instalado silenciosamente em `%LOCALAPPDATA%\Programs\WDTECH Fiscal Manager` (com atalhos, `WDTECH-Fiscal-Manager.vbs`, `scripts/stop-wdtech-fiscal.ps1` e desinstalador `unins000.exe`), independente do diretório de desenvolvimento `D:\open-insights`.

---

## 2. Backup PostgreSQL & Engenharia Reversa Confirmada no ANSG Real
- **Backup lógico pré-teste (`pg_dump -Fc`):** `C:\Users\Denner\AppData\Local\WDTECH\Fiscal\pg-backups\ansg-pre-m08-*.dump` (`2,57 MB`, `2,84 s`, **182 objetos TOC** verificados restauráveis via `pg_restore --list`).
- **Triggers oficiais Nereus preservadas (nunca desabilitadas):** `trg_eq_prod_dt_hr_ult_alteracao`, `trg_eq_prod_gerar_log`, `trg_eq_prod_log_ae1` (e equivalentes em `eq_prod_com`, `fs_grade_trib`, `fs_grade_trib_aliq`), com transações usando `SET LOCAL application_name = 'ANSETUP'`.
- **Proteção contra banco errado:** confirmado bloqueio automático (`Proteção de destino`) quando o fingerprint do banco difere do OID autorizado (`127.0.0.1:5432/ansg:16398`).

---

## 3. Tabelas Oficiais Efetivamente Importadas
- **NCM Oficial (Siscomex Classif / RFB):** `10.516` códigos (`Vigente em 09/12/2026`, `Resolução Gecex nº 926/2026`, SHA-256 verificado).
- **Municípios IBGE (`cMun`):** `5.571` municípios (`IBGE-2026-12-10`, SHA-256 verificado).
- **CST IBS/CBS & cClassTrib (ANSG `tb_cst_ibs_cbs` / `tb_classtrib`):** `18` CSTs e `173` cClassTribs disponíveis na base (sincronizados localmente com SHA-256).
- **CEST (CONFAZ + ANSG `tb_cest`):** `28` segmentos oficiais + `1.293` registros em `public.tb_cest`.

---

## 4. Evidências Reais de Gravação Controlada e Reversão no ANSG de Testes
- **Teste Individual Real (Produto `4` — `COPO DESC 200ML AGUA TRIK TRIK C/50 AZUL(E)`):**
  - Leitura inicial: NCM `39241000` → MIT (`Referência oficial localizada`, 3 níveis hierárquicos) → Proposta → Simulação `dryRun` → Aprovação (`administrador`) → Backup obrigatório SHA-256 (`d0539c84951b…`) → Gravação transacional (`39249000`) → Releitura confirmada → Reversão autorizada (`revertExecution`) → **Restauração 100% exata para `39241000`**.
- **Teste em Lote Real (5 produtos reais: `4, 5, 6, 9, 12`):**
  - Todos os 5 gravados em transação com backup individual SHA-256, validados pós-gravação e **100% revertidos** aos valores originais (`39241000`, `39241000`, `39241000`, `34060000`, `34060000`).

---

## 5. Limitações Objetivas Mantidas na `1.0.0-rc.1`
- A escrita em produção permanece bloqueada por padrão (`ERP_WRITE_ENABLED=false`) até validação presencial no ERP Nereus pelo proprietário e habilitação explícita com `ERP_AUTHORIZED_DB_FINGERPRINT`.
- Escrita em grupos tributários compartilhados (`fs_grade_trib_aliq`) requer aprovação explícita do impacto em todos os produtos vinculados antes de ser liberada.
