'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createOutboxWorker } = require('./outbox');

function setup({ allowed = true, sendError, attempts = 1 } = {}) {
  const calls = [];
  const item = { id: 'o1', connection_id: 'c1', message_id: 'm1', attempts };
  const repository = {
    leaseOutbox: async () => [item],
    outboxSendAllowed: async () => allowed,
    getOutboundEnvelope: async () => ({ ...item, remoteJid: '5511999999999@s.whatsapp.net', content: { text: 'Olá' } }),
    markOutboxSent: async (...args) => calls.push(['sent', ...args]),
    markOutboxRetry: async (...args) => calls.push(['retry', ...args]),
    markOutboxUncertain: async (...args) => calls.push(['uncertain', ...args]),
    markOutboxFailed: async (...args) => calls.push(['failed', ...args])
  };
  const provider = { send: async () => { calls.push(['send']); if (sendError) throw sendError; return { key: { id: 'provider-1' } }; } };
  return { worker: createOutboxWorker({ repository, provider, workerId: 'w1', maxAttempts: 3 }), calls };
}

test('rechecks ownership immediately before provider send', async () => {
  const { worker, calls } = setup({ allowed: false });
  assert.equal(await worker.runOnce(), 0);
  assert.deepEqual(calls, []);
});

test('records provider id after successful send', async () => {
  const { worker, calls } = setup();
  assert.equal(await worker.runOnce(), 1);
  assert.deepEqual(calls, [['send'], ['sent', 'o1', 'm1', 'provider-1', 'w1']]);
});

test('retries definite pre-send failures but quarantines unknown outcomes', async () => {
  const definite = Object.assign(new Error('offline'), { definitelyNotSent: true, code: 'OFFLINE' });
  const first = setup({ sendError: definite });
  await first.worker.runOnce();
  assert.equal(first.calls[1][0], 'retry');

  const unknown = setup({ sendError: Object.assign(new Error('timeout'), { code: 'TIMEOUT' }) });
  await unknown.worker.runOnce();
  assert.equal(unknown.calls[1][0], 'uncertain');
});

test('moves definite failures to dead letter at max attempts and close stops work', async () => {
  const failure = Object.assign(new Error('bad jid'), { definitelyNotSent: true, permanent: true, code: 'BAD_JID' });
  const { worker, calls } = setup({ sendError: failure, attempts: 3 });
  await worker.runOnce();
  assert.equal(calls[1][0], 'failed');
  await worker.close();
  assert.equal(await worker.runOnce(), 0);
});
