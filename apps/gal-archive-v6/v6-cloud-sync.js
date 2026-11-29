(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-cloud-generation.js'):root.GalArchiveV6CloudGeneration);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6CloudSync=api})(globalThis,function(core){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),safeId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function classify(local,remote,base){
 if(local===remote)return local===null?'empty':'equal';
 if(local===null)return base===null?'pull-new':'conflict';
 if(remote===null)return base===null?'push-new':'conflict';
 if(base===null)return 'conflict';
 if(local===base&&remote!==base)return 'pull-update';
 if(remote===base&&local!==base)return 'push-update';
 return 'conflict'
}
// Small per-account evidence of a previously verified common version; no body
// or credentials. Missing or damaged metadata cannot authorize replacement.
function baselineStore(storage,uid){
 check(storage&&typeof storage.getItem==='function'&&typeof storage.setItem==='function'&&safeId(uid),'缺少帳號專屬同步索引');
 const key=c=>{check(safeId(c),'輪迴 ID 不符');return 'gal-archive-v6-cloud-base:'+uid+':'+c};
 return Object.freeze({get:c=>{const v=storage.getItem(key(c));check(v===null||sha(v),'共同版本索引損壞，禁止同步');return v},set:(c,v)=>{check(sha(v),'共同版本雜湊不符');storage.setItem(key(c),v);check(storage.getItem(key(c))===v,'共同版本索引回讀不符')}})
}
function create({lease,adapter,baseline,assertPreserves,worldAllowed}){
 check(core&&lease&&typeof lease.guard==='function'&&typeof lease.execute==='function'&&typeof lease.atomicUpdate==='function'&&baseline&&typeof baseline.get==='function'&&typeof baseline.set==='function'&&typeof assertPreserves==='function'&&typeof worldAllowed==='function','缺少本機／雲端安全同步介面');
 const cloud=core.connect(adapter,{assertPreserves}),pending=new WeakMap(),guard=()=>lease.guard();
 async function local(c){guard();const [r]=await lease.execute('cycles',[{store:'cycles',type:'get',key:c}]);guard();if(r===undefined)return null;check(r.id===c,'本機輪迴 ID 不符');return {record:r,hash:await core.recordDigest(r)}}
 async function read(c){
  guard();check(safeId(c),'輪迴 ID 不符');
  const l=await local(c),r=await cloud.read(c);guard();const base=await baseline.get(c);guard();check(base===null||sha(base),'共同版本索引不符');
  return {l,r,base,localHash:l?.hash??null,remoteHash:r?.pointer.sha256??null}
 }
 async function prepare(c){
  const x=await read(c);guard();
  const choice=classify(x.localHash,x.remoteHash,x.base),token={};
  pending.set(token,{cycleId:c,choice,localHash:x.localHash,remoteHash:x.remoteHash,remotePointer:x.r?.pointer??null,base:x.base});
  return {token,cycleId:c,choice,localHash:x.localHash,remoteHash:x.remoteHash,base:x.base,localTitle:x.l?.record.title??null,remoteTitle:x.r?.record.title??null}
 }
 async function saveBeforePull(r){
  guard();const s={id:crypto.randomUUID(),cycleId:r.id,world:r.world,title:r.title||'',createdAt:new Date().toISOString(),kind:'before-cloud',comment:'V6 雲端更新前',cycle:structuredClone(r)};
  const exact=core.exactJson(s);await lease.execute('snapshots',[{store:'snapshots',type:'add',value:s}]);guard();
  const [saved]=await lease.execute('snapshots',[{store:'snapshots',type:'get',key:s.id}]);guard();check(saved&&core.exactJson(saved)===exact,'雲端更新前快照回讀不符');return s.id
 }
 async function apply(token,{confirmed=false}={}){
  guard();check(confirmed===true,'必須確認同步預檢');const p=pending.get(token);check(p,'預檢已失效');pending.delete(token);
  check(!['empty','conflict'].includes(p.choice),'共同版本不足或資料已刪除／雙邊變更，禁止自動覆寫');
  const x=await read(p.cycleId);guard();
  check(x.base===p.base&&x.localHash===p.localHash&&x.remoteHash===p.remoteHash&&eq(x.r?.pointer??null,p.remotePointer),'同步預檢已失效，請重新核對');
  const c=p.cycleId,record=x.l?.record??x.r?.record;
  check(await worldAllowed(record.world),'此世界觀尚未在本機核定，拒絕匯入或上傳');guard();
  let cloudCommitted=false,localCommitted=false,snapshotId=null;
  try{
   if(p.choice.startsWith('push')){
    const plan=await cloud.prepare(x.l.record);guard();
    check(eq(plan.prior,p.remotePointer)&&plan.pointer.sha256===x.localHash,'雲端版本已變更，拒絕上傳');
    const fresh=await local(c);guard();check(fresh?.hash===x.localHash,'本機版本已變更，拒絕上傳');
    const result=await cloud.publish(plan.token,{confirmed:true});cloudCommitted=result.status==='published';guard();
   }else if(p.choice.startsWith('pull')){
    if(x.l){
     assertPreserves(x.l.record,x.r.record);check(x.l.record.world===x.r.record.world&&Date.parse(x.r.record.updatedAt)>Date.parse(x.l.record.updatedAt),'雲端版本未前進或跨世界觀');
     snapshotId=await saveBeforePull(x.l.record)
    }
    const remoteNow=await cloud.read(c);guard();check(eq(remoteNow?.pointer,p.remotePointer),'雲端版本已變更，拒絕下載覆寫');
    const previous=x.l?core.exactJson(x.l.record):null,next=structuredClone(x.r.record);
    await lease.atomicUpdate('cycles',[{store:'cycles',type:'get',key:c}],([stored])=>{
     check((stored===undefined?null:core.exactJson(stored))===previous,'本機版本已變更，拒絕下載覆寫');
     return {writes:[{store:'cycles',type:stored===undefined?'add':'put',value:next}],result:true}
    });localCommitted=true;guard()
   }
   const final=await read(c);guard();
   const wanted=p.choice.startsWith('push')?x.localHash:p.choice.startsWith('pull')?x.remoteHash:x.localHash;
   check(final.localHash===wanted&&final.remoteHash===wanted,'同步寫入後版本已另行變動或回讀不符');
   await baseline.set(c,wanted);guard();
   return {status:'verified',choice:p.choice,hash:wanted,cloudCommitted,localCommitted,snapshotId}
  }catch(cause){if(cloudCommitted||localCommitted)throw Object.assign(new Error('已有同步寫入，後續核對未完成；請重新讀取，不要當成未寫入',{cause}),{code:'SYNC_POST_COMMIT_UNKNOWN',cloudCommitted,localCommitted,snapshotId});throw cause}
 }
 return Object.freeze({prepare,apply,cancel:t=>pending.delete(t)})
}
return Object.freeze({classify,baselineStore,create});
});
