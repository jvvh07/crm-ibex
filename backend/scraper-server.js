'use strict';
const { createScraperApp } = require('./scraper-app');

function startScraperServer() {
  const app = createScraperApp();
  const port = Number(process.env.SCRAPER_PORT || process.env.PORT || 3001);
  const server = app.listen(port, () => console.info(`[prospector] API e frontend disponíveis na porta ${port}`));
  const stop = () => {
    app.locals.scraper?.jobs?.close?.();
    void Promise.resolve(app.locals.whatsapp?.close?.()).catch(error => console.error('[whatsapp] shutdown:', error));
    server.close();
    try { Promise.resolve(require('./services/scraper/whatsapp').closeAll()).catch(error => console.error('[prospector] WhatsApp shutdown:', error)); }
    catch (error) { console.error('[prospector] WhatsApp shutdown:', error); }
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  return server;
}

if (require.main === module) startScraperServer();
module.exports = { startScraperServer };
