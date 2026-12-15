const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function getRank() { const context = vm.createContext({ window:{}, Date, Math }); vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/deal-priority.js'),'utf8'), context); return context.window.IbexDealPriority.rank; }

test('priority is deterministic and explains overdue task, stalled activity and close date', () => {
  const result = getRank()({ id:'d1', status:'open', expectedCloseDate:'2026-10-27', updatedAt:'2026-10-01T10:00:00Z', amount:100000 }, [], [{ dealId:'d1', status:'pending', dueDate:'2026-10-20T09:00:00Z' }], new Date('2026-10-26T12:00:00Z'));
  assert.equal(result.score, 80);
  assert.deepEqual(JSON.parse(JSON.stringify(result.reasons.map(item => item.code))), ['overdue_task','stalled','close_date']);
});

test('closed deals are never prioritized and lead-only tasks remain compatible', () => {
  const result = getRank()({ id:'d1', status:'won' }, [], [{ leadId:'lead-1', status:'pending', dueDate:'2026-10-20' }], new Date('2026-10-26'));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { score:0, reasons:[] });
});
