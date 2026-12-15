/* IBEX CRM — selects visuais compartilhados.
 * Mantém o select nativo como fonte de valor para que formulários e listeners
 * existentes continuem funcionando, mas substitui o menu aberto pelo padrão
 * visual do CRM em navegadores Windows. */
'use strict';

(function () {
  const instances = new Set();
  let openInstance = null;

  class IbexCustomSelect {
    constructor(select) {
      this.select = select;
      this.shell = document.createElement('div');
      this.shell.className = 'ibex-select';
      this.trigger = document.createElement('button');
      this.trigger.type = 'button';
      this.trigger.className = 'ibex-select-trigger';
      this.menu = document.createElement('div');
      this.menu.className = 'ibex-select-menu';
      this.menu.setAttribute('role', 'listbox');
      this.menu.hidden = true;
      this._onDocumentPointerDown = event => {
        if (!this.shell.contains(event.target)) this.close();
      };

      select.dataset.ibexSelect = 'enhanced';
      select.parentNode.insertBefore(this.shell, select);
      this.shell.append(select, this.trigger, this.menu);
      select.classList.add('ibex-select-native');
      select.tabIndex = -1;
      select.setAttribute('aria-hidden', 'true');

      const label = select.getAttribute('aria-label');
      if (label) this.trigger.setAttribute('aria-label', label);
      this.trigger.setAttribute('aria-haspopup', 'listbox');
      this.trigger.setAttribute('aria-expanded', 'false');

      this.trigger.addEventListener('click', () => this.toggle());
      this.trigger.addEventListener('keydown', event => this._handleTriggerKeydown(event));
      select.addEventListener('change', () => this.render());
      new MutationObserver(() => this.render()).observe(select, { childList:true, subtree:true, attributes:true, attributeFilter:['disabled', 'selected'] });
      document.addEventListener('pointerdown', this._onDocumentPointerDown);
      instances.add(this);
      this.render();
    }

    _options() { return Array.from(this.select.options); }

    _handleTriggerKeydown(event) {
      const options = this._options().filter(option => !option.disabled);
      const current = options.findIndex(option => option.value === this.select.value);
      if (event.key === 'Escape') return this.close();
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        return this.toggle();
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !options.length) return;
      event.preventDefault();
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : Math.max(0, Math.min(options.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
      this._selectOption(options[nextIndex]);
    }

    _selectOption(option) {
      if (!option || option.disabled) return;
      const changed = this.select.value !== option.value;
      this.select.value = option.value;
      this.render();
      if (changed) {
        this.select.dispatchEvent(new Event('input', { bubbles:true }));
        this.select.dispatchEvent(new Event('change', { bubbles:true }));
      }
      this.close();
      this.trigger.focus();
    }

    render() {
      const selected = this._options().find(option => option.value === this.select.value) || this.select.options[0];
      this.trigger.disabled = this.select.disabled;
      this.trigger.setAttribute('aria-disabled', String(this.select.disabled));
      this.trigger.replaceChildren();
      const text = document.createElement('span');
      text.className = 'ibex-select-value';
      text.textContent = selected?.textContent?.trim() || 'Selecione';
      const icon = document.createElement('span');
      icon.className = 'ibex-select-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '⌄';
      this.trigger.append(text, icon);

      this.menu.replaceChildren();
      this._options().forEach((option, index) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ibex-select-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(option.value === this.select.value));
        item.disabled = option.disabled;
        item.dataset.optionIndex = String(index);
        item.textContent = option.textContent.trim();
        item.addEventListener('click', () => this._selectOption(option));
        this.menu.appendChild(item);
      });
    }

    open() {
      if (this.select.disabled) return;
      if (openInstance && openInstance !== this) openInstance.close();
      this.render();
      this.menu.hidden = false;
      this.shell.classList.add('is-open');
      this.trigger.setAttribute('aria-expanded', 'true');
      openInstance = this;
    }

    close() {
      if (this.menu.hidden) return;
      this.menu.hidden = true;
      this.shell.classList.remove('is-open');
      this.trigger.setAttribute('aria-expanded', 'false');
      if (openInstance === this) openInstance = null;
    }

    toggle() { this.menu.hidden ? this.open() : this.close(); }
  }

  const ENHANCED_SELECTOR = 'select.form-select:not([multiple]):not([data-ibex-select]), select#wa-chat-assignee:not([multiple]):not([data-ibex-select])';

  function enhance(root = document) {
    root.querySelectorAll(ENHANCED_SELECTOR).forEach(select => new IbexCustomSelect(select));
  }

  function boot() {
    enhance();
    new MutationObserver(records => {
      records.forEach(record => record.addedNodes.forEach(node => {
        if (!(node instanceof Element)) return;
        if (node.matches?.(ENHANCED_SELECTOR)) new IbexCustomSelect(node);
        else enhance(node);
      }));
    }).observe(document.body, { childList:true, subtree:true });
  }

  function focus(selectOrSelector) {
    const select = typeof selectOrSelector === 'string'
      ? document.querySelector(selectOrSelector)
      : selectOrSelector;
    const instance = [...instances].find(item => item.select === select);
    (instance?.trigger || select)?.focus?.();
  }

  window.IbexCustomSelects = { enhance, focus, refresh: () => instances.forEach(instance => instance.render()) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once:true });
  else boot();
})();
