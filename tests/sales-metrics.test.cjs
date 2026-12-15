const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function metrics() {
  const context = vm.createContext({ window: {}, Date, Math });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/sales-insights.js'), 'utf8'), context);
  return context.window.IbexSalesInsights.calculateMetrics;
}

test('sales metrics use closed deals only for revenue and never display money for task counts', () => {
  const calculate = metrics();
  const result = calculate([
    { status:'won', finalAmount:1200, createdAt:'2026-10-01T10:00:00Z', wonAt:'2026-10-11T10:00:00Z' },
    { status:'lost', amount:500, createdAt:'2026-10-02T10:00:00Z', lostAt:'2026-10-12T10:00:00Z' },
    { status:'open', amount:800, createdAt:'2026-10-03T10:00:00Z' },
  ], { start:'2026-10-01', end:'2026-10-31' });
  assert.equal(result.wonRevenue, 1200);
  assert.equal(result.activePipeline, 800);
  assert.equal(result.closedCount, 2);
  assert.equal(result.winRate, 50);
  assert.equal(result.averageCycleDays, 10);
});

test('empty data has explicit zeroes without invalid percentages', () => {
  const result = metrics()([], { start:'2026-10-01', end:'2026-10-31' });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { activePipeline:0, wonRevenue:0, activeCount:0, closedCount:0, wonCount:0, winRate:0, averageCycleDays:0 });
});
