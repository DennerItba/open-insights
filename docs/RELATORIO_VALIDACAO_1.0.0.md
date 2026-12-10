# Relatório de Validação Operacional — WDTECH Fiscal Manager 1.0.0

- **Versão consolidada:** `1.0.0`
- **Data da validação:** `10/12/2026`
- **Ambiente PostgreSQL autorizado:** `127.0.0.1:5432/ansg:16398` (`PostgreSQL 16.16 64-bit`)
- **Cluster ID PostgreSQL (`pg_control_system()`):** `7714093638887179412`
- **Empresa validada:** `1 - DAMI EMBALAGENS LTDA` (`CNPJ 13.434.511/0001-63`)

## 1. Perfil Fiscal da Empresa e Integração CNAE/MIT

- **Fonte CNPJ:** Receita Federal do Brasil (BrasilAPI CNPJ v1)
- **Fonte CNAE:** IBGE — Classificação Nacional de Atividades Econômicas (CNAE 2.3)
- **UF / Município:** `MG / SANTA VITORIA`
- **Regime Tributário:** `Simples Nacional (CRT 1)`
- **CNAE Principal:** `4713-0/04` — *LOJAS DE DEPARTAMENTOS OU MAGAZINES, EXCETO LOJAS FRANCAS (DUTY FREE)*
- **CNAEs Secundários:** `18` atividades sincronizadas e enriquecidas com hierarquia IBGE
- **Pesquisa por CNAE validada:** consulta por código (`4713-0/04`) e por atividade (`embalagens` -> `9` subclasses oficiais IBGE)
- **Integração MIT:** confirmada (`contextoEmpresa` vinculado automaticamente em `analyzeProductWithMit`)

## 2. Pesquisa Fiscal Real — 20 Produtos de 20 Capítulos NCM Distintos

Executada contra `127.0.0.1:5432/ansg:16398` (Empresa `1`), cruzando tabela oficial NCM Classif (`10.516` registros), tabelas RTC ANSG (`18` CSTs + `173` cClassTribs), CEST e perfil CNPJ/CNAE:

- **Produtos analisados:** `20` produtos reais em `20` capítulos NCM distintos (`01` a `22+`)
- **Referência oficial localizada:** `16`
- **Cadastro incompleto:** `2`
- **Múltiplos enquadramentos possíveis:** `2`
- **Contexto CNPJ/CNAE vinculado:** `20 / 20` (`100%`)
- **Conformidade governança:** nenhum código ou alíquota inventado; nenhuma declaração automática de conformidade definitiva sem revisão especializada.

## 3. Atualização Real Controlada e Reversão (Base Autorizada `127.0.0.1:5432/ansg:16398`)

- **Backup PostgreSQL verificado (`pg_restore --list`):** `ansg-pre-m08-2026-12-10T02-36-12-506Z.dump` (`2,57 MB`, `182` objetos TOC recuperáveis)
- **Proteção multi-banco / Cluster ID:** bloqueio automático confirmado ao simular `Cluster ID` divergente
- **Lotes progressivos reais validados com backup SHA-256 + verificação pós-escrita + reversão 100% exata:**
  - **1 produto (individual):** aplicado e revertido com restauração exata
  - **5 produtos:** `5/5` aplicados (`8,31 s`) e `5/5` revertidos (`5,13 s`) — restauração `100%` exata
  - **20 produtos:** `20/20` aplicados (`28,95 s`) e `20/20` revertidos (`21,03 s`) — restauração `100%` exata
  - **100 produtos:** `100/100` aplicados (`146,58 s`) e `100/100` revertidos (`107,14 s`) — restauração `100%` exata

## 4. Suíte Técnica e Qualidade

- **TypeScript (`tsc --noEmit`):** `0` erros
- **Testes automatizados (`npm test`):** `63` aprovados (`0` falhas) + teste PostgreSQL descartável (`ansg-adapter.test.js` executado contra schema temporário descartável em `postgres`, `5/5` aprovados, `0` falhas, `0` skipped — total **64 testes aprovados, 0 falhas**)
- **Dependências externas de banco/nuvem (Supabase):** `0` (aplicação 100% local e independente)
- **Build de produção (`vite build`) e Instalador Windows (`WDTECH-Fiscal-Manager-Setup-1.0.0.exe`):** aprovados e validados em instalação independente em `%LOCALAPPDATA%\Programs\WDTECH Fiscal Manager`.
