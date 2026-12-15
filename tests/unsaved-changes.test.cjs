'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('o guard compartilhado avisa ao sair de um formulário alterado e usa o modal IBEX', () => {
  const components = read('js/components.js');
  assert.match(components, /window\.IbexDirtyFormGuard/);
  assert.match(components, /async function confirmDiscard\(/);
  assert.match(components, /window\.ibexConfirm\s*\?/);
  assert.match(components, /beforeunload/);
});

test('os modais de lead, tarefa e agenda conectam seus formulários ao guard', () => {
  const leads = read('js/leads.js');
  const tasks = read('js/tasks.js');
  const calendar = read('js/calendar.js');

  assert.match(leads, /IbexDirtyFormGuard\?\.attach\(form\)/);
  assert.match(leads, /await this\._leadFormGuard\.confirmDiscard\(\)/);
  assert.match(tasks, /IbexDirtyFormGuard\?\.attach\(form\)/);
  assert.match(tasks, /await this\._taskFormGuard\.confirmDiscard\(\)/);
  assert.match(calendar, /IbexDirtyFormGuard\?\.attach\(form\)/);
  assert.match(calendar, /await calendarGuard\.confirmDiscard\(\)/);
});

test('a configuração de recebimento de e-mail confirma antes de descartar alterações', () => {
  const inbox = read('js/inbox.js');

  assert.match(inbox, /IbexDirtyFormGuard\?\.attach\(form\)/);
  assert.match(inbox, /await this\._inboxConnectionFormGuard\.confirmDiscard\(\)/);
  assert.match(inbox, /this\._inboxConnectionFormGuard\?\.markClean\(\)/);
});

test('desconectar uma caixa limpa o formulário antes de fechar o modal', () => {
  const inbox = read('js/inbox.js');
  const disconnectHandler = inbox.slice(
    inbox.indexOf("removeButton?.addEventListener('click'"),
    inbox.indexOf('\n  async _loadInboxConnection()'),
  );

  assert.match(disconnectHandler, /this\._inboxConnectionFormGuard\?\.markClean\(\)/);
});

test('a página de Leads não executa o submit legado junto do controlador próprio', () => {
  const ui = read('js/ui.js');
  assert.match(ui, /if\s*\(window\._leadsCtrl\)\s*return/);
});
