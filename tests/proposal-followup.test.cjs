'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('js/automations.js');

test('persistência preserva a receita, exige Cron e restringe leitura e escrita à equipe', async () => {
  let ready = false;
  const rows = [{id:'old',team_id:'B',steps:[]}];
  const db = {
    rpc: async name => { assert.equal(name,expectedRpc); return {data:ready}; },
    from: table => {
      assert.equal(table,'automations');
      let add, edit, single=false;
      const filters=[];
      const q = {
        select(){return q;}, eq(k,v){filters.push([k,v]);return q;}, single(){single=true;return q;},
        insert(row){add=row;return q;},update(row){edit=row;return q;},
        then(resolve){
          if (add) rows.push(add);
          const matches=add?[add]:rows.filter(row=>filters.every(([key,val])=>row[key]===val));
          if (edit) matches.forEach(row=>Object.assign(row,edit));
          resolve({data:single ? matches[0] : matches});
        }
      };
      return q;
    }
  };
  const window = {location:{},IbexSupabase:{enabled:true,getClient:async()=>db,
    resolveWorkspaceContext:async()=>({user:{id:'user'},membership:{team_id:'A'}})}};
  vm.runInNewContext(read('js/storage.js'),{ window,document:{addEventListener(){},dispatchEvent(){}},
    CustomEvent:class{},localStorage:{getItem(){return null;}},console:{warn(){}},crypto });
  const store = new window.IbexStorage();
  let expectedRpc='proposal_followup_ready';
  const {wf} = editor();
  wf.active=true;
  await assert.rejects(store.saveAutomation(wf), /Cron/);
  assert.equal(rows.length,1);
  ready=true;
  await store.saveAutomation(wf);
  const list = await store._supabaseApi('/automations');
  assert.equal(list.length,1);
  assert.equal(list[0].definition.recipe,'proposal_followup_v1');
  assert.equal(list[0].definition.edges.length,4);
  assert.equal(list[0].team_id,'A');
  await assert.rejects(store._supabaseApi('/automations/old',{method:'PUT',body:'{}'}));
  assert.equal(rows[0].title,undefined);
  expectedRpc='first_contact_ready';
  const first=editor().c._createFirstContact();
  first.active=true;
  ready=false;
  await assert.rejects(store.saveAutomation(first), /028/);
  assert.equal(rows.length,2);
  ready=true;
  await store.saveAutomation(first);
  assert.equal(rows[2].definition.recipe,'first_contact_v1');
  assert.equal(rows[2].definition.nodes[1].config.dueHours,1);
  assert.equal(rows[1].definition.recipe,'proposal_followup_v1');
  expectedRpc='stale_lead_ready';
  const stale=editor().c._createStaleLead();
  stale.active=true;
  ready=false;
  await assert.rejects(store.saveAutomation(stale), /029/);
  ready=true;
  await store.saveAutomation(stale);
  assert.equal(rows[3].definition.recipe,'stale_lead_v1');
  assert.equal(rows[3].definition.nodes[1].config.recipient,'owner');
});
function editor() {
  const elements = { 'builder-title': {value:'Proposta'}, 'builder-toggle-active':{checked:true} };
  const context = vm.createContext({ crypto, window:{ IbexSupabase:{ enabled:true } },
    document:{ getElementById: id => elements[id] }, console });
  const Controller = vm.runInContext(source.slice(0, source.lastIndexOf('Ibex.register('))+'\nAutomationsController', context);
  const c = Object.create(Controller.prototype);
  const saved = [];
  c._workflows = [];
  c._state = { toastWarn(){}, toastError(){}, toastSuccess(){} };
  c._renderBuilder = c._renderSidebar = () => {};
  c._storage = { saveAutomation: async item => saved.push(item) };
  const wf = c._createProposalFollowup();
  return { c, wf, saved, elements };
}
test('modelo cria um rascunho separado, com Sim e Não e sem ativar o motor geral', async () => {
  const {c,wf,saved} = editor();
  assert.equal(wf.active, false);
  assert.equal(saved.length,0);
  assert.equal(c._validateGraph(wf).valid,true);
  assert.equal(wf.edges.length,4);
  await c._handleSave();
  assert.equal(saved.length,1);
  assert.equal(saved[0].active,true);
  assert.equal(saved[0].definition.recipe,'proposal_followup_v1');
  assert.equal(c._createProposalFollowup().id,wf.id);
});
test('modelo alterado não executa uma regra diferente e erro de gravação não confirma ativação', async () => {
  const {c,wf,saved,elements} = editor();
  wf.nodes[1].config.amount = 3;
  await c._handleSave();
  assert.equal(saved.some(item=>item.active),false);
  wf.nodes[1].config.amount = 2;
  elements['builder-toggle-active'].checked=true;
  c._storage.saveAutomation = async () => { throw Error('offline'); };
  await c._handleSave();
  assert.equal(wf.active,false);
});
test('primeiro contato só ativa o grafo previsto, não altera propostas nem salva implicitamente', async () => {
  const {c,wf,saved,elements}=editor();
  const first=c._createFirstContact();
  assert.notEqual(first.id,wf.id);
  assert.equal(c._createFirstContact().id,first.id);
  assert.equal(first.active,false);
  assert.equal(first.edges.length,1);
  await c._save();
  assert.equal(saved.length,0);
  first.nodes[0].config.filter='proposal';
  await c._handleSave();
  assert.equal(saved.length,0);
  first.nodes[0].config.filter='new';
  first.nodes[1].config.dueHours=721;
  elements['builder-toggle-active'].checked=true;
  await c._handleSave();
  assert.equal(saved.length,0);
  first.nodes[1].config.dueHours=2;
  elements['builder-toggle-active'].checked=true;
  await c._handleSave();
  assert.equal(saved[0].definition.recipe,'first_contact_v1');
  assert.equal(saved[0].active,true);
  assert.equal(wf.active,false);
});

