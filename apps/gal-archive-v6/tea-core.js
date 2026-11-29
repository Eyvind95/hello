(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-core'):root.GalArchiveV6,n?require('./people-core'):root.GalArchiveV6People);if(n)module.exports=api;else root.GalArchiveV6Tea=api})(globalThis,function(base,people){
'use strict';
const FORMAT='gal-archive-v6-tea-reading-pack',APPROVAL='gal-archive-v6-tea-reading-approval',MAX=32*1024*1024;
const CATEGORIES=Object.freeze(['tea','dessert','mutual-review','certificate-title','certificate-retelling','correction-chain','cross-reference','context','betting','quiz','easter-egg']);
const LABELS=Object.freeze({'tea':'茶','dessert':'甜點','mutual-review':'互評與跨桌聊天','certificate-title':'證書名稱與狀態','certificate-retelling':'證書重述（非原件）','correction-chain':'更正鏈','cross-reference':'跨來源證據','context':'現實聊天與茶會脈絡','betting':'賭場與猜題','quiz':'獨立考題候選（非正式十題）','easter-egg':'彩蛋轉述（非正史）'});
const check=(x,m)=>{if(!x)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x),str=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2000,num=x=>Number.isSafeInteger(x)&&x>=0,exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)),flags=x=>x?.version===1&&x.reviewOnly===true&&x.canonical===false&&x.importable===false;
const enc=new TextEncoder(),hashText=t=>base.digest(enc.encode(t));
function bytes(b,max){check((b instanceof ArrayBuffer||ArrayBuffer.isView(b))&&b.byteLength>0&&b.byteLength<=max,'檔案大小或位元組不符');return b instanceof ArrayBuffer?new Uint8Array(b.slice(0)):new Uint8Array(b.buffer,b.byteOffset,b.byteLength).slice()}
async function bind(personBytes,heart){const a=bytes(personBytes,8*1024*1024);return {manifest:people.validate(base.parse(a),heart),heart:structuredClone(heart),sha256:await base.digest(a)}}
function validateApproval(a,b){
 people.validate(b.manifest,b.heart);check(exact(a,['format','version','reviewOnly','canonical','importable','personInventorySha256','entries'])&&a.format===APPROVAL&&flags(a)&&a.personInventorySha256===b.sha256&&Array.isArray(a.entries),'茶話會閱讀核定清冊不符');
 const packages=new Set(),hashes=new Set();
 for(const e of a.entries){
  check(exact(e,['packageId','personId','sha256','bytes','deliverySha256','decision','sourceHashes','unitCount','fragmentCount'])&&id(e.packageId)&&!packages.has(e.packageId)&&b.manifest.people.some(p=>p.id===e.personId)&&hex(e.sha256)&&!hashes.has(e.sha256)&&num(e.bytes)&&e.bytes>0&&e.bytes<=MAX&&hex(e.deliverySha256)&&str(e.decision)&&num(e.unitCount)&&e.unitCount>0&&num(e.fragmentCount)&&e.fragmentCount>=e.unitCount,'核定項目不符');
  check(Array.isArray(e.sourceHashes)&&e.sourceHashes.length>0&&new Set(e.sourceHashes).size===e.sourceHashes.length&&e.sourceHashes.every(h=>hex(h)&&b.manifest.entries.some(s=>s.sha256===h&&s.kind==='tea'))&&e.sourceHashes.some(h=>b.manifest.entries.some(s=>s.sha256===h&&s.personId===e.personId&&s.kind==='tea')),'茶話會來源綁定不符');packages.add(e.packageId);hashes.add(e.sha256)
 }
 return a
}
async function resolvePack(packBytes,approval){
 const a=bytes(packBytes,MAX),hash=await base.digest(a),e=approval.entries.find(e=>e.sha256===hash);check(e&&e.bytes===a.byteLength,'閱讀候選未核定或 SHA-256 不符');
 const pack=base.parse(a);check(exact(pack,['format','version','reviewOnly','canonical','importable','packageId','personId','deliverySha256','task','limitations','units'])&&flags(pack)&&pack.format===FORMAT&&pack.packageId===e.packageId&&pack.personId===e.personId&&pack.deliverySha256===e.deliverySha256&&str(pack.task)&&Array.isArray(pack.limitations)&&pack.limitations.every(str)&&Array.isArray(pack.units)&&pack.units.length===e.unitCount,'閱讀候選身分或數量不符');
 return {pack,e}
}
// Invocation-local verified source map. Never accept caller-supplied parsed rows or cache.
async function loadSources(expected,bound,sourceInputs,scanner){
 check(Array.isArray(sourceInputs)&&sourceInputs.length===expected.length,'必須提供同批全部核定原件');
 const sources=new Map();
 for(const x of sourceInputs){const a=bytes(x,people.MAX),h=await base.digest(a);check(expected.includes(h)&&!sources.has(h),'未核定、重複或錯誤原件');const s=bound.manifest.entries.find(s=>s.sha256===h&&s.kind==='tea');check(s,'茶話會來源綁定不符');const v=await people.verify(a,bound.manifest,bound.heart,s.personId,h,scanner);sources.set(h,v)}
 return sources
}
async function verifyUnits({pack,e},sources,rowHashes){
 check(sources.size===e.sourceHashes.length&&e.sourceHashes.every(h=>sources.has(h)),'必須提供核定的全部原件');
 const used=new Set(),unitIds=new Set(),out=[];let count=0;
 for(const u of pack.units){
  check(exact(u,['id','category','title','artifact','metadata','fragments'])&&id(u.id)&&!unitIds.has(u.id)&&CATEGORIES.includes(u.category)&&str(u.title)&&exact(u.artifact,['filename','sha256','pointer'])&&str(u.artifact.filename)&&hex(u.artifact.sha256)&&str(u.artifact.pointer)&&u.metadata&&typeof u.metadata==='object'&&!Array.isArray(u.metadata)&&Array.isArray(u.fragments)&&u.fragments.length>0,'閱讀單位格式不符');unitIds.add(u.id);const fragments=[];
  for(const f of u.fragments){
   check(exact(f,['sourceSha256','index','sourceId','role','start','end','codePointStart','codePointEnd','text','sha256','sourceTextSha256','foldObserved','author','carrier','label'])&&hex(f.sourceSha256)&&num(f.index)&&str(f.sourceId)&&['user','assistant'].includes(f.role)&&num(f.start)&&num(f.end)&&num(f.codePointStart)&&num(f.codePointEnd)&&typeof f.text==='string'&&hex(f.sha256)&&hex(f.sourceTextSha256)&&[true,false,null].includes(f.foldObserved)&&[f.author,f.carrier,f.label].every(x=>x===null||str(x)),'片段資料格式不符');
   const s=sources.get(f.sourceSha256),r=s?.rows[f.index];check(r?.id===f.sourceId&&r.role===f.role,'原件來源、索引或角色不符');base.exactExcerpt(r,f);check([...r.text.slice(0,f.start)].length===f.codePointStart&&[...r.text.slice(0,f.end)].length===f.codePointEnd,'UTF-16 / Unicode位置不符');
   const key=f.sourceSha256+':'+f.index;if(!rowHashes.has(key))rowHashes.set(key,await hashText(r.text));check(rowHashes.get(key)===f.sourceTextSha256&&await hashText(f.text)===f.sha256,'片段或原始正文雜湊不符');used.add(f.sourceSha256);count++;fragments.push({...f,sourcePerson:s.binding.person})
  }out.push({...u,fragments})
 }
 check(count===e.fragmentCount&&used.size===sources.size,'片段數量或未使用來源不符');
 return {pack,entry:e,units:out,sources,fragmentCount:count,reviewOnly:true,canonical:false,importable:false}
}
async function verify(packBytes,approval,bound,sourceInputs,scanner){
 validateApproval(approval,bound);const resolved=await resolvePack(packBytes,approval),sources=await loadSources(resolved.e.sourceHashes,bound,sourceInputs,scanner);
 return verifyUnits(resolved,sources,new Map())
}
// A split delivery is atomic for display. Same person and exact delivery hash only.
async function verifyMany(packInputs,approval,bound,sourceInputs,scanner){
 validateApproval(approval,bound);
 check(Array.isArray(packInputs)&&packInputs.length>0&&packInputs.length<=64&&packInputs.every(x=>x instanceof ArrayBuffer||ArrayBuffer.isView(x))&&packInputs.reduce((n,x)=>n+x.byteLength,0)<=64*1024*1024,'閱讀分包數量或總大小超限');
 const selected=new Map();let first;
 for(const input of packInputs){const resolved=await resolvePack(input,approval),e=resolved.e;check(!selected.has(e.packageId),'未核定或重複閱讀分包');if(!first)first=e;check(e.personId===first.personId&&e.deliverySha256===first.deliverySha256,'不可混合人物或交付批次');selected.set(e.packageId,resolved)}
 const siblings=approval.entries.filter(e=>e.personId===first.personId&&e.deliverySha256===first.deliverySha256);check(siblings.length===selected.size&&siblings.every(e=>selected.has(e.packageId)),'同批閱讀分包缺漏，請選取全部分包');
 const expected=[...new Set(siblings.flatMap(e=>e.sourceHashes))],verifiedSources=await loadSources(expected,bound,sourceInputs,scanner);
 const units=[],sources=new Map(),ids=new Set(),limitations=new Set(),decisions=new Set(),rowHashes=new Map();let fragmentCount=0;
 for(const e of siblings){const v=await verifyUnits(selected.get(e.packageId),new Map(e.sourceHashes.map(h=>[h,verifiedSources.get(h)])),rowHashes);for(const u of v.units){check(!ids.has(u.id),'跨分包閱讀單位ID重複');ids.add(u.id);units.push(u)}for(const [h,s] of v.sources)sources.set(h,s);for(const l of v.pack.limitations)limitations.add(l);decisions.add(e.decision);fragmentCount+=v.fragmentCount}
 return {pack:{personId:first.personId,deliverySha256:first.deliverySha256,limitations:[...limitations]},entry:{decision:[...decisions].join('\n')},packages:siblings.map(e=>e.packageId),units,sources,fragmentCount,reviewOnly:true,canonical:false,importable:false}
}
// Navigation only. Group by verified provenance, never by matching titles or copied text.
function readingGroups(units){
 const groups=[],keys=new Map();
 for(const u of units){
  const f=u.fragments[0],primary=['primary','primaryFragments'].includes(u.metadata.layer)&&u.fragments.every(x=>x.sourceSha256===f.sourceSha256&&x.index===f.index&&x.sourceId===f.sourceId);
  let key,title;
  if(primary){key=JSON.stringify([u.category,'source-row',f.sourceSha256,f.index,f.sourceId]);title='原文 #'+f.index+'｜'+u.title}
  else{const declared=u.metadata.recordPointer,ptr=typeof declared==='string'&&declared.startsWith('/')&&(u.artifact.pointer===declared||u.artifact.pointer.startsWith(declared+'/'))?declared:u.artifact.pointer;key=JSON.stringify([u.category,'artifact',u.artifact.sha256,ptr]);title=u.title.replace(/｜#\d+$/,'')}
  let g=keys.get(key);if(!g){g={id:'group-'+groups.length,category:u.category,title,unitIds:[],fragmentCount:0};keys.set(key,g);groups.push(g)}
  g.unitIds.push(u.id);g.fragmentCount+=u.fragments.length
 }
 return groups
}
return Object.freeze({FORMAT,APPROVAL,MAX,CATEGORIES,LABELS,bind,validateApproval,verify,verifyMany,readingGroups});
});
