'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');
const { requireActiveTeamId } = require('../js/team-context.js');

const root = path.resolve(__dirname, '..');

test('rejects a member invitation without an active CRM team using an actionable error', () => {
  assert.throws(
    () => requireActiveTeamId(null),
    /Selecione uma equipe ativa antes de convidar um colaborador\./
  );
});

test('returns the active CRM team id for a member invitation', () => {
  assert.equal(
    requireActiveTeamId({ membership: { team_id: '11111111-1111-4111-8111-111111111111' } }),
    '11111111-1111-4111-8111-111111111111'
  );
});

test('Supabase team page blocks member actions when no workspace is resolved', async t => {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/team' ? 'team.html' : pathname.slice(1);
    if (!/^(team\.html|js\/[\w-]+\.js|css\/[\w-]+\.css)$/.test(file)) { res.writeHead(404); return res.end(); }
    const body = fs.readFileSync(path.join(root, file));
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage();
  page.setDefaultTimeout(1500);
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });

  await page.route('https://**', route => route.abort());
  await page.route('**/js/*.js', route => /\/js\/team\.js$/.test(route.request().url()) ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.IbexSupabase={enabled:true,resolveWorkspaceContext:async()=>null};' }));
  await page.route('**/js/utils.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.Ibex={storage:{getLeads:()=>[],_cache:{}},state:{}};' }));

  await page.goto(`http://127.0.0.1:${server.address().port}/team`, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.getByText('Não foi possível preparar uma equipe ativa.').waitFor();
  assert.equal(await page.locator('#team-add-member-btn').isDisabled(), true);
});

test('Supabase team page serializes invitations and refuses malformed member input', async t => {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/team' ? 'team.html' : pathname.slice(1);
    if (!/^(team\.html|js\/[\w-]+\.js|css\/[\w-]+\.css)$/.test(file)) { res.writeHead(404); return res.end(); }
    const body = fs.readFileSync(path.join(root, file));
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });

  await page.route('https://**', route => route.abort());
  await page.route('**/js/*.js', route => /\/js\/team\.js$/.test(route.request().url()) ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/utils.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.Ibex={storage:{getLeads:()=>[],_cache:{}},state:{}};' }));
  await page.route('**/js/team-context.js', route => route.fulfill({ contentType: 'text/javascript', body: 'window.IbexTeamContext={requireActiveTeamId:(context)=>context.membership.team_id};' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: `
    window.__inviteCalls=[];
    window.IbexSupabase={
      enabled:true,
      resolveWorkspaceContext:async()=>({user:{id:'user-1'},membership:{team_id:'team-1',role:'admin'}}),
      getTeamMembers:async()=>[],
      getTeamInvitations:async()=>[],
      inviteMember:async(payload)=>{window.__inviteCalls.push(payload);await new Promise(resolve=>setTimeout(resolve,80));if(payload.email==='falha@example.com')throw new Error('Falha simulada');return {token:'invite-token'};}
    };
  ` }));

  await page.goto(`http://127.0.0.1:${server.address().port}/team`, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.locator('#team-add-member-btn').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#team-add-member-btn').isDisabled(), false);
  await page.locator('#team-add-member-btn').click();
  await page.locator('#tm-name').fill('Convidada Exemplo');
  await page.locator('#tm-role').fill('SDR');
  await page.locator('#tm-email').fill('convidada@example.com');
  await page.locator('#team-new-member-form').evaluate(form => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => window.__inviteCalls.length >= 1);
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => window.__inviteCalls.length), 1, 'submissões repetidas devem criar um único convite');
  const invitation = await page.evaluate(() => window.__inviteCalls[0]);
  assert.deepEqual({ ...invitation, admissionDate: null }, {
    teamId: 'team-1', email: 'convidada@example.com', role: 'member', fullName: 'Convidada Exemplo',
    jobTitle: 'SDR', department: 'sales', phone: '', monthlyQuota: 0, admissionDate: null
  });
  assert.match(invitation.admissionDate, /^\d{4}-\d{2}-\d{2}$/);

  await page.waitForTimeout(160);
  await page.locator('#team-add-member-btn').click();
  await page.locator('#tm-email').fill('invalido');
  await page.locator('#team-new-member-form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate(() => window.__inviteCalls.length), 1, 'dados inválidos não devem chegar ao serviço de convite');
  assert.equal(await page.locator('#team-modal-new-member').isVisible(), true, 'o formulário inválido deve permanecer aberto');

  await page.locator('#tm-name').fill('Convidada com falha');
  await page.locator('#tm-role').fill('SDR');
  await page.locator('#tm-email').fill('falha@example.com');
  await page.locator('#team-new-member-form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  assert.equal(await page.locator('#team-save-member-btn').isDisabled(), true, 'o botão fica pendente durante o convite');
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => window.__inviteCalls.length), 2);
  assert.equal(await page.locator('#team-save-member-btn').isDisabled(), false, 'uma falha libera uma nova tentativa');
});
