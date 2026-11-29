'use strict';
// Trusted Admin Firestore adapter. Injected by a separately reviewed server
// entry point. No default app, credentials or production deployment here.
const core=require('./v6-cloud-generation.js'),service=require('./v6-cloud-service.cjs'),fence=require('../gal-archive/archive-sync-fence.js');
const check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s);
// Private archive: no arbitrary cumulative capacity or daily request cap.
function createAdminAdapter({db,uid}){
 check(db&&typeof db.doc==='function'&&typeof db.runTransaction==='function'&&id(uid),'缺少可信 Admin Firestore 或 UID');
 const base=c=>{check(id(c),'輪迴 ID 不符');return 'galArchiveV6Isolated/'+uid+'/cycles/'+c};
 const ref=c=>db.doc(base(c)),parts=(c,g)=>{check(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(g),'版本 ID 不符');return db.collection(base(c)+'/generations/'+g+'/parts')};
 const listPointers=async cursor=>{
  let q=db.collection('galArchiveV6Isolated/'+uid+'/cycles').orderBy('__name__').limit(101);if(cursor!==null)q=q.startAfter(cursor);
  const s=await q.get(),rows=s.docs.slice(0,100).map(d=>service.pointer(d.data(),d.id));return {pointers:rows,nextCursor:s.size>100?rows.at(-1).cycleId:null}
 };
 const readPointer=async c=>{const s=await ref(c).get();return s.exists?service.pointer(s.data(),c):null};
 const readParts=async(c,g)=>{const s=await parts(c,g).limit(service.MAX_PARTS+1).get();check(s.size<=service.MAX_PARTS,'雲端片段超限');return s.docs.map(d=>{const p=d.data();check(d.id===String(p.index),'片段文件 ID 不符');return p})};
 const createPart=async(c,g,p)=>{
  const value=await service.verifyPart(p,g);await parts(c,g).doc(String(p.index)).create(value)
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
 return Object.freeze({listPointers,readPointer,readParts,createPart,comparePublish})
}
module.exports=Object.freeze({createAdminAdapter});
