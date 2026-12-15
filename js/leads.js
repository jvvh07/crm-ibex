/**
 * IBEX CRM — leads.js
 * Controller completo da página de Leads
 * Depende: storage.js → state.js → utils.js → ui.js
 * @version 1.0.0
 */

'use strict';

/* ─────────────────────────────────────────────────────────────────────────────
   CONSTANTS
   ───────────────────────────────────────────────────────────────────────── */

const STAGE_META = [
  { id: 'new',         label: 'Novo Lead',        color: '#6366f1', bg: 'rgba(99,102,241,0.15)'  },
  { id: 'qualified',   label: 'Qualificado',       color: '#0ea5e9', bg: 'rgba(14,165,233,0.15)'  },
  { id: 'proposal',    label: 'Proposta Enviada',  color: '#f59e0b', bg: 'rgba(245,158,11,0.15)'  },
  { id: 'negotiation', label: 'Negociação',        color: '#8b5cf6', bg: 'rgba(139,92,246,0.15)'  },
  { id: 'won',         label: 'Fechado (Ganho)',   color: '#10b981', bg: 'rgba(16,185,129,0.15)'  },
  { id: 'lost',        label: 'Fechado (Perdido)', color: '#f43f5e', bg: 'rgba(244,63,94,0.15)'   },
];

const PAGE_SIZE = 15;

const ACT_ICONS = {
  call: '📞', email: '✉️', meeting: '🤝', demo: '🖥️',
  proposal_sent: '📄', follow_up: '🔔', whatsapp: '💬',
  linkedin: '🔗', note: '📝', task_completed: '✅',
};

/* ─────────────────────────────────────────────────────────────────────────────
   LEADS PAGE CONTROLLER
   ───────────────────────────────────────────────────────────────────────── */

class LeadsPageController {

  constructor(storage, state) {
    this._storage = storage;
    this._state   = state;

    /* Local UI state */
    /* BUGFIX (responsividade): a view padrão era sempre 'table', mesmo em
       telas estreitas — e o botão de alternar para 'cards' (o toggle
       .view-toggle) é escondido via CSS abaixo de 480px, criando um beco
       sem saída real: quem abrisse o Leads pela primeira vez num celular
       ficava preso numa tabela cramped sem nenhuma forma de mudar para a
       visualização em cards, pensada justamente para telas pequenas.
       Agora: detecta a largura no carregamento e lembra a escolha manual
       do usuário entre sessões (mesmo padrão já usado em team.js). */
    const savedView = (() => {
      try { return localStorage.getItem('ibex_leads_view'); } catch { return null; }
    })();
    this._view = savedView || (window.innerWidth < 768 ? 'cards' : 'table');
    this._currentPage   = 1;
    this._selectedIds   = new Set();
    this._activeLeadId  = null;
    this._editingLeadId = null;
    this._leadFormGuard = null;
    this._isSavingLead = false;
    this._bulkUpdating = false;

    /* Filters */
    this._filters = {
      query:  '',
      stage:  'all',
      source: 'all',
      owner:  'all',
      sortBy: 'updatedAt',
      sortDir:'desc',
    };

    /**
     * BUGFIX (auditoria): o card "Leads Estagnados" no Dashboard navegava
     * para Leads e digitava o texto literal "stale" na busca (ver
     * ui.js/_renderDailyFocus) — como a busca faz correspondência de texto
     * em nome/empresa/e-mail, isso não encontrava NADA na prática (a menos
     * que um lead se chamasse coincidentemente "Stale"), deixando a lista
     * vazia sempre que o usuário clicava no card. O sinal correto (ordenar
     * pelos leads sem contato há mais tempo primeiro) é aplicado aqui.
     */
    try {
      if (sessionStorage.getItem('ibex_leads_sort_stale') === '1') {
        sessionStorage.removeItem('ibex_leads_sort_stale');
        this._filters.sortBy  = 'updatedAt';
        this._filters.sortDir = 'asc';
      }
    } catch { /* sessionStorage indisponível — mantém padrão */ }

    this._leads = [];
    this._filteredLeads = [];
    this._users = [];

    this._init();
  }

  /* ── Init ─────────────────────────────────────────────────────────────── */

  _init() {
    this._loadData();
    this._populateOwnerFilter();
    this._bindFilters();
    this._enhanceFilterSelects();
    this._bindTableHeaders();
    this._bindViewToggle();
    this._bindBulkActions();
    this._bindModal();
    this._bindDrawer();
    this._bindNewLeadBtn();
    this._bindKeyboard();
    this._applyFilters();
    this._render();

    /* React to storage events (lead created/updated/deleted) */
    document.addEventListener('ibex:lead:created',  () => this._refresh());
    document.addEventListener('ibex:lead:updated',  () => this._refresh());
    document.addEventListener('ibex:lead:deleted',  () => this._refresh());
    document.addEventListener('ibex:online', () => this._refresh());
    document.addEventListener('ibex:active-records-updated', event => {
      if (event.detail?.contextChanged) {
        this._selectedIds.clear();
        this._currentPage = 1;
        this._closeModal();
        this._closeDrawer();
      }
      this._refresh();
    });
  }

  _loadData() {
    this._leads = this._storage.getLeads({ includeArchived: false });
    this._users = this._storage.getUsers();
  }

  _refresh() {
    this._loadData();
    this._applyFilters();
    this._render();
    /* Re-open drawer if a lead is active */
    if (this._activeLeadId) {
      const updated = this._storage.getLeadById(this._activeLeadId);
      if (updated) this._openDrawer(updated);
    }
  }

  /* ── Filter data ──────────────────────────────────────────────────────── */

  _applyFilters() {
    const { query, stage, source, owner, sortBy, sortDir } = this._filters;
    let result = [...this._leads];

    if (stage  !== 'all') result = result.filter(l => l.stage  === stage);
    if (source !== 'all') result = result.filter(l => l.source === source);
    if (owner  !== 'all') result = result.filter(l => l.owner  === owner);

    if (query.length >= 2) {
      const q = query.toLowerCase();
      /* BUGFIX (auditoria): mesmo problema de state.js — campos opcionais
         vazios (fullName/company/email/segment/ownerName undefined) faziam
         .toLowerCase() lançar TypeError e quebrar a busca inteira da
         página de Leads. Fallback para string vazia em cada campo. */
      result = result.filter(l =>
        (l.fullName  || '').toLowerCase().includes(q) ||
        (l.company   || '').toLowerCase().includes(q) ||
        (l.email     || '').toLowerCase().includes(q) ||
        (l.segment   || '').toLowerCase().includes(q) ||
        (l.ownerName || '').toLowerCase().includes(q)
      );
    }

    /* Sort */
    result.sort((a, b) => {
      let va = a[sortBy] ?? '';
      let vb = b[sortBy] ?? '';
      if (typeof va === 'string') { va = va.toLowerCase(); vb = vb.toLowerCase(); }
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sortDir === 'asc' ? cmp : -cmp;
    });

    this._filteredLeads = result;
    this._currentPage   = 1;

    /* Show/hide clear button */
    const hasFilters = stage !== 'all' || source !== 'all' || owner !== 'all' || query.length > 0;
    const clearBtn = document.getElementById('clear-filters-btn');
    if (clearBtn) clearBtn.hidden = !hasFilters;
  }

  /* ── Render ───────────────────────────────────────────────────────────── */

  _render() {
    this._renderCountBadge();
    if (this._view === 'table') {
      this._renderTable();
    } else {
      this._renderCards();
    }
    this._renderPagination();
  }

  _getPageLeads() {
    const start = (this._currentPage - 1) * PAGE_SIZE;
    return this._filteredLeads.slice(start, start + PAGE_SIZE);
  }

  _renderCountBadge() {
    const badge = document.getElementById('leads-count-badge');
    if (badge) badge.textContent = `${this._filteredLeads.length} leads`;
  }

  /* ── Table ──────────────────────────────────────────────────────────── */

