import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ResendEvent = {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    message_id?: string;
    created_at?: string;
    from?: string;
    to?: string[];
    subject?: string;
    bounce?: { message?: string; type?: string; subType?: string };
    failed?: { reason?: string };
  };
};

type ReceivedEmail = {
  id?: string;
  from?: string;
  to?: string[];
  subject?: string;
  text?: string | null;
  html?: string | null;
  message_id?: string | null;
};

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };
const MAX_WEBHOOK_BYTES = 256 * 1024;
const MAX_EMAIL_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGE_LENGTH = 20_000;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function decodeBase64(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function verifyWebhook(rawBody: string, headers: Headers, secret: string) {
  const id = headers.get('svix-id') || '';
  const timestamp = headers.get('svix-timestamp') || '';
  const signatureHeader = headers.get('svix-signature') || '';
  const timestampNumber = Number(timestamp);
  if (!id || !Number.isFinite(timestampNumber) || !signatureHeader || !secret.startsWith('whsec_')) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - timestampNumber) > MAX_CLOCK_SKEW_SECONDS) return false;

  try {
    const secretBytes = decodeBase64(secret.slice('whsec_'.length));
    const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`);
    const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, signed));
    return signatureHeader.split(' ').some(candidate => {
      const [version, encoded] = candidate.split(',');
      if (version !== 'v1' || !encoded) return false;
      try { return constantTimeEqual(expected, decodeBase64(encoded)); } catch { return false; }
    });
  } catch {
    return false;
  }
}

function parseMailbox(value = '') {
  const angleAddress = value.match(/<([^<>]+@[^<>]+)>\s*$/)?.[1];
  const email = (angleAddress || value).trim().toLowerCase();
  const name = angleAddress ? value.slice(0, value.lastIndexOf('<')).trim().replace(/^"|"$/g, '') : '';
  return { email, name };
}

function normalizeSubject(value = '') {
  const normalized = value.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  return (normalized || 'Sem assunto').slice(0, 200);
}

function htmlToText(value = '') {
  return value
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

async function readTextLimited(response: Response, maxBytes: number) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_WEBHOOK_BYTES) return json({ error: 'Payload muito grande.' }, 413);

  const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET') || '';
  const resendApiKey = Deno.env.get('RESEND_API_KEY') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!webhookSecret || !supabaseUrl || !serviceRoleKey) {
    console.error('[resend-inbound] Configuração obrigatória ausente.');
    return json({ error: 'Webhook indisponível.' }, 503);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BYTES) return json({ error: 'Payload muito grande.' }, 413);
  if (!await verifyWebhook(rawBody, request.headers, webhookSecret)) return json({ error: 'Assinatura inválida.' }, 400);

  let event: ResendEvent;
  try { event = JSON.parse(rawBody); } catch { return json({ error: 'JSON inválido.' }, 400); }
  const providerEmailId = event.data?.email_id?.trim();
  const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const deliveryStatusByEvent: Record<string, string> = {
    'email.sent': 'sent',
    'email.delivered': 'delivered',
    'email.delivery_delayed': 'delayed',
    'email.bounced': 'bounced',
    'email.failed': 'failed',
  };
  const deliveryStatus = event.type ? deliveryStatusByEvent[event.type] : undefined;
  if (deliveryStatus) {
    if (!providerEmailId) return json({ error: 'Evento sem email_id.' }, 400);
    const deliveryError = event.data?.bounce?.message || event.data?.failed?.reason || null;
    const { data: result, error: trackingError } = await db.rpc('apply_email_delivery_event', {
      p_provider_message_id: providerEmailId,
      p_status: deliveryStatus,
      p_error: deliveryError,
      p_event_at: event.created_at || event.data?.created_at || new Date().toISOString(),
    });
    if (trackingError) {
      console.error('[resend-inbound] Falha ao atualizar status de entrega.');
      return json({ error: 'Falha ao atualizar status de entrega.' }, 500);
    }
    return json({ received: true, tracked: true, status: deliveryStatus, updated: result });
  }

  if (event.type !== 'email.received') return json({ received: true, ignored: true });
  if (!providerEmailId) return json({ error: 'Evento sem email_id.' }, 400);
  if (!resendApiKey) return json({ error: 'Recebimento de conteúdo ainda não configurado.' }, 503);

  const { data: duplicate, error: duplicateError } = await db
    .from('inbox_messages').select('id').eq('provider_message_id', providerEmailId).maybeSingle();
  if (duplicateError) return json({ error: 'Falha ao verificar idempotência.' }, 500);
  if (duplicate) return json({ received: true, duplicate: true });

  const recipients = [...new Set((event.data?.to || []).map(item => parseMailbox(item).email).filter(Boolean))];
  if (!recipients.length) return json({ received: true, unmatched: true }, 202);
  const { data: inboxAddress, error: addressError } = await db
    .from('inbox_addresses').select('team_id,address').in('address', recipients).eq('is_active', true).limit(1).maybeSingle();
  if (addressError) return json({ error: 'Falha ao resolver a caixa de entrada.' }, 500);
  if (!inboxAddress) return json({ received: true, unmatched: true }, 202);

  const emailResponse = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(providerEmailId)}?html_format=cid`, {
    headers: { Authorization: `Bearer ${resendApiKey}`, 'User-Agent': 'IbexCRM/1.0' },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!emailResponse?.ok) {
    console.error(`[resend-inbound] Conteúdo indisponível (${emailResponse?.status || 'network'}).`);
    return json({ error: 'Não foi possível obter o conteúdo do e-mail.' }, 502);
  }
  const receivedPayload = await readTextLimited(emailResponse, MAX_EMAIL_RESPONSE_BYTES);
  let received: ReceivedEmail = {};
  if (receivedPayload !== null) {
    try { received = JSON.parse(receivedPayload) as ReceivedEmail; }
    catch { return json({ error: 'Resposta inválida da API de e-mail.' }, 502); }
  }
  const sender = parseMailbox(event.data?.from || received.from || '');
  if (!sender.email || !sender.email.includes('@')) return json({ received: true, unmatched_sender: true }, 202);

  const subject = normalizeSubject(event.data?.subject || received.subject);
  const bodyFallback = receivedPayload === null
    ? 'Mensagem recebida com conteúdo muito grande. Consulte o conteúdo completo no painel da Resend.'
    : 'Mensagem recebida sem conteúdo textual.';
  const body = ((received.text || '').trim() || htmlToText(received.html || '') || bodyFallback)
    .slice(0, MAX_MESSAGE_LENGTH);
  const createdAt = event.data?.created_at || event.created_at || new Date().toISOString();

  const { data: lead, error: leadError } = await db.from('leads')
    .select('id,full_name,company').eq('team_id', inboxAddress.team_id).ilike('email', sender.email).limit(1).maybeSingle();
  if (leadError) return json({ error: 'Falha ao identificar o Lead.' }, 500);

  let threadQuery = db.from('inbox_threads').select('id')
    .eq('team_id', inboxAddress.team_id).eq('channel', 'email').ilike('contact_email', sender.email).eq('subject', subject)
    .order('last_message_at', { ascending: false }).limit(1);
  const { data: existingThread, error: threadLookupError } = await threadQuery.maybeSingle();
  if (threadLookupError) return json({ error: 'Falha ao localizar a conversa.' }, 500);

  let threadId = existingThread?.id as string | undefined;
  if (!threadId) {
    const { data: newThread, error: createThreadError } = await db.from('inbox_threads').insert({
      team_id: inboxAddress.team_id,
      lead_id: lead?.id || null,
      channel: 'email',
      subject,
      contact_name: sender.name || lead?.full_name || sender.email,
      contact_email: sender.email,
      company: lead?.company || '',
      last_message_at: createdAt,
    }).select('id').single();
    if (createThreadError || !newThread) return json({ error: 'Falha ao criar a conversa.' }, 500);
    threadId = newThread.id;
  }

  const { error: messageError } = await db.from('inbox_messages').insert({
    team_id: inboxAddress.team_id,
    thread_id: threadId,
    direction: 'inbound',
    sender_user_id: null,
    sender_name: sender.name || lead?.full_name || sender.email,
    sender_email: sender.email,
    body,
    delivery_status: 'received',
    provider_message_id: providerEmailId,
    created_at: createdAt,
  });
  if (messageError) {
    if (messageError.code === '23505') return json({ received: true, duplicate: true });
    return json({ error: 'Falha ao salvar a mensagem.' }, 500);
  }
  const { error: updateError } = await db.from('inbox_threads').update({
    lead_id: lead?.id || null,
    contact_name: sender.name || lead?.full_name || sender.email,
    company: lead?.company || '',
    last_message_at: createdAt,
  }).eq('id', threadId).eq('team_id', inboxAddress.team_id);
  if (updateError) console.error('[resend-inbound] Mensagem salva, mas a conversa não foi atualizada.');

  return json({ received: true, threadId });
});
