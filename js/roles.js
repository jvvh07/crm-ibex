/**
 * IBEX CRM — Papéis e Permissões
 * Matriz RBAC real por tenant. O Supabase é a fonte de verdade; o modo local
 * mantém uma matriz isolada somente para demonstração.
 */
'use strict';

(function () {
  const ROLES = Object.freeze([
    { id: 'admin', label: 'Administrador', level: 90 },
    { id: 'manager', label: 'Gerente', level: 70 },
    { id: 'member', label: 'Membro', level: 20 },
  ]);
  const CATEGORIES = Object.freeze([
    { label: 'CRM', permissions: [
      { id: 'crm.read', label: 'Visualizar dados do CRM' },
      { id: 'crm.write', label: 'Criar e editar Leads, tarefas e automações' },
      { id: 'crm.delete', label: 'Excluir registros individualmente' },
      { id: 'crm.bulk_delete', label: 'Executar limpeza em massa do workspace' },
    ] },
    { label: 'Equipe', permissions: [
      { id: 'team.members.read', label: 'Visualizar colaboradores' },
      { id: 'team.members.invite', label: 'Convidar novos membros' },
      { id: 'team.members.manage', label: 'Gerenciar membros e acessos' },
    ] },
    { label: 'Administração', permissions: [
      { id: 'team.settings.write', label: 'Alterar configurações da equipe' },
      { id: 'audit.read', label: 'Visualizar registros de auditoria' },
    ] },
  ]);
  const ALL_PERMISSIONS = CATEGORIES.flatMap(category => category.permissions.map(permission => permission.id));
  const LOCAL_KEY = 'ibex_server_role_permissions_v1';

  function esc(value) {
    return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function loadLocalMatrix() {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_KEY));
      if (saved && typeof saved === 'object') return saved;
    } catch (_) { /* usa padrão seguro */ }
    return {
      admin: ALL_PERMISSIONS.slice(),
      manager: ['crm.read', 'crm.write', 'crm.delete', 'team.members.read', 'team.members.invite', 'audit.read'],
      member: ['crm.read', 'crm.write', 'team.members.read'],
    };
  }

  class RolesController {
    constructor(app) {
      this._app = app;
      this._roles = ROLES.slice();
      this._categories = CATEGORIES.slice();
      this._remote = Boolean(window.IbexSupabase?.enabled);
      this._matrix = this._remote ? {} : loadLocalMatrix();
      this._revision = 0;
      this._status = this._remote ? 'loading' : 'ready';
      this._busy = false;
      this._platformAdmin = false;
      this._teamId = null;
      this._actorRole = null;
      document.addEventListener('ibex:active-team-changed', () => { if (this._remote) this._hydrate(); });
      document.addEventListener('ibex:auth-user-changed', () => { if (this._remote) this._clearContext('idle'); });
      this._renderRoleList();
      this._renderMatrix();
      this._bindGlobalActions();
      this._configureSystemRolesButton();
      this._hydrate();
    }

    _toast(type, title, message) {
      const fn = this._app?.state?.[`toast${type}`];
      if (typeof fn === 'function') fn.call(this._app.state, title, message);
    }

    async _hydrate() {
      if (!this._remote) return;
      this._clearContext('loading');
      const revision = this._revision;
      try {
        const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: false });
        if (revision !== this._revision) return;
        if (!context?.user?.id || !context?.membership?.team_id) throw new Error('Nenhuma equipe ativa foi encontrada.');
        const rows = await window.IbexSupabase.getTeamRolePermissions(context.membership.team_id);
        if (revision !== this._revision) return;
        const user = this._app.storage.getCurrentUser();
        if (user?.id !== context.user.id || user?.teamId !== context.membership.team_id) throw new Error('O contexto da equipe mudou. Recarregue as permissões.');
        this._userId = context.user.id;
        this._teamId = context.membership.team_id;
        this._actorRole = context.membership.role;
        this._platformAdmin = context.profile?.is_platform_admin === true;
        this._matrix = { admin: ALL_PERMISSIONS.slice(), manager: [], member: [] };
        rows.forEach(row => {
          if (!ROLES.some(role => role.id === row.role)) return;
          if (!this._matrix[row.role]) this._matrix[row.role] = [];
          if (row.permission === '*') this._matrix[row.role] = ALL_PERMISSIONS.slice();
          else if (ALL_PERMISSIONS.includes(row.permission) && !this._matrix[row.role].includes(row.permission)) this._matrix[row.role].push(row.permission);
        });
        this._status = 'ready';
        this._renderRoleList();
        this._renderMatrix();
        this._updateSecurityBanner();
      } catch (error) {
        if (revision !== this._revision) return;
        this._clearContext('error');
        this._toast('Error', 'Permissões indisponíveis', error.message || 'Não foi possível carregar o RBAC da equipe.');
      }
    }

    _clearContext(status) {
      this._revision++;
      this._matrix = {};
      this._teamId = this._userId = this._actorRole = null;
      this._platformAdmin = false;
      this._busy = false;
      this._status = status;
      this._renderRoleList();
      this._renderMatrix();
      this._updateSecurityBanner();
    }

    _contextCurrent(revision) {
      if (revision !== this._revision) return false;
      if (!this._remote) return true;
      const user = this._app.storage.getCurrentUser();
      return user?.id === this._userId && user?.teamId === this._teamId;
    }

    _canEdit(roleId) {
      return this._status === 'ready' && ROLES.some(role => role.id === roleId) && roleId !== 'admin'
        && (!this._remote || (this._contextCurrent(this._revision) && (this._actorRole === 'admin' || this._platformAdmin)));
    }

    _updateSecurityBanner() {
      const text = document.getElementById('roles-security-message');
      if (!text) return;
      if (this._remote && this._status !== 'ready') {
        text.innerHTML = this._status === 'loading' ? 'Carregando permissões da equipe…'
          : 'Permissões indisponíveis. Use “Expandir tudo” para tentar carregar novamente.';
        return;
      }
      text.innerHTML = !this._remote ? 'Modo de demonstração: alterações locais não modificam permissões no servidor.' : this._canEdit('member')
        ? 'As alterações desta matriz são aplicadas imediatamente no <strong>servidor</strong> e protegidas por RBAC, RLS e auditoria.'
        : 'Esta matriz mostra as permissões efetivas da equipe. Somente um <strong>Administrador</strong> pode alterá-las.';
    }

    _renderRoleList() {
      const grid = document.getElementById('roles-list-grid');
      const badge = document.getElementById('roles-count-badge');
      if (!grid) return;
      if (badge) badge.textContent = `${this._roles.length} papéis`;
      grid.innerHTML = this._roles.map((role, index) => {
        const permissionCount = this._status !== 'ready' ? '—' : (this._matrix[role.id] || []).length;
        return `<div class="role-card stagger-item" style="animation-delay:${index * 30}ms">
          <div class="role-card-header"><span class="role-card-name">${esc(role.label)}</span><span class="role-card-perm-count">${permissionCount} permissões</span></div>
          <div class="role-card-level-track"><div class="role-card-level-fill role-level-${role.id}" style="width:${role.level}%"></div></div>
          <div class="role-card-level-label">Nível ${role.level}${role.id === 'admin' ? ' · protegido' : ''}</div>
        </div>`;
      }).join('');
    }

    _renderMatrix() {
      const wrap = document.getElementById('roles-matrix-wrap');
      if (!wrap) return;
      const headers = this._roles.map(role => {
        const editable = this._canEdit(role.id) && !this._busy;
        return `<th data-role-id="${role.id}"><div class="roles-matrix-role-th">
          <span class="roles-matrix-role-name">${esc(role.label)}</span><span class="roles-matrix-role-level">Nv. ${role.level}</span>
          <button type="button" class="roles-matrix-bulk-btn" data-toggle-col="${role.id}" ${editable ? '' : 'disabled'}>${role.id === 'admin' ? 'Protegido' : 'Alternar tudo'}</button>
        </div></th>`;
      }).join('');
      const rows = this._categories.map(category => {
        const categoryHeader = `<tr class="roles-matrix-cat-row"><td colspan="${this._roles.length + 1}">${esc(category.label)}</td></tr>`;
        return categoryHeader + category.permissions.map(permission => {
          const cells = this._roles.map(role => {
            const checked = (this._matrix[role.id] || []).includes(permission.id);
            const editable = this._canEdit(role.id) && !this._busy;
            return `<td class="roles-matrix-checkbox-cell ${editable ? '' : 'roles-matrix-col-locked'}">
              <input type="checkbox" class="roles-matrix-checkbox" data-role-id="${role.id}" data-permission="${permission.id}" ${checked ? 'checked' : ''} ${editable ? '' : 'disabled'} aria-label="${esc(permission.label)} para ${esc(role.label)}" />
            </td>`;
          }).join('');
          return `<tr><td class="roles-matrix-perm-cell"><strong>${esc(permission.label)}</strong><small>${esc(permission.id)}</small></td>${cells}</tr>`;
        }).join('');
      }).join('');
      wrap.innerHTML = `<table class="roles-matrix-table"><thead><tr><th>Permissão</th>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
      this._bindMatrixEvents(wrap);
    }

    async _setPermission(roleId, permission, enabled) {
      if (!this._canEdit(roleId) || !ALL_PERMISSIONS.includes(permission) || typeof enabled !== 'boolean') throw new Error('Sem permissão para alterar esta regra.');
      const revision = this._revision;
      if (this._remote) await window.IbexSupabase.setTeamRolePermission({ teamId: this._teamId, role: roleId, permission, enabled });
      if (!this._contextCurrent(revision)) return false;
      const permissions = new Set(this._matrix[roleId] || []);
      if (enabled) permissions.add(permission);
      else permissions.delete(permission);
      const next = { ...this._matrix, [roleId]: Array.from(permissions) };
      if (!this._remote) localStorage.setItem(LOCAL_KEY, JSON.stringify(next));
      this._matrix = next;
      return true;
    }

    _bindMatrixEvents(wrap) {
      wrap.querySelectorAll('.roles-matrix-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', async () => {
          if (this._busy) return;
          const revision = this._revision;
          const { roleId, permission } = checkbox.dataset;
          const enabled = checkbox.checked;
          this._busy = true;
          this._renderMatrix();
          try {
            if (!await this._setPermission(roleId, permission, enabled)) return;
            this._renderRoleList();
            this._toast('Success', 'Permissão atualizada', 'A regra já está ativa para esta equipe.');
          } catch (error) {
            if (!this._contextCurrent(revision)) return;
            this._toast('Error', 'Alteração recusada', error.message || 'Não foi possível atualizar a permissão.');
          } finally {
            if (this._contextCurrent(revision)) {
              this._busy = false;
              this._renderMatrix();
              window.IbexPermissions?.invalidate();
              window.IbexPermissions?.refresh();
            }
          }
        });
      });
      wrap.querySelectorAll('[data-toggle-col]').forEach(button => {
        button.addEventListener('click', async () => {
          if (this._busy) return;
          const revision = this._revision;
          const roleId = button.dataset.toggleCol;
          const current = this._matrix[roleId] || [];
          const enable = !ALL_PERMISSIONS.every(permission => current.includes(permission));
          this._busy = true;
          this._renderMatrix();
          try {
            for (const permission of ALL_PERMISSIONS) {
              if (!this._contextCurrent(revision) || !await this._setPermission(roleId, permission, enable)) return;
            }
            this._busy = false;
            this._renderMatrix();
            this._renderRoleList();
            this._toast('Success', enable ? 'Acesso concedido' : 'Acesso removido', `Matriz de ${ROLES.find(role => role.id === roleId)?.label || roleId} atualizada.`);
          } catch (error) {
            if (!this._contextCurrent(revision)) return;
            await this._hydrate();
            this._toast('Error', 'Atualização incompleta', error.message || 'A matriz foi recarregada do servidor.');
          } finally {
            if (this._contextCurrent(revision)) {
              this._busy = false;
              this._renderMatrix();
              this._renderRoleList();
            }
            window.IbexPermissions?.invalidate();
            window.IbexPermissions?.refresh();
          }
        });
      });
    }

    _bindGlobalActions() {
      document.getElementById('roles-expand-all-btn')?.addEventListener('click', () => {
        if (this._remote && this._status !== 'ready') this._hydrate();
        else this._renderMatrix();
      });
      document.getElementById('roles-collapse-all-btn')?.addEventListener('click', () => document.getElementById('roles-matrix-wrap')?.scrollTo({ top: 0, behavior: 'smooth' }));
      document.getElementById('roles-backend-info-link')?.addEventListener('click', event => {
        event.preventDefault();
        this._toast('Info', 'Proteção ativa', 'As regras são verificadas no Supabase antes de qualquer operação protegida.');
      });
    }

    _configureSystemRolesButton() {
      const button = document.getElementById('roles-new-role-btn');
      if (!button) return;
      button.disabled = true;
      button.title = 'O MVP utiliza os níveis seguros Administrador, Gerente e Membro.';
    }
  }

  function init(app = window.Ibex) {
    if (!app?.storage || app.roles) return;
    app.roles = new RolesController(app);
    console.info('[Roles] Matriz RBAC por equipe inicializada.');
  }
  if (window.Ibex?.register) window.Ibex.register(init);
  else if (window.Ibex?.storage && window.Ibex.storage._ready !== false) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init(window.Ibex), { once: true });
    else init(window.Ibex);
  } else document.addEventListener('ibex:ready', event => init(event.detail?.app), { once: true });
})();
