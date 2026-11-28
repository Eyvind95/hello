(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6People=api})(globalThis,function(core){
'use strict';
const FORMAT='gal-archive-v6-personal-source-inventory',MAX=256*1024*1024;
const check=(v,m)=>{if(!v)throw Error(m)},str=x=>typeof x==='string'&&x.trim().length>0&&x.length<=1000,hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),int=x=>Number.isSafeInteger(x)&&x>=0;
function validate(m,heart){
 core.validateManifest(heart);
 check(m?.format===FORMAT&&m.version===1&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&Array.isArray(m.people)&&Array.isArray(m.entries),'私人前輩來源清冊格式不符');
 const people=new Map(),hashes=new Set(),chatOwners=new Map(),blocked=new Set(heart.bindings.flatMap(b=>[b.chatId,b.sha256]));
 for(const p of m.people){check(str(p.id)&&str(p.name)&&['predecessor','junior'].includes(p.role)&&!people.has(p.id),'人物身分重複或無效');people.set(p.id,p)}
 for(const e of m.entries){
  check(people.has(e.personId)&&e.person===people.get(e.personId).name&&['original','supplement','tea'].includes(e.kind)&&str(e.filename)&&str(e.chatId)&&hex(e.sha256)&&!hashes.has(e.sha256)&&int(e.bytes)&&e.bytes>0&&e.bytes<=MAX&&int(e.rows)&&e.rows>0,'來源綁定不符');
  check(!blocked.has(e.chatId)&&!blocked.has(e.sha256),'聊心裡不可進入前輩館');
  const expected=e.kind==='tea'?'gal-predecessor-branch-chat':'gal-predecessor-chat';
  if(e.rowField==='candidateRows')check(e.kind==='original'&&e.format==='gal-predecessor-prefix-supplement-evidence'&&['joined-evidence','joined-observed-prefix'].includes(e.status),'接合來源不得升格或混入茶話會');
  else check(e.rowField==='rows'&&e.format===expected&&e.status==='completed','來源格式、分支或狀態不符');
  const owner=JSON.stringify([e.personId,e.kind]);check(!chatOwners.has(e.chatId)||chatOwners.get(e.chatId)===owner,'同一聊天不可分配不同人物或範圍');chatOwners.set(e.chatId,owner);hashes.add(e.sha256);
 }
 return m
}
async function verify(bytes,m,heart,personId,hash,scanner){
 validate(m,heart);const e=m.entries.find(x=>x.sha256===hash&&x.personId===personId);check(e,'來源未核定給此人物');
 check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供原件位元組');check(bytes.byteLength===e.bytes,'原件大小不符');
 const a=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice();check(await core.digest(a)===e.sha256,'原件 SHA-256 不符');
 const raw=core.parse(a);check(raw?.format===e.format&&raw.version===1&&raw.chatId===e.chatId&&raw.status===e.status&&raw.canonical===false,'原件身分或狀態不符');
 check(scanner&&typeof scanner.validateRows==='function','掃描核心未載入');
 if(e.rowField==='candidateRows'){
  check(raw.importable===false&&raw.continuity===false&&Array.isArray(raw.rows)&&raw.count===raw.rows.length&&scanner.sourceId(raw.sourceUrl)===raw.chatId,'接合證據限制不符');
  // Read-only candidate display; do not certify join, observed opening or importability.
  scanner.validateRows(raw.candidateRows);
 }else if(e.kind==='tea')scanner.validateBranch(raw);else scanner.validateRaw(raw);
 const rows=raw[e.rowField];check(Array.isArray(rows)&&rows.length===e.rows&&rows.every((r,i)=>r.index===i)&&new Set(rows.map(r=>r.id)).size===rows.length,'來源索引或數量不符');
 return {binding:{...e},raw,rows,summary:{zone:'predecessors',kind:e.kind,status:e.status,rowField:e.rowField,count:rows.length,reviewOnly:true,canonical:false,importable:false,openingVerified:e.rowField==='candidateRows'?null:e.kind==='tea'?null:raw.evidence?.topReached===true}};
}
return Object.freeze({FORMAT,MAX,validate,verify});
});