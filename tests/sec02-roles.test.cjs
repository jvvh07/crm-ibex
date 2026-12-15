'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const tick = () => new Promise(resolve => setImmediate(resolve));
function harness({ remote = true } = {}) {
  let init, fail = false, release, paused = false, storageFailure = false;
  let context = { user: { id: 'u' }, membership: { team_id: 'A', role: 'admin' }, profile: {} };
  const events = new Map(), writes = [], toasts = [];
  const elements = new Map(['roles-matrix-wrap', 'roles-list-grid', 'roles-security-message'].map(id => [id, {
    innerHTML: '', querySelectorAll: () => [], addEventListener() {},
  }]));
  const app = { register: fn => { init = fn; }, storage: { getCurrentUser: () => ({ id: context?.user.id, teamId: context?.membership.team_id }) },
    state: { toastError: (...args) => toasts.push(args), toastSuccess: (...args) => toasts.push(args) } };
  const document = { getElementById: id => elements.get(id), addEventListener: (name, fn) => events.set(name, fn) };
  const window = { Ibex: app, IbexPermissions: { invalidate() {}, refresh: async () => {} }, IbexSupabase: { enabled: remote,
    resolveWorkspaceContext: async () => context,
    getTeamRolePermissions: async () => { const team = context.membership.team_id; if (paused) { paused = false; await new Promise(r => { release = r; }); } if (fail) throw Error('offline'); return [{ role: 'member', permission: team === 'A' ? 'crm.write' : 'crm.read' }]; },
    setTeamRolePermission: async data => { writes.push(data); if (paused) { paused = false; await new Promise(r => { release = r; }); } },
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/roles.js'), 'utf8'), { window, document, console: { info() {} }, localStorage: { getItem: () => JSON.stringify({ member: ['crm.delete'] }), setItem() { if (storageFailure) throw Error('storage unavailable'); } } });
  init(app);
  return { ctrl: app.roles, writes, elements, toasts, failStorage: () => { storageFailure = true; }, fail: () => { fail = true; }, pause: () => { paused = true; }, release: () => release(),
    role: role => { context.membership.role = role; },
    switchTeam: () => { context = { ...context, membership: { team_id: 'B', role: 'member' } }; events.get('ibex:active-team-changed')?.(); },
    logout: () => { context = null; events.get('ibex:auth-user-changed')?.(); } };
}
test('remote roles never display demo grants during loading or after load failure', async () => {
  const h = harness();
  assert.equal(h.ctrl._matrix.member?.includes('crm.delete') || false, false);
  await tick(); h.fail(); await h.ctrl._hydrate();
  assert.equal(h.ctrl._canEdit('member'), false);
  assert.equal(h.ctrl._matrix.member?.length || 0, 0);
  assert.match(h.elements.get('roles-security-message').innerHTML, /indispon|carregar/i);
});
test('role writes require loaded administrative context; admin remains immutable', async () => {
  const h = harness(); await tick();
  await assert.rejects(h.ctrl._setPermission('admin', 'crm.read', false));
  h.role('member'); await h.ctrl._hydrate();
  await assert.rejects(h.ctrl._setPermission('member', 'crm.delete', true));
  assert.equal(h.writes.length, 0);
});
test('old team hydration cannot overwrite the new team matrix', async () => {
  const h = harness(); await tick(); h.pause(); const old = h.ctrl._hydrate(); await tick();
  h.switchTeam(); await tick(); h.release(); await old;
  assert.equal(h.ctrl._teamId, 'B');
  assert.deepEqual(Array.from(h.ctrl._matrix.member), ['crm.read']);
  assert.equal(h.ctrl._canEdit('member'), false);
});
test('pending write cannot mutate new team or report completion in new context', async () => {
  const h = harness(); await tick(); h.pause();
  const pending = h.ctrl._setPermission('member', 'crm.delete', true);
  h.switchTeam(); await tick(); h.release();
  assert.equal(await pending, false);
  assert.deepEqual(Array.from(h.ctrl._matrix.member), ['crm.read']);
  assert.equal(h.writes[0].teamId, 'A');
});
test('logout clears displayed grants and disables administrative actions immediately', async () => {
  const h = harness(); await tick(); h.logout();
  assert.equal(h.ctrl._canEdit('member'), false);
  assert.equal(h.ctrl._matrix.member?.length || 0, 0);
});

test('local checkbox and bulk failure preserve committed grants and release controls', async () => {
  const h = harness({ remote: false }); h.failStorage();
  let change, click;
  h.ctrl._bindMatrixEvents({ querySelectorAll: selector => selector.includes('checkbox')
    ? [{ dataset: { roleId: 'member', permission: 'crm.delete' }, checked: false, addEventListener: (_, fn) => { change = fn; } }]
    : [{ dataset: { toggleCol: 'member' }, addEventListener: (_, fn) => { click = fn; } }] });
  await change();
  assert.deepEqual(Array.from(h.ctrl._matrix.member), ['crm.delete']);
  assert.equal(h.ctrl._busy, false);
  await click();
  assert.deepEqual(Array.from(h.ctrl._matrix.member), ['crm.delete']);
  assert.equal(h.ctrl._busy, false);
});
