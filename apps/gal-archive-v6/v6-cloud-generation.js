/* Isolated protocol core. No Firebase path, credentials or production writer. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6CloudGeneration=api})(globalThis,function(){
'use strict';
const FORMAT='gal-archive-v6-cloud-generation',MAX_BYTES=64*1024*1024,PART_BYTES=120*1024,MAX_PARTS=Math.ceil(MAX_BYTES/PART_BYTES),enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const check=(v,m)=>{if(!v)throw Error(m)},sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s),id=s=>typeof s==='string'&&s.length>0&&s.length<=160&&!/[\u0000-\u001f/]/.test(s),uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function digest(b){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('')}
function encode(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
function decode(s){check(typeof s==='string'&&s.length<=Math.ceil(PART_BYTES/3)*4,'片段大小錯誤');const b=Uint8Array.from(atob(s),x=>x.charCodeAt(0));check(encode(b)===s,'片段編碼不是標準 Base64');return b}
function validate(p,cycleId){
 check(p&&p.format===FORMAT&&p.version===1&&p.cycleId===cycleId&&id(p.cycleId)&&id(p.world)&&uuid(p.generation)&&sha(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=MAX_BYTES&&Number.isSafeInteger(p.partCount)&&p.partCount===Math.ceil(p.bytes/PART_BYTES)&&p.partCount<=MAX_PARTS&&typeof p.updatedAt==='string'&&Number.isFinite(Date.parse(p.updatedAt)),'版本索引不符');
 return p;
}
// Do not let JSON serialization silently erase structured-clone-only local data.
function exactJson(value){
 const seen=new Set();let count=0;
 function visit(v,depth){
  check(++count<=4000000&&depth<=128,'雲端版本結構超限');
  if(v===null||typeof v==='string'||typeof v==='boolean')return;
  if(typeof v==='number'){check(Number.isFinite(v)&&!Object.is(v,-0),'雲端版本含非無損 JSON 數值');return}
  check(v&&typeof v==='object'&&(Array.isArray(v)||Object.getPrototypeOf(v)===Object.prototype)&&!seen.has(v),'雲端版本含非 JSON 型別或共享參照，請保留本機完整備份');
  seen.add(v);
  if(Array.isArray(v))check(Object.keys(v).length===v.length&&Object.keys(v).every((k,i)=>k===String(i)),'雲端版本含非標準陣列');
  for(const k of Object.keys(v))visit(v[k],depth+1)
 }
 visit(value,0);return JSON.stringify(value)
}
async function recordDigest(record){return digest(enc.encode(exactJson(record)))}
async function build(record){
 check(record&&id(record.id)&&id(record.world)&&typeof record.updatedAt==='string'&&Number.isFinite(Date.parse(record.updatedAt)),'輪迴或版本時間不符');
 const bytes=enc.encode(exactJson(record));check(bytes.length>0&&bytes.length<=MAX_BYTES,'輪迴版本超過容量限制');
 const generation=crypto.randomUUID(),pointer={format:FORMAT,version:1,cycleId:record.id,world:record.world,generation,updatedAt:record.updatedAt,bytes:bytes.length,partCount:Math.ceil(bytes.length/PART_BYTES),sha256:await digest(bytes)},parts=[];
 for(let index=0;index<pointer.partCount;index++){const b=bytes.subarray(index*PART_BYTES,(index+1)*PART_BYTES);parts.push({generation,index,bytes:b.length,sha256:await digest(b),data:encode(b)})}
 return {pointer,parts}
}
async function hydrate(pointer,parts,cycleId){
 const p=validate(pointer,cycleId);check(Array.isArray(parts)&&parts.length===p.partCount,'版本片段缺漏或多出');
 const bytes=new Uint8Array(p.bytes),seen=new Set();
 for(const x of parts){
  check(x&&x.generation===p.generation&&Number.isSafeInteger(x.index)&&x.index>=0&&x.index<p.partCount&&!seen.has(x.index)&&sha(x.sha256),'片段身分或索引不符');seen.add(x.index);
  const b=decode(x.data),length=Math.min(PART_BYTES,p.bytes-x.index*PART_BYTES);
  check(b.length===length&&x.bytes===length&&await digest(b)===x.sha256,'片段雜湊或長度不符');bytes.set(b,x.index*PART_BYTES)
 }
 check(await digest(bytes)===p.sha256,'完整版本雜湊不符');const r=JSON.parse(dec.decode(bytes));
 check(r.id===p.cycleId&&r.world===p.world&&r.updatedAt===p.updatedAt,'正文與索引身分不符');check(await recordDigest(r)===p.sha256,'正文不是無損標準 JSON 版本');return r;
}
// Adapter contract: reads must be authoritative, immutable writes create-only,
// comparePublish must atomically compare the COMPLETE previous pointer and set
// the new one on the server. A false/unknown result never authorizes cleanup.
function connect(adapter,{assertPreserves}={}){
 check(adapter&&['readPointer','readParts','createPart','comparePublish'].every(k=>typeof adapter[k]==='function')&&typeof assertPreserves==='function','缺少版本交易與保護介面');
 const pending=new WeakMap();
 async function read(cycleId){
  check(id(cycleId),'輪迴ID不符');
  const p=await adapter.readPointer(cycleId);if(p===null)return null;
  validate(p,cycleId);const record=await hydrate(p,await adapter.readParts(cycleId,p.generation),cycleId);
  return {pointer:structuredClone(p),record};
 }
 async function prepare(record){
  exactJson(record);const next=structuredClone(record),prior=await read(next.id);
  if(prior){assertPreserves(prior.record,next);check(next.world===prior.record.world,'禁止跨世界觀替換');}
  const generation=await build(next);check(!adapter.maxBytes||generation.pointer.bytes<=adapter.maxBytes,'此雲端服務的單輪容量超限，未上傳任何片段');
  const unchanged=!!prior&&prior.pointer.sha256===generation.pointer.sha256;
  if(prior&&!unchanged)check(Date.parse(next.updatedAt)>Date.parse(prior.pointer.updatedAt),'版本時間未前進，須獨立核對');
  const token={};pending.set(token,{prior:prior?.pointer??null,generation,unchanged});
  return {token,pointer:structuredClone(generation.pointer),prior:structuredClone(prior?.pointer??null),unchanged};
 }
 async function publish(token,{confirmed=false}={}){
  check(confirmed===true,'須明確確認隔離版本發布');const x=pending.get(token);check(x,'預覽不存在或已使用');pending.delete(token);
  const {prior,generation:g,unchanged}=x,p=g.pointer;
  const current=await adapter.readPointer(p.cycleId);check(eq(current,prior),'雲端版本已變更，須重新核對');
  if(unchanged)return {status:'no-change',pointer:prior};
  if(typeof adapter.createParts==='function'){
   for(let i=0;i<g.parts.length;i+=16)await adapter.createParts(p.cycleId,p.generation,structuredClone(g.parts.slice(i,i+16)))
  }else for(const part of g.parts)await adapter.createPart(p.cycleId,p.generation,structuredClone(part));
  // Check staged bytes before publication, not merely the write response.
  await hydrate(p,await adapter.readParts(p.cycleId,p.generation),p.cycleId);
  let committed;
  try{committed=await adapter.comparePublish(p.cycleId,structuredClone(prior),structuredClone(p))}catch(cause){
   throw Object.assign(new Error('版本發布結果不明，保留所有片段並重新讀取索引',{cause}),{code:'PUBLICATION_UNKNOWN',generation:p.generation});
  }
  check(committed===true,'雲端索引衝突；未發布新版本，保留暫存片段');
  try{const v=await read(p.cycleId);check(v&&eq(v.pointer,p),'索引已另行變更');return {status:'published',pointer:v.pointer,verified:true}}catch(cause){
   throw Object.assign(new Error('發布交易已成功，但回讀未完成；不可當成未寫入',{cause}),{code:'PUBLISHED_READBACK_UNKNOWN',generation:p.generation,committed:true});
  }
 }
 return Object.freeze({read,prepare,publish,cancel:token=>pending.delete(token)});
}
return Object.freeze({FORMAT,PART_BYTES,MAX_BYTES,validate,build,hydrate,connect,exactJson,recordDigest});
});
