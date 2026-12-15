/* Métricas comerciais determinísticas: nenhuma estimativa ou dado inventado. */
'use strict';

(function exposeSalesInsights() {
  function validDate(value) {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.valueOf()) ? date : null;
  }

  function inPeriod(value, start, end) {
    const date = validDate(value);
    if (!date) return false;
    const startDate = start ? new Date(`${start}T00:00:00`) : null;
    const endDate = end ? new Date(`${end}T23:59:59.999`) : null;
    return (!startDate || date >= startDate) && (!endDate || date <= endDate);
  }

  function calculateMetrics(deals, { start = null, end = null } = {}) {
    const rows = Array.isArray(deals) ? deals : [];
    const active = rows.filter(deal => deal.status === 'open' || deal.status === 'paused');
    const closed = rows.filter(deal => ['won', 'lost'].includes(deal.status) && inPeriod(deal.wonAt || deal.lostAt || deal.updatedAt, start, end));
    const won = closed.filter(deal => deal.status === 'won');
    const cycles = won.map(deal => {
      const created = validDate(deal.createdAt);
      const closedAt = validDate(deal.wonAt || deal.updatedAt);
      return created && closedAt ? Math.max(0, Math.round((closedAt - created) / 86400000)) : null;
    }).filter(Number.isFinite);
    const money = (items, key) => items.reduce((sum, item) => sum + Number(item[key] ?? 0), 0);
    return {
      activePipeline: money(active, 'amount'),
      wonRevenue: won.reduce((sum, deal) => sum + Number(deal.finalAmount ?? deal.amount ?? 0), 0),
      activeCount: active.length,
      closedCount: closed.length,
      wonCount: won.length,
      winRate: closed.length ? Math.round((won.length / closed.length) * 100) : 0,
      averageCycleDays: cycles.length ? Math.round(cycles.reduce((sum, days) => sum + days, 0) / cycles.length) : 0,
    };
  }

  window.IbexSalesInsights = { calculateMetrics };
})();
