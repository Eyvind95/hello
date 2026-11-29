/* V6-D isolated transaction rehearsal. Never registered on the main archive. */
(function(root,factory){const node=typeof module==='object'&&module.exports;const api=factory(node?require('./v6-cycle-bridge.js'):root.GalArchiveV6CycleBridge,node?require('./v6-core'):root.GalArchiveV6);if(node)module.exports=api;else root.GalArchiveV6CycleTransaction=api})(globalThis,function(bridge,core){
'use strict';
const C='cycles',B='importBackups',R='importReceipts',allowed=n=>typeof n==='string'&&/^gal-archive-v6-cycle-test-[a-z0-9-]{1,80}$/.test(n);
const check=(v,m)=>{if(!v)throw Error(m)},copy=structuredClone,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),digest=x=>core.digest(new TextEncoder().encode(JSON.stringify(x)));
function open(name){if(!allowed(name))return Promise.reject(Error('只允許隔離測試資料庫'));return new Promise((resolve,reject)=>{const q=indexedDB.open(name,1);let failed=false;q.onupgradeneeded=()=>{for(const s of [C,B,R])q.result.createObjectStore(s,{keyPath:s===C?'id':'transactionId'})};q.onerror=()=>reject(q.error);q.onblocked=()=>{failed=true;reject(Error('資料庫開啟受阻'))};q.onsuccess=()=>{if(failed){q.result.close();return}q.result.onversionchange=()=>q.result.close();resolve(q.result)}})}
function tx(db,stores,mode,work){return new Promise((resolve,reject)=>{let t,error,value;try{t=db.transaction(stores,mode,{durability:mode==='readwrite'?'strict':'default'})}catch(e){reject(e);return}
 const stop=e=>{error=e instanceof Error?e:Error(String(e));try{t.abort()}catch(_){}},guard=fn=>()=>{try{fn()}catch(e){stop(e)}};
 t.oncomplete=()=>error?reject(error):resolve(value);t.onabort=()=>reject(error||t.error||Error('交易中止'));t.onerror=()=>{};
 try{work(t,v=>{value=v},guard)}catch(e){stop(e)}
})}
function connect(db){
 check(allowed(db?.name)&&[C,B,R].every(s=>db.objectStoreNames.contains(s)),'拒絕正式或不相容資料庫');
 const pending=new WeakMap();
 const read=(s,k)=>tx(db,[s],'readonly',(t,done,g)=>{const o=t.objectStore(s),q=k===undefined?o.getAll():o.get(k);q.onsuccess=g(()=>done(q.result??null))});
 const snapshot=()=>tx(db,[C,B,R],'readonly',(t,done,g)=>{const out={};let n=3;for(const [s,k] of [[C,'records'],[B,'backups'],[R,'receipts']]){const q=t.objectStore(s).getAll();q.onsuccess=g(()=>{out[k]=q.result;if(--n===0)done(out)})}});
 async function prepare({bundle,trust}){
  const p=await bridge.previewBundle({records:await read(C),bundle:copy(bundle),trust:copy(trust)});
  const token={};pending.set(token,copy(p));return {token,plan:p};
 }
 function cancel(token){return pending.delete(token)}
 function atomic({backup,receipt,expected,rollback=false}){
  return tx(db,[C,B,R],'readwrite',(t,done,g)=>{
   const c=t.objectStore(C),b=t.objectStore(B),r=t.objectStore(R),checks=[];let n=backup.targets.length+2;
   function finish(){if(--n)return;for(const assert of checks)assert();
    if(!rollback)b.add(copy(backup));
    for(const target of backup.targets)if(!eq(target.before,target.after))c.put(copy(rollback?target.before:target.after));
    if(rollback)r.put(copy(receipt));else r.add(copy(receipt));done(copy(receipt));
   }
   for(const target of backup.targets){const q=c.get(target.target.cycleId);q.onsuccess=g(()=>{const actual=q.result;checks.push(()=>check(eq(actual,rollback?target.after:target.before),'CAS conflict: 輪迴已變更，整批中止'));finish()})}
   const bq=b.get(backup.transactionId);bq.onsuccess=g(()=>{checks.push(()=>check(rollback?eq(bq.result,backup):bq.result===undefined,'CAS conflict: 備份已變更或重複'));finish()});
   const rq=r.get(backup.transactionId);rq.onsuccess=g(()=>{checks.push(()=>check(eq(rq.result??null,expected),'CAS conflict: 收據已變更'));finish()});
  })
 }
 async function apply(token,{confirmed=false}={}){
  check(confirmed===true,'須明確確認隔離套用');const p=pending.get(token);check(p,'預覽不存在、已取消或已使用');pending.delete(token);
  const changed=p.changes.filter(x=>!eq(x.before,x.after));if(!changed.length)return {status:'no-change',changed:0};
  const transactionId=crypto.randomUUID(),appliedAt=new Date().toISOString(),targets=[];
  for(const x of p.changes){const after=copy(x.after),changed=!eq(x.before,x.after);
   if(changed){const prior=Date.parse(x.before.updatedAt);after.updatedAt=new Date(Math.max(Date.parse(appliedAt),Number.isFinite(prior)?prior+1:0)).toISOString()}
   const comparable=copy(after);if(Object.hasOwn(x.before,'updatedAt'))comparable.updatedAt=x.before.updatedAt;else delete comparable.updatedAt;
   check(bridge.sameUnchanged(x.before,comparable)&&eq(comparable,x.after),'非目標欄位或規劃差異');
   targets.push({target:x.target,before:x.before,after,beforeSha256:await digest(x.before),afterSha256:await digest(after)})
  }
  const backup={format:'gal-archive-v6-cycle-test-backup',version:1,transactionId,candidateSha256:p.candidateSha256,sourceSha256:p.sourceSha256,reviewId:p.reviewId,targets};
  const receipt={format:'gal-archive-v6-cycle-test-receipt',version:1,transactionId,status:'applied',backupSha256:await digest(backup),candidateSha256:p.candidateSha256,appliedAt,changed:changed.length};
  await atomic({backup,receipt,expected:null});return committedReadback(transactionId)
 }
 async function committedReadback(id){try{return await verify(id)}catch(cause){const e=new Error('交易已提交，但回讀尚未核對成功；不得當成未寫入：'+id,{cause});e.committed=true;e.transactionId=id;throw e}}
 async function verify(id){
  const state=await snapshot(),receipt=state.receipts.find(x=>x.transactionId===id),backup=state.backups.find(x=>x.transactionId===id);
  check(receipt?.format==='gal-archive-v6-cycle-test-receipt'&&backup?.format==='gal-archive-v6-cycle-test-backup'&&receipt.version===1&&backup.version===1&&receipt.candidateSha256===backup.candidateSha256&&receipt.backupSha256===await digest(backup)&&['applied','rolled-back'].includes(receipt.status),'備份與收據雜湊不符');
  check(Array.isArray(backup.targets)&&backup.targets.length&&new Set(backup.targets.map(x=>x.target.cycleId)).size===backup.targets.length,'備份目標不唯一');
  for(const t of backup.targets){
   check(t.before.id===t.target.cycleId&&t.after.id===t.target.cycleId&&t.before.world===t.target.worldKey&&t.after.world===t.target.worldKey&&t.before.title===t.target.cycleTitle&&t.after.title===t.target.cycleTitle&&t.beforeSha256===await digest(t.before)&&t.afterSha256===await digest(t.after),'備份目標或前後雜湊不符');
   const after=copy(t.after);if(Object.hasOwn(t.before,'updatedAt'))after.updatedAt=t.before.updatedAt;else delete after.updatedAt;
   check(bridge.sameUnchanged(t.before,after),'備份有非目標變更');
   const actual=state.records.find(x=>x.id===t.target.cycleId);check(eq(actual,receipt.status==='applied'?t.after:t.before),'回讀衝突：輪迴已變更，不可自動還原');
  }
  return {receipt,backup,verified:true}
 }
 async function rollback(id,{confirmed=false}={}){
  check(confirmed===true,'須明確確認隔離還原');const v=await verify(id);check(v.receipt.status==='applied','已還原，不可重複');
  const receipt={...v.receipt,status:'rolled-back',rolledBackAt:new Date().toISOString()};await atomic({backup:v.backup,receipt,expected:v.receipt,rollback:true});return committedReadback(id)
 }
 return Object.freeze({prepare,cancel,apply,rollback,verify,snapshot});
}
return Object.freeze({open,connect});
});
