# WDTECH — Piloto híbrido multiempresa

Branch experimental; não mesclar nem publicar em produção antes da validação. Não há alteração no ANSG.

## Serviço de registro central
- Node.js 22+, processo único em 127.0.0.1:3180, atrás de um proxy HTTPS confiável.
- Defina WDTECH_REGISTRY_CONFIG com o caminho de um JSON protegido fora do repositório, contendo portalOrigin (origem HTTPS exata) e records (lista de instalações).
- Cada registro contém installationId (da instalação local), companyCode (8 a 32 caracteres alfanuméricos maiúsculos, aleatório e exclusivo), tokenHash (SHA-256 hexadecimal de um segredo aleatório independente de 32 bytes codificado em hexadecimal), authorizedHostname (domínio previamente verificado) e revoked (booleano).
- Gere os segredos localmente com um gerador criptográfico, nunca no GitHub. Distribua o token bruto exclusivamente ao conector correspondente. Não use a senha ANSG.
- Execute node server/connector-registry.mjs. Configure HTTPS, controle de taxa por IP e proteção do host antes de permitir tráfego externo.
- WDTECH_REGISTRY_LAB=1 habilita endereços temporários trycloudflare.com somente para testes controlados; não habilite em produção.
- Leases permanecem em memória por até 120 segundos, renovadas a cada 30 segundos. Reiniciar o registro invalida os leases até os próximos heartbeats. O cadastro é provisionado por administrador via arquivo protegido; alterações e revogações exigem reiniciar o serviço. Ainda não há painel administrativo ou armazenamento distribuído.

## Instalação local
- WDTECH_REGISTRY_URL: origem HTTPS do registro central.
- WDTECH_REGISTRY_TOKEN: segredo individual de 64 caracteres hexadecimais correspondente ao hash cadastrado.
- Sem as variáveis, o comportamento atual é preservado. O heartbeat não bloqueia o acesso LAN se a nuvem estiver indisponível.
- O túnel existente precisa estar ativo e autorizado; a instalação atual gerencia o túnel temporário. Túnel nomeado e reconexão automática após falha do processo ainda exigem implementação/validação.

## Portal
- VITE_WDTECH_REGISTRY_URL: origem HTTPS do registro, variável pública de compilação, sem segredos.
- Com a variável configurada, a tela hospedada solicita o código da empresa e direciona ao servidor identificado para autenticação local.
- Sem a variável, permanece o fluxo de teste manual existente.
- Código da empresa identifica o destino; não concede acesso a dados ou substitui login. Nenhum dado fiscal passa pelo registro.

## Validação
Execute node --test server/connector-lease.test.mjs server/connector-registry.test.mjs, npm ci, npm test, npm run typecheck e npm run build. Teste depois duas instalações com dados simulados, acesso local sem internet, alteração de túnel, revogação, login e consulta somente leitura no 5G. Não executar gravações fiscais.

## Bloqueios
Não há serviço central hospedado ou certificado configurado nesta etapa. Para produção, definir infraestrutura comercial adequada, domínio de confiança, túnel nomeado, proteção contra abuso, armazenamento durável de cadastro, gestão segura de segredos, monitoramento e testes de ponta a ponta. Não usar Vercel Hobby ou Quick Tunnel como infraestrutura comercial definitiva.
