'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function controller(leads, tasks = [], environment = {}) {
  const context = vm.createContext({ window: { Ibex: { register() {} } }, console, Date, ...environment });
  vm.runInContext(`${fs.readFileSync(path.join(__dirname, '../js/pipeline.js'), 'utf8')}\nthis.Controller = PipelineController;`, context);
  const instance = Object.create(context.Controller.prototype);
  Object.assign(instance, { _leads: leads, _tasks: tasks, _filterOwner: 'all', _filterTag: 'all', _filterQuery: '', _sortMode: 'activity' });
  return instance;
}
const ids = leads => Array.from(leads, lead => lead.id);

test('Kanban prioriza atrasadas, hoje, sem atividade e futuras sem modificar dados', () => {
  const now = new Date(2026, 10, 11, 12);
  const leads = [
    { id: 'future', stage: 'new', heatScore: 99 },
    { id: 'none', stage: 'new', heatScore: 90 },
    { id: 'today', stage: 'new', heatScore: 20 },
    { id: 'overdue', stage: 'new', heatScore: 1 },
  ];
  const tasks = [
    { id: 'f', leadId: 'future', status: 'pending', dueDate: new Date(2026, 10, 12, 9).toISOString() },
    { id: 't', leadId: 'today', status: 'pending', dueDate: new Date(2026, 10, 11, 9).toISOString() },
    { id: 'o', leadId: 'overdue', status: 'pending', dueDate: new Date(2026, 10, 10, 9).toISOString() },
    { id: 'done', leadId: 'none', status: 'done', dueDate: new Date(2026, 10, 9, 9).toISOString() },
  ];
  const before = JSON.stringify({ leads, tasks });
  const board = controller(leads, tasks);
  assert.deepEqual(ids(board._getColumnLeads('new', now)), ['overdue', 'today', 'none', 'future']);
  assert.equal(JSON.stringify({ leads, tasks }), before);
});

test('ordenação e modo compacto restauram somente a visão do usuário e equipe atuais', () => {
  const values = new Map();
  const localStorage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) };
  const make = (team, user) => {
    const board = controller([], [], { localStorage, document: { getElementById: () => null } });
    board._storage = { getPipelineStorageKey: () => `ibex_pipelines_v1:${team}`, getCurrentUser: () => ({ id: user }) };
    board._compact = false;
    return board;
  };
  const first = make('team-a', 'user-a');
  first._sortMode = 'value'; first._compact = true; first._saveViewPreference();
  const restored = make('team-a', 'user-a'); restored._loadViewPreference();
  assert.equal(restored._sortMode, 'value'); assert.equal(restored._compact, true);
  for (const board of [make('team-b', 'user-a'), make('team-a', 'user-b')]) {
    board._loadViewPreference(); assert.equal(board._sortMode, 'activity'); assert.equal(board._compact, false);
  }
  const anonymous = make('team-a', ''); anonymous._sortMode = 'closing'; anonymous._saveViewPreference();
  assert.equal(values.size, 1, 'sem identidade completa a preferência não é persistida');
});

test('controle de ordenação atualiza a visão, persiste a escolha e ignora valores desconhecidos', () => {
  const handlers = {};
  const select = { value: '', addEventListener: (name, handler) => { handlers[name] = handler; } };
  const board = controller([], [], { document: { getElementById: id => id === 'pipeline-sort' ? select : null } });
  let renders = 0; let saves = 0;
  board._renderBoard = () => { renders++; }; board._saveViewPreference = () => { saves++; };
  board._bindPageControls();
  handlers.change({ target: { value: 'closing' } });
  assert.equal(board._sortMode, 'closing'); assert.equal(renders, 1); assert.equal(saves, 1);
  handlers.change({ target: { value: 'unknown' } });
  assert.equal(board._sortMode, 'closing'); assert.equal(renders, 1);
});

