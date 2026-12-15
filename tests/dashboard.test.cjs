const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');

test('Revenue periods use calendar days and exclude future and lost deals', () => {
  let series;
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  const future = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const source = read('ui.js');
  const method = source.slice(source.indexOf('  _renderRevenueChart(period) {'), source.indexOf('  /* ── Pipeline Donut'));
  const context = vm.createContext({
    Date, Intl,
    document: { getElementById: () => null },
    window: { Ibex: { charts: { renderRevenue: (_, data) => { series = data; } } } }
  });
  vm.runInContext('globalThis.controller = {' + method + '}', context);
  context.controller._store = { getLeads: () => [
    { stage: 'won', closingDate: yesterday.toISOString(), dealValue: 125 },
    { stage: 'lost', updatedAt: yesterday.toISOString(), dealValue: 500 },
    { stage: 'won', closingDate: future.toISOString(), dealValue: 900 }
  ] };
  for (const [period, length] of [['7d',7], ['30d',30], ['90d',90], ['12m',12]]) {
    context.controller._renderRevenueChart(period);
    assert.equal(series.length, length);
    assert.equal(series.reduce((sum, item) => sum + item.revenue, 0), 125);
  }
});

test('Overdue KPI remains a count regardless of semantic color', () => {
  let markup;
  const source = read('dashboard-premium.js');
  const method = source.slice(source.indexOf('  _enhanceKPICards(kpis, metrics) {'), source.indexOf('  /* ── Insights Row'));
  const context = vm.createContext({
    Date,
    document: { getElementById: () => ({ set innerHTML(value) { markup = value; } }) },
    fmtCompact: value => 'R$ ' + value, fmtPct: value => value + '%',
    esc: value => String(value), generateSparkline: () => { throw Error('Decorative data must not render'); }
  });
  vm.runInContext('globalThis.controller = {' + method + '}', context);
  for (const icon of ['_iconTrend','_iconDollar','_iconTarget','_iconClock']) context.controller[icon] = () => '';
  for (const overdueTasks of [0, 3]) {
    context.controller._enhanceKPICards({ pipelineValue:0, weightedPipeline:0, wonValue:0, activeLeads:0, winRate:0, avgDealValue:0, overdueTasks }, []);
    const overdue = markup.slice(markup.indexOf('id="kpi-overdue"'));
    assert.match(overdue, /data-format="num"/);
    assert.doesNotMatch(overdue, /data-format="currency"/);
    assert.doesNotMatch(markup, /\+12%|\+2pts|-1pt/);
  }
});

function appLifecycleHarness({ premiumAvailable = true } = {}) {
  let initializeApp;
  const pageListeners = [];
  let scheduled = 0;
  const document = {
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ setAttribute() {}, appendChild() {}, append() {}, addEventListener() {}, querySelector: () => null }),
    body: { appendChild() {}, classList: { add() {}, remove() {} } },
  };
  const ibex = { register: callback => { initializeApp = callback; } };
  const context = vm.createContext({
    console,
    document,
    navigator: {},
    location: { reload() {} },
    setTimeout: callback => { scheduled += 1; callback(); return scheduled; },
    Ibex: ibex,
    window: {
      Ibex: ibex,
      confirm: () => false,
    },
  });
  vm.runInContext(read('app.js'), context);
  const renders = { premium: 0, fallback: 0 };
  const app = {
    state: {
      getCurrentPage: () => 'dashboard',
      subscribe: (key, callback) => { if (key === 'page') pageListeners.push(callback); },
    },
    storage: {},
    charts: {},
    ui: { _renderDashboard: () => { renders.fallback += 1; } },
    dashPremium: premiumAvailable ? { render: () => { renders.premium += 1; } } : undefined,
  };
  initializeApp(app);
  return { pageListeners, renders, scheduled };
}

test('o orquestrador usa um único renderer premium na inicialização e ao voltar ao Dashboard', () => {
  const { pageListeners, renders, scheduled } = appLifecycleHarness();

  assert.equal(scheduled, 1);
  assert.deepEqual(renders, { premium: 1, fallback: 0 });
  pageListeners.forEach(listener => listener('dashboard'));
  assert.deepEqual(renders, { premium: 2, fallback: 0 });
});

test('o orquestrador usa o renderer básico uma vez quando o módulo premium não está disponível', () => {
  const { pageListeners, renders, scheduled } = appLifecycleHarness({ premiumAvailable: false });

  assert.equal(scheduled, 1);
  assert.deepEqual(renders, { premium: 0, fallback: 1 });
  pageListeners.forEach(listener => listener('dashboard'));
  assert.deepEqual(renders, { premium: 0, fallback: 2 });
});

test('o módulo premium não agenda ciclos concorrentes por conta própria', () => {
  let scheduled = 0;
  const subscriptions = [];
  const context = vm.createContext({
    console,
    document: { getElementById: () => ({}) },
    setTimeout: () => { scheduled += 1; return scheduled; },
    clearTimeout() {},
    window: { Ibex: { register() {} } },
  });
  vm.runInContext(`${read('dashboard-premium.js')}\nthis.DashboardPremium = DashboardPremium;`, context);
  const premium = new context.DashboardPremium({
    state: { subscribe: (...args) => subscriptions.push(args), getCurrentPage: () => 'dashboard' },
    storage: {},
  });
  premium._injectStyles = () => {};
  premium.init();

  assert.equal(subscriptions.length, 0);
  assert.equal(scheduled, 0);
});
