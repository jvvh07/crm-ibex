/**
 * Smoke test destrutivo somente para os dados temporários que ele próprio cria.
 * Valida RLS/RBAC no projeto Supabase real e limpa equipes/usuários no finally.
 * Execute: npm run test:rls (dentro de backend/, com ../.env configurado).
 */
'use strict';

const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const baseUrl = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function isPlaceholder(value) {
  return !value || /seu[-_]|your[-_]|change[-_]?me|placeholder|exemplo|replace[-_]?me/i.test(value);
}

if (isPlaceholder(baseUrl) || isPlaceholder(publishableKey) || isPlaceholder(serviceKey)) {
  console.error('Smoke test não executado: configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY e SUPABASE_SERVICE_ROLE_KEY no .env.');
  process.exitCode = 2;
  return;
}

async function request(path, { method = 'GET', token = publishableKey, apikey = publishableKey, body, rawBody, contentType, prefer, allowFailure = false } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      apikey,
      Authorization: `Bearer ${token}`,
      ...(contentType ? { 'Content-Type': contentType } : body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: rawBody === undefined ? (body === undefined ? undefined : JSON.stringify(body)) : rawBody,
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!allowFailure && !response.ok) {
    const error = new Error(`${method} ${path} falhou (${response.status}): ${typeof data === 'string' ? data : JSON.stringify(data)}`);
    error.status = response.status;
    throw error;
  }
  return { ok: response.ok, status: response.status, data };
}

const serviceRequest = (path, options = {}) => request(path, { ...options, token: serviceKey, apikey: serviceKey });
const userRequest = (accessToken, path, options = {}) => request(path, { ...options, token: accessToken });

async function createUser(label, runId, password) {
  const email = `ibex-smoke-${label}-${runId}@example.invalid`;
  const result = await serviceRequest('/auth/v1/admin/users', {
    method: 'POST',
    body: { email, password, email_confirm: true, user_metadata: { full_name: `Smoke ${label}` } },
  });
  return { id: result.data.id, email, password };
}

async function signIn(user) {
  const result = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email: user.email, password: user.password },
  });
  assert.ok(result.data.access_token, `Sessão não criada para ${user.email}`);
  return result.data.access_token;
}

async function createTeam(token, name, slug) {
  const result = await userRequest(token, '/rest/v1/rpc/create_team', {
    method: 'POST', body: { p_name: name, p_slug: slug },
  });
  const team = Array.isArray(result.data) ? result.data[0] : result.data;
  assert.ok(team?.id, `Equipe ${name} não foi criada`);
  return team;
}

