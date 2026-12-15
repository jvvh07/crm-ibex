'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('ações do drawer do lead conduzem a fluxos existentes, sem avisos "em breve"', () => {
  const leads = read('js/leads.js');
  assert.match(leads, /drawer-add-task-btn[\s\S]{0,500}tasks\.html\?lead=/);
  assert.match(leads, /drawer-log-activity-btn[\s\S]{0,500}drawer-notes/);
  assert.doesNotMatch(leads, /Registro de atividade disponível na próxima versão/);
  assert.doesNotMatch(leads, /Criação de tarefa disponível na próxima versão/);
});

test('a página de tarefas abre a criação já associada ao lead indicado', () => {
  const tasks = read('js/tasks.js');
  assert.match(tasks, /URLSearchParams\(window\.location\.search\)/);
  assert.match(tasks, /leadId/);
  assert.match(tasks, /this\._openModal\(null, leadId\)/);
});

test('concluir tarefa no drawer aguarda a gravação e restaura o controle em erro', () => {
  const leads = read('js/leads.js');
  assert.match(leads, /addEventListener\('change', async \(\) =>/);
  assert.match(leads, /await this\._storage\.updateTask\(cb\.dataset\.taskId/);
  assert.match(leads, /cb\.checked = false/);
  assert.match(leads, /cb\.disabled = false/);
  assert.doesNotMatch(leads, /setTimeout\(\(\) => this\._renderDrawerTasks/);
});

test('ações em lote de estágio e responsável possuem handlers e persistem antes de limpar a seleção', () => {
  const leads = read('js/leads.js');
  const components = read('js/components.js');
  assert.match(components, /function ibexSelect\(/);
  assert.match(components, /window\.ibexSelect = ibexSelect/);
  assert.match(leads, /getElementById\('bulk-stage-btn'\)/);
  assert.match(leads, /getElementById\('bulk-assign-btn'\)/);
  assert.match(leads, /await this\._bulkUpdateSelected\(/);
  assert.match(leads, /await Promise\.all\(selectedIds\.map/);
  assert.doesNotMatch(leads, /bulk-stage-btn[\s\S]{0,300}Em breve/);
});
