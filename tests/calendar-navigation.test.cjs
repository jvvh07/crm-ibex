const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

test('Agenda usa o shell global e mantém sua rota ativa no menu lateral', () => {
  const html = fs.readFileSync(path.join(root, 'calendar.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js/calendar.js'), 'utf8');

  assert.match(html, /class="app-shell"\s+id="app-shell"/);
  assert.match(html, /<aside[^>]*\bid="sidebar"/);
  assert.match(html, /<header[^>]*\bclass="topbar"/);
  assert.match(html, /<section(?=[^>]*\bclass="page calendar-shell")(?=[^>]*\bid="page-calendar")(?=[^>]*\bdata-page="calendar")[^>]*>/);
  assert.match(html, /<a(?=[^>]*href="calendar\.html")(?=[^>]*\bactive\b)(?=[^>]*aria-current="page")[^>]*>/);
  for (const id of ['nav-cnpj', 'nav-utilitarios', 'nav-calendar']) {
    assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, `${id} deve existir uma única vez`);
  }
  assert.doesNotMatch(html, /id="calendar-back"/);
  assert.doesNotMatch(script, /calendar-back|function goBack/);
});
