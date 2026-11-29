'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
test('Chromium shared lock across pages and persisted snapshot CAS',async()=>{
 const server=http.createServer((req,res)=>{if(req.url==='/fence.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,'archive-sync-fence.js')))}res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><script src="/fence.js"></script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),p=await ctx.newPage(),q=await ctx.newPage(),url='http://127.0.0.1:'+server.address().port;await Promise.all([p.goto(url),q.goto(url)]);
  await p.evaluate(()=>{window.pending=ArchiveSyncFence.run(navigator.locks,'a',()=>new Promise(r=>{window.release=r}));return true});await p.waitForFunction(()=>typeof window.release==='function');
  for(const uid of ['a','b',null])a.deepEqual(await q.evaluate(uid=>ArchiveSyncFence.run(navigator.locks,uid,()=>{throw Error('unexpected entry')}),uid),{busyOtherTab:true});
  await p.evaluate(()=>window.release('done'));a.equal(await p.evaluate(()=>window.pending),'done');a.equal(await q.evaluate(()=>ArchiveSyncFence.run(navigator.locks,null,()=>42)),42);
  await p.evaluate(()=>{window.pending=navigator.locks.request('gal-archive-safe-auto-sync-a',()=>new Promise(r=>{window.release=r}));return true});await p.waitForFunction(()=>typeof window.release==='function'); // old lock presence checked below
  await p.waitForFunction(async()=> (await navigator.locks.query()).held.some(x=>x.name==='gal-archive-safe-auto-sync-a'));
  a.deepEqual(await q.evaluate(()=>ArchiveSyncFence.run(navigator.locks,'a',()=>99)),{busyOtherTab:true});await p.close();
  await q.waitForFunction(async()=>!(await navigator.locks.query()).held.some(x=>x.name==='gal-archive-safe-auto-sync-a'));a.equal(await q.evaluate(()=>ArchiveSyncFence.run(navigator.locks,'a',()=>99)),99);
  const result=await q.evaluate(async()=>{
   const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-v6-sync-fence-test',1);q.onupgradeneeded=()=>q.result.createObjectStore('cycles',{keyPath:'id'});q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   const read=()=>new Promise((r,j)=>{const q=db.transaction('cycles').objectStore('cycles').get('c');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   const api=ArchiveSyncFence,old={id:'c',world:'w',messages:['native']},edit={...old,messages:['edited']},remote={...old,messages:['remote']};
   await api.comparePut(db,'cycles',old,undefined);await api.comparePut(db,'cycles',edit,old);
   let rejected=false,reason=null;try{await api.comparePut(db,'cycles',remote,old)}catch(e){reason={code:e.code??null,message:String(e.message||e)};rejected=e.code==='ARCHIVE_SYNC_SNAPSHOT_CONFLICT'&&reason.message.includes('本機資料已變更')}
   const preserved=JSON.stringify(await read())===JSON.stringify(edit);await api.comparePut(db,'cycles',remote,edit);const updated=JSON.stringify(await read())===JSON.stringify(remote);db.close();return {rejected,preserved,updated,reason}
  });a.deepEqual(result,{rejected:true,preserved:true,updated:true,reason:{code:'ARCHIVE_SYNC_SNAPSHOT_CONFLICT',message:'同步期間本機資料已變更，請重新核對'}});await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
