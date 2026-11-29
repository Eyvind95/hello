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
 const seal=(c,g)=>parts(c,g).parent;
 const sealMatches=(snapshot,p)=>{if(!snapshot.exists)return false;const v=snapshot.data();return v?.version===1&&Object.keys(v).length===2&&eq(service.pointer(v.pointer,p.cycleId),p)};
 const readPartPage=async(c,g,start,limit)=>{
  const s=await parts(c,g).orderBy('index').startAt(start).limit(limit).get();
  return s.docs.map(d=>{const p=d.data();check(d.id===String(p.index),'片段文件 ID 不符');return p})
 };
 const createPart=async(c,g,p)=>{
  const value=await service.verifyPart(p,g),part=parts(c,g).doc(String(p.index)),fenceRef=seal(c,g);
  return db.runTransaction(async tx=>{
   const [frozen,existing]=await Promise.all([tx.get(fenceRef),tx.get(part)]);
   check(!frozen.exists,'版本已封存，不允許新增片段');check(!existing.exists,'immutable staged part already exists');tx.create(part,value)
  })
 };
 const createParts=async(c,g,batch)=>{
  check(Array.isArray(batch)&&batch.length>=1&&batch.length<=service.PAGE_PARTS,'上傳分頁大小不符');
  const values=[];for(const p of batch){const v=await service.verifyPart(p,g);check(!values.length||v.index===values.at(-1).index+1,'上傳分頁索引不符');values.push(v)}
  const fenceRef=seal(c,g),refs=values.map(p=>parts(c,g).doc(String(p.index)));
  return db.runTransaction(async tx=>{
   const [frozen,...existing]=await tx.getAll(fenceRef,...refs);
   check(!frozen.exists,'版本已封存，不允許新增片段');
   for(let i=0;i<values.length;i++){
    const p=values[i],s=existing[i];
    if(s.exists){const old=await service.verifyPart(s.data(),g);check(['generation','index','bytes','sha256','data'].every(k=>old[k]===p[k]),'重送片段內容不同，禁止覆寫')}
    else tx.create(refs[i],p)
   }
  })
 };
 const comparePublish=async(c,prior,next)=>{
  const p=service.pointer(next,c),old=prior===null?null:service.pointer(prior,c);
  const pointerRef=ref(c),sealRef=seal(c,p.generation);
  // Freeze this generation in a small transaction before large verification.
  // All writes through this adapter read the same seal, so no late additions
  // can race the verification. External privileged writers must not mutate it.
  const frozen=await db.runTransaction(async tx=>{
   const [s,f]=await Promise.all([tx.get(pointerRef),tx.get(sealRef)]),actual=s.exists?service.pointer(s.data(),c):null;
   if(!eq(actual,old))return false;
   if(f.exists)check(sealMatches(f,p),'封存版本索引不符');
   else tx.create(sealRef,{version:1,pointer:p});
   return true
  });
  if(!frozen)return false;
  async function readVersion(v){
   const frozen=await seal(c,v.generation).get();
   check(sealMatches(frozen,v),'雲端版本缺少可信封存');
   const rows=[];
   for(let start=0;start<v.partCount;start+=service.PAGE_PARTS){
    const page=await readPartPage(c,v.generation,start,Math.min(service.PAGE_PARTS,v.partCount-start));
    check(page.length===Math.min(service.PAGE_PARTS,v.partCount-start),'缺少雲端片段');
    for(const part of page){await service.verifyPart(part,v.generation);check(part.index===rows.length,'片段缺漏或重複');rows.push(part)}
   }
   check((await readPartPage(c,v.generation,v.partCount,1)).length===0,'多出雲端片段');
   // Also count documents without an index field, which an ordered query omits.
   const count=await parts(c,v.generation).count().get();check(count.data().count===v.partCount,'缺少或多出雲端片段');
   return core.hydrate(v,rows,c)
  }
  const record=await readVersion(p);
  if(old){
   check(p.world===old.world&&Date.parse(p.updatedAt)>Date.parse(old.updatedAt)&&p.generation!==old.generation,'雲端版本前進規則不符');
   fence.assertPreserves(await readVersion(old),record)
  }
  return db.runTransaction(async tx=>{
   const [s,f]=await Promise.all([tx.get(pointerRef),tx.get(sealRef)]),actual=s.exists?service.pointer(s.data(),c):null;
   if(!eq(actual,old))return false;
   check(sealMatches(f,p),'封存索引已變更');tx.set(pointerRef,p);return true
  })
 };

 return Object.freeze({listPointers,readPointer,readParts,readPartPage,createPart,createParts,comparePublish})
}
module.exports=Object.freeze({createAdminAdapter});
