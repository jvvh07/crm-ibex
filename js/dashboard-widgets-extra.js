/**
 * Dashboard operational summary. All values derive from loaded CRM records.
 * Missing event timestamps are shown as unavailable rather than estimated.
 */
'use strict';
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const sameDay = (value, today) => {
    const date = new Date(value);
    return date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  };
  class DashboardWidgetsExtra {
    constructor(app) { this._app = app; this._storage = app.storage; }
    init() {
      if (!document.getElementById('kpi-grid')) return;
      setTimeout(() => this._render(), 280);
    }
    _render() {
      const leads = this._storage.getLeads({ includeArchived: false });
      const tasks = this._storage.getTasks().filter(task => !['done','cancelled'].includes(task.status));
      const today = new Date();
      const followups = tasks.filter(task => ['follow_up','followup'].includes(task.type));
      const meetings = tasks.filter(task => task.type === 'meeting' && sameDay(task.dueDate, today));
      const contacts = leads.map(lead => {
        const created = new Date(lead.createdAt).getTime();
        const contact = new Date(lead.firstContactAt || lead.first_contact_at).getTime();
        return Number.isFinite(contact) && Number.isFinite(created) && contact >= created ? (contact - created) / 3600000 : null;
      }).filter(value => value !== null);
      const sla = contacts.length ? contacts.reduce((sum, n) => sum + n, 0) / contacts.length : null;
      const widgets = [
        ['Novos leads hoje', leads.filter(lead => sameDay(lead.createdAt, today)).length, 'Criados hoje · horário local', 'leads.html', 'Ver leads'],
        ['Follow-ups pendentes', followups.length, followups.length ? 'Retornos ainda não concluídos' : 'Nenhum retorno pendente', 'tasks.html', 'Organizar retornos'],
        ['Reuniões hoje', meetings.length, meetings.length ? 'Agendadas e ainda não concluídas' : 'Nenhuma reunião agendada', 'calendar.html', 'Abrir agenda'],
        ['Tempo até primeiro contato', sla === null ? '—' : sla.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' h', sla === null ? 'Primeiro contato ainda não registrado' : contacts.length + ' leads com registro de contato', 'analytics.html', 'Ver indicadores'],
      ];
      document.getElementById('widgets-row-operational')?.remove();
      const row = document.createElement('section');
      row.id = 'widgets-row-operational';
      row.className = 'insights-grid';
      row.setAttribute('aria-label', 'Operação de hoje');
      row.innerHTML = widgets.map(([label, value, detail, href, action]) => `<a class="insight-card" href="${href}"><div class="insight-card-label">${esc(label)}</div><div class="insight-card-value">${esc(value)}</div><div class="insight-card-sub">${esc(detail)}</div><span class="dashboard-action">${esc(action)} →</span></a>`).join('');
      const anchor = document.getElementById('insights-row') || document.getElementById('kpi-grid');
      anchor?.after(row);
      this._renderRisk(leads, today, row);
    }
    _renderRisk(leads, today, anchor) {
      document.getElementById('widgets-row-risk-goals')?.remove();
      const active = leads.filter(lead => !['won','lost'].includes(lead.stage));
      const stale = active.filter(lead => today - new Date(lead.updatedAt || lead.createdAt) >= 14 * 86400000)
        .sort((a,b) => Number(b.dealValue || 0) - Number(a.dealValue || 0));
      const amount = stale.reduce((sum, lead) => sum + Number(lead.dealValue || 0), 0);
      const currency = value => new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL', maximumFractionDigits:0 }).format(value);
      const section = document.createElement('section');
      section.id = 'widgets-row-risk-goals';
      section.className = 'dashboard-attention card';
      section.innerHTML = `<div><h2 class="chart-card-title">Próximas ações</h2><p class="chart-card-sub">Leads sem atualização há pelo menos 14 dias</p></div>
        ${stale.length ? `<p><strong>${stale.length} leads · ${currency(amount)}</strong> para revisar no pipeline.</p><div class="dashboard-risk-list">${stale.slice(0,3).map(lead => `<a href="leads.html" class="dashboard-risk-item"><span>${esc(lead.fullName || lead.company || 'Lead sem nome')}</span><span>${currency(Number(lead.dealValue || 0))} →</span></a>`).join('')}</div>` : `<p class="dashboard-empty">${active.length ? 'Nenhum lead com atualização pendente há 14 dias.' : 'Seu pipeline está vazio. Cadastre um lead para acompanhar oportunidades.'}</p>`}
        <a class="dashboard-action" href="${active.length ? 'pipeline.html' : 'leads.html'}">${active.length ? 'Revisar oportunidades' : 'Cadastrar primeiro lead'} →</a>`;
      anchor.after(section);
    }
  }
  window.Ibex?.register(app => {
    app.dashboardWidgetsExtra = new DashboardWidgetsExtra(app);
    app.dashboardWidgetsExtra.init();
  });
})();
