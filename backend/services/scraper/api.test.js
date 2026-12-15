'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createScraperApp } = require('../../scraper-app');

const teamA = '11111111-1111-4111-8111-111111111111';
const teamB = '22222222-2222-4222-8222-222222222222';
const source = 'https://www.google.com/maps/place/Acme/@-23.5,-46.6';
const lead = { id: 'place-1', name: 'Acme', phone: '11999999999', email: 'a@example.com', website: 'https://acme.example', address: 'Rua A', category: 'Loja', mapsUrl: source, latitude: -23.5, longitude: -46.6 };

test('cache-only mode does not write extracted contacts through import endpoints', async t => {
  let writes = 0;
  const f = await fixture({ persist: async () => { writes++; return { imported: 1 }; } }); t.after(f.close);
  const { jobId } = await completed(f);
  const response = await f.request('/api/leads/import-bulk', { method: 'POST', body: { jobId, leads: [{ id: lead.id }] } });
  assert.equal(response.status, 410);
  assert.equal(writes, 0);
});

test('search reports verification blocks without exposing unexpected internal errors', async t => {
  const f = await fixture({ worker: { runMapsJob: async () => { throw new Error('Google Maps solicitou verificação ou negou acesso.'); } } }); t.after(f.close);
  const created = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 } });
  let status;
  for (let i = 0; i < 30; i++) {
    status = await f.request(`/api/scraper/status/${created.body.jobId}`);
    if (status.body.status === 'failed') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(status.body.error, 'Google Maps solicitou verificação ou negou acesso.');
});

async function fixture(options = {}) {
  const app = createScraperApp({
    authenticate: async req => {
      if (!req.headers.authorization) throw Object.assign(new Error('Sessão necessária.'), { status: 401 });
      if (req.headers.authorization === 'Bearer denied') throw Object.assign(new Error('Sem permissão.'), { status: 403 });
      return { userId: req.headers.authorization.slice(7), teamId: req.headers['x-ibex-team-id'], db: {} };
    },
    worker: { runMapsJob: async ({ onLead }) => { onLead(lead); return [lead]; } },
    persist: async ({ rows }) => ({ imported: rows.length, ids: rows.map((_, index) => `db-${index}`) }),
    ...options
  });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    request: async (path, { method = 'GET', body, user = 'alice', team = teamA } = {}) => {
      const response = await fetch(base + path, { method, headers: { ...(user ? { Authorization: `Bearer ${user}` } : {}), 'X-Ibex-Team-Id': team, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, body: await response.json() };
    },
    requestText: async path => {
      const response = await fetch(base + path, { headers: { Accept: 'text/html' } });
      return { status: response.status, body: await response.text() };
    },
    close: () => new Promise(resolve => server.close(resolve))
  };
}

async function completed(f) {
  const created = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 } });
  assert.equal(created.status, 202);
  assert.equal(created.body.status, 'processing');
  for (let i = 0; i < 30; i++) {
    const status = await f.request(`/api/scraper/status/${created.body.jobId}`);
    if (status.body.status === 'completed') return { jobId: created.body.jobId, status };
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('job did not complete');
}

test('search validates input and returns 202 for the supported quantities', async t => {
  const f = await fixture(); t.after(f.close);
  for (const body of [{ query: 'ab', limit: 10 }, { query: 'lojas em SP', limit: 100 }, { query: 'lojas em SP', limit: '10' }]) {
    assert.equal((await f.request('/api/scraper/search', { method: 'POST', body })).status, 400);
  }
  const created = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 } });
  assert.equal(created.status, 202);
  assert.equal(created.body.status, 'processing');
  assert.ok(created.body.jobId);
});

test('auth denies missing bearer and forbidden permission', async t => {
  const f = await fixture(); t.after(f.close);
  assert.equal((await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 }, user: null })).status, 401);
  assert.equal((await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 }, user: 'denied' })).status, 403);
});