  _renderTable() {
    const tbody  = document.getElementById('leads-tbody');
    const empty  = document.getElementById('leads-empty');
    const tableW = document.getElementById('leads-table-wrap');
    const cardsW = document.getElementById('leads-cards-grid');

    if (!tbody) return;

    /* Show/hide containers */
    if (tableW) tableW.hidden = false;
    if (cardsW) cardsW.hidden = true;

    const pageLeads = this._getPageLeads();

    if (pageLeads.length === 0) {
      tbody.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }

    if (empty) empty.hidden = true;

    const tagsLib = this._storage.getTags ? this._storage.getTags() : [];

    tbody.innerHTML = pageLeads.map(lead => {
      const stage = STAGE_META.find(s => s.id === lead.stage) || STAGE_META[0];
      const heat  = window.getHeatInfo ? getHeatInfo(lead.heatScore || 0) : { label: '—', color: '#71717a' };
      const user  = this._users.find(u => u.id === lead.owner);
      const tags  = (lead.tags || []).slice(0, 2).map(tid => {
        const t = tagsLib.find(x => x.id === tid);
        return t
          ? `<span class="lead-tag" style="background:${t.color}22;color:${t.color}">${this._esc(t.label)}</span>`
          : '';
      }).join('');

      const isSelected = this._selectedIds.has(lead.id);

      return `
        <tr
          data-lead-id="${lead.id}"
          class="${isSelected ? 'row-selected' : ''}"
          role="row"
        >
          <td class="col-check" onclick="event.stopPropagation()">
            <input type="checkbox" class="leads-checkbox row-checkbox"
              data-id="${lead.id}" ${isSelected ? 'checked' : ''}
              aria-label="Selecionar ${this._esc(lead.fullName)}" />
          </td>
          <td class="col-star" onclick="event.stopPropagation()">
            <button class="leads-star-btn ${lead.isStarred ? 'starred' : ''}"
              data-star-id="${lead.id}"
              aria-label="${lead.isStarred ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="${lead.isStarred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
            </button>
          </td>
          <td class="col-lead">
            <div class="lead-cell">
              <span class="lead-name">${this._esc(lead.fullName)}</span>
              <span class="lead-email">${this._esc(lead.email)}</span>
              ${tags ? `<div class="lead-tags">${tags}</div>` : ''}
            </div>
          </td>
          <td class="col-company">
            <div class="company-cell">
              <span class="company-name">${this._esc(lead.company)}</span>
              <span class="company-seg">${this._esc(lead.segment)}</span>
            </div>
          </td>
          <td class="col-stage">
            <span class="stage-badge" style="background:${stage.bg};color:${stage.color}">
              <span class="stage-dot" style="background:${stage.color}"></span>
              ${stage.label}
            </span>
          </td>
          <td class="col-value">
            <span class="deal-value">${window.formatCurrency ? formatCurrency(lead.dealValue, true) : `R$ ${lead.dealValue}`}</span>
          </td>
          <td class="col-heat hide-mobile">
            <div class="heat-cell">
              <div class="heat-bar-wrap">
                <div class="heat-bar-fill" style="width:${lead.heatScore || 0}%;background:${heat.color}"></div>
              </div>
              <span class="heat-label" style="color:${heat.color}">${heat.label}</span>
            </div>
          </td>
          <td class="col-owner hide-mobile">
            ${user ? `
              <div class="owner-cell">
                <div class="owner-mini-avatar" style="background:${user.color}22;color:${user.color}">${user.initials}</div>
                <span class="owner-name">${this._esc(user.name.split(' ')[0])}</span>
              </div>` : '—'}
          </td>
          <td class="col-updated hide-mobile">
            <span style="font-size:var(--text-xs);color:var(--text-muted)">
              ${window.formatRelativeTime ? formatRelativeTime(lead.updatedAt) : '—'}
            </span>
          </td>
          <td class="col-actions" onclick="event.stopPropagation()">
            <button class="row-action-btn" data-edit-id="${lead.id}" aria-label="Editar lead">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    /* Bind row interactions */
    this._bindTableRows(tbody);

    /* Update select-all checkbox */
    const selectAll = document.getElementById('select-all-checkbox');
    if (selectAll) {
      const pageIds = pageLeads.map(l => l.id);
      const allSelected = pageIds.length > 0 && pageIds.every(id => this._selectedIds.has(id));
      selectAll.checked = allSelected;
      selectAll.indeterminate = !allSelected && pageIds.some(id => this._selectedIds.has(id));
    }

    this._renderBulkBar();
  }

  _bindTableRows(tbody) {
    /* Row click → open drawer */
    tbody.querySelectorAll('tr[data-lead-id]').forEach(row => {
      row.addEventListener('click', () => {
        const lead = this._storage.getLeadById(row.dataset.leadId);
        if (lead) this._openDrawer(lead);
      });
    });

    /* Row checkboxes */
    tbody.querySelectorAll('.row-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.id;
        if (cb.checked) this._selectedIds.add(id);
        else this._selectedIds.delete(id);
        this._renderBulkBar();
        const row = cb.closest('tr');
        if (row) row.classList.toggle('row-selected', cb.checked);
        /* Update select-all state */
        const pageLeads = this._getPageLeads();
        const selectAll = document.getElementById('select-all-checkbox');
        if (selectAll) {
          const allSelected = pageLeads.every(l => this._selectedIds.has(l.id));
          selectAll.checked = allSelected && pageLeads.length > 0;
          selectAll.indeterminate = !allSelected && pageLeads.some(l => this._selectedIds.has(l.id));
        }
      });
    });

    /* Star buttons */
    tbody.querySelectorAll('.leads-star-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._storage.toggleStar(btn.dataset.starId);
      });
    });

    /* Edit buttons */
    tbody.querySelectorAll('[data-edit-id]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const lead = this._storage.getLeadById(btn.dataset.editId);
        if (lead) this._openEditModal(lead);
      });
    });
  }

  /* ── Cards ────────────────────────────────────────────────────────────── */

  _renderCards() {
    const cardsW = document.getElementById('leads-cards-grid');
    const tableW = document.getElementById('leads-table-wrap');
    const empty  = document.getElementById('leads-empty');

    if (tableW) tableW.hidden = true;
    if (!cardsW) return;
    cardsW.hidden = false;

    const pageLeads = this._getPageLeads();

    if (pageLeads.length === 0) {
      cardsW.innerHTML = '';
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    cardsW.innerHTML = pageLeads.map(lead => {
      const stage  = STAGE_META.find(s => s.id === lead.stage) || STAGE_META[0];
      const heat   = window.getHeatInfo ? getHeatInfo(lead.heatScore || 0) : { label: '—', color: '#71717a' };
      const initials = ((lead.firstName || '')[0] || '') + ((lead.lastName || '')[0] || '');
      return `
        <div class="lead-card" data-lead-id="${lead.id}" tabindex="0" role="button" aria-label="Ver detalhes de ${this._esc(lead.fullName)}">
          <div class="lead-card-header">
            <div style="display:flex;align-items:center;gap:var(--space-2)">
              <div class="lead-card-avatar" style="background:${stage.bg};color:${stage.color}">${initials}</div>
              <div>
                <div class="lead-card-name">${this._esc(lead.fullName)}</div>
                <div class="lead-card-role">${this._esc(lead.role)}</div>
              </div>
            </div>
            <button class="leads-star-btn ${lead.isStarred ? 'starred' : ''}" data-star-id="${lead.id}" aria-label="Favoritar">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="${lead.isStarred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
              </svg>
            </button>
          </div>
          <div class="lead-card-company">${this._esc(lead.company)} · ${this._esc(lead.segment)}</div>
          <span class="stage-badge" style="background:${stage.bg};color:${stage.color};font-size:11px">
            <span class="stage-dot" style="background:${stage.color}"></span>${stage.label}
          </span>
          <div class="lead-card-footer">
            <span class="lead-card-value">${window.formatCurrency ? formatCurrency(lead.dealValue, true) : `R$${lead.dealValue}`}</span>
            <span class="heat-label" style="color:${heat.color};font-size:10px;font-weight:700">${heat.label}</span>
          </div>
        </div>
      `;
    }).join('');

    /* Bind card clicks */
    cardsW.querySelectorAll('.lead-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.leads-star-btn')) return;
        const lead = this._storage.getLeadById(card.dataset.leadId);
        if (lead) this._openDrawer(lead);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          card.click();
        }
      });
      card.querySelector('.leads-star-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._storage.toggleStar(e.currentTarget.dataset.starId);
      });
    });
  }

  /* ── Pagination ──────────────────────────────────────────────────────── */

  _renderPagination() {
    const total     = this._filteredLeads.length;
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const start     = (this._currentPage - 1) * PAGE_SIZE + 1;
    const end       = Math.min(this._currentPage * PAGE_SIZE, total);

    const info = document.getElementById('pagination-info');
    if (info) info.textContent = total === 0 ? '0 leads' : `${start}–${end} de ${total} leads`;

    const prevBtn  = document.getElementById('prev-page-btn');
    const nextBtn  = document.getElementById('next-page-btn');
    const pagesEl  = document.getElementById('pagination-pages');

    if (prevBtn) prevBtn.disabled = this._currentPage <= 1;
    if (nextBtn) nextBtn.disabled = this._currentPage >= totalPages;

    if (pagesEl) {
      const pages = [];
      for (let p = 1; p <= totalPages; p++) {
        if (p === 1 || p === totalPages || Math.abs(p - this._currentPage) <= 1) {
          pages.push(p);
        } else if (pages[pages.length - 1] !== '…') {
          pages.push('…');
        }
      }
      pagesEl.innerHTML = pages.map(p =>
        p === '…'
          ? `<span style="padding:0 var(--space-1);color:var(--text-muted);font-size:var(--text-xs)">…</span>`
          : `<button class="page-btn ${p === this._currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`
      ).join('');

      pagesEl.querySelectorAll('[data-page]').forEach(btn => {
        btn.addEventListener('click', () => {
          this._currentPage = parseInt(btn.dataset.page);
          this._render();
        });
      });
    }
  }

