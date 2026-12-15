/** IBEX CRM — Central de notificações e chat Supabase Realtime. */
'use strict';
(function () {
  const esc = value => String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let context, notifications = [], activeRecipient = null;
  let channel = null, channelClient = null, channelTeamId = null, initializing = null, disposed = false;
  let revision = 0, notificationRequest = 0;
  let refreshTimer;

  function injectStyle() {
    if (document.getElementById('ibex-realtime-style')) return;
    const style = document.createElement('style'); style.id = 'ibex-realtime-style';
    style.textContent = `.ibex-chat-toggle{position:fixed;right:24px;bottom:24px;z-index:8000;border:0;border-radius:999px;width:52px;height:52px;background:var(--btn-primary-bg);color:var(--btn-primary-text);box-shadow:var(--shadow-xl);cursor:pointer}.ibex-chat-panel{position:fixed;right:24px;bottom:88px;width:min(360px,calc(100vw - 32px));height:500px;z-index:8001;display:flex;flex-direction:column;background:var(--color-bg-elevated);border:1px solid var(--color-border-default);border-radius:var(--radius-xl);box-shadow:var(--shadow-2xl);overflow:hidden}.ibex-chat-panel[hidden]{display:none}.ibex-chat-head{padding:14px 16px;border-bottom:1px solid var(--color-border-subtle);display:flex;gap:8px;align-items:center}.ibex-chat-head select{flex:1}.ibex-chat-messages{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:9px}.ibex-chat-message{max-width:85%;padding:9px 11px;border-radius:var(--radius-lg);background:var(--color-bg-subtle);color:var(--color-text-primary);font-size:var(--text-sm)}.ibex-chat-message--own{align-self:flex-end;background:var(--color-interactive-selected)}.ibex-chat-meta{font-size:var(--text-2xs);color:var(--color-text-tertiary);margin-bottom:3px}.ibex-chat-form{display:flex;gap:8px;padding:12px;border-top:1px solid var(--color-border-subtle)}.ibex-chat-form input{min-width:0;flex:1}.notif-panel{z-index:9000}.ibex-notif-unread{font-weight:var(--weight-semibold)}@media(max-width:640px){.ibex-chat-toggle{right:16px;bottom:16px}.ibex-chat-panel{right:16px;bottom:76px;height:65vh}}`;
    document.head.appendChild(style);
  }

  function ensureNotificationsUi() {
    let button = document.getElementById('notifications-btn');
    if (!button) {
      const target = document.querySelector('.topbar-right, .topbar-actions');
      if (!target) return;
      button = document.createElement('button'); button.id = 'notifications-btn'; button.className = 'topbar-icon-btn'; button.setAttribute('aria-label', 'Notificações');
      button.innerHTML = '🔔 <span class="topbar-badge" id="notif-badge" hidden>0</span>'; target.prepend(button);
    }
    let panel = document.getElementById('notif-panel');
    if (!panel) { panel = document.createElement('section'); panel.id = 'notif-panel'; panel.className = 'notif-panel'; panel.hidden = true; panel.setAttribute('role','dialog'); panel.setAttribute('aria-label','Notificações'); panel.innerHTML = '<div class="notif-panel-header"><h2 class="notif-panel-title">Notificações</h2><button class="btn btn-ghost btn-xs" id="mark-all-read-btn">Marcar todas como lidas</button></div><div class="notif-list" id="notif-list"></div>'; document.body.appendChild(panel); }
    if (!button.dataset.ibexUiBound && !button.dataset.ibexRealtimeBound) {
      button.dataset.ibexRealtimeBound = 'true';
      button.addEventListener('click', () => { panel.hidden = !panel.hidden; if (!panel.hidden) renderNotifications(); });
    }
    const markAllButton = panel.querySelector('#mark-all-read-btn');
    if (markAllButton && !markAllButton.dataset.ibexRealtimeBound) {
      markAllButton.dataset.ibexRealtimeBound = 'true';
      markAllButton.addEventListener('click', () => markRead(markAllButton, notifications.filter(n => !n.read_at)));
    }
  }

  function renderNotifications() {
    const list = document.getElementById('notif-list'), badge = document.getElementById('notif-badge'); if (!list) return;
    const unread = notifications.filter(n => !n.read_at).length;
    list.dataset.ibexRemote = 'true';
    if (badge) {
      badge.dataset.ibexRemote = 'true';
      badge.hidden = unread === 0;
      badge.textContent = unread > 9 ? '9+' : unread;
      badge.setAttribute('aria-label', unread + ' notificações não lidas');
    }
    list.innerHTML = notifications.length ? notifications.map(n => `
      <button type="button" class="notif-item ${n.read_at ? '' : 'ibex-notif-unread notif-item--unread'}" data-notification-id="${esc(n.id)}">
        <span class="notif-item-body">
          <span class="notif-item-title">${esc(n.title)}</span>
          <span class="notif-item-body-text">${esc(n.body)}</span>
        </span>
      </button>`).join('') : '<div class="notif-empty">Nenhuma notificação por enquanto.</div>';
    list.querySelectorAll('[data-notification-id]').forEach(el => el.addEventListener('click', () => {
      const item = notifications.find(n => n.id === el.dataset.notificationId);
      if (item) void markRead(el, [item], item);
    }));
  }

  async function markRead(button, items, selected) {
    if (button.disabled) return;
    const scope = revision;
    button.disabled = true;
    const error = document.getElementById('ibex-notif-error');
    if (error) error.remove();
    try {
      const ids = items.filter(n => !n.read_at).map(n => n.id);
      if (ids.length) await window.IbexSupabase.markNotificationRead(ids.length === 1 ? ids[0] : ids);
      if (disposed || scope !== revision) return;
      if (selected?.entity_type === 'stale_lead' && selected.entity_id) {
        const hash = '#lead-' + encodeURIComponent(selected.entity_id);
        if (location.pathname.endsWith('/leads.html')) {
          location.replace(hash);
          location.reload();
        } else location.assign('leads.html' + hash);
        return;
      }
      await loadNotifications();
    } catch {
      if (scope === revision && !document.getElementById('ibex-notif-error')) {
        const warning = document.createElement('p');
        warning.setAttribute('role','alert');
        warning.id = 'ibex-notif-error';
        warning.textContent = 'Não foi possível atualizar os avisos. Tente novamente.';
        document.getElementById('notif-list')?.before(warning);
      }
    } finally { button.disabled = false; }
  }

  async function loadNotifications() {
    const request = ++notificationRequest;
    const rows = await window.IbexSupabase.getNotifications();
    if (disposed || request !== notificationRequest || !context?.membership) return;
    notifications = rows.filter(n => n.team_id === context.membership.team_id && n.recipient_id === context.user.id);
    renderNotifications();
  }

  function ensureChatUi() {
    if (document.getElementById('ibex-chat-panel')) return;
    const toggle = document.createElement('button'); toggle.className = 'ibex-chat-toggle'; toggle.type = 'button'; toggle.setAttribute('aria-label','Abrir chat'); toggle.textContent = '◌';
    const panel = document.createElement('section'); panel.id = 'ibex-chat-panel'; panel.className = 'ibex-chat-panel'; panel.hidden = true;
    panel.innerHTML = `<div class="ibex-chat-head"><strong>Chat da equipe</strong><select class="form-input" id="ibex-chat-recipient"><option value=""># Geral</option></select><button class="btn btn-ghost btn-xs" id="ibex-chat-close">×</button></div><div class="ibex-chat-messages" id="ibex-chat-messages" aria-live="polite"></div><form class="ibex-chat-form" id="ibex-chat-form"><input class="form-input" id="ibex-chat-input" maxlength="4000" placeholder="Escreva uma mensagem…" required><button class="btn btn-primary btn-sm">Enviar</button></form>`;
    document.body.append(toggle, panel);
    toggle.addEventListener('click', async () => { panel.hidden = !panel.hidden; if (!panel.hidden) await loadMessages(); });
    panel.querySelector('#ibex-chat-close').addEventListener('click', () => panel.hidden = true);
    panel.querySelector('#ibex-chat-recipient').addEventListener('change', async e => { activeRecipient = e.target.value || null; await loadMessages(); });
    panel.querySelector('#ibex-chat-form').addEventListener('submit', async e => { e.preventDefault(); const input = panel.querySelector('#ibex-chat-input'); const content = input.value.trim(); if (!content) return; await window.IbexSupabase.sendChatMessage({ teamId: context.membership.team_id, content, recipientId: activeRecipient }); input.value = ''; await loadMessages(); });
  }

  async function loadMembers() {
    const scope = revision;
    const members = await window.IbexSupabase.getTeamMembers(context.membership.team_id);
    if (scope !== revision || disposed) return;
    const select = document.getElementById('ibex-chat-recipient');
    if (select) select.innerHTML = '<option value=""># Geral</option>' + members.filter(m => m.id !== context.user.id).map(m => `<option value="${m.id}">🔒 ${esc(m.name)}</option>`).join('');
  }
  async function loadMessages() {
    if (!context?.membership) return;
    const scope = revision;
    const messages = await window.IbexSupabase.getChatMessages(context.membership.team_id, activeRecipient);
    if (scope !== revision || disposed) return;
    const wrap = document.getElementById('ibex-chat-messages'); if (!wrap) return;
    wrap.innerHTML = messages.map(m => `<div class="ibex-chat-message ${m.sender_id === context.user.id ? 'ibex-chat-message--own' : ''}"><div class="ibex-chat-meta">${m.sender_id === context.user.id ? 'Você' : 'Colaborador'} · ${new Date(m.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</div>${esc(m.content)}</div>`).join(''); wrap.scrollTop = wrap.scrollHeight;
  }
  async function unsubscribe() {
    const oldChannel = channel, oldClient = channelClient;
    channel = null;
    channelClient = null;
    channelTeamId = null;
    if (oldChannel && oldClient) {
      try { await oldClient.removeChannel(oldChannel); } catch { /* canal já encerrado */ }
    }
  }

  async function subscribe() {
    const scope = revision;
    const teamId = context?.membership?.team_id;
    const userId = context?.user?.id;
    if (disposed || !teamId || !userId || channelTeamId === teamId) return;
    await unsubscribe();
    const db = await window.IbexSupabase.getClient();
    if (disposed || scope !== revision || context?.membership?.team_id !== teamId) return;
    channelClient = db;
    channelTeamId = teamId;
    channel = db.channel(`team:${teamId}`)
      .on('postgres_changes', { event:'*', schema:'public', table:'notifications', filter:`recipient_id=eq.${userId}` }, () => {
        // Vários alertas de uma rodada do Cron chegam juntos.
        if (disposed || scope !== revision || refreshTimer) return;
        refreshTimer = setTimeout(() => {
          refreshTimer = null;
          void loadNotifications().catch(() => console.warn('[IBEX] Falha ao atualizar avisos.'));
        }, 150);
      })
      .on('postgres_changes', { event:'INSERT', schema:'public', table:'chat_messages', filter:`team_id=eq.${teamId}` }, loadMessages)
      .subscribe();
  }

  async function init() {
    if (disposed || !window.IbexSupabase?.enabled) return;
    if (initializing) return initializing;
    const scope = revision;
    initializing = (async () => {
      try {
        const next = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
        if (scope !== revision || disposed) return;
        context = next;
        if (!context?.membership) return;
        if (channelTeamId && channelTeamId !== context.membership.team_id) await unsubscribe();
        injectStyle();
        ensureNotificationsUi();
        ensureChatUi();
        // O acesso à lista de membros não é requisito para receber avisos.
        await Promise.all([loadNotifications(), loadMembers().catch(() => {}), subscribe()]);
      } catch (error) {
        console.warn('[IBEX] Recursos Realtime indisponíveis:', error.message);
      } finally {
        if (scope === revision) initializing = null;
      }
    })();
    return initializing;
  }
  function resetScope() {
    clearTimeout(refreshTimer);
    refreshTimer = null;
    document.getElementById('ibex-notif-error')?.remove();
    revision++;
    notificationRequest++;
    initializing = context = activeRecipient = null;
    notifications = [];
    void unsubscribe();
    renderNotifications();
    const panel = document.getElementById('ibex-chat-panel');
    if (panel) {
      panel.hidden = true;
      panel.querySelector('#ibex-chat-messages').textContent = '';
      panel.querySelector('#ibex-chat-recipient').innerHTML = '<option value=""># Geral</option>';
      panel.querySelector('#ibex-chat-input').value = '';
    }
  }
  document.addEventListener('ibex:active-team-changed', () => { resetScope(); void init(); });
  document.addEventListener('ibex:auth-user-changed', event => { resetScope(); if (event.detail?.userId) void init(); });
  /* Este módulo é adicionado dinamicamente pelos componentes compartilhados.
     Quando o script chega após o DOMContentLoaded, esperar apenas pelo evento
     faria chat e notificações nunca iniciarem naquela sessão. */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
  window.addEventListener('pagehide', () => { disposed = true; clearTimeout(refreshTimer); refreshTimer = null; void unsubscribe(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { disposed = false; resetScope(); void init(); } });
  window.IbexCollaboration = { refresh: init, get context() { return context; } };
})();
