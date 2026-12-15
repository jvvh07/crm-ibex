'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { normalizePhone } = require('./phone');

const TEAM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createWhatsappManager(deps = {}) {
  const sessions = new Map();
  const sessionRoot = deps.sessionRoot || path.resolve(__dirname, '../../.whatsapp-sessions');
  const qrToDataUrl = deps.qrToDataUrl || (value => require('qrcode').toDataURL(value));
  const authState = deps.authState || (async dir => (await import('@whiskeysockets/baileys')).useMultiFileAuthState(dir));
  const makeSocket = deps.makeSocket || (async state => {
    const baileys = await import('@whiskeysockets/baileys');
    return baileys.default({ auth: state, printQRInTerminal: false, markOnlineOnConnect: false });
  });

  function validate(teamId) {
    if (!TEAM_ID.test(String(teamId || ''))) throw new TypeError('Equipe inválida');
    return String(teamId).toLowerCase();
  }
  function sessionPath(teamId) { return path.join(sessionRoot, validate(teamId)); }
  function statusOf(entry) {
    if (!entry) return { status: 'disconnected' };
    if (entry.status === 'qr' && entry.qrDataUrl) return { status: 'qr', qrDataUrl: entry.qrDataUrl };
    return { status: entry.status, ...(entry.message ? { message: entry.message } : {}) };
  }
  function retire(entry) {
    entry.generation++;
    for (const [event, handler] of entry.listeners) entry.socket?.ev?.off?.(event, handler);
    entry.listeners = [];
    const old = entry.socket;
    entry.socket = null;
    try { old?.end?.(new Error('IBEX session retired')); } catch {}
  }
  async function start(teamId, entry) {
    const dir = sessionPath(teamId);
    await fs.promises.mkdir(dir, { recursive: true });
    const { state, saveCreds } = await authState(dir);
    if (sessions.get(teamId) !== entry) return statusOf(entry);
    const socket = await makeSocket(state);
    if (sessions.get(teamId) !== entry) { try { socket.end?.(); } catch {} return statusOf(entry); }
    entry.socket = socket;
    const generation = ++entry.generation;
    const onCreds = () => { void Promise.resolve(saveCreds()).catch(() => {}); };
    const onConnection = update => {
      if (sessions.get(teamId) !== entry || generation !== entry.generation) return;
      if (update.qr) {
        entry.status = 'connecting'; entry.qrDataUrl = '';
        void qrToDataUrl(update.qr).then(dataUrl => {
          if (sessions.get(teamId) === entry && generation === entry.generation) {
            entry.status = 'qr'; entry.qrDataUrl = dataUrl; entry.message = '';
          }
        }).catch(() => { if (generation === entry.generation) { entry.status = 'error'; entry.message = 'QR indisponível.'; } });
      }
      if (update.connection === 'open') { entry.status = 'connected'; entry.qrDataUrl = ''; entry.message = ''; entry.retries = 0; }
      if (update.connection === 'close') {
        const loggedOut = update.lastDisconnect?.error?.output?.statusCode === 401;
        retire(entry);
        entry.status = loggedOut ? 'disconnected' : 'connecting';
        entry.qrDataUrl = '';
        if (!loggedOut && entry.retries < 2) {
          const delay = 1000 * (2 ** entry.retries++);
          entry.timer = setTimeout(() => { entry.timer = null; void start(teamId, entry).catch(() => { entry.status = 'error'; entry.message = 'Falha na reconexão.'; }); }, delay);
          entry.timer.unref?.();
        } else if (!loggedOut) { entry.status = 'error'; entry.message = 'Conexão encerrada.'; }
      }
    };
    socket.ev.on('creds.update', onCreds);
    socket.ev.on('connection.update', onConnection);
    entry.listeners = [['creds.update', onCreds], ['connection.update', onConnection]];
    return statusOf(entry);
  }
  async function connect(value) {
    const teamId = validate(value);
    const current = sessions.get(teamId);
    if (current?.startPromise) return current.startPromise;
    if (current && ['connected', 'qr', 'connecting'].includes(current.status) && current.socket) return statusOf(current);
    const entry = current || { status: 'connecting', qrDataUrl: '', message: '', socket: null, listeners: [], generation: 0, retries: 0, timer: null };
    entry.status = 'connecting'; entry.message = '';
    sessions.set(teamId, entry);
    entry.startPromise = start(teamId, entry).catch(error => {
      if (sessions.get(teamId) === entry) { entry.status = 'error'; entry.message = 'Falha ao iniciar sessão.'; }
      throw error;
    }).finally(() => { entry.startPromise = null; });
    return entry.startPromise;
  }
  function getStatus(value) {
    const teamId = validate(value);
    const entry = sessions.get(teamId);
    if (!entry && fs.existsSync(path.join(sessionPath(teamId), 'creds.json'))) {
      void connect(teamId).catch(() => {});
      return { status: 'connecting' };
    }
    return statusOf(entry);
  }
  async function disconnect(value) {
    const teamId = validate(value);
    const entry = sessions.get(teamId);
    if (entry) {
      sessions.delete(teamId);
      if (entry.timer) clearTimeout(entry.timer);
      retire(entry);
    }
    await fs.promises.rm(sessionPath(teamId), { recursive: true, force: true });
    return { status: 'disconnected' };
  }
  async function check(value, phone, { signal } = {}) {
    const teamId = validate(value);
    if (signal?.aborted) return 'unknown';
    if (deps.sharedManager?.checkTeamNumber) {
      try {
        const result = await deps.sharedManager.checkTeamNumber(teamId, phone, { signal });
        return ['active', 'not_found'].includes(result) ? result : 'unknown';
      } catch { return 'unknown'; }
    }
    const entry = sessions.get(teamId);
    const number = normalizePhone(phone);
    if (!entry || entry.status !== 'connected' || !entry.socket?.user || !number.isMobile) return 'unknown';
    let timer;
    let abortHandler;
    try {
      const result = await Promise.race([
        entry.socket.onWhatsApp(`${number.phoneE164.slice(1)}@s.whatsapp.net`),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('lookup timeout')), 8000); timer.unref?.(); }),
        new Promise((_, reject) => { abortHandler = () => reject(new Error('aborted')); signal?.addEventListener('abort', abortHandler, { once: true }); })
      ]);
      return result?.[0]?.exists === true ? 'active' : result?.[0]?.exists === false ? 'not_found' : 'unknown';
    } catch { return 'unknown'; }
    finally { clearTimeout(timer); if (abortHandler) signal?.removeEventListener('abort', abortHandler); }
  }
  async function closeAll() {
    for (const entry of sessions.values()) { if (entry.timer) clearTimeout(entry.timer); retire(entry); }
    sessions.clear();
  }
  return { connect, getStatus, disconnect, check, closeAll };
}

module.exports = { ...createWhatsappManager(), createWhatsappManager };
