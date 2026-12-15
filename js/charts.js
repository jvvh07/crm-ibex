/**
 * IBEX CRM — Charts Module
 * Rendering dos gráficos do Dashboard usando Chart.js
 * Depende: Chart.js (CDN), IbexUtils
 * @version 1.0.0
 */

'use strict';

/**
 * BUGFIX (auditoria de segurança): o rótulo de cada estágio do pipeline
 * (`s.label`) é editável livremente pelo usuário via Pipeline Builder
 * (pipeline-builder.js) e era inserido sem escape na legenda do gráfico
 * — uma injeção real e alcançável através de uma funcionalidade legítima.
 */
function escCharts(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ─────────────────────────────────────────────────────────────────────────────
   GLOBAL CHART DEFAULTS
   ───────────────────────────────────────────────────────────────────────── */

function applyChartDefaults() {
  if (typeof Chart === 'undefined') return;

  Chart.defaults.font.family = "'Inter', 'system-ui', sans-serif";
  Chart.defaults.font.size   = 12;
  Chart.defaults.color       = '#a1a1aa';
  Chart.defaults.borderColor = 'rgba(255,255,255,0.06)';
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = '#18181b';
  Chart.defaults.plugins.tooltip.borderColor     = 'rgba(255,255,255,0.1)';
  Chart.defaults.plugins.tooltip.borderWidth     = 1;
  Chart.defaults.plugins.tooltip.padding         = 12;
  Chart.defaults.plugins.tooltip.titleColor      = '#fafafa';
  Chart.defaults.plugins.tooltip.bodyColor       = '#a1a1aa';
  Chart.defaults.plugins.tooltip.cornerRadius    = 8;
  Chart.defaults.plugins.tooltip.titleFont       = { weight: '600', size: 13 };
}

/* ─────────────────────────────────────────────────────────────────────────────
   CLASS: IbexCharts
   ───────────────────────────────────────────────────────────────────────── */

class IbexCharts {

  constructor() {
    this._charts = new Map();   /* id → Chart instance */
  }

  /* ── Destroy a chart safely ───────────────────────────────────────────── */

  _destroy(id) {
    if (this._charts.has(id)) {
      this._charts.get(id).destroy();
      this._charts.delete(id);
    }
  }

  /* ── Destroy all charts ──────────────────────────────────────────────── */

  destroyAll() {
    this._charts.forEach(c => c.destroy());
    this._charts.clear();
  }

  /* ════════════════════════════════════════════════════════════════════════
     REVENUE CHART — Line/Area (main dashboard chart)
     ════════════════════════════════════════════════════════════════════════ */

  renderRevenue(canvasId, metrics = []) {
    this._destroy(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    const theme = getComputedStyle(document.documentElement);
    const color = theme.getPropertyValue('--color-primary').trim() || '#6366f1';
    const text = theme.getPropertyValue('--color-text-secondary').trim() || '#a1a1aa';
    const border = theme.getPropertyValue('--color-border-default').trim();
    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: metrics.map(item => item.month),
        datasets: [{ label: 'Valor ganho', data: metrics.map(item => item.revenue), backgroundColor: color, borderRadius: 3, maxBarThickness: 28 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        scales: {
          x: { grid: { display: false }, ticks: { color: text, maxTicksLimit: 8, maxRotation: 0 } },
          y: { beginAtZero: true, grid: { color: border }, ticks: { color: text, callback: value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact' }).format(value) } }
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: item => 'Valor ganho: ' + new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.raw) } }
        }
      }
    });
    const legend = document.getElementById('revenue-legend');
    if (legend) legend.textContent = metrics.some(item => item.revenue > 0) ? 'Negócios ganhos' : 'Sem receita registrada neste período';
    this._charts.set(canvasId, chart);
    return chart;
  }

  /* ════════════════════════════════════════════════════════════════════════
     PIPELINE CHART — Doughnut
     ════════════════════════════════════════════════════════════════════════ */

  renderPipeline(canvasId, leads = []) {
    this._destroy(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;

    const stages = window.PIPELINE_STAGES || [];
    const activeStages = stages.filter(s => !['won','lost'].includes(s.id));

    const counts = activeStages.map(s => leads.filter(l => l.stage === s.id).length);
    const values = activeStages.map(s =>
      leads.filter(l => l.stage === s.id).reduce((sum, l) => sum + (l.dealValue || 0), 0)
    );

    const chart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: activeStages.map(s => s.label),
        datasets: [{
          data:            counts,
          backgroundColor: activeStages.map(s => s.color + 'cc'),
          borderColor:     activeStages.map(s => s.color),
          borderWidth:     2,
          hoverOffset:     6,
        }],
      },
      options: {
        responsive:          true,
        maintainAspectRatio: false,
        cutout:              '70%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => {
                const i = ctx.dataIndex;
                const v = window.formatCurrency ? formatCurrency(values[i], true) : `R$${values[i]}`;
                return ` ${ctx.label}: ${ctx.raw} leads · ${v}`;
              },
            },
          },
        },
      },
    });

    this._charts.set(canvasId, chart);
    this._renderPipelineLegend(activeStages, counts, values);
    return chart;
  }

  _renderPipelineLegend(stages, counts, values) {
    const legendEl = document.getElementById('pipeline-legend');
    if (!legendEl) return;

    const total = counts.reduce((a, b) => a + b, 0) || 1;
    legendEl.innerHTML = stages.map((s, i) => {
      const pct = Math.round((counts[i] / total) * 100);
      const val = window.formatCurrency ? formatCurrency(values[i], true) : `R$${values[i]}`;
      return `
        <div class="pipeline-legend-item">
          <span class="pipeline-legend-dot" style="background:${escCharts(s.color)}"></span>
          <span class="pipeline-legend-name">${escCharts(s.label)}</span>
          <span class="pipeline-legend-count">${counts[i]}</span>
          <span class="pipeline-legend-pct">${pct}%</span>
        </div>
      `;
    }).join('');
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
   BOOTSTRAP
   ───────────────────────────────────────────────────────────────────────── */

window.IbexCharts = IbexCharts;

/* Register module with the app */
window.Ibex?.register((app) => {
  applyChartDefaults();
  app.charts = new IbexCharts();
  console.info('[IbexCharts] Module registered.');
});