  /* ── Bulk Bar ─────────────────────────────────────────────────────────── */

  _renderBulkBar() {
    const bar    = document.getElementById('leads-bulk-bar');
    const countEl = document.getElementById('bulk-count');
    if (!bar) return;
    const count = this._selectedIds.size;
    bar.hidden  = count === 0;
    if (countEl) countEl.textContent = `${count} selecionado${count !== 1 ? 's' : ''}`;
  }

  /* ── Bind: Filter inputs ─────────────────────────────────────────────── */

  _bindFilters() {
    const searchInput = document.getElementById('leads-search');
    if (searchInput) {
      const debouncedSearch = window.debounce
        ? debounce(() => {
            this._filters.query = searchInput.value.trim();
            this._applyFilters();
            this._render();
          }, 280)
        : () => {
            this._filters.query = searchInput.value.trim();
            this._applyFilters();
            this._render();
          };
      searchInput.addEventListener('input', debouncedSearch);
    }

    const filterStage  = document.getElementById('filter-stage');
    const filterSource = document.getElementById('filter-source');
    const filterOwner  = document.getElementById('filter-owner');
    const filterSort   = document.getElementById('filter-sort');

    if (filterStage) filterStage.addEventListener('change', () => {
      this._filters.stage = filterStage.value;
      this._applyFilters(); this._render();
    });

    if (filterSource) filterSource.addEventListener('change', () => {
      this._filters.source = filterSource.value;
      this._applyFilters(); this._render();
    });

    if (filterOwner) filterOwner.addEventListener('change', () => {
      this._filters.owner = filterOwner.value;
      this._applyFilters(); this._render();
    });

    if (filterSort) filterSort.addEventListener('change', () => {
      const [key, dir] = filterSort.value.split('_');
      this._filters.sortBy  = key;
      this._filters.sortDir = dir;
      this._applyFilters(); this._render();
    });

    const clearBtn = document.getElementById('clear-filters-btn');
    if (clearBtn) clearBtn.addEventListener('click', () => this._clearFilters());

    /* Pagination */
    document.getElementById('prev-page-btn')?.addEventListener('click', () => {
      if (this._currentPage > 1) { this._currentPage--; this._render(); }
    });
    document.getElementById('next-page-btn')?.addEventListener('click', () => {
      const total = Math.ceil(this._filteredLeads.length / PAGE_SIZE);
      if (this._currentPage < total) { this._currentPage++; this._render(); }
    });

    /* Select all */
    document.getElementById('select-all-checkbox')?.addEventListener('change', (e) => {
      const pageLeads = this._getPageLeads();
      pageLeads.forEach(l => {
        if (e.target.checked) this._selectedIds.add(l.id);
        else this._selectedIds.delete(l.id);
      });
      this._render();
    });
  }

  /* ── Custom filter selects ──────────────────────────────────────────── */

  _enhanceFilterSelects() {
    const selects = [...document.querySelectorAll('.leads-filter-select')];
    const initialValues = {
      'filter-stage': this._filters.stage,
      'filter-source': this._filters.source,
      'filter-owner': this._filters.owner,
      'filter-sort': `${this._filters.sortBy}_${this._filters.sortDir}`,
    };

    selects.forEach(select => {
      if (select.closest('.leads-custom-select')) return;
      const initialValue = initialValues[select.id];
      if (initialValue && [...select.options].some(option => option.value === initialValue)) {
        select.value = initialValue;
      }

      const root = document.createElement('div');
      root.className = 'leads-custom-select';
      select.parentNode.insertBefore(root, select);
      root.appendChild(select);

      select.classList.add('leads-native-select');
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'leads-custom-select-trigger';
      button.setAttribute('aria-haspopup', 'listbox');
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-label', select.getAttribute('aria-label') || 'Selecionar opção');
      button.innerHTML = `
        <span class="leads-custom-select-value"></span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      `;

      const menu = document.createElement('div');
      menu.className = 'leads-custom-select-menu';
      menu.setAttribute('role', 'listbox');
      menu.hidden = true;

      [...select.options].forEach(option => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'leads-custom-select-option';
        item.dataset.value = option.value;
        item.textContent = option.textContent;
        item.setAttribute('role', 'option');
        item.addEventListener('click', event => {
          event.stopPropagation();
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          this._syncCustomSelect(select);
          this._closeCustomSelects();
          button.focus();
        });
        menu.appendChild(item);
      });

      root.append(button, menu);

      button.addEventListener('click', event => {
        event.stopPropagation();
        const shouldOpen = menu.hidden;
        this._closeCustomSelects();
        menu.hidden = !shouldOpen;
        button.setAttribute('aria-expanded', String(shouldOpen));
        root.classList.toggle('is-open', shouldOpen);
      });

      select.addEventListener('change', () => this._syncCustomSelect(select));
      this._syncCustomSelect(select);
    });