test('cartão exibe a próxima tarefa com texto escapado e estado sem atividade honesto', () => {
  const board = controller([], [{ id: 'task', leadId: 'a', title: '<Retornar>', status: 'pending', dueDate: '2000-01-01T09:00:00' }]);
  Object.assign(board, { _users: [], _tagsLib: [] });
  const stage = { id: 'new', color: '#6366f1', bg: '' };
  const lead = { id: 'a', stage: 'new', fullName: 'Ana', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  const html = board._buildCardHTML(lead, stage);
  assert.match(html, /Atividade atrasada/); assert.match(html, /&lt;Retornar&gt;/); assert.doesNotMatch(html, /<Retornar>/);
  assert.match(board._buildCardHTML({ ...lead, id: 'b' }, stage), /Sem próxima atividade/);
});

test('atividade ignora tarefas concluídas, inválidas e de outro lead e escolhe o menor prazo aberto', () => {
  const board = controller([], [
    { id: 'done', leadId: 'a', status: 'done', dueDate: '2026-11-01T09:00:00' },
    { id: 'other', leadId: 'b', status: 'pending', dueDate: '2026-11-01T09:00:00' },
    { id: 'invalid', leadId: 'a', status: 'pending', dueDate: 'invalid' },
    { id: 'later', leadId: 'a', status: 'pending', dueDate: '2026-11-13T09:00:00' },
    { id: 'next', leadId: 'a', status: 'pending', dueDate: '2026-11-12T09:00:00' },
  ]);
  const activity = board._getLeadActivity({ id: 'a' }, new Date(2026, 10, 11, 12));
  assert.equal(activity.state, 'future');
  assert.equal(activity.task.id, 'next');
  assert.equal(board._getLeadActivity({ id: 'missing' }).state, 'none');
});

test('ordenação por calor, valor e fechamento mantém desempate estável e datas ausentes no fim', () => {
  const board = controller([
    { id: 'a', stage: 'new', heatScore: 10, dealValue: 100, closingDate: null },
    { id: 'b', stage: 'new', heatScore: 50, dealValue: 200, closingDate: '2026-11-15' },
    { id: 'c', stage: 'new', heatScore: 50, dealValue: 300, closingDate: '2026-11-12' },
  ]);
  board._sortMode = 'heat'; assert.deepEqual(ids(board._getColumnLeads('new')), ['b', 'c', 'a']);
  board._sortMode = 'value'; assert.deepEqual(ids(board._getColumnLeads('new')), ['c', 'b', 'a']);
  board._sortMode = 'closing'; assert.deepEqual(ids(board._getColumnLeads('new')), ['c', 'b', 'a']);
  board._sortMode = 'activity'; assert.deepEqual(ids(board._getColumnLeads('new')), ['b', 'c', 'a']);
});

test('ordenação preserva filtros e prioriza o menor prazo dentro da mesma categoria', () => {
  const board = controller([
    { id: 'late', stage: 'new', owner: 'u1', tags: ['vip'], company: 'IBEX', heatScore: 90 },
    { id: 'early', stage: 'new', owner: 'u1', tags: ['vip'], company: 'IBEX', heatScore: 10 },
    { id: 'other-owner', stage: 'new', owner: 'u2', tags: ['vip'], company: 'IBEX', heatScore: 100 },
    { id: 'other-stage', stage: 'won', owner: 'u1', tags: ['vip'], company: 'IBEX', heatScore: 100 },
  ], [
    { id: 't1', leadId: 'late', status: 'pending', dueDate: '2026-11-15T09:00:00' },
    { id: 't2', leadId: 'early', status: 'pending', dueDate: '2026-11-12T09:00:00' },
  ]);
  Object.assign(board, { _filterOwner: 'u1', _filterTag: 'vip', _filterQuery: 'ibex' });
  assert.deepEqual(ids(board._getColumnLeads('new', new Date(2026, 10, 11, 12))), ['early', 'late']);
});

test('ações rápidas validam o lead e criam tarefa com o vínculo da rota existente', () => {
  const handlers = {};
  const location = { href: '' };
  const boardElement = { addEventListener: (name, fn) => { handlers[name] = fn; } };
  const board = controller([], [], { window: { Ibex: { register() {} }, location } });
  let errors = 0;
  board._storage = { getLeadById: id => id === 'lead/a' ? { id } : null };
  board._state = { toastError: () => { errors++; } };
  board._bindQuickActions(boardElement);
  const fire = (dataset) => {
    const button = { dataset };
    const event = { target: { closest: () => button }, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    handlers.click(event); return event;
  };
  assert.equal(fire({ taskLeadId: 'lead/a' }).stopped, true);
  assert.equal(location.href, 'tasks.html?leadId=lead%2Fa');
  location.href = '';
  assert.equal(fire({ dealDetailLead: 'lead/a' }).stopped, undefined, 'o detalhe válido continua até o drawer compartilhado');
  assert.equal(location.href, '');
  assert.equal(fire({ taskLeadId: 'missing' }).stopped, true);
  assert.equal(fire({ dealDetailLead: 'missing' }).stopped, true);
  assert.equal(errors, 2); assert.equal(location.href, '');
});

test('card oferece botões nomeados para tarefa e detalhes sem submissão de formulário', () => {
  const board = controller([], []); Object.assign(board, { _users: [], _tagsLib: [] });
  const html = board._buildCardHTML({ id: 'a', stage: 'new', fullName: 'Ana', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, { id: 'new', color: '#6366f1', bg: '' });
  assert.match(html, /type="button"[^>]*data-task-lead-id="a"[^>]*aria-label="Criar tarefa/);
  assert.match(html, /type="button"[^>]*data-deal-detail-lead="a"[^>]*aria-label="Abrir detalhes/);
});

test('cartão Kanban reserva uma área para textos longos e a coluna mantém scroll', () => {
  const board = controller([], []); Object.assign(board, { _users: [], _tagsLib: [] });
  const html = board._buildCardHTML({
    id: 'a', stage: 'new', fullName: 'Empresa com um nome muito longo para o cartão',
    company: 'Nome comercial muito longo que não pode cobrir outro conteúdo',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  }, { id: 'new', color: '#6366f1', bg: '' });
  const css = fs.readFileSync(path.join(__dirname, '../css/pipeline.css'), 'utf8');

  assert.match(html, /class="kanban-card-identification"/);
  assert.match(css, /\.kanban-card-identification\s*\{[\s\S]*min-width:\s*0/);
  assert.match(css, /\.kanban-card-name\s*\{[\s\S]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.kanban-card-company\s*\{[\s\S]*white-space:\s*normal/);
  assert.match(css, /\.kanban-cards\s*\{[\s\S]*overflow-y:\s*auto[\s\S]*min-height:\s*0/);
});

test('modo compacto mantém espaço real para identificação e não corta o cartão', () => {
  const css = fs.readFileSync(path.join(__dirname, '../css/pipeline.css'), 'utf8');

  assert.match(css, /\.kanban-board--compact \.kanban-card\s*\{[\s\S]*min-height:\s*112px[\s\S]*height:\s*auto[\s\S]*max-height:\s*none/);
  assert.match(css, /\.kanban-board--compact \.kanban-card-header\s*\{[\s\S]*min-height:\s*44px/);
});

test('cards do Kanban não encolhem para caber todos na coluna', () => {
  const css = fs.readFileSync(path.join(__dirname, '../css/pipeline.css'), 'utf8');
  const cardRule = css.match(/\.kanban-card\s*\{([^}]*)\}/)?.[1] || '';

  assert.match(cardRule, /flex:\s*0\s+0\s+auto/);
});

test('teclado de um botão interno não aciona a navegação do corpo do card', () => {
  const handlers = {};
  let cardClicks = 0;
  const card = { dataset: { leadId: 'a' }, addEventListener: (name, fn) => { handlers[name] = fn; }, click: () => { cardClicks++; } };
  const element = { querySelectorAll: selector => selector === '.kanban-card' ? [card] : [], querySelector: () => null };
  const board = controller([], [], { document: { getElementById: () => element } });
  board._bindQuickActions = () => {}; board._initDragDrop = () => {};
  board._bindColumnEvents();
  handlers.keydown({ key: 'Enter', target: {}, preventDefault() { assert.fail('não deve consumir a tecla do botão'); } });
  assert.equal(cardClicks, 0);
  handlers.keydown({ key: 'Enter', target: card, preventDefault() {} });
  assert.equal(cardClicks, 1);
});
