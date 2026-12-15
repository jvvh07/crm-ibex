'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobManager } = require('./jobs');

test('closing jobs aborts active work and never starts queued work', async () => {
  const starts = [];
  let aborted = false;
  const manager = createJobManager({ worker: { runMapsJob: ({ query, signal }) => {
    starts.push(query);
    if (query === 'first') return new Promise(() => signal.addEventListener('abort', () => { aborted = true; }));
    return Promise.resolve([]);
  } } });
  const first = manager.create({ query: 'first', limit: 10, userId: 'a', teamId: 'team' });
  const second = manager.create({ query: 'second', limit: 10, userId: 'b', teamId: 'team' });
  await new Promise(resolve => setImmediate(resolve));
  manager.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(aborted, true);
  assert.deepEqual(starts, ['first']);
  assert.equal(manager.find(first.id, 'a', 'team').status, 'failed');
  assert.equal(manager.find(second.id, 'b', 'team').status, 'failed');
});
