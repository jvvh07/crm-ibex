'use strict';
const { httpError } = require('./auth');

function sourceUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./i, '');
    if (url.protocol !== 'https:' || !/^google\.(?:com|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2,3})$/i.test(host) || !url.pathname.startsWith('/maps/')) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}

function rowFor(lead, teamId, userId) {
  const source = sourceUrl(lead.mapsUrl);
  if (!source || typeof lead.name !== 'string' || !lead.name.trim()) throw httpError(422, 'Resultado sem origem válida.');
  return {
    team_id: teamId, owner_id: userId, full_name: lead.name.trim().slice(0, 200), company: lead.name.trim().slice(0, 200),
    phone: typeof lead.phone === 'string' ? lead.phone.slice(0, 40) : null,
    email: typeof lead.email === 'string' ? lead.email.slice(0, 320) : null,
    company_address: typeof lead.address === 'string' ? lead.address.slice(0, 500) : null,
    segment: typeof lead.category === 'string' ? lead.category.slice(0, 150) : null,
    source: 'Google Maps', stage: 'new', prospector_source_url: source,
    notes: `Origem: ${source}\nSite: ${typeof lead.website === 'string' ? lead.website.slice(0, 2048) : 'não informado'}`
  };
}

async function persistLeads({ db, rows }) {
  if (!db) throw httpError(503, 'Banco de dados indisponível.');
  const { data, error } = await db.from('leads').upsert(rows, { onConflict: 'team_id,prospector_source_url', ignoreDuplicates: true }).select('id');
  if (error) throw error;
  return { imported: data?.length || 0, ids: (data || []).map(item => item.id) };
}
module.exports = { rowFor, persistLeads };
