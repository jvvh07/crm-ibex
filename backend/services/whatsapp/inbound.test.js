'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEvent } = require('./normalize');
const { createInboundHandler } = require('./inbound');

const CONNECTION = '11111111-1111-4111-8111-111111111111';
const raw = (id, jid = '5555999991234@s.whatsapp.net', message = { conversation: 'Olá' }) => ({
  key: { id, remoteJid: jid, fromMe: false },
  messageTimestamp: 1720000000,
  message
});

function fixture() {
  const conversations = new Map();
  const messages = new Map();
  const lookups = [];
  const repository = {
    async getConnection(id) { return { id, teamId: 'tenant-a', whatsappTeamId: 'wa-team-a' }; },
    async findLeadByPhone(teamId, phone) { lookups.push([teamId, phone]); return phone === '+5555999991234' ? { id: 'lead-a' } : null; },
    async upsertConversation(value) {
      const key = `${value.connectionId}:${value.remoteJid}`;
      if (!conversations.has(key)) conversations.set(key, { id: `conversation-${conversations.size + 1}`, ...value });
      return conversations.get(key);
    },
    async insertInboundMessage(value) {
      const key = `${value.connectionId}:${value.providerId}`;
      if (messages.has(key)) return { inserted: false, message: messages.get(key) };
      messages.set(key, value);
      return { inserted: true, message: value };
    }
  };
  return { repository, conversations, messages, lookups, handleInbound: createInboundHandler({ repository }) };
}

test('normalizes direct text and reply metadata without provider objects', () => {
  const event = normalizeEvent(CONNECTION, { ...raw('msg-1'), message: {
    extendedTextMessage: { text: 'Olá', contextInfo: { stanzaId: 'prior-1' } }
  } });
  assert.deepEqual(event, { providerId: 'msg-1', connectionId: CONNECTION,
    remoteJid: '5555999991234@s.whatsapp.net', fromMe: false,
    timestamp: '2024-07-03T09:46:40.000Z', type: 'text', body: 'Olá', replyTo: 'prior-1', media: null });
});

test('ignores groups, status, channels and own messages', async () => {
  const f = fixture();
  for (const jid of ['123@g.us', 'status@broadcast', '123@newsletter']) {
    assert.equal(await f.handleInbound({ connectionId: CONNECTION, raw: raw('ignore', jid) }), null);
  }
  assert.equal(await f.handleInbound({ connectionId: CONNECTION, raw: { ...raw('self'), key: { id: 'self', remoteJid: '5555999991234@s.whatsapp.net', fromMe: true } } }), null);
  assert.equal(f.messages.size, 0);
});

test('deduplicates provider IDs and replays without unread or preview updates', async () => {
  const f = fixture();
  const event = { connectionId: CONNECTION, raw: raw('msg-1') };
  const first = await f.handleInbound(event);
  const replay = await f.handleInbound(event);
  assert.equal(first.inserted, true);
  assert.equal(replay.inserted, false);
  assert.equal(f.messages.size, 1);
  assert.equal(f.conversations.size, 1);
});

test('replay with changed payload preserves the original provider message', async () => {
  const f = fixture();
  await f.handleInbound({ connectionId: CONNECTION, raw: raw('msg-1') });
  const replay = await f.handleInbound({ connectionId: CONNECTION, raw: raw('msg-1', undefined, { conversation: 'Alterado' }) });
  assert.equal(replay.inserted, false);
  assert.equal([...f.messages.values()][0].body, 'Olá');
});

test('matches Lead by normalized phone only within the connection tenant', async () => {
  const f = fixture();
  await f.handleInbound({ connectionId: CONNECTION, raw: raw('msg-1') });
  assert.deepEqual(f.lookups, [['tenant-a', '+5555999991234']]);
  const conversation = [...f.conversations.values()][0];
  assert.equal(conversation.leadId, 'lead-a');
  assert.equal(conversation.whatsappTeamId, 'wa-team-a');
});

test('uses unsupported placeholder and no Lead for an unknown direct payload', async () => {
  const f = fixture();
  await f.handleInbound({ connectionId: CONNECTION, raw: raw('msg-x', '5555111111111@s.whatsapp.net', { futureMessage: { payload: 'secret' } }) });
  const message = [...f.messages.values()][0];
  assert.equal(message.type, 'unsupported');
  assert.equal(message.body, 'Mensagem não suportada');
  assert.equal(message.media, null);
  assert.equal([...f.conversations.values()][0].leadId, null);
});
