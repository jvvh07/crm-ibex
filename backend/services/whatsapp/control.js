'use strict';
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sameToken(received, expected) {
  const a = Buffer.from(String(received || '')); const b = Buffer.from(String(expected || ''));
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function createControlServer({ sessions, token, host = '127.0.0.1', port = 3011 }) {
  if (!sessions || !token || String(token).length < 16) throw new TypeError('sessions and a strong control token are required');
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json');
      if (!sameToken(req.headers.authorization?.replace(/^Bearer\s+/i, ''), token)) { res.statusCode = 401; return res.end('{"error":"Unauthorized"}'); }
      const match = req.method === 'GET' && req.url?.match(/^\/connections\/([0-9a-f-]+)\/status$/i);
      if (!match || !UUID.test(match[1])) { res.statusCode = 404; return res.end('{"error":"Not found"}'); }
      try { res.end(JSON.stringify(sessions.status(match[1]))); }
      catch { res.statusCode = 400; res.end('{"error":"Invalid connection"}'); }
    });
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve({ url: `http://${host}:${address.port}`, close: () => new Promise(done => server.close(done)) });
    });
  });
}

function createControlClient({ baseUrl, token, fetchImpl = globalThis.fetch }) {
  if (!baseUrl || !token || !fetchImpl) return null;
  return { async status(id) {
    const response = await fetchImpl(`${String(baseUrl).replace(/\/$/, '')}/connections/${encodeURIComponent(id)}/status`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000) });
    if (!response.ok) throw new Error(`WhatsApp control returned ${response.status}`);
    return response.json();
  } };
}

module.exports = { createControlServer, createControlClient };
