'use strict';

class ClientsController {
  constructor(app) {
    this._app = app;
    this._storage = app.storage;
    this._state = app.state;
    this._query = '';
    this._statusFilter = 'all';
    this._sort = 'updated';
    this._viewMode = this._readViewMode();
    this._editingClientId = null;
    this._detailClientId = null;
    this._selectedClientIds = new Set();
    this._draggedClientId = null;
    this._bindEvents();
    this._syncViewControls();
    this._render();
    const contactId = new URLSearchParams(window.location.search).get('contactId');
    const contact = contactId && this._storage.getClientById(contactId);
    const teamId = this._storage.getCurrentUser()?.teamId;
    if (contact && teamId && contact.teamId === teamId) this._openDetail(contactId);
  }

  _bindEvents() {
    document.addEventListener('ibex:active-records-updated', event => {
      if (event.detail?.contextChanged) {
        this._selectedClientIds.clear();
        this._draggedClientId = null;
        this._closeModal();
        this._closeDetail();
      }
      this._render();
    });
    document.getElementById('clients-search')?.addEventListener('input', event => {
      this._query = String(event.target.value || '').trim().toLowerCase();
      this._renderList();
    });
    document.getElementById('clients-status-filter')?.addEventListener('change', event => {
      this._statusFilter = event.target.value || 'all';
      this._renderList();
    });
    document.getElementById('clients-sort')?.addEventListener('change', event => {
      this._sort = event.target.value || 'updated';
      this._renderList();
    });
    document.querySelectorAll('[data-clients-view]').forEach(button => {
      button.addEventListener('click', () => this._setViewMode(button.dataset.clientsView));
    });
    ['btn-new-client', 'btn-new-client-empty'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this._openModal());
    });
    document.getElementById('btn-new-folder')?.addEventListener('click', () => this._createFolder());
    document.getElementById('btn-move-selected')?.addEventListener('click', () => this._moveSelected());
    ['btn-close-client-modal', 'btn-cancel-client'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this._closeModal());
    });
    document.getElementById('client-modal')?.addEventListener('click', event => {
      if (event.target.id === 'client-modal') this._closeModal();
    });
    document.getElementById('btn-close-client-detail')?.addEventListener('click', () => this._closeDetail());
    document.getElementById('client-detail-modal')?.addEventListener('click', event => {
      if (event.target.id === 'client-detail-modal') this._closeDetail();
    });
    document.getElementById('btn-edit-client')?.addEventListener('click', () => this._editDetail());
    document.getElementById('btn-delete-client')?.addEventListener('click', () => this._deleteDetail());
    document.getElementById('client-form')?.addEventListener('submit', event => {
      event.preventDefault();
      this._saveClient(event.currentTarget, event.submitter);
    });
    document.addEventListener('ibex:client:created', () => this._render());
    document.addEventListener('ibex:client:updated', () => this._render());
    document.addEventListener('ibex:client:deleted', () => {
      this._detailClientId = null;
      this._closeDetail();
      this._render();
    });
    document.addEventListener('ibex:client-folders:updated', () => this._render());
  }

  _clients() {
    const source = this._storage.getClients?.() || [];
    const filtered = source.filter(client => {
      const matchesQuery = !this._query || [client.name, client.company, client.email, client.phone, client.cnpj]
        .some(value => String(value || '').toLowerCase().includes(this._query));
      const matchesStatus = this._statusFilter === 'all' || String(client.status || 'active') === this._statusFilter;
      return matchesQuery && matchesStatus;
    });
    return this._sortClients(filtered);
  }

  _sortClients(clients) {
    const compareNames = (left, right) => String(left.name || left.company || '').localeCompare(String(right.name || right.company || ''), 'pt-BR');
    return [...clients].sort((left, right) => {
      if (this._sort === 'name') return compareNames(left, right) || String(left.id).localeCompare(String(right.id));
      if (this._sort === 'value') return Number(right.value || 0) - Number(left.value || 0) || compareNames(left, right);
      const rightDate = new Date(right.updatedAt || right.createdAt || 0).getTime() || 0;
      const leftDate = new Date(left.updatedAt || left.createdAt || 0).getTime() || 0;
      return rightDate - leftDate || compareNames(left, right);
    });
  }

  _formatMoney(value) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
  }

  _readViewMode() {
    try {
      return localStorage.getItem('ibex_clients_view') === 'board' ? 'board' : 'list';
    } catch (_) {
      return 'list';
    }
  }

  _setViewMode(mode) {
    this._viewMode = mode === 'board' ? 'board' : 'list';
    try { localStorage.setItem('ibex_clients_view', this._viewMode); } catch (_) { /* visual preference is optional */ }
    this._syncViewControls();
    this._renderList();
  }

  _syncViewControls() {
    document.querySelectorAll('[data-clients-view]').forEach(button => {
      const selected = button.dataset.clientsView === this._viewMode;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }

  _render() {
    const clients = this._storage.getClients?.() || [];
    const totalValue = clients.reduce((sum, client) => sum + Number(client.value || 0), 0);
    document.getElementById('clients-total').textContent = String(clients.length);
    document.getElementById('clients-value').textContent = this._formatMoney(totalValue);
    document.getElementById('clients-unfiled').textContent = String(clients.filter(client => !client.folderId).length);
    this._renderFolders(clients);
    this._renderBulkActions();
    this._renderList();
  }

  _renderBulkActions() {
    const select = document.getElementById('clients-bulk-folder');
    const button = document.getElementById('btn-move-selected');
    if (!select || !button) return;
    const selected = [...this._selectedClientIds].filter(id => this._storage.getClientById?.(id));
    this._selectedClientIds = new Set(selected);
    select.replaceChildren();
    const unfiled = document.createElement('option');
    unfiled.value = ''; unfiled.textContent = 'Mover para Sem pasta';
    select.appendChild(unfiled);
    (this._storage.getClientFolders?.() || []).forEach(folder => {
      const option = document.createElement('option');
      option.value = folder.id; option.textContent = folder.name;
      select.appendChild(option);
    });
    button.disabled = !selected.length;
    button.textContent = selected.length ? `Mover ${selected.length} selecionado${selected.length === 1 ? '' : 's'}` : 'Mover selecionados';
  }

  _renderFolders(clients) {
    const root = document.getElementById('client-folders');
    if (!root) return;
    root.replaceChildren();
    const folders = this._storage.getClientFolders?.() || [];
    folders.forEach((folder, index) => {
      const item = document.createElement('div');
      item.className = 'client-folder';
      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'client-folder-select-button';
      select.setAttribute('aria-label', `Ver contatos em ${folder.name}`);
      select.addEventListener('click', () => {
        const search = document.getElementById('clients-search');
        if (search) { search.value = ''; this._query = ''; }
        this._folderFilterId = this._folderFilterId === folder.id ? null : folder.id;
        this._renderList();
      });
      item.addEventListener('dragover', event => {
        if (!this._draggedClientId) return;
        event.preventDefault();
        item.classList.add('is-drop-target');
      });
      item.addEventListener('dragleave', () => item.classList.remove('is-drop-target'));
      item.addEventListener('drop', event => {
        event.preventDefault();
        item.classList.remove('is-drop-target');
        const id = this._draggedClientId;
        this._draggedClientId = null;
        if (id) this._moveClient(id, folder.id);
      });
      const dot = document.createElement('i');
      dot.className = 'client-folder-dot';
      dot.style.setProperty('--folder-color', folder.color || 'var(--color-text-link)');
      const name = document.createElement('span');
      name.textContent = folder.name;
      const count = document.createElement('span');
      count.className = 'client-folder-count';
      count.textContent = String(clients.filter(client => client.folderId === folder.id).length);
      select.append(dot, name, count);
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'client-folder-delete'; remove.textContent = '×';
      remove.setAttribute('aria-label', `Excluir pasta ${folder.name}`);
      remove.addEventListener('click', () => this._deleteFolder(folder));
      const controls = document.createElement('span');
      controls.className = 'client-folder-order-controls';
      [['previous', 'Mover pasta para a esquerda', '‹', index === 0], ['next', 'Mover pasta para a direita', '›', index === folders.length - 1]].forEach(([direction, label, icon, disabled]) => {
        const move = document.createElement('button');
        move.type = 'button';
        move.className = 'client-folder-move';
        move.dataset.folderMove = direction;
        move.textContent = icon;
        move.disabled = Boolean(disabled);
        move.setAttribute('aria-label', `${label}: ${folder.name}`);
        move.addEventListener('click', () => this._moveFolder(folder.id, direction));
        controls.appendChild(move);
      });
      item.append(select, controls, remove);
      root.appendChild(item);
    });
  }

  _renderList() {
    const list = document.getElementById('clients-list');
    const empty = document.getElementById('clients-empty');
    const count = document.getElementById('clients-count');
    if (!list || !empty || !count) return;
    const clients = this._clients().filter(client => !this._folderFilterId || client.folderId === this._folderFilterId);
    const allClients = this._storage.getClients?.() || [];
    count.textContent = `${clients.length} ${clients.length === 1 ? 'contato' : 'contatos'}`;
    list.replaceChildren();
    list.classList.toggle('is-board', this._viewMode === 'board');
    empty.hidden = allClients.length > 0 || Boolean(this._query);

    if (!clients.length && this._query) {
      const noResult = document.createElement('p');
      noResult.className = 'clients-empty-search';
      noResult.textContent = 'Nenhum contato encontrado para esta busca.';
      list.appendChild(noResult);
      return;
    }
    const folders = this._storage.getClientFolders?.() || [];
    if (this._viewMode === 'board') {
      this._renderBoard(list, clients, folders);
      return;
    }
    const folderMap = new Map(folders.map(folder => [folder.id, folder]));
    clients.forEach(client => list.appendChild(this._createCard(client, folderMap.get(client.folderId))));
  }

  _renderBoard(root, clients, folders) {
    const groups = [{ id: null, name: 'Sem pasta' }, ...folders]
      .filter(folder => !this._folderFilterId || folder.id === this._folderFilterId);
    groups.forEach(folder => {
      const column = document.createElement('section');
      column.className = 'client-board-column';
      const header = document.createElement('header');
      const name = document.createElement('h2');
      name.textContent = folder.name;
      const count = document.createElement('span');
      const groupClients = clients.filter(client => (client.folderId || null) === folder.id);
      count.textContent = String(groupClients.length);
      header.append(name, count);
      const cards = document.createElement('div');
      cards.className = 'client-board-cards';
      cards.addEventListener('dragover', event => {
        if (!this._draggedClientId) return;
        event.preventDefault();
        cards.classList.add('is-drop-target');
      });
      cards.addEventListener('dragleave', () => cards.classList.remove('is-drop-target'));
      cards.addEventListener('drop', event => {
        event.preventDefault();
        cards.classList.remove('is-drop-target');
        const id = this._draggedClientId;
        this._draggedClientId = null;
        if (id) this._moveClient(id, folder.id);
      });
      groupClients.forEach(client => cards.appendChild(this._createCard(client, folder.id ? folder : null)));
      if (!groupClients.length) {
        const empty = document.createElement('p');
        empty.className = 'client-board-empty';
        empty.textContent = 'Arraste contatos para cá.';
        cards.appendChild(empty);
      }
      column.append(header, cards);
      root.appendChild(column);
    });
  }

  _createCard(client, folder) {
    const card = document.createElement('article');
    card.className = 'client-card';
    card.draggable = true;
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Abrir detalhes de ${client.name || client.company || 'contato'}`);
    card.addEventListener('click', event => {
      if (!event.target.closest('input, select, button')) this._openDetail(client.id);
    });
    card.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this._openDetail(client.id);
    });
    card.addEventListener('dragstart', event => {
      this._draggedClientId = client.id;
      card.classList.add('is-dragging');
      event.dataTransfer?.setData('text/plain', client.id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragend', () => {
      this._draggedClientId = null;
      card.classList.remove('is-dragging');
      document.querySelectorAll('.client-folder.is-drop-target').forEach(item => item.classList.remove('is-drop-target'));
    });
    const header = document.createElement('div');
    header.className = 'client-card-header';
    const checkbox = document.createElement('input');
    checkbox.className = 'client-select';
    checkbox.type = 'checkbox';
    checkbox.checked = this._selectedClientIds.has(client.id);
    checkbox.setAttribute('aria-label', `Selecionar ${client.name || client.company || 'contato'}`);
    checkbox.addEventListener('click', event => event.stopPropagation());
    checkbox.addEventListener('change', () => {
      checkbox.checked ? this._selectedClientIds.add(client.id) : this._selectedClientIds.delete(client.id);
      this._renderBulkActions();
    });
    const avatar = document.createElement('span');
    avatar.className = 'client-card-avatar';
    avatar.textContent = String(client.name || client.company || '?').trim().charAt(0).toUpperCase() || '?';
    const title = document.createElement('div');
    title.className = 'client-card-title';
    const name = document.createElement('strong');
    name.textContent = client.name || client.company || 'Contato sem nome';
    const company = document.createElement('span');
    company.textContent = client.company || 'Sem empresa informada';
    title.append(name, company);
    const value = document.createElement('strong');
    value.className = 'client-card-value';
    value.textContent = this._formatMoney(client.value);
    header.append(checkbox, avatar, title, value);
    const meta = document.createElement('div');
    meta.className = 'client-card-meta';
    [client.email, client.phone].filter(Boolean).forEach(text => {
      const row = document.createElement('div');
      row.textContent = text;
      meta.appendChild(row);
    });
    const chip = document.createElement('span');
    chip.className = 'client-folder-chip';
    chip.textContent = folder?.name || 'Sem pasta';
    meta.appendChild(chip);
    const move = document.createElement('select');
    move.className = 'form-select client-folder-select';
    move.setAttribute('aria-label', `Mover ${client.name || client.company || 'contato'} para pasta`);
    const noFolder = document.createElement('option');
    noFolder.value = ''; noFolder.textContent = 'Sem pasta';
    move.appendChild(noFolder);
    (this._storage.getClientFolders?.() || []).forEach(folder => {
      const option = document.createElement('option');
      option.value = folder.id; option.textContent = folder.name;
      move.appendChild(option);
    });
    move.value = client.folderId || '';
    move.addEventListener('change', () => this._moveClient(client.id, move.value || null, move));
    meta.appendChild(move);
    card.append(header, meta);
    return card;
  }

  _openModal(client = null) {
    const modal = document.getElementById('client-modal');
    const form = document.getElementById('client-form');
    if (!modal || !form) return;
    form.reset();
    this._editingClientId = client?.id || null;
    document.getElementById('client-modal-title').textContent = client ? 'Editar contato' : 'Novo contato';
    document.getElementById('btn-save-client').textContent = client ? 'Salvar alterações' : 'Salvar contato';
    if (client) {
      ['name', 'company', 'email', 'phone', 'cnpj', 'notes', 'status'].forEach(field => {
        if (form.elements[field]) form.elements[field].value = client[field] || '';
      });
      if (form.elements.value) form.elements.value.value = Number(client.value || 0);
    }
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => form.elements.name?.focus());
  }

  _closeModal() {
    document.getElementById('client-modal')?.setAttribute('hidden', '');
    this._editingClientId = null;
    this._syncModalScrollLock();
  }

  _openDetail(id) {
    const client = this._storage.getClientById?.(id);
    const modal = document.getElementById('client-detail-modal');
    const content = document.getElementById('client-detail-content');
    if (!client || !modal || !content) return;
    this._detailClientId = id;
    content.replaceChildren();
    const folder = (this._storage.getClientFolders?.() || []).find(item => item.id === client.folderId);
    const addField = (label, value, { multiline = false } = {}) => {
      if (!value && value !== 0) return;
      const row = document.createElement('section');
      row.className = 'client-detail-row';
      const heading = document.createElement('span');
      heading.textContent = label;
      const body = document.createElement(multiline ? 'p' : 'strong');
      body.textContent = String(value);
      row.append(heading, body);
      content.appendChild(row);
    };
    addField('Contato', client.name || client.company || 'Contato sem nome');
    addField('Empresa', client.company || 'Não informada');
    addField('E-mail', client.email || 'Não informado');
    addField('Telefone', client.phone || 'Não informado');
    addField('CNPJ', client.cnpj || 'Não informado');
    addField('Pasta', folder?.name || 'Sem pasta');
    addField('Status', this._statusLabel(client.status));
    addField('Valor da carteira', this._formatMoney(client.value));
    addField('Observações', client.notes || 'Sem observações.', { multiline: true });
    this._renderRelatedTasks(client, content);
    const actions = document.createElement('div');
    actions.className = 'client-detail-links';
    if (client.sourceLeadId) {
      const link = document.createElement('a');
      link.className = 'client-detail-link';
      link.href = `leads.html?lead=${encodeURIComponent(client.sourceLeadId)}`;
      link.textContent = 'Abrir lead de origem';
      const createTask = document.createElement('a');
      createTask.className = 'client-detail-link';
      createTask.href = `tasks.html?leadId=${encodeURIComponent(client.sourceLeadId)}`;
      createTask.textContent = 'Criar atividade';
      actions.append(link, createTask);
    }
    const whatsAppUrl = this._getWhatsAppUrl(client.phone);
    if (whatsAppUrl) {
      const whatsApp = document.createElement('a');
      whatsApp.className = 'client-detail-link';
      whatsApp.href = whatsAppUrl;
      whatsApp.target = '_blank';
      whatsApp.rel = 'noopener noreferrer';
      whatsApp.textContent = 'Abrir WhatsApp';
      actions.appendChild(whatsApp);
    }
    if (actions.childElementCount) {
      content.appendChild(actions);
    }
    modal.hidden = false;
    document.body.classList.add('modal-open');
    document.getElementById('btn-edit-client')?.focus();
  }

  _closeDetail() {
    document.getElementById('client-detail-modal')?.setAttribute('hidden', '');
    this._syncModalScrollLock();
  }

  _syncModalScrollLock() {
    const hasOpenModal = ['client-modal', 'client-detail-modal'].some(id => !document.getElementById(id)?.hidden);
    document.body.classList.toggle('modal-open', hasOpenModal);
  }

  _statusLabel(status) {
    return ({ active: 'Ativo', onboarding: 'Em onboarding', inactive: 'Inativo' })[status || 'active'] || 'Ativo';
  }

  _getWhatsAppUrl(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    const number = digits.startsWith('55') ? digits : `55${digits}`;
    return /^55[1-9]\d(?:\d{8}|\d{9})$/.test(number) ? `https://wa.me/${number}` : null;
  }

  _renderRelatedTasks(client, content) {
    if (!client.sourceLeadId) return;
    const tasks = (this._storage.getTasks?.() || [])
      .filter(task => task.leadId === client.sourceLeadId)
      .sort((left, right) => new Date(left.dueDate || 0).getTime() - new Date(right.dueDate || 0).getTime())
      .slice(0, 5);
    if (!tasks.length) return;
    const section = document.createElement('section');
    section.className = 'client-detail-related';
    const heading = document.createElement('h3');
    heading.textContent = 'Atividades vinculadas';
    const list = document.createElement('ul');
    tasks.forEach(task => {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = task.title || 'Atividade sem título';
      const meta = document.createElement('span');
      const due = task.dueDate ? new Date(task.dueDate) : null;
      const date = due && !Number.isNaN(due.getTime()) ? due.toLocaleDateString('pt-BR') : 'Sem prazo';
      meta.textContent = `${task.status === 'completed' ? 'Concluída' : 'Pendente'} · ${date}`;
      item.append(title, meta);
      list.appendChild(item);
    });
    const link = document.createElement('a');
    link.className = 'client-detail-link';
    link.href = `tasks.html?leadId=${encodeURIComponent(client.sourceLeadId)}`;
    link.textContent = 'Ver atividades do lead';
    section.append(heading, list, link);
    content.appendChild(section);
  }

  _editDetail() {
    const client = this._storage.getClientById?.(this._detailClientId);
    if (!client) return;
    this._closeDetail();
    this._openModal(client);
  }

  async _deleteDetail() {
    const client = this._storage.getClientById?.(this._detailClientId);
    if (!client) return;
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({ title: `Excluir “${client.name || client.company}”?`, message: 'Esta ação remove o contato da carteira da equipe.', confirmLabel: 'Excluir contato', isDanger: true })
      : window.confirm('Esta ação remove o contato da carteira da equipe.');
    if (!confirmed) return;
    const button = document.getElementById('btn-delete-client');
    if (button) button.disabled = true;
    try {
      await this._storage.deleteClient(client.id);
      this._state.toastSuccess?.('Contato excluído', 'O registro foi removido da carteira.');
    } catch (error) {
      this._state.toastError?.('Não foi possível excluir o contato', error?.message || 'Tente novamente.');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async _createFolder() {
    const name = await window.ibexPrompt?.({
      title: 'Nova pasta', message: 'Organize a carteira por fase, segmento ou responsável.',
      inputLabel: 'Nome da pasta', placeholder: 'Ex.: Em onboarding', confirmLabel: 'Criar pasta',
    });
    if (!name) return;
    try {
      await this._storage.createClientFolder({ name });
      this._state.toastSuccess?.('Pasta criada', 'A organização da carteira foi atualizada.');
    } catch (error) {
      this._state.toastError?.('Não foi possível criar a pasta', error?.message || 'Tente novamente.');
    }
  }

  async _deleteFolder(folder) {
    const clients = (this._storage.getClients?.() || []).filter(client => client.folderId === folder.id);
    const message = clients.length
      ? `${clients.length} contato(s) serão mantidos e movidos para “Sem pasta”.`
      : 'A pasta vazia será removida.';
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({ title: `Excluir “${folder.name}”?`, message, confirmLabel: 'Excluir pasta', isDanger: true })
      : window.confirm(message);
    if (!confirmed) return;
    try {
      await this._storage.deleteClientFolder(folder.id);
      this._state.toastSuccess?.('Pasta excluída', 'Nenhum contato foi removido.');
    } catch (error) {
      this._state.toastError?.('Não foi possível excluir a pasta', error?.message || 'Tente novamente.');
    }
  }

  async _moveFolder(folderId, direction) {
    if (this._movingFolderId) return;
    const folders = [...(this._storage.getClientFolders?.() || [])];
    const currentIndex = folders.findIndex(folder => folder.id === folderId);
    const targetIndex = direction === 'previous' ? currentIndex - 1 : currentIndex + 1;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= folders.length) return;
    this._movingFolderId = folderId;
    document.querySelectorAll('[data-folder-move]').forEach(button => { button.disabled = true; });
    [folders[currentIndex], folders[targetIndex]] = [folders[targetIndex], folders[currentIndex]];
    try {
      await this._storage.reorderClientFolders(folders.map(folder => folder.id));
      this._state.toastSuccess?.('Pastas reordenadas', 'A ordem foi salva para a equipe.');
    } catch (error) {
      this._state.toastError?.('Não foi possível reordenar as pastas', error?.message || 'Tente novamente.');
      this._renderFolders(this._storage.getClients?.() || []);
    } finally {
      this._movingFolderId = null;
    }
  }

  async _moveClient(id, folderId, control = null) {
    if (control) control.disabled = true;
    try {
      await this._storage.moveClientToFolder(id, folderId);
      this._state.toastSuccess?.('Contato organizado', 'A pasta foi atualizada.');
    } catch (error) {
      this._state.toastError?.('Não foi possível mover o contato', error?.message || 'Tente novamente.');
      this._render();
    } finally {
      if (control) control.disabled = false;
    }
  }

  async _moveSelected() {
    const ids = [...this._selectedClientIds];
    const select = document.getElementById('clients-bulk-folder');
    const button = document.getElementById('btn-move-selected');
    if (!ids.length || !select || !button) return;
    button.disabled = true;
    try {
      await this._storage.moveClientsToFolder(ids, select.value || null);
      this._selectedClientIds.clear();
      this._render();
      this._state.toastSuccess?.('Contatos organizados', 'A pasta foi atualizada para os contatos selecionados.');
    } catch (error) {
      this._state.toastError?.('Não foi possível mover os contatos', error?.message || 'Tente novamente.');
      this._renderBulkActions();
    }
  }

  async _saveClient(form, button) {
    const name = String(form.elements.name?.value || '').trim();
    const company = String(form.elements.company?.value || '').trim();
    if (!name && !company) {
      this._state.toastError?.('Dados obrigatórios', 'Informe o nome do contato ou da empresa.');
      return;
    }
    if (button) button.disabled = true;
    try {
      const payload = {
        name, company,
        email: String(form.elements.email?.value || '').trim(),
        phone: String(form.elements.phone?.value || '').trim(),
        cnpj: String(form.elements.cnpj?.value || '').trim(),
        value: Number(form.elements.value?.value || 0),
        status: String(form.elements.status?.value || 'active'),
        notes: String(form.elements.notes?.value || '').trim(),
      };
      const editing = Boolean(this._editingClientId);
      if (editing) await this._storage.updateClient(this._editingClientId, payload);
      else await this._storage.createClient(payload);
      this._closeModal();
      this._state.toastSuccess?.(editing ? 'Contato atualizado' : 'Contato salvo', 'A carteira foi atualizada.');
    } catch (error) {
      this._state.toastError?.('Não foi possível salvar', error?.message || 'Tente novamente.');
    } finally {
      if (button) button.disabled = false;
    }
  }
}

window.ClientsController = ClientsController;
document.addEventListener('ibex:ready', event => {
  if (!window.clientsController) window.clientsController = new ClientsController(event.detail.app);
});
