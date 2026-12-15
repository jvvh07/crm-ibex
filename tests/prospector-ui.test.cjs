const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');

const root = path.resolve(__dirname, '..');
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const lead = (id, name) => ({ id, name, phone: '(47) 99999-0000', phoneE164: '+5547999990000', isMobile: true, whatsapp: 'unknown', email: '', website: '', address: 'Blumenau', category: 'Serviços', mapsUrl: 'https://maps.google.com/?cid=' + id, latitude: null, longitude: null });
const response = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('resultados retornam após recarregar a página sem gravar no banco', async t => {
  let writes = 0;
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/search') return route.fulfill(response({ jobId: 'cache-job', status: 'processing' }, 202));
    if (url.pathname === '/api/scraper/status/cache-job') return route.fulfill(response({ status: 'completed', data: [lead('cache-a', 'Empresa em cache')], progress: 100, logs: [] }));
    writes++;
    return route.fulfill(response({ error: 'unexpected' }, 500));
  });
  await page.locator('#scraper-query').fill('Comércio em Blumenau');
  await page.locator('#scraper-start').click();
  await page.getByText('Empresa em cache').waitFor();
  await page.reload();
  await page.getByText('Empresa em cache').waitFor({ timeout: 5000 });
  assert.equal(writes, 0);
});

async function fixture(t, api) {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/utilitarios' ? 'utilitarios.html' : pathname.slice(1);
    if (!/^(utilitarios\.html|js\/utilitarios\.js|css\/[\w-]+\.css)$/.test(file)) { res.writeHead(404); res.end(); return; }
    const body = fs.readFileSync(path.join(root, file));
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: chrome });
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  await page.route('**/js/*.js', route => route.request().url().endsWith('/js/utilitarios.js') ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.IbexSupabase={getSession:async()=>({access_token:'test-token'}),resolveWorkspaceContext:async()=>({user:{id:'user-1'},membership:{team_id:window.testTeam||'team-1'}})};` }));
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const request = route.request();
    assert.equal(request.headers().authorization, 'Bearer test-token');
    assert.equal(request.headers()['x-ibex-team-id'], 'team-1');
    await api(route, request);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/utilitarios`);
  return page;
}

test('search preserves partial selection and does not import contacts to the database', async t => {
  let polls = 0;
  let imports = 0;
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/whatsapp/status') return route.fulfill(response({ status: 'disconnected' }));
    if (url.pathname === '/api/scraper/search') {
      assert.deepEqual(JSON.parse(req.postData()), { query: 'Serralheria em Blumenau', limit: 20 });
      return route.fulfill(response({ jobId: 'job-1', status: 'processing' }, 202));
    }
    if (url.pathname === '/api/scraper/status/job-1') {
      polls++;
      return route.fulfill(response({ jobId: 'job-1', status: polls < 2 ? 'processing' : 'completed', data: polls < 2 ? [lead('a', 'Empresa A')] : [lead('a', 'Empresa A'), lead('b', 'Empresa B')], progress: polls < 2 ? 50 : 100, message: '', logs: [] }));
    }
    if (url.pathname === '/api/leads/import-bulk') { imports++; return route.fulfill(response({ error: 'unexpected' }, 500)); }
    throw new Error('Unexpected API request: ' + url.pathname);
  });
  await page.locator('#scraper-query').fill('Serralheria em Blumenau');
  await page.locator('#scraper-limit').selectOption('20');
  await page.locator('#scraper-start').click();
  await page.locator('.scraper-select[value="a"]').check();
  await page.locator('.scraper-select[value="b"]').waitFor();
  assert.equal(await page.locator('.scraper-select[value="a"]').isChecked(), true);
  await page.getByText(/Salvas no cache desta aba/).waitFor();
  assert.equal(await page.locator('#scraper-import').count(), 0);
  assert.equal(imports, 0);
});

test('failed and empty searches release busy state and show useful feedback', async t => {
  let searches = 0;
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/whatsapp/status') return route.fulfill(response({ status: 'disconnected' }));
    if (url.pathname === '/api/scraper/search') return route.fulfill(response({ jobId: `job-${++searches}`, status: 'processing' }, 202));
    if (url.pathname === '/api/scraper/status/job-1') return route.fulfill(response({ jobId: 'job-1', status: 'failed', data: [lead('a', 'Empresa A')], progress: 20, message: 'Bloqueio do Maps', error: 'Bloqueio do Maps', logs: [] }));
    if (url.pathname === '/api/scraper/status/job-2') return route.fulfill(response({ jobId: 'job-2', status: 'completed', data: [], progress: 100, message: '', logs: [] }));
    throw new Error('Unexpected API request: ' + url.pathname);
  });
  await page.locator('#scraper-query').fill('Oficinas em Blumenau');
  await page.locator('#scraper-start').click();
  await page.getByText('Bloqueio do Maps').first().waitFor();
  assert.equal(await page.locator('#scraper-start').isEnabled(), true);
  await page.locator('.scraper-select[value="a"]').check();
  assert.equal(await page.locator('#scraper-import').count(), 0);
  await page.locator('#scraper-start').click();
  await page.getByText('Busca concluída', { exact: true }).waitFor();
  await page.getByText(/Nenhum resultado|Nenhuma empresa/i).first().waitFor();
  assert.equal(await page.locator('#scraper-start').isEnabled(), true);
  assert.equal(await page.locator('#scraper-import').count(), 0);
});

