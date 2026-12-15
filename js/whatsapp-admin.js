'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('whatsapp-admin');
  if (!root || !window.IbexSupabase) return;
  const $ = id => document.getElementById(id);
  const filePage = location.protocol === 'file:';
  const override = String(window.IBEX_SCRAPER_API_BASE || '').replace(/\/+$/, '').replace(/\/scraper$/, '');
  const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
  const localApiBase = filePage ? 'http://localhost:3001/api' : (isLocal ? (location.port === '3001' ? `${location.origin}/api` : 'http://localhost:3001/api') : '/api');
  const apiBase = override || localApiBase;
  const state = { context: null, teams: [], connections: [], members: [], signatures: [], roster: [], selectedTeamId: null, busy: false, creatingTeam: false, addingMember: false, creatingConnection: false, savingSignature: false, disposed: false, qrTimer: null, qrAbort: null, realtime: null };

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function feedback(message, tone = '') {
    const target = $('wa-feedback');
    target.textContent = message || '';
    target.dataset.tone = tone;
  }
  function messageOf(error) {
    if (error?.name === 'AbortError') return '';
    if (error?.status === 403) return 'Você pode visualizar, mas não tem permissão para alterar esta configuração.';
    return error?.message || 'Não foi possível concluir esta ação.';
  }
  async function request(path, { method = 'GET', body, signal } = {}) {
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    const teamId = context?.membership?.team_id;
    if (!teamId) throw new Error('Selecione uma equipe do CRM para administrar o WhatsApp.');
    const session = await window.IbexSupabase.getSession();
    if (!session?.access_token) throw Object.assign(new Error('Sua sessão expirou. Entre novamente.'), { status: 401 });
    const response = await fetch(`${apiBase}${path}`, {
      method, signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'X-Ibex-Team-Id': teamId },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (response.status === 204) return null;
    let payload = {}; try { payload = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error(typeof payload.error === 'string' ? payload.error : payload.message || `Falha na solicitação (${response.status}).`);
      error.status = response.status; throw error;
    }
    return payload;
  }
  function openDialog(dialog) {
    if (!dialog?.open) dialog?.showModal();
    setTimeout(() => dialog?.querySelector('input,select,textarea,button')?.focus(), 0);
  }
  function closeDialog(dialog) { if (dialog?.open) dialog.close(); }
  function setSubmitPending(formId, pending) {
    const button = $(formId)?.querySelector('button.btn-primary[type="submit"]');
    if (!button) return;
    button.disabled = pending;
    if (pending) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  function setupPageTabs() {
    const tabs = [...document.querySelectorAll('.utilities-tab')];
    function activate(tab) {
      tabs.forEach(item => {
        const active = item === tab;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
        document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
      });
      if (tab.id === 'utilities-tab-whatsapp' && !state.context) void load();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(tab));
      tab.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault(); const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]; next.focus(); activate(next);
      });
    });
  }

  function selectedTeam() { return state.teams.find(team => team.id === state.selectedTeamId) || null; }
  function selectTeam(id) {
    state.selectedTeamId = id;
    renderTeams(); renderDetail();
    void loadTeamData(id);
  }
  function renderTeams() {
    const list = $('wa-team-list'); list.replaceChildren(); $('wa-team-count').textContent = String(state.teams.length);
    if (!state.teams.length) list.append(element('p', 'wa-rail-empty', 'Nenhuma equipe criada.'));
    for (const team of state.teams) {
      const button = element('button', `wa-team-item${team.id === state.selectedTeamId ? ' is-active' : ''}`);
      button.type = 'button'; button.dataset.teamId = team.id; button.setAttribute('aria-pressed', String(team.id === state.selectedTeamId));
      const mark = element('span', 'wa-team-mark', (team.name || 'E').slice(0, 2).toUpperCase()); mark.setAttribute('aria-hidden', 'true');
      const copy = element('span', 'wa-team-copy'); copy.append(element('strong', '', team.name), element('small', '', team.description || 'Equipe de atendimento'));
      button.append(mark, copy); button.addEventListener('click', () => selectTeam(team.id)); list.append(button);
    }
  }
  function renderDetail() {
    const team = selectedTeam(); $('wa-empty').hidden = Boolean(team); $('wa-team-detail').hidden = !team;
    if (!team) return;
    $('wa-team-name').textContent = team.name || 'Equipe sem nome'; $('wa-team-description').textContent = team.description || 'Sem descrição.';
    $('wa-team-status').textContent = team.is_active === false ? 'Pausada' : 'Ativa'; $('wa-team-status').dataset.status = team.is_active === false ? 'paused' : 'active';
    renderConnections(); renderMembers(); renderSignature();
  }
  function statusLabel(status) {
    return ({ connected: 'Conectado', connecting: 'Conectando', qr: 'Aguardando leitura', reconnecting: 'Reconectando', paused: 'Pausado', logged_out: 'Sessão encerrada', error: 'Com erro', disconnected: 'Desconectado' })[status] || 'Desconectado';
  }
  function renderConnections() {
    const list = $('wa-connection-list'); list.replaceChildren();
    const rows = state.connections.filter(item => item.whatsapp_team_id === state.selectedTeamId);
    if (!rows.length) {
      const empty = element('div', 'wa-inline-empty'); empty.append(element('strong', '', 'Nenhum número nesta equipe'), element('p', '', 'Adicione um número compartilhado ou pessoal para iniciar o atendimento.')); list.append(empty); return;
    }
    for (const item of rows) {
      const card = element('article', 'wa-connection');
      const icon = element('span', 'wa-connection-icon', item.kind === 'personal' ? 'P' : 'E'); icon.setAttribute('aria-hidden', 'true');
      const info = element('div', 'wa-connection-info'); info.append(element('strong', '', item.display_name || item.phone_e164 || 'Número sem identificação'), element('small', '', `${item.kind === 'personal' ? 'Pessoal' : 'Compartilhado'} · ${item.phone_e164 || 'Número disponível após conectar'}`));
      const pill = element('span', 'wa-connection-status', statusLabel(item.status)); pill.dataset.status = item.status || 'disconnected';
      const actions = element('div', 'wa-row-actions');
      const connect = element('button', 'btn btn-secondary', ['connected', 'connecting', 'qr', 'reconnecting'].includes(item.status) ? 'Ver conexão' : 'Conectar'); connect.type = 'button'; connect.addEventListener('click', () => void connectNumber(item));
      const disconnect = element('button', 'btn btn-ghost', 'Desconectar'); disconnect.type = 'button'; disconnect.disabled = !['connected', 'connecting', 'qr', 'reconnecting'].includes(item.status); disconnect.addEventListener('click', () => void disconnectNumber(item));
      const remove = element('button', 'wa-icon-button wa-danger', '×'); remove.type = 'button'; remove.setAttribute('aria-label', `Remover ${item.display_name || 'número'}`); remove.addEventListener('click', () => void removeConnection(item, remove));
      actions.append(connect, disconnect, remove); card.append(icon, info, pill, actions); list.append(card);
    }
  }
  function memberName(id) { const person = state.roster.find(item => item.id === id); return person?.name || person?.email || 'Colaborador'; }
  function renderMembers() {
    const list = $('wa-member-list'); list.replaceChildren();
    if (!state.members.length) { const empty = element('div', 'wa-inline-empty'); empty.append(element('strong', '', 'Nenhum participante'), element('p', '', 'Adicione pessoas do workspace a esta equipe.')); list.append(empty); return; }
    for (const member of state.members) {
      const row = element('article', 'wa-member'); const avatar = element('span', 'wa-member-avatar', memberName(member.user_id).slice(0, 2).toUpperCase());
      const info = element('div', 'wa-member-info'); info.append(element('strong', '', memberName(member.user_id)), element('small', '', member.role === 'manager' ? 'Gestor' : 'Atendente'));
      const capabilities = element('span', 'wa-member-capability', member.can_manage_connections ? 'Administra números' : 'Atendimento');
      const remove = element('button', 'wa-icon-button', '×'); remove.type = 'button'; remove.setAttribute('aria-label', `Remover ${memberName(member.user_id)}`); remove.addEventListener('click', () => void removeMember(member, remove));
      row.append(avatar, info, capabilities, remove); list.append(row);
    }
  }
  function renderSignature() {
    const current = state.signatures.find(item => item.user_id === state.context?.user?.id);
    $('wa-signature-enabled').checked = current?.enabled !== false;
    $('wa-signature-template').value = current?.template || '{{name}} | {{role}}:'; updateSignaturePreview();
  }
  function updateSignaturePreview() {
    const name = state.context?.profile?.full_name || state.context?.user?.email?.split('@')[0] || 'Nome';
    const role = state.roster.find(item => item.id === state.context?.user?.id)?.role || 'Cargo';
    $('wa-signature-preview').textContent = $('wa-signature-template').value.replaceAll('{{name}}', name).replaceAll('{{role}}', role) || 'Sem assinatura';
  }

  async function loadTeamData(id) {
    if (!id) return;
    try {
      const [members, signatures] = await Promise.all([request(`/whatsapp/teams/${id}/members`), request(`/whatsapp/teams/${id}/signatures`)]);
      if (state.selectedTeamId !== id || state.disposed) return;
      state.members = Array.isArray(members) ? members : []; state.signatures = Array.isArray(signatures) ? signatures : []; renderDetail();
    } catch (error) { feedback(messageOf(error), 'error'); }
  }
  async function load({ quiet = false } = {}) {
    if (state.busy || state.disposed) return; state.busy = true; if (!quiet) feedback('Carregando configuração…');
    try {
      state.context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
      if (!state.context?.membership?.team_id) throw new Error('Selecione uma equipe do CRM antes de configurar o WhatsApp.');
      const [teams, connections, roster] = await Promise.all([request('/whatsapp/teams'), request('/whatsapp/connections'), window.IbexSupabase.getTeamMembers(state.context.membership.team_id)]);
      state.teams = Array.isArray(teams) ? teams : []; state.connections = Array.isArray(connections) ? connections : []; state.roster = Array.isArray(roster) ? roster : [];
      if (!state.teams.some(team => team.id === state.selectedTeamId)) state.selectedTeamId = state.teams[0]?.id || null;
      renderTeams(); renderDetail(); if (state.selectedTeamId) await loadTeamData(state.selectedTeamId); if (!quiet) feedback(''); setupRealtime();
    } catch (error) { feedback(messageOf(error), 'error'); renderTeams(); renderDetail(); }
    finally { state.busy = false; }
  }
  function setupRealtime() {
    if (state.realtime || !state.context?.membership?.team_id) return;
    void window.IbexSupabase.getClient().then(db => {
      if (state.disposed || state.realtime) return;
      state.realtime = db.channel(`wa-admin-${state.context.membership.team_id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_connections', filter: `team_id=eq.${state.context.membership.team_id}` }, () => void load({ quiet: true })).subscribe();
    }).catch(() => {});
  }

  async function createTeam() {
    if (state.creatingTeam) return;
    const name = $('wa-team-input').value.trim(); if (name.length < 2) { $('wa-team-input').focus(); return; }
    const button = $('wa-team-submit');
    const dialogError = $('wa-team-error');
    dialogError.hidden = true;
    dialogError.textContent = '';
    state.creatingTeam = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try { const created = await request('/whatsapp/teams', { method: 'POST', body: { name, description: $('wa-team-description-input').value.trim() } }); closeDialog($('wa-team-dialog')); $('wa-team-form').reset(); await load({ quiet: true }); selectTeam(created.id); feedback('Equipe criada.', 'success'); }
    catch (error) { const message = messageOf(error); feedback(message, 'error'); dialogError.textContent = message; dialogError.hidden = false; }
    finally { state.creatingTeam = false; button.disabled = false; button.removeAttribute('aria-busy'); }
  }
  async function addMember() {
    if (state.addingMember || !state.selectedTeamId) return;
    state.addingMember = true; setSubmitPending('wa-member-form', true);
    try { await request(`/whatsapp/teams/${state.selectedTeamId}/members`, { method: 'POST', body: { userId: $('wa-member-user').value, role: $('wa-member-role').value, canManageConnections: $('wa-member-manage').checked, canSend: true } }); closeDialog($('wa-member-dialog')); await loadTeamData(state.selectedTeamId); feedback('Participante adicionado.', 'success'); }
    catch (error) { feedback(messageOf(error), 'error'); }
    finally { state.addingMember = false; setSubmitPending('wa-member-form', false); }
  }
  async function removeMember(member, button) {
    if (button.dataset.confirm !== 'true') { button.dataset.confirm = 'true'; button.textContent = '✓'; button.setAttribute('aria-label', 'Clique novamente para confirmar a remoção'); setTimeout(() => { button.dataset.confirm = ''; button.textContent = '×'; }, 3000); return; }
    try { await request(`/whatsapp/teams/${state.selectedTeamId}/members/${member.user_id}`, { method: 'DELETE' }); await loadTeamData(state.selectedTeamId); feedback('Participante removido.', 'success'); }
    catch (error) { feedback(messageOf(error), 'error'); }
  }
  async function createConnection() {
    if (state.creatingConnection || !state.selectedTeamId) return;
    const kind = document.querySelector('input[name="wa-kind"]:checked')?.value || 'shared';
    state.creatingConnection = true; setSubmitPending('wa-connection-form', true);
    try { const item = await request('/whatsapp/connections', { method: 'POST', body: { whatsappTeamId: state.selectedTeamId, kind, ownerUserId: kind === 'personal' ? state.context.user.id : null, displayName: $('wa-connection-name').value.trim() } }); closeDialog($('wa-connection-dialog')); $('wa-connection-form').reset(); await load({ quiet: true }); await connectNumber(item); }
    catch (error) { feedback(messageOf(error), 'error'); }
    finally { state.creatingConnection = false; setSubmitPending('wa-connection-form', false); }
  }
  async function connectNumber(item) {
    openDialog($('wa-qr-dialog')); $('wa-qr-image').hidden = true; $('wa-qr-image').removeAttribute('src'); $('wa-qr-loading').hidden = false; $('wa-qr-status').textContent = 'Preparando conexão segura…';
    try { if (!['connected', 'connecting', 'qr', 'reconnecting'].includes(item.status)) await request(`/whatsapp/connections/${item.id}/connect`, { method: 'POST' }); pollConnection(item.id, 0); }
    catch (error) { $('wa-qr-status').textContent = messageOf(error); $('wa-qr-loading').textContent = 'Não foi possível iniciar'; }
  }
  function stopQrPolling() { clearTimeout(state.qrTimer); state.qrTimer = null; state.qrAbort?.abort(); state.qrAbort = null; }
  async function pollConnection(id, attempt) {
    stopQrPolling(); if (!$('wa-qr-dialog').open || state.disposed) return;
    state.qrAbort = new AbortController();
    try {
      const result = await request(`/whatsapp/connections/${id}/status`, { signal: state.qrAbort.signal }); const status = result?.status || 'disconnected'; const source = String(result?.qrDataUrl || '');
      if (status === 'connected') { $('wa-qr-image').hidden = true; $('wa-qr-image').removeAttribute('src'); $('wa-qr-loading').hidden = false; $('wa-qr-loading').textContent = '✓'; $('wa-qr-status').textContent = 'WhatsApp conectado com sucesso.'; await load({ quiet: true }); return; }
      if (status === 'qr' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(source)) { $('wa-qr-image').src = source; $('wa-qr-image').hidden = false; $('wa-qr-loading').hidden = true; $('wa-qr-status').textContent = 'Leia este código no WhatsApp. Ele é temporário.'; }
      else { $('wa-qr-loading').hidden = false; $('wa-qr-loading').textContent = '•••'; $('wa-qr-status').textContent = statusLabel(status); }
      if (attempt < 60) state.qrTimer = setTimeout(() => pollConnection(id, attempt + 1), 2000); else $('wa-qr-status').textContent = 'Tempo de conexão esgotado. Feche e tente novamente.';
    } catch (error) { if (error?.name !== 'AbortError') $('wa-qr-status').textContent = messageOf(error); }
    finally { state.qrAbort = null; }
  }
  async function disconnectNumber(item) {
    try { await request(`/whatsapp/connections/${item.id}/disconnect`, { method: 'POST', body: { logout: false } }); await load({ quiet: true }); feedback('Número desconectado.', 'success'); }
    catch (error) { feedback(messageOf(error), 'error'); }
  }
  async function removeConnection(item, button) {
    if (button.dataset.confirm !== 'true') { button.dataset.confirm = 'true'; button.textContent = '✓'; button.setAttribute('aria-label', 'Clique novamente para confirmar a remoção'); setTimeout(() => { button.dataset.confirm = ''; button.textContent = '×'; }, 3000); return; }
    try { await request(`/whatsapp/connections/${item.id}`, { method: 'DELETE' }); await load({ quiet: true }); feedback('Número removido.', 'success'); }
    catch (error) { feedback(messageOf(error), 'error'); }
  }
  async function saveSignature() {
    if (state.savingSignature || !state.selectedTeamId) return;
    state.savingSignature = true; setSubmitPending('wa-signature-form', true);
    try { await request(`/whatsapp/teams/${state.selectedTeamId}/signatures/${state.context.user.id}`, { method: 'PUT', body: { enabled: $('wa-signature-enabled').checked, template: $('wa-signature-template').value.trim() || '{{name}} | {{role}}:' } }); await loadTeamData(state.selectedTeamId); feedback('Assinatura salva.', 'success'); }
    catch (error) { feedback(messageOf(error), 'error'); }
    finally { state.savingSignature = false; setSubmitPending('wa-signature-form', false); }
  }

  setupPageTabs();
  [$('wa-new-team'), $('wa-empty-create')].forEach(button => button.addEventListener('click', () => openDialog($('wa-team-dialog'))));
  $('wa-new-connection').addEventListener('click', () => openDialog($('wa-connection-dialog')));
  $('wa-add-member').addEventListener('click', () => { const select = $('wa-member-user'); select.replaceChildren(); const existing = new Set(state.members.map(item => item.user_id)); state.roster.filter(item => !existing.has(item.id)).forEach(person => { const option = element('option', '', person.name || person.email); option.value = person.id; select.append(option); }); openDialog($('wa-member-dialog')); });
  $('wa-team-form').addEventListener('submit', event => { event.preventDefault(); if (event.submitter?.value !== 'cancel') void createTeam(); else closeDialog($('wa-team-dialog')); });
  $('wa-member-form').addEventListener('submit', event => { event.preventDefault(); if (event.submitter?.value !== 'cancel') void addMember(); else closeDialog($('wa-member-dialog')); });
  $('wa-connection-form').addEventListener('submit', event => { event.preventDefault(); if (event.submitter?.value !== 'cancel') void createConnection(); else closeDialog($('wa-connection-dialog')); });
  $('wa-signature-form').addEventListener('submit', event => { event.preventDefault(); void saveSignature(); });
  $('wa-signature-template').addEventListener('input', updateSignaturePreview); $('wa-signature-enabled').addEventListener('change', updateSignaturePreview);
  document.querySelectorAll('[data-wa-view]').forEach(button => button.addEventListener('click', () => { document.querySelectorAll('[data-wa-view]').forEach(tab => { const active = tab === button; tab.classList.toggle('is-active', active); tab.setAttribute('aria-selected', String(active)); }); document.querySelectorAll('[data-wa-panel]').forEach(panel => { panel.hidden = panel.dataset.waPanel !== button.dataset.waView; }); }));
  $('wa-qr-close').addEventListener('click', () => { stopQrPolling(); closeDialog($('wa-qr-dialog')); }); $('wa-qr-dialog').addEventListener('close', stopQrPolling);
  window.addEventListener('pagehide', () => { state.disposed = true; stopQrPolling(); if (state.realtime) void window.IbexSupabase.getClient().then(db => db.removeChannel(state.realtime)).catch(() => {}); });
});
