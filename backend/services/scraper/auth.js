'use strict';
const { createClient } = require('@supabase/supabase-js');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function httpError(status, message) { return Object.assign(new Error(message), { status }); }

function retryableAuthError(error) {
  return Boolean(error && (!error.status || error.status >= 500 || error.status === 429));
}

function createAuthenticator({ env = process.env, createClient: makeClient = createClient, wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)), logger = console } = {}) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
  const client = url && key ? makeClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  return async function authenticate(req, { permission = 'crm.write' } = {}) {
    if (!client) throw httpError(503, 'Supabase não configurado no backend.');
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '')?.[1];
    if (!token) throw httpError(401, 'Sessão necessária.');
    const teamId = req.headers['x-ibex-team-id'];
    if (typeof teamId !== 'string' || !UUID.test(teamId)) throw httpError(400, 'Equipe inválida.');
    let validation = await client.auth.getUser(token);
    if (retryableAuthError(validation.error)) {
      logger.warn?.('[auth] retrying temporary Supabase session validation failure', { status: validation.error.status || null });
      await wait(250);
      validation = await client.auth.getUser(token);
    }
    const { data: { user } = {}, error: authError } = validation;
    if (retryableAuthError(authError)) {
      throw Object.assign(httpError(503, 'Não foi possível validar sua sessão no serviço de autenticação. Verifique a conexão do servidor e tente novamente.'), { expose: true });
    }
    if (authError || !user) throw httpError(401, 'Sessão inválida.');
    const db = makeClient(url, key, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: allowed, error } = await db.rpc('has_team_permission', { p_team_id: teamId, p_permission: permission });
    if (error || !allowed) throw httpError(403, `Equipe sem permissão ${permission}.`);
    return { userId: user.id, teamId, db, lastSignInAt: user.last_sign_in_at || null };
  };
}
module.exports = { createAuthenticator, httpError };
