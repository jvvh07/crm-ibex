'use strict';
const { normalizeEvent } = require('./normalize');

function phoneFromJid(jid) {
  if (!jid.endsWith('@s.whatsapp.net')) return null;
  const digits = jid.split('@')[0];
  return /^[1-9][0-9]{6,14}$/.test(digits) ? `+${digits}` : null;
}

function createInboundHandler({ repository }) {
  if (!repository) throw new TypeError('repository is required');
  async function handleInbound(input) {
    const event = input?.raw ? normalizeEvent(input.connectionId, input.raw) : input;
    if (!event || event.fromMe || !event.providerId || !/^[0-9]+@(s\.whatsapp\.net|lid)$/.test(event.remoteJid)) return null;
    if (repository.persistInbound) return repository.persistInbound({ ...event, phoneE164: phoneFromJid(event.remoteJid) });
    const connection = await repository.getConnection(event.connectionId);
    if (!connection) return null;
    const teamId = connection.teamId || connection.team_id;
    const whatsappTeamId = connection.whatsappTeamId || connection.whatsapp_team_id;
    const phoneE164 = phoneFromJid(event.remoteJid);
    const lead = phoneE164 ? await repository.findLeadByPhone(teamId, phoneE164) : null;
    const conversation = await repository.upsertConversation({
      teamId, whatsappTeamId, connectionId: event.connectionId,
      remoteJid: event.remoteJid, phoneE164, leadId: lead?.id || null
    });
    return repository.insertInboundMessage({
      teamId, conversationId: conversation.id, connectionId: event.connectionId,
      providerId: event.providerId, timestamp: event.timestamp, type: event.type,
      body: event.body, replyTo: event.replyTo, media: event.media
    });
  }
  return handleInbound;
}

module.exports = { createInboundHandler, phoneFromJid };
