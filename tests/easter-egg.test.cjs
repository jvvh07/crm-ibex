'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the IBEX logo keeps normal navigation and opens Sand Blast after three quick activations', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui.js'), 'utf8');
  assert.match(source, /querySelectorAll\(['"]\.sidebar-logo['"]\)/, 'every sidebar logo must participate');
  assert.match(source, /logoClicks\s*>=\s*3/, 'the logo needs a deliberate three-click Easter Egg trigger');
  assert.match(source, /location\.assign\(['"]404\.html\?easter=logo['"]\)/, 'the Easter Egg must open the Sand Blast route');
  assert.match(source, /this\._state\.navigate\(['"]dashboard['"]\)/, 'a normal logo activation must still return to the dashboard');
});
