'use strict';

const DIRECT_JID = /^[0-9]+@(s\.whatsapp\.net|lid)$/;

function normalizeEvent(connectionId, raw) {
  const key = raw?.key || {};
  const remoteJid = String(key.remoteJid || '');
  if (!DIRECT_JID.test(remoteJid) || key.fromMe || !key.id || !raw?.message) return null;
  const message = raw.message.ephemeralMessage?.message || raw.message.viewOnceMessage?.message || raw.message;
  const text = message.conversation;
  const extended = message.extendedTextMessage;
  const mediaTypes = [
    ['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'],
    ['documentMessage', 'document'], ['stickerMessage', 'sticker'],
    ['locationMessage', 'location'], ['contactMessage', 'contact'], ['reactionMessage', 'reaction']
  ];
  const mediaEntry = mediaTypes.find(([field]) => message[field]);
  const type = typeof text === 'string' || extended ? 'text' : mediaEntry?.[1] || 'unsupported';
  const content = mediaEntry ? message[mediaEntry[0]] : extended;
  const body = type === 'text' ? String(text ?? extended?.text ?? '')
    : type === 'unsupported' ? 'Mensagem não suportada' : String(content?.caption || '');
  const seconds = Number(raw.messageTimestamp?.low ?? raw.messageTimestamp);
  const timestamp = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
  return {
    providerId: String(key.id), connectionId, remoteJid, fromMe: false,
    timestamp, type, body, replyTo: content?.contextInfo?.stanzaId || null,
    media: mediaEntry ? { providerType: mediaEntry[0], mimeType: content?.mimetype || null } : null
  };
}

module.exports = { normalizeEvent, DIRECT_JID };
