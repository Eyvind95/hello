'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
test('Chromium account-scoped databases, all gallery namespaces, logout and stale operations',async()=>{
 const server=http.createServer((req,res)=>{if(req.url==='/account.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,'v6-account-local.js')))}res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><div id="view"></div><script src="/account.js"></script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto('http://127.0.0.1:'+server.address().port);
 const result=await p.evaluate(async()=>{
  const api=GalArchiveV6AccountLocal,check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),view=document.querySelector('#view'),refuse=async f=>{try{await f()}catch(e){return true}throw Error('expected refusal')};
  // Create a legacy database with data. The new controller must never open it.
  const legacy=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onupgradeneeded=()=>{q.result.createObjectStore('cycles',{keyPath:'id'});q.result.createObjectStore('worlds',{keyPath:'id'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  await new Promise((r,j)=>{const t=legacy.transaction('cycles','readwrite');t.objectStore('cycles').add({id:'legacy',text:'keep'});t.oncomplete=r;t.onabort=()=>j(t.error)});
  let uid=null,clears=0;const opened=[],idb={open(...args){opened.push(args[0]);return indexedDB.open(...args)}},c=api.create({idb,currentUid:()=>uid,onClear:()=>{view.replaceChildren();clears++}});
  check(c.select(null)===null&&opened.length===0,'anonymous store opened');
  uid='owner-A';const x=c.select(uid);let zones=0;
  for(const [zone,schema] of Object.entries(api.schemas)){
   const ops=Object.entries(schema).map(([store,key])=>({store,type:'add',value:{[key]:'same',text:'A-'+zone}}));
   await c.execute(x,zone,ops);const all=await c.execute(x,zone,Object.keys(schema).map(store=>({store,type:'all'})));check(all.every(rows=>rows.length===1&&rows[0].text==='A-'+zone),'A write');zones++;
  }
  c.render(x,()=>{view.textContent='private A'});uid='owner-B';const y=c.select(uid);check(view.textContent==='','old view remained');
  await refuse(()=>c.execute(x,'cycles',[{store:'cycles',type:'all'}]));await refuse(()=>c.render(x,()=>view.textContent='stale'));
  for(const [zone,schema] of Object.entries(api.schemas)){const all=await c.execute(y,zone,Object.keys(schema).map(store=>({store,type:'all'})));check(all.every(rows=>rows.length===0),'new account not empty '+zone)}
  await c.execute(y,'cycles',[{store:'cycles',type:'add',value:{id:'same',text:'B'}}]);
  // Auth changes before notification: the live UID is checked independently.
  uid='owner-A';await refuse(()=>c.execute(y,'cycles',[{store:'cycles',type:'all'}]));
  const z=c.select(uid);check((await c.execute(z,'cycles',[{store:'cycles',type:'get',key:'same'}]))[0].text==='A-cycles','A lost');
  // Multiple ops are atomic on key collision.
  await refuse(()=>c.execute(z,'cycles',[{store:'cycles',type:'add',value:{id:'new',text:'new'}},{store:'cycles',type:'add',value:{id:'same'}}]));
  check((await c.execute(z,'cycles',[{store:'cycles',type:'all'}]))[0].length===1,'partial transaction');
  // Revoke while a write transaction has queued its first real request.
  const originalPut=IDBObjectStore.prototype.put;let injected=false;
  IDBObjectStore.prototype.put=function(...args){const req=originalPut.apply(this,args);if(!injected&&this.name==='cycles'){injected=true;uid=null;c.select(null)}return req};
  try{await refuse(()=>c.execute(z,'cycles',[{store:'cycles',type:'put',value:{id:'same',text:'stale write'}}]))}finally{IDBObjectStore.prototype.put=originalPut}
  check(injected,'did not reach actual write');uid='owner-A';const restored=c.select(uid);check((await c.execute(restored,'cycles',[{store:'cycles',type:'get',key:'same'}]))[0].text==='A-cycles','revoked transaction committed');
  // Pending first open races with an auth change. No late result can render.
  uid='owner-C';const u=c.select(uid),pending=c.execute(u,'cycles',[{store:'cycles',type:'add',value:{id:'late',text:'C'}}]);uid=null;c.select(null);await refuse(()=>pending);await refuse(()=>c.render(u,()=>view.textContent='late'));check(view.textContent==='','logout exposed view');
  uid='owner-B';const v=c.select(uid);check((await c.execute(v,'cycles',[{store:'cycles',type:'get',key:'same'}]))[0].text==='B','B lost');
  const old=await new Promise((r,j)=>{const q=legacy.transaction('cycles').objectStore('cycles').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});check(eq(old,[{id:'legacy',text:'keep'}]),'legacy changed');check(!opened.includes('gal-reincarnation-archive'),'legacy opened by controller');legacy.close();
  await refuse(()=>c.execute(v,'unknown',[{store:'cycles',type:'all'}]));c.dispose();await refuse(()=>c.execute(v,'cycles',[{store:'cycles',type:'all'}]));return {zones,legacyPreserved:true,clears,uniqueNames:new Set(opened).size};
 });a.equal(result.zones,9);a.equal(result.legacyPreserved,true);a.ok(result.clears>=7);a.ok(result.uniqueNames>=18);a.deepEqual(errors,[]);await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
