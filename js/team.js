/**
 * IBEX CRM — Módulo de Equipe
 * Departamentos, colaboradores, drawer de perfil (Perfil/Permissões/Indicadores),
 * modal de novo colaborador. Em produção usa o roster/RBAC do Supabase;
 * localStorage permanece apenas como fallback de demonstração sem backend.
 *
 * @version 1.0.0
 */

'use strict';

(function () {

  const STORAGE_KEY = 'ibex_team_v1';
  const ACCESS_ROLE_LABELS = Object.freeze({ admin: 'Administrador', manager: 'Gerente', member: 'Membro' });
  const STATUS_LABELS = Object.freeze({ active: 'Ativo', suspended: 'Suspenso', invited: 'Convite pendente', inactive: 'Inativo' });

  function esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function uid(prefix = 'mem') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function fmtCompact(v) {
    if (v == null || isNaN(v) || v === 0) return 'R$ 0';
    if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace('.', ',')}M`;
    if (v >= 1_000)     return `R$ ${Math.round(v / 1_000)}K`;
    return `R$ ${Math.round(v)}`;
  }

  // getInitials/getAvatarColor: fonte única em js/components.js (evita duas
  // implementações do mesmo hash de cor divergindo entre telas). Fallback
  // local mantido apenas por segurança, caso o script não tenha carregado.
  function getInitials(name) {
    if (window.getInitials) return window.getInitials(name);
    return String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }

  function getAvatarColor(name) {
    if (window.getAvatarColor) return window.getAvatarColor(name);
    const colors = ['#6366f1','#10b981','#f59e0b','#0ea5e9','#8b5cf6','#f43f5e','#34d399','#fb923c'];
    let hash = 0;
    for (let i = 0; i < String(name).length; i++) hash = String(name).charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  }

  function getAvatarTone(name) {
    let hash = 0;
    const value = String(name || '');
    for (let i = 0; i < value.length; i++) hash = value.charCodeAt(i) + ((hash << 5) - hash);
    return `avatar-tone-${Math.abs(hash) % 8}`;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('pt-BR');
  }

  /* ═══════════════════════════════════════════════════════════════════════
     DADOS MOCKADOS
     ═══════════════════════════════════════════════════════════════════════ */

  const DEPARTMENTS = [
    { id: 'sales',      label: 'Comercial',      color: '#6366f1' },
    { id: 'marketing',  label: 'Marketing',      color: '#8b5cf6' },
    { id: 'finance',    label: 'Financeiro',     color: '#10b981' },
    { id: 'hr',         label: 'RH',             color: '#f59e0b' },
    { id: 'support',    label: 'Suporte',        color: '#0ea5e9' },
    { id: 'ops',        label: 'Operações',      color: '#71717a' },
    { id: 'tech',       label: 'Tecnologia',     color: '#a78bfa' },
    { id: 'admin',      label: 'Administrativo', color: '#fb7185' },
    { id: 'directors',  label: 'Diretoria',      color: '#fbbf24' },
  ];

  // Fonte única de verdade: js/permissions-data.js (compartilhado com roles.js).
  // Removida a lista duplicada que existia aqui antes — evita divergência
  // entre o drawer de permissões do colaborador e a matriz de papéis.
  function getPermissionCategories() {
    return window.IbexPermissions?.getCategories() || [];
  }

  function buildSeedMembers() {
    return [
      {
        id: 'u1', name: 'Alex Exemplo', photo: null, role: 'Executivo de Contas Sr.',
        department: 'sales', email: 'demo@example.invalid', phone: '+55 47 99123-4567',
        status: 'active', admissionDate: '2023-01-15', quota: 500000,
        grantedPermissions: ['Visualizar Leads','Editar Leads','Excluir Leads','Criar Pipeline','Editar Pipeline'],
        kpis: { dealsWon: 12, activeDeals: 8, winRate: 34 },
      },
      {
        id: 'u2', name: 'Juliana Andrade', photo: null, role: 'Closer',
        department: 'sales', email: 'juliana@example.invalid', phone: '+55 47 99876-5432',
        status: 'active', admissionDate: '2023-03-20', quota: 450000,
        grantedPermissions: ['Visualizar Leads','Editar Leads'],
        kpis: { dealsWon: 9, activeDeals: 6, winRate: 28 },
      },
      {
        id: uid(), name: 'Rafael Torres', photo: null, role: 'SDR',
        department: 'sales', email: 'rafael@example.invalid', phone: '+55 47 99222-1100',
        status: 'active', admissionDate: '2024-02-10', quota: 200000,
        grantedPermissions: ['Visualizar Leads'],
        kpis: { dealsWon: 3, activeDeals: 14, winRate: 12 },
      },
      {
        id: uid(), name: 'Camila Duarte', photo: null, role: 'Coordenadora de CS',
        department: 'sales', email: 'camila@example.invalid', phone: '+55 47 99333-2211',
        status: 'active', admissionDate: '2022-11-05', quota: 0,
        grantedPermissions: ['Visualizar Leads','Editar Leads'],
        kpis: { dealsWon: 0, activeDeals: 22, winRate: 0 },
      },
      {
        id: uid(), name: 'Bruno Ferreira', photo: null, role: 'Analista de Marketing',
        department: 'marketing', email: 'bruno@example.invalid', phone: '+55 47 99444-3322',
        status: 'active', admissionDate: '2023-07-18', quota: 0,
        grantedPermissions: [],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Larissa Prado', photo: null, role: 'Head de Marketing',
        department: 'marketing', email: 'larissa@example.invalid', phone: '+55 47 99555-4433',
        status: 'active', admissionDate: '2021-09-01', quota: 0,
        grantedPermissions: ['Criar Automações'],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Marcos Vinícius', photo: null, role: 'Controller',
        department: 'finance', email: 'marcos@example.invalid', phone: '+55 47 99666-5544',
        status: 'active', admissionDate: '2020-05-12', quota: 0,
        grantedPermissions: ['Ver Financeiro','Exportar Dados'],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Patrícia Lima', photo: null, role: 'Analista de RH',
        department: 'hr', email: 'patricia@example.invalid', phone: '+55 47 99777-6655',
        status: 'inactive', admissionDate: '2022-04-25', quota: 0,
        grantedPermissions: [],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Diego Martins', photo: null, role: 'Analista de Suporte N2',
        department: 'support', email: 'diego@example.invalid', phone: '+55 47 99888-7766',
        status: 'active', admissionDate: '2023-10-09', quota: 0,
        grantedPermissions: ['Visualizar Leads'],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Fernanda Costa', photo: null, role: 'Desenvolvedora Full Stack',
        department: 'tech', email: 'fernanda@example.invalid', phone: '+55 47 99999-8877',
        status: 'active', admissionDate: '2023-05-30', quota: 0,
        grantedPermissions: ['Editar Configurações'],
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
      {
        id: uid(), name: 'Ricardo Alves', photo: null, role: 'CEO',
        department: 'directors', email: 'ricardo@example.invalid', phone: '+55 47 90000-1122',
        status: 'active', admissionDate: '2019-01-10', quota: 0,
        grantedPermissions: (window.IbexPermissions?.getAllPermissions() || []), // acesso total
        kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
      },
    ];
  }

  function loadMembers() {
    if (window.IbexSupabase?.enabled) return [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* fallback abaixo */ }
    const seed = buildSeedMembers();
    saveMembers(seed);
    return seed;
  }

  function saveMembers(members) {
    if (window.IbexSupabase?.enabled) return false;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(members)); return true; }
    catch (err) { console.error('[Team] Falha ao persistir equipe:', err); return false; }
  }

  /* ═══════════════════════════════════════════════════════════════════════
     CONTROLLER
     ═══════════════════════════════════════════════════════════════════════ */

  class TeamController {

    constructor(app) {
      this._app = app;
      this._members = loadMembers();
      this._activeDept = 'all';
      this._searchQuery = '';
      this._view = localStorage.getItem('ibex_team_view') || 'grid';
      this._activeMemberId = null;
      this._activeDrawerTab = 'profile';
      this._teamId = null;
      this._currentUserId = null;
      this._actorRole = null;
      this._canManageMembers = false;
      this._memberInvitePending = false;

      if (window.IbexSupabase?.enabled) {
        const addButton = document.getElementById('team-add-member-btn');
        if (addButton) {
          addButton.disabled = true;
          addButton.title = 'Preparando o contexto da equipe…';
        }
      }

      this._renderHeaderStats();
      this._renderDeptGrid();
      this._renderMembers();
      this._bindSearch();
      this._bindViewToggle();
      this._bindDrawer();
      this._bindNewMemberModal();
      this._hydrateSupabaseMembers();
    }

    async _hydrateSupabaseMembers() {
      if (!window.IbexSupabase?.enabled) return;
      try {
        const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
        if (!context?.membership?.team_id) {
          this._renderWorkspaceRecovery('Não foi possível preparar uma equipe ativa.');
          return;
        }
        this._teamId = context.membership.team_id;
        this._currentUserId = context.user.id;
        this._actorRole = context.membership.role;
        this._canManageMembers = this._actorRole === 'admin';
        if (this._actorRole === 'manager') {
          try { await window.IbexSupabase.requirePermission('team.members.manage', this._teamId); this._canManageMembers = true; }
          catch (_) { this._canManageMembers = false; }
        }
        const members = await window.IbexSupabase.getTeamMembers(this._teamId, { includeInactive: true });
        let invitations = [];
        if (['admin', 'manager'].includes(this._actorRole)) {
          try { invitations = await window.IbexSupabase.getTeamInvitations(this._teamId); }
          catch (error) { console.warn('[Team] Convites pendentes indisponíveis:', error.message); }
        }
        const leads = this._app.storage.getLeads({ includeArchived: false }) || [];
        const kpisFor = (userId) => {
          const owned = leads.filter(lead => lead.owner === userId || lead.owner_id === userId);
          const won = owned.filter(lead => lead.stage === 'won').length;
          const lost = owned.filter(lead => lead.stage === 'lost').length;
          return {
            dealsWon: won,
            activeDeals: owned.filter(lead => !['won', 'lost'].includes(lead.stage)).length,
            winRate: won + lost ? Math.round((won / (won + lost)) * 100) : 0,
          };
        };
        this._members = members.map(member => ({
          ...member,
          photo: member.avatarUrl || null,
          grantedPermissions: [],
          kpis: kpisFor(member.id),
        })).concat(invitations.map(invitation => ({
          id: `invite:${invitation.invitation_id}`,
          invitationId: invitation.invitation_id,
          name: invitation.full_name || invitation.email.split('@')[0],
          email: invitation.email,
          photo: null,
          role: invitation.job_title || ACCESS_ROLE_LABELS[invitation.role] || 'Membro',
          accessRole: invitation.role,
          status: 'invited',
          department: invitation.department || 'sales',
          phone: invitation.phone || '',
          quota: Number(invitation.monthly_quota || 0),
          admissionDate: invitation.admission_date || '',
          expiresAt: invitation.expires_at,
          grantedPermissions: [],
          kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
        })));
        this._app.storage._cache.users = members.filter(member => member.status === 'active').map(member => ({
          id: member.id, name: member.name, role: member.role, quota: member.quota,
          initials: getInitials(member.name), color: getAvatarColor(member.name),
        }));
        this._renderHeaderStats();
        this._renderDeptGrid();
        this._renderMembers();
        const addButton = document.getElementById('team-add-member-btn');
        if (addButton) {
          addButton.disabled = !this._canManageMembers;
          addButton.title = this._canManageMembers ? '' : 'Seu papel não pode convidar colaboradores.';
        }
        const params = new URLSearchParams(location.search);
        if (params.get('action') === 'invite' && !this._inviteActionHandled) {
          this._inviteActionHandled = true;
          params.delete('action');
          const query = params.toString();
          history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
          if (this._canManageMembers) addButton?.click();
          else this._toast('Error', 'Acesso restrito', 'Seu papel não pode convidar colaboradores.');
        }
      } catch (error) {
        this._renderWorkspaceRecovery('Não foi possível preparar uma equipe ativa.');
        this._toast('Error', 'Equipe indisponível', error.message || 'Não foi possível carregar os membros da equipe.');
      }
    }

    _renderWorkspaceRecovery(message) {
      this._members = [];
      this._teamId = null;
      this._currentUserId = null;
      this._actorRole = null;
      this._canManageMembers = false;
      this._renderHeaderStats();
      this._renderDeptGrid();

      const container = document.getElementById('team-members-container');
      if (container) {
        container.innerHTML = `
          <div class="team-empty" role="status">
            <div class="team-empty-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 9v4m0 4h.01M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>
            </div>
            <div class="team-empty-title">${esc(message)}</div>
            <div class="team-empty-sub">Resolva a sessão e tente novamente antes de gerenciar colaboradores.</div>
            <button class="btn btn-secondary btn-sm" type="button" id="team-workspace-retry">Tentar novamente</button>
          </div>
        `;
        container.querySelector('#team-workspace-retry')?.addEventListener('click', () => this._hydrateSupabaseMembers());
      }

      const addButton = document.getElementById('team-add-member-btn');
      if (addButton) {
        addButton.disabled = true;
        addButton.title = message;
      }
    }

    _toast(type, title, msg) {
      const fn = this._app?.state?.[`toast${type}`];
      if (typeof fn === 'function') fn.call(this._app.state, title, msg);
    }

    _persist() { saveMembers(this._members); }

    /* ── Header Stats ─────────────────────────────────────────────────── */

    _renderHeaderStats() {
      const el = document.getElementById('team-header-stats');
      if (!el) return;

      const total = this._members.length;
      const active = this._members.filter(m => m.status === 'active').length;
      const deptsInUse = new Set(this._members.map(m => m.department)).size;

      el.innerHTML = `
        <div class="team-stat">
          <div class="team-stat-value">${total}</div>
          <div class="team-stat-label">Colaboradores</div>
        </div>
        <div class="team-stat">
          <div class="team-stat-value" style="color:var(--emerald-400)">${active}</div>
          <div class="team-stat-label">Ativos</div>
        </div>
        <div class="team-stat">
          <div class="team-stat-value">${deptsInUse}</div>
          <div class="team-stat-label">Departamentos</div>
        </div>
      `;
    }

    /* ── Grid de Departamentos ────────────────────────────────────────── */

    _renderDeptGrid() {
      const grid = document.getElementById('team-dept-grid');
      if (!grid) return;

      const countByDept = {};
      this._members.forEach(m => { countByDept[m.department] = (countByDept[m.department] || 0) + 1; });

      const allCard = `
        <div class="team-dept-card ${this._activeDept === 'all' ? 'active' : ''}" data-dept="all"
             role="tab" tabindex="0" aria-selected="${this._activeDept === 'all'}" style="--dept-color:#6366f1">
          <span class="team-dept-dot"></span>
          <span class="team-dept-label">Todos</span>
          <span class="team-dept-count">${this._members.length} colaborador${this._members.length === 1 ? '' : 'es'}</span>
        </div>
      `;

      const deptCards = DEPARTMENTS.map(d => {
        const count = countByDept[d.id] || 0;
        return `
          <div class="team-dept-card ${this._activeDept === d.id ? 'active' : ''}" data-dept="${d.id}"
               role="tab" tabindex="0" aria-selected="${this._activeDept === d.id}" style="--dept-color:${d.color}">
            <span class="team-dept-dot"></span>
            <span class="team-dept-label">${esc(d.label)}</span>
            <span class="team-dept-count">${count} colaborador${count === 1 ? '' : 'es'}</span>
          </div>
        `;
      }).join('');

      grid.innerHTML = allCard + deptCards;

      grid.querySelectorAll('.team-dept-card').forEach(card => {
        const select = () => {
          this._activeDept = card.dataset.dept;
          this._renderDeptGrid();
          this._renderMembers();
        };
        card.addEventListener('click', select);
        card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(); } });
      });
    }

    /* ── Filtro combinado (departamento + busca) ─────────────────────── */

    _getFilteredMembers() {
      let list = this._members;
      if (this._activeDept !== 'all') list = list.filter(m => m.department === this._activeDept);
      if (this._searchQuery.trim()) {
        const q = this._searchQuery.trim().toLowerCase();
        /* BUGFIX (auditoria): mesmo padrão de crash por campo ausente. */
        list = list.filter(m =>
          (m.name  || '').toLowerCase().includes(q) ||
          (m.role  || '').toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q)
        );
      }
      return list;
    }

    /* ── Render de Colaboradores (grid ou lista) ─────────────────────── */

    _renderMembers() {
      const container = document.getElementById('team-members-container');
      if (!container) return;

      const list = this._getFilteredMembers();

      if (list.length === 0) {
        container.innerHTML = `
          <div class="team-empty">
            <div class="team-empty-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
            </div>
            <div class="team-empty-title">Nenhum colaborador encontrado</div>
            <div class="team-empty-sub">Tente outro departamento ou termo de busca.</div>
          </div>
        `;
        return;
      }

      container.innerHTML = this._view === 'grid'
        ? `<div class="team-members-grid">${list.map((m, i) => this._renderMemberCard(m, i)).join('')}</div>`
        : `<div class="team-members-list">${list.map((m, i) => this._renderMemberRow(m, i)).join('')}</div>`;

      container.querySelectorAll('[data-member-id]').forEach(el => {
        el.addEventListener('click', () => this._openDrawer(el.dataset.memberId));
      });
    }

    _renderMemberCard(m, i) {
      const dept = DEPARTMENTS.find(d => d.id === m.department);
      const color = getAvatarColor(m.name);
      const initials = getInitials(m.name);
      const statusLabel = STATUS_LABELS[m.status] || m.status;

      return `
        <div class="team-member-card stagger-item" data-member-id="${m.id}" style="animation-delay:${i * 30}ms"
             role="button" tabindex="0" aria-label="${esc(m.name)}">
          <div class="team-member-header">
            <div class="avatar avatar-lg" style="background:${color}22;color:${color}">${esc(initials)}</div>
            <div class="team-member-info">
              <div class="team-member-name">${esc(m.name)}</div>
              <div class="team-member-role">${esc(m.role)}</div>
            </div>
            <span class="team-member-status-dot status-${esc(m.status)}" title="${esc(statusLabel)}"></span>
          </div>
          ${dept ? `<span class="team-member-dept-badge" style="background:${dept.color}18;color:${dept.color}">${esc(dept.label)}</span>` : ''}
          <div class="team-member-kpis">
            <div class="team-member-kpi">
              <div class="team-member-kpi-value">${m.kpis.dealsWon}</div>
              <div class="team-member-kpi-label">Fechados</div>
            </div>
            <div class="team-member-kpi">
              <div class="team-member-kpi-value">${m.kpis.activeDeals}</div>
              <div class="team-member-kpi-label">Ativos</div>
            </div>
            <div class="team-member-kpi">
              <div class="team-member-kpi-value">${m.kpis.winRate}%</div>
              <div class="team-member-kpi-label">Conversão</div>
            </div>
          </div>
        </div>
      `;
    }

    _renderMemberRow(m, i) {
      const dept = DEPARTMENTS.find(d => d.id === m.department);
      const color = getAvatarColor(m.name);
      const initials = getInitials(m.name);
      const statusLabel = STATUS_LABELS[m.status] || m.status;

      return `
        <div class="team-member-row stagger-item" data-member-id="${m.id}" style="animation-delay:${i * 20}ms"
             role="button" tabindex="0" aria-label="${esc(m.name)}">
          <span class="team-member-status-dot status-${esc(m.status)}" title="${esc(statusLabel)}"></span>
          <div class="avatar avatar-md" style="background:${color}22;color:${color}">${esc(initials)}</div>
          <div class="team-member-row-info">
            <div class="team-member-row-name">${esc(m.name)}</div>
            <div class="team-member-row-role">${esc(m.role)}</div>
          </div>
          ${dept ? `<span class="team-member-row-dept" style="background:${dept.color}18;color:${dept.color}">${esc(dept.label)}</span>` : ''}
          <span class="team-member-row-quota">${m.quota ? fmtCompact(m.quota) : '—'}</span>
        </div>
      `;
    }

    /* ── Busca ────────────────────────────────────────────────────────── */

    _bindSearch() {
      const input = document.getElementById('team-search-input');
      if (!input) return;
      let timer;
      input.addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          this._searchQuery = e.target.value;
          this._renderMembers();
        }, 200);
      });
    }

    /* ── Toggle Grid/Lista ────────────────────────────────────────────── */

    _bindViewToggle() {
      const toggle = document.getElementById('team-view-toggle');
      if (!toggle) return;
      toggle.querySelectorAll('.view-toggle-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this._view = btn.dataset.view;
          localStorage.setItem('ibex_team_view', this._view);
          toggle.querySelectorAll('.view-toggle-btn').forEach(b => b.classList.toggle('active', b === btn));
          this._renderMembers();
        });
      });
    }

    /* ── Drawer de Perfil ─────────────────────────────────────────────── */

    _openDrawer(memberId) {
      const member = this._members.find(m => m.id === memberId);
      if (!member) return;

      this._activeMemberId = memberId;
      this._activeDrawerTab = 'profile';

      const overlay = document.getElementById('team-drawer-overlay');
      const drawer  = document.getElementById('team-drawer');
      const avatarEl = document.getElementById('team-drawer-avatar');
      const nameEl   = document.getElementById('team-drawer-name');
      const roleEl   = document.getElementById('team-drawer-role');

      if (!drawer || !overlay) return;

      if (avatarEl) {
        avatarEl.textContent = getInitials(member.name);
        Array.from(avatarEl.classList).filter(name => name.startsWith('avatar-tone-')).forEach(name => avatarEl.classList.remove(name));
        avatarEl.classList.add(getAvatarTone(member.name));
      }
      if (nameEl) nameEl.textContent = member.name;
      if (roleEl) roleEl.textContent = `${member.role} · ${ACCESS_ROLE_LABELS[member.accessRole] || 'Acesso local'}`;

      drawer.querySelectorAll('.drawer-tab').forEach(t => {
        const active = t.dataset.tab === 'profile';
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
        t.tabIndex = active ? 0 : -1;
      });
      this._renderDrawerTab(member);

      drawer.hidden  = false;
      overlay.hidden = false;
      document.body.classList.add('modal-open');

      requestAnimationFrame(() => { drawer.style.transform = 'translateX(0)'; });
    }

    _closeDrawer() {
      const overlay = document.getElementById('team-drawer-overlay');
      const drawer  = document.getElementById('team-drawer');
      if (drawer)  drawer.hidden  = true;
      if (overlay) overlay.hidden = true;
      this._activeMemberId = null;
      if (!document.querySelector('.modal-overlay:not([hidden]), .lead-drawer:not([hidden])')) document.body.classList.remove('modal-open');
    }

    _bindDrawer() {
      const overlay = document.getElementById('team-drawer-overlay');
      const drawer  = document.getElementById('team-drawer');
      if (!overlay || !drawer) return;

      overlay.addEventListener('click', () => this._closeDrawer());
      drawer.querySelectorAll('[data-close-drawer]').forEach(el => el.addEventListener('click', () => this._closeDrawer()));

      drawer.querySelectorAll('.drawer-tab').forEach(tab => {
        tab.addEventListener('click', () => {
          this._activeDrawerTab = tab.dataset.tab;
          drawer.querySelectorAll('.drawer-tab').forEach(t => {
            const active = t === tab;
            t.classList.toggle('active', active);
            t.setAttribute('aria-selected', String(active));
            t.tabIndex = active ? 0 : -1;
          });
          document.getElementById('team-drawer-body')?.setAttribute('aria-labelledby', tab.id);
          const member = this._members.find(m => m.id === this._activeMemberId);
          if (member) this._renderDrawerTab(member);
        });
        tab.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const tabs = Array.from(drawer.querySelectorAll('.drawer-tab'));
          const current = tabs.indexOf(tab);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
          tabs[next].focus(); tabs[next].click();
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !drawer.hidden) this._closeDrawer();
      });
    }

    _renderDrawerTab(member) {
      const body = document.getElementById('team-drawer-body');
      if (!body) return;

      if (this._activeDrawerTab === 'profile') {
        const dept = DEPARTMENTS.find(d => d.id === member.department);
        const isRemote = Boolean(window.IbexSupabase?.enabled);
        const isPending = member.status === 'invited';
        const canManage = this._actorRole === 'admin' || (this._canManageMembers && this._actorRole === 'manager' && member.accessRole === 'member');
        const canChangeAccess = this._actorRole === 'admin' && member.id !== this._currentUserId;
        body.innerHTML = `
          <div class="drawer-section">
            <div class="drawer-section-title">Informações</div>
            <div class="drawer-field"><span class="drawer-field-key">Departamento</span><span class="drawer-field-val">${dept ? esc(dept.label) : '—'}</span></div>
            <div class="drawer-field"><span class="drawer-field-key">E-mail</span><span class="drawer-field-val"><a href="mailto:${esc(member.email)}">${esc(member.email)}</a></span></div>
            <div class="drawer-field"><span class="drawer-field-key">Telefone</span><span class="drawer-field-val">${esc(member.phone || '—')}</span></div>
            <div class="drawer-field"><span class="drawer-field-key">Status</span><span class="drawer-field-val">${esc(STATUS_LABELS[member.status] || member.status)}</span></div>
            <div class="drawer-field"><span class="drawer-field-key">Nível de acesso</span><span class="drawer-field-val">${esc(ACCESS_ROLE_LABELS[member.accessRole] || 'Local')}</span></div>
            <div class="drawer-field"><span class="drawer-field-key">Admissão</span><span class="drawer-field-val">${fmtDate(member.admissionDate)}</span></div>
            <div class="drawer-field"><span class="drawer-field-key">Meta mensal</span><span class="drawer-field-val">${member.quota ? fmtCompact(member.quota) : '—'}</span></div>
          </div>
          ${isRemote && canManage && !isPending ? `
            <form class="drawer-section drawer-section--spaced" id="team-member-edit-form">
              <div class="drawer-section-title">Dados profissionais</div>
              <div class="form-group"><label class="form-label" for="drawer-job-title">Cargo</label><input class="form-input" id="drawer-job-title" name="jobTitle" value="${esc(member.role || '')}" /></div>
              <div class="form-group"><label class="form-label" for="drawer-department">Departamento</label><select class="form-select" id="drawer-department" name="department">${DEPARTMENTS.map(item => `<option value="${item.id}" ${item.id === member.department ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select></div>
              <div class="form-group"><label class="form-label" for="drawer-phone">Telefone</label><input class="form-input" id="drawer-phone" name="phone" value="${esc(member.phone || '')}" /></div>
              <div class="form-row"><div class="form-group"><label class="form-label" for="drawer-quota">Meta mensal</label><input class="form-input" id="drawer-quota" name="quota" type="number" min="0" value="${Number(member.quota || 0)}" /></div><div class="form-group"><label class="form-label" for="drawer-admission">Admissão</label><input class="form-input" id="drawer-admission" name="admissionDate" type="date" value="${esc(member.admissionDate || '')}" /></div></div>
              ${canChangeAccess ? `<div class="form-group"><label class="form-label" for="drawer-access-role">Nível de acesso</label><select class="form-select" id="drawer-access-role" name="accessRole"><option value="member" ${member.accessRole === 'member' ? 'selected' : ''}>Membro</option><option value="manager" ${member.accessRole === 'manager' ? 'selected' : ''}>Gerente</option><option value="admin" ${member.accessRole === 'admin' ? 'selected' : ''}>Administrador</option></select></div>` : ''}
              <button class="btn btn-primary btn-sm" type="submit">Salvar alterações</button>
            </form>` : ''}
          <div class="drawer-section drawer-section--spaced">
            <div class="drawer-section-title">
              <span>Ações</span>
            </div>
            <div class="drawer-actions">
              ${isPending ? `<span class="team-member-role">O acesso será ativado quando o convite for aceito.</span>` : canManage && member.id !== this._currentUserId ? `<button type="button" class="btn btn-secondary btn-sm drawer-action-grow" id="team-toggle-status-btn">${member.status === 'active' ? 'Suspender acesso' : 'Reativar acesso'}</button>` : `<span class="team-member-role">Sem ações administrativas disponíveis.</span>`}
            </div>
          </div>
        `;

        body.querySelector('#team-member-edit-form')?.addEventListener('submit', async event => {
          event.preventDefault();
          const button = event.submitter;
          const data = new FormData(event.currentTarget);
          button.disabled = true;
          try {
            await window.IbexSupabase.updateTeamMember({
              teamId: this._teamId, userId: member.id,
              role: data.get('accessRole') || null,
              jobTitle: data.get('jobTitle'), department: data.get('department'),
              phone: data.get('phone'), monthlyQuota: Number(data.get('quota') || 0),
              admissionDate: data.get('admissionDate') || null,
            });
            await this._hydrateSupabaseMembers();
            const updated = this._members.find(item => item.id === member.id);
            if (updated) this._renderDrawerTab(updated);
            this._toast('Success', 'Colaborador atualizado', 'As alterações foram salvas com segurança.');
          } catch (error) {
            this._toast('Error', 'Não foi possível salvar', error.message || 'Verifique suas permissões.');
          } finally { button.disabled = false; }
        });

        body.querySelector('#team-toggle-status-btn')?.addEventListener('click', async event => {
          const button = event.currentTarget;
          const nextStatus = member.status === 'active' ? 'suspended' : 'active';
          button.disabled = true;
          try {
            if (isRemote) await window.IbexSupabase.updateTeamMember({ teamId: this._teamId, userId: member.id, status: nextStatus });
            else { member.status = nextStatus === 'suspended' ? 'inactive' : 'active'; this._persist(); }
            if (isRemote) await this._hydrateSupabaseMembers();
            else { this._renderMembers(); this._renderHeaderStats(); }
            const updated = this._members.find(item => item.id === member.id);
            if (updated) this._renderDrawerTab(updated);
            this._toast('Success', 'Status atualizado', `${member.name} agora está ${nextStatus === 'active' ? 'ativo' : 'suspenso'}.`);
          } catch (error) {
            this._toast('Error', 'Não foi possível alterar o acesso', error.message || 'Verifique suas permissões.');
          } finally { button.disabled = false; }
        });

      } else if (this._activeDrawerTab === 'permissions') {
        const role = member.accessRole || 'member';
        const effective = role === 'admin'
          ? ['Acesso total ao CRM', 'Gerenciar equipe e convites', 'Configurar workspace', 'Consultar auditoria']
          : role === 'manager'
            ? ['Ler e editar dados do CRM', 'Visualizar equipe', 'Convidar membros', 'Consultar auditoria']
            : ['Ler e editar dados do CRM', 'Visualizar equipe'];
        body.innerHTML = `
          <div class="team-perm-category">
            <div class="team-perm-category-title">Permissões efetivas · ${esc(ACCESS_ROLE_LABELS[role] || role)}</div>
            ${effective.map(permission => `<label class="team-perm-item granted"><input class="team-checkbox-input" type="checkbox" checked disabled /><span class="team-checkbox-control" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="M3.5 8.2 6.6 11 12.5 4.9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="team-perm-label">${esc(permission)}</span></label>`).join('')}
          </div>
          <div class="ds-callout ds-callout--warning" role="note">
            <span class="ds-callout-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none"><path d="M12 9v4m0 4h.01M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </span>
            <div class="ds-callout-content">
              <strong>Permissões do servidor</strong>
              <p>Esta lista é somente leitura e reflete o nível de acesso aplicado por RBAC e RLS no Supabase. Altere o nível na aba Perfil.</p>
            </div>
          </div>
        `;

      } else if (this._activeDrawerTab === 'kpis') {
        body.innerHTML = `
          <div class="drawer-section">
            <div class="drawer-section-title">Desempenho</div>
            <div class="team-kpi-row"><span class="team-kpi-row-label">Negócios fechados</span><span class="team-kpi-row-value">${member.kpis.dealsWon}</span></div>
            <div class="team-kpi-row"><span class="team-kpi-row-label">Negócios ativos</span><span class="team-kpi-row-value">${member.kpis.activeDeals}</span></div>
            <div class="team-kpi-row"><span class="team-kpi-row-label">Taxa de conversão</span><span class="team-kpi-row-value">${member.kpis.winRate}%</span></div>
            <div class="team-kpi-row"><span class="team-kpi-row-label">Meta mensal</span><span class="team-kpi-row-value">${member.quota ? fmtCompact(member.quota) : '—'}</span></div>
          </div>
        `;
      }
    }

    /* ── Modal: Novo Colaborador ──────────────────────────────────────── */

    _bindNewMemberModal() {
      const modal = document.getElementById('team-modal-new-member');
      if (!modal) return;

      const deptSelect = document.getElementById('tm-department');
      if (deptSelect) {
        deptSelect.innerHTML = DEPARTMENTS.map(d => `<option value="${d.id}">${esc(d.label)}</option>`).join('');
      }

      document.getElementById('team-add-member-btn')?.addEventListener('click', () => {
        modal.hidden = false;
        document.body.classList.add('modal-open');
        requestAnimationFrame(() => modal.classList.add('modal-overlay--open'));
        document.getElementById('tm-name')?.focus();
      });

      const close = () => {
        modal.classList.remove('modal-overlay--open');
        document.body.classList.remove('modal-open');
        setTimeout(() => { modal.hidden = true; document.getElementById('team-new-member-form')?.reset(); }, 150);
      };

      modal.querySelectorAll('[data-close-modal]').forEach(el => el.addEventListener('click', close));

      document.getElementById('team-new-member-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (this._memberInvitePending || !form.reportValidity()) return;
        const submitButton = document.getElementById('team-save-member-btn');
        this._memberInvitePending = true;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.setAttribute('aria-busy', 'true');
        }

        try {
          const fd = new FormData(form);

          const newMember = {
            id: uid(),
            name: fd.get('name'),
            photo: null,
            role: fd.get('role'),
            accessRole: fd.get('accessRole') || 'member',
            department: fd.get('department'),
            email: fd.get('email'),
            phone: fd.get('phone') || '',
            status: 'active',
            admissionDate: fd.get('admissionDate') || new Date().toISOString().slice(0, 10),
            quota: Number(fd.get('quota')) || 0,
            grantedPermissions: [],
            kpis: { dealsWon: 0, activeDeals: 0, winRate: 0 },
          };

          /* No Supabase o cadastro não cria um usuário local fictício: envia
             convite e a associação só fica ativa quando o destinatário aceita. */
          if (window.IbexSupabase?.enabled) {
            try {
              const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
              const teamId = window.IbexTeamContext.requireActiveTeamId(context);
              const invitation = await window.IbexSupabase.inviteMember({
                teamId,
                email: newMember.email,
                role: newMember.accessRole,
                fullName: newMember.name,
                jobTitle: newMember.role,
                department: newMember.department,
                phone: newMember.phone,
                monthlyQuota: newMember.quota,
                admissionDate: newMember.admissionDate,
              });
              const inviteUrl = `${location.origin}${location.pathname.replace(/[^/]+$/, '')}login.html?invite=${encodeURIComponent(invitation.token)}`;
              let copied = false;
              try {
                if (navigator.clipboard?.writeText) {
                  await navigator.clipboard.writeText(inviteUrl);
                  copied = true;
                }
              } catch (_) { /* usa fallback abaixo */ }
              if (!copied) {
                const helper = document.createElement('textarea');
                helper.value = inviteUrl;
                helper.setAttribute('readonly', '');
                helper.style.cssText = 'position:fixed;left:-9999px;opacity:0';
                document.body.appendChild(helper);
                helper.select();
                copied = document.execCommand('copy');
                helper.remove();
              }
              close();
              await this._hydrateSupabaseMembers();
              this._toast(
                copied ? 'Success' : 'Error',
                copied ? 'Convite criado' : 'Convite criado, mas não copiado',
                copied
                  ? `O link de acesso para ${newMember.email} foi copiado. Envie-o por um canal seguro.`
                  : `Autorize o acesso à área de transferência e gere novamente o convite para ${newMember.email}.`,
              );
            } catch (error) {
              this._toast('Error', 'Não foi possível convidar', error.message || 'Verifique suas permissões e tente novamente.');
            }
            return;
          }

          this._members.push(newMember);
          this._persist();
          this._renderHeaderStats();
          this._renderDeptGrid();
          this._renderMembers();
          close();
          this._toast('Success', 'Colaborador adicionado', `${newMember.name} foi adicionado à equipe.`);
        } finally {
          this._memberInvitePending = false;
          if (submitButton) {
            submitButton.disabled = false;
            submitButton.removeAttribute('aria-busy');
          }
        }
      });
    }
  }

  /* ── Bootstrap ─────────────────────────────────────────────────────────── */

  function init(app = window.Ibex) {
    if (!app?.storage || app.team) return;
    app.team = new TeamController(app);
    console.info('[Team] Módulo v1.0 inicializado.');
  }

  if (window.Ibex?.register) window.Ibex.register(init);
  else if (window.Ibex?.storage && window.Ibex.storage._ready !== false) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init(window.Ibex), { once: true });
    else init(window.Ibex);
  } else document.addEventListener('ibex:ready', event => init(event.detail?.app), { once: true });

})();