test('alerta de inatividade exige 72 horas e aviso individual',async()=>{
  const {c,saved,elements}=editor();
  const wf=c._createStaleLead();
  assert.equal(c._createStaleLead().id,wf.id);
  assert.equal(wf.active,false);
  wf.nodes[1].config.recipient='team';
  await c._handleSave();
  assert.equal(saved.length,0);
  wf.nodes[1].config.recipient='owner';
  elements['builder-toggle-active'].checked=true;
  await c._handleSave();
  assert.equal(saved[0].definition.nodes[0].config.hours,72);
  assert.equal(saved[0].active,true);
});

async function localPostgres(t) {
  if (!process.env.IBEX_TEST_PG_MODULES) {
    const { PGlite } = require(process.env.IBEX_PGLITE);
    const db = new PGlite();
    t.after(()=>db.close());
    return db;
  }
  // An isolated, disposable Windows cluster only. Never accept a remote DB URL.
  const modules = process.env.IBEX_TEST_PG_MODULES;
  const {Client} = require(path.join(modules,'pg'));
  const {execFileSync} = require('node:child_process');
  const bin = path.join(modules,'@embedded-postgres','windows-x64','native','bin');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ibex-pg-'));
  const password = require('node:crypto').randomBytes(32).toString('hex');
  // O Windows pode reservar faixas inteiras. Deixe o sistema escolher uma porta livre.
  const port = await new Promise((resolve,reject)=>{
    const probe=require('node:net').createServer();
    probe.once('error',reject);
    probe.listen(0,'127.0.0.1',()=>{
      const selected=probe.address().port;
      probe.close(error=>error?reject(error):resolve(selected));
    });
  });
  const execute = (name,args) => execFileSync(path.join(bin,name+'.exe'),args,{stdio:'ignore',windowsHide:true,timeout:30000});
  const clients = [];
  let running=false;
  t.after(async () => {
    await Promise.all(clients.map(c=>c.end()));
    if (running) execute('pg_ctl',['-D',dir,'-m','fast','-w','stop']);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const pwfile = dir+'.init';
  fs.writeFileSync(pwfile,password+'\n',{flag:'wx',mode:0o600});
  try { execute('initdb',['-D',dir,'-U','postgres','--pwfile='+pwfile,'-A','scram-sha-256','-E','UTF8','--locale=C']); }
  finally { fs.unlinkSync(pwfile); }
  execute('pg_ctl',['-D',dir,'-l',path.join(dir,'pg.log'),'-o','-h 127.0.0.1 -p '+port+' -c wal_level=logical','-w','start']);
  running=true;
  for(let i=0;i<2;i++){
    const client = new Client({host:'127.0.0.1',port,password,user:'postgres',database:'postgres',statement_timeout:5000});
    await client.connect();
    clients.push(client);
  }
  const [main,second] = clients;
  return {exec:sql=>main.query(sql),query:(sql,args)=>main.query(sql,args),second};
}
const pgOptions={skip: !process.env.IBEX_PGLITE && !process.env.IBEX_TEST_PG_MODULES && 'Configure um PostgreSQL local de teste'};
async function setupDatabase(t) {
  const db = await localPostgres(t);
  const run = sql => db.exec(sql);
  const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0];
  const count = async (table, filter='true') => (await one('select count(*)::int n from '+table+' where '+filter)).n;
  // Supabase Auth and cron scheduling are outside embedded PostgreSQL.
  await run(`create role authenticated; create role anon; create role service_role;
    create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create function auth.role() returns text language sql as $$select 'service_role'::text$$;
    create publication supabase_realtime;
    create schema cron; create table cron.job(jobname text, active boolean, command text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.job values ($1,true,$3); select 1::bigint$$;`);
  await run(read('supabase/001_multitenant_rbac.sql').replace('create extension if not exists pgcrypto;', ''));
  await run(read('supabase/004_automations_advanced.sql'));
  const hardening=read('supabase/007_mvp_foundation_hardening.sql');
  await run(hardening.slice(hardening.indexOf('create or replace function public.validate_crm_team_references'),hardening.indexOf('drop trigger if exists email_logs_validate_team_references')));
  await run(hardening.slice(hardening.indexOf('drop trigger if exists automation_logs_validate_team_references')));
  await run(read('supabase/027_proposal_followup.sql'));
  const id=crypto.randomUUID(), team=crypto.randomUUID(), other=crypto.randomUUID(), lead=crypto.randomUUID();
  await run(`insert into auth.users values ('${id}','{}');
    insert into teams(id,name,slug,created_by) values ('${team}','Alpha','alpha','${id}'), ('${other}','Beta','beta','${id}');
    insert into team_members(team_id,user_id) values ('${team}','${id}');`);
  return {db,run,one,count,id,team,other,lead};
}
test('Postgres local: alerta único por ciclo, acesso, encerramento e pausa',pgOptions,async t=>{
  const {db,run,one,count,team,other,id,lead}=await setupDatabase(t);
  await run(read('supabase/002_new_features.sql'));
  await run(read('supabase/013_team_rbac_management.sql'));
  await run(read('supabase/028_first_contact.sql'));
  const migration=read('supabase/029_stale_lead.sql');
  await run(migration);
  await run(migration);
  const wf=editor().c._createStaleLead();
  const def={recipe:wf.definition.recipe,nodes:wf.nodes,edges:wf.edges};
  const activate=()=>db.query("insert into automations(team_id,title,active,definition) values($1,'Alerta',true,$2)",[team,JSON.stringify(def)]);
  def.nodes[1].config.recipient='team';
  await assert.rejects(activate(),/incompatível/);
  def.nodes[1].config.recipient='owner';
  await activate();
  await assert.rejects(activate(),/unique/);
  const command=(await one("select command from cron.job where jobname='ibex-stale-lead-v1'")).command;
  const tick=()=>run(command);
  const alerts=()=>count('notifications',"entity_type='stale_lead'");
  const user2=crypto.randomUUID();
  await run(`insert into auth.users values ('${user2}','{}');
    insert into team_members(team_id,user_id) values ('${other}','${id}'),('${team}','${user2}');
    insert into leads(id,team_id,owner_id,updated_at) values ('${lead}','${team}','${id}',now()-interval '72 hours');
    insert into leads(team_id,owner_id,stage,is_archived,updated_at) values
      ('${other}','${id}','new',false,now()-interval '80 hours'),
      ('${team}','${id}','new',false,now()-interval '71 hours'),
      ('${team}',null,'new',false,now()-interval '80 hours'),
      ('${team}','${id}','won',false,now()-interval '80 hours'),
      ('${team}','${id}','lost',false,now()-interval '80 hours'),
      ('${team}','${id}','new',true,now()-interval '80 hours');`);
  await run("update automations set active=false");
  await tick(); assert.equal(await alerts(),0);
  await run("update automations set active=true; update team_members set status='suspended'");
  await tick(); assert.equal(await alerts(),0);
  await run("update team_members set status='active'; delete from team_role_permissions where role='member' and permission='crm.read'");
  await tick(); assert.equal(await alerts(),0);
  await run(`insert into team_role_permissions(team_id,role,permission) values ('${team}','member','crm.read')`);
  if(db.second){
    await run('begin'); await tick(); await db.second.query(command); await run('commit');
  }
  await tick(); await tick();
  assert.equal(await alerts(),1);
  assert.equal(await count('notifications',`entity_type='stale_lead' and team_id='${team}' and recipient_id='${id}' and entity_id='${lead}'`),1);
  assert.equal(await count('automation_execution_logs',"status='success' and node_id='notify'"),1);
  await run(`grant select,update on notifications to authenticated;
    create or replace function auth.uid() returns uuid language sql stable as $$select '${user2}'::uuid$$;
    set role authenticated`);
  assert.equal(await alerts(),0);
  await assert.rejects(tick(),e=>e.code==='42501');
  await run(`reset role; create or replace function auth.uid() returns uuid language sql stable as $$select '${id}'::uuid$$; set role authenticated`);
  assert.equal(await alerts(),1);
  await assert.rejects(run("update notifications set stale_lead_updated_at=null where entity_type='stale_lead'"),e=>e.code==='42501');
  await assert.rejects(run("update notifications set entity_type='stale_lead' where entity_type='lead'"),e=>e.code==='42501');
  await run("update notifications set read_at=now() where entity_type='stale_lead'; reset role");
  await tick(); assert.equal(await alerts(),1);
  await run(`update leads set notes='Retorno' where id='${lead}'`);
  await tick(); assert.equal(await alerts(),1);
  // Simular outras 72h sem aguardar nem alterar o relógio de produção.
  await run(`alter table leads disable trigger leads_updated;
    update leads set updated_at=now()-interval '74 hours' where id='${lead}';
    alter table leads enable trigger leads_updated`);
  await tick(); assert.equal(await alerts(),2);
  await run("update team_members set status='suspended'; set role authenticated");
  assert.equal(await alerts(),0);
  await run("reset role; update cron.job set active=false where jobname='ibex-stale-lead-v1'");
  assert.equal((await one('select stale_lead_ready() ok')).ok,false);
  assert.equal((await one('select proposal_followup_ready() ok')).ok,true);
});

test('Postgres local: primeiro contato por equipe, sem duplicação ou perda de leads', pgOptions, async t => {
  const {db,run,one,count,id,team,other,lead}=await setupDatabase(t);
  const migration=read('supabase/028_first_contact.sql');
  await run(migration);
  await run(migration);
  assert.equal((await one('select first_contact_ready() ok')).ok,true);
  assert.equal((await one("select has_function_privilege('anon','public.first_contact_ready()','execute') ok")).ok,false);
  const wf=editor().c._createFirstContact();
  const definition={recipe:'first_contact_v1',nodes:wf.nodes,edges:wf.edges};
  const activate=(data=definition)=>db.query("insert into automations(team_id,title,active,definition) values($1,'Contato',true,$2)",[team,JSON.stringify(data)]);
  const bad=JSON.parse(JSON.stringify(definition));
  bad.nodes[1].config.dueHours=0;
  await assert.rejects(activate(bad),/incompatível/);
  await activate();
  await assert.rejects(activate(),/unique/);
  await run(`insert into leads(team_id,stage,is_archived) values ('${other}','new',false),('${team}','proposal',false),('${team}','new',true)`);
  assert.equal(await count('tasks'),0);
  await run(`insert into leads(id,team_id,owner_id) values ('${lead}','${team}','${id}');
    update leads set stage='qualified' where id='${lead}';
    update leads set stage='new' where id='${lead}'`);
  assert.equal(await count('tasks'),1);
  assert.equal(await count('tasks',`team_id='${team}' and lead_id='${lead}' and owner_id='${id}' and due_at=created_at+interval '1 hour'`),1);
  assert.equal(await count('automation_execution_logs',"status='success' and payload ? 'task_id'"),1);
  await run(`update automations set active=false; insert into leads(team_id) values ('${team}');`);
  assert.equal(await count('tasks'),1);
  await run(`update automations set active=true; insert into leads(team_id) values ('${team}'),('${team}')`);
  assert.equal(await count('tasks','owner_id is null'),2);
  await run(`alter table tasks add constraint simulate_failure check (false) not valid;
    insert into leads(team_id,company) values ('${team}','Preservado')`);
  assert.equal(await count('leads',"company='Preservado'"),1);
  assert.equal(await count('automation_execution_logs',"status='error'"),1);
  assert.equal(await count('tasks'),3);
  assert.equal(await count('automation_delayed_jobs'),0);
  await run('alter table leads disable trigger ibex_first_contact');
  assert.equal((await one('select first_contact_ready() ok')).ok,false);
});
test('Postgres local: dois modelos ativos, RLS de leitura e escrita, tarefa e espera independentes',pgOptions,async t=>{
  const {db,run,one,count,team,other,lead,id}=await setupDatabase(t);
  await run(read('supabase/028_first_contact.sql'));
  // Identidade de teste somente no cluster descartável, com as policies do esquema local.
  await run(`create or replace function auth.uid() returns uuid language sql stable as $$select '${id}'::uuid$$;
    grant select,insert,update on public.automations,public.leads to authenticated;
    grant select on public.tasks,public.automation_execution_logs to authenticated;
    delete from public.role_permissions where role='member' and permission='crm.write';
    set role authenticated;`);
  const {c,wf}=editor();
  const first=c._createFirstContact();
  const save=(w,scope=team)=>db.query('insert into public.automations(team_id,title,active,definition) values ($1,$2,true,$3)',
    [scope,w.title,JSON.stringify({recipe:w.definition.recipe,nodes:w.nodes,edges:w.edges})]);
  assert.equal((await one('select public.first_contact_ready() ok')).ok,true);
  await assert.rejects(save(first),e=>e.code==='42501');
  await run("reset role; update public.team_members set role='manager'; set role authenticated");
  await assert.rejects(save(first,other),e=>e.code==='42501');
  await save(first);
  await save(wf);
  await run(`insert into public.leads(id,team_id,owner_id) values ('${lead}','${team}','${id}');
    update public.leads set stage='proposal' where id='${lead}'`);
  assert.equal(await count('tasks'),1);
  assert.equal(await count('automation_execution_logs',"status='waiting'"),1);
  await run("reset role; update public.automation_delayed_jobs set resume_at=now(); select public.run_proposal_followups(); update public.team_members set role='member'; set role authenticated");
  assert.equal(await count('tasks'),2);
  assert.equal((await db.query('update public.automations set active=false returning id')).rows.length,0);
  assert.equal(await count('automations','active'),2);
  await run('reset role');
});
test('Postgres local: entrada, espera, reentrada, pausa, isolamento e execução única', pgOptions, async t => {
  const {db,run,one,count,id,team,other,lead}=await setupDatabase(t);
  await run(read('supabase/028_first_contact.sql'));
  const {wf} = editor();
  const definition=JSON.stringify({recipe:'proposal_followup_v1',nodes:wf.nodes,edges:wf.edges});
  const activate = (data=definition) => db.query('insert into automations(id,team_id,title,active,definition) values($1,$2,$3,true,$4)', [crypto.randomUUID(),team,'Proposta',data]);
  const bad=JSON.parse(definition);
  bad.nodes[1].config.amount=1;
  await assert.rejects(activate(JSON.stringify(bad)));
  await activate();
  await assert.rejects(activate());
  await run(`insert into leads(team_id,stage) values ('${other}','proposal');
    insert into leads(id,team_id,owner_id,stage) values ('${lead}','${team}','${id}','new');`);
  const stage = value => run(`update leads set stage='${value}' where id='${lead}'`);
  const tick = async () => run((await one('select command from cron.job')).command);
  const expire = () => run("update automation_delayed_jobs set resume_at=now()-interval '1 second' where status='pending'");
  await stage('proposal'); await stage('proposal');
  assert.equal(await count('automation_delayed_jobs'),1);
  assert.equal(await count('automation_delayed_jobs',"resume_at between now()+interval '47 hours 59 minutes' and now()+interval '48 hours 1 minute'"),1);
  await tick();
  assert.equal(await count('tasks'),0);
  await stage('negotiation'); await stage('proposal');
  assert.equal(await count('automation_delayed_jobs',"status='cancelled'"),1);
  await expire();
  assert.equal((await db.query('select * from claim_due_automation_jobs(25)')).rows.length,0);
  if (db.second) {
    const command = (await one('select command from cron.job')).command;
    await run('begin');
    await tick();
    await db.second.query(command);
    await run('commit');
    assert.equal(await count('tasks'),1);
  }
  await tick(); await tick();
  assert.equal(await count('tasks'),1);
  assert.equal(await count('tasks',`owner_id='${id}' and team_id='${team}' and lead_id='${lead}' and type='follow_up' and status='pending'`),1);
  await stage('new'); await stage('proposal');
  await run("update automations set active=false; update automations set active=true");
  await expire(); await tick();
  assert.equal(await count('tasks'),1);
  await stage('new'); await stage('proposal');
  await run("update leads set is_archived=true");
  await expire(); await tick();
  assert.equal(await count('tasks'),1);
  assert.ok(await count('automation_execution_logs',"status='skipped'")>=3);
  assert.equal(await count('audit_logs',"action='insert' and entity_type='tasks'"),1);
  assert.ok(await count('audit_logs',"action='archive' and entity_type='leads'")>0);
  await run(`update leads set is_archived=false where id='${lead}';`);
  await stage('new'); await stage('proposal');
  await expire();
  // Fail after the task INSERT and prove the whole operation rolls back before retry.
  await run("alter table automation_execution_logs add constraint simulated_failure check(node_id <> 'task' or status <> 'success') not valid");
  await tick();
  assert.equal(await count('tasks'),1);
  assert.equal(await count('automation_delayed_jobs',"status='pending' and attempts=1"),1);
  await run("alter table automation_execution_logs drop constraint simulated_failure");
  await expire(); await tick();
  assert.equal(await count('tasks'),2);
  await stage('new'); await stage('proposal');
  await run(`delete from leads where id='${lead}'`);
  await expire(); await tick();
  assert.equal(await count('tasks'),2);
  assert.equal(await count('automation_delayed_jobs',"status='pending'"),0);
  await run(`insert into automation_delayed_jobs(team_id,automation_id,node_id,resume_at) select team_id,id,'legacy',now() from automations`);
  assert.equal((await one('select * from claim_due_automation_jobs(25)')).node_id,'legacy');
  await assert.rejects(run(`insert into automation_delayed_jobs(team_id,automation_id,node_id,resume_at,proposal_followup) select team_id,id,'wait',now(),true from automations`));
  await run("update cron.job set active=false");
  assert.equal((await one('select proposal_followup_ready() ok')).ok,false);
  assert.equal((await one("select has_function_privilege('authenticated','public.run_proposal_followups()','execute') ok")).ok,false);
});
