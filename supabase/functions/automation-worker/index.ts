// IBEX CRM — worker de retomada de automações.
// Agende um POST para esta Edge Function pelo Supabase Cron. Ela usa a chave
// service_role somente no ambiente do Supabase e jamais é carregada pelo CRM.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { sendFollowUp } from '../_shared/resend.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cronSecret = Deno.env.get('AUTOMATION_CRON_SECRET');
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  // The gateway permits Cron without JWT: never claim privileged jobs unless
  // a server secret is configured and the request supplies that exact secret.
  if (!cronSecret?.trim()) {
    return new Response('Worker unavailable', { status: 503 });
  }
  if (request.headers.get('x-automation-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const { data: jobs, error } = await db.rpc('claim_due_automation_jobs', { p_limit: 25 });
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const results = await Promise.all((jobs || []).map(async (job) => {
    try {
      const { data: automation, error: automationError } = await db
        .from('automations').select('definition').eq('id', job.automation_id).single();
      if (automationError) throw automationError;
      const nodes = automation.definition?.nodes || [];
      const delayedNode = nodes.find((node: { id: string }) => node.id === job.node_id);
      if (!delayedNode) throw new Error('Nó de delay não existe mais no workflow.');

      const nextNodeIds = delayedNode.next || [];
      const nextNodes = nodes.filter((node: { id: string }) => nextNodeIds.includes(node.id));
      const emailNodes = nextNodes.filter((node: { tool?: string }) => node.tool === 'email');
      if (emailNodes.length) {
        if (!job.lead_id) throw new Error('O nó de e-mail exige um Lead associado à execução.');
        const { data: lead, error: leadError } = await db.from('leads').select('id, team_id, full_name, company, email').eq('id', job.lead_id).single();
        if (leadError || !lead?.email) throw new Error('Lead ou e-mail do Lead não encontrado.');
        const interpolate = (value: string) => String(value || '')
          .replaceAll('{{lead.name}}', lead.full_name || '')
          .replaceAll('{{lead.company}}', lead.company || '');
        for (const node of emailNodes) {
          const config = node.config || {};
          const subject = interpolate(config.subject || node.title || 'Follow-up');
          const sent = await sendFollowUp({
            to: lead.email, leadName: lead.full_name || 'Olá', subject,
            message: interpolate(config.message || node.desc || ''),
            ctaLabel: config.ctaLabel || '', ctaUrl: config.ctaUrl || '',
            idempotencyKey: `automation-${job.automation_id}-${job.id}-${node.id}`,
          });
          await db.from('email_delivery_logs').insert({
            team_id: job.team_id, lead_id: lead.id, recipient: lead.email, subject,
            status: 'sent', provider_message_id: sent.id,
            metadata: { automation_id: job.automation_id, node_id: node.id, idempotency_key: sent.idempotencyKey },
          });
          await db.from('automation_execution_logs').insert({
            team_id: job.team_id, automation_id: job.automation_id, lead_id: lead.id,
            node_id: node.id, status: 'success', message: 'Follow-up enviado via Resend.',
            payload: { provider_message_id: sent.id }, finished_at: new Date().toISOString(),
          });
        }
      }
      await db.from('automation_execution_logs').insert({
        team_id: job.team_id, automation_id: job.automation_id, lead_id: job.lead_id,
        node_id: job.node_id, status: 'success', message: 'Delay concluído; fluxo retomado.',
        payload: { resumed_nodes: nextNodeIds }, finished_at: new Date().toISOString(),
      });
      await db.from('automation_delayed_jobs').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', job.id);
      return { id: job.id, status: 'completed', resumedNodes: nextNodeIds };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Erro inesperado no worker.';
      await db.from('automation_delayed_jobs').update({ status: 'failed' }).eq('id', job.id);
      await db.from('automation_execution_logs').insert({
        team_id: job.team_id, automation_id: job.automation_id, lead_id: job.lead_id,
        node_id: job.node_id, status: 'error', message, payload: {}, finished_at: new Date().toISOString(),
      });
      return { id: job.id, status: 'failed' };
    }
  }));
  return Response.json({ processed: results.length, results });
});
