import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CnpjaError, lookupCnpj } from '../_shared/cnpja.ts';
import { lookupPuxaApenas } from '../_shared/puxaapenas.ts';

const cors = { 'Access-Control-Allow-Origin': Deno.env.get('APP_URL') || '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  const authorization = request.headers.get('Authorization') || '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } } });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401, headers: cors });
  try {
    const { cnpj, provider = 'cnpja' } = await request.json();
    const company = provider === 'puxaapenas' ? await lookupPuxaApenas(cnpj) : provider === 'cnpja' ? await lookupCnpj(cnpj) : null;
    if (!company) return Response.json({ error: 'Provedor de consulta inválido.', fallbackManual: true }, { status: 400, headers: cors });
    return Response.json(company, { headers: cors });
  } catch (error) {
    const known = error instanceof CnpjaError;
    return Response.json({ error: error instanceof Error ? error.message : 'Falha na consulta.', fallbackManual: true }, { status: known ? error.status : 500, headers: cors });
  }
});
