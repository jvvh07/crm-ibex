'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createSessionManager } = require('./session-manager');
const { createProviderAdapter } = require('./provider');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ibex-wa-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sockets = [];
  const leases = [];
  const timers = new Map();
  const timeouts = new Map();
  let nextTimer = 0;
  const clock = {
    setInterval(fn) { const id = ++nextTimer; timers.set(id, fn); return id; },
    clearInterval(id) { timers.delete(id); },
    setTimeout(fn) { const id = ++nextTimer; timers.set(id, fn); timeouts.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); timeouts.delete(id); },
    async fireTimeout() { const [id, fn] = timeouts.entries().next().value; timeouts.delete(id); timers.delete(id); return fn(); },
    async tick() { for (const fn of [...timers.values()]) await fn(); }
  };
  const repository = {
    allowed: true,
    async leaseConnection(id) { leases.push(id); return this.allowed; },
    async releaseConnection() {},
    async listConfiguredConnections() { return [A, B]; }
  };
  const provider = {
    async connect({ connectionId, sessionPath, onStatus, onMessage }) {
      const socket = { connectionId, sessionPath, onStatus, onMessage, ended: false,
        async disconnect() { this.ended = true; } };
      sockets.push(socket);
      return socket;
    },
    async disconnect(socket) { await socket.disconnect(); },
    async close() {}
  };
  return { root, sockets, leases, timers, timeouts, clock, repository, provider,
    manager: createSessionManager({ provider, repository, sessionRoot: root, clock }) };
}

test('isolates session paths by validated connection UUID and avoids duplicate sockets', async t => {
  const f = fixture(t);
  await assert.rejects(f.manager.connect('../escape'), /connection/i);
  await Promise.all([f.manager.connect(A), f.manager.connect(A)]);
  await f.manager.connect(B);
  assert.equal(f.sockets.length, 2);
  assert.equal(f.sockets[0].sessionPath, path.join(f.root, A));
  assert.equal(f.sockets[1].sessionPath, path.join(f.root, B));
  assert.equal(fs.statSync(path.join(f.root, A)).isDirectory(), true);
  await f.manager.closeAll();
});

test('rejects a session root inside the statically served assets tree', () => {
  assert.throws(() => createSessionManager({ provider: {}, repository: {},
    sessionRoot: path.resolve(__dirname, '../../../assets/wa-session') }), /session root/i);
});

test('acquires and renews lease before socket ownership and retires on lease loss', async t => {
  const f = fixture(t);
  f.repository.allowed = false;
  assert.deepEqual(await f.manager.connect(A), { status: 'unavailable' });
  assert.equal(f.sockets.length, 0);
  f.repository.allowed = true;
  await f.manager.connect(A);
  assert.equal(f.leases.length, 3);
  f.sockets[0].onStatus({ status: 'connected' });
  assert.deepEqual(f.manager.status(A), { status: 'connected' });
  f.repository.allowed = false;
  await f.clock.tick();
  assert.equal(f.sockets[0].ended, true);
  assert.deepEqual(f.manager.status(A), { status: 'unavailable' });
  await f.manager.closeAll();
});

test('redacts QR and bounds reconnect attempts', async t => {
  const f = fixture(t);
  await f.manager.connect(A);
  f.sockets[0].onStatus({ status: 'qr', qr: 'PRIVATE_QR', qrDataUrl: 'data:private' });
  assert.deepEqual(f.manager.status(A), { status: 'qr' });
  f.sockets[0].onStatus({ status: 'closed' });
  for (let n = 0; n < 4; n++) await f.clock.tick();
  assert.ok(f.sockets.length <= 4);
  assert.equal(JSON.stringify(f.manager.status(A)).includes('PRIVATE_QR'), false);
  await f.manager.closeAll();
});

test('logout removes only its credentials and graceful close retires every socket', async t => {
  const f = fixture(t);
  await f.manager.startConfigured();
  assert.equal(f.sockets.length, 2);
  await f.manager.disconnect(A, { logout: true });
  assert.equal(fs.existsSync(path.join(f.root, A)), false);
  assert.equal(fs.existsSync(path.join(f.root, B)), true);
  assert.equal(f.sockets.find(socket => socket.connectionId === A).ended, true);
  await f.manager.closeAll();
  assert.equal(f.sockets.find(socket => socket.connectionId === B).ended, true);
  assert.equal(f.timers.size, 0);
});

