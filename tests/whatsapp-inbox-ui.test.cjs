const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');
const root = path.resolve(__dirname, '..');

test('inbox keeps email controller and adds isolated WhatsApp channel', () => {
  const html = fs.readFileSync(path.join(root, 'inbox.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'js/whatsapp-inbox.js'), 'utf8');
  assert.match(html, /id="inbox-channel-email"/);
  assert.match(html, /id="inbox-channel-whatsapp"/);
  assert.match(html, /id="whatsapp-inbox-channel"/);
  assert.match(html, /js\/inbox\.js/);
  assert.match(js, /\/whatsapp\/conversations/);
  assert.match(js, /idempotencyKey/);
  assert.doesNotMatch(js, /innerHTML\s*=/);
});

test('WhatsApp channel loads a direct chat, claims it and sends once', async t => {
  const team = '11111111-1111-4111-8111-111111111111', waTeam = '22222222-2222-4222-8222-222222222222', user = '33333333-3333-4333-8333-333333333333', conversation = '44444444-4444-4444-8444-444444444444'; let sends = 0, claims = 0;
  const server = http.createServer((req, res) => { const pathname = new URL(req.url, 'http://localhost').pathname; const file = pathname === '/inbox' ? 'inbox.html' : pathname.slice(1); if (!/^(inbox\.html|js\/[\w-]+\.js|css\/(?:components\/)?[\w-]+\.css)$/.test(file)) { res.writeHead(404); return res.end(); } const body = fs.readFileSync(path.join(root, file)); res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' }); res.end(body); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' }); const page = await browser.newPage(); page.setDefaultTimeout(5000); t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });
  await page.route('https://**', route => route.abort()); await page.route('**/js/*.js', route => /\/whatsapp-inbox\.js$/.test(route.request().url()) ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.IbexSupabase={getSession:async()=>({access_token:'token'}),resolveWorkspaceContext:async()=>({user:{id:'${user}'},profile:{full_name:'Alex'},membership:{team_id:'${team}'}}),getTeamMembers:async()=>[{id:'${user}',name:'Alex',role:'Closer'}],getClient:async()=>({channel:()=>({on(){return this},subscribe(){return this},send:async()=>{}}),removeChannel:async()=>{}})};` }));
  await page.route('**/api/**', async route => { const req = route.request(), url = new URL(req.url()); const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/api/whatsapp/teams') return json([{ id: waTeam, name: 'Comercial' }]);
    if (url.pathname === `/api/whatsapp/teams/${waTeam}/signatures`) return json([{ user_id: user, enabled: true, template: '{{name}} | {{role}}' }]);
    if (url.pathname === '/api/whatsapp/conversations' && req.method() === 'GET') return json({ data: [{ id: conversation, whatsapp_team_id: waTeam, contact_name: 'Cliente Teste', phone_e164: '+5547999999999', status: 'open', unread_count: 1, last_message_at: new Date().toISOString(), last_message_preview: 'Olá' }], nextCursor: null });
    if (url.pathname === `/api/whatsapp/conversations/${conversation}/messages` && req.method() === 'GET') return json({ data: [{ id: 'm-in', conversation_id: conversation, direction: 'inbound', type: 'text', body: 'Olá', status: 'sent', created_at: new Date().toISOString() }], nextCursor: null });
    if (url.pathname === `/api/whatsapp/conversations/${conversation}/read`) return json({ id: conversation, unread_count: 0 });
    if (url.pathname === `/api/whatsapp/conversations/${conversation}/claim`) { claims++; await new Promise(resolve => setTimeout(resolve, 80)); return json({ id: conversation, contact_name: 'Cliente Teste', phone_e164: '+5547999999999', status: 'open', assigned_user_id: user }); }
    if (url.pathname === `/api/whatsapp/conversations/${conversation}/messages` && req.method() === 'POST') { sends++; const body = JSON.parse(req.postData()); assert.equal(body.body, 'Minha resposta'); assert.ok(body.idempotencyKey); return json({ id: 'm-out', conversation_id: conversation, direction: 'outbound', type: 'text', body: body.body, sender_user_id: user, status: 'queued', created_at: new Date().toISOString() }, 201); }
    throw new Error(`Unexpected ${req.method()} ${url.pathname}`);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/inbox`, { waitUntil: 'domcontentloaded', timeout: 10000 }); await page.locator('#inbox-channel-whatsapp').click(); await page.locator('.wa-conversation').filter({ hasText: 'Cliente Teste' }).waitFor(); await page.locator('.wa-conversation').filter({ hasText: 'Cliente Teste' }).click(); await page.locator('#wa-message-history').getByText('Olá', { exact: true }).waitFor(); const claimRequest = page.waitForRequest(request => request.url().endsWith(`/api/whatsapp/conversations/${conversation}/claim`)); await page.locator('#wa-chat-claim').click(); await claimRequest; assert.equal(await page.locator('#wa-chat-claim').isDisabled(), true); await page.getByText('Assumida por você').waitFor(); assert.equal(claims, 1); await page.locator('#wa-composer-text').fill('Minha resposta'); await page.locator('#wa-send').click(); await page.getByText('Minha resposta').waitFor(); assert.equal(sends, 1);
});

