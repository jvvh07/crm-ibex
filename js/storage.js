/**
 * IBEX CRM — IbexStorage
 * Camada de persistência via Backend API com cache síncrono para compatibilidade.
 *
 * @version 1.2.0
 */

'use strict';

const IBEX_VERSION = '1.0.0';
const API_BASE = 'http://localhost:3000/api';

/* ─ localStorage fallback keys ─────────────────────────────────────────── */
const LS_KEYS = Object.freeze({
  LEADS:         'ibex_ls_leads',
  TASKS:         'ibex_ls_tasks',
  AUTOMATIONS:   'ibex_ls_automations',
  SETTINGS:      'ibex_ls_settings',
  NOTIFICATIONS: 'ibex_ls_notifications',
  PROPOSALS:     'ibex_proposals',
  INBOX:         'ibex_inbox',
  DEALS:         'ibex_deals',
  DEAL_ACTIVITIES: 'ibex_deal_activities',
  PRODUCTS:      'ibex_products',
  PRODUCT_CATEGORIES: 'ibex_product_categories',
  INVENTORY_MOVEMENTS: 'ibex_inventory_movements',
  PRODUCT_STOCK: 'ibex_product_stock',
  PROPOSAL_ITEMS: 'ibex_proposal_items',
  SALES_GOALS:   'ibex_sales_goals',
  SAVED_VIEWS:   'ibex_saved_views',
  CLIENTS:       'ibex_clients',
  CLIENT_FOLDERS:'ibex_client_folders',
});

/**
 * BUGFIX: settings.js tinha sua PRÓPRIA lista hardcoded de chaves de
 * localStorage ('ibex_leads', 'ibex_tasks', 'ibex_settings' — sem o
 * infixo '_ls_' usado aqui de verdade) para os botões de "zona de perigo"
 * (Limpar Leads, Resetar Demo, Limpar Configurações). Como essas strings
 * nunca bateram com as chaves reais, 3 dos 4 botões removiam chaves que
 * nunca existiram — mostravam toast de sucesso, mas nenhum dado real era
 * apagado. Expor LS_KEYS aqui elimina a duplicação que causou o desvio.
 */
window.IBEX_LS_KEYS = LS_KEYS;

/**
 * MELHORIA (pós-auditoria): autenticação real no backend — todo /api/*
 * agora exige um JWT válido. Estas chaves e helpers gerenciam o token no
 * frontend: onde ele fica guardado, como é anexado às requisições, e para
 * onde mandar o usuário quando não há sessão válida.
 */
const AUTH_KEYS = Object.freeze({
  TOKEN: 'ibex_auth_token',
  USER:  'ibex_auth_user',
});
window.IBEX_AUTH_KEYS = AUTH_KEYS;

const LOGIN_PAGE = 'login.html';

function ibexGetToken() {
  try { return localStorage.getItem(AUTH_KEYS.TOKEN); } catch { return null; }
}

function ibexClearAuth() {
  try {
    localStorage.removeItem(AUTH_KEYS.TOKEN);
    localStorage.removeItem(AUTH_KEYS.USER);
  } catch {}
}

/**
 * Redireciona para o login preservando a página atual (para voltar a ela
 * depois de autenticar). Evita loop se já estivermos no próprio login.html.
 */
function ibexRedirectToLogin() {
  if (window.location.pathname.endsWith(LOGIN_PAGE)) return;
  const here = window.location.pathname.split('/').pop() || 'index.html';
  window.location.href = `${LOGIN_PAGE}?redirect=${encodeURIComponent(here)}`;
}


