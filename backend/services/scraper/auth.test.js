'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthenticator } = require('./auth');

test('recupera uma validação remota temporariamente indisponível sem pular a permissão', async () => {
  let validations = 0;
  let permissionChecks = 0;
  let clientCreations = 0;
  const createClient = () => {
    clientCreations++;
    if (clientCreations === 1) return {
      auth: { getUser: async () => {
        validations++;
        return validations === 1
          ? { data: { user: null }, error: { status: 503, message: 'temporary' } }
          : { data: { user: { id: '11111111-1111-4111-8111-111111111111' } }, error: null };
      } }
    };
    return { rpc: async () => { permissionChecks++; return { data: true, error: null }; } };
  };
  const authenticate = createAuthenticator({
    env: { SUPABASE_URL: 'https://auth.example.test', SUPABASE_PUBLISHABLE_KEY: 'test-publishable' },
    createClient,
    wait: async () => {}
  });

  const result = await authenticate({ headers: { authorization: 'Bearer example', 'x-ibex-team-id': '00000000-0000-4000-8000-000000000000' } }, { permission: 'whatsapp.manage' });
  assert.equal(result.userId, '11111111-1111-4111-8111-111111111111');
  assert.equal(validations, 2);
  assert.equal(permissionChecks, 1);
});

test('falha no serviço de autenticação não é apresentada como sessão expirada', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_PUBLISHABLE_KEY, fetch: global.fetch };
  process.env.SUPABASE_URL = 'https://auth.example.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'test-publishable';
  global.fetch = async () => new Response(JSON.stringify({ message: 'Service unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  try {
    const authenticate = createAuthenticator();
    await assert.rejects(authenticate({ headers: { authorization: 'Bearer example', 'x-ibex-team-id': '00000000-0000-4000-8000-000000000000' } }), { status: 503 });
  } finally {
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = previous.key;
    global.fetch = previous.fetch;
  }
});
