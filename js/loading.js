/** IBEX CRM — controlador global da tela de carregamento. */
'use strict';

(function () {
  if (window.IbexLoader) return;

  // Cada operação recebe um token próprio. Isso evita que a finalização de
  // uma consulta esconda o carregamento de outra que ainda está em curso.
  const activeOperations = new Set();
  const safetyTimers = new Map();

  function ensureLoader() {
    let root = document.getElementById('ibex-loading-screen');
    if (root) return root;
    root = document.createElement('div');
    root.id = 'ibex-loading-screen';
    root.className = 'ibex-loading-screen';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.setAttribute('aria-atomic', 'true');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="ibex-loading-card">
        <div class="ibex-loading-mark" aria-hidden="true">
          <span class="ibex-loading-ring"></span>
          <span class="ibex-loading-logo">IBEX</span>
        </div>
        <p class="ibex-loading-title">Preparando seu CRM</p>
        <p class="ibex-loading-message">Carregando dados com segurança…</p>
        <div class="ibex-loading-progress" aria-hidden="true"></div>
      </div>`;
    document.body.appendChild(root);
    return root;
  }

  function render(message, title) {
    const root = ensureLoader();
    root.querySelector('.ibex-loading-title').textContent = title || 'Preparando seu CRM';
    root.querySelector('.ibex-loading-message').textContent = message || 'Carregando dados com segurança…';
    return root;
  }

  function show(message, options = {}) {
    const token = Symbol('ibex-loading-operation');
    activeOperations.add(token);
    const root = render(message, options.title);
    root.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => root.classList.add('is-visible'));
    document.body.classList.add('ibex-is-loading');
    safetyTimers.set(token, setTimeout(() => hide(token), options.timeout || 20000));
    return token;
  }

  function hide(token) {
    if (!token || !activeOperations.has(token)) return;
    activeOperations.delete(token);
    clearTimeout(safetyTimers.get(token));
    safetyTimers.delete(token);
    if (activeOperations.size > 0) return;
    const root = document.getElementById('ibex-loading-screen');
    root?.classList.remove('is-visible');
    root?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('ibex-is-loading');
  }

  function hideAll() {
    [...activeOperations].forEach(hide);
  }

  async function during(promise, message, options) {
    const token = show(message, options);
    try { return await promise; }
    finally { hide(token); }
  }

  window.IbexLoader = { show, hide, during };

  if (document.body) ensureLoader();
  else document.addEventListener('DOMContentLoaded', ensureLoader, { once: true });

  // O overlay global é reservado a operações que bloqueiam o conteúdo.
  // Navegação comum e carregamentos de página usam seus próprios estados locais.
  window.addEventListener('pageshow', event => { if (event.persisted) hideAll(); });
})();
