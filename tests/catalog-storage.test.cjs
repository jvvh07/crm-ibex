const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function storageHarness() {
  const values = new Map();
  const context = vm.createContext({
    console, Date, Math, JSON, Blob,
    AbortSignal: { timeout: () => undefined }, crypto: { randomUUID: () => 'product-1' },
    localStorage: { getItem: k => values.get(k) || null, setItem: (k,v) => values.set(k,String(v)), removeItem: k => values.delete(k), key: i => [...values.keys()][i] || null, get length() { return values.size; } },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    document: { dispatchEvent() {} }, window: { location: { pathname: '/proposals.html', href: '' }, IbexSupabase: { enabled: false } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/storage.js'), 'utf8'), context);
  const storage = new context.window.IbexStorage(); storage._safePut = async () => ({ success: true }); return storage;
}

test('catalog rejects invalid prices and keeps products in the local compatibility cache', async () => {
  const storage = storageHarness();
  await assert.rejects(() => storage.saveProduct({ name: 'Plano', unitPrice: -1 }), /preço/i);
  const product = await storage.saveProduct({ name: 'Plano Growth', unitPrice: 1500 });
  assert.equal(product.unitPrice, 1500);
  assert.equal(storage.getProducts().length, 1);
});

test('commercial line total is deterministic and rejects invalid quantity or discount', () => {
  const storage = storageHarness();
  assert.equal(storage.calculateCommercialLineTotal({ quantity: 2, unitPrice: 100, discountPercent: 15 }), 170);
  assert.throws(() => storage.calculateCommercialLineTotal({ quantity: 0, unitPrice: 100 }), /quantidade/i);
  assert.throws(() => storage.calculateCommercialLineTotal({ quantity: 1, unitPrice: 100, discountPercent: 101 }), /desconto/i);
});

test('proposal items replace prior cached lines and persist their calculated totals', async () => {
  const storage = storageHarness();
  await storage.saveProposalItems('proposal-1', [{ description: 'Implantação', quantity: 2, unitPrice: 450, discountPercent: 10 }]);
  assert.equal(storage.getProposalItems('proposal-1')[0].lineTotal, 810);
  await storage.saveProposalItems('proposal-1', [{ description: 'Licença anual', quantity: 1, unitPrice: 1200 }]);
  assert.equal(storage.getProposalItems('proposal-1').length, 1);
  assert.equal(storage.getProposalItems('proposal-1')[0].description, 'Licença anual');
});