    document.addEventListener('click', () => this._closeCustomSelects());
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') this._closeCustomSelects();
    });
  }

  _syncCustomSelect(select) {
    const root = select?.closest('.leads-custom-select');
    if (!root) return;
    const selected = select.options[select.selectedIndex];
    const value = selected?.value ?? '';
    const label = selected?.textContent ?? '';
    const display = root.querySelector('.leads-custom-select-value');
    if (display) display.textContent = label;
    root.querySelectorAll('.leads-custom-select-option').forEach(option => {
      const active = option.dataset.value === value;
      option.classList.toggle('is-selected', active);
      option.setAttribute('aria-selected', String(active));
    });
  }

  _syncCustomSelects() {
    document.querySelectorAll('.leads-filter-select').forEach(select => this._syncCustomSelect(select));
  }

  _closeCustomSelects() {
    document.querySelectorAll('.leads-custom-select').forEach(root => {
      root.classList.remove('is-open');
      const menu = root.querySelector('.leads-custom-select-menu');
      const button = root.querySelector('.leads-custom-select-trigger');
      if (menu) menu.hidden = true;
      button?.setAttribute('aria-expanded', 'false');
    });
  }

  _clearFilters() {
    this._filters = { query: '', stage: 'all', source: 'all', owner: 'all', sortBy: 'updatedAt', sortDir: 'desc' };
    const els = ['leads-search','filter-stage','filter-source','filter-owner'];
    els.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = el.tagName === 'SELECT' ? 'all' : '';
    });
    const sortEl = document.getElementById('filter-sort');
    if (sortEl) sortEl.value = 'updatedAt_desc';
    this._syncCustomSelects();
    this._applyFilters();
    this._render();
  }

  /* ── Bind: Table sort headers ───────────────────────────────────────── */

  _bindTableHeaders() {
    document.querySelectorAll('.leads-table th.sortable').forEach(th => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (this._filters.sortBy === key) {
          this._filters.sortDir = this._filters.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          this._filters.sortBy  = key;
          this._filters.sortDir = 'desc';
        }

        /* Sync select */
        const sortEl = document.getElementById('filter-sort');
        if (sortEl) {
          const val = `${key}_${this._filters.sortDir}`;
          if ([...sortEl.options].some(o => o.value === val)) {
            sortEl.value = val;
            this._syncCustomSelect(sortEl);
          }
        }

        /* Update header classes */
        document.querySelectorAll('.leads-table th').forEach(h => {
          h.classList.remove('sort-asc','sort-desc');
        });
        th.classList.add(this._filters.sortDir === 'asc' ? 'sort-asc' : 'sort-desc');

        this._applyFilters();
        this._render();
      });
    });
  }

  /* ── Bind: View toggle ─────────────────────────────────────────────── */

  _bindViewToggle() {
    const tableBtn = document.getElementById('view-table-btn');
    const cardsBtn = document.getElementById('view-cards-btn');

    // BUGFIX: o HTML sempre marca "Tabela" como ativo por padrão, mas
    // this._view pode já ter iniciado como 'cards' (mobile ou preferência
    // salva) — sem isto, o botão destacado não bateria com o que realmente
    // está sendo exibido.
    if (this._view === 'cards') {
      cardsBtn?.classList.add('active');
      tableBtn?.classList.remove('active');
    }

    tableBtn?.addEventListener('click', () => {
      this._view = 'table';
      try { localStorage.setItem('ibex_leads_view', 'table'); } catch {}
      tableBtn.classList.add('active');
      cardsBtn?.classList.remove('active');
      this._render();
    });

    cardsBtn?.addEventListener('click', () => {
      this._view = 'cards';
      try { localStorage.setItem('ibex_leads_view', 'cards'); } catch {}
      cardsBtn.classList.add('active');
      tableBtn?.classList.remove('active');
      this._render();
    });
  }

  /* ── Bind: Bulk Actions ────────────────────────────────────────────── */

  _bindBulkActions() {
    document.getElementById('bulk-cancel-btn')?.addEventListener('click', () => {
      this._selectedIds.clear();
      this._render();
    });

    document.getElementById('bulk-delete-btn')?.addEventListener('click', async () => {
      const selectedCount = this._selectedIds.size;
      if (!selectedCount) return;
      const confirmed = await this._confirm({
        title: 'Arquivar leads',
        message: `Arquivar ${selectedCount} lead(s)? Esta ação pode ser desfeita.`,
        confirmLabel: 'Arquivar',
        isDanger: true,
      });
      if (!confirmed) return;
      try {
        await Promise.all([...this._selectedIds].map(id => this._storage.archiveLead(id)));
        this._selectedIds.clear();
        this._refresh();
        this._state.toastSuccess('Leads arquivados', `${selectedCount} lead(s) foram arquivados.`);
      } catch (error) {
        console.error('[Leads] Falha ao arquivar leads:', error);
        this._state.toastError('Falha ao arquivar', 'Nenhum dado foi removido da lista até a confirmação do servidor.');
      }
    });

    document.getElementById('bulk-stage-btn')?.addEventListener('click', async () => {
      if (!this._selectedIds.size || !window.ibexSelect) return;
      const stage = await window.ibexSelect({
        title: 'Mudar estágio',
        message: `Aplicar o novo estágio aos ${this._selectedIds.size} lead(s) selecionado(s).`,
        inputLabel: 'Novo estágio',
        options: STAGE_META.map(item => ({ value: item.id, label: item.label })),
        confirmLabel: 'Aplicar estágio',
      });
      if (!stage) return;
      const label = STAGE_META.find(item => item.id === stage)?.label || 'novo estágio';
      await this._bulkUpdateSelected({ stage }, 'Estágio atualizado', `${this._selectedIds.size} lead(s) movido(s) para ${label}.`);
    });

    document.getElementById('bulk-assign-btn')?.addEventListener('click', async () => {
      if (!this._selectedIds.size || !window.ibexSelect) return;
      const ownerId = await window.ibexSelect({
        title: 'Atribuir responsável',
        message: `Definir o responsável para ${this._selectedIds.size} lead(s) selecionado(s).`,
        inputLabel: 'Responsável',
        options: this._users.map(user => ({ value: user.id, label: user.name || user.email || 'Membro' })),
        confirmLabel: 'Atribuir leads',
      });
      if (!ownerId) return;
      const owner = this._users.find(user => user.id === ownerId);
      await this._bulkUpdateSelected({ owner: ownerId, ownerName: owner?.name || '' }, 'Responsável atualizado', `${this._selectedIds.size} lead(s) foi(ram) atribuídos.`);
    });
  }

  async _bulkUpdateSelected(changes, title, message) {
    if (this._bulkUpdating || !this._selectedIds.size) return false;
    const selectedIds = [...this._selectedIds];
    this._bulkUpdating = true;
    document.querySelectorAll('#leads-bulk-bar button').forEach(button => { button.disabled = true; });
    try {
      await Promise.all(selectedIds.map(id => this._storage.updateLead(id, changes)));
      this._selectedIds.clear();
      this._state.toastSuccess(title, message);
      this._refresh();
      return true;
    } catch (error) {
      this._state.toastError('Não foi possível atualizar os leads', error.message || 'Tente novamente.');
      return false;
    } finally {
      this._bulkUpdating = false;
      document.querySelectorAll('#leads-bulk-bar button').forEach(button => { button.disabled = false; });
    }
  }

  async _confirm(options) {
    return window.ibexConfirm ? window.ibexConfirm(options) : window.confirm(options.message);
  }

  /* ── Bind: New Lead button ─────────────────────────────────────────── */

  _bindNewLeadBtn() {
    ['topbar-new-lead-btn','empty-new-lead-btn'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => {
        this._editingLeadId = null;
        this._openCreateModal();
      });
    });

    document.getElementById('export-btn')?.addEventListener('click', () => {
      this._exportCSV();
    });
  }

  /* ── Bind: Modal ───────────────────────────────────────────────────── */

  _bindModal() {
    /* Close modal on backdrop / button */
    document.addEventListener('click', async event => {
      const modal = document.getElementById('modal-lead-create');
      const closeButton = event.target.closest('#modal-lead-create [data-close-modal]');
      if (!modal || !closeButton) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (this._leadFormGuard && !await this._leadFormGuard.confirmDiscard()) return;
      this._closeModal();
    }, true);

    /* form submit */
    const form = document.getElementById('form-lead-create');
    if (form) this._leadFormGuard = window.IbexDirtyFormGuard?.attach(form) || null;
    form?.addEventListener('submit', e => {
      e.preventDefault();
      this._handleLeadSave(e.target);
    });
    document.getElementById('lf-cnpj')?.addEventListener('blur', () => this._lookupCompanyByCnpj());
  }

  async _lookupCompanyByCnpj() {
    const input = document.getElementById('lf-cnpj');
    const status = document.getElementById('lf-cnpj-status');
    const cnpj = (input?.value || '').replace(/\D/g, '');
    if (!cnpj) return null;
    if (cnpj.length !== 14) {
      if (status) status.textContent = 'CNPJ deve conter 14 dígitos. Você pode continuar preenchendo manualmente.';
      return null;
    }
    if (input.dataset.enriched === cnpj) return null;
    if (status) status.textContent = 'Consultando CNPJá…';
    input.disabled = true;
    const loaderToken = window.IbexLoader?.show('Buscando dados oficiais e validando a empresa…', {
      title: 'Consultando CNPJ', timeout: 12000,
    });
    try {
      const company = await this._storage.lookupCnpj(cnpj);
      const set = (id, value) => { const field = document.getElementById(id); if (field && value) field.value = value; };
      set('lf-company', company.tradeName || company.legalName);
      set('lf-legal-name', company.legalName);
      set('lf-company-address', company.address);
      set('lf-phone', company.phone);
      set('lf-company-status', company.status);
      input.dataset.enriched = cnpj;
      if (status) status.textContent = `Dados preenchidos pela CNPJá · ${company.active ? 'Empresa ativa' : (company.status || 'Situação não informada')}.`;
      return company;
    } catch (error) {
      if (status) status.textContent = 'Consulta indisponível. Continue com o preenchimento manual.';
      this._state.toastWarn('Consulta de CNPJ indisponível', error.message || 'Preencha os dados da empresa manualmente.');
      return null;
    } finally {
      input.disabled = false;
      window.IbexLoader?.hide(loaderToken);
    }
  }

  _openCreateModal() {
    const modal = document.getElementById('modal-lead-create');
    const title = document.getElementById('modal-lead-title');
    const form  = document.getElementById('form-lead-create');
    if (!modal) return;
    if (title) title.textContent = 'Novo Lead';
    if (form)  form.reset();
    document.getElementById('lf-lead-id').value = '';
    document.getElementById('lf-cnpj')?.removeAttribute('data-enriched');
    this._leadFormGuard?.markClean();
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('modal-overlay--open'));
    document.getElementById('lf-first-name')?.focus();
    document.body.classList.add('modal-open');
  }

  _openEditModal(lead) {
    const modal = document.getElementById('modal-lead-create');
    const title = document.getElementById('modal-lead-title');
    if (!modal) return;
    this._editingLeadId = lead.id;
    if (title) title.textContent = 'Editar Lead';
    document.getElementById('lf-lead-id').value        = lead.id;
    document.getElementById('lf-first-name').value     = lead.firstName;
    document.getElementById('lf-last-name').value      = lead.lastName;
    document.getElementById('lf-role').value           = lead.role;
    document.getElementById('lf-email').value          = lead.email;
    document.getElementById('lf-phone').value          = lead.phone;
    document.getElementById('lf-company').value        = lead.company;
    document.getElementById('lf-cnpj').value           = lead.cnpj || '';
    document.getElementById('lf-cnpj').dataset.enriched = (lead.cnpj || '').replace(/\D/g, '');
    document.getElementById('lf-legal-name').value     = lead.legalName || '';
    document.getElementById('lf-company-address').value = lead.companyAddress || '';
    document.getElementById('lf-company-status').value = lead.companyStatus || '';
    document.getElementById('lf-segment').value        = lead.segment;
    document.getElementById('lf-deal-value').value     = lead.dealValue || 0;
    document.getElementById('lf-stage').value          = lead.stage;
    document.getElementById('lf-source').value         = lead.source || '';
    document.getElementById('lf-closing-date').value   = lead.closingDate ? lead.closingDate.slice(0,10) : '';
    document.getElementById('lf-notes').value          = lead.notes || '';
    this._leadFormGuard?.markClean();
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('modal-overlay--open'));
    document.body.classList.add('modal-open');
  }

  _closeModal() {
    const modal = document.getElementById('modal-lead-create');
    if (!modal) return;
    modal.classList.remove('modal-overlay--open');
    setTimeout(() => { modal.hidden = true; }, 200);
    document.body.classList.remove('modal-open');
    this._editingLeadId = null;
    this._leadFormGuard?.markClean();
  }

  async _resolvePotentialDuplicate(data, leadId) {
    const assertScope = this._storage.captureActiveRecordScope();
    const duplicate = this._storage.findPotentialDuplicate(data, { excludeId: leadId });
    if (!duplicate) return 'save';

    const fieldLabels = { email: 'e-mail', phone: 'telefone', cnpj: 'CNPJ' };
    const matched = duplicate.matchedFields.map(field => fieldLabels[field]).filter(Boolean).join(', ');
    const name = duplicate.lead.fullName || duplicate.lead.company || 'Lead existente';

    if (!window.ibexChoice) {
      const confirmed = await this._confirm({
        title: 'Possível duplicidade',
        message: `${name} já possui o mesmo ${matched}. Deseja salvar mesmo assim?`,
        confirmLabel: 'Salvar mesmo assim',
      });
      return confirmed ? 'save' : 'cancel';
    }

    const choice = await window.ibexChoice({
      title: 'Possível lead duplicado',
      message: `${name} já possui o mesmo ${matched}. Como deseja continuar?`,
      choices: [
        { value: 'open', label: 'Abrir registro', variant: 'secondary' },
        { value: 'cancel', label: 'Cancelar', variant: 'secondary' },
        { value: 'save', label: 'Salvar mesmo assim', variant: 'primary' },
      ],
    });

    assertScope();
    if (choice === 'open') {
      this._closeModal();
      this._openDrawer(duplicate.lead);
      return 'open';
    }
    return choice === 'save' ? 'save' : 'cancel';
  }

  async _handleLeadSave(form) {
    if (this._isSavingLead) return;
    const assertScope = this._storage.captureActiveRecordScope();
    const saveButton = form.querySelector('[type="submit"]');
    this._isSavingLead = true;
    if (saveButton) { saveButton.disabled = true; saveButton.setAttribute('aria-busy', 'true'); }

    try {
      const cnpjInput = document.getElementById('lf-cnpj');
      const normalizedCnpj = (cnpjInput?.value || '').replace(/\D/g, '');
      if (normalizedCnpj.length === 14 && cnpjInput?.dataset.enriched !== normalizedCnpj) await this._lookupCompanyByCnpj();
      assertScope();
      const fd = new FormData(form);
      const data = {
        firstName: fd.get('firstName')?.trim() || '', lastName: fd.get('lastName')?.trim() || '', role: fd.get('role')?.trim() || '',
        email: fd.get('email')?.trim() || '', phone: fd.get('phone')?.trim() || '', company: fd.get('company')?.trim() || '',
        cnpj: String(fd.get('cnpj') || '').replace(/\D/g, ''), legalName: fd.get('legalName')?.trim() || '',
        companyAddress: fd.get('companyAddress')?.trim() || '', companyStatus: fd.get('companyStatus')?.trim() || '',
        companyActive: fd.get('companyStatus')?.trim() ? /^ativa$/i.test(fd.get('companyStatus').trim()) : null,
        segment: fd.get('segment')?.trim() || '', dealValue: parseFloat(fd.get('dealValue')) || 0, stage: fd.get('stage') || 'new',
        source: fd.get('source') || '', closingDate: fd.get('closingDate') || null, notes: fd.get('notes')?.trim() || '',
      };
      if (!data.firstName || !data.lastName || !data.email || !data.company) {
        this._state.toastError('Campos obrigatórios', 'Preencha Nome, Sobrenome, E-mail e Empresa.');
        return;
      }

      const leadId = document.getElementById('lf-lead-id')?.value;
      const resolution = await this._resolvePotentialDuplicate(data, leadId);
      assertScope();
      if (resolution !== 'save') return;

      if (leadId) {
        await this._storage.updateLead(leadId, data);
        this._state.toastSuccess('Lead atualizado!', `${data.firstName} ${data.lastName} foi atualizado.`);
      } else {
        await this._storage.createLead(data, { allowDuplicate: true });
        this._state.toastSuccess('Lead criado!', `${data.firstName} ${data.lastName} adicionado com sucesso.`);
      }
      this._closeModal();
    } catch (error) {
      this._state.toastError('Não foi possível salvar', error.message || 'Revise os dados e tente novamente.');
    } finally {
      this._isSavingLead = false;
      if (saveButton) { saveButton.disabled = false; saveButton.removeAttribute('aria-busy'); }
    }
  }

  /* ── Bind: Drawer ──────────────────────────────────────────────────── */

  _bindDrawer() {
    document.getElementById('drawer-close-btn')?.addEventListener('click', () => this._closeDrawer());
    document.getElementById('drawer-overlay')?.addEventListener('click', () => this._closeDrawer());

    /* Tabs */
    document.querySelectorAll('.drawer-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.drawer-tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected','false'); });
        document.querySelectorAll('.drawer-panel').forEach(p => p.classList.add('hidden'));
        tab.classList.add('active');
        tab.setAttribute('aria-selected', 'true');
        const panel = document.getElementById(tab.getAttribute('aria-controls'));
        if (panel) panel.classList.remove('hidden');
      });
    });

    /* Save notes */
    document.getElementById('drawer-save-notes-btn')?.addEventListener('click', async () => {
      if (!this._activeLeadId) return;
      const notes = document.getElementById('drawer-notes')?.value || '';
      try {
        await this._storage.updateLead(this._activeLeadId, { notes });
        this._state.toastSuccess('Notas salvas', 'As notas do lead foram atualizadas.');
      } catch (error) {
        this._state.toastError('Falha ao salvar notas', error.message || 'Tente novamente.');
      }
    });

    /* Edit btn in drawer */
    document.getElementById('drawer-edit-btn')?.addEventListener('click', () => {
      if (!this._activeLeadId) return;
      const lead = this._storage.getLeadById(this._activeLeadId);
      if (lead) this._openEditModal(lead);
    });

    /* Star btn in drawer */
    document.getElementById('drawer-star-btn')?.addEventListener('click', () => {
      if (!this._activeLeadId) return;
      this._storage.toggleStar(this._activeLeadId);
    });

    /* WhatsApp btn */
    document.getElementById('drawer-wa-btn')?.addEventListener('click', () => {
      if (!this._activeLeadId) return;
      const lead = this._storage.getLeadById(this._activeLeadId);
      if (lead?.phone) {
        window.open(`https://wa.me/${lead.phone.replace(/\D/g,'')}`, '_blank');
      } else {
        this._state.toastError('Sem telefone', 'Este lead não possui um número de telefone cadastrado.');
      }
    });

    document.getElementById('drawer-email-btn')?.addEventListener('click', () => {
      const lead = this._storage.getLeadById(this._activeLeadId);
      if (!lead?.email) { this._state.toastError('Sem e-mail', 'Este lead não possui um e-mail cadastrado.'); return; }
      document.getElementById('followup-subject').value = `Próximos passos — ${lead.company || lead.fullName}`;
      document.getElementById('followup-message').value = `Olá ${lead.firstName || lead.fullName},\n\nGostaria de retomar nossa conversa e alinhar os próximos passos.`;
      document.getElementById('followup-cta-label').value = '';
      document.getElementById('followup-cta-url').value = '';
      document.getElementById('followup-modal').hidden = false;
      document.body.classList.add('modal-open');
    });

    document.getElementById('drawer-deal-btn')?.addEventListener('click', () => {
      if (!this._activeLeadId) return;
      window._dealDetailCtrl?.openForLead(this._activeLeadId);
    });
    const closeFollowup = () => {
      document.getElementById('followup-modal').hidden = true;
      document.body.classList.remove('modal-open');
    };
    document.querySelectorAll('[data-close-followup]').forEach(el => el.addEventListener('click', closeFollowup));
    document.getElementById('followup-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      if (!this._activeLeadId) return;
      const button = document.getElementById('followup-send-btn');
      button.disabled = true;
      try {
        await this._storage.sendFollowUpEmail({
          leadId: this._activeLeadId,
          subject: document.getElementById('followup-subject').value.trim(),
          message: document.getElementById('followup-message').value.trim(),
          ctaLabel: document.getElementById('followup-cta-label').value.trim(),
          ctaUrl: document.getElementById('followup-cta-url').value.trim(),
          idempotencyKey: `manual-${this._activeLeadId}-${crypto.randomUUID?.() || Date.now()}`,
        });
        closeFollowup();
        this._state.toastSuccess('Follow-up enviado', 'O Resend aceitou o e-mail para entrega.');
      } catch (error) {
        this._state.toastError('Falha no envio', error.message || 'Tente novamente.');
      } finally {
        button.disabled = false;
      }
    });

    /* Activity is stored with the lead notes until a dedicated activity API
       is available. Do not present an inert control as a completed action. */
    document.getElementById('drawer-log-activity-btn')?.addEventListener('click', () => {
      document.getElementById('tab-notes')?.click();
      requestAnimationFrame(() => document.getElementById('drawer-notes')?.focus());
    });

    document.getElementById('drawer-add-task-btn')?.addEventListener('click', () => {
      if (!this._activeLeadId) return;
      window.location.href = `tasks.html?lead=${encodeURIComponent(this._activeLeadId)}`;
    });

    document.getElementById('drawer-transfer-btn')?.addEventListener('click', () => this._openTransferModal());
    document.querySelectorAll('[data-close-transfer]').forEach(el => el.addEventListener('click', () => {
      document.getElementById('transfer-modal').hidden = true;
    }));
    document.getElementById('transfer-form')?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!this._activeLeadId) return;
      try {
        const updated = await this._storage.transferLead(this._activeLeadId, {
          closerId: document.getElementById('transfer-closer').value,
          stage: document.getElementById('transfer-stage').value,
          notes: document.getElementById('transfer-notes').value,
          recordingUrl: document.getElementById('transfer-recording').value,
        });
        document.getElementById('transfer-modal').hidden = true;
        this._openDrawer(updated);
        this._render();
        this._state.toastSuccess('Lead transferido', 'O closer recebeu uma notificação e o histórico foi atualizado.');
      } catch (error) {
        this._state.toastError('Não foi possível transferir', error.message || 'Tente novamente.');
      }
    });
  }

  async _openTransferModal() {
    if (!this._activeLeadId || !window.IbexSupabase?.enabled) {
      this._state.toastError('Supabase necessário', 'Configure o Supabase para usar o passe de bastão.'); return;
    }
    try {
      const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
      const members = await window.IbexSupabase.getTeamMembers(context.membership.team_id);
      const select = document.getElementById('transfer-closer');
      select.innerHTML = '<option value="">Selecione um closer</option>' + members
        .filter(member => member.id !== context.user.id)
        .map(member => `<option value="${member.id}">${esc(member.name)} — ${esc(member.role)}</option>`).join('');
      document.getElementById('transfer-modal').hidden = false;
    } catch (error) { this._state.toastError('Equipe indisponível', error.message || 'Não foi possível carregar os closers.'); }
  }

  async _renderTransferHistory(leadId) {
    const target = document.getElementById('drawer-transfers-log');
    if (!target) return;
    if (!window.IbexSupabase?.enabled) { target.textContent = 'O histórico de passagens fica disponível após configurar o Supabase.'; return; }
    const assertScope = this._storage.captureActiveRecordScope();
    const request = this._transferHistoryRequest = (this._transferHistoryRequest || 0) + 1;
    const isCurrent = () => {
      try {
        assertScope();
        return this._activeLeadId === leadId && this._transferHistoryRequest === request;
      } catch { return false; }
    };
    target.textContent = 'Carregando histórico…';
    try {
      const entries = await window.IbexSupabase.getLeadTransfers(leadId);
      if (!isCurrent()) return;
      target.innerHTML = entries.length ? entries.map(entry => `<div class="activity-item"><div class="activity-item-title">Lead transferido para novo responsável</div><div class="activity-item-meta">${new Date(entry.created_at).toLocaleString('pt-BR')} · ${esc(entry.previous_stage)} → ${esc(entry.new_stage)}${entry.notes ? `<br>${esc(entry.notes)}` : ''}</div></div>`).join('') : 'Nenhuma passagem registrada.';
    } catch { if (isCurrent()) target.textContent = 'Não foi possível carregar o histórico.'; }
  }

  _openDrawer(lead) {
    this._activeLeadId = lead.id;

    const drawer  = document.getElementById('lead-drawer');
    const overlay = document.getElementById('drawer-overlay');

    if (!drawer) return;

    /* Populate header */
    const initials = ((lead.firstName || '')[0] || '') + ((lead.lastName || '')[0] || '');
    document.getElementById('drawer-avatar').textContent     = initials;
    document.getElementById('drawer-lead-name').textContent  = lead.fullName;
    document.getElementById('drawer-lead-role').textContent  = `${lead.role} · ${lead.company}`;

    /* Star button */
    const starBtn = document.getElementById('drawer-star-btn');
    if (starBtn) starBtn.textContent = lead.isStarred ? '★ Favoritado' : '☆ Favoritar';

    /* Stage pills */
    this._renderStagePills(lead);

    /* Detail fields */
    this._renderDrawerFields(lead);

    /* Activity */
    this._renderDrawerActivity(lead.id);

    /* Tasks */
    this._renderDrawerTasks(lead.id);
    this._renderTransferHistory(lead.id);

    /* Notes */
    const notesArea = document.getElementById('drawer-notes');
    if (notesArea) notesArea.value = lead.notes || '';

    /* Reset to first tab */
    document.querySelectorAll('.drawer-tab').forEach((t, i) => {
      t.classList.toggle('active', i === 0);
      t.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
    });
    document.querySelectorAll('.drawer-panel').forEach((p, i) => {
      p.classList.toggle('hidden', i !== 0);
    });

    /* Show */
    drawer.hidden  = false;
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';

    /* Animate in */
    requestAnimationFrame(() => {
      drawer.style.transform = 'translateX(0)';
    });
  }

  _closeDrawer() {
    const drawer  = document.getElementById('lead-drawer');
    const overlay = document.getElementById('drawer-overlay');
    if (drawer)  drawer.hidden  = true;
    if (overlay) overlay.hidden = true;
    this._activeLeadId = null;
    document.body.style.overflow = '';
  }

  _renderStagePills(lead) {
    const container = document.getElementById('drawer-stage-pills');
    if (!container) return;
    container.innerHTML = STAGE_META.map(s => `
      <button
        class="drawer-stage-pill ${lead.stage === s.id ? 'active' : ''}"
        style="background:${s.bg};color:${s.color}"
        data-stage="${s.id}"
        aria-label="Mover para ${s.label}"
        ${lead.stage === s.id ? 'aria-pressed="true"' : ''}
      >${s.label}</button>
    `).join('');

    container.querySelectorAll('.drawer-stage-pill').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await this._storage.moveLeadStage(this._activeLeadId, btn.dataset.stage);
          this._state.toastSuccess('Estágio alterado', `Lead movido para ${btn.textContent}.`);
        } catch (error) {
          this._state.toastError('Falha ao mover lead', error.message || 'Tente novamente.');
        }
      });
    });
  }

  _renderDrawerFields(lead) {
    const dealEl    = document.getElementById('drawer-fields-deal');
    const contactEl = document.getElementById('drawer-fields-contact');
    const companyEl = document.getElementById('drawer-fields-company');
    const tagsEl    = document.getElementById('drawer-tags');

    const field = (key, val) => `
      <div class="drawer-field">
        <span class="drawer-field-key">${this._esc(key)}</span>
        <span class="drawer-field-val">${val}</span>
      </div>`;

    const fn = window.formatCurrency || (v => `R$ ${v}`);
    const fd = window.formatDate     || (v => v);

    const stage = STAGE_META.find(s => s.id === lead.stage);
    const heat  = window.getHeatInfo ? getHeatInfo(lead.heatScore || 0) : { label: '—', color: '#71717a' };

    if (dealEl) dealEl.innerHTML = [
      field('Valor',        `<strong>${fn(lead.dealValue)}</strong>`),
      field('Estágio',      stage ? `<span style="color:${stage.color};font-weight:700">${stage.label}</span>` : '—'),
      field('Probabilidade',`${lead.probability || 0}%`),
      field('Produto',      this._esc(lead.productName) || '—'),
      field('Fechamento',   fd(lead.closingDate) || '—'),
      field('Origem',       this._esc(lead.source) || '—'),
      field('Heat Score',   `<span style="color:${heat.color};font-weight:700">${lead.heatScore || 0} · ${heat.label}</span>`),
    ].join('');

    if (contactEl) contactEl.innerHTML = [
      field('Nome completo', this._esc(lead.fullName)),
      field('Cargo',         this._esc(lead.role) || '—'),
      field('E-mail',        `<a href="mailto:${this._esc(lead.email)}">${this._esc(lead.email)}</a>`),
      field('Telefone',      lead.phone ? `<a href="tel:${this._esc(lead.phone)}">${this._esc(lead.phone)}</a>` : '—'),
      field('LinkedIn',      lead.linkedin ? `<a href="${this._esc(lead.linkedin)}" target="_blank" rel="noopener">Ver perfil ↗</a>` : '—'),
    ].join('');

    if (companyEl) companyEl.innerHTML = [
      field('Nome Fantasia', this._esc(lead.company)),
      field('Razão Social', this._esc(lead.legalName) || '—'),
      field('CNPJ', this._esc(lead.cnpj) || '—'),
      field('Situação', lead.companyStatus ? `<span style="color:${lead.companyActive ? 'var(--color-text-success)' : 'var(--color-text-danger)'};font-weight:700">${this._esc(lead.companyStatus)}</span>` : '—'),
      field('Endereço', this._esc(lead.companyAddress) || '—'),
      field('Segmento',  this._esc(lead.segment)     || '—'),
      field('Porte',     this._esc(lead.companySize) || '—'),
      field('Cidade',    this._esc(lead.city)        || '—'),
      field('País',      this._esc(lead.country)     || '—'),
      field('Dono',      this._esc(lead.ownerName)   || '—'),
      field('Criado em', fd(lead.createdAt)),
    ].join('');

    /* Tags */
    if (tagsEl) {
      const tagsLib = this._storage.getTags ? this._storage.getTags() : [];
      tagsEl.innerHTML = (lead.tags || []).map(tid => {
        const t = tagsLib.find(x => x.id === tid);
        return t
          ? `<span class="lead-tag" style="background:${t.color}22;color:${t.color};padding:3px 10px;font-size:11px">${this._esc(t.label)}</span>`
          : '';
      }).join('') || '<span style="color:var(--text-muted);font-size:var(--text-xs)">Sem tags</span>';
    }
  }

  _renderDrawerActivity(leadId) {
    const container = document.getElementById('drawer-activity-log');
    if (!container) return;

    const acts = (this._storage.getActivities ? this._storage.getActivities({ leadId }) : [])
      .filter(a => a.leadId === leadId)
      .slice(0, 10);

    if (!acts.length) {
      container.innerHTML = `<p style="color:var(--text-muted);font-size:var(--text-sm)">Nenhuma atividade registrada.</p>`;
      return;
    }

    container.innerHTML = acts.map(a => `
      <div class="activity-log-item">
        <div class="activity-log-icon">${ACT_ICONS[a.type] || '📌'}</div>
        <div class="activity-log-body">
          <div class="activity-log-label">${this._esc(a.label)}</div>
          <div class="activity-log-meta">${this._esc(a.ownerName)} · ${window.formatRelativeTime ? formatRelativeTime(a.createdAt) : ''}</div>
        </div>
      </div>
    `).join('');
  }

  _renderDrawerTasks(leadId) {
    const container = document.getElementById('drawer-tasks-list');
    if (!container) return;

    const tasks = this._storage.getTasks({ leadId })
      .filter(t => t.status !== 'done')
      .slice(0, 8);

    if (!tasks.length) {
      container.innerHTML = `<p style="color:var(--text-muted);font-size:var(--text-sm)">Nenhuma tarefa pendente 🎉</p>`;
      return;
    }

    const fd = window.formatDate || (v => v);
    container.innerHTML = tasks.map(t => {
      const isOverdue = t.status === 'overdue';
      return `
        <div class="drawer-task-item">
          <input type="checkbox" class="drawer-task-check" data-task-id="${t.id}" aria-label="Concluir: ${this._esc(t.title)}" />
          <span class="drawer-task-title">${this._esc(t.title)}</span>
          <span class="drawer-task-due ${isOverdue ? 'overdue' : ''}">${fd(t.dueDate)}</span>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.drawer-task-check').forEach(cb => {
      cb.addEventListener('change', async () => {
        if (!cb.checked) return;
        cb.disabled = true;
        try {
          await this._storage.updateTask(cb.dataset.taskId, {
            status: 'done',
            completedAt: new Date().toISOString(),
          });
          this._state.toastSuccess('Tarefa concluída', 'Marcada como concluída.');
          this._renderDrawerTasks(leadId);
        } catch (error) {
          cb.checked = false;
          cb.disabled = false;
          this._state.toastError('Não foi possível concluir a tarefa', error.message || 'Tente novamente.');
        }
      });
    });
  }

  /* ── Owner filter populate ──────────────────────────────────────────── */

  _populateOwnerFilter() {
    const sel = document.getElementById('filter-owner');
    if (!sel) return;
    this._users.forEach(u => {
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = u.name;
      sel.appendChild(opt);
    });
  }

  /* ── Keyboard shortcuts ─────────────────────────────────────────────── */

  _bindKeyboard() {
    document.addEventListener('keydown', e => {
      const tag = document.activeElement?.tagName;
      if (['INPUT','TEXTAREA','SELECT'].includes(tag)) return;

      /* Escape → close drawer / modal */
      if (e.key === 'Escape') {
        if (this._activeLeadId) { this._closeDrawer(); return; }
      }

      /* N → new lead */
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        this._openCreateModal();
      }
    });
  }

  /* ── Export CSV ─────────────────────────────────────────────────────── */

  _exportCSV() {
    const leads = this._filteredLeads;
    const headers = ['Nome','Empresa','Estágio','Valor','Origem','Dono','Atualizado'];
    const rows = leads.map(l => [
      l.fullName, l.company,
      STAGE_META.find(s => s.id === l.stage)?.label || l.stage,
      l.dealValue, l.source, l.ownerName,
      l.updatedAt ? new Date(l.updatedAt).toLocaleDateString('pt-BR') : '',
    ]);

    const csv = [headers, ...rows].map(r => r.map(c => `"${String(c || '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `ibex-leads-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this._state.toastSuccess('Exportado!', `${leads.length} leads exportados em CSV.`);
  }

  /* ── Helpers ────────────────────────────────────────────────────────── */

  _esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
   BOOTSTRAP — uses the Ibex singleton created by state.js
   ───────────────────────────────────────────────────────────────────────── */

function initLeadsPage(readyApp) {
  if (window._leadsCtrl) return;
  /* O controlador só pode consultar o cache após o bootstrap assíncrono. */
  const app = readyApp || window.Ibex;
  if (!app?.storage || !app?.state) return;
  const storage = app.storage;
  const state   = app.state;

  if (window.IbexDealDetailController && !window._dealDetailCtrl) {
    window._dealDetailCtrl = new window.IbexDealDetailController(storage, state);
  }
  window._leadsCtrl = new LeadsPageController(storage, state);

  /* A tela de consulta pode encaminhar os dados encontrados para um novo
     Lead sem gravar nada antes da confirmação do usuário. */
  const query = new URLSearchParams(window.location.search);
  if (query.get('new') === '1') {
    window._leadsCtrl._openCreateModal();
    try {
      const company = JSON.parse(sessionStorage.getItem('ibex_cnpj_prefill') || 'null');
      if (company) {
        const put = (id, value) => { const field = document.getElementById(id); if (field && value) field.value = value; };
        put('lf-cnpj', company.cnpj);
        put('lf-company', company.tradeName || company.legalName);
        put('lf-legal-name', company.legalName);
        put('lf-company-address', company.address);
        put('lf-phone', company.phone);
        put('lf-company-status', company.status);
        const cnpjField = document.getElementById('lf-cnpj');
        if (cnpjField) cnpjField.dataset.enriched = String(company.cnpj || '').replace(/\D/g, '');
        sessionStorage.removeItem('ibex_cnpj_prefill');
      }
    } catch { sessionStorage.removeItem('ibex_cnpj_prefill'); }
    history.replaceState({}, '', 'leads.html');
  }

  /* Pipeline e outras telas podem encaminhar diretamente para um registro
     existente ao detectar uma duplicidade. Consome a hash uma única vez para
     que atualizar a página não reabra o drawer sem intenção. */
  const hashMatch = /^#lead-(.+)$/.exec(window.location.hash || '');
  if (hashMatch) {
    const leadId = decodeURIComponent(hashMatch[1]);
    const lead = storage.getLeadById(leadId);
    if (lead) window._leadsCtrl._openDrawer(lead);
    else state.toastWarn('Lead não encontrado', 'O registro não está disponível na equipe atual.');
    history.replaceState({}, '', 'leads.html');
  }

  /* Also wire up sidebar collapse / mobile menu via existing ui.js patterns */
  const collapseBtn = document.getElementById('sidebar-collapse-btn');
  const menuBtn     = document.getElementById('topbar-menu-btn');
  const overlay     = document.getElementById('sidebar-overlay');
  const sidebar     = document.getElementById('sidebar');
  const appShell    = document.getElementById('app-shell');

  collapseBtn?.addEventListener('click', () => {
    sidebar?.classList.toggle('sidebar--collapsed');
    appShell?.classList.toggle('sidebar-collapsed');
  });

  const toggleMobile = () => {
    sidebar?.classList.toggle('sidebar--mobile-open');
    overlay?.classList.toggle('active');
  };
  menuBtn?.addEventListener('click', toggleMobile);
  overlay?.addEventListener('click', toggleMobile);

  /* Notifications panel */
  const notifBtn   = document.getElementById('notifications-btn');
  const notifPanel = document.getElementById('notif-panel');
  notifBtn?.addEventListener('click', e => { e.stopPropagation(); notifPanel.hidden = !notifPanel.hidden; });
  document.addEventListener('click', e => {
    if (notifPanel && !notifPanel.contains(e.target) && e.target !== notifBtn) notifPanel.hidden = true;
  });

  /* Render user info */
  try {
    const user = storage.getCurrentUser?.();
    if (user) {
      document.getElementById('sidebar-user-name').textContent  = user.name;
      document.getElementById('sidebar-user-role').textContent  = user.role;
      const initials = (user.initials || window.getInitials?.(user.name) || 'U');
      document.getElementById('sidebar-avatar').textContent  = initials;
      document.getElementById('topbar-avatar').textContent   = initials;
    }
  } catch(_) {}

  /* Keyboard: Ctrl+K → search (stub on this page) */
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      document.getElementById('leads-search')?.focus();
    }
    /* Number shortcuts back to other pages */
    if (!e.ctrlKey && !e.metaKey) {
      const tag = document.activeElement?.tagName;
      if (['INPUT','TEXTAREA','SELECT'].includes(tag)) return;
      if (e.key === '1') window.location.href = 'index.html';
      if (e.key === '2') window.location.href = 'pipeline.html';
      if (e.key === '4') window.location.href = 'analytics.html';
      if (e.key === '6') window.location.href = 'settings.html';
    }
  });
}

/* Expose PIPELINE_STAGES constant for utils.js getStageInfo */
window.PIPELINE_STAGES = [
  { id: 'new',         label: 'Novo Lead',        color: '#6366f1' },
  { id: 'qualified',   label: 'Qualificado',       color: '#0ea5e9' },
  { id: 'proposal',    label: 'Proposta Enviada',  color: '#f59e0b' },
  { id: 'negotiation', label: 'Negociação',        color: '#8b5cf6' },
  { id: 'won',         label: 'Fechado (Ganho)',   color: '#10b981' },
  { id: 'lost',        label: 'Fechado (Perdido)', color: '#f43f5e' },
];

if (window.Ibex?.register) {
  window.Ibex.register(initLeadsPage);
} else {
  document.addEventListener('ibex:ready', event => initLeadsPage(event.detail?.app), { once: true });
}
