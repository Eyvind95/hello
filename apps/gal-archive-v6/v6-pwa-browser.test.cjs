'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
test('actual V6 transition worker removes legacy cache, never replays HTML or private bytes, retains IDB',async()=>{
 const prefix='/hello/apps/gal-archive/',server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://localhost').pathname;
  if(p===prefix+'sw.js'){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(__dirname,'../gal-archive/sw.js')))}
  if(p===prefix+'index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end('<!doctype html><title>AUTH_FIRST_ONLINE</title>')}
  if(p===prefix+'data.json'){res.setHeader('Content-Type','application/json');return res.end('{"synthetic":"PRIVATE_BYTES"}')}
  if(p===prefix+'asset.js'){res.setHeader('Content-Type','application/javascript');return res.end('/* NEW_ASSET */')}
  res.statusCode=404;res.end('NOT_FOUND')
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),p=await ctx.newPage(),base='http://127.0.0.1:'+server.address().port+prefix;
  await p.goto(base+'index.html');
  await p.evaluate(async()=>{
   const c=await caches.open('gal-archive-pwa-old-test');await c.put('index.html',new Response('<h1>OLD_UNSCOPED_PRIVATE</h1>',{headers:{'Content-Type':'text/html'}}));await c.put('asset.js',new Response('OLD_SCRIPT'));
   await caches.open('unrelated-fixture');localStorage.setItem('fixture-storage','preserve');
   const db=await new Promise((r,j)=>{const q=indexedDB.open('synthetic-pwa-idb',1);q.onupgradeneeded=()=>q.result.createObjectStore('rows');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=db.transaction('rows','readwrite');tx.objectStore('rows').add('keep','x');tx.oncomplete=r;tx.onabort=()=>j(tx.error)});db.close();
   await navigator.serviceWorker.register('sw.js',{scope:'./',updateViaCache:'none'});await navigator.serviceWorker.ready
  });
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  const handshake=await p.evaluate(()=>new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=e=>r(e.data);navigator.serviceWorker.controller.postMessage({type:'GAL_ARCHIVE_WORKER_VERSION'},[c.port2])}));
  a.equal(handshake.version,'gal-archive-v6-online-transition-33');a.equal(handshake.offlineShell,false);
  a.deepEqual(await p.evaluate(()=>caches.keys()),['unrelated-fixture']);
  a.equal(await p.evaluate(async()=> (await (await fetch('data.json')).json()).synthetic),'PRIVATE_BYTES');
  a.equal(await p.evaluate(async()=> (await fetch('missing.js')).status),404);
  a.deepEqual(await p.evaluate(()=>caches.keys()),['unrelated-fixture']);
  // Drop the actual origin server so fetch rejects in the worker, not just a mocked network API.
  await new Promise(r=>server.close(r));
  const offline=await p.evaluate(async()=>{const r=await fetch('asset.js?new');return {status:r.status,type:r.headers.get('content-type'),body:await r.text()}});
  a.equal(offline.status,503);a.match(offline.type,/text\/plain/);a.doesNotMatch(offline.body,/OLD_SCRIPT|OLD_UNSCOPED_PRIVATE/);
  const nav=await p.goto(base+'index.html?offline=1');a.equal(nav.status(),503);a.match(await p.locator('body').innerText(),/離線不開啟館藏/);a.doesNotMatch(await p.locator('body').innerText(),/OLD_UNSCOPED_PRIVATE/);
  const retained=await p.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('synthetic-pwa-idb',1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const value=await new Promise((r,j)=>{const q=db.transaction('rows').objectStore('rows').get('x');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return {value,storage:localStorage.getItem('fixture-storage')}});
  a.deepEqual(retained,{value:'keep',storage:'preserve'});await ctx.close()
 }finally{if(browser)await browser.close();if(server.listening)await new Promise(r=>server.close(r))}
});
