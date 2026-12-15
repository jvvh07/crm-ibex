/**
 * IBEX CRM — settings.js v2
 * Controller completo para a página de Configurações
 */
'use strict';

class SettingsController {

  constructor(storage, state) {
    this._storage = storage;
    this._state   = state;
    this._leads   = storage.getLeads({ includeArchived: false });
    this._users   = storage.getUsers();
    this._currentUser = storage.getCurrentUser();

    this._init();
  }

  async _confirm(options) {
    return window.ibexConfirm ? window.ibexConfirm(options) : window.confirm(options.message);
  }

  /* ── Boot ──────────────────────────────────────────────────────────────── */

  _init() {
    this._bindNav();
    this._populateUserHero();
    this._populateProfileStats();
    this._renderTeam();
    this._renderPipelineStages();
    this._renderStorageUsage();
    this._loadSavedPrefs();
    this._bindProfile();
    this._bindSecurity();
    this._bindWorkspace();
    this._bindPipeline();
    this._bindIntegrations();
    this._bindNotifications();
    this._bindAppearance();
    this._bindData();
    this._bindAdmin();
    this._bindDanger();
    this._bindLogout();
    this._bindShell();

    /* Open tab from URL hash if present */
    const hash = window.location.hash.replace('#', '');
    if (hash && hash !== 'admin') {
      const btn = document.querySelector(`[data-tab="${hash}"]`);
      if (btn) btn.click();
    }
  }

  /* ── Tab navigation ─────────────────────────────────────────────────────── */

