'use strict';

function createProviderAdapter(deps = {}) {
  const authState = deps.authState || (async dir => (await import('@whiskeysockets/baileys')).useMultiFileAuthState(dir));
  const makeSocket = deps.makeSocket || (async state => {
    const baileys = await import('@whiskeysockets/baileys');
    return baileys.default({ auth: state, printQRInTerminal: false, markOnlineOnConnect: false });
  });
  const qrToDataUrl = deps.qrToDataUrl || (value => require('qrcode').toDataURL(value));
  const sessions = new Set();

  async function connect({ connectionId, sessionPath, onStatus = () => {}, onMessage = () => {} }) {
    const { state, saveCreds } = await authState(sessionPath);
    const socket = await makeSocket(state);
    const listeners = [];
    let qrGeneration = 0;
    function listen(name, handler) { socket.ev.on(name, handler); listeners.push([name, handler]); }
    listen('creds.update', () => { void Promise.resolve().then(saveCreds).catch(() => {}); });
    listen('connection.update', update => {
      if (update.qr) {
        const generation = ++qrGeneration;
        void Promise.resolve().then(() => qrToDataUrl(update.qr)).then(qrDataUrl => {
          if (generation === qrGeneration && !session.closed) onStatus({ status: 'qr', qrDataUrl });
        }).catch(() => { if (generation === qrGeneration && !session.closed) onStatus({ status: 'error' }); });
      }
      if (update.connection === 'open') { qrGeneration++; onStatus({ status: 'connected' }); }
      if (update.connection === 'close') onStatus({
        status: 'closed', loggedOut: update.lastDisconnect?.error?.output?.statusCode === 401
      });
    });
    listen('messages.upsert', update => {
      for (const raw of update?.messages || []) void Promise.resolve().then(() => onMessage({ connectionId, raw })).catch(() => {});
    });
    const session = { connectionId, socket, listeners, closed: false };
    sessions.add(session);
    return session;
  }

  async function disconnect(session, { logout = false } = {}) {
    if (!session || session.closed) return;
    session.closed = true;
    sessions.delete(session);
    for (const [name, handler] of session.listeners) session.socket.ev.off?.(name, handler);
    try {
      if (logout) await session.socket.logout?.();
    } finally {
      session.socket.end?.();
    }
  }

  async function send(session, jid, content) {
    if (typeof session === 'string') session = [...sessions].find(item => item.connectionId === session);
    if (!session || session.closed) throw new Error('WhatsApp session is disconnected');
    return session.socket.sendMessage(jid, content);
  }

  async function checkNumber(session, jid, { signal } = {}) {
    if (!session || session.closed || signal?.aborted || !session.socket.user) return 'unknown';
    let timer;
    let abortHandler;
    try {
      const result = await Promise.race([
        session.socket.onWhatsApp(jid),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('lookup timeout')), 8000); timer.unref?.(); }),
        new Promise((_, reject) => {
          abortHandler = () => reject(new Error('lookup aborted'));
          signal?.addEventListener('abort', abortHandler, { once: true });
        })
      ]);
      return result?.[0]?.exists === true ? 'active' : result?.[0]?.exists === false ? 'not_found' : 'unknown';
    } catch { return 'unknown'; }
    finally { clearTimeout(timer); if (abortHandler) signal?.removeEventListener('abort', abortHandler); }
  }

  async function downloadMedia(session, rawMessage, type = 'buffer') {
    if (!session || session.closed) throw new Error('WhatsApp session is disconnected');
    const baileys = await import('@whiskeysockets/baileys');
    return baileys.downloadMediaMessage(rawMessage, type, {}, { logger: deps.logger, reuploadRequest: session.socket.updateMediaMessage });
  }

  async function close() { await Promise.all([...sessions].map(session => disconnect(session))); }
  return { connect, disconnect, send, downloadMedia, checkNumber, close };
}

module.exports = { createProviderAdapter };
