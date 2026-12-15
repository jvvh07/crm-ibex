'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createControlServer, createControlClient } = require('./control');

test('control channel exposes temporary QR only with its shared token', async () => {
  const sessions = { status: id => ({ status: 'qr', qrDataUrl: `data:image/png;base64,${Buffer.from(id).toString('base64')}` }) };
  const server = await createControlServer({ sessions, token: 'secret-token-value', host: '127.0.0.1', port: 0 });
  const client = createControlClient({ baseUrl: server.url, token: 'secret-token-value' });
  const value = await client.status('11111111-1111-4111-8111-111111111111');
  assert.equal(value.status, 'qr');
  assert.match(value.qrDataUrl, /^data:image\/png;base64,/);
  const denied = createControlClient({ baseUrl: server.url, token: 'wrong-token-value' });
  await assert.rejects(denied.status('11111111-1111-4111-8111-111111111111'), /401/);
  await server.close();
});
