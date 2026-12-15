# WhatsApp worker

O processo da API apenas autentica e enfileira comandos/mensagens. O processo `whatsapp-worker.js` mantém as sessões do WhatsApp, recebe mensagens e consome o outbox persistente.

## Execução local

1. Aplique `supabase/018_whatsapp_inbox.sql` e `supabase/019_whatsapp_runtime.sql`.
2. Configure as variáveis `SUPABASE_*` e `WHATSAPP_*` no `.env`.
3. Execute a API com `npm run start:scraper`.
4. Em outro terminal, execute `npm run start:whatsapp`.

O canal de controle deve permanecer em `127.0.0.1`. Ele expõe somente o estado temporário da sessão e o QR, protegido por um token compartilhado com a API. As credenciais persistem em `.whatsapp-sessions`, que está ignorado pelo Git.

Em produção, `pm2 start ecosystem.config.cjs` inicia API e worker separadamente. A chave `SUPABASE_SERVICE_ROLE_KEY` pertence apenas ao servidor e nunca deve chegar ao navegador.
