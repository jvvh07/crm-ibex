'use strict';
// Servidor temporário só em loopback, sem abrir o worker nem fazer login.
const path=require('node:path'), fs=require('node:fs'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const app=require(path.join(root,'backend/scraper-app')).createScraperApp();
const server=app.listen(0,'127.0.0.1',async()=>{
 try {
  const origin='http://127.0.0.1:'+server.address().port;
  const pages=fs.readdirSync(root).filter(x=>x.endsWith('.html'));
  for(const route of ['','utilitarios',...pages]){
    const r=await fetch(origin+'/'+route);
    assert.equal(r.status,200,route);
    assert.match(await r.text(),/<html/i);
  }
  for(const route of ['/rota-que-nao-existe','/.env','/backend/database.sqlite']){
    const r=await fetch(origin+route,{headers:{accept:'text/html'}});
    assert.equal(r.status,404,route);
    await r.text();
  }
  console.log('OK',pages.length,'paginas, raiz, utilitarios, 404 e arquivos privados');
 } catch (err) {console.error('Falha no smoke local',err.name,err.actual);process.exitCode=1}
 finally {app.locals.scraper?.jobs?.close?.();await app.locals.whatsapp?.close?.();server.close();}
});
