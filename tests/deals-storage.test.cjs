const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storageHarness() {
  const values = new Map();
  const context = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    Blob,
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => 'deal-generated-id' },
    localStorage: {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
      key: index => [...values.keys()][index] || null,
      get length() { return values.size; },
    },
    CustomEvent: class CustomEvent { constructor(name, init = {}) { this.type = name; this.detail = init.detail; } },
    document: { dispatchEvent() {} },
    window: { location: { pathname: '/pipeline.html', href: '' }, IbexSupabase: { enabled: false } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  const Storage = context.window.IbexStorage;
  const storage = new Storage();
  storage._safePut = async () => ({ success: true });
  return storage;
}

test('creates and moves a deal while keeping the lead module untouched', async () => {
  const storage = storageHarness();
  const deal = await storage.createDeal({ title: 'Contrato anual', leadId: 'lead-1', amount: 12000, stage: 'qualified' });

  assert.equal(deal.id, 'deal-generated-id');
  assert.equal(storage.getDeals().length, 1);
  assert.equal(storage.getLeads().length, 0);

  const moved = await storage.moveDeal(deal.id, 'proposal');
  assert.equal(moved.stage, 'proposal');
  assert.equal(storage.getDealActivities(deal.id).at(0).type, 'stage_changed');
});

test('requires a reason before closing a deal as lost and removes its activities when deleted', async () => {
  const storage = storageHarness();
  const deal = await storage.createDeal({ title: 'Oportunidade', amount: 500 });

  await assert.rejects(() => storage.closeDeal(deal.id, 'lost'), /motivo/i);
  const closed = await storage.closeDeal(deal.id, 'lost', 'Sem orçamento');
  assert.equal(closed.status, 'lost');
  assert.equal(closed.lostReason, 'Sem orçamento');

  await storage.deleteDeal(deal.id);
  assert.equal(storage.getDeals().length, 0);
  assert.equal(storage.getDealActivities(deal.id).length, 0);
});