test('cancelar a busca interrompe o job no servidor e libera a interface', async t => {
  let cancelled = 0;
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/whatsapp/status') return route.fulfill(response({ status: 'disconnected' }));
    if (url.pathname === '/api/scraper/search') return route.fulfill(response({ jobId: 'job-cancel', status: 'processing' }, 202));
    if (url.pathname === '/api/scraper/status/job-cancel') return route.fulfill(response({ jobId: 'job-cancel', status: 'processing', data: [], progress: 10, logs: [] }));
    if (url.pathname === '/api/scraper/jobs/job-cancel/cancel') {
      cancelled++;
      assert.equal(req.method(), 'POST');
      return route.fulfill(response({ jobId: 'job-cancel', status: 'cancelled', data: [], progress: 10, logs: [] }));
    }
    throw new Error('Unexpected API request: ' + url.pathname);
  });
  await page.locator('#scraper-query').fill('Escritórios em Blumenau');
  await page.locator('#scraper-start').click();
  await page.locator('#scraper-cancel').click();
  await page.locator('#scraper-message').getByText(/Busca cancelada/).waitFor();
  assert.equal(cancelled, 1);
  assert.equal(await page.locator('#scraper-start').isEnabled(), true);
  assert.equal(await page.locator('#scraper-cancel').isHidden(), true);
});

test('transient status failure retries the same job and malformed phone stays unknown', async t => {
  let polls = 0;
  const malformed = { ...lead('bad-phone', 'Empresa Telefone Incerto'), phone: '(47) 8999-0000', phoneE164: '', isMobile: null };
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/whatsapp/status') return route.fulfill(response({ status: 'disconnected' }));
    if (url.pathname === '/api/scraper/search') return route.fulfill(response({ jobId: 'job-retry', status: 'processing' }, 202));
    if (url.pathname === '/api/scraper/status/job-retry') {
      polls++;
      if (polls === 1) return route.fulfill(response({ error: 'Indisponível por instantes' }, 503));
      return route.fulfill(response({ jobId: 'job-retry', status: 'completed', data: [malformed], progress: 100, logs: [] }));
    }
    throw new Error('Unexpected API request: ' + url.pathname);
  });
  await page.locator('#scraper-query').fill('Serviços em Blumenau');
  await page.locator('#scraper-start').click();
  await page.getByText('Tipo desconhecido').waitFor();
  assert.equal(polls, 2);
  assert.equal(await page.getByText('Fixo').count(), 0);
  assert.equal(await page.locator('#scraper-start').isEnabled(), true);
});

test('downloads CSV and copies only selected prospect rows', async t => {
  const richLead = {
    ...lead('selected', 'Empresa Selecionada'),
    email: 'vendas@example.com', website: 'https://example.com', category: 'Serviços',
    address: 'Centro; Blumenau', mapsUrl: 'https://www.google.com/maps/place/Empresa/data=!4m2!1sselected'
  };
  const otherLead = { ...lead('other', 'Empresa Não Selecionada'), phone: '(47) 3333-0000', phoneE164: '+554733330000', isMobile: false };
  const page = await fixture(t, async (route, req) => {
    const url = new URL(req.url());
    if (url.pathname === '/api/scraper/whatsapp/status') return route.fulfill(response({ status: 'disconnected' }));
    if (url.pathname === '/api/scraper/search') return route.fulfill(response({ jobId: 'job-export', status: 'processing' }, 202));
    if (url.pathname === '/api/scraper/status/job-export') return route.fulfill(response({ jobId: 'job-export', status: 'completed', data: [richLead, otherLead], progress: 100, logs: [] }));
    throw new Error('Unexpected API request: ' + url.pathname);
  });
  await page.locator('#scraper-query').fill('Empresas em Blumenau');
  await page.locator('#scraper-start').click();
  await page.locator('.scraper-select[value="selected"]').check();

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#scraper-export').click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /^ibex-prospector-\d{4}-\d{2}-\d{2}\.csv$/);
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const csv = Buffer.concat(chunks).toString('utf8');
  assert.match(csv, /^\uFEFFEmpresa;Telefone;Tipo;/);
  assert.match(csv, /"Empresa Selecionada"/);
  assert.doesNotMatch(csv, /Empresa Não Selecionada/);
  assert.match(csv, /"Centro; Blumenau"/);

  await page.locator('#scraper-copy').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^Empresa\tTelefone\tTipo\t/);
  assert.match(copied, /Empresa Selecionada/);
  assert.doesNotMatch(copied, /Empresa Não Selecionada/);
});
