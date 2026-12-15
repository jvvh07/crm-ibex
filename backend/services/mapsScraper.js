'use strict';
const crypto = require('node:crypto');
const { scrapeMaps } = require('./scraper/maps');
const { enrich } = require('./scraper/enrich');
const whatsapp = require('./scraper/whatsapp');
const { normalizePhone } = require('./scraper/phone');

function abortIfNeeded(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Busca cancelada'), { name: 'AbortError' });
}

function canonicalMapsUrl(value) {
  const url = new URL(value);
  const host = url.hostname.replace(/^www\./i, '');
  if (!/^google\.(?:com|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2,3})$/i.test(host) || !url.pathname.startsWith('/maps/place/')) throw new Error('Link Maps inválido');
  // O segmento /data contém a identidade real do local. Removê-lo faria
  // filiais com o mesmo nome colidirem; apenas query/hash de navegação saem.
  return `${url.origin}${url.pathname.replace(/\/$/, '')}`;
}

function createMapsJob(deps = {}) {
  const maps = deps.scrapeMaps || scrapeMaps;
  const websiteEnrich = deps.enrich || enrich;
  const check = deps.check || whatsapp.check;
  return async function runMapsJob({ query, limit, teamId, signal, onProgress = () => {}, onLead = () => {} }) {
    abortIfNeeded(signal);
    const leads = [];
    const seen = new Set();
    const processPlace = async place => {
      abortIfNeeded(signal);
      if (!place?.name || !place.mapsUrl) return;
      let mapsUrl;
      try { mapsUrl = canonicalMapsUrl(place.mapsUrl); } catch { return; }
      if (seen.has(mapsUrl)) return;
      seen.add(mapsUrl);
      const normalized = normalizePhone(place.phone);
      const info = place.website ? await websiteEnrich(place.website, { signal }).catch(() => ({})) : {};
      abortIfNeeded(signal);
      const whatsappStatus = normalized.isMobile ? await check(teamId, normalized.phoneE164, { signal }).catch(() => 'unknown') : 'unknown';
      abortIfNeeded(signal);
      const lead = {
        id: crypto.createHash('sha256').update(mapsUrl).digest('hex'),
        name: String(place.name).trim(),
        ...normalized,
        whatsapp: ['active', 'not_found'].includes(whatsappStatus) ? whatsappStatus : 'unknown',
        email: info.email || '', website: place.website || '', address: place.address || '',
        category: place.category || '', mapsUrl,
        latitude: Number.isFinite(place.latitude) ? place.latitude : null,
        longitude: Number.isFinite(place.longitude) ? place.longitude : null
      };
      leads.push(lead);
      onLead(lead);
      onProgress(Math.min(95, 55 + Math.round(leads.length / limit * 40)), `Processados ${leads.length} leads`);
    };
    await maps(query, limit, {
      signal,
      onProgress(progress, message) {
        if (Number(progress) <= 35) onProgress(progress, message);
      },
      onPlace: processPlace
    });
    abortIfNeeded(signal);
    return leads;
  };
}

const runMapsJob = createMapsJob();
module.exports = { runMapsJob, createMapsJob, canonicalMapsUrl };
