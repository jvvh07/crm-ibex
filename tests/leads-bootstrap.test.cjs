'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'leads.js'), 'utf8');

test('Leads espera o bootstrap do app antes de criar o controlador', () => {
  assert.match(source, /window\.Ibex\.register\(initLeadsPage\)/);
  assert.doesNotMatch(source, /document\.addEventListener\('DOMContentLoaded',\s*initLeadsPage\)/);
});
