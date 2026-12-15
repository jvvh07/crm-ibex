'use strict';

function safeCode(error) { return String(error?.code || 'SEND_ERROR').slice(0, 80); }
function safeMessage(error) { return String(error?.message || 'Falha no envio.').slice(0, 500); }

function createOutboxWorker({ repository, provider, workerId, maxAttempts = 5 }) {
  if (!repository || !provider || !workerId) throw new TypeError('repository, provider and workerId are required');
  let closed = false;
  async function runOnce(limit = 20) {
    if (closed) return 0;
    const items = await repository.leaseOutbox(workerId, Math.max(1, Math.min(100, limit)));
    let sent = 0;
    for (const item of items || []) {
      if (closed) break;
      if (!await repository.outboxSendAllowed(item.id, workerId)) continue;
      const envelope = await repository.getOutboundEnvelope(item);
      try {
        const response = await provider.send(envelope.connection_id || envelope.connectionId, envelope.remoteJid, envelope.content);
        const providerId = response?.key?.id;
        if (!providerId) throw Object.assign(new Error('Provider did not return a message id'), { outcomeUnknown: true, code: 'NO_PROVIDER_ID' });
        await repository.markOutboxSent(item.id, item.message_id, providerId, workerId);
        sent++;
      } catch (error) {
        const code = safeCode(error); const message = safeMessage(error);
        if (!error?.definitelyNotSent) await repository.markOutboxUncertain(item.id, item.message_id, code, message, workerId);
        else if (error?.permanent || Number(item.attempts) >= maxAttempts) await repository.markOutboxFailed(item.id, item.message_id, code, message, workerId);
        else await repository.markOutboxRetry(item.id, item.message_id, code, message, workerId);
      }
    }
    return sent;
  }
  async function close() { closed = true; }
  return { runOnce, close };
}

module.exports = { createOutboxWorker };
