'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { installWhatsappRoutes } = require('./routes');
const CONVERSATION = '33333333-3333-4333-8333-333333333333';
const CONNECTION = '44444444-4444-4444-8444-444444444444';

async function appWith(overrides = {}) {
  const calls = [];
  const repository = {
    listTeams: async () => [{ id: 'wt1' }], createTeam: async body => ({ id: 'wt2', ...body }),
    listConnections: async () => [], createConnection: async body => ({ id: 'c1', ...body }), deleteConnection: async id => calls.push(['delete', id]),
    connectionStatus: async id => ({ id, status: 'connected' }), requestConnectionAction: async (id, action, payload) => ({ id: 'cmd1', connection_id: id, action, payload }),
    listConversations: async query => ({ data: [{ id: CONVERSATION }], nextCursor: query.cursor ? null : 'next' }),
    listMessages: async () => ({ data: [], nextCursor: null }), claim: async id => ({ id }), assign: async (id, userId) => ({ id, assigned_user_id: userId }),
    setStatus: async (id, status) => ({ id, status }), markRead: async id => ({ id, unread_count: 0 }), linkLead: async (id, leadId) => ({ id, lead_id: leadId }),
    enqueue: async (id, body) => ({ id: 'm1', conversation_id: id, ...body }), prepareUpload:async(id,userId,meta)=>({storagePath:`team/${id}/${userId}/file.${meta.extension}`,token:'signed',bucket:'whatsapp-media'}),attachmentUrl:async()=>({url:'https://signed.test/file',expiresIn:300}),
    listMembers: async () => [], addMember: async body => body, removeMember: async () => {}, listSignatures: async () => [], upsertSignature: async body => body,
    ...overrides.repository
  };
  const permissions = [];
  const authenticate = async (req, { permission }) => {
    permissions.push(permission);
    if (!req.headers.authorization) throw Object.assign(new Error('Sessão necessária.'), { status: 401 });
    return { userId: 'u1', teamId: '11111111-1111-4111-8111-111111111111', db: {} };
  };
  const app = express(); app.use(express.json({ limit: '32kb' }));
  const routeOptions = { authenticate, repositoryFactory: () => repository };
  if (!overrides.durableCommands) routeOptions.sessions = overrides.sessions || { connect: async id => ({ status: 'qr', id }), disconnect: async () => ({ status: 'disconnected' }), status: () => ({ status: 'connected' }) };
  installWhatsappRoutes(app, routeOptions);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)), permissions, calls };
}

async function request(ctx, path, init = {}) {
  return fetch(ctx.base + path, { ...init, headers: { authorization: 'Bearer test', 'x-ibex-team-id': '11111111-1111-4111-8111-111111111111', 'content-type': 'application/json', ...(init.headers || {}) } });
}

test('requires bearer auth and maps endpoints to least privilege', async t => {
  const ctx = await appWith(); t.after(ctx.close);
  const denied = await fetch(ctx.base + '/api/whatsapp/teams', { headers: { 'x-ibex-team-id': '11111111-1111-4111-8111-111111111111' } });
  assert.equal(denied.status, 401);
  assert.equal((await request(ctx, '/api/whatsapp/teams')).status, 200);
  assert.equal((await request(ctx, '/api/whatsapp/conversations')).status, 200);
  assert.equal((await request(ctx, `/api/whatsapp/conversations/${CONVERSATION}/messages`, { method: 'POST', body: JSON.stringify({ type: 'text', body: 'Oi', idempotencyKey: 'k1' }) })).status, 201);
  assert.deepEqual(ctx.permissions.slice(-3), ['whatsapp.read', 'whatsapp.read', 'whatsapp.send']);
});

test('validates message payload and bounded cursor pagination', async t => {
  const ctx = await appWith(); t.after(ctx.close);
  assert.equal((await request(ctx, '/api/whatsapp/conversations?limit=500')).status, 400);
  assert.equal((await request(ctx, `/api/whatsapp/conversations/${CONVERSATION}/messages`, { method: 'POST', body: JSON.stringify({ type: 'text', body: '', idempotencyKey: '' }) })).status, 400);
  const ok = await request(ctx, '/api/whatsapp/conversations?limit=20');
  assert.equal(ok.status, 200); assert.equal((await ok.json()).nextCursor, 'next');
});

test('validates media before creating a private signed upload target',async t=>{const ctx=await appWith();t.after(ctx.close);const bad=await request(ctx,`/api/whatsapp/conversations/${CONVERSATION}/media/upload`,{method:'POST',body:JSON.stringify({type:'image',mimeType:'application/pdf',size:10,fileName:'x.pdf'})});assert.equal(bad.status,400);const ok=await request(ctx,`/api/whatsapp/conversations/${CONVERSATION}/media/upload`,{method:'POST',body:JSON.stringify({type:'image',mimeType:'image/png',size:10,fileName:'x.png'})});assert.equal(ok.status,201);assert.equal((await ok.json()).bucket,'whatsapp-media');});

test('claim, transfer, connection management and status use assigned permissions', async t => {
  const ctx = await appWith(); t.after(ctx.close);
  assert.equal((await request(ctx, `/api/whatsapp/conversations/${CONVERSATION}/claim`, { method: 'POST' })).status, 200);
  assert.equal((await request(ctx, `/api/whatsapp/conversations/${CONVERSATION}/assign`, { method: 'POST', body: JSON.stringify({ userId: '22222222-2222-4222-8222-222222222222' }) })).status, 200);
  assert.equal((await request(ctx, `/api/whatsapp/connections/${CONNECTION}/connect`, { method: 'POST' })).status, 202);
  assert.deepEqual(ctx.permissions.slice(-3), ['whatsapp.assign', 'whatsapp.assign', 'whatsapp.manage']);
});

test('separate API queues durable connection commands when worker is not in process', async t => {
  const ctx = await appWith({ durableCommands: true }); t.after(ctx.close);
  const response = await request(ctx, `/api/whatsapp/connections/${CONNECTION}/connect`, { method: 'POST' });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).action, 'connect');
  assert.equal((await request(ctx, `/api/whatsapp/connections/${CONNECTION}/status`)).status, 200);
  const removed = await request(ctx, `/api/whatsapp/connections/${CONNECTION}`, { method: 'DELETE' });
  assert.equal(removed.status, 202); assert.equal((await removed.json()).action, 'delete');
});
