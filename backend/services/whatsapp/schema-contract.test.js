'use strict';

// Run: node --test services/whatsapp/schema-contract.test.js (from backend).
// Disposable, real PostgreSQL through PGlite; no network/production database.
// Install the test-only runtime with npm.cmd ci in tests/pg-local.
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const migrationPath = path.join(root, 'supabase/018_whatsapp_inbox.sql');
const runtimeMigrationPath = path.join(root, 'supabase/019_whatsapp_runtime.sql');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let db;
let sql;

before(async () => {
  assert.ok(fs.existsSync(migrationPath), 'WhatsApp migration 018 must exist');
  assert.ok(fs.existsSync(runtimeMigrationPath), 'WhatsApp runtime migration 019 must exist');
  const { PGlite } = require(process.env.WHATSAPP_TEST_PGLITE || path.join(root, 'tests/pg-local/node_modules/@electric-sql/pglite'));
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('role',current_setting('request.jwt.claim.role',true)) $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,owner_id text,metadata jsonb,unique(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    grant select,insert,update,delete on storage.objects to authenticated,service_role;
    create publication supabase_realtime;
  `);
  // Existing application migrations supply the actual RBAC implementation.
  await db.exec(fs.readFileSync(path.join(root, 'supabase/001_multitenant_rbac.sql'), 'utf8').replace('create extension if not exists pgcrypto;', ''));
  await db.exec(fs.readFileSync(path.join(root, 'supabase/013_team_rbac_management.sql'), 'utf8'));
  sql = fs.readFileSync(migrationPath, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // Re-executable including grants, triggers and publication.
  const runtimeSql = fs.readFileSync(runtimeMigrationPath, 'utf8');
  await db.exec(runtimeSql);
  await db.exec(runtimeSql);
  await db.exec(`
    insert into auth.users(id) values ('${id(1)}'),('${id(2)}'),('${id(3)}'),('${id(4)}');
    select set_config('request.jwt.claim.sub','${id(1)}',false);
    insert into teams(id,name,slug,created_by) values ('${id(10)}','Tenant A','tenant-a','${id(1)}'),('${id(11)}','Tenant B','tenant-b','${id(4)}');
    insert into team_members(team_id,user_id,role) values ('${id(10)}','${id(1)}','admin'),('${id(10)}','${id(2)}','member'),('${id(10)}','${id(3)}','member'),('${id(11)}','${id(4)}','admin');
    insert into team_role_permissions(team_id,role,permission) select t.id,r.role,r.permission from teams t cross join role_permissions r on conflict do nothing;
    insert into whatsapp_teams(id,team_id,name) values ('${id(20)}','${id(10)}','Sales'),('${id(21)}','${id(10)}','Support'),('${id(22)}','${id(11)}','Other');
    insert into whatsapp_team_members(team_id,whatsapp_team_id,user_id) values ('${id(10)}','${id(20)}','${id(2)}');
    insert into whatsapp_connections(id,team_id,whatsapp_team_id,kind,owner_user_id,display_name) values
      ('${id(30)}','${id(10)}','${id(20)}','shared',null,'Sales'),
      ('${id(31)}','${id(10)}','${id(21)}','shared',null,'Support'),
      ('${id(32)}','${id(10)}','${id(20)}','personal','${id(2)}','Personal');
    insert into whatsapp_conversations(id,team_id,whatsapp_team_id,connection_id,remote_jid) values
      ('${id(40)}','${id(10)}','${id(20)}','${id(30)}','5511999999999@s.whatsapp.net'),
      ('${id(41)}','${id(10)}','${id(21)}','${id(31)}','5511888888888@s.whatsapp.net'),
      ('${id(42)}','${id(10)}','${id(20)}','${id(32)}','5511777777777@s.whatsapp.net');
  `);
});

test('runtime migration exposes browser RPCs and keeps worker RPCs service-only', async () => {
  const routines = await db.query(`select proname from pg_proc join pg_namespace n on n.oid=pronamespace where n.nspname='public' and proname in
    ('mark_whatsapp_conversation_read','link_whatsapp_conversation_lead','enqueue_whatsapp_command','persist_whatsapp_inbound','get_whatsapp_outbound_envelope','complete_whatsapp_outbox','retry_whatsapp_outbox','quarantine_whatsapp_outbox','fail_whatsapp_outbox','release_whatsapp_connection')`);
  assert.equal(routines.rows.length, 10);
  const grants = await db.query(`select has_function_privilege('authenticated', 'public.persist_whatsapp_inbound(uuid,text,text,text,text,text,timestamptz)', 'execute') as inbound_browser,
    has_function_privilege('authenticated','public.enqueue_whatsapp_command(uuid,text,jsonb)','execute') as command_browser,
    has_function_privilege('service_role','public.persist_whatsapp_inbound(uuid,text,text,text,text,text,timestamptz)','execute') as inbound_service`);
  assert.deepEqual(grants.rows[0], { inbound_browser: false, command_browser: true, inbound_service: true });
});
after(async () => { await db?.close(); });
beforeEach(async () => { if (db) await db.exec('begin'); });
afterEach(async () => { if (db) await db.exec('rollback'); });

async function asRole(role, user, statement, values = []) {
  await db.exec('savepoint actor');
  try {
    await db.exec(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)", [user ? id(user) : '', role]);
    const result = await db.query(statement, values);
    await db.exec('reset role; release savepoint actor');
    return result.rows;
  } catch (error) {
    await db.exec('rollback to savepoint actor; reset role; release savepoint actor');
    throw error;
  }
}
const user = (n, statement, values) => asRole('authenticated', n, statement, values);
const service = (statement, values) => asRole('service_role', null, statement, values);
const enqueue = (n, key = 'send-1', conversation = 40, attachment = null, type = 'text') => user(n, 'select (enqueue_whatsapp_message($1,$2,$3,$4,$5)).*', [id(conversation), type, 'Hello', attachment, key]);

test('migration creates all protected tables, private bucket and exact public RPC signatures', async () => {
  const tables = await db.query("select relname,relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname like 'whatsapp_%'");
  assert.deepEqual(tables.rows.map(r => r.relname).sort(), ['whatsapp_teams','whatsapp_team_members','whatsapp_connections','whatsapp_signatures','whatsapp_conversations','whatsapp_messages','whatsapp_attachments','whatsapp_assignments','whatsapp_outbox','whatsapp_audit_logs','whatsapp_commands'].sort());
  assert.ok(tables.rows.every(r => r.relrowsecurity));
  for (const signature of ['claim_whatsapp_conversation(uuid)','assign_whatsapp_conversation(uuid,uuid)','enqueue_whatsapp_message(uuid,text,text,jsonb,text)','lease_whatsapp_outbox(text,integer)','lease_whatsapp_connection(uuid,text,integer)']) {
    assert.ok((await db.query('select to_regprocedure($1) as signature', [signature])).rows[0].signature);
  }
  assert.equal((await db.query("select public from storage.buckets where id='whatsapp-media'")).rows[0].public, false);
});

test('RLS isolates tenants, WhatsApp non-members and personal connections while admins see all', async () => {
  assert.equal((await user(1, 'select id from whatsapp_conversations')).length, 3);
  assert.deepEqual((await user(2, 'select id from whatsapp_conversations order by id')).map(r => r.id), [id(40), id(42)]);
  assert.equal((await user(3, 'select id from whatsapp_conversations')).length, 0);
  assert.equal((await user(4, 'select id from whatsapp_conversations')).length, 0);
  await db.exec(`insert into whatsapp_team_members(team_id,whatsapp_team_id,user_id) values ('${id(10)}','${id(20)}','${id(3)}')`);
  assert.deepEqual((await user(3, 'select id from whatsapp_conversations')).map(r => r.id), [id(40)]);
});

test('claim and assign record history without preventing another authorized responder', async () => {
  await user(2, 'select claim_whatsapp_conversation($1)', [id(40)]);
  await enqueue(1);
  assert.equal((await db.query('select assigned_user_id from whatsapp_conversations where id=$1', [id(40)])).rows[0].assigned_user_id, id(2));
  assert.equal((await db.query('select action from whatsapp_assignments')).rows[0].action, 'claim');
  await assert.rejects(user(2, 'select assign_whatsapp_conversation($1,$2)', [id(40), id(3)]), /member|authorized/i);
  await user(1, 'select assign_whatsapp_conversation($1,$2)', [id(40), null]);
  assert.equal((await db.query('select count(*)::int as n from whatsapp_assignments')).rows[0].n, 2);
});

test('enqueue creates message and outbox atomically and deduplicates the tenant key', async () => {
  const first = (await enqueue(2))[0];
  assert.equal((await enqueue(2))[0].id, first.id);
  assert.equal((await db.query('select count(*)::int as n from whatsapp_messages')).rows[0].n, 1);
  assert.equal((await db.query('select count(*)::int as n from whatsapp_outbox')).rows[0].n, 1);
  assert.equal(first.sender_user_id, id(2));
  await assert.rejects(enqueue(2, 'send-1', 42), /idempotency/i);
  await assert.rejects(enqueue(2, 'bad-path', 40, { storage_path: `${id(11)}/${id(41)}/file.pdf` }), /attachment|media|path/i);
  assert.equal((await db.query('select count(*)::int as n from whatsapp_messages')).rows[0].n, 1);
});

test('idempotency replay compares the complete canonical attachment request', async () => {
  const attachment = { metadata: { contact: 'Alice' }, reply_to_message_id: null };
  const first = (await enqueue(2, 'attachment-key', 40, attachment, 'contact'))[0];
  const reordered = { reply_to_message_id: null, metadata: { contact: 'Alice' } };
  assert.equal((await enqueue(2, 'attachment-key', 40, reordered, 'contact'))[0].id, first.id);
  await assert.rejects(enqueue(2, 'attachment-key', 40, { ...attachment, metadata: { contact: 'Bob' } }, 'contact'), /idempotency/i);
  await assert.rejects(enqueue(2, 'attachment-key', 40, null, 'contact'), /idempotency/i);
  assert.equal((await db.query('select count(*)::int as n from whatsapp_messages')).rows[0].n, 1);
});

test('image replay rejects a different storage path or MIME with the same key', async () => {
  const prefix = `${id(10)}/${id(40)}/${id(2)}`;
  for (const name of ['a.png', 'b.png']) {
    await service("insert into storage.objects(bucket_id,name,metadata) values('whatsapp-media',$1,$2)", [`${prefix}/${name}`, { size: 100, mimetype: 'image/png' }]);
  }
  const image = { storage_path: `${prefix}/a.png`, mime_type: 'image/png', file_name: 'a.png' };
  const first = (await enqueue(2, 'image-key', 40, image, 'image'))[0];
  assert.equal((await enqueue(2, 'image-key', 40, { file_name: 'a.png', mime_type: 'image/png', storage_path: image.storage_path }, 'image'))[0].id, first.id);
  await assert.rejects(enqueue(2, 'image-key', 40, { ...image, storage_path: `${prefix}/b.png` }, 'image'), /idempotency/i);
  await assert.rejects(enqueue(2, 'image-key', 40, { ...image, mime_type: 'image/jpeg' }, 'image'), /idempotency/i);
});

test('read-only member cannot directly mutate Lead link or unread count', async () => {
  await user(1, "select set_team_role_permission($1,'member','whatsapp.send',false)", [id(10)]);
  assert.equal((await user(2, 'update whatsapp_conversations set lead_id=$1 where id=$2 returning id', [null, id(40)])).length, 0);
  assert.equal((await user(2, 'update whatsapp_conversations set unread_count=99 where id=$1 returning id', [id(40)])).length, 0);
  assert.equal((await user(2, 'select id from whatsapp_conversations where id=$1', [id(40)])).length, 1);
});

test('default personal owner administers own connection but another member cannot', async () => {
  await user(2, 'update whatsapp_connections set display_name=$1 where id=$2', ['Owner edit', id(32)]);
  assert.equal((await db.query('select display_name from whatsapp_connections where id=$1', [id(32)])).rows[0].display_name, 'Owner edit');
  await db.exec(`insert into whatsapp_team_members(team_id,whatsapp_team_id,user_id) values ('${id(10)}','${id(20)}','${id(3)}')`);
  assert.equal((await user(3, 'update whatsapp_connections set display_name=$1 where id=$2 returning id', ['Not owner', id(32)])).length, 0);
  await assert.rejects(user(3, 'insert into whatsapp_connections(team_id,whatsapp_team_id,kind,owner_user_id,display_name) values($1,$2,$3,$4,$5)', [id(10),id(20),'personal',id(2),'Forged']), /row-level security/i);
  await user(2, 'insert into whatsapp_connections(team_id,whatsapp_team_id,kind,owner_user_id,display_name) values($1,$2,$3,$4,$5)', [id(10),id(20),'personal',id(2),'Mine']);
  await db.exec(`update team_members set status='suspended' where user_id='${id(2)}'`);
  assert.equal((await user(2, 'update whatsapp_connections set display_name=$1 where id=$2 returning id', ['Suspended', id(32)])).length, 0);
});

test('revoking permissions and tenant membership takes effect without refreshing JWT', async () => {
  await user(1, "select set_team_role_permission($1,'member','whatsapp.send',false)", [id(10)]);
  await assert.rejects(enqueue(2), /authorized|permission/i);
  await user(1, "select set_team_role_permission($1,'member','whatsapp.read',false)", [id(10)]);
  assert.equal((await user(2, 'select id from whatsapp_conversations')).length, 0);
  await db.exec(sql); // A reapply must never restore a revoked permission.
  assert.equal((await user(2, 'select id from whatsapp_conversations')).length, 0);
  await assert.rejects(user(2, 'select claim_whatsapp_conversation($1)', [id(40)]), /authorized|permission/i);
  await db.exec(`update team_members set status='suspended' where user_id='${id(2)}'`);
  await assert.rejects(user(2, 'select claim_whatsapp_conversation($1)', [id(40)]), /authorized|permission/i);
});

test('browser cannot forge inbound messages, delivery state, queue or provider connection state', async () => {
  await assert.rejects(user(1, `insert into whatsapp_messages(team_id,conversation_id,connection_id,direction,type) values ($1,$2,$3,'inbound','text')`, [id(10), id(40), id(30)]), /permission denied/i);
  await assert.rejects(user(1, "update whatsapp_connections set status='connected'"), /permission denied/i);
  await assert.rejects(user(1, "select lease_whatsapp_outbox('browser',10)"), /permission denied/i);
  await assert.rejects(user(1, "select lease_whatsapp_connection($1,'browser',60)", [id(30)]), /permission denied/i);
  await assert.rejects(user(1, "select whatsapp_outbox_send_allowed($1,'browser')", [id(30)]), /permission denied/i);
  await assert.rejects(user(1, 'update whatsapp_conversations set assigned_user_id=$1', [id(2)]), /permission denied/i);
});

test('database rejects mixed-tenant references, duplicate provider IDs and non-direct chats', async () => {
  await assert.rejects(service(`insert into whatsapp_conversations(team_id,whatsapp_team_id,connection_id,remote_jid) values ($1,$2,$3,'123@g.us')`, [id(10),id(20),id(30)]), /check constraint/i);
  await assert.rejects(service(`insert into whatsapp_conversations(team_id,whatsapp_team_id,connection_id,remote_jid) values ($1,$2,$3,'123@s.whatsapp.net')`, [id(11),id(22),id(30)]), /foreign key|same team/i);
  const insert = "insert into whatsapp_messages(team_id,conversation_id,connection_id,direction,type,provider_message_id) values ($1,$2,$3,'inbound','text','provider-1')";
  await service(insert, [id(10),id(40),id(30)]);
  await assert.rejects(service(insert, [id(10),id(40),id(30)]), /unique constraint/i);
  await assert.rejects(service("insert into whatsapp_conversations(team_id,whatsapp_team_id,connection_id,remote_jid) values ($1,$2,$3,'5511999999999@s.whatsapp.net')", [id(10),id(20),id(30)]), /unique constraint/i);
});

test('connection and queue leases exclude competing workers and do not resend uncertain sends', async () => {
  await enqueue(2);
  assert.equal((await service('select lease_whatsapp_connection($1,$2,60) as owned', [id(30),'worker-a']))[0].owned, true);
  assert.equal((await service('select lease_whatsapp_connection($1,$2,60) as owned', [id(30),'worker-b']))[0].owned, false);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-b',10)")).length, 0);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-a',10)")).length, 1);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-a',10)")).length, 0);
  await db.exec("update whatsapp_outbox set locked_at=now()-interval '1 hour'");
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-a',10)")).length, 0, 'uncertain sending rows require reconciliation, never blind retry');
});

test('outbox lease fences connection transfer and exposes a fresh pre-send ownership check', async () => {
  await enqueue(2);
  await service('select lease_whatsapp_connection($1,$2,5)', [id(30), 'worker-a']);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-a',1)")).length, 1);
  assert.equal((await service("select whatsapp_outbox_send_allowed((select id from whatsapp_outbox limit 1),'worker-a') as allowed"))[0].allowed, true);
  await db.exec(`update whatsapp_connections set lease_expires_at=clock_timestamp()-interval '1 second' where id='${id(30)}'`);
  assert.equal((await service('select lease_whatsapp_connection($1,$2,60) as owned', [id(30), 'worker-b']))[0].owned, true);
  assert.equal((await service("select whatsapp_outbox_send_allowed((select id from whatsapp_outbox limit 1),'worker-a') as allowed"))[0].allowed, false);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-a',1)")).length, 0);
  assert.equal((await service("select * from lease_whatsapp_outbox('worker-b',1)")).length, 0, 'uncertain item still needs reconciliation');
  const fn = (await db.query("select pg_get_functiondef('lease_whatsapp_outbox(text,integer)'::regprocedure) as definition")).rows[0].definition;
  assert.match(fn, /for update of (?:o,c|c,o) skip locked/i, 'queue selection must lock the connection and outbox together');
});

test('private media requires readable conversation and sender-scoped upload path', async () => {
  const mediaPath = `${id(10)}/${id(40)}/${id(2)}/file.png`;
  await user(2, "insert into storage.objects(bucket_id,name) values ('whatsapp-media',$1)", [mediaPath]);
  assert.equal((await user(2, 'select name from storage.objects')).length, 1);
  assert.equal((await user(3, 'select name from storage.objects')).length, 0);
  assert.equal((await user(4, 'select name from storage.objects')).length, 0);
  await assert.rejects(user(2, "insert into storage.objects(bucket_id,name) values ('whatsapp-media',$1)", [`${id(10)}/${id(41)}/${id(2)}/file.png`]), /row-level security/i);
  await user(1, "select set_team_role_permission($1,'member','whatsapp.read',false)", [id(10)]);
  assert.equal((await user(2, 'select name from storage.objects')).length, 0);
});

test('authorized tenant manager creates a WhatsApp team and becomes its manager atomically', async () => {
  await db.exec(`update team_members set role='manager' where user_id='${id(3)}'`);
  const created = await user(3, 'select * from create_whatsapp_team($1,$2,$3)', [id(10), 'New support', '']);
  assert.equal(created.length, 1);
  const membership = await user(3, 'select role from whatsapp_team_members where whatsapp_team_id=$1', [created[0].id]);
  assert.equal(membership[0].role, 'manager');
  await assert.rejects(user(2, 'select * from create_whatsapp_team($1,$2,$3)', [id(10), 'Denied', '']), /authorized/i);
});

test('resolve and reopen use authorized audited transitions', async () => {
  await user(2, "select set_whatsapp_conversation_status($1,'resolved')", [id(40)]);
  assert.equal((await user(2, 'select status from whatsapp_conversations where id=$1', [id(40)]))[0].status, 'resolved');
  assert.equal((await db.query('select action from whatsapp_assignments')).rows[0].action, 'resolve');
  await assert.rejects(user(3, "select set_whatsapp_conversation_status($1,'open')", [id(40)]), /authorized/i);
  await user(2, "select set_whatsapp_conversation_status($1,'open')", [id(40)]);
  assert.equal((await db.query("select count(*)::int as n from whatsapp_assignments where action='reopen'")).rows[0].n, 1);
});