test('status and import are private to the originating user and team', async t => {
  const f = await fixture(); t.after(f.close);
  const { jobId } = await completed(f);
  assert.equal((await f.request(`/api/scraper/status/${jobId}`, { user: 'bob' })).status, 404);
  assert.equal((await f.request(`/api/scraper/status/${jobId}`, { team: teamB })).status, 404);
  assert.equal((await f.request('/api/leads/import-bulk', { method: 'POST', user: 'bob', body: { jobId, leads: [{ id: lead.id }] } })).status, 410);
  assert.equal((await f.request('/api/leads/import-bulk', { method: 'POST', team: teamB, body: { jobId, leads: [{ id: lead.id }] } })).status, 410);
});

test('partial status exposes stable server-owned lead before completion', async t => {
  let finish;
  const f = await fixture({ worker: { runMapsJob: async ({ onLead }) => { onLead(lead); return new Promise(resolve => { finish = () => resolve([lead]); }); } } }); t.after(f.close);
  const created = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 } });
  const status = await f.request(`/api/scraper/status/${created.body.jobId}`);
  assert.equal(status.body.status, 'processing');
  assert.deepEqual(status.body.data.map(item => item.id), ['place-1']);
  finish();
});

test('deadline aborts stalled worker and advances queued search', async t => {
  let aborts = 0;
  const f = await fixture({ jobOptions: { deadlineMs: 25 }, worker: { runMapsJob: ({ query, signal, onLead }) => query.includes('first') ? new Promise(() => { signal.addEventListener('abort', () => { aborts++; }); }) : Promise.resolve([lead]) } }); t.after(f.close);
  const first = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'first query', limit: 10 } });
  const second = await f.request('/api/scraper/search', { method: 'POST', user: 'bob', body: { query: 'second query', limit: 10 } });
  let state;
  for (let i = 0; i < 60; i++) {
    state = await f.request(`/api/scraper/status/${second.body.jobId}`, { user: 'bob' });
    if (state.body.status === 'completed') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(state.body.status, 'completed');
  assert.equal((await f.request(`/api/scraper/status/${first.body.jobId}`)).body.status, 'failed');
  assert.equal(aborts, 1);
});

test('import refuses writes even for valid selections', async t => {
  const received = [];
  const f = await fixture({ persist: async ({ rows }) => { received.push(...rows); return { imported: rows.length, ids: ['db-1'] }; } }); t.after(f.close);
  const { jobId } = await completed(f);
  const result = await f.request('/api/leads/import-bulk', { method: 'POST', body: { jobId, leads: [{ id: lead.id, name: 'INJECTED', team_id: teamB, stage: 'won' }, { id: lead.id }] } });
  assert.equal(result.status, 410);
  assert.equal(received.length, 0);
});

test('unknown browser routes render the Sand Blast 404 while API routes stay JSON', async t => {
  const f = await fixture(); t.after(f.close);
  const page = await f.requestText('/crm/Leads/unknown-page');
  assert.equal(page.status, 404);
  assert.match(page.body, /id="sandblast-canvas"/, 'browser route must render the interactive 404 page');
  const api = await f.request('/api/unknown-route', { user: null });
  assert.equal(api.status, 404);
  assert.equal(api.body.error, 'Rota não encontrada.');
});

test('a user can cancel an active search without exposing another team job', async t => {
  let aborted = false;
  const f = await fixture({
    worker: {
      runMapsJob: ({ signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('Busca cancelada'), { name: 'AbortError' })); }, { once: true });
      })
    }
  });
  t.after(f.close);
  const created = await f.request('/api/scraper/search', { method: 'POST', body: { query: 'lojas em SP', limit: 10 } });
  await new Promise(resolve => setImmediate(resolve));
  const cancelled = await f.request(`/api/scraper/jobs/${created.body.jobId}/cancel`, { method: 'POST', body: {} });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, 'cancelled');
  assert.equal(aborted, true);
  assert.equal((await f.request(`/api/scraper/status/${created.body.jobId}`)).body.status, 'cancelled');
  assert.equal((await f.request(`/api/scraper/jobs/${created.body.jobId}/cancel`, { method: 'POST', body: {}, team: teamB })).status, 404);
});
