'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('whatsapp-inbox-channel');
  if (!panel || !window.IbexSupabase) return;
  const $ = id => document.getElementById(id);
  const override = String(window.IBEX_SCRAPER_API_BASE || '').replace(/\/+$/, '').replace(/\/scraper$/, '');
  const filePage = location.protocol === 'file:';
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const localApiBase = filePage ? 'http://localhost:3001/api' : (isLocal ? (location.port === '3001' ? `${location.origin}/api` : 'http://localhost:3001/api') : '/api');
  const apiBase = override || localApiBase;
  const state = { loaded: false, loading: false, disposed: false, context: null, teams: [], roster: [], signatures: new Map(), conversations: [], conversationCursor: null, active: null, messages: [], messageCursor: null, messageRequestId: 0, pendingAttachment: null, realtime: null, typingChannel: null, typingRequestId: 0, typingTimer: null, refreshTimer: null, claiming: false, seenInboundMessageIds: new Set() };

  function node(tag, className, text) { const item = document.createElement(tag); if (className) item.className = className; if (text != null) item.textContent = text; return item; }
  const contactTools = window.IbexWhatsAppContacts;
  let contactDraft = null;
  let contactSaving = false;
  let savedContact = null;
  async function currentContactContext() {
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    if (!context?.user?.id || context.membership?.team_id !== state.context?.membership?.team_id || context.user.id !== state.context?.user?.id) throw new Error('A sessão ou equipe mudou. Recarregue a página.');
    return context;
  }
  async function findSavedContact(table, candidate, teamId) {
    const db = await window.IbexSupabase.getClient();
    // Paginate inside RLS and the active team; never search other tenants.
    for (let offset = 0; ; offset += 500) {
      const fields = table === 'clients' ? 'id,team_id,name,phone,email,company' : 'id,team_id,full_name,phone,email,company';
      const { data, error } = await db.from(table).select(fields).eq('team_id', teamId).order('id').range(offset, offset + 499);
      if (error) throw error;
      const match = contactTools.match(data || [], candidate, teamId);
      if (match) return match;
      if (!data || data.length < 500) return null;
    }
  }
  async function loadSavedContact(conversation) {
    savedContact = null;
    if (!contactTools || !conversation.phone_e164) return;
    try {
      const context = await currentContactContext();
      const found = await findSavedContact('clients', { phone: conversation.phone_e164 }, context.membership.team_id);
      await currentContactContext();
      if (state.active?.id !== conversation.id) return;
      savedContact = found;
      if (found) { $('wa-chat-name').textContent = found.name; $('wa-chat-company').textContent = found.company || ''; }
    } catch (_) { /* The conversation remains usable without CRM directory access. */ }
  }
  function openSaveContactDialog() {
    if (!state.active || contactSaving || !contactTools) return;
    contactDraft = { id: state.active.id, teamId: state.context.membership.team_id, lead: null };
    const form = $('wa-contact-form'); form.reset();
    form.elements.name.value = savedContact?.name || state.active.contact_name || '';
    form.elements.phone.value = savedContact?.phone || state.active.phone_e164 || '';
    form.elements.company.value = savedContact?.company || '';
    form.elements.email.value = savedContact?.email || '';
    $('wa-contact-feedback').textContent = ''; $('wa-contact-existing').hidden = true;
    $('wa-contact-dialog').showModal(); form.elements.name.focus();
  }
  async function submitSaveContact(event) {
    event.preventDefault();
    if (contactSaving || !contactDraft) return;
    contactSaving = true; const button = $('wa-contact-submit'); button.disabled = true; button.textContent = 'Salvando…';
    const draft = contactDraft; const feedback = $('wa-contact-feedback'); feedback.textContent = ''; $('wa-contact-existing').hidden = true;
    try {
      const input = contactTools.validate(Object.fromEntries(new FormData(event.currentTarget)));
      const context = await currentContactContext();
      if (context.membership.team_id !== draft.teamId) throw new Error('A equipe mudou. Reabra o formulário.');
      await window.IbexSupabase.requirePermission('crm.write', draft.teamId);
      const storage = window.Ibex?.storage;
      if (!storage || !window.IbexSupabase.enabled || storage._offlineMode) throw new Error('Aguarde a conexão com o CRM antes de salvar.');
      const isLead = input.destination === 'lead';
      const existing = await findSavedContact(isLead ? 'leads' : 'clients', input, draft.teamId);
      await currentContactContext();
      if (existing) {
        feedback.textContent = 'Já existe um cadastro nesta equipe com este telefone ou e-mail. Nenhum novo registro foi criado.';
        const link = $('wa-contact-existing'); link.href = isLead ? `leads.html#lead-${encodeURIComponent(existing.id)}` : `clients.html?contactId=${encodeURIComponent(existing.id)}`; link.hidden = false;
        return;
      }
      const payload = { teamId: draft.teamId, name: input.name, fullName: input.name, firstName: input.name, company: input.company, phone: input.phone, email: input.email, owner: context.user.id, source: 'whatsapp' };
      const created = isLead ? (draft.lead || await storage.createLead(payload)) : await storage.createClient(payload);
      await currentContactContext();
      if (isLead) {
        draft.lead = created;
        try { await request(`/whatsapp/conversations/${draft.id}/lead`, { method: 'POST', body: { leadId: created.id } }); }
        catch (_) { feedback.textContent = 'Lead salvo. O vínculo com a conversa falhou; use Vincular Lead para concluir.'; return; }
      }
      $('wa-contact-dialog').close();
      if (state.active?.id === draft.id) {
        if (isLead) state.active.lead_id = created.id;
        renderActive(); void loadSavedContact(state.active);
        $('wa-typing').textContent = isLead ? 'Lead salvo e vinculado.' : 'Contato salvo na equipe.';
      }
    } catch (error) { feedback.textContent = errorText(error); }
    finally { contactSaving = false; button.disabled = false; button.textContent = 'Salvar'; }
  }
  function formatTime(value) { if (!value) return ''; const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; const today = new Date(); return date.toDateString() === today.toDateString() ? date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }); }
  function errorText(error) { if (error?.name === 'AbortError') return ''; if (error?.status === 403) return 'Você não tem acesso a esta equipe do WhatsApp.'; return error?.message || 'Não foi possível concluir a operação.'; }
  async function request(path, { method = 'GET', body } = {}) {
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true }); const teamId = context?.membership?.team_id; const session = await window.IbexSupabase.getSession();
    if (!teamId || !session?.access_token) throw new Error('Sua sessão expirou. Entre novamente.');
    const response = await fetch(`${apiBase}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'X-Ibex-Team-Id': teamId }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status === 204) return null; let data = {}; try { data = await response.json(); } catch {}
    if (!response.ok) { const error = new Error(typeof data.error === 'string' ? data.error : data.message || `Falha (${response.status}).`); error.status = response.status; throw error; } return data;
  }
  function setListState(text) { const list = $('wa-conversation-list'); list.replaceChildren(node('div', 'wa-inbox-state', text)); }
  function selectedTeamId() { return $('wa-inbox-team').value || ''; }
  function statusFilter() { return $('wa-inbox-status').value || ''; }
  function rosterName(id) { const user = state.roster.find(item => item.id === id); return user?.name || user?.email || 'Colaborador'; }
  function conversationLabel(conversation) { return String(conversation?.contact_name || '').trim() || String(conversation?.phone_e164 || '').trim() || 'Contato sem identificação'; }
  function conversationPreview(conversation) { const preview = String(conversation?.last_message_preview || '').trim(); return preview && preview !== '0' ? preview : 'Nova mensagem'; }
  function announceInboundMessage(message) {
    if (!message?.id || message.direction !== 'inbound' || state.seenInboundMessageIds.has(message.id)) return;
    state.seenInboundMessageIds.add(message.id);
    if (state.seenInboundMessageIds.size > 200) state.seenInboundMessageIds.clear();
    if (message.conversation_id === state.active?.id) return;
    const announcement = 'Nova mensagem recebida no WhatsApp.';
    const liveRegion = $('wa-inbox-announcements'); if (liveRegion) liveRegion.textContent = announcement;
    window.Ibex?.toastInfo?.('Nova mensagem no WhatsApp', 'Abra a Caixa de Entrada para visualizar.');
  }
  function renderTeamOptions() {
    const select = $('wa-inbox-team'); const current = select.value; select.replaceChildren(); const all = node('option', '', 'Todas as equipes'); all.value = ''; select.append(all);
    state.teams.forEach(team => { const option = node('option', '', team.name); option.value = team.id; select.append(option); }); select.value = state.teams.some(team => team.id === current) ? current : '';
  }
  function renderAssignees() {
    const select = $('wa-chat-assignee'); const current = state.active?.assigned_user_id || ''; select.replaceChildren(); const empty = node('option', '', 'Sem responsável'); empty.value = ''; select.append(empty);
    state.roster.forEach(person => { const option = node('option', '', person.name || person.email); option.value = person.id; select.append(option); }); select.value = current;
  }
  function renderConversations() {
    const list = $('wa-conversation-list'); list.replaceChildren();
    if (!state.conversations.length) { setListState('Nenhuma conversa neste filtro.'); $('wa-inbox-unread').hidden = true; }
    let unread = 0;
    for (const conversation of state.conversations) {
      unread += Number(conversation.unread_count || 0); const button = node('button', `wa-conversation${conversation.id === state.active?.id ? ' is-active' : ''}${conversation.unread_count ? ' is-unread' : ''}`); button.type = 'button'; button.dataset.id = conversation.id;
      const label = conversationLabel(conversation); const avatar = node('span', 'wa-conversation-avatar', label.replace(/\D/g, '').slice(-2) || label.slice(0, 2).toUpperCase());
      const body = node('span', 'wa-conversation-copy'); const top = node('span', 'wa-conversation-top'); top.append(node('strong', '', label), node('time', '', formatTime(conversation.last_message_at)));
      const preview = node('span', 'wa-conversation-preview', conversationPreview(conversation)); body.append(top, preview);
      if (conversation.unread_count) { const badge = node('span', 'wa-conversation-unread', String(conversation.unread_count)); badge.setAttribute('aria-label', `${conversation.unread_count} mensagens não lidas`); button.append(avatar, body, badge); } else button.append(avatar, body);
      button.addEventListener('click', () => void openConversation(conversation)); list.append(button);
    }
    $('wa-inbox-unread').textContent = String(unread); $('wa-inbox-unread').hidden = unread === 0; $('wa-conversations-more').hidden = !state.conversationCursor;
  }
  function messagePlaceholder(message) { return ({ image: 'Imagem', gif: 'GIF', sticker: 'Figurinha', video: 'Vídeo', audio: 'Áudio', document: 'Documento', location: 'Localização', contact: 'Contato', reaction: 'Reação', unsupported: 'Mensagem não suportada' })[message.type] || ''; }
  function renderMessages({ prepend = false } = {}) {
    const history = $('wa-message-history'); const more = $('wa-messages-more');
    [...history.querySelectorAll('.wa-message, .wa-message-day')].forEach(item => item.remove());
    const fragment = document.createDocumentFragment();
    let lastDay = '';
    [...state.messages].reverse().forEach(message => {
      const date = new Date(message.provider_timestamp || message.created_at);
      const validDate = !Number.isNaN(date.getTime());
      const day = validDate ? date.toLocaleDateString('pt-BR') : '';
      if (day && day !== lastDay) { fragment.append(node('div', 'wa-message-day', day)); lastDay = day; }
      const bubble = node('article', `wa-message ${message.direction === 'outbound' ? 'is-outbound' : 'is-inbound'}`); bubble.dataset.id = message.id;
      const body = node('p', '', message.body || messagePlaceholder(message) || 'Mensagem recebida'); const meta = node('div', 'wa-message-meta');
      const attachment=message.whatsapp_attachments?.[0]; if(attachment){const link=node('button','wa-attachment-link',attachment.file_name||'Baixar anexo');link.type='button';link.addEventListener('click',()=>void downloadAttachment(attachment.id));bubble.append(link);}
      meta.append(node('span', '', message.direction === 'outbound' ? (message.sender_user_id ? rosterName(message.sender_user_id) : 'Equipe') : (state.active?.contact_name || 'Contato')), node('time', '', formatTime(message.provider_timestamp || message.created_at)));
      const time = meta.querySelector('time');
      if (validDate) { time.dateTime = date.toISOString(); time.textContent = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); time.title = date.toLocaleString('pt-BR'); }
      if (message.direction === 'outbound') { const label = ({ queued: 'Na fila', sending: 'Enviando', sent: 'Enviada', delivered: 'Entregue', read: 'Lida', failed: 'Falhou' })[message.status] || 'Status desconhecido'; const delivery = node('span', 'wa-delivery', ({sent:'✓',delivered:'✓✓',read:'✓✓'})[message.status] || label); delivery.dataset.status = message.status; delivery.setAttribute('aria-label', label); delivery.title = label; meta.append(delivery); }
      bubble.append(body, meta); fragment.append(bubble);
    }); history.append(fragment); more.hidden = !state.messageCursor;
    if (!prepend) history.scrollTop = history.scrollHeight;
  }
  function renderActive() {
    const active = state.active; $('wa-chat-empty').hidden = Boolean(active); $('wa-chat').hidden = !active; if (!active) return;
    const label = conversationLabel(active); $('wa-chat-avatar').textContent = label.slice(0, 2).toUpperCase(); $('wa-chat-name').textContent = label; $('wa-chat-phone').textContent = active.phone_e164 || 'Número não informado';
    if ($('wa-chat-company')) { $('wa-chat-company').textContent = savedContact?.company || ''; if (savedContact) $('wa-chat-name').textContent = savedContact.name; }
    const claimedByCurrentUser = active.assigned_user_id === state.context?.user?.id;
    const claimButton = $('wa-chat-claim');
    claimButton.textContent = claimedByCurrentUser ? 'Assumida por você' : 'Assumir';
    claimButton.disabled = state.claiming || claimedByCurrentUser;
    claimButton.setAttribute('aria-busy', String(state.claiming));
    $('wa-chat-resolve').textContent = active.status === 'resolved' ? 'Reabrir' : 'Resolver'; $('wa-chat-link-lead').textContent = active.lead_id ? 'Lead vinculado' : 'Vincular Lead'; renderAssignees(); renderMessages();
  }
  async function loadConversations({ append = false, quiet = false } = {}) {
    if (state.loading) return; state.loading = true; if (!quiet && !append) setListState('Carregando conversas…');
    try {
      const query = new URLSearchParams({ limit: '30' }); if (selectedTeamId()) query.set('whatsappTeamId', selectedTeamId()); if (statusFilter()) query.set('status', statusFilter()); if (append && state.conversationCursor) query.set('cursor', state.conversationCursor);
      const result = await request(`/whatsapp/conversations?${query}`); const rows = Array.isArray(result.data) ? result.data : [];
      state.conversations = append ? [...state.conversations, ...rows.filter(row => !state.conversations.some(item => item.id === row.id))] : rows; state.conversationCursor = result.nextCursor || null;
      if (state.active) state.active = state.conversations.find(item => item.id === state.active.id) || state.active; renderConversations(); renderActive();
      if (!append && !state.active && state.conversations[0]) void openConversation(state.conversations[0], { markRead: false });
    } catch (error) { if (!quiet) setListState(errorText(error)); }
    finally { state.loading = false; }
  }
  async function loadMessages({ prepend = false } = {}) {
    if (!state.active) return;
    const conversationId = state.active.id;
    const requestId = ++state.messageRequestId;
    const query = new URLSearchParams({ limit: '50' }); if (prepend && state.messageCursor) query.set('cursor', state.messageCursor);
    const result = await request(`/whatsapp/conversations/${conversationId}/messages?${query}`);
    if (state.active?.id !== conversationId || state.messageRequestId !== requestId) return;
    const rows = Array.isArray(result.data) ? result.data : [];
    state.messages = prepend ? [...state.messages, ...rows.filter(row => !state.messages.some(item => item.id === row.id))] : rows; state.messageCursor = result.nextCursor || null; renderMessages({ prepend });
  }
  async function openConversation(conversation, { markRead = true } = {}) {
    const conversationId = conversation.id;
    savedContact = null;
    state.typingRequestId += 1;
    state.active = conversation; state.messages = []; state.messageCursor = null; renderConversations(); renderActive();
    void loadSavedContact(conversation);
    try { await Promise.all([loadMessages(), loadSignature(conversation.whatsapp_team_id, conversationId), markRead && conversation.unread_count ? request(`/whatsapp/conversations/${conversationId}/read`, { method: 'POST' }) : null]); if (state.active?.id !== conversationId) return; if (markRead) conversation.unread_count = 0; renderConversations(); setupTyping(conversationId); }
    catch (error) { if (state.active?.id === conversationId) $('wa-typing').textContent = errorText(error); }
  }
  async function loadSignature(teamId, conversationId = state.active?.id) {
    if (!teamId) return;
    if (!state.signatures.has(teamId)) { const rows = await request(`/whatsapp/teams/${teamId}/signatures`); state.signatures.set(teamId, (rows || []).find(item => item.user_id === state.context?.user?.id) || null); }
    if (state.active?.id !== conversationId) return;
    const signature = state.signatures.get(teamId); const target = $('wa-signature-note');
    if (!signature || signature.enabled === false) { target.textContent = 'Sem assinatura automática.'; return; }
    const name = state.context?.profile?.full_name || 'Nome'; const role = state.roster.find(item => item.id === state.context?.user?.id)?.role || 'Cargo'; target.textContent = `Assinatura: ${signature.template.replaceAll('{{name}}', name).replaceAll('{{role}}', role)}`;
  }
  async function sendMessage() {
    const input = $('wa-composer-text'); const body = input.value.trim(); if ((!body&&!state.pendingAttachment) || !state.active) return; const conversationId = state.active.id; const button = $('wa-send'); button.disabled = true;
    try { const attachment=state.pendingAttachment; const created = await request(`/whatsapp/conversations/${conversationId}/messages`, { method: 'POST', body: { type: attachment?.type||'text', body, attachment:attachment?.payload||null, idempotencyKey: crypto.randomUUID() } }); if (state.active?.id !== conversationId) return; input.value = ''; state.pendingAttachment=null;updateAttachmentStatus();state.messages.unshift(created); renderMessages(); }
    catch (error) { if (state.active?.id === conversationId) $('wa-typing').textContent = errorText(error); }
    finally { button.disabled = false; if (state.active?.id === conversationId) input.focus(); }
  }
  function typeForFile(file){if(file.type==='image/gif')return'gif';if(file.type.startsWith('image/'))return'image';if(file.type.startsWith('audio/'))return'audio';if(file.type.startsWith('video/'))return'video';return'document';}
  async function sha256(file){const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return[...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('');}
  function updateAttachmentStatus(text){$('wa-upload-status').textContent=text||(state.pendingAttachment?`${state.pendingAttachment.name} pronto para enviar`:'');}
  async function uploadFile(file){if(!state.active||!file)return;const type=typeForFile(file);updateAttachmentStatus('Enviando anexo…');try{const target=await request(`/whatsapp/conversations/${state.active.id}/media/upload`,{method:'POST',body:{type,mimeType:file.type,size:file.size,fileName:file.name}});const db=await window.IbexSupabase.getClient();const{error}=await db.storage.from(target.bucket).uploadToSignedUrl(target.storagePath,target.token,file,{contentType:file.type});if(error)throw error;state.pendingAttachment={type,name:file.name,payload:{storage_path:target.storagePath,mime_type:file.type,file_name:file.name,sha256:await sha256(file),metadata:{}}};updateAttachmentStatus();}catch(error){state.pendingAttachment=null;updateAttachmentStatus(errorText(error));}}
  async function downloadAttachment(id){try{const value=await request(`/whatsapp/attachments/${id}/url`);const link=document.createElement('a');link.href=value.url;link.target='_blank';link.rel='noopener noreferrer';link.click();}catch(error){$('wa-typing').textContent=errorText(error);}}
  async function claim() {
    if (!state.active || state.claiming || state.active.assigned_user_id === state.context?.user?.id) return;
    state.claiming = true;
    renderActive();
    try {
      state.active = await request(`/whatsapp/conversations/${state.active.id}/claim`, { method: 'POST' });
    } catch (error) {
      $('wa-typing').textContent = errorText(error);
    } finally {
      state.claiming = false;
      renderActive();
    }
  }
  async function assign(userId) { if (!state.active) return; try { state.active = await request(`/whatsapp/conversations/${state.active.id}/${userId ? 'assign' : 'release'}`, { method: 'POST', body: userId ? { userId } : {} }); renderActive(); } catch (error) { $('wa-typing').textContent = errorText(error); } }
  async function toggleResolved() { if (!state.active) return; const status = state.active.status === 'resolved' ? 'open' : 'resolved'; try { state.active = await request(`/whatsapp/conversations/${state.active.id}/status`, { method: 'POST', body: { status } }); renderActive(); await loadConversations({ quiet: true }); } catch (error) { $('wa-typing').textContent = errorText(error); } }
  async function linkLead() {
    if (!state.active) return;
    try {
      const db = await window.IbexSupabase.getClient(); const teamId = state.context.membership.team_id; const { data, error } = await db.from('leads').select('id,name,company').eq('team_id', teamId).order('created_at', { ascending: false }).limit(100); if (error) throw error;
      const select = $('wa-lead-select'); select.replaceChildren(); (data || []).forEach(lead => { const option = node('option', '', `${lead.name}${lead.company ? ` — ${lead.company}` : ''}`); option.value = lead.id; select.append(option); });
      if (!select.options.length) throw new Error('Nenhum Lead disponível para vincular.'); $('wa-lead-dialog').showModal(); if (window.IbexCustomSelects?.focus) window.IbexCustomSelects.focus(select); else select.focus();
    } catch (error) { $('wa-typing').textContent = errorText(error); }
  }
  async function submitLead() { if (!state.active || !$('wa-lead-select').value) return; try { state.active = await request(`/whatsapp/conversations/${state.active.id}/lead`, { method: 'POST', body: { leadId: $('wa-lead-select').value } }); $('wa-lead-dialog').close(); renderActive(); } catch (error) { $('wa-typing').textContent = errorText(error); } }
  function setupTyping(conversationId) {
    const requestId = ++state.typingRequestId;
    clearTimeout(state.typingTimer); $('wa-typing').textContent = '';
    void window.IbexSupabase.getClient().then(db => {
      if (state.active?.id !== conversationId || state.typingRequestId !== requestId) return;
      if (state.typingChannel) void db.removeChannel(state.typingChannel);
      const channel = db.channel(`wa-typing-${conversationId}`, { config: { broadcast: { self: false } } }).on('broadcast', { event: 'typing' }, payload => {
        if (state.active?.id !== conversationId || state.typingRequestId !== requestId) return;
        const name = payload.payload?.name || 'Alguém'; $('wa-typing').textContent = `${name} está digitando…`; clearTimeout(state.typingTimer); state.typingTimer = setTimeout(() => {
          if (state.active?.id === conversationId && state.typingRequestId === requestId) $('wa-typing').textContent = '';
        }, 3000);
      }).subscribe();
      if (state.active?.id === conversationId && state.typingRequestId === requestId) state.typingChannel = channel;
      else void db.removeChannel(channel);
    }).catch(() => {});
  }
  function broadcastTyping() { if (!state.typingChannel || !state.active) return; void state.typingChannel.send({ type: 'broadcast', event: 'typing', payload: { name: state.context?.profile?.full_name || 'Colaborador', at: Date.now() } }).catch(() => {}); }
  async function setupRealtime() {
    try { const db = await window.IbexSupabase.getClient(); const teamId = state.context.membership.team_id; state.realtime = db.channel(`wa-inbox-${teamId}`).on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_conversations', filter: `team_id=eq.${teamId}` }, () => scheduleRefresh()).on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_messages', filter: `team_id=eq.${teamId}` }, payload => { announceInboundMessage(payload.new); if (payload.new?.conversation_id === state.active?.id) void loadMessages(); scheduleRefresh(); }).subscribe(); } catch (error) { panel.dataset.realtime = 'unavailable'; console.warn('[IbexWhatsAppInbox] Realtime indisponível; use Atualizar para sincronizar.', error); }
  }
  function scheduleRefresh() { clearTimeout(state.refreshTimer); state.refreshTimer = setTimeout(() => void loadConversations({ quiet: true }), 250); }
  async function init() {
    if (state.loaded || state.loading) return; state.loaded = true;
    try { state.context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true }); if (!state.context?.membership) throw new Error('Selecione uma equipe.'); [state.teams, state.roster] = await Promise.all([request('/whatsapp/teams'), window.IbexSupabase.getTeamMembers(state.context.membership.team_id)]); renderTeamOptions(); await loadConversations(); await setupRealtime(); }
    catch (error) { setListState(errorText(error)); }
  }
  function activate(channel) {
    const email = channel === 'email'; $('email-inbox-channel').hidden = !email; panel.hidden = email; $('inbox-channel-email').classList.toggle('is-active', email); $('inbox-channel-whatsapp').classList.toggle('is-active', !email); $('inbox-channel-email').setAttribute('aria-selected', String(email)); $('inbox-channel-whatsapp').setAttribute('aria-selected', String(!email)); if (!email) void init();
  }
  $('inbox-channel-email').addEventListener('click', () => activate('email')); $('inbox-channel-whatsapp').addEventListener('click', () => activate('whatsapp'));
  if (contactTools && $('wa-contact-form')) {
    const save = node('button', 'btn btn-secondary btn-sm', 'Salvar contato'); save.type = 'button'; save.id = 'wa-save-contact'; save.addEventListener('click', openSaveContactDialog);
    document.querySelector('.wa-chat-actions').append(save);
    const directory = node('a', 'btn btn-ghost btn-sm', 'Contatos'); directory.href = 'clients.html'; document.querySelector('.wa-chat-actions').append(directory);
    const company = node('p', 'wa-chat-company'); company.id = 'wa-chat-company'; $('wa-chat-phone').after(company);
    $('wa-contact-form').addEventListener('submit', event => void submitSaveContact(event));
    $('wa-contact-dialog').querySelectorAll('[data-contact-cancel]').forEach(button => button.addEventListener('click', () => { if (!contactSaving) $('wa-contact-dialog').close(); }));
    $('wa-contact-dialog').addEventListener('cancel', event => { if (contactSaving) event.preventDefault(); });
  }
  $('wa-inbox-refresh').addEventListener('click', () => void loadConversations()); $('wa-inbox-team').addEventListener('change', () => void loadConversations()); $('wa-inbox-status').addEventListener('change', () => void loadConversations()); $('wa-conversations-more').addEventListener('click', () => void loadConversations({ append: true })); $('wa-messages-more').addEventListener('click', () => void loadMessages({ prepend: true }));
  $('wa-composer').addEventListener('submit', event => { event.preventDefault(); void sendMessage(); }); $('wa-composer-text').addEventListener('input', broadcastTyping); $('wa-chat-claim').addEventListener('click', () => void claim()); $('wa-chat-assignee').addEventListener('change', event => void assign(event.target.value)); $('wa-chat-resolve').addEventListener('click', () => void toggleResolved()); $('wa-chat-link-lead').addEventListener('click', () => void linkLead());
  const uploadInput=node('input');uploadInput.type='file';uploadInput.hidden=true;uploadInput.accept='image/*,audio/*,video/mp4,video/webm,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx';const attach=node('button','btn btn-ghost btn-sm','Anexar');attach.type='button';attach.addEventListener('click',()=>uploadInput.click());uploadInput.addEventListener('change',()=>{const file=uploadInput.files?.[0];if(file)void uploadFile(file);uploadInput.value='';});const uploadStatus=node('span','wa-upload-status');uploadStatus.id='wa-upload-status';$('wa-composer').prepend(uploadInput);document.querySelector('#wa-composer .wa-composer-foot').prepend(attach,uploadStatus);
  const back = node('button', 'wa-icon-button wa-chat-back', '‹'); back.type = 'button'; back.setAttribute('aria-label', 'Voltar às conversas'); document.querySelector('.wa-chat-contact')?.prepend(back); back.addEventListener('click', () => { state.typingRequestId += 1; state.active = null; state.messages = []; clearTimeout(state.typingTimer); $('wa-typing').textContent = ''; renderConversations(); renderActive(); });
  $('wa-lead-form').addEventListener('submit', event => { event.preventDefault(); if (event.submitter?.value === 'cancel') $('wa-lead-dialog').close(); else void submitLead(); });
  window.addEventListener('pagehide', () => { state.disposed = true; clearTimeout(state.typingTimer); clearTimeout(state.refreshTimer); void window.IbexSupabase.getClient().then(db => Promise.all([state.realtime && db.removeChannel(state.realtime), state.typingChannel && db.removeChannel(state.typingChannel)])).catch(() => {}); });
});
