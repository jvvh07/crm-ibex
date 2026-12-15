'use strict';
const { randomUUID } = require('node:crypto');
const { providerContent } = require('./media');

function unwrap(promise) {
  return Promise.resolve(promise).then(({ data, error }) => { if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data; });
}
function cursor(value) {
  if (!value) return null;
  try { const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); return parsed?.at && parsed?.id ? parsed : null; } catch { return null; }
}
function nextCursor(row) { return row ? Buffer.from(JSON.stringify({ at: row.last_message_at || row.created_at, id: row.id })).toString('base64url') : null; }

function createWhatsappRepository({ db, teamId }) {
  if (!db || !teamId) throw new TypeError('db and teamId are required');
  return {
    listTeams: () => unwrap(db.from('whatsapp_teams').select('*').eq('team_id', teamId).order('name')),
    createTeam: body => unwrap(db.rpc('create_whatsapp_team', { p_team_id: teamId, p_name: body.name, p_description: body.description || '' })),
    listMembers: whatsappTeamId => unwrap(db.from('whatsapp_team_members').select('*').eq('team_id', teamId).eq('whatsapp_team_id', whatsappTeamId)),
    addMember: body => unwrap(db.from('whatsapp_team_members').upsert({ team_id: teamId, whatsapp_team_id: body.whatsappTeamId, user_id: body.userId, role: body.role || 'agent', can_manage_connections: !!body.canManageConnections, can_send: body.canSend !== false }, { onConflict: 'whatsapp_team_id,user_id' }).select().single()),
    removeMember: (whatsappTeamId, userId) => unwrap(db.from('whatsapp_team_members').delete().eq('team_id', teamId).eq('whatsapp_team_id', whatsappTeamId).eq('user_id', userId)),
    listSignatures: whatsappTeamId => unwrap(db.from('whatsapp_signatures').select('*').eq('team_id', teamId).eq('whatsapp_team_id', whatsappTeamId)),
    upsertSignature: body => unwrap(db.from('whatsapp_signatures').upsert({ team_id: teamId, whatsapp_team_id: body.whatsappTeamId, user_id: body.userId, enabled: body.enabled !== false, template: body.template }, { onConflict: 'whatsapp_team_id,user_id' }).select().single()),
    listConnections: () => unwrap(db.from('whatsapp_connections').select('id,team_id,whatsapp_team_id,owner_user_id,kind,phone_e164,display_name,status,last_connected_at,last_error').eq('team_id', teamId).order('created_at')),
    createConnection: body => unwrap(db.from('whatsapp_connections').insert({ team_id: teamId, whatsapp_team_id: body.whatsappTeamId, owner_user_id: body.kind === 'personal' ? body.ownerUserId : null, kind: body.kind, display_name: body.displayName || '' }).select('id,team_id,whatsapp_team_id,owner_user_id,kind,display_name,status').single()),
    deleteConnection: id => unwrap(db.from('whatsapp_connections').delete().eq('team_id', teamId).eq('id', id)),
    connectionStatus: id => unwrap(db.from('whatsapp_connections').select('id,status,last_connected_at,last_error').eq('team_id', teamId).eq('id', id).single()),
    requestConnectionAction: (id, action, payload = {}) => unwrap(db.rpc('enqueue_whatsapp_command', { p_connection_id: id, p_action: action, p_payload: payload })),
    async listConversations(query = {}) {
      const limit = query.limit || 30; let q = db.from('whatsapp_conversations').select('*').eq('team_id', teamId).order('last_message_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(limit + 1);
      if (query.whatsappTeamId) q = q.eq('whatsapp_team_id', query.whatsappTeamId); if (query.status) q = q.eq('status', query.status); if (query.assignedUserId) q = q.eq('assigned_user_id', query.assignedUserId);
      const c = cursor(query.cursor); if (c) q = q.lt('last_message_at', c.at);
      const rows = await unwrap(q); const more = rows.length > limit; const data = rows.slice(0, limit); return { data, nextCursor: more ? nextCursor(data.at(-1)) : null };
    },
    async listMessages(conversationId, query = {}) {
      const limit = query.limit || 50; let q = db.from('whatsapp_messages').select('*,whatsapp_attachments(*)').eq('team_id', teamId).eq('conversation_id', conversationId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(limit + 1);
      const c = cursor(query.cursor); if (c) q = q.lt('created_at', c.at);
      const rows = await unwrap(q); const more = rows.length > limit; const data = rows.slice(0, limit); return { data, nextCursor: more ? nextCursor(data.at(-1)) : null };
    },
    claim: id => unwrap(db.rpc('claim_whatsapp_conversation', { p_conversation_id: id })),
    assign: (id, userId) => unwrap(db.rpc('assign_whatsapp_conversation', { p_conversation_id: id, p_user_id: userId })),
    setStatus: (id, status) => unwrap(db.rpc('set_whatsapp_conversation_status', { p_conversation_id: id, p_status: status })),
    markRead: id => unwrap(db.rpc('mark_whatsapp_conversation_read', { p_conversation_id: id })),
    linkLead: (id, leadId) => unwrap(db.rpc('link_whatsapp_conversation_lead', { p_conversation_id: id, p_lead_id: leadId })),
    enqueue: (id, body) => unwrap(db.rpc('enqueue_whatsapp_message', { p_conversation_id: id, p_type: body.type, p_body: body.body || '', p_attachment: body.attachment || null, p_idempotency_key: body.idempotencyKey }))
    ,async prepareUpload(conversationId, userId, meta) { const conversation=await unwrap(db.from('whatsapp_conversations').select('id').eq('team_id',teamId).eq('id',conversationId).single()); const storagePath=`${teamId}/${conversation.id}/${userId}/${randomUUID()}.${meta.extension}`; const signed=await unwrap(db.storage.from('whatsapp-media').createSignedUploadUrl(storagePath)); return { storagePath, token:signed.token, bucket:'whatsapp-media' }; }
    ,async attachmentUrl(attachmentId) { const attachment=await unwrap(db.from('whatsapp_attachments').select('storage_path').eq('team_id',teamId).eq('id',attachmentId).single()); const signed=await unwrap(db.storage.from('whatsapp-media').createSignedUrl(attachment.storage_path,300)); return { url:signed.signedUrl,expiresIn:300 }; }
  };
}

function createWhatsappWorkerRepository({ serviceClient }) {
  if (!serviceClient) throw new TypeError('serviceClient is required');
  const rpc = (name, args) => unwrap(serviceClient.rpc(name, args));
  return {
    leaseConnection: (id, workerId, seconds) => rpc('lease_whatsapp_connection', { p_connection_id: id, p_worker_id: workerId, p_seconds: seconds }),
    releaseConnection: (id, workerId) => rpc('release_whatsapp_connection', { p_connection_id: id, p_worker_id: workerId }),
    listConfiguredConnections: async () => (await unwrap(serviceClient.from('whatsapp_connections').select('id').neq('status', 'paused'))).map(x => x.id),
    findSharedConnectionForTeam: async teamId => (await unwrap(serviceClient.from('whatsapp_connections').select('id').eq('team_id', teamId).eq('kind', 'shared').eq('status', 'connected').limit(1).maybeSingle()))?.id || null,
    updateConnectionStatus: (id, status, error = null) => unwrap(serviceClient.from('whatsapp_connections').update({ status, last_error: error ? String(error).slice(0, 500) : null, ...(status === 'connected' ? { last_connected_at: new Date().toISOString() } : {}) }).eq('id', id)),
    persistInbound: event => rpc('persist_whatsapp_inbound', { p_connection_id: event.connectionId, p_provider_message_id: event.providerId, p_remote_jid: event.remoteJid, p_phone_e164: event.phoneE164, p_type: event.type, p_body: event.body || '', p_provider_timestamp: event.timestamp || null }),
    leaseCommands: (workerId, limit) => rpc('lease_whatsapp_commands', { p_worker_id: workerId, p_limit: limit }),
    completeCommand: (id, workerId) => rpc('complete_whatsapp_command', { p_command_id: id, p_worker_id: workerId, p_error_code: null }),
    failCommand: (id, workerId, code) => rpc('complete_whatsapp_command', { p_command_id: id, p_worker_id: workerId, p_error_code: code }),
    deleteConnection: id => unwrap(serviceClient.from('whatsapp_connections').delete().eq('id', id)),
    leaseOutbox: (workerId, limit) => rpc('lease_whatsapp_outbox', { p_worker_id: workerId, p_limit: limit }),
    outboxSendAllowed: (id, workerId) => rpc('whatsapp_outbox_send_allowed', { p_outbox_id: id, p_worker_id: workerId }),
    async getOutboundEnvelope(item) { const envelope=await rpc('get_whatsapp_outbound_envelope',{p_outbox_id:item.id}); const stored=envelope?.content?.storage_path;if(stored){const downloaded=await unwrap(serviceClient.storage.from('whatsapp-media').download(stored));const bytes=Buffer.from(await downloaded.arrayBuffer());envelope.content=providerContent({messageType:envelope.message_type,body:envelope.content.caption||'',mimeType:envelope.content.mime_type,fileName:envelope.content.file_name,ptt:envelope.content.metadata?.ptt},bytes);}return envelope; },
    markOutboxSent: (id, messageId, providerId, workerId) => rpc('complete_whatsapp_outbox', { p_outbox_id: id, p_worker_id: workerId, p_provider_message_id: providerId }),
    markOutboxRetry: (id, messageId, code, message, workerId) => rpc('retry_whatsapp_outbox', { p_outbox_id: id, p_worker_id: workerId, p_error_code: code, p_error_message: message }),
    markOutboxUncertain: (id, messageId, code, message, workerId) => rpc('quarantine_whatsapp_outbox', { p_outbox_id: id, p_worker_id: workerId, p_error_code: code, p_error_message: message }),
    markOutboxFailed: (id, messageId, code, message, workerId) => rpc('fail_whatsapp_outbox', { p_outbox_id: id, p_worker_id: workerId, p_error_code: code, p_error_message: message })
  };
}

module.exports = { createWhatsappRepository, createWhatsappWorkerRepository, nextCursor };
