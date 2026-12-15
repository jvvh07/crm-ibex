'use strict';
const { isIP } = require('node:net');
const { createClient } = require('@supabase/supabase-js');
const { createAuthenticator, httpError } = require('./scraper/auth');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FIELDS = ['id', 'team_id', 'user_id', 'ip_address', 'user_agent', 'path', 'login_at', 'created_at'];
const PATHS = new Set(['/', '/utilitarios', ...[
  'index', 'leads', 'clients', 'calendar', 'integrations', 'inbox', 'roles', 'proposals',
  'products', 'pipeline', 'pipeline-builder', 'automations', 'analytics', 'settings',
  'team', 'tasks', 'utilitarios', 'cnpj', 'login', '404'
].map(name => `/${name}.html`)]);
const WINDOW_MS = 5 * 60 * 1000;
const MAX_RECENT = 10000;
const MAX_PENDING = 1000;
const UNAVAILABLE = 'Histórico de acessos indisponível. Verifique a configuração do backend e a migration de acessos e tente novamente.';

function sanitizedPath(value) {
  const pathname = typeof value === 'string' ? value.split(/[?#]/, 1)[0] : '/';
  return pathname.length <= 120 && PATHS.has(pathname) ? pathname : '/';
}

function verifiedDate(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function installAccessAuditRoutes(app, options = {}) {
  const env = options.env || process.env;
  const makeClient = options.createClient || createClient;
  const authenticate = options.authenticate || createAuthenticator({ env, createClient: makeClient });
  const now = options.now || Date.now;
  const recent = new Map();
  const pending = new Map();
  let service;

  function serviceClient() {
    if (!service) {
      const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY;
      if (!env.SUPABASE_URL || !key) throw httpError(503, UNAVAILABLE);
      service = makeClient(env.SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
    }
    return service;
  }

  const guarded = handler => async (req, res) => {
    try {
      const context = await authenticate(req, { permission: 'crm.read' });
      if (!UUID.test(context?.userId || '') || !UUID.test(context?.teamId || '') || !context.db) throw httpError(401, 'Sessão inválida.');
      await handler(req, res, context);
    } catch (error) {
      // Never pass provider errors to the global logger or serialize their details.
      const messages = { 400: 'Parâmetros de acesso inválidos.', 401: 'Sessão necessária ou inválida.', 403: 'Acesso não autorizado para esta equipe.' };
      const status = Object.hasOwn(messages, error?.status) ? error.status : 503;
      res.status(status).json({ error: messages[status] || UNAVAILABLE });
    }
  };

  app.post('/api/access-audit', guarded(async (req, res, context) => {
    const { userId, teamId, db } = context;
    // crm.read also permits platform admins: a service write still requires active membership.
    const membership = await db.rpc('is_team_member', { p_team_id: teamId });
    if (membership.error) throw httpError(503, UNAVAILABLE);
    if (membership.data !== true) throw httpError(403, 'Equipe sem associação ativa.');
    const key = `${teamId}:${userId}`;
    const timestamp = now();
    for (const [storedKey, recordedAt] of recent) {
      if (timestamp - recordedAt >= WINDOW_MS) recent.delete(storedKey);
    }
    if (recent.has(key) && timestamp - recent.get(key) < WINDOW_MS) return res.status(204).end();
    if (pending.has(key)) {
      await pending.get(key);
      return res.status(204).end();
    }
    if (pending.size >= MAX_PENDING) throw httpError(503, UNAVAILABLE);
    const socketIp = req.socket?.remoteAddress;
    const row = {
      team_id: teamId,
      user_id: userId,
      ip_address: typeof socketIp === 'string' && isIP(socketIp) ? socketIp : null,
      user_agent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 256) : '',
      path: sanitizedPath(req.body?.path),
      login_at: verifiedDate(context.lastSignInAt)
    };
    const write = (async () => {
      const { error } = await serviceClient().from('user_access_logs').insert(row);
      if (error) throw httpError(503, UNAVAILABLE);
      if (recent.size >= MAX_RECENT) recent.delete(recent.keys().next().value);
      recent.set(key, now());
    })();
    pending.set(key, write);
    try { await write; } finally { pending.delete(key); }
    return res.status(204).end();
  }));

  app.get('/api/access-audit', guarded(async (req, res, { userId, teamId, db }) => {
    const rawOffset = req.query.offset;
    const filterUser = req.query.userId;
    if (rawOffset !== undefined && (typeof rawOffset !== 'string' || !/^(0|[1-9]\d{0,4})$/.test(rawOffset) || Number(rawOffset) > 10000)) throw httpError(400, 'Página inválida.');
    if (filterUser !== undefined && (typeof filterUser !== 'string' || !UUID.test(filterUser))) throw httpError(400, 'Usuário inválido.');
    const platform = await db.rpc('is_platform_admin');
    if (platform.error) throw httpError(503, UNAVAILABLE);
    if (platform.data !== true) {
      const member = await db.from('team_members').select('role,status')
        .eq('team_id', teamId).eq('user_id', userId).eq('status', 'active').eq('role', 'admin').maybeSingle();
      if (member.error) throw httpError(503, UNAVAILABLE);
      if (member.data?.role !== 'admin' || member.data?.status !== 'active') throw httpError(403, 'Administração da equipe necessária.');
    }
    const offset = Number(rawOffset || 0);
    let query = db.from('user_access_logs').select(FIELDS.join(',')).eq('team_id', teamId);
    if (filterUser) query = query.eq('user_id', filterUser);
    const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 50);
    if (error || !Array.isArray(data)) throw httpError(503, UNAVAILABLE);
    res.json({ data: data.slice(0, 50).map(row => Object.fromEntries(FIELDS.map(field => [field, row[field]]))), hasMore: data.length > 50 });
  }));

  return { installed: true };
}

module.exports = { installAccessAuditRoutes };
