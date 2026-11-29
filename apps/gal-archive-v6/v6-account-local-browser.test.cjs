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

  // Real IDB read/merge/write, multi-store commit, CAS, no-op, invalid plan and rollback.
  const reads=[{store:'cycles',type:'get',key:'same'},{store:'worlds',type:'get',key:'same'}];
  const merged=await c.atomicUpdate(z,'cycles',reads,([cycle,w])=>({writes:[{store:'cycles',type:'put',value:{...cycle,extra:'kept'}},{store:'worlds',type:'put',value:{...w,extra:'kept'}}],result:cycle.text}));
  check(merged.changed&&merged.result==='A-cycles','atomic merge failed');
  const after=await c.execute(z,'cycles',reads);check(after.every(x=>x.extra==='kept'),'multi-store merge lost');
  const noop=await c.atomicUpdate(z,'cycles',reads,()=>({writes:[],result:'unchanged'}));check(!noop.changed&&noop.result==='unchanged','no-op');
  await refuse(()=>c.atomicUpdate(z,'cycles',reads,()=>{throw Error('CAS conflict')}));
  await refuse(()=>c.atomicUpdate(z,'cycles',reads,()=>({writes:[{store:'cycles',type:'put',value:{id:'same',text:'bad'}},{store:'worlds',type:'add',value:{id:'same'}}]})));
  await refuse(()=>c.atomicUpdate(z,'cycles',reads,()=>({writes:[{store:'cycles',type:'put',value:{id:'same',text:'bad'}},{store:'invalid',type:'put',value:{id:'bad'}}]})));
  await refuse(()=>c.atomicUpdate(z,'cycles',reads,()=>({then(){},writes:[]})));
  check(eq(await c.execute(z,'cycles',reads),after),'failed atomic update changed data');
  // Two connections cannot both succeed from the same previous value.
  const second=api.create({idb,currentUid:()=>uid,onClear:()=>{}}),other=second.select(uid);
  const increment=([cycle])=>{check(cycle.extra==='kept','CAS conflict');return {writes:[{store:'cycles',type:'put',value:{...cycle,extra:'updated'}}]}};
  const race=await Promise.allSettled([c.atomicUpdate(z,'cycles',reads,increment),second.atomicUpdate(other,'cycles',reads,increment)]);
  check(race.filter(x=>x.status==='fulfilled').length===1,'CAS race');second.dispose();
  const actual=await c.execute(z,'cycles',reads);check(actual[0].extra==='updated','CAS did not persist');
  // Revocation inside planner must stop all writes.
  await refuse(()=>c.atomicUpdate(z,'cycles',reads,()=>{uid=null;c.select(null);return {writes:[{store:'cycles',type:'put',value:{id:'same',text:'bad'}}]}}));
  uid='owner-A';const resumed=c.select(uid);check(eq(await c.execute(resumed,'cycles',reads),actual),'revoked planner wrote');
  // Revoke while a write transaction has queued its first real request.
  const originalPut=IDBObjectStore.prototype.put;let injected=false;
  IDBObjectStore.prototype.put=function(...args){const req=originalPut.apply(this,args);if(!injected&&this.name==='cycles'){injected=true;uid=null;c.select(null)}return req};
  try{await refuse(()=>c.atomicUpdate(resumed,'cycles',[{store:'cycles',type:'get',key:'same'}],()=>({writes:[{store:'cycles',type:'put',value:{id:'same',text:'stale write'}}]})))}finally{IDBObjectStore.prototype.put=originalPut}
  check(injected,'did not reach actual write');uid='owner-A';const restored=c.select(uid);check((await c.execute(restored,'cycles',[{store:'cycles',type:'get',key:'same'}]))[0].text==='A-cycles','revoked transaction committed');
  // Pending first open races with an auth change. No late result can render.
  uid='owner-C';const u=c.select(uid),pending=c.execute(u,'cycles',[{store:'cycles',type:'add',value:{id:'late',text:'C'}}]);uid=null;c.select(null);await refuse(()=>pending);await refuse(()=>c.render(u,()=>view.textContent='late'));check(view.textContent==='','logout exposed view');
  uid='owner-B';const v=c.select(uid);check((await c.execute(v,'cycles',[{store:'cycles',type:'get',key:'same'}]))[0].text==='B','B lost');
  const old=await new Promise((r,j)=>{const q=legacy.transaction('cycles').objectStore('cycles').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});check(eq(old,[{id:'legacy',text:'keep'}]),'legacy changed');check(!opened.includes('gal-reincarnation-archive'),'legacy opened by controller');legacy.close();
  await refuse(()=>c.execute(v,'unknown',[{store:'cycles',type:'all'}]));c.dispose();await refuse(()=>c.execute(v,'cycles',[{store:'cycles',type:'all'}]));
  // Auth lifecycle and immutable canonical lease. No initial auth means no store read.
  uid=null;let ready=[],errors=[],openedAt=opened.length;
  view.textContent='previous session';
  const lifecycle=api.createLifecycle({idb,currentUid:()=>uid,onClear:()=>{view.replaceChildren()},onReady:(handle,data)=>{ready.push(handle.uid);view.textContent=data.cycles.map(x=>x.text).join(',')},onError:e=>errors.push(String(e))});
  await refuse(()=>lifecycle.capture());check(opened.length===openedAt&&view.textContent==='','auth pending opened a store or exposed old view');
  uid='owner-A';const la=await lifecycle.observe(uid),ca=api.canonical(la,{mergeCycle:(next,prior)=>{if(prior?.extra)next.extra=prior.extra}});
  check(view.textContent==='A-cycles','A startup');check(await lifecycle.observe(uid)===la,'duplicate auth notification replaced lease');
  await ca.operation('readwrite',{type:'put',item:{id:'same',text:'A-edited'}});
  let ss=await ca.snapshot();check(ss.cycles[0].extra==='updated','canonical merge discarded old field');
  await ca.comparePut('cycles',{...ss.cycles[0],text:'A-CAS'},ss.cycles[0]);await refuse(()=>ca.comparePut('cycles',{...ss.cycles[0],text:'stale'},ss.cycles[0]));
  await ca.updateCycle('same',latest=>({record:{...latest,text:'A-final'},result:1}));
  await ca.importBatch([{id:'new',text:'A-import'}],[{id:'world-new',text:'A-world'}]);ss=await ca.snapshot();
  check(ss.cycles.length===2&&ss.worlds.length===2,'multi-store import');await refuse(()=>ca.importBatch([{id:'dup'},{id:'dup'}],[]));
  // A delayed callback keeps its captured A lease; it cannot use the newly active B database.
  const delayed=()=>ca.operation('readwrite',{type:'put',item:{id:'same',text:'A-stale'}});
  uid='owner-B';await refuse(()=>lifecycle.capture());const switching=lifecycle.observe(uid);check(view.textContent==='','switch did not synchronously clear');await refuse(()=>lifecycle.capture());
  const lb=await switching,cb=api.canonical(lb,{mergeCycle:()=>{}});await refuse(delayed);check(view.textContent==='B'&&(await cb.snapshot()).cycles[0].text==='B','stale A callback touched B');
  uid='new-owner';const pendingNew=lifecycle.observe(uid);uid=null;await lifecycle.observe(null);await refuse(()=>pendingNew);check(view.textContent===''&&!ready.includes('new-owner'),'late login rendered');
  uid='new-owner';const fresh=await lifecycle.observe(uid),cf=api.canonical(fresh,{mergeCycle:()=>{}});const empty=await cf.snapshot();check(!empty.cycles.length&&!empty.worlds.length,'new account not empty');
  lifecycle.lock();await refuse(()=>cf.snapshot());check(view.textContent==='','lock leaked');uid='owner-A';const finalLease=await lifecycle.observe(uid);check((await api.canonical(finalLease,{mergeCycle:()=>{}}).snapshot()).cycles.some(x=>x.text==='A-final'),'A history lost');
  // Handover creation + file/text append uses atomic thread/entry counts and fixed lease.
  const hand=api.handovers(finalLease),th={id:'thread-A',worldId:'sentinel',title:'A private handover',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
  await hand.createThread(th);await refuse(()=>hand.createThread(th));
  const attachment={id:'file-A',threadId:th.id,kind:'file',name:'a.pdf',size:4,blob:new Blob(['test'],{type:'application/pdf'})},note={id:'note-A',threadId:th.id,kind:'note',text:'A note'};
  await Promise.all([hand.append('sentinel',th.id,[attachment]),hand.append('sentinel',th.id,[note])]);
  let hs=await hand.snapshot('sentinel');check(hs.threads[0].fileCount===1&&hs.threads[0].noteCount===1&&hs.entries.length===2,'handover counts lost');
  check(await hs.entries.find(x=>x.id==='file-A').blob.text()==='test','handover blob mismatch');
  await refuse(()=>hand.append('sentinel',th.id,[{...note,id:'new-note'},attachment]));check((await hand.snapshot('sentinel')).entries.length===2,'partial handover batch');
  await refuse(()=>hand.append('other-world',th.id,[{...note,id:'wrong-world'}]));
  await hand.append('sentinel',th.id,[{...note,id:'self-A',kind:'self-review'}]);await refuse(()=>hand.append('sentinel',th.id,[{...note,id:'self-B',kind:'self-review'}]));
  await hand.addSharedReview('sentinel',{...note,id:'shared-A',kind:'review',threadId:hand.sharedReviewId('sentinel')});
  hs=await hand.snapshot('sentinel');check(hs.entries.length===4&&hs.threads[0].selfReviewCount===1,'handover shared/self count');
  const oldReview=hs.entries.find(e=>e.id==='shared-A'),oldThread=hs.threads[0];
  const outcomes=await Promise.allSettled(['revision A','revision B'].map(text=>hand.editReview('sentinel',oldReview,{reviewer:'fixture reviewer',text})));
  check(outcomes.filter(r=>r.status==='fulfilled').length===1,'handover review CAS');
  const editedReview=(await hand.snapshot('sentinel')).entries.find(e=>e.id==='shared-A');
  check(editedReview.threadId===oldReview.threadId&&editedReview.id===oldReview.id&&editedReview.text.startsWith('revision '),'review identity changed');
  await refuse(()=>hand.editReview('other-world',editedReview,{reviewer:'fixture reviewer',text:'wrong world'}));
  await hand.editThread('sentinel',oldThread,{title:'A renamed'});
  await refuse(()=>hand.editThread('sentinel',oldThread,{title:'stale title'}));
  check((await hand.snapshot('sentinel')).threads[0].fileCount===1,'rename lost count');
  uid='owner-B';const bHand=api.handovers(await lifecycle.observe(uid));check((await bHand.snapshot('sentinel')).entries.length===0,'B handover leak');await refuse(()=>hand.snapshot('sentinel'));await refuse(()=>hand.append('sentinel',th.id,[{...note,id:'late-A'}]));
  uid='owner-A';const restoredHand=api.handovers(await lifecycle.observe(uid));check((await restoredHand.snapshot('sentinel')).entries.length===4,'A handover lost');
  // Separate synthetic deletion fixture: preserve legacy per-thread peer reviews.
  {
   const hd=restoredHand,thread={...th,id:'delete-fixture',title:'delete fixture'};
   await hd.createThread(thread);await hd.append('sentinel',thread.id,[{...note,id:'delete-note',threadId:thread.id},{...note,id:'legacy-peer',threadId:thread.id,kind:'review',reviewer:'peer'}]);
   const before=await hd.snapshot('sentinel'),row=before.threads.find(x=>x.id===thread.id),items=before.entries.filter(x=>x.threadId===thread.id);
   await refuse(()=>hd.removeThread('other-world',row,items));await refuse(()=>hd.removeThread('sentinel',row,items.slice(1)));
   await hd.removeEntry('sentinel',items.find(x=>x.id==='delete-note'));await refuse(()=>hd.removeEntry('sentinel',items.find(x=>x.id==='delete-note')));
   await refuse(()=>hd.removeThread('sentinel',row,items));
   const latest=await hd.snapshot('sentinel'),current=latest.threads.find(x=>x.id===thread.id),remaining=latest.entries.filter(x=>x.threadId===thread.id);
   check(current.noteCount===0&&current.reviewCount===1,'delete counters');
   const deleted=await hd.removeThread('sentinel',current,remaining),after=await hd.snapshot('sentinel');
   check(deleted.preserved===1&&deleted.removed===0&&!after.threads.some(x=>x.id===thread.id)&&after.entries.some(x=>x.id==='legacy-peer'&&x.threadId===hd.sharedReviewId('sentinel')),'delete peer preservation');
   check(after.deletes.some(x=>x.id==='thread:delete-fixture')&&after.deletes.some(x=>x.id==='entry:delete-note')&&!after.deletes.some(x=>x.id==='entry:legacy-peer'),'tombstone semantics');
   await refuse(()=>hd.createThread(thread));
   await refuse(()=>hd.removeThread('sentinel',current,remaining));
  }
  // Explicit migration inventory counts only, does not create, upgrade, claim or read payloads.
  const invArgs={idb:{...idb,databases:()=>indexedDB.databases()},lease:lifecycle.capture(),expectedOwnerUid:'owner-A',confirm:'READ-ONLY-LEGACY-INVENTORY'};
  const beforeInventory=await indexedDB.databases();
  await refuse(()=>api.inventoryLegacy({...invArgs,expectedOwnerUid:'owner-B'}));
  await refuse(()=>api.inventoryLegacy({...invArgs,confirm:''}));
  const inventory=await api.inventoryLegacy(invArgs);
  check(inventory.databases.length===9&&!inventory.backupCreated&&!inventory.ownershipProven&&!inventory.migrationAllowed,'inventory claimed ownership');
  const legacyInfo=inventory.databases.find(x=>x.name==='gal-reincarnation-archive');
  check(legacyInfo.state==='inventoried'&&legacyInfo.version===2&&legacyInfo.stores.find(x=>x.name==='cycles').count===1,'legacy count');
  check(eq((await indexedDB.databases()).sort((a,b)=>a.name.localeCompare(b.name)),beforeInventory.sort((a,b)=>a.name.localeCompare(b.name))),'inventory created or upgraded DB');
  uid='owner-B';await lifecycle.observe(uid);await refuse(()=>api.inventoryLegacy(invArgs));
  uid='owner-A';await lifecycle.observe(uid);
  // Seed a separate synthetic legacy handover with binary and structured-clone values.
  const oldHand=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-handovers-v1',3);q.onupgradeneeded=()=>{q.result.createObjectStore('threads',{keyPath:'id'});const st=q.result.createObjectStore('entries',{keyPath:'id'});st.createIndex('threadId','threadId');q.result.createObjectStore('deletes',{keyPath:'id'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  const graph={id:'old-file',threadId:'old-thread',kind:'file',blob:new File(['raw bytes'],'a.pdf',{type:'application/pdf',lastModified:123}),date:new Date(12345),missing:undefined,view:new Uint16Array([1,65535]),map:new Map([['x',3]]),sparse:[,null]};graph.self=graph;
  await new Promise((r,j)=>{const tx=oldHand.transaction(['threads','entries'],'readwrite');tx.objectStore('threads').add({id:'old-thread'});tx.objectStore('entries').add(graph);tx.oncomplete=r;tx.onabort=()=>j(tx.error)});oldHand.close();
  const preserveArgs={idb:{...idb,databases:()=>indexedDB.databases()},lease:lifecycle.capture(),expectedOwnerUid:'owner-A',confirm:'READ-ONLY-LEGACY-PRESERVE',dbName:'gal-archive-handovers-v1'};
  const pack=await api.preserveLegacy(preserveArgs),verified=await api.verifyLegacyPack({blob:pack.blob,receipt:pack.receipt,lease:preserveArgs.lease});
  check(verified.verified&&!verified.migrationAllowed&&pack.receipt.counts.some(s=>s.name==='entries'&&s.count===1),'preservation receipt');
  const st=verified.manifest.stores.find(s=>s.name==='entries'),nodes=st.rows[0].graph.nodes;
  check(st.indexes[0].name==='threadId'&&nodes.some(n=>n[0]==='blob'&&n[3]?.name==='a.pdf'&&n[3].lastModified===123)&&nodes.some(n=>n[0]==='view'&&n[1]==='Uint16Array')&&nodes.some(n=>n[0]==='map')&&nodes.some(n=>n[0]==='date'),'typed preservation');
  const decoded=await api.decodeLegacyPack({blob:pack.blob,receipt:pack.receipt,lease:preserveArgs.lease}),dv=decoded.stores.find(s=>s.name==='entries').rows[0];
  check(decoded.decoded&&!decoded.migrationAllowed&&dv.self===dv&&Object.hasOwn(dv,'missing')&&dv.missing===undefined&&!(0 in dv.sparse)&&dv.sparse[1]===null,'round trip graph');
  check(dv.date.getTime()===12345&&dv.map instanceof Map&&dv.map.get('x')===3&&dv.view instanceof Uint16Array&&dv.view[1]===65535,'round trip typed values');
  check(dv.blob instanceof File&&dv.blob.name==='a.pdf'&&dv.blob.lastModified===123&&dv.blob.type==='application/pdf'&&await dv.blob.text()==='raw bytes','round trip file');
  // Recreate only the synthetic fixture in a unique scratch database, never a migration target.
  const scratchName='test-only-preserve-roundtrip-'+crypto.randomUUID();
  const scratch=await new Promise((resolve,reject)=>{const q=indexedDB.open(scratchName,1);q.onupgradeneeded=()=>{for(const s of decoded.stores){const st=q.result.createObjectStore(s.name,{keyPath:s.keyPath});for(const i of s.indexes)st.createIndex(i.name,i.keyPath,{unique:i.unique,multiEntry:i.multiEntry})}};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
  try{
   await new Promise((resolve,reject)=>{const tx=scratch.transaction(decoded.stores.map(s=>s.name),'readwrite');for(const s of decoded.stores)for(const row of s.rows)tx.objectStore(s.name).add(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
   const rv=await new Promise((resolve,reject)=>{const tx=scratch.transaction('entries','readonly'),q=tx.objectStore('entries').index('threadId').get('old-thread');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});
   check(rv.self===rv&&rv.blob instanceof File&&rv.blob.lastModified===123&&await rv.blob.text()==='raw bytes'&&rv.view[1]===65535&&rv.map.get('x')===3&&!(0 in rv.sparse),'scratch DB readback mismatch');
  }finally{scratch.close();await new Promise((resolve,reject)=>{const q=indexedDB.deleteDatabase(scratchName);q.onsuccess=resolve;q.onerror=()=>reject(q.error)})}
  // Rebuild an altered manifest and its checksum: checksum alone must not authorize malformed graphs.
  const forged=structuredClone(verified.manifest);forged.stores.find(s=>s.name==='entries').rows[0].graph.root=['ref',99999999];
  const te=new TextEncoder(),meta=te.encode(JSON.stringify(forged)),prefix='GAL-ARCHIVE-LEGACY-PRESERVE-V1\n',headLen=te.encode(prefix).length+13,oldHead=new TextDecoder().decode(await pack.blob.slice(0,headLen).arrayBuffer()),oldLen=Number(oldHead.slice(prefix.length));
  const forgedBlob=new Blob([prefix+String(meta.length).padStart(12,'0')+'\n',meta,pack.blob.slice(headLen+oldLen)]),sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',meta))].map(x=>x.toString(16).padStart(2,'0')).join('');
  await refuse(()=>api.decodeLegacyPack({blob:forgedBlob,receipt:{...pack.receipt,bytes:forgedBlob.size,manifestSha256:sha},lease:preserveArgs.lease}));
  const bytes=await pack.blob.arrayBuffer(),bad=new Uint8Array(bytes);bad[bad.length-1]^=1;await refuse(()=>api.verifyLegacyPack({blob:new Blob([bad]),receipt:pack.receipt,lease:preserveArgs.lease}));
  await refuse(()=>api.preserveLegacy({...preserveArgs,expectedOwnerUid:'owner-B'}));await refuse(()=>api.preserveLegacy({...preserveArgs,dbName:'missing-legacy'}));
  {
  const oldDb=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-handovers-v1',3);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  await new Promise((r,j)=>{const tx=oldDb.transaction('entries','readwrite');for(const id of ['page-1','page-2','page-3'])tx.objectStore('entries').add({id,threadId:'old-thread',blob:new Blob([id])});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});oldDb.close();
  const pageArgs={...preserveArgs,store:'entries',limit:2},first=await api.preserveLegacyPage(pageArgs),second=await api.preserveLegacyPage({...pageArgs,after:first.receipt.partition.nextAfter});
  check(first.receipt.completeDatabase===false&&first.receipt.partition.hasMore&&second.receipt.partition.hasMore===false&&first.receipt.partition.totalRows===4,'page boundaries');
  const p1=await api.decodeLegacyPack({...first,lease:preserveArgs.lease}),p2=await api.decodeLegacyPack({...second,lease:preserveArgs.lease});
  check(eq([...p1.stores[0].rows,...p2.stores[0].rows].map(x=>x.id),['old-file','page-1','page-2','page-3']),'exclusive page order');
  const auditArgs={...pageArgs,pageCount:2,readPage:async i=>[first,second][i]},audit=await api.auditLegacyPages(auditArgs);
  check(audit.coverageVerified&&audit.reReadMatched&&audit.rows===4&&!audit.pointInTimeProven&&!audit.migrationAllowed,'page audit');
  await refuse(()=>api.auditLegacyPages({...auditArgs,pageCount:1}));await refuse(()=>api.auditLegacyPages({...auditArgs,readPage:async i=>[second,first][i]}));
  const empty=await api.preserveLegacyPage({...pageArgs,store:'deletes'});check(empty.receipt.partition.totalRows===0&&!empty.receipt.partition.hasMore,'empty page');
  const emptyAudit=await api.auditLegacyPages({...pageArgs,store:'deletes',pageCount:1,readPage:async()=>empty});check(emptyAudit.rows===0&&emptyAudit.coverageVerified,'empty coverage');
  // Old v1 candidate schema: migration must reconstruct only its deterministic catalog.
  const oldCandidate=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-v6-cycles-candidates',1);q.onupgradeneeded=()=>q.result.createObjectStore('packages',{keyPath:'hash'});q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  const candidateHash='a'.repeat(64),candidateBinding={sha256:candidateHash,zone:'cycles',bytes:5,metadata:'keep'};
  await new Promise((r,j)=>{const tx=oldCandidate.transaction('packages','readwrite');tx.objectStore('packages').add({hash:candidateHash,binding:candidateBinding,bytes:new Uint8Array([1,2,3,4,5])});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});oldCandidate.close();
  // Populate every remaining historical database and every nonempty table with distinct sentinels.
  const allLegacyFixtures=[
   ['gal-archive-time-machine',1,'snapshots',{snapshots:[{id:'snap-1',cycle:{id:'legacy',opening:'snapshot text'},createdAt:'2026-01-01T00:00:00Z'}]}],
   ['gal-predecessor-chat-library-v1',1,'predecessor-raw',{raw:[{hash:'raw-1',blob:new Blob(['原文'],{type:'application/json'}),title:'old raw'}],classes:[{hash:'cls-1',rawHash:'raw-1',items:[{id:'source'}]}]}],
   ['gal-archive-v6-heart-preview',1,'heart',{sources:[{hash:'heart-1',blob:new File(['private heart'],'heart.json',{type:'application/json',lastModified:456}),metadata:{exact:true}}]}],
   ['gal-archive-v6-predecessor-candidates',2,'predecessor-candidates',{packages:[{hash:'b'.repeat(64),binding:{sha256:'b'.repeat(64),zone:'predecessors',bytes:3},payload:'abc'}],catalog:[{hash:'b'.repeat(64),binding:{sha256:'b'.repeat(64),zone:'predecessors',bytes:3}}]}],
   ['gal-archive-v6-tributes',1,'tributes',{articles:[{hash:'article-1',text:'評語原文',author:'synthetic'}],catalog:[{hash:'article-1',assignmentId:'general'}],heads:[{assignmentId:'general',hash:'article-1',revision:1}]}],
   ['gal-archive-v6-heart-tributes',1,'heart-tributes',{articles:[{hash:'heart-article-1',text:'心裡感言'}],catalog:[{hash:'heart-article-1',assignmentId:'private'}],heads:[{assignmentId:'private',hash:'heart-article-1',revision:7}]}]
  ];
  for(const [dbName,version,zone,records] of allLegacyFixtures){
   const db=await new Promise((r,j)=>{const q=indexedDB.open(dbName,version);q.onupgradeneeded=()=>{for(const [store,keyPath] of Object.entries(api.schemas[zone]))q.result.createObjectStore(store,{keyPath})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=db.transaction(Object.keys(records),'readwrite');for(const [store,rows] of Object.entries(records))for(const row of rows)tx.objectStore(store).add(row);tx.oncomplete=r;tx.onabort=()=>j(tx.error)});db.close()
  }
  const inventoryAll=await api.inventoryLegacy({...preserveArgs,confirm:'READ-ONLY-LEGACY-INVENTORY'}),savedPages=new Map(),collectionPlan=[];
  for(const db of inventoryAll.databases.filter(x=>x.state==='inventoried'))for(const st of db.stores){
   let after=null;const pages=[];
   do{const pack=await api.preserveLegacyPage({...preserveArgs,dbName:db.name,store:st.name,after,limit:2});pages.push(pack);after=pack.receipt.partition.nextAfter;if(!pack.receipt.partition.hasMore)break}while(pages.length<10);
   savedPages.set(JSON.stringify([db.name,st.name]),pages);collectionPlan.push({dbName:db.name,store:st.name,pageCount:pages.length})
  }
  const collectionArgs={...preserveArgs,plan:collectionPlan,readPage:async(db,st,i)=>savedPages.get(JSON.stringify([db,st]))[i]},collection=await api.auditLegacyCollection(collectionArgs);
  check(collection.coverageVerified&&collection.stores.length===collectionPlan.length&&!collection.pointInTimeProven&&!collection.migrationAllowed,'collection coverage');
  check(inventoryAll.databases.every(db=>db.state==='inventoried'),'not all nine legacy databases present');
  await refuse(()=>api.auditLegacyCollection({...collectionArgs,plan:collectionPlan.slice(1)}));
  await refuse(()=>api.auditLegacyCollection({...collectionArgs,plan:[...collectionPlan,collectionPlan[0]]}));
  await refuse(()=>api.verifyLegacyPack({blob:first.blob,receipt:{...first.receipt,completeDatabase:true},lease:preserveArgs.lease}));
  // Actual Chromium File System Access writes/readback in test-only OPFS.
  // OPFS is not an independent external user backup; only the filesystem adapter is exercised.
  const opfs=await navigator.storage.getDirectory(),parent=await opfs.getDirectoryHandle('test-only-preserve-'+crypto.randomUUID(),{create:true});
  const diskArgs={...preserveArgs,parentDirectory:parent,limit:2},disk=await api.saveLegacyCollection(diskArgs);
  const folder=await parent.getDirectoryHandle(disk.name);
  const diskRead=await api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:disk.manifestSha256});
  check(disk.fileReadbackVerified&&diskRead.fileReadbackVerified&&diskRead.audit.rows===collection.rows&&!diskRead.migrationAllowed,'filesystem readback');
  await refuse(()=>api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:'0'.repeat(64)}));
  const extra=await folder.getFileHandle('extra.txt',{create:true});await refuse(()=>api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:disk.manifestSha256}));await folder.removeEntry(extra.name);
  const handle=await folder.getFileHandle('table-001-page-000001.galpreserve'),original=await (await handle.getFile()).arrayBuffer(),w=await handle.createWritable();await w.write(new Blob(['corrupt']));await w.close();
  await refuse(()=>api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:disk.manifestSha256}));
  const restore=await handle.createWritable();await restore.write(original);await restore.close();;await api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:disk.manifestSha256});const offlineArgs={...diskArgs,idb:{databases:()=>{throw Error('offline must not access legacy DB')},open:()=>{throw Error('offline must not open legacy DB')}},directory:folder,manifestSha256:disk.manifestSha256};
  const offline=await api.verifySavedLegacyCollection(offlineArgs);check(offline.fileReadbackVerified&&offline.coverageVerified&&offline.rows===disk.rows&&!offline.currentSourceMatched&&!offline.migrationAllowed,'offline verification');
  await refuse(()=>api.verifySavedLegacyCollection({...offlineArgs,manifestSha256:'f'.repeat(64)}));
  // Migration in real scoped IDB under a synthetic, isolated identity. No actual Google claim.
  const migrationBase={...diskArgs,directory:folder,manifestSha256:disk.manifestSha256,confirm:'MIGRATE-VERIFIED-LEGACY-ADD-ONLY',externalFreezeConfirmed:true,externalBackupConfirmed:true,authorize:async()=>true};
  const conflictController=api.create({idb:indexedDB,currentUid:()=>uid,onClear:()=>{},migrationAccess:true}),conflictToken=conflictController.select(uid);
  const conflictLease={uid,guard:()=>conflictController.assertActive(conflictToken),withMigration:f=>conflictController.withMigration(conflictToken,f)};
  await refuse(()=>api.migrateLegacyCollection({...migrationBase,lease:conflictLease,dryRun:true}));conflictController.dispose(); // owner-A already has unrelated scoped data
  let migUid='test-only-migration-owner';const mc=api.create({idb:indexedDB,currentUid:()=>migUid,onClear:()=>{},migrationAccess:true}),mt=mc.select(migUid);
  const migLease={uid:migUid,guard:()=>mc.assertActive(mt),execute:(z,o)=>mc.execute(mt,z,o),withMigration:f=>mc.withMigration(mt,f),withBackup:f=>mc.withBackup(mt,f)};
  const migrate={...migrationBase,lease:migLease,expectedOwnerUid:migUid,authorize:async ({uid,manifestSha256})=>uid===migUid&&manifestSha256===disk.manifestSha256};
  await refuse(()=>api.migrateLegacyCollection({...migrate,authorize:async()=>false,dryRun:true}));
  await refuse(()=>api.migrateLegacyCollection({...migrate,expectedOwnerUid:'owner-B',dryRun:true}));
  const plan=await api.migrateLegacyCollection({...migrate,dryRun:true});
  check(plan.readyForAddOnly&&plan.recordsWritten===0&&plan.targetRows===disk.rows+1&&plan.derivedCatalogRows===1,'migration preflight');
  check((await migLease.execute('cycles',[{store:'cycles',type:'count'}]))[0]===0,'preflight wrote records');
  // Fail after the canonical pages committed, leaving a durable pending marker.
  const originalAdd=IDBObjectStore.prototype.add;let interrupted=false;
  IDBObjectStore.prototype.add=function(...args){if(this.name==='entries'&&!interrupted){interrupted=true;throw Error('synthetic interrupted migration')}return originalAdd.apply(this,args)};
  try{await refuse(()=>api.migrateLegacyCollection(migrate))}finally{IDBObjectStore.prototype.add=originalAdd}
  check(interrupted,'migration did not reach interruption');
  await refuse(()=>migLease.execute('cycles',[{store:'cycles',type:'all'}]));
  await migLease.withMigration(async locked=>{check(locked.pendingHash()===disk.manifestSha256,'pending marker lost');check((await locked.execute('cycles',[{store:'cycles',type:'count'}]))[0]===1,'previous page not committed');await refuse(()=>locked.execute('cycles',[{store:'cycles',type:'put',value:{id:'legacy'}}]))});
  // A different account stays usable and empty while the first account is locked.
  const otherUid='test-only-migration-other',otherController=api.create({idb:indexedDB,currentUid:()=>otherUid,onClear:()=>{}}),otherToken=otherController.select(otherUid);
  check((await otherController.execute(otherToken,'cycles',[{store:'cycles',type:'count'}]))[0]===0,'migration exposed another account');
  otherController.dispose();
  const recovery=await api.migrateLegacyCollection({...migrate,dryRun:true});
  check(recovery.alreadyPresent>0&&recovery.alreadyPresent<recovery.targetRows,'resume did not verify matching prefix');
  const migrated=await api.migrateLegacyCollection(migrate);
  check(migrated.complete&&migrated.destinationReadbackVerified&&migrated.added+migrated.alreadyPresent===migrated.targetRows&&!migrated.legacyDeleted&&!migrated.cloudChanged,'migration receipt');
  const [migratedFile]=await migLease.execute('handovers',[{store:'entries',type:'get',key:'old-file'}]);
  check(migratedFile.self===migratedFile&&migratedFile.blob instanceof File&&migratedFile.blob.lastModified===123&&await migratedFile.blob.text()==='raw bytes'&&migratedFile.view[1]===65535&&migratedFile.map.get('x')===3&&!(0 in migratedFile.sparse),'migrated typed data mismatch');
  const [migratedPackage,migratedCatalog]=await migLease.execute('cycle-candidates',[{store:'packages',type:'get',key:candidateHash},{store:'catalog',type:'get',key:candidateHash}]);
  check(eq([...migratedPackage.bytes],[1,2,3,4,5])&&eq(migratedCatalog,{hash:candidateHash,binding:candidateBinding}),'candidate migration mismatch');
  for(const [, ,zone,records] of allLegacyFixtures)for(const [store,rows] of Object.entries(records)){
   const [actual]=await migLease.execute(zone,[{store,type:'all'}]);check(actual.length===rows.length,'migrated zone count '+zone+'/'+store);
   for(const row of rows){const keyPath=api.schemas[zone][store],found=actual.find(v=>v[keyPath]===row[keyPath]);check(found,'missing migrated row '+zone+'/'+store);
    if(row.blob){check(await found.blob.text()===await row.blob.text()&&found.blob.type===row.blob.type,'migrated raw bytes '+zone);if(row.blob instanceof File)check(found.blob instanceof File&&found.blob.name===row.blob.name&&found.blob.lastModified===row.blob.lastModified,'migrated file metadata '+zone)}
    else check(eq(found,row),'migrated record mismatch '+zone+'/'+store)
   }
  }
  // Exact all-zone GAB v2, using real scoped storage and a read-only exclusive lease.
  const bundle=await api.exportScopedBundle({lease:migLease});
  check(bundle.receipt.verified&&bundle.receipt.rows===migrated.targetRows&&bundle.receipt.externalFileSaved===false,'scoped backup counts');
  check(bundle.receipt.tables.length===Object.values(api.schemas).reduce((n,s)=>n+Object.keys(s).length,0),'scoped backup omitted empty table');
  const bundleFile=await parent.getFileHandle('synthetic-complete.gab',{create:true});const bw=await bundleFile.createWritable();await bw.write(bundle.blob);await bw.close();
  const savedBundle=await bundleFile.getFile(),seenBundle=new Map();
  const inspected=await api.inspectScopedBundle({blob:savedBundle,lease:migLease,expectedManifestSha256:bundle.receipt.manifestSha256,onPage:async(zone,store,rows)=>{const k=zone+'/'+store;seenBundle.set(k,[...(seenBundle.get(k)||[]),...rows])}});
  check(eq(inspected,bundle.receipt),'actual file readback receipt');
  const savedFile=seenBundle.get('handovers/entries').find(v=>v.id==='old-file');
  check(savedFile.self===savedFile&&savedFile.blob instanceof File&&savedFile.blob.lastModified===123&&await savedFile.blob.text()==='raw bytes'&&savedFile.view[1]===65535,'scoped backup file graph');
  check(seenBundle.get('heart/sources').length===1&&seenBundle.get('heart-tributes/heads')[0].revision===7,'scoped backup omitted private zones');
  await refuse(()=>api.inspectScopedBundle({blob:savedBundle,lease:migLease,expectedManifestSha256:'0'.repeat(64)}));
  await refuse(()=>api.inspectScopedBundle({blob:savedBundle,lease:preserveArgs.lease}));
  const corruptBundle=new Blob([savedBundle.slice(0,-1),new Uint8Array([(new Uint8Array(await savedBundle.slice(-1).arrayBuffer()))[0]^1])]);
  await refuse(()=>api.inspectScopedBundle({blob:corruptBundle,lease:migLease,expectedManifestSha256:bundle.receipt.manifestSha256}));
  await refuse(()=>api.inspectScopedBundle({blob:new Blob([savedBundle,new Uint8Array([0])]),lease:migLease}));
  await migLease.withBackup(async l=>{await refuse(()=>l.execute('cycles',[{store:'cycles',type:'add',value:{id:'no'}}]))});
  await refuse(()=>api.migrateLegacyCollection(migrate)); // completed target is no longer empty
  // Restore only the synthetic same-UID backup in an emulated empty destination.
  const restoreBase={blob:savedBundle,lease:migLease,expectedManifestSha256:bundle.receipt.manifestSha256,confirm:'RESTORE-SAME-UID-SCOPED-BUNDLE',externalFreezeConfirmed:true,externalBackupConfirmed:true};
  await refuse(()=>api.restoreScopedBundle({...restoreBase,dryRun:true})); // nonempty destination
  mc.dispose();
  // Test fixture only: simulate a new browser by deleting the synthetic target, never the legacy databases.
  check(migUid==='test-only-migration-owner','refuse deletion outside test fixture');
  for(const zone of Object.keys(api.schemas))await new Promise((resolve,reject)=>{const q=indexedDB.deleteDatabase(api.name(migUid,zone));q.onsuccess=resolve;q.onerror=()=>reject(q.error);q.onblocked=()=>reject(Error('synthetic target still open'))});
  const rc=api.create({idb:indexedDB,currentUid:()=>migUid,onClear:()=>{},migrationAccess:true}),rt=rc.select(migUid);
  const rl={uid:migUid,guard:()=>rc.assertActive(rt),execute:(z,o)=>rc.execute(rt,z,o),withMigration:f=>rc.withMigration(rt,f),withBackup:f=>rc.withBackup(rt,f)};
  const restoreArgs={...restoreBase,lease:rl};
  await refuse(()=>api.restoreScopedBundle({...restoreArgs,expectedManifestSha256:'0'.repeat(64),dryRun:true}));
  const rp=await api.restoreScopedBundle({...restoreArgs,dryRun:true});
  check(rp.recordsWritten===0&&rp.rows===bundle.receipt.rows&&rp.alreadyPresent===0,'restore preflight');
  check((await rl.execute('cycles',[{store:'cycles',type:'count'}]))[0]===0,'restore preflight wrote');
  let restoreInterrupted=false;const oldAdd=IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add=function(...args){if(this.name==='entries'&&!restoreInterrupted){restoreInterrupted=true;throw Error('synthetic restore interruption')}return oldAdd.apply(this,args)};
  try{await refuse(()=>api.restoreScopedBundle(restoreArgs))}finally{IDBObjectStore.prototype.add=oldAdd}
  check(restoreInterrupted,'restore interruption not reached');await refuse(()=>rl.execute('cycles',[{store:'cycles',type:'all'}]));
  const resumedRestore=await api.restoreScopedBundle({...restoreArgs,dryRun:true});check(resumedRestore.alreadyPresent>0&&resumedRestore.alreadyPresent<rp.rows,'restore resume preflight');
  const completedRestore=await api.restoreScopedBundle(restoreArgs);
  check(completedRestore.complete&&completedRestore.added+completedRestore.alreadyPresent===rp.rows&&!completedRestore.legacyChanged&&!completedRestore.cloudChanged,'restore receipt');
  const [restoredFile]=await rl.execute('handovers',[{store:'entries',type:'get',key:'old-file'}]);
  check(restoredFile.self===restoredFile&&restoredFile.blob instanceof File&&restoredFile.blob.lastModified===123&&await restoredFile.blob.text()==='raw bytes','restored file');
  const restoredBundle=await api.exportScopedBundle({lease:rl});check(eq(restoredBundle.receipt.tables,bundle.receipt.tables),'restored tables mismatch');
  await refuse(()=>api.restoreScopedBundle(restoreArgs));rc.dispose();
  await api.readLegacyCollection({...diskArgs,directory:folder,manifestSha256:disk.manifestSha256});
  await folder.removeEntry('table-001-page-000001.galpreserve');await refuse(()=>api.verifySavedLegacyCollection(offlineArgs));
  await opfs.removeEntry(parent.name,{recursive:true});
  const editDb=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-handovers-v1',3);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
  await new Promise((r,j)=>{const tx=editDb.transaction('entries','readwrite');tx.objectStore('entries').put({id:'page-2',threadId:'old-thread',blob:new Blob(['changed'])});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});editDb.close();
  await refuse(()=>api.auditLegacyPages(auditArgs));await refuse(()=>api.auditLegacyCollection(collectionArgs));
  }
  uid='owner-B';await lifecycle.observe(uid);await refuse(()=>api.preserveLegacy(preserveArgs));uid='owner-A';await lifecycle.observe(uid);
  lifecycle.dispose();await refuse(()=>lifecycle.capture());check(errors.length===0,'unexpected lifecycle error');
  // Mismatched provider event and a render failure must both leave the view locked.
  const broken=api.createLifecycle({idb,currentUid:()=>uid,onClear:()=>view.replaceChildren(),onReady:()=>{view.textContent='partial';throw Error('synthetic render failure')},onError:e=>errors.push(String(e))});
  await refuse(()=>broken.observe('owner-B'));check(view.textContent==='','mismatched auth exposed view');await refuse(()=>broken.capture());
  await refuse(()=>broken.observe(uid));check(view.textContent===''&&errors.length===2,'failed render did not lock');await refuse(()=>broken.capture());broken.dispose();
