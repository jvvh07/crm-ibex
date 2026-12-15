'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

async function attempt(error) {
  const handlers = {};
  const elements = {};
  for (const id of ['login-form', 'login-email', 'login-password', 'login-error', 'login-submit', 'login-fill-demo', 'login-demo-credentials', 'login-reset-password', 'login-sign-up']) {
    elements[id] = { value: '', textContent: '', disabled: false, hidden: false,
      classList: { add() {}, remove() {} }, addEventListener(type, fn) { handlers[`${id}:${type}`] = fn; }, focus() {} };
  }
  elements['login-email'].value = 'test@example.com';
  elements['login-password'].value = 'password';
  const client = { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {}, signInWithPassword: async () => ({ error }) } };
  const window = { location: { search: '', hash: '', href: '' }, IbexSupabase: { enabled: true, getClient: async () => client } };
  const source = fs.readFileSync(path.join(__dirname, '../js/login.js'), 'utf8');
  vm.runInNewContext(source, { window, location: window.location, document: { getElementById: id => elements[id] }, URLSearchParams, localStorage: { getItem: () => null } });
  await handlers['login-form:submit']({ preventDefault() {} });
  return elements['login-error'].textContent;
}

test('invalid credentials give the same generic error without leaking account existence', async () => {
  assert.match(await attempt({ status: 400, code: 'invalid_credentials' }), /e-mail ou senha incorretos/i);
});

test('a Supabase outage is not presented as an incorrect password', async () => {
  const message = await attempt({ status: 502, message: 'Bad Gateway' });
  assert.match(message, /indisponível|conexão|conectar/i);
  assert.doesNotMatch(message, /senha incorreta/i);
});

test('rate limiting gives a retry message instead of accusing the password', async () => {
  const message = await attempt({ status: 429, code: 'over_request_rate_limit' });
  assert.match(message, /tentativas|aguarde/i);
  assert.doesNotMatch(message, /senha incorreta/i);
});

test('um login pendente ignora um segundo submit antes da autenticação responder', async () => {
  const handlers = {};
  const elements = {};
  for (const id of ['login-form', 'login-email', 'login-password', 'login-error', 'login-submit', 'login-fill-demo', 'login-demo-credentials', 'login-reset-password', 'login-sign-up']) {
    elements[id] = { value: '', textContent: '', disabled: false, hidden: false,
      classList: { add() {}, remove() {} }, addEventListener(type, fn) { handlers[`${id}:${type}`] = fn; }, focus() {} };
  }
  elements['login-email'].value = 'test@example.com';
  elements['login-password'].value = 'password';
  let calls = 0; const resolvers = [];
  const client = { auth: {
    getSession: async () => ({ data: { session: null } }), onAuthStateChange() {},
    signInWithPassword: async () => { calls++; return new Promise(resolve => resolvers.push(resolve)); }
  } };
  const window = { location: { search: '', hash: '', href: '' }, IbexSupabase: { enabled: true, getClient: async () => client, ensureWorkspace: async () => {} } };
  const source = fs.readFileSync(path.join(__dirname, '../js/login.js'), 'utf8');
  vm.runInNewContext(source, { window, location: window.location, document: { getElementById: id => elements[id] }, URLSearchParams, localStorage: { getItem: () => null } });
  const submit = handlers['login-form:submit'];
  const pending = [submit({ preventDefault() {} }), submit({ preventDefault() {} })];
  for (let attempt = 0; attempt < 4 && calls === 0; attempt++) await new Promise(resolve => setImmediate(resolve));
  try {
    assert.equal(calls, 1, 'um segundo submit não pode disparar outra tentativa de autenticação');
  } finally {
    resolvers.forEach(resolve => resolve({ error: { status: 400, code: 'invalid_credentials' } }));
    await Promise.all(pending);
  }
});
