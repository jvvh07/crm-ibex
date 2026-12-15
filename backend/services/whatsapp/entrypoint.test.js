'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startRuntime } = require('../../whatsapp-worker');

test('closes the control server and worker when startup restoration fails', async () => {
  const calls = [];
  let rejectReady;
  const worker = {
    ready: new Promise((resolve, reject) => { rejectReady = reject; }),
    close: async () => calls.push('worker-close')
  };
  const control = { close: async () => calls.push('control-close') };

  await assert.rejects(
    startRuntime({
      env: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-key', WHATSAPP_CONTROL_TOKEN: 'control-token' },
      createClient: () => ({}),
      createRepository: () => ({}),
      createProvider: () => ({}),
      createInbound: () => () => {},
      createSessions: () => ({}),
      createOutbox: () => ({}),
      startWorker: () => { queueMicrotask(() => rejectReady(new Error('restore failed'))); return worker; },
      createControl: async () => control
    }),
    /restore failed/
  );

  assert.deepEqual(calls, ['control-close', 'worker-close']);
});
