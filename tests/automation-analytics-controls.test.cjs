'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadAutomationsController() {
  const source = fs.readFileSync(path.join(root, 'js', 'automations.js'), 'utf8');
  const context = vm.createContext({
    console, Date, Math, Set, Map, setTimeout,
    CSS: { escape: value => value },
    window: { CSS: { escape: value => value }, ibexConfirm: async () => true },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null },
    globalThis: {},
  });
  vm.runInContext(source.slice(0, source.lastIndexOf('Ibex.register(')), context);
  return { Controller: vm.runInContext('AutomationsController', context), context };
}

function loadAnalyticsController() {
  const source = fs.readFileSync(path.join(root, 'js', 'analytics.js'), 'utf8');
  let keydown;
  const context = vm.createContext({
    console, Date, Math,
    window: { location: { href: '' }, Ibex: {} },
    document: {
      activeElement: { tagName: 'BODY' },
      addEventListener(type, handler) { if (type === 'keydown') keydown = handler; },
      getElementById: () => null,
    },
  });
  vm.runInContext(source.slice(0, source.lastIndexOf('if (window.Ibex?.register)')), context);
  return { Controller: vm.runInContext('AnalyticsController', context), context, keydown: () => keydown };
}

test('rejeição ao excluir automação preserva o fluxo e informa o erro', async () => {
  const { Controller, context } = loadAutomationsController();
  const controller = Object.create(Controller.prototype);
  const workflow = { id: 'wf-1', title: 'Follow-up', nodes: [], edges: [] };
  let feedback;
  const screens = {
    'builder-empty': { classList: { remove: () => assert.fail('não deve abrir estado vazio') } },
    'builder-view': { classList: { add: () => assert.fail('não deve fechar o fluxo') } },
  };
  context.document.getElementById = id => screens[id] || null;
  controller._activeWfId = workflow.id;
  controller._activeWf = () => workflow;
  controller._workflows = [workflow];
  controller._activeStepId = 'node-1';
  controller.currentWorkflow = workflow;
  controller._storage = { deleteAutomation: async () => { throw new Error('Rede indisponível'); } };
  controller._state = {
    toastError: (...args) => { feedback = args; },
    toastSuccess: () => assert.fail('não deve confirmar exclusão'),
  };
  controller._renderSidebar = () => assert.fail('não deve renderizar exclusão falha');

  await assert.doesNotReject(() => controller._handleDelete());
  assert.equal(controller._activeWfId, workflow.id);
  assert.deepEqual(controller._workflows, [workflow]);
  assert.deepEqual(feedback, ['Não foi possível excluir', 'Rede indisponível']);
});

test('atalho 4 navega para Analytics sem interferir em campos editáveis', () => {
  const { Controller, context, keydown } = loadAnalyticsController();
  const controller = Object.create(Controller.prototype);
  controller._storage = { getCurrentUser: () => null };
  controller._bindShell();
  keydown()({ key: '4', ctrlKey: false, metaKey: false });
  assert.equal(context.window.location.href, 'analytics.html');

  context.window.location.href = '';
  context.document.activeElement = { tagName: 'INPUT' };
  keydown()({ key: '4', ctrlKey: false, metaKey: false });
  assert.equal(context.window.location.href, '');
});
