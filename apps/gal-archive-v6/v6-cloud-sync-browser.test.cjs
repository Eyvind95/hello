'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),core=require('./v6-cloud-generation.js'),service=require('./v6-cloud-service.cjs'),fence=require('../gal-archive/archive-sync-fence.js');
test('two independent Chromium profiles with actual scoped IndexedDB, verified cloud transport, baseline and snapshots',async()=>{
 const accounts=new Map();
 const handler=service.createService({adapterForUid:uid=>{
  if(!accounts.has(uid))accounts.set(uid,{p:new Map(),g:new Map()});
  const {p,g}=accounts.get(uid),key=(c,v)=>c+'/'+v;
  return {readPointer:async c=>structuredClone(p.get(c)??null),readParts:async(c,v)=>structuredClone(g.get(key(c,v))??[]),createPart:async(c,v,part)=>{const k=key(c,v),rows=g.get(k)||[];if(rows.some(x=>x.index===part.index))throw Error('immutable');rows.push(structuredClone(part));g.set(k,rows)},comparePublish:async(c,old,next)=>{
   if(JSON.stringify(p.get(c)??null)!==JSON.stringify(old))return false;
   const body=await core.hydrate(next,g.get(key(c,next.generation))||[],c);
   if(old)fence.assertPreserves(await core.hydrate(old,g.get(key(c,old.generation)),c),body);
   p.set(c,structuredClone(next));return true
  }}
 }});
 const scripts={'/account.js':'v6-account-local.js','/generation.js':'v6-cloud-generation.js','/transport.js':'v6-cloud-transport.js','/sync.js':'v6-cloud-sync.js','/fence.js':'../gal-archive/archive-sync-fence.js'};
 // Synthetic auth header is strictly a test harness, NOT a deployment route.
 const server=http.createServer(async(req,res)=>{
  if(req.url==='/rpc'&&req.method==='POST'){
   try{const parts=[];for await(const b of req)parts.push(b);const data=JSON.parse(Buffer.concat(parts).toString()),uid=req.headers['x-synthetic-uid'];const result=await handler({auth:{uid,token:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'google.com'}}},data});res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({data:result}))}
   catch(e){res.statusCode=400;res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({error:String(e.message||e)}))}
  }
  if(scripts[req.url]){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(__dirname,scripts[req.url])))}
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><meta charset="utf-8">'+Object.keys(scripts).map(x=>'<script src="'+x+'"></script>').join(''))
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const ctxA=await browser.newContext(),ctxB=await browser.newContext(),A=await ctxA.newPage(),B=await ctxB.newPage(),url='http://127.0.0.1:'+server.address().port;
  async function start(p,uid){await p.goto(url);await p.evaluate(uid=>{
   window.uid=uid;const api=GalArchiveV6AccountLocal,c=api.create({idb:indexedDB,currentUid:()=>window.uid,onClear:()=>{}}),token=c.select(uid);
   const lease={uid,guard:()=>c.assertActive(token),execute:(z,o)=>c.execute(token,z,o),atomicUpdate:(z,r,f)=>c.atomicUpdate(token,z,r,f)};
   const adapter=GalArchiveV6CloudTransport.create({lease,currentUid:()=>window.uid,call:async data=>{const r=await fetch('/rpc',{method:'POST',headers:{'Content-Type':'application/json','x-synthetic-uid':window.uid},body:JSON.stringify(data)});const out=await r.json();if(!r.ok)throw Error(out.error);return out}});
   const baseline=GalArchiveV6CloudSync.baselineStore(localStorage,uid);
   window.dev={lease,baseline,client:GalArchiveV6CloudSync.create({lease,adapter,baseline,assertPreserves:ArchiveSyncFence.assertPreserves,worldAllowed:w=>w==='world'}),dispose:()=>c.dispose()}
  },uid)}
  await start(A,'owner-test');await start(B,'owner-test');
  const row=(n,text)=>({id:'cycle',world:'world',title:'SYNTHETIC_CYCLE',updatedAt:'2026-11-29T00:00:0'+n+'Z',messages:[{id:'one',role:'me',text}],pilotMessages:[{id:'predecessor-v6:one',text:'preserved'}]});
  const save=(p,r)=>p.evaluate(r=>dev.lease.execute('cycles',[{store:'cycles',type:'put',value:r}]),r);
  const get=p=>p.evaluate(async()=> (await dev.lease.execute('cycles',[{store:'cycles',type:'get',key:'cycle'}]))[0]);
  const sync=(p,expected)=>p.evaluate(async expected=>{const plan=await dev.client.prepare('cycle');if(plan.choice!==expected)throw Error('expected '+expected+' got '+plan.choice);return dev.client.apply(plan.token,{confirmed:true})},expected);
  const first=row(1,'first');await save(A,first);a.equal(await get(B),undefined);
  a.equal((await sync(A,'push-new')).cloudCommitted,true);a.equal((await sync(B,'pull-new')).localCommitted,true);a.deepEqual(await get(B),first);
  const next=row(2,'A update');await save(A,next);await sync(A,'push-update');
  const pull=await sync(B,'pull-update');a.ok(pull.snapshotId);a.deepEqual(await get(B),next);
  a.deepEqual(await B.evaluate(async id=>(await dev.lease.execute('snapshots',[{store:'snapshots',type:'get',key:id}]))[0].cycle,pull.snapshotId),first);
  // Reload a separate profile: the baseline survives, but local private rows remain scoped.
  await start(B,'owner-test');a.equal((await B.evaluate(()=>dev.baseline.get('cycle'))),await core.recordDigest(next));
  await save(A,row(3,'A edit'));await save(B,row(4,'B edit'));await sync(A,'push-update');
  await a.rejects(sync(B,'conflict'),/禁止/);a.deepEqual(await get(B),row(4,'B edit'));
  await B.evaluate(()=>dev.lease.execute('cycles',[{store:'cycles',type:'delete',key:'cycle'}]));await a.rejects(sync(B,'conflict'),/禁止/);a.equal(await get(B),undefined);
  // A different Google UID on the same profile has separate local and remote stores.
  await start(B,'owner-other');a.equal(await get(B),undefined);a.equal(await B.evaluate(()=>dev.baseline.get('cycle')),null);
  a.equal(await B.evaluate(async()=> (await dev.client.prepare('cycle')).choice),'empty');
  // Stale UI cannot send another account's request after the auth observer changes.
  await A.evaluate(()=>{window.uid='owner-other'});await a.rejects(sync(A,'push-update'),/帳號|工作階段|身分/);
  a.ok(!accounts.get('owner-other')?.p.size);await ctxA.close();await ctxB.close()
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
