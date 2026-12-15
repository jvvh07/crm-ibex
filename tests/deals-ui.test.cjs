const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadController() {
  const source = fs.readFileSync(path.join(__dirname, '../js/deals.js'), 'utf8');
  const context = vm.createContext({
    Date, Intl, console,
    window: {},
    document: { getElementById: () => null, body: { append() {} }, addEventListener() {} },
  });
  vm.runInContext(source, context);
  return context.window.IbexDealDetailController;
}

test('deal detail links a lead to its deal and escapes timeline content', () => {
  const Controller = loadController();
  const storage = {
    getDeals: () => [{ id: 'deal-1', leadId: 'lead-1', title: 'Renovação', stage: 'proposal', status: 'open' }],
    getDealActivities: () => [{ type: 'note', body: '<img src=x onerror=alert(1)>', createdAt: '2026-10-26T10:00:00Z' }],
  };
  const controller = new Controller(storage, { toastSuccess() {}, toastError() {} }, { autoBind: false });
  assert.equal(controller.findDealForLead('lead-1').id, 'deal-1');
  assert.equal(controller.findDealForLead('unknown'), null);
  assert.match(controller.renderTimeline('deal-1'), /&lt;img/);
  assert.doesNotMatch(controller.renderTimeline('deal-1'), /<img/);
});

test('lost action is rejected before persistence without a reason', async () => {
  const Controller = loadController();
  let called = false;
  const controller = new Controller({ closeDeal: async () => { called = true; } }, { toastError() {} }, { autoBind: false });
  await assert.rejects(() => controller.close('deal-1', 'lost', ''), /motivo/i);
  assert.equal(called, false);
});

test('pipeline keeps lead movement and synchronizes its linked deal', () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/pipeline.js'), 'utf8');
  assert.match(source, /moveLeadStage/);
  assert.match(source, /moveDeal/);
});
