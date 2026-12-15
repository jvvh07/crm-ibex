import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { sendFollowUp } from '../_shared/resend.ts';

const cors = { 'Access-Control-Allow-Origin': Deno.env.get('APP_URL') || '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (request.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405, headers: cors });
  const authorization = request.headers.get('Authorization') || '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } } });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: 'Não autenticado.' }, { status: 401, headers: cors });
  let input: Record<string, string>;
  try { input = await request.json(); } catch { return Response.json({ error: 'JSON inválido.' }, { status: 400, headers: cors }); }
  if (!input || Array.isArray(input) || typeof input !== 'object' ||
      ['leadId', 'subject', 'message', 'html', 'idempotencyKey'].some(key => input[key] != null && typeof input[key] !== 'string') ||
      (input.html && input.html.length > 100000) || (input.idempotencyKey && input.idempotencyKey.length > 256)) {
    return Response.json({ error: 'Dados de envio inválidos.' }, { status: 400, headers: cors });
  }
  if (!input.leadId || !input.subject || (!input.message && !input.html)) {
    return Response.json({ error: 'leadId, subject e conteúdo são obrigatórios.' }, { status: 400, headers: cors });
  }
  input.subject = input.subject.slice(0, 998);
  if (input.message) input.message = input.message.slice(0, 20000);
  const { data: lead, error: leadError } = await db.from('leads').select('id, team_id, full_name, email').eq('id', input.leadId).single();
  if (leadError || !lead) return Response.json({ error: 'Lead não encontrado ou não autorizado.' }, { status: 404, headers: cors });
  const { data: canWrite, error: permissionError } = await db.rpc('has_team_permission', { p_team_id: lead.team_id, p_permission: 'crm.write' });
  if (permissionError) return Response.json({ error: 'Não foi possível verificar a permissão.' }, { status: 503, headers: cors });
  if (canWrite !== true) return Response.json({ error: 'Sem permissão para enviar e-mails nesta equipe.' }, { status: 403, headers: cors });
  if (!lead.email) return Response.json({ error: 'O Lead não possui e-mail.' }, { status: 400, headers: cors });
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return Response.json({ error: 'Serviço de auditoria indisponível.' }, { status: 503, headers: cors });
  // Este cliente privilegiado nunca recebe o JWT nem é exposto ao navegador.
  const auditDb = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } });
  try {
    const requestKey = input.idempotencyKey || crypto.randomUUID();
    const keyBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([lead.team_id, user.id, requestKey])));
    const scopedKey = `ibex-${Array.from(new Uint8Array(keyBytes), byte => byte.toString(16).padStart(2, '0')).join('')}`;
    const sent = await sendFollowUp({ ...input, to: lead.email, leadName: lead.full_name, idempotencyKey: scopedKey });
    const { error: logError } = await auditDb.from('email_delivery_logs').insert({ team_id: lead.team_id, lead_id: lead.id, sent_by: user.id, recipient: lead.email, subject: input.subject, status: 'sent', provider_message_id: sent.id, metadata: { idempotency_key: sent.idempotencyKey } });
    if (logError) console.error('[send-followup] Falha ao registrar envio:', logError.message);
    return Response.json({ success: true, messageId: sent.id }, { status: 202, headers: cors });
  } catch (error) {
    const { error: logError } = await auditDb.from('email_delivery_logs').insert({ team_id: lead.team_id, lead_id: lead.id, sent_by: user.id, recipient: lead.email, subject: input.subject || 'Follow-up', status: 'failed', error_message: error instanceof Error ? error.message : 'Erro inesperado' });
    if (logError) console.error('[send-followup] Falha ao registrar erro:', logError.message);
    return Response.json({ error: error instanceof Error ? error.message : 'Falha no envio.' }, { status: 502, headers: cors });
  }
});
