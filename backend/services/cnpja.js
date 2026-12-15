'use strict';

const DEFAULT_BASE_URL = 'https://open.cnpja.com';
const DEFAULT_PUXAPENAS_BASE_URL = 'https://api.puxapenas.com/consultar';
const cache = new Map();

class CnpjaError extends Error {
  constructor(message, { code = 'cnpja_error', status = 502, retryable = true } = {}) {
    super(message);
    this.name = 'CnpjaError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function normalizeCnpj(value) {
  return String(value || '').replace(/\D/g, '');
}

function isValidCnpj(value) {
  const cnpj = normalizeCnpj(value);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  const digit = size => {
    let sum = 0;
    let weight = size - 7;
    for (let index = 0; index < size; index += 1) {
      sum += Number(cnpj[index]) * weight--;
      if (weight < 2) weight = 9;
    }
    const result = 11 - (sum % 11);
    return result >= 10 ? 0 : result;
  };
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}

function formatPhone(phone) {
  if (!phone?.number) return '';
  const area = String(phone.area || '').replace(/\D/g, '');
  const number = String(phone.number || '').replace(/\D/g, '');
  return area ? `(${area}) ${number}` : number;
}

function formatAddress(address = {}) {
  const street = [address.street, address.number].filter(Boolean).join(', ');
  const complement = address.details ? ` - ${address.details}` : '';
  const location = [address.district, address.city, address.state].filter(Boolean).join(' - ');
  const zip = address.zip ? `CEP ${address.zip}` : '';
  return [street + complement, location, zip].filter(Boolean).join(', ');
}

function normalizeOffice(data) {
  const status = data?.status?.text || data?.status?.name || '';
  return {
    cnpj: normalizeCnpj(data?.taxId),
    tradeName: data?.alias || '',
    legalName: data?.company?.name || '',
    address: formatAddress(data?.address),
    phone: formatPhone(data?.phones?.[0]),
    status,
    active: /^ativa$/i.test(status),
    updatedAt: data?.updated || null,
    founded: data?.founded || null,
    headOffice: typeof data?.head === 'boolean' ? data.head : null,
    statusDate: data?.statusDate || null,
    statusReason: data?.reason?.text || '',
    legalNature: data?.company?.nature?.text || '',
    companySize: data?.company?.size?.text || data?.company?.size?.acronym || '',
    equity: Number(data?.company?.equity || 0),
    simplesOptant: data?.company?.simples?.optant === true,
    simeiOptant: data?.company?.simei?.optant === true,
    email: data?.emails?.[0]?.address || '',
    emails: (data?.emails || []).map(item => item?.address).filter(Boolean),
    phones: (data?.phones || []).map(formatPhone).filter(Boolean),
    mainActivity: data?.mainActivity ? { code: String(data.mainActivity.id || ''), text: data.mainActivity.text || '' } : null,
    sideActivities: (data?.sideActivities || []).map(item => ({ code: String(item?.id || ''), text: item?.text || '' })),
    members: (data?.company?.members || []).map(item => ({ name: item?.person?.name || '', role: item?.role?.text || '', since: item?.since || null })).filter(item => item.name),
  };
}

function firstValue(...values) {
  return values.find(value => value !== undefined && value !== null && String(value).trim() !== '') || '';
}

function normalizePuxaApenas(data, cnpj) {
  const source = data?.data && typeof data.data === 'object' ? data.data : data?.resultado && typeof data.resultado === 'object' ? data.resultado : data;
  const status = String(firstValue(source?.situacao_cadastral, source?.situacao, source?.status, source?.status_cadastral));
  const street = firstValue(source?.logradouro, source?.endereco, source?.street);
  const number = firstValue(source?.numero, source?.number);
  const location = [firstValue(source?.bairro, source?.district), firstValue(source?.municipio, source?.cidade, source?.city), firstValue(source?.uf, source?.estado, source?.state)].filter(Boolean).join(' - ');
  const zip = firstValue(source?.cep, source?.zip);
  const emails = [firstValue(source?.email, source?.email_principal)].filter(Boolean);
  const phones = [firstValue(source?.telefone, source?.telefone_1, source?.phone)].filter(Boolean);
  const activities = Array.isArray(source?.atividades_secundarias) ? source.atividades_secundarias : [];
  return {
    cnpj: normalizeCnpj(firstValue(source?.cnpj, source?.documento, cnpj)),
    tradeName: String(firstValue(source?.nome_fantasia, source?.fantasia, source?.trade_name)),
    legalName: String(firstValue(source?.razao_social, source?.nome_empresarial, source?.legal_name, source?.nome)),
    address: [[street, number].filter(Boolean).join(', '), location, zip ? `CEP ${zip}` : ''].filter(Boolean).join(', '),
    phone: String(phones[0] || ''), status, active: /^(ativa|ativo|regular)$/i.test(status),
    updatedAt: firstValue(source?.atualizado_em, source?.updated_at) || null,
    founded: firstValue(source?.data_abertura, source?.abertura, source?.founded) || null,
    headOffice: /matriz/i.test(String(firstValue(source?.tipo, source?.tipo_unidade))) ? true : /filial/i.test(String(firstValue(source?.tipo, source?.tipo_unidade))) ? false : null,
    statusDate: firstValue(source?.data_situacao, source?.situacao_data) || null,
    statusReason: String(firstValue(source?.motivo_situacao, source?.situacao_motivo)),
    legalNature: String(firstValue(source?.natureza_juridica, source?.natureza)),
    companySize: String(firstValue(source?.porte, source?.company_size)), equity: Number(firstValue(source?.capital_social, source?.equity) || 0),
    simplesOptant: /sim|optante/i.test(String(firstValue(source?.simples_nacional, source?.opcao_simples))),
    simeiOptant: /sim|optante/i.test(String(firstValue(source?.simei, source?.mei))),
    email: String(emails[0] || ''), emails, phones,
    mainActivity: source?.cnae_principal ? { code: String(firstValue(source?.cnae_principal?.codigo, source?.cnae_principal?.code, source?.cnae)), text: String(firstValue(source?.cnae_principal?.descricao, source?.cnae_principal?.text, source?.atividade_principal)) } : null,
    sideActivities: activities.map(item => ({ code: String(firstValue(item?.codigo, item?.code)), text: String(firstValue(item?.descricao, item?.text)) })).filter(item => item.text),
    members: [], source: 'puxaapenas',
  };
}

async function lookupPuxaApenas(value, { fetchImpl = globalThis.fetch, token = process.env.PUXAPENAS_API_TOKEN, baseUrl = process.env.PUXAPENAS_BASE_URL || DEFAULT_PUXAPENAS_BASE_URL, module = process.env.PUXAPENAS_MODULE || 'cnpj_v1' } = {}) {
  const cnpj = normalizeCnpj(value);
  if (!isValidCnpj(cnpj)) throw new CnpjaError('CNPJ inválido.', { code: 'invalid_cnpj', status: 400, retryable: false });
  if (!token) throw new CnpjaError('Consulta CNPJ v2 não configurada.', { code: 'provider_not_configured', status: 503, retryable: false });
  const url = new URL(baseUrl);
  url.searchParams.set('token', token);
  url.searchParams.set('modulo', module);
  url.searchParams.set('cnpj', cnpj);
  let response;
  try {
    response = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': 'IbexCRM/1.0' }, signal: AbortSignal.timeout(Number.parseInt(process.env.PUXAPENAS_TIMEOUT_MS || '6000', 10) || 6000) });
  } catch (cause) {
    throw new CnpjaError('Consulta CNPJ v2 está temporariamente indisponível.', { code: cause?.name === 'TimeoutError' ? 'timeout' : 'network_error' });
  }
  if (response.status === 404) throw new CnpjaError('CNPJ não encontrado.', { code: 'not_found', status: 404, retryable: false });
  if (response.status === 429) throw new CnpjaError('Limite da Consulta CNPJ v2 atingido. Tente novamente mais tarde.', { code: 'rate_limited', status: 503 });
  if (!response.ok) throw new CnpjaError('Consulta CNPJ v2 não pôde concluir a solicitação.');
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new CnpjaError('Resposta inválida da Consulta CNPJ v2.');
  const embeddedError = data?.data?.error || data?.error;
  const providerStatus = Number(data?.status || embeddedError?.code || 0);
  if (embeddedError || providerStatus >= 400) {
    if (providerStatus === 404) throw new CnpjaError('CNPJ não encontrado.', { code: 'not_found', status: 404, retryable: false });
    if (providerStatus === 429) throw new CnpjaError('Limite da Consulta CNPJ v2 atingido. Tente novamente mais tarde.', { code: 'rate_limited', status: 503 });
    throw new CnpjaError('Consulta CNPJ v2 não pôde concluir a solicitação.', { code: 'provider_error', status: 502 });
  }
  const normalized = normalizePuxaApenas(data, cnpj);
  if (!normalized.legalName && !normalized.tradeName) throw new CnpjaError('Resposta incompleta da Consulta CNPJ v2.');
  return normalized;
}

async function lookupCnpj(value, { fetchImpl = globalThis.fetch, provider = 'cnpja', ...providerOptions } = {}) {
  const cnpj = normalizeCnpj(value);
  if (!isValidCnpj(cnpj)) {
    throw new CnpjaError('CNPJ inválido.', { code: 'invalid_cnpj', status: 400, retryable: false });
  }
  if (typeof fetchImpl !== 'function') throw new CnpjaError('Cliente HTTP indisponível.');

  const now = Date.now();
  const cacheKey = `${provider}:${cnpj}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) return { ...cached.value };

  if (provider === 'puxaapenas') {
    const normalized = await lookupPuxaApenas(cnpj, { fetchImpl, ...providerOptions });
    const ttlMs = Number.parseInt(process.env.CNPJA_CACHE_TTL_MS || '86400000', 10);
    cache.set(cacheKey, { value: normalized, expiresAt: now + (Number.isFinite(ttlMs) ? ttlMs : 86400000) });
    return { ...normalized };
  }
  if (provider !== 'cnpja') throw new CnpjaError('Provedor de consulta inválido.', { code: 'invalid_provider', status: 400, retryable: false });

  const baseUrl = (process.env.CNPJA_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '');
  const timeoutMs = Number.parseInt(process.env.CNPJA_TIMEOUT_MS || '6000', 10);
  const headers = { Accept: 'application/json', 'User-Agent': 'IbexCRM/1.0' };
  if (process.env.CNPJA_API_KEY) headers.Authorization = process.env.CNPJA_API_KEY;

  let response;
  try {
    response = await fetchImpl(`${baseUrl}/office/${cnpj}`, {
      headers,
      signal: AbortSignal.timeout(Number.isFinite(timeoutMs) ? timeoutMs : 6000),
    });
  } catch (cause) {
    throw new CnpjaError('A consulta CNPJá está temporariamente indisponível.', {
      code: cause?.name === 'TimeoutError' ? 'timeout' : 'network_error',
    });
  }

  if (response.status === 404) {
    throw new CnpjaError('CNPJ não encontrado.', { code: 'not_found', status: 404, retryable: false });
  }
  if (response.status === 429) {
    throw new CnpjaError('Limite de consultas da CNPJá atingido. Preencha os dados manualmente.', {
      code: 'rate_limited', status: 503,
    });
  }
  if (!response.ok) throw new CnpjaError('Não foi possível consultar a CNPJá neste momento.');

  const data = await response.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new CnpjaError('Resposta inválida da CNPJá.');
  const normalized = normalizeOffice(data);
  const ttlMs = Number.parseInt(process.env.CNPJA_CACHE_TTL_MS || '86400000', 10);
  cache.set(cacheKey, { value: normalized, expiresAt: now + (Number.isFinite(ttlMs) ? ttlMs : 86400000) });
  if (cache.size > 1000) {
    for (const [key, entry] of cache) if (entry.expiresAt <= now) cache.delete(key);
    if (cache.size > 1000) cache.delete(cache.keys().next().value);
  }
  return { ...normalized };
}

module.exports = { CnpjaError, isValidCnpj, lookupCnpj, lookupPuxaApenas, normalizeCnpj, normalizeOffice, normalizePuxaApenas };
