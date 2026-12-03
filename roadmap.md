# WDTECH Fiscal Manager — Roadmap de Implementação

- [x] Verificar projeto existente, testes atuais e ambiente Python
- [ ] Atualizar sistema visual WDTECH (azul-marinho, azul, roxo discreto, claro/escuro) em `src/styles.css` e `src/routes/__root.tsx`
- [ ] Criar cliente de agente local loopback (`src/services/local-agent-client.ts`) com estado explícito desconectado no preview online
- [ ] Implementar shell com menu lateral responsivo e os 19 módulos pt-BR preservando o painel e workspace existentes
- [ ] Implementar backend local Windows em Python (`backend/wdtech_fiscal/`): config/Credential Manager, SQLite auxiliar, ANSG Adapter, Motor MTNI Decimal, importador de fontes oficiais, backup/reversão, relatórios, API FastAPI segura e serviço Windows opcional
- [ ] Implementar integração Electron (`electron/`), scripts PowerShell (`scripts/windows/`) e documentação (`docs/API.md`, `docs/ANTIGRAVITY_INTEGRATION.md`, `docs/ARCHITECTURE.md`)
- [ ] Criar e executar testes automatizados (Python pytest + Node/TS existentes) e verificar build sem erros