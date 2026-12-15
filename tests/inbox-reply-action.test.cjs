'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'inbox.js'), 'utf8');

test('o botão superior Responder direciona para o compositor da conversa ativa', () => {
  assert.match(source, /getElementById\('btn-reply'\)/);
  assert.match(source, /btnReply\.addEventListener\('click'/);
  assert.match(source, /textarea\?\.focus\(\)/);
});

test('Responder sem conversa ativa informa o estado sem focar um envio inexistente', () => {
  const handler = source.slice(source.indexOf("getElementById('btn-reply')"), source.indexOf("const btnMarkRead"));
  assert.match(handler, /if \(!this\._activeMsgId\)/);
  assert.match(handler, /toastInfo/);
});
