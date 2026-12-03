'use strict';
const test=require('node:test'),a=require('node:assert/strict'),sdk=require('firebase/firestore'),{initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing'),lib=require('./v6-firestore-library'),local=require('./v6-account-local'),legacy=require('./v6-legacy-cloud-read'),fence=require('../gal-archive/archive-sync-fence');
const PROJECT='demo-gal-archive-v6',rules=`rules_version='2'; service cloud.firestore { match /databases/{database}/documents {
 match /galArchive/{uid}/{path=**} { allow read, write: if request.auth != null && request.auth.uid == uid; }
 match /users/{uid}/{path=**} { allow read, write: if request.auth != null && request.auth.uid == uid; }
}}`;
// Modular emulator SDK adapter presents the same methods as the production v8 namespaced client.
function wrap(db){
 function doc(r){return {id:r.id,collection:n=>col(sdk.collection(r,n)),get:async()=>snap(await sdk.getDocFromServer(r)),raw:r}}
 function snap(s){return {id:s.id,exists:s.exists(),data:()=>s.data(),ref:doc(s.ref)}}
 function col(r,q=r){return {doc:id=>doc(sdk.doc(r,id)),orderBy:k=>col(r,sdk.query(q,sdk.orderBy(k))),startAfter:x=>col(r,sdk.query(q,sdk.startAfter(x))),limit:n=>col(r,sdk.query(q,sdk.limit(n))),get:async()=>{const s=await sdk.getDocsFromServer(q);return {docs:s.docs.map(snap),size:s.size,empty:s.empty}}}}
 return {collection:n=>col(sdk.collection(db,n)),runTransaction:fn=>sdk.runTransaction(db,t=>fn({get:async r=>snap(await t.get(r.raw)),set:(r,v)=>t.set(r.raw,v)}))}
}
function memory(uid,seed=[]){
 let active=true;const map=new Map(seed.map(x=>[JSON.stringify([x.zone,x.store,x.row[local.schemas[x.zone][x.store]]]),structuredClone(x.row)]));
 const lease={uid,guard(){a.ok(active,'revoked')},async execute(z,ops){lease.guard();return ops.map(o=>{const key=JSON.stringify([z,o.store,o.key??o.value?.[local.schemas[z][o.store]]]);if(o.type==='keys')return [...map.keys()].map(JSON.parse).filter(x=>x[0]===z&&x[1]===o.store).map(x=>x[2]);if(o.type==='get')return structuredClone(map.get(key));if(o.type==='add')a.ok(!map.has(key));if(o.type==='put'||o.type==='add'){map.set(key,structuredClone(o.value));return o.value[local.schemas[z][o.store]]}throw Error(o.type)})},async withCloudRow(fn){return fn(lease)}};
 const b=new Map();return {lease,base:{get:k=>b.get(k)??null,set:(k,v)=>b.set(k,v)},revoke:()=>{active=false}}
}
test('direct Firestore with existing UID rule: whole-library PDF and cycle, conflict, isolation, old path read-only',async()=>{
 const env=await initializeTestEnvironment({projectId:PROJECT,firestore:{host:'127.0.0.1',port:8189,rules}});
 try{
  await env.clearFirestore();
  const owner=env.authenticatedContext('owner').firestore(),other=env.authenticatedContext('other').firestore(),anon=env.unauthenticatedContext().firestore();
  const db=wrap(owner),row={id:'c',world:'world',updatedAt:'2026-11-29T00:00:01Z',messages:[{text:'中文😀'.repeat(90000)}]},pdf={id:'file',threadId:'t',kind:'file',blob:new Blob([new Uint8Array(700000).fill(42)],{type:'application/pdf'})};
  const A=memory('owner',[{zone:'cycles',store:'cycles',row},{zone:'handovers',store:'entries',row:pdf}]),B=memory('owner'),C=memory('other');
  const client=(s,d=db)=>({...s,adapter:lib.createAdapter({db:d,lease:s.lease,currentUid:()=>s.lease.uid,documentId:sdk.documentId()}),assertPreserves:fence.assertPreserves});
  const ca=client(A),cb=client(B),cc=client(C,wrap(other));
  async function sync(c){const items=await lib.inspect(c);return lib.apply({...c,items,confirmed:true})}
  // Interrupt after staging the first row but before pointer publication, then retry the same bytes.
  let proceed=true;const phases=[],plan=await lib.inspect({...ca,progress:x=>phases.push(x)});
  const first=plan.find(x=>x.zone==='cycles'&&x.store==='cycles'),generation=await lib.attemptGeneration(first.id,first.localHash,first.remote);
  await a.rejects(lib.apply({...ca,items:plan,confirmed:true,canContinue:()=>proceed,progress:x=>{phases.push(x);if(x.phase==='read-parts')proceed=false}}),/同步已暫停/);
  a.equal(await ca.adapter.pointer(first.id),null);
  const staged=sdk.collection(owner,'galArchive','owner','v6Sync','library','rows',first.id,'generations',generation,'parts');
  const before=await sdk.getDocsFromServer(staged);a.ok(before.size>1);
  const completed=[];a.equal((await lib.apply({...ca,items:await lib.inspect(ca),confirmed:true,progress:x=>completed.push(x)})).updated,2);
  a.equal((await ca.adapter.pointer(first.id)).generation,generation);a.equal((await sdk.getDocsFromServer(staged)).size,before.size);
  a.ok(phases.some(x=>x.phase==='remote-index')&&phases.some(x=>x.phase==='inspect')&&phases.some(x=>x.phase==='upload-parts'));
  a.ok(completed.some(x=>x.phase==='publish-row')&&completed.some(x=>x.done===2));
  a.match(lib.formatProgress(completed.find(x=>x.phase==='upload-parts')),/上傳片段/);
  a.equal((await sync(cb)).updated,2);
  a.deepEqual((await B.lease.execute('cycles',[{store:'cycles',type:'get',key:'c'}]))[0],row);
  const saved=(await B.lease.execute('handovers',[{store:'entries',type:'get',key:'file'}]))[0];a.equal(saved.blob.type,'application/pdf');a.deepEqual(new Uint8Array(await saved.blob.arrayBuffer()),new Uint8Array(await pdf.blob.arrayBuffer()));
  a.equal((await sync(cb)).updated,0);
  a.equal((await lib.inspect(cc)).length,0);
  const id=await lib.identity('cycles','cycles','c'),r=sdk.doc(owner,'galArchive','owner','v6Sync','library','rows',id);
  await assertSucceeds(sdk.getDocFromServer(r));for(const denied of [other,anon]){const x=sdk.doc(denied,r.path);await assertFails(sdk.getDocFromServer(x));await assertFails(sdk.setDoc(x,{unauthorized:true}))}
  const oldPointer=await ca.adapter.pointer(id);a.ok(oldPointer.parts>1);
  // The remote version is retained and an independent local edit is not overwritten.
  const n={...row,updatedAt:'2026-11-29T00:00:02Z',messages:[...row.messages,{text:'A'}]};
  await A.lease.execute('cycles',[{store:'cycles',type:'put',value:n}]);a.equal((await sync(ca)).updated,1);
  await B.lease.execute('cycles',[{store:'cycles',type:'put',value:{...row,updatedAt:'2026-11-29T00:00:03Z',messages:[...row.messages,{text:'B'}]}}]);
  const conflict=await sync(cb);a.equal(conflict.stopped,true);a.equal(conflict.conflicts.length,1);a.equal((await cb.adapter.pointer(id)).hash,(await ca.adapter.pointer(id)).hash);a.deepEqual(await local.decodeCloudRow('cycles','cycles','c',await ca.adapter.read(oldPointer),oldPointer.hash,()=>{}),row);
  const oldRoot=sdk.doc(owner,'galArchive','owner','worlds','legacy-world'),oldWorld={id:'legacy-world',name:'舊世界觀'};
  await sdk.setDoc(oldRoot,oldWorld);
  const args={db,lease:A.lease,currentUid:()=>A.lease.uid};const preview=await legacy.preview(args);a.equal(preview.items.length,1);a.equal(preview.items[0].choice,'add');a.equal((await legacy.apply(args,preview,{confirmed:true})).added,1);a.deepEqual((await sdk.getDocFromServer(oldRoot)).data(),oldWorld);a.deepEqual((await A.lease.execute('cycles',[{store:'worlds',type:'get',key:'legacy-world'}]))[0],oldWorld);
  A.revoke();await a.rejects(ca.adapter.pointer(id),/revoked/);
 }finally{await env.cleanup()}
});
 test('large row codec and remote pointer have no former metadata or 256 MiB application cap',async()=>{const shared={marker:'keep'},row={id:'large',world:'world',messages:[{text:'x'.repeat(33*1024*1024)}],a:shared,b:shared,optional:undefined,attachment:new Blob([new Uint8Array([1,2,3])])},guard=()=>{};const encoded=await local.encodeCloudRow('cycles','cycles',row,guard);a.ok(encoded.blob.size>32*1024*1024);const got=await local.decodeCloudRow('cycles','cycles','large',encoded.blob,encoded.hash,guard);a.equal(got.messages[0].text,row.messages[0].text);a.equal(got.a,got.b);a.ok(Object.hasOwn(got,'optional'));a.deepEqual([...new Uint8Array(await got.attachment.arrayBuffer())],[1,2,3]);const id=await lib.identity('cycles','cycles','large'),bytes=300*1024*1024,p={format:'gal-archive-v6-direct-row',version:1,zone:'cycles',store:'cycles',key:'large',id,generation:crypto.randomUUID(),hash:encoded.hash,bytes,parts:Math.ceil(bytes/lib.PART)};a.deepEqual(await lib.validate(p,id),p);await a.rejects(lib.validate({...p,parts:p.parts-1},id));});
