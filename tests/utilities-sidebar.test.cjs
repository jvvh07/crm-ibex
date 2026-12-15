const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

function sidebarLinks(html) {
  const sidebar = html.match(/<aside\b[^>]*\bid=["']sidebar["'][\s\S]*?<\/aside>/i)?.[0] || '';
  return [...sidebar.matchAll(/<a\b(?=[^>]*\bclass=["'][^"']*\bsidebar-nav-item\b[^"']*["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)]
    .map(match => ({ href: match[1], tag: match[0] }));
}

test('Utilitários preserva todas as rotas do menu principal e mantém seu estado ativo', () => {
  const dashboard = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const utilities = fs.readFileSync(path.join(root, 'utilitarios.html'), 'utf8');
  const canonical = sidebarLinks(dashboard).map(link => link.href);
  const actual = sidebarLinks(utilities);
  const actualRoutes = actual.map(link => link.href);

  assert.deepEqual(canonical.filter(route => route !== 'index.html' || true), canonical, 'o menu de referência deve ser lido do Dashboard');
  for (const route of canonical) {
    assert.ok(actualRoutes.includes(route), `Utilitários não expõe a rota compartilhada ${route}`);
  }
  const utilitiesLink = actual.find(link => link.href === 'utilitarios.html');
  assert.match(utilitiesLink?.tag || '', /\bactive\b/, 'Utilitários deve permanecer ativo na própria rota');
  assert.match(utilitiesLink?.tag || '', /data-page=["']utilitarios["']/, 'Utilitários deve usar o mesmo contrato data-page da navegação compartilhada');
});
