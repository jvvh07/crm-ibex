'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('o loading global identifica operações e não abre por toda navegação comum', () => {
  const loader = read('js/loading.js');
  assert.match(loader, /new Set\(\)/);
  assert.match(loader, /function hide\(token\)/);
  assert.doesNotMatch(loader, /show\('Sincronizando dados e preferências/);
  assert.doesNotMatch(loader, /document\.addEventListener\('click', event =>/);
});

test('consultas bloqueantes encerram apenas o seu próprio loading', () => {
  const cnpj = read('js/cnpj.js');
  const leads = read('js/leads.js');
  assert.match(cnpj, /const loaderToken\s*=\s*window\.IbexLoader\?\.show/);
  assert.match(cnpj, /IbexLoader\?\.hide\(loaderToken\)/);
  assert.match(leads, /const loaderToken\s*=\s*window\.IbexLoader\?\.show/);
  assert.match(leads, /IbexLoader\?\.hide\(loaderToken\)/);
});
