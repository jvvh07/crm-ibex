// js/proposals.js

/**
 * BUGFIX (auditoria de segurança): título de proposta, nome de lead e empresa
 * são campos editáveis pelo usuário e eram inseridos sem escape via innerHTML
 * — inclusive dentro do atributo title="..." (linha ~278), onde um valor como
 * `"><script>` quebraria o atributo e injetaria HTML/JS arbitrário.
 */
function escProposals(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

class ProposalsController {
  constructor(app) {
    this._app = app;
    this._state = app.state;
    this._storage = app.storage;
    this._filter = 'all';
    this._query = '';

    // Load leads first (they come from storage, always seeded)
    this._leads = this._storage.getLeads() || [];
    this._deals = this._storage.getDeals?.() || [];
    this._products = this._storage.getProducts?.() || [];
    this._proposals = this._loadProposals();

    this._bindEvents();
    this._renderKPIs();
    this._renderList();
    this._populateLeadSelect();
  }

  // ── Data ──────────────────────────────────────────────────────────────────

  _loadProposals() {
    const stored = this._storage.getProposals?.() || [];
    // No Supabase, lista vazia é um estado válido — nunca fabricar dados.
    if (window.IbexSupabase?.enabled || stored.length) return [...stored];
    const seed = this._generateSeed();
    this._storage.replaceLocalProposals?.(seed);
    return seed;
  }

  _generateSeed() {
    const leads = this._leads;
    const result = [];

    const statusMap = {
      proposal: 'sent',
      negotiation: 'viewed',
      won: 'signed',
      lost: 'rejected',
    };

    leads.forEach((l, i) => {
      if (['proposal', 'negotiation', 'won', 'lost'].includes(l.stage)) {
        let status = statusMap[l.stage] || 'sent';
        if (i % 5 === 0) status = 'draft';

        result.push({
          id: `prop-${l.id}`,
          leadId: l.id,
          leadName: l.fullName || `${l.firstName || ''} ${l.lastName || ''}`.trim(),
          company: l.company || '—',
          title: `Proposta Comercial — ${l.company}`,
          value: l.dealValue || 0,
          status,
          notes: '',
          expires: '',
          date: l.updatedAt || new Date().toISOString(),
        });
      }
    });

    return result;
  }

  // ── Events ────────────────────────────────────────────────────────────────

  _bindEvents() {
    // Filter buttons
    document.querySelectorAll('#prop-filter-group .btn').forEach(btn => {
      btn.addEventListener('click', e => {
        document.querySelectorAll('#prop-filter-group .btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this._filter = e.currentTarget.dataset.filter;
        this._renderList();
      });
    });

    // Live search
    document.getElementById('proposals-search')?.addEventListener('input', e => {
      this._query = e.target.value.toLowerCase().trim();
      this._renderList();
    });

    // Open modal — new
    document.getElementById('btn-new-proposal')?.addEventListener('click', () => {
      this._openModal(null);
    });
    document.getElementById('btn-manage-catalog')?.addEventListener('click', () => this._openProductModal());

    // Close modal
    ['btn-close-proposal-modal', 'btn-cancel-proposal'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this._closeModal());
    });
    document.getElementById('backdrop-proposal-create')?.addEventListener('click', () => this._closeModal());

    // Submit
    document.getElementById('form-proposal-create')?.addEventListener('submit', e => {
      e.preventDefault();
      this._saveProposal();
    });
    document.getElementById('pf-lead')?.addEventListener('change', event => this._populateDealSelect('', event.target.value));
    document.getElementById('pf-add-item')?.addEventListener('click', () => this._addItem());
    document.getElementById('pf-items-list')?.addEventListener('click', event => {
      const remove = event.target.closest('[data-remove-item]');
      if (!remove) return;
      const modal = document.getElementById('modal-proposal-create');
      modal._items = (modal._items || []).filter(item => item.id !== remove.dataset.removeItem);
      this._renderItemsEditor();
    });
    document.querySelectorAll('[data-close-product-modal]').forEach(button => button.addEventListener('click', () => this._closeProductModal()));
    document.getElementById('form-product-create')?.addEventListener('submit', event => { event.preventDefault(); this._saveProduct(); });
  }

  // ── Modal ─────────────────────────────────────────────────────────────────

  _openModal(prop) {
    const modal = document.getElementById('modal-proposal-create');
    if (!modal) return;

    // Populate lead select with fresh data every time
    this._populateLeadSelect(prop?.leadId);
    this._populateDealSelect(prop?.dealId, prop?.leadId);
    this._populateProductSelect();

    document.getElementById('pf-title').value = prop?.title ?? '';
    document.getElementById('pf-value').value = prop?.value ?? '';
    document.getElementById('pf-status').value = prop?.status ?? 'draft';
    document.getElementById('pf-expires').value = prop?.expires ?? '';
    document.getElementById('pf-notes').value = prop?.notes ?? '';

    modal._editId = prop?.id ?? null;
    modal._items = prop?.id ? this._storage.getProposalItems?.(prop.id) || [] : [];
    this._renderItemsEditor();
    modal.removeAttribute('hidden');
    modal.style.display = 'flex';
    document.getElementById('pf-title')?.focus();
  }

  _closeModal() {
    const modal = document.getElementById('modal-proposal-create');
    if (modal) { modal.setAttribute('hidden', ''); modal.style.display = ''; }
  }

  _populateLeadSelect(selectedId) {
    const sel = document.getElementById('pf-lead');
    if (!sel) return;

    // Refresh leads list in case new leads were added
    this._leads = this._storage.getLeads() || [];

    sel.innerHTML = `<option value="">— Selecione um lead —</option>` +
      this._leads.map(l => {
        const name = l.fullName || `${l.firstName || ''} ${l.lastName || ''}`.trim();
        const selAttr = selectedId === l.id ? 'selected' : '';
        return `<option value="${l.id}" ${selAttr}>${escProposals(name)} — ${escProposals(l.company)}</option>`;
      }).join('');
  }

  _populateDealSelect(selectedId = '', leadId = '') {
    const select = document.getElementById('pf-deal');
    if (!select) return;
    this._deals = this._storage.getDeals?.() || [];
    const eligible = this._deals.filter(deal => !leadId || deal.leadId === leadId);
    select.innerHTML = '<option value="">Sem vínculo</option>' + eligible.map(deal => {
      const selected = deal.id === selectedId ? ' selected' : '';
      return `<option value="${escProposals(deal.id)}"${selected}>${escProposals(deal.title)} · ${escProposals(deal.stage)}</option>`;
    }).join('');
    select.disabled = !leadId || !eligible.length;
  }

  _populateProductSelect() {
    const select = document.getElementById('pf-item-product');
    if (!select) return;
    this._products = this._storage.getProducts?.() || [];
    select.innerHTML = '<option value="">Selecione um item do catálogo</option>' + this._products.map(product =>
      `<option value="${escProposals(product.id)}">${escProposals(product.name)} · ${product.kind === 'service' ? 'Serviço' : 'Produto'} · ${new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(this._catalogUnitPrice(product))}</option>`
    ).join('');
  }

  _catalogUnitPrice(product) {
    const promotional = product?.promotionalPrice;
    return promotional !== null && promotional !== undefined && promotional !== '' && Number.isFinite(Number(promotional))
      ? Number(promotional)
      : Number(product?.unitPrice || 0);
  }

  _addItem() {
    const modal = document.getElementById('modal-proposal-create');
    const product = this._products.find(item => item.id === document.getElementById('pf-item-product')?.value);
    const quantity = Number(document.getElementById('pf-item-quantity')?.value || 0);
    const discountPercent = Number(document.getElementById('pf-item-discount')?.value || 0);
    if (!product) { this._state.toastError?.('Selecione um item', 'Cadastre um produto no catálogo antes de adicioná-lo à proposta.'); return; }
    try {
      /* A proposta guarda seu próprio preço: mudanças futuras no catálogo não
         reprecificam documentos já emitidos. */
      const item = { id: crypto.randomUUID?.(), productId: product.id, description: product.name, quantity, unitPrice: this._catalogUnitPrice(product), discountPercent };
      item.lineTotal = this._storage.calculateCommercialLineTotal(item);
      modal._items = [...(modal._items || []), item];
      document.getElementById('pf-item-quantity').value = '1';
      document.getElementById('pf-item-discount').value = '0';
      this._renderItemsEditor();
    } catch (error) { this._state.toastError?.('Item inválido', error.message); }
  }

  _renderItemsEditor() {
    const modal = document.getElementById('modal-proposal-create');
    const list = document.getElementById('pf-items-list');
    const total = document.getElementById('pf-items-total');
    if (!modal || !list || !total) return;
    const items = modal._items || [];
    const sum = items.reduce((value, item) => value + Number(item.lineTotal || 0), 0);
    total.textContent = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(sum);
    if (!items.length) { list.innerHTML = '<p class="proposal-item-empty">Nenhum item adicionado. O valor manual da proposta continuará sendo usado.</p>'; return; }
    list.innerHTML = items.map(item => `<div class="proposal-item-row"><div><strong>${escProposals(item.description)}</strong><br><span>${item.quantity} × ${new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(item.unitPrice || 0)}${item.discountPercent ? ` · ${item.discountPercent}% desc.` : ''}</span></div><strong>${new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(item.lineTotal || 0)}</strong><button class="btn btn-ghost btn-xs" type="button" data-remove-item="${escProposals(item.id)}">Remover</button></div>`).join('');
  }

  _openProductModal() {
    const modal = document.getElementById('modal-product-create');
    if (!modal) return;
    document.getElementById('form-product-create')?.reset();
    modal.hidden = false;
    document.body.classList.add('modal-open');
    document.getElementById('product-name')?.focus();
  }

  _closeProductModal() {
    const modal = document.getElementById('modal-product-create');
    if (modal) modal.hidden = true;
    document.body.classList.remove('modal-open');
  }

  async _saveProduct() {
    const name = document.getElementById('product-name')?.value.trim() || '';
    const unitPrice = Number(document.getElementById('product-price')?.value || 0);
    const button = document.getElementById('btn-save-product');
    if (!name) { this._state.toastError?.('Campo obrigatório', 'Informe o nome do item.'); return; }
    button.disabled = true;
    try {
      await this._storage.saveProduct({ name, unitPrice, sku:document.getElementById('product-sku')?.value.trim() || '', description:document.getElementById('product-description')?.value.trim() || '' });
      this._products = this._storage.getProducts?.() || [];
      this._populateProductSelect();
      this._closeProductModal();
      this._state.toastSuccess?.('Item adicionado ao catálogo', name);
    } catch (error) { this._state.toastError?.('Não foi possível salvar', error.message || 'Tente novamente.'); }
    finally { button.disabled = false; }
  }

  async _saveProposal() {
    const modal = document.getElementById('modal-proposal-create');
    const title = document.getElementById('pf-title').value.trim();
    const leadId = document.getElementById('pf-lead').value;
    const manualValue = parseFloat(document.getElementById('pf-value').value) || 0;
    const status = document.getElementById('pf-status').value;
    const expires = document.getElementById('pf-expires').value;
    const notes = document.getElementById('pf-notes').value.trim();

    if (!title) {
      this._state.toastError?.('Campo obrigatório', 'Preencha o título da proposta.');
      document.getElementById('pf-title')?.focus();
      return;
    }
    if (!leadId) {
      this._state.toastError?.('Campo obrigatório', 'Selecione um lead.');
      document.getElementById('pf-lead')?.focus();
      return;
    }

    const lead = this._leads.find(l => l.id === leadId) || {};
    const dealId = document.getElementById('pf-deal').value || null;
    const items = modal._items || [];
    const value = items.length ? items.reduce((sum, item) => sum + Number(item.lineTotal || 0), 0) : manualValue;
    const editId = modal._editId;
    const submit = document.getElementById('btn-save-proposal');
    if (submit) { submit.disabled = true; submit.setAttribute('aria-busy', 'true'); }
    try {
      const proposal = await this._storage.saveProposal({
        ...(editId ? { id: editId } : {}), title, leadId,
        dealId, leadName: lead.fullName || `${lead.firstName || ''} ${lead.lastName || ''}`.trim(),
        company: lead.company || '—', value, status, expires, notes,
      });
      await this._storage.saveProposalItems?.(proposal.id, items);
      this._proposals = [...this._storage.getProposals()];
      this._closeModal();
      this._renderKPIs();
      this._renderList();
      this._state.toastSuccess('Proposta salva', `"${title}" foi salva com sucesso.`);
    } catch (error) {
      this._state.toastError?.('Não foi possível salvar', error.message || 'Tente novamente.');
    } finally {
      if (submit) { submit.disabled = false; submit.removeAttribute('aria-busy'); }
    }
  }

  // ── KPIs ──────────────────────────────────────────────────────────────────

  _renderKPIs() {
    const fmt = v => new Intl.NumberFormat('pt-BR', {
      style: 'currency', currency: 'BRL', maximumFractionDigits: 0
    }).format(v);

    const all = this._proposals;
    const open = all.filter(p => ['sent', 'viewed'].includes(p.status));
    const sig = all.filter(p => p.status === 'signed');
    const sent = all.filter(p => ['sent', 'viewed', 'signed', 'rejected'].includes(p.status));
    const conv = sent.length ? Math.round((sig.length / sent.length) * 100) : 0;

    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('kpi-total', all.length);
    set('kpi-open-value', fmt(open.reduce((s, p) => s + (p.value || 0), 0)));
    set('kpi-conversion', `${conv}%`);
    set('kpi-signed-value', fmt(sig.reduce((s, p) => s + (p.value || 0), 0)));
  }

  // ── List ──────────────────────────────────────────────────────────────────

  _renderList() {
    const grid = document.getElementById('proposals-grid');
    if (!grid) return;

    let props = [...this._proposals];

    if (this._filter !== 'all') {
      props = props.filter(p => p.status === this._filter);
    }

    if (this._query) {
      props = props.filter(p =>
        (p.title || '').toLowerCase().includes(this._query) ||
        (p.company || '').toLowerCase().includes(this._query) ||
        (p.leadName || '').toLowerCase().includes(this._query)
      );
    }

    grid.innerHTML = '';

    if (!props.length) {
      grid.innerHTML = `
        <div class="prop-empty">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
          </svg>
          <h3>Nenhuma proposta encontrada</h3>
          <p>Tente outro filtro ou crie uma nova proposta.</p>
        </div>`;
      return;
    }

    const fmt = v => new Intl.NumberFormat('pt-BR', {
      style: 'currency', currency: 'BRL', maximumFractionDigits: 0
    }).format(v);
    const fmtDate = d => { try { return new Date(d).toLocaleDateString('pt-BR'); } catch (e) { return '—'; } };
    const labels = { draft: 'Rascunho', sent: 'Enviada', viewed: 'Visualizada', signed: 'Assinada', rejected: 'Recusada' };

    props.forEach(p => {
      const card = document.createElement('div');
      card.className = 'prop-card';
      card.innerHTML = `
        <div class="prop-card-top">
          <div class="prop-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
            </svg>
          </div>
          <span class="prop-status status-${p.status}">${labels[p.status] || p.status}</span>
        </div>
        <div class="prop-card-body">
          <div class="prop-title" title="${escProposals(p.title)}">${escProposals(p.title)}</div>
          <div class="prop-lead">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
            </svg>
            ${escProposals(p.leadName) || '—'}
          </div>
          <span class="prop-company-badge">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="2" y="7" width="20" height="14" rx="2"/>
              <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/>
            </svg>
            ${escProposals(p.company) || '—'}
          </span>
        </div>
        <div class="prop-card-meta">
          <span class="prop-date">${fmtDate(p.date)}${p.expires ? ` · até ${fmtDate(p.expires)}` : ''}</span>
          <span class="prop-value">${fmt(p.value || 0)}</span>
        </div>
        <div class="prop-card-footer">
          <button class="btn btn-secondary btn-sm btn-edit-prop" data-id="${p.id}">Editar</button>
          <button class="btn btn-danger btn-sm btn-delete-prop" data-id="${p.id}" aria-label="Excluir ${escProposals(p.title)}" title="Excluir proposta">Excluir</button>
          ${p.status !== 'signed' && p.status !== 'rejected'
          ? `<button class="btn btn-primary btn-sm btn-action-prop" data-id="${p.id}" data-status="${p.status}">
                ${p.status === 'draft' ? 'Enviar' : p.status === 'sent' ? 'Marcar Visualizada' : 'Marcar Assinada'}
               </button>`
          : `<button class="btn btn-secondary btn-sm" disabled style="opacity:.4;cursor:default;">
                ${p.status === 'signed' ? '✓ Assinada' : '✗ Recusada'}
               </button>`
        }
        </div>`;

      // Edit
      card.querySelector('.btn-edit-prop')?.addEventListener('click', e => {
        e.stopPropagation();
        const prop = this._proposals.find(x => x.id === e.currentTarget.dataset.id);
        if (prop) this._openModal(prop);
      });

      // Status action
      card.querySelector('.btn-action-prop')?.addEventListener('click', async e => {
        e.stopPropagation();
        const prop = this._proposals.find(x => x.id === e.currentTarget.dataset.id);
        if (!prop) return;

        const nextStatus = { draft: 'sent', sent: 'viewed', viewed: 'signed' };
        const next = nextStatus[prop.status];
        if (!next) return;

        const button = e.currentTarget;
        button.disabled = true;
        try {
          await this._storage.saveProposal({ ...prop, status: next });
          this._proposals = [...this._storage.getProposals()];
          this._renderKPIs();
          this._renderList();
          const msg = { sent: 'Proposta marcada como Enviada.', viewed: 'Proposta marcada como Visualizada.', signed: '🎉 Contrato Assinado!' };
          this._state.toastSuccess('Status atualizado', msg[next] || '');
        } catch (error) {
          button.disabled = false;
          this._state.toastError?.('Não foi possível atualizar', error.message || 'Tente novamente.');
        }
      });

      card.querySelector('.btn-delete-prop')?.addEventListener('click', async e => {
        e.stopPropagation();
        const proposal = this._proposals.find(item => item.id === e.currentTarget.dataset.id);
        if (!proposal) return;
        const confirmed = await window.ibexConfirm({
          title: 'Excluir proposta?',
          message: `A proposta “${proposal.title}” será removida permanentemente.`,
          confirmLabel: 'Excluir',
          isDanger: true,
        });
        if (!confirmed) return;
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await this._storage.deleteProposal(proposal.id);
          this._proposals = [...this._storage.getProposals()];
          this._renderKPIs();
          this._renderList();
          this._state.toastSuccess('Proposta excluída', 'O registro foi removido.');
        } catch (error) {
          button.disabled = false;
          this._state.toastError?.('Não foi possível excluir', error.message || 'Tente novamente.');
        }
      });

      grid.appendChild(card);
    });
  }
}

Ibex.register(app => {
  if (app.state.getCurrentPage() === 'proposals') {
    new ProposalsController(app);
  }
});
