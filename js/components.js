/**
 * IBEX CRM — Componentes Compartilhados
 * Sistema de componentes reutilizáveis usados em múltiplas telas: confirm
 * dialog assíncrono, avatar com cor determinística.
 *
 * Extraído para cá porque `confirmDialog` existia duplicado localmente em
 * pipeline-builder.js e era esperado globalmente (window.ibexConfirm) por
 * integrations.js — manter uma única fonte evita telas divergentes ou
 * quebradas por dependência ausente.
 *
 * @version 1.0.0
 */

'use strict';

(function () {

  /* Loader global: uma única implementação para navegação e operações
     assíncronas em todas as telas internas. */
  if (!document.getElementById('ibex-loading-style')) {
    const loadingCss = document.createElement('link');
    loadingCss.id = 'ibex-loading-style'; loadingCss.rel = 'stylesheet'; loadingCss.href = 'css/loading.css';
    document.head.appendChild(loadingCss);
  }
  if (!document.getElementById('ibex-loading-script')) {
    const loadingScript = document.createElement('script');
    loadingScript.id = 'ibex-loading-script'; loadingScript.src = 'js/loading.js';
    document.head.appendChild(loadingScript);
  }

  /* Recursos colaborativos ficam em módulo próprio para todas as páginas que
     já carregam componentes compartilhados, sem duplicar marcação nos HTMLs. */
  if (!document.getElementById('ibex-realtime-features-script')) {
    const realtime = document.createElement('script');
    realtime.id = 'ibex-realtime-features-script';
    realtime.src = 'js/realtime-features.js';
    document.head.appendChild(realtime);
  }
  function esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* Os itens adicionados dinamicamente à sidebar devem usar exatamente o
     mesmo desenho linear dos links estáticos. Símbolos Unicode variam entre
     fontes e sistemas operacionais, deixando o menu visualmente irregular. */
  function sidebarIcon(name) {
    const svg = content => `<span class="nav-icon" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${content}</svg></span>`;
    const icons = {
      dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
      pipeline: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
      leads: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      analytics: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
      tasks: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
      team: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      roles: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
      integrations: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
      inbox: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
      proposals: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
      automations: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
      clients: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/>',
      products: '<path d="m12 2 8 4.5v9L12 20l-8-4.5v-9L12 2Z"/><path d="m4 6.5 8 4.5 8-4.5M12 11v9"/>',
      calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
      utilities: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.99 5.99L3 18v3h3l5.71-5.71a4.5 4.5 0 0 0 5.99-5.99l-2.7 2.7-2.3-2.3 2-2.4Z"/>'
    };
    return svg(icons[name] || icons.utilities);
  }

  function normalizeSidebarIcons() {
    const routes = {
      'index.html': 'dashboard', 'pipeline.html': 'pipeline', 'leads.html': 'leads',
      'analytics.html': 'analytics', 'tasks.html': 'tasks', 'team.html': 'team',
      'roles.html': 'roles', 'integrations.html': 'integrations', 'inbox.html': 'inbox',
      'proposals.html': 'proposals', 'automations.html': 'automations', 'settings.html': 'settings',
      'clients.html': 'clients', 'products.html': 'products', 'calendar.html': 'calendar',
      'cnpj.html': 'search', 'utilitarios.html': 'utilities', utilitarios: 'utilities'
    };
    const currentPath = location.pathname.replace(/\/$/, '') || '/';
    document.querySelectorAll('.sidebar-nav-item[href]').forEach(link => {
      const href = link.getAttribute('href').split(/[?#]/)[0].replace(/\/$/, '');
      const iconName = routes[href.split('/').pop()];
      if (iconName === 'clients') { const label = link.querySelector('.nav-label, .sidebar-nav-text'); if (label) label.textContent = 'Contatos'; }
      const icon = link.querySelector('.nav-icon, .sidebar-nav-icon');
      if (iconName && icon) icon.outerHTML = sidebarIcon(iconName);

      /* Algumas rotas legadas trazem um menu estático sem data-page. A URL
         continua sendo a fonte de verdade para o item ativo em toda a app. */
      if (iconName) {
        const targetPath = new URL(link.href, location.href).pathname.replace(/\/$/, '') || '/';
        const isCurrent = currentPath === targetPath || (currentPath === '/' && /\/index\.html$/i.test(targetPath));
        link.classList.toggle('active', isCurrent);
        if (isCurrent) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    });
  }

  /* ═══════════════════════════════════════════════════════════════════════
     ibexConfirm — substitui window.confirm com um modal no padrão visual
     do CRM. Uso: const ok = await window.ibexConfirm({ title, message, ... })
     ═══════════════════════════════════════════════════════════════════════ */

  function injectConfirmStyles() {
    if (document.getElementById('ibex-confirm-inline-style')) return;
    const style = document.createElement('style');
    style.id = 'ibex-confirm-inline-style';
    style.textContent = `
      .ibex-confirm-overlay {
        position: fixed; inset: 0; z-index: 9500;
        background: var(--modal-backdrop-bg); backdrop-filter: blur(var(--modal-backdrop-blur));
        display: flex; align-items: center; justify-content: center;
        animation: ibexConfirmFadeIn 0.15s ease-out;
      }
      @keyframes ibexConfirmFadeIn { from { opacity: 0; } to { opacity: 1; } }
      .ibex-confirm-dialog {
        background: var(--modal-bg);
        border: 1px solid var(--modal-border);
        border-radius: 20px; padding: 24px; width: 320px;
        box-shadow: var(--modal-shadow);
        animation: ibexConfirmIn 0.2s cubic-bezier(0.34,1.56,0.64,1);
      }
      @keyframes ibexConfirmIn { from { opacity:0; transform:scale(0.92);} to { opacity:1; transform:none; } }
      .ibex-confirm-title { font-size:15px; font-weight:700; color:var(--color-text-primary); margin-bottom:6px; }
      .ibex-confirm-message { font-size:13px; color:var(--color-text-tertiary); line-height:1.5; margin-bottom:20px; }
      .ibex-confirm-actions { display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; }
      .ibex-prompt-label { display:grid; gap:6px; margin-bottom:20px; color:var(--color-text-secondary); font-size:12px; }
      .ibex-prompt-input { width:100%; box-sizing:border-box; }
      .ibex-prompt-error { min-height:18px; margin:6px 0 0; color:var(--color-danger); font-size:12px; }
    `;
    document.head.appendChild(style);
  }

  function ibexConfirm({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', isDanger = false }) {
    return new Promise(resolve => {
      injectConfirmStyles();

      const overlay = document.createElement('div');
      overlay.className = 'ibex-confirm-overlay';
      overlay.innerHTML = `
        <div class="ibex-confirm-dialog" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="ibex-confirm-title">${esc(title)}</div>
          <div class="ibex-confirm-message">${esc(message)}</div>
          <div class="ibex-confirm-actions">
            <button class="btn btn-secondary btn-sm" data-action="cancel">${esc(cancelLabel)}</button>
            <button class="btn ${isDanger ? 'btn-danger' : 'btn-primary'} btn-sm" data-action="confirm">${esc(confirmLabel)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');

      let settled = false;
      const cleanup = (result) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (!document.querySelector('.modal-overlay:not([hidden]), .ibex-confirm-overlay')) document.body.classList.remove('modal-open');
        resolve(result);
      };

      function onKey(e) {
        if (e.key === 'Escape') cleanup(false);
        // BUGFIX: antes, QUALQUER Enter confirmava, mesmo com foco no botão
        // "Cancelar" (navegado via Tab) — contrariava o comportamento nativo
        // esperado (Enter deveria ativar o botão focado, não sempre confirmar).
        // Agora só intercepta Enter fora dos botões; com foco em um botão,
        // deixamos o clique nativo do próprio botão decidir.
        if (e.key === 'Enter' && document.activeElement?.dataset?.action !== 'cancel' &&
            document.activeElement?.dataset?.action !== 'confirm') {
          cleanup(true);
        }
      }

      overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => cleanup(false));
      overlay.querySelector('[data-action="confirm"]').addEventListener('click', () => cleanup(true));
      overlay.addEventListener('click', e => { if (e.target === overlay) cleanup(false); });
      document.addEventListener('keydown', onKey);

      // Foco inicial no botão de confirmar para permitir Enter imediato
      overlay.querySelector('[data-action="confirm"]')?.focus();
    });
  }

  window.ibexConfirm = ibexConfirm;

  /** Escolha curta com até três ações, no mesmo padrão do confirm global. */
  function ibexChoice({ title, message, choices = [] }) {
    const options = choices.filter(choice => choice?.value && choice?.label).slice(0, 3);
    if (!options.length) return Promise.resolve(null);

    return new Promise(resolve => {
      injectConfirmStyles();
      const buttonClass = variant => variant === 'primary' ? 'btn-primary' : variant === 'danger' ? 'btn-danger' : 'btn-secondary';
      const overlay = document.createElement('div');
      overlay.className = 'ibex-confirm-overlay';
      overlay.innerHTML = `
        <div class="ibex-confirm-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="ibex-confirm-title">${esc(title)}</div>
          <div class="ibex-confirm-message">${esc(message)}</div>
          <div class="ibex-confirm-actions">
            ${options.map(choice => `<button class="btn ${buttonClass(choice.variant)} btn-sm" data-choice="${esc(choice.value)}">${esc(choice.label)}</button>`).join('')}
          </div>
        </div>`;

      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');
      let settled = false;
      const cleanup = value => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (!document.querySelector('.modal-overlay:not([hidden]), .ibex-confirm-overlay')) document.body.classList.remove('modal-open');
        resolve(value);
      };
      const onKey = event => { if (event.key === 'Escape') cleanup(null); };

      overlay.querySelectorAll('[data-choice]').forEach(button => button.addEventListener('click', () => cleanup(button.dataset.choice)));
      overlay.addEventListener('click', event => { if (event.target === overlay) cleanup(null); });
      document.addEventListener('keydown', onKey);
      overlay.querySelector('.btn-primary, [data-choice]')?.focus();
    });
  }

  window.ibexChoice = ibexChoice;

  /** Campo textual assíncrono no mesmo padrão dos diálogos do CRM. */
  function ibexPrompt({
    title,
    message = '',
    inputLabel = 'Nome',
    placeholder = '',
    value = '',
    confirmLabel = 'Confirmar',
    cancelLabel = 'Cancelar',
  }) {
    return new Promise(resolve => {
      injectConfirmStyles();
      const overlay = document.createElement('div');
      overlay.className = 'ibex-confirm-overlay';
      overlay.innerHTML = `
        <form class="ibex-confirm-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="ibex-confirm-title">${esc(title)}</div>
          ${message ? `<div class="ibex-confirm-message">${esc(message)}</div>` : ''}
          <label class="ibex-prompt-label">
            ${esc(inputLabel)}
            <input class="form-input ibex-prompt-input" data-prompt-input value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" required />
          </label>
          <p class="ibex-prompt-error" data-prompt-error aria-live="polite"></p>
          <div class="ibex-confirm-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-prompt-cancel>${esc(cancelLabel)}</button>
            <button type="submit" class="btn btn-primary btn-sm" data-prompt-confirm>${esc(confirmLabel)}</button>
          </div>
        </form>`;

      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');
      const form = overlay.querySelector('form');
      const input = overlay.querySelector('[data-prompt-input]');
      const error = overlay.querySelector('[data-prompt-error]');
      let settled = false;

      const cleanup = result => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (!document.querySelector('.modal-overlay:not([hidden]), .ibex-confirm-overlay')) document.body.classList.remove('modal-open');
        resolve(result);
      };
      const submit = event => {
        event?.preventDefault();
        const text = input.value.trim();
        if (!text) {
          input.setAttribute('aria-invalid', 'true');
          error.textContent = 'Informe um nome para continuar.';
          input.focus();
          return;
        }
        cleanup(text);
      };
      const onKey = event => { if (event.key === 'Escape') cleanup(null); };

      form.addEventListener('submit', submit);
      overlay.querySelector('[data-prompt-cancel]').addEventListener('click', () => cleanup(null));
      overlay.addEventListener('click', event => { if (event.target === overlay) cleanup(null); });
      input.addEventListener('input', () => {
        input.removeAttribute('aria-invalid');
        error.textContent = '';
      });
      document.addEventListener('keydown', onKey);
      input.focus();
      input.select();
    });
  }

  window.ibexPrompt = ibexPrompt;

  /** Seletor assíncrono para ações em lote e formulários compactos. */
  function ibexSelect({
    title,
    message = '',
    inputLabel = 'Selecionar',
    options = [],
    confirmLabel = 'Aplicar',
    cancelLabel = 'Cancelar',
  }) {
    const entries = options.filter(option => option?.value !== undefined && option?.label);
    if (!entries.length) return Promise.resolve(null);

    return new Promise(resolve => {
      injectConfirmStyles();
      const overlay = document.createElement('div');
      overlay.className = 'ibex-confirm-overlay';
      overlay.innerHTML = `
        <form class="ibex-confirm-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="ibex-confirm-title">${esc(title)}</div>
          ${message ? `<div class="ibex-confirm-message">${esc(message)}</div>` : ''}
          <label class="ibex-prompt-label">
            ${esc(inputLabel)}
            <select class="form-input ibex-prompt-input" data-select-input>
              ${entries.map(option => `<option value="${esc(option.value)}" ${option.selected ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}
            </select>
          </label>
          <div class="ibex-confirm-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-select-cancel>${esc(cancelLabel)}</button>
            <button type="submit" class="btn btn-primary btn-sm" data-select-confirm>${esc(confirmLabel)}</button>
          </div>
        </form>`;

      document.body.appendChild(overlay);
      document.body.classList.add('modal-open');
      const form = overlay.querySelector('form');
      const input = overlay.querySelector('[data-select-input]');
      let settled = false;
      const cleanup = result => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (!document.querySelector('.modal-overlay:not([hidden]), .ibex-confirm-overlay')) document.body.classList.remove('modal-open');
        resolve(result);
      };
      const onKey = event => { if (event.key === 'Escape') cleanup(null); };

      form.addEventListener('submit', event => { event.preventDefault(); cleanup(input.value); });
      overlay.querySelector('[data-select-cancel]').addEventListener('click', () => cleanup(null));
      overlay.addEventListener('click', event => { if (event.target === overlay) cleanup(null); });
      document.addEventListener('keydown', onKey);
      input.focus();
    });
  }

  window.ibexSelect = ibexSelect;

  /* FormDirtyGuard — evita perda acidental de alterações em formulários
     modais sem acoplar cada página ao mecanismo visual de confirmação. */
  function attachDirtyFormGuard(form) {
    let dirty = false;

    const markDirty = () => { dirty = true; };
    const beforeUnload = event => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };

    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    window.addEventListener('beforeunload', beforeUnload);

    async function confirmDiscard() {
      if (!dirty) return true;
      const confirmed = window.ibexConfirm
        ? await window.ibexConfirm({
            title: 'Descartar alterações?',
            message: 'Há alterações não salvas. Deseja descartá-las e sair?',
            confirmLabel: 'Descartar',
            isDanger: true,
          })
        : window.confirm('Há alterações não salvas. Deseja descartá-las e sair?');
      if (confirmed) dirty = false;
      return confirmed;
    }

    return {
      get isDirty() { return dirty; },
      markClean() { dirty = false; },
      markDirty,
      confirmDiscard,
      destroy() {
        form.removeEventListener('input', markDirty);
        form.removeEventListener('change', markDirty);
        window.removeEventListener('beforeunload', beforeUnload);
      },
    };
  }

  window.IbexDirtyFormGuard = { attach: attachDirtyFormGuard };

  /* ═══════════════════════════════════════════════════════════════════════
     Avatar com cor determinística (hash do nome)
     ═══════════════════════════════════════════════════════════════════════ */

  const AVATAR_COLORS = ['#6366f1','#10b981','#f59e0b','#0ea5e9','#8b5cf6','#f43f5e','#34d399','#fb923c'];

  function getAvatarColor(name) {
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  function getInitials(name) {
    return String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }

  function renderAvatar(name, size = 'md') {
    const initials = getInitials(name);
    const color = getAvatarColor(name);
    const sizes = { sm: 24, md: 32, lg: 40, xl: 52 };
    const px = sizes[size] || 32;
    return `<div class="avatar avatar-${size}"
      style="background:${color}22;color:${color};width:${px}px;height:${px}px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${Math.round(px*0.35)}px;flex-shrink:0;"
      aria-label="${esc(name)}">
      ${esc(initials)}
    </div>`;
  }

  window.getAvatarColor = getAvatarColor;
  window.getInitials = getInitials;
  window.renderAvatar = renderAvatar;

  /* ═══════════════════════════════════════════════════════════════════════
     FOCUS TRAP — acessibilidade de teclado para modais e drawers
     Observa QUALQUER elemento [role="dialog"] da página via MutationObserver
     no atributo `hidden`. Quando um dialog abre: prende o Tab dentro dele e
     foca o primeiro elemento focável. Quando fecha: devolve o foco para
     quem tinha aberto o dialog. Funciona com todo modal/drawer já existente
     no projeto sem precisar alterar nenhuma lógica individual de abrir/
     fechar — o padrão [role="dialog"] + toggle de `hidden` já é usado
     consistentemente em todas as 13 páginas.
     ═══════════════════════════════════════════════════════════════════════ */

  class FocusTrapManager {
    constructor() {
      this._lastFocused = null;
      this._activeDialog = null;
      this._keyHandler = null;
      this._observeExisting();
    }

    _getFocusable(container) {
      const selector = 'a[href], button:not([disabled]), textarea:not([disabled]), ' +
                        'input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.from(container.querySelectorAll(selector))
        .filter(el => el.offsetParent !== null); // só elementos realmente visíveis
    }

    _activate(dialogEl) {
      // Evita reativar se já é o dialog ativo (ex: mutação redundante)
      if (this._activeDialog === dialogEl) return;

      this._lastFocused = document.activeElement;
      this._activeDialog = dialogEl;

      // Pequeno delay: dá tempo do conteúdo (renderizado via JS) existir no DOM
      setTimeout(() => {
        const focusables = this._getFocusable(dialogEl);
        if (focusables.length) focusables[0].focus();
      }, 30);

      this._keyHandler = (e) => {
        if (e.key !== 'Tab') return;
        const items = this._getFocusable(dialogEl);
        if (!items.length) return;
        const first = items[0], last = items[items.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus();
        }
      };
      dialogEl.addEventListener('keydown', this._keyHandler);
    }

    _deactivate(dialogEl) {
      if (this._keyHandler) dialogEl.removeEventListener('keydown', this._keyHandler);
      if (this._activeDialog === dialogEl) {
        // Devolve o foco para onde o usuário estava antes de abrir o dialog
        if (this._lastFocused && document.body.contains(this._lastFocused)) {
          this._lastFocused.focus();
        }
        this._activeDialog = null;
      }
    }

    _observeExisting() {
      const observer = new MutationObserver(mutations => {
        mutations.forEach(m => {
          if (m.type !== 'attributes' || m.attributeName !== 'hidden') return;
          const el = m.target;
          if (el.hidden) this._deactivate(el);
          else this._activate(el);
        });
      });

      document.querySelectorAll('[role="dialog"]').forEach(el => {
        observer.observe(el, { attributes: true, attributeFilter: ['hidden'] });
        // Se o dialog já nasce visível (raro, mas defensivo), ativa direto
        if (!el.hidden) this._activate(el);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.ibexFocusTrap = new FocusTrapManager();
    /* A Central de Clientes usa o mesmo menu em todas as rotas, sem criar
       uma variação específica para a própria página. */
    if (!document.getElementById('nav-clients')) {
      const primary = Array.from(document.querySelectorAll('.sidebar-nav-section'))
        .find(section => /principal/i.test(section.textContent));
      if (primary) {
        const link = document.createElement('a');
        link.id = 'nav-clients'; link.href = 'clients.html'; link.className = 'sidebar-nav-item'; link.setAttribute('role', 'menuitem');
        if (/clients\.html$/i.test(location.pathname)) link.classList.add('active');
        link.innerHTML = `${sidebarIcon('clients')}<span class="sidebar-nav-text nav-label">Contatos</span>`;
        const leads = primary.querySelector('[data-page="leads"]');
        leads ? primary.insertBefore(link, leads.nextSibling) : primary.appendChild(link);
      }
    }
    if (!document.getElementById('nav-products')) {
      const primary = Array.from(document.querySelectorAll('.sidebar-nav-section'))
        .find(section => /principal/i.test(section.textContent));
      if (primary) {
        const link = document.createElement('a');
        link.id = 'nav-products'; link.href = 'products.html'; link.className = 'sidebar-nav-item'; link.setAttribute('role', 'menuitem');
        if (/products\.html$/i.test(location.pathname)) link.classList.add('active');
        link.innerHTML = `${sidebarIcon('products')}<span class="sidebar-nav-text nav-label">Produtos</span>`;
        const clients = primary.querySelector('#nav-clients');
        clients ? primary.insertBefore(link, clients.nextSibling) : primary.appendChild(link);
      }
    }
    /* A Agenda é uma rota nova; inserir no menu evita alterar/copiar cada
       sidebar estática e mantém o mesmo componente de navegação. */
    if (!document.getElementById('nav-calendar')) {
      const operations = Array.from(document.querySelectorAll('.sidebar-nav-section'))
        .find(section => /operações/i.test(section.textContent));
      if (operations) {
        const link = document.createElement('a');
        link.id = 'nav-calendar'; link.href = 'calendar.html'; link.className = 'sidebar-nav-item'; link.setAttribute('role', 'menuitem');
        link.innerHTML = `${sidebarIcon('calendar')}<span class="sidebar-nav-text nav-label">Agenda</span>`;
        operations.appendChild(link);
      }
    }
    /* A consulta empresarial também é uma rota de operação compartilhada. */
    if (!document.getElementById('nav-cnpj')) {
      const operations = Array.from(document.querySelectorAll('.sidebar-nav-section'))
        .find(section => /operações/i.test(section.textContent));
      if (operations) {
        const link = document.createElement('a');
        link.id = 'nav-cnpj'; link.href = 'cnpj.html'; link.className = 'sidebar-nav-item'; link.setAttribute('role', 'menuitem');
        if (/cnpj\.html$/i.test(location.pathname)) link.classList.add('active');
        link.innerHTML = `${sidebarIcon('search')}<span class="sidebar-nav-text nav-label">Consulta CNPJ</span>`;
        const integrations = operations.querySelector('#nav-integrations');
        integrations ? operations.insertBefore(link, integrations.nextSibling) : operations.appendChild(link);
      }
    }
    if (!document.getElementById('nav-utilitarios')) {
      const operations = Array.from(document.querySelectorAll('.sidebar-nav-section'))
        .find(section => /operações/i.test(section.textContent));
      if (operations) {
        const link = document.createElement('a');
        link.id = 'nav-utilitarios'; link.href = location.protocol === 'file:' ? 'utilitarios.html' : '/utilitarios'; link.className = 'sidebar-nav-item';
        link.setAttribute('role', 'menuitem');
        if (/utilitarios(?:\.html)?$/i.test(location.pathname)) link.classList.add('active');
        link.innerHTML = `${sidebarIcon('utilities')}<span class="sidebar-nav-text nav-label">Utilitários</span>`;
        operations.appendChild(link);
      }
    }
    const utilitiesLink = document.getElementById('nav-utilitarios');
    if (utilitiesLink) utilitiesLink.href = location.protocol === 'file:' ? 'utilitarios.html' : '/utilitarios';
    normalizeSidebarIcons();
    /* Alternância rápida Claro/Escuro em todo cabeçalho, sem remover o
       seletor completo já disponível em Configurações. */
    const topbarActions = document.querySelector('.topbar-right, .topbar-actions, .calendar-controls');
    if (topbarActions && !document.getElementById('ibex-theme-toggle')) {
      const button = document.createElement('button');
      button.id = 'ibex-theme-toggle'; button.className = 'topbar-icon-btn'; button.type = 'button';
      const updateLabel = () => { const light = document.documentElement.dataset.theme === 'light'; button.textContent = light ? '☾' : '☀'; button.setAttribute('aria-label', light ? 'Ativar tema escuro' : 'Ativar tema claro'); };
      updateLabel();
      button.addEventListener('click', () => { window.IbexThemeEngine?.setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'); updateLabel(); });
      topbarActions.appendChild(button);
    }

    /* Mantém o body bloqueado somente enquanto existir um modal visível,
       inclusive para modais controlados por páginas legadas. */
    const syncModalScroll = () => document.body.classList.toggle(
      'modal-open', Boolean(document.querySelector('.modal-overlay:not([hidden])'))
    );
    new MutationObserver(syncModalScroll).observe(document.body, {
      subtree: true, attributes: true, attributeFilter: ['hidden']
    });
    syncModalScroll();
  });

})();
