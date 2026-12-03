(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-core'):root.GalArchiveV6,n?require('./people-core'):root.GalArchiveV6People,n?require('../gal-archive/archive-pilot-import'):root.ArchivePilotImport,n?require('./v6-cycle-bridge'):root.GalArchiveV6CycleBridge,n?require('../gal-archive/chrome-extension/predecessor-chat-core'):root.GalPredecessorChat);if(n)module.exports=api;else root.GalArchiveV6LibraryImport=api})(globalThis,function(core,people,legacy,bridge,scanner){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),encode=s=>new TextEncoder().encode(s);
const RECOVERY='gal-archive-v6-reviewed-recovery-batch',REPAIR='gal-archive-v6-reviewed-alias-repair';
const sections=['pilotMessages','quizLogs','casinoLogs','realChatLogs','rejectedEvents'];
async function audit(records,{full=false}={}){
 const out=[];
 for(const r of records){const sectionsOut={};for(const key of [...sections,'gptEvaluations']){const rows=r[key]||[],groups=new Map(),inversions=[];
   for(const [i,m] of rows.entries()){const s=m.predecessorSource;if(!s?.chatId||!Number.isSafeInteger(s.index))continue;const k=JSON.stringify([s.chatId,s.sha256,s.manager||null]);const old=groups.get(k),start=s.fragments?.[0]?.rangeUtf16?.[0]||0;
    if(old&&(s.index<old.index||s.index===old.index&&start<old.start))inversions.push({previous:old.position,current:i+1,previousIndex:old.index,currentIndex:s.index,chatId:s.chatId});groups.set(k,{position:i+1,index:s.index,start})}
   sectionsOut[key]={count:rows.length,inversions,unbound:rows.filter(m=>!m.predecessorSource?.chatId).length};
   if(key==='quizLogs'||full)sectionsOut[key].rows=await Promise.all(rows.map(async(m,i)=>({position:i+1,id:m.id,role:m.role,manager:m.manager||m.author||'',text:m.text||m.summary||m.review||'',textSha256:await core.digest(encode(m.text||m.summary||m.review||'')),predecessorSource:m.predecessorSource||null,predecessorAliases:m.predecessorAliases||[],images:m.images||[],...(full?{record:structuredClone(m)}:{})})))
  }out.push({target:legacy.binding(r),sections:sectionsOut})}
 return {format:'gal-archive-v6-archaeology-audit',version:2,readOnly:true,full,createdAt:new Date().toISOString(),cycles:out}
}
async function recovery({bundle,trust,manifest,heart,records,loadSource,repairOrder}){
 check(bundle.version===1&&bundle.reviewOnly===true&&bundle.canonical===false&&bundle.importable===false&&Array.isArray(bundle.candidateTexts)&&bundle.candidateTexts.length>0&&bundle.candidateTexts.length<=16&&typeof loadSource==='function','復原批次格式或本機原件讀取器不符');
 bridge.validateTrust({format:bridge.TRUST,version:1,heartManifest:heart,candidateApproval:trust});
 const working=structuredClone(records),combined=new Map(),seen=new Set();
 for(const sourceText of bundle.candidateTexts){
  check(typeof sourceText==='string','候選必須為原始 JSON 字串');const candidateBytes=encode(sourceText),digest=await core.digest(candidateBytes);
  const approval=trust.entries.find(x=>x.sha256===digest&&x.mode==='reviewed-spans'&&x.zone==='cycles'&&x.bytes===candidateBytes.length);check(approval&&!seen.has(digest),'復原候選未核定或重複');seen.add(digest);
  const candidate=core.parse(candidateBytes),sha=candidate.result?.sourceSha256,binding=manifest.entries.find(e=>e.sha256===sha&&['original','supplement'].includes(e.kind));check(binding,'復原來源不在私人原件清冊：'+sha);
  const sourceBytes=await loadSource(sha);check(sourceBytes,'缺少已保存的私人原件：'+binding.filename);
  await people.verify(sourceBytes,manifest,heart,binding.personId,sha,scanner);
  const preview=await bridge.plan({records:working,candidateBytes,candidateApproval:trust,heartManifest:heart,sourceBytes,repairOrder});
  for(const x of preview.changes){const id=x.target.cycleId,old=combined.get(id)||{target:x.target,before:structuredClone(x.before),counts:{sources:[]}};old.after=x.after;old.counts.sources.push({manager:candidate.result.manager,sourceSha256:sha,reviewId:approval.reviewId,counts:x.counts});combined.set(id,old);working[working.findIndex(r=>r.id===id)]=x.after}
 }
 return {recovery:true,changes:[...combined.values()]};
}
async function aliasRepair({bundle,manifest,heart,records}){
 check(bundle.version===1&&bundle.reviewOnly===true&&bundle.canonical===false&&bundle.importable===false&&bundle.candidate?.format===legacy.BUNDLE,'別名修復包格式不符');
 const p=legacy.unpack(bundle.candidate),source=encode(p.sourceText),sha=await core.digest(source);
 const binding=manifest.entries.find(e=>e.sha256===sha&&e.kind==='original');check(binding,'別名修復原件不在獨立私人清冊');
 await people.verify(source,manifest,heart,binding.personId,sha,scanner);
 const old=legacy.resolveTarget(records,p.pack),keys=['pilotMessages','quizLogs'],fingerprint=async key=>core.digest(encode(JSON.stringify((old[key]||[]).filter(m=>m.predecessorSource?.chatId===p.source.chatId))));
 const result=legacy.reviewedRepair(old,p.source,p.pack,sha);
 check(keys.every(k=>bundle.expected?.[k]&&Number.isSafeInteger(bundle.expected[k].duplicates)&&Number.isSafeInteger(bundle.expected[k].matched)&&/^[0-9a-f]{64}$/.test(bundle.expected[k].beforeSha256)),'缺少獨立修復核對值');
 const unchanged=eq(old,result.updated);
 if(!unchanged)for(const k of keys){const e=bundle.expected[k],c=result.counts[k];check(await fingerprint(k)===e.beforeSha256&&c.duplicates===e.duplicates&&c.matched===e.matched,'正式館藏與鑑識備份不同，停止修復：'+k)}
 return {aliasRepair:true,changes:[{target:legacy.binding(old),before:old,after:result.updated,counts:result.counts}]};
}
async function plan({bundle,trust,manifest,heart,records,personId,loadSource,repairOrder=false}){
 people.validate(manifest,heart);
 check(Array.isArray(records)&&new Set(records.map(x=>x.id)).size===records.length,'輪迴清冊不唯一');
 if(bundle?.format===REPAIR)return aliasRepair({bundle,manifest,heart,records});
 if(bundle?.format===RECOVERY)return recovery({bundle,trust,manifest,heart,records,loadSource,repairOrder});
 if(bundle?.format===legacy.FORMAT){
  check(legacy.summaryOnly(bundle),'獨立整理 JSON 僅允許 V3 總結專用補件；其他考古須使用既有單檔或核定復原批次');
  const sha=bundle.sourceSha256,binding=manifest.entries.find(e=>e.sha256===sha&&e.personId===personId&&['original','supplement'].includes(e.kind));
  check(binding&&binding.person===bundle.manager&&binding.chatId===bundle.chatId,'總結原件不在此人物的獨立核定清冊，或聊天身分不符');
  check(typeof loadSource==='function','缺少私人館藏原件讀取器');const sourceBytes=await loadSource(sha);check(sourceBytes,'缺少已保存的私人原件：'+binding.filename+'；先核對並保存原件');
  const v=await people.verify(sourceBytes,manifest,heart,personId,sha,scanner),old=legacy.resolveTarget(records,bundle),result=legacy.plan(old,v.raw,bundle,sha,{repairOrder,verifiedObservedSummary:v.raw.status==='joined-observed-prefix'});
  check(legacy.sameUnchanged(old,result.updated),'非考古欄位變更');return {summarySupplement:true,sourceSha256:sha,personId,sourceStatus:v.raw.status,changes:[{target:legacy.binding(old),before:structuredClone(old),after:result.updated,counts:result.counts}]};
 }
 check(bundle?.format===legacy.BUNDLE||bundle?.format===bridge.BUNDLE,'不是已支援的前輩考古單檔');
 const source=encode(bundle.sourceText),sha=await core.digest(source),binding=manifest.entries.find(e=>e.sha256===sha&&e.personId===personId&&e.kind==='original');
 check(binding,'原件不在此人物的獨立核定清冊');
 await people.verify(source,manifest,heart,personId,sha,scanner);
 let changes;
 if(bundle.format===legacy.BUNDLE){
  const p=legacy.unpack(bundle),old=legacy.resolveTarget(records,p.pack),observed=p.source.status==='joined-observed-prefix';
  if(legacy.summaryOnly(p.pack))check(binding.person===p.pack.manager,'總結前輩身分與獨立核定原件不符');
  if(observed)check(legacy.summaryOnly(p.pack)&&binding.rowField==='candidateRows'&&binding.person===p.pack.manager,'未核定開頭的原件僅允許已核定人物的總結專用補件');
  const result=legacy.plan(old,p.source,p.pack,sha,{repairOrder,verifiedObservedSummary:observed});
  check(legacy.sameUnchanged(old,result.updated),'非考古欄位變更');
  changes=[{target:legacy.binding(old),before:old,after:result.updated,counts:result.counts}];
 }else{
  bridge.validateTrust(trust);check(eq(trust.heartManifest,heart),'隔離清冊與獨立候選核定不同');
  const p=await bridge.previewBundle({records,bundle,trust,repairOrder});changes=p.changes;
 }
 check(changes.length>0&&new Set(changes.map(x=>x.target.cycleId)).size===changes.length,'匯入目標不唯一');
 return {sourceSha256:sha,personId,changes:structuredClone(changes)};
}
async function planSummaryBatch({bundles,manifest,heart,records,loadSource,repairOrder=false}){
 people.validate(manifest,heart);
 check(Array.isArray(bundles)&&bundles.length>0&&bundles.every(x=>x?.format===legacy.FORMAT&&legacy.summaryOnly(x)),'多檔匯入僅支援 V3 總結專用 JSON，不得混入其他考古或茶話會');
 check(Array.isArray(records)&&new Set(records.map(x=>x.id)).size===records.length&&typeof loadSource==='function','輪迴清冊或本機原件讀取器不符');
 const working=structuredClone(records),combined=new Map(),seen=new Set(),cache=new Map();
 const cachedLoad=async sha=>{if(!cache.has(sha))cache.set(sha,await loadSource(sha));return cache.get(sha)};
 let total=0,added=0;
 for(const pack of bundles){
  const binding=manifest.entries.find(e=>e.sha256===pack.sourceSha256&&e.chatId===pack.chatId&&e.person===pack.manager&&['original','supplement'].includes(e.kind));
  check(binding,'總結原件未核定或前輩身分不符：'+pack.manager+'｜'+pack.target?.cycleTitle);
  const k=JSON.stringify([pack.sourceSha256,pack.chatId,pack.target?.cycleId]);check(!seen.has(k),'同來源同輪迴補件重複選取：'+pack.manager+'｜'+pack.target?.cycleTitle);seen.add(k);
  const p=await plan({bundle:pack,manifest,heart,records:working,personId:binding.personId,loadSource:cachedLoad,repairOrder});
  const x=p.changes[0],id=x.target.cycleId,old=combined.get(id)||{target:x.target,before:structuredClone(x.before),counts:{sources:[],summaryBefore:(x.before.gptEvaluations||[]).length}};
  old.after=x.after;old.counts.summaryAfter=(x.after.gptEvaluations||[]).length;
  old.counts.sources.push({manager:pack.manager,sourceSha256:p.sourceSha256,sourceStatus:p.sourceStatus,candidates:pack.summaryLogs.length,counts:x.counts});
  total+=pack.summaryLogs.length;added+=x.counts.summaryAfter-x.counts.summaryBefore;combined.set(id,old);working[working.findIndex(r=>r.id===id)]=x.after;
 }
 return {summaryBatch:true,files:bundles.length,candidates:total,added,changes:[...combined.values()]};
}
async function commit(lease,preview,{confirmed=false}={}){
 check(confirmed===true,'必須先確認備份');lease.guard();
 const changes=structuredClone(preview.changes);
 check(changes.length&&new Set(changes.map(x=>x.target.cycleId)).size===changes.length,'重複目標');
 const out=await lease.atomicUpdate('cycles',changes.map(x=>({store:'cycles',type:'get',key:x.target.cycleId})),rows=>{
  const writes=[];for(let i=0;i<changes.length;i++){const x=changes[i],old=rows[i];
   check(old&&eq(old,x.before)&&old.id===x.target.cycleId&&old.world===x.target.worldKey&&old.title===x.target.cycleTitle,'輪迴已變更，整批取消；請重新預覽');
   check(legacy.sameUnchanged(old,x.after)&&old.updatedAt===x.after.updatedAt,'非考古欄位變更');
   if(!eq(old,x.after))writes.push({store:'cycles',type:'put',value:{...x.after,updatedAt:new Date(Math.max(Date.now(),(Date.parse(old.updatedAt)||0)+1)).toISOString()}});
  }return {writes,result:writes.map(x=>x.value)}
 });lease.guard();
 for(const x of out.result){const [saved]=await lease.execute('cycles',[{store:'cycles',type:'get',key:x.id}]);lease.guard();check(eq(saved,x),'已提交但回讀不同，請重新核對，不要盲目重試')}
 const readback=[];for(const change of changes){const [saved]=await lease.execute('cycles',[{store:'cycles',type:'get',key:change.target.cycleId}]);lease.guard();const expected=out.result.find(x=>x.id===change.target.cycleId)||change.after;check(eq(saved,expected),'已提交但回讀不同：'+change.target.cycleTitle);readback.push({target:change.target,counts:Object.fromEntries([...sections,'gptEvaluations'].map(k=>[k,(saved[k]||[]).length]))})}
 return {changed:out.result.length,readback};
}
return Object.freeze({plan,planSummaryBatch,commit,audit,RECOVERY,REPAIR});
});