'use strict';
const test=require('node:test'),a=require('node:assert/strict'),core=require('./v6-cloud-generation.js'),sync=require('./v6-cloud-sync.js'),fence=require('../gal-archive/archive-sync-fence.js');
function fixture(){
 const p=new Map(),g=new Map(),key=(c,id)=>c+'/'+id;
 const adapter={readPointer:async c=>structuredClone(p.get(c)??null),readParts:async(c,id)=>structuredClone(g.get(key(c,id))??[]),createPart:async(c,id,r)=>{const k=key(c,id);g.set(k,[...(g.get(k)||[]),structuredClone(r)])},comparePublish:async(c,old,next)=>{if(JSON.stringify(p.get(c)??null)!==JSON.stringify(old))return false;p.set(c,structuredClone(next));return true}};
 function device(uid='owner'){
  const records=new Map(),snapshots=new Map(),meta=new Map();let active=true;
  const guard=()=>{if(!active)throw Error('revoked')};
  const lease={uid,guard,execute:async(zone,ops)=>{guard();const map=zone==='cycles'?records:snapshots;return ops.map(o=>{if(o.type==='get')return structuredClone(map.get(o.key));if(o.type==='add'){a.ok(!map.has(o.value.id));map.set(o.value.id,structuredClone(o.value));return o.value.id}throw Error('unexpected op')})},atomicUpdate:async(zone,reads,plan)=>{guard();const d=plan(reads.map(o=>structuredClone(records.get(o.key))));for(const w of d.writes)records.set(w.value.id,structuredClone(w.value));return d}};
  const baseline=sync.baselineStore({getItem:k=>meta.get(k)??null,setItem:(k,v)=>meta.set(k,v)},uid);
  return {records,snapshots,baseline,meta,lease,client:sync.create({lease,adapter,baseline,assertPreserves:fence.assertPreserves,worldAllowed:w=>w==='world'}),revoke:()=>active=false}
 }
 return {device,adapter}
}
const row=(n,text='story')=>({id:'cycle',world:'world',title:'cycle',updatedAt:'2026-11-29T00:00:0'+n+'Z',messages:[{text}],pilotMessages:[{id:'predecessor-v6:one',text:'保留'}]});
const run=async(d,choice)=>{const p=await d.client.prepare('cycle');a.equal(p.choice,choice);return d.client.apply(p.token,{confirmed:true})};
test('two devices share verified versions, pull preserves prior snapshot, subsequent push and no-op',async()=>{
 const f=fixture(),A=f.device(),B=f.device();A.records.set('cycle',row(1));await run(A,'push-new');await run(B,'pull-new');
 a.deepEqual(B.records.get('cycle'),row(1));A.records.set('cycle',row(2,'new'));await run(A,'push-update');const r=await run(B,'pull-update');a.ok(r.snapshotId);a.deepEqual(B.snapshots.get(r.snapshotId).cycle,row(1));a.deepEqual(B.records.get('cycle'),row(2,'new'));await run(B,'equal');
 B.records.set('cycle',row(3,'from B'));await run(B,'push-update');await run(A,'pull-update');a.deepEqual(A.records.get('cycle'),row(3,'from B'))
});
test('divergence, deletion, unknown common version and changed preview stop without writes',async()=>{
 const f=fixture(),A=f.device(),B=f.device(),C=f.device();A.records.set('cycle',row(1));await run(A,'push-new');await run(B,'pull-new');
 A.records.set('cycle',row(2,'A'));B.records.set('cycle',row(3,'B'));await run(A,'push-update');
 await a.rejects(run(B,'conflict'),/禁止/);a.deepEqual(B.records.get('cycle'),row(3,'B'));a.equal(B.snapshots.size,0);
 C.records.set('cycle',row(4,'no baseline'));await a.rejects(run(C,'conflict'),/禁止/);
 B.records.delete('cycle');await a.rejects(run(B,'conflict'),/禁止/);a.ok(!B.records.has('cycle'));
 A.records.set('cycle',row(4,'planned'));const p=await A.client.prepare('cycle');A.records.set('cycle',row(5,'changed'));await a.rejects(A.client.apply(p.token,{confirmed:true}),/失效/);
 const remote=await core.connect(f.adapter,{assertPreserves:fence.assertPreserves}).read('cycle');a.deepEqual(remote.record,row(2,'A'))
});
test('prior protected source cannot be lost and malformed baseline is fail closed',async()=>{
 const f=fixture(),A=f.device(),B=f.device();A.records.set('cycle',row(1));await run(A,'push-new');await run(B,'pull-new');
 A.records.set('cycle',{...row(2),pilotMessages:[]});await a.rejects(run(A,'push-update'),/遺失/);
 B.meta.set('gal-archive-v6-cloud-base:owner:cycle','broken');await a.rejects(B.client.prepare('cycle'),/損壞/);
 const C=f.device('other');a.equal(C.baseline.get('cycle'),null)
});
