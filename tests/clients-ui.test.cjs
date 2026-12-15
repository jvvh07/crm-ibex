'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

test('Central de Clientes usa shell global, rota ativa e estado vazio acionável', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');

  assert.match(html, /class="app-shell"\s+id="app-shell"/);
  assert.match(html, /<aside[^>]*\bid="sidebar"/);
  assert.match(html, /<header[^>]*\bclass="topbar"/);
  assert.match(html, /<section(?=[^>]*\bid="page-clients")(?=[^>]*\bdata-page="clients")[^>]*>/);
  assert.match(html, /id="clients-empty"/);
  assert.match(html, /id="btn-new-client"/);
  assert.match(html, /id="clients-search"/);
  assert.match(html, /css\/clients\.css/);
  assert.match(html, /js\/clients\.js/);
});

test('Clientes renderiza dados do storage sem HTML inseguro e oferece criação manual', () => {
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(script, /class ClientsController/);
  assert.match(script, /getClients\?\.|getClients\(/);
  assert.match(script, /createClient/);
  assert.match(script, /textContent/);
  assert.match(script, /ibex:ready/);
});

test('o menu compartilhado injeta Clientes uma única vez quando a página não tem o link estático', () => {
  const components = fs.readFileSync(path.join(root, 'js/components.js'), 'utf8');
  assert.match(components, /nav-clients/);
  assert.match(components, /clients\.html/);
  assert.match(components, /document\.getElementById\('nav-clients'\)/);
});

test('Central de Clientes oferece pastas e ações seguras de organização', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(html, /id="btn-new-folder"/);
  assert.match(html, /id="client-folders"/);
  assert.match(script, /createClientFolder/);
  assert.match(script, /moveClientToFolder/);
  assert.match(script, /deleteClientFolder/);
  assert.match(script, /ibexConfirm/);
});

test('Central de Clientes suporta seleção em lote e arrastar cartões para uma pasta', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(html, /id="clients-bulk-folder"/);
  assert.match(html, /id="btn-move-selected"/);
  assert.match(script, /moveClientsToFolder/);
  assert.match(script, /dragstart/);
  assert.match(script, /dragover/);
  assert.match(script, /drop/);
});

test('Central de Clientes possui filtros combináveis e drawer de detalhes sem HTML inseguro', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(html, /id="clients-status-filter"/);
  assert.match(html, /id="clients-sort"/);
  assert.match(html, /id="client-detail-modal"/);
  assert.match(script, /deleteClient/);
  assert.match(script, /_openDetail/);
  assert.match(script, /_sortClients/);
  assert.match(script, /textContent/);
});

test('ordenação por nome mantém uma lista previsível de clientes', () => {
  const context = { window: {}, document: { addEventListener() {} }, Intl, Date, String };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8'), context);
  const controller = Object.create(context.window.ClientsController.prototype);
  controller._sort = 'name';

  const ordered = controller._sortClients([
    { id: '1', name: 'Zuleica' },
    { id: '2', name: 'Ana' },
  ]);

  assert.equal(JSON.stringify(ordered.map(client => client.name)), JSON.stringify(['Ana', 'Zuleica']));
});

test('pastas da carteira expõem controles acessíveis de reordenação', () => {
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(script, /data-folder-move/);
  assert.match(script, /reorderClientFolders/);
  assert.match(script, /_moveFolder/);
});

test('detalhe de cliente aproveita atividades existentes do lead de origem', () => {
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(script, /getTasks\?\./);
  assert.match(script, /_renderRelatedTasks/);
  assert.match(script, /Atividades vinculadas/);
});

test('Central de Clientes alterna entre lista e visão agrupada por pastas', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(html, /data-clients-view="list"/);
  assert.match(html, /data-clients-view="board"/);
  assert.match(script, /_renderBoard/);
  assert.match(script, /_setViewMode/);
});

test('formulário de cliente permite registrar o status usado nos filtros', () => {
  const html = fs.readFileSync(path.join(root, 'clients.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(html, /name="status"/);
  assert.match(html, /value="onboarding"/);
  assert.match(script, /form\.elements\.status/);
});

test('detalhe de cliente direciona nova atividade ao lead de origem', () => {
  const script = fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8');

  assert.match(script, /tasks\.html\?leadId=/);
  assert.match(script, /Criar atividade/);
});

test('atalho do WhatsApp aceita apenas número brasileiro válido', () => {
  const context = { window: {}, document: { addEventListener() {} }, Intl, Date, String };
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'js/clients.js'), 'utf8'), context);
  const controller = Object.create(context.window.ClientsController.prototype);

  assert.equal(controller._getWhatsAppUrl('(47) 99999-1234'), 'https://wa.me/5547999991234');
  assert.equal(controller._getWhatsAppUrl('telefone indisponível'), null);
});
