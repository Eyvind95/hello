(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-cloud-generation'):root.GalArchiveV6CloudGeneration,n?require('./v6-cloud-sync'):root.GalArchiveV6CloudSync);if(n)module.exports=api;else root.GalArchiveV6CloudAuto=api})(globalThis,function(core,sync){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},valid=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(x);
async function run({lease,adapter,baseline,client,allowNew=false,canContinue=()=>true}){
 const guard=()=>{lease.guard();check(canContinue(),'自動同步已暫停或有編輯工作')};
 guard();const [rows]=await lease.execute('cycles',[{store:'cycles',type:'all'}]);guard();
 const local=new Map(),remote=new Map();for(const r of rows){check(valid(r.id)&&!local.has(r.id),'本機輪迴身分不唯一');local.set(r.id,r)}
 let cursor=null;do{const page=await adapter.listPointers(cursor);guard();check(Array.isArray(page.pointers)&&page.pointers.length<=100,'雲端清冊格式不符');
 for(const p of page.pointers){core.validate(p,p.cycleId);check(valid(p.cycleId)&&!remote.has(p.cycleId)&&p.cycleId>(cursor||''),'雲端清冊重複或錯序');remote.set(p.cycleId,p)}
 check(page.nextCursor===null||page.nextCursor===page.pointers.at(-1)?.cycleId&&page.nextCursor>(cursor||''),'雲端游標未前進');cursor=page.nextCursor;
 }while(cursor!==null);
 const results=[];for(const id of [...new Set([...local.keys(),...remote.keys()])].sort()){
 guard();let token;
 try{const l=local.has(id)?await core.recordDigest(local.get(id)):null,r=remote.get(id)?.sha256??null,base=await baseline.get(id);guard();
 const choice=sync.classify(l,r,base);
 if(choice==='equal'&&base===l){results.push({id,choice,status:'already-verified'});continue}
 if(choice==='conflict'||choice==='empty'||(!allowNew&&choice.endsWith('-new'))){results.push({id,choice,status:'manual-review'});continue}
 const p=await client.prepare(id);token=p.token;guard();
 if(p.choice!==choice||p.localHash!==l||p.remoteHash!==r||p.base!==base){client.cancel(token);token=null;results.push({id,choice:p.choice,status:'changed-during-preview'});continue}
 const out=await client.apply(token,{confirmed:true});token=null;guard();results.push({id,choice,status:out.status,cloudCommitted:out.cloudCommitted,localCommitted:out.localCommitted});
 }catch(e){if(token)client.cancel(token);guard();results.push({id,status:'stopped',code:e.code||null,message:String(e.message||e)});break}
 }
 return {results,checked:results.length,total:new Set([...local.keys(),...remote.keys()]).size,updated:results.filter(x=>x.cloudCommitted||x.localCommitted).length,needsReview:results.filter(x=>!['already-verified','verified'].includes(x.status)).length}
}
return Object.freeze({run});
});