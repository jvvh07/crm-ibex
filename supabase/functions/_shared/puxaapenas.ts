import { CnpjaError, isValidCnpj, normalizeCnpj } from './cnpja.ts';

const first = (...values: unknown[]) => values.find(value => value !== undefined && value !== null && String(value).trim() !== '') || '';

export async function lookupPuxaApenas(value: unknown) {
  const cnpj = normalizeCnpj(value);
  if (!isValidCnpj(cnpj)) throw new CnpjaError('CNPJ inválido.', 'invalid_cnpj', 400);
  const token = Deno.env.get('PUXAPENAS_API_TOKEN');
  if (!token) throw new CnpjaError('Consulta CNPJ v2 não configurada.', 'provider_not_configured', 503);
  const endpoint = new URL(Deno.env.get('PUXAPENAS_BASE_URL') || 'https://api.puxapenas.com/consultar');
  endpoint.searchParams.set('token', token);
  endpoint.searchParams.set('modulo', Deno.env.get('PUXAPENAS_MODULE') || 'cnpj_v1');
  endpoint.searchParams.set('cnpj', cnpj);
  let response: Response;
  try {
    response = await fetch(endpoint, { headers: { Accept: 'application/json', 'User-Agent': 'IbexCRM/1.0' }, signal: AbortSignal.timeout(Number(Deno.env.get('PUXAPENAS_TIMEOUT_MS') || 6000)) });
  } catch {
    throw new CnpjaError('Consulta CNPJ v2 está temporariamente indisponível.', 'network_error', 503);
  }
  if (response.status === 404) throw new CnpjaError('CNPJ não encontrado.', 'not_found', 404);
  if (response.status === 429) throw new CnpjaError('Limite da Consulta CNPJ v2 atingido. Tente novamente mais tarde.', 'rate_limited', 503);
  if (!response.ok) throw new CnpjaError('Consulta CNPJ v2 não pôde concluir a solicitação.', 'provider_error', 502);
  const raw = await response.json();
  const embeddedError = raw?.data?.error || raw?.error;
  const providerStatus = Number(raw?.status || embeddedError?.code || 0);
  if (embeddedError || providerStatus >= 400) {
    if (providerStatus === 404) throw new CnpjaError('CNPJ não encontrado.', 'not_found', 404);
    if (providerStatus === 429) throw new CnpjaError('Limite da Consulta CNPJ v2 atingido. Tente novamente mais tarde.', 'rate_limited', 503);
    throw new CnpjaError('Consulta CNPJ v2 não pôde concluir a solicitação.', 'provider_error', 502);
  }
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw?.resultado && typeof raw.resultado === 'object' ? raw.resultado : raw;
  const status = String(first(data?.situacao_cadastral, data?.situacao, data?.status));
  const street = first(data?.logradouro, data?.endereco, data?.street);
  const number = first(data?.numero, data?.number);
  const location = [first(data?.bairro), first(data?.municipio, data?.cidade, data?.city), first(data?.uf, data?.estado, data?.state)].filter(Boolean).join(' - ');
  const zip = first(data?.cep, data?.zip);
  const phone = String(first(data?.telefone, data?.telefone_1, data?.phone));
  const email = String(first(data?.email, data?.email_principal));
  const legalName = String(first(data?.razao_social, data?.nome_empresarial, data?.legal_name, data?.nome));
  const tradeName = String(first(data?.nome_fantasia, data?.fantasia, data?.trade_name));
  if (!legalName && !tradeName) throw new CnpjaError('Resposta incompleta da Consulta CNPJ v2.', 'invalid_response', 502);
  return {
    cnpj: normalizeCnpj(first(data?.cnpj, data?.documento, cnpj)), tradeName, legalName,
    address: [[street, number].filter(Boolean).join(', '), location, zip ? `CEP ${zip}` : ''].filter(Boolean).join(', '),
    phone, status, active: /^(ativa|ativo|regular)$/i.test(status),
    updatedAt: first(data?.atualizado_em, data?.updated_at) || null, founded: first(data?.data_abertura, data?.abertura) || null,
    headOffice: /matriz/i.test(String(first(data?.tipo, data?.tipo_unidade))) ? true : /filial/i.test(String(first(data?.tipo, data?.tipo_unidade))) ? false : null,
    statusDate: first(data?.data_situacao, data?.situacao_data) || null, statusReason: String(first(data?.motivo_situacao, data?.situacao_motivo)),
    legalNature: String(first(data?.natureza_juridica, data?.natureza)), companySize: String(first(data?.porte, data?.company_size)),
    equity: Number(first(data?.capital_social, data?.equity) || 0), simplesOptant: /sim|optante/i.test(String(first(data?.simples_nacional, data?.opcao_simples))),
    simeiOptant: /sim|optante/i.test(String(first(data?.simei, data?.mei))), email, emails: email ? [email] : [], phones: phone ? [phone] : [],
    mainActivity: null, sideActivities: [], members: [], source: 'puxaapenas',
  };
}
