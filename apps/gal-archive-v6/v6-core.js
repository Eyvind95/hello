(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6=api})(globalThis,function(){
'use strict';
const CONTRACT='gal-archive-v6-heart-source-bindings',SCHEMA=1,HEART_DB='gal-archive-v6-heart-preview',HEART_STORE='sources';
const SLOTS=Object.freeze(['heart-original','heart-diagnostic','heart-newborn']);
const ZONES=Object.freeze({cycles:Object.freeze(['cycle-canon','cycle-archaeology','joint-research']),predecessors:Object.freeze(['predecessor-raw','predecessor-archaeology','tea-branch','live-generation','unbound-heritage']),heart:Object.freeze(['heart-raw','heart-archaeology','heart-supplement'])});
const fail=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function assertRoute(zone,kind){fail(Object.hasOwn(ZONES,zone)&&ZONES[zone].includes(kind),'資料種類與館區不符');return zone}
function validateManifest(m){
 fail(exact(m,['format','version','reviewOnly','canonical','importable','bindings'])&&m.format===CONTRACT&&m.version===SCHEMA&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&Array.isArray(m.bindings)&&m.bindings.length===3,'不是V6聊心裡私人來源綁定清冊');
 const slots=new Set(),chats=new Set(),hashes=new Set();
 for(const b of m.bindings){
  fail(exact(b,['slot','label','chatId','runId','sha256','bytes','count','status','start','end','scope'])&&SLOTS.includes(b.slot)&&!slots.has(b.slot),'來源館位重複或不明');
  fail(typeof b.label==='string'&&b.label.trim()&&b.label.length<=128&&id(b.chatId)&&id(b.runId)&&!chats.has(b.chatId)&&hex(b.sha256)&&!hashes.has(b.sha256),'來源識別不明或重複');
  fail(integer(b.bytes)&&b.bytes>0&&b.bytes<=256*1024*1024&&integer(b.count)&&b.count>0&&integer(b.start)&&integer(b.end)&&b.start<=b.end&&b.end<b.count,'來源大小或索引範圍不符');
  if(b.slot==='heart-diagnostic')fail(b.status==='failed'&&b.scope==='user-authorized-partial'&&b.start>0&&b.end===b.count-1,'局部來源必須保留failed與排除範圍');
  else fail(b.status==='completed'&&b.scope==='complete-scan'&&b.start===0&&b.end===b.count-1,'完整來源必須保留全部索引');
  slots.add(b.slot);chats.add(b.chatId);hashes.add(b.sha256);
 }
 return m;
}
async function digest(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')}
function parse(bytes){return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
async function verifyHeartSource(bytes,manifest,slot,scanner){
 assertRoute('heart','heart-raw');validateManifest(manifest);
 const b=manifest.bindings.find(x=>x.slot===slot);fail(b,'未知來源館位');
 fail(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供實際原件位元組');fail(bytes.byteLength===b.bytes,'原件大小不符');
 const sha=await digest(bytes);fail(sha===b.sha256,'原件 SHA-256 不符');
 const raw=parse(bytes);fail(scanner&&typeof scanner.validateRaw==='function','原生掃描驗證器未載入');scanner.validateRaw(raw);
 fail(raw.chatId===b.chatId&&raw.runId===b.runId&&raw.status===b.status&&raw.count===b.count&&raw.rows.length===b.count&&raw.canonical===false,'來源身分、狀態或數量不符');
 if(b.scope==='user-authorized-partial')fail(raw.evidence?.continuity===false&&raw.evidence?.topReached===false&&raw.evidence?.bottomReached===true,'局部保全證據不符');
 const rows=raw.rows.slice(b.start,b.end+1);fail(rows.every((r,i)=>r.index===b.start+i),'原始索引不連續');
 return {binding:Object.fromEntries(['slot','label','chatId','runId','sha256','bytes','count','status','start','end','scope'].map(k=>[k,b[k]])),raw,rows,summary:{zone:'heart',kind:'heart-raw',slot,hash:sha,rawCount:raw.count,scopedCount:rows.length,excludedCount:raw.count-rows.length,status:raw.status,reviewOnly:true,canonical:false,importable:false}};
}
function exactExcerpt(row,span){
 fail(row&&typeof row.text==='string'&&span&&integer(span.start)&&integer(span.end)&&span.start<span.end&&span.end<=row.text.length&&typeof span.text==='string','片段範圍不符');
 // Do not permit a cut through a UTF-16 surrogate pair.
 const split=i=>i>0&&i<row.text.length&&/[\uD800-\uDBFF]/.test(row.text[i-1])&&/[\uDC00-\uDFFF]/.test(row.text[i]);
 fail(!split(span.start)&&!split(span.end)&&row.text.slice(span.start,span.end)===span.text,'片段與原文不一致');return true;
}
function verifyReference(source,ref){
 fail(source&&source.summary?.zone==='heart'&&source.summary.reviewOnly===true&&ref?.chatId===source.binding.chatId&&ref.sourceSha256===source.summary.hash,'引用來源不符');
 fail(integer(ref.index)&&ref.index>=source.binding.start&&ref.index<=source.binding.end,'引用超出核定範圍');
 const row=source.raw.rows[ref.index];fail(row?.id===ref.sourceId&&row.role===ref.role,'引用身分不符');
 fail(Array.isArray(ref.spans)&&ref.spans.length>0,'缺少精確片段');
 let end=-1;for(const s of ref.spans){exactExcerpt(row,s);fail(s.start>=end,'片段交疊或逆序');end=s.end}return true;
}
return Object.freeze({CONTRACT,SCHEMA,HEART_DB,HEART_STORE,SLOTS,ZONES,assertRoute,validateManifest,digest,parse,verifyHeartSource,exactExcerpt,verifyReference});
});
