(function(root,factory){const node=typeof module==='object'&&module.exports;const api=factory(node?require('./candidate-core'):root.GalArchiveV6Candidates,node?require('../gal-archive/chrome-extension/predecessor-chat-core.js'):root.GalPredecessorChat,node?require('./v6-core'):root.GalArchiveV6);if(node)module.exports=api;else root.GalArchiveV6CycleBridge=api})(globalThis,function(candidate,native,core){
'use strict';
const fields=Object.freeze(['pilotMessages','quizLogs','casinoLogs','realChatLogs','rejectedEvents','easterEggs']);
const encoder=new TextEncoder(),hash=b=>core.digest(b),bytes=s=>encoder.encode(s),check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),key=(...v)=>JSON.stringify(v),str=x=>typeof x==='string'&&!!x.trim();
const gap='\n\n〔考古片段間隔：此處不是連續原文〕\n\n';
const sameUnchanged=(a,b)=>eq(Object.fromEntries(Object.entries(a).filter(([k])=>!fields.includes(k))),Object.fromEntries(Object.entries(b).filter(([k])=>!fields.includes(k))));
async function plan({records,candidateBytes,candidateApproval,heartManifest,sourceBytes,repairOrder=false}){
 check(Array.isArray(records)&&(sourceBytes instanceof ArrayBuffer||ArrayBuffer.isView(sourceBytes)),'缺少實際輪迴快照或原件');
 sourceBytes=sourceBytes instanceof ArrayBuffer?new Uint8Array(sourceBytes.slice(0)):new Uint8Array(sourceBytes.buffer,sourceBytes.byteOffset,sourceBytes.byteLength).slice();
 records=structuredClone(records);heartManifest=structuredClone(heartManifest);candidateApproval=structuredClone(candidateApproval);
 const v=await candidate.verify(candidateBytes,candidateApproval,heartManifest,'cycles'),p=v.payload,r=p.result;
 check(['section-ledger','reviewed-spans'].includes(p.mode)&&(await hash(sourceBytes))===r.sourceSha256&&v.record.binding.reviewId===r.reviewId,'候選來源或核定不符');
 const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(sourceBytes));
 const joined=p.mode==='reviewed-spans'&&raw.format==='gal-predecessor-prefix-supplement-evidence'&&['joined-evidence','joined-observed-prefix'].includes(raw.status);
 let sourceRows;
 if(joined){check(raw.version===1&&raw.canonical===false&&raw.importable===false&&raw.continuity===false&&raw.fidelity==='rendered-dom'&&Array.isArray(raw.rows)&&raw.count===raw.rows.length&&native.sourceId(raw.sourceUrl)===raw.chatId,'接合原件證據限制不符');native.validateRows(raw.candidateRows);sourceRows=raw.candidateRows}
 else{native.validateRaw(raw);check(raw.status==='completed','原件狀態不符');sourceRows=raw.rows}
 check(Array.isArray(sourceRows)&&sourceRows.length===r.counts.rows&&sourceRows.every((row,i)=>row.index===i)&&new Set(sourceRows.map(row=>row.id)).size===sourceRows.length,'原件列數或來源索引不符');
 check(!heartManifest.bindings.some(x=>x.chatId===raw.chatId||x.sha256===r.sourceSha256),'私人館不可跨館');
 const ids=new Set();for(const c of records){check(c&&str(c.id)&&!ids.has(c.id),'輪迴快照 ID 重複');ids.add(c.id)}
 async function ref(f){const row=sourceRows[f.sourceIndex],a=f.rangeUtf16[0],b=f.rangeUtf16[1];
 check(row&&row.id===f.sourceId&&row.role===f.role&&f.chatId===raw.chatId&&row.identityBasis!=='unresolved-native-composite'&&b<=row.text.length&&row.text.slice(a,b)===f.text&&(await hash(bytes(f.text)))===f.textSha256&&eq(f.rangeCodePoint,[[...row.text.slice(0,a)].length,[...row.text.slice(0,b)].length]),'原文片段或來源身分不符');
 const split=i=>i>0&&i<row.text.length&&/[\uD800-\uDBFF]/.test(row.text[i-1])&&/[\uDC00-\uDFFF]/.test(row.text[i]);check(!split(a)&&!split(b),'Unicode 邊界不符');
 return {row,span:{sourceId:row.id,index:row.index,role:row.role,rangeUtf16:f.rangeUtf16.slice(),rangeCodePoint:f.rangeCodePoint.slice(),textSha256:f.textSha256}};
 }
 async function ordinary(t,s,g){
  const fs=await Promise.all(g.fragments.map(ref)),first=fs[0],row=first.row;
  check(fs.every(x=>x.row.id===row.id)&&fs.every((x,i)=>i===0||x.span.rangeUtf16[0]>=fs[i-1].span.rangeUtf16[1]),'普通片段非同源、逆序或重疊');
  const spans=fs.map(x=>x.span),decision=g.decision?await ref(g.decision):null;
  const stable='predecessor-v6:'+s+':'+await hash(bytes(key(t.worldKey,t.cycleId,r.manager,raw.chatId,spans.map(x=>[x.sourceId,x.rangeUtf16]),decision?[decision.span.sourceId,decision.span.rangeUtf16]:null)));
  const data={id:stable,role:row.role==='user'?'me':'ai',manager:row.role==='assistant'?r.manager:'',text:g.fragments.map(f=>f.text).join(gap),images:[],sourceCreatedAt:typeof row.sourceCreatedAt==='string'&&Number.isFinite(Date.parse(row.sourceCreatedAt))?row.sourceCreatedAt:null,predecessorSource:{chatId:raw.chatId,sha256:r.sourceSha256,id:row.id,index:row.index,attachments:structuredClone(row.attachments),sourceStatus:raw.status,...(joined?{rowField:'candidateRows',continuity:false}:{}),canonical:false,archaeologyVersion:6,manager:r.manager,reviewId:r.reviewId,fragments:spans,displayBasis:spans.length===1?'exact-single-span':'explicit-gap-marked-display'}};
  if(decision)data.rejectedEvidence={status:'declined',canonical:false,title:g.originalEntry.title,decisionSourceId:decision.row.id,decisionIndex:decision.row.index,decisionText:g.decision.text,decisionAttachments:structuredClone(decision.row.attachments),decisionSpan:decision.span};
  return data;
 }
 async function egg(t,g){
  const refs=await Promise.all(g.fragments.map(ref));
  // Legacy field is text. Keep separate, labeled evidence blocks, not a new
  // claim that this is one continuous source quotation.
  const id=await hash(bytes(key(t.worldKey,t.cycleId,r.manager,raw.chatId,g.title,refs.map(x=>[x.span.sourceId,x.span.rangeUtf16]))));
  const header='【V6彩蛋證據 '+id+'】';
  return {header,body:header+'\n'+r.manager+'｜'+g.title+'｜'+(g.sourceStatus==='confirmed'?'已確認':'待確認')+'\n來源原件 SHA-256：'+r.sourceSha256+'\n'+g.fragments.map((f,i)=>'【片段 '+(i+1)+'｜'+f.role+'｜#'+f.sourceIndex+'｜'+f.sourceId+'｜UTF-16 '+f.rangeUtf16.join('–')+'｜SHA-256 '+f.textSha256+'】\n'+f.text).join('\n\n')+'\n【V6彩蛋證據結束 '+id+'】'};
 }
 const changes=[];for(const t of r.targets){const b=t.target,old=records.find(c=>c.id===b.cycleId);
 check(old&&old.world===b.worldKey&&old.title===b.cycleTitle,'找不到唯一且完整符合的既有輪迴：'+b.cycleTitle);
 const after=structuredClone(old),counts={};
 for(const s of fields.filter(x=>x!=='easterEggs')){
  const prior=old[s]??[];check(Array.isArray(prior),'舊分頁格式不符：'+s);
  const seen=new Map();for(const x of prior){check(str(x.id)&&!seen.has(x.id),'既有紀錄 ID 重複');seen.set(x.id,x)}
  const next=structuredClone(prior),incomingRanges=new Map(),verified=[];let added=0,unchanged=0;
  // Old automated entries may carry sourceEventId, not the native source ID.
  // A manager name or exact text is a conflict signal, never ownership proof.
  const unbound=prior.filter(x=>!str(x.predecessorSource?.chatId)||!str(x.predecessorSource?.id));
  if(t[s].length)for(const x of unbound)check(x.manager!==r.manager,'舊紀錄來源未綁定且同前輩，需獨立核對：'+s+'｜'+x.id);
  for(const g of t[s]){const row=await ordinary(b,s,g),existing=seen.get(row.id),rs=row.predecessorSource,oldRanges=incomingRanges.get(rs.id)||[];
   const overlaps=(a,b)=>a.rangeUtf16[0]<b.rangeUtf16[1]&&b.rangeUtf16[0]<a.rangeUtf16[1];
   check(!oldRanges.some(a=>rs.fragments.some(b=>overlaps(a,b))),'同分頁候選片段交疊，需獨立核對：'+s);
   incomingRanges.set(rs.id,[...oldRanges,...rs.fragments]);
   const legacyApi=typeof module==='object'&&module.exports?require('../gal-archive/archive-pilot-import.js'):globalThis.ArchivePilotImport;
   if(!existing){const alias=legacyApi?.aliasMatch(prior,row);if(alias){verified.push({...row,id:alias.id});unchanged++;continue}check(!legacyApi?.crossSchemeConflict(prior,row,sourceRows),'疑似跨掃描版本重複，請先核定別名：'+s)}
   verified.push(row);
   for(const x of unbound)if((!str(x.manager)||x.manager===r.manager)&&x.role===row.role&&typeof x.text==='string'&&x.text.trim())check(x.text!==row.text&&!g.fragments.some(f=>f.text===x.text),'舊紀錄未綁定且文字相同，可能重複，需獨立核對：'+s+'｜'+x.id);
   if(existing){const old=existing.predecessorSource;check(existing.role===row.role&&existing.manager===row.manager&&existing.text===row.text&&old?.chatId===rs.chatId&&old?.id===rs.id&&old?.sha256===rs.sha256&&old?.index===rs.index&&old?.manager===rs.manager&&eq(old?.fragments,rs.fragments)&&eq(existing.rejectedEvidence,row.rejectedEvidence),'既有 V6 片段曾修改或來源不同，須獨立修正：'+s);unchanged++;continue}
   // Do not silently overlap an old importer row or a different V6 selection.
   const peers=prior.filter(x=>x.predecessorSource?.chatId===raw.chatId&&x.predecessorSource?.id===row.predecessorSource.id);
   for(const x of peers){const prev=x.predecessorSource;check(prev.archaeologyVersion===6&&prev.manager===r.manager&&prev.sha256===r.sourceSha256&&Array.isArray(prev.fragments),'存在同源舊版資料，需先核對修正版：'+s);check(!prev.fragments.some(a=>row.predecessorSource.fragments.some(b=>a.rangeUtf16[0]<b.rangeUtf16[1]&&b.rangeUtf16[0]<a.rangeUtf16[1])),'既有 V6 片段範圍交疊，需獨立修正：'+s)}
   check(!seen.has(row.id),'新片段 ID 重複');seen.set(row.id,row);next.push(row);added++;
  }
  verified.sort((a,b)=>a.predecessorSource.index-b.predecessorSource.index||a.predecessorSource.fragments[0].rangeUtf16[0]-b.predecessorSource.fragments[0].rangeUtf16[0]);
  // Browser script order may differ; resolve the shared helper at call time.
  const orderer=typeof module==='object'&&module.exports?require('../gal-archive/archive-pilot-import.js').mergeVerifiedOrder:globalThis.ArchivePilotImport?.mergeVerifiedOrder;
  check(typeof orderer==='function','來源排序核心未載入');
  const ordered=orderer(prior,next,verified,repairOrder);if(!eq(prior,ordered.rows))after[s]=ordered.rows;
  counts[s]={before:prior.length,after:ordered.rows.length,added,unchanged,order:ordered.order};
 }
 let text=old.easterEggs??'';check(typeof text==='string','舊彩蛋格式不符');let added=0,unchanged=0;
 const oldHeader='【'+r.manager+'・考古候選｜'+raw.chatId+'｜';
 check(!t.easterEggs.length||!text.includes(oldHeader),'存在同源舊版彩蛋，需獨立核對');
 for(const g of t.easterEggs){const x=await egg(b,g);if(text.includes(x.header)){check(text.includes(x.body),'既有彩蛋證據文字曾修改');unchanged++;continue}text+=(text?'\n\n':'')+x.body;added++}
 if(added)after.easterEggs=text;counts.easterEggs={beforeChars:(old.easterEggs??'').length,afterChars:text.length,added,unchanged};
 check(sameUnchanged(old,after),'非考古欄位發生變更');changes.push({target:b,before:structuredClone(old),after,counts,beforeSha256:await hash(bytes(JSON.stringify(old))),afterSha256:await hash(bytes(JSON.stringify(after)))});
 }
 return {format:'gal-archive-v6-existing-cycle-plan',version:1,status:'preview-only',canonical:false,importable:false,candidateSha256:v.record.hash,sourceSha256:r.sourceSha256,reviewId:r.reviewId,changes};
}
const BUNDLE='gal-archive-v6-cycle-review-bundle',TRUST='gal-archive-v6-cycle-review-trust',MAX=128*1024*1024;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function validateTrust(t){check(exact(t,['format','version','heartManifest','candidateApproval'])&&t.format===TRUST&&t.version===1,'缺少獨立私人核定設定');core.validateManifest(t.heartManifest);candidate.validateApproval(t.candidateApproval);return t}
async function previewBundle({records,bundle,trust,repairOrder=false}){
 validateTrust(trust);
 check(exact(bundle,['format','version','reviewOnly','canonical','importable','sourceText','candidateText'])&&bundle.format===BUNDLE&&bundle.version===1&&bundle.reviewOnly===true&&bundle.canonical===false&&bundle.importable===false&&typeof bundle.sourceText==='string'&&typeof bundle.candidateText==='string','新版考古單檔格式不符');
 const sourceBytes=bytes(bundle.sourceText),candidateBytes=bytes(bundle.candidateText);
 check(sourceBytes.length>0&&sourceBytes.length<=MAX&&candidateBytes.length>0&&candidateBytes.length<=candidate.MAX,'新版單檔原件或候選超限');
 return plan({records,sourceBytes,candidateBytes,heartManifest:trust.heartManifest,candidateApproval:trust.candidateApproval,repairOrder})
}
return Object.freeze({fields,gap,sameUnchanged,plan,previewBundle,validateTrust,BUNDLE,TRUST,MAX});
});
