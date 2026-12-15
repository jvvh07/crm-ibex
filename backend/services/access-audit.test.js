'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createScraperApp } = require('../scraper-app');

const TEAM = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const LOGIN = '2026-12-08T14:00:00.000Z';

async function fixture(t, overrides = {}) {
  const state = { member: true, role: 'admin', platform: false, allowed: true, rows: [], writes: [], queries: [], time: 0, ...overrides };
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'public-test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', ...state.env };
  const db = {
    async rpc(name, args) {
      if (name === 'has_team_permission') {
        assert.equal(args.p_permission, 'crm.read');
        return { data: state.allowed && args.p_team_id === TEAM, error: null };
      }
      if (name === 'is_team_member') {
        state.membershipChecks = (state.membershipChecks || 0) + 1;
        state.onMembershipCheck?.(state.membershipChecks);
        return { data: state.member && args.p_team_id === TEAM, error: state.membershipError || null };
      }
      if (name === 'is_platform_admin') return { data: state.platform, error: null };
      throw new Error('Unexpected RPC');
    },
    from(table) {
      const query = { table, filters: [], orders: [] }; state.queries.push(query);
      const chain = {
        select(fields) { query.fields = fields; return chain; },
        eq(field, value) { query.filters.push([field, value]); return chain; },
        order(field, options) { query.orders.push([field, options]); return chain; },
        async maybeSingle() {
          assert.equal(table, 'team_members');
          const row = { user_id: USER, team_id: TEAM, role: state.role, status: state.member ? 'active' : 'suspended' };
          return { data: query.filters.every(([k, v]) => row[k] === v) ? row : null, error: null };
        },
        async range(start, end) {
          assert.equal(table, 'user_access_logs'); query.range = [start, end];
          return { data: state.rows.filter(row => query.filters.every(([k, v]) => row[k] === v)).slice(start, end + 1), error: state.readError || null };
        }
      };
      return chain;
    }
  };
  const createClient = (url, key, options) => {
    if (key === 'service-test') {
      state.serviceCreated = (state.serviceCreated || 0) + 1;
      assert.equal(options?.global?.headers?.Authorization, undefined);
      return { from(table) {
        assert.equal(table, 'user_access_logs');
        return { async insert(row) {
          state.writes.push(row);
          if (state.insertWait) await state.insertWait;
          if (state.insertThrows) throw new Error('internal-secret-detail');
          return { error: state.writeError || null };
        } };
      } };
    }
    if (options?.global?.headers?.Authorization) return db;
    return { auth: { async getUser(token) {
      return token === 'valid'
        ? { data: { user: { id: USER, last_sign_in_at: state.login === undefined ? LOGIN : state.login } }, error: null }
        : { data: { user: null }, error: { status: 401 } };
    } } };
  };
  const app = createScraperApp({ serveStatic: false, whatsappRoutes: false,
    authenticate: async () => { throw new Error('Scraper authentication must not be inherited'); },
    accessAuditOptions: { env, createClient, now: () => state.time }
  });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { state, async request({ method = 'POST', query = '', body = {}, token = 'valid', team = TEAM, headers = {} } = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/access-audit${query}`, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'X-Ibex-Team-Id': team, 'Content-Type': 'application/json', ...headers },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {})
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  } };
}

test('requires verified session and crm.read in the selected team', async t => {
  const f = await fixture(t);
  for (const method of ['POST', 'GET']) {
    assert.equal((await f.request({ method, token: null })).status, 401);
    assert.equal((await f.request({ method, token: 'invalid' })).status, 401);
    assert.equal((await f.request({ method, team: OTHER })).status, 403);
  }
  assert.equal(f.state.writes.length, 0);
});

test('persists only verified identity, login and socket IP with sanitized metadata', async t => {
  const f = await fixture(t);
  assert.equal(f.state.serviceCreated, undefined);
  const response = await f.request({ headers: { 'X-Forwarded-For': '203.0.113.2', 'X-Real-IP': '203.0.113.3', 'User-Agent': '  ' + 'A'.repeat(300) + '  ' }, body: {
    user_id: OTHER, team_id: OTHER, ip_address: '203.0.113.4', login_at: '2000-01-01', created_at: '2000-01-01', path: '/team.html?token=private#details', password: 'discard'
  } });
  assert.equal(response.status, 204);
  assert.deepEqual(f.state.writes, [{ user_id: USER, team_id: TEAM, ip_address: '127.0.0.1', login_at: LOGIN, path: '/team.html', user_agent: 'A'.repeat(256) }]);
});

test('rechecks active membership before privileged writes, including platform admins', async t => {
  const f = await fixture(t, { member: false, platform: true });
  assert.equal((await f.request()).status, 403);
  assert.equal(f.state.writes.length, 0);
});

test('members and managers cannot read audit even with crm.read', async t => {
  for (const role of ['member', 'manager']) {
    const f = await fixture(t, { role });
    assert.equal((await f.request({ method: 'GET' })).status, 403);
    assert.equal(f.state.queries.filter(q => q.table === 'user_access_logs').length, 0);
  }
});

test('suspended administrator cannot read audit', async t => {
  const f = await fixture(t, { member: false });
  assert.equal((await f.request({ method: 'GET' })).status, 403);
});

test('platform admin can read selected team history', async t => {
  const f = await fixture(t, { member: false, platform: true, role: 'member' });
  assert.deepEqual(await f.request({ method: 'GET' }), { status: 200, body: { data: [], hasMore: false } });
});

test('failed writes return actionable 503 without leaking details or suppressing retry', async t => {
  const f = await fixture(t, { writeError: { message: 'internal-secret-detail' } });
  const response = await f.request();
  assert.equal(response.status, 503);
  assert.doesNotMatch(JSON.stringify(response), /internal-secret-detail/);
  assert.match(response.body.error, /configura|disponível|migra/i);
  f.state.writeError = null;
  assert.equal((await f.request()).status, 204);
  assert.equal(f.state.writes.length, 2);
});

test('missing service configuration fails explicitly without a privileged client', async t => {
  const f = await fixture(t, { env: { SUPABASE_SERVICE_ROLE_KEY: '' } });
  assert.equal((await f.request()).status, 503);
  assert.equal(f.state.serviceCreated, undefined);
});

test('concurrent requests share persistence and failures never become success', async t => {
  let finish;
  let allChecked;
  const checked = new Promise(resolve => { allChecked = resolve; });
  const f = await fixture(t, { insertWait: new Promise(resolve => { finish = resolve; }), writeError: { message: 'failed' }, onMembershipCheck: count => { if (count === 3) allChecked(); } });
  const requests = [f.request(), f.request(), f.request()];
  await checked;
  await new Promise(resolve => setImmediate(resolve));
  finish();
  assert.deepEqual((await Promise.all(requests)).map(r => r.status), [503, 503, 503]);
  assert.equal(f.state.writes.length, 1);
  f.state.writeError = null;
  assert.equal((await f.request()).status, 204);
  assert.equal((await f.request()).status, 204);
  assert.equal(f.state.writes.length, 2);
  f.state.time = 300001;
  assert.equal((await f.request()).status, 204);
  assert.equal(f.state.writes.length, 3);
});

test('unsafe paths become root and missing verified login remains null', async t => {
  const f = await fixture(t, { login: null });
  for (const path of ['https://evil.test/private', '/../secret.html', '/unknown', '/private/account.html', '/team.html/secret']) {
    f.state.time += 300001;
    assert.equal((await f.request({ body: { path } })).status, 204);
    assert.equal(f.state.writes.at(-1).path, '/');
    assert.equal(f.state.writes.at(-1).login_at, null);
  }
});

test('pagination queries only selected team and optional user with stable ordering', async t => {
  const rows = Array.from({ length: 105 }, (_, i) => ({ id: i + 1, team_id: TEAM, user_id: USER, ip_address: '127.0.0.1', user_agent: 'test', path: '/', login_at: LOGIN, created_at: LOGIN, private_field: 'never returned' }));
  const f = await fixture(t, { rows: [{ ...rows[0], team_id: OTHER }, ...rows] });
  const response = await f.request({ method: 'GET', query: `?offset=50&userId=${USER}` });
  assert.equal(response.status, 200);
  assert.equal(response.body.hasMore, true);
  assert.equal(response.body.data.length, 50);
  assert.equal(response.body.data[0].id, 51);
  assert.ok(response.body.data.every(row => row.team_id === TEAM && row.user_id === USER && !('private_field' in row)));
  const query = f.state.queries.find(q => q.table === 'user_access_logs');
  assert.deepEqual(query.filters, [['team_id', TEAM], ['user_id', USER]]);
  assert.deepEqual(query.range, [50, 100]);
  assert.deepEqual(query.orders, [['created_at', { ascending: false }], ['id', { ascending: false }]]);
});

test('malformed pagination and user filters are rejected before history query', async t => {
  const f = await fixture(t);
  for (const query of ['?offset=-1', '?offset=1.5', '?offset=10001', '?offset=1e2', '?offset=', '?offset=1&offset=2', '?userId=invalid', '?userId=']) {
    assert.equal((await f.request({ method: 'GET', query })).status, 400, query);
  }
  assert.equal(f.state.queries.filter(q => q.table === 'user_access_logs').length, 0);
});

test('read failure returns generic 503 rather than empty history', async t => {
  const f = await fixture(t, { readError: { message: 'internal-secret-detail' } });
  const response = await f.request({ method: 'GET' });
  assert.equal(response.status, 503);
  assert.doesNotMatch(JSON.stringify(response), /internal-secret-detail/);
});

test('membership lookup errors fail closed before privileged insertion', async t => {
  const f = await fixture(t, { membershipError: { message: 'internal-secret-detail' } });
  const response = await f.request();
  assert.equal(response.status, 503);
  assert.equal(f.state.writes.length, 0);
  assert.doesNotMatch(JSON.stringify(response), /internal-secret-detail/);
});

test('thrown provider failures are sanitized and do not cache successful writes', async t => {
  const f = await fixture(t, { insertThrows: true });
  const response = await f.request();
  assert.equal(response.status, 503);
  assert.doesNotMatch(JSON.stringify(response), /internal-secret-detail/);
  f.state.insertThrows = false;
  assert.equal((await f.request()).status, 204);
  assert.equal(f.state.writes.length, 2);
});

test('local SQL contract preserves existing team and profile deletion behavior', () => {
  const sql = readFileSync(path.join(__dirname, '../../supabase/026_access_audit.sql'), 'utf8');
  assert.match(sql, /team_id uuid not null references public\.teams\(id\) on delete cascade/i);
  assert.match(sql, /user_id uuid references public\.profiles\(id\) on delete set null/i);
});
