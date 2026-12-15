'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storageHarness() {
  const values = new Map();
  const context = vm.createContext({
    console, Date, Math, JSON, Blob,
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => 'lead-generated-id' },
    localStorage: { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key), key: index => [...values.keys()][index] || null, get length() { return values.size; } },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    document: { dispatchEvent() {} },
    window: { location: { pathname: '/leads.html', href: '' }, IbexSupabase: { enabled: false } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  return new context.window.IbexStorage();
}

function stateHarness() {
  const listeners = new Map();
  const document = {
    readyState: 'loading',
    querySelector: () => null,
    addEventListener(type, listener) {
      const handlers = listeners.get(type) || [];
      handlers.push(listener);
      listeners.set(type, handlers);
    },
    removeEventListener() {},
    dispatchEvent(event) {
      (listeners.get(event.type) || []).forEach(listener => listener(event));
    },
  };
  const context = vm.createContext({
    console,
    document,
    window: {},
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/state.js'), 'utf8'), context);

  const state = Object.create(context.window.IbexStateManager.prototype);
  state._state = { leads: [{ id: 'lead-1', fullName: 'Ana' }] };
  state._set = (key, value) => { state._state[key] = value; };
  state._deriveKPIs = () => {};
  state._applyFilters = () => {};
  state._bindStorageEvents();
  return { document, state };
}

test('identifica e-mail sem diferenciar maiúsculas ou espaços', () => {
  const storage = storageHarness();
  storage._cache.leads = [{ id: 'lead-1', email: 'contato@exemplo.test', phone: '', cnpj: '', isArchived: false }];

  const duplicate = storage.findPotentialDuplicate({ email: ' CONTATO@EXEMPLO.TEST ' });

  assert.equal(duplicate.lead.id, 'lead-1');
  assert.deepEqual([...duplicate.matchedFields], ['email']);
});

test('normaliza telefone e CNPJ, ignora arquivados e exclui o próprio lead em edição', () => {
  const storage = storageHarness();
  storage._cache.leads = [
    { id: 'lead-1', email: '', phone: '(11) 99999-1234', cnpj: '12.345.678/0001-90', isArchived: false },
    { id: 'lead-archived', email: 'arquivo@exemplo.test', phone: '11999991234', cnpj: '12345678000190', isArchived: true },
  ];

  const duplicate = storage.findPotentialDuplicate({ phone: '11999991234', cnpj: '12345678000190' });
  assert.equal(duplicate.lead.id, 'lead-1');
  assert.deepEqual([...duplicate.matchedFields].sort(), ['cnpj', 'phone']);
  assert.equal(storage.findPotentialDuplicate({ phone: '11999991234' }, { excludeId: 'lead-1' }), null);
  assert.equal(storage.findPotentialDuplicate({ email: '' }), null);
});

test('o formulário decide duplicidade antes de gravar e bloqueia submit repetido', () => {
  const root = path.join(__dirname, '..');
  const leads = fs.readFileSync(path.join(root, 'js/leads.js'), 'utf8');
  const components = fs.readFileSync(path.join(root, 'js/components.js'), 'utf8');

  assert.match(components, /window\.ibexChoice/);
  assert.match(leads, /_isSavingLead/);
  assert.match(leads, /findPotentialDuplicate\(data,\s*\{\s*excludeId:\s*leadId\s*\}\)/);
  assert.match(leads, /await window\.ibexChoice\(/);
  assert.match(leads, /if\s*\(resolution\s*!==\s*'save'\)\s*return/);
});

test('duas criações concorrentes do mesmo lead compartilham uma única escrita', async () => {
  const storage = storageHarness();
  let putCalls = 0;
  let releaseWrite;
  storage._safePut = async () => {
    putCalls += 1;
    await new Promise(resolve => { releaseWrite = resolve; });
    return { success: true };
  };

  const data = { firstName: 'Ana', lastName: 'Silva', email: 'ana@empresa.test', company: 'Empresa' };
  const first = storage.createLead(data);
  const second = storage.createLead({ ...data });

  assert.equal(putCalls, 1);
  releaseWrite();
  const [created, repeated] = await Promise.all([first, second]);
  assert.equal(created.id, repeated.id);
  assert.equal(storage.getLeads().length, 1);
});

test('criações concorrentes de leads diferentes mantêm escritas independentes', async () => {
  const storage = storageHarness();
  let putCalls = 0;
  storage._genId = (() => {
    let id = 0;
    return () => `lead-${++id}`;
  })();
  storage._safePut = async () => {
    putCalls += 1;
    return { success: true };
  };

  const [ana, bia] = await Promise.all([
    storage.createLead({ firstName: 'Ana', email: 'ana@empresa.test' }),
    storage.createLead({ firstName: 'Bia', email: 'bia@empresa.test' }),
  ]);

  assert.equal(putCalls, 2);
  assert.notEqual(ana.id, bia.id);
  assert.deepEqual([...storage.getLeads()].map(lead => lead.email).sort(), ['ana@empresa.test', 'bia@empresa.test']);
});

test('uma falha de criação libera o mesmo lead para uma nova tentativa', async () => {
  const storage = storageHarness();
  let putCalls = 0;
  const data = { firstName: 'Ana', email: 'ana@empresa.test' };
  storage._safePut = async () => {
    putCalls += 1;
    throw new Error('Falha transitória');
  };

  await assert.rejects(storage.createLead(data), /Falha transitória/);

  storage._safePut = async () => {
    putCalls += 1;
    return { success: true };
  };
  await storage.createLead(data);

  assert.equal(putCalls, 2);
  assert.equal(storage.getLeads().length, 1);
});

test('o estado ignora evento de criação repetido para o mesmo lead', () => {
  const { document, state } = stateHarness();

  document.dispatchEvent({ type: 'ibex:lead:created', detail: { lead: { id: 'lead-1', fullName: 'Ana atualizada' } } });

  assert.equal(state._state.leads.length, 1);
  assert.equal(state._state.leads[0].fullName, 'Ana atualizada');
});

test('trocar equipe substitui leads e limpa seleção e modal da equipe anterior', () => {
  const { document, state } = stateHarness();
  state._state.ui = { activeModal: 'lead-create', activeLead: 'lead-1', selectedLeads: new Set(['lead-1']) };
  state._state.activities = [{ id: 'act-l-old', meta: 'Lead da equipe A' }];
  state._storage = { getLeads: () => [], getCurrentUser: () => ({ teamId: 'B' }), getActivities: () => [] };
  state._notify = () => {};
  state.closeModal = () => { state._state.ui.activeModal = null; };
  state.closeSearch = () => {};
  document.dispatchEvent({ type: 'ibex:active-records-updated', detail: { contextChanged: true } });
  assert.equal(state._state.leads.length, 0);
  assert.equal(state._state.ui.selectedLeads.size, 0);
  assert.equal(state._state.ui.activeLead, null);
  assert.equal(state._state.ui.activeModal, null);
  assert.equal(state._state.currentUser.teamId, 'B');
  assert.equal(state._state.activities.length, 0);
});

test('exclusão de lead não mostra sucesso enquanto a persistência está pendente ou falha', async () => {
  const { state } = stateHarness();
  let fail, successes = 0;
  state._storage = {
    getLeadById: () => ({ id: 'lead-1', fullName: 'Test' }),
    deleteLead: () => new Promise((resolve, reject) => { fail = reject; }),
  };
  state._state.ui = { activeLead: 'lead-1' };
  state.toastSuccess = () => { successes++; };
  state.setActiveLead = id => { state._state.ui.activeLead = id; };
  const removing = state.deleteLead('lead-1');
  const rejected = assert.rejects(removing, /unauthorized/);
  fail(new Error('unauthorized'));
  await rejected;
  assert.equal(successes, 0);
  assert.equal(state._state.ui.activeLead, 'lead-1');
});
