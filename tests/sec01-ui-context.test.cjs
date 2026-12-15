'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, name) {
  const listeners = new Map();
  const document = {
    querySelectorAll: () => [],
    getElementById: () => null, addEventListener(type, fn) { (listeners.get(type) || (listeners.set(type, []), listeners.get(type))).push(fn); },
    dispatchEvent(event) { for (const fn of listeners.get(event.type) || []) fn(event); },
  };
  const window = { Ibex: { register() {} }, location: {} };
  const ctx = vm.createContext({ window, document, console,
    FormData: class { constructor(form) { this.values = form.values; } get(key) { return this.values[key]; } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8') + `\nthis.Controller = ${name};`, ctx);
  return { controller: Object.create(ctx.Controller.prototype), document, window };
}

for (const fails of [false, true]) {
  test(`stale transfer history ${fails ? 'error' : 'success'} cannot overwrite another lead`, async () => {
    const h = load('leads.js', 'LeadsPageController');
    const target = { innerHTML: '', textContent: '' };
    h.document.getElementById = () => target;
    let version = 0, finish;
    h.controller._storage = { captureActiveRecordScope() { const original = version; return () => { if (original !== version) throw new Error('Changed team'); }; } };
    h.window.IbexSupabase = { enabled: true, getLeadTransfers: () => new Promise((resolve, reject) => { finish = fails ? reject : resolve; }) };
    h.controller._activeLeadId = 'lead-A';
    const pending = h.controller._renderTransferHistory('lead-A');
    version++;
    h.controller._activeLeadId = 'lead-B';
    target.innerHTML = 'History B'; target.textContent = 'History B';
    finish(fails ? new Error('Network error') : []);
    await pending;
    assert.equal(target.innerHTML, 'History B'); assert.equal(target.textContent, 'History B');
  });
}

test('current transfer history still renders empty and error feedback', async () => {
  const h = load('leads.js', 'LeadsPageController');
  const target = { innerHTML: '', textContent: '' };
  h.document.getElementById = () => target;
  h.controller._storage = { captureActiveRecordScope: () => () => {} };
  h.controller._activeLeadId = 'lead-A';
  h.window.IbexSupabase = { enabled: true, getLeadTransfers: async () => [] };
  await h.controller._renderTransferHistory('lead-A');
  assert.equal(target.innerHTML, 'Nenhuma passagem registrada.');
  h.window.IbexSupabase.getLeadTransfers = async () => { throw new Error('Network error'); };
  await h.controller._renderTransferHistory('lead-A');
  assert.equal(target.textContent, 'Não foi possível carregar o histórico.');
});

for (const [file, name] of [['leads.js', 'LeadsPageController'], ['pipeline.js', 'PipelineController'], ['ui.js', 'IbexUI']]) {
  test(`${file}: pending duplicate confirmation cannot save into another team`, async () => {
    const h = load(file, name); let version = 0, release, writes = 0;
    const errors = [];
    const storage = {
      captureActiveRecordScope() { const original = version; return () => { if (original !== version) throw new Error('A equipe mudou'); }; },
      createLead: async () => { writes++; },
      findPotentialDuplicate: () => ({ lead: { id: 'old-lead' }, matchedFields: ['email'] }),
    };
    const c = h.controller;
    c._storage = c._store = storage;
    c._state = { createLead: storage.createLead, toastSuccess() {}, closeModal() {}, toastError: (...args) => errors.push(args) };
    c._closeModal = () => {};
    c._resolvePotentialDuplicate = () => new Promise(resolve => { release = resolve; });
    h.window.ibexChoice = c._resolvePotentialDuplicate;
    const form = { querySelector: () => null, values: { firstName: 'Ana', lastName: 'Silva', email: 'a@test.invalid', company: 'A' } };
    const saving = file === 'ui.js' ? c._handleLeadCreate(form) : c._handleLeadSave(form);
    version++; release('save'); await saving;
    assert.equal(writes, 0);
    assert.equal(errors.length, 1);
  });
}

for (const [file, name] of [['leads.js', 'LeadsPageController'], ['pipeline.js', 'PipelineController'], ['clients.js', 'ClientsController']]) {
  test(`${file}: team change clears the old selection/details and refreshes rendered records`, () => {
    const { controller: c, document } = load(file, name);
    let refreshed = 0, closed = 0;
    c._selectedIds = c._selectedClientIds = new Set(['old']);
    c._dragLeadId = c._draggedClientId = 'old';
    c._closeModal = c._closeDrawer = c._closeDetail = () => { closed++; };
    c._refresh = c._render = () => { refreshed++; };
    // Exercise actual event registration while replacing unrelated DOM setup.
    for (const method of ['_loadData', '_populateOwnerFilter', '_bindFilters', '_enhanceFilterSelects', '_bindTableHeaders', '_bindViewToggle', '_bindBulkActions', '_bindModal', '_bindDrawer', '_bindNewLeadBtn', '_bindKeyboard', '_applyFilters', '_renderBoard', '_bindPageControls', '_loadViewPreference']) c[method] = () => {};
    if (file === 'clients.js') c._bindEvents(); else c._init();
    refreshed = 0;
    document.dispatchEvent({ type: 'ibex:active-records-updated', detail: { contextChanged: true } });
    assert.equal(refreshed, 1); assert.ok(closed > 0);
    if (file === 'pipeline.js') assert.equal(c._dragLeadId, null);
    else assert.equal((file === 'clients.js' ? c._selectedClientIds : c._selectedIds).size, 0);
  });
}
