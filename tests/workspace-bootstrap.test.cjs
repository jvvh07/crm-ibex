'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function localStore() {
  const values = new Map();
  return {
    get length() { return values.size; },
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] || null,
  };
}

function createStorageHarness({ resolveContext }) {
  const emitted = [];
  const window = {
    location: { pathname: '/index.html', href: '' },
    IbexSupabase: {
      enabled: true,
      getSession: async () => ({ user: { id: 'user-a' } }),
      resolveWorkspaceContext: resolveContext,
    },
    addEventListener() {},
  };
  const source = fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8');
  const context = {
    window,
    document: { dispatchEvent: event => emitted.push(event) },
    localStorage: localStore(),
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    console: { info() {}, warn() {}, error() {} },
    setInterval: () => 1,
    clearInterval() {},
    AbortSignal,
    fetch: async () => { throw new Error('fetch should not run in this test'); },
    URLSearchParams,
  };
  vm.runInNewContext(source, context);
  return { storage: new window.IbexStorage(), emitted };
}

function responseFor(pathname) {
  if (pathname === '/auth/me') return { user: { id: 'user-a', teamId: 'team-a' } };
  if (pathname === '/settings') return {};
  return [];
}

test('Supabase storage resolves the active workspace before issuing CRM queries', async () => {
  let resolved = false;
  let workspaceCalls = 0;
  let apiBeforeWorkspace = false;
  const { storage } = createStorageHarness({
    resolveContext: async () => {
      workspaceCalls += 1;
      resolved = true;
      return { user: { id: 'user-a' }, membership: { team_id: 'team-a' }, memberships: [{ team_id: 'team-a' }] };
    },
  });
  storage._api = async pathname => {
    if (!resolved) apiBeforeWorkspace = true;
    return responseFor(pathname);
  };

  await storage._initStorage();

  assert.equal(workspaceCalls, 1);
  assert.equal(apiBeforeWorkspace, false);
  assert.equal(storage.isOffline(), false);
});

test('Supabase storage does not query tenant data after workspace resolution fails', async () => {
  let apiCalls = 0;
  const { storage } = createStorageHarness({
    resolveContext: async () => { throw new Error('context unavailable'); },
  });
  storage._api = async pathname => {
    apiCalls += 1;
    return responseFor(pathname);
  };

  await storage._initStorage();

  assert.equal(apiCalls, 0);
  assert.equal(storage.isOffline(), true);
});

test('tenant-sensitive UI modules resolve a workspace instead of reading a raw team context', () => {
  const modules = [
    'roles.js', 'settings.js', 'inbox.js', 'utilitarios.js', 'whatsapp-admin.js',
    'whatsapp-inbox.js', 'realtime-features.js', 'leads.js', 'storage.js',
  ];

  for (const file of modules) {
    const source = fs.readFileSync(path.join(__dirname, '../js', file), 'utf8');
    // Roles is read-only during bootstrap: it must never create a workspace.
    assert.match(source, file === 'roles.js'
      ? /IbexSupabase\.resolveWorkspaceContext\(\{ ensureWorkspace: false \}\)/
      : /IbexSupabase\.resolveWorkspaceContext\(\{ ensureWorkspace: true \}\)/, file);
    assert.doesNotMatch(source, /IbexSupabase\.getCurrentContext\(/, file);
  }
});

test('an old bootstrap failure cannot erase records loaded after a team switch', async () => {
  const { storage } = createStorageHarness({ resolveContext: async () => ({ membership: { team_id: 'team-a' } }) });
  let rejectLeads;
  storage._api = async pathname => pathname === '/leads'
    ? new Promise((resolve, reject) => { rejectLeads = reject; })
    : responseFor(pathname);
  const loading = storage._initStorage();
  await new Promise(resolve => setImmediate(resolve));
  storage._invalidateActiveRecords('team-b');
  storage._ready = true;
  storage._cache.leads = [{ id: 'new-team-lead', team_id: 'team-b' }];
  storage._cache.currentUser = { id: 'user-a', teamId: 'team-b' };
  rejectLeads(new Error('old request failed'));
  await loading;
  assert.equal(storage.getLeads()[0].id, 'new-team-lead');
  assert.equal(storage.getCurrentUser().teamId, 'team-b');
  assert.equal(storage.isOffline(), false);
});
