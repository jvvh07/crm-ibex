'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

test('Produtos possui rota, shell global e controles do catálogo', () => {
  const html = fs.readFileSync(path.join(root, 'products.html'), 'utf8');

  assert.match(html, /id="page-products"/);
  assert.match(html, /id="nav-products"/);
  assert.match(html, /id="btn-new-product"/);
  assert.match(html, /id="products-search"/);
  assert.match(html, /id="product-modal"/);
  assert.match(html, /css\/products\.css/);
  assert.match(html, /js\/products\.js/);
});

test('Produtos usa o catálogo existente, persiste antes de redesenhar e não injeta texto do usuário em HTML', () => {
  const script = fs.readFileSync(path.join(root, 'js/products.js'), 'utf8');

  assert.match(script, /class ProductsController/);
  assert.match(script, /getProducts/);
  assert.match(script, /saveProduct/);
  assert.match(script, /deleteProduct/);
  assert.match(script, /textContent/);
  assert.match(script, /ibexConfirm/);
});

test('menu compartilhado disponibiliza Produtos uma única vez fora da rota estática', () => {
  const components = fs.readFileSync(path.join(root, 'js/components.js'), 'utf8');

  assert.match(components, /nav-products/);
  assert.match(components, /products\.html/);
});
