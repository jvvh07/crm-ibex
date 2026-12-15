'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { publicAddress, safeUrl } = require('./enrich');

test('bloqueia endereços internos no enriquecimento', () => {
  for (const address of ['127.0.0.1', '10.0.0.2', '192.168.1.1', '169.254.169.254', '::1', 'fc00::1', '::ffff:127.0.0.1']) assert.equal(publicAddress(address), false);
  assert.equal(publicAddress('8.8.8.8'), true);
});

test('bloqueia IPv6 interno em representação expandida e multicast', () => {
  for (const address of ['0:0:0:0:0:0:0:1', '0:0:0:0:0:0:0:0', '0:0:0:0:0:ffff:7f00:1', 'ff02::1']) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.equal(publicAddress('2606:4700:4700::1111'), true);
});

test('rejeita protocolos, credenciais e portas não autorizadas', async () => {
  await assert.rejects(safeUrl('file:///etc/passwd'));
  await assert.rejects(safeUrl('https://user:pass@example.com'));
  await assert.rejects(safeUrl('http://example.com:8080'));
  await assert.rejects(safeUrl('http://127.0.0.1'));
});
