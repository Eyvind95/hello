(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./candidate-core'):root.GalArchiveV6Candidates);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6Catalog=api})(globalThis,function(core){
'use strict';
const sections=Object.freeze(['pilotMessages','quizLogs','easterEggs','casinoLogs','realChatLogs','rejectedEvents','jointResearch','heritage','assessment','unbound']);
const names=Object.freeze({pilotMessages:'副駕駛聊天',quizLogs:'10題考核',easterEggs:'這輪彩蛋',casinoLogs:'賭場',realChatLogs:'現實聊天',rejectedEvents:'我拒絕的事件',jointResearch:'共同研究',heritage:'傳承交流',assessment:'傳承考核',unbound:'未綁定資料'});
const label=k=>Object.hasOwn(names,k)?names[k]:k;
function attrs(x){
 const t=x.target,manager=x.manager||x.row?.manager||'',section=x.section||(x.jointResearch?'jointResearch':x.kind==='heritage-assessment'?'assessment':x.kind==='heritage-exchange'?'heritage':x.groupId?'easterEggs':x.tab||'unbound');
 return {target:t?JSON.stringify([t.worldKey,t.cycleId]):'',targetLabel:t?(t.cycleTitle||t.cycleId)+'｜'+t.worldKey:'獨立／未綁定',manager,section};
}
function matches(a,f={}){return (!f.target||a.target===f.target)&&(!f.manager||a.manager===f.manager)&&(!f.section||a.section===f.section)}
function groups(v){
 const b=v.record.binding,m=new Map();
 for(const x of core.units(v.payload)){
  const a=attrs(x),key=JSON.stringify([a.target,a.manager,a.section]);
  if(!m.has(key))m.set(key,{...a,hash:b.sha256,label:b.label,reviewId:b.reviewId,mode:b.mode,count:0});
  m.get(key).count++;
 }
 return [...m.values()];
}
// Only retain verified metadata, not payloads. All source checks are rerun when opening.
async function build({catalog,approval,heart,zone,read,onProgress=()=>{}}){
 core.validateApproval(approval);
 const approved=new Map(approval.entries.filter(x=>x.zone===zone).map(x=>[x.sha256,x])),result=[],failures=[];
 let verified=0,unapproved=0,done=0;
 for(const entry of catalog){
  try{
   if(!approved.has(entry.hash)){unapproved++;continue}
   const record=await read(entry.hash);
   if(!record||record.hash!==entry.hash)throw Error('候選已不存在或身分不符');
   const v=await core.verifyRecord(record,approval,heart,zone);
   result.push(...groups(v));verified++;
  }catch(e){failures.push({hash:entry.hash,message:String(e.message||e)})}
  finally{done++;onProgress(done,catalog.length)}
 }
 return {zone,groups:result,verified,unapproved,failures,total:catalog.length};
}
function query(index,f={}){return index.groups.filter(x=>matches(x,f))}
return Object.freeze({sections,names,label,attrs,matches,groups,build,query});
});
