export class CnpjaError extends Error {
  constructor(message: string, public code = 'cnpja_error', public status = 502) { super(message); }
}

export const normalizeCnpj = (value: unknown) => String(value || '').replace(/\D/g, '');

export function isValidCnpj(value: unknown) {
  const cnpj = normalizeCnpj(value);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  const digit = (size: number) => {
    let sum = 0, weight = size - 7;
    for (let index = 0; index < size; index += 1) {
      sum += Number(cnpj[index]) * weight--;
      if (weight < 2) weight = 9;
    }
    const result = 11 - (sum % 11);
    return result >= 10 ? 0 : result;
  };
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13]);
}

export async function lookupCnpj(value: unknown) {
  const cnpj = normalizeCnpj(value);
  if (!isValidCnpj(cnpj)) throw new CnpjaError('CNPJ inválido.', 'invalid_cnpj', 400);
  const base = (Deno.env.get('CNPJA_BASE_URL') || 'https://open.cnpja.com').replace(/\/$/, '');
  const apiKey = Deno.env.get('CNPJA_API_KEY');
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'IbexCRM/1.0' };
  if (apiKey) headers.Authorization = apiKey;
  let response: Response;
  try {
    response = await fetch(`${base}/office/${cnpj}`, {
      headers, signal: AbortSignal.timeout(Number(Deno.env.get('CNPJA_TIMEOUT_MS') || 6000)),
    });
  } catch {
    throw new CnpjaError('A consulta CNPJá está temporariamente indisponível.', 'network_error', 503);
  }
  if (response.status === 404) throw new CnpjaError('CNPJ não encontrado.', 'not_found', 404);
  if (response.status === 429) throw new CnpjaError('Limite de consultas atingido. Use o preenchimento manual.', 'rate_limited', 503);
  if (!response.ok) throw new CnpjaError('A CNPJá recusou a consulta.', 'provider_error', 502);
  const data = await response.json();
  const status = data?.status?.text || data?.status?.name || '';
  const address = data?.address || {};
  const street = [address.street, address.number].filter(Boolean).join(', ');
  const location = [address.district, address.city, address.state].filter(Boolean).join(' - ');
  const zip = address.zip ? `CEP ${address.zip}` : '';
  const phone = data?.phones?.[0];
  return {
    cnpj, tradeName: data?.alias || '', legalName: data?.company?.name || '',
    address: [street, location, zip].filter(Boolean).join(', '),
    phone: phone?.number ? `${phone.area ? `(${phone.area}) ` : ''}${phone.number}` : '',
    status, active: /^ativa$/i.test(status), updatedAt: data?.updated || null,
    founded: data?.founded || null, headOffice: typeof data?.head === 'boolean' ? data.head : null,
    statusDate: data?.statusDate || null, statusReason: data?.reason?.text || '',
    legalNature: data?.company?.nature?.text || '',
    companySize: data?.company?.size?.text || data?.company?.size?.acronym || '',
    equity: Number(data?.company?.equity || 0),
    simplesOptant: data?.company?.simples?.optant === true,
    simeiOptant: data?.company?.simei?.optant === true,
    email: data?.emails?.[0]?.address || '',
    emails: (data?.emails || []).map((item: any) => item?.address).filter(Boolean),
    phones: (data?.phones || []).map((item: any) => item?.number ? `${item.area ? `(${item.area}) ` : ''}${item.number}` : '').filter(Boolean),
    mainActivity: data?.mainActivity ? { code: String(data.mainActivity.id || ''), text: data.mainActivity.text || '' } : null,
    sideActivities: (data?.sideActivities || []).map((item: any) => ({ code: String(item?.id || ''), text: item?.text || '' })),
    members: (data?.company?.members || []).map((item: any) => ({ name: item?.person?.name || '', role: item?.role?.text || '', since: item?.since || null })).filter((item: any) => item.name),
  };
}
