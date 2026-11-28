(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6HeartEvidence=api})(globalThis,function(core){
'use strict';
const FORMAT='gal-archive-v6-heart-reading-approval',NAMES=Object.freeze(['睡前題','聊天','事件分類','他對我出的題與我的回答','我對他出的題與他的回答','錨相關獨立清冊']),TYPES=Object.freeze({'heart-original':'integrated-rows','heart-diagnostic':'diagnostic-sections','heart-newborn':'newborn-category'}),MAX=8*1024*1024;
const check=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),str=x=>typeof x==='string'&&x.trim().length>0,int=x=>Number.isSafeInteger(x)&&x>=0;
function validateApproval(m){
 check(m?.format===FORMAT&&m.version===1&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&Array.isArray(m.entries)&&m.entries.length>0&&m.entries.length<=1000,'不是私人閱讀核定清冊');
 const seen=new Set();for(const a of m.entries){check(core.SLOTS.includes(a.slot)&&TYPES[a.slot]===a.adapter&&hex(a.sha256)&&hex(a.sourceSha256)&&!seen.has(a.sha256)&&int(a.bytes)&&a.bytes>0&&a.bytes<=MAX&&str(a.filename)&&str(a.reviewId),'閱讀文件核定不符');seen.add(a.sha256)}
 return m;
}
const digestText=t=>core.digest(new TextEncoder().encode(t));
function inScope(source,i){check(int(i)&&i>=source.binding.start&&i<=source.binding.end,'引用超出核定閱讀範圍');return source.raw.rows[i]}
async function rowRef(source,r,kind){
 const row=inScope(source,r.index),id=r.sourceId??r.id,cp=kind==='newborn'?r.cp:r.rangeCodePoint,utf=kind==='newborn'?r.utf16:r.rangeUtf16,h=kind==='newborn'?r.sha256:r.textSha256;
 check(row?.id===id&&(!r.id||r.id===id)&&r.role===row.role&&typeof row.text==='string','來源索引、角色或ID不符');
 check(Array.isArray(cp)&&cp.length===2&&cp[0]===0&&cp[1]===[...row.text].length&&Array.isArray(utf)&&utf.length===2&&utf[0]===0&&utf[1]===row.text.length&&hex(h)&&await digestText(row.text)===h,'完整上下文雜湊或雙範圍不符');
 return {index:row.index,sourceId:row.id,role:row.role,sourceSha256:source.summary.hash,chatId:source.binding.chatId,textSha256:h,rangeUtf16:utf.slice(),rangeCodePoint:cp.slice(),scope:'whole-visible-context'};
}
function sectionName(n){if(n==='錨與支點')return NAMES[5];check(NAMES.includes(n),'未知閱讀分類');return n}
function unit(a,section,title,refs,metadata,qualifier=''){
 check(NAMES.includes(section)&&Array.isArray(refs),'閱讀分類不符');
 return {fileHash:a.sha256,filename:a.filename,slot:a.slot,section,title:String(title||section),refs,metadata,qualifier,reviewOnly:true,canonical:false,importable:false}
}
function verifyRange(source,r,rows){check(Array.isArray(r)&&r.length===2&&int(r[0])&&int(r[1])&&r[0]>=source.binding.start&&r[1]<=source.binding.end&&r[1]>=r[0]&&rows.length===r[1]-r[0]+1&&rows.every((x,i)=>x.index===r[0]+i),'分片範圍不連續')}
async function verifyFile(bytes,approval,source){
 validateApproval(approval);check(source?.summary?.zone==='heart'&&source.summary.reviewOnly===true&&source.summary.importable===false&&TYPES[source.binding.slot],'須先驗證獨立原件');
 check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供閱讀文件位元組');check(bytes.byteLength>0&&bytes.byteLength<=MAX,'閱讀文件大小超限');
 const copy=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice(),hash=await core.digest(copy),a=approval.entries.find(e=>e.sha256===hash);
 check(a&&a.bytes===copy.byteLength&&a.slot===source.binding.slot&&a.sourceSha256===source.summary.hash,'文件未核定、大小或來源不符');
 const p=core.parse(copy),out=[];
 check(p.sourceSha256===source.summary.hash,'閱讀文件原件雜湊不符');
 if(a.adapter==='integrated-rows'){
  check(p.format==='independent-chat-integrated-review'&&p.version===2&&p.status==='technical-reconciliation'&&Array.isArray(p.rows)&&p.sections?.canonical===false&&p.sections?.importable===false,'4o整合文件格式不符');
  verifyRange(source,p.range,p.rows);
  for(const r of p.rows){
   const ref=await rowRef(source,r,'integrated');check(Array.isArray(r.categories),'缺少原核定分類');
   for(const category of r.categories)out.push(unit(a,sectionName(category),'#'+r.index,[ref],r,category));
  }
 }else if(a.adapter==='diagnostic-sections'){
  check(p.version==='V2-six-section-part'&&p.sourceStatus==='failed'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&Array.isArray(p.refs)&&p.sections&&Object.keys(p.sections).length===6&&NAMES.every(k=>Object.hasOwn(p.sections,k)),'診斷六類文件格式不符');
  verifyRange(source,p.range,p.refs);
  const refs=new Map();for(const r of p.refs)refs.set(r.index,await rowRef(source,r,'diag'));
  const pick=xs=>{check(Array.isArray(xs)&&xs.every(i=>refs.has(i)),'群組引用未在本分片清冊核定');return xs.map(i=>refs.get(i))};
  const groupIndices=x=>{if(Array.isArray(x.indexes))return x.indexes;if(int(x.index))return [x.index];if(Array.isArray(x.range)&&x.range.length===2&&int(x.range[0])&&int(x.range[1])&&x.range[0]>=p.range[0]&&x.range[1]<=p.range[1]&&x.range[0]<=x.range[1])return Array.from({length:x.range[1]-x.range[0]+1},(_,i)=>x.range[0]+i);throw Error('未知群組定位格式')};
  for(const [n,s] of Object.entries(p.sections)){
   if(n===NAMES[1])for(const i of s)out.push(unit(a,n,'#'+i,pick([i]),p.refs[i-p.range[0]]));
   else if(n===NAMES[0]){
    check(Array.isArray(s.formalCandidates)&&Array.isArray(s.boundaryRows),'睡前題結構不符');
    for(const g of s.formalCandidates)out.push(unit(a,n,g.id,pick(g.indexes),g,'正式睡前題候選'));
    for(const i of s.boundaryRows)out.push(unit(a,n,'#'+i,pick([i]),p.refs[i-p.range[0]],'邊界候選'));
   }else if(n===NAMES[2]||n===NAMES[5]){
    check(Array.isArray(s.groups)&&Array.isArray(s.rows),'專題群組結構不符');pick(s.rows);
    for(const g of s.groups)out.push(unit(a,n,g.data.title||g.data.name||g.id,pick(groupIndices(g.data)),g,'候選研究群組'));
   }else {
    check(Array.isArray(s),'問答鏈結構不符');for(const g of s)out.push(unit(a,n,g.id,pick(g.sourceIndexes),g,'候選問答鏈，不等於正式題數'));
   }
  }
 }else {
  check(p.version==='V2'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&int(p.category)&&p.category>=1&&p.category<=6&&Array.isArray(p.items),'新生分類文件格式不符');
  const n=NAMES[p.category-1];check(p.title===n||(p.category===6&&str(p.title)),'新生分類名稱不符');
  const append=async(g,qualifier)=>{check(Array.isArray(g.sourceRefs)&&str(g.id),'分類群組缺少來源');const refs=[];for(const r of g.sourceRefs)refs.push(await rowRef(source,r,'newborn'));out.push(unit(a,n,g.title||g.topic||g.id,refs,g,qualifier))};
  for(const g of p.items)await append(g,'核定閱讀群組');
  for(const g of p.nonFormalOpenings||[])await append(g,'非正式開場／告別上下文，不計正式睡前題');
 }
 return {hash,slot:a.slot,adapter:a.adapter,units:out,reviewOnly:true,canonical:false,importable:false};
}
async function resolve(source,ref){
 check(ref.sourceSha256===source.summary.hash&&ref.chatId===source.binding.chatId,'禁止跨原件定位');
 return rowRef(source,{...ref,rangeCodePoint:ref.rangeCodePoint,rangeUtf16:ref.rangeUtf16},'integrated').then(()=>inScope(source,ref.index));
}
return Object.freeze({FORMAT,NAMES,TYPES,MAX,validateApproval,verifyFile,resolve});
});
