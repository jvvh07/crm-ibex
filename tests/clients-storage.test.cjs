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
    crypto: { randomUUID: () => `id-${values.size + 1}` },
    localStorage: {
      getItem: key => values.get(key) || null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
      key: index => [...values.keys()][index] || null,
      get length() { return values.size; },
    },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    document: { dispatchEvent() {} },
    window: { location: { pathname: '/clients.html', href: '' }, IbexSupabase: { enabled: false } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  const storage = new context.window.IbexStorage();
  storage._safePut = async () => ({ success: true });
  return storage;
}

test('conversão repetida de um lead ganho mantém um único cliente de origem', async () => {
  const storage = storageHarness();
  storage._genId = (() => { let next = 0; return () => `client-${++next}`; })();
  const lead = {
    id: 'lead-ganho', teamId: 'team-a', fullName: 'Ana Silva', company: 'Empresa A',
    email: 'ana@empresa.test', phone: '(47) 99999-1234', cnpj: '12.345.678/0001-90',
    owner: 'owner-a', dealValue: 1200,
  };

  const created = await storage.upsertClientFromLead(lead);
  const updated = await storage.upsertClientFromLead({ ...lead, company: 'Empresa A Renovada' });

  assert.equal(created.id, updated.id);
  assert.equal(storage.getClients().length, 1);
  assert.equal(storage.getClients()[0].company, 'Empresa A Renovada');
  assert.equal(storage.getClients()[0].sourceLeadId, 'lead-ganho');
});

test('contatos iguais em equipes distintas não são tratados como clientes duplicados', async () => {
  const storage = storageHarness();
  storage._genId = (() => { let next = 0; return () => `client-${++next}`; })();

  await storage.createClient({ teamId: 'team-a', name: 'Ana', email: 'contato@empresa.test' });
  await storage.createClient({ teamId: 'team-b', name: 'Bia', email: ' CONTATO@EMPRESA.TEST ' });

  assert.equal(storage.getClients({ teamId: 'team-a' }).length, 1);
  assert.equal(storage.getClients({ teamId: 'team-b' }).length, 1);
});

test('criação manual bloqueia duplicidade normalizada por e-mail, telefone ou CNPJ', async () => {
  const storage = storageHarness();
  storage._genId = (() => { let next = 0; return () => `client-${++next}`; })();

  await storage.createClient({
    teamId: 'team-a', name: 'Ana', email: 'ana@empresa.test',
    phone: '(47) 99999-1234', cnpj: '12.345.678/0001-90',
  });

  await assert.rejects(
    storage.createClient({ teamId: 'team-a', name: 'Outra Ana', phone: '47999991234' }),
    /cliente duplicado/i,
  );
  await assert.rejects(
    storage.createClient({ teamId: 'team-a', name: 'Outra Ana', cnpj: '12345678000190' }),
    /cliente duplicado/i,
  );
  assert.equal(storage.getClients().length, 1);
});

test('mover cliente de pasta só atualiza o cache depois da escrita confirmada', async () => {
  const storage = storageHarness();
  storage._cache.clients = [{ id: 'client-a', teamId: 'team-a', name: 'Ana', folderId: null }];
  storage._cache.clientFolders = [{ id: 'folder-a', teamId: 'team-a', name: 'Ativos', position: 0 }];
  let release;
  storage._safePut = () => new Promise(resolve => { release = resolve; });

  const moving = storage.moveClientToFolder('client-a', 'folder-a');
  assert.equal(storage.getClients()[0].folderId, null);
  release({ success: true });
  await moving;
  assert.equal(storage.getClients()[0].folderId, 'folder-a');
});

test('lead ganho cria um único cliente depois da persistência e reabrir não o remove', async () => {
  const storage = storageHarness();
  storage._genId = (() => { let next = 0; return () => `generated-${++next}`; })();
  storage._cache.leads = [{
    id: 'lead-1', teamId: 'team-a', fullName: 'Ana Silva', company: 'Empresa A',
    email: 'ana@empresa.test', stage: 'proposal', dealValue: 2400,
  }];
  const calls = [];
  storage._safePut = async path => { calls.push(path); return { success: true }; };

  await storage.moveLeadStage('lead-1', 'won');
  await storage.moveLeadStage('lead-1', 'won');
  await storage.moveLeadStage('lead-1', 'negotiation');

  assert.deepEqual(calls.slice(0, 2), ['/leads/lead-1', '/clients']);
  assert.equal(storage.getClients().length, 1);
  assert.equal(storage.getClients()[0].sourceLeadId, 'lead-1');
  assert.equal(storage.getLeads()[0].stage, 'negotiation');
});

test('remover uma pasta move seus clientes sem apagar a carteira', async () => {
  const storage = storageHarness();
  storage._cache.clientFolders = [{ id: 'folder-a', teamId: 'team-a', name: 'Ativos', position: 0 }];
  storage._cache.clients = [
    { id: 'client-a', teamId: 'team-a', name: 'Ana', folderId: 'folder-a' },
    { id: 'client-b', teamId: 'team-a', name: 'Bia', folderId: 'folder-a' },
  ];
  const calls = [];
  storage._safePut = async path => { calls.push(path); return { success: true }; };

  await storage.deleteClientFolder('folder-a');

  assert.equal(storage.getClientFolders().length, 0);
  assert.equal(storage.getClients().length, 2);
  assert.deepEqual([...storage.getClients()].map(client => client.folderId), [null, null]);
  assert.deepEqual(calls, ['/clients/client-a', '/clients/client-b', '/client-folders/folder-a']);
});

test('reordenar pastas persiste posições por equipe', async () => {
  const storage = storageHarness();
  storage._cache.clientFolders = [
    { id: 'folder-a', teamId: 'team-a', name: 'Ativos', position: 0 },
    { id: 'folder-b', teamId: 'team-a', name: 'Renovações', position: 1 },
  ];
  storage._safePut = async () => ({ success: true });

  await storage.reorderClientFolders(['folder-b', 'folder-a'], { teamId: 'team-a' });

  assert.deepEqual([...storage.getClientFolders({ teamId: 'team-a' })].map(folder => folder.id), ['folder-b', 'folder-a']);
});

test('movimento em lote mantém a seleção de clientes e persiste cada mudança', async () => {
  const storage = storageHarness();
  storage._cache.clientFolders = [{ id: 'folder-b', teamId: 'team-a', name: 'Renovações', position: 0 }];
  storage._cache.clients = [
    { id: 'client-a', teamId: 'team-a', name: 'Ana', folderId: null },
    { id: 'client-b', teamId: 'team-a', name: 'Bia', folderId: null },
  ];
  const calls = [];
  storage._safePut = async path => { calls.push(path); return { success: true }; };

  await storage.moveClientsToFolder(['client-a', 'client-b'], 'folder-b');

  assert.deepEqual([...storage.getClients()].map(client => client.folderId), ['folder-b', 'folder-b']);
  assert.deepEqual(calls, ['/clients/client-a', '/clients/client-b']);
});

test('excluir cliente confirma a escrita antes de removê-lo do cache', async () => {
  const storage = storageHarness();
  storage._cache.clients = [{ id: 'client-a', teamId: 'team-a', name: 'Ana', folderId: null }];
  let release;
  storage._safePut = () => new Promise(resolve => { release = resolve; });

  const deleting = storage.deleteClient('client-a');
  assert.equal(storage.getClients().length, 1);
  release({ success: true });
  await deleting;

  assert.equal(storage.getClients().length, 0);
});
