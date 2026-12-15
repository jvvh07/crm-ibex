'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function storageHarness({ supabaseEnabled } = {}) {
  const values = new Map();
  const context = vm.createContext({
    console, Date, Math, JSON, Blob,
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => 'lead-generated-id' },
    localStorage: {
      getItem: key => values.get(key) || null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
      key: index => [...values.keys()][index] || null,
      get length() { return values.size; },
    },
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    document: { dispatchEvent() {} },
    window: { location: { pathname: '/pipeline.html', href: '' }, IbexSupabase: { enabled: !!supabaseEnabled } },
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/storage.js'), 'utf8'), context);
  return new context.window.IbexStorage();
}

test('configuração local de Pipeline usa uma chave distinta por equipe Supabase', () => {
  const storage = storageHarness({ supabaseEnabled: true });
  storage._cache.currentUser = { teamId: 'team-a' };
  const teamAKey = storage.getPipelineStorageKey();
  storage._cache.currentUser = { teamId: 'team-b' };
  const teamBKey = storage.getPipelineStorageKey();

  assert.match(teamAKey, /^ibex_pipelines_v1:/);
  assert.notEqual(teamAKey, teamBKey);
});

test('Pipeline Builder e leitura de estágios usam a chave escopada do storage', () => {
  const builder = fs.readFileSync(path.join(root, 'js/pipeline-builder.js'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage.js'), 'utf8');

  assert.match(builder, /getPipelineStorageKey/);
  assert.match(storage, /const storageKey\s*=\s*this\.getPipelineStorageKey\(\)/);
  assert.match(storage, /localStorage\.getItem\(storageKey\)/);
});
