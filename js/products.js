'use strict';

class ProductsController {
  constructor(app) {
    this._app = app;
    this._storage = app.storage;
    this._state = app.state;
    this._query = '';
    this._status = 'active';
    this._view = 'all';
    this._categoryId = '';
    this._inventoryQuery = '';
    this._stockStatus = 'all';
    this._movementType = '';
    this._editingId = null;
    this._bindEvents();
    this._render();
  }

  _bindEvents() {
    document.getElementById('products-search')?.addEventListener('input', event => {
      this._query = String(event.target.value || '').trim().toLocaleLowerCase('pt-BR');
      this._renderList();
    });
    document.getElementById('products-status-filter')?.addEventListener('change', event => {
      this._status = event.target.value || 'active';
      this._renderList();
    });
    document.getElementById('products-category-filter')?.addEventListener('change', event => {
      this._categoryId = event.target.value || '';
      this._renderList();
    });
    document.getElementById('products-inventory-search')?.addEventListener('input', event => {
      this._inventoryQuery = String(event.target.value || '').trim().toLocaleLowerCase('pt-BR');
      this._renderList();
    });
    document.getElementById('products-stock-status-filter')?.addEventListener('change', event => {
      this._stockStatus = event.target.value || 'all';
      this._renderList();
    });
    document.getElementById('products-movement-type-filter')?.addEventListener('change', event => {
      this._movementType = event.target.value || '';
      this._renderList();
    });
    document.querySelectorAll('[data-products-tab]').forEach(button => {
      button.addEventListener('click', () => this._setView(button.dataset.productsTab));
    });
    ['btn-new-product', 'btn-new-product-empty'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => {
        if (this._view === 'categories') return this._editCategory();
        if (this._view === 'stock' || this._view === 'movements') return this._openInventoryModal();
        return this._openModal();
      });
    });
    document.getElementById('btn-export-products')?.addEventListener('click', () => this._exportCurrentView());
    ['btn-close-product-modal', 'btn-cancel-product'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this._closeModal());
    });
    document.getElementById('product-modal')?.addEventListener('click', event => {
      if (event.target.id === 'product-modal') this._closeModal();
    });
    document.getElementById('product-form')?.addEventListener('submit', event => {
      event.preventDefault();
      this._save(event.currentTarget, event.submitter);
    });
    document.getElementById('product-kind')?.addEventListener('change', event => this._syncProductKind(event.target.value));
    ['btn-close-inventory-modal', 'btn-cancel-inventory-modal'].forEach(id => {
      document.getElementById(id)?.addEventListener('click', () => this._closeInventoryModal());
    });
    document.getElementById('inventory-movement-modal')?.addEventListener('click', event => {
      if (event.target.id === 'inventory-movement-modal') this._closeInventoryModal();
    });
    document.getElementById('inventory-movement-form')?.addEventListener('submit', event => {
      event.preventDefault();
      this._saveInventoryMovement(event.currentTarget, event.submitter);
    });
    document.getElementById('products-list')?.addEventListener('click', event => {
      const moveButton = event.target.closest('[data-stock-move]');
      if (moveButton) return this._openInventoryModal(moveButton.dataset.stockMove);
      const reverseButton = event.target.closest('[data-stock-reverse]');
      if (reverseButton) return this._reverseInventoryMovement(reverseButton.dataset.stockReverse);
    });
    document.addEventListener('ibex:products:updated', () => this._render());
    document.addEventListener('ibex:product-categories:updated', () => this._render());
    document.addEventListener('ibex:inventory:updated', () => this._render());
  }

  _allProducts() { return this._storage.getProducts?.({ includeInactive: true }) || []; }

  _products() {
    return this._allProducts().filter(product => {
      const active = product.isActive !== false;
      const matchesStatus = this._status === 'all' || (this._status === 'active' ? active : !active);
      const matchesView = this._view === 'all' || product.kind === this._view;
      const matchesCategory = !this._categoryId || product.categoryId === this._categoryId;
      const text = [product.name, product.sku, product.barcode, product.description, product.brand].join(' ').toLocaleLowerCase('pt-BR');
      return matchesStatus && matchesView && matchesCategory && (!this._query || text.includes(this._query));
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
  }

  _formatMoney(value) { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0)); }

  _render() {
    const products = this._allProducts();
    const active = products.filter(product => product.isActive !== false);
    document.getElementById('products-active-count').textContent = String(active.length);
    const stock = this._storage.getProductStock?.() || [];
    document.getElementById('products-low-stock-count').textContent = String(stock.filter(item => item.stockStatus === 'low_stock').length);
    document.getElementById('products-out-of-stock-count').textContent = String(stock.filter(item => item.stockStatus === 'out_of_stock').length);
    this._renderCategoryFilter();
    this._renderList();
  }

  _setView(view) {
    this._view = ['all', 'product', 'service', 'stock', 'movements', 'categories'].includes(view) ? view : 'all';
    document.querySelectorAll('[data-products-tab]').forEach(button => {
      const active = button.dataset.productsTab === this._view;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const action = document.getElementById('btn-new-product');
    if (action) action.textContent = this._view === 'categories' ? '+ Nova categoria' : (this._view === 'stock' || this._view === 'movements' ? '+ Nova movimentação' : '+ Novo item');
    const toolbar = document.querySelector('.products-toolbar');
    if (toolbar) toolbar.hidden = ['categories', 'stock', 'movements'].includes(this._view);
    const inventoryToolbar = document.getElementById('products-inventory-toolbar');
    if (inventoryToolbar) inventoryToolbar.hidden = !['stock', 'movements'].includes(this._view);
    document.querySelectorAll('[data-inventory-control]').forEach(control => { control.hidden = control.dataset.inventoryControl !== this._view; });
    this._renderList();
  }

  _renderCategoryFilter() {
    const select = document.getElementById('products-category-filter');
    if (!select) return;
    const categories = this._storage.getProductCategories?.() || [];
    const selected = this._categoryId;
    select.replaceChildren();
    const all = document.createElement('option'); all.value = ''; all.textContent = 'Todas as categorias'; select.appendChild(all);
    categories.forEach(category => { const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; select.appendChild(option); });
    select.value = categories.some(category => category.id === selected) ? selected : '';
    this._categoryId = select.value;
  }

  _renderList() {
    const root = document.getElementById('products-list');
    const empty = document.getElementById('products-empty');
    if (!root || !empty) return;
    if (this._view === 'categories') return this._renderCategories(root, empty);
    if (this._view === 'stock') return this._renderStock(root, empty);
    if (this._view === 'movements') return this._renderMovements(root, empty);
    root.classList.remove('products-category-list', 'products-stock-list', 'products-movement-list');
    const products = this._products();
    const count = document.getElementById('products-count');
    if (count) count.textContent = `${products.length} ${products.length === 1 ? 'item' : 'itens'}`;
    root.replaceChildren();
    empty.hidden = products.length > 0;
    products.forEach(product => root.appendChild(this._createCard(product)));
  }

  _renderCategories(root, empty) {
    const categories = this._storage.getProductCategories?.() || [];
    const count = document.getElementById('products-count');
    if (count) count.textContent = `${categories.length} ${categories.length === 1 ? 'categoria' : 'categorias'}`;
    root.classList.remove('products-stock-list', 'products-movement-list');
    root.classList.toggle('products-category-list', true);
    root.replaceChildren();
    empty.hidden = categories.length > 0;
    categories.forEach(category => root.appendChild(this._createCategoryCard(category)));
  }

  _stockStatusLabel(status) {
    return ({ available:'Disponível', low_stock:'Estoque baixo', out_of_stock:'Sem estoque', inactive:'Inativo', not_tracked:'Não controlado' })[status] || 'Não controlado';
  }

  _renderStock(root, empty) {
    const allStock = this._storage.getProductStock?.() || [];
    const stock = allStock.filter(item => {
      const matchesStatus = this._stockStatus === 'all' || item.stockStatus === this._stockStatus;
      const text = [item.name, item.sku].join(' ').toLocaleLowerCase('pt-BR');
      return item.tracksInventory && item.kind === 'product' && matchesStatus && (!this._inventoryQuery || text.includes(this._inventoryQuery));
    }).sort((a, b) => {
      const priority = { out_of_stock:0, low_stock:1, available:2, inactive:3 };
      return (priority[a.stockStatus] ?? 4) - (priority[b.stockStatus] ?? 4) || String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
    });
    const count = document.getElementById('products-inventory-count');
    if (count) count.textContent = `${stock.length} ${stock.length === 1 ? 'item controlado' : 'itens controlados'}`;
    root.classList.remove('products-category-list', 'products-movement-list');
    root.classList.add('products-stock-list');
    root.replaceChildren();
    empty.hidden = stock.length > 0;
    stock.forEach(item => root.appendChild(this._createStockCard(item)));
  }

  _createStockCard(stock) {
    const product = this._allProducts().find(item => item.id === stock.productId);
    const unit = product?.unitOfMeasure || 'UN';
    const card = document.createElement('article'); card.className = 'product-card product-stock-card';
    const header = document.createElement('div'); header.className = 'product-card-header';
    const icon = document.createElement('span'); icon.className = 'product-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = '▦';
    const title = document.createElement('div'); title.className = 'product-card-title';
    const name = document.createElement('strong'); name.textContent = stock.name || 'Produto sem nome';
    const sku = document.createElement('span'); sku.textContent = stock.sku ? `SKU: ${stock.sku}` : 'Sem código';
    title.append(name, sku);
    const status = document.createElement('span'); status.className = `product-status stock-status-${stock.stockStatus}`; status.textContent = this._stockStatusLabel(stock.stockStatus);
    header.append(icon, title, status);
    const quantity = document.createElement('strong'); quantity.className = 'product-stock-quantity'; quantity.textContent = `${Number(stock.stockQuantity || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${unit}`;
    const meta = document.createElement('p'); meta.className = 'product-description'; meta.textContent = `Mínimo: ${Number(stock.stockMinimum || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${unit}`;
    const footer = document.createElement('footer'); footer.className = 'product-card-footer';
    const text = document.createElement('small'); text.textContent = product?.storageLocation || 'Sem local de armazenamento';
    const action = document.createElement('button'); action.type = 'button'; action.className = 'btn btn-secondary'; action.textContent = 'Movimentar'; action.dataset.stockMove = stock.productId;
    footer.append(text, action); card.append(header, quantity, meta, footer); return card;
  }

  _renderMovements(root, empty) {
    const movements = (this._storage.getInventoryMovements?.() || []).filter(movement => {
      const product = this._allProducts().find(item => item.id === movement.productId);
      const text = [product?.name, product?.sku].join(' ').toLocaleLowerCase('pt-BR');
      return (!this._movementType || movement.movementType === this._movementType) && (!this._inventoryQuery || text.includes(this._inventoryQuery));
    });
    const count = document.getElementById('products-inventory-count');
    if (count) count.textContent = `${movements.length} ${movements.length === 1 ? 'movimentação' : 'movimentações'}`;
    root.classList.remove('products-category-list', 'products-stock-list');
    root.classList.add('products-movement-list');
    root.replaceChildren();
    empty.hidden = movements.length > 0;
    movements.forEach(movement => root.appendChild(this._createMovementRow(movement)));
  }

  _createMovementRow(movement) {
    const product = this._allProducts().find(item => item.id === movement.productId);
    const row = document.createElement('article'); row.className = 'product-movement-row';
    const title = document.createElement('div'); title.className = 'product-movement-title';
    const name = document.createElement('strong'); name.textContent = product?.name || 'Produto removido';
    const detail = document.createElement('span'); detail.textContent = `${this._movementLabel(movement.movementType)} · ${new Date(movement.occurredAt || movement.createdAt).toLocaleString('pt-BR')}`;
    title.append(name, detail);
    const delta = document.createElement('strong'); delta.className = `product-movement-delta${movement.quantityDelta < 0 ? ' is-out' : ''}`; delta.textContent = `${movement.quantityDelta > 0 ? '+' : ''}${Number(movement.quantityDelta || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}`;
    const balance = document.createElement('span'); balance.className = 'product-movement-balance'; balance.textContent = `Saldo: ${Number(movement.balanceAfter || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}`;
    const actions = document.createElement('div'); actions.className = 'product-movement-actions'; actions.append(delta, balance);
    const alreadyReversed = movement.movementType === 'reversal' || (this._storage.getInventoryMovements?.() || []).some(item => item.reversalOfId === movement.id);
    if (!alreadyReversed) { const reverse = document.createElement('button'); reverse.type = 'button'; reverse.className = 'btn btn-ghost'; reverse.textContent = 'Estornar'; reverse.dataset.stockReverse = movement.id; actions.appendChild(reverse); }
    row.append(title, actions); return row;
  }

  _movementLabel(type) {
    return ({ purchase:'Compra', receipt:'Entrada recebida', customer_return:'Devolução de cliente', positive_adjustment:'Ajuste positivo', other_in:'Outra entrada', sale:'Venda', internal_use:'Uso interno', loss:'Perda / avaria', supplier_return:'Devolução ao fornecedor', negative_adjustment:'Ajuste negativo', other_out:'Outra saída', reversal:'Estorno' })[type] || 'Movimentação';
  }

  _csvCell(value) {
    const text = String(value ?? '');
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  _exportCurrentView() {
    const rows = [];
    let filename = 'catalogo-ibex.csv';
    if (this._view === 'stock') {
      filename = 'estoque-ibex.csv';
      rows.push(['Produto', 'SKU', 'Saldo', 'Mínimo', 'Situação']);
      (this._storage.getProductStock?.() || []).filter(item => item.tracksInventory && item.kind === 'product' && (this._stockStatus === 'all' || item.stockStatus === this._stockStatus)).forEach(item => {
        if (this._inventoryQuery && ![item.name, item.sku].join(' ').toLocaleLowerCase('pt-BR').includes(this._inventoryQuery)) return;
        rows.push([item.name, item.sku, item.stockQuantity, item.stockMinimum, this._stockStatusLabel(item.stockStatus)]);
      });
    } else if (this._view === 'movements') {
      filename = 'movimentacoes-estoque-ibex.csv';
      rows.push(['Produto', 'Operação', 'Quantidade', 'Variação', 'Saldo após', 'Motivo', 'Data']);
      (this._storage.getInventoryMovements?.() || []).filter(item => !this._movementType || item.movementType === this._movementType).forEach(item => {
        const product = this._allProducts().find(candidate => candidate.id === item.productId);
        if (this._inventoryQuery && ![product?.name, product?.sku].join(' ').toLocaleLowerCase('pt-BR').includes(this._inventoryQuery)) return;
        rows.push([product?.name || 'Produto removido', this._movementLabel(item.movementType), item.quantity, item.quantityDelta, item.balanceAfter, item.reason, item.occurredAt || item.createdAt]);
      });
    } else if (this._view === 'categories') {
      filename = 'categorias-catalogo-ibex.csv';
      rows.push(['Categoria', 'Descrição', 'Itens']);
      (this._storage.getProductCategories?.() || []).forEach(category => rows.push([category.name, category.description, this._allProducts().filter(product => product.categoryId === category.id).length]));
    } else {
      rows.push(['Nome', 'Tipo', 'SKU', 'Preço de venda', 'Preço promocional', 'Custo', 'Status']);
      this._products().forEach(product => rows.push([product.name, product.kind === 'service' ? 'Serviço' : 'Produto', product.sku, product.unitPrice, product.promotionalPrice, product.costPrice, product.isActive !== false ? 'Ativo' : 'Inativo']));
    }
    if (rows.length <= 1) {
      this._state.toastError?.('Nada para exportar', 'Ajuste os filtros para incluir ao menos um registro.');
      return;
    }
    const csv = `\uFEFF${rows.map(row => row.map(value => this._csvCell(value)).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    this._state.toastSuccess?.('Exportação pronta', 'O arquivo CSV foi baixado neste dispositivo.');
  }

  _createCategoryCard(category) {
    const card = document.createElement('article'); card.className = 'product-card product-category-card';
    const header = document.createElement('div'); header.className = 'product-card-header';
    const dot = document.createElement('span'); dot.className = 'product-category-dot'; dot.style.background = category.color || 'var(--color-text-link)';
    const title = document.createElement('div'); title.className = 'product-card-title';
    const name = document.createElement('strong'); name.textContent = category.name;
    const total = this._allProducts().filter(product => product.categoryId === category.id).length;
    const meta = document.createElement('span'); meta.textContent = `${total} ${total === 1 ? 'item' : 'itens'}`;
    title.append(name, meta); header.append(dot, title);
    const description = document.createElement('p'); description.className = 'product-description'; description.textContent = category.description || 'Sem descrição.';
    const actions = document.createElement('div'); actions.className = 'product-card-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn-secondary'; edit.textContent = 'Editar'; edit.addEventListener('click', () => this._editCategory(category));
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-ghost'; remove.textContent = '×'; remove.setAttribute('aria-label', `Excluir ${category.name}`); remove.addEventListener('click', () => this._deleteCategory(category));
    actions.append(edit, remove); card.append(header, description, actions); return card;
  }

  _createCard(product) {
    const card = document.createElement('article');
    card.className = 'product-card';
    const header = document.createElement('div'); header.className = 'product-card-header';
    const icon = document.createElement('span'); icon.className = 'product-icon'; icon.setAttribute('aria-hidden', 'true'); icon.textContent = '◇';
    const title = document.createElement('div'); title.className = 'product-card-title';
    const name = document.createElement('strong'); name.textContent = product.name || 'Produto sem nome';
    const sku = document.createElement('span'); sku.textContent = product.sku ? `SKU: ${product.sku}` : (product.kind === 'service' ? 'Serviço' : 'Sem código');
    title.append(name, sku);
    const status = document.createElement('span'); status.className = `product-status${product.isActive !== false ? ' is-active' : ''}`; status.textContent = product.isActive !== false ? 'Ativo' : 'Inativo';
    header.append(icon, title, status);
    const price = document.createElement('strong'); price.className = 'product-price'; price.textContent = this._formatMoney(product.promotionalPrice ?? product.unitPrice);
    const description = document.createElement('p'); description.className = 'product-description'; description.textContent = product.description || 'Sem descrição comercial.';
    const footer = document.createElement('footer'); footer.className = 'product-card-footer';
    const category = (this._storage.getProductCategories?.() || []).find(item => item.id === product.categoryId);
    const availability = document.createElement('small'); availability.textContent = category?.name || (product.isActive !== false ? 'Disponível em propostas' : 'Oculto nas propostas');
    const actions = document.createElement('div'); actions.className = 'product-card-actions';
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'btn btn-ghost'; toggle.textContent = product.isActive !== false ? 'Desativar' : 'Ativar';
    toggle.addEventListener('click', () => this._setAvailability(product, product.isActive === false));
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'btn btn-secondary'; edit.textContent = 'Editar'; edit.addEventListener('click', () => this._openModal(product));
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-ghost'; remove.setAttribute('aria-label', `Excluir ${product.name}`); remove.textContent = '×'; remove.addEventListener('click', () => this._delete(product));
    actions.append(toggle, edit, remove); footer.append(availability, actions); card.append(header, price, description, footer);
    return card;
  }

  _openModal(product = null) {
    const modal = document.getElementById('product-modal');
    const form = document.getElementById('product-form');
    if (!modal || !form) return;
    this._editingId = product?.id || null;
    form.reset();
    this._populateCategorySelect(product?.categoryId || '');
    form.elements.kind.value = product?.kind === 'service' ? 'service' : 'product';
    form.elements.name.value = product?.name || '';
    form.elements.sku.value = product?.sku || '';
    form.elements.barcode.value = product?.barcode || '';
    form.elements.unitOfMeasure.value = product?.unitOfMeasure || 'UN';
    form.elements.unitPrice.value = String(product?.unitPrice ?? 0);
    form.elements.costPrice.value = String(product?.costPrice ?? 0);
    form.elements.promotionalPrice.value = product?.promotionalPrice ?? '';
    form.elements.brand.value = product?.brand || '';
    form.elements.isActive.checked = product?.isActive !== false;
    form.elements.tracksInventory.checked = !!product?.tracksInventory;
    form.elements.allowNegativeStock.checked = !!product?.allowNegativeStock;
    form.elements.stockMinimum.value = String(product?.stockMinimum ?? 0);
    form.elements.stockMaximum.value = product?.stockMaximum ?? '';
    form.elements.storageLocation.value = product?.storageLocation || '';
    form.elements.estimatedDurationMinutes.value = product?.estimatedDurationMinutes ?? '';
    form.elements.description.value = product?.description || '';
    this._syncProductKind(form.elements.kind.value);
    document.getElementById('product-modal-title').textContent = product ? 'Editar item' : 'Novo item';
    document.getElementById('btn-save-product').textContent = product ? 'Salvar alterações' : 'Salvar item';
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => form.elements.name.focus());
  }

  _closeModal() {
    const modal = document.getElementById('product-modal');
    const form = document.getElementById('product-form');
    if (modal) modal.hidden = true;
    form?.reset();
    this._editingId = null;
    if (!document.querySelector('.modal-overlay:not([hidden])')) document.body.classList.remove('modal-open');
  }

  _openInventoryModal(productId = '') {
    const modal = document.getElementById('inventory-movement-modal');
    const form = document.getElementById('inventory-movement-form');
    const select = document.getElementById('inventory-product');
    if (!modal || !form || !select) return;
    const stock = (this._storage.getProductStock?.() || []).filter(item => item.kind === 'product' && item.tracksInventory && item.isActive !== false);
    if (!stock.length) {
      this._state.toastError?.('Nenhum produto disponível', 'Ative o controle de estoque em pelo menos um produto antes de registrar movimentações.');
      return;
    }
    form.reset();
    select.replaceChildren();
    stock.forEach(item => {
      const product = this._allProducts().find(candidate => candidate.id === item.productId);
      const option = document.createElement('option'); option.value = item.productId; option.textContent = `${item.name} — saldo ${Number(item.stockQuantity || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${product?.unitOfMeasure || 'UN'}`; select.appendChild(option);
    });
    select.value = stock.some(item => item.productId === productId) ? productId : stock[0].productId;
    form.elements.movementType.value = 'purchase';
    form.elements.occurredAt.value = this._toLocalDateTime(new Date());
    modal.hidden = false;
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => form.elements.quantity.focus());
  }

  _closeInventoryModal() {
    const modal = document.getElementById('inventory-movement-modal');
    const form = document.getElementById('inventory-movement-form');
    if (modal) modal.hidden = true;
    form?.reset();
    if (!document.querySelector('.modal-overlay:not([hidden])')) document.body.classList.remove('modal-open');
  }

  _toLocalDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
  }

  async _saveInventoryMovement(form, button) {
    if (button?.disabled || !form.reportValidity()) return;
    if (button) button.disabled = true;
    try {
      await this._storage.recordInventoryMovement({
        productId: form.elements.productId.value,
        movementType: form.elements.movementType.value,
        quantity: form.elements.quantity.value,
        unitCost: form.elements.unitCost.value,
        reason: form.elements.reason.value,
        occurredAt: new Date(form.elements.occurredAt.value).toISOString(),
      });
      this._closeInventoryModal();
      this._state.toastSuccess?.('Movimentação registrada', 'O saldo do produto foi atualizado pelo histórico.');
    } catch (error) {
      this._state.toastError?.('Não foi possível registrar a movimentação', error?.message || 'Tente novamente.');
    } finally { if (button) button.disabled = false; }
  }

  async _reverseInventoryMovement(id) {
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({ title: 'Estornar movimentação?', message: 'A movimentação original será preservada e uma operação contrária será registrada.', confirmLabel: 'Continuar', isDanger: true })
      : window.confirm('A movimentação original será preservada e uma operação contrária será registrada. Continuar?');
    if (!confirmed) return;
    const reason = await window.ibexPrompt?.({
      title: 'Estornar movimentação',
      message: 'O estorno preserva o histórico e cria uma nova movimentação contrária.',
      inputLabel: 'Motivo do estorno',
      placeholder: 'Ex.: lançamento duplicado',
      confirmLabel: 'Estornar movimentação',
    });
    if (!reason) return;
    try {
      await this._storage.reverseInventoryMovement(id, reason);
      this._state.toastSuccess?.('Movimentação estornada', 'O saldo foi recalculado pelo histórico.');
    } catch (error) {
      this._state.toastError?.('Não foi possível estornar', error?.message || 'Tente novamente.');
    }
  }

  async _save(form, button) {
    if (button?.disabled) return;
    if (!form.reportValidity()) return;
    if (button) button.disabled = true;
    try {
      const editing = Boolean(this._editingId);
      await this._storage.saveProduct({
        id: this._editingId,
        kind: form.elements.kind.value,
        categoryId: form.elements.categoryId.value || null,
        name: form.elements.name.value,
        sku: form.elements.sku.value,
        barcode: form.elements.barcode.value,
        unitOfMeasure: form.elements.unitOfMeasure.value,
        unitPrice: form.elements.unitPrice.value,
        costPrice: form.elements.costPrice.value,
        promotionalPrice: form.elements.promotionalPrice.value,
        brand: form.elements.brand.value,
        isActive: form.elements.isActive.checked,
        tracksInventory: form.elements.tracksInventory.checked,
        allowNegativeStock: form.elements.allowNegativeStock.checked,
        stockMinimum: form.elements.stockMinimum.value,
        stockMaximum: form.elements.stockMaximum.value,
        storageLocation: form.elements.storageLocation.value,
        estimatedDurationMinutes: form.elements.estimatedDurationMinutes.value,
        description: form.elements.description.value,
      });
      this._closeModal();
      this._state.toastSuccess?.(editing ? 'Produto atualizado' : 'Produto cadastrado', 'O catálogo comercial foi atualizado.');
    } catch (error) {
      this._state.toastError?.('Não foi possível salvar o produto', error?.message || 'Tente novamente.');
    } finally { if (button) button.disabled = false; }
  }

  async _setAvailability(product, isActive) {
    if (this._savingId) return;
    this._savingId = product.id;
    try {
      await this._storage.saveProduct({ ...product, isActive });
      this._state.toastSuccess?.(isActive ? 'Produto ativado' : 'Produto desativado', isActive ? 'Ele voltou a aparecer nas propostas.' : 'Ele não aparecerá nas novas propostas.');
    } catch (error) {
      this._state.toastError?.('Não foi possível atualizar o produto', error?.message || 'Tente novamente.');
    } finally { this._savingId = null; }
  }

  async _delete(product) {
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({ title: `Excluir “${product.name}”?`, message: 'Esta ação remove o item do catálogo da equipe.', confirmLabel: 'Excluir produto', isDanger: true })
      : window.confirm('Esta ação remove o item do catálogo da equipe.');
    if (!confirmed) return;
    try {
      await this._storage.deleteProduct(product.id);
      this._state.toastSuccess?.('Produto excluído', 'O item foi removido do catálogo.');
    } catch (error) {
      this._state.toastError?.('Não foi possível excluir o produto', error?.message || 'Tente novamente.');
    }
  }

  _populateCategorySelect(selectedId = '') {
    const select = document.getElementById('product-category');
    if (!select) return;
    select.replaceChildren();
    const none = document.createElement('option'); none.value = ''; none.textContent = 'Sem categoria'; select.appendChild(none);
    (this._storage.getProductCategories?.() || []).forEach(category => {
      const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; select.appendChild(option);
    });
    select.value = selectedId;
  }

  _syncProductKind(kind) {
    const isService = kind === 'service';
    document.querySelectorAll('.products-stock-field, .products-stock-only').forEach(field => { field.hidden = isService; });
    document.querySelectorAll('.products-service-only').forEach(field => { field.hidden = !isService; });
    if (isService) {
      const form = document.getElementById('product-form');
      form.elements.tracksInventory.checked = false;
      form.elements.allowNegativeStock.checked = false;
    }
  }

  async _editCategory(category = null) {
    const name = await window.ibexPrompt?.({
      title: category ? 'Editar categoria' : 'Nova categoria',
      message: 'Use categorias para organizar produtos e serviços.',
      inputLabel: 'Nome da categoria', value: category?.name || '', placeholder: 'Ex.: Consultoria',
      confirmLabel: category ? 'Salvar categoria' : 'Criar categoria',
    });
    if (!name) return;
    try {
      await this._storage.saveProductCategory({ id:category?.id, name, description:category?.description || '', color:category?.color || '#6366f1', position:category?.position });
      this._state.toastSuccess?.(category ? 'Categoria atualizada' : 'Categoria criada', 'A organização do catálogo foi atualizada.');
    } catch (error) { this._state.toastError?.('Não foi possível salvar a categoria', error?.message || 'Tente novamente.'); }
  }

  async _deleteCategory(category) {
    const confirmed = window.ibexConfirm
      ? await window.ibexConfirm({ title: `Excluir “${category.name}”?`, message: 'Os itens existentes permanecerão no catálogo, sem categoria.', confirmLabel: 'Excluir categoria', isDanger: true })
      : window.confirm('Os itens existentes permanecerão no catálogo, sem categoria.');
    if (!confirmed) return;
    try {
      await this._storage.deleteProductCategory(category.id);
      this._state.toastSuccess?.('Categoria excluída', 'Os itens foram mantidos no catálogo.');
    } catch (error) { this._state.toastError?.('Não foi possível excluir a categoria', error?.message || 'Tente novamente.'); }
  }
}

window.ProductsController = ProductsController;
document.addEventListener('ibex:ready', event => {
  if (!window.productsController) window.productsController = new ProductsController(event.detail.app);
});
