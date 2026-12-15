/* IBEX CRM — detalhe de negociação sem substituir o fluxo existente de Leads. */
'use strict';

class DealDetailController {
  constructor(storage, state, { autoBind = true } = {}) {
    this.storage = storage;
    this.state = state;
    this.activeDealId = null;
    if (autoBind) this.bind();
  }

  findDealForLead(leadId) {
    return this.storage.getDeals?.().find(deal => deal.leadId === leadId) || null;
  }

  escape(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  renderTimeline(dealId) {
    const activities = this.storage.getDealActivities?.(dealId) || [];
    if (!activities.length) return '<p class="deal-timeline-empty">Ainda não há movimentações registradas.</p>';
    return activities.map(activity => `
      <article class="deal-timeline-item">
        <span class="deal-timeline-marker" aria-hidden="true"></span>
        <div><strong>${this.escape(this.labelFor(activity.type))}</strong>
        ${activity.body ? `<p>${this.escape(activity.body)}</p>` : ''}
        <time>${this.formatDate(activity.createdAt)}</time></div>
      </article>`).join('');
  }

  priorityFor(deal) {
    return window.IbexDealPriority?.rank?.(deal, this.storage.getDealActivities?.(deal.id) || [], this.storage.getTasks?.() || [], new Date()) || { score:0, reasons:[] };
  }

  labelFor(type) {
    return ({ created: 'Negociação criada', stage_changed: 'Etapa alterada', owner_changed: 'Responsável alterado', note: 'Nota adicionada', task_linked: 'Tarefa vinculada', won: 'Negociação ganha', lost: 'Negociação perdida', paused: 'Negociação pausada', reopened: 'Negociação reaberta' })[type] || 'Atualização';
  }

  formatDate(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.valueOf()) ? date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Agora';
  }

  ensureDrawer() {
    let drawer = document.getElementById('deal-detail-drawer');
    if (drawer) return drawer;
    drawer = document.createElement('aside');
    drawer.id = 'deal-detail-drawer';
    drawer.className = 'deal-drawer';
    drawer.hidden = true;
    drawer.setAttribute('aria-label', 'Detalhes da negociação');
    drawer.innerHTML = '<div class="deal-drawer-panel" role="dialog" aria-modal="true"></div>';
    document.body.append(drawer);
    return drawer;
  }

  openForLead(leadId) {
    const deal = this.findDealForLead(leadId);
    if (!deal) {
      this.state?.toastError?.('Negociação indisponível', 'Este Lead ainda não possui uma negociação sincronizada.');
      return null;
    }
    return this.open(deal.id);
  }

