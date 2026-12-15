'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Model a user allowed by RLS to access both teams. Only explicit query filters
// can select the active team's records in this local regression harness.
function harness() {
  let team = 'A', nextId = 0, pause = null;
  const calls = [], events = [], listeners = new Map();
  const rows = Object.fromEntries(['leads', 'clients'].map(table => [table, ['A', 'B'].map(t => ({
    id: `${table}-${t}`, team_id: t, teamId: t, name: `Company ${t}`,
    full_name: `Company ${t}`, fullName: `Company ${t}`, company: `Company ${t}`,
    email: `${t}@test.invalid`, phone: t === 'B' ? '47999991234' : '',
    cnpj: t === 'B' ? '12345678000190' : '', stage: 'new',
  }))]));
  const db = { from(table) {
    const call = { table, method: 'GET', filters: [], payload: null };
    calls.push(call);
    let single = false;
    const q = {
      select() { return q; }, order() { return q; },
      eq(key, value) { call.filters.push([key, value]); return q; },
      insert(payload) { call.method = 'POST'; call.payload = payload; return q; },
      update(payload) { call.method = 'PUT'; call.payload = payload; return q; },
      delete() { call.method = 'DELETE'; return q; },
      single() { single = true; return q; },
      then(resolve, reject) {
        const result = () => {
          let data = rows[table].filter(row => call.filters.every(([key, value]) => row[key] === value));
          if (call.method === 'POST') { data = [{ ...call.payload }]; rows[table].push(data[0]); }
          if (call.method === 'PUT') data.forEach(row => Object.assign(row, call.payload));
          if (call.method === 'DELETE') rows[table] = rows[table].filter(row => !data.includes(row));
          return { data: single ? data[0] || null : data.map(row => ({ ...row })), error: null };
        };
        const gate = pause; pause = null;
        return (gate ? gate.then(result) : Promise.resolve(result())).then(resolve, reject);
      },
    };
    return q;
  } };
  const document = {
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, []); listeners.get(name).push(fn); },
    dispatchEvent(event) { events.push(event); for (const fn of listeners.get(event.type) || []) fn(event); },
  };
  const window = { location: {}, IbexSupabase: {
    enabled: true, getClient: async () => db,
    resolveWorkspaceContext: async () => ({ user: { id: 'user' }, membership: { team_id: team } }),
  } };
  const context = vm.createContext({ window, document, console: { warn() {} }, Date, Math, JSON,
    crypto: { randomUUID: () => `new-${++nextId}` },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  const storage = new window.IbexStorage();
  storage._cache.currentUser = { id: 'user', teamId: 'A' };
  storage._cache.leads = rows.leads.map(row => ({ ...row }));
  storage._cache.clients = rows.clients.map(row => ({ ...row }));
  return { storage, rows, calls, events, document,
    switchTeam(value) { team = value; document.dispatchEvent({ type: 'ibex:active-team-changed', detail: { teamId: team, userId: 'user' } }); },
    defer() { let release; pause = new Promise(resolve => { release = resolve; }); return release; },
  };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

for (const entity of ['leads', 'clients']) {
  test(`${entity}: query scopes list, update and delete to team A`, async () => {
    const h = harness();
    const list = await h.storage._supabaseApi(`/${entity}`);
    assert.equal(list.length, 1); assert.equal(list[0].team_id, 'A');
    await h.storage._supabaseApi(`/${entity}/${entity}-A`, { method: 'PUT', body: JSON.stringify({ name: 'Changed', company: 'Changed' }) });
    await h.storage._supabaseApi(`/${entity}/${entity}-A`, { method: 'DELETE' });
    for (const call of h.calls) assert.ok(call.filters.some(([key, value]) => key === 'team_id' && value === 'A'));
    assert.equal(Object.hasOwn(h.calls[1].payload, 'team_id'), false);
    assert.equal(h.rows[entity].length, 1); assert.equal(h.rows[entity][0].team_id, 'B');
  });
  test(`${entity}: zero affected rows rejects update/delete instead of reporting success`, async () => {
    const h = harness();
    for (const method of ['PUT', 'DELETE']) {
      await assert.rejects(h.storage._supabaseApi(`/${entity}/${entity}-B`, { method, body: '{}' }));
    }
    assert.equal(h.rows[entity][1].team_id, 'B');
  });
  test(`${entity}: cannot reassign team through an ordinary edit`, async () => {
    const h = harness();
    for (const key of ['teamId', 'team_id']) {
      await assert.rejects(h.storage._supabaseApi(`/${entity}/${entity}-A`, { method: 'PUT', body: JSON.stringify({ [key]: 'B' }) }));
    }
    assert.equal(h.calls.length, 0);
  });
  test(`${entity}: an old response is discarded after A -> B -> A`, async () => {
    const h = harness(); h.storage._reloadActiveRecords = async () => {};
    const release = h.defer();
    const reading = h.storage._supabaseApi(`/${entity}`);
    await tick(); h.switchTeam('B'); h.switchTeam('A'); release();
    await assert.rejects(reading, /equipe|contexto/i);
  });
}

test('cache lookup, search and duplicates ignore the other team for both entities', () => {
  const { storage: s } = harness();
  assert.equal(s.getLeads({ includeArchived: true }).length, 1);
  assert.equal(s.getClients().length, 1); assert.equal(s.getClients({ teamId: 'B' }).length, 0);
  assert.equal(s.getLeadById('leads-B'), null); assert.equal(s.getClientById('clients-B'), null);
  assert.equal(s.searchLeads('Company B').length, 0);
  for (const candidate of [{ email: 'B@test.invalid' }, { phone: '(47) 99999-1234' }, { cnpj: '12.345.678/0001-90' }]) {
    assert.equal(s.findPotentialDuplicate(candidate), null);
    assert.equal(s.findPotentialClientDuplicate(candidate), null);
  }
});

test('public mutations reject a foreign cached record and never write it', async () => {
  const h = harness();
  for (const method of ['updateLead', 'deleteLead', 'updateClient', 'deleteClient']) {
    const entity = method.includes('Lead') ? 'leads' : 'clients';
    await assert.rejects(h.storage[method](`${entity}-B`, { name: 'Wrong', company: 'Wrong' }));
  }
  assert.equal(h.calls.length, 0);
});

test('normal create/edit/delete still persists a single scoped record per entity', async () => {
  const h = harness(), s = h.storage;
  const lead = await s.createLead({ fullName: 'New lead' });
  assert.equal(lead.team_id, 'A'); assert.equal(s.getLeadById(lead.id).id, lead.id);
  await s.updateLead(lead.id, { company: 'Edited lead' });
  assert.equal(s.getLeadById(lead.id).company, 'Edited lead');
  await s.deleteLead(lead.id); assert.equal(s.getLeadById(lead.id), null);
  const client = await s.createClient({ name: 'New client' });
  assert.equal(client.teamId, 'A');
  await s.updateClient(client.id, { name: 'Edited client' });
  assert.equal(s.getClientById(client.id).name, 'Edited client');
  await s.deleteClient(client.id); assert.equal(s.getClientById(client.id), null);
});

test('a completed write from the previous team cannot populate cache or emit success', async () => {
  const h = harness(); h.storage._reloadActiveRecords = async () => {};
  const release = h.defer(); const creating = h.storage.createLead({ fullName: 'Delayed' });
  await tick(); h.switchTeam('B'); release();
  await assert.rejects(creating, /equipe|contexto/i);
  assert.equal(h.storage.getLeads().length, 0);
  assert.equal(h.events.filter(event => event.type === 'ibex:lead:created').length, 0);
});

test('team switch clears immediately then reloads only active collections', async () => {
  const h = harness(); h.switchTeam('B');
  assert.equal(h.storage.getLeads().length, 0); assert.equal(h.storage.getClients().length, 0);
  await tick();
  assert.equal(h.storage.getLeadById('leads-B')?.team_id, 'B');
  assert.equal(h.storage.getClientById('clients-B')?.teamId, 'B');
  assert.equal(h.storage.getLeadById('leads-A'), null);
});

for (const [entity, singular] of [['leads', 'Lead'], ['clients', 'Client']]) {
  for (const action of ['create', 'update', 'delete']) {
    test(`${action}${singular}: stale completion never enters the new team's cache`, async () => {
      const h = harness(); h.storage._reloadActiveRecords = async () => {};
      const release = h.defer();
      const method = `${action}${singular}`;
      const pending = action === 'create'
        ? h.storage[method]({ name: 'New', fullName: 'New' })
        : h.storage[method](`${entity}-A`, { name: 'Edited', company: 'Edited' });
      await tick(); h.switchTeam('B'); release();
      await assert.rejects(pending, /equipe|contexto/i);
      assert.equal(h.storage._cache[entity].length, 0);
      assert.equal(h.events.some(event => event.type.startsWith(`ibex:${singular.toLowerCase()}:`)), false);
    });
  }
}

test('session invalidation clears records and invalidates captured UI operations', () => {
  const h = harness();
  const assertScope = h.storage.captureActiveRecordScope();
  h.document.dispatchEvent({ type: 'ibex:auth-user-changed', detail: { userId: null } });
  assert.throws(assertScope, /sessão|equipe/i);
  assert.equal(h.storage.getLeads().length, 0);
  assert.equal(h.storage.getClients().length, 0);
});

test('clients being unavailable does not suppress active-team leads during reload', async () => {
  const h = harness();
  const api = h.storage._api.bind(h.storage);
  h.storage._api = path => path === '/clients' ? Promise.reject(new Error('clients unavailable')) : api(path);
  h.switchTeam('B'); await tick();
  assert.equal(h.storage.getLeadById('leads-B')?.team_id, 'B');
  assert.equal(h.storage.getClients().length, 0);
  assert.equal(h.storage._clientsAvailable, false);
});
