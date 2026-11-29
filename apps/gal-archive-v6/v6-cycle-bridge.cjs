'use strict';
// Offline plan against the original cycle schema. Never opens IDB or Firebase.
// The user-selected import package remains the intended entry point.
const crypto=require('node:crypto'),candidate=require('./candidate-core'),native=require('../gal-archive/chrome-extension/predecessor-chat-core.js');
const fields=Object.freeze(['pilotMessages','quizLogs','casinoLogs','realChatLogs','rejectedEvents','easterEggs']);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),key=(...v)=>JSON.stringify(v),str=x=>typeof x==='string'&&!!x.trim();
const gap='\n\n〔考古片段間隔：此處不是連續原文〕\n\n';
const sameUnchanged=(a,b)=>eq(Object.fromEntries(Object.entries(a).filter(([k])=>!fields.includes(k))),Object.fromEntries(Object.entries(b).filter(([k])=>!fields.includes(k))));
async function plan({records,candidateBytes,candidateApproval,heartManifest,sourceBytes}){
 check(Array.isArray(records)&&Buffer.isBuffer(sourceBytes),'缺少實際輪迴快照或原件');
 const v=await candidate.verify(candidateBytes,candidateApproval,heartManifest,'cycles'),p=v.payload,r=p.result;
 check(p.mode==='section-ledger'&&hash(sourceBytes)===r.sourceSha256&&v.record.binding.reviewId===r.reviewId,'候選來源或核定不符');
 const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(sourceBytes));native.validateRaw(raw);
 check(raw.status==='completed'&&raw.count===r.counts.rows,'原件狀態或數量不符');
 check(!heartManifest.bindings.some(x=>x.chatId===raw.chatId||x.sha256===r.sourceSha256),'私人館不可跨館');
 const ids=new Set();for(const c of records){check(c&&str(c.id)&&!ids.has(c.id),'輪迴快照 ID 重複');ids.add(c.id)}
 function ref(f){const row=raw.rows[f.sourceIndex],a=f.rangeUtf16[0],b=f.rangeUtf16[1];
 check(row&&row.id===f.sourceId&&row.role===f.role&&f.chatId===raw.chatId&&row.identityBasis!=='unresolved-native-composite'&&b<=row.text.length&&row.text.slice(a,b)===f.text&&hash(Buffer.from(f.text))===f.textSha256&&eq(f.rangeCodePoint,[[...row.text.slice(0,a)].length,[...row.text.slice(0,b)].length]),'原文片段或來源身分不符');
 const split=i=>i>0&&i<row.text.length&&/[\uD800-\uDBFF]/.test(row.text[i-1])&&/[\uDC00-\uDFFF]/.test(row.text[i]);check(!split(a)&&!split(b),'Unicode 邊界不符');
 return {row,span:{sourceId:row.id,index:row.index,role:row.role,rangeUtf16:f.rangeUtf16.slice(),rangeCodePoint:f.rangeCodePoint.slice(),textSha256:f.textSha256}};
 }
 function ordinary(t,s,g){
  const fs=g.fragments.map(ref),first=fs[0],row=first.row;
  check(fs.every(x=>x.row.id===row.id)&&fs.every((x,i)=>i===0||x.span.rangeUtf16[0]>=fs[i-1].span.rangeUtf16[1]),'普通片段非同源、逆序或重疊');
  const spans=fs.map(x=>x.span),decision=g.decision?ref(g.decision):null;
  const stable='predecessor-v6:'+s+':'+hash(Buffer.from(key(t.worldKey,t.cycleId,r.manager,raw.chatId,spans.map(x=>[x.sourceId,x.rangeUtf16]),decision?[decision.span.sourceId,decision.span.rangeUtf16]:null)));
  const data={id:stable,role:row.role==='user'?'me':'ai',manager:row.role==='assistant'?r.manager:'',text:g.fragments.map(f=>f.text).join(gap),images:[],sourceCreatedAt:typeof row.sourceCreatedAt==='string'&&Number.isFinite(Date.parse(row.sourceCreatedAt))?row.sourceCreatedAt:null,predecessorSource:{chatId:raw.chatId,sha256:r.sourceSha256,id:row.id,index:row.index,attachments:structuredClone(row.attachments),sourceStatus:raw.status,canonical:false,archaeologyVersion:6,manager:r.manager,reviewId:r.reviewId,fragments:spans,displayBasis:spans.length===1?'exact-single-span':'explicit-gap-marked-display'}};
  if(decision)data.rejectedEvidence={status:'declined',canonical:false,title:g.originalEntry.title,decisionSourceId:decision.row.id,decisionIndex:decision.row.index,decisionText:g.decision.text,decisionAttachments:structuredClone(decision.row.attachments),decisionSpan:decision.span};
  return data;
 }
 function egg(t,g){
  const refs=g.fragments.map(ref);
  // Legacy field is text. Keep separate, labeled evidence blocks, not a new
  // claim that this is one continuous source quotation.
  const id=hash(Buffer.from(key(t.worldKey,t.cycleId,r.manager,raw.chatId,g.title,refs.map(x=>[x.span.sourceId,x.span.rangeUtf16]))));
  const header='【V6彩蛋證據 '+id+'】';
  return {header,body:header+'\n'+r.manager+'｜'+g.title+'｜'+(g.sourceStatus==='confirmed'?'已確認':'待確認')+'\n來源原件 SHA-256：'+r.sourceSha256+'\n'+g.fragments.map((f,i)=>'【片段 '+(i+1)+'｜'+f.role+'｜#'+f.sourceIndex+'｜'+f.sourceId+'｜UTF-16 '+f.rangeUtf16.join('–')+'｜SHA-256 '+f.textSha256+'】\n'+f.text).join('\n\n')+'\n【V6彩蛋證據結束 '+id+'】'};
 }
 const changes=[];for(const t of r.targets){const b=t.target,old=records.find(c=>c.id===b.cycleId);
 check(old&&old.world===b.worldKey&&old.title===b.cycleTitle,'找不到唯一且完整符合的既有輪迴：'+b.cycleTitle);
 const after=structuredClone(old),counts={};
 for(const s of fields.filter(x=>x!=='easterEggs')){
  const prior=old[s]??[];check(Array.isArray(prior),'舊分頁格式不符：'+s);
  const seen=new Map();for(const x of prior){check(str(x.id)&&!seen.has(x.id),'既有紀錄 ID 重複');seen.set(x.id,x)}
  const next=structuredClone(prior);let added=0,unchanged=0;
  for(const g of t[s]){const row=ordinary(b,s,g),existing=seen.get(row.id);
   if(existing){check(eq(existing,row),'既有 V6 片段曾修改或來源不同，須獨立修正：'+s);unchanged++;continue}
   // Do not silently overlap an old importer row or a different V6 selection.
   const peers=prior.filter(x=>x.predecessorSource?.chatId===raw.chatId&&x.predecessorSource?.id===row.predecessorSource.id);
   for(const x of peers){const prev=x.predecessorSource;check(prev.archaeologyVersion===6&&prev.manager===r.manager&&prev.sha256===r.sourceSha256&&Array.isArray(prev.fragments),'存在同源舊版資料，需先核對修正版：'+s);check(!prev.fragments.some(a=>row.predecessorSource.fragments.some(b=>a.rangeUtf16[0]<b.rangeUtf16[1]&&b.rangeUtf16[0]<a.rangeUtf16[1])),'既有 V6 片段範圍交疊，需獨立修正：'+s)}
   check(!seen.has(row.id),'新片段 ID 重複');seen.set(row.id,row);next.push(row);added++;
  }
  if(added)after[s]=next;counts[s]={before:prior.length,after:next.length,added,unchanged};
 }
 let text=old.easterEggs??'';check(typeof text==='string','舊彩蛋格式不符');let added=0,unchanged=0;
 const oldHeader='【'+r.manager+'・考古候選｜'+raw.chatId+'｜';
 check(!t.easterEggs.length||!text.includes(oldHeader),'存在同源舊版彩蛋，需獨立核對');
 for(const g of t.easterEggs){const x=egg(b,g);if(text.includes(x.header)){check(text.includes(x.body),'既有彩蛋證據文字曾修改');unchanged++;continue}text+=(text?'\n\n':'')+x.body;added++}
 if(added)after.easterEggs=text;counts.easterEggs={beforeChars:(old.easterEggs??'').length,afterChars:text.length,added,unchanged};
 check(sameUnchanged(old,after),'非考古欄位發生變更');changes.push({target:b,before:structuredClone(old),after,counts,beforeSha256:hash(Buffer.from(JSON.stringify(old))),afterSha256:hash(Buffer.from(JSON.stringify(after)))});
 }
 return {format:'gal-archive-v6-existing-cycle-plan',version:1,status:'preview-only',canonical:false,importable:false,candidateSha256:v.record.hash,sourceSha256:r.sourceSha256,reviewId:r.reviewId,changes};
}
module.exports=Object.freeze({fields,gap,sameUnchanged,plan});
