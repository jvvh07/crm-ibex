'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

// Execute the deployed handler with external Supabase and email boundaries stubbed.
async function invoke({ permission = true, permissionError = null, sendError = null, body = { leadId: 'lead-a', subject: 'Olá', message: 'Oi' }, teamId = 'team-a', userId = 'user-a' } = {}) {
  const logs = [];
  const sentInputs = [];
  let sends = 0;
  let handler;
  const source = fs.readFileSync(path.join(__dirname, '../../supabase/functions/send-followup/index.ts'), 'utf8')
    .replace(/^import .*;\s*$/gm, '')
    .replace('let input: Record<string, string>;', 'let input;')
    .replace(/Deno\.env\.get\(([^)]+)\)!/g, 'Deno.env.get($1)');
  const userClient = {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'lead-a', team_id: teamId, full_name: 'Lead', email: 'lead@example.com' }, error: null }) }) }), insert: async (value) => { logs.push({ client: 'user', value }); return { error: null }; } }),
    rpc: async (name, args) => {
      assert.equal(name, 'has_team_permission');
      assert.equal(args.p_team_id, teamId);
      assert.equal(args.p_permission, 'crm.write');
      return { data: permission, error: permissionError };
    },
  };
  const serviceClient = { from: () => ({ insert: async (value) => { logs.push({ client: 'service', value }); return { error: null }; } }) };
  const env = { SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  vm.runInNewContext(source, {
    Deno: { env: { get: (name) => env[name] }, serve: (fn) => { handler = fn; } },
    createClient: (_url, key) => key === 'service' ? serviceClient : userClient,
    sendFollowUp: async (input) => { sends++; sentInputs.push(input); if (sendError) throw new Error('transport failed'); return { id: 'provider-1', idempotencyKey: input.idempotencyKey }; },
    Response, Request, crypto: webcrypto, TextEncoder, console,
  });
  const response = await handler(new Request('https://example.test', { method: 'POST', body: JSON.stringify(body) }));
  return { response, logs, sends, sentInputs };
}

test('usuário sem crm.write não envia e-mail nem grava log', async () => {
  const result = await invoke({ permission: false });
  assert.equal(result.response.status, 403);
  assert.equal(result.sends, 0);
  assert.equal(result.logs.length, 0);
});

test('falha ao verificar permissão bloqueia envio', async () => {
  const result = await invoke({ permissionError: { message: 'unavailable' } });
  assert.equal(result.response.status, 503);
  assert.equal(result.sends, 0);
});

test('envio autorizado registra resultado pelo servidor com identidade do usuário', async () => {
  const result = await invoke();
  assert.equal(result.response.status, 202);
  assert.equal(result.sends, 1);
  assert.equal(result.logs.length, 1);
  assert.equal(result.logs[0].client, 'service');
  assert.equal(result.logs[0].value.sent_by, 'user-a');
  assert.equal(result.logs[0].value.team_id, 'team-a');
  assert.equal(result.logs[0].value.status, 'sent');
});

test('erro no envio é registrado pelo servidor com identidade do usuário', async () => {
  const result = await invoke({ sendError: true });
  assert.equal(result.response.status, 502);
  assert.equal(result.logs[0].client, 'service');
  assert.equal(result.logs[0].value.sent_by, 'user-a');
  assert.equal(result.logs[0].value.status, 'failed');
});

test('entrada JSON inválida ou com campos não textuais não dispara envio', async () => {
  for (const body of [null, [], { leadId: 'lead-a', subject: {}, message: 'oi' }, { leadId: 'lead-a', subject: 'Oi', message: 'oi', idempotencyKey: {} }]) {
    const result = await invoke({ body });
    assert.equal(result.response.status, 400);
    assert.equal(result.sends, 0);
  }
});

test('chave de repetição é estável por equipe e usuário, mas isolada entre equipes e usuários', async () => {
  const body = { leadId: 'lead-a', subject: 'Oi', message: 'oi', idempotencyKey: 'mesma-chave' };
  const a = await invoke({ body });
  const retry = await invoke({ body });
  const otherTeam = await invoke({ body, teamId: 'team-b' });
  const otherUser = await invoke({ body, userId: 'user-b' });
  assert.equal(a.sentInputs[0].idempotencyKey, retry.sentInputs[0].idempotencyKey);
  assert.notEqual(a.sentInputs[0].idempotencyKey, otherTeam.sentInputs[0].idempotencyKey);
  assert.notEqual(a.sentInputs[0].idempotencyKey, otherUser.sentInputs[0].idempotencyKey);
});
