# Arquitetura Multiempresa, Multiservidor e Hospedagem no Vercel — WDTECH Fiscal Manager

## 1. Princípio de Independência de Base
O **WDTECH Fiscal Manager** não contém nenhum vínculo fixo com empresa, CNPJ, IP, OID ou Cluster ID no código de produção ou no instalador Windows.
- Cada nova instalação inicia sem empresa configurada, sem credenciais predefinidas e com **`ERP_WRITE_ENABLED=false`** (modo somente leitura).
- No primeiro acesso local (`http://127.0.0.1:3170`), o proprietário:
  1. Cria o usuário Administrador com senha forte (provisionamento seguro sem senha fixa pública).
  2. Informa o servidor PostgreSQL ANSG (IP/hostname, porta padrão `5432`, banco padrão `ansg`, usuário e senha) e clica em **Testar conexão**.
  3. O sistema descobre automaticamente a versão do PostgreSQL, valida a compatibilidade de tabelas/colunas/triggers/FKs (`GET /api/ansg/compatibility`) e lista todas as empresas reais de `public.cg_emp`.
  4. Ao selecionar a empresa e salvar, o perfil fiscal (Razão Social, CNPJ, CNAE principal/secundários, UF, Município e Regime Tributário) é carregado automaticamente.

## 2. Isolamento por Instalação / Cliente
Cada instalação Windows mantém sua própria identidade e isolamento completo em `%LOCALAPPDATA%\WDTECH\Fiscal\`:
- `connector-identity.json`: `installationId` (UUID exclusivo) e hash SHA-256 do `connectorToken` (256 bits).
- `config.json` e `credentials.dpapi`: configuração do servidor ANSG e senha cifrada com Windows DPAPI.
- `auth-users.json`: usuários individuais (hash `scrypt` + salt) e 5 perfis RBAC.
- `write-policy.json`: autorização de escrita vinculada exclusivamente ao `fingerprint` (`host:porta/banco:oid`) e ao `Cluster ID` daquela instância PostgreSQL.
- `backups/`, `pg-backups/` e `logs/`: backups, propostas e trilha de auditoria isolados por empresa.

## 3. Operação com Frontend Centralizado no Vercel + Conector Local
```
[Navegador / Android / iPhone]
        │  HTTPS (PWA hospedado no Vercel)
        ▼
[Frontend WDTECH Fiscal (Vercel)]
        │  HTTPS (Túnel privado + Cookie HttpOnly + X-WDTECH-Connector-Token)
        ▼
[Conector Local WDTECH (Windows do Cliente :3170)]
        │  PostgreSQL local (127.0.0.1:5432 — NUNCA exposto à internet)
        ▼
[Banco ANSG do Cliente]
```
- O arquivo `vercel.json` na raiz já configura o build Vite SPA, rewrites e headers de segurança.
- Para conectar o frontend no Vercel a um conector local específico, configure `VITE_CONNECTOR_URL` (ou defina a URL do conector + token nas configurações locais do navegador) e autorize a origem no conector via `POST /api/connector/settings`.
- A porta `5432` do PostgreSQL **nunca** é exposta à internet.
