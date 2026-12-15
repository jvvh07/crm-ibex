'use strict';
const express = require('express');
const cors = require('cors');
const path = require('node:path');
const fs = require('node:fs');
const { installScraperRoutes } = require('./services/scraper/routes');
const { installWhatsappRoutes } = require('./services/whatsapp/routes');
const { createControlClient } = require('./services/whatsapp/control');
const { installAccessAuditRoutes } = require('./services/access-audit');

// Lista explícita de campos públicos. Nunca serializar o ambiente inteiro.
function publicSupabaseConfig(env) {
  const anonKey = (env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || '').trim();
  try {
    const url = new URL(env.SUPABASE_URL);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return null;
    if (!/^sb_publishable_[\w-]+$/.test(anonKey)) {
      // Compatibilidade apenas com as chaves JWT anon legadas.
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(anonKey)) return null;
      const payload = JSON.parse(Buffer.from(anonKey.split('.')[1], 'base64url').toString('utf8'));
      if (payload.role !== 'anon') return null;
    }
    return { url: url.origin, anonKey, automationEngineEnabled: false };
  } catch { return null; }
}

function createScraperApp(options = {}) {
  const app = express();
  const origins = (process.env.FRONTEND_ORIGIN || 'http://localhost:8080').split(',').map(value => value.trim()).filter(Boolean);
  app.disable('x-powered-by');
  app.use(cors({ origin(origin, done) { done(null, !origin || origins.includes(origin)); } }));
  app.use(express.json({ limit: '32kb' }));
  app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });
  app.locals.scraper = installScraperRoutes(app, options);
  const whatsappOptions = { ...(options.whatsappOptions || {}) };
  if (!whatsappOptions.statusClient && process.env.WHATSAPP_CONTROL_URL && process.env.WHATSAPP_CONTROL_TOKEN) whatsappOptions.statusClient = createControlClient({ baseUrl: process.env.WHATSAPP_CONTROL_URL, token: process.env.WHATSAPP_CONTROL_TOKEN });
  app.locals.whatsapp = options.whatsappRoutes === false ? null : installWhatsappRoutes(app, whatsappOptions);
  app.locals.accessAudit = installAccessAuditRoutes(app, options.accessAuditOptions || {});

  if (options.serveStatic !== false) {
    const root = path.resolve(__dirname, '..');
    // Mantém o mesmo endereço e a ordem de scripts de todas as páginas do CRM.
    app.get('/js/supabase-client.js', (req, res, next) => {
      const config = publicSupabaseConfig(options.publicConfigEnv || process.env);
      res.type('application/javascript');
      if (!config) return res.status(503).send('throw new Error("Configure a URL e a chave pública do Supabase no servidor.");');
      fs.readFile(path.join(root, 'js', 'supabase-client.js'), 'utf8', (error, script) => {
        if (error) return next(error);
        res.send(`'use strict';\nwindow.IBEX_SUPABASE_CONFIG = window.IBEX_SUPABASE_CONFIG || ${JSON.stringify(config)};\n${script}`);
      });
    });
    app.use((req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method)) return next();
      let pathname;
      try { pathname = decodeURIComponent(req.path); } catch { return next(); }
      if (pathname === '/') pathname = '/index.html';
      if (pathname === '/utilitarios') pathname = '/utilitarios.html';
      const rootHtml = /^\/[a-z0-9-]+\.html$/i.test(pathname);
      const asset = /^\/(?:css|js|assets)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:css|js|png|jpe?g|webp|gif|svg|ico|woff2?|ttf)$/i.test(pathname);
      const isApiRequest = pathname === '/api' || pathname.startsWith('/api/');
      const wantsDocument = req.accepts(['html', 'json']) === 'html';
      if (!rootHtml && !asset) {
        if (wantsDocument && !isApiRequest) return res.status(404).sendFile(path.join(root, '404.html'));
        return next();
      }
      const target = path.resolve(root, `.${pathname}`);
      if (!target.startsWith(root + path.sep)) return next();
      res.sendFile(target, error => { if (error && !res.headersSent) next(error.status === 404 ? undefined : error); });
    });
  }
  app.use((req, res, next) => options.notFound === false ? next() : res.status(404).json({ error: 'Rota não encontrada.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    if (!error?.status || error.status >= 500) console.error('[scraper-api]', error);
    res.status(error?.status >= 400 && error.status < 600 ? error.status : 500).json({ error: (error?.expose || (error?.status >= 400 && error.status < 500)) ? error.message : 'Não foi possível concluir a operação.' });
  });
  return app;
}
module.exports = { createScraperApp };
