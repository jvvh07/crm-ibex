const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => entities[char] || char);

export function followUpHtml({ leadName, message, ctaLabel, ctaUrl, signature }: Record<string, string>) {
  const paragraphs = String(message || '').split(/\r?\n/).filter(Boolean)
    .map(line => `<p style="margin:0 0 16px;color:#334155;line-height:1.65">${escapeHtml(line)}</p>`).join('');
  const cta = ctaUrl ? `<p style="margin:24px 0"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 18px;background:#6366f1;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">${escapeHtml(ctaLabel || 'Continuar')}</a></p>` : '';
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f8fafc;font-family:Arial,sans-serif"><table role="presentation" width="100%"><tr><td style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px"><tr><td style="padding:32px"><h1 style="margin:0 0 20px;color:#0f172a;font-size:22px">${escapeHtml(leadName || 'Olá')},</h1>${paragraphs}${cta}<p style="margin:24px 0 0;color:#64748b">${escapeHtml(signature || 'Equipe Ibex CRM')}</p></td></tr></table></td></tr></table></body></html>`;
}

export async function sendFollowUp(input: Record<string, string>) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('RESEND_FROM_EMAIL');
  if (!apiKey || !from) throw new Error('Resend não configurado na Edge Function.');
  const idempotencyKey = (input.idempotencyKey || `followup-${crypto.randomUUID()}`).slice(0, 256);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      from, to: [input.to], subject: input.subject,
      html: input.html || followUpHtml(input),
    }),
    signal: AbortSignal.timeout(Number(Deno.env.get('RESEND_TIMEOUT_MS') || 8000)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'O Resend recusou o envio.');
  return { id: data.id as string, idempotencyKey };
}
