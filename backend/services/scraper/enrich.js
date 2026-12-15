'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const cheerio = require('cheerio');

// BlockList compares IPv6 addresses numerically, including expanded forms.
const blockedIpv6 = new net.BlockList();
blockedIpv6.addAddress('::', 'ipv6');
blockedIpv6.addAddress('::1', 'ipv6');
for (const [address, prefix] of [['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['::ffff:0:0', 96], ['2001:db8::', 32]]) {
  blockedIpv6.addSubnet(address, prefix, 'ipv6');
}

function publicAddress(address) {
  if (net.isIP(address) === 4) {
    const n = address.split('.').map(Number);
    return !(n[0] === 0 || n[0] === 10 || n[0] === 127 || n[0] >= 224 ||
      (n[0] === 169 && n[1] === 254) || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) ||
      (n[0] === 192 && n[1] === 168) || (n[0] === 100 && n[1] >= 64 && n[1] <= 127));
  }
  if (net.isIP(address) === 6) {
    return !blockedIpv6.check(address, 'ipv6');
  }
  return false;
}

async function resolveUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port && !['80', '443'].includes(url.port)) throw new Error('URL não permitida');
  const records = await dns.lookup(url.hostname, { all: true });
  if (!records.length || records.some(record => !publicAddress(record.address))) throw new Error('Destino não público');
  return { url, chosen: records[0] };
}

async function safeUrl(value) { return (await resolveUrl(value)).url; }

async function readPage(value, { signal } = {}) {
  if (signal?.aborted) throw new Error('Tempo esgotado');
  const { url, chosen } = await resolveUrl(value);
  if (signal?.aborted) throw new Error('Tempo esgotado');
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    let settled = false;
    const done = (error, result) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(result);
    };
    const abort = () => request.destroy(new Error('Tempo esgotado'));
    const request = transport.get(url, {
      timeout: 4000,
      headers: { 'User-Agent': 'IBEX-Prospector/1.0' },
      lookup(_hostname, options, callback) {
        if (options?.all) callback(null, [{ address: chosen.address, family: chosen.family }]);
        else callback(null, chosen.address, chosen.family);
      }
    }, response => {
      if (response.statusCode < 200 || response.statusCode >= 300 || !/text\/html/i.test(response.headers['content-type'] || '') || Number(response.headers['content-length'] || 0) > 1024 * 1024) {
        response.destroy(); done(null, ''); return;
      }
      const chunks = []; let bytes = 0;
      response.on('data', chunk => { bytes += chunk.length; if (bytes > 1024 * 1024) { response.destroy(); done(null, ''); } else chunks.push(chunk); });
      response.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
      response.on('error', error => done(error));
    });
    signal?.addEventListener('abort', abort, { once: true });
    request.on('timeout', () => request.destroy(new Error('Tempo de resposta excedido')));
    request.on('error', error => done(error));
  });
}

async function enrich(website, { signal } = {}) {
  if (!website) return { email: '', instagram: '', linkedin: '' };
  const result = { email: '', instagram: '', linkedin: '' };
  const deadline = AbortSignal.timeout(12000);
  const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let origin;
  try { origin = (await Promise.race([safeUrl(website), new Promise((_, reject) => bounded.addEventListener('abort', () => reject(new Error('Tempo esgotado')), { once: true }))])).origin; }
  catch { return result; }
  for (const pathname of ['/', '/contato', '/sobre']) {
    if (bounded.aborted) break;
    try {
      const $ = cheerio.load(await readPage(new URL(pathname, origin).href, { signal: bounded }));
      const text = $('body').text();
      const emails = [text, ...$('a[href^="mailto:"]').map((_, el) => $(el).attr('href').slice(7)).get()].join(' ').match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      if (!result.email) result.email = emails.find(email => !/example\.|sentry\.|wixpress\./i.test(email)) || '';
      $('a[href]').each((_, el) => {
        try {
          const link = new URL($(el).attr('href'), origin);
          if (!result.instagram && /(^|\.)instagram\.com$/i.test(link.hostname)) result.instagram = link.href;
          if (!result.linkedin && /(^|\.)linkedin\.com$/i.test(link.hostname) && link.pathname.startsWith('/company/')) result.linkedin = link.href;
        } catch {}
      });
    } catch {}
    if (result.email && result.instagram && result.linkedin) break;
  }
  return result;
}

module.exports = { enrich, safeUrl, publicAddress, readPage };
