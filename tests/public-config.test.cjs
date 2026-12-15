'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createScraperApp } = require('../backend/scraper-app');

async function config(t, env) {
  const app = createScraperApp({ publicConfigEnv: env, whatsappRoutes: false });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await require('node:events').once(server, 'listening');
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/js/supabase-client.js');
  const body = await res.text();
  assert.equal(body.includes('private-test-value'), false);
  assert.match(res.headers.get('cache-control'), /no-store/);
  return { status: res.status, body };
}

test('o navegador recebe apenas URL e chave pública do ambiente', async t => {
  const key = 'sb_publishable_' + 'fixture';
  const { status, body } = await config(t, {
    SUPABASE_URL: 'https://test.invalid', SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SERVICE_ROLE_KEY: 'private-test-value', WHATSAPP_CONTROL_TOKEN: 'private-test-value'
  });
  assert.equal(status, 200);
  const window = {};
  const local = body.replace("import('https://esm.sh/@supabase/supabase-js@2')",
    'Promise.resolve({ createClient: () => ({auth:{onAuthStateChange(){}}}) })');
  vm.runInNewContext(local, { window, console, document: {}, URL });
  await window.IbexSupabase.getClient();
  assert.equal(window.IBEX_SUPABASE_CONFIG.anonKey, key);
  assert.equal(window.IBEX_SUPABASE_CONFIG.url, 'https://test.invalid');
  assert.equal(window.IBEX_SUPABASE_CONFIG.automationEngineEnabled, false);
});

test('a ausência da chave pública ou uso de segredo não publica credenciais', async t => {
  for (const key of ['', 'sb_secret_' + 'private-test-value']) {
    const { status } = await config(t, {
      SUPABASE_URL: 'https://test.invalid', SUPABASE_PUBLISHABLE_KEY: key
    });
    assert.equal(status, 503);
  }
});
