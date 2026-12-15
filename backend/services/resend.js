'use strict';

const crypto = require('crypto');
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

class ResendError extends Error {
  constructor(message, { code = 'resend_error', status = 502, retryable = true } = {}) {
    super(message);
    this.name = 'ResendError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
  })[char]);
}

function renderFollowUpTemplate({ leadName = 'Olá', message, ctaLabel, ctaUrl, signature = 'Equipe Ibex CRM' }) {
  const paragraphs = String(message || '').split(/\r?\n/).filter(Boolean)
    .map(line => `<p style="margin:0 0 16px;color:#334155;line-height:1.65">${escapeHtml(line)}</p>`).join('');
  const cta = ctaUrl
    ? `<p style="margin:24px 0"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 18px;background:#6366f1;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">${escapeHtml(ctaLabel || 'Continuar')}</a></p>`
    : '';
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f8fafc;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:32px 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px"><tr><td style="padding:32px"><h1 style="margin:0 0 20px;color:#0f172a;font-size:22px">${escapeHtml(leadName)},</h1>${paragraphs}${cta}<p style="margin:24px 0 0;color:#64748b;line-height:1.6">${escapeHtml(signature)}</p></td></tr></table></td></tr></table></body></html>`;
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

async function sendFollowUpEmail({ to, subject, message, html, leadName, ctaLabel, ctaUrl, signature, idempotencyKey }, { fetchImpl = globalThis.fetch } = {}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new ResendError('Resend não configurado no servidor.', { code: 'not_configured', status: 503, retryable: false });
  if (!isEmail(to)) throw new ResendError('E-mail do destinatário inválido.', { code: 'invalid_recipient', status: 400, retryable: false });
  if (!subject || (!message && !html)) throw new ResendError('Assunto e conteúdo são obrigatórios.', { code: 'invalid_payload', status: 400, retryable: false });

  const key = String(idempotencyKey || `followup-${crypto.randomUUID()}`).slice(0, 256);
  const timeoutMs = Number.parseInt(process.env.RESEND_TIMEOUT_MS || '8000', 10);
  let response;
  try {
    response = await fetchImpl(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: String(subject).slice(0, 998),
        html: html || renderFollowUpTemplate({ leadName, message, ctaLabel, ctaUrl, signature }),
      }),
      signal: AbortSignal.timeout(Number.isFinite(timeoutMs) ? timeoutMs : 8000),
    });
  } catch (cause) {
    throw new ResendError('O serviço de e-mail está temporariamente indisponível.', {
      code: cause?.name === 'TimeoutError' ? 'timeout' : 'network_error',
    });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new ResendError(data.message || 'O Resend recusou o envio.', {
      code: data.name || 'provider_error', status: retryable ? 503 : 400, retryable,
    });
  }
  return { id: data.id, idempotencyKey: key };
}

module.exports = { ResendError, escapeHtml, renderFollowUpTemplate, sendFollowUpEmail };
