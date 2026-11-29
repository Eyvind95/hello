(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6,typeof module==='object'&&module.exports?require('./heart-images'):root.GalArchiveV6HeartImages);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6HeartEnding=api})(globalThis,function(core,images){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},str=x=>typeof x==='string'&&!!x.trim(),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),int=x=>Number.isSafeInteger(x)&&x>=0;
const slot='heart-original',kind='user-supplied-screenshot-transcription';
function bytes(x,max){check(x instanceof ArrayBuffer||ArrayBuffer.isView(x),'缺少原始位元組');check(x.byteLength>0&&x.byteLength<=max,'檔案大小超限');return x instanceof ArrayBuffer?new Uint8Array(x.slice(0)):new Uint8Array(x.buffer,x.byteOffset,x.byteLength).slice()}
async function verify({manifestBytes,approvalBytes,rawBytes,evidenceBytes,imageFiles=[],scanner}){
 const m=bytes(manifestBytes,65536),a=bytes(approvalBytes,65536),raw=bytes(rawBytes,256*1024*1024),b=bytes(evidenceBytes,images.MAX);
 const approval=images.validateApproval(core.parse(a));check(await core.digest(m)===approval.sourceManifestSha256,'私人來源清冊未核定');
 const source=await core.verifyHeartSource(raw,core.parse(m),slot,scanner),entry=approval.entries.find(x=>x.slot===slot);
 check(entry?.kind==='external-screenshot'&&entry.sourceSha256===source.summary.hash&&entry.bytes===b.length&&await core.digest(b)===entry.sha256,'三答補件未核定');
 const p=core.parse(b),s=p.source,n=p.counting;
 check(p.format==='independent-chat-body-supplement'&&p.version===1&&p.status==='user-confirmed-body-supplement'&&p.canonical===false&&p.importable===false&&p.section==='結尾三答'&&str(p.title)&&str(p.userAuthorization)&&s?.chatId===source.binding.chatId&&s.runId===source.binding.runId&&s.rawSha256===source.summary.hash&&s.rawCount===source.raw.rows.length,'三答補件身分不符');
 check(n?.rawScanRows===s.rawCount&&n.externalConfirmedAssistantReplies===3&&n.combinedBodyRecordCount===s.rawCount+3&&str(n.notClaim)&&Array.isArray(p.rows)&&p.rows.length===3&&Array.isArray(p.images)&&p.images.length===entry.count&&entry.count===19&&Array.isArray(p.limitations)&&p.limitations.every(str),'三答正文計數或限制不符');
 const catalog=new Map(),hashes=new Set();
 for(const im of p.images){check(int(im.suffix)&&!catalog.has(im.suffix)&&str(im.filename)&&str(im.source)&&int(im.bytes)&&im.bytes>0&&im.bytes<=images.MAX&&hex(im.sha256)&&!hashes.has(im.sha256),'截圖清冊不符');catalog.set(im.suffix,{suffix:im.suffix,filename:im.filename,bytes:im.bytes,sha256:im.sha256,source:im.source});hashes.add(im.sha256)}
 const used=new Set(),records=[];
 for(const [i,r] of p.rows.entries()){
  check(r.supplementId==='ENDING-'+(i+1)&&r.order===i+1&&r.role==='assistant'&&r.category==='正文・結尾三答'&&r.nativeMessageId===null&&r.sourceTime===null&&r.sourceKind===kind&&r.transcriptionStatus==='visible-body-manually-transcribed; formatting normalized'&&str(r.screenClock)&&str(r.note)&&str(r.text),'三答身分或轉錄性質不符');
  check(hex(r.textSha256)&&r.unicodeCodePoints===[...r.text].length&&r.utf16Count===r.text.length&&await core.digest(new TextEncoder().encode(r.text))===r.textSha256,'三答全文雜湊或字元數不符');
  check(Array.isArray(r.sourceImages)&&r.sourceImages.length===[7,8,4][i],'三答各組截圖數不符');
  const refs=r.sourceImages.map(suffix=>{check(catalog.has(suffix)&&!used.has(suffix),'截圖重複或缺漏');used.add(suffix);return catalog.get(suffix)});
  let related=null;
  if(i<2)check(r.relatedSourceIndex===null,'不得猜補早期原件位置');
  else {check(r.relatedSourceIndex===source.binding.end&&source.raw.rows[r.relatedSourceIndex]?.role==='user','第三答關聯原件不符');const row=source.raw.rows[r.relatedSourceIndex];related={index:row.index,id:row.id,role:row.role,text:row.text,sourceSha256:source.summary.hash,qualifier:'僅為補件關聯，不是原生答覆配對證明'}}
  records.push({id:r.supplementId,order:r.order,role:r.role,text:r.text,textSha256:r.textSha256,unicodeCodePoints:r.unicodeCodePoints,utf16Count:r.utf16Count,screenClock:r.screenClock,sourceTime:null,nativeMessageId:null,note:r.note,sourceKind:kind,transcriptionStatus:r.transcriptionStatus,related,images:refs});
 }
 check(used.size===catalog.size,'截圖覆蓋不完整');
 check(Array.isArray(p.anchorCrossReferences)&&p.anchorCrossReferences.length===3&&p.anchorCrossReferences.every((x,i)=>x.supplementId===records[i].id&&str(x.kind)),'錨專題補件索引不符');
 records.forEach((r,i)=>{r.anchorReference=p.anchorCrossReferences[i].kind});
 check(Array.isArray(imageFiles),'圖片選取格式不符');
 // Optional full-image verification; text-only mode must never claim image bytes verified.
 let verifiedImages=[];if(imageFiles.length){const v=await images.verify({manifestBytes:m,approvalBytes:a,rawBytes:raw,slot,evidenceBytes:b,imageFiles,scanner});check(v.images.length===19,'圖片驗收數不符');for(const r of records){const group=v.images.filter(x=>x.group===r.id);check(group.length===r.images.length&&group.every((x,i)=>x.sha256===r.images[i].sha256),'圖片群組順序不符')}verifiedImages=v.images}
 return {title:p.title,records,counts:{rawScanRows:n.rawScanRows,externalConfirmedAssistantReplies:3,combinedBodyRecordCount:n.combinedBodyRecordCount},countLimit:n.notClaim,limits:p.limitations.slice(),sourceSha256:source.summary.hash,evidenceSha256:entry.sha256,imageBytesVerified:verifiedImages.length,verifiedImages,reviewOnly:true,canonical:false,importable:false};
}
return Object.freeze({verify});
});
