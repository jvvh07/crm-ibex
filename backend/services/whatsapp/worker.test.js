'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startWhatsappWorker } = require('./worker');

test('restores configured sessions, consumes commands and outbox, then closes every resource', async () => {
  const calls = [];
  const repository = {
    leaseCommands: async () => [{ id: 'cmd1', connection_id: 'c1', action: 'connect', payload: {} }],
    completeCommand: async id => calls.push(['command-complete', id]), failCommand: async () => {}
  };
  const sessions = {
    startConfigured: async () => calls.push(['restore']), connect: async id => calls.push(['connect', id]), disconnect: async id => calls.push(['disconnect', id]), closeAll: async () => calls.push(['sessions-close'])
  };
  const outbox = { runOnce: async () => { calls.push(['outbox']); return 0; }, close: async () => calls.push(['outbox-close']) };
  const worker = startWhatsappWorker({ repository, sessions, outbox, workerId: 'w1', autoLoop: false });
  await worker.ready;
  assert.deepEqual(calls, [['restore']]);
  await worker.runOnce();
  assert.deepEqual(calls.slice(1), [['connect','c1'],['command-complete','cmd1'],['outbox']]);
  await worker.close();
  assert.deepEqual(calls.slice(-2), [['outbox-close'],['sessions-close']]);
});

test('records command failure without stopping later work and close is idempotent', async () => {
  const calls=[];
  const repository={ leaseCommands:async()=>[{id:'bad',connection_id:'c1',action:'disconnect',payload:{logout:true}}], completeCommand:async()=>{}, failCommand:async(id,workerId,code)=>calls.push([id,code]) };
  const sessions={ startConfigured:async()=>{}, disconnect:async()=>{throw Object.assign(new Error('boom'),{code:'LOGOUT'});}, closeAll:async()=>calls.push(['closed']) };
  const outbox={runOnce:async()=>1,close:async()=>{}};
  const worker=startWhatsappWorker({repository,sessions,outbox,workerId:'w1',autoLoop:false}); await worker.ready;
  assert.equal(await worker.runOnce(),1); assert.deepEqual(calls[0],['bad','LOGOUT']);
  await worker.close(); await worker.close(); assert.equal(calls.filter(x=>x[0]==='closed').length,1);
});

test('delete command logs out the session before removing its database row', async () => {
  const calls=[];
  const repository={leaseCommands:async()=>[{id:'delete-1',connection_id:'c1',action:'delete',payload:{}}],completeCommand:async()=>calls.push(['complete']),failCommand:async()=>{},deleteConnection:async id=>calls.push(['delete',id])};
  const sessions={startConfigured:async()=>{},disconnect:async(id,options)=>calls.push(['disconnect',id,options.logout]),closeAll:async()=>{}};
  const outbox={runOnce:async()=>0,close:async()=>{}};
  const worker=startWhatsappWorker({repository,sessions,outbox,workerId:'w1',autoLoop:false});await worker.ready;await worker.runOnce();await worker.close();
  assert.deepEqual(calls,[['disconnect','c1',true],['delete','c1']]);
});
