'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),sdk=require('firebase/firestore'),{initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing'),api=require('./v6-cloud-emulator-adapter.cjs'),core=require('./v6-cloud-generation.js'),fence=require('../gal-archive/archive-sync-fence.js');
test('Firestore emulator trusted publication, isolation, concurrent transactions and incomplete staged version',async()=>{
 a.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8189');
 const env=await initializeTestEnvironment({projectId:api.PROJECT,firestore:{host:'127.0.0.1',port:8189,rules:fs.readFileSync(path.join(__dirname,'v6-cloud-emulator.rules'),'utf8')}});
 try{
  await env.clearFirestore();
  const owner=env.authenticatedContext('owner').firestore(),other=env.authenticatedContext('other').firestore(),anon=env.unauthenticatedContext().firestore();
  // withSecurityRulesDisabled returns void in some SDK versions: explicitly retain work result.
  const trusted=api.adapter({db:owner,uid:'owner',withTrusted:async work=>{let result;await env.withSecurityRulesDisabled(async ctx=>{result=await work(ctx.firestore())});return result}});
  const c=core.connect(trusted,{assertPreserves:fence.assertPreserves}),d=core.connect(trusted,{assertPreserves:fence.assertPreserves});
  const row=(n,body='甲😀乙'.repeat(20000))=>({id:'cycle',world:'world',updatedAt:'2026-11-29T00:00:0'+n+'Z',messages:[{text:body}],pilotMessages:[{id:'predecessor-v6:one',text:'保留'}]});
  const apply=async (r)=>{const p=await c.prepare(r);return c.publish(p.token,{confirmed:true})};
  const first=await apply(row(1));a.equal(first.verified,true);const old=await c.read('cycle');a.deepEqual(old.record,row(1));
  const pRef=db=>sdk.doc(db,'galArchiveV6Isolated','owner','cycles','cycle');
  const partRef=db=>sdk.doc(db,'galArchiveV6Isolated','owner','cycles','cycle','generations',old.pointer.generation,'parts','0');
  await assertSucceeds(sdk.getDocFromServer(pRef(owner)));await assertSucceeds(sdk.getDocFromServer(partRef(owner)));
  for(const db of [other,anon]){await assertFails(sdk.getDocFromServer(pRef(db)));await assertFails(sdk.getDocFromServer(partRef(db)))}
  await assertFails(sdk.setDoc(pRef(owner),old.pointer));await assertFails(sdk.deleteDoc(pRef(owner)));await assertFails(sdk.setDoc(partRef(owner),{data:'changed'}));await assertFails(sdk.deleteDoc(partRef(owner)));
  await assertFails(sdk.setDoc(sdk.doc(owner,'galArchive','owner','cycles','cycle'),{oldClient:true}));
  const incomplete=await core.build(row(2));await trusted.createPart('cycle',incomplete.pointer.generation,incomplete.parts[0]);await a.rejects(trusted.createPart('cycle',incomplete.pointer.generation,incomplete.parts[0]),/immutable/);await a.rejects(trusted.comparePublish('cycle',old.pointer,incomplete.pointer),/missing staged part/);a.deepEqual(await c.read('cycle'),old);
  const p=await c.prepare(row(2,'two')),q=await d.prepare(row(3,'three'));
  // Synchronize both writers just before server transactions, not before staging.
  let release,arrived=0;const gate=new Promise(r=>release=r),racing={...trusted,comparePublish:async(...args)=>{if(++arrived===2)release();await gate;return trusted.comparePublish(...args)}};
  const x=core.connect(racing,{assertPreserves:fence.assertPreserves}),y=core.connect(racing,{assertPreserves:fence.assertPreserves}),u=await x.prepare(row(2,'two')),v=await y.prepare(row(3,'three'));
  c.cancel(p.token);d.cancel(q.token);
  const results=await Promise.allSettled([x.publish(u.token,{confirmed:true}),y.publish(v.token,{confirmed:true})]);a.equal(results.filter(r=>r.status==='fulfilled').length,1);a.equal(results.filter(r=>r.status==='rejected').length,1);
  const winner=await c.read('cycle');a.ok(['two','three'].includes(winner.record.messages[0].text));a.deepEqual(await core.hydrate(old.pointer,await trusted.readParts('cycle',old.pointer.generation),'cycle'),old.record);
  const bad=await core.build({...row(4,'bad'),pilotMessages:[]});for(const part of bad.parts)await trusted.createPart('cycle',bad.pointer.generation,part);
  await a.rejects(trusted.comparePublish('cycle',winner.pointer,bad.pointer),/遺失/);a.deepEqual(await c.read('cycle'),winner);
 }finally{await env.cleanup()}
});

