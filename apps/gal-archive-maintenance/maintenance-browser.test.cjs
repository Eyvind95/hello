'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),authTest=require('./gallery-auth-test.cjs');
const dir=__dirname,old='/hello/apps/gal-archive/',maintenance='/hello/apps/gal-archive-maintenance/';
const manifest=JSON.parse(fs.readFileSync(path.join(dir,'source-manifest.json'),'utf8'));
test('maintenance dependencies match pinned reviewed source Git blobs',()=>{
 for(const [name,hash] of Object.entries(manifest.files)){const bytes=fs.readFileSync(path.join(dir,name)),computed=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');a.equal(computed,hash,name)}
 const html=fs.readFileSync(path.join(dir,'preservation.html'),'utf8');a.doesNotMatch(html,/\.\/index\.html|firebase-firestore|firebase-storage/);a.match(html,/SAME-ORIGIN MAINTENANCE/)
});
test('actual maintenance page reads original same-origin IDB outside old worker, preserves and migrates only with matching claim',async()=>{
 const allowed=new Set(['preservation.html','preservation-ui.js','gallery-auth.js','v6-account-local.js','v6.css']);
 const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  if(p===old+'sw.js'){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(dir,'../gal-archive/sw.js')))}
  if(p.startsWith(maintenance)){
   const n=p.slice(maintenance.length);if(!allowed.has(n)){res.statusCode=404;return res.end('not found')}
   res.setHeader('Content-Type',n.endsWith('.js')?'application/javascript':n.endsWith('.css')?'text/css':'text/html; charset=utf-8');return res.end(fs.readFileSync(path.join(dir,n)))
  }
  // The real V5 worker precache receives synthetic static fixtures only.
  if(p.startsWith(old)||p.startsWith('/hello/apps/ledger/')){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>SYNTHETIC OLD ARCHIVE</title>')}
  res.statusCode=404;res.end('not found')
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),p=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],external=[];
  p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(!authTest.allowed(r.url(),origin)&&!r.url().startsWith('blob:'+origin+'/'))external.push(r.url())});await authTest.install(p,origin);
  await p.goto(origin+old+'index.html');
  await p.evaluate(async()=>{
   const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onupgradeneeded=()=>{q.result.createObjectStore('cycles',{keyPath:'id'});q.result.createObjectStore('worlds',{keyPath:'id'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=db.transaction('cycles','readwrite');tx.objectStore('cycles').add({id:'original',title:'SYNTHETIC_OLD',world:'sentinel',opening:'private synthetic fixture'});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});db.close();
   await navigator.serviceWorker.register('sw.js',{scope:'./'});await navigator.serviceWorker.ready
  });await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await p.addInitScript(()=>{
   window.__opens=[];window.__claim=false;window.__hash=null;const open=indexedDB.open.bind(indexedDB);indexedDB.open=(...args)=>{__opens.push(args[0]);return open(...args)};
   window.showDirectoryPicker=async({mode})=>{const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('synthetic-maintenance',{create:true});return mode==='readwrite'?dir:dir.getDirectoryHandle(sessionStorage.getItem('saved-folder'))};
  });
  await p.goto(origin+maintenance+'preservation.html');a.equal(await p.evaluate(()=>!!navigator.serviceWorker.controller),false);a.equal(await p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration(location.href))),false);
  await authTest.login(p,['gal-reincarnation-archive']);a.deepEqual(await p.evaluate(()=>__opens),[]);
  await p.locator('#checkOperator').click();await p.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('未獲專用授權'));a.deepEqual(await p.evaluate(()=>__opens),[]);
  await p.evaluate(()=>{firebase.auth().currentUser.getIdTokenResult=async()=>({claims:{galArchiveLegacyPreserve:__claim,galArchiveLegacyMigrationSha256:__hash}});window.__claim=true});
  await p.locator('#checkOperator').click();await p.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('專用操作授權已核對'));
  await p.locator('#freeze').check();await p.locator('#capacityProbe').click();await p.waitForFunction(()=>!document.querySelector('#capacityProbe').disabled&&document.querySelector('#status')?.textContent.includes('唯讀容量清查完成'));
  const probe=JSON.parse(await p.locator('#result').textContent());a.equal(probe.origin,origin);a.equal(probe.rows,1);a.equal(probe.backupCreated,false);a.equal(probe.migrationAllowed,false);
  a.deepEqual((await p.evaluate(()=>indexedDB.databases())).map(v=>v.name),['gal-reincarnation-archive']);
  await p.locator('#privateFolder').check();await p.locator('#preserve').click();await p.waitForFunction(()=>!document.querySelector('#preserve').disabled&&document.querySelector('#status')?.textContent.includes('檔案保全與回讀完成'));
  const backup=JSON.parse(await p.locator('#result').textContent());a.equal(backup.rows,1);a.equal(backup.fileReadbackVerified,true);
  await p.evaluate(name=>sessionStorage.setItem('saved-folder',name),backup.name);await p.locator('#manifestHash').fill(backup.manifestSha256);
  await p.locator('#verify').click();await p.waitForFunction(()=>!document.querySelector('#verify').disabled&&document.querySelector('#status')?.textContent.includes('離線核對完成'));
  for(const id of ['migrationOwner','migrationFreeze','migrationBackup'])await p.locator('#'+id).check();
  await p.locator('#migrationPreflight').click();await p.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('未獲此備份'));
  a.equal(await p.locator('#migrationApply').isDisabled(),true);
  await p.evaluate(h=>window.__hash=h,backup.manifestSha256);
  await p.locator('#migrationPreflight').click();await p.waitForFunction(()=>!document.querySelector('#migrationApply').disabled);
  const plan=JSON.parse(await p.locator('#result').textContent());a.equal(plan.recordsWritten,0);a.equal(plan.targetRows,1);
  p.once('dialog',d=>d.accept());await p.locator('#migrationApply').click();await p.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('本機遷移及全部回讀完成'));
  const receipt=JSON.parse(await p.locator('#result').textContent());a.equal(receipt.complete,true);a.equal(receipt.added,1);a.equal(receipt.legacyDeleted,false);
  const expected={id:'original',title:'SYNTHETIC_OLD',world:'sentinel',opening:'private synthetic fixture'};
  a.deepEqual(await p.evaluate(async()=> (await GalArchiveV6GalleryAuth.capture().execute('cycles',[{store:'cycles',type:'all'}]))[0]),[expected]);
  const original=await p.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const rows=await new Promise((r,j)=>{const q=db.transaction('cycles').objectStore('cycles').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return rows});a.deepEqual(original,[expected]);
  await authTest.switchTo(p,'test-B');a.deepEqual(await p.evaluate(async()=> (await GalArchiveV6GalleryAuth.capture().execute('cycles',[{store:'cycles',type:'all'}]))[0]),[]);a.doesNotMatch(await p.locator('main').textContent(),/SYNTHETIC_OLD|private synthetic fixture/);
  a.deepEqual(errors,[]);a.deepEqual(external,[]);await ctx.close()
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});

