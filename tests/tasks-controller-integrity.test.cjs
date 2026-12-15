'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTasksController(windowOverrides = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'tasks.js'), 'utf8');
  const window = { Ibex: { register() {} }, ...windowOverrides };
  const context = { window, Ibex: window.Ibex, document: null, URLSearchParams, URL, Date, console };
  vm.runInNewContext(`${source}\nglobalThis.__TasksController = TasksController;`, context);
  return { TasksController: context.__TasksController, context };
}

function saveHarness() {
  const elements = new Map();
  for (const [id, value] of Object.entries({
    'tf-id': '', 'tf-lead': '', 'tf-title': 'Retornar proposta', 'tf-type': 'follow_up',
    'tf-priority': 'medium', 'tf-due': '', 'tf-notes': '',
  })) elements.set(id, { value, disabled: false, attributes: new Map(), setAttribute(name, value) { this.attributes.set(name, value); }, removeAttribute(name) { this.attributes.delete(name); } });
  elements.set('btn-save-task', { disabled: false, attributes: new Map(), setAttribute(name, value) { this.attributes.set(name, value); }, removeAttribute(name) { this.attributes.delete(name); } });
  return elements;
}

test('criação de tarefa ignora submit repetido enquanto a primeira gravação está pendente', async () => {
  const elements = saveHarness();
  const { TasksController, context } = loadTasksController();
  let createCalls = 0;
  let release;
  const write = new Promise(resolve => { release = resolve; });
  const controller = {
    _isSavingTask: false,
    _storage: {
      getLeadById: () => null,
      createTask: async () => { createCalls += 1; await write; },
      updateTask: async () => assert.fail('não deve editar uma nova tarefa'),
    },
    _state: { toastSuccess() {}, toastError: (...args) => assert.fail(`erro inesperado: ${args.join(' ')}`) },
    _closeModal() {}, _render() {},
  };
  const controllerContext = { ...controller };
  context.document = { getElementById: id => elements.get(id) };
  const run = (event = { preventDefault() {} }) => TasksController.prototype._handleSave.call(controllerContext, event);
  const first = run();
  const second = run();
  assert.equal(createCalls, 1);
  assert.equal(elements.get('btn-save-task').disabled, true);
  release();
  await Promise.all([first, second]);
  assert.equal(elements.get('btn-save-task').disabled, false);
});

test('falha ao excluir tarefa preserva o modal e informa o usuário', async () => {
  const elements = new Map([['tf-id', { value: 'task-1' }]]);
  const { TasksController, context } = loadTasksController({ ibexConfirm: async () => true });
  let feedback;
  let closed = false;
  const controller = {
    _storage: { deleteTask: async () => { throw new Error('Rede indisponível'); } },
    _state: { toastSuccess: () => assert.fail('não deve confirmar exclusão'), toastError: (...args) => { feedback = args; } },
    _closeModal: () => { closed = true; }, _render: () => assert.fail('não deve renderizar exclusão falha'),
  };
  context.document = { getElementById: id => elements.get(id) };
  await TasksController.prototype._handleDelete.call(controller);
  assert.deepEqual(feedback, ['Não foi possível excluir', 'Rede indisponível']);
  assert.equal(closed, false);
});
