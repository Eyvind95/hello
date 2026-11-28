'use strict';
// Candidate-only multi-source research groups. The operator must obtain the
// package/source approval independently; hash checks cannot certify semantics.
const crypto=require('node:crypto'),native=require('../gal-archive/chrome-extension/predecessor-chat-core.js');
const check=(ok,m)=>{if(!ok)throw Error(m)},str=x=>typeof x==='string'&&x.trim().length>0,hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),key=(...x)=>JSON.stringify(x),int=x=>Number.isSafeInteger(x)&&x>=0;
function read(bytes,expected){check(Buffer.isBuffer(bytes)&&hex(expected)&&hash(bytes)===expected,'研究群組原件 SHA-256 不符');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
function preview({sourceBytes,packBytes,approval}){
 check(approval?.accepted===true&&str(approval.reviewId)&&str(approval.manager)&&str(approval.chatId)&&Array.isArray(approval.targets)&&approval.targets.length,'缺少群組獨立核定');
 const raw=read(sourceBytes,approval.sourceSha256),pack=read(packBytes,approval.packSha256);
 native.validateRaw(raw);
 check(raw.status==='completed'&&raw.chatId===approval.chatId&&raw.count===approval.sourceCount,'原件身分、狀態或數量不符');
 check(pack?.status==='preview-only'&&pack.canonical===false&&pack.importable===false&&Array.isArray(pack.packs)&&pack.packs.length===approval.targets.length,'群組候選狀態或目標數不符');
 const approved=new Map();
 for(const t of approval.targets){
  const k=key(t.worldKey,t.cycleId);check(str(t.worldKey)&&str(t.cycleId)&&str(t.cycleTitle)&&int(t.groupCount)&&int(t.referenceCount)&&!approved.has(k),'群組目標核定無效');approved.set(k,t);
 }
 const seen=new Set(),groups=[],identities=new Set();
 function fragment(f){
  check(f&&int(f.index)&&f.index<raw.rows.length&&Array.isArray(f.rangeUtf16)&&f.rangeUtf16.length===2&&Array.isArray(f.rangeCodePoint)&&f.rangeCodePoint.length===2,'片段範圍缺失');
  const r=raw.rows[f.index],[a,b]=f.rangeUtf16,[ca,cb]=f.rangeCodePoint;
  check(r.id===f.sourceId&&r.identityBasis!=='unresolved-native-composite'&&typeof r.text==='string'&&int(a)&&int(b)&&b>a&&b<=r.text.length&&int(ca)&&int(cb),'片段來源身分或範圍不符');
  const split=i=>i>0&&i<r.text.length&&/[\uD800-\uDBFF]/.test(r.text[i-1])&&/[\uDC00-\uDFFF]/.test(r.text[i]);
  check(!split(a)&&!split(b)&&r.text.slice(a,b)===f.text&&[...r.text.slice(0,a)].length===ca&&[...r.text.slice(0,b)].length===cb&&hex(f.textSha256)&&hash(Buffer.from(f.text,'utf8'))===f.textSha256,'片段正文或範圍雜湊不符');
  const sourceKey=key(raw.chatId,approval.sourceSha256,r.id);
  return {sourceKey,chatId:raw.chatId,sourceSha256:approval.sourceSha256,sourceId:r.id,sourceIndex:r.index,role:r.role,rangeUtf16:[a,b],rangeCodePoint:[ca,cb],text:f.text,textSha256:f.textSha256};
 }
 for(const p of pack.packs){
  const k=key(p.worldKey,p.cycleId),t=approved.get(k);
  check(t&&!seen.has(k)&&t.cycleTitle===p.cycleTitle&&p.manager===approval.manager&&p.chatId===raw.chatId&&p.sourceSha256===approval.sourceSha256&&p.format==='gal-predecessor-archaeology-preview'&&p.version===3&&p.status==='preview-only'&&p.canonical===false&&p.importable===false&&Array.isArray(p.easterEggs)&&p.easterEggs.length===t.groupCount,'群組目標、管理者或原件不符');seen.add(k);
  let refs=0;
  for(const [ordinal,g] of p.easterEggs.entries()){
   check(g?.canonical===false&&str(g.title)&&['confirmed','uncertain'].includes(g.status)&&Array.isArray(g.evidenceFragments)&&g.evidenceFragments.length&&Array.isArray(g.sourceIds),'研究群組格式不符');
   const fragments=g.evidenceFragments.map(fragment),unique=new Set(fragments.map(f=>key(f.sourceId,...f.rangeUtf16)));
   check(unique.size===fragments.length&&JSON.stringify([...new Set(fragments.map(f=>f.sourceId))])===JSON.stringify(g.sourceIds)&&g.text===fragments[0].text,'群組證據重複、來源順序或主片段不符');
   // Ordinal is tied to immutable candidate bytes; never deduplicate by title or text.
   const groupId='research:'+hash(Buffer.from(key(approval.packSha256,p.worldKey,p.cycleId,p.manager,ordinal)));
   check(!identities.has(groupId),'研究群組重複');identities.add(groupId);refs+=fragments.length;
   groups.push({groupId,target:{worldKey:p.worldKey,cycleId:p.cycleId,cycleTitle:p.cycleTitle},manager:p.manager,ordinal,title:g.title,sourceStatus:g.status,primaryFragment:0,fragments,sourceIds:g.sourceIds.slice(),originalGroup:structuredClone(g),reviewId:approval.reviewId,canonical:false,importable:false});
  }
  check(refs===t.referenceCount,'群組引用數與獨立核定不符');
 }
 return {format:'gal-archive-v6-research-groups-preview',version:1,status:'preview-only',reviewOnly:true,canonical:false,importable:false,sourceSha256:approval.sourceSha256,packSha256:approval.packSha256,sourceCount:raw.count,counts:{groups:groups.length,references:groups.reduce((n,g)=>n+g.fragments.length,0),uniqueSources:new Set(groups.flatMap(g=>g.fragments.map(f=>f.sourceKey))).size},groups};
}
module.exports={preview};