  _bindNav() {
    document.querySelectorAll('#settings-nav [data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;

        document.querySelectorAll('#settings-nav [data-tab]').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.settings-panel').forEach(p => p.classList.remove('active'));

        btn.classList.add('active');
        const panel = document.getElementById(`panel-${tab}`);
        if (panel) panel.classList.add('active');

        window.location.hash = tab;
        document.getElementById('settings-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  /* ── Profile hero ────────────────────────────────────────────────────────── */

  _populateUserHero() {
    const u = this._currentUser;
    if (!u) return;

    const heroAvatar = document.getElementById('user-hero-avatar');
    const heroName   = document.getElementById('user-hero-name');
    const heroRole   = document.getElementById('user-hero-role');
    const sidebarAvatar = document.getElementById('sidebar-avatar');
    const topbarAvatar  = document.getElementById('topbar-avatar');
    const sidebarName   = document.getElementById('sidebar-user-name');
    const sidebarRole   = document.getElementById('sidebar-user-role');

    if (heroAvatar) { heroAvatar.textContent = u.initials || 'U'; heroAvatar.style.background = `linear-gradient(135deg, ${u.color || '#6366f1'}, ${u.color || '#6366f1'}cc)`; }
    if (heroName)  heroName.textContent = u.name;
    if (heroRole)  heroRole.textContent = `${u.role} · ${u.teamName || 'Minha equipe'}`;
    if (sidebarAvatar) sidebarAvatar.textContent = u.initials || 'U';
    if (topbarAvatar)  topbarAvatar.textContent  = u.initials || 'U';
    if (sidebarName)   sidebarName.textContent   = u.name;
    if (sidebarRole)   sidebarRole.textContent   = u.role;

    const workspaceName = document.getElementById('ws-company');
    if (workspaceName && u.teamName) workspaceName.value = u.teamName;

    /* Pre-fill form */
    const parts = (u.name || '').split(' ');
    this._setVal('sf-first-name', parts[0] || '');
    this._setVal('sf-last-name',  parts.slice(1).join(' ') || '');
    this._setVal('sf-role',       u.role || '');
  }

  _populateProfileStats() {
    const u = this._currentUser;
    if (!u) return;

    const myLeads  = this._leads.filter(l => l.owner === u.id);
    const myWon    = myLeads.filter(l => l.stage === 'won');
    const myPipe   = myLeads.filter(l => l.stage !== 'won' && l.stage !== 'lost').reduce((s, l) => s + (l.dealValue || 0), 0);
    const myTasks  = this._storage.getTasks({ owner: u.id }).filter(t => t.status !== 'done').length;
    const fn = v => `R$${v >= 1000 ? (v/1000).toFixed(0)+'K' : v}`;

    this._setText('my-leads-count',    String(myLeads.length));
    this._setText('my-pipeline-value', fn(myPipe));
    this._setText('my-won-count',      String(myWon.length));
    this._setText('my-tasks-count',    String(myTasks));
  }

  /* ── Team ─────────────────────────────────────────────────────────────── */

  _renderTeam() {
    const container = document.getElementById('team-list');
    const countEl   = document.getElementById('team-count');
    if (!container) return;

    if (countEl) countEl.textContent = `(${this._users.length})`;

    container.innerHTML = this._users.map((u, i) => {
      const count    = this._leads.filter(l => l.owner === u.id).length;
      const wonCount = this._leads.filter(l => l.owner === u.id && l.stage === 'won').length;
      const role     = ['admin', 'manager', 'member'].includes(u.accessRole) ? u.accessRole : 'member';
      const roleLabels = { admin: 'Admin', manager: 'Gerente', member: 'Membro' };
      const name = u.name || 'Colaborador';
      const initials = u.initials || (window.getInitials ? window.getInitials(name) : name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase());
      const color = u.color || (window.getAvatarColor ? window.getAvatarColor(name) : ['#6366f1','#10b981','#f59e0b','#0ea5e9'][i % 4]);
      const inactive = u.status && u.status !== 'active';

      return `
        <div class="team-member-row${inactive ? ' is-inactive' : ''}">
          <div class="team-avatar" style="background:${color}22;color:${color}">${this._esc(initials)}</div>
          <div class="team-member-info">
            <div class="team-member-name">${this._esc(name)}</div>
            <div class="team-member-role">${this._esc(u.role || 'Membro')}${inactive ? ' · Inativo' : ''}</div>
          </div>
          <span class="team-badge ${role}">${roleLabels[role]}</span>
          <div class="team-member-stats">
            <span class="team-stat-value">${count} leads</span>
            <span class="team-stat-label">${wonCount} ganhos</span>
          </div>
        </div>
      `;
    }).join('') || `<div style="padding:var(--space-5);color:var(--text-muted);text-align:center">Nenhum membro cadastrado.</div>`;
  }

  /* ── Pipeline stages ──────────────────────────────────────────────────── */

  _renderPipelineStages() {
    const container = document.getElementById('pipeline-stages-list');
    if (!container) return;

    const stages = window.PIPELINE_STAGES || [];
    container.innerHTML = stages.map(s => `
      <div class="info-row" style="align-items:center">
        <div style="display:flex;align-items:center;gap:var(--space-2)">
          <div style="width:10px;height:10px;border-radius:50%;background:${s.color};flex-shrink:0"></div>
          <div class="info-row-label">${s.label}</div>
        </div>
        <div style="display:flex;align-items:center;gap:var(--space-3)">
          <div style="font-size:var(--text-xs);color:var(--text-muted)">Probabilidade:</div>
          <input type="number" class="form-input" style="width:70px;height:30px;padding:0 8px;font-size:var(--text-xs)" value="${s.probability}" min="0" max="100" data-stage-id="${s.id}" />
          <span style="font-size:var(--text-xs);color:var(--text-muted)">%</span>
        </div>
      </div>
    `).join('');
  }

  /* ── Storage usage ────────────────────────────────────────────────────── */

  _renderStorageUsage() {
    const container = document.getElementById('storage-usage');
    if (!container) return;

    const keys  = Object.keys(localStorage).filter(k => k.startsWith('ibex_'));
    let total   = 0;
    const sizes = {};
    keys.forEach(k => {
      const sz    = (localStorage.getItem(k) || '').length * 2;
      sizes[k]    = sz;
      total      += sz;
    });

    const kb    = (total / 1024).toFixed(1);
    const maxKB = 5120;
    const pct   = Math.min(Math.round((total / (maxKB * 1024)) * 100), 100);

    const dataMap = {
      ibex_leads:      { label: 'Leads',       icon: '👤' },
      ibex_tasks:      { label: 'Tarefas',      icon: '✅' },
      ibex_activities: { label: 'Atividades',   icon: '📋' },
      ibex_users:      { label: 'Usuários',     icon: '👥' },
      ibex_metrics:    { label: 'Métricas',     icon: '📊' },
      ibex_settings:   { label: 'Config',       icon: '⚙️' },
    };

    const countsHtml = Object.entries(dataMap).map(([key, meta]) => {
      let count = '—';
      try {
        const val = JSON.parse(localStorage.getItem(key) || 'null');
        count = Array.isArray(val) ? val.length : (val ? '1' : '0');
      } catch(_) {}
      return `
        <div class="storage-key-item">
          <div class="storage-key-name">${meta.icon} ${meta.label}</div>
          <div class="storage-key-count">${count}</div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="storage-headline">
        <span class="storage-used">${kb} KB</span>
        <span class="storage-total">de 5.120 KB disponíveis no navegador</span>
      </div>
      <div class="storage-bar-wrap"><div class="storage-bar-fill" style="width:${pct}%"></div></div>
      <div style="font-size:var(--text-xs);color:var(--text-muted);margin-bottom:var(--space-3)">${pct}% utilizado · ${keys.length} chave(s) ativa(s)</div>
      <div class="storage-keys-grid">${countsHtml}</div>
    `;
  }

  /* ── Saved preferences ────────────────────────────────────────────────── */

  _loadSavedPrefs() {
    /* Credenciais nunca são lidas do localStorage. Remove versões antigas
       que possam ter sido salvas pelo protótipo anterior. */
    localStorage.removeItem('ibex_api_keys');

    /* Appearance */
    try {
      const ap = JSON.parse(localStorage.getItem('ibex_appearance') || '{}');
      if (ap.accent) {
        const r = document.querySelector(`[name="accent"][value="${ap.accent}"]`);
        if (r) r.checked = true;
        document.documentElement.style.setProperty('--color-primary', ap.accent);
      }
      if (ap.theme) {
        const r = document.querySelector(`[name="app-theme"][value="${ap.theme}"]`);
        if (r) { r.checked = true; this._updateThemeLabels(ap.theme); }
      }
    } catch(_) {}

    /* Notification prefs */
    try {
      const np = JSON.parse(localStorage.getItem('ibex_notif_prefs') || '{}');
      Object.entries(np).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.checked = val;
      });
    } catch(_) {}

    this._loadRemoteSettings();
  }

  async _loadRemoteSettings() {
    if (!window.IbexSupabase?.enabled) return;
    try {
      const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
      if (!context?.membership?.team_id) return;
      this._settingsContext = context;
      const teamId = context.membership.team_id;
      const [profileResult, workspaceResult, preferencesResult, membersResult] = await Promise.allSettled([
        window.IbexSupabase.getSettingsProfile(teamId),
        window.IbexSupabase.getWorkspaceSettings(teamId),
        window.IbexSupabase.getUserPreferences(),
        window.IbexSupabase.getTeamMembers(teamId, { includeInactive: true }),
      ]);
      if (profileResult.status === 'fulfilled') {
        const profile = profileResult.value;
        const names = String(profile.full_name || '').trim().split(/\s+/);
        this._setVal('sf-first-name', names.shift() || '');
        this._setVal('sf-last-name', names.join(' '));
        this._setVal('sf-email', profile.email || '');
        this._setVal('sf-phone', profile.phone || '');
        this._setVal('sf-role', profile.job_title || '');
        this._setVal('sf-department', profile.department || '');
        this._setVal('sf-bio', profile.bio || '');
        this._setVal('sf-linkedin', profile.linkedin_url || '');
        const email = document.getElementById('sf-email');
        if (email) { email.readOnly = true; email.title = 'O e-mail é gerenciado pela autenticação da conta.'; }
      }
      if (workspaceResult.status === 'fulfilled') {
        const { team, settings } = workspaceResult.value;
        const workspace = settings.workspace || {};
        this._setVal('ws-company', team.name || '');
        this._setVal('ws-currency', workspace.currency || 'BRL');
        this._setVal('ws-timezone', workspace.timezone || 'America/Sao_Paulo');
        this._setVal('ws-date-fmt', workspace.date_format || 'DD/MM/AAAA');
        this._setVal('ws-fiscal', String(workspace.fiscal_start_month || 1));
        const goals = settings.pipeline_goals || {};
        this._setVal('goal-monthly', goals.monthly || '');
        this._setVal('goal-deals', goals.deals || '');
        const probabilities = settings.pipeline_probabilities || {};
        document.querySelectorAll('[data-stage-id]').forEach(input => {
          if (probabilities[input.dataset.stageId] != null) input.value = probabilities[input.dataset.stageId];
        });
      }
      if (preferencesResult.status === 'fulfilled') {
        const notifications = preferencesResult.value.notifications || {};
        Object.entries(notifications).forEach(([id, checked]) => {
          const input = document.getElementById(id);
          if (input) input.checked = Boolean(checked);
        });
      }
      if (membersResult.status === 'fulfilled') {
        this._users = membersResult.value;
        this._renderTeam();
      }
      try {
        await window.IbexSupabase.requirePermission('team.settings.write', teamId);
        this._canEditWorkspace = true;
      } catch (_) {
        this._canEditWorkspace = false;
        ['save-workspace-btn', 'save-stages-btn', 'save-goals-btn'].forEach(id => {
          const button = document.getElementById(id);
          if (button) { button.disabled = true; button.title = 'Seu papel não pode alterar configurações da equipe.'; }
        });
      }
      try {
        await window.IbexSupabase.requirePermission('team.members.manage', teamId);
        this._canManageMembers = true;
      } catch (_) {
        this._canManageMembers = false;
        const invite = document.getElementById('invite-btn');
        if (invite) { invite.disabled = true; invite.title = 'Seu papel não pode convidar colaboradores.'; }
      }
    } catch (error) {
      this._state.toastError('Configurações indisponíveis', error.message || 'Não foi possível carregar suas preferências.');
    }
  }

  /* ── Profile ──────────────────────────────────────────────────────────── */

  _bindProfile() {
    document.getElementById('save-profile-btn')?.addEventListener('click', async event => {
      const name = `${this._getVal('sf-first-name')} ${this._getVal('sf-last-name')}`.trim();
      if (!name) { this._state.toastError('Nome obrigatório', 'Preencha pelo menos o primeiro nome.'); return; }
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (!window.IbexSupabase?.enabled || !this._settingsContext) throw new Error('O perfil remoto ainda não está disponível.');
        await window.IbexSupabase.updateSettingsProfile({
          teamId: this._settingsContext.membership.team_id,
          fullName: name,
          phone: this._getVal('sf-phone'), bio: this._getVal('sf-bio'),
          linkedinUrl: this._getVal('sf-linkedin'), jobTitle: this._getVal('sf-role'),
          department: this._getVal('sf-department'),
        });
        const heroName = document.getElementById('user-hero-name');
        if (heroName) heroName.textContent = name;
        const sidebarName = document.getElementById('sidebar-user-name');
        if (sidebarName) sidebarName.textContent = name;
        this._state.toastSuccess('Perfil salvo!', `As informações de ${name} foram atualizadas.`);
      } catch (error) {
        this._state.toastError('Não foi possível salvar', error.message || 'Tente novamente.');
      } finally { button.disabled = false; }
    });

    document.getElementById('cancel-profile-btn')?.addEventListener('click', () => {
      this._loadRemoteSettings();
    });

    document.getElementById('user-hero-avatar')?.addEventListener('click', () => {
      this._state.toastInfo('Upload em breve', 'O upload de foto de perfil estará disponível na versão com backend.');
    });
  }

  /* ── Security ─────────────────────────────────────────────────────────── */

  _bindSecurity() {
      ['toggle-2fa', 'toggle-login-alert'].forEach(id => {
        const toggle = document.getElementById(id);
        if (toggle) {
          toggle.disabled = true;
          toggle.checked = false;
          toggle.title = 'Disponível após a configuração do provedor de segurança.';
        }
      });

      document.getElementById('save-password-btn')?.addEventListener('click', async () => {
        const button  = document.getElementById('save-password-btn');
        const curr    = this._getVal('sec-current-pw');
        const newPw   = this._getVal('sec-new-pw');
        const confirm = this._getVal('sec-confirm-pw');
        if (!curr || !newPw) { this._state.toastError('Campos obrigatórios', 'Preencha a senha atual e a nova senha.'); return; }
        if (newPw !== confirm) { this._state.toastError('Senhas diferentes', 'A nova senha e a confirmação não coincidem.'); return; }
        if (newPw.length < 8)  { this._state.toastError('Senha fraca', 'Use pelo menos 8 caracteres.'); return; }
        if (!window.IbexSupabase?.enabled) {
          this._state.toastError('Recurso indisponível', 'A troca de senha exige o Supabase configurado.');
          return;
        }
        button.disabled = true;
        try {
          const db = await window.IbexSupabase.getClient();
          const { data: authData, error: signInError } = await db.auth.signInWithPassword({
            email: this._currentUser?.email,
            password: curr,
          });
          if (signInError || !authData.user) throw new Error('A senha atual está incorreta.');
          const { error } = await db.auth.updateUser({ password: newPw });
          if (error) throw error;
          ['sec-current-pw', 'sec-new-pw', 'sec-confirm-pw'].forEach(id => {
            const field = document.getElementById(id);
            if (field) field.value = '';
          });
          this._state.toastSuccess('Senha atualizada!', 'Sua senha foi alterada com sucesso.');
        } catch (error) {
          this._state.toastError('Não foi possível atualizar', error.message || 'Tente novamente.');
        } finally {
          button.disabled = false;
        }
      });
    }

    async revokeSessionStub() {
      if (!window.IbexSupabase?.enabled) {
        this._state.toastError('Recurso indisponível', 'O controle de sessões exige o Supabase configurado.');
        return;
      }
      try {
        const db = await window.IbexSupabase.getClient();
        const { error } = await db.auth.signOut({ scope: 'others' });
        if (error) throw error;
        this._state.toastWarn('Outras sessões revogadas', 'Os demais dispositivos precisarão entrar novamente.');
      } catch (error) {
        this._state.toastError('Não foi possível revogar', error.message || 'Tente novamente.');
      }
    }

  /* ── Workspace ────────────────────────────────────────────────────────── */

  _bindWorkspace() {
    document.getElementById('invite-btn')?.addEventListener('click', () => {
      window.location.href = 'team.html?action=invite';
    });

    document.getElementById('save-workspace-btn')?.addEventListener('click', async event => {
      const company = this._getVal('ws-company');
      if (!company) { this._state.toastError('Campo obrigatório', 'Informe o nome da empresa.'); return; }
      const button = event.currentTarget;
      button.disabled = true;
      try {
        if (!this._settingsContext) throw new Error('Workspace ainda não carregado.');
        await window.IbexSupabase.updateWorkspaceSettings({
          teamId: this._settingsContext.membership.team_id,
          name: company,
          settings: {
            currency: this._getVal('ws-currency'), timezone: this._getVal('ws-timezone'),
            date_format: this._getVal('ws-date-fmt'), fiscal_start_month: Number(this._getVal('ws-fiscal') || 1),
          },
        });
        this._state.toastSuccess('Workspace salvo!', 'As configurações foram aplicadas a toda a equipe.');
      } catch (error) {
        this._state.toastError('Não foi possível salvar', error.message || 'Verifique sua permissão de administrador.');
      } finally { button.disabled = !this._canEditWorkspace; }
    });
  }

  /* ── Pipeline ─────────────────────────────────────────────────────────── */

  _bindPipeline() {
    document.getElementById('save-stages-btn')?.addEventListener('click', async event => {
      const probabilities = {};
      document.querySelectorAll('[data-stage-id]').forEach(input => { probabilities[input.dataset.stageId] = Math.max(0, Math.min(100, Number(input.value) || 0)); });
      const button = event.currentTarget; button.disabled = true;
      try { await this._storage.updateSetting('pipeline_probabilities', probabilities); this._state.toastSuccess('Estágios salvos!', 'As probabilidades do pipeline foram atualizadas.'); }
      catch (error) { this._state.toastError('Não foi possível salvar', error.message || 'Tente novamente.'); }
      finally { button.disabled = !this._canEditWorkspace; }
    });

    document.getElementById('add-stage-btn')?.addEventListener('click', () => {
      window.location.href = 'pipeline-builder.html';
    });

    document.getElementById('save-goals-btn')?.addEventListener('click', async event => {
      const monthly = this._getVal('goal-monthly');
      const deals   = this._getVal('goal-deals');
      if (!monthly && !deals) { this._state.toastError('Campos vazios', 'Preencha ao menos uma meta.'); return; }
      const button = event.currentTarget; button.disabled = true;
      try { await this._storage.updateSetting('pipeline_goals', { monthly: Number(monthly || 0), deals: Number(deals || 0) }); this._state.toastSuccess('Metas salvas!', 'As metas do pipeline foram definidas.'); }
      catch (error) { this._state.toastError('Não foi possível salvar', error.message || 'Tente novamente.'); }
      finally { button.disabled = !this._canEditWorkspace; }
    });
  }

  /* ── Integrations ─────────────────────────────────────────────────────── */

  _bindIntegrations() {
    document.getElementById('copy-api-key-btn')?.addEventListener('click', () => {
      this._state.toastInfo('Chave não exposta', 'Credenciais administrativas não são disponibilizadas no navegador.');
    });

    document.getElementById('copy-webhook-btn')?.addEventListener('click', () => {
      this._state.toastInfo('Configure no provedor', 'Use a URL da Edge Function publicada, exibida na documentação de implantação.');
    });

    document.getElementById('save-api-keys-btn')?.addEventListener('click', () => {
      localStorage.removeItem('ibex_api_keys');
      ['api-whatsapp', 'api-rdstation', 'api-openai'].forEach(id => this._setVal(id, ''));
      this._state.toastInfo('Configuração segura', 'Cadastre as credenciais em Supabase → Edge Functions → Secrets. Elas nunca devem ser salvas nesta página.');
    });
  }

  /* ── Notifications ────────────────────────────────────────────────────── */

  _bindNotifications() {
    document.getElementById('save-notif-btn')?.addEventListener('click', async event => {
      const prefs = {};
      ['nt-assigned','nt-inactive','nt-stage-change','nt-task-due','nt-task-overdue','nt-won','nt-weekly','nt-push'].forEach(id => {
        const el = document.getElementById(id);
        if (el) prefs[id] = el.checked;
      });
      const button = event.currentTarget; button.disabled = true;
      try {
        if (prefs['nt-push'] && 'Notification' in window && Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          prefs['nt-push'] = permission === 'granted';
          const push = document.getElementById('nt-push'); if (push) push.checked = prefs['nt-push'];
        }
        if (window.IbexSupabase?.enabled) await window.IbexSupabase.setUserPreference('notifications', prefs);
        else localStorage.setItem('ibex_notif_prefs', JSON.stringify(prefs));
        this._state.toastSuccess('Preferências salvas!', 'Notificações configuradas com sucesso.');
      } catch (error) { this._state.toastError('Não foi possível salvar', error.message || 'Tente novamente.'); }
      finally { button.disabled = false; }
    });
  }

  /* ── Appearance ───────────────────────────────────────────────────────── */

  _bindAppearance() {
    /* Theme radio */
    document.querySelectorAll('[name="app-theme"]').forEach(radio => {
      radio.addEventListener('change', () => {
        this._updateThemeLabels(radio.value);
        if (radio.value === 'dark' || radio.value === 'light') {
          document.documentElement.setAttribute('data-theme', radio.value);
        } else {
          const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
        }
      });
    });

    /* Accent live preview */
    document.querySelectorAll('[name="accent"]').forEach(radio => {
      radio.addEventListener('change', () => {
        document.documentElement.style.setProperty('--color-primary', radio.value);
      });
    });

    /* Grain toggle */
    document.getElementById('toggle-grain')?.addEventListener('change', e => {
      const grain = document.querySelector('.grain-overlay');
      if (grain) grain.style.opacity = e.target.checked ? '' : '0';
    });

    /* Reduced motion */
    document.getElementById('toggle-reduced-motion')?.addEventListener('change', e => {
      ['--duration-fast','--duration-moderate','--duration-slow'].forEach(v =>
        document.documentElement.style.setProperty(v, e.target.checked ? '0ms' : '')
      );
    });

    document.getElementById('save-appearance-btn')?.addEventListener('click', () => {
      const accent = document.querySelector('[name="accent"]:checked')?.value  || '#6366f1';
      const theme  = document.querySelector('[name="app-theme"]:checked')?.value || 'dark';
      localStorage.setItem('ibex_appearance', JSON.stringify({ accent, theme }));
      this._state.toastSuccess('Aparência salva!', 'Preferências visuais gravadas.');
    });
  }

  _updateThemeLabels(activeTheme) {
    ['dark','light','system'].forEach(t => {
      const lbl = document.getElementById(`theme-${t}-lbl`);
      if (lbl) lbl.classList.toggle('selected', t === activeTheme);
    });
  }

  /* ── Data ─────────────────────────────────────────────────────────────── */

  _bindData() {
    this._renderCacheBox();
    document.getElementById('cache-save-btn')?.addEventListener('click', () => {
      try {
        const snapshot = this._storage.saveCacheSnapshot();
        this._renderCacheBox();
        this._state.toastSuccess('Cache salvo', `${snapshot.leads.length} leads e ${snapshot.tasks.length} tarefas disponíveis neste dispositivo.`);
      } catch (error) {
        this._state.toastInfo('Cache local desativado', error.message || 'Os dados permanecem protegidos no Supabase.');
      }
    });
    document.getElementById('cache-clear-btn')?.addEventListener('click', () => {
      this._storage.clearOfflineCache();
      this._renderCacheBox();
      this._state.toastInfo('Cache limpo', 'A sessão e os dados do Supabase foram preservados.');
    });

    /* JSON export */
    document.getElementById('export-json-btn')?.addEventListener('click', () => {
      const leads = this._storage.getLeads({ includeArchived: true });
      this._downloadFile(
        JSON.stringify({ leads, version: '1.0', exportedAt: new Date().toISOString() }, null, 2),
        `ibex-leads-${this._today()}.json`, 'application/json'
      );
      this._state.toastSuccess('Exportado!', `${leads.length} leads exportados em JSON.`);
    });

    /* CSV leads */
    document.getElementById('export-csv-btn')?.addEventListener('click', () => {
      const leads = this._storage.getLeads({ includeArchived: true });
      const csv   = this._buildCSV(
        ['Nome','Empresa','Cargo','E-mail','Telefone','Estágio','Valor','Origem','Responsável','Criado em'],
        leads.map(l => [l.fullName, l.company, l.role, l.email, l.phone, l.stage, l.dealValue||0, l.source, l.ownerName, (l.createdAt||'').slice(0,10)])
      );
      this._downloadFile('\uFEFF'+csv, `ibex-leads-${this._today()}.csv`, 'text/csv;charset=utf-8');
      this._state.toastSuccess('Exportado!', `${leads.length} leads exportados em CSV.`);
    });

    /* CSV activities */
    document.getElementById('export-activities-btn')?.addEventListener('click', () => {
      const acts = this._storage.getActivities();
      const csv  = this._buildCSV(
        ['Tipo','Lead','Empresa','Resultado','Duração (min)','Data'],
        acts.map(a => [a.type, a.leadName||'', a.company||'', a.outcome||'', a.duration||0, (a.createdAt||'').slice(0,10)])
      );
      this._downloadFile('\uFEFF'+csv, `ibex-activities-${this._today()}.csv`, 'text/csv;charset=utf-8');
      this._state.toastSuccess('Exportado!', `${acts.length} atividades exportadas.`);
    });

    /* CSV tasks */
    document.getElementById('export-tasks-btn')?.addEventListener('click', () => {
      const tasks = this._storage.getTasks();
      const csv   = this._buildCSV(
        ['Título','Lead','Empresa','Tipo','Prioridade','Status','Prazo','Responsável'],
        tasks.map(t => [t.title, t.leadName||'', t.company||'', t.type, t.priority, t.status, (t.dueDate||'').slice(0,10), t.ownerName||''])
      );
      this._downloadFile('\uFEFF'+csv, `ibex-tasks-${this._today()}.csv`, 'text/csv;charset=utf-8');
      this._state.toastSuccess('Exportado!', `${tasks.length} tarefas exportadas.`);
    });

    /* Import CSV */
    document.getElementById('import-csv-input')?.addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const input = e.currentTarget;
      input.disabled = true;
      const reader = new FileReader();
      reader.onload = async ev => {
        try {
          const rows = this._parseCSV(String(ev.target.result || ''));
          if (rows.length < 2) {
            throw new Error('O CSV está vazio ou não possui registros além do cabeçalho.');
          }
          const records = rows.slice(1).filter(row => row.some(value => String(value).trim())).slice(0, 500);
          let imported = 0, rejected = 0;
          for (const cols of records) {
            const [fullName, company, role, email, phone, stage, dealValue, source] = cols;
            const lead = this._normalizeImportedLead({ fullName, company, role, email, phone, stage, dealValue, source });
            if (!lead) { rejected++; continue; }
            try { await this._storage.createLead(lead); imported++; }
            catch (_) { rejected++; }
          }
          this._leads = this._storage.getLeads({ includeArchived: false });
          this._populateProfileStats();
          this._renderStorageUsage();
          if (!imported) throw new Error(`Nenhum lead foi importado. ${rejected} registro(s) inválido(s) ou rejeitado(s).`);
          const limited = rows.length - 1 > 500 ? ' Limite de 500 registros por importação aplicado.' : '';
          this._state.toastSuccess('Importação confirmada', `${imported} lead(s) salvos no banco; ${rejected} rejeitado(s).${limited}`);
        } catch(error) {
          this._state.toastError('Erro ao importar', error.message || 'Não foi possível processar o arquivo CSV.');
        } finally {
          input.disabled = false;
          input.value = '';
        }
      };
      reader.onerror = () => { input.disabled = false; input.value = ''; this._state.toastError('Erro de leitura', 'Não foi possível ler o arquivo selecionado.'); };
      reader.readAsText(file);
    });

    /* Import JSON (Backup Restore) */
    document.getElementById('import-json-input')?.addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      const input = e.currentTarget;
      input.disabled = true;
      const reader = new FileReader();
      reader.onload = async ev => {
        try {
          const data  = JSON.parse(ev.target.result);
          const leads = data?.leads;
          if (Array.isArray(leads)) {
            if (leads.length > 500) throw new Error('O backup excede o limite de 500 leads por restauração. Divida o arquivo em lotes menores.');
            const current = this._storage.getLeads({ includeArchived: true });
            const currentById = new Map(current.map(lead => [lead.id, lead]));
            let created = 0, updated = 0, rejected = 0;
            for (const raw of leads) {
              const normalized = this._normalizeImportedLead(raw);
              if (!normalized) { rejected++; continue; }
              try {
                if (raw.id && currentById.has(raw.id)) {
                  const existing = currentById.get(raw.id);
                  await this._storage.updateLead(raw.id, { ...normalized, owner: existing.owner });
                  updated++;
                } else {
                  await this._storage.createLead(normalized);
                  created++;
                }
              } catch (_) { rejected++; }
            }
            if (!created && !updated) throw new Error(`Nenhum lead foi restaurado. ${rejected} registro(s) inválido(s) ou rejeitado(s).`);
            this._leads = this._storage.getLeads({ includeArchived: false });
            this._state.toastSuccess('Backup confirmado', `${created} criado(s), ${updated} atualizado(s) e ${rejected} rejeitado(s).`);
            this._populateProfileStats();
            this._renderStorageUsage();
          } else {
            throw new Error('O JSON não contém uma lista válida no campo "leads".');
          }
        } catch(error) {
          this._state.toastError('Arquivo inválido', error.message || 'Não foi possível ler o JSON. Verifique o arquivo.');
        } finally {
          input.disabled = false;
          input.value = '';
        }
      };
      reader.onerror = () => { input.disabled = false; input.value = ''; this._state.toastError('Erro de leitura', 'Não foi possível ler o arquivo selecionado.'); };
      reader.readAsText(file);
    });
  }

  /* ── Admin & Audit (Supabase) ───────────────────────────────────────── */

  async _bindAdmin() {
    const nav = document.getElementById('settings-admin-nav');
    if (!nav || !window.IbexSupabase?.enabled) return;
    try {
      const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
      if (!context?.membership?.team_id) return;
      await window.IbexSupabase.requirePermission('audit.read', context.membership.team_id);
      this._adminContext = context;
      nav.hidden = false;
      nav.addEventListener('click', () => this._loadAdminPanel());
      document.getElementById('admin-refresh-btn')?.addEventListener('click', () => this._loadAdminPanel(true));
      document.getElementById('admin-audit-filter')?.addEventListener('change', () => this._loadAdminPanel(true));
      if (window.location.hash === '#admin') {
        nav.click();
      }
    } catch (_) {
      nav.hidden = true;
      if (window.location.hash === '#admin') window.location.hash = 'profile';
    }
  }

  async _loadAdminPanel(force = false) {
    if (!this._adminContext || this._adminLoading) return;
    this._adminLoading = true;
    const refresh = document.getElementById('admin-refresh-btn');
    if (refresh) { refresh.disabled = true; refresh.textContent = 'Atualizando…'; }
    try {
      const teamId = this._adminContext.membership.team_id;
      const action = document.getElementById('admin-audit-filter')?.value || null;
      const [overview, logs, members] = await Promise.all([
        window.IbexSupabase.getAdminOverview(teamId),
        window.IbexSupabase.getAuditLogs(teamId, { limit: 150, action }),
        window.IbexSupabase.getTeamMembers(teamId, { includeInactive: true }),
      ]);
      this._renderAdminOverview(overview);
      this._renderAuditLogs(logs, members);
      this._populateAuditFilter(logs, action);
    } catch (error) {
      const body = document.getElementById('admin-audit-body');
      if (body) body.innerHTML = `<tr><td colspan="5" class="admin-audit-empty">${this._esc(error.message || 'Não foi possível carregar a auditoria.')}</td></tr>`;
      this._state.toastError('Painel administrativo indisponível', error.message || 'Verifique a migration 014 e suas permissões.');
    } finally {
      this._adminLoading = false;
      if (refresh) { refresh.disabled = false; refresh.textContent = 'Atualizar'; }
    }
  }

  _renderAdminOverview(data) {
    const metrics = document.getElementById('admin-metrics-grid');
    const health = document.getElementById('admin-health-strip');
    if (!metrics || !health) return;
    const cards = [
      ['Colaboradores ativos', data.members_active, `${data.members_total || 0} cadastrados`],
      ['Leads ativos', data.leads_total, `${data.leads_last_30d || 0} nos últimos 30 dias`],
      ['Tarefas pendentes', data.tasks_pending, `${data.tasks_overdue || 0} atrasadas`],
      ['Automações ativas', data.automations_active, `${data.automation_jobs_waiting || 0} aguardando`],
      ['Conversas', data.inbox_threads, 'Caixa de entrada do tenant'],
      ['Eventos de auditoria', data.audit_events_24h, 'Nas últimas 24 horas'],
      ['Convites pendentes', data.invitations_pending, 'Ainda não aceitos'],
      ['Falhas de e-mail', data.email_failures_7d, 'Nos últimos 7 dias'],
    ];
    metrics.innerHTML = cards.map(([label, value, detail]) => `<article class="admin-metric-card"><span>${this._esc(label)}</span><strong>${Number(value || 0).toLocaleString('pt-BR')}</strong><small>${this._esc(detail)}</small></article>`).join('');
    const issues = Number(data.automation_errors_24h || 0) + Number(data.email_failures_7d || 0) + Number(data.tasks_overdue || 0);
    health.classList.toggle('has-warning', issues > 0);
    health.innerHTML = `<span class="admin-health-dot"></span><strong>${issues ? `${issues} ponto(s) exigem atenção` : 'Operação saudável'}</strong><span>Banco conectado · isolamento por equipe ativo · atualizado ${new Date(data.generated_at || Date.now()).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })}</span>`;
  }

  _renderAuditLogs(logs, members) {
    const body = document.getElementById('admin-audit-body');
    if (!body) return;
    const names = new Map((members || []).map(member => [member.id, member.name]));
    if (!logs.length) {
      body.innerHTML = '<tr><td colspan="5" class="admin-audit-empty">Nenhum evento encontrado para este filtro.</td></tr>';
      return;
    }
    body.innerHTML = logs.map(log => {
      const metadata = JSON.stringify(log.metadata || {});
      const actor = names.get(log.actor_id) || (log.actor_id ? `${log.actor_id.slice(0, 8)}…` : 'Sistema');
      return `<tr><td><time>${new Date(log.created_at).toLocaleString('pt-BR')}</time></td><td>${this._esc(actor)}</td><td><code>${this._esc(log.action)}</code></td><td>${this._esc(log.entity_type)}${log.entity_id ? `<small>${this._esc(log.entity_id)}</small>` : ''}</td><td><span class="admin-audit-metadata" title="${this._esc(metadata)}">${this._esc(metadata === '{}' ? '—' : metadata)}</span></td></tr>`;
    }).join('');
  }

  _populateAuditFilter(logs, selected) {
    const select = document.getElementById('admin-audit-filter');
    if (!select) return;
    const existing = new Set(Array.from(select.options).map(option => option.value));
    [...new Set(logs.map(log => log.action))].sort().forEach(action => {
      if (existing.has(action)) return;
      const option = document.createElement('option');
      option.value = action; option.textContent = action;
      select.appendChild(option);
    });
    select.value = selected || '';
  }

  _renderCacheBox() {
    const status = document.getElementById('cache-box-status');
    const save = document.getElementById('cache-save-btn');
    const clear = document.getElementById('cache-clear-btn');
    if (!status) return;
    if (window.IbexSupabase?.enabled) {
      status.textContent = 'Desativado por segurança no modo Supabase. Use as exportações JSON/CSV para backup.';
      if (save) { save.disabled = true; save.title = 'Dados de clientes não são armazenados no navegador.'; }
      if (clear) clear.disabled = true;
      return;
    }
    const info = this._storage.getCacheSnapshotInfo();
    status.textContent = info
      ? `Salvo em ${new Date(info.createdAt).toLocaleString('pt-BR')} · ${info.leads} leads · ${info.tasks} tarefas · ${info.sizeKB} KB`
      : 'Nenhum snapshot salvo. Seus dados continuam protegidos no Supabase.';
    if (clear) clear.disabled = !info;
  }

  /* ── Logout ───────────────────────────────────────────────────────────── */

  _bindLogout() {
    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      if (!await this._confirm({ title: 'Sair da conta', message: 'Tem certeza que deseja sair da sua conta?', confirmLabel: 'Sair' })) return;
      this._storage.logout();
    });
  }

  /* ── Danger zone ──────────────────────────────────────────────────────── */

  _bindDanger() {
    // BUGFIX: as 3 primeiras ações abaixo removiam chaves como 'ibex_leads'/
    // 'ibex_tasks'/'ibex_settings' — que NUNCA foram as chaves reais (o
    // storage.js de verdade usa 'ibex_ls_leads' etc., com infixo '_ls_').
    // Clicar em "Limpar Leads", "Resetar para Demo" ou "Limpar Configurações"
    // mostrava toast de sucesso, mas não apagava nenhum dado real — só o
    // botão nuclear "Apagar Tudo" funcionava de fato, por usar um filtro de
    // prefixo (startsWith('ibex_')) em vez de uma lista exata de chaves.
    // Corrigido usando window.IBEX_LS_KEYS (fonte única, exposta por
    // storage.js) em vez de strings duplicadas que já tinham divergido.
    const LSK = window.IBEX_LS_KEYS || {};

    document.getElementById('clear-leads-btn')?.addEventListener('click', async () => {
      if (!await this._confirm({ title: 'Remover dados comerciais', message: 'Todos os leads, tarefas e atividades serão removidos permanentemente. Isso não pode ser desfeito.', confirmLabel: 'Remover dados', isDanger: true })) return;
      /**
       * BUGFIX CRÍTICO (auditoria): esta ação só removia chaves do
       * localStorage (usado apenas como cache/fallback offline). Como o app
       * busca do backend primeiro em toda carga de página (ver
       * storage.js/_initStorage), os dados reais no servidor NUNCA eram
       * apagados — a próxima navegação já repopulava o localStorage com os
       * mesmos dados "removidos", vindos do backend. O usuário via "Todos
       * os leads foram apagados" mas nada de fato sumia. Agora usamos os
       * mesmos métodos deleteLead()/deleteTask() usados no resto do app,
       * que corretamente removem do backend, do cache em memória e do
       * localStorage ao mesmo tempo.
       */
      const btn = document.getElementById('clear-leads-btn');
      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Apagando…';
      try {
        const leadIds = this._storage.getLeads({ includeArchived: true }).map(l => l.id);
        const taskIds = this._storage.getTasks().map(t => t.id);
        await Promise.all([
          ...leadIds.map(id => this._storage.deleteLead(id)),
          ...taskIds.map(id => this._storage.deleteTask(id)),
        ]);
        this._leads = [];
        this._renderStorageUsage();
        this._populateProfileStats();
        this._state.toastWarn('Dados removidos', 'Todos os leads e tarefas foram apagados do sistema (incluindo o servidor).');
      } catch (err) {
        console.error('[Settings] Falha ao limpar leads/tarefas:', err);
        this._state.toastError('Falha ao apagar', 'Alguns registros podem não ter sido removidos. Tente novamente.');
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    });

    document.getElementById('reset-demo-btn')?.addEventListener('click', async () => {
      if (!await this._confirm({ title: 'Restaurar demonstração', message: 'Isso vai apagar todos os dados atuais e restaurar os dados de demonstração.', confirmLabel: 'Restaurar', isDanger: true })) return;
      /**
       * BUGFIX (auditoria): mesmo problema do botão acima — limpar só o
       * localStorage não afeta o backend, então o "reset" não resetava
       * nada de verdade com o backend online (modo padrão do app). Como o
       * backend não expõe um endpoint de re-seed, o melhor que podemos
       * fazer aqui é apagar de fato os dados atuais (leads, tarefas,
       * automações) via API antes de recarregar — a página então carrega
       * um estado vazio real em vez de reexibir os dados antigos. Um
       * endpoint de "reset para seed" no backend é a forma correta de
       * restaurar os dados de demonstração originais; documentado como
       * limitação conhecida no relatório de auditoria.
       */
      const btn = document.getElementById('reset-demo-btn');
      btn.disabled = true;
      try {
        const leadIds = this._storage.getLeads({ includeArchived: true }).map(l => l.id);
        const taskIds = this._storage.getTasks().map(t => t.id);
        const autoIds = this._storage.getAutomations().map(a => a.id);
        await Promise.all([
          ...leadIds.map(id => this._storage.deleteLead(id)),
          ...taskIds.map(id => this._storage.deleteTask(id)),
          ...autoIds.map(id => this._storage.deleteAutomation(id)),
        ]);
        [LSK.NOTIFICATIONS].filter(Boolean).forEach(k => localStorage.removeItem(k));
        this._state.toastSuccess('Dados limpos', 'Recarregando o CRM…');
      } catch (err) {
        console.error('[Settings] Falha ao resetar dados:', err);
        this._state.toastError('Falha parcial', 'Alguns dados podem não ter sido removidos.');
      } finally {
        setTimeout(() => window.location.reload(), 1200);
      }
    });

    document.getElementById('clear-settings-btn')?.addEventListener('click', async () => {
      if (!await this._confirm({ title: 'Limpar preferências', message: 'Tema, filtros e aparência serão restaurados. Os dados de leads serão mantidos.', confirmLabel: 'Limpar' })) return;
      const prefKeys = [LSK.SETTINGS, 'ibex_theme', 'ibex_leads_view', 'ibex_team_view'].filter(Boolean);
      prefKeys.forEach(k => localStorage.removeItem(k));
      this._state.toastSuccess('Cache limpo!', 'Preferências restauradas para o padrão.');
    });

    document.getElementById('delete-all-btn')?.addEventListener('click', async () => {
      if (!await this._confirm({ title: 'Apagar todos os dados', message: 'Esta ação apaga todos os dados do IBEX CRM e não pode ser desfeita.', confirmLabel: 'Continuar', isDanger: true })) return;
      if (!await this._confirm({ title: 'Confirmação final', message: 'Confirme que deseja apagar todos os dados.', confirmLabel: 'Apagar tudo', isDanger: true })) return;
      /**
       * BUGFIX (auditoria): mesmo problema — antes só limpava localStorage
       * (filtro de prefixo 'ibex'), deixando os dados reais intactos no
       * backend. Agora apaga leads/tarefas/automações via API também.
       */
      try {
        const leadIds = this._storage.getLeads({ includeArchived: true }).map(l => l.id);
        const taskIds = this._storage.getTasks().map(t => t.id);
        const autoIds = this._storage.getAutomations().map(a => a.id);
        await Promise.all([
          ...leadIds.map(id => this._storage.deleteLead(id)),
          ...taskIds.map(id => this._storage.deleteTask(id)),
          ...autoIds.map(id => this._storage.deleteAutomation(id)),
        ]);
      } catch (err) {
        console.error('[Settings] Falha ao apagar tudo:', err);
      }
      Object.keys(localStorage).filter(k => k.toLowerCase().startsWith('ibex')).forEach(k => localStorage.removeItem(k));
      this._state.toastWarn('Tudo apagado', 'Redirecionando…');
      setTimeout(() => window.location.href = 'index.html', 2000);
    });
  }

  /* ── Shell ────────────────────────────────────────────────────────────── */

  _bindShell() {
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

    document.addEventListener('keydown', e => {
      const tag = document.activeElement?.tagName;
      if (['INPUT','TEXTAREA','SELECT'].includes(tag)) return;
      if (!e.ctrlKey && !e.metaKey) {
        /* BUGFIX (auditoria): faltavam as teclas '5' (tasks) no mapa —
           mesmo problema de inconsistência já corrigido em analytics.js.
           '6' (settings) foi omitido de propósito aqui, já que é a
           própria página atual. */
        const map = { '1':'index.html','2':'pipeline.html','3':'leads.html','4':'analytics.html','5':'tasks.html' };
        if (map[e.key]) window.location.href = map[e.key];
      }
    });
  }

  /* ── Helpers ──────────────────────────────────────────────────────────── */

  _getVal(id) { return (document.getElementById(id)?.value || '').trim(); }
  _setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v; }
  _setText(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
  _esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  _today() { return new Date().toISOString().slice(0,10); }

  _downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  _buildCSV(headers, rows) {
    const esc = v => `"${String(v??'').replace(/"/g,'""')}"`;
    return [headers, ...rows].map(r => r.map(esc).join(',')).join('\n');
  }

  _parseCSV(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = clean.split(/\r?\n/, 1)[0] || '';
    const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = []; let value = ''; let quoted = false;
    for (let i = 0; i < clean.length; i++) {
      const char = clean[i];
      if (char === '"') {
        if (quoted && clean[i + 1] === '"') { value += '"'; i++; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        row.push(value.trim()); value = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && clean[i + 1] === '\n') i++;
        row.push(value.trim());
        if (row.some(cell => cell !== '')) rows.push(row);
        row = []; value = '';
      } else value += char;
    }
    row.push(value.trim());
    if (row.some(cell => cell !== '')) rows.push(row);
    return rows;
  }

  _normalizeImportedLead(raw) {
    const fullName = String(raw?.fullName || [raw?.firstName, raw?.lastName].filter(Boolean).join(' ')).trim().slice(0, 160);
    const company = String(raw?.company || '').trim().slice(0, 160);
    if (!fullName || !company) return null;
    const parts = fullName.split(/\s+/);
    const stageCandidate = String(raw.stage || 'new').trim();
    const stage = /^[a-z0-9_-]{1,80}$/i.test(stageCandidate) ? stageCandidate : 'new';
    let dealValue = raw.dealValue;
    if (typeof dealValue === 'string') {
      const value = dealValue.replace(/[^\d,.-]/g, '');
      dealValue = value.includes(',') ? Number(value.replace(/\./g, '').replace(',', '.')) : Number(value);
    }
    return {
      firstName: parts.shift() || fullName,
      lastName: parts.join(' '),
      fullName,
      company,
      role: String(raw.role || '').trim().slice(0, 120),
      email: String(raw.email || '').trim().toLowerCase().slice(0, 254),
      phone: String(raw.phone || '').trim().slice(0, 40),
      stage,
      dealValue: Number.isFinite(Number(dealValue)) ? Math.max(0, Number(dealValue)) : 0,
      source: String(raw.source || 'Importação').trim().slice(0, 120),
      segment: String(raw.segment || '').trim().slice(0, 120),
      notes: String(raw.notes || '').slice(0, 4000),
      owner: this._currentUser?.id || undefined,
      tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 30) : [],
      isArchived: Boolean(raw.isArchived),
      isStarred: Boolean(raw.isStarred),
    };
  }
}

/* ─── Bootstrap ─────────────────────────────────────────────────────────── */

window.Ibex?.register((app) => {
  window._settingsCtrl = new SettingsController(app.storage, app.state);
});
