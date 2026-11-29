'use strict';
const test=require('node:test'),a=require('node:assert/strict'),core=require('./v6-cloud-generation.js'),svc=require('./v6-cloud-service.cjs'),transport=require('./v6-cloud-transport.js'),fence=require('../gal-archive/archive-sync-fence.js');
function fixture(){
 const accounts=new Map();let opens=0,writes=0;
 const handler=svc.createService({adapterForUid:async uid=>{
  opens++;if(!accounts.has(uid))accounts.set(uid,{p:new Map(),g:new Map()});const {p,g}=accounts.get(uid),key=(c,id)=>c+'/'+id;
  return {listPointers:async cursor=>{const rows=[...p.values()].filter(x=>x.cycleId>(cursor||'')).sort((a,b)=>a.cycleId.localeCompare(b.cycleId));return {pointers:rows.slice(0,100),nextCursor:rows.length>100?rows[99].cycleId:null}},readPointer:async c=>structuredClone(p.get(c)??null),readParts:async(c,id)=>structuredClone(g.get(key(c,id))??[]),createPart:async(c,id,part)=>{const k=key(c,id),rows=g.get(k)||[];if(rows.some(x=>x.index===part.index))throw Error('immutable');rows.push(structuredClone(part));g.set(k,rows);writes++},comparePublish:async(c,prior,next)=>{
   if(JSON.stringify(p.get(c)??null)!==JSON.stringify(prior))return false;
   const body=await core.hydrate(next,g.get(key(c,next.generation))??[],c);
   if(prior)fence.assertPreserves(await core.hydrate(prior,g.get(key(c,prior.generation)),c),body);
   p.set(c,structuredClone(next));return true
  }}
 }});
 const auth=uid=>({uid,token:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'google.com'}}});
 const invoke=(uid,data)=>handler({auth:auth(uid),data:{expectedUid:uid,...data}});
 const client=uid=>core.connect(transport.create({lease:{uid,guard:()=>{}},currentUid:()=>uid,call:async data=>({data:await invoke(uid,data)})}),{assertPreserves:fence.assertPreserves});
 return {handler,auth,invoke,client,get opens(){return opens},get writes(){return writes}}
}
const row=(n,text='甲😀乙'.repeat(20000))=>({id:'cycle',world:'world',updatedAt:'2026-11-29T00:00:0'+n+'Z',messages:[{text}],pilotMessages:[{id:'predecessor-v6:one',text:'保留'}]});
test('callable contract binds trusted Google UID, rejects injection and unauthorized operations before opening storage',async()=>{
 const f=fixture(),data={op:'readPointer',cycleId:'cycle',expectedUid:'a'};
 for(const request of [{data},{auth:f.auth('a'),data:{...data,uid:'b'}},{auth:f.auth('b'),data},{auth:f.auth('a'),data:{...data,cycleId:'../b'}},{auth:{uid:'a',token:{}},data},{auth:{uid:'a',token:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'anonymous'}}},data},{auth:f.auth('a'),data:{op:'delete',cycleId:'cycle'}}])await a.rejects(f.handler(request));
 a.equal(f.opens,0);a.equal(f.writes,0)
});
test('real protocol client via callable service, distinct UIDs and server verification',async()=>{
 const f=fixture(),c=f.client('a'),b=f.client('b'),p=await c.prepare(row(1));
 a.equal(f.writes,0);a.equal((await c.publish(p.token,{confirmed:true})).verified,true);a.deepEqual((await c.read('cycle')).record,row(1));a.equal(await b.read('cycle'),null);a.equal((await f.invoke('a',{op:'listPointers',cursor:null})).pointers.length,1);a.deepEqual(await f.invoke('b',{op:'listPointers',cursor:null}),{pointers:[],nextCursor:null});
 const next=await core.build(row(2));await a.rejects(f.invoke('a',{op:'createPart',cycleId:'cycle',generation:next.pointer.generation,part:{...next.parts[0],sha256:'0'.repeat(64)}}),/雜湊/);
 await f.invoke('a',{op:'createPart',cycleId:'cycle',generation:next.pointer.generation,part:next.parts[0]});
 await a.rejects(f.invoke('a',{op:'comparePublish',cycleId:'cycle',prior:(await c.read('cycle')).pointer,next:next.pointer}),/缺漏/);
 a.deepEqual((await c.read('cycle')).record,row(1))
});
test('lease revocation prevents follow-on calls and discards delayed response',async()=>{
 let uid='a',calls=0,release;const gate=new Promise(r=>release=r);
 const adapter=transport.create({lease:{uid:'a',guard:()=>{}},currentUid:()=>uid,call:async()=>{calls++;await gate;return {data:{pointer:null}}}});
 const read=adapter.readPointer('cycle');uid='b';release();await a.rejects(read,/帳號/);await a.rejects(adapter.readPointer('cycle'),/帳號/);a.equal(calls,1)
});
test('strict cloud JSON and multi-page large transfer',async()=>{
 const f=fixture(),r=row(1,'x');for(const bad of [{...r,x:new Blob(['x'])},{...r,x:undefined},{...r,x:NaN},{...r,x:[,1]},{...r,x:r.messages}])await a.rejects(core.build(bad));
 const large=row(1,'x'.repeat(5*1024*1024)),c=f.client('a'),p=await c.prepare(large);
 a.ok(p.pointer.bytes>4*1024*1024);a.equal(f.writes,0);a.equal((await c.publish(p.token,{confirmed:true})).verified,true);
 a.deepEqual((await c.read('cycle')).record,large);
 await a.rejects(f.invoke('a',{op:'readParts',cycleId:'cycle',generation:p.pointer.generation,start:-1}),/游標/);
 const staged=await core.build(row(2,'x'.repeat(140000)));const before=f.writes;
 await a.rejects(f.invoke('a',{op:'createParts',cycleId:'cycle',generation:staged.pointer.generation,parts:[staged.parts[0],staged.parts[0]]}),/重複/);a.equal(f.writes,before);
});

test('callable auth token acquired after account switch cannot address the new UID',async()=>{
 const f=fixture(),adapter=transport.create({lease:{uid:'a',guard:()=>{}},currentUid:()=> 'a',call:async data=>({data:await f.handler({auth:f.auth('b'),data})})});
 await a.rejects(adapter.readPointer('cycle'),/UID/);a.equal(f.opens,0);a.equal(f.writes,0)
});