  open(dealId) {
    const deal = this.storage.getDealById?.(dealId);
    if (!deal) return null;
    this.activeDealId = dealId;
    const drawer = this.ensureDrawer();
    const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(deal.finalAmount ?? deal.amount ?? 0));
    const priority = this.priorityFor(deal);
    drawer.querySelector('.deal-drawer-panel').innerHTML = `
      <header class="deal-drawer-header"><div><span class="deal-drawer-kicker">Negociação</span><h2>${this.escape(deal.title)}</h2></div><button class="btn btn-ghost btn-icon" type="button" data-deal-close aria-label="Fechar">×</button></header>
      <section class="deal-summary-grid"><div><span>Etapa</span><strong>${this.escape(deal.stage)}</strong></div><div><span>Valor</span><strong>${money}</strong></div><div><span>Status</span><strong>${this.escape(deal.status)}</strong></div></section>
      ${priority.reasons.length ? `<p class="deal-priority"><strong>Prioridade ${priority.score}/100</strong> · ${this.escape(priority.reasons.map(item => item.label).join(' · '))}</p>` : ''}
      <section class="deal-action-row"><button class="btn btn-secondary btn-sm" type="button" data-deal-note>Adicionar nota</button><button class="btn btn-primary btn-sm" type="button" data-deal-close-outcome="won">Marcar ganho</button><button class="btn btn-danger btn-sm" type="button" data-deal-close-outcome="lost">Marcar perdido</button></section>
      <section class="deal-note-form" hidden><label class="form-label" for="deal-note-body">Nova nota</label><div class="deal-loss-form-row"><input class="form-input" id="deal-note-body" maxlength="1000" placeholder="Registre o próximo passo ou contexto"/><button class="btn btn-secondary btn-sm" type="button" data-deal-confirm-note>Salvar nota</button></div></section>
      <section class="deal-loss-form" hidden><label class="form-label" for="deal-loss-reason">Motivo da perda</label><div class="deal-loss-form-row"><input class="form-input" id="deal-loss-reason" maxlength="300" placeholder="Ex.: orçamento fora da faixa"/><button class="btn btn-danger btn-sm" type="button" data-deal-confirm-loss>Confirmar perda</button></div></section>
      <section class="deal-timeline"><h3>Histórico</h3>${this.renderTimeline(dealId)}</section>`;
    drawer.hidden = false;
    requestAnimationFrame(() => drawer.classList.add('deal-drawer--open'));
    document.body.classList.add('modal-open');
    return deal;
  }

  closeDrawer() {
    const drawer = document.getElementById('deal-detail-drawer');
    if (!drawer) return;
    drawer.classList.remove('deal-drawer--open');
    setTimeout(() => { drawer.hidden = true; }, 160);
    document.body.classList.remove('modal-open');
  }

  async close(dealId, outcome, reason = '') {
    if (outcome === 'lost' && !String(reason).trim()) throw new Error('Informe o motivo da perda.');
    const deal = await this.storage.closeDeal(dealId, outcome, reason);
    this.state?.toastSuccess?.(outcome === 'won' ? 'Negociação marcada como ganha' : 'Negociação marcada como perdida', deal?.title || '');
    return deal;
  }

  async addNote(dealId, body) {
    const text = String(body || '').trim();
    if (!text) throw new Error('A nota não pode ficar vazia.');
    await this.storage.addDealActivity(dealId, 'note', text);
    this.open(dealId);
  }

  bind() {
    document.addEventListener('click', async event => {
      const detail = event.target.closest('[data-deal-detail-lead]');
      if (detail) { event.preventDefault(); event.stopPropagation(); this.openForLead(detail.dataset.dealDetailLead); return; }
      if (event.target.closest('[data-deal-close]')) { this.closeDrawer(); return; }
      if (event.target.closest('[data-deal-close-outcome="lost"]')) {
        document.querySelector('.deal-loss-form')?.removeAttribute('hidden');
        document.getElementById('deal-loss-reason')?.focus();
        return;
      }
      const outcome = event.target.closest('[data-deal-close-outcome="won"]');
      if (outcome && this.activeDealId) {
        try { await this.close(this.activeDealId, 'won'); this.open(this.activeDealId); } catch (error) { this.state?.toastError?.('Não foi possível atualizar', error.message); }
        return;
      }
      if (event.target.closest('[data-deal-confirm-loss]') && this.activeDealId) {
        try { await this.close(this.activeDealId, 'lost', document.getElementById('deal-loss-reason')?.value || ''); this.open(this.activeDealId); } catch (error) { this.state?.toastError?.('Motivo obrigatório', error.message); }
        return;
      }
      if (event.target.closest('[data-deal-note]')) {
        document.querySelector('.deal-note-form')?.removeAttribute('hidden');
        document.getElementById('deal-note-body')?.focus();
        return;
      }
      if (event.target.closest('[data-deal-confirm-note]') && this.activeDealId) {
        try { await this.addNote(this.activeDealId, document.getElementById('deal-note-body')?.value || ''); }
        catch (error) { this.state?.toastError?.('Não foi possível adicionar a nota', error.message); }
      }
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') this.closeDrawer(); });
  }
}

window.IbexDealDetailController = DealDetailController;