async function main() {
  const runId = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const password = `Smoke-${crypto.randomBytes(12).toString('base64url')}!9`;
  const users = [];
  const teamIds = [];
  const mediaPaths = [];
  const checks = [];
  const pass = (name) => { checks.push(name); console.log(`✓ ${name}`); };

  try {
    const admin = await createUser('admin', runId, password); users.push(admin);
    const manager = await createUser('manager', runId, password); users.push(manager);
    const member = await createUser('member', runId, password); users.push(member);
    const outsider = await createUser('outsider', runId, password); users.push(outsider);
    const [adminToken, managerToken, memberToken, outsiderToken] = await Promise.all(users.map(signIn));

    const teamA = await createTeam(adminToken, 'Smoke Tenant A', `smoke-a-${runId}`); teamIds.push(teamA.id);
    const teamB = await createTeam(outsiderToken, 'Smoke Tenant B', `smoke-b-${runId}`); teamIds.push(teamB.id);
    pass('workspaces temporários criados');

    await serviceRequest('/rest/v1/team_members?on_conflict=team_id,user_id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [
        { team_id: teamA.id, user_id: manager.id, role: 'manager', status: 'active' },
        { team_id: teamA.id, user_id: member.id, role: 'member', status: 'active' },
      ],
    });

    const leadId = crypto.randomUUID();
    await userRequest(adminToken, '/rest/v1/leads', {
      method: 'POST', prefer: 'return=minimal',
      body: { id: leadId, team_id: teamA.id, full_name: 'Lead Smoke Tenant A', owner_id: admin.id },
    });
    pass('Admin cria Lead dentro da própria equipe');

    const outsiderRead = await userRequest(outsiderToken, `/rest/v1/leads?id=eq.${leadId}&select=id`);
    assert.deepEqual(outsiderRead.data, [], 'Usuário externo conseguiu ler Lead de outro tenant');
    pass('tenant B não lê dados do tenant A');

    const outsiderWrite = await userRequest(outsiderToken, '/rest/v1/leads', {
      method: 'POST', body: { team_id: teamA.id, full_name: 'Tentativa cross-tenant' }, allowFailure: true,
    });
    assert.equal(outsiderWrite.ok, false, 'Usuário externo conseguiu gravar em outro tenant');
    pass('tenant B não grava dados no tenant A');

    for (const [label, token] of [['Gerente', managerToken], ['Membro', memberToken]]) {
      const ownRead = await userRequest(token, `/rest/v1/leads?id=eq.${leadId}&select=id`);
      assert.equal(ownRead.data?.[0]?.id, leadId, `${label} não conseguiu ler a própria equipe`);
      pass(`${label} lê dados autorizados da própria equipe`);
    }

    const escalation = await userRequest(managerToken, `/rest/v1/team_members?team_id=eq.${teamA.id}&user_id=eq.${manager.id}`, {
      method: 'PATCH', body: { role: 'admin' }, allowFailure: true,
    });
    assert.equal(escalation.ok, false, 'Gerente conseguiu promover a si mesmo via REST');
    pass('Gerente não consegue escalar o próprio papel via REST');

    const rbacChange = await userRequest(managerToken, '/rest/v1/rpc/set_team_role_permission', {
      method: 'POST', body: { p_team_id: teamA.id, p_role: 'member', p_permission: 'audit.read', p_enabled: true }, allowFailure: true,
    });
    assert.equal(rbacChange.ok, false, 'Gerente conseguiu alterar a matriz RBAC');
    pass('somente Admin altera a matriz RBAC');

    await userRequest(adminToken, '/rest/v1/rpc/set_team_role_permission', {
      method: 'POST', body: { p_team_id: teamA.id, p_role: 'member', p_permission: 'crm.write', p_enabled: false },
    });
    const blockedMemberWrite = await userRequest(memberToken, '/rest/v1/leads', {
      method: 'POST', body: { team_id: teamA.id, full_name: 'Escrita revogada' }, allowFailure: true,
    });
    assert.equal(blockedMemberWrite.ok, false, 'Membro gravou mesmo após revogação de crm.write');
    pass('revogação RBAC bloqueia escrita imediatamente');

    const audit = await userRequest(adminToken, `/rest/v1/audit_logs?team_id=eq.${teamA.id}&action=eq.rbac.permission.updated&select=id&limit=1`);
    assert.ok(Array.isArray(audit.data) && audit.data.length === 1, 'Alteração RBAC não gerou auditoria');
    pass('alteração RBAC gera log de auditoria');

    // WhatsApp migration 018 must be applied before running this live smoke.
    const waSales = crypto.randomUUID();
    const waSupport = crypto.randomUUID();
    const waConnection = crypto.randomUUID();
    const waConversation = crypto.randomUUID();
    await serviceRequest('/rest/v1/whatsapp_teams', {
      method: 'POST', body: [
        { id: waSales, team_id: teamA.id, name: 'Smoke WhatsApp Sales' },
        { id: waSupport, team_id: teamA.id, name: 'Smoke WhatsApp Support' },
      ],
    });
    await serviceRequest('/rest/v1/whatsapp_team_members', {
      method: 'POST', body: { team_id: teamA.id, whatsapp_team_id: waSales, user_id: member.id },
    });
    await serviceRequest('/rest/v1/whatsapp_connections', {
      method: 'POST', body: { id: waConnection, team_id: teamA.id, whatsapp_team_id: waSales, kind: 'shared', display_name: 'Smoke' },
    });
    await serviceRequest('/rest/v1/whatsapp_conversations', {
      method: 'POST', body: { id: waConversation, team_id: teamA.id, whatsapp_team_id: waSales, connection_id: waConnection, remote_jid: '5511000000000@s.whatsapp.net' },
    });
    const waReadPath = `/rest/v1/whatsapp_conversations?id=eq.${waConversation}&select=id`;
    assert.equal((await userRequest(memberToken, waReadPath)).data?.[0]?.id, waConversation);
    assert.deepEqual((await userRequest(outsiderToken, waReadPath)).data, []);
    assert.deepEqual((await userRequest(managerToken, waReadPath)).data, []);
    assert.deepEqual((await userRequest(memberToken, `/rest/v1/whatsapp_teams?id=eq.${waSupport}&select=id`)).data, []);
    pass('WhatsApp isola tenants e equipes, inclusive gerente sem associação');

    const enqueueBody = { p_conversation_id: waConversation, p_type: 'text', p_body: 'Temporary database smoke only', p_attachment: null, p_idempotency_key: `smoke-${runId}` };
    // No provider connection is started; queued records are deleted in finally.
    const queued = await userRequest(memberToken, '/rest/v1/rpc/enqueue_whatsapp_message', { method: 'POST', body: enqueueBody });
    const replay = await userRequest(memberToken, '/rest/v1/rpc/enqueue_whatsapp_message', { method: 'POST', body: enqueueBody });
    const row = result => Array.isArray(result.data) ? result.data[0] : result.data;
    assert.equal(row(queued).id, row(replay).id);
    const nonMemberSend = await userRequest(managerToken, '/rest/v1/rpc/enqueue_whatsapp_message', { method: 'POST', body: { ...enqueueBody, p_idempotency_key: `denied-${runId}` }, allowFailure: true });
    assert.equal(nonMemberSend.ok, false);
    pass('WhatsApp enfileira idempotentemente e impede envio por não membro');

    const mediaPath = `${teamA.id}/${waConversation}/${member.id}/smoke.txt`;
    mediaPaths.push(mediaPath);
    await serviceRequest(`/storage/v1/object/whatsapp-media/${mediaPath}`, { method: 'POST', rawBody: 'temporary smoke fixture', contentType: 'text/plain' });
    const signPath = `/storage/v1/object/sign/whatsapp-media/${mediaPath}`;
    assert.equal((await userRequest(memberToken, signPath, { method: 'POST', body: { expiresIn: 30 } })).ok, true);
    for (const token of [managerToken, outsiderToken]) {
      const signed = await userRequest(token, signPath, { method: 'POST', body: { expiresIn: 30 }, allowFailure: true });
      assert.equal(signed.ok, false, 'Mídia privada assinada sem associação autorizada');
    }
    pass('WhatsApp nega assinatura de mídia a outros tenants e não membros');

    await serviceRequest('/rest/v1/whatsapp_team_members', {
      method: 'POST', body: { team_id: teamA.id, whatsapp_team_id: waSales, user_id: manager.id },
    });
    const personalCreate = await userRequest(memberToken, '/rest/v1/whatsapp_connections', {
      method: 'POST', prefer: 'return=representation',
      body: { team_id: teamA.id, whatsapp_team_id: waSales, kind: 'personal', owner_user_id: member.id, display_name: 'Owner only' },
    });
    const personalConnection = personalCreate.data?.[0]?.id;
    assert.ok(personalConnection, 'Proprietário não criou conexão pessoal');
    const ownerEdit = await userRequest(memberToken, `/rest/v1/whatsapp_connections?id=eq.${personalConnection}`, {
      method: 'PATCH', prefer: 'return=representation', body: { display_name: 'Edited by owner' },
    });
    assert.equal(ownerEdit.data?.[0]?.display_name, 'Edited by owner');
    const otherEdit = await userRequest(managerToken, `/rest/v1/whatsapp_connections?id=eq.${personalConnection}`, {
      method: 'PATCH', prefer: 'return=representation', body: { display_name: 'Forbidden edit' },
    });
    assert.deepEqual(otherEdit.data, [], 'Outro membro da equipe alterou conexão pessoal');
    pass('proprietário comum administra conexão pessoal; outro membro não altera');

    await userRequest(adminToken, '/rest/v1/rpc/set_team_role_permission', {
      method: 'POST', body: { p_team_id: teamA.id, p_role: 'member', p_permission: 'whatsapp.send', p_enabled: false },
    });
    for (const patch of [{ lead_id: leadId }, { unread_count: 7 }]) {
      const result = await userRequest(memberToken, `/rest/v1/whatsapp_conversations?id=eq.${waConversation}`, {
        method: 'PATCH', prefer: 'return=representation', body: patch,
      });
      assert.deepEqual(result.data, [], 'Usuário somente leitura alterou conversa');
    }
    const unchangedConversation = await serviceRequest(`/rest/v1/whatsapp_conversations?id=eq.${waConversation}&select=lead_id,unread_count`);
    assert.equal(unchangedConversation.data?.[0]?.lead_id, null);
    assert.equal(unchangedConversation.data?.[0]?.unread_count, 0);
    pass('usuário somente leitura não altera Lead nem contador de não lidas');
    const revokedSend = await userRequest(memberToken, '/rest/v1/rpc/enqueue_whatsapp_message', {
      method: 'POST', body: { ...enqueueBody, p_idempotency_key: `revoked-${runId}` }, allowFailure: true,
    });
    assert.equal(revokedSend.ok, false);
    await userRequest(adminToken, '/rest/v1/rpc/set_team_role_permission', {
      method: 'POST', body: { p_team_id: teamA.id, p_role: 'member', p_permission: 'whatsapp.read', p_enabled: false },
    });
    assert.deepEqual((await userRequest(memberToken, waReadPath)).data, []);
    assert.equal((await userRequest(memberToken, signPath, { method: 'POST', body: { expiresIn: 30 }, allowFailure: true })).ok, false);
    pass('WhatsApp revoga leitura, envio e novas URLs assinadas na mesma sessão');

    console.log(`\n${checks.length}/${checks.length} verificações aprovadas.`);
  } finally {
    if (mediaPaths.length) {
      await serviceRequest('/storage/v1/object/whatsapp-media', { method: 'DELETE', body: { prefixes: mediaPaths }, allowFailure: true });
    }
    if (teamIds.length) {
      await serviceRequest(`/rest/v1/teams?id=in.(${teamIds.join(',')})`, { method: 'DELETE', allowFailure: true });
    }
    for (const user of users.reverse()) {
      await serviceRequest(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE', allowFailure: true });
    }
    if (users.length || teamIds.length) console.log('Limpeza dos dados temporários concluída.');
  }
}

main().catch(error => {
  console.error(`Smoke test RLS falhou: ${error.message}`);
  process.exitCode = 1;
});
