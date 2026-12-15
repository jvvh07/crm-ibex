'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Supabase lead payload falls back to the authenticated user when a legacy owner id is not a UUID', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'storage.js'), 'utf8');

  assert.match(source, /function isUuid\(value\)/);
  assert.match(source, /owner_id:isUuid\(l\.owner\) \? l\.owner : context\.user\.id/);
});
