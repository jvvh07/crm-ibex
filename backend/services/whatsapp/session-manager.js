'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalizePhone } = require('../scraper/phone');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function validateConnectionId(value) {
  if (!UUID.test(String(value || ''))) throw new TypeError('Invalid connection ID');
  return String(value).toLowerCase();
}

function createSessionManager({ provider, repository, sessionRoot, clock = globalThis, workerId = randomUUID(), onMessage = () => {} }) {
  if (!provider || !repository) throw new TypeError('provider and repository are required');
  const root = path.resolve(sessionRoot || path.join(__dirname, '../../.whatsapp-sessions'));
  const projectRoot = path.resolve(__dirname, '../../..');
  const relativeRoot = path.relative(projectRoot, root);
  const insideProject = relativeRoot === '' || (relativeRoot !== '..' && !relativeRoot.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeRoot));
  if (insideProject) {
    const parts = relativeRoot.toLowerCase().split(path.sep);
    if (parts[0] !== 'backend' || !['.whatsapp-sessions', 'whatsapp-sessions', 'whatsapp_session'].includes(parts[1])) {
      throw new TypeError('Session root must be outside static hosting and ignored by Git');
    }
  }
  const entries = new Map();
  const teardowns = new Map();
  const leaseSeconds = 30;
  const maxReconnects = 3;
  let closed = false;

  function setStatus(entry, value, error = null, persistedValue = value) {
    entry.status = value;
    void Promise.resolve(repository.updateConnectionStatus?.(entry.id, persistedValue, error)).catch(() => {});
  }

  function status(connectionId) {
    const entry = entries.get(validateConnectionId(connectionId));
    return { status: entry?.status || 'disconnected', ...(entry?.status === 'qr' && entry.qrDataUrl ? { qrDataUrl: entry.qrDataUrl } : {}) };
  }
  function clearTimer(entry) {
    if (entry.renewTimer != null) clock.clearInterval(entry.renewTimer);
    if (entry.retryTimer != null) clock.clearTimeout(entry.retryTimer);
    entry.renewTimer = null;
    entry.retryTimer = null;
  }
  async function retire(entry, { logout = false, release = false } = {}) {
    entry.generation++;
    clearTimer(entry);
    const session = entry.session;
    entry.session = null;
    entry.qrDataUrl = null;
    try {
      if (session) await provider.disconnect(session, { logout });
    } finally {
      if (release) await repository.releaseConnection?.(entry.id, workerId);
    }
  }
  async function unavailable(entry) {
    await retire(entry);
    setStatus(entry, 'unavailable', 'connection lease unavailable', 'error');
  }
  async function renew(entry, generation) {
    if (entries.get(entry.id) !== entry || entry.generation !== generation || closed) return;
    let acquired = false;
    try { acquired = await repository.leaseConnection(entry.id, workerId, leaseSeconds); }
    catch { /* A failed renewal cannot retain socket ownership. */ }
    if (!acquired && entries.get(entry.id) === entry && entry.generation === generation && !closed) await unavailable(entry);
  }
  function scheduleReconnect(entry, generation) {
    if (entry.retries >= maxReconnects) { setStatus(entry, 'error', 'reconnect limit reached'); return; }
    const delay = 1000 * 2 ** entry.retries++;
    setStatus(entry, 'reconnecting');
    entry.retryTimer = clock.setTimeout(async () => {
      entry.retryTimer = null;
      if (entries.get(entry.id) !== entry || entry.generation !== generation || closed) return;
      await startEntry(entry).catch(error => { if (entries.get(entry.id) === entry && !closed) setStatus(entry, 'error', error?.code || error?.message); });
    }, delay);
    entry.retryTimer?.unref?.();
  }
  async function start(entry) {
    if (closed) throw new Error('Session manager is closed');
    if (entry.session) return status(entry.id);
    const generation = ++entry.generation;
    setStatus(entry, 'connecting');
    const active = () => !closed && entries.get(entry.id) === entry && entry.generation === generation;
    let acquired = false;
    try { acquired = await repository.leaseConnection(entry.id, workerId, leaseSeconds); }
    catch { /* No socket without a verified lease. */ }
    if (!active()) return status(entry.id);
    if (!acquired) { setStatus(entry, 'unavailable', 'connection lease unavailable', 'error'); return status(entry.id); }
    const dir = path.join(root, entry.id);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    if (!active()) return status(entry.id);
    const session = await provider.connect({
      connectionId: entry.id, sessionPath: dir,
      onStatus(update) {
        if (entries.get(entry.id) !== entry || entry.generation !== generation) return;
        if (update.status === 'qr') {
          setStatus(entry, 'qr');
          entry.qrDataUrl = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(update.qrDataUrl || '') ? update.qrDataUrl : null;
        }
        if (update.status === 'connected') { setStatus(entry, 'connected'); entry.qrDataUrl = null; entry.retries = 0; }
        if (update.status === 'closed') {
          void (async () => {
            try { await retire(entry, { logout: !!update.loggedOut }); }
            finally {
              if (update.loggedOut) {
                try {
                  await entry.promise?.catch(() => {});
                  await Promise.allSettled([...entry.renewals]);
                  await repository.releaseConnection?.(entry.id, workerId);
                } finally {
                  await fs.promises.rm(dir, { recursive: true, force: true });
                }
              }
            }
            if (entries.get(entry.id) !== entry || closed) return;
            if (update.loggedOut) setStatus(entry, 'logged_out');
            else scheduleReconnect(entry, entry.generation);
          })().catch(error => { if (entries.get(entry.id) === entry) setStatus(entry, 'error', error?.code || error?.message); });
        }
      },
      onMessage(message) { if (entries.get(entry.id) === entry && entry.generation === generation) return onMessage(message); }
    });
    if (!active()) {
      await provider.disconnect(session);
      return status(entry.id);
    }
    let stillAcquired = false;
    try { stillAcquired = await repository.leaseConnection(entry.id, workerId, leaseSeconds); }
    catch { /* A socket created during a failed lease must be closed. */ }
    if (!active() || !stillAcquired) {
      await provider.disconnect(session);
      if (active()) setStatus(entry, 'unavailable', 'connection lease unavailable', 'error');
      return status(entry.id);
    }
    entry.session = session;
    entry.renewTimer = clock.setInterval(() => {
      const operation = renew(entry, generation);
      entry.renewals.add(operation);
      return operation.catch(() => {
        if (entries.get(entry.id) === entry && entry.generation === generation && !closed) setStatus(entry, 'error', 'connection lease renewal failed');
      }).finally(() => entry.renewals.delete(operation));
    }, 10000);
    entry.renewTimer?.unref?.();
    return status(entry.id);
  }
  function startEntry(entry) {
    if (entry.promise) return entry.promise;
    const pending = Promise.resolve().then(() => start(entry)).finally(() => {
      if (entry.promise === pending) entry.promise = null;
    });
    entry.promise = pending;
    return pending;
  }
  async function connect(connectionId) {
    const id = validateConnectionId(connectionId);
    if (closed) throw new Error('Session manager is closed');
    while (teardowns.has(id)) {
      await teardowns.get(id).catch(() => {});
      if (closed) throw new Error('Session manager is closed');
    }
    let entry = entries.get(id);
    if (!entry) {
      entry = { id, status: 'disconnected', session: null, qrDataUrl: null, generation: 0, retries: 0, retryTimer: null, renewTimer: null, renewals: new Set(), promise: null };
      entries.set(id, entry);
    }
    if (entry.promise) return entry.promise;
    if (entry.session) return status(id);
    if (entry.retryTimer != null) {
      clock.clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
    }
    return startEntry(entry);
  }
  async function disconnect(connectionId, { logout = false } = {}) {
    const id = validateConnectionId(connectionId);
    const pending = teardowns.get(id);
    if (pending) {
      await pending;
      return disconnect(id, { logout });
    }
    const entry = entries.get(id);
    if (entry) {
      entries.delete(id);
      setStatus(entry, logout ? 'logged_out' : 'disconnected');
      const teardown = (async () => {
        let failure;
        try { await retire(entry, { logout }); } catch (error) { failure = error; }
        try { await entry.promise; } catch (error) { failure ||= error; }
        await Promise.allSettled([...entry.renewals]);
        try { await repository.releaseConnection?.(id, workerId); } catch (error) { failure ||= error; }
        if (logout) {
          try { await fs.promises.rm(path.join(root, id), { recursive: true, force: true }); }
          catch (error) { failure ||= error; }
        }
        if (failure) throw failure;
      })();
      teardowns.set(id, teardown);
      try { await teardown; }
      finally { if (teardowns.get(id) === teardown) teardowns.delete(id); }
    }
    else if (logout) await fs.promises.rm(path.join(root, id), { recursive: true, force: true });
    return { status: 'disconnected' };
  }
  async function startConfigured() {
    const ids = await repository.listConfiguredConnections();
    return Promise.all(ids.map(id => connect(id)));
  }
  async function checkTeamNumber(teamId, phone, { signal } = {}) {
    if (closed || signal?.aborted || !repository.findSharedConnectionForTeam) return 'unknown';
    const number = normalizePhone(phone);
    if (!number.isMobile) return 'unknown';
    const connectionId = await repository.findSharedConnectionForTeam(teamId);
    if (!connectionId) return 'unknown';
    const entry = entries.get(validateConnectionId(connectionId));
    if (!entry?.session || entry.status !== 'connected') return 'unknown';
    return provider.checkNumber(entry.session, `${number.phoneE164.slice(1)}@s.whatsapp.net`, { signal });
  }
  async function closeAll() {
    closed = true;
    const pending = [...teardowns.values()];
    const stopping = [...entries.values()].map(async entry => {
      let failure;
      try { await retire(entry); } catch (error) { failure = error; }
      try { await entry.promise; } catch (error) { failure ||= error; }
      await Promise.allSettled([...entry.renewals]);
      try { await repository.releaseConnection?.(entry.id, workerId); } catch (error) { failure ||= error; }
      if (failure) throw failure;
    });
    const results = await Promise.allSettled([...pending, ...stopping]);
    entries.clear();
    let closeError;
    try { await provider.close?.(); } catch (error) { closeError = error; }
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    if (closeError) throw closeError;
  }
  return { connect, disconnect, status, startConfigured, checkTeamNumber, closeAll };
}

module.exports = { createSessionManager, validateConnectionId };
