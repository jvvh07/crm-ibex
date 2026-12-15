const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('a consulta de CNPJ permite escolher os dois provedores sem mover segredos ao navegador', () => {
  const html = fs.readFileSync(path.join(root, 'cnpj.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js', 'cnpj.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css', 'cnpj.css'), 'utf8');
  assert.match(html, /id=["']cnpj-provider["']/);
  assert.match(html, /value=["']cnpja["'][^>]*>CNPJá/i);
  assert.match(html, /value=["']puxaapenas["'][^>]*>Consulta CNPJ v2/i);
  assert.match(script, /lookupCnpj\(cnpj,\s*\{\s*provider\s*}\)/);
  assert.match(css, /\.cnpj-search-form\s*\{[\s\S]*?grid-template-columns:\s*minmax\(220px,\s*1fr\)\s+minmax\(200px,\s*\.7fr\)\s+auto/);
  const supabaseClient = fs.readFileSync(path.join(root, 'js', 'supabase-client.js'), 'utf8');
  assert.match(supabaseClient, /edgeFunctionError\?\.context\?\.json/);
  assert.doesNotMatch(html, /PUXAPENAS_API_TOKEN|\b[a-f0-9]{32}\b/);
});

test('uma consulta CNPJ pendente ignora um segundo submit antes da resposta', async () => {
  const vm = require('node:vm');
  const handlers = {};
  const elements = {};
  const element = id => elements[id] ||= {
    value: '', textContent: '', disabled: false, hidden: false,
    classList: { toggle() {} },
    addEventListener(type, callback) { handlers[`${id}:${type}`] = callback; },
    focus() {}, replaceChildren() {}, append() {}, scrollIntoView() {}
  };
  const form = element('cnpj-search-form');
  element('cnpj-input').value = '33.014.556/0028-06';
  element('cnpj-provider').value = 'cnpja';
  element('cnpj-submit'); element('cnpj-result'); element('cnpj-empty'); element('cnpj-form-status');
  let initialize; let calls = 0; const resolvers = [];
  const source = fs.readFileSync(path.join(root, 'js', 'cnpj.js'), 'utf8');
  const window = { Ibex: { register(callback) { initialize = callback; } } };
  vm.runInNewContext(source, {
    window, document: { getElementById: id => elements[id] || null },
    matchMedia: () => ({ matches: true }), Date, Number, String
  });
  initialize({ storage: { lookupCnpj: () => { calls++; return new Promise((resolve, reject) => resolvers.push({ resolve, reject })); } } });
  const submit = handlers['cnpj-search-form:submit'];
  const pending = [submit({ preventDefault() {} }), submit({ preventDefault() {} })];
  try {
    assert.equal(calls, 1, 'um segundo submit não pode iniciar outra consulta externa');
  } finally {
    resolvers.forEach(({ reject }) => reject(new Error('Falha simulada')));
    await Promise.all(pending);
  }
});
