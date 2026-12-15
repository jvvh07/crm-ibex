/* Priorização transparente de negociações: regras humanas, sem IA opaca. */
'use strict';

(function exposeDealPriority() {
  const DAY = 86400000;
  const asDate = value => { const date = value ? new Date(value) : null; return date && !Number.isNaN(date.valueOf()) ? date : null; };

  function rank(deal, activities = [], tasks = [], today = new Date()) {
    if (!deal || !['open', 'paused'].includes(deal.status)) return { score:0, reasons:[] };
    const now = asDate(today) || new Date();
    const reasons = [];
    const relevantTasks = (Array.isArray(tasks) ? tasks : []).filter(task => task.dealId === deal.id && !['done', 'cancelled'].includes(task.status));
    if (relevantTasks.some(task => { const due = asDate(task.dueDate); return due && due < now; })) reasons.push({ code:'overdue_task', label:'Há tarefa vencida', weight:35 });
    const expected = asDate(deal.expectedCloseDate);
    if (expected) { const days = Math.ceil((expected - now) / DAY); if (days >= 0 && days <= 3) reasons.push({ code:'close_date', label:'Previsão de fechamento próxima', weight:20 }); }
    const latestActivity = (Array.isArray(activities) ? activities : []).filter(item => item.dealId === deal.id).map(item => asDate(item.createdAt)).filter(Boolean).sort((a,b) => b - a)[0];
    const reference = latestActivity || asDate(deal.updatedAt) || asDate(deal.createdAt);
    if (reference && Math.floor((now - reference) / DAY) >= 7) reasons.push({ code:'stalled', label:'Sem movimentação há 7 dias ou mais', weight:25 });
    if (Number(deal.amount || 0) >= 150000) reasons.push({ code:'high_value', label:'Negociação de alto valor', weight:10 });
    reasons.sort((a,b) => b.weight - a.weight || a.code.localeCompare(b.code));
    return { score:Math.min(100, reasons.reduce((sum, item) => sum + item.weight, 0)), reasons };
  }

  window.IbexDealPriority = { rank };
})();
