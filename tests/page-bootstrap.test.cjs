'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadModule(file) {
  const domEvents = [];
  let initializer = null;
  const app = {
    register(callback) {
      initializer = callback;
    },
  };
  const context = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: callback => callback(),
    document: {
      readyState: 'loading',
      addEventListener: type => domEvents.push(type),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { Ibex: app },
    localStorage: { getItem: () => null, setItem() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'js', file), 'utf8'), context);
  return { app, context, domEvents, initializer };
}

function loadLegacyModuleWhileBooting(file) {
  const events = [];
  const context = vm.createContext({
    console,
    Date,
    Math,
    JSON,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: callback => callback(),
    document: {
      readyState: 'loading',
      addEventListener: type => events.push(type),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: { Ibex: { storage: { _ready: false }, state: {} } },
    localStorage: { getItem: () => null, setItem() {} },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'js', file), 'utf8'), context);
  return events;
}

const modules = [
  ['team.js', 'team'],
  ['roles.js', 'roles'],
  ['integrations.js', 'integrations'],
  ['pipeline-builder.js', 'pipelineBuilder'],
];

test('módulos dependentes de equipe aguardam o app pronto e não usam polling de DOM', () => {
  for (const [file, property] of modules) {
    const loaded = loadModule(file);
    assert.equal(typeof loaded.initializer, 'function', `${file} must register an app-ready initializer`);
    assert.equal(loaded.domEvents.includes('DOMContentLoaded'), false, `${file} must not start from DOMContentLoaded`);

    loaded.app.storage = {};
    loaded.app.state = {};
    loaded.app[property] = {};
    assert.doesNotThrow(() => loaded.initializer(loaded.app), `${file} must keep its existing singleton`);
  }
});

test('Analytics aguarda o app pronto e preserva o controlador existente', () => {
  const loaded = loadModule('analytics.js');
  assert.equal(typeof loaded.initializer, 'function');
  assert.equal(loaded.domEvents.includes('DOMContentLoaded'), false);

  loaded.app.storage = {};
  loaded.app.state = {};
  loaded.context.window._analyticsCtrl = {};
  assert.doesNotThrow(() => loaded.initializer(loaded.app));
});

test('fallback legado espera ibex:ready quando o storage ainda está em bootstrap', () => {
  for (const [file] of [...modules, ['analytics.js', '_analyticsCtrl']]) {
    const events = loadLegacyModuleWhileBooting(file);
    assert.equal(events.includes('DOMContentLoaded'), false, `${file} must not initialize while storage is not ready`);
    assert.equal(events.includes('ibex:ready'), true, `${file} must wait for the ready event`);
  }
});
