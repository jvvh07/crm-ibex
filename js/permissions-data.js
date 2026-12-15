/**
 * IBEX CRM — Permissões da interface e catálogo legado de demonstração.
 * Usado por team.js (drawer de permissões do colaborador) e roles.js
 * (matriz de papéis × permissões). Mantendo isso em um único arquivo evitamos
 * que as duas telas fiquem com listas de permissões divergentes.
 *
 * No Supabase, somente grants confirmados por RPC são usados. A matriz
 * local é exclusiva do modo de demonstração. RLS/RPC continuam obrigatórios
 * no servidor; este helper não substitui autorização de operações.
 */

'use strict';

(function () {

  const ROLE_MATRIX_KEY = 'ibex_role_permissions_v1';

  /* ── Catálogo de Permissões (categorizado) ────────────────────────────── */

  const PERMISSION_CATEGORIES = [
    { label: 'Leads',          perms: ['Visualizar Leads', 'Editar Leads', 'Excluir Leads'] },
    { label: 'Pipeline',       perms: ['Criar Pipeline', 'Editar Pipeline', 'Excluir Pipeline'] },
    { label: 'Financeiro',     perms: ['Ver Financeiro'] },
    { label: 'Automações',     perms: ['Criar Automações', 'Editar Automações'] },
    { label: 'Configurações',  perms: ['Editar Configurações', 'Exportar Dados'] },
    { label: 'Usuários',       perms: ['Gerenciar Usuários', 'Gerenciar Papéis'] },
  ];

  const ALL_PERMISSIONS = PERMISSION_CATEGORIES.flatMap(c => c.perms);

  /* ── Catálogo de Papéis (hierarquia) ──────────────────────────────────── */

  const ROLES = [
    { id: 'super_admin', label: 'Super Admin',    level: 100 },
    { id: 'admin',       label: 'Administrador',  level: 90  },
    { id: 'director',    label: 'Diretor',        level: 80  },
    { id: 'manager',     label: 'Gerente',        level: 70  },
    { id: 'coordinator', label: 'Coordenador',    level: 60  },
    { id: 'supervisor',  label: 'Supervisor',     level: 50  },
    { id: 'leader',      label: 'Líder',          level: 45  },
    { id: 'sdr',         label: 'SDR',            level: 30  },
    { id: 'closer',      label: 'Closer',         level: 30  },
    { id: 'executive',   label: 'Executivo',      level: 30  },
    { id: 'cs',          label: 'CS',             level: 30  },
    { id: 'user',        label: 'Usuário comum',  level: 10  },
    { id: 'guest',       label: 'Visitante',      level: 0   },
  ];

  /* ── Matriz padrão (seed) ──────────────────────────────────────────────── */

  function buildSeedMatrix() {
    return {
      super_admin: ALL_PERMISSIONS.slice(),
      admin:       ['Visualizar Leads','Editar Leads','Excluir Leads','Criar Pipeline','Editar Pipeline','Excluir Pipeline','Ver Financeiro','Gerenciar Usuários'],
      director:    ['Visualizar Leads','Editar Leads','Criar Pipeline','Editar Pipeline','Ver Financeiro','Exportar Dados'],
      manager:     ['Visualizar Leads','Editar Leads','Editar Pipeline','Criar Automações','Exportar Dados'],
      coordinator: ['Visualizar Leads','Editar Leads','Criar Automações'],
      supervisor:  ['Visualizar Leads','Editar Leads'],
      leader:      ['Visualizar Leads','Editar Leads'],
      sdr:         ['Visualizar Leads'],
      closer:      ['Visualizar Leads','Editar Leads'],
      executive:   ['Visualizar Leads','Editar Leads'],
      cs:          ['Visualizar Leads','Editar Leads'],
      user:        ['Visualizar Leads'],
      guest:       [],
    };
  }

  // PERFORMANCE: cache em memória para evitar reler + fazer JSON.parse do
  // localStorage a cada chamada de window.can() — que é pensado para ser
  // usado com frequência espalhado pela UI (ex: esconder botões conforme
  // permissão). Invalidado automaticamente sempre que saveMatrix() escreve.
  let _matrixCache = null;

  function loadMatrix() {
    if (_matrixCache) return _matrixCache;

    try {
      const raw = localStorage.getItem(ROLE_MATRIX_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          _matrixCache = parsed;
          return _matrixCache;
        }
      }
    } catch { return {}; }

    const seed = buildSeedMatrix();
    saveMatrix(seed);
    return seed;
  }

  function saveMatrix(matrix) {
    if (window.IbexSupabase?.enabled) return false;
    try {
      localStorage.setItem(ROLE_MATRIX_KEY, JSON.stringify(matrix));
      _matrixCache = matrix; // mantém o cache sincronizado com o que acabou de ser gravado
      return true;
    } catch (err) {
      console.error('[PermissionsData] Falha ao persistir matriz:', err);
      return false;
    }
  }

  const SERVER_PERMISSIONS = ['crm.read', 'crm.write', 'crm.delete', 'crm.bulk_delete',
    'team.members.read', 'team.members.invite', 'team.members.manage', 'team.settings.write', 'audit.read'];
  const ALIASES = Object.freeze({
    'Visualizar Leads': 'crm.read', 'Editar Leads': 'crm.write', 'Excluir Leads': 'crm.delete',
    'Criar Pipeline': 'crm.write', 'Editar Pipeline': 'crm.write', 'Excluir Pipeline': 'crm.delete',
    'Criar Automações': 'crm.write', 'Editar Automações': 'crm.write',
    'Editar Configurações': 'team.settings.write', 'Gerenciar Usuários': 'team.members.manage',
  });
  // Labels without an equivalent server permission deliberately remain denied.
  let snapshot = null, pending = null, revision = 0, status = 'idle';
  const currentUser = () => window.Ibex?.storage?.getCurrentUser?.();
  const identity = user => user?.id && user?.teamId ? `${user.id}:${user.teamId}` : null;
  function invalidate() {
    revision++;
    snapshot = null;
    pending = null;
    status = 'idle';
  }
  function refresh() {
    if (!window.IbexSupabase?.enabled) return Promise.resolve();
    let key;
    try { key = identity(currentUser()); } catch { invalidate(); status = 'error'; return Promise.resolve(); }
    if (!key) { invalidate(); return Promise.resolve(); }
    if (pending?.key === key) return pending.promise;
    const version = ++revision;
    snapshot = null;
    status = 'loading';
    const work = (async () => {
      try {
        const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: false });
        const teamId = context?.membership?.team_id;
        if (!context?.user?.id || !teamId || `${context.user.id}:${teamId}` !== key) throw new Error('Context changed');
        const client = await window.IbexSupabase.getClient();
        const grants = await Promise.all(SERVER_PERMISSIONS.map(async permission => {
          const { data, error } = await client.rpc('has_team_permission', { p_team_id: teamId, p_permission: permission });
          if (error || typeof data !== 'boolean') throw new Error('Permissions unavailable');
          return data ? permission : null;
        }));
        if (version !== revision || identity(currentUser()) !== key) return;
        snapshot = { key, role: context.membership.role, grants: new Set(grants.filter(Boolean)),
          manageRoles: context.membership.role === 'admin' || context.profile?.is_platform_admin === true };
        status = 'ready';
      } catch {
        if (version === revision) { snapshot = null; status = 'error'; }
      } finally {
        if (version === revision) pending = null;
      }
    })();
    pending = { key, promise: work };
    return work;
  }

  /* ── API pública ───────────────────────────────────────────────────────── */

  window.IbexPermissions = {
    getCategories: () => PERMISSION_CATEGORIES,
    getAllPermissions: () => ALL_PERMISSIONS.slice(),
    getRoles: () => ROLES,

    getMatrix: () => window.IbexSupabase?.enabled ? {} : loadMatrix(),
    saveMatrix: (matrix) => saveMatrix(matrix),
    refresh, invalidate,
    getStatus: () => status,

    /**
     * Verifica se o papel informado possui a permissão. Usar em qualquer
     * tela para esconder/desabilitar ações conforme o papel do usuário atual.
     *
     * IMPORTANTE: isto só controla a interface; o servidor valida cada operação.
     */
    can(roleId, permissionId) {
      try {
        if (window.IbexSupabase?.enabled) {
          if (!snapshot || status !== 'ready' || snapshot.key !== identity(currentUser()) || snapshot.role !== roleId) return false;
          if (permissionId === 'Gerenciar Papéis') return snapshot.manageRoles;
          const permission = Object.hasOwn(ALIASES, permissionId) ? ALIASES[permissionId] : permissionId;
          return SERVER_PERMISSIONS.includes(permission) && snapshot.grants.has(permission);
        }
        if (!roleId || !ALL_PERMISSIONS.includes(permissionId)) return false;
        const matrix = loadMatrix();
        return Object.hasOwn(matrix, roleId) && Array.isArray(matrix[roleId]) && matrix[roleId].includes(permissionId);
      } catch { return false; }
    },
  };

  /**
   * Helper global de conveniência: verifica a permissão do usuário ATUAL
   * Uso: if (!can('Excluir Leads')) { ... }. Nega enquanto carrega ou falha.
   */
  window.can = function (permissionId) {
    try {
      const currentUser = window.Ibex?.storage?.getCurrentUser?.();
      const roleId = window.IbexSupabase?.enabled ? snapshot?.role : (currentUser?.roleId || currentUser?.role);
      if (!currentUser || !roleId) return false;
      return window.IbexPermissions.can(roleId, permissionId);
    } catch {
      return false;
    }
  };

  document.addEventListener('ibex:active-team-changed', () => { invalidate(); refresh(); });
  document.addEventListener('ibex:auth-user-changed', invalidate);
  document.addEventListener('ibex:ready', refresh);
  if (window.Ibex?.register) window.Ibex.register(refresh);

})();