test('Inbox descarta mensagens atrasadas da conversa anterior', async t => {
  const team = '11111111-1111-4111-8111-111111111111';
  const waTeamA = '22222222-2222-4222-8222-222222222222';
  const waTeamB = '66666666-6666-4666-8666-666666666666';
  const user = '33333333-3333-4333-8333-333333333333';
  const conversationA = '44444444-4444-4444-8444-444444444444';
  const conversationB = '55555555-5555-4555-8555-555555555555';
  let releaseOutgoingA;
  let outgoingAStarted;
  const outgoingAStartedPromise = new Promise(resolve => { outgoingAStarted = resolve; });
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/inbox' ? 'inbox.html' : pathname.slice(1);
    if (!/^(inbox\.html|js\/[\w-]+\.js|css\/(?:components\/)?[\w-]+\.css)$/.test(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    res.end(fs.readFileSync(path.join(root, file)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const page = await browser.newPage();
  page.setDefaultTimeout(2000);
  t.after(async () => { await browser.close(); await new Promise(resolve => server.close(resolve)); });

  await page.route('https://**', route => route.abort());
  await page.route('**/js/*.js', route => /\/whatsapp-inbox\.js$/.test(route.request().url()) ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/js/supabase-client.js', route => route.fulfill({ contentType: 'text/javascript', body: `window.__typingChannels=[];window.__typingHandlers={};window.__releaseTypingA=null;window.IbexSupabase={getSession:async()=>({access_token:'token'}),resolveWorkspaceContext:async()=>({user:{id:'${user}'},profile:{full_name:'Alex'},membership:{team_id:'${team}'}}),getTeamMembers:async()=>[{id:'${user}',name:'Alex',role:'Closer'}],getClient:async()=>{const client={channel:name=>{window.__typingChannels.push(name);return{on(event,config,callback){if(event==='broadcast')window.__typingHandlers[name]=callback;return this},subscribe(){return this},send:async()=>{}}},removeChannel:async()=>{}};if(document.getElementById('wa-chat-name')?.textContent==='Contato A'&&!window.__releaseTypingA)return new Promise(resolve=>{window.__releaseTypingA=()=>resolve(client)});return client}};` }));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (url.pathname === '/api/whatsapp/teams') return json([{ id: waTeamA, name: 'Comercial A' }, { id: waTeamB, name: 'Comercial B' }]);
    if (url.pathname === `/api/whatsapp/teams/${waTeamA}/signatures`) { await new Promise(resolve => setTimeout(resolve, 150)); return json([{ user_id: user, enabled: true, template: '{{name}} | A' }]); }
    if (url.pathname === `/api/whatsapp/teams/${waTeamB}/signatures`) return json([{ user_id: user, enabled: true, template: '{{name}} | B' }]);
    if (url.pathname === '/api/whatsapp/conversations' && req.method() === 'GET') return json({ data: [
      { id: conversationA, whatsapp_team_id: waTeamA, contact_name: 'Contato A', phone_e164: '+5547999990001', status: 'open', unread_count: 0, last_message_at: new Date().toISOString(), last_message_preview: 'A' },
      { id: conversationB, whatsapp_team_id: waTeamB, contact_name: 'Contato B', phone_e164: '+5547999990002', status: 'open', unread_count: 0, last_message_at: new Date().toISOString(), last_message_preview: 'B' },
    ], nextCursor: null });
    if (url.pathname === `/api/whatsapp/conversations/${conversationA}/messages` && req.method() === 'GET') { await new Promise(resolve => setTimeout(resolve, 150)); return json({ data: [{ id: 'message-a', conversation_id: conversationA, direction: 'inbound', type: 'text', body: 'Mensagem atrasada A', created_at: new Date().toISOString() }], nextCursor: null }); }
    if (url.pathname === `/api/whatsapp/conversations/${conversationA}/messages` && req.method() === 'POST') { outgoingAStarted(); await new Promise(resolve => { releaseOutgoingA = resolve; }); return json({ id: 'message-out-a', conversation_id: conversationA, direction: 'outbound', type: 'text', body: JSON.parse(req.postData()).body, sender_user_id: user, status: 'queued', created_at: new Date().toISOString() }, 201); }
    if (url.pathname === `/api/whatsapp/conversations/${conversationB}/messages`) return json({ data: [{ id: 'message-b', conversation_id: conversationB, direction: 'inbound', type: 'text', body: 'Mensagem atual B', created_at: new Date().toISOString() }], nextCursor: null });
    throw new Error(`Unexpected ${req.method()} ${url.pathname}`);
  });

  await page.goto(`http://127.0.0.1:${server.address().port}/inbox`, { waitUntil: 'domcontentloaded', timeout: 10000 });
  await page.locator('#inbox-channel-whatsapp').click();
  const first = page.locator('.wa-conversation').filter({ hasText: 'Contato A' });
  const second = page.locator('.wa-conversation').filter({ hasText: 'Contato B' });
  await first.waitFor();
  const firstRequest = page.waitForRequest(request => request.url().includes(`/whatsapp/conversations/${conversationA}/messages`));
  await first.click();
  await firstRequest;
  await second.click();
  await page.locator('#wa-message-history').getByText('Mensagem atual B', { exact: true }).waitFor();
  await page.waitForTimeout(220);

  assert.equal(await page.locator('#wa-chat-name').textContent(), 'Contato B');
  assert.equal(await page.locator('#wa-message-history').getByText('Mensagem atrasada A', { exact: true }).count(), 0);
  assert.equal(await page.locator('#wa-message-history').getByText('Mensagem atual B', { exact: true }).count(), 1);
  assert.equal(await page.locator('#wa-signature-note').textContent(), 'Assinatura: Alex | B');
  assert.equal(await page.evaluate(() => window.__typingChannels.filter(name => name.startsWith('wa-typing-')).at(-1)), `wa-typing-${conversationB}`);

  await first.click();
  await page.locator('#wa-message-history').getByText('Mensagem atrasada A', { exact: true }).waitFor();
  await page.locator('#wa-composer-text').fill('Envio atrasado A');
  const sendRequest = page.waitForRequest(request => request.method() === 'POST' && request.url().includes(`/whatsapp/conversations/${conversationA}/messages`));
  await page.locator('#wa-send').click();
  await sendRequest;
  await outgoingAStartedPromise;
  await second.click();
  await page.locator('#wa-message-history').getByText('Mensagem atual B', { exact: true }).waitFor();
  releaseOutgoingA();
  await page.waitForTimeout(220);

  assert.equal(await page.locator('#wa-chat-name').textContent(), 'Contato B');
  assert.equal(await page.locator('#wa-message-history').getByText('Envio atrasado A', { exact: true }).count(), 0);

  await first.click();
  await page.locator('#wa-message-history').getByText('Mensagem atrasada A', { exact: true }).waitFor();
  await page.waitForFunction(() => typeof window.__releaseTypingA === 'function');
  await second.click();
  await page.locator('#wa-message-history').getByText('Mensagem atual B', { exact: true }).waitFor();
  await page.evaluate(() => window.__releaseTypingA());
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate(() => window.__typingChannels.filter(name => name.startsWith('wa-typing-')).at(-1)), `wa-typing-${conversationB}`);
  await page.evaluate(conversationId => window.__typingHandlers[`wa-typing-${conversationId}`]?.({ payload: { name: 'Contato A' } }), conversationA);
  assert.equal(await page.locator('#wa-typing').textContent(), '');
});