test('normal account audit UI counts 19 tables, clears on logout and returns to original owner without record writes',async()=>{
 const allowed=new Set(['account-audit.html','account-audit.js','gallery-auth.js','v6-account-local.js','v6.css']);
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,n=p.slice(maintenance.length);
 if(!p.startsWith(maintenance)||!allowed.has(n)){res.statusCode=404;return res.end('not found')}
 res.setHeader('Content-Type',n.endsWith('.js')?'application/javascript':n.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(dir,n)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),p=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[];
  p.on('pageerror',e=>errors.push(String(e)));await authTest.install(p,origin);
  await p.goto(origin+maintenance+'account-audit.html');await p.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('未登入不開啟'));
  a.equal(await p.locator('main').isVisible(),false);a.deepEqual(await p.evaluate(()=>indexedDB.databases()),[]);
  // Seed only synthetic A rows through a test fixture, before opening normal lease.
  const expected=await p.evaluate(async()=>{
   const api=GalArchiveV6AccountLocal,c=api.create({idb:indexedDB,currentUid:()=> 'test-A',onClear:()=>{}}),t=c.select('test-A');
   const values={cycles:{cycles:25,worlds:3},handovers:{threads:7,entries:16,deletes:1},snapshots:{snapshots:69}},tables=[];
   for(const [zone,schema] of Object.entries(api.schemas)){
    for(const [store,key] of Object.entries(schema)){
     const n=values[zone]?.[store]||0;tables.push({table:zone+'/'+store,rows:n});
     if(n)await c.execute(t,zone,Array.from({length:n},(_,i)=>({store,type:'add',value:{[key]:'row-'+i,text:'SYNTHETIC_PRIVATE_BODY'}})))
    }
   }
   c.dispose();return tables
  });
  await p.addInitScript(()=>{
   window.__auditOps=[];const tx=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(stores,mode,...rest){__auditOps.push({name:this.name,mode:mode||'readonly'});return tx.call(this,stores,mode,...rest)};
   for(const method of ['add','put','delete','clear','get','getAll','getAllKeys']){
    const original=IDBObjectStore.prototype[method];IDBObjectStore.prototype[method]=function(...args){throw Error('audit attempted '+method)}
   }
  });
  await p.reload();await authTest.login(p,(await p.evaluate(()=>indexedDB.databases())).map(x=>x.name));await p.waitForFunction(()=>document.querySelector('#auditTotal')?.textContent==='121');
  a.equal(await p.locator('#auditRows tr').count(),19);a.doesNotMatch(await p.locator('main').textContent(),/SYNTHETIC_PRIVATE_BODY/);
  const readReceipt=async()=>{const download=p.waitForEvent('download');await p.locator('#auditDownload').click();return JSON.parse(fs.readFileSync(await (await download).path(),'utf8'))};
  const first=await readReceipt();a.deepEqual(first.tables,expected);a.equal(first.recordsWritten,0);a.equal(first.contentVerified,false);a.doesNotMatch(JSON.stringify(first),/test-A|example.invalid|SYNTHETIC_PRIVATE_BODY|row-0/);
  a.ok((await p.evaluate(()=>__auditOps)).every(x=>x.mode==='readonly'&&x.name.startsWith('gal-archive-v6-account:test-A:')));
  const nav=p.waitForEvent('framenavigated',f=>f===p.mainFrame());await p.locator('#galleryLogout').click();await nav;
  await p.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('未登入不開啟'));a.equal(await p.locator('main').isVisible(),false);a.equal(await p.locator('#auditRows tr').count(),0);a.equal(await p.locator('#auditDownload').isDisabled(),true);
  await p.evaluate(()=>__galleryEmit('test-B'));await authTest.ready(p,'test-B');await p.waitForFunction(()=>document.querySelector('#auditTotal')?.textContent==='0');
  const second=await readReceipt();a.equal(second.totalRows,0);a.ok(second.tables.every(x=>x.rows===0));a.ok((await p.evaluate(()=>__auditOps)).every(x=>x.mode==='readonly'&&x.name.startsWith('gal-archive-v6-account:test-B:')));
  await authTest.switchTo(p,'test-A');await p.waitForFunction(()=>document.querySelector('#auditTotal')?.textContent==='121');a.deepEqual((await readReceipt()).tables,expected);
  a.deepEqual(errors,[]);await ctx.close()
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
