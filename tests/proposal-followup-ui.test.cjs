'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {chromium} = require('../backend/node_modules/playwright');

for (const [recipe, nodeCount] of [['proposal_followup_v1',5],['first_contact_v1',2],['stale_lead_v1',2]]) {
test('navegador: configurar, ativar, recarregar e pausar '+recipe, async t => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', msg=>{ if(msg.type()==='error' && msg.text().startsWith('[Automations]')) errors.push(msg.text()); });
  await page.route('**/*', async route=>{
    const url = new URL(route.request().url());
    if(url.host!=='ibex.test') return route.abort();
    const file=url.pathname.slice(1);
    if (file==='automations.html' || file==='js/automations.js' || /^css\/[\w/-]+\.css$/.test(file)) {
      const resource=path.join(__dirname,'..',file);
      if(fs.existsSync(resource)) return route.fulfill({path:resource});
    }
    return route.fulfill({contentType:'text/javascript',body:''});
  });
  await page.addInitScript(()=>{
    window.IbexSupabase={enabled:true,getAutomationExecutionLogs:async()=>[]};
    window.Ibex={register(fn){window.initEditor=fn;}};
    window.startEditor=()=>{
      document.querySelector('#page-automations').classList.add('active');
      window.initEditor({state:{getCurrentPage:()=> 'automations',toastWarn(){},toastError(){},toastSuccess(){}},
        storage:{getAutomations:()=>JSON.parse(sessionStorage.getItem('flows')||'[]'),
          saveAutomation:async wf=>{sessionStorage.setItem('flows',JSON.stringify([wf]));return wf;}}});
    };
  });
  await page.goto('http://ibex.test/automations.html');
  await page.evaluate(()=>window.startEditor());
  await page.locator('#btn-add-node-toolbar').click();
  await page.locator('[data-action="'+recipe+'"]').click();
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('.flow-node').count(),nodeCount);
  assert.equal(await page.locator('#builder-status').textContent(),'Inativo');
  if (recipe==='stale_lead_v1') {
    await page.locator('.flow-node[data-id="notify"] .node-title').click();
    assert.match(await page.locator('#node-config-body').innerText(),/único aviso/);
    assert.equal(await page.locator('#nc-chat-recipient').count(),0);
    await page.locator('#btn-close-node-config').click();
  } else {
    await page.locator('.flow-node[data-id="task"] .node-title').click();
    if (recipe==='first_contact_v1') {
      assert.equal(await page.locator('#nc-task-due').inputValue(),'1');
      await page.locator('#nc-task-due').fill('0');
      await page.locator('#btn-apply-node-config').click();
      assert.ok(await page.locator('#nc-task-due').isVisible());
    }
    await page.locator('#nc-task-title').fill('Ligar para o cliente');
    await page.locator('#nc-task-due').fill('12');
    await page.locator('#btn-apply-node-config').click();
  }
  await page.locator('.toggle-slider').first().click();
  await page.locator('#btn-save-workflow').click();
  await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('flows')||'[]')[0]?.active);
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('flows'))[0].definition.recipe),recipe);
  await page.reload();
  await page.evaluate(()=>window.startEditor());
  await page.locator('.flow-node').first().waitFor();
  assert.equal(await page.locator('#builder-status').textContent(),'Ativo');
  if (recipe!=='stale_lead_v1') {
    await page.locator('.flow-node[data-id="task"] .node-title').click();
    assert.equal(await page.locator('#nc-task-title').inputValue(),'Ligar para o cliente');
    assert.equal(await page.locator('#nc-task-due').inputValue(),'12');
    await page.locator('#btn-close-node-config').click();
  }
  await page.locator('.toggle-slider').first().click();
  await page.locator('#btn-save-workflow').click();
  await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('flows'))[0].active===false);
  assert.deepEqual(errors,[]);
});
}

test('sino: preservar alerta remoto, marcar lidas, trocar de equipe e abrir o lead',async t=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<button id="notifications-btn">Sino <span id="notif-badge"></span></button><section id="notif-panel" hidden><button id="mark-all-read-btn">Ler</button><div id="notif-list"></div></section>'}));
  await page.goto('http://ibex.test/index.html');
  await page.addScriptTag({path:path.join(__dirname,'../js/ui.js')});
  await page.evaluate(()=>{
    window.team='A';
    window.read=[];
    window.loads=0;
    window.IbexSupabase={
      enabled:true,
      resolveWorkspaceContext:async()=>({membership:{team_id:window.team},user:{id:'owner'}}),
      getClient:async()=>({removeChannel(){},channel(){return {on(_,opts,cb){if(opts.table==='notifications') window.notify=cb;return this},subscribe(){return this}}}}),
      getTeamMembers:async()=>{throw Error('sem acesso à equipe')},
      getNotifications:async()=>{
        window.loads++;
        return [{id:window.team,team_id:window.team,recipient_id:'owner',title:'Alerta '+window.team,body:'Lead <teste>',entity_type:'stale_lead',entity_id:'abc',read_at:window.read.includes(window.team)?'now':null}];
      },
      markNotificationRead:async id=>window.read.push(id)
    };
    window.bell=Object.create(window.IbexUI.prototype);
    window.bell._state={get:()=>[]};
    window.bell._bindNotifications();
  });
  await page.addScriptTag({path:path.join(__dirname,'../js/realtime-features.js')});
  await page.waitForFunction(()=>document.querySelector('[data-notification-id="A"]'));
  await page.evaluate(()=>{for(let i=0;i<10;i++)window.notify()});
  await page.waitForFunction(()=>window.loads>1);
  assert.equal(await page.evaluate(()=>window.loads),2);
  await page.evaluate(()=>window.bell._renderNotifications());
  await page.click('#notifications-btn');
  assert.equal(await page.locator('[data-notification-id="A"]').count(),1);
  await page.click('#mark-all-read-btn');
  await page.waitForFunction(()=>window.read.length===1 && document.querySelector('#notif-badge').hidden);
  await page.evaluate(()=>{window.team='B';document.dispatchEvent(new CustomEvent('ibex:active-team-changed'));});
  await page.waitForFunction(()=>document.querySelector('[data-notification-id="B"]'));
  assert.equal(await page.locator('[data-notification-id="A"]').count(),0);
  if(!await page.locator('#notif-panel').isVisible()) await page.click('#notifications-btn');
  await page.click('[data-notification-id="B"]');
  await page.waitForURL('**/leads.html#lead-abc');
  assert.deepEqual(errors,[]);
});
