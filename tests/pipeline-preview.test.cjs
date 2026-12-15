'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'pipeline-builder.js'), 'utf8');
const components = fs.readFileSync(path.join(__dirname, '..', 'js', 'components.js'), 'utf8');

test('edições contínuas atualizam o preview sem persistir a cada tecla', () => {
  assert.match(source, /_persistSoon\(\)/);
  assert.match(source, /clearTimeout\(this\._persistTimer\)/);
  assert.match(source, /this\._persistTimer = setTimeout/);
  assert.match(source, /stage\.label = e\.target\.value;[\s\S]{0,180}this\._persistSoon\(\);[\s\S]{0,180}this\._renderPreview\(pipeline\)/);
});

test('saída da página descarrega uma persistência pendente do pipeline', () => {
  assert.match(source, /pagehide/);
  assert.match(source, /this\._flushPersist\(\)/);
});

test('novo pipeline usa prompt visual compartilhado e não o diálogo nativo', () => {
  assert.match(components, /function ibexPrompt\(/);
  assert.match(components, /window\.ibexPrompt = ibexPrompt/);
  assert.match(source, /await window\.ibexPrompt\(/);
  assert.doesNotMatch(source, /window\.prompt\(/);
});
