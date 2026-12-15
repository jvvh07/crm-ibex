'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function loadPipelineController({ elements = new Map() } = {}) {
  const document = {
    getElementById: id => elements.get(id) || null,
    addEventListener() {},
    createElement: () => ({ appendChild() {}, style: {} }),
  };
  const context = vm.createContext({
    Date,
    console,
    document,
    window: { Ibex: { register() {} }, location: {} },
    FormData: class {
      constructor(form) { this._values = form.values; }
      get(name) { return this._values[name] ?? null; }
    },
    requestAnimationFrame: callback => callback(),
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(`${read('js/pipeline.js')}\nthis.PipelineController = PipelineController;`, context);
  return context.PipelineController;
}

test('a UI compartilhada deixa o formulário de lead para o controlador de Pipeline', () => {
  const ui = read('js/ui.js');

  assert.match(ui, /if\s*\(window\._leadsCtrl\s*\|\|\s*window\._pipelineCtrl\)\s*\{\s*e\.preventDefault\(\);\s*return;/);
});

test('Pipeline bloqueia uma segunda gravação enquanto o primeiro lead está pendente', () => {
  const pipeline = read('js/pipeline.js');

  assert.match(pipeline, /if\s*\(this\._isSavingLead\)\s*return/);
  assert.match(pipeline, /this\._isSavingLead\s*=\s*true/);
  assert.match(pipeline, /finally\s*\{[\s\S]{0,180}this\._isSavingLead\s*=\s*false/);
});

test('dois submits concorrentes do Pipeline executam uma única criação de lead', async () => {
  const cnpj = { value: '', dataset: {}, addEventListener() {} };
  const leadId = { value: '' };
  const Controller = loadPipelineController({ elements: new Map([['lf-cnpj', cnpj], ['lf-lead-id', leadId]]) });
  let resolveCreate;
  let createCalls = 0;
  const storage = {
    getLeads: () => [], getUsers: () => [], getTags: () => [],
    findPotentialDuplicate: () => null,
    captureActiveRecordScope: () => () => {},
    createLead: async () => { createCalls += 1; await new Promise(resolve => { resolveCreate = resolve; }); },
  };
  const controller = new Controller(storage, { toastSuccess() {}, toastError() {} });
  const submitButton = { disabled: false, setAttribute() {}, removeAttribute() {} };
  const form = {
    querySelector: () => submitButton,
    values: { firstName: 'Ana', lastName: 'Silva', email: 'ana@empresa.test', company: 'Empresa', stage: 'new' },
  };

  const firstSave = controller._handleLeadSave(form);
  const secondSave = controller._handleLeadSave(form);
  // Duplicate detection is awaited before persistence begins.
  await Promise.resolve();
  assert.equal(createCalls, 1);
  assert.equal(submitButton.disabled, true);

  resolveCreate();
  await Promise.all([firstSave, secondSave]);
  assert.equal(createCalls, 1);
  assert.equal(submitButton.disabled, false);
});

test('Pipeline espera o app pronto antes de criar o controlador', () => {
  const pipeline = read('js/pipeline.js');

  assert.match(pipeline, /window\.Ibex\.register\(initPipelinePage\)/);
  assert.doesNotMatch(pipeline, /document\.addEventListener\('DOMContentLoaded',\s*initPipelinePage\)/);
});

test('Pipeline resolve estágios no momento da renderização', () => {
  const pipeline = read('js/pipeline.js');

  assert.doesNotMatch(pipeline, /const STAGES\s*=\s*getStages\(\);/);
  assert.match(pipeline, /const stages\s*=\s*getStages\(\);[\s\S]{0,300}stages\.map/);
});

test('Pipeline mantém um único ciclo de listeners delegados do quadro', () => {
  const pipeline = read('js/pipeline.js');

  assert.match(pipeline, /this\._boardEventsBound\s*=\s*true/);
  assert.match(pipeline, /if\s*\(this\._boardEventsBound\)\s*return/);
  assert.doesNotMatch(pipeline, /this\._refresh\(\);\s*\n\s*dragCard\s*=\s*null/);
});

test('controles visíveis do card e de personalização não disputam a navegação do Kanban', () => {
  const pipeline = read('js/pipeline.js');

  assert.match(pipeline, /e\.target\.closest\('button, a, input, select, textarea, \[data-deal-detail-lead\]'\)/);
  assert.match(pipeline, /kanban-add-col-btn[\s\S]{0,260}pipeline-builder\.html/);
});

test('arrastar uma ação do card não inicia drag nem permite mudar estágio', async () => {
  const Controller = loadPipelineController();
  const controller = Object.create(Controller.prototype);
  const handlers = {};
  const board = { addEventListener: (name, fn) => { handlers[name] = fn; }, querySelectorAll: () => [] };
  let moves = 0;
  controller._storage = { moveLeadStage: () => { moves++; } };
  controller._initDragDrop(board);
  let prevented = false;
  const button = { closest: () => ({}) };
  handlers.dragstart({ target: button, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(controller._dragLeadId, undefined);
  await handlers.drop({ preventDefault() {}, target: { closest: () => ({ dataset: { dropZone: 'qualified' } }) } });
  assert.equal(moves, 0);
});
