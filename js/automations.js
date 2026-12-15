/**
 * IBEX CRM — Automations Flow Builder
 * Implementação premium inspirada em n8n e Notion.
 */

/**
 * BUGFIX (auditoria de segurança): título do workflow, título e descrição
 * de cada nó são campos editáveis pelo usuário (via _applyConfig) e eram
 * inseridos sem escape via innerHTML — incluindo um ponto dentro de um
 * atributo `value="..."` no painel de configuração, que é o mais grave:
 * disparava só de abrir o painel, sem precisar de nenhum clique adicional.
 */
function escAutomations(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

class AutomationsController {
  constructor(app) {
    this._app = app;
    this._state = app.state;
    this._storage = app.storage;

    this._workflows = [];
    this._activeWfId = null;
    this._activeStepId = null;
    this.currentWorkflow = null;

    /* Dragging state */
    this._draggingNode = null;
    this._connecting = null;
    this._selectedEdgeId = null;
    this._zoom = 1;
    this._hoverPort = null;
    this._dragOffset = { x: 0, y: 0 };
    this._isPanning = false;
    this._panOffset = { x: 0, y: 0 };

    /* Exposto para diagnóstico e para testes manuais no console. */
    window.IbexAutomations = this;
    this._init();
  }

  async _init() {
    /* Os controles precisam funcionar mesmo se a leitura do banco falhar.
       Antes, qualquer formato legado/erro de storage interrompia o init e
       deixava os dois botões "Adicionar Nó" sem resposta. */
    this._bindEvents();
    document.addEventListener('ibex:active-team-changed', () => this._resetWorkspace(true));
    document.addEventListener('ibex:auth-user-changed', () => this._resetWorkspace(false));
    await this._loadWorkflows(false);
  }

  _resetWorkspace(reload) {
    this._workspaceRevision = (this._workspaceRevision || 0) + 1;
    this._workflows = [];
    this.currentWorkflow = this._activeWfId = this._activeStepId = this._selectedEdgeId = null;
    this._connecting = this._draggingNode = null;
    document.getElementById('modal-execution-history')?.remove();
    document.getElementById('node-config-panel')?.classList.add('hidden');
    document.getElementById('builder-view')?.classList.add('hidden');
    document.getElementById('builder-empty')?.classList.remove('hidden');
    document.getElementById('nodes-layer')?.replaceChildren();
    this._renderSidebar();
    if (reload) void this._loadWorkflows(true);
  }

  async _loadWorkflows(reload) {
    const revision = this._workspaceRevision;
    try {
      const stored = await (reload ? this._storage.reloadAutomations() : this._storage.getAutomations());
      if (revision !== this._workspaceRevision) return;
      this._workflows = Array.isArray(stored)
        ? stored.map(workflow => this._normalizeWorkflow(workflow))
        : [];
    } catch (error) {
      if (revision !== this._workspaceRevision) return;
      console.error('[Automations] Falha ao carregar fluxos:', error);
      this._workflows = [];
      this._state.toastWarn('Automações indisponíveis', 'O editor foi aberto em modo local. Tente salvar novamente quando a conexão voltar.');
    }

    if (this._workflows.length === 0) {
      /* Exemplos são somente templates visuais. Não crie automações ativas
         no tenant sem uma ação explícita do usuário. */
      this._workflows = this._getSeedWorkflows().map(workflow => this._normalizeWorkflow(workflow));
    }

    this._renderSidebar();
    if (this._workflows.length && !this._activeWfId) {
      this._activeWfId = this._workflows[0].id;
      this._renderSidebar();
      this._renderBuilder(this._workflows[0]);
    }
  }

  _normalizeWorkflow(workflow = {}) {
    const definition = workflow.definition && typeof workflow.definition === 'object'
      ? workflow.definition
      : {};
    const sourceNodes = Array.isArray(workflow.nodes)
      ? workflow.nodes
      : (Array.isArray(definition.nodes)
        ? definition.nodes
        : (Array.isArray(workflow.steps) ? workflow.steps : []));
    const nodes = sourceNodes.map((node, index) => ({
      ...node,
      id: node.id || `node_${Date.now()}_${index}`,
      type: node.type || (String(node.tool || '').startsWith('trigger') ? 'trigger' : 'action'),
      tool: node.tool || 'note',
      icon: node.icon || 'settings',
      title: node.title || 'Nó sem título',
      desc: node.desc || node.description || 'Clique para configurar',
      x: Number.isFinite(Number(node.x)) ? Number(node.x) : 80 + (index % 3) * 270,
      y: Number.isFinite(Number(node.y)) ? Number(node.y) : 80 + Math.floor(index / 3) * 130,
      next: Array.isArray(node.next) ? [...node.next] : [],
      ...(node.branches ? { branches: {
        yes: Array.isArray(node.branches.yes) ? [...node.branches.yes] : [],
        no: Array.isArray(node.branches.no) ? [...node.branches.no] : []
      }} : {}),
      ...(node.config && typeof node.config === 'object' ? { config: { ...node.config } } : {})
    }));
    const savedEdges = Array.isArray(workflow.edges) && workflow.edges.length
      ? workflow.edges
      : (Array.isArray(definition.edges) ? definition.edges : []);
    savedEdges.forEach(edge => {
      const source = nodes.find(node => node.id === edge.source);
      if (!source || !nodes.some(node => node.id === edge.target)) return;
      const branch = source.type === 'condition'
        ? (edge.sourceHandle === 'no' || edge.sourceHandle === 'bottom' ? 'no' : 'yes')
        : 'next';
      if (branch === 'next') {
        if (!source.next.includes(edge.target)) source.next.push(edge.target);
      } else {
        source.branches = source.branches || { yes: [], no: [] };
        if (!source.branches[branch].includes(edge.target)) source.branches[branch].push(edge.target);
      }
    });
    const normalized = {
      ...workflow,
      id: workflow.id || (globalThis.crypto?.randomUUID?.() || `workflow_${Date.now()}`),
      title: workflow.title || 'Automação sem título',
      active: Boolean(workflow.active),
      nodes,
      steps: nodes,
      edges: savedEdges.map(edge => ({ ...edge }))
    };
    return normalized;
  }

  _getSeedWorkflows() {
    return [
      {
        title: 'Boas-vindas Novo Lead (modelo)', active: false, edges: [],
        steps: [
          { id: 's1', type: 'trigger', tool: 'trigger', icon: 'zap', title: 'Lead Criado', desc: 'Quando um novo lead entra', x: 50, y: 50, next: ['s2'] },
          { id: 's2', type: 'action', tool: 'whatsapp', icon: 'message-circle', title: 'Boas-vindas WA', desc: 'Enviar template padrão', x: 300, y: 50, next: ['s3'] },
          { id: 's3', type: 'action', tool: 'delay', icon: 'clock', title: 'Aguardar 2 dias', desc: 'Delay estratégico', x: 550, y: 50, next: ['s4'] },
          { id: 's4', type: 'action', tool: 'task', icon: 'check-square', title: 'Call de Follow-up', desc: 'Tarefa para o SDR', x: 550, y: 200, next: [] }
        ]
      },
      {
        title: 'Reativação de Perdidos', active: false, edges: [],
        steps: [
          { id: 's1', type: 'trigger', tool: 'trigger', icon: 'zap', title: 'Perdido há 30 dias', desc: 'Gatilho temporal', x: 50, y: 50, next: ['s2'] },
          { id: 's2', type: 'action', tool: 'email', icon: 'mail', title: 'Email de Saudade', desc: 'Template reativação', x: 300, y: 50, next: [] }
        ]
      }
    ];
  }

  // ── Events ────────────────────────────────────────────────────────────────

  _bindEvents() {
    document.getElementById('btn-new-workflow')?.addEventListener('click', () => this._createNew());
    document.getElementById('btn-save-workflow')?.addEventListener('click', () => this._handleSave());
    document.getElementById('btn-delete-workflow')?.addEventListener('click', () => this._handleDelete());
    const openNodePicker = event => { event?.preventDefault(); this._openActionPicker(); };
    document.getElementById('btn-add-node')?.addEventListener('click', openNodePicker);
    document.getElementById('btn-add-node-toolbar')?.addEventListener('click', openNodePicker);
    document.getElementById('btn-execution-history')?.addEventListener('click', () => this._openExecutionHistory());
    document.getElementById('wf-search')?.addEventListener('input', e => this._renderSidebar(e.target.value));

    /* Canvas Interactions */
    const canvas = document.getElementById('builder-canvas');
    if (canvas) {
      canvas.addEventListener('pointerdown', e => this._handleMouseDown(e));
      window.addEventListener('pointermove', e => this._handleMouseMove(e));
      window.addEventListener('pointerup', e => this._handleMouseUp(e));
      window.addEventListener('pointercancel', e => this._handleMouseUp(e));
      window.addEventListener('keydown', e => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        if (e.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
        if (this._selectedEdgeId) { e.preventDefault(); this._deleteSelectedEdge(); }
      });
      canvas.addEventListener('scroll', () => this._drawLines(), { passive: true });
      window.addEventListener('resize', () => this._drawLines(), { passive: true });
      if ('ResizeObserver' in window) {
        this._canvasResizeObserver = new ResizeObserver(() => this._drawLines());
        this._canvasResizeObserver.observe(canvas);
      }
      document.getElementById('btn-zoom-in')?.addEventListener('click', () => this._setZoom(this._zoom + .15));
      document.getElementById('btn-zoom-out')?.addEventListener('click', () => this._setZoom(this._zoom - .15));
      document.getElementById('btn-fit-view')?.addEventListener('click', () => this._fitView());
    }

    /* Action Picker */
    document.getElementById('btn-close-action-picker')?.addEventListener('click', () => this._closeActionPicker());
    document.getElementById('modal-action-picker')?.addEventListener('click', e => {
      const btn = e.target.closest('.action-picker-item');
      if (!btn) {
        if (e.target.closest('#backdrop-action-picker')) this._closeActionPicker();
        return;
      }
      e.preventDefault();
      try {
        if (btn.dataset.action === 'stale_lead_v1') {
          this._closeActionPicker();
          this._createStaleLead();
          return;
        }
        if (btn.dataset.action === 'first_contact_v1') {
          this._closeActionPicker();
          this._createFirstContact();
          return;
        }
        if (btn.dataset.action === 'proposal_followup_v1') {
          this._closeActionPicker();
          this._createProposalFollowup();
          return;
        }
        const node = this._addNode(btn.dataset.action);
        if (!node) throw new Error('Nenhum fluxo ativo para receber o nó.');
        this._closeActionPicker();
        this._state.toastSuccess('Nó adicionado', `${node.title} foi inserido no canvas.`);
      } catch (error) {
        console.error('[Automations] Falha ao adicionar nó:', error);
        this._state.toastError('Não foi possível adicionar', error.message || 'Tente novamente.');
      }
    });

    /* Config Panel */
    document.getElementById('btn-close-node-config')?.addEventListener('click', () => this._closeConfigPanel());
    document.getElementById('btn-apply-node-config')?.addEventListener('click', () => this._applyConfig());
    document.getElementById('btn-delete-node')?.addEventListener('click', () => this._deleteActiveNode());
    document.getElementById('btn-disconnect-edge')?.addEventListener('click', () => this._deleteSelectedEdge());
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  async _handleSave() {
    const wf = this._activeWf();
    if (!wf || this._saving) return;
    const toggle = document.getElementById('builder-toggle-active');
    const previousActive = wf.active;
    wf.title = document.getElementById('builder-title').value || 'Workflow';
    this._syncEdges(wf);
    const recipe = this._isManagedRecipe(wf);
    if (toggle.checked && recipe && (!window.IbexSupabase?.enabled || !this._matchesRecipe(wf))) {
      toggle.checked = previousActive;
      this._state.toastError('Ativação indisponível', wf.definition.recipe === 'stale_lead_v1'
        ? 'Mantenha a regra de 72 horas e o aviso individual ao responsável no Supabase.'
        : 'Mantenha a sequência original do modelo e configure uma tarefa com título e prazo de 1 a 720 horas no Supabase.');
      return;
    }
    wf.active = toggle.checked;
    if (wf.active && !recipe && window.IBEX_SUPABASE_CONFIG?.automationEngineEnabled !== true) {
      wf.active = false;
      document.getElementById('builder-toggle-active').checked = false;
      this._state.toastWarn('Fluxo salvo como inativo', 'Ative o motor de execução no ambiente somente após publicar e testar a Edge Function.');
    }
    const validation = this._validateGraph(wf);
    if ((!validation.valid && wf.active) || validation.errors.some(error => /loop|circular|inexistente/i.test(error))) {
      wf.active = previousActive;
      toggle.checked = previousActive;
      this._state.toastError('Fluxo incompleto', validation.errors[0]);
      console.warn('[Automations] Grafo inválido:', validation.errors);
      return;
    }
    this._saving = true;
    const button = document.getElementById('btn-save-workflow');
    if (button) button.disabled = true;
    try {
      await this._persistWorkflow(wf);
      if (this._activeWfId === wf.id) this._renderStatus(wf);
      this._renderSidebar();
      this._state.toastSuccess('Salvo', validation.valid ? 'Fluxo atualizado com sucesso.' : 'Rascunho salvo como inativo. Complete as conexões antes de ativar.');
    } catch (error) {
      wf.active = previousActive;
      if (this._activeWfId === wf.id) toggle.checked = previousActive;
      this._state.toastError('Falha ao salvar', error.message || 'Nenhuma alteração foi confirmada.');
    } finally {
      this._saving = false;
      if (button) button.disabled = false;
    }
  }

  async _handleDelete() {
    if (!this._activeWfId || this._saving || this._deleting) return;

    const wf = this._activeWf();
    const confirmFn = window.ibexConfirm || (async (opts) => window.confirm(opts.message));
    const ok = await confirmFn({
      title: 'Excluir automação?',
      message: `"${wf?.title || 'Este fluxo'}" será excluído permanentemente e não pode ser desfeito.`,
      confirmLabel: 'Excluir',
      isDanger: true,
    });
    if (!ok || this._activeWfId !== wf.id || this._deleting || this._saving) return;

    // Mantém o fluxo visível até que a exclusão seja confirmada no storage.
    try {
      this._deleting = true;
      if (!this._isManagedRecipe(wf) || wf.team_id || !window.IbexSupabase?.enabled) {
        await this._storage.deleteAutomation(wf.id);
      }
      this._workflows = this._workflows.filter(w => w.id !== wf.id);
      if (this._activeWfId !== wf.id) { this._renderSidebar(); return; }
      this._activeWfId = null;
      this._activeStepId = null;
      this.currentWorkflow = null;
      this._renderSidebar();
      document.getElementById('builder-empty').classList.remove('hidden');
      document.getElementById('builder-view').classList.add('hidden');
      this._state.toastSuccess('Excluído', 'Automação removida com sucesso.');
    } catch (error) {
      this._state.toastError('Não foi possível excluir', error.message || 'Tente novamente.');
    } finally {
      this._deleting = false;
    }
  }

  _clientToCanvas(clientX, clientY) {
    const canvas = document.getElementById('builder-canvas');
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width ? canvas.clientWidth / rect.width : 1;
    const scaleY = rect.height ? canvas.clientHeight / rect.height : 1;
    return {
      x: ((clientX - rect.left) * scaleX + canvas.scrollLeft) / this._zoom,
      y: ((clientY - rect.top) * scaleY + canvas.scrollTop) / this._zoom,
    };
  }

  _setZoom(value) {
    this._zoom = Math.min(2, Math.max(.5, Math.round(value * 100) / 100));
    ['flow-svg-layer', 'nodes-layer'].forEach(id => {
      const layer = document.getElementById(id);
      if (layer) {
        layer.style.transformOrigin = '0 0';
        layer.style.transform = `scale(${this._zoom})`;
      }
    });
    this._drawLines();
  }

  _fitView() {
    const nodes = this._activeWf()?.nodes || [];
    const canvas = document.getElementById('builder-canvas');
    if (!canvas || !nodes.length) return;
    const maxX = Math.max(...nodes.map(node => Number(node.x || 0) + 240));
    const maxY = Math.max(...nodes.map(node => Number(node.y || 0) + 110));
    this._setZoom(Math.min(1.5, Math.max(.5, Math.min((canvas.clientWidth - 64) / maxX, (canvas.clientHeight - 64) / maxY))));
    canvas.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  }

  _nodeAnchor(node, port = 'right') {
    const safeId = window.CSS?.escape ? CSS.escape(node.id) : String(node.id).replace(/["\\]/g, '\\$&');
    const nodeElement = document.querySelector(`.flow-node[data-id="${safeId}"]`);
    const handle = nodeElement?.querySelector(`.node-port[data-port="${port}"]`);
    if (handle) {
      const rect = handle.getBoundingClientRect();
      return this._clientToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }
    const x = Number(node.x || 0), y = Number(node.y || 0);
    return {
      top: { x: x + 110, y },
      right: { x: x + 220, y: y + 35 },
      bottom: { x: x + 110, y: y + 70 },
      left: { x, y: y + 35 },
    }[port] || { x: x + 220, y: y + 35 };
  }

  _portAt(clientX, clientY) {
    const direct = document.elementFromPoint(clientX, clientY)?.closest?.('.node-port');
    if (direct && (!this._connecting || this._connectionCandidate(direct))) return direct;
    let nearest = null, nearestDistance = 72;
    document.querySelectorAll('#nodes-layer .node-port').forEach(port => {
      if (this._connecting && !this._connectionCandidate(port)) return;
      const rect = port.getBoundingClientRect();
      const distance = Math.hypot(rect.left + rect.width / 2 - clientX, rect.top + rect.height / 2 - clientY);
      if (distance < nearestDistance) { nearest = port; nearestDistance = distance; }
    });
    return nearest || direct || null;
  }

  _connectionCandidate(port) {
    const start = this._connecting?.port;
    if (!port || !start || port === start) return null;
    const first = start.closest('.flow-node'), second = port.closest('.flow-node');
    if (!first || !second || first.dataset.id === second.dataset.id) return null;
    if (start.dataset.direction === port.dataset.direction) return null;
    const output = start.dataset.direction === 'out' ? start : port;
    const input = start.dataset.direction === 'in' ? start : port;
    const sourceId = output.closest('.flow-node').dataset.id;
    const targetId = input.closest('.flow-node').dataset.id;
    const wf = this._activeWf();
    if ((wf?.edges || []).some(edge => edge.source === sourceId && edge.target === targetId)) return null;
    if (this._wouldCreateCycle(sourceId, targetId)) return null;
    return { sourceId, targetId, sourcePort: output.dataset.port, targetPort: input.dataset.port };
  }

  _wouldCreateCycle(sourceId, targetId) {
    const wf = this._activeWf();
    const seen = new Set();
    const walk = id => {
      if (id === sourceId) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return (wf?.edges || []).filter(edge => edge.source === id).some(edge => walk(edge.target));
    };
    return walk(targetId);
  }

  _highlightPorts(clientX, clientY) {
    const target = this._portAt(clientX, clientY);
    this._hoverPort = target;
    document.querySelectorAll('#nodes-layer .node-port').forEach(port => {
      port.classList.toggle('is-drop-target', port === target && Boolean(this._connectionCandidate(port)));
      port.classList.toggle('is-incompatible', port === target && !this._connectionCandidate(port));
    });
    return target;
  }

  _handleMouseDown(e) {
    if (e.button !== 0) return;
    const port = e.target.closest('.node-port');
    if (port) {
      e.preventDefault();
      e.stopPropagation();
      this._connecting = { port, sourceId: port.closest('.flow-node')?.dataset.id, pointerId: e.pointerId };
      try { document.getElementById('builder-canvas')?.setPointerCapture?.(e.pointerId); } catch {}
      port.closest('.flow-node')?.classList.add('is-connecting');
      document.body.classList.add('is-connecting-flow');
      this._selectedEdgeId = null;
      this._drawLines();
      const point = this._clientToCanvas(e.clientX, e.clientY);
      this._drawTemporaryConnection(point.x, point.y);
      return;
    }
    const edge = e.target.closest('.flow-line-hit');
    if (edge) {
      e.preventDefault();
      e.stopPropagation();
      this._selectedEdgeId = edge.dataset.edgeId;
      this._activeStepId = null;
      this._closeConfigPanel();
      this._drawLines();
      return;
    }
    const nodeEl = e.target.closest('.flow-node');
    if (nodeEl) {
      this._draggingNode = nodeEl.dataset.id;
      this._dragStart = { x: e.clientX, y: e.clientY };
      this._suppressNodeClick = false;
      const nodes = this._activeWf()?.nodes || this._activeWf()?.steps || [];
      const step = nodes.find(node => node.id === this._draggingNode);
      const point = this._clientToCanvas(e.clientX, e.clientY);
      this._dragOffset = {
        x: point.x - Number(step?.x || 0),
        y: point.y - Number(step?.y || 0)
      };
      nodeEl.classList.add('is-dragging');
      this._selectNode(this._draggingNode);
      e.preventDefault();
      return;
    }

    if (e.target.id === 'builder-canvas' || e.target.id === 'nodes-layer' || e.target.closest('.flow-svg-layer')) {
      this._selectedEdgeId = null;
      this._drawLines();
      this._isPanning = true;
      this._panOffset = { x: e.clientX, y: e.clientY };
      try { document.getElementById('builder-canvas')?.setPointerCapture?.(e.pointerId); } catch {}
      e.preventDefault();
    }
  }

  _handleMouseMove(e) {
    if (this._connecting) {
      e.preventDefault();
      const target = this._highlightPorts(e.clientX, e.clientY);
      const rect = target && this._connectionCandidate(target) ? target.getBoundingClientRect() : null;
      const point = rect
        ? this._clientToCanvas(rect.left + rect.width / 2, rect.top + rect.height / 2)
        : this._clientToCanvas(e.clientX, e.clientY);
      this._drawLines();
      this._drawTemporaryConnection(point.x, point.y);
      return;
    }
    if (this._draggingNode) {
      e.preventDefault();
      if (Math.hypot(e.clientX - (this._dragStart?.x ?? e.clientX), e.clientY - (this._dragStart?.y ?? e.clientY)) > 3) this._suppressNodeClick = true;
      const point = this._clientToCanvas(e.clientX, e.clientY);
      const x = point.x - this._dragOffset.x;
      const y = point.y - this._dragOffset.y;

      const wf = this._activeWf();
      const step = wf.steps.find(s => s.id === this._draggingNode);
      if (step) {
        step.x = Math.max(0, x);
        step.y = Math.max(0, y);
        this._updateNodePosition(step);
        this._drawLines();
      }
      return;
    }
    if (this._isPanning) {
      e.preventDefault();
      const canvas = document.getElementById('builder-canvas');
      if (!canvas) return;
      canvas.scrollLeft -= e.clientX - this._panOffset.x;
      canvas.scrollTop -= e.clientY - this._panOffset.y;
      this._panOffset = { x: e.clientX, y: e.clientY };
      this._drawLines();
    }
  }

  _handleMouseUp(e) {
    if (this._connecting) {
      const pointerId = this._connecting.pointerId;
      const target = e.type === 'pointercancel' ? null : this._portAt(e.clientX, e.clientY);
      const candidate = this._connectionCandidate(target);
      this._connecting = null;
      try { document.getElementById('builder-canvas')?.releasePointerCapture?.(pointerId); } catch {}
      document.querySelector('.flow-node.is-connecting')?.classList.remove('is-connecting');
      document.body.classList.remove('is-connecting-flow');
      document.querySelectorAll('.node-port.is-drop-target, .node-port.is-incompatible').forEach(port => port.classList.remove('is-drop-target', 'is-incompatible'));
      this._hoverPort = null;
      if (candidate) this._connectNodes(candidate.sourceId, candidate.targetId, candidate.sourcePort, candidate.targetPort);
      else this._drawLines();
    }
    if (this._draggingNode && this._suppressNodeClick) this._save();
    document.querySelector('.flow-node.is-dragging')?.classList.remove('is-dragging');
    this._draggingNode = null;
    this._isPanning = false;
    setTimeout(() => { this._suppressNodeClick = false; }, 0);
  }

  // ── Logic ─────────────────────────────────────────────────────────────────

  _activeWf() {
    return this.currentWorkflow || this._workflows.find(w => w.id === this._activeWfId);
  }

  _proposalNodes() {
    return [
      {id:'entered',type:'trigger',tool:'trigger_stage',icon:'zap',title:'Proposta enviada',desc:'Ao entrar nesta etapa',x:50,y:60,next:['wait'],config:{triggerType:'stage_changed',filter:'proposal'}},
      {id:'wait',type:'action',tool:'delay',icon:'clock',title:'Aguardar 2 dias',desc:'48 horas corridas',x:330,y:60,next:['check'],config:{amount:2,unit:'days'}},
      {id:'check',type:'condition',tool:'decision',icon:'settings',title:'Ainda em Proposta Enviada?',desc:'Lead ativo nesta etapa',x:610,y:60,next:[],branches:{yes:['task'],no:['stop']},config:{field:'stage',operator:'equals',value:'proposal'}},
      {id:'task',type:'action',tool:'task',icon:'check-square',title:'Criar follow-up',desc:'Para o responsável atual',x:890,y:60,next:[],config:{taskTitle:'Follow-up da proposta',dueHours:24,assignee:'owner'}},
      {id:'stop',type:'action',tool:'note',icon:'edit-2',title:'Encerrar sem tarefa',desc:'Registrar no histórico',x:610,y:270,next:[]}
    ];
  }

  _firstContactNodes() {
    return [
      {id:'created',type:'trigger',tool:'trigger',icon:'zap',title:'Lead criado',desc:'Cadastro na etapa Novo Lead',x:50,y:60,next:['task'],config:{triggerType:'lead_created',filter:'new'}},
      {id:'task',type:'action',tool:'task',icon:'check-square',title:'Criar tarefa de primeiro contato',desc:'Para o responsável do lead',x:350,y:60,next:[],config:{taskTitle:'Fazer primeiro contato',dueHours:1,assignee:'owner'}}
    ];
  }

  _staleLeadNodes() {
    return [
      {id:'stale',type:'trigger',tool:'trigger',icon:'clock',title:'Lead parado há 3 dias',desc:'72 horas sem atualizar o cadastro',x:50,y:60,next:['notify'],config:{triggerType:'lead_stale',hours:72}},
      {id:'notify',type:'action',tool:'chat_notification',icon:'message-circle',title:'Notificar responsável',desc:'Um aviso no sino por período',x:350,y:60,next:[],config:{recipient:'owner',channel:'bell'}}
    ];
  }

  _isManagedRecipe(wf) {
    return ['proposal_followup_v1','first_contact_v1','stale_lead_v1'].includes(wf?.definition?.recipe);
  }

  _matchesRecipe(wf) {
    const expected = wf.definition.recipe === 'stale_lead_v1' ? this._staleLeadNodes()
      : wf.definition.recipe === 'first_contact_v1' ? this._firstContactNodes() : this._proposalNodes();
    if (wf.nodes.length !== expected.length || wf.edges.length !== expected.length - 1) return false;
    return expected.every((spec, i) => {
      const node = wf.nodes[i];
      if (node.id !== spec.id || node.type !== spec.type || node.tool !== spec.tool ||
          JSON.stringify(node.next) !== JSON.stringify(spec.next) ||
          JSON.stringify(node.branches) !== JSON.stringify(spec.branches)) return false;
      if (spec.id === 'task') {
        const {taskTitle, dueHours, assignee} = node.config || {};
        return assignee === 'owner' && typeof taskTitle === 'string' && taskTitle.trim().length > 0 &&
          taskTitle.length <= 180 && Number.isInteger(dueHours) && dueHours >= 1 && dueHours <= 720;
      }
      return Object.entries(spec.config || {}).every(([key,value]) => node.config?.[key] === value);
    });
  }

  _createProposalFollowup() {
    return this._openRecipe('proposal_followup_v1', 'Follow-up de proposta · 48h', this._proposalNodes());
  }

  _createFirstContact() {
    return this._openRecipe('first_contact_v1', 'Primeiro contato com novo lead', this._firstContactNodes());
  }

  _createStaleLead() {
    return this._openRecipe('stale_lead_v1', 'Leads parados há 3 dias', this._staleLeadNodes());
  }

  _openRecipe(recipe, title, nodes) {
    let wf = this._workflows.find(item => item.definition?.recipe === recipe && item.active)
      || this._workflows.find(item => item.definition?.recipe === recipe);
    if (!wf) {
      // randomUUID may be unavailable when viewing the CRM over a LAN.
      const id = crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, key => {
        const byte = crypto.getRandomValues(new Uint8Array(1))[0];
        return (key === 'x' ? byte & 15 : (byte & 3) | 8).toString(16);
      });
      wf = this._normalizeWorkflow({id, title, definition:{recipe}, nodes, active:false});
      this._syncEdges(wf);
      this._workflows.unshift(wf);
    }
    this._activeWfId = wf.id;
    this._activeStepId = wf.nodes[0]?.id;
    this._selectedEdgeId = null;
    this.currentWorkflow = wf;
    document.getElementById('node-config-panel')?.classList.add('hidden');
    this._renderSidebar();
    this._renderBuilder(wf);
    return wf;
  }

  _createNew() {
    const initialNode = { id: `node_${Date.now()}_trigger`, type: 'trigger', tool: 'trigger', icon: 'zap', title: 'Gatilho Inicial', desc: 'Clique para definir o gatilho', x: 100, y: 100, next: [] };
    const wf = this._normalizeWorkflow({
      id: globalThis.crypto?.randomUUID?.() || `workflow_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      title: 'Nova Automação',
      active: false,
      edges: [],
      nodes: [initialNode]
    });
    this._workflows.unshift(wf);
    this._activeWfId = wf.id;
    this.currentWorkflow = wf;
    this._selectedEdgeId = null;
    this._activeStepId = initialNode.id;
    this._renderSidebar();
    this._renderBuilder(wf);
    return wf;
  }

  _renderSidebar(query = '') {
    const list = document.getElementById('wf-list');
    if (!list) return;
    list.innerHTML = '';
    const normalizedQuery = String(query || '').toLowerCase();
    const filtered = this._workflows.filter(w => String(w.title || '').toLowerCase().includes(normalizedQuery));
    filtered.forEach(wf => {
      const nodeCount = Array.isArray(wf.nodes) ? wf.nodes.length : (Array.isArray(wf.steps) ? wf.steps.length : 0);
      const item = document.createElement('div');
      item.className = `wf-item ${wf.id === this._activeWfId ? 'active' : ''}`;
      item.innerHTML = `
        <div class="wf-item-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></div>
        <div class="wf-item-content">
          <div class="wf-item-title">${escAutomations(wf.title)}</div>
          <div class="wf-item-meta">${wf.active ? 'Ativo' : 'Inativo'} · ${nodeCount} nós</div>
        </div>
      `;
      item.onclick = () => {
        this._activeWfId = wf.id;
        this._renderSidebar(query);
        this._renderBuilder(wf);
      };
      list.appendChild(item);
    });
  }

  _renderStatus(wf) {
    const badge = document.getElementById('builder-status');
    if (!badge) return;
    badge.textContent = wf.active ? 'Ativo' : 'Inativo';
    badge.classList.toggle('badge-active', wf.active);
    badge.classList.toggle('badge-inactive', !wf.active);
  }

  _renderBuilder(wf) {
    /* `steps` continua aceito para fluxos legados; o canvas passa a usar
       `nodes` como a coleção canônica do grafo. */
    wf = this._normalizeWorkflow(wf);
    const workflowIndex = this._workflows.findIndex(item => item.id === wf.id);
    if (workflowIndex >= 0) this._workflows[workflowIndex] = wf;
    this.currentWorkflow = wf;
    if (!wf.nodes.some(node => node.id === this._activeStepId)) {
      this._activeStepId = wf.nodes[0]?.id || null;
    }
    document.getElementById('builder-empty').classList.add('hidden');
    document.getElementById('builder-view').classList.remove('hidden');
    document.getElementById('builder-title').value = wf.title;
    document.getElementById('builder-toggle-active').checked = wf.active;
    this._renderStatus(wf);

    this._renderNodes(wf);
    this._drawLines();
    if (this._isManagedRecipe(wf)) this._fitView();
  }

  _renderNodes(wf) {
    const layer = document.getElementById('nodes-layer');
    if (!layer) return;
    layer.innerHTML = '';
    (wf.nodes || wf.steps || []).forEach(step => {
      const el = document.createElement('div');
      el.className = `flow-node ${this._activeStepId === step.id ? 'selected' : ''}`;
      el.dataset.id = step.id;
      el.style.left = `${step.x}px`;
      el.style.top = `${step.y}px`;

      const iconColor = this._getIconColor(step.tool);

      el.innerHTML = `
        <div class="node-header">
          <div class="node-icon" style="--node-icon-color:${iconColor}">
            ${this._svgFor(step.icon, 16)}
          </div>
          <div class="node-title">${escAutomations(step.title)}</div>
        </div>
        <div class="node-body">${escAutomations(step.desc)}</div>
        <span class="node-port node-port-in node-port-top" data-port="top" data-direction="in" title="Entrada superior" aria-label="Entrada superior"></span>
        <span class="node-port node-port-out node-port-right" data-port="right" data-direction="out" title="${step.type === 'condition' ? 'Saída Sim' : 'Saída principal'}" aria-label="Saída principal"></span>
        <span class="node-port node-port-out node-port-bottom" data-port="bottom" data-direction="out" title="${step.type === 'condition' ? 'Saída Não' : 'Saída alternativa'}" aria-label="Saída alternativa"></span>
        <span class="node-port node-port-in node-port-left" data-port="left" data-direction="in" title="Entrada alternativa" aria-label="Entrada alternativa"></span>
        ${step.type === 'condition' ? '<div class="node-branch-labels"><span class="node-branch-yes">Sim</span><span class="node-branch-no">Não</span></div>' : ''}
      `;

      el.onclick = (e) => {
        if (e.target.closest('.node-port') || this._suppressNodeClick) return;
        e.stopPropagation();
        this._selectNode(step.id);
        this._openConfigPanel(step);
      };

      layer.appendChild(el);
    });
  }

  _updateNodePosition(step) {
    const el = document.querySelector(`.flow-node[data-id="${step.id}"]`);
    if (el) {
      el.style.left = `${step.x}px`;
      el.style.top = `${step.y}px`;
    }
  }

  _drawLines() {
    const svg = document.getElementById('flow-svg-layer');
    const wf = this._activeWf();
    if (!svg || !wf) return;
    const disconnect = document.getElementById('btn-disconnect-edge');
    if (disconnect) disconnect.hidden = !this._selectedEdgeId;
    svg.querySelectorAll('.flow-line, .flow-line-hit').forEach(path => path.remove());
    this._syncEdges(wf);
    const nodes = new Map((wf.nodes || wf.steps || []).map(node => [node.id, node]));
    (wf.edges || []).forEach(edge => {
      const source = nodes.get(edge.source), target = nodes.get(edge.target);
      if (source && target) this._drawLineBetween(source, target, edge);
    });
  }

  _edgeCurve(start, end, sourcePort) {
    const distance = Math.max(48, Math.hypot(end.x - start.x, end.y - start.y) * .42);
    const delta = sourcePort === 'bottom' ? { x: 0, y: distance } : { x: distance, y: 0 };
    const inDelta = end.port === 'left' ? { x: -distance, y: 0 } : { x: 0, y: -distance };
    return `M ${start.x} ${start.y} C ${start.x + delta.x} ${start.y + delta.y} ${end.x + inDelta.x} ${end.y + inDelta.y} ${end.x} ${end.y}`;
  }

  _drawLineBetween(source, target, edge) {
    const svg = document.getElementById('flow-svg-layer');
    const sourcePort = edge.sourceHandle === 'no' ? 'bottom' : edge.sourceHandle === 'yes' || edge.sourceHandle === 'out' ? 'right' : edge.sourceHandle || 'right';
    const targetPort = edge.targetHandle === 'left' ? 'left' : 'top';
    const start = this._nodeAnchor(source, sourcePort);
    const end = { ...this._nodeAnchor(target, targetPort), port: targetPort };
    const curve = this._edgeCurve(start, end, sourcePort);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('d', curve);
    line.setAttribute('class', `flow-line ${edge.sourceHandle === 'no' ? 'flow-line--no' : edge.sourceHandle === 'yes' ? 'flow-line--yes' : ''} ${edge.id === this._selectedEdgeId ? 'flow-line--selected' : ''}`);
    line.setAttribute('marker-end', 'url(#arrowhead)');
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hit.setAttribute('d', curve);
    hit.setAttribute('class', 'flow-line-hit');
    hit.dataset.edgeId = edge.id;
    svg.append(line, hit);
  }

  _drawTemporaryConnection(x, y) {
    const startPort = this._connecting?.port;
    if (!startPort) return;
    const wf = this._activeWf();
    const node = (wf?.nodes || []).find(item => item.id === this._connecting.sourceId);
    if (!node) return;
    const start = this._nodeAnchor(node, startPort.dataset.port);
    const svg = document.getElementById('flow-svg-layer');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const point = startPort.dataset.direction === 'out'
      ? this._edgeCurve(start, { x, y, port: 'top' }, startPort.dataset.port)
      : this._edgeCurve({ x, y }, { ...start, port: startPort.dataset.port }, 'right');
    path.setAttribute('d', point);
    path.setAttribute('class', 'flow-line flow-line--preview');
    svg.appendChild(path);
  }

  _connectNodes(sourceId, targetId, sourcePort = 'right', targetPort = 'top') {
    const wf = this._activeWf();
    const nodes = wf?.nodes || wf?.steps || [];
    const source = nodes.find(node => node.id === sourceId);
    if (!source || !nodes.some(node => node.id === targetId) || sourceId === targetId) return false;
    this._syncEdges(wf);
    if (wf.edges.some(edge => edge.source === sourceId && edge.target === targetId) || this._wouldCreateCycle(sourceId, targetId)) return false;
    const branch = source.type === 'condition' ? (sourcePort === 'bottom' ? 'no' : 'yes') : 'next';
    if (branch === 'next') {
      source.next = Array.isArray(source.next) ? source.next : [];
      source.next.push(targetId);
    } else {
      source.branches = source.branches || { yes: [], no: [] };
      source.branches[branch].push(targetId);
    }
    wf.edges.push({
      id: `${sourceId}:${branch}:${targetId}`,
      source: sourceId, target: targetId,
      sourceHandle: sourcePort, targetHandle: targetPort,
      ...(branch === 'yes' || branch === 'no' ? { label: branch === 'yes' ? 'Sim' : 'Não' } : {})
    });
    this._syncEdges(wf);
    this._drawLines();
    this._save();
    this._state.toastSuccess('Conexão criada', 'Os nós foram conectados no fluxo.');
    return true;
  }

  _deleteSelectedEdge() {
    const wf = this._activeWf();
    const edge = wf?.edges?.find(item => item.id === this._selectedEdgeId);
    if (!edge) return false;
    const source = wf.nodes.find(node => node.id === edge.source);
    if (source) {
      const branch = edge.sourceHandle === 'yes' || edge.sourceHandle === 'no'
        ? edge.sourceHandle
        : (source.type === 'condition' ? (edge.sourceHandle === 'bottom' ? 'no' : 'yes') : 'next');
      if (branch === 'next') source.next = (source.next || []).filter(id => id !== edge.target);
      else if (source.branches) source.branches[branch] = (source.branches[branch] || []).filter(id => id !== edge.target);
    }
    wf.edges = wf.edges.filter(item => item.id !== edge.id);
    this._selectedEdgeId = null;
    this._syncEdges(wf);
    this._drawLines();
    this._save();
    this._state.toastSuccess('Conexão removida', 'A ligação foi desconectada.');
    return true;
  }

  _selectNode(id) {
    this._activeStepId = id;
    this._selectedEdgeId = null;
    const disconnect = document.getElementById('btn-disconnect-edge');
    if (disconnect) disconnect.hidden = true;
    document.querySelectorAll('.flow-node').forEach(el => {
      el.classList.toggle('selected', el.dataset.id === id);
    });
  }

  // ── Node Actions ──────────────────────────────────────────────────────────

  _openActionPicker() {
    if (!this._activeWf()) this._createNew();
    this._renderAdvancedPicker();
    const picker = document.getElementById('modal-action-picker');
    if (!picker) {
      this._state.toastError('Seletor indisponível', 'Recarregue a página e tente novamente.');
      return;
    }
    picker.hidden = false;
    document.body.classList.add('modal-open');
    picker.querySelector('.action-picker-item')?.focus();
  }

  _renderAdvancedPicker() {
    const grid = document.querySelector('#modal-action-picker .action-picker-grid');
    if (!grid) return;
    const categories = [
      ['Modelos', [
        ['proposal_followup_v1','◷','Follow-up de proposta · 48h','Abrir em fluxo separado. Marque Ativo e salve para iniciar.'],
        ['first_contact_v1','✓','Primeiro contato com novo lead','Cria uma tarefa no cadastro em Novo Lead. Prazo padrão de 1 hora.'],
        ['stale_lead_v1','◷','Leads parados há 3 dias','Avisa o responsável no sino. Inclui leads já parados ao ativar.']
      ]],
      ['Gatilhos', [['lead_created','⚡','Lead Criado','Inicia quando entra um lead'], ['pipeline_stage_changed','⇄','Mudança de Estágio','Inicia ao mover no pipeline'], ['webhook_form','◌','Webhook / Form','Recebe dados externos']]],
      ['Ações', [['send_whatsapp','◉','Enviar WhatsApp','Template e variáveis'], ['send_email','✉','Enviar E-mail','Follow-up via Resend'], ['create_task','✓','Criar Tarefa','Prazo e responsável'], ['transfer_sdr_closer','⇢','Transferir SDR → Closer','Atribui e notifica'], ['outgoing_webhook','↗','Disparar Webhook','HTTP POST externo']]],
      ['Lógica & Controle', [['wait','◷','Delay / Aguardar','Minutos, horas ou dias'], ['condition','◇','Condição If / Else','Ramifica em Sim e Não']]]
    ];
    grid.innerHTML = categories.map(([category, items]) => `<section class="action-picker-category"><h3>${category}</h3>${items.map(([action, icon, title, desc]) => `<button type="button" class="action-picker-item" data-action="${action}"><div class="ap-icon">${icon}</div><div class="ap-info"><span class="ap-title">${title}</span><span class="ap-desc">${desc}</span></div></button>`).join('')}</section>`).join('');
  }

  _closeActionPicker() {
    const picker = document.getElementById('modal-action-picker');
    picker?.setAttribute('hidden', '');
    document.body.classList.remove('modal-open');
  }

  _addNode(tool) {
    return this.addNewNode(tool);
  }

  _nearestNode(nodes, x, y) {
    return nodes.reduce((nearest, node) => {
      const distance = Math.hypot(Number(node.x || 0) + 220 - x, Number(node.y || 0) + 35 - (y + 35));
      return !nearest || distance < nearest.distance ? { node, distance } : nearest;
    }, null)?.node || null;
  }

  /** API pública do canvas: cria e renderiza uma caixa nova no centro visível. */
  addNewNode(type, label = '') {
    let wf = this.currentWorkflow || this._activeWf();
    if (!wf) wf = this._createNew();
    if (!wf) throw new Error('Não foi possível preparar um fluxo para o novo nó.');
    wf.nodes = wf.nodes || wf.steps || [];
    wf.steps = wf.nodes;
    const aliases = {
      lead_created: 'trigger', pipeline_stage_changed: 'trigger_stage', webhook_form: 'trigger_webhook',
      send_whatsapp: 'whatsapp', send_email: 'email', create_task: 'task', transfer_sdr_closer: 'transfer_closer',
      outgoing_webhook: 'webhook', wait: 'delay', condition: 'decision'
    };
    const tool = aliases[type] || type;
    const config = this._getToolConfig(tool);
    const canvas = document.getElementById('builder-canvas');
    const selected = wf.nodes.find(node => node.id === this._activeStepId);
    const visibleLeft = (canvas?.scrollLeft || 0) / this._zoom;
    const visibleTop = (canvas?.scrollTop || 0) / this._zoom;
    const viewportHeight = Math.max(180, (canvas?.clientHeight || 460) / this._zoom);
    const minX = visibleLeft + 24;
    const minY = visibleTop + 24;
    const maxY = visibleTop + Math.max(24, viewportHeight - 110);
    let x = selected ? Number(selected.x || 0) + 270 : visibleLeft + Math.max(24, ((canvas?.clientWidth || 520) / this._zoom - 220) / 2);
    let y = selected ? Number(selected.y || 0) : visibleTop + Math.max(24, (viewportHeight - 85) / 2);
    const overlaps = (candidateX, candidateY) => wf.nodes.some(node => Math.abs(Number(node.x || 0) - candidateX) < 235 && Math.abs(Number(node.y || 0) - candidateY) < 90);
    let attempts = 0;
    while (overlaps(x, y) && attempts < 80) {
      y += 110;
      if (y > maxY) { y = minY; x += 270; }
      attempts += 1;
    }
    x = Math.max(24, Math.round(x));
    y = Math.max(24, Math.round(y));
    const newNode = {
      id: `node_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: (tool === 'trigger' || tool.startsWith('trigger_')) ? 'trigger' : (tool === 'decision' ? 'condition' : 'action'),
      tool,
      ...config,
      title: label || config.title,
      x,
      y,
      next: []
    };
    if (tool === 'decision') newNode.branches = { yes: [], no: [] };

    wf.nodes.push(newNode);
    wf.steps = wf.nodes;
    /* A nova caixa se conecta ao nó existente mais próximo, mesmo sem seleção. */
    const nearest = newNode.type === 'trigger' ? null : this._nearestNode(wf.nodes.filter(node => node.id !== newNode.id), x, y);
    if (nearest) {
      if (nearest.type === 'condition') {
        nearest.branches = nearest.branches || { yes: [], no: [] };
        const branch = nearest.branches.yes.length === 0 ? 'yes' : 'no';
        if (!nearest.branches[branch].includes(newNode.id)) nearest.branches[branch].push(newNode.id);
      } else {
        nearest.next = Array.isArray(nearest.next) ? nearest.next : [];
        if (!nearest.next.includes(newNode.id)) nearest.next.push(newNode.id);
      }
    }
    this._syncEdges(wf);
    this._activeStepId = newNode.id;
    this._renderNodes(wf);
    requestAnimationFrame(() => {
      this._drawLines();
      document.querySelector(`.flow-node[data-id="${window.CSS?.escape ? CSS.escape(newNode.id) : newNode.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    this._openConfigPanel(newNode);
    this._save();
    return newNode;
  }

  _getToolConfig(tool) {
    const map = {
      trigger: { icon: 'zap', title: 'Lead Criado', desc: 'Quando um novo lead entra', config: { triggerType: 'lead_created' } },
      trigger_stage: { icon: 'zap', title: 'Estágio alterado', desc: 'Quando o lead muda de fase', config: { triggerType: 'stage_changed', stage: '' } },
      trigger_webhook: { icon: 'link', title: 'Form / Webhook', desc: 'Quando um lead externo chega', config: { triggerType: 'webhook_received', webhookPath: '' } },
      trigger_tag: { icon: 'zap', title: 'Tag ou score alterado', desc: 'Quando perfil do lead muda', config: { triggerType: 'tag_added', tag: '', score: 0 } },
      decision: { icon: 'settings', title: 'Decisão', desc: 'Se / então / senão', config: { field: 'dealValue', operator: 'greater_than', value: '' } },
      whatsapp: { icon: 'message-circle', title: 'WhatsApp', desc: 'Envio automático' },
      email:    { icon: 'mail',           title: 'E-mail',   desc: 'Disparo de template' },
      task:     { icon: 'check-square',   title: 'Tarefa',   desc: 'Criar lembrete' },
      webhook:  { icon: 'link',           title: 'Webhook',  desc: 'Notificar sistema externo' },
      delay:    { icon: 'clock',          title: 'Delay',    desc: 'Pausar fluxo' },
      note:     { icon: 'edit-2',         title: 'Anotação', desc: 'Registrar log' },
      qualify:  { icon: 'award',          title: 'Qualificar', desc: 'Mudar status' },
      followup: { icon: 'calendar',       title: 'Follow-up', desc: 'Agendar call' },
      transfer_closer: { icon: 'award', title: 'Passar para Closer', desc: 'Atribuição e alerta interno' },
      chat_notification: { icon: 'message-circle', title: 'Mensagem interna', desc: 'Chat ou notificação privada' }
    };
    return map[tool] || { icon: 'settings', title: 'Nó', desc: 'Configurar' };
  }

  _getIconColor(tool) {
    const colors = {
      whatsapp: 'var(--automation-node-whatsapp)',
      email: 'var(--automation-node-action)',
      task: 'var(--automation-node-decision)',
      webhook: 'var(--automation-node-webhook)',
      delay: 'var(--automation-node-delay)',
      trigger: 'var(--automation-node-trigger)',
      note: 'var(--automation-node-transfer)',
      qualify: 'var(--automation-node-trigger)',
      followup: 'var(--automation-node-chat)', trigger_stage: 'var(--automation-node-trigger)', trigger_webhook: 'var(--automation-node-trigger)', trigger_tag: 'var(--automation-node-trigger)', decision: 'var(--automation-node-decision)', transfer_closer: 'var(--automation-node-transfer)', chat_notification: 'var(--automation-node-chat)'
    };
    return colors[tool] || 'var(--color-text-primary)';
  }

  // ── Config ────────────────────────────────────────────────────────────────

  _openConfigPanel(step) {
    document.getElementById('nc-title').textContent = step.title;

    // NOVA FUNCIONALIDADE: antes, TODO nó (inclusive o Gatilho Inicial)
    // só tinha campos de título/descrição em texto livre — não existia
    // nenhuma forma real de escolher O QUE dispara o fluxo. O gatilho era
    // literalmente só uma etiqueta de texto, nunca uma condição de verdade.
    // Isso é resolvido aqui: nós do tipo 'trigger' ganham um seletor real
    // de evento, e os tipos de ação mais comuns ganham um campo próprio
    // além do título/descrição genéricos.
    const specificFieldsHTML = this._getSpecificConfigFields(step);

    document.getElementById('node-config-body').innerHTML = `
      <div class="nc-field">
        <label>Título da Etapa</label>
        <input type="text" class="form-input" id="nc-step-title" value="${escAutomations(step.title)}">
      </div>
      <div class="nc-field">
        <label>Descrição</label>
        <textarea class="form-textarea" id="nc-step-desc">${escAutomations(step.desc)}</textarea>
      </div>
      ${specificFieldsHTML}
    `;
    document.getElementById('node-config-panel').classList.remove('hidden');
  }

  /**
   * Campos de configuração específicos por tipo de nó. Os valores ficam
   * guardados em `step.config` (objeto livre, cada tipo usa suas próprias
   * chaves) e são lidos de volta em _applyConfig().
   */
  _getSpecificConfigFields(step) {
    step.config = step.config || {};

    if (this._activeWf()?.definition?.recipe === 'stale_lead_v1') {
      return step.id === 'notify'
        ? '<p class="nc-hint">O responsável ativo com acesso ao CRM recebe um único aviso no sino. Uma nova atualização do cadastro reinicia a contagem.</p>'
        : '<p class="nc-hint">A cada 5 minutos, verifica leads abertos há pelo menos 72 horas sem atualização. Inclui cadastros existentes e ignora arquivados, ganhos e perdidos.</p>';
    }
    if (this._isManagedRecipe(this._activeWf())) {
      if (step.id === 'task') return `<div class="nc-field"><label for="nc-task-title">Título da tarefa</label><input class="form-input" id="nc-task-title" maxlength="180" value="${escAutomations(step.config.taskTitle)}"></div>
        <div class="nc-field"><label for="nc-task-due">Prazo após criação (horas)</label><input type="number" class="form-input" id="nc-task-due" min="1" max="720" value="${escAutomations(step.config.dueHours)}"></div>
        <p class="nc-hint">Atribuída ao responsável atual do lead. Sem responsável ativo, fica sem atribuição.</p>`;
      if (this._activeWf().definition.recipe === 'first_contact_v1') {
        if (step.id === 'created') return '<p class="nc-hint">Somente cadastros novos na etapa Novo Lead, inclusive importações. Mover um lead existente para essa etapa não cria uma tarefa.</p>';
      } else if (this._proposalNodes().some(node => node.id === step.id)) return '<p class="nc-hint">Regra fixa do modelo: aguarda 48 horas em Proposta Enviada. Sair da etapa ou arquivar o lead cancela a espera.</p>';
    }

    if (step.type === 'condition') {
      const cfg = step.config;
      return `<div class="nc-field"><label>Campo do lead</label><select class="form-select" id="nc-condition-field"><option value="dealValue" ${cfg.field==='dealValue'?'selected':''}>Valor do negócio</option><option value="whatsappReplied" ${cfg.field==='whatsappReplied'?'selected':''}>Respondeu ao WhatsApp</option><option value="tag" ${cfg.field==='tag'?'selected':''}>Possui tag</option></select></div><div class="nc-field"><label>Operador</label><select class="form-select" id="nc-condition-operator"><option value="greater_than" ${cfg.operator==='greater_than'?'selected':''}>Maior que</option><option value="equals" ${cfg.operator==='equals'?'selected':''}>Igual a</option><option value="contains" ${cfg.operator==='contains'?'selected':''}>Contém</option></select></div><div class="nc-field"><label>Valor</label><input class="form-input" id="nc-condition-value" value="${escAutomations(cfg.value || '')}" placeholder="Ex.: 10000 ou Enterprise"></div><p class="nc-hint">Conecte as saídas <strong>Sim</strong> e <strong>Não</strong> ao adicionar os próximos nós.</p>`;
    }

    if (step.type === 'trigger') {
      const options = [
        { value: 'lead_created',   label: 'Quando um lead é criado' },
        { value: 'stage_changed',  label: 'Quando o estágio do lead muda' },
        { value: 'tag_added',      label: 'Quando uma tag é adicionada' },
        { value: 'task_overdue',   label: 'Quando uma tarefa vence' },
        { value: 'deal_won',       label: 'Quando um negócio é fechado (ganho)' },
        { value: 'deal_lost',      label: 'Quando um negócio é perdido' },
        { value: 'webhook_received', label: 'Formulário / Webhook recebido' },
        { value: 'score_changed', label: 'Quando score é alterado' },
        { value: 'manual',         label: 'Disparo manual' },
      ];
      const current = step.config.triggerType || 'lead_created';
      return `
        <div class="nc-field">
          <label>Evento de Disparo</label>
          <select class="form-select" id="nc-trigger-type">
            ${options.map(o => `<option value="${o.value}" ${o.value === current ? 'selected' : ''}>${escAutomations(o.label)}</option>`).join('')}
          </select>
          <div class="nc-field"><label>Filtro / valor do gatilho</label><input class="form-input" id="nc-trigger-filter" value="${escAutomations(step.config.filter || '')}" placeholder="Ex.: Agendado, Enterprise ou /forms/site"></div>
        </div>
      `;
    }

    if (step.tool === 'whatsapp') {
      return `
        <div class="nc-field"><label>Template WhatsApp</label><select class="form-select" id="nc-config-template"><option value="welcome" ${(step.config.template||'welcome')==='welcome'?'selected':''}>Boas-vindas</option><option value="follow_up" ${step.config.template==='follow_up'?'selected':''}>Follow-up</option><option value="custom" ${step.config.template==='custom'?'selected':''}>Personalizado</option></select></div>
        <div class="nc-field">
          <label>Mensagem — use {{lead.name}} e {{lead.company}}</label>
          <textarea class="form-textarea" id="nc-config-message" placeholder="Olá {{lead.name}}, tudo bem?">${escAutomations(step.config.message || '')}</textarea>
        </div>
      `;
    }

    if (step.tool === 'email') {
      return `
        <div class="nc-field">
          <label>Assunto do E-mail</label>
          <input type="text" class="form-input" id="nc-config-subject" value="${escAutomations(step.config.subject || '')}" placeholder="Assunto...">
        </div>
        <div class="nc-field"><label>Mensagem — use {{lead.name}} e {{lead.company}}</label><textarea class="form-textarea" id="nc-config-message" placeholder="Olá {{lead.name}}, gostaria de retomar nossa conversa.">${escAutomations(step.config.message || '')}</textarea></div>
        <div class="nc-field"><label>Texto do botão (opcional)</label><input class="form-input" id="nc-email-cta-label" value="${escAutomations(step.config.ctaLabel || '')}" placeholder="Agendar conversa"></div>
        <div class="nc-field"><label>URL do botão (opcional)</label><input type="url" class="form-input" id="nc-email-cta-url" value="${escAutomations(step.config.ctaUrl || '')}" placeholder="https://..."></div>
      `;
    }

    if (step.tool === 'delay') {
      return `
        <div class="nc-row"><div class="nc-field"><label>Quantidade</label><input type="number" class="form-input" id="nc-delay-amount" min="1" value="${step.config.amount || step.config.hours || 2}"></div><div class="nc-field"><label>Unidade</label><select class="form-select" id="nc-delay-unit"><option value="minutes" ${step.config.unit==='minutes'?'selected':''}>Minutos</option><option value="hours" ${(!step.config.unit || step.config.unit==='hours')?'selected':''}>Horas</option><option value="days" ${step.config.unit==='days'?'selected':''}>Dias</option></select></div></div>
      `;
    }

    if (step.tool === 'task') return `<div class="nc-field"><label>Título da tarefa</label><input class="form-input" id="nc-task-title" value="${escAutomations(step.config.taskTitle || '')}"></div><div class="nc-row"><div class="nc-field"><label>Prazo (horas)</label><input type="number" class="form-input" id="nc-task-due" min="1" value="${step.config.dueHours || 24}"></div><div class="nc-field"><label>Atribuir para</label><select class="form-select" id="nc-task-assignee"><option value="owner">Dono do lead</option><option value="sdr">SDR</option><option value="closer">Closer</option></select></div></div>`;

    if (step.tool === 'transfer_closer') return `<div class="nc-field"><label>Modo de atribuição</label><select class="form-select" id="nc-transfer-mode"><option value="round_robin">Round-robin</option><option value="specific">Closer específico</option></select></div><div class="nc-field"><label>ID do closer (quando específico)</label><input class="form-input" id="nc-transfer-closer" value="${escAutomations(step.config.closerId || '')}"></div>`;

    if (step.tool === 'chat_notification') return `<div class="nc-field"><label>Destinatário</label><select class="form-select" id="nc-chat-recipient"><option value="owner">Dono do lead</option><option value="closer">Closer</option><option value="team">Canal geral da equipe</option></select></div><div class="nc-field"><label>Mensagem</label><textarea class="form-textarea" id="nc-chat-message">${escAutomations(step.config.message || '')}</textarea></div>`;

    if (step.tool === 'webhook') {
      return `
        <div class="nc-field">
          <label>URL do Webhook</label>
          <input type="url" class="form-input" id="nc-config-url" value="${escAutomations(step.config.url || '')}" placeholder="https://...">
        </div>
        <div class="nc-field"><label>Payload JSON</label><textarea class="form-textarea" id="nc-webhook-payload" placeholder='{"lead":"{{lead.name}}"}'>${escAutomations(step.config.payload || '')}</textarea></div>
      `;
    }

    return `
      <div class="nc-field">
        <label>Configurações Específicas</label>
        <p style="font-size:12px;color:var(--text-muted)">Este tipo de nó não tem parâmetros adicionais.</p>
      </div>
    `;
  }

  _closeConfigPanel() {
    document.getElementById('node-config-panel').classList.add('hidden');
    // BUGFIX (relatado como "automação não funciona direito"): esta linha
    // zerava this._activeStepId toda vez que o painel de configuração
    // fechava — inclusive logo depois de configurar um nó recém-criado.
    // Como _addNode() só auto-conecta o próximo nó ao anterior quando
    // this._activeStepId aponta pro nó anterior, isso quebrava a
    // construção de fluxo em cadeia: adicionar um nó, configurá-lo, e
    // adicionar o próximo NUNCA conectava os dois — o segundo nó nascia
    // solto, sobrepondo o primeiro na mesma posição (400, 100), sem linha
    // nenhuma entre eles. _renderNodes() já usa _activeStepId pra decidir
    // o destaque visual do nó selecionado, então simplesmente não zerar
    // aqui preserva a seleção corretamente sem efeito colateral.
    this._drawLines();
    this._renderNodes(this._activeWf());
  }

  async _deleteActiveNode() {
    const wf = this._activeWf();
    const nodes = wf?.nodes || wf?.steps || [];
    const node = nodes.find(item => item.id === this._activeStepId);
    if (!wf || !node) {
      this._state.toastWarn('Nenhum nó selecionado', 'Selecione uma caixa no canvas antes de excluir.');
      return;
    }

    const confirmFn = window.ibexConfirm || (async options => window.confirm(options.message));
    const confirmed = await confirmFn({
      title: 'Excluir nó?',
      message: `“${node.title || 'Este nó'}” e todas as suas conexões serão removidos do fluxo.`,
      confirmLabel: 'Excluir nó',
      cancelLabel: 'Cancelar',
      isDanger: true
    });
    if (!confirmed) return;

    const deletedId = node.id;
    this._selectedEdgeId = null;
    wf.nodes = nodes.filter(item => item.id !== deletedId);
    wf.steps = wf.nodes;

    /* Remove referências de entrada, saída e ramificações para não deixar
       edges órfãs no JSON salvo no Supabase. */
    wf.nodes.forEach(item => {
      item.next = (Array.isArray(item.next) ? item.next : []).filter(id => id !== deletedId);
      if (item.branches) {
        item.branches.yes = (Array.isArray(item.branches.yes) ? item.branches.yes : []).filter(id => id !== deletedId);
        item.branches.no = (Array.isArray(item.branches.no) ? item.branches.no : []).filter(id => id !== deletedId);
      }
    });

    this._activeStepId = null;
    this._syncEdges(wf);
    this._closeConfigPanel();
    this._renderNodes(wf);
    this._drawLines();
    this._renderSidebar(document.getElementById('wf-search')?.value || '');
    this._save();
    this._state.toastSuccess('Nó excluído', 'A caixa e suas conexões foram removidas do fluxo.');
  }

  _applyConfig() {
    const wf = this._activeWf();
    const step = wf.steps.find(s => s.id === this._activeStepId);
    if (step) {
      if (this._isManagedRecipe(wf) && step.id === 'task') {
        const hours = Number(document.getElementById('nc-task-due')?.value);
        if (!document.getElementById('nc-task-title')?.value.trim() || !Number.isInteger(hours) || hours < 1 || hours > 720) {
          this._state.toastWarn('Confira a tarefa', 'Informe o título e um prazo inteiro de 1 a 720 horas.');
          return;
        }
      }
      step.title = document.getElementById('nc-step-title').value;
      step.desc = document.getElementById('nc-step-desc').value;
      step.config = step.config || {};

      // Lê os campos específicos por tipo, se existirem no DOM atual
      const triggerSel = document.getElementById('nc-trigger-type');
      if (triggerSel) step.config.triggerType = triggerSel.value;
      const triggerFilter = document.getElementById('nc-trigger-filter');
      if (triggerFilter) step.config.filter = triggerFilter.value;

      const conditionField = document.getElementById('nc-condition-field');
      if (conditionField) {
        step.config.field = conditionField.value;
        step.config.operator = document.getElementById('nc-condition-operator')?.value || 'equals';
        step.config.value = document.getElementById('nc-condition-value')?.value || '';
      }

      const templateField = document.getElementById('nc-config-template');
      if (templateField) step.config.template = templateField.value;

      const msgField = document.getElementById('nc-config-message');
      if (msgField) step.config.message = msgField.value;

      const subjField = document.getElementById('nc-config-subject');
      if (subjField) step.config.subject = subjField.value;
      const emailCtaLabel = document.getElementById('nc-email-cta-label');
      if (emailCtaLabel) {
        step.config.ctaLabel = emailCtaLabel.value;
        step.config.ctaUrl = document.getElementById('nc-email-cta-url')?.value || '';
      }

      const delayAmount = document.getElementById('nc-delay-amount');
      if (delayAmount) {
        step.config.amount = Math.max(1, Number(delayAmount.value) || 1);
        step.config.unit = document.getElementById('nc-delay-unit')?.value || 'hours';
      }

      const taskTitle = document.getElementById('nc-task-title');
      if (taskTitle) {
        step.config.taskTitle = taskTitle.value;
        step.config.dueHours = Math.max(1, Number(document.getElementById('nc-task-due')?.value) || 24);
        step.config.assignee = document.getElementById('nc-task-assignee')?.value || 'owner';
      }

      const transferMode = document.getElementById('nc-transfer-mode');
      if (transferMode) {
        step.config.mode = transferMode.value;
        step.config.closerId = document.getElementById('nc-transfer-closer')?.value || '';
      }

      const chatRecipient = document.getElementById('nc-chat-recipient');
      if (chatRecipient) {
        step.config.recipient = chatRecipient.value;
        step.config.message = document.getElementById('nc-chat-message')?.value || '';
      }

      const urlField = document.getElementById('nc-config-url');
      if (urlField) step.config.url = urlField.value;
      const payloadField = document.getElementById('nc-webhook-payload');
      if (payloadField) step.config.payload = payloadField.value;

      this._syncEdges(wf);
      this._save();
      this._renderNodes(wf);
      this._drawLines();
      this._state.toastSuccess('Atualizado', this._isManagedRecipe(wf)
        ? 'Clique em Salvar Fluxo para confirmar a configuração.' : 'Nó configurado com sucesso.');
      this._closeConfigPanel();
    }
  }

  async _save() {
    const wf = this._activeWf();
    if (wf) {
      // A live recipe changes only on explicit Save. Never publish a half-edited graph.
      if (this._isManagedRecipe(wf)) return;
      this._syncEdges(wf);
      const validation = this._validateGraph(wf);
      if ((!validation.valid && wf.active) || validation.errors.some(error => /loop|circular|inexistente/i.test(error))) return;
      try { await this._persistWorkflow(wf); }
      catch (error) { this._state.toastError('Falha ao salvar fluxo', error.message || 'Tente salvar novamente.'); }
    }
  }

  _persistWorkflow(wf) {
    const assertScope = this._storage.captureActiveRecordScope?.();
    const snapshot = JSON.parse(JSON.stringify(wf));
    if (this._isManagedRecipe(snapshot)) {
      snapshot.definition = {recipe:snapshot.definition.recipe, nodes:snapshot.nodes, edges:snapshot.edges};
    }
    const pending = (this._saveQueue || Promise.resolve()).catch(() => {}).then(async () => {
      assertScope?.();
      const result = await this._storage.saveAutomation(snapshot);
      if (result?.team_id) {
        wf.team_id = result.team_id;
        wf.version = result.version;
      }
      return result;
    });
    this._saveQueue = pending;
    return pending;
  }

  /** Produz a representação canônica do grafo para o JSONB do Supabase. */
  _syncEdges(wf) {
    if (!wf) return;
    const previous = new Map((wf.edges || []).map(edge => [edge.id, edge]));
    const valid = new Set((wf.nodes || wf.steps || []).map(node => node.id));
    const pairs = new Set();
    wf.edges = (wf.steps || wf.nodes || []).flatMap(step => [
      ...(step.next || []).map(target => ({ id: `${step.id}:next:${target}`, source: step.id, target, sourceHandle: 'right' })),
      ...(step.branches?.yes || []).map(target => ({ id: `${step.id}:yes:${target}`, source: step.id, target, sourceHandle: 'right', label: 'Sim' })),
      ...(step.branches?.no || []).map(target => ({ id: `${step.id}:no:${target}`, source: step.id, target, sourceHandle: 'bottom', label: 'Não' })),
    ]).filter(edge => {
      const pair = `${edge.source}:${edge.target}`;
      if (!valid.has(edge.target) || pairs.has(pair)) return false;
      pairs.add(pair);
      return true;
    }).map(edge => {
      const saved = previous.get(edge.id);
      return { ...edge, sourceHandle: saved?.sourceHandle || edge.sourceHandle, targetHandle: saved?.targetHandle || 'top' };
    });
  }

  /**
   * Validação estrutural independente da UI. Impede nós órfãos, referência
   * inválida, mais de um nó inicial não-gatilho e ciclos de execução.
   */
  _validateGraph(wf) {
    const nodes = wf?.steps || [];
    if (!nodes.length) return { valid: false, errors: ['Adicione um gatilho inicial ao fluxo.'] };
    const byId = new Map(nodes.map(node => [node.id, node]));
    const incoming = new Map(nodes.map(node => [node.id, 0]));
    const errors = [];

    for (const edge of wf.edges || []) {
      if (!byId.has(edge.source) || !byId.has(edge.target)) {
        errors.push('Há uma conexão apontando para um nó inexistente.');
        continue;
      }
      incoming.set(edge.target, (incoming.get(edge.target) || 0) + 1);
    }

    const roots = nodes.filter(node => incoming.get(node.id) === 0);
    const triggers = nodes.filter(node => node.type === 'trigger');
    if (!triggers.length) errors.push('O fluxo precisa ter um gatilho inicial.');
    if (!roots.length) errors.push('Não existe um nó inicial; verifique conexões circulares.');
    if (roots.some(node => node.type !== 'trigger')) errors.push('Todo nó inicial deve ser um gatilho.');

    for (const node of nodes.filter(node => node.type === 'condition')) {
      if (!(node.branches?.yes || []).length || !(node.branches?.no || []).length) {
        errors.push(`A decisão “${node.title}” precisa ter as saídas Sim e Não conectadas.`);
      }
    }

    const visited = new Set();
    const active = new Set();
    const visit = id => {
      if (active.has(id)) { errors.push('O fluxo contém um loop infinito.'); return; }
      if (visited.has(id) || !byId.has(id)) return;
      visited.add(id); active.add(id);
      const node = byId.get(id);
      [...(node.next || []), ...(node.branches?.yes || []), ...(node.branches?.no || [])].forEach(visit);
      active.delete(id);
    };
    roots.forEach(node => visit(node.id));
    if (visited.size !== nodes.length) errors.push('Existem nós soltos ou inacessíveis a partir do gatilho.');
    return { valid: errors.length === 0, errors: [...new Set(errors)] };
  }

  async _openExecutionHistory() {
    const revision = this._workspaceRevision;
    const wf = this._activeWf();
    if (!wf) return;
    let logs = [];
    try {
      if (window.IbexSupabase?.enabled) logs = await window.IbexSupabase.getAutomationExecutionLogs(wf.id);
    } catch (error) {
      console.warn('[Automations] Não foi possível carregar o histórico:', error);
    }

    if (this._workspaceRevision !== revision || this._activeWfId !== wf.id) return;
    let overlay = document.getElementById('modal-execution-history');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'modal-execution-history';
      overlay.className = 'modal-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      document.body.appendChild(overlay);
    }
    const rows = logs.length ? logs.map(log => {
      const started = new Date(log.started_at);
      const finished = log.finished_at ? new Date(log.finished_at) : null;
      const duration = finished ? `${Math.max(0, Math.round((finished - started) / 1000))} s` : 'em andamento';
      const payload = escAutomations(JSON.stringify(log.payload || {}, null, 2));
      return `
      <li class="execution-log-row">
        <span class="execution-status status-${escAutomations(log.status)}">${escAutomations(log.status)}</span>
        <div><strong>${escAutomations(log.message || 'Execução do fluxo')}</strong><small>Nó: ${escAutomations(log.node_id || 'inicial')} · ${started.toLocaleString('pt-BR')} · ${duration}</small><details><summary>Payload</summary><pre>${payload}</pre></details></div>
      </li>`;
    }).join('') : '<li class="execution-log-empty">Nenhuma execução registrada para este fluxo.</li>';
    overlay.innerHTML = `<div class="modal-backdrop"></div><div class="modal execution-history-modal"><div class="modal-header"><h2 class="modal-title">Histórico de Execuções</h2><button class="modal-close-btn" aria-label="Fechar histórico">×</button></div><div class="modal-body"><p class="execution-history-subtitle">${escAutomations(wf.title)}</p><ul class="execution-log-list">${rows}</ul></div></div>`;
    const close = () => { overlay.setAttribute('hidden', ''); overlay.innerHTML = ''; };
    overlay.querySelector('.modal-backdrop')?.addEventListener('click', close);
    overlay.querySelector('.modal-close-btn')?.addEventListener('click', close);
    overlay.removeAttribute('hidden');
  }

  _svgFor(icon, size = 18) {
    const paths = {
      zap: `<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>`,
      mail: `<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>`,
      'check-square': `<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>`,
      'message-circle': `<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>`,
      clock: `<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>`,
      link: `<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>`,
      'edit-2': `<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>`,
      award: `<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>`,
      calendar: `<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>`,
      settings: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`,
    };
    const d = paths[icon] || paths.settings;
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  }
}

Ibex.register((app) => {
  if (app.state.getCurrentPage() === 'automations') {
    new AutomationsController(app);
  }
});
