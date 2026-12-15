const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const glassPath = path.join(root, 'css', 'glass-system.css');

test('global glass stylesheet defines semantic tokens, accessible fallbacks and reduced motion', () => {
  assert.equal(fs.existsSync(glassPath), true, 'css/glass-system.css must be loaded by every route');
  const css = fs.readFileSync(glassPath, 'utf8');
  for (const token of ['--surface-canvas', '--surface-glass', '--surface-glass-raised', '--border-glass', '--focus-ring']) {
    assert.match(css, new RegExp(`${token}\\s*:`), `missing semantic token ${token}`);
  }
  assert.match(css, /\[data-theme=["']light["']\]/, 'light theme must map the same visual roles');
  assert.match(css, /--surface-shell\s*:/, 'shell surfaces must be semantic so light mode does not inherit dark chrome');
  assert.match(css, /@supports not \(backdrop-filter:\s*blur\(1px\)\)/, 'glass surfaces need an opaque fallback');
  assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/, 'motion must be reducible');
});

test('every CRM route loads the glass layer after its route styles', () => {
  const routes = fs.readdirSync(root).filter(name => name.endsWith('.html'));
  assert.ok(routes.length >= 18, 'the route matrix should cover the full multipage CRM');
  for (const route of routes) {
    const html = fs.readFileSync(path.join(root, route), 'utf8');
    const stylesheets = [...html.matchAll(/<link\b[^>]*href=["'](css\/[^"']+\.css)["'][^>]*>/gi)]
      .map(match => match[1]);
    assert.ok(stylesheets.includes('css/glass-system.css'), `${route} must load the shared glass layer`);
    assert.equal(stylesheets.at(-1), 'css/glass-system.css', `${route} must load glass-system.css after route styles`);
  }
});

test('shared shell uses semantic selection and overlay surfaces', () => {
  const css = fs.readFileSync(glassPath, 'utf8');
  assert.match(css, /--surface-overlay\s*:/, 'overlay surface must be tokenized');
  const activeNav = css.match(/\.sidebar-nav-item\.active\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(activeNav, /var\(--surface-selected\)/, 'active navigation must use the selected surface token');
  const modalSurface = css.match(/\.modal, [\s\S]*?\.notification-panel\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(modalSurface, /var\(--surface-overlay\)/, 'modal/dropdown surfaces must use the shared overlay token');
  const sidebar = css.match(/\.sidebar\s*\{([\s\S]*?)\n\}/)?.[1] || '';
  assert.match(sidebar, /var\(--surface-shell\)/, 'sidebar must respond to the active theme shell surface');
});

test('dashboard and analytics cards consume the glass surface contract', () => {
  const dashboard = fs.readFileSync(path.join(root, 'css', 'dashboard-refinement.css'), 'utf8');
  const analytics = fs.readFileSync(path.join(root, 'css', 'analytics.css'), 'utf8');
  assert.match(dashboard, /--dash-surface:\s*var\(--surface-glass\)/, 'dashboard must use the shared glass surface');
  assert.doesNotMatch(dashboard, /backdrop-filter:\s*none/, 'dashboard cards must not disable the glass treatment');
  assert.match(analytics, /\.analytics-kpi\s*\{[\s\S]*?background:\s*var\(--surface-glass\)/, 'analytics KPI must use the shared glass surface');
  assert.match(analytics, /\.analytics-card\s*\{[\s\S]*?border:\s*1px solid var\(--border-glass\)/, 'analytics cards must use shared borders');
});

test('operational modules inherit glass aliases for boards, tables and calendar surfaces', () => {
  const css = fs.readFileSync(glassPath, 'utf8');
  for (const alias of ['--color-bg-surface', '--color-bg-elevated', '--color-bg-subtle', '--color-border-default', '--color-border-subtle', '--modal-bg']) {
    assert.match(css, new RegExp(`${alias}\\s*:`), `missing legacy token alias ${alias}`);
  }
  for (const selector of ['.kanban-column', '.kanban-card', '.leads-table-wrap', '.task-col', '.calendar-toolbar', '.proposal-card']) {
    assert.match(css, new RegExp(selector.replace('.', '\\.') + '\\s*[,\\{]'), `missing glass treatment for ${selector}`);
  }
});

test('collaboration and utility panels receive dedicated glass surfaces without changing their DOM', () => {
  const css = fs.readFileSync(glassPath, 'utf8');
  for (const selector of ['.wa-admin', '.wa-inbox-layout', '.utilities-card', '.utilities-results', '.cnpj-search-card', '.cnpj-result', '.flow-node']) {
    assert.match(css, new RegExp(selector.replace('.', '\\.') + '\\s*[,\\{]'), `missing glass treatment for ${selector}`);
  }
});

test('administration, authentication and error routes receive the same glass system', () => {
  const css = fs.readFileSync(glassPath, 'utf8');
  for (const selector of ['.team-member-card', '.role-card', '.settings-card', '.login-card', '.not-found']) {
    assert.match(css, new RegExp(selector.replace('.', '\\.') + '\\s*[,\\{]'), `missing glass treatment for ${selector}`);
  }
});
