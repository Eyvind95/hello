(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6,typeof module==='object'&&module.exports?require('./heart-ending'):root.GalArchiveV6HeartEnding);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6HeartCross=api})(globalThis,function(core,ending){
'use strict';
const FORMAT='gal-archive-v6-heart-cross-approval',MAX=8*1024*1024,check=(v,m)=>{if(!v)throw Error(m)},str=x=>typeof x==='string'&&!!x.trim(),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),int=x=>Number.isSafeInteger(x)&&x>=0,flags=p=>p?.reviewOnly===true&&p.canonical===false&&p.importable===false;
const equal=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
function bytes(x,max=MAX){check(x instanceof ArrayBuffer||ArrayBuffer.isView(x),'須提供位元組');check(x.byteLength>0&&x.byteLength<=max,'檔案大小超限');return x instanceof ArrayBuffer?new Uint8Array(x.slice(0)):new Uint8Array(x.buffer,x.byteOffset,x.byteLength).slice()}
function validateApproval(a){check(a?.format===FORMAT&&a.version===1&&flags(a)&&hex(a.sourceManifestSha256)&&hex(a.imageApprovalSha256)&&hex(a.evidenceSha256)&&hex(a.endingSha256)&&int(a.evidenceBytes)&&a.evidenceBytes>0&&a.evidenceBytes<=MAX&&str(a.reviewId),'跨源私人核定不符');return a}
async function originalRow(s,r,diagnostic){
 check(int(r.index)&&r.index>=s.binding.start&&r.index<=s.binding.end,'引用超出原件核定範圍');
 const z=s.raw.rows[r.index],t=z?.text;check(z?.index===r.index&&typeof t==='string'&&z.id===(diagnostic?r.sourceId:r.id)&&z.role===r.role&&(!Object.hasOwn(r,'sourceId')||r.sourceId===z.id),'引用ID或作者不符');
 const h=await core.digest(new TextEncoder().encode(t)),cp=[...t];let text=t;
 if(diagnostic){check(s.summary.status==='failed'&&r.index>=492&&r.index<=533&&r.sourceSha256===s.summary.hash&&r.sourceTextSha256===h&&r.scope==='failed source visible rows only'&&str(r.label),'診斷引用來源或範圍不符');const u=r.rangeUtf16,c=r.rangeCodePoint;
  check(Array.isArray(u)&&u.length===2&&u.every(int)&&u[0]<u[1]&&u[1]<=t.length&&Array.isArray(c)&&c.length===2&&c.every(int)&&c[0]<c[1]&&c[1]<=cp.length&&typeof r.text==='string','精切範圍不符');check(cp.slice(0,c[0]).join('').length===u[0]&&cp.slice(0,c[1]).join('').length===u[1]&&cp.slice(c[0],c[1]).join('')===r.text&&t.slice(u[0],u[1])===r.text,'精切原文或雙字元定位不符');text=r.text
 }else check(r.sha256===h&&equal(r.cp,[0,cp.length])&&equal(r.utf16,[0,t.length])&&r.attachmentCount===(z.attachments??[]).length,'新生上下文原文或長度不符');
 return {slot:s.binding.slot,index:z.index,id:z.id,role:z.role,text,sourceSha256:s.summary.hash,textSha256:h,scope:diagnostic?'failed-visible-exact':'whole-visible-context',label:diagnostic?r.label:null};
}
async function verify({manifestBytes,approvalBytes,imageApprovalBytes,rawFiles,evidenceBytes,endingBytes,scanner}){
 const m=bytes(manifestBytes,65536),a=validateApproval(core.parse(bytes(approvalBytes,65536))),ia=bytes(imageApprovalBytes,65536),e=bytes(evidenceBytes),eb=bytes(endingBytes);
 check(await core.digest(m)===a.sourceManifestSha256&&await core.digest(ia)===a.imageApprovalSha256&&e.length===a.evidenceBytes&&await core.digest(e)===a.evidenceSha256&&await core.digest(eb)===a.endingSha256,'跨源清冊或核定文件雜湊不符');
 check(rawFiles&&Object.keys(rawFiles).length===3&&core.SLOTS.every(k=>Object.hasOwn(rawFiles,k)),'須提供三份獨立原件');
 const manifest=core.parse(m),sources={};for(const slot of core.SLOTS)sources[slot]=await core.verifyHeartSource(bytes(rawFiles[slot],256*1024*1024),manifest,slot,scanner);
 const n=sources['heart-newborn'],d=sources['heart-diagnostic'],o=sources['heart-original'],p=core.parse(e);
 check(p.task==='HEART-NEWBORN-ARCH-001'&&p.version==='V2'&&flags(p)&&p.sourceSha256===n.summary.hash&&d.summary.status==='failed'&&p.diagnosticSource?.sha256===d.summary.hash&&p.diagnosticSource.status==='failed'&&p.diagnosticSource.count===d.raw.rows.length&&str(p.diagnosticSource.scope)&&str(p.note),'跨源清冊身分不符');
 const v=await ending.verify({manifestBytes:m,approvalBytes:ia,rawBytes:rawFiles['heart-original'],evidenceBytes:eb,scanner});
 check(v.records.length===3&&Array.isArray(p.fourOSupplement)&&p.fourOSupplement.length===3,'結尾三答引用不符');
 const supplemental=new Map();for(const [i,r] of p.fourOSupplement.entries()){const z=v.records[i];check(r.supplementId===z.id&&r.role===z.role&&r.textSha256===z.textSha256&&r.nativeMessageId===null&&r.unicodeCodePoints===z.unicodeCodePoints&&r.utf16Count===z.utf16Count&&r.sourceKind===z.sourceKind&&r.sourceRawSha256===o.summary.hash&&equal(r.sourceImages,z.images.map(x=>x.suffix))&&str(r.sourcePath),'外部三答引用不符');supplemental.set(z.id,{slot:o.binding.slot,id:z.id,role:z.role,text:z.text,textSha256:z.textSha256,sourceSha256:o.summary.hash,scope:'external-confirmed-transcription',nativeMessageId:null,relatedIndex:z.related?.index??null})}
 check(Array.isArray(p.diagnosticExactRefs)&&p.diagnosticExactRefs.length===11,'診斷精切清冊數量不符');const exact=new Map();
 for(const r of p.diagnosticExactRefs){check(!exact.has(r.index),'診斷精切清冊重複');exact.set(r.index,{original:r,verified:await originalRow(d,r,true)})}
 check(Array.isArray(p.entries)&&p.entries.length===3,'跨聊天專題數量不符');
 const used=new Set(),groups=[];let nr=0,dr=0,sr=0;
 for(const [i,g] of p.entries.entries()){check(g.id==='X0'+(i+1)&&str(g.topic)&&str(g.conclusion)&&Array.isArray(g.newbornRefs)&&Array.isArray(g.diagnosticRefs)&&equal(g.newborn,g.newbornRefs.map(x=>x.index))&&equal(g.diag,g.diagnosticRefs.map(x=>x.index))&&g.newborn.length===[14,16,15][i]&&g.diag.length===[6,1,4][i]&&new Set(g.newborn).size===g.newborn.length&&new Set(g.diag).size===g.diag.length,'專題來源索引或數量不符');
  const refs=[];for(const r of g.newbornRefs){refs.push(await originalRow(n,r,false));nr++}
  for(const r of g.diagnosticRefs){const x=exact.get(r.index);check(x&&!used.has(r.index)&&Object.keys(r).length===Object.keys(x.original).length&&Object.keys(x.original).every(k=>Array.isArray(x.original[k])?equal(x.original[k],r[k]):x.original[k]===r[k]),'診斷群組與精切清冊不符');used.add(r.index);refs.push(x.verified);dr++}
  if(i===0){check(equal(g.other,['ENDING-1','ENDING-2','ENDING-3']),'三答跨源順序不符');for(const id of g.other){refs.push(supplemental.get(id));sr++}}else check(!Object.hasOwn(g,'other'),'不得添加未核定三答關聯');
  groups.push({id:g.id,topic:g.topic,conclusion:g.conclusion,refs,qualifier:'已核定考古對讀結論；非新史實、非同一人格或記憶機制證明'});
 }
 check(used.size===exact.size&&nr===45&&dr===11&&sr===3,'跨源引用覆蓋不符');
 return {groups,counts:{newborn:nr,diagnostic:dr,supplement:sr},sourceSummaries:core.SLOTS.map(slot=>sources[slot].summary),limits:[p.note,p.diagnosticSource.scope,'三答僅作引用，正文計數不增加；三份原件不得合併。','未載入截圖位元組；需要圖證請使用圖片或三答閱讀器。'],reviewOnly:true,canonical:false,importable:false};
}
return Object.freeze({FORMAT,MAX,validateApproval,verify});
});