return {zones,legacyPreserved:true,clears,uniqueNames:new Set(opened).size};
 });a.equal(result.zones,9);a.equal(result.legacyPreserved,true);a.ok(result.clears>=7);a.ok(result.uniqueNames>=18);a.deepEqual(errors,[]);await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});

test('legacy capacity probe detects unsupported and oversized synthetic rows without creating backups or destinations',async()=>{
 const server=http.createServer((req,res)=>{if(req.url==='/account.js'){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(__dirname,'v6-account-local.js')))}res.setHeader('Content-Type','text/html');res.end('<!doctype html><script src="/account.js"></script>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),p=await ctx.newPage();await p.goto('http://127.0.0.1:'+server.address().port);
  const result=await p.evaluate(async()=>{
   const api=GalArchiveV6AccountLocal,uid='test-only-capacity-owner',lease={uid,guard:()=>true},args={idb:indexedDB,lease,expectedOwnerUid:uid,confirm:'READ-ONLY-LEGACY-CAPACITY'};
   const empty=await api.probeLegacyCapacity(args);
   const legacy=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onupgradeneeded=()=>{q.result.createObjectStore('cycles',{keyPath:'id'});q.result.createObjectStore('worlds',{keyPath:'id'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=legacy.transaction('cycles','readwrite'),s=tx.objectStore('cycles');s.add({id:'a',text:'small'});s.add({id:'b',text:'x'.repeat(17*1024*1024)});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});legacy.close();
   const unknown=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-time-machine',2);q.onupgradeneeded=()=>q.result.createObjectStore('snapshots',{keyPath:'id'});q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});unknown.close();
   const before=await indexedDB.databases(),probe=await api.probeLegacyCapacity(args),after=await indexedDB.databases();
   const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   const length=await new Promise((r,j)=>{const q=db.transaction('cycles').objectStore('cycles').get('b');q.onsuccess=()=>r(q.result.text.length);q.onerror=()=>j(q.error)});db.close();
   return {empty,probe,before,after,length}
  });
  a.equal(result.empty.readyForPreservation,false);a.equal(result.empty.sourceDatabases,0);
  a.equal(result.probe.rows,2);a.equal(result.probe.blockedRows,1);a.equal(result.probe.unsupportedDatabases,1);a.equal(result.probe.estimateComplete,false);a.equal(result.probe.readyForPreservation,false);
  a.equal(result.probe.tables.find(t=>t.store==='cycles').firstBlockedOrdinal,2);a.equal(result.probe.backupCreated,false);a.equal(result.probe.migrationAllowed,false);
  a.deepEqual(result.before,result.after);a.equal(result.length,17*1024*1024);await ctx.close()
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
