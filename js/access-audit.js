/** Access telemetry is best-effort; administration is authorized again by the server. */
'use strict';
(function () {
  if (window.IbexAccessAudit) return;
  const $ = id => document.getElementById(id);
  const card = $('admin-access-card');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = () => window.IbexSupabase;
  const base = String(window.IBEX_SCRAPER_API_BASE || (location.protocol === 'file:' ? 'http://localhost:3001/api' : '/api')).replace(/\/+$/, '').replace(/\/scraper$/, '');
  let revision = 0, requestId = 0, offset = 0, hasMore = false, busy = false, tracked = null, recording = null;
  const controllers = new Set();
  function reset() {
    revision++; requestId++;
    controllers.forEach(controller => controller.abort()); controllers.clear();
    offset = 0; hasMore = false; busy = false; tracked = recording = null;
    if (card) card.hidden = true;
    if ($('admin-access-body')) $('admin-access-body').replaceChildren();
    if ($('admin-access-user')) $('admin-access-user').innerHTML = '<option value="">Todos os usuários</option>';
    controls();
  }
  async function request(context, suffix = '', options = {}) {
    const version = revision;
    const session = await api().getSession();
    if (version !== revision) throw new DOMException('Contexto alterado.', 'AbortError');
    if (!session?.access_token || session.user?.id !== context.user.id) throw new Error('Sessão indisponível. Entre novamente.');
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${base}/access-audit${suffix}`, { ...options, signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, 'X-Ibex-Team-Id': context.membership.team_id } });
      if (response.status === 204) return null;
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(response.status === 403 ? 'Somente administradores podem consultar os acessos desta equipe.'
        : response.status === 401 ? 'Sessão indisponível. Entre novamente.' : 'Histórico indisponível. Verifique o servidor e a instalação da migration 026.');
      return payload;
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  async function record() {
    if (!api()?.enabled || document.visibilityState === 'hidden') return false;
    if (recording) return recording;
    const version = revision;
    const work = (async () => {
      try {
        const context = await api().resolveWorkspaceContext({ ensureWorkspace: false });
        if (version !== revision || !context?.user?.id || !context?.membership?.team_id) return false;
        const key = `${context.user.id}:${context.membership.team_id}`;
        if (tracked?.key === key && Date.now() - tracked.at < 300000) return true;
        // No query string, credentials, user identity or IP is supplied by the browser.
        await request(context, '', { method: 'POST', body: JSON.stringify({ path: location.pathname }) });
        if (version === revision) tracked = { key, at: Date.now() };
        return version === revision;
      } catch { return false; } // A telemetry outage must never interrupt login or CRM work.
    })();
    recording = work;
    try { return await work; } finally { if (recording === work) recording = null; }
  }
  function controls() {
    if ($('admin-access-refresh')) $('admin-access-refresh').disabled = busy;
    if ($('admin-access-user')) $('admin-access-user').disabled = busy;
    if ($('admin-access-prev')) $('admin-access-prev').disabled = busy || offset === 0;
    if ($('admin-access-next')) $('admin-access-next').disabled = busy || !hasMore || offset >= 10000;
  }
  const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('pt-BR') : 'Não informado';
  async function load() {
    if (!card || !api()?.enabled) return;
    const id = ++requestId, version = revision;
    const current = () => id === requestId && version === revision;
    busy = true; controls();
    $('admin-access-status').textContent = 'Carregando acessos…';
    try {
      const context = await api().resolveWorkspaceContext({ ensureWorkspace: false });
      if (!current()) return;
      if (!context?.membership?.team_id || !context?.user?.id || (context.membership.role !== 'admin' && context.profile?.is_platform_admin !== true)) {
        reset(); return;
      }
      card.hidden = false;
      const selected = $('admin-access-user').value;
      const suffix = `?offset=${offset}${selected ? `&userId=${encodeURIComponent(selected)}` : ''}`;
      const payload = await request(context, suffix);
      if (!current()) return;
      const members = await api().getTeamMembers(context.membership.team_id, { includeInactive: true });
      if (!current()) return;
      const names = new Map((members || []).map(member => [member.id, member]));
      $('admin-access-user').innerHTML = '<option value="">Todos os usuários</option>' + (members || []).map(member => `<option value="${esc(member.id)}">${esc(member.name || member.email || member.id)}</option>`).join('');
      $('admin-access-user').value = selected;
      if (!Array.isArray(payload?.data)) throw new Error('Resposta inválida do histórico de acessos.');
      hasMore = payload.hasMore === true;
      $('admin-access-body').innerHTML = payload.data.length ? payload.data.map(row => {
        const member = names.get(row.user_id);
        return `<tr><td>${esc(member?.name || 'Usuário removido')}<small>${esc(member?.email || row.user_id)}</small></td>
          <td>${esc(date(row.created_at))}</td><td>${esc(date(row.login_at))}</td><td><code>${esc(row.ip_address || 'Não informado')}</code></td>
          <td><span class="admin-audit-metadata" title="${esc(row.user_agent)}">${esc(row.user_agent || 'Não informado')}</span></td><td>${esc(row.path || '—')}</td></tr>`;
      }).join('') : '<tr><td colspan="6" class="admin-audit-empty">Nenhum acesso registrado para este filtro.</td></tr>';
      $('admin-access-status').textContent = payload.data.length ? `Acessos ${offset + 1}–${offset + payload.data.length}, do mais recente ao mais antigo.` : 'O histórico começa após a ativação do registro no servidor.';
    } catch (error) {
      if (!current()) return;
      hasMore = false;
      $('admin-access-body').replaceChildren();
      $('admin-access-status').textContent = error.name === 'AbortError' ? 'A consulta demorou demais. Tente atualizar.' : error.message;
    } finally { if (current()) { busy = false; controls(); } }
  }
  $('settings-admin-nav')?.addEventListener('click', () => { offset = 0; void load(); });
  $('admin-access-refresh')?.addEventListener('click', () => { offset = 0; void load(); });
  $('admin-access-user')?.addEventListener('change', () => { offset = 0; void load(); });
  $('admin-access-prev')?.addEventListener('click', () => { if (!busy && offset > 0) { offset -= 50; void load(); } });
  $('admin-access-next')?.addEventListener('click', () => { if (!busy && hasMore) { offset += 50; void load(); } });
  document.addEventListener('ibex:auth-user-changed', reset);
  document.addEventListener('ibex:active-team-changed', () => {
    reset(); void record();
    if (location.hash === '#admin') void load();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void record(); });
  window.addEventListener('focus', () => { void record(); });
  window.addEventListener('pagehide', reset);
  window.IbexAccessAudit = { record, load };
  if (location.hash === '#admin') void load();
})();
