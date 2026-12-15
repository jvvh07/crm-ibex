'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

// Execute the actual Edge handler; only Deno environment and remote I/O are replaced.
const source = stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,
  '../supabase/functions/automation-worker/index.ts'), 'utf8').replace(/^import .*;\r?\n/gm, ''));
function worker(secret) {
  const calls = [];
  let handler;
  vm.runInNewContext(source, {
    Deno: { env: { get: key => ({ SUPABASE_URL: 'https://example.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'test-only', AUTOMATION_CRON_SECRET: secret })[key] },
    serve: callback => { handler = callback; } },
    Response,
    createClient: () => ({ rpc: async (...args) => { calls.push(args); return { data: [], error: null }; } }),
    sendFollowUp: async () => { throw Error('Unauthorized email attempt'); },
  });
  return { calls, request: (method = 'POST', supplied) => handler(new Request('https://example.invalid/worker', {
    method, headers: supplied === undefined ? {} : { 'x-automation-cron-secret': supplied },
  })) };
}

for (const [label, secret] of [['missing', undefined], ['empty', ''], ['whitespace', '   ']]) {
  test(`rejects ${label} server secret before claiming any jobs`, async () => {
    const instance = worker(secret);
    const response = await instance.request('POST', 'attacker-value');
    assert.equal(response.status, 503);
    assert.equal(instance.calls.length, 0);
    assert.doesNotMatch(await response.text(), /attacker-value|test-only/);
  });
}
for (const [label, supplied] of [['missing', undefined], ['wrong', 'wrong'], ['prefix', 'valid']]) {
  test(`rejects ${label} request secret before claiming any jobs`, async () => {
    const instance = worker('valid-test-secret');
    const response = await instance.request('POST', supplied);
    assert.equal(response.status, 401);
    assert.equal(instance.calls.length, 0);
    assert.doesNotMatch(await response.text(), /valid-test-secret/);
  });
}
test('non-POST requests never process jobs', async () => {
  const instance = worker('valid-test-secret');
  assert.equal((await instance.request('GET', 'valid-test-secret')).status, 405);
  assert.equal(instance.calls.length, 0);
});
test('valid scheduler request preserves one claim and empty-queue response', async () => {
  const instance = worker('valid-test-secret');
  const response = await instance.request('POST', 'valid-test-secret');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { processed: 0, results: [] });
  assert.equal(instance.calls.length, 1);
  assert.equal(instance.calls[0][0], 'claim_due_automation_jobs');
  assert.equal(instance.calls[0][1].p_limit, 25);
});
