(function(root,factory){const node=typeof module==='object'&&module.exports,api=factory(node?require('./v6-core'):root.GalArchiveV6,node?require('./people-core'):root.GalArchiveV6People);if(node)module.exports=api;else root.GalArchiveV6Handover=api})(globalThis,function(base,people){
'use strict';
const FORMAT='gal-archive-v6-handover-inventory',MAX=64*1024*1024;
const check=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x),str=x=>typeof x==='string'&&x.trim().length>0&&x.length<=1000,positive=x=>Number.isSafeInteger(x)&&x>0;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const bytesOf=b=>{check(b instanceof ArrayBuffer||ArrayBuffer.isView(b),'須提供實際原件位元組');return b instanceof ArrayBuffer?new Uint8Array(b.slice(0)):new Uint8Array(b.buffer,b.byteOffset,b.byteLength).slice()};
async function bind(personBytes,heart){const bytes=bytesOf(personBytes),manifest=people.validate(base.parse(bytes),heart);return {manifest,sha256:await base.digest(bytes),heart:structuredClone(heart)}}
function validate(m,bound){
 people.validate(bound.manifest,bound.heart);
 check(exact(m,['format','version','reviewOnly','canonical','importable','personInventorySha256','entries'])&&m.format===FORMAT&&m.version===1&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&m.personInventorySha256===bound.sha256&&Array.isArray(m.entries),'交接稿清冊或人物名錄綁定不符');
 const ids=new Set(),versions=new Set(),sources=new Set(),owners=new Map(),blocked=new Set(bound.heart.bindings.map(b=>b.sha256));
 for(const e of m.entries){
  const person=bound.manifest.people.find(p=>p.id===e.personId);
  check(exact(e,['id','personId','person','ordinal','versionLabel','provenance','filename','sourceRef','sha256','bytes','pages'])&&id(e.id)&&!ids.has(e.id)&&person&&e.person===person.name&&positive(e.ordinal)&&str(e.versionLabel)&&['author-supplied','reconstructed-candidate','legacy-evidence'].includes(e.provenance),'交接稿身分、版本或來源性質不符');
  check(str(e.filename)&&e.filename.toLowerCase().endsWith('.pdf')&&!/[\\/\u0000-\u001f]/.test(e.filename)&&str(e.sourceRef)&&!sources.has(e.sourceRef)&&hex(e.sha256)&&positive(e.bytes)&&e.bytes<=MAX&&positive(e.pages),'交接稿檔名、證據或大小不符');
  const key=JSON.stringify([e.personId,e.ordinal]);check(!versions.has(key)&&!blocked.has(e.sha256)&&(!owners.has(e.sha256)||owners.get(e.sha256)===e.personId),'版本重複或跨人物/聊心裡來源衝突');ids.add(e.id);versions.add(key);sources.add(e.sourceRef);owners.set(e.sha256,e.personId);
 }
 return m;
}
async function verify(input,m,bound,personId,entryId){
 validate(m,bound);const e=m.entries.find(e=>e.id===entryId&&e.personId===personId);check(e,'未核定給此人物的交接稿');check((input instanceof ArrayBuffer||ArrayBuffer.isView(input))&&input.byteLength===e.bytes,'PDF 大小不符');
 const bytes=bytesOf(input);check(await base.digest(bytes)===e.sha256,'PDF SHA-256 不符');
 const ascii=b=>String.fromCharCode(...b);check(/^%PDF-[12]\.[0-9]/.test(ascii(bytes.subarray(0,8)))&&/%%EOF[\t\n\r\f ]*$/.test(ascii(bytes.subarray(Math.max(0,bytes.length-1024)))),'PDF 檔頭或檔尾不符');
 return {entry:{...e},bytes,reviewOnly:true,canonical:false,importable:false};
}
return Object.freeze({FORMAT,MAX,bind,validate,verify});
});
