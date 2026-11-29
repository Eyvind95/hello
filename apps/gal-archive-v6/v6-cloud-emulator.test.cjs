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
