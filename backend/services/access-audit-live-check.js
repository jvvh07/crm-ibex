'use strict';
// Opt-in live check. Temporary member and optional isolated team are deleted in finally.
// Never run from the default test suite. Secrets remain in process memory.
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright');

const checkpoint = path.join(os.tmpdir(), 'ibex-access-audit-live-cleanup.json');
const report = {};
let stage = 'preflight', admin, member, browser, userId, runId, teamId, originalTeamId, temporaryTeamId, before;
const withCrmRead = process.env.IBEX_TEST_MEMBER_CRM_READ === 'yes';
const options = { auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init = {}) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) }) } };
function checked(result) { if (result.error) throw Error('Remote operation failed'); return result.data; }
function digest(rows) { return createHash('sha256').update(JSON.stringify(rows.map(row => JSON.stringify(row)).sort())).digest('hex'); }
async function baseline() {
  return {
    members: digest(checked(await admin.from('team_members').select('user_id,role,status').eq('team_id', originalTeamId))),
    permissions: digest(checked(await admin.from('team_role_permissions').select('role,permission').eq('team_id', originalTeamId))),
    profiles: digest(checked(await admin.from('profiles').select('id,is_platform_admin').eq('full_name', process.env.IBEX_TEST_ADMIN_NAME.trim()))),
  };
}
function saveCheckpoint() {
  fs.writeFileSync(checkpoint, JSON.stringify({ runId, teamId, originalTeamId, temporaryTeamId, userId, before }), { mode: 0o600 });
}
async function main() {
  assert.equal(process.env.IBEX_ALLOW_TEMP_MEMBER_TEST, 'yes', 'Explicit live-test opt-in required');
  if (fs.existsSync(checkpoint)) throw Error('Unfinished cleanup requires inspection');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  assert.ok(url && key && secret, 'Backend configuration required');
  assert.ok(process.env.IBEX_TEST_ADMIN_NAME?.trim(), 'Set IBEX_TEST_ADMIN_NAME for this authorized test');
  const adapter = await fetch('http://localhost:3001/js/supabase-client.js', { signal: AbortSignal.timeout(5000) });
  assert.ok(adapter.ok && (await adapter.text()).includes(JSON.stringify(url.replace(/\/$/, ''))), 'Backend/frontend project mismatch');
  admin = createClient(url, secret, options);
  const owners = checked(await admin.from('profiles').select('id').eq('full_name', process.env.IBEX_TEST_ADMIN_NAME.trim()));
  assert.equal(owners.length, 1, 'Ambiguous administrator');
  const teams = checked(await admin.from('team_members').select('team_id').eq('user_id', owners[0].id).eq('role', 'admin').eq('status', 'active'));
  assert.equal(teams.length, 1, 'Ambiguous active team; select explicitly before creating anything');
  teamId = teams[0].team_id;
  originalTeamId = teamId;
  before = await baseline();
  const health = await fetch('http://localhost:3001/api/access-audit', { signal: AbortSignal.timeout(5000) });
  assert.equal(health.status, 401);
  runId = randomUUID();
  const email = `ibex-access-qa-${runId}@example.invalid`;
  const password = randomBytes(32).toString('base64url');
  saveCheckpoint();
  stage = 'create_temporary_member';
  const created = checked(await admin.auth.admin.createUser({ email, password, email_confirm: true,
    user_metadata: { full_name: 'IBEX QA temporário', ibex_access_test: runId } }));
  userId = created.user.id;
  saveCheckpoint();
  if (withCrmRead) {
    stage = 'create_isolated_team';
    temporaryTeamId = randomUUID();
    teamId = temporaryTeamId;
    saveCheckpoint();
    checked(await admin.from('teams').insert({ id: teamId, name: 'IBEX QA temporário', slug: `ibex-access-qa-${runId}`, created_by: userId }));
    // Only this newly created team receives the grant. Existing roles are untouched.
    checked(await admin.from('team_role_permissions').upsert({ team_id: teamId, role: 'member', permission: 'crm.read' }));
  }
  checked(await admin.from('team_members').insert({ team_id: teamId, user_id: userId, role: 'member', status: 'active' }));
  const profile = checked(await admin.from('profiles').select('is_platform_admin').eq('id', userId).single());
  assert.equal(profile.is_platform_admin, false);
  report.temporaryRole = 'member'; report.platformAdmin = false;
  member = createClient(url, key, options);
  const signed = checked(await member.auth.signInWithPassword({ email, password }));
  const token = signed.session.access_token;
  stage = 'verify_server_permissions';
  // Observe the team's existing member grants; never change them for the test.
  report.crmRead = checked(await member.rpc('has_team_permission', { p_team_id: teamId, p_permission: 'crm.read' }));
  if (withCrmRead) assert.equal(report.crmRead, true);
  assert.equal(checked(await member.rpc('is_team_member', { p_team_id: teamId })), true);
  assert.equal(checked(await member.rpc('is_platform_admin')), false);
  const ownMembership = checked(await member.from('team_members').select('role,status').eq('team_id', teamId).eq('user_id', userId).single());
  assert.deepEqual(ownMembership, { role: 'member', status: 'active' });

  if (withCrmRead) {
    stage = 'test_authenticated_write_control';
    // A successful write provides a real audit row: an empty RLS read is not
    // merely the result of testing against an empty table.
    const record = await fetch('http://localhost:3001/api/access-audit', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'X-Ibex-Team-Id': teamId, 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '/settings.html' }), signal: AbortSignal.timeout(20000)
    });
    report.recordOwnAccessStatus = record.status;
    assert.equal(record.status, 204);
  }

  stage = 'test_backend_api';
  const response = await fetch('http://localhost:3001/api/access-audit', { headers: { Authorization: `Bearer ${token}`, 'X-Ibex-Team-Id': teamId }, signal: AbortSignal.timeout(20000) });
  report.apiStatus = response.status;
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(Object.hasOwn(body, 'data'), false);

  stage = 'test_direct_database_rls';
  // No team predicate: also tests that another team's rows cannot leak.
  const direct = await member.from('user_access_logs').select('id,ip_address,created_at').limit(1);
  assert.equal(direct.error, null);
  assert.deepEqual(direct.data, []);
  report.directDatabaseRows = direct.data.length;
  report.directDatabaseStatus = direct.status;

  stage = 'test_real_browser';
  browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  // Uses the real login form and live services; no mocks or injected permissions.
  await page.goto('http://localhost:3001/login.html?redirect=settings.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.locator('#login-submit').click();
  await page.waitForURL('**/settings.html', { timeout: 45000 });
  await page.waitForFunction(() => window.Ibex?._ready === true, null, { timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.IbexAccessAudit), null, { timeout: 20000 });
  const uiContext = await page.evaluate(async () => {
    const context = await window.IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: false });
    return { teamId: context.membership?.team_id, role: context.membership?.role, userId: context.user?.id };
  });
  assert.deepEqual(uiContext, { teamId, role: 'member', userId });
  await page.evaluate(() => window.IbexAccessAudit.load());
  assert.equal(await page.locator('#admin-access-card').isVisible(), false);
  assert.equal(await page.locator('#admin-access-body').textContent(), '');
  report.uiAccessHistoryVisible = false;
  // A direct URL must not reveal the history either.
  await page.goto('http://localhost:3001/settings.html#admin', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.Ibex?._ready === true && Boolean(window.IbexAccessAudit), null, { timeout: 45000 });
  await page.evaluate(() => window.IbexAccessAudit.load());
  assert.equal(await page.locator('#admin-access-card').isVisible(), false);
  assert.equal(await page.locator('#admin-access-body').textContent(), '');
  report.directAdminUrlHistoryVisible = false;
  stage = 'complete';
}

