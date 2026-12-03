(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArchivePilotImport=api})(globalThis,function(){
'use strict';
const FORMAT='gal-predecessor-cycle-overwrite',FIELDS=['pilotMessages','quizLogs','gptEvaluations','easterEggs','casinoLogs','realChatLogs','rejectedEvents'],EXTRA=['casinoLogs','realChatLogs','rejectedEvents'],BUNDLE='gal-predecessor-import-bundle';
const fail=m=>{throw Error(m)};
const str=(x)=>typeof x==='string'&&x.trim().length>0;
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function binding(r){return {worldKey:r.world,cycleId:r.id,cycleTitle:r.title}}
function resolveTarget(records,pack){
 if(!obj(pack?.target)||!str(pack.target.cycleId)||!Array.isArray(records))fail('缺少有效輪迴綁定');
 const found=records.filter(r=>r?.id===pack.target.cycleId);
 if(found.length!==1||!Object.entries(binding(found[0])).every(([k,v])=>pack.target[k]===v))fail('找不到唯一且完全吻合的世界觀／輪迴 ID／輪迴名稱，不會猜測或新建');
 return found[0];
}
function unpack(bundle){
 if(!obj(bundle)||bundle.format!==BUNDLE||bundle.version!==1||!str(bundle.sourceText)||!obj(bundle.pack))fail('不是單檔前輩匯入包');
 let source;try{source=JSON.parse(bundle.sourceText.replace(/^\uFEFF/,''))}catch(e){fail('內嵌原始聊天 JSON 無法解析')}
 return {source,sourceText:bundle.sourceText,pack:bundle.pack};
}
const JOINED='gal-predecessor-prefix-supplement-evidence';
function validateRows(rows,strict=false){
 const map=new Map();
 rows.forEach((row,i)=>{
  if(!obj(row)||!str(row.id)||map.has(row.id)||row.index!==i||!['user','assistant'].includes(row.role)||typeof row.text!=='string'||!Array.isArray(row.attachments)||(strict&&!Array.isArray(row.structure)))fail('原始來源索引、ID 或欄位異常：'+i);
  map.set(row.id,row);
 });
 return map;
}
const summaryOnly=p=>p?.version===3&&Array.isArray(p.summaryLogs)&&p.summaryLogs.length>0&&!Object.hasOwn(p,'gptSummaries')&&['pilotMessages','quizLogs','easterEggs',...EXTRA].every(k=>Array.isArray(p[k])&&p[k].length===0);
const SUMMARY_GAP='\n\n〔考古片段間隔：此處不是連續原文〕\n\n';
function sourceView(source,{verifiedObservedSummary=false}={}){
 if(!obj(source)||source.version!==1||!str(source.chatId)||!Array.isArray(source.rows)||!Number.isSafeInteger(source.count)||source.rows.length!==source.count||!source.count)fail('原始聊天資料結構錯誤');
 if(source.format!==JOINED){
  if(source.format!=='gal-predecessor-offline-reconciliation-candidate'&&!(source.format==='gal-predecessor-chat'&&source.status==='completed'))fail('請使用離線整合候選、成功頂端補掃證據或正式完成聊天');
  return {rows:source.rows,joined:false,localCount:source.count};
 }
 const e=source.evidence,b=source.base,c=source.candidateRows;
 // A joined display snapshot is evidence, never a canonical native transcript.
 const observed=source.status==='joined-observed-prefix';
 if(observed&&!verifiedObservedSummary)fail('頂端補掃・未核定開頭的接合原件：總結專用補件請至歷代前輩記憶館，使用已核定私人來源清冊匯入');
 if((source.status!=='joined-evidence'&&!observed)||source.canonical!==false||source.importable!==false||source.continuity!==false||source.fidelity!=='rendered-dom'||(!observed&&source.error!==null)||!str(source.runId)||!obj(e)||!obj(b)||!Array.isArray(c))fail('頂端補掃尚未成功或證據格式不符');
 if((observed?e.openingVerified!==false:e.openingVerified!==true||!str(e.expectedId))||e.originalCheckpointUnchanged!==true||(!observed&&e.lastConflict!==null)||!str(b.firstId)||!str(b.runId)||!/^[0-9a-f]{64}$/.test(b.sha256)||!Number.isSafeInteger(b.count)||!Number.isSafeInteger(e.added)||!Number.isSafeInteger(e.matched)||e.added<1||e.matched<2||b.count<e.matched||source.count!==e.added+e.matched||c.length!==b.count+e.added||e.joinedCandidateCount!==c.length)fail('頂端補掃拼接證據不一致');
 validateRows(source.rows,true);validateRows(c,true);
 if((observed?(str(e.observedFirstId)&&c[0].id!==e.observedFirstId):c[0].id!==e.expectedId)||c[0].role!=='user'||c[e.added].id!==b.firstId||!source.rows.every((row,i)=>equal(row,c[i])))fail('頂端補掃開頭、重疊或前綴內容不符');
 return {rows:c,joined:true,localCount:source.count};
}
const unresolved=row=>row.identityBasis==='unresolved-native-composite'||row.id.startsWith('assistant|composite:')||row.compositeNative!==undefined||row.compositeHtml!==undefined;
function mergeVerifiedOrder(prior,merged,incoming,repair=false){
 const rank=new Map(incoming.map((m,i)=>[m.id,i])),old=merged.slice(0,prior.length),fresh=merged.slice(prior.length),matched=old.filter(m=>rank.has(m.id));
 const conflicts=matched.reduce((n,m,i)=>n+(i>0&&rank.get(m.id)<rank.get(matched[i-1].id)?1:0),0);
 let moved=0;
 if(repair&&conflicts){const sorted=matched.slice().sort((a,b)=>rank.get(a.id)-rank.get(b.id));let i=0;
  for(let j=0;j<old.length;j++)if(rank.has(old[j].id)){const item=sorted[i++];if(item.id!==old[j].id)moved++;old[j]=item}}
 if(conflicts&&!repair){old.push(...fresh);return {rows:old,order:{conflicts,moved,inserted:fresh.length,repair:false}}}
 for(const m of fresh.slice().sort((a,b)=>rank.get(a.id)-rank.get(b.id))){
  let last=-1,before=-1;for(let i=0;i<old.length;i++){if(!rank.has(old[i].id))continue;if(rank.get(old[i].id)>rank.get(m.id)){before=i;break}last=i}
  old.splice(before>=0?before:last>=0?last+1:old.length,0,m)
 }
 return {rows:old,order:{conflicts,moved,inserted:fresh.length,repair:repair===true}}
}
const compactText=s=>typeof s==='string'?s.replace(/[\s\u0085]+/gu,''):'';
function aliasMatch(rows,m){
 const s=m.predecessorSource;if(!s?.chatId||!s.id)return null;
 // Legacy aliases without span metadata cannot prove a different multi-span selection.
 if(Array.isArray(s.fragments)&&s.fragments.length!==1)return null;
 const matches=rows.filter(x=>Array.isArray(x.predecessorAliases)&&x.predecessorAliases.some(a=>{const q=a?.predecessorSource;return q?.chatId===s.chatId&&q.id===s.id&&q.sha256===s.sha256&&a.role===m.role&&a.manager===m.manager&&a.text===m.text&&equal(a.rejectedEvidence,m.rejectedEvidence)}));
 if(matches.length>1)fail('同一來源別名對應多則館藏，請先核對');
 if(matches.length&&compactText(matches[0].text)!==compactText(m.text))fail('既有別名對應的正文曾修改，請先核對');
 return matches[0]||null;
}
function crossSchemeConflict(rows,m,sourceRows){
 const s=m.predecessorSource;if(m.role!=='ai'||!s?.chatId||!/^assistant\|(turn|message):/.test(s.id||''))return false;
 const isModern=s.id.startsWith('assistant|message:'),prev=sourceRows?.[s.index-1];
 return rows.some(x=>{const q=x.predecessorSource;if(x.role!==m.role||x.manager!==m.manager||q?.chatId!==s.chatId||!q.id||!compactText(m.text)||compactText(x.text)!==compactText(m.text))return false;
  if(isModern)return q.id.startsWith('assistant|turn:')&&(!prev||prev.role!=='user'||q.id==='assistant|'+prev.id.slice(5));
  return q.id.startsWith('assistant|message:');
 });
}
function reviewedRepair(r,source,pack,sha){
 const view=sourceView(source),raw=validateRows(view.rows,view.joined);
 if(pack.version!==2)fail('別名修復需要已核定 V2 分類候選');
 const keys=['pilotMessages','quizLogs'],base={...structuredClone(r),pilotMessages:[],quizLogs:[],easterEggs:'',casinoLogs:[],realChatLogs:[],rejectedEvents:[]};
 const canonical=plan(base,source,{...pack,easterEggs:[],casinoLogs:[],realChatLogs:[],rejectedEvents:[]},sha).updated;
 const after=structuredClone(r),counts={};
 for(const key of keys){
  const prior=r[key]||[],targets=canonical[key],bySource=new Map(targets.map(m=>[m.predecessorSource.id,m])),byTurn=new Map(),groups=new Map(),matched=new Set();
  for(const m of targets){const s=m.predecessorSource,prev=view.rows[s.index-1];if(m.role==='ai'&&s.id.startsWith('assistant|message:')&&prev?.role==='user'&&prev.id.startsWith('user|turn:')){const k='assistant|'+prev.id.slice(5),list=byTurn.get(k)||[];list.push(m);byTurn.set(k,list)}}
  if(new Set(prior.map(x=>x.id)).size!==prior.length)fail('既有紀錄 ID 不唯一：'+key);
  for(const x of prior){const q=x.predecessorSource;if(q?.chatId!==source.chatId||!q.id||!str(q.sha256)||!str(x.text))continue;
   let options=[];const direct=bySource.get(q.id);
   if(direct&&direct.role===x.role&&direct.manager===x.manager&&direct.text===x.text)options=[direct];
   else if(x.role==='ai'&&q.id.startsWith('assistant|turn:'))options=(byTurn.get(q.id)||[]).filter(m=>m.manager===x.manager&&compactText(m.text)===compactText(x.text));
   if(options.length>1)fail('跨版本來源不唯一：'+x.id);
   if(options.length===1){const m=options[0],list=groups.get(m.id)||[];list.push(x);groups.set(m.id,list);matched.add(x.id)}
  }
  const used=new Set(),ordered=[],ranks=new Map(),duplicates=[...groups.values()].reduce((n,v)=>n+v.length-1,0);
  const unique=values=>{const out=[];for(const v of values)if(!out.some(x=>equal(x,v)))out.push(structuredClone(v));return out};
  for(const x of prior){if(!matched.has(x.id)){ordered.push(structuredClone(x));continue}
   const m=targets.find(m=>groups.get(m.id)?.some(y=>y.id===x.id));if(used.has(m.id))continue;used.add(m.id);
   const members=groups.get(m.id),keep=members.find(y=>y.id===m.id&&y.predecessorSource.sha256===sha)||members.find(y=>y.id===m.id)||members[0];
   const clean=y=>Object.fromEntries(Object.entries(y).filter(([k])=>k!=='predecessorAliases'));
   const original={...structuredClone(keep),...structuredClone(m),images:unique(members.flatMap(y=>y.images||[]))};
   delete original.predecessorAliases;
   const imageIds=new Map();for(const im of original.images){if(im?.id&&imageIds.has(im.id)&&!equal(imageIds.get(im.id),im))fail('附圖 ID 衝突，停止修復');if(im?.id)imageIds.set(im.id,im)}
   const aliases=unique(members.flatMap(y=>[...(y.predecessorAliases||[]),...(!equal(clean(y),original)?[clean(y)]:[])]));
   if(aliases.length)original.predecessorAliases=aliases;
   ordered.push(original);ranks.set(original.id,m.predecessorSource.index);
  }
  // Extra records outside the classification list are not deleted. A current
  // snapshot row can participate in ordering only when its exact source is verified.
  let extraVerified=0;
  for(const x of ordered){if(ranks.has(x.id))continue;const q=x.predecessorSource,row=raw.get(q?.id);
   if(q?.chatId===source.chatId&&q.sha256===sha&&row&&row.index===q.index&&row.role===(x.role==='me'?'user':'assistant')&&(x.role==='me'||x.manager===pack.manager)&&str(x.text)&&row.text.includes(x.text)){ranks.set(x.id,row.index);extraVerified++}
  }
  if(new Set(ordered.map(x=>x.id)).size!==ordered.length)fail('修復後 ID 衝突：'+key);
  const sorted=ordered.filter(x=>ranks.has(x.id)).sort((a,b)=>ranks.get(a.id)-ranks.get(b.id));let index=0,moved=0;
  for(let i=0;i<ordered.length;i++)if(ranks.has(ordered[i].id)){const y=sorted[index++];if(y.id!==ordered[i].id)moved++;ordered[i]=y}
  after[key]=ordered;counts[key]={before:prior.length,after:ordered.length,duplicates,matched:groups.size,unmatched:prior.length-matched.size,missingCandidate:targets.length-groups.size,extraVerified,moved};
 }
 if(!sameUnchanged(r,after)||!['easterEggs','casinoLogs','realChatLogs','rejectedEvents','gptEvaluations'].every(k=>equal(r[k],after[k])))fail('非修復分頁有變更');
 return {updated:after,counts};
}
function plan(r,source,pack,sha,{repairOrder=false,verifiedObservedSummary=false}={}){
 if(!obj(r)||!str(r.world)||!str(r.id)||!str(r.title))fail('缺少目前輪迴');
 if(!obj(pack)||pack.format!==FORMAT||![1,2,3].includes(pack.version))fail('不是支援的前輩考古匯入 JSON');
 if(!obj(pack.target)||!Object.entries(binding(r)).every(([k,v])=>pack.target[k]===v))fail('世界觀／輪迴 ID／輪迴名稱不符');
 const onlySummary=summaryOnly(pack),view=sourceView(source,{verifiedObservedSummary:onlySummary&&verifiedObservedSummary===true});
 if(!/^[0-9a-f]{64}$/.test(sha)||pack.sourceSha256!==sha||pack.chatId!==source.chatId)fail('來源聊天 ID 或 SHA-256 不符');
 if(!str(pack.manager)||pack.manager.length>180)fail('缺少副駕駛名稱');
 const map=validateRows(view.rows,view.joined);
 const isolated=view.rows.filter(unresolved).length;
 for(const row of view.rows)if(unresolved(row))map.delete(row.id);
 const existingIds=new Set(),oldOther=['messages','events','changeLogs'].flatMap(k=>r[k]||[]);for(const m of oldOther)if(m?.id)existingIds.add(m.id);
 function logs(key){
  if(!Array.isArray(pack[key])||(pack.version===1&&key==='pilotMessages'&&!pack[key].length))fail(key+' 空白或格式錯誤');
  let last=-1;const seen=new Set();
  return pack[key].map((entry,i)=>{
   const row=map.get(entry?.sourceId),explicit=Object.hasOwn(entry||{},'fragments');if(!row||seen.has(row.id)||row.index<=last||(!explicit&&!str(entry.text)))fail(key+' 第 '+(i+1)+' 筆來源、順序或正文不符');
   let display=entry.text,fragments;
   if(explicit){
    if(!onlySummary||key!=='summaryLogs'||!Array.isArray(entry.fragments)||!entry.fragments.length)fail('精確多片段只支援總結專用補件');
    const pair=x=>Array.isArray(x)&&x.length===2&&x.every(Number.isSafeInteger)&&x[0]>=0&&x[1]>x[0];
    const split=j=>j>0&&j<row.text.length&&/[\uD800-\uDBFF]/.test(row.text[j-1])&&/[\uDC00-\uDFFF]/.test(row.text[j]);let end=-1;
    fragments=entry.fragments.map(f=>{if(!obj(f)||!pair(f.rangeUtf16)||!pair(f.rangeCodePoint)||!str(f.text))fail('總結片段格式錯誤');const [a,b]=f.rangeUtf16;if(a<end||b>row.text.length||split(a)||split(b)||row.text.slice(a,b)!==f.text||!equal(f.rangeCodePoint,[[...row.text.slice(0,a)].length,[...row.text.slice(0,b)].length]))fail('總結片段原文、順序或 Unicode 範圍不符');end=b;return {sourceId:row.id,index:row.index,role:row.role,rangeUtf16:f.rangeUtf16.slice(),rangeCodePoint:f.rangeCodePoint.slice()}});
    display=entry.fragments.map((f,i)=>i&&f.rangeUtf16[0]>entry.fragments[i-1].rangeUtf16[1]?SUMMARY_GAP+f.text:f.text).join('');if(Object.hasOwn(entry,'text')&&entry.text!==display)fail('總結顯示正文與精確片段不符');
   }
   const marker=/(?:^|\n)[ \t]*(?:[（(][ \t]*)?(?:我|他)[ \t]*[：:][ \t]*(?:[）)])?/u;
   let allowed=row.text;
   if(key==='pilotMessages'&&row.role==='user'){const match=marker.exec(allowed);if(match)allowed=allowed.slice(0,match.index)}
   if((!explicit&&!allowed.includes(display))|| (key==='pilotMessages'&&row.role==='user'&&marker.test(display)))fail(key+' 第 '+(i+1)+' 筆不是可保留的原文（劇情區塊不可混入）');
   seen.add(row.id);last=row.index;
   let rejectedEvidence;
   if(key==='rejectedEvents'){
    const decision=map.get(entry.decisionSourceId);
    if(!decision||decision.role!=='user'||!str(entry.decisionText)||!decision.text.includes(entry.decisionText))fail('拒絕事件缺少玩家原文決定證據：'+row.index);
    if(entry.title!==undefined&&(!str(entry.title)||!row.text.includes(entry.title)))fail('拒絕事件標題不在來源原文');
    rejectedEvidence={status:'declined',canonical:false,title:entry.title||'未命名拒絕事件',decisionSourceId:decision.id,decisionIndex:decision.index,decisionText:entry.decisionText,decisionAttachments:structuredClone(decision.attachments)};
   }
   const id='predecessor:'+key+':'+source.chatId+':'+row.id;
   if(existingIds.has(id))fail('訊息 ID 與其他分頁衝突');
   const time=typeof row.sourceCreatedAt==='string'&&Number.isFinite(Date.parse(row.sourceCreatedAt))?row.sourceCreatedAt:null;
   return {...(rejectedEvidence?{rejectedEvidence}:{}),id,role:row.role==='user'?'me':'ai',manager:row.role==='assistant'?pack.manager:'',text:display,images:[],sourceCreatedAt:time,predecessorSource:{chatId:source.chatId,sha256:sha,id:row.id,index:row.index,attachments:structuredClone(row.attachments),...(view.joined?{sourceFormat:JOINED,sourceStatus:source.status,canonical:false,structure:structuredClone(row.structure),...(source.status==='joined-observed-prefix'?{openingVerified:false,continuity:false,rowField:'candidateRows',sourceIntegrity:'verified-visible-fragments-only',...(source.error!=null||source.evidence.lastConflict!=null?{historicalConflictRetained:true}:{})}:{})}:{}),...(fragments?{fragments,displayBasis:fragments.length===1?'exact-single-span':fragments.some((f,i)=>i&&f.rangeUtf16[0]>fragments[i-1].rangeUtf16[1])?'explicit-gap-marked-display':'exact-adjacent-spans'}:{})}};
  });
 }
 const incomingPilot=logs('pilotMessages'),incomingQuiz=logs('quizLogs');
 const summaryKey=pack.version>=3?(Array.isArray(pack.summaryLogs)?'summaryLogs':Array.isArray(pack.gptSummaries)?'gptSummaries':null):null;
 if(pack.version>=2&&EXTRA.some(k=>!Array.isArray(pack[k])))fail('新版必須明確提供賭場、現實聊天、我拒絕的事件三份清單（沒有時填空陣列）');
 if(pack.version>=3&&!summaryKey)fail('V3 必須明確提供 summaryLogs 總結對話清單（沒有時填空陣列）');
 const incomingSummaries=summaryKey?logs(summaryKey).map(m=>{if(summaryKey==='gptSummaries'&&m.role!=='ai')fail('舊 gptSummaries 只能引用 GPT 原始回覆');return {...m,id:m.id.replace('predecessor:'+summaryKey+':','predecessor:gptEvaluations:'),author:m.role==='ai'?(m.manager||pack.manager):'',review:'',summary:m.role==='ai'?m.text:'',text:m.text}}):[];
 const extraIncoming=Object.fromEntries(EXTRA.filter(k=>pack.version>=2||Object.hasOwn(pack,k)).map(k=>[k,logs(k)]));
 // Only a record already bound to this source, with the exact stable ID and
 // source row, can be updated. Never infer ownership from a player's text,
 // manager label, position, or a shared cycle.
 function merge(key,incoming){
  const old=r[key]||[];if(!Array.isArray(old))fail('舊資料格式異常');
  const next=structuredClone(old),positions=new Map();old.forEach((m,i)=>{if(m?.id){if(positions.has(m.id))fail('舊資料ID重複，請先核對');positions.set(m.id,i)}});
  let added=0,replaced=0,retainedEarlierDigest=0;const verified=[];
  for(const m of incoming){
   const i=positions.get(m.id);
   if(i===undefined){const alias=aliasMatch(old,m);if(alias){verified.push({...m,id:alias.id});retainedEarlierDigest++;continue}if(old.some(x=>x.sourceLiveSha256&&x.role===m.role&&x.manager===m.manager&&x.text===m.text))fail('疑似與已收錄持續聊天重複，請先核對來源：'+key);if(crossSchemeConflict(old,m,view.rows))fail('疑似跨掃描版本重複，請先使用已核定別名修復：'+key+'｜'+m.predecessorSource.id);next.push(m);verified.push(m);added++;continue}
   verified.push(m);
   const prior=old[i],ref=prior.predecessorSource;
   const where='（'+key+'；新來源 index '+m.predecessorSource.index+'；ID '+m.predecessorSource.id+'）';
   const mismatch=[];
   if(ref?.chatId!==source.chatId)mismatch.push('聊天 ID');
   if(ref?.id!==m.predecessorSource.id)mismatch.push('原始訊息 ID');
   if(prior.role!==m.role)mismatch.push('角色');
   if(prior.manager!==m.manager)mismatch.push('副駕駛');
   if(key==='rejectedEvents'&&!equal(prior.rejectedEvidence,m.rejectedEvidence))mismatch.push('拒絕事件證據');
   if(mismatch.length)fail('既有ID來源不符，拒絕覆蓋：'+mismatch.join('、')+where);
   if(ref.sha256!==sha){
    // A differing snapshot digest never authorizes overwriting a legacy row.
    // A fully identical existing display may satisfy the incoming entry
    // without changing its old digest, source index, images or any metadata.
    if(!/^[0-9a-f]{64}$/.test(ref.sha256)||prior.text!==m.text)fail('既有ID來源不符，拒絕覆蓋：舊來源 SHA-256 不同'+(prior.text!==m.text?'且正文不同':'或缺少有效舊雜湊')+where+'；舊 SHA-256 '+(ref.sha256||'未記錄')+'；新 SHA-256 '+sha);
    retainedEarlierDigest++;continue;
   }
   // Retain previously attached real images and extra metadata. A user edit
   // or a differing extraction is a conflict, never silently overwritten.
   if(prior.text!==m.text)fail('既有同來源文字不同，請人工核對'+where);
   if(onlySummary&&key==='gptEvaluations'){if(ref.fragments&&m.predecessorSource.fragments&&!equal(ref.fragments,m.predecessorSource.fragments))fail('既有總結片段範圍不同，請人工核對'+where);continue}
   next[i]={...structuredClone(prior),...m,images:structuredClone(prior.images||[])};replaced++;
  }
  return {...mergeVerifiedOrder(old,next,verified,repairOrder),added,replaced,preserved:old.length-replaced,retainedEarlierDigest};
 }
 const pilot=merge('pilotMessages',incomingPilot),quiz=merge('quizLogs',incomingQuiz),summary=merge('gptEvaluations',incomingSummaries),pilotMessages=pilot.rows,quizLogs=quiz.rows,gptEvaluations=summary.rows;
 if(!Array.isArray(pack.easterEggs))fail('彩蛋清單格式錯誤');
 const eggText=pack.easterEggs.map((e,i)=>{
  if(!obj(e)||!str(e.title)||!str(e.text)||!['confirmed','uncertain'].includes(e.status)||!Array.isArray(e.sourceIds)||!e.sourceIds.length||new Set(e.sourceIds).size!==e.sourceIds.length||!e.sourceIds.every(id=>map.has(id)))fail('彩蛋 '+(i+1)+' 缺少來源或確認狀態');
  return (i+1)+'. '+e.title+'（'+(e.status==='confirmed'?'已確認':'待確認')+'）\n'+e.text+'\n來源：'+e.sourceIds.join('、');
 }).join('\n\n');
 // Keep the existing unstructured easter-egg text in full. Exact repeated
 // import is idempotent; differing candidate text is appended, not destructive.
 const oldEggs=r.easterEggs||'';if(typeof oldEggs!=='string')fail('舊彩蛋格式錯誤');
 const block='【'+pack.manager+'・考古候選｜'+source.chatId+'｜'+sha+'】\n'+eggText;
 const easterEggs=!eggText||oldEggs.includes(block)?oldEggs:oldEggs+(oldEggs?'\n\n':'')+block;
 const extraMerge=Object.fromEntries(Object.entries(extraIncoming).map(([key,rows])=>[key,merge(key,rows)]));
 const updated=onlySummary?{...structuredClone(r),gptEvaluations}:{...structuredClone(r),pilotMessages,quizLogs,...(summaryKey?{gptEvaluations}:{}),easterEggs,...Object.fromEntries(Object.entries(extraMerge).map(([key,v])=>[key,v.rows]))};
 const counts={pilotBefore:(r.pilotMessages||[]).length,pilotAfter:pilotMessages.length,quizBefore:(r.quizLogs||[]).length,quizAfter:quizLogs.length,quizOrder:quiz.order,pilotOrder:pilot.order,summaryOrder:summary.order,summaryBefore:(r.gptEvaluations||[]).length,summaryAfter:gptEvaluations.length,eggsBefore:(r.easterEggs||'').length,eggsAfter:easterEggs.length,eggCount:pack.easterEggs.length,extra:Object.fromEntries(Object.entries(extraMerge).map(([key,v])=>[key,{before:(r[key]||[]).length,after:v.rows.length,added:v.added,preserved:v.preserved,retainedEarlierDigest:v.retainedEarlierDigest,order:v.order}]))};
 return {updated,counts,sourceCount:view.rows.length,sourceStatus:source.status,sourceEvidence:{joined:view.joined,localCount:view.localCount,isolated,canonical:source.canonical===true,...(source.status==='joined-observed-prefix'?{openingVerified:false,historicalConflictRetained:source.error!=null||source.evidence.lastConflict!=null}:{} )},merge:{pilot:{added:pilot.added,replaced:pilot.replaced,preserved:pilot.preserved,retainedEarlierDigest:pilot.retainedEarlierDigest},quiz:{added:quiz.added,replaced:quiz.replaced,preserved:quiz.preserved,retainedEarlierDigest:quiz.retainedEarlierDigest},summary:{added:summary.added,replaced:summary.replaced,preserved:summary.preserved,retainedEarlierDigest:summary.retainedEarlierDigest},quizMissing:incomingQuiz.length===0,quizPartial:incomingQuiz.length>0&&(!incomingQuiz.some(m=>m.role==='me')||!incomingQuiz.some(m=>m.role==='ai'))},attachments:incomingPilot.concat(incomingQuiz,incomingSummaries,...Object.values(extraIncoming)).reduce((n,m)=>n+m.predecessorSource.attachments.length+(m.rejectedEvidence?.decisionAttachments.length||0),0)};
}
function sameUnchanged(before,after){return equal(Object.fromEntries(Object.entries(before).filter(([k])=>!FIELDS.includes(k)&&k!=='updatedAt')),Object.fromEntries(Object.entries(after).filter(([k])=>!FIELDS.includes(k)&&k!=='updatedAt')))}
return {FORMAT,BUNDLE,binding,resolveTarget,unpack,plan,sameUnchanged,mergeVerifiedOrder,reviewedRepair,aliasMatch,crossSchemeConflict,summaryOnly,SUMMARY_GAP};
});
