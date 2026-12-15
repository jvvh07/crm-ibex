'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');
test('access history is admin-only, escapes values, paginates and clears on logout', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [], requests = [];
  let unavailable = false;
  page.on('pageerror', e => errors.push(e.message));
  const html = fs.readFileSync(path.join(__dirname, '../settings.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  await page.route('http://ibex.test/**', route => {
    const req = route.request();
    if (req.url().includes('/api/access-audit')) {
      requests.push({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      if (req.method() === 'POST') return route.fulfill({ status: 204 });
      if (unavailable) return route.fulfill({ status: 503, json: { error: 'Internal details must not leak' } });
      return route.fulfill({ json: { data: [{ user_id: 'u', created_at: '2026-12-08T12:00:00Z', login_at: '2026-12-08T11:00:00Z', ip_address: '127.0.0.1', user_agent: '<script>bad()</script>', path: '/index.html' }], hasMore: !req.url().includes('offset=50') } });
    }
    return req.resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort();
  });
  await page.goto('http://ibex.test/settings.html');
  await page.evaluate(() => {
    window.current = { user: { id: 'u' }, membership: { team_id: 'A', role: 'member' }, profile: {} };
    window.IbexSupabase = { enabled: true, resolveWorkspaceContext: async () => window.current,
      getSession: async () => ({ access_token: 'fake-test-token', user: { id: 'u' } }),
      getTeamMembers: async () => [{ id: 'u', name: '<img src=x onerror=bad()>', email: 'member@example.test' }] };
  });
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, '../js/access-audit.js'), 'utf8') });
  await page.evaluate(() => window.IbexAccessAudit.load());
  assert.equal(await page.locator('#admin-access-card').isHidden(), true);
  assert.equal(requests.filter(r => r.method === 'GET').length, 0);
  await page.evaluate(() => { window.current.membership.role = 'admin'; return window.IbexAccessAudit.load(); });
  assert.equal(await page.locator('#admin-access-card').getAttribute('hidden'), null);
  assert.match(await page.locator('#admin-access-body').textContent(), /127\.0\.0\.1/);
  assert.equal(await page.locator('#admin-access-body script, #admin-access-body img').count(), 0);
  // Settings panel is hidden until navigation; reveal it to exercise real buttons.
  await page.locator('#panel-admin').evaluate(el => { el.style.display = 'block'; });
  await page.locator('#admin-access-next').click();
  await page.waitForFunction(() => document.querySelector('#admin-access-next').disabled);
  assert.ok(requests.some(r => r.url.includes('offset=50')));
  assert.ok(requests.filter(r => r.method === 'GET').every(r => r.headers['x-ibex-team-id'] === 'A'));
  await page.evaluate(() => Promise.all([window.IbexAccessAudit.record(), window.IbexAccessAudit.record()]));
  await page.evaluate(() => window.IbexAccessAudit.record());
  assert.equal(requests.filter(r => r.method === 'POST').length, 1, 'navigation telemetry is coalesced');
  assert.deepEqual(JSON.parse(requests.find(r => r.method === 'POST').body), { path: '/settings.html' });
  unavailable = true;
  await page.locator('#admin-access-refresh').click();
  await page.waitForFunction(() => document.querySelector('#admin-access-status').textContent.includes('indisponível'));
  assert.equal(await page.locator('#admin-access-refresh').isEnabled(), true);
  assert.doesNotMatch(await page.locator('#admin-access-status').textContent(), /Internal details/);
  await page.evaluate(() => { window.current = null; document.dispatchEvent(new CustomEvent('ibex:auth-user-changed')); });
  assert.equal(await page.locator('#admin-access-card').isHidden(), true);
  assert.equal(await page.locator('#admin-access-body').textContent(), '');
  assert.deepEqual(errors, []);
});

test('authenticated bootstrap loads telemetry without blocking and drops a request after logout', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const root = path.join(__dirname, '..'), requests = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const adapter = fs.readFileSync(path.join(root, 'js/supabase-client.js'), 'utf8')
    .replace("import('https://esm.sh/@supabase/supabase-js@2')", 'Promise.resolve({ createClient: () => window.testDb })');
  await page.addInitScript(() => {
    window.IBEX_SUPABASE_CONFIG = { url: 'https://test.invalid', anonKey: 'fake' };
    window.testDb = { auth: { onAuthStateChange() {}, getSession: async () => ({ data: { session: { access_token: 'fake', user: { id: 'u' } } } }) } };
  });
  await page.route('http://ibex.test/**', route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === '/api/access-audit') { requests.push(route.request().postData()); return route.fulfill({ status: 204 }); }
    if (pathname === '/js/supabase-client.js') return route.fulfill({ contentType: 'text/javascript', body: adapter });
    if (pathname === '/js/access-audit.js') return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'js/access-audit.js'), 'utf8') });
    return route.fulfill({ contentType: 'text/html', body: '<script src="/js/supabase-client.js"></script>' });
  });
  await page.goto('http://ibex.test/index.html?private=not-to-be-saved');
  await page.evaluate(async () => {
    await window.IbexSupabase.ready;
    window.IbexSupabase.resolveWorkspaceContext = async () => ({ user: { id: 'u' }, membership: { team_id: 'A', role: 'member' } });
    document.dispatchEvent(new CustomEvent('ibex:ready'));
  });
  await page.waitForFunction(() => !!window.IbexAccessAudit);
  await page.evaluate(() => window.IbexAccessAudit.record());
  assert.equal(requests.length, 1);
  assert.deepEqual(JSON.parse(requests[0]), { path: '/index.html' });
  await page.evaluate(async () => {
    document.dispatchEvent(new CustomEvent('ibex:auth-user-changed'));
    let release;
    window.IbexSupabase.getSession = () => new Promise(resolve => { release = resolve; });
    const work = window.IbexAccessAudit.record();
    await new Promise(resolve => setTimeout(resolve, 0));
    document.dispatchEvent(new CustomEvent('ibex:auth-user-changed'));
    release({ access_token: 'stale-token', user: { id: 'u' } });
    window.staleResult = await work;
  });
  assert.equal(await page.evaluate(() => window.staleResult), false);
  assert.equal(requests.length, 1, 'no stale authenticated telemetry after logout');
  assert.deepEqual(errors, []);
});
