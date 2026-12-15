# Prospector Google Maps

O prospector usa a autenticação Supabase e verifica permissões por equipe. Os resultados são mantidos em memória no servidor e no `sessionStorage` do navegador, separados por usuário e equipe; o extrator não grava contatos no banco. O cache do navegador sobrevive à atualização da página, mas pode ser perdido ao fechar a aba ou limpar os dados de navegação. O servidor Node entrega o frontend em `/`, `/utilitarios` e `/utilitarios.html`, além da API. Os arquivos servidos são apenas páginas HTML da raiz e recursos nas pastas `css`, `js` e `assets`. Não publique o diretório do projeto inteiro por outro servidor.

## Preparação

1. Configure o Supabase existente com autenticação e permissões de equipe. Nenhuma migration de importação de leads é necessária para armazenar resultados no cache.
2. Configure `.env` na raiz com `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `FRONTEND_ORIGIN`, `SCRAPER_ONLY=true` e `SCRAPER_PORT=3001`. A chave `service_role` não é usada pelo prospector.
3. Em `backend`, instale as dependências Node e o Chromium Playwright conforme o ambiente de produção. Defina `PLAYWRIGHT_BROWSERS_PATH` igualmente na instalação e na execução.
4. Inicie em `backend` com `node --env-file=../.env server.js`, ou use `pm2 start ecosystem.config.cjs`. O entrypoint `node --env-file=../.env scraper-server.js` também é compatível. No primeiro acesso, abra `http://localhost:3001/utilitarios`.

Não ative `ALLOW_INSECURE_LEGACY_BACKEND` para hospedar o prospector. Com `SCRAPER_ONLY=true`, `server.js` não inicia o backend SQLite. Sem essa opção, o bloqueio legado em produção permanece ativo.

## API

- `POST /api/scraper/search` com `{ "query": "cafés em São Paulo", "limit": 10 }` retorna HTTP 202 e `jobId`.
- `GET /api/scraper/status/:jobId` retorna status, progresso e `data`, inclusive resultados parciais com ids estáveis.
- As rotas antigas de importação respondem `410`: os contatos não são gravados no banco. Use as ações de copiar ou baixar planilha na interface.
- `GET /api/scraper/whatsapp/status`, `POST /api/scraper/whatsapp/connect` e `POST /api/scraper/whatsapp/disconnect` controlam uma sessão por equipe.

Cada chamada exige `Authorization: Bearer <token Supabase>` e `X-Ibex-Team-Id: <uuid>`. A busca e importação exigem `crm.write`; o controle da sessão WhatsApp exige `team.settings.write`. Os aliases `/api/scraper/jobs`, `/api/scraper/jobs/:jobId` e `/api/scraper/jobs/:jobId/import` continuam disponíveis.

A fila processa uma busca por vez e guarda até cinco em espera. Um job expira uma hora após terminar; o limite de execução padrão é cinco minutos. Reiniciar o processo perde jobs em memória. A presença do WhatsApp depende de uma sessão conectada pelo QR; sem ela, números permanecem desconhecidos. A busca não envia mensagens.
