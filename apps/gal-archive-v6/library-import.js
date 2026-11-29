(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-core'):root.GalArchiveV6,n?require('./people-core'):root.GalArchiveV6People,n?require('../gal-archive/archive-pilot-import'):root.ArchivePilotImport,n?require('./v6-cycle-bridge'):root.GalArchiveV6CycleBridge,n?require('../gal-archive/chrome-extension/predecessor-chat-core'):root.GalPredecessorChat);if(n)module.exports=api;else root.GalArchiveV6LibraryImport=api})(globalThis,function(core,people,legacy,bridge,scanner){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),encode=s=>new TextEncoder().encode(s);
async function plan({bundle,trust,manifest,heart,records,personId}){
 people.validate(manifest,heart);
 check(Array.isArray(records)&&new Set(records.map(x=>x.id)).size===records.length,'輪迴清冊不唯一');
 check(bundle?.format===legacy.BUNDLE||bundle?.format===bridge.BUNDLE,'不是已支援的前輩考古單檔');
 const source=encode(bundle.sourceText),sha=await core.digest(source),binding=manifest.entries.find(e=>e.sha256===sha&&e.personId===personId&&e.kind==='original');
 check(binding,'原件不在此人物的獨立核定清冊');
 await people.verify(source,manifest,heart,personId,sha,scanner);
 let changes;
 if(bundle.format===legacy.BUNDLE){
  const p=legacy.unpack(bundle),old=legacy.resolveTarget(records,p.pack),result=legacy.plan(old,p.source,p.pack,sha);
  check(legacy.sameUnchanged(old,result.updated),'非考古欄位變更');
  changes=[{target:legacy.binding(old),before:old,after:result.updated,counts:result.counts}];
 }else{
  bridge.validateTrust(trust);check(eq(trust.heartManifest,heart),'隔離清冊與獨立候選核定不同');
  const p=await bridge.previewBundle({records,bundle,trust});changes=p.changes;
 }
 check(changes.length>0&&new Set(changes.map(x=>x.target.cycleId)).size===changes.length,'匯入目標不唯一');
 return {sourceSha256:sha,personId,changes:structuredClone(changes)};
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
 return {changed:out.result.length};
}
return Object.freeze({plan,commit});
});