const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');
const root = path.resolve(__dirname, '..');

test('utilities exposes accessible WhatsApp administration without replacing prospector', () => {
  const html = fs.readFileSync(path.join(root, 'utilitarios.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'js/whatsapp-admin.js'), 'utf8');
  assert.match(html, /id="utilities-tab-whatsapp"/);
  assert.match(html, /id="whatsapp-admin"/);
  assert.match(html, /id="scraper-form"/);
  assert.match(html, /aria-controls="utilities-panel-whatsapp"/);
  assert.match(js, /\/whatsapp\/teams/);
  assert.match(js, /textContent/);
  assert.doesNotMatch(js, /innerHTML\s*=/);
});

test('local static frontend targets the development API instead of its own port', () => {
  for (const file of ['js/utilitarios.js', 'js/whatsapp-admin.js', 'js/whatsapp-inbox.js']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /const localApiBase = .*http:\/\/localhost:3001\/api/);
    assert.match(source, /const apiBase = override \|\| localApiBase/);
  }
});

test('admin creates a team, member and shared connection, then renders temporary QR', async t => {
  const crmTeam = '11111111-1111-4111-8111-111111111111';
  const waTeam = '22222222-2222-4222-8222-222222222222';
  const user = '33333333-3333-4333-8333-333333333333';
  const colleague = '44444444-4444-4444-8444-444444444444';
  const connection = '55555555-5555-4555-8555-555555555555';
  const teams = []; const members = []; const connections = []; let teamCreations = 0; let memberCreations = 0; let connectionCreations = 0; let signatureSaves = 0;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/utilitarios' ? 'utilitarios.html' : pathname.slice(1);
    if (!/^(utilitarios\.html|js\/[\w-]+\.js|css\/[\w-]+\.css)$/.test(file)) { res.writeHead(404); return res.end(); }
    const body = fs.readFileSync(path.join(root, file)); res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' }); res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage(); page.setDefaultTimeout(1500); t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  await page.route('https://**', route => route.abort());
  await page.route('**/js/*.js', route => /\/(utilitarios|whatsapp-admin)\.js$/.test(route.request().url()) ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.IbexSupabase={getSession:async()=>({access_token:'test'}),resolveWorkspaceContext:async()=>({user:{id:'${user}',email:'Alex@ibex.test'},profile:{full_name:'Alex'},membership:{team_id:'${crmTeam}'}}),getTeamMembers:async()=>[{id:'${user}',name:'Alex',role:'Closer'},{id:'${colleague}',name:'Maria',role:'SDR'}],getClient:async()=>({channel:()=>({on(){return this},subscribe(){return this}}),removeChannel:async()=>{}})};` }));
  await page.route('**/api/**', async route => {
    const req = route.request(); const url = new URL(req.url()); const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/api/whatsapp/teams' && req.method() === 'GET') return json(teams);
    if (url.pathname === '/api/whatsapp/teams' && req.method() === 'POST') { teamCreations++; await new Promise(resolve => setTimeout(resolve, 80)); const body = JSON.parse(req.postData()); if (body.name === 'Falha') return json({ error: 'Serviço temporariamente indisponível.' }, 503); const team = { id: waTeam, team_id: crmTeam, is_active: true, ...body }; teams.push(team); return json(team, 201); }
    if (url.pathname === '/api/whatsapp/connections' && req.method() === 'GET') return json(connections);
    if (url.pathname === `/api/whatsapp/teams/${waTeam}/members` && req.method() === 'GET') return json(members);
    if (url.pathname === `/api/whatsapp/teams/${waTeam}/members` && req.method() === 'POST') { memberCreations++; await new Promise(resolve => setTimeout(resolve, 80)); members.push({ user_id: colleague, role: 'agent', can_manage_connections: false }); return json(members[0], 201); }
    if (url.pathname === `/api/whatsapp/teams/${waTeam}/signatures` && req.method() === 'GET') return json([]);
    if (url.pathname === `/api/whatsapp/teams/${waTeam}/signatures/${user}` && req.method() === 'PUT') { signatureSaves++; await new Promise(resolve => setTimeout(resolve, 80)); return json({ user_id: user, enabled: true, template: '{{name}} | {{role}}:' }); }
    if (url.pathname === '/api/whatsapp/connections' && req.method() === 'POST') { connectionCreations++; await new Promise(resolve => setTimeout(resolve, 80)); const body = JSON.parse(req.postData()); const item = { id: connection, whatsapp_team_id: waTeam, status: 'disconnected', ...body }; connections.push(item); return json(item, 201); }
    if (url.pathname === `/api/whatsapp/connections/${connection}/connect`) return json({ status: 'processing' }, 202);
    if (url.pathname === `/api/whatsapp/connections/${connection}/status`) return json({ status: 'qr', qrDataUrl: `data:image/png;base64,${Buffer.from('qr').toString('base64')}` });
    throw new Error(`Unexpected ${req.method()} ${url.pathname}`);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/utilitarios`, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.locator('#utilities-tab-whatsapp').click();
  await page.locator('#wa-empty-create').click(); await page.locator('#wa-team-input').fill('Comercial'); const createRequest = page.waitForRequest(request => request.url().endsWith('/api/whatsapp/teams') && request.method() === 'POST'); await page.locator('#wa-team-submit').click(); await createRequest; assert.equal(await page.locator('#wa-team-submit').isDisabled(), true);
  await page.getByRole('heading', { name: 'Comercial', level: 3 }).waitFor(); assert.equal(teamCreations, 1);
  await page.locator('[data-wa-view="members"]').click(); await page.locator('#wa-add-member').click(); await page.locator('#wa-member-user').selectOption(colleague);
  await Promise.all([
    page.locator('#wa-member-form .btn-primary').click(),
    page.locator('#wa-member-form .btn-primary').click()
  ]);
  await page.locator('.wa-member-info strong', { hasText: 'Maria' }).waitFor();
  assert.equal(memberCreations, 1, 'um clique duplicado não deve criar dois participantes');
  await page.locator('[data-wa-view="connections"]').click(); await page.locator('#wa-new-connection').click(); await page.locator('#wa-connection-name').fill('Número principal');
  await page.locator('#wa-connection-form').evaluate(form => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await page.locator('#wa-qr-image:not([hidden])').waitFor(); assert.equal(connectionCreations, 1, 'uma submissão duplicada não deve criar dois números'); assert.match(await page.locator('#wa-qr-image').getAttribute('src'), /^data:image\/png;base64,/);

  await page.locator('#wa-qr-close').click(); await page.locator('[data-wa-view="signature"]').click();
  await page.locator('#wa-signature-form').evaluate(form => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(120); assert.equal(signatureSaves, 1, 'uma submissão duplicada não deve salvar a assinatura duas vezes');

  await page.locator('#wa-new-team').click(); await page.locator('#wa-team-input').fill('Falha'); await page.locator('#wa-team-submit').click();
  await page.locator('#wa-team-error:not([hidden])').waitFor();
  assert.match(await page.locator('#wa-team-error').textContent(), /Serviço temporariamente indisponível/);
});
