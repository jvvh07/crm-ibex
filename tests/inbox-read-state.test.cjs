'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadInboxController() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'inbox.js'), 'utf8');
  const context = {
    window: { IbexSupabase: { enabled: false } },
    localStorage: { getItem: () => null },
    Ibex: { register: () => {} },
    console,
  };
  vm.runInNewContext(`${source}\nglobalThis.__InboxController = InboxController;`, context);
  return context.__InboxController;
}

function createButton() {
  return {
    disabled: false,
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
  };
}

test('marcar leitura bloqueia cliques repetidos até a persistência terminar', async () => {
  const InboxController = loadInboxController();
  let release;
  const persisted = new Promise(resolve => { release = resolve; });
  const button = createButton();
  let renders = 0;
  const controller = {
    _activeMsgId: 'thread-1',
    _messages: [{ id: 'thread-1', unread: true }],
    _storage: { setInboxThreadRead: () => persisted },
    _state: { toastError: () => assert.fail('não deve apresentar erro') },
    _renderList: () => { renders += 1; },
    _renderThread: () => { renders += 1; },
  };

  const saving = InboxController.prototype._toggleActiveThreadRead.call(controller, button);
  assert.equal(button.disabled, true);
  assert.equal(button.attributes.get('aria-busy'), 'true');

  release();
  assert.equal(await saving, true);
  assert.equal(button.disabled, false);
  assert.equal(button.attributes.has('aria-busy'), false);
  assert.equal(renders, 2);
});

test('falha ao atualizar leitura mantém a conversa e informa o usuário', async () => {
  const InboxController = loadInboxController();
  const button = createButton();
  let toast;
  let renders = 0;
  const controller = {
    _activeMsgId: 'thread-1',
    _messages: [{ id: 'thread-1', unread: false }],
    _storage: { setInboxThreadRead: async () => { throw new Error('Rede indisponível'); } },
    _state: { toastError: (...args) => { toast = args; } },
    _renderList: () => { renders += 1; },
    _renderThread: () => { renders += 1; },
  };

  const result = await InboxController.prototype._toggleActiveThreadRead.call(controller, button);
  assert.equal(result, false);
  assert.deepEqual(toast, ['Falha ao atualizar leitura', 'Rede indisponível']);
  assert.equal(button.disabled, false);
  assert.equal(renders, 0);
});
