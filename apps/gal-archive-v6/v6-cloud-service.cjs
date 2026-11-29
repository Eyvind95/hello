'use strict';
// Callable service contract. Authentication context MUST be supplied by a trusted
// Firebase callable wrapper, never copied from JSON request bodies.
// No deployment, credentials, or production default are included.
const core=require('./v6-cloud-generation.js');
const MAX_BYTES=core.MAX_BYTES,MAX_PARTS=Math.ceil(MAX_BYTES/core.PART_BYTES),PAGE_PARTS=16;
const check=(v,m)=>{if(!v)throw Error(m)},safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const fields=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const pointerKeys=['format','version','cycleId','world','generation','updatedAt','bytes','partCount','sha256'];
function pointer(p,cycleId){
 check(fields(p,pointerKeys),'索引欄位不符');core.validate(p,cycleId);check(safeId(p.world)&&p.bytes<=MAX_BYTES&&p.partCount<=MAX_PARTS,'單輪超出目前編碼器容量');
 return Object.fromEntries(pointerKeys.map(k=>[k,p[k]]))
}
async function verifyPart(p,g){
 check(fields(p,['generation','index','bytes','sha256','data'])&&p.generation===g&&Number.isInteger(p.index)&&p.index>=0&&p.index<MAX_PARTS&&Number.isInteger(p.bytes)&&p.bytes>0&&p.bytes<=core.PART_BYTES&&sha(p.sha256)&&typeof p.data==='string'&&p.data.length===4*Math.ceil(p.bytes/3),'雲端片段格式不符');
 const bytes=Buffer.from(p.data,'base64');check(bytes.length===p.bytes&&bytes.toString('base64')===p.data,'雲端片段 Base64 不符');
 const hash=require('node:crypto').createHash('sha256').update(bytes).digest('hex');check(hash===p.sha256,'雲端片段雜湊不符');
 return structuredClone(p)
}
function createService({adapterForUid}){
 check(typeof adapterForUid==='function','缺少可信雲端資料介面');
 return async function handle(request){
  const auth=request?.auth,d=request?.data;
  check(auth&&safeId(auth.uid)&&auth.token?.galArchiveV6Cloud===true&&auth.token?.firebase?.sign_in_provider==='google.com','缺少 Google 帳號雲端試行授權');
  check(d&&typeof d.op==='string'&&(d.op==='listPointers'||safeId(d.cycleId)),'輪迴識別不符');
  const uid=auth.uid,c=d.cycleId;
  check(d.expectedUid===uid,'請求帳號與已驗證 Google UID 不一致');
  // Exact request shape prevents accidental UID / path injection.
  const shapes={listPointers:['op','cursor'],readPointer:['op','cycleId'],readParts:['op','cycleId','generation','start'],createPart:['op','cycleId','generation','part'],createParts:['op','cycleId','generation','parts'],comparePublish:['op','cycleId','prior','next']};
  check(Object.hasOwn(shapes,d.op)&&fields(d,[...shapes[d.op],'expectedUid']),'不支援的雲端操作或額外欄位');
  if(d.op==='listPointers')check(d.cursor===null||safeId(d.cursor),'雲端清冊游標不符');
  if(['readParts','createPart','createParts'].includes(d.op))check(uuid(d.generation),'版本識別不符');
  if(d.op==='readParts')check(Number.isInteger(d.start)&&d.start>=0&&d.start<=MAX_PARTS,'雲端片段游標不符');
  let p,old,part,batch;
  if(d.op==='createPart')part=await verifyPart(d.part,d.generation);
  if(d.op==='createParts'){
   check(Array.isArray(d.parts)&&d.parts.length>=1&&d.parts.length<=PAGE_PARTS,'上傳分頁片段數不符');batch=[];
   for(const v of d.parts){const verified=await verifyPart(v,d.generation);check(!batch.length||verified.index===batch.at(-1).index+1,'上傳分頁片段缺漏或重複');batch.push(verified)}
  }
  if(d.op==='comparePublish'){p=pointer(d.next,c);old=d.prior===null?null:pointer(d.prior,c);if(old)check(p.world===old.world&&Date.parse(p.updatedAt)>Date.parse(old.updatedAt)&&p.generation!==old.generation,'版本前進規則不符')}
  const a=await adapterForUid(uid);
  if(d.op==='listPointers'){
   const page=await a.listPointers(d.cursor);check(Array.isArray(page?.pointers)&&page.pointers.length<=100&&(page.nextCursor===null||safeId(page.nextCursor)),'雲端清冊不符');
   const rows=page.pointers.map(p=>{check(safeId(p?.cycleId),'清冊輪迴 ID 不符');return pointer(p,p.cycleId)});
   check(rows.every((p,i)=>p.cycleId>(i?rows[i-1].cycleId:d.cursor||''))&&(!page.nextCursor||page.nextCursor===rows.at(-1)?.cycleId),'清冊順序或游標不符');return {pointers:rows,nextCursor:page.nextCursor}
  }
  if(d.op==='readPointer'){const v=await a.readPointer(c);return {pointer:v===null?null:pointer(v,c)}}
  if(d.op==='readParts'){
   // Production adapter provides a bounded query; in-memory fixture fallback only.
   const rows=typeof a.readPartPage==='function'?await a.readPartPage(c,d.generation,d.start,PAGE_PARTS+1):(await a.readParts(c,d.generation)).filter(v=>v.index>=d.start).sort((a,b)=>a.index-b.index).slice(0,PAGE_PARTS+1);
   check(Array.isArray(rows)&&rows.length<=PAGE_PARTS+1,'雲端讀取片段分頁不符');
   for(let i=0;i<rows.length;i++){await verifyPart(rows[i],d.generation);check(rows[i].index===d.start+i,'片段缺漏、重複或錯序')}
   const page=rows.slice(0,PAGE_PARTS);return {parts:page,nextStart:rows.length>PAGE_PARTS?d.start+page.length:null}
  }
  if(d.op==='createPart'){await a.createPart(c,d.generation,part);return {staged:true}}
  if(d.op==='createParts'){
   if(typeof a.createParts==='function')await a.createParts(c,d.generation,batch);
   else for(const part of batch)await a.createPart(c,d.generation,part); // synthetic adapters only
   return {staged:true,count:batch.length}
  }
  // Adapter MUST repeat the full generation verification, preservation fence,
  // and prior-pointer CAS inside a trusted server transaction.
  const committed=await a.comparePublish(c,old,p);check(typeof committed==='boolean','發布交易回應不明');return {committed}
 }
}
module.exports=Object.freeze({MAX_BYTES,MAX_PARTS,PAGE_PARTS,createService,pointer,verifyPart});
