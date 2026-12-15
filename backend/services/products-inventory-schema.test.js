'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const migration = path.join(__dirname, '..', '..', 'supabase', '025_products_inventory.sql');

test('migration 025 amplia o catálogo sem recriar products e cria o livro-razão por equipe', () => {
  const sql = fs.readFileSync(migration, 'utf8');

  assert.doesNotMatch(sql, /drop\s+table\s+(if\s+exists\s+)?public\.products/i);
  assert.match(sql, /alter\s+table\s+public\.products\s+add\s+column\s+if\s+not\s+exists\s+kind/i);
  assert.match(sql, /create\s+table\s+if\s+not\s+exists\s+public\.product_categories/i);
  assert.match(sql, /create\s+table\s+if\s+not\s+exists\s+public\.inventory_movements/i);
  assert.match(sql, /team_id\s+uuid\s+not\s+null/i);
  assert.match(sql, /idempotency_key/i);
});

test('migration 025 protege estoque por RPC, RLS e estorno imutável', () => {
  const sql = fs.readFileSync(migration, 'utf8');

  assert.match(sql, /create\s+or\s+replace\s+function\s+public\.record_inventory_movement/i);
  assert.match(sql, /create\s+or\s+replace\s+function\s+public\.reverse_inventory_movement/i);
  assert.match(sql, /for\s+update/i);
  assert.match(sql, /enable\s+row\s+level\s+security/i);
  assert.match(sql, /has_team_permission\(team_id,\s*'crm\.write'\)/i);
  assert.match(sql, /immutable/i);
  assert.match(sql, /reversal_of_id/i);
});

test('registro de estoque verifica novamente a idempotência após bloquear o produto', () => {
  const sql = fs.readFileSync(migration, 'utf8');
  const functionSql = sql.slice(sql.indexOf('create or replace function public.record_inventory_movement'));
  const lockIndex = functionSql.indexOf('for update;');
  const idempotencyChecks = [...functionSql.matchAll(/where team_id = p_team_id and idempotency_key = p_idempotency_key;/g)]
    .map(match => match.index);

  assert.ok(lockIndex >= 0, 'a função precisa bloquear o produto antes de calcular o saldo');
  assert.equal(idempotencyChecks.length, 2, 'a função precisa consultar a chave antes e depois do bloqueio');
  assert.ok(idempotencyChecks[1] > lockIndex, 'a segunda consulta de idempotência precisa ocorrer após o bloqueio');
});
