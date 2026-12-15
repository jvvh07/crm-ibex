'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../backend/node_modules/playwright');

test('roles controls persist, unlock after save, reject failures and serialize bulk changes', async t => {
  const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => route.abort());
  const root = path.join(__dirname, '..');
  await page.setContent(fs.readFileSync(path.join(root, 'roles.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''));
  await page.evaluate(() => {
    window.calls = []; window.toasts = []; window.fail = false; window.failBulkAt = 0;
    window.grants = new Set(['crm.read']);
    window.Ibex = { storage: { getCurrentUser: () => ({ id: 'u', teamId: 'A' }) }, register: fn => fn(window.Ibex),
      state: { toastError: title => window.toasts.push(title), toastSuccess: title => window.toasts.push(title) } };
    window.IbexSupabase = { enabled: true,
      resolveWorkspaceContext: async () => ({ user: { id: 'u' }, membership: { team_id: 'A', role: 'admin' } }),
      getTeamRolePermissions: async () => Array.from(window.grants, permission => ({ role: 'member', permission })),
      setTeamRolePermission: async payload => {
        window.calls.push(payload);
        await new Promise(resolve => setTimeout(resolve, 10));
        if (window.fail || window.calls.length === window.failBulkAt) throw Error('Falha simulada');
        if (payload.enabled) window.grants.add(payload.permission); else window.grants.delete(payload.permission);
      },
    };
  });
  await page.addScriptTag({ content: fs.readFileSync(path.join(root, 'js/roles.js'), 'utf8') });
  const write = page.locator('input[data-role-id="member"][data-permission="crm.write"]');
  await write.click();
  await page.waitForFunction(() => window.toasts.includes('Permissão atualizada'));
  assert.equal(await write.isEnabled(), true);
  assert.equal(await write.isChecked(), true);
  await page.evaluate(() => { window.fail = true; });
  await write.click();
  await page.waitForFunction(() => window.toasts.includes('Alteração recusada'));
  assert.equal(await write.isChecked(), true);
  assert.equal(await write.isEnabled(), true);
  await page.evaluate(() => { window.fail = false; window.calls = []; window.failBulkAt = 2; });
  await page.locator('[data-toggle-col="member"]').click();
  await page.waitForFunction(() => window.toasts.includes('Atualização incompleta'));
  assert.equal(await page.evaluate(() => window.calls.length), 2, 'bulk stops after failure, then reloads committed grants');
  assert.equal(await write.isEnabled(), true);
  assert.equal(await page.locator('[data-toggle-col="admin"]').isDisabled(), true);
  assert.deepEqual(errors, []);
});
