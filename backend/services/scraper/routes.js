'use strict';
const { createJobManager } = require('./jobs');
const { createAuthenticator, httpError } = require('./auth');

function installScraperRoutes(app, options = {}) {
  const authenticate = options.authenticate || createAuthenticator();
  const worker = options.worker || { runMapsJob: args => require('../mapsScraper').runMapsJob(args) };
  const whatsapp = options.whatsapp || {
    getStatus: (...args) => require('./whatsapp').getStatus(...args),
    connect: (...args) => require('./whatsapp').connect(...args),
    disconnect: (...args) => require('./whatsapp').disconnect(...args)
  };
  const jobs = createJobManager({ worker, ...options.jobOptions });

  const guarded = (permission, handler) => async (req, res, next) => {
    try {
      req.scraper = await authenticate(req, { permission });
      if (!req.scraper?.userId || !req.scraper?.teamId) throw httpError(401, 'Sessão inválida.');
      await handler(req, res);
    } catch (error) { next(error); }
  };
  const find = (req, jobId) => jobs.find(jobId, req.scraper.userId, req.scraper.teamId);

  const search = guarded('crm.write', async (req, res) => {
    const { query, limit } = req.body || {};
    if (typeof query !== 'string' || query.trim().length < 3 || query.trim().length > 120 || ![10, 20, 50].includes(limit)) {
      throw httpError(400, 'Informe um termo válido e escolha 10, 20 ou 50 resultados.');
    }
    const job = jobs.create({ query: query.trim(), limit, userId: req.scraper.userId, teamId: req.scraper.teamId });
    res.status(202).json({ jobId: job.id, status: 'processing' });
  });
  app.post(['/api/scraper/search', '/api/scraper/jobs'], search);

  const status = guarded('crm.write', async (req, res) => {
    const job = find(req, req.params.jobId);
    if (!job) throw httpError(404, 'Busca não encontrada ou expirada.');
    res.json(jobs.view(job));
  });
  app.get(['/api/scraper/status/:jobId', '/api/scraper/jobs/:jobId'], status);

  app.post('/api/scraper/jobs/:jobId/cancel', guarded('crm.write', async (req, res) => {
    const job = find(req, req.params.jobId);
    if (!job) throw httpError(404, 'Busca não encontrada ou expirada.');
    if (!jobs.cancel(job) && job.status !== 'cancelled') throw httpError(409, 'Esta busca já foi finalizada.');
    res.json(jobs.view(job));
  }));

  const importBulk = guarded('crm.write', async (req, res) => {
    res.status(410).json({ error: 'A gravação no banco está desativada. Os resultados ficam no cache da sessão.' });
  });
  app.post(['/api/leads/import-bulk', '/api/scraper/jobs/:jobId/import', '/api/scraper/import-bulk'], importBulk);

  app.get('/api/scraper/whatsapp/status', guarded('team.settings.write', async (req, res) => {
    res.json(await whatsapp.getStatus(req.scraper.teamId));
  }));
  app.post('/api/scraper/whatsapp/connect', guarded('team.settings.write', async (req, res) => {
    res.json(await whatsapp.connect(req.scraper.teamId));
  }));
  app.post('/api/scraper/whatsapp/disconnect', guarded('team.settings.write', async (req, res) => {
    await whatsapp.disconnect(req.scraper.teamId);
    res.json(await whatsapp.getStatus(req.scraper.teamId));
  }));
  return { jobs };
}

module.exports = { installScraperRoutes };