(async () => {
  try { await main(); }
  catch { report.failureStage = stage; process.exitCode = 1; }
  finally {
    if (browser) await browser.close().catch(() => {});
    if (userId && admin) {
      try {
        const user = checked(await admin.auth.admin.getUserById(userId)).user;
        assert.equal(user.user_metadata.ibex_access_test, runId, 'Cleanup identity mismatch');
        if (member) await member.auth.signOut({ scope: 'global' });
        if (temporaryTeamId) {
          const fixture = checked(await admin.from('teams').select('slug,created_by').eq('id', temporaryTeamId).maybeSingle());
          if (fixture) {
            assert.equal(fixture.slug, `ibex-access-qa-${runId}`);
            assert.equal(fixture.created_by, userId);
            checked(await admin.from('teams').delete().eq('id', temporaryTeamId).eq('slug', fixture.slug).eq('created_by', userId));
          }
          assert.equal(checked(await admin.from('teams').select('id').eq('id', temporaryTeamId)).length, 0);
          assert.equal(checked(await admin.from('team_role_permissions').select('team_id').eq('team_id', temporaryTeamId)).length, 0);
          report.temporaryTeamDeleted = true;
        }
        checked(await admin.auth.admin.deleteUser(userId));
        const gone = await admin.auth.admin.getUserById(userId);
        assert.equal(gone.error?.status, 404);
        assert.equal(checked(await admin.from('team_members').select('user_id').eq('user_id', userId)).length, 0);
        assert.equal(checked(await admin.from('profiles').select('id').eq('id', userId)).length, 0);
        assert.deepEqual(await baseline(), before);
        report.temporaryAccountDeleted = true;
        report.originalPermissionsUnchanged = true;
        fs.unlinkSync(checkpoint);
      } catch { report.cleanupNeedsAttention = true; process.exitCode = 1; }
    } else if (runId) {
      report.cleanupNeedsAttention = true;
      process.exitCode = 1;
    }
    console.log(JSON.stringify(report));
  }
})();
