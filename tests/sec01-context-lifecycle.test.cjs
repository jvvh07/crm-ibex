'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const workspace = require('../js/workspace-context.js');

async function harness() {
  let session = { user: { id: 'user-A' } }, authListener, finishRead, pause = false;
  const events = [], values = new Map();
  const db = {
    auth: { onAuthStateChange(fn) { authListener = fn; }, getSession: async () => ({ data: { session } }) },
    from(table) {
      const q = {
        select() { return q; }, eq() { return q; }, order() { return q; }, single() { return q; },
        then(resolve, reject) {
          const data = table === 'profiles' ? { full_name: 'Test' } : [{ team_id: 'A' }, { team_id: 'B' }];
          if (pause && table === 'team_members') {
            pause = false;
            return new Promise(done => { finishRead = () => done({ data }); }).then(resolve, reject);
          }
          return Promise.resolve({ data }).then(resolve, reject);
        },
      }; return q;
    },
  };
  const window = { IBEX_SUPABASE_CONFIG: { url: 'https://test.invalid', anonKey: 'public-test' }, IbexWorkspaceContext: workspace };
  const source = fs.readFileSync(path.join(__dirname, '../js/supabase-client.js'), 'utf8')
    .replace("import('https://esm.sh/@supabase/supabase-js@2')", 'Promise.resolve({ createClient: () => testDb })');
  vm.runInNewContext(source, { window, testDb: db, document: { dispatchEvent: e => events.push(e) },
    localStorage: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  });
  await window.IbexSupabase.ready;
  await window.IbexSupabase.getSession();
  return { api: window.IbexSupabase, events,
    defer() { pause = true; }, release() { finishRead(); },
    changeUser(id) { session = id ? { user: { id } } : null; authListener(id ? 'SIGNED_IN' : 'SIGNED_OUT', session); },
  };
}

test('active team switch emits invalidation and resolves the selected membership', async () => {
  const h = await harness();
  await h.api.setActiveTeam('B');
  assert.equal((await h.api.resolveWorkspaceContext()).membership.team_id, 'B');
  assert.equal(h.events.at(-1).type, 'ibex:active-team-changed');
  await assert.rejects(h.api.setActiveTeam('foreign'));
});

test('sino filtra leituras e alterações por equipe e destinatário, inclusive em lote',async()=>{
  const h=await harness();
  const db=await h.api.getClient();
  const from=db.from;
  const changes=[];
  const rows=[
    {id:'a',team_id:'A',recipient_id:'user-A'},
    {id:'b',team_id:'B',recipient_id:'user-A'},
    {id:'c',team_id:'A',recipient_id:'user-B'}
  ];
  db.from=table=>{
    if(table!=='notifications') return from(table);
    let result=rows,write=false;
    return {
      select(){return this},order(){return this},limit(){return this},
      eq(k,v){result=result.filter(x=>x[k]===v);return this},
      in(k,values){result=result.filter(x=>values.includes(x[k]));return this},
      update(){write=true;return this},
      then(resolve){if(write) changes.push(...result.map(x=>x.id));resolve({data:result})}
    };
  };
  assert.deepEqual((await h.api.getNotifications()).map(n=>n.id),['a']);
  await h.api.markNotificationRead(['a','b','c']);
  assert.deepEqual(changes,['a']);
  await h.api.setActiveTeam('B');
  await assert.rejects(h.api.markNotificationRead('a'),/indisponível/);
  assert.deepEqual((await h.api.getNotifications()).map(n=>n.id),['b']);
  h.changeUser(null);
  assert.equal((await h.api.getNotifications()).length,0);
  await assert.rejects(h.api.markNotificationRead('b'),/indisponível/);
  assert.deepEqual(changes,['a']);
});

for (const nextUser of [null, 'user-B']) {
  test(`session change to ${nextUser} discards in-flight context and invalidates records`, async () => {
    const h = await harness(); h.defer();
    const pending = h.api.resolveWorkspaceContext();
    await new Promise(resolve => setImmediate(resolve));
    h.changeUser(nextUser); h.release();
    await assert.rejects(pending, /contexto|sessão/i);
    assert.equal(h.events.at(-1).type, 'ibex:auth-user-changed');
  });
}