test('provider-reported logout removes stale credentials', async t => {
  const f = fixture(t);
  await f.manager.connect(A);
  f.sockets[0].onStatus({ status: 'closed', loggedOut: true });
  for (let attempt = 0; attempt < 30 && fs.existsSync(path.join(f.root, A)); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(fs.existsSync(path.join(f.root, A)), false);
  assert.deepEqual(f.manager.status(A), { status: 'logged_out' });
  await f.manager.closeAll();
});

test('adapter exposes only a transient QR image and keeps raw QR and credentials out of callbacks', async () => {
  const ev = new EventEmitter();
  const statuses = [];
  const adapter = createProviderAdapter({
    authState: async () => ({ state: { creds: { token: 'SECRET' } }, saveCreds: async () => {} }),
    makeSocket: async () => ({ ev, end() {}, user: null }),
    qrToDataUrl: async () => 'data:image/png;base64,AAA'
  });
  await adapter.connect({ connectionId: A, sessionPath: path.join(os.tmpdir(), A), onStatus: value => statuses.push(value) });
  ev.emit('connection.update', { qr: 'PRIVATE_QR' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(statuses, [{ status: 'qr', qrDataUrl: 'data:image/png;base64,AAA' }]);
  ev.emit('connection.update', { connection: 'open' });
  assert.deepEqual(statuses.at(-1), { status: 'connected' });
  await adapter.close();
});

test('rechecks lease after slow provider connect before accepting socket ownership', async t => {
  const f = fixture(t);
  let finish;
  let entered;
  const reachedProvider = new Promise(resolve => { entered = resolve; });
  const original = f.provider.connect;
  f.provider.connect = async options => {
    const session = await original(options);
    const gate = new Promise(resolve => { finish = resolve; });
    entered();
    await gate;
    return session;
  };
  const connecting = f.manager.connect(A);
  await reachedProvider;
  f.repository.allowed = false;
  finish();
  assert.deepEqual(await connecting, { status: 'unavailable' });
  assert.equal(f.sockets[0].ended, true);
  await f.manager.closeAll();
});

test('Prospector validation never restores a socket implicitly and prefers the shared manager', async t => {
  const { createWhatsappManager } = require('../scraper/whatsapp');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ibex-prospector-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, A));
  fs.writeFileSync(path.join(root, A, 'creds.json'), '{}');
  let sockets = 0;
  const manager = createWhatsappManager({ sessionRoot: root,
    authState: async () => ({ state: {}, saveCreds: async () => {} }),
    makeSocket: async () => { sockets++; return { ev: new EventEmitter(), end() {} }; }
  });
  assert.equal(await manager.check(A, '+5555999991234'), 'unknown');
  assert.equal(sockets, 0);
  const shared = createWhatsappManager({ sessionRoot: root, sharedManager: {
    checkTeamNumber: async (teamId, phone) => teamId === A && phone === '+5555999991234' ? 'active' : 'unknown'
  } });
  assert.equal(await shared.check(A, '+5555999991234'), 'active');
  await manager.closeAll();
  await shared.closeAll();
});

test('shared manager checks only an already connected shared team socket', async t => {
  const f = fixture(t);
  const team = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  f.repository.findSharedConnectionForTeam = async value => value === team ? A : null;
  f.provider.checkNumber = async (session, jid) => session.connectionId === A && jid === '5555999991234@s.whatsapp.net' ? 'active' : 'unknown';
  assert.equal(await f.manager.checkTeamNumber(team, '+5555999991234'), 'unknown');
  await f.manager.connect(A);
  f.sockets[0].onStatus({ status: 'connected' });
  assert.equal(await f.manager.checkTeamNumber(team, '+5555999991234'), 'active');
  assert.equal(await f.manager.checkTeamNumber(B, '+5555999991234'), 'unknown');
  await f.manager.closeAll();
});

function gate() {
  let entered;
  let release;
  const reached = new Promise(resolve => { entered = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  return { reached, release, async wait() { entered(); await blocked; } };
}

test('disconnect drains an in-flight final lease before releasing ownership', async t => {
  const f = fixture(t);
  const pause = gate();
  let calls = 0;
  const original = f.repository.leaseConnection.bind(f.repository);
  f.repository.leaseConnection = async (...args) => { if (++calls === 2) await pause.wait(); return original(...args); };
  const connecting = f.manager.connect(A);
  await pause.reached;
  const disconnecting = f.manager.disconnect(A);
  pause.release();
  await Promise.all([connecting, disconnecting]);
  assert.equal(f.sockets[0].ended, true);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.manager.status(A), { status: 'disconnected' });
  await f.manager.closeAll();
});

test('closeAll drains an in-flight final lease with no socket or timer resurrection', async t => {
  const f = fixture(t);
  const pause = gate();
  let calls = 0;
  const original = f.repository.leaseConnection.bind(f.repository);
  f.repository.leaseConnection = async (...args) => { if (++calls === 2) await pause.wait(); return original(...args); };
  const connecting = f.manager.connect(A);
  await pause.reached;
  const closing = f.manager.closeAll();
  pause.release();
  await Promise.all([connecting, closing]);
  assert.equal(f.sockets[0].ended, true);
  assert.equal(f.timers.size, 0);
});

test('disconnect during initial lease prevents provider creation after lease resolves', async t => {
  const f = fixture(t);
  const pause = gate();
  const original = f.repository.leaseConnection.bind(f.repository);
  f.repository.leaseConnection = async (...args) => { await pause.wait(); return original(...args); };
  const connecting = f.manager.connect(A);
  await pause.reached;
  const disconnecting = f.manager.disconnect(A);
  pause.release();
  await Promise.all([connecting, disconnecting]);
  assert.equal(f.sockets.length, 0);
  assert.equal(f.timers.size, 0);
  await f.manager.closeAll();
});

test('closeAll during provider creation retires the late socket', async t => {
  const f = fixture(t);
  const pause = gate();
  const original = f.provider.connect;
  f.provider.connect = async options => { const session = await original(options); await pause.wait(); return session; };
  const connecting = f.manager.connect(A);
  await pause.reached;
  const closing = f.manager.closeAll();
  pause.release();
  await Promise.all([connecting, closing]);
  assert.equal(f.sockets[0].ended, true);
  assert.equal(f.timers.size, 0);
});

test('manual connect coalesces with an in-flight automatic reconnect', async t => {
  const f = fixture(t);
  await f.manager.connect(A);
  const pause = gate();
  const original = f.provider.connect;
  f.provider.connect = async options => { const session = await original(options); await pause.wait(); return session; };
  f.sockets[0].onStatus({ status: 'closed' });
  for (let attempt = 0; attempt < 30 && !f.timeouts.size; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  const retry = f.clock.fireTimeout();
  await pause.reached;
  const manual = f.manager.connect(A);
  assert.equal(f.sockets.length, 2);
  assert.equal(f.sockets.filter(socket => !socket.ended).length, 1);
  pause.release();
  await Promise.all([retry, manual]);
  assert.equal(f.sockets.filter(socket => !socket.ended).length, 1);
  await f.manager.closeAll();
});

test('failed provider logout still tears down the socket', async () => {
  const ev = new EventEmitter();
  let ended = 0;
  const adapter = createProviderAdapter({
    authState: async () => ({ state: {}, saveCreds: async () => {} }),
    makeSocket: async () => ({ ev, logout: async () => { throw new Error('logout failed'); }, end() { ended++; } })
  });
  const session = await adapter.connect({ connectionId: A, sessionPath: path.join(os.tmpdir(), A) });
  await assert.rejects(adapter.disconnect(session, { logout: true }), /logout failed/);
  await adapter.close();
  assert.equal(ended, 1);
});

test('manager removes credentials and releases lease despite provider logout failure', async t => {
  const f = fixture(t);
  let released = 0;
  f.repository.releaseConnection = async () => { released++; };
  f.provider.disconnect = async socket => { socket.ended = true; throw new Error('logout failed'); };
  await f.manager.connect(A);
  await assert.rejects(f.manager.disconnect(A, { logout: true }), /logout failed/);
  assert.equal(f.sockets[0].ended, true);
  assert.equal(released, 1);
  assert.equal(fs.existsSync(path.join(f.root, A)), false);
  await f.manager.closeAll();
});

test('disconnect releases ownership after a pending lease renewal completes', async t => {
  const f = fixture(t);
  await f.manager.connect(A);
  const pause = gate();
  let calls = 0;
  let leaseHeld = true;
  let releases = 0;
  const original = f.repository.leaseConnection.bind(f.repository);
  f.repository.leaseConnection = async (...args) => {
    if (++calls === 1) await pause.wait();
    leaseHeld = true;
    return original(...args);
  };
  f.repository.releaseConnection = async () => { releases++; leaseHeld = false; };
  const renewing = f.clock.tick();
  await pause.reached;
  const disconnecting = f.manager.disconnect(A);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(releases, 0);
  pause.release();
  await Promise.all([renewing, disconnecting]);
  assert.equal(leaseHeld, false);
  assert.equal(f.sockets[0].ended, true);
  assert.equal(f.timers.size, 0);
  await f.manager.closeAll();
});

test('manual connect cancels a scheduled retry before creating one replacement socket', async t => {
  const f = fixture(t);
  await f.manager.connect(A);
  f.sockets[0].onStatus({ status: 'closed' });
  for (let attempt = 0; attempt < 30 && !f.timeouts.size; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.timeouts.size, 1);
  await f.manager.connect(A);
  assert.equal(f.timeouts.size, 0);
  assert.equal(f.sockets.length, 2);
  assert.equal(f.sockets.filter(socket => !socket.ended).length, 1);
  await f.manager.closeAll();
});

test('closeAll attempts every socket and releases every lease if one disconnect rejects', async t => {
  const f = fixture(t);
  const released = [];
  f.repository.releaseConnection = async id => { released.push(id); };
  f.provider.disconnect = async socket => {
    socket.ended = true;
    if (socket.connectionId === A) throw new Error('socket teardown failed');
  };
  await f.manager.startConfigured();
  await assert.rejects(f.manager.closeAll(), /socket teardown failed/);
  assert.deepEqual(f.sockets.map(socket => socket.ended), [true, true]);
  assert.deepEqual(released.sort(), [A, B]);
  assert.equal(f.timers.size, 0);
});

test('disconnect-first connect waits for explicit logout before replacing socket, lease and credentials', async t => {
  const f = fixture(t);
  const pause = gate();
  let leaseHeld = false;
  let releases = 0;
  f.repository.leaseConnection = async () => { leaseHeld = true; return true; };
  f.repository.releaseConnection = async () => { releases++; leaseHeld = false; };
  const originalConnect = f.provider.connect;
  f.provider.connect = async options => {
    const socket = await originalConnect(options);
    fs.writeFileSync(path.join(options.sessionPath, 'owner'), String(f.sockets.length));
    return socket;
  };
  f.provider.disconnect = async (socket, { logout } = {}) => {
    if (logout) await pause.wait();
    socket.ended = true;
  };
  await f.manager.connect(A);
  const loggingOut = f.manager.disconnect(A, { logout: true });
  await pause.reached;
  const reconnecting = f.manager.connect(A);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.sockets.length, 1);
  assert.equal(releases, 0);
  pause.release();
  await Promise.all([loggingOut, reconnecting]);
  assert.equal(f.sockets.length, 2);
  assert.deepEqual(f.sockets.map(socket => socket.ended), [true, false]);
  assert.equal(releases, 1);
  assert.equal(leaseHeld, true);
  assert.equal(fs.readFileSync(path.join(f.root, A, 'owner'), 'utf8'), '2');
  await f.manager.closeAll();
});

test('connect-first then logout does not start a replacement during teardown', async t => {
  const f = fixture(t);
  const pause = gate();
  let releases = 0;
  f.repository.releaseConnection = async () => { releases++; };
  await f.manager.connect(A);
  const leaseCount = f.leases.length;
  f.provider.disconnect = async (socket, { logout } = {}) => {
    if (logout) await pause.wait();
    socket.ended = true;
  };
  const connecting = f.manager.connect(A);
  const loggingOut = f.manager.disconnect(A, { logout: true });
  await pause.reached;
  try {
    await connecting;
    assert.equal(f.sockets.length, 1);
    assert.equal(f.leases.length, leaseCount);
    assert.equal(releases, 0);
  } finally {
    pause.release();
    await Promise.allSettled([connecting, loggingOut]);
  }
  assert.equal(f.sockets[0].ended, true);
  assert.equal(releases, 1);
  assert.equal(fs.existsSync(path.join(f.root, A)), false);
  assert.deepEqual(f.manager.status(A), { status: 'disconnected' });
  await f.manager.closeAll();
});
