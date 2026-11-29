'use strict';
// Trusted Admin Firestore adapter. Injected by a separately reviewed server
// entry point. No default app, credentials or production deployment here.
const core=require('./v6-cloud-generation.js'),service=require('./v6-cloud-service.cjs'),fence=require('../gal-archive/archive-sync-fence.js');
const check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s);
// Conservative pilot quota counts every successfully staged part, including
// unpublished/orphaned and historical parts. Never refund or delete automatically.
const PILOT_LIMITS=Object.freeze({retainedRawBytes:64*1024*1024,retainedParts:2048,requestsPerUtcDay:2000});
function createAdminAdapter({db,uid,limits=PILOT_LIMITS,now=()=>Date.now()}){
 check(Object.keys(PILOT_LIMITS).every(k=>Number.isSafeInteger(limits[k])&&limits[k]>0&&limits[k]<=PILOT_LIMITS[k]),'雲端試行配額不符');
 check(db&&typeof db.doc==='function'&&typeof db.runTransaction==='function'&&id(uid),'缺少可信 Admin Firestore 或 UID');
 const ledger=db.doc('galArchiveV6Isolated/'+uid+'/internal/quota-v1');
 function state(s){
  if(!s.exists)return {version:1,retainedRawBytes:0,retainedParts:0,day:null,requests:0};
  const v=s.data();check(v&&v.version===1&&Number.isSafeInteger(v.retainedRawBytes)&&v.retainedRawBytes>=0&&Number.isSafeInteger(v.retainedParts)&&v.retainedParts>=0&&Number.isSafeInteger(v.requests)&&v.requests>=0&&(v.day===null||/^\d{4}-\d{2}-\d{2}$/.test(v.day)),'配額清冊損壞，停止雲端操作');return v
 }
 async function chargeRequest(){
  const day=new Date(now()).toISOString().slice(0,10);
  return db.runTransaction(async tx=>{
   const v=state(await tx.get(ledger));check(v.day===null||day>=v.day,'伺服器配額日期倒退');
   const requests=v.day===day?v.requests+1:1;
   check(requests<=limits.requestsPerUtcDay,'已達每日雲端試行請求上限');
   tx.set(ledger,{...v,day,requests});return true
  })
 }
 const base=c=>{check(id(c),'輪迴 ID 不符');return 'galArchiveV6Isolated/'+uid+'/cycles/'+c};
 const ref=c=>db.doc(base(c)),parts=(c,g)=>{check(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(g),'版本 ID 不符');return db.collection(base(c)+'/generations/'+g+'/parts')};
 const listPointers=async cursor=>{
  let q=db.collection('galArchiveV6Isolated/'+uid+'/cycles').orderBy('__name__').limit(101);if(cursor!==null)q=q.startAfter(cursor);
  const s=await q.get(),rows=s.docs.slice(0,100).map(d=>service.pointer(d.data(),d.id));return {pointers:rows,nextCursor:s.size>100?rows.at(-1).cycleId:null}
 };
 const readPointer=async c=>{const s=await ref(c).get();return s.exists?service.pointer(s.data(),c):null};
 const readParts=async(c,g)=>{const s=await parts(c,g).limit(service.MAX_PARTS+1).get();check(s.size<=service.MAX_PARTS,'雲端片段超限');return s.docs.map(d=>{const p=d.data();check(d.id===String(p.index),'片段文件 ID 不符');return p})};
 const createPart=async(c,g,p)=>{
  const value=await service.verifyPart(p,g),part=parts(c,g).doc(String(p.index));
  return db.runTransaction(async tx=>{
   const [quota,prior]=await Promise.all([tx.get(ledger),tx.get(part)]),v=state(quota);
   check(!prior.exists,'immutable staged part already exists');
   const retainedRawBytes=v.retainedRawBytes+value.bytes,retainedParts=v.retainedParts+1;
   check(retainedRawBytes<=limits.retainedRawBytes&&retainedParts<=limits.retainedParts,'已達保留版本容量上限；保留所有舊版及暫存，不自動清理');
   tx.create(part,value);tx.set(ledger,{...v,retainedRawBytes,retainedParts})
  })
 };
 const comparePublish=async(c,prior,next)=>{
  const p=service.pointer(next,c),old=prior===null?null:service.pointer(prior,c);
  return db.runTransaction(async tx=>{
   const pointerRef=ref(c),s=await tx.get(pointerRef),actual=s.exists?service.pointer(s.data(),c):null;
   if(!eq(actual,old))return false;
   async function readVersion(v){
    const found=await tx.get(parts(c,v.generation).limit(service.MAX_PARTS+1));
    check(found.size===v.partCount,'缺少或多出雲端片段');
    const rows=found.docs.map(d=>{const p=d.data();check(d.id===String(p.index),'片段文件 ID 不符');return p});
    for(const part of rows)await service.verifyPart(part,v.generation);
    return core.hydrate(v,rows,c)
   }
   const record=await readVersion(p);
   if(actual){
    check(p.world===actual.world&&Date.parse(p.updatedAt)>Date.parse(actual.updatedAt)&&p.generation!==actual.generation,'雲端版本前進規則不符');
    fence.assertPreserves(await readVersion(actual),record)
   }
   tx.set(pointerRef,p);return true
  })
 };
 return Object.freeze({listPointers,readPointer,readParts,createPart,comparePublish,chargeRequest})
}
module.exports=Object.freeze({createAdminAdapter,PILOT_LIMITS});
