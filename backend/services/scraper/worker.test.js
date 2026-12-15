'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('Brazilian mobile and fixed lines preserve DDD 55 without implying WhatsApp', () => {
  const { normalizePhone } = require('./phone');
  assert.deepEqual(normalizePhone('(55) 99999-1234'), { phone: '(55) 99999-1234', phoneE164: '+5555999991234', isMobile: true });
  assert.deepEqual(normalizePhone('(55) 3333-1234'), { phone: '(55) 3333-1234', phoneE164: '+555533331234', isMobile: false });
  assert.deepEqual(normalizePhone('55 55 99999-1234'), { phone: '55 55 99999-1234', phoneE164: '+5555999991234', isMobile: true });
  assert.deepEqual(normalizePhone('(55) 89999-1234'), { phone: '(55) 89999-1234', phoneE164: '', isMobile: null });
});

test('same-name Maps branches keep distinct source identities and regional domains import', () => {
  const { canonicalMapsUrl } = require('../mapsScraper');
  const { rowFor } = require('./import');
  const first = canonicalMapsUrl('https://www.google.com/maps/place/Loja/data=!4m2!1sbranch-a?entry=ttu');
  const second = canonicalMapsUrl('https://www.google.com/maps/place/Loja/data=!4m2!1sbranch-b?entry=ttu');
  assert.notEqual(first, second);
  const row = rowFor({ name: 'Loja', mapsUrl: 'https://www.google.com.br/maps/place/Loja/data=!4m2!1sbranch-br' }, 'team', 'user');
  assert.match(row.prospector_source_url, /^https:\/\/www\.google\.com\.br\/maps\/place\//);
});

test('worker keeps stable source id, emits fully processed partials and survives email failure', async () => {
  const { createMapsJob } = require('../mapsScraper');
  const leads = [];
  const run = createMapsJob({
    scrapeMaps: async (_query, _limit, { onPlace }) => {
      await onPlace({ name: 'Loja  A', phone: '(55) 99999-1234', website: 'https://business.example', mapsUrl: 'https://www.google.com/maps/place/Loja+A/?hl=pt-BR&authuser=0!3d-29.1!4d-53.2', latitude: -29.1, longitude: -53.2 });
      return [];
    },
    enrich: async () => { throw new Error('offline'); },
    check: async () => 'unknown'
  });
  const first = await run({ query: 'lojas', limit: 10, teamId: 'team', onLead: lead => leads.push(lead) });
  const second = await run({ query: 'lojas', limit: 10, teamId: 'team' });
  assert.equal(leads.length, 1);
  assert.deepEqual(first, leads);
  assert.equal(first[0].id, second[0].id);
  assert.equal(first[0].email, '');
  assert.equal(first[0].whatsapp, 'unknown');
  assert.equal(first[0].phoneE164, '+5555999991234');
  assert.equal(first[0].latitude, -29.1);
});

test('worker rejects cancellation and does not emit a late lead', async () => {
  const { createMapsJob } = require('../mapsScraper');
  const abort = new AbortController();
  let count = 0;
  const run = createMapsJob({ scrapeMaps: async (_q, _l, { onPlace }) => { abort.abort(); await onPlace({ name: 'Late', mapsUrl: 'https://www.google.com/maps/place/Late' }); }, enrich: async () => ({}), check: async () => 'unknown' });
  await assert.rejects(run({ query: 'x', limit: 10, teamId: 'team', signal: abort.signal, onLead: () => count++ }), { name: 'AbortError' });
  assert.equal(count, 0);
});

test('Maps extracts only genuine place coordinates, cleans glyphs and closes browser on abort', async () => {
  const { scrapeMaps, placeCoordinates } = require('./maps');
  assert.deepEqual(placeCoordinates('https://www.google.com/maps/place/Test/@-20.1,-43.2,15z/data=!3d-21.4!4d-44.8'), { latitude: -21.4, longitude: -44.8 });
  assert.deepEqual(placeCoordinates('https://www.google.com/maps/search/Test/@-20.1,-43.2,15z'), { latitude: null, longitude: null });
  const abort = new AbortController();
  let closed = false;
  const browser = { newPage: async () => ({ goto: async () => { abort.abort(); }, locator: () => ({ waitFor: async () => {} }) }), close: async () => { closed = true; } };
  await assert.rejects(scrapeMaps('x', 10, { signal: abort.signal, browserFactory: async () => browser }), { name: 'AbortError' });
  assert.equal(closed, true);
});

test('Maps waits for the business profile before extracting lazy details', async () => {
  const { scrapeMaps } = require('./maps');
  let profileReady = false;
  let mode = 'search';
  const feed = {
    waitFor: async () => {},
    locator: () => ({ evaluateAll: async () => ['https://www.google.com/maps/place/Empresa/data=!4m2!1sunique'] }),
    evaluate: async () => {}
  };
  const page = {
    goto: async url => { mode = url.includes('/maps/search/') ? 'search' : 'profile'; },
    locator: selector => selector === 'div[role="feed"]' ? feed : selector === 'h1' ? { first: () => ({ waitFor: async () => { profileReady = true; } }) } : { innerText: async () => '' },
    evaluate: async () => mode === 'profile' && profileReady ? { name: 'Empresa', phone: '(47) 99999-1234', address: 'Centro', website: '', category: 'Serviços', mapsUrl: 'https://www.google.com/maps/place/Empresa/data=!4m2!1sunique!3d-26.9!4d-49.0' } : { name: '' },
    waitForTimeout: async () => {}
  };
  const browser = { newPage: async () => page, close: async () => {} };
  const results = await scrapeMaps('empresa', 1, { browserFactory: async () => browser });
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'Empresa');
});

test('WhatsApp reports unknown before auth and isolates QR and connected sockets by team', async () => {
  const { createWhatsappManager } = require('./whatsapp');
  const { EventEmitter } = require('node:events');
  const sockets = [];
  const manager = createWhatsappManager({
    authState: async () => ({ state: { creds: { registered: false } }, saveCreds: async () => {} }),
    makeSocket: () => { const socket = { ev: new EventEmitter(), user: null, end: () => {}, onWhatsApp: async () => [{ exists: true }] }; sockets.push(socket); return socket; },
    qrToDataUrl: async () => 'data:image/png;base64,AAA',
    sessionRoot: 'test-sessions'
  });
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  assert.equal(await manager.check(a, '+5555999991234'), 'unknown');
  await Promise.all([manager.connect(a), manager.connect(a)]);
  assert.equal(sockets.length, 1);
  sockets[0].ev.emit('connection.update', { qr: 'secret QR' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(manager.getStatus(a), { status: 'qr', qrDataUrl: 'data:image/png;base64,AAA' });
  assert.deepEqual(manager.getStatus(b), { status: 'disconnected' });
  sockets[0].user = { id: '123@s.whatsapp.net' };
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  assert.equal(await manager.check(a, '+5555999991234'), 'active');
  assert.equal(await manager.check(b, '+5555999991234'), 'unknown');
  await manager.disconnect(a);
  assert.deepEqual(manager.getStatus(a), { status: 'disconnected' });
  await manager.closeAll();
});
