'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function harness({ remote = true } = {}) {
  let user = { id: 'user', teamId: 'A', role: 'member' };
  let context = { user: { id: 'user' }, profile: {}, membership: { team_id: 'A', role: 'member' } };
  let failure = false, release, pause = false;
  const grants = new Set(['crm.read']), calls = [], events = new Map();
  const local = new Map([['ibex_role_permissions_v1', JSON.stringify({ member: ['Excluir Leads'], admin: ['Excluir Leads'] })]]);
  const document = { addEventListener(type, fn) { const a = events.get(type) || []; a.push(fn); events.set(type, a); }, dispatchEvent(e) { for (const fn of events.get(e.type) || []) fn(e); } };
  const window = { Ibex: { storage: { getCurrentUser: () => user } }, IbexSupabase: { enabled: remote,
    resolveWorkspaceContext: async () => context,
    getClient: async () => ({ rpc: async (name, args) => {
      calls.push({ name, ...args });
      const data = grants.has(args.p_permission);
      if (pause) { pause = false; await new Promise(resolve => { release = resolve; }); }
      return { data, error: failure ? { message: 'offline' } : null };
    } }),
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/permissions-data.js'), 'utf8'), {
    window, document, console, localStorage: { getItem: k => local.get(k) || null, setItem: (k, v) => local.set(k, v) },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  });
  return { window, document, calls, grants, local, api: window.IbexPermissions,
    noUser() { user = null; context = null; },
    breakUser() { window.Ibex.storage.getCurrentUser = () => { throw new Error('unavailable'); }; },
    role(value) { user.role = value; context.membership.role = value; },
    fail() { failure = true; },
    defer() { pause = true; }, release() { release(); },
    switchTeam() { user = { ...user, teamId: 'B' }; context = { ...context, membership: { team_id: 'B', role: user.role } }; document.dispatchEvent({ type: 'ibex:active-team-changed' }); },
  };
}

test('missing user, missing role and exceptions never grant administrator permissions', () => {
  const h = harness({ remote: false }); h.noUser();
  assert.equal(h.window.can('Excluir Leads'), false);
  h.breakUser(); assert.equal(h.window.can('Excluir Leads'), false);
});
test('remote mode denies while loading and ignores forged local matrices and role arguments', async () => {
  const h = harness();
  assert.equal(h.window.can('Excluir Leads'), false);
  await h.api.refresh();
  assert.equal(h.window.can('Visualizar Leads'), true);
  assert.equal(h.window.can('crm.read'), true);
  assert.equal(h.window.can('Excluir Leads'), false);
  assert.equal(h.api.can('admin', 'Excluir Leads'), false);
  assert.equal(h.api.saveMatrix({ member: ['Excluir Leads'] }), false);
  assert.equal(h.window.can('Excluir Leads'), false);
  assert.ok(h.calls.every(call => call.name === 'has_team_permission' && call.p_team_id === 'A'));
});
test('actual server grants permit member actions without promoting the role', async () => {
  const h = harness(); h.grants.add('crm.write'); h.grants.add('crm.delete');
  await h.api.refresh();
  assert.equal(h.window.can('Editar Leads'), true);
  assert.equal(h.window.can('Excluir Leads'), true);
  assert.equal(h.window.can('Gerenciar Papéis'), false);
  assert.equal(h.window.can('does.not.exist'), false);
});
test('failed remote refresh revokes old grants and exposes unavailable status', async () => {
  const h = harness(); await h.api.refresh(); h.fail(); await h.api.refresh();
  assert.equal(h.window.can('Visualizar Leads'), false);
  assert.equal(h.api.getStatus(), 'error');
});
test('late permissions from team A cannot grant access in B', async () => {
  const h = harness(); h.defer(); const pending = h.api.refresh();
  await new Promise(resolve => setImmediate(resolve));
  h.grants.clear(); h.switchTeam(); h.release(); await pending;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.window.can('Visualizar Leads'), false);
});
test('logout invalidates grants immediately', async () => {
  const h = harness(); await h.api.refresh(); h.noUser();
  h.document.dispatchEvent({ type: 'ibex:auth-user-changed' });
  assert.equal(h.window.can('Visualizar Leads'), false);
});
test('a missing local role never falls back to admin', () => {
  const h = harness({ remote: false }); h.role(undefined);
  assert.equal(h.window.can('Excluir Leads'), false);
});
test('explicit legacy roles keep local-only UI permissions', () => {
  const h = harness({ remote: false }); h.role('member');
  assert.equal(h.window.can('Excluir Leads'), true);
  assert.equal(h.window.can('unknown'), false);
});