function lsRead(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function lsWrite(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

const STORAGE_KEYS = Object.freeze({
  VERSION:       'ibex_version',
  LEADS:         'ibex_leads',
  TASKS:         'ibex_tasks',
  SETTINGS:      'ibex_settings',
  AUTOMATIONS:   'ibex_automations',
});

const PIPELINE_STAGES = Object.freeze([
  { id: 'new',         label: 'Novo Lead',        order: 0, color: '#6366f1', probability: 10  },
  { id: 'qualified',   label: 'Qualificado',       order: 1, color: '#0ea5e9', probability: 25  },
  { id: 'proposal',    label: 'Proposta Enviada',  order: 2, color: '#f59e0b', probability: 50  },
  { id: 'negotiation', label: 'Negociação',        order: 3, color: '#8b5cf6', probability: 75  },
  { id: 'won',         label: 'Fechado (Ganho)',   order: 4, color: '#10b981', probability: 100 },
  { id: 'lost',        label: 'Fechado (Perdido)', order: 5, color: '#f43f5e', probability: 0   },
]);

const TAGS_LIBRARY = Object.freeze([
  { id: 't1', label: 'Decisor',       color: '#6366f1' },
  { id: 't2', label: 'Alta Urgência', color: '#f43f5e' },
  { id: 't3', label: 'Enterprise',    color: '#0ea5e9' },
  { id: 't4', label: 'SMB',           color: '#f59e0b' },
]);

class IbexStorage {

  constructor() {
    this._cache = {
      leads: [],
      tasks: [],
      automations: [],
      proposals: [],
      deals: [],
      dealActivities: [],
      products: [],
      productCategories: [],
      inventoryMovements: [],
      productStock: [],
      proposalItems: [],
      salesGoals: [],
      savedViews: [],
      clients: [],
      clientFolders: [],
      inbox: [],
      settings: {},
      notifications: [],
      users: [
        { id: 'u1', name: 'Alex Exemplo', role: 'Executivo de Contas Sr.', initials: 'AE', color: '#6366f1', quota: 500000 },
        { id: 'u2', name: 'Juliana Andrade', role: 'Account Executive', initials: 'JA', color: '#10b981', quota: 480000 }
      ]
    };
    this._ready = false;
    this._offlineMode = false;
    this._clientsAvailable = !window.IbexSupabase?.enabled;
    this._pendingLeadCreates = new Map();
    this._pendingClientUpserts = new Map();
    this._scopeVersion = 0;
    document.addEventListener?.('ibex:active-team-changed', event => {
      this._invalidateActiveRecords(event.detail.teamId);
      if (this._cache.currentUser) this._cache.currentUser = { ...this._cache.currentUser, teamId: event.detail.teamId };
      this._emit('ibex:active-records-updated', { contextChanged: true });
      void this._reloadActiveRecords();
    });
    document.addEventListener?.('ibex:auth-user-changed', () => {
      this._invalidateActiveRecords(null);
      this._cache.currentUser = null;
      this._emit('ibex:active-records-updated', { contextChanged: true });
    });
  }

  _invalidateActiveRecords(teamId) {
    this._activeTeamId = teamId;
    this._scopeVersion++;
    this._cache.leads = []; this._cache.clients = [];
    this._cache.automations = [];
    this._pendingLeadCreates.clear(); this._pendingClientUpserts.clear();
  }

  _assertRecordTeam(data = {}) {
    if (!window.IbexSupabase?.enabled) return;
    const teamId = this._activeTeamId || this._cache.currentUser?.teamId;
    if (!teamId || ['team_id', 'teamId'].some(key => Object.hasOwn(data, key) && data[key] !== teamId)) {
      throw new Error('O registro não pertence à equipe ativa. Não é permitido transferir registros nesta operação.');
    }
  }

  _requireActiveRecord(record) {
    if (window.IbexSupabase?.enabled && !record) throw new Error('Registro não encontrado na equipe ativa.');
    return record;
  }

  _activeRows(rows) {
    if (!window.IbexSupabase?.enabled) return rows;
    const teamId = this._activeTeamId || this._cache.currentUser?.teamId;
    return teamId ? rows.filter(row => (row.team_id || row.teamId) === teamId) : [];
  }

  _assertScope(version) {
    if (version !== this._scopeVersion) {
      const error = new Error('A equipe ou sessão mudou durante a operação. Atualize os dados antes de tentar novamente.');
      error.code = 'STALE_WORKSPACE';
      throw error;
    }
  }

  // UI operations may await enrichment or a duplicate-confirmation dialog.
  // Keep their original context until the actual write starts.
  captureActiveRecordScope() {
    const version = this._scopeVersion;
    return () => this._assertScope(version);
  }

  async _reloadActiveRecords() {
    const version = this._scopeVersion;
    try {
      const [leads, clients] = await Promise.all([
        this._api('/leads'),
        this._api('/clients').then(rows => {
          this._assertScope(version);
          this._clientsAvailable = true;
          return rows;
        }).catch(error => {
          this._assertScope(version);
          this._clientsAvailable = false;
          this._emit('ibex:write-error', { message: 'Não foi possível carregar os contatos da equipe ativa.' });
          return [];
        }),
      ]);
      this._assertScope(version);
      this._cache.leads = leads; this._cache.clients = clients;
      this._emit('ibex:active-records-updated');
    } catch (error) {
      if (version === this._scopeVersion) this._emit('ibex:write-error', { message: 'Não foi possível carregar os registros da equipe ativa.' });
    }
  }

  async _initStorage() {
    /**
     * MELHORIA (pós-auditoria): sem token salvo, nem tentamos a rede —
     * vamos direto para o login. Evita uma chamada fadada a falhar e o
     * "flash" de conteúdo protegido antes do redirecionamento.
     */
    const usingSupabase = Boolean(window.IbexSupabase?.enabled);
    const scopeVersion = this._scopeVersion;
    if (usingSupabase) this.clearOfflineCache();
    try {
      const supabaseSession = usingSupabase ? await window.IbexSupabase.getSession() : null;
      if ((!usingSupabase && !ibexGetToken()) || (usingSupabase && !supabaseSession)) {
        this._ready = true;
        ibexRedirectToLogin();
        return;
      }

      if (usingSupabase) {
        const workspaceContext = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
        if (!workspaceContext?.membership?.team_id) {
          const error = new Error('Não foi possível preparar uma equipe ativa para esta sessão.');
          error.status = 403;
          throw error;
        }
      }

      const [leads, tasks, automations, settings, meResp, proposals, inbox, deals, dealActivities, products, productCategories, inventoryMovements, productStock, proposalItems, salesGoals, savedViews, clients, clientFolders] = await Promise.all([
        this._api('/leads'),
        this._api('/tasks'),
        this._api('/automations'),
        this._api('/settings'),
        this._api('/auth/me'),
        usingSupabase
          ? this._api('/proposals').catch(error => {
              // 008 pode ainda não ter sido aplicada; não derrubar todo o CRM por um módulo isolado.
              console.warn('[IbexStorage] Propostas indisponíveis:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.PROPOSALS, [])),
        usingSupabase
          ? this._api('/inbox').catch(error => {
              console.warn('[IbexStorage] Caixa de Entrada indisponível:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.INBOX, [])),
        usingSupabase
          ? this._api('/deals').catch(error => {
              console.warn('[IbexStorage] Negociações indisponíveis:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.DEALS, [])),
        usingSupabase
          ? this._api('/deal-activities').catch(error => {
              console.warn('[IbexStorage] Histórico de negociações indisponível:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.DEAL_ACTIVITIES, [])),
        usingSupabase
          ? this._api('/products').catch(error => {
              console.warn('[IbexStorage] Catálogo indisponível:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.PRODUCTS, [])),
        usingSupabase
          ? this._api('/product-categories').catch(error => {
              console.warn('[IbexStorage] Categorias de catálogo indisponíveis:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.PRODUCT_CATEGORIES, [])),
        usingSupabase
          ? this._api('/inventory-movements').catch(error => {
              console.warn('[IbexStorage] Movimentações de estoque indisponíveis:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.INVENTORY_MOVEMENTS, [])),
        usingSupabase
          ? this._api('/product-stock-status').catch(error => {
              console.warn('[IbexStorage] Saldo de estoque indisponível:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.PRODUCT_STOCK, [])),
        usingSupabase
          ? this._api('/proposal-items').catch(error => {
              console.warn('[IbexStorage] Itens de propostas indisponíveis:', error.message);
              return [];
            })
          : Promise.resolve(lsRead(LS_KEYS.PROPOSAL_ITEMS, [])),
        usingSupabase ? this._api('/sales-goals').catch(() => []) : Promise.resolve(lsRead(LS_KEYS.SALES_GOALS, [])),
        usingSupabase ? this._api('/saved-views').catch(() => []) : Promise.resolve(lsRead(LS_KEYS.SAVED_VIEWS, [])),
        usingSupabase ? this._api('/clients').then(data => {
          this._assertScope(scopeVersion);
          this._clientsAvailable = true;
          return data;
        }).catch(error => {
          this._assertScope(scopeVersion);
          this._clientsAvailable = false;
          console.warn('[IbexStorage] Central de Clientes indisponível:', error.message);
          return [];
        }) : Promise.resolve(lsRead(LS_KEYS.CLIENTS, [])),
        usingSupabase ? this._api('/client-folders').catch(error => {
          console.warn('[IbexStorage] Pastas de clientes indisponíveis:', error.message);
          return [];
        }) : Promise.resolve(lsRead(LS_KEYS.CLIENT_FOLDERS, [])),
      ]);

      if (usingSupabase) this._assertScope(scopeVersion);
      this._cache.leads       = leads;
      /**
       * BUGFIX CRÍTICO (auditoria): createTask()/updateTask() transformam
       * dueDate (formato usado em TODO o resto do app: tasks.js, ui.js,
       * dashboard-premium.js, dashboard-widgets-extra.js, leads.js,
       * settings.js) em date+time separados antes de enviar ao backend
       * (cujo schema SQLite usa colunas `date`/`time`, não `dueDate`). Só
       * que essa transformação nunca acontecia no sentido inverso ao LER
       * as tarefas de volta — _api('/tasks') apenas repassa as linhas cruas
       * do banco. Resultado: toda tarefa recém-carregada do backend (ou
       * seja, TODA tarefa após qualquer navegação/reload, já que o app
       * busca do servidor a cada carga de página) tinha dueDate undefined.
       * Isso quebrava silenciosamente: detecção de atraso ("overdue"),
       * ordenação por vencimento, o card "Follow-ups Hoje" e "Reuniões de
       * Hoje" do Dashboard, e a exportação CSV de tarefas em Configurações
       * — todos check(avam) t.dueDate, que nunca existia de verdade.
       * Descoberto e confirmado via teste E2E real (o card de follow-ups
       * nunca aparecia mesmo com tarefa cadastrada para hoje).
       */
      this._cache.tasks = tasks.map(t => ({
        ...t,
        dueDate: t.dueDate || (t.date ? `${t.date}T${t.time || '09:00'}` : null),
      }));
      this._cache.automations = automations;
      this._cache.proposals   = proposals;
      this._cache.inbox       = inbox;
      this._cache.deals       = deals;
      this._cache.dealActivities = dealActivities;
      this._cache.products = products;
      this._cache.productCategories = productCategories;
      this._cache.inventoryMovements = inventoryMovements;
      this._cache.productStock = productStock;
      this._cache.proposalItems = proposalItems;
      this._cache.salesGoals = salesGoals;
      this._cache.savedViews = savedViews;
      this._cache.clients = clients;
      this._cache.clientFolders = clientFolders;
      this._cache.settings    = settings;
      this._cache.currentUser = meResp.user;
      this._cache.notifications = usingSupabase ? [] : lsRead(LS_KEYS.NOTIFICATIONS, []);
      this._offlineMode = false;
      this._ready = true;

      /* Dados multi-tenant do Supabase nunca são replicados em um cache
         global do navegador. Isso evita expor o tenant anterior após logout
         ou falha de rede em computadores compartilhados. */
      if (!usingSupabase) {
        lsWrite(LS_KEYS.LEADS,       leads);
        lsWrite(LS_KEYS.TASKS,       tasks);
        lsWrite(LS_KEYS.AUTOMATIONS, automations);
        lsWrite(LS_KEYS.PROPOSALS,   proposals);
        lsWrite(LS_KEYS.INBOX,       inbox);
        lsWrite(LS_KEYS.DEALS,       deals);
        lsWrite(LS_KEYS.DEAL_ACTIVITIES, dealActivities);
        lsWrite(LS_KEYS.PRODUCTS, products);
        lsWrite(LS_KEYS.PRODUCT_CATEGORIES, productCategories);
        lsWrite(LS_KEYS.INVENTORY_MOVEMENTS, inventoryMovements);
        lsWrite(LS_KEYS.PRODUCT_STOCK, productStock);
        lsWrite(LS_KEYS.PROPOSAL_ITEMS, proposalItems);
        lsWrite(LS_KEYS.SALES_GOALS, salesGoals);
        lsWrite(LS_KEYS.SAVED_VIEWS, savedViews);
        lsWrite(LS_KEYS.SETTINGS,    settings);
      }
      try { localStorage.setItem(AUTH_KEYS.USER, JSON.stringify(meResp.user)); } catch {}

      console.info('[IbexStorage] Backend sync complete. Leads:', leads.length);
    } catch (e) {
      // A previous bootstrap must not erase collections loaded for the new team.
      if (usingSupabase && scopeVersion !== this._scopeVersion) {
        if (!this._ready && this._activeTeamId) return this._initStorage();
        return;
      }
      /**
       * MELHORIA (pós-auditoria): antes, QUALQUER falha de rede — incluindo
       * um token inválido/expirado (401) — caía no mesmo fallback "modo
       * offline com cache local". Isso significava que a autenticação podia
       * ser contornada: bastava ter dados em cache de uma sessão anterior
       * para continuar vendo o CRM sem um token válido. Agora um 401 é
       * tratado como o que é — sessão inválida — e manda para o login,
       * limpando qualquer token/cache de usuário obsoleto. Falhas de rede
       * genuínas (backend fora do ar) continuam caindo no fallback offline.
       */
      if (e.status === 401) {
        ibexClearAuth();
        this._ready = true;
        ibexRedirectToLogin();
        return;
      }

      if (usingSupabase) {
        console.warn('[IbexStorage] Supabase indisponível — cache multi-tenant não será carregado por segurança.');
        this._offlineMode = true;
        this._cache.leads = [];
        this._cache.tasks = [];
        this._cache.automations = [];
        this._cache.proposals = [];
        this._cache.inbox = [];
        this._cache.deals = [];
        this._cache.dealActivities = [];
        this._cache.products = [];
        this._cache.productCategories = [];
        this._cache.inventoryMovements = [];
        this._cache.productStock = [];
        this._cache.proposalItems = [];
        this._cache.salesGoals = [];
        this._cache.savedViews = [];
        this._cache.clients = [];
        this._cache.clientFolders = [];
        this._cache.settings = {};
        this._cache.notifications = [];
        this._cache.currentUser = null;
        this._ready = true;
        this._emit('ibex:offline', { message: 'Sem conexão segura com o Supabase. Alterações estão bloqueadas.' });
        this._startReconnectPolling();
        return;
      }

      /* ── Offline fallback exclusivo do backend local legado ── */
      console.warn('[IbexStorage] Backend offline — loading from localStorage cache.');
      this._offlineMode = true;
      this._cache.leads       = lsRead(LS_KEYS.LEADS,       []);
      this._cache.tasks       = lsRead(LS_KEYS.TASKS,       []);
      this._cache.automations = lsRead(LS_KEYS.AUTOMATIONS, []);
      this._cache.proposals   = lsRead(LS_KEYS.PROPOSALS, []);
      this._cache.inbox       = lsRead(LS_KEYS.INBOX, []);
      this._cache.deals       = lsRead(LS_KEYS.DEALS, []);
      this._cache.dealActivities = lsRead(LS_KEYS.DEAL_ACTIVITIES, []);
      this._cache.products    = lsRead(LS_KEYS.PRODUCTS, []);
      this._cache.productCategories = lsRead(LS_KEYS.PRODUCT_CATEGORIES, []);
      this._cache.inventoryMovements = lsRead(LS_KEYS.INVENTORY_MOVEMENTS, []);
      this._cache.productStock = lsRead(LS_KEYS.PRODUCT_STOCK, []);
      this._cache.proposalItems = lsRead(LS_KEYS.PROPOSAL_ITEMS, []);
      this._cache.salesGoals  = lsRead(LS_KEYS.SALES_GOALS, []);
      this._cache.savedViews  = lsRead(LS_KEYS.SAVED_VIEWS, []);
      this._cache.clients     = lsRead(LS_KEYS.CLIENTS, []);
      this._cache.clientFolders = lsRead(LS_KEYS.CLIENT_FOLDERS, []);
      this._cache.settings    = lsRead(LS_KEYS.SETTINGS,    {});
      this._cache.currentUser = lsRead(AUTH_KEYS.USER, null);
      this._cache.notifications = lsRead(LS_KEYS.NOTIFICATIONS, []);
      this._ready = true;
      this._emit('ibex:offline', { message: 'Trabalhando offline — dados do cache local.' });
      /**
       * BUGFIX (auditoria/UX): o banner "Sem conexão com o servidor" era
       * criado ao detectar falha no boot, mas nada jamais o removia — nem
       * mesmo se o backend voltasse a responder, o usuário ficaria com o
       * aviso preso na tela pelo resto da sessão (só um F5 "resolvia",
       * escondendo o sintoma sem o usuário entender por quê). Agora, uma
       * vez offline, tentamos reconectar periodicamente em segundo plano;
       * ao suceder, os dados são ressincronizados e um evento 'ibex:online'
       * avisa a UI para remover o banner.
       */
      this._startReconnectPolling();
    }
  }

  _startReconnectPolling() {
    if (this._reconnectTimer) return;
    this._reconnectTimer = setInterval(async () => {
      try {
        await this._api('/settings');
        clearInterval(this._reconnectTimer);
        this._reconnectTimer = null;
        await this._initStorage();
        if (!this._offlineMode) this._emit('ibex:online', {});
      } catch {
        /* ainda offline — tenta de novo no próximo tick */
      }
    }, 15000);
  }

  async _api(path, options = {}) {
    if (window.IbexSupabase?.enabled) return this._supabaseApi(path, options);
    const url = `${API_BASE}${path}`;
    const token = ibexGetToken();
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
    if (!response.ok) {
      /* Expõe o status HTTP no erro para que quem chama (ex: _initStorage)
         consiga diferenciar "não autenticado" (401) de outras falhas
         (rede fora do ar, 500, etc.) e reagir de forma apropriada a cada
         caso — ver BUGFIX em _initStorage(). */
      const err = new Error(`API Error ${response.status}`);
      err.status = response.status;
      throw err;
    }
    return response.json();
  }

  /** Mantém os controladores atuais enquanto troca Express/SQLite por Supabase. */
  async _supabaseApi(path, options = {}) {
    const scopeVersion = this._scopeVersion;
    const db = await window.IbexSupabase.getClient();
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    if (!context?.membership?.team_id) { const e = new Error('Selecione ou crie uma equipe para acessar o CRM.'); e.status = 403; throw e; }
    const teamId = context.membership.team_id;
    const scopedEntity = /^\/(leads|clients)(\/|$)/.test(path);
    if (scopedEntity || /^\/automations(\/|$)/.test(path)) {
      this._assertScope(scopeVersion);
      if (this._activeTeamId && this._activeTeamId !== teamId) throw new Error('Contexto de equipe desatualizado.');
      this._activeTeamId = teamId;
    }
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const fail = (error) => { if (error) { const e = new Error(error.message); e.status = error.code === 'PGRST301' ? 401 : 400; throw e; } };
    function isUuid(value) {
      return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    }
    const leadFromDb = (r) => ({ ...r, teamId:r.team_id, firstName:r.first_name, lastName:r.last_name, fullName:r.full_name, legalName:r.legal_name, companyAddress:r.company_address, companyStatus:r.company_status, companyActive:r.company_active, dealValue:Number(r.deal_value || 0), closingDate:r.closing_date, heatScore:r.heat_score, owner:r.owner_id, isArchived:r.is_archived, isStarred:r.is_starred, createdAt:r.created_at, updatedAt:r.updated_at });
    const leadToDb = (l) => ({ id:l.id, team_id:teamId, first_name:l.firstName, last_name:l.lastName, full_name:l.fullName || '', role:l.role, email:l.email, phone:l.phone, company:l.company, cnpj:l.cnpj || null, legal_name:l.legalName || null, company_address:l.companyAddress || null, company_status:l.companyStatus || null, company_active:l.companyActive ?? null, segment:l.segment, deal_value:l.dealValue || 0, stage:l.stage || 'new', source:l.source, closing_date:l.closingDate || null, notes:l.notes, heat_score:l.heatScore, owner_id:isUuid(l.owner) ? l.owner : context.user.id, tags:l.tags || [], is_archived:!!l.isArchived, is_starred:!!l.isStarred });
    const taskFromDb = (r) => ({ ...r, leadId:r.lead_id, dealId:r.deal_id || null, dueDate:r.due_at, owner:r.owner_id, createdAt:r.created_at, updatedAt:r.updated_at });
    const taskToDb = (t) => ({ id:t.id, team_id:teamId, lead_id:t.leadId || null, ...(t.dealId ? { deal_id:t.dealId } : {}), title:t.title, company:t.company, type:t.type, status:t.status, priority:t.priority, due_at:t.dueDate || (t.date ? `${t.date}T${t.time || '09:00'}` : null), owner_id:t.owner || context.user.id, notes:t.notes });
    const proposalFromDb = (r) => ({ ...r, leadId:r.lead_id, dealId:r.deal_id || null, leadName:r.leads?.full_name || '', company:r.leads?.company || '', value:Number(r.value || 0), expires:r.expires_on || '', date:r.updated_at, createdAt:r.created_at, updatedAt:r.updated_at });
    const proposalToDb = (p, inserting = false) => ({ id:p.id, team_id:teamId, lead_id:p.leadId, ...(p.dealId ? { deal_id:p.dealId } : {}), title:p.title, value:Number(p.value || 0), status:p.status || 'draft', expires_on:p.expires || null, notes:p.notes || '', ...(inserting ? { created_by:context.user.id } : {}) });
    const dealFromDb = (r) => ({ ...r, leadId:r.lead_id, companyId:r.company_id, primaryContactId:r.primary_contact_id, pipelineKey:r.pipeline_key, owner:r.owner_id, amount:Number(r.amount || 0), finalAmount:r.final_amount == null ? null : Number(r.final_amount), expectedCloseDate:r.expected_close_date, lostReason:r.lost_reason, wonAt:r.won_at, lostAt:r.lost_at, priorityScore:Number(r.priority_score || 0), priorityReasons:r.priority_reasons || [], createdAt:r.created_at, updatedAt:r.updated_at });
    const dealToDb = (d) => ({ id:d.id, team_id:teamId, lead_id:d.leadId || null, company_id:d.companyId || null, primary_contact_id:d.primaryContactId || null, pipeline_key:d.pipelineKey || 'default', stage:d.stage || 'new', title:d.title, owner_id:d.owner || context.user.id, amount:Number(d.amount || 0), final_amount:d.finalAmount == null ? null : Number(d.finalAmount), expected_close_date:d.expectedCloseDate || null, status:d.status || 'open', lost_reason:d.lostReason || null, priority_score:Number(d.priorityScore || 0), priority_reasons:Array.isArray(d.priorityReasons) ? d.priorityReasons : [] });
    const dealActivityFromDb = (r) => ({ ...r, dealId:r.deal_id, actorId:r.actor_id, createdAt:r.created_at });
    const productFromDb = (r) => ({
      ...r, teamId:r.team_id, categoryId:r.category_id || null,
      unitPrice:Number(r.unit_price || 0), costPrice:Number(r.cost_price || 0),
      promotionalPrice:r.promotional_price == null ? null : Number(r.promotional_price),
      isActive:r.is_active, unitOfMeasure:r.unit_of_measure || 'UN', tracksInventory:!!r.tracks_inventory,
      allowNegativeStock:!!r.allow_negative_stock, stockMinimum:Number(r.stock_minimum || 0),
      stockMaximum:r.stock_maximum == null ? null : Number(r.stock_maximum), storageLocation:r.storage_location || '',
      imagePath:r.image_path || '', estimatedDurationMinutes:r.estimated_duration_minutes == null ? null : Number(r.estimated_duration_minutes),
      serviceExecutorId:r.service_executor_id || null, createdAt:r.created_at, updatedAt:r.updated_at,
    });
    const productToDb = (p) => ({
      id:p.id, team_id:teamId, name:p.name, sku:p.sku || null, description:p.description || '',
      kind:p.kind === 'service' ? 'service' : 'product', category_id:p.categoryId || null, barcode:p.barcode || null,
      image_path:p.imagePath || null, unit_of_measure:p.unitOfMeasure || 'UN', brand:p.brand || null,
      cost_price:Number(p.costPrice || 0), unit_price:Number(p.unitPrice || 0),
      promotional_price:p.promotionalPrice == null || p.promotionalPrice === '' ? null : Number(p.promotionalPrice),
      is_active:p.isActive !== false, tracks_inventory:p.kind === 'service' ? false : !!p.tracksInventory,
      allow_negative_stock:p.kind === 'service' ? false : !!p.allowNegativeStock,
      stock_minimum:Number(p.stockMinimum || 0), stock_maximum:p.stockMaximum == null || p.stockMaximum === '' ? null : Number(p.stockMaximum),
      storage_location:p.storageLocation || null,
      estimated_duration_minutes:p.estimatedDurationMinutes == null || p.estimatedDurationMinutes === '' ? null : Number(p.estimatedDurationMinutes),
      service_executor_id:p.serviceExecutorId || null,
    });
    const productCategoryFromDb = (r) => ({ ...r, teamId:r.team_id, createdBy:r.created_by, createdAt:r.created_at, updatedAt:r.updated_at });
    const productCategoryToDb = (category) => ({ id:category.id, team_id:teamId, created_by:context.user.id, name:category.name, description:category.description || '', color:category.color || '#6366f1', position:Number(category.position || 0) });
    const inventoryMovementFromDb = (r) => ({
      ...r, teamId:r.team_id, productId:r.product_id, movementType:r.movement_type,
      quantity:Number(r.quantity || 0), quantityDelta:Number(r.quantity_delta || 0),
      unitCost:r.unit_cost == null ? null : Number(r.unit_cost), totalCost:Number(r.total_cost || 0),
      balanceAfter:Number(r.balance_after || 0), referenceType:r.reference_type || null,
      referenceId:r.reference_id || null, reversalOfId:r.reversal_of_id || null,
      idempotencyKey:r.idempotency_key, occurredAt:r.occurred_at, createdBy:r.created_by,
      createdAt:r.created_at,
    });
    const productStockFromDb = (r) => ({
      ...r, productId:r.product_id, teamId:r.team_id, categoryId:r.category_id || null,
      unitPrice:Number(r.unit_price || 0), costPrice:Number(r.cost_price || 0),
      stockMinimum:Number(r.stock_minimum || 0),
      stockMaximum:r.stock_maximum == null ? null : Number(r.stock_maximum),
      stockQuantity:Number(r.stock_quantity || 0), stockStatus:r.stock_status || 'not_tracked',
      isActive:!!r.is_active, tracksInventory:!!r.tracks_inventory,
    });
    const salesGoalFromDb = (r) => ({ ...r, owner:r.owner_id, periodStart:r.period_start, periodEnd:r.period_end, targetAmount:Number(r.target_amount || 0), createdAt:r.created_at, updatedAt:r.updated_at });
    const salesGoalToDb = (g) => ({ id:g.id, team_id:teamId, owner_id:g.owner || null, period_start:g.periodStart, period_end:g.periodEnd, target_amount:Number(g.targetAmount || 0), label:g.label || 'Meta comercial' });
    const savedViewFromDb = (r) => ({ ...r, createdBy:r.created_by, isShared:r.is_shared, createdAt:r.created_at, updatedAt:r.updated_at });
    const savedViewToDb = (v) => ({ id:v.id, team_id:teamId, created_by:context.user.id, name:v.name, scope:v.scope, filters:v.filters || {}, is_shared:!!v.isShared });
    const clientFromDb = (r) => ({ ...r, teamId:r.team_id, sourceLeadId:r.source_lead_id, folderId:r.folder_id, owner:r.owner_id, value:Number(r.value || 0), createdAt:r.created_at, updatedAt:r.updated_at });
    const clientToDb = (client) => ({ id:client.id, team_id:teamId, source_lead_id:client.sourceLeadId || null, folder_id:client.folderId || null, name:client.name, company:client.company || '', email:client.email || null, phone:client.phone || null, cnpj:client.cnpj || null, website:client.website || null, address:client.address || null, notes:client.notes || '', owner_id:isUuid(client.owner) ? client.owner : context.user.id, value:Number(client.value || 0), status:client.status || 'active' });
    const clientFolderFromDb = (r) => ({ ...r, teamId:r.team_id, createdBy:r.created_by, createdAt:r.created_at, updatedAt:r.updated_at });
    const clientFolderToDb = (folder) => ({ id:folder.id, team_id:teamId, created_by:context.user.id, name:folder.name, description:folder.description || '', color:folder.color || '#6366f1', position:Number(folder.position || 0) });
    const id = path.split('/').pop();
    if (path === '/auth/me') return { user: { id:context.user.id, name:context.profile.full_name, email:context.user.email, role:context.membership.role, teamId:context.membership.team_id, teamName:context.membership.teams?.name || 'Minha equipe', initials:(context.profile.full_name || context.user.email).split(/\s|@/).filter(Boolean).slice(0,2).map(v => v[0]).join('').toUpperCase() } };
    if (scopedEntity) {
      const entity = path.split('/')[1];
      const collection = path === `/${entity}`;
      const fromDb = entity === 'leads' ? leadFromDb : clientFromDb;
      const toDb = entity === 'leads' ? leadToDb : clientToDb;
      this._assertRecordTeam(body);
      let query;
      if (method === 'GET') {
        query = db.from(entity).select('*').eq('team_id', teamId);
        query = collection ? query.order('updated_at', { ascending: false }) : query.eq('id', id);
      } else if (method === 'POST' && collection) {
        query = db.from(entity).insert(toDb(body)).select('*');
      } else if (!collection && ['PUT', 'PATCH', 'DELETE'].includes(method)) {
        const payload = toDb(body);
        // Team and primary key are immutable in ordinary record edits.
        delete payload.team_id;
        delete payload.id;
        query = method === 'DELETE' ? db.from(entity).delete() : db.from(entity).update(payload);
        query = query.eq('id', id).eq('team_id', teamId).select('*');
      } else {
        throw new Error('Operação inválida para o registro.');
      }
      const { data, error } = await query;
      this._assertScope(scopeVersion);
      fail(error);
      const rows = data || [];
      if (method === 'GET' && collection) return rows.map(fromDb);
      if (rows.length !== 1) throw new Error('Nenhum registro autorizado foi confirmado na equipe ativa. Atualize a lista e tente novamente.');
      return method === 'DELETE' ? { success: true } : fromDb(rows[0]);
    }
    if (path === '/tasks') { if (method === 'GET') { const {data,error} = await db.from('tasks').select('*').order('due_at'); fail(error); return data.map(taskFromDb); } const {error} = await db.from('tasks').insert(taskToDb(body)); fail(error); return {id:body.id}; }
    if (path.startsWith('/tasks/')) { const q=db.from('tasks'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(taskToDb(body)).eq('id',id); fail(r.error); return {success:true}; }
    if (path === '/proposals') { if (method === 'GET') { const {data,error}=await db.from('proposals').select('*, leads(full_name, company)').order('updated_at',{ascending:false}); fail(error); return data.map(proposalFromDb); } const {error}=await db.from('proposals').insert(proposalToDb(body,true)); fail(error); return {id:body.id}; }
    if (path.startsWith('/proposals/')) { const q=db.from('proposals'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(proposalToDb(body)).eq('id',id); fail(r.error); return {success:true}; }
    if (path === '/products') { if (method === 'GET') { const {data,error}=await db.from('products').select('*').order('name'); fail(error); return (data || []).map(productFromDb); } const {data,error}=await db.from('products').insert(productToDb(body)).select('*').single(); fail(error); return productFromDb(data); }
    if (path.startsWith('/products/')) { const q=db.from('products'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(productToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : productFromDb(r.data); }
    if (path === '/product-categories') { if (method === 'GET') { const {data,error}=await db.from('product_categories').select('*').order('position').order('name'); fail(error); return (data || []).map(productCategoryFromDb); } const {data,error}=await db.from('product_categories').insert(productCategoryToDb(body)).select('*').single(); fail(error); return productCategoryFromDb(data); }
    if (path.startsWith('/product-categories/')) { const q=db.from('product_categories'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(productCategoryToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : productCategoryFromDb(r.data); }
    if (path === '/product-stock-status') { const {data,error}=await db.from('product_stock_status').select('*').order('name'); fail(error); return (data || []).map(productStockFromDb); }
    if (path === '/inventory-movements') {
      if (method === 'GET') {
        const {data,error}=await db.from('inventory_movements').select('*').order('occurred_at',{ascending:false}).order('created_at',{ascending:false});
        fail(error);
        return (data || []).map(inventoryMovementFromDb);
      }
      const {data,error}=await db.rpc('record_inventory_movement', {
        p_team_id:teamId, p_product_id:body.productId, p_movement_type:body.movementType,
        p_quantity:Number(body.quantity), p_unit_cost:body.unitCost == null || body.unitCost === '' ? null : Number(body.unitCost),
        p_reason:body.reason || null, p_reference_type:body.referenceType || null,
        p_reference_id:body.referenceId || null, p_occurred_at:body.occurredAt || new Date().toISOString(),
        p_idempotency_key:body.idempotencyKey,
      });
      fail(error);
      return inventoryMovementFromDb(data);
    }
    if (/^\/inventory-movements\/[^/]+\/reverse$/.test(path)) {
      const movementId = path.split('/')[2];
      const {data,error}=await db.rpc('reverse_inventory_movement', {
        p_movement_id:movementId, p_reason:body.reason || '', p_idempotency_key:body.idempotencyKey,
      });
      fail(error);
      return inventoryMovementFromDb(data);
    }
    if (path === '/proposal-items') { if (method === 'GET') { const {data,error}=await db.from('proposal_items').select('*').order('created_at'); fail(error); return (data || []).map(r => ({ ...r, proposalId:r.proposal_id, productId:r.product_id, unitPrice:Number(r.unit_price || 0), discountPercent:Number(r.discount_percent || 0), lineTotal:Number(r.line_total || 0), createdAt:r.created_at, updatedAt:r.updated_at })); } const payload={id:body.id,team_id:teamId,proposal_id:body.proposalId,product_id:body.productId || null,description:body.description,quantity:Number(body.quantity),unit_price:Number(body.unitPrice),discount_percent:Number(body.discountPercent || 0)}; const {data,error}=await db.from('proposal_items').insert(payload).select('*').single(); fail(error); return {...data,proposalId:data.proposal_id,productId:data.product_id,unitPrice:Number(data.unit_price),discountPercent:Number(data.discount_percent),lineTotal:Number(data.line_total),createdAt:data.created_at,updatedAt:data.updated_at}; }
    if (path.startsWith('/proposal-items/')) { const q=db.from('proposal_items'); const payload={product_id:body.productId || null,description:body.description,quantity:Number(body.quantity),unit_price:Number(body.unitPrice),discount_percent:Number(body.discountPercent || 0)}; const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(payload).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : {...r.data,proposalId:r.data.proposal_id,productId:r.data.product_id,unitPrice:Number(r.data.unit_price),discountPercent:Number(r.data.discount_percent),lineTotal:Number(r.data.line_total),createdAt:r.data.created_at,updatedAt:r.data.updated_at}; }
    if (path === '/sales-goals') { if (method === 'GET') { const {data,error}=await db.from('sales_goals').select('*').order('period_start',{ascending:false}); fail(error); return (data || []).map(salesGoalFromDb); } const {data,error}=await db.from('sales_goals').insert(salesGoalToDb(body)).select('*').single(); fail(error); return salesGoalFromDb(data); }
    if (path.startsWith('/sales-goals/')) { const q=db.from('sales_goals'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(salesGoalToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : salesGoalFromDb(r.data); }
    if (path === '/saved-views') { if (method === 'GET') { const {data,error}=await db.from('saved_crm_views').select('*').order('updated_at',{ascending:false}); fail(error); return (data || []).map(savedViewFromDb); } const {data,error}=await db.from('saved_crm_views').insert(savedViewToDb(body)).select('*').single(); fail(error); return savedViewFromDb(data); }
    if (path.startsWith('/saved-views/')) { const q=db.from('saved_crm_views'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(savedViewToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : savedViewFromDb(r.data); }
    if (path === '/client-folders') { if (method === 'GET') { const {data,error}=await db.from('client_folders').select('*').order('position').order('created_at'); fail(error); return (data || []).map(clientFolderFromDb); } const {data,error}=await db.from('client_folders').insert(clientFolderToDb(body)).select('*').single(); fail(error); return clientFolderFromDb(data); }
    if (path.startsWith('/client-folders/')) { const q=db.from('client_folders'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(clientFolderToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : clientFolderFromDb(r.data); }
    if (path === '/deals') {
      if (method === 'GET') { const {data,error}=await db.from('deals').select('*').order('updated_at',{ascending:false}); fail(error); return (data || []).map(dealFromDb); }
      const {data,error}=await db.from('deals').insert(dealToDb(body)).select('*').single(); fail(error); return dealFromDb(data);
    }
    if (path === '/deal-activities') {
      const {data,error}=await db.from('deal_activities').select('*').order('created_at',{ascending:false}); fail(error); return (data || []).map(dealActivityFromDb);
    }
    if (/^\/deals\/[^/]+\/activities$/.test(path)) {
      const dealId=path.split('/')[2];
      if (method === 'GET') { const {data,error}=await db.from('deal_activities').select('*').eq('deal_id',dealId).order('created_at',{ascending:false}); fail(error); return (data || []).map(dealActivityFromDb); }
      const {data,error}=await db.rpc('record_deal_activity',{p_deal_id:dealId,p_type:body.type,p_body:body.body || '',p_metadata:body.metadata || {}}); fail(error); return dealActivityFromDb(data);
    }
    if (/^\/deals\/[^/]+\/move$/.test(path)) { const dealId=path.split('/')[2]; const {data,error}=await db.rpc('move_deal',{p_deal_id:dealId,p_stage:body.stage}); fail(error); return dealFromDb(data); }
    if (/^\/deals\/[^/]+\/close$/.test(path)) { const dealId=path.split('/')[2]; const {data,error}=await db.rpc('close_deal',{p_deal_id:dealId,p_outcome:body.outcome,p_reason:body.reason || null,p_final_amount:body.finalAmount ?? null}); fail(error); return dealFromDb(data); }
    if (path.startsWith('/deals/')) { const q=db.from('deals'); const r=method==='DELETE' ? await q.delete().eq('id',id) : await q.update(dealToDb(body)).eq('id',id).select('*').single(); fail(r.error); return method==='DELETE' ? {success:true} : dealFromDb(r.data); }
    if (path === '/inbox') {
      const {data:threads,error:threadError}=await db.from('inbox_threads').select('*').order('last_message_at',{ascending:false}); fail(threadError);
      if (!threads.length) return [];
      const threadIds=threads.map(thread=>thread.id);
      const [{data:messages,error:messageError},{data:reads,error:readError}]=await Promise.all([
        db.from('inbox_messages').select('*').in('thread_id',threadIds).order('created_at',{ascending:true}),
        db.from('inbox_thread_reads').select('thread_id,read_at').eq('user_id',context.user.id).in('thread_id',threadIds),
      ]); fail(messageError); fail(readError);
      const readMap=new Map((reads||[]).map(read=>[read.thread_id,read.read_at]));
      return threads.map(thread=>{const threadMessages=(messages||[]).filter(message=>message.thread_id===thread.id);const latest=threadMessages[threadMessages.length-1];const latestAt=latest?.created_at||thread.last_message_at;return {id:thread.id,leadId:thread.lead_id,name:thread.contact_name,email:thread.contact_email||'',company:thread.company||'',subject:thread.subject,channel:thread.channel,messages:threadMessages.map(message=>({id:message.id,direction:message.direction,body:message.body,senderName:message.sender_name,senderEmail:message.sender_email,deliveryStatus:message.delivery_status,deliveryError:message.delivery_error,deliveryUpdatedAt:message.delivery_updated_at,providerMessageId:message.provider_message_id,createdAt:message.created_at})),body:latest?.body||'',preview:(latest?.body||'').slice(0,110),timestamp:new Date(latestAt).getTime(),date:latestAt,unread:!readMap.get(thread.id)||new Date(readMap.get(thread.id))<new Date(latestAt),avatar:(thread.contact_name||'?').charAt(0).toUpperCase()};});
    }
    if (path === '/inbox-addresses') {
      if (method === 'GET') {
        const {data,error}=await db.from('inbox_addresses').select('id,address,label,is_active,created_at,updated_at').order('created_at',{ascending:true});
        fail(error);
        return (data||[]).map(item=>({id:item.id,address:item.address,label:item.label,isActive:item.is_active,createdAt:item.created_at,updatedAt:item.updated_at}));
      }
      const payload={team_id:teamId,address:String(body.address||'').trim().toLowerCase(),label:String(body.label||'Caixa principal').trim(),is_active:body.isActive!==false};
      if (body.id) {
        const {data,error}=await db.from('inbox_addresses').update(payload).eq('id',body.id).select('*').single();
        fail(error); return {id:data.id};
      }
      const {data,error}=await db.from('inbox_addresses').insert(payload).select('*').single();
      fail(error); return {id:data.id};
    }
    if (path.startsWith('/inbox-addresses/')) {
      const {error}=await db.from('inbox_addresses').delete().eq('id',id);
      fail(error); return {success:true};
    }
    if (path.startsWith('/inbox/')) {
      const parts=path.split('/'),threadId=parts[2],action=parts[3];
      if (action==='read') { const {error}=await db.from('inbox_thread_reads').upsert({thread_id:threadId,team_id:teamId,user_id:context.user.id,read_at:new Date().toISOString()},{onConflict:'thread_id,user_id'}); fail(error); return {success:true}; }
      if (action==='unread') { const {error}=await db.from('inbox_thread_reads').delete().eq('thread_id',threadId).eq('user_id',context.user.id); fail(error); return {success:true}; }
      if (action==='replies') { const createdAt=new Date().toISOString();const {data,error}=await db.from('inbox_messages').insert({id:body.id,team_id:teamId,thread_id:threadId,direction:'outbound',sender_user_id:context.user.id,sender_name:context.profile.full_name||context.user.email,sender_email:context.user.email,body:body.body,delivery_status:body.deliveryStatus||'internal',provider_message_id:body.providerMessageId||null}).select('*').single();fail(error);const update=await db.from('inbox_threads').update({last_message_at:createdAt}).eq('id',threadId);fail(update.error);return {id:data.id,createdAt:data.created_at}; }
    }
    if (path === '/automations' || path.startsWith('/automations/')) {
      if (method === 'GET') {
        const {data,error} = await db.from('automations').select('*').eq('team_id',teamId);
        this._assertScope(scopeVersion);
        fail(error);
        return data.map(a => ({...a, steps:a.definition?.nodes?.length ? a.definition.nodes : (a.steps || []), edges:a.definition?.edges || []}));
      }
      this._assertRecordTeam(body);
      const recipe = ['proposal_followup_v1','first_contact_v1','stale_lead_v1'].includes(body.definition?.recipe)
        ? body.definition.recipe : null;
      const firstContact = recipe === 'first_contact_v1';
      const stale = recipe === 'stale_lead_v1';
      if (recipe && body.active) {
        const {data:ready,error} = await db.rpc(stale ? 'stale_lead_ready' : firstContact ? 'first_contact_ready' : 'proposal_followup_ready');
        this._assertScope(scopeVersion);
        if (stale && (error || ready !== true)) throw new Error('Aviso de leads parados indisponível. Confira a migration 029 e o Supabase Cron.');
        if (firstContact && (error || ready !== true)) throw new Error('Primeiro contato indisponível. Confira a instalação da migration 028 antes de ativar.');
        if (error || ready !== true) throw new Error('Agendamento indisponível. Confira o Supabase Cron e a instalação do fluxo de propostas. O fluxo não foi ativado.');
      }
      const steps = body.steps || [];
      const payload = {title:body.title,active:!!body.active,steps,
        definition:{nodes:steps,edges:body.edges || [],...(recipe ? {recipe} : {})}};
      const table = db.from('automations');
      const query = method === 'POST' ? table.insert({...payload,id:body.id,team_id:teamId})
        : (method === 'DELETE' ? table.delete() : table.update({...payload,version:(body.version || 0)+1}))
          .eq('id',id).eq('team_id',teamId);
      const {data,error} = await query.select('id,team_id,version').single();
      this._assertScope(scopeVersion);
      if (stale && error?.code === '23505') throw new Error('Já existe um aviso de leads parados ativo nesta equipe.');
      if (recipe && error?.code === '23505') throw new Error(firstContact
        ? 'Já existe um fluxo de primeiro contato ativo nesta equipe.'
        : 'Já existe um follow-up de proposta ativo nesta equipe.');
      fail(error);
      if (!data?.id || data.team_id !== teamId) throw new Error('A automação não foi confirmada na equipe ativa.');
      return data;
    }
    if (path === '/settings') { const {data,error}=await db.from('team_settings').select('key,value'); fail(error); return Object.fromEntries(data.map(x=>[x.key,x.value])); }
    if (path.startsWith('/settings/')) { const {error}=await db.from('team_settings').upsert({team_id:teamId,key:id,value:body.value},{onConflict:'team_id,key'}); fail(error); return {success:true}; }
    const e=new Error(`Rota Supabase não mapeada: ${path}`); e.status=404; throw e;
  }

  /* ── Safe API wrapper: falls back gracefully in offline mode ── */
  async _safePut(path, options = {}) {
    const scopeVersion = this._scopeVersion;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    try {
      return await this._api(path, options);
    } catch (e) {
      /**
       * MELHORIA (pós-auditoria): um token expirando NO MEIO da sessão
       * (ex: usuário deixa a aba aberta por dias) fazia toda escrita
       * falhar silenciosamente — o toast de "sucesso" da ação (ex: mover
       * lead no Kanban) aparecia mesmo com a escrita real tendo sido
       * rejeitada com 401, e o usuário só descobriria ao recarregar a
       * página e ver os dados "voltarem ao normal". Agora um 401 aqui
       * também limpa a sessão e redireciona para o login imediatamente.
       */
      if (/^\/(leads|clients)(\/|$)/.test(path)) this._assertScope(scopeVersion);
      if (e.status === 401) {
        ibexClearAuth();
        ibexRedirectToLogin();
        throw e;
      }
      console.warn('[IbexStorage] Write failed:', e.message);
      this._emit('ibex:write-error', { message: 'Não foi possível salvar. Nenhuma alteração local foi confirmada.' });
      throw e;
    }
  }

  _persistLocal(key, value) {
    if (!window.IbexSupabase?.enabled) lsWrite(key, value);
  }

  _emit(eventName, detail = {}) {
    document.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true }));
  }

  _genId() {
    return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  }

  _leadCreateRequestKey(data = {}) {
    const stable = value => {
      if (Array.isArray(value)) return value.map(stable);
      if (value && typeof value === 'object') {
        return Object.keys(value).sort().reduce((normalized, key) => {
          if (!['id', 'createdAt', 'updatedAt'].includes(key)) normalized[key] = stable(value[key]);
          return normalized;
        }, {});
      }
      return value ?? null;
    };
    return JSON.stringify(stable(data));
  }

  /* ── Síncronos (Leitura do Cache) ── */

  getLeads({ includeArchived = false } = {}) {
    const leads = this._activeRows(this._cache.leads);
    return includeArchived ? leads : leads.filter(l => !l.isArchived);
  }

  getLeadById(id) {
    return this.getLeads({ includeArchived: true }).find(l => l.id === id) || null;
  }

  /**
   * Localiza um possível lead duplicado sem impor uma restrição de banco.
   * A confirmação final pertence à interface, pois contatos diferentes podem
   * compartilhar dados empresariais legítimos.
   */
  findPotentialDuplicate(candidate = {}, { excludeId = null } = {}) {
    const email = String(candidate.email || '').trim().toLowerCase();
    const phone = String(candidate.phone || '').replace(/\D/g, '');
    const cnpj = String(candidate.cnpj || '').replace(/\D/g, '');
    const comparable = {
      email,
      phone: phone.length >= 8 ? phone : '',
      cnpj: cnpj.length === 14 ? cnpj : '',
    };

    if (!comparable.email && !comparable.phone && !comparable.cnpj) return null;

    for (const lead of this.getLeads()) {
      if (lead.isArchived || lead.id === excludeId) continue;
      const matchedFields = [];
      if (comparable.email && String(lead.email || '').trim().toLowerCase() === comparable.email) matchedFields.push('email');
      if (comparable.phone && String(lead.phone || '').replace(/\D/g, '') === comparable.phone) matchedFields.push('phone');
      if (comparable.cnpj && String(lead.cnpj || '').replace(/\D/g, '') === comparable.cnpj) matchedFields.push('cnpj');
      if (matchedFields.length) return { lead, matchedFields };
    }

    return null;
  }

  getTasks() {
    return this._cache.tasks;
  }

  getSettings() {
    return this._cache.settings;
  }

  getAutomations() {
    return this._activeRows(this._cache.automations);
  }

  async reloadAutomations() {
    const version = this._scopeVersion;
    const rows = await this._api('/automations');
    this._assertScope(version);
    this._cache.automations = rows;
    return this.getAutomations();
  }

  getProposals() {
    return this._cache.proposals;
  }

  getDeals({ includeClosed = true } = {}) {
    return includeClosed ? this._cache.deals : this._cache.deals.filter(deal => deal.status === 'open' || deal.status === 'paused');
  }

  getProducts({ includeInactive = false } = {}) {
    return includeInactive ? this._cache.products : this._cache.products.filter(product => product.isActive !== false);
  }

  getProductCategories() { return this._cache.productCategories; }

  /**
   * O saldo nunca é salvo no produto: ele é derivado pelo banco a partir do
   * livro-razão imutável. Estes métodos apenas expõem o snapshot carregado
   * para a interface, sempre restrito ao time resolvido pelo Supabase.
   */
  getProductStock(productId = null) {
    if (!productId) return [...this._cache.productStock];
    return this._cache.productStock.find(item => item.productId === productId) || null;
  }

  getInventoryMovements(filters = {}) {
    const { productId, movementType, from, to } = filters;
    return this._cache.inventoryMovements.filter(movement => {
      if (productId && movement.productId !== productId) return false;
      if (movementType && movement.movementType !== movementType) return false;
      const timestamp = new Date(movement.occurredAt || movement.createdAt || 0).getTime();
      if (from && timestamp < new Date(from).getTime()) return false;
      if (to && timestamp > new Date(to).getTime()) return false;
      return true;
    });
  }

  _updateCachedProductStock(movement) {
    const index = this._cache.productStock.findIndex(item => item.productId === movement.productId);
    const product = this._cache.products.find(item => item.id === movement.productId);
    if (index < 0 || !product) return;
    const stockQuantity = Number(movement.balanceAfter || 0);
    const stockStatus = !product.isActive ? 'inactive'
      : product.kind !== 'product' || !product.tracksInventory ? 'not_tracked'
      : stockQuantity <= 0 ? 'out_of_stock'
      : stockQuantity <= Number(product.stockMinimum || 0) ? 'low_stock'
      : 'available';
    this._cache.productStock[index] = { ...this._cache.productStock[index], stockQuantity, stockStatus };
    this._persistLocal(LS_KEYS.PRODUCT_STOCK, this._cache.productStock);
  }

  async recordInventoryMovement(data) {
    const productId = String(data?.productId || '');
    const movementType = String(data?.movementType || '');
    const quantity = Number(data?.quantity);
    const unitCost = data?.unitCost == null || data.unitCost === '' ? null : Number(data.unitCost);
    const reason = String(data?.reason || '').trim();
    const allowedTypes = new Set(['purchase', 'receipt', 'customer_return', 'positive_adjustment', 'other_in', 'sale', 'internal_use', 'loss', 'supplier_return', 'negative_adjustment', 'other_out']);
    const reasonRequired = new Set(['positive_adjustment', 'negative_adjustment', 'other_in', 'other_out']);
    const product = this._cache.products.find(item => item.id === productId);

    if (!product) throw new Error('Produto não encontrado.');
    if (product.kind !== 'product' || !product.tracksInventory) throw new Error('Ative o controle de estoque neste produto antes de movimentá-lo.');
    if (!allowedTypes.has(movementType)) throw new Error('Tipo de movimentação inválido.');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Informe uma quantidade maior que zero.');
    if (unitCost !== null && (!Number.isFinite(unitCost) || unitCost < 0)) throw new Error('Informe um custo unitário válido.');
    if (reasonRequired.has(movementType) && !reason) throw new Error('Informe o motivo do ajuste de estoque.');
    if (data?.referenceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.referenceId)) throw new Error('A referência informada é inválida.');
    if (this._offlineMode || !window.IbexSupabase?.enabled) throw new Error('O controle de estoque requer conexão com o Supabase.');

    const movement = await this._safePut('/inventory-movements', {
      method: 'POST',
      body: JSON.stringify({
        productId, movementType, quantity, unitCost, reason,
        referenceType: String(data?.referenceType || '').trim() || null,
        referenceId: data?.referenceId || null,
        occurredAt: data?.occurredAt || new Date().toISOString(),
        idempotencyKey: data?.idempotencyKey || this._genId(),
      }),
    });

    const existingIndex = this._cache.inventoryMovements.findIndex(item => item.id === movement.id);
    if (existingIndex >= 0) this._cache.inventoryMovements[existingIndex] = movement;
    else this._cache.inventoryMovements.unshift(movement);
    this._persistLocal(LS_KEYS.INVENTORY_MOVEMENTS, this._cache.inventoryMovements);
    this._updateCachedProductStock(movement);
    this._emit('ibex:inventory:updated', { movement, productId });
    return movement;
  }

  async reverseInventoryMovement(id, reason, idempotencyKey = this._genId()) {
    const original = this._cache.inventoryMovements.find(item => item.id === id);
    const normalizedReason = String(reason || '').trim();
    if (!original) throw new Error('Movimentação de estoque não encontrada.');
    if (!normalizedReason) throw new Error('Informe o motivo do estorno.');
    if (original.reversalOfId) throw new Error('Não é possível estornar um estorno.');
    if (this._cache.inventoryMovements.some(item => item.reversalOfId === id)) throw new Error('Esta movimentação já foi estornada.');
    if (this._offlineMode || !window.IbexSupabase?.enabled) throw new Error('O controle de estoque requer conexão com o Supabase.');

    const reversal = await this._safePut(`/inventory-movements/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason: normalizedReason, idempotencyKey }),
    });

    const existingIndex = this._cache.inventoryMovements.findIndex(item => item.id === reversal.id);
    if (existingIndex >= 0) this._cache.inventoryMovements[existingIndex] = reversal;
    else this._cache.inventoryMovements.unshift(reversal);
    this._persistLocal(LS_KEYS.INVENTORY_MOVEMENTS, this._cache.inventoryMovements);
    this._updateCachedProductStock(reversal);
    this._emit('ibex:inventory:updated', { movement:reversal, reversalOfId:id, productId:reversal.productId });
    return reversal;
  }

  getProposalItems(proposalId) {
    return this._cache.proposalItems.filter(item => item.proposalId === proposalId);
  }

  getSalesGoals() { return this._cache.salesGoals; }

  getSavedViews(scope = null) {
    return scope ? this._cache.savedViews.filter(view => view.scope === scope) : this._cache.savedViews;
  }

  getClients({ teamId = null } = {}) {
    const clients = this._activeRows(this._cache.clients);
    return teamId ? clients.filter(client => (client.teamId || client.team_id) === teamId) : clients;
  }

  getClientById(id) {
    return this.getClients().find(client => client.id === id) || null;
  }

  getClientFolders({ teamId = null } = {}) {
    const folders = teamId ? this._cache.clientFolders.filter(folder => folder.teamId === teamId) : this._cache.clientFolders;
    return folders.slice().sort((a, b) => Number(a.position || 0) - Number(b.position || 0));
  }

  getClientFolderById(id) {
    return this._cache.clientFolders.find(folder => folder.id === id) || null;
  }

  findPotentialClientDuplicate(candidate = {}, { excludeId = null, teamId = null } = {}) {
    const email = String(candidate.email || '').trim().toLowerCase();
    const phone = String(candidate.phone || '').replace(/\D/g, '');
    const cnpj = String(candidate.cnpj || '').replace(/\D/g, '');
    const candidateTeamId = teamId || candidate.teamId || null;
    if (!email && phone.length < 8 && cnpj.length !== 14) return null;

    for (const client of this.getClients()) {
      if (client.id === excludeId || (candidateTeamId && client.teamId !== candidateTeamId)) continue;
      const matchedFields = [];
      if (email && String(client.email || '').trim().toLowerCase() === email) matchedFields.push('email');
      if (phone.length >= 8 && String(client.phone || '').replace(/\D/g, '') === phone) matchedFields.push('phone');
      if (cnpj.length === 14 && String(client.cnpj || '').replace(/\D/g, '') === cnpj) matchedFields.push('cnpj');
      if (matchedFields.length) return { client, matchedFields };
    }
    return null;
  }

  getSalesMetrics(period = {}) {
    return window.IbexSalesInsights?.calculateMetrics?.(this._cache.deals, period) || { activePipeline:0, wonRevenue:0, activeCount:0, closedCount:0, wonCount:0, winRate:0, averageCycleDays:0 };
  }

  calculateCommercialLineTotal({ quantity = 1, unitPrice = 0, discountPercent = 0 } = {}) {
    const parsedQuantity = Number(quantity);
    const parsedPrice = Number(unitPrice);
    const parsedDiscount = Number(discountPercent);
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) throw new Error('Informe uma quantidade válida.');
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) throw new Error('Informe um preço válido.');
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > 100) throw new Error('Informe um desconto entre 0% e 100%.');
    return Math.round((parsedQuantity * parsedPrice * (1 - parsedDiscount / 100)) * 100) / 100;
  }

  getDealById(id) {
    return this._cache.deals.find(deal => deal.id === id) || null;
  }

  getDealActivities(dealId) {
    return this._cache.dealActivities
      .filter(activity => activity.dealId === dealId)
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }

  replaceLocalProposals(proposals) {
    if (window.IbexSupabase?.enabled) throw new Error('Substituição local de propostas bloqueada no modo Supabase.');
    this._cache.proposals = Array.isArray(proposals) ? [...proposals] : [];
    this._persistLocal(LS_KEYS.PROPOSALS, this._cache.proposals);
    return this._cache.proposals;
  }

  getInboxThreads() {
    return this._cache.inbox;
  }

  async refreshInbox() {
    if (!window.IbexSupabase?.enabled) return this._cache.inbox;
    const threads=await this._api('/inbox');
    this._cache.inbox=Array.isArray(threads)?threads:[];
    this._persistLocal(LS_KEYS.INBOX,this._cache.inbox);
    this._emit('ibex:inbox:updated',{threads:this._cache.inbox});
    return this._cache.inbox;
  }

  replaceLocalInbox(threads) {
    if (window.IbexSupabase?.enabled) throw new Error('Substituição local da Inbox bloqueada no modo Supabase.');
    this._cache.inbox = Array.isArray(threads) ? [...threads] : [];
    this._persistLocal(LS_KEYS.INBOX, this._cache.inbox);
    return this._cache.inbox;
  }

  /* ── Assíncronos (Escrita + Sync Cache) ── */

  async createLead(data, { allowDuplicate = false } = {}) {
    const scopeVersion = this._scopeVersion;
    this._assertRecordTeam(data);
    /*
     * A criação pode chegar pelo modal, importação ou integrações. A decisão
     * visual de "salvar mesmo assim" pertence à tela, mas a proteção contra
     * uma inserção acidental precisa existir nesta camada comum.
     */
    const duplicate = this.findPotentialDuplicate(data);
    if (duplicate && !allowDuplicate) {
      const error = new Error(`Lead potencialmente duplicado: mesmo ${duplicate.matchedFields.join(', ')}.`);
      error.code = 'LEAD_DUPLICATE';
      error.duplicate = duplicate;
      throw error;
    }

    const requestKey = `${scopeVersion}:${this._leadCreateRequestKey(data)}`;
    const pending = this._pendingLeadCreates.get(requestKey);
    if (pending) return pending;

    const create = (async () => {
      const now = new Date().toISOString();
      const newLead = {
        id: this._genId(),
        firstName: '', lastName: '', fullName: '', role: '', email: '', phone: '',
        company: '', segment: '', stage: 'new', dealValue: 0, heatScore: 50,
        notes: '', isArchived: false, isStarred: false, tags: [],
        owner: 'u1', source: '', closingDate: null,
        createdAt: now, updatedAt: now,
        ...data
      };
      if (newLead.firstName && newLead.lastName && !data.fullName) {
        newLead.fullName = `${newLead.firstName} ${newLead.lastName}`.trim();
      }

      const persisted = await this._safePut('/leads', { method: 'POST', body: JSON.stringify(newLead) });
      this._assertScope(scopeVersion);
      const savedLead = persisted && typeof persisted === 'object' ? { ...newLead, ...persisted } : newLead;
      const existingIndex = this._cache.leads.findIndex(lead => lead.id === savedLead.id);
      if (existingIndex >= 0) this._cache.leads[existingIndex] = savedLead;
      else this._cache.leads.push(savedLead);
      this._persistLocal(LS_KEYS.LEADS, this._cache.leads);
      this._emit('ibex:lead:created', { lead: savedLead });
      return savedLead;
    })();

    this._pendingLeadCreates.set(requestKey, create);
    try {
      return await create;
    } finally {
      if (this._pendingLeadCreates.get(requestKey) === create) this._pendingLeadCreates.delete(requestKey);
    }
  }

  _resolveClientTeamId(data = {}) {
    return String(data.teamId || this.getCurrentUser()?.teamId || '').trim() || null;
  }

  _normalizeClient(data = {}, existing = null) {
    const now = new Date().toISOString();
    const has = key => Object.prototype.hasOwnProperty.call(data, key);
    const name = String(data.name || data.fullName || existing?.name || '').trim();
    const company = String(data.company || existing?.company || '').trim();
    if (!name && !company) throw new Error('Informe o nome ou a empresa do cliente.');
    const value = Number(data.value ?? data.dealValue ?? existing?.value ?? 0);
    if (!Number.isFinite(value) || value < 0) throw new Error('Informe um valor de cliente válido.');
    return {
      id: existing?.id || data.id || this._genId(),
      teamId: this._resolveClientTeamId(data) || existing?.teamId || null,
      sourceLeadId: has('sourceLeadId') ? data.sourceLeadId : (existing?.sourceLeadId ?? null),
      folderId: has('folderId') ? data.folderId : (existing?.folderId ?? null),
      name: name || company,
      company,
      email: String(data.email ?? existing?.email ?? '').trim(),
      phone: String(data.phone ?? existing?.phone ?? '').trim(),
      cnpj: String(data.cnpj ?? existing?.cnpj ?? '').trim(),
      website: String(data.website ?? existing?.website ?? '').trim(),
      address: String(data.address ?? existing?.address ?? '').trim(),
      notes: String(data.notes ?? existing?.notes ?? '').trim(),
      owner: data.owner ?? existing?.owner ?? null,
      value,
      status: data.status ?? existing?.status ?? 'active',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
  }

  async createClient(data = {}) {
    const scopeVersion = this._scopeVersion;
    this._assertRecordTeam(data);
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const client = this._normalizeClient(data);
    const duplicate = this.findPotentialClientDuplicate(client, { teamId: client.teamId });
    if (duplicate) throw new Error(`Cliente duplicado: mesmo ${duplicate.matchedFields.join(', ')}.`);
    const persisted = await this._safePut('/clients', { method: 'POST', body: JSON.stringify(client) });
    this._assertScope(scopeVersion);
    Object.assign(client, persisted && typeof persisted === 'object' ? persisted : {});
    this._cache.clients.unshift(client);
    this._persistLocal(LS_KEYS.CLIENTS, this._cache.clients);
    this._emit('ibex:client:created', { client });
    return client;
  }

  async updateClient(id, changes = {}) {
    const scopeVersion = this._scopeVersion;
    this._requireActiveRecord(this.getClientById(id));
    this._assertRecordTeam(changes);
    const index = this._cache.clients.findIndex(client => client.id === id);
    if (index === -1) return null;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const client = this._normalizeClient({ ...changes, id }, this._cache.clients[index]);
    const duplicate = this.findPotentialClientDuplicate(client, { excludeId: id, teamId: client.teamId });
    if (duplicate) throw new Error(`Cliente duplicado: mesmo ${duplicate.matchedFields.join(', ')}.`);
    const persisted = await this._safePut(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(client) });
    this._assertScope(scopeVersion);
    Object.assign(client, persisted && typeof persisted === 'object' ? persisted : {});
    this._cache.clients[index] = client;
    this._persistLocal(LS_KEYS.CLIENTS, this._cache.clients);
    this._emit('ibex:client:updated', { client });
    return client;
  }

  async deleteClient(id) {
    const scopeVersion = this._scopeVersion;
    if (!this._requireActiveRecord(this.getClientById(id))) return false;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    await this._safePut(`/clients/${id}`, { method: 'DELETE' });
    this._assertScope(scopeVersion);
    this._cache.clients = this._cache.clients.filter(client => client.id !== id);
    this._persistLocal(LS_KEYS.CLIENTS, this._cache.clients);
    this._emit('ibex:client:deleted', { id });
    return true;
  }

  async upsertClientFromLead(lead = {}) {
    if (!lead.id) throw new Error('Lead inválido para conversão em cliente.');
    this._assertRecordTeam(lead);
    this._requireActiveRecord(this.getLeadById(lead.id));
    const teamId = this._resolveClientTeamId(lead);
    const requestKey = `${teamId || 'active'}:${lead.id}`;
    const pending = this._pendingClientUpserts.get(requestKey);
    if (pending) return pending;
    const upsert = (async () => {
      const data = {
        teamId, sourceLeadId: lead.id, name: lead.fullName || lead.company || 'Cliente sem nome',
        company: lead.company || '', email: lead.email || '', phone: lead.phone || '', cnpj: lead.cnpj || '',
        website: lead.website || '', address: lead.companyAddress || lead.address || '', notes: lead.notes || '',
        owner: lead.owner || null, value: lead.dealValue || 0,
      };
      const sourceClient = this.getClients().find(client => client.sourceLeadId === lead.id && (!teamId || client.teamId === teamId));
      const contactClient = this.findPotentialClientDuplicate(data, { teamId })?.client;
      const existing = sourceClient || (contactClient && !contactClient.sourceLeadId ? contactClient : null);
      return existing ? this.updateClient(existing.id, data) : this.createClient(data);
    })();
    this._pendingClientUpserts.set(requestKey, upsert);
    try {
      return await upsert;
    } finally {
      if (this._pendingClientUpserts.get(requestKey) === upsert) this._pendingClientUpserts.delete(requestKey);
    }
  }

  async createClientFolder(data = {}) {
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Informe o nome da pasta.');
    const teamId = this._resolveClientTeamId(data);
    const folder = {
      id: data.id || this._genId(), teamId, name, description: String(data.description || '').trim(),
      color: String(data.color || '#6366f1'), position: Number.isFinite(Number(data.position)) ? Number(data.position) : this.getClientFolders({ teamId }).length,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    const persisted = await this._safePut('/client-folders', { method: 'POST', body: JSON.stringify(folder) });
    Object.assign(folder, persisted && typeof persisted === 'object' ? persisted : {});
    this._cache.clientFolders.push(folder);
    this._persistLocal(LS_KEYS.CLIENT_FOLDERS, this._cache.clientFolders);
    this._emit('ibex:client-folders:updated', { folder });
    return folder;
  }

  async updateClientFolder(id, changes = {}) {
    const index = this._cache.clientFolders.findIndex(folder => folder.id === id);
    if (index === -1) return null;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const existing = this._cache.clientFolders[index];
    const folder = { ...existing, ...changes, id, name: String(changes.name ?? existing.name).trim(), updatedAt: new Date().toISOString() };
    if (!folder.name) throw new Error('Informe o nome da pasta.');
    const persisted = await this._safePut(`/client-folders/${id}`, { method: 'PUT', body: JSON.stringify(folder) });
    Object.assign(folder, persisted && typeof persisted === 'object' ? persisted : {});
    this._cache.clientFolders[index] = folder;
    this._persistLocal(LS_KEYS.CLIENT_FOLDERS, this._cache.clientFolders);
    this._emit('ibex:client-folders:updated', { folder });
    return folder;
  }

  async reorderClientFolders(folderIds = [], { teamId = null } = {}) {
    if (!Array.isArray(folderIds) || new Set(folderIds).size !== folderIds.length) throw new Error('Ordem de pastas inválida.');
    const folders = this.getClientFolders({ teamId: teamId || null });
    const target = folderIds.map(id => folders.find(folder => folder.id === id));
    if (target.some(folder => !folder)) throw new Error('Uma das pastas não pertence à equipe ativa.');
    for (let position = 0; position < target.length; position += 1) {
      await this.updateClientFolder(target[position].id, { position });
    }
    return this.getClientFolders({ teamId: teamId || null });
  }

  async deleteClientFolder(id, { destinationFolderId = null } = {}) {
    const folder = this.getClientFolderById(id);
    if (!folder) return false;
    if (destinationFolderId === id) throw new Error('Escolha outra pasta de destino.');
    if (destinationFolderId) {
      const destination = this.getClientFolderById(destinationFolderId);
      if (!destination || destination.teamId !== folder.teamId) throw new Error('Pasta de destino inválida.');
    }
    const affected = this._cache.clients.filter(client => client.folderId === id && client.teamId === folder.teamId);
    for (const client of affected) await this.moveClientToFolder(client.id, destinationFolderId);
    await this._safePut(`/client-folders/${id}`, { method: 'DELETE' });
    this._cache.clientFolders = this._cache.clientFolders.filter(item => item.id !== id);
    this._persistLocal(LS_KEYS.CLIENT_FOLDERS, this._cache.clientFolders);
    this._emit('ibex:client-folders:updated', { deletedId: id, destinationFolderId });
    return true;
  }

  async moveClientToFolder(id, folderId = null) {
    const client = this.getClientById(id);
    if (!client) return null;
    if (folderId) {
      const folder = this.getClientFolderById(folderId);
      if (!folder || (client.teamId && folder.teamId !== client.teamId)) throw new Error('Pasta de clientes inválida.');
    }
    return this.updateClient(id, { folderId });
  }

  async moveClientsToFolder(ids = [], folderId = null) {
    const clientIds = [...new Set(Array.isArray(ids) ? ids.filter(Boolean) : [])];
    if (!clientIds.length) return [];
    const clients = clientIds.map(id => this.getClientById(id));
    if (clients.some(client => !client)) throw new Error('Um dos clientes selecionados não existe mais.');
    const teamId = clients[0].teamId || null;
    if (clients.some(client => (client.teamId || null) !== teamId)) throw new Error('Só é possível mover clientes da mesma equipe.');
    if (folderId) {
      const folder = this.getClientFolderById(folderId);
      if (!folder || (teamId && folder.teamId !== teamId)) throw new Error('Pasta de clientes inválida.');
    }
    const moved = [];
    for (const client of clients) {
      if (client.folderId !== folderId) moved.push(await this.moveClientToFolder(client.id, folderId));
    }
    return moved;
  }

  /* ── Negociações (núcleo CRM, compatível com Leads existentes) ─────── */

  async createDeal(data) {
    const title = String(data?.title || '').trim();
    if (!title) throw new Error('Informe o título da negociação.');
    const amount = Number(data?.amount || 0);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Informe um valor de negociação válido.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const now = new Date().toISOString();
    const deal = {
      id: this._genId(), title, leadId: null, companyId: null, primaryContactId: null,
      pipelineKey: 'default', stage: 'new', owner: this.getCurrentUser()?.id || 'u1',
      amount, finalAmount: null, expectedCloseDate: null, status: 'open', lostReason: null,
      priorityScore: 0, priorityReasons: [], createdAt: now, updatedAt: now, ...data,
    };
    if (window.IbexSupabase?.enabled) {
      const persisted = await this._safePut('/deals', { method: 'POST', body: JSON.stringify(deal) });
      Object.assign(deal, persisted);
    }
    this._cache.deals.unshift(deal);
    await this.addDealActivity(deal.id, 'created', 'Negociação criada.', {}, { skipRemote: !window.IbexSupabase?.enabled });
    this._persistLocal(LS_KEYS.DEALS, this._cache.deals);
    this._emit('ibex:deal:created', { deal });
    return deal;
  }

  async updateDeal(id, changes) {
    const index = this._cache.deals.findIndex(deal => deal.id === id);
    if (index === -1) return null;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const updated = { ...this._cache.deals[index], ...changes, id, updatedAt: new Date().toISOString() };
    if (window.IbexSupabase?.enabled) {
      const persisted = await this._safePut(`/deals/${id}`, { method: 'PUT', body: JSON.stringify(updated) });
      Object.assign(updated, persisted);
    }
    this._cache.deals[index] = updated;
    this._persistLocal(LS_KEYS.DEALS, this._cache.deals);
    this._emit('ibex:deal:updated', { deal: updated });
    return updated;
  }

  async moveDeal(id, stage) {
    const deal = this.getDealById(id);
    const nextStage = String(stage || '').trim();
    if (!deal) return null;
    if (!nextStage) throw new Error('Informe a nova etapa da negociação.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const previousStage = deal.stage;
    let updated = { ...deal, stage: nextStage, updatedAt: new Date().toISOString() };
    if (window.IbexSupabase?.enabled) updated = await this._safePut(`/deals/${id}/move`, { method: 'POST', body: JSON.stringify({ stage: nextStage }) });
    this._cache.deals[this._cache.deals.findIndex(item => item.id === id)] = updated;
    if (!window.IbexSupabase?.enabled) await this.addDealActivity(id, 'stage_changed', '', { from: previousStage, to: nextStage }, { skipRemote: true });
    this._persistLocal(LS_KEYS.DEALS, this._cache.deals);
    this._emit('ibex:deal:updated', { deal: updated, stageChanged: true });
    return updated;
  }

  async closeDeal(id, outcome, reason = '', finalAmount = null) {
    const deal = this.getDealById(id);
    if (!deal) return null;
    if (!['won', 'lost'].includes(outcome)) throw new Error('Resultado inválido para a negociação.');
    if (outcome === 'lost' && !String(reason).trim()) throw new Error('Informe o motivo da perda.');
    if (finalAmount != null && (!Number.isFinite(Number(finalAmount)) || Number(finalAmount) < 0)) throw new Error('Informe um valor final válido.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const now = new Date().toISOString();
    let updated = { ...deal, status: outcome, lostReason: outcome === 'lost' ? String(reason).trim() : null, finalAmount: finalAmount == null ? deal.amount : Number(finalAmount), wonAt: outcome === 'won' ? now : null, lostAt: outcome === 'lost' ? now : null, updatedAt: now };
    if (window.IbexSupabase?.enabled) updated = await this._safePut(`/deals/${id}/close`, { method: 'POST', body: JSON.stringify({ outcome, reason, finalAmount }) });
    this._cache.deals[this._cache.deals.findIndex(item => item.id === id)] = updated;
    if (!window.IbexSupabase?.enabled) await this.addDealActivity(id, outcome, '', { reason: updated.lostReason, finalAmount: updated.finalAmount }, { skipRemote: true });
    this._persistLocal(LS_KEYS.DEALS, this._cache.deals);
    this._emit('ibex:deal:updated', { deal: updated, closed: true });
    return updated;
  }

  async addDealActivity(dealId, type, body = '', metadata = {}, { skipRemote = false } = {}) {
    if (!this.getDealById(dealId)) throw new Error('Negociação não encontrada.');
    const activity = { id: this._genId(), dealId, actorId: this.getCurrentUser()?.id || null, type, body: String(body || ''), metadata: metadata && typeof metadata === 'object' ? metadata : {}, createdAt: new Date().toISOString() };
    if (window.IbexSupabase?.enabled && !skipRemote) {
      const persisted = await this._safePut(`/deals/${dealId}/activities`, { method: 'POST', body: JSON.stringify(activity) });
      Object.assign(activity, persisted);
    }
    this._cache.dealActivities.unshift(activity);
    this._persistLocal(LS_KEYS.DEAL_ACTIVITIES, this._cache.dealActivities);
    this._emit('ibex:deal:activity', { activity });
    return activity;
  }

  async deleteDeal(id) {
    if (!this.getDealById(id)) return false;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    if (window.IbexSupabase?.enabled) await this._safePut(`/deals/${id}`, { method: 'DELETE' });
    this._cache.deals = this._cache.deals.filter(deal => deal.id !== id);
    this._cache.dealActivities = this._cache.dealActivities.filter(activity => activity.dealId !== id);
    this._persistLocal(LS_KEYS.DEALS, this._cache.deals);
    this._persistLocal(LS_KEYS.DEAL_ACTIVITIES, this._cache.dealActivities);
    this._emit('ibex:deal:deleted', { id });
    return true;
  }

  async saveProduct(data) {
    const index = this._cache.products.findIndex(product => product.id === data?.id);
    const current = index >= 0 ? this._cache.products[index] : {};
    const source = { ...current, ...data };
    const name = String(source.name || '').trim();
    const unitPrice = Number(source.unitPrice ?? 0);
    const costPrice = Number(source.costPrice ?? 0);
    const promotionalPrice = source.promotionalPrice == null || source.promotionalPrice === '' ? null : Number(source.promotionalPrice);
    const stockMinimum = Number(source.stockMinimum ?? 0);
    const stockMaximum = source.stockMaximum == null || source.stockMaximum === '' ? null : Number(source.stockMaximum);
    const kind = source.kind === 'service' ? 'service' : 'product';
    if (!name) throw new Error('Informe o nome do produto.');
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('Informe um preço válido.');
    if (!Number.isFinite(costPrice) || costPrice < 0) throw new Error('Informe um custo válido.');
    if (promotionalPrice !== null && (!Number.isFinite(promotionalPrice) || promotionalPrice < 0)) throw new Error('Informe um preço promocional válido.');
    if (!Number.isFinite(stockMinimum) || stockMinimum < 0) throw new Error('Informe um estoque mínimo válido.');
    if (stockMaximum !== null && (!Number.isFinite(stockMaximum) || stockMaximum < stockMinimum)) throw new Error('O estoque máximo deve ser maior ou igual ao mínimo.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const now = new Date().toISOString();
    const product = {
      ...source, id:source.id || this._genId(), name, kind,
      sku:String(source.sku || '').trim(), barcode:String(source.barcode || '').trim(), brand:String(source.brand || '').trim(),
      description:String(source.description || '').trim(), unitPrice, costPrice, promotionalPrice,
      categoryId:source.categoryId || null, imagePath:String(source.imagePath || '').trim(), unitOfMeasure:String(source.unitOfMeasure || 'UN').trim().toUpperCase(),
      isActive:source.isActive !== false, tracksInventory:kind === 'product' && !!source.tracksInventory,
      allowNegativeStock:kind === 'product' && !!source.allowNegativeStock, stockMinimum, stockMaximum,
      storageLocation:String(source.storageLocation || '').trim(),
      estimatedDurationMinutes:source.estimatedDurationMinutes == null || source.estimatedDurationMinutes === '' ? null : Number(source.estimatedDurationMinutes),
      serviceExecutorId:source.serviceExecutorId || null, createdAt:index >= 0 ? current.createdAt : now, updatedAt:now,
    };
    if (product.estimatedDurationMinutes !== null && (!Number.isInteger(product.estimatedDurationMinutes) || product.estimatedDurationMinutes <= 0)) throw new Error('Informe uma duração estimada válida.');
    if (window.IbexSupabase?.enabled) {
      const path = index >= 0 ? `/products/${product.id}` : '/products';
      const persisted = await this._safePut(path, { method:index >= 0 ? 'PUT' : 'POST', body:JSON.stringify(product) });
      Object.assign(product, persisted);
    }
    if (index >= 0) this._cache.products[index] = product;
    else this._cache.products.push(product);
    this._cache.products.sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));
    this._persistLocal(LS_KEYS.PRODUCTS, this._cache.products);
    this._emit('ibex:products:updated', { product });
    return product;
  }

  async saveProductCategory(data) {
    const name = String(data?.name || '').trim();
    if (!name) throw new Error('Informe o nome da categoria.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const index = this._cache.productCategories.findIndex(category => category.id === data?.id);
    const current = index >= 0 ? this._cache.productCategories[index] : {};
    const now = new Date().toISOString();
    const category = { ...current, ...data, id:data?.id || this._genId(), name, description:String(data?.description || '').trim(), color:String(data?.color || '#6366f1'), position:Number(data?.position ?? current.position ?? this._cache.productCategories.length), createdAt:index >= 0 ? current.createdAt : now, updatedAt:now };
    if (!Number.isInteger(category.position) || category.position < 0) throw new Error('Informe uma posição válida para a categoria.');
    if (window.IbexSupabase?.enabled) {
      const path = index >= 0 ? `/product-categories/${category.id}` : '/product-categories';
      Object.assign(category, await this._safePut(path, { method:index >= 0 ? 'PUT' : 'POST', body:JSON.stringify(category) }));
    }
    if (index >= 0) this._cache.productCategories[index] = category;
    else this._cache.productCategories.push(category);
    this._cache.productCategories.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'));
    this._persistLocal(LS_KEYS.PRODUCT_CATEGORIES, this._cache.productCategories);
    this._emit('ibex:product-categories:updated', { category });
    return category;
  }

  async deleteProductCategory(id) {
    const category = this._cache.productCategories.find(item => item.id === id);
    if (!category) return false;
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    if (window.IbexSupabase?.enabled) await this._safePut(`/product-categories/${id}`, { method:'DELETE' });
    this._cache.productCategories = this._cache.productCategories.filter(item => item.id !== id);
    this._cache.products = this._cache.products.map(product => product.categoryId === id ? { ...product, categoryId:null } : product);
    this._persistLocal(LS_KEYS.PRODUCT_CATEGORIES, this._cache.productCategories);
    this._persistLocal(LS_KEYS.PRODUCTS, this._cache.products);
    this._emit('ibex:product-categories:updated', { deletedId:id });
    this._emit('ibex:products:updated', { categoryDeletedId:id });
    return true;
  }

  async deleteProduct(id) {
    if (!this._cache.products.some(product => product.id === id)) return false;
    if (this._cache.inventoryMovements.some(movement => movement.productId === id)) {
      throw new Error('Este produto possui movimentações de estoque e não pode ser excluído. Desative-o para preservar o histórico.');
    }
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    if (window.IbexSupabase?.enabled) await this._safePut(`/products/${id}`, { method:'DELETE' });
    this._cache.products = this._cache.products.filter(product => product.id !== id);
    this._persistLocal(LS_KEYS.PRODUCTS, this._cache.products);
    this._emit('ibex:products:updated', { deletedId:id });
    return true;
  }

  async saveProposalItems(proposalId, items) {
    if (!proposalId) throw new Error('Salve a proposta antes de adicionar itens.');
    if (!Array.isArray(items)) throw new Error('Itens comerciais inválidos.');
    const normalized = items.map(item => {
      const lineTotal = this.calculateCommercialLineTotal(item);
      const description = String(item.description || '').trim();
      if (!description) throw new Error('Todo item precisa de uma descrição.');
      return { ...item, id:item.id || this._genId(), proposalId, description, quantity:Number(item.quantity), unitPrice:Number(item.unitPrice), discountPercent:Number(item.discountPercent || 0), lineTotal };
    });
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const current = this.getProposalItems(proposalId);
    const nextIds = new Set(normalized.map(item => item.id));
    if (window.IbexSupabase?.enabled) {
      for (const removed of current.filter(item => !nextIds.has(item.id))) await this._safePut(`/proposal-items/${removed.id}`, { method:'DELETE' });
      for (const item of normalized) {
        const exists = current.some(existing => existing.id === item.id);
        const persisted = await this._safePut(exists ? `/proposal-items/${item.id}` : '/proposal-items', { method:exists ? 'PUT' : 'POST', body:JSON.stringify(item) });
        Object.assign(item, persisted);
      }
    }
    this._cache.proposalItems = [...this._cache.proposalItems.filter(item => item.proposalId !== proposalId), ...normalized];
    this._persistLocal(LS_KEYS.PROPOSAL_ITEMS, this._cache.proposalItems);
    this._emit('ibex:proposal-items:updated', { proposalId, items:normalized });
    return normalized;
  }

  async saveSalesGoal(data) {
    const label = String(data?.label || 'Meta comercial').trim();
    const targetAmount = Number(data?.targetAmount || 0);
    if (!data?.periodStart || !data?.periodEnd || new Date(data.periodEnd) < new Date(data.periodStart)) throw new Error('Informe um período de meta válido.');
    if (!Number.isFinite(targetAmount) || targetAmount < 0) throw new Error('Informe uma meta válida.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const index = this._cache.salesGoals.findIndex(goal => goal.id === data?.id);
    const now = new Date().toISOString();
    const goal = { id:data?.id || this._genId(), label, targetAmount, periodStart:data.periodStart, periodEnd:data.periodEnd, owner:data.owner || null, createdAt:index >= 0 ? this._cache.salesGoals[index].createdAt : now, updatedAt:now };
    if (window.IbexSupabase?.enabled) Object.assign(goal, await this._safePut(index >= 0 ? `/sales-goals/${goal.id}` : '/sales-goals', { method:index >= 0 ? 'PUT' : 'POST', body:JSON.stringify(goal) }));
    if (index >= 0) this._cache.salesGoals[index] = goal; else this._cache.salesGoals.push(goal);
    this._persistLocal(LS_KEYS.SALES_GOALS, this._cache.salesGoals); this._emit('ibex:sales-goals:updated', { goal }); return goal;
  }

  async saveView(data) {
    const name = String(data?.name || '').trim();
    const scope = String(data?.scope || '').trim();
    if (!name || !['pipeline','leads','deals','analytics'].includes(scope)) throw new Error('Informe um nome e uma área válidos para a visão.');
    if (this._offlineMode) throw new Error('Sem conexão: alterações estão bloqueadas até a sincronização ser restabelecida.');
    const index = this._cache.savedViews.findIndex(view => view.id === data?.id);
    const now = new Date().toISOString();
    const view = { id:data?.id || this._genId(), name, scope, filters:data?.filters && typeof data.filters === 'object' ? data.filters : {}, isShared:!!data?.isShared, createdAt:index >= 0 ? this._cache.savedViews[index].createdAt : now, updatedAt:now };
    if (window.IbexSupabase?.enabled) Object.assign(view, await this._safePut(index >= 0 ? `/saved-views/${view.id}` : '/saved-views', { method:index >= 0 ? 'PUT' : 'POST', body:JSON.stringify(view) }));
    if (index >= 0) this._cache.savedViews[index] = view; else this._cache.savedViews.unshift(view);
    this._persistLocal(LS_KEYS.SAVED_VIEWS, this._cache.savedViews); this._emit('ibex:saved-views:updated', { view }); return view;
  }

  async updateLead(id, changes) {
    const scopeVersion = this._scopeVersion;
    this._requireActiveRecord(this.getLeadById(id));
    this._assertRecordTeam(changes);
    const idx = this._cache.leads.findIndex(l => l.id === id);
    if (idx === -1) return null;

    const stageChanged = changes.stage && changes.stage !== this._cache.leads[idx].stage;
    const updated = { ...this._cache.leads[idx], ...changes, id, updatedAt: new Date().toISOString() };
    await this._safePut(`/leads/${id}`, { method: 'PUT', body: JSON.stringify(updated) });
    this._assertScope(scopeVersion);
    if (stageChanged && updated.stage === 'won' && this._clientsAvailable) {
      await this.upsertClientFromLead(updated);
    }
    this._assertScope(scopeVersion);
    this._cache.leads[idx] = updated;
    this._persistLocal(LS_KEYS.LEADS, this._cache.leads);
    this._emit('ibex:lead:updated', { lead: updated, stageChanged });
    return updated;
  }

  async moveLeadStage(id, stage) {
    return this.updateLead(id, { stage });
  }

  async deleteLead(id) {
    const scopeVersion = this._scopeVersion;
    this._requireActiveRecord(this.getLeadById(id));
    await this._safePut(`/leads/${id}`, { method: 'DELETE' });
    this._assertScope(scopeVersion);
    this._cache.leads = this._cache.leads.filter(l => l.id !== id);
    this._persistLocal(LS_KEYS.LEADS, this._cache.leads);
    this._emit('ibex:lead:deleted', { id });
    return true;
  }

  searchLeads(query) {
    if (!query || query.length < 2) return [];
    const q = query.toLowerCase();
    return this.getLeads()
      .filter(l => !l.isArchived && (
        (l.fullName || '').toLowerCase().includes(q) ||
        (l.company  || '').toLowerCase().includes(q) ||
        (l.email    || '').toLowerCase().includes(q) ||
        (l.segment  || '').toLowerCase().includes(q)
      ))
      .slice(0, 8);
  }

  async createTask(data) {
    const now = new Date().toISOString();
    const newTask = {
      id: this._genId(),
      status: 'pending',
      priority: 'medium',
      createdAt: now,
      updatedAt: now,
      dueDate: null,
      leadId: null,
      company: '',
      owner: 'u1',
      notes: '',
      type: 'follow_up',
      ...data
    };
    /* Map dueDate → date+time for backend schema */
    const backendTask = {
      ...newTask,
      date: newTask.dueDate ? newTask.dueDate.split('T')[0] : null,
      time: newTask.dueDate ? (newTask.dueDate.split('T')[1] || '09:00') : null,
    };
    await this._safePut('/tasks', { method: 'POST', body: JSON.stringify(backendTask) });
    this._cache.tasks.push(newTask);
    this._persistLocal(LS_KEYS.TASKS, this._cache.tasks);
    this._emit('ibex:task:created', { task: newTask });
    return newTask;
  }

  async updateTask(id, changes) {
    const idx = this._cache.tasks.findIndex(t => t.id === id);
    if (idx === -1) return null;
    const updated = { ...this._cache.tasks[idx], ...changes, id, updatedAt: new Date().toISOString() };
    const backendTask = { ...updated, date: updated.dueDate?.split('T')[0], time: updated.dueDate?.split('T')[1] || '09:00' };
    await this._safePut(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(backendTask) });
    this._cache.tasks[idx] = updated;
    this._persistLocal(LS_KEYS.TASKS, this._cache.tasks);
    this._emit('ibex:task:updated', { task: updated });
    return updated;
  }

  async completeTask(id) {
    return this.updateTask(id, { status: 'done', updatedAt: new Date().toISOString() });
  }

  async deleteTask(id) {
    const task = this._cache.tasks.find(t => t.id === id);
    if (!task) return false;
    await this._safePut(`/tasks/${id}`, { method: 'DELETE' });
    this._cache.tasks = this._cache.tasks.filter(t => t.id !== id);
    this._persistLocal(LS_KEYS.TASKS, this._cache.tasks);
    this._emit('ibex:task:deleted', { id });
    return true;
  }

  async saveProposal(data) {
    const now = new Date().toISOString();
    const idx = this._cache.proposals.findIndex(proposal => proposal.id === data.id);
    const existing = idx >= 0 ? this._cache.proposals[idx] : null;
    const proposal = {
      id: data.id || this._genId(),
      status: 'draft', value: 0, expires: '', notes: '',
      createdAt: existing?.createdAt || now,
      ...existing,
      ...data,
      date: now,
      updatedAt: now,
    };

    if (window.IbexSupabase?.enabled) {
      const path = existing ? `/proposals/${proposal.id}` : '/proposals';
      await this._safePut(path, { method: existing ? 'PUT' : 'POST', body: JSON.stringify(proposal) });
    }

    if (idx >= 0) this._cache.proposals[idx] = proposal;
    else this._cache.proposals.unshift(proposal);
    this._persistLocal(LS_KEYS.PROPOSALS, this._cache.proposals);
    this._emit('ibex:proposals:updated', { proposal });
    return proposal;
  }

  async deleteProposal(id) {
    const exists = this._cache.proposals.some(proposal => proposal.id === id);
    if (!exists) return false;
    if (window.IbexSupabase?.enabled) {
      await this._safePut(`/proposals/${id}`, { method: 'DELETE' });
    }
    this._cache.proposals = this._cache.proposals.filter(proposal => proposal.id !== id);
    this._persistLocal(LS_KEYS.PROPOSALS, this._cache.proposals);
    this._emit('ibex:proposals:updated', { deletedId: id });
    return true;
  }

  async setInboxThreadRead(id, isRead = true) {
    const thread = this._cache.inbox.find(item => item.id === id);
    if (!thread) return null;
    if (window.IbexSupabase?.enabled) {
      await this._safePut(`/inbox/${id}/${isRead ? 'read' : 'unread'}`, { method: isRead ? 'PUT' : 'DELETE' });
    }
    thread.unread = !isRead;
    this._persistLocal(LS_KEYS.INBOX, this._cache.inbox);
    this._emit('ibex:inbox:updated', { thread });
    return thread;
  }

  async sendInboxReply(threadId, body) {
    const thread = this._cache.inbox.find(item => item.id === threadId);
    if (!thread) throw new Error('Conversa não encontrada.');
    const message = { id:this._genId(), direction:'outbound', body:String(body||'').trim(), senderName:this.getCurrentUser()?.name || 'Você', senderEmail:this.getCurrentUser()?.email || '', deliveryStatus:'internal', providerMessageId:null, createdAt:new Date().toISOString() };
    if (!message.body) throw new Error('A mensagem não pode estar vazia.');
    if (window.IbexSupabase?.enabled) {
      if (thread.channel === 'email') {
        if (!thread.leadId) throw new Error('Esta conversa não está associada a um Lead; o e-mail não pode ser enviado com segurança.');
        const subject = /^re:/i.test(thread.subject || '') ? thread.subject : `Re: ${thread.subject || 'Contato comercial'}`;
        const sent = await window.IbexSupabase.sendFollowUpEmail({ leadId:thread.leadId, subject, message:message.body, idempotencyKey:`inbox-${threadId}-${message.id}` });
        message.deliveryStatus = 'sent';
        message.providerMessageId = sent.messageId || null;
      }
      const response=await this._safePut(`/inbox/${threadId}/replies`, { method:'POST', body:JSON.stringify(message) });
      message.createdAt=response.createdAt||message.createdAt;
    }
    thread.messages=Array.isArray(thread.messages)?thread.messages:[];
    thread.messages.push(message);
    thread.body=message.body; thread.preview=message.body.slice(0,110); thread.timestamp=new Date(message.createdAt).getTime(); thread.date=message.createdAt; thread.unread=false;
    this._cache.inbox.sort((a,b)=>(b.timestamp||0)-(a.timestamp||0));
    this._persistLocal(LS_KEYS.INBOX,this._cache.inbox);
    this._emit('ibex:inbox:updated',{thread,message});
    return message;
  }

  async getInboxAddresses() {
    if (!window.IbexSupabase?.enabled) return [];
    return this._api('/inbox-addresses');
  }

  async saveInboxAddress(data) {
    if (!window.IbexSupabase?.enabled) throw new Error('A caixa receptora requer o Supabase ativo.');
    const address=String(data?.address||'').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error('Informe um endereço de e-mail válido.');
    return this._safePut('/inbox-addresses',{method:'POST',body:JSON.stringify({...data,address})});
  }

  async deleteInboxAddress(id) {
    if (!id) return false;
    if (!window.IbexSupabase?.enabled) throw new Error('A caixa receptora requer o Supabase ativo.');
    await this._safePut(`/inbox-addresses/${id}`,{method:'DELETE'});
    return true;
  }

  logActivity(data) {
    /* Activities are derived from leads/tasks in getActivities() — this is a hook for future persistence */
    const activity = {
      id: this._genId(),
      time: new Date().toISOString(),
      owner: 'Você',
      ...data,
    };
    this._emit('ibex:activity:logged', { activity });
    return activity;
  }

  async updateSetting(key, value) {
    await this._safePut(`/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) });
    this._cache.settings[key] = value;
    this._persistLocal(LS_KEYS.SETTINGS, this._cache.settings);
    /* Emit with full settings object so listeners can access any key */
    this._emit('ibex:settings:updated', { key, value, settings: { ...this._cache.settings } });
  }

  /**
   * BUGFIX (relatado pelo usuário: "automação não funciona direito").
   * Causa raiz confirmada: isNew checava `wf.id.startsWith('new-')`, mas
   * NENHUM lugar do código gera IDs com esse prefixo — tanto os workflows
   * de seed quanto os criados via "+ Nova Automação" usam `'wf-' + Date.now()`.
   * Resultado: isNew era SEMPRE false, então TODO save (inclusive o
   * primeiríssimo, dos dados de seed) caía no ramo de "atualizar existente",
   * que faz `findIndex` num cache ainda vazio, recebe -1, e o guard
   * `if (idx !== -1)` silenciosamente pula o push — o workflow nunca
   * entrava de fato no cache nem no localStorage, mas a UI mostrava
   * "Salvo com sucesso" mesmo assim (falso positivo). Fix: detecta "é novo"
   * checando se o ID já existe no cache, não por convenção de prefixo.
   */
  async saveAutomation(wf) {
    const idx = this._cache.automations.findIndex(a => a.id === wf.id);
    const isNew = idx === -1;

    if (!wf.id) wf.id = this._genId();

    const version = this._scopeVersion;
    const saved = await this._safePut(isNew ? '/automations' : `/automations/${wf.id}`, {
      method:isNew ? 'POST' : 'PUT', body:JSON.stringify(wf)
    });
    this._assertScope(version);
    if (window.IbexSupabase?.enabled) Object.assign(wf, saved);
    if (isNew) this._cache.automations.push(wf);
    else this._cache.automations[idx] = wf;
    this._persistLocal(LS_KEYS.AUTOMATIONS, this._cache.automations);
    this._emit('ibex:automations:updated', { automation: wf });
    return wf;
  }

  /**
   * BUGFIX: não existia NENHUM método de exclusão de automação no storage.
   * js/automations.js's _handleDelete() só removia do array local do
   * controller (com um comentário admitindo a implementação incompleta:
   * "hope storage handles it or we re-sync") — a automação "excluída"
   * reaparecia sempre que a página recarregava, porque o cache real e o
   * localStorage nunca perdiam o registro.
   */
  async deleteAutomation(id) {
    await this._safePut(`/automations/${id}`, { method: 'DELETE' });
    this._cache.automations = this._cache.automations.filter(a => a.id !== id);
    this._persistLocal(LS_KEYS.AUTOMATIONS, this._cache.automations);
    this._emit('ibex:automations:updated', { deletedId: id });
    return true;
  }

  /* ── Notificações ───────────────────────────────────────────────────── */

  getNotifications() { return this._cache.notifications; }

  addNotification(notif) {
    const n = { id: this._genId(), read: false, time: new Date().toISOString(), ...notif };
    this._cache.notifications.unshift(n);
    if (this._cache.notifications.length > 50) this._cache.notifications.length = 50;
    this._persistLocal(LS_KEYS.NOTIFICATIONS, this._cache.notifications);
    this._emit('ibex:notification:added', { notification: n });
    return n;
  }

  markNotificationRead(id) {
    const n = this._cache.notifications.find(n => n.id === id);
    if (n) n.read = true;
    this._persistLocal(LS_KEYS.NOTIFICATIONS, this._cache.notifications);
    this._emit('ibex:notification:read', {});
  }

  markAllNotificationsRead() {
    this._cache.notifications.forEach(n => n.read = true);
    this._persistLocal(LS_KEYS.NOTIFICATIONS, this._cache.notifications);
    this._emit('ibex:notification:read', {});
  }

  /* ── Outros ── */
  getPipelineStages() {
    // Se o usuário customizou o pipeline padrão no Pipeline Builder
    // (pipeline-builder.html), refletir essa customização aqui, mantendo
    // o comportamento original intacto quando nada foi customizado ainda.
    try {
      const storageKey = this.getPipelineStorageKey();
      const raw = storageKey ? localStorage.getItem(storageKey) : null;
      if (raw) {
        const pipelines = JSON.parse(raw);
        const defaultPl = pipelines.find(p => p.isDefault) || pipelines[0];
        if (defaultPl && Array.isArray(defaultPl.stages) && defaultPl.stages.length > 0) {
          return defaultPl.stages
            .slice()
            .sort((a, b) => a.order - b.order)
            .map(s => ({ id: s.id, label: s.label, order: s.order, color: s.color, probability: s.probability }));
        }
      }
    } catch { /* localStorage indisponível ou dado corrompido — usar fallback */ }
    return PIPELINE_STAGES;
  }

  /**
   * A configuração visual do pipeline permanece local até existir um schema
   * remoto aprovado. Com Supabase ativo, a chave é isolada pela equipe para
   * que um navegador compartilhado nunca reutilize estágios de outro tenant.
   */
  getPipelineStorageKey() {
    if (!window.IbexSupabase?.enabled) return 'ibex_pipelines_v1';
    const teamId = String(this._cache.currentUser?.teamId || '').trim();
    return teamId ? `ibex_pipelines_v1:${teamId}` : null;
  }
  /**
   * BUGFIX (auditoria de integração — mesma classe do bug já corrigido em
   * getPipelineStages()): team.js mantinha seu próprio roster de
   * colaboradores em localStorage ('ibex_team_v1'), completamente
   * desconectado deste getUsers(). Resultado prático: adicionar alguém na
   * tela de Equipe nunca fazia essa pessoa aparecer como responsável
   * selecionável em Leads, Pipeline ou Tarefas — a feature era uma ilha.
   * Aqui, se o roster de Equipe existir, ele passa a ser a fonte real;
   * caso contrário, cai no array estático original (mantendo o
   * comportamento anterior intacto).
   */

  /**
   * BUGFIX: window.ibexReset() e window.ibexStorageInfo() (helpers de
   * console para desenvolvedores, em app.js) chamavam storage.reset() e
   * storage.getStorageInfo(), que nunca existiram nesta classe — qualquer
   * um que rodasse esses helpers no console recebia TypeError. Baixa
   * gravidade (não afeta usuário final, só quem mexe direto no console),
   * mas corrigido já que a causa raiz é a mesma classe de bug encontrada
   * em inbox.js/tasks.js: código chamando um método que nunca existiu.
   *
   * Varre por PREFIXO ('ibex') em vez de uma lista fixa de chaves — o
   * projeto já acumulou bem mais chaves de localStorage do que as 5 em
   * LS_KEYS (equipe, pipelines customizados, temas, permissões, etc.),
   * então uma lista hardcoded ficaria desatualizada a cada nova feature.
   */
  reset() {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.toLowerCase().startsWith('ibex')) keysToRemove.push(key);
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
    return keysToRemove.length;
  }

  getStorageInfo() {
    const breakdown = [];
    let totalBytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.toLowerCase().startsWith('ibex')) continue;
      const value = localStorage.getItem(key) || '';
      const bytes = new Blob([value]).size;
      totalBytes += bytes;
      breakdown.push({ key, kb: (bytes / 1024).toFixed(2) });
    }
    breakdown.sort((a, b) => Number(b.kb) - Number(a.kb));
    return { breakdown, totalKB: (totalBytes / 1024).toFixed(2) };
  }

  saveCacheSnapshot() {
    if (window.IbexSupabase?.enabled) {
      throw new Error('Snapshots locais com dados de clientes são desativados no modo Supabase por segurança.');
    }
    const snapshot = { createdAt: new Date().toISOString(), leads: this.getLeads({ includeArchived: true }), tasks: this._cache.tasks, deals: this._cache.deals, products: this._cache.products, automations: this._cache.automations, settings: this._cache.settings };
    localStorage.setItem('ibex_cache_snapshot_v1', JSON.stringify(snapshot));
    return snapshot;
  }

  getCacheSnapshotInfo() {
    if (window.IbexSupabase?.enabled) return null;
    try {
      const raw = localStorage.getItem('ibex_cache_snapshot_v1');
      if (!raw) return null;
      const snapshot = JSON.parse(raw);
      return { createdAt: snapshot.createdAt, sizeKB: (new Blob([raw]).size / 1024).toFixed(1), leads: snapshot.leads?.length || 0, tasks: snapshot.tasks?.length || 0 };
    } catch { return null; }
  }

  clearOfflineCache() {
    [LS_KEYS.LEADS, LS_KEYS.TASKS, LS_KEYS.DEALS, LS_KEYS.DEAL_ACTIVITIES, LS_KEYS.PRODUCTS, LS_KEYS.PRODUCT_CATEGORIES, LS_KEYS.INVENTORY_MOVEMENTS, LS_KEYS.PRODUCT_STOCK, LS_KEYS.PROPOSAL_ITEMS, LS_KEYS.SALES_GOALS, LS_KEYS.SAVED_VIEWS, LS_KEYS.CLIENTS, LS_KEYS.CLIENT_FOLDERS, LS_KEYS.AUTOMATIONS, LS_KEYS.SETTINGS, LS_KEYS.NOTIFICATIONS,
      'ibex_cache_snapshot_v1', 'ibex_inbox', 'ibex_proposals', 'ibex_team_v1',
      'ibex_pipelines_v1', 'ibex_roles_matrix', 'ibex_integrations_v1', 'ibex_api_keys']
      .forEach(key => localStorage.removeItem(key));
    Object.keys(localStorage).filter(key => key.startsWith('ibex_integ_logs_')).forEach(key => localStorage.removeItem(key));
  }

  getUsers() {
    try {
      const raw = localStorage.getItem('ibex_team_v1');
      if (raw) {
        const members = JSON.parse(raw);
        if (Array.isArray(members) && members.length > 0) {
          return members
            .filter(m => m.status !== 'inactive') // inativos não devem virar responsáveis novos
            .map(m => ({
              id: m.id,
              name: m.name,
              role: m.role,
              initials: window.getInitials ? window.getInitials(m.name) : (m.name || '').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase(),
              color: window.getAvatarColor ? window.getAvatarColor(m.name) : '#6366f1',
              quota: m.quota || 0,
            }));
        }
      }
    } catch { /* localStorage indisponível ou dado corrompido — usa fallback abaixo */ }
    return this._cache.users;
  }
  getTags() { return TAGS_LIBRARY; }
  getMetrics() {
    const months = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthLabel = d.toLocaleString('pt-BR', { month: 'short' }).replace('.', '');
      months.push({
        label: monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1) + ' ' + d.getFullYear(),
        year: d.getFullYear(),
        month: d.getMonth()
      });
    }

    const wonLeads = this.getLeads().filter(l => l.stage === 'won');

    return months.map(m => {
      const leadsInMonth = wonLeads.filter(l => {
        const d = new Date(l.updatedAt || l.createdAt);
        return d.getFullYear() === m.year && d.getMonth() === m.month;
      });

      const revenue = leadsInMonth.reduce((sum, l) => sum + (l.dealValue || 0), 0);
      const mrr = leadsInMonth.reduce((sum, l) => sum + (l.mrr || (l.dealValue || 0) * 0.1), 0);

      return {
        month: m.label,
        revenue,
        mrr
      };
    });
  }

  getGoals() {
    const won = this.getLeads({ includeArchived: true }).filter(l => l.stage === 'won');
    return { revenue: { target: 980000, current: won.reduce((a, b) => a + (b.dealValue || 0), 0) } };
  }

  getKPIs() {
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - (3 * 24 * 60 * 60 * 1000));

    const leads = this.getLeads({ includeArchived: true });
    const active = leads.filter(l => !['won','lost'].includes(l.stage) && !l.isArchived);
    const won = leads.filter(l => l.stage === 'won');

    const staleLeads = active.filter(l => new Date(l.updatedAt) < threeDaysAgo);
    const hotLeads = active.filter(l => (l.heatScore || 0) > 80);

    return {
      totalLeads: leads.length,
      activeLeads: active.length,
      pipelineValue: active.reduce((a, b) => a + (b.dealValue || 0), 0),
      wonValue: won.reduce((a, b) => a + (b.dealValue || 0), 0),
      weightedPipeline: active.reduce((a, b) => {
        const stage = PIPELINE_STAGES.find(s => s.id === b.stage);
        return a + ((b.dealValue || 0) * (stage?.probability || 0) / 100);
      }, 0),
      staleLeadsCount: staleLeads.length,
      hotLeadsCount: hotLeads.length,
      overdueTasks: this._cache.tasks.filter(t => t.status === 'overdue' || (t.status === 'pending' && new Date(t.dueDate) < now)).length,
      winRate: leads.length ? Math.round((won.length / leads.length) * 100) : 0,
      avgDealValue: won.length ? Math.round(won.reduce((a, b) => a + (b.dealValue || 0), 0) / won.length) : 0,
      goals: this.getGoals()
    };
  }

  getActivities() {
    const activities = [];

    const completedTasks = this._cache.tasks.filter(t => t.status === 'done');
    completedTasks.forEach(t => {
      activities.push({
        id: `act-t-${t.id}`,
        type: 'task_completed',
        title: `Tarefa Concluída`,
        meta: t.title,
        owner: 'Você',
        time: t.updatedAt || t.createdAt,
      });
    });

    this.getLeads({ includeArchived: true }).forEach(l => {
      activities.push({
        id: `act-l-${l.id}`,
        type: 'new_lead',
        title: `Lead Adicionado`,
        meta: l.fullName,
        owner: 'Você',
        time: l.createdAt,
      });

      if (l.stage === 'won') {
        activities.push({
          id: `act-w-${l.id}`,
          type: 'deal_won',
          title: `Negócio Fechado`,
          meta: `${l.fullName} (${l.dealValue ? 'R$'+l.dealValue : 'Sem valor'})`,
          owner: 'Você',
          time: l.updatedAt || l.createdAt,
        });
      } else if (l.stage === 'proposal') {
        activities.push({
          id: `act-p-${l.id}`,
          type: 'proposal_sent',
          title: `Proposta Enviada`,
          meta: l.fullName,
          owner: 'Você',
          time: l.updatedAt || l.createdAt,
        });
      }
    });

    return activities.sort((a, b) => new Date(b.time) - new Date(a.time));
  }

  /**
   * MELHORIA (pós-auditoria): antes retornava sempre o primeiro item de uma
   * lista mock fixa no frontend ("Alex Exemplo"), independente de quem de
   * fato estivesse logado — não havia autenticação real. Agora retorna o
   * usuário autenticado de verdade (obtido de GET /api/auth/me durante
   * _initStorage, ou do cache local em modo offline).
   */
  getCurrentUser() { return this._cache.currentUser || this._cache.users[0]; }

  /**
   * Encerra a sessão: descarta o token e o usuário em cache e volta para
   * a tela de login. Chamado pelo botão "Sair da conta" em Configurações.
   */
  logout() {
    this._invalidateActiveRecords(null);
    this._cache.currentUser = null;
    this._emit('ibex:active-records-updated', { contextChanged: true });
    if (window.IbexSupabase?.enabled) window.IbexSupabase.getClient().then(db => db.auth.signOut());
    ibexClearAuth();
    ibexRedirectToLogin();
  }
  async transferLead(id, { closerId, notes, recordingUrl, stage = 'qualified' }) {
    const scopeVersion = this._scopeVersion;
    const lead = this.getLeadById(id);
    if (!lead) throw new Error('Lead não encontrado.');
    if (!window.IbexSupabase?.enabled) throw new Error('O passe de bastão requer Supabase configurado.');
    await window.IbexSupabase.transferLead({ leadId: id, closerId, notes, recordingUrl, stage });
    this._assertScope(scopeVersion);
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true });
    const closer = (await window.IbexSupabase.getTeamMembers(context.membership.team_id)).find(m => m.id === closerId);
    this._assertScope(scopeVersion);
    const updated = { ...lead, owner: closerId, stage, updatedAt: new Date().toISOString() };
    const index = this._cache.leads.findIndex(l => l.id === id);
    if (index >= 0) this._cache.leads[index] = updated;
    this._persistLocal(LS_KEYS.LEADS, this._cache.leads);
    this._emit('ibex:lead:transferred', { lead: updated, closer });
    return updated;
  }
  async lookupCnpj(cnpj, { provider = 'cnpja' } = {}) {
    if (window.IbexSupabase?.enabled) return window.IbexSupabase.lookupCnpj(cnpj, { provider });
    return this._api(`/integrations/cnpj/${encodeURIComponent(cnpj)}?provider=${encodeURIComponent(provider)}`);
  }
  async sendFollowUpEmail(payload) {
    if (window.IbexSupabase?.enabled) return window.IbexSupabase.sendFollowUpEmail(payload);
    return this._api('/integrations/email/follow-up', { method: 'POST', body: JSON.stringify(payload) });
  }
  archiveLead(id) { return this.updateLead(id, { isArchived: true }); }
  toggleStar(id) {
    const l = this.getLeadById(id);
    return this.updateLead(id, { isStarred: !l?.isStarred });
  }
  isOffline() { return this._offlineMode; }
}

window.IbexStorage = IbexStorage;
window.PIPELINE_STAGES = PIPELINE_STAGES;
window.TAGS_LIBRARY = TAGS_LIBRARY;