test('Admin SDK callable service on actual Firestore emulator, owner isolation and trusted transactional publication',async()=>{
 const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore');
 const svc=require('./v6-cloud-service.cjs'),{createAdminAdapter}=require('./v6-cloud-admin-adapter.cjs'),transport=require('./v6-cloud-transport.js');
 a.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8189');
 const env=await initializeTestEnvironment({projectId:api.PROJECT,firestore:{host:'127.0.0.1',port:8189,rules:fs.readFileSync(path.join(__dirname,'v6-cloud-emulator.rules'),'utf8')}});
 const app=initializeApp({projectId:api.PROJECT},'v6-admin-emulator-only'),db=getFirestore(app);
 try{
  await env.clearFirestore();
  const handler=svc.createService({adapterForUid:uid=>createAdminAdapter({db,uid})});
  const auth=uid=>({uid,token:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'google.com'}}});
  const client=uid=>core.connect(transport.create({lease:{uid,guard:()=>{}},currentUid:()=>uid,call:async data=>({data:await handler({auth:auth(uid),data})})}),{assertPreserves:fence.assertPreserves});
  const c=client('admin-owner'),b=client('admin-other'),row=(n,text='甲😀乙'.repeat(25000))=>({id:'cycle',world:'world',updatedAt:'2026-11-29T00:00:0'+n+'Z',messages:[{text}],pilotMessages:[{id:'predecessor-v6:one',text:'保留'}]});
  const p=await c.prepare(row(1));a.ok(p.pointer.partCount>1);a.equal((await c.publish(p.token,{confirmed:true})).verified,true);
  const first=await c.read('cycle');a.deepEqual(first.record,row(1));a.equal(await b.read('cycle'),null);
  const list=async(uid,cursor=null)=>handler({auth:auth(uid),data:{op:'listPointers',cursor,expectedUid:uid}});a.deepEqual((await list('admin-owner')).pointers,[first.pointer]);a.deepEqual(await list('admin-other'),{pointers:[],nextCursor:null});a.deepEqual(await list('admin-owner','cycle'),{pointers:[],nextCursor:null});
  await a.rejects(handler({auth:auth('admin-other'),data:{op:'readPointer',cycleId:'cycle',expectedUid:'admin-owner'}}),/UID/);
  const owner=env.authenticatedContext('admin-owner').firestore(),other=env.authenticatedContext('admin-other').firestore();
  const ptr=x=>sdk.doc(x,'galArchiveV6Isolated','admin-owner','cycles','cycle');
  await assertSucceeds(sdk.getDocFromServer(ptr(owner)));await assertFails(sdk.getDocFromServer(ptr(other)));await assertFails(sdk.setDoc(ptr(owner),first.pointer));
  const staged=await core.build(row(2));const trusted=createAdminAdapter({db,uid:'admin-owner'});
  await trusted.createPart('cycle',staged.pointer.generation,staged.parts[0]);await a.rejects(trusted.createPart('cycle',staged.pointer.generation,staged.parts[0]));
  await a.rejects(trusted.comparePublish('cycle',first.pointer,staged.pointer),/片段/);a.deepEqual(await c.read('cycle'),first);
  const next=await core.build({...row(2,'bad'),pilotMessages:[]});for(const part of next.parts)await trusted.createPart('cycle',next.pointer.generation,part);
  await a.rejects(trusted.comparePublish('cycle',first.pointer,next.pointer),/遺失/);
  const make=async r=>{const v=await core.build(r);for(const part of v.parts)await trusted.createPart('cycle',v.pointer.generation,part);return v.pointer};
  const [u,v]=await Promise.all([make(row(2,'two')),make(row(3,'three'))]);
  const results=await Promise.all([trusted.comparePublish('cycle',first.pointer,u),trusted.comparePublish('cycle',first.pointer,v)]);
  a.equal(results.filter(Boolean).length,1);a.ok(['two','three'].includes((await c.read('cycle')).record.messages[0].text));
  a.deepEqual(await core.hydrate(first.pointer,await trusted.readParts('cycle',first.pointer.generation),'cycle'),first.record)
 }finally{await db.terminate();await deleteApp(app);await env.cleanup()}
});

test('Admin staging quota counts orphaned bytes, concurrent writes and no refund; request budget rolls by UTC day',async()=>{
 const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore}=require('firebase-admin/firestore'),{createAdminAdapter}=require('./v6-cloud-admin-adapter.cjs');
 a.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8189');
 const app=initializeApp({projectId:api.PROJECT},'v6-quota-emulator-only'),db=getFirestore(app);
 try{
  let clock=Date.parse('2026-11-29T23:59:00Z');const uid='quota-synthetic-owner',limits={retainedRawBytes:250000,retainedParts:2,requestsPerUtcDay:2},adapter=createAdminAdapter({db,uid,limits,now:()=>clock});
  const record={id:'cycle',world:'world',updatedAt:'2026-11-29T00:00:01Z',messages:[{text:'x'.repeat(140000)}]};
  const g=await core.build(record),h=await core.build({...record,updatedAt:'2026-11-29T00:00:02Z'});
  a.equal(g.parts.length,2);
  const results=await Promise.allSettled([adapter.createPart('cycle',g.pointer.generation,g.parts[0]),adapter.createPart('cycle',h.pointer.generation,h.parts[0]),adapter.createPart('cycle',g.pointer.generation,g.parts[1])]);
  a.equal(results.filter(r=>r.status==='fulfilled').length,2);
  const ledger=db.doc('galArchiveV6Isolated/'+uid+'/internal/quota-v1'),state=(await ledger.get()).data();
  a.equal(state.retainedParts,2);a.ok(state.retainedRawBytes<=limits.retainedRawBytes);
  await a.rejects(adapter.createPart('cycle',h.pointer.generation,h.parts[1]),/容量上限/);
  a.equal(await adapter.readPointer('cycle'),null);a.deepEqual((await ledger.get()).data(),state);
  await adapter.chargeRequest();await adapter.chargeRequest();await a.rejects(adapter.chargeRequest(),/每日/);
  clock+=120000;await adapter.chargeRequest();const after=(await ledger.get()).data();a.equal(after.requests,1);a.equal(after.retainedRawBytes,state.retainedRawBytes);
  clock-=120000;await a.rejects(adapter.chargeRequest(),/倒退/);
  await ledger.set({...after,retainedParts:-1});await a.rejects(adapter.chargeRequest(),/清冊損壞/);
 }finally{await db.terminate();await deleteApp(app)}
});
