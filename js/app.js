/**
 * IBEX CRM — App Orchestrator
 * Ponto de entrada final — inicializa e conecta todos os módulos
 * Depende: storage.js → state.js → utils.js → charts.js → ui.js
 * @version 1.0.0
 */

'use strict';

/* ─────────────────────────────────────────────────────────────────────────────
   MAIN APP INIT
   ───────────────────────────────────────────────────────────────────────── */

Ibex.register((app) => {

  /* ── 1. Render initial dashboard ──────────────────────────────────────── */
  const { state, storage } = app;

  /* Trigger initial page render */
  const currentPage = state.getCurrentPage();
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  const initialPage = document.getElementById(`page-${currentPage}`);
  if (initialPage) initialPage.classList.remove('hidden');

  /* ── 2. Activate correct nav item ─────────────────────────────────────── */
  document.querySelectorAll('.sidebar-nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.page === currentPage);
  });

  /* ── 3. Single Dashboard render owner ────────────────────────────────── */
  const renderDashboard = () => {
    if (typeof app.dashPremium?.render === 'function') {
      app.dashPremium.render();
      return;
    }
    app.ui?._renderDashboard();
  };
  app.renderDashboard = renderDashboard;

  /* The premium module is queued after this orchestrator on dashboard pages. */
  if (currentPage === 'dashboard') setTimeout(renderDashboard, 0);

  /* ── 4. Subscribe to page changes without competing render timers ────── */
  state.subscribe('page', (page) => {
    if (page === 'dashboard') renderDashboard();
  });

  /* ── 5. Histórico de atividades ───────────────────────────────────────── */
  function openActivityHistory() {
    let modal = document.getElementById('dashboard-activity-history-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'dashboard-activity-history-modal';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'dashboard-activity-history-title');
      modal.hidden = true;
      modal.innerHTML = `
        <section class="modal dashboard-activity-history-modal">
          <header class="modal-header">
            <h2 class="modal-title" id="dashboard-activity-history-title">Histórico de atividades</h2>
            <button type="button" class="modal-close-btn" data-close-activity-history aria-label="Fechar histórico">×</button>
          </header>
          <div class="modal-form">
            <div class="activity-history-list" data-activity-history-list></div>
          </div>
        </section>`;
      document.body.appendChild(modal);

      const close = () => {
        modal.hidden = true;
        document.body.classList.remove('modal-open');
      };
      modal.querySelector('[data-close-activity-history]').addEventListener('click', close);
      modal.addEventListener('click', event => { if (event.target === modal) close(); });
    }

    const list = modal.querySelector('[data-activity-history-list]');
    list.replaceChildren();
    const activities = storage.getActivities().slice(0, 50);
    if (!activities.length) {
      const empty = document.createElement('p');
      empty.className = 'activity-history-empty';
      empty.textContent = 'Nenhuma atividade registrada ainda.';
      list.appendChild(empty);
    } else {
      activities.forEach(activity => {
        const row = document.createElement('article');
        row.className = 'activity-history-item';
        const title = document.createElement('strong');
        title.textContent = activity.title || 'Atividade';
        const detail = document.createElement('span');
        detail.textContent = activity.meta || 'Sem detalhes';
        const metadata = document.createElement('small');
        const time = window.formatRelativeTime ? window.formatRelativeTime(activity.time) : '';
        metadata.textContent = [activity.owner, time].filter(Boolean).join(' · ');
        row.append(title, detail, metadata);
        list.appendChild(row);
      });
    }

    modal.hidden = false;
    document.body.classList.add('modal-open');
    modal.querySelector('[data-close-activity-history]')?.focus();
  }

  /* ── 6. Handle "Ver tudo" activity button ─────────────────────────────── */
  const viewAllActivity = document.getElementById('view-all-activity');
  if (viewAllActivity) {
    viewAllActivity.addEventListener('click', openActivityHistory);
  }

  /* ── 7. Handle "Ver todas" tasks button ───────────────────────────────── */
  const viewAllTasks = document.getElementById('view-all-tasks');
  if (viewAllTasks) {
    viewAllTasks.addEventListener('click', () => {
      state.navigate('tasks');
    });
  }

  /* ── 8. PWA support ───────────────────────────────────────────────────── */
  if ('serviceWorker' in navigator) {
    // Service worker registration would go here if manifest + sw.js present
    // For now just log
    console.info('[IBEX App] PWA-ready structure detected.');
  }

  /* ── 9. Handle dev console helpers ───────────────────────────────────── */
  window.ibexReset = async () => {
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({
          title: 'Restaurar demonstração',
          message: 'Redefinir todos os dados para a demonstração original?',
          confirmLabel: 'Restaurar',
          isDanger: true,
        })
      : window.confirm('Redefinir todos os dados para a demo original?');

    if (!confirmed) return;

    storage.reset();
    location.reload();
  };

  window.ibexStorageInfo = () => {
    const info = storage.getStorageInfo();
    console.table(
      Object.entries(info.breakdown).map(([k, v]) => ({
        Chave: v.key,
        'Tamanho (KB)': v.kb,
      }))
    );
    console.info(`Total: ${info.totalKb} KB`);
  };

  console.info(
    '%c IBEX CRM %c App ready. Digite ibexReset() para redefinir os dados. ',
    'background:#6366f1;color:#fff;font-weight:700;padding:2px 8px;border-radius:4px 0 0 4px',
    'background:#09090b;color:#71717a;padding:2px 8px;border-radius:0 4px 4px 0'
  );
});
