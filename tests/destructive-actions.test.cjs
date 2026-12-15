'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('arquivamento em lote confirma pelo design system e preserva a contagem antes de limpar a seleção', () => {
  const leads = fs.readFileSync(path.join(root, 'js', 'leads.js'), 'utf8');
  assert.match(leads, /_bindBulkActions\(\)\s*\{[\s\S]*?addEventListener\('click',\s*async/);
  assert.match(leads, /const selectedCount\s*=\s*this\._selectedIds\.size/);
  assert.match(leads, /await Promise\.all\(\[\.\.\.this\._selectedIds\]\.map\(id\s*=>\s*this\._storage\.archiveLead\(id\)\)\)/);
  assert.doesNotMatch(leads, /if\s*\(!confirm\(`Arquivar/);
});

test('configurações críticas usam a confirmação visual compartilhada', () => {
  const settings = fs.readFileSync(path.join(root, 'js', 'settings.js'), 'utf8');
  assert.match(settings, /async _confirm\(/);
  assert.match(settings, /await this\._confirm\(\{/);
  assert.doesNotMatch(settings, /if\s*\(!confirm\(/);
});

test('a redefinição de demonstração usa a confirmação visual compartilhada', () => {
  const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
  assert.match(app, /window\.ibexReset\s*=\s*async\s*\(\)\s*=>/);
  assert.match(app, /await window\.ibexConfirm\(\{/);
  assert.match(app, /if\s*\(!confirmed\)\s*return/);
});
