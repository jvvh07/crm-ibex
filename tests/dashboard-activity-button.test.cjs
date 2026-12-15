'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');

test('Ver tudo abre o histórico existente em vez de exibir um placeholder', () => {
  assert.match(app, /function openActivityHistory\(\)/);
  assert.match(app, /storage\.getActivities\(\)/);
  assert.match(app, /dashboard-activity-history-modal/);
  assert.doesNotMatch(app, /Módulo de atividades completo disponível na Etapa 4/);
});

test('o histórico permite fechar por botão e pelo fundo do modal', () => {
  assert.match(app, /\[data-close-activity-history\]/);
  assert.match(app, /event\.target === modal/);
});
