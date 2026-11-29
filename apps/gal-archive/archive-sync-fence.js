/* Shared same-origin coordination; not a cross-device or server transaction. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArchiveSyncFence=api})(globalThis,function(){
'use strict';
const NAME='gal-archive-canonical-mutation-v6',legacy=uid=>'gal-archive-safe-auto-sync-'+uid,check=(v,m)=>{if(!v)throw Error(m)};
async function run(locks,uid,work){
 check(locks&&typeof locks.request==='function'&&typeof work==='function','瀏覽器未支援跨分頁安全鎖，禁止同步');
 check(uid===null||(typeof uid==='string'&&uid.length>0),'同步帳號不明');
 return locks.request(NAME,{mode:'exclusive',ifAvailable:true},async lock=>{
  if(!lock)return {busyOtherTab:true};
  if(uid===null)return work();
  return locks.request(legacy(uid),{mode:'exclusive',ifAvailable:true},async old=>old?work():{busyOtherTab:true});
 });
}
const fields=['pilotMessages','quizLogs','casinoLogs','realChatLogs','rejectedEvents'];
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const v6=x=>x?.predecessorSource?.archaeologyVersion===6||String(x?.id||'').startsWith('predecessor-v6:');
function blocks(text){
 if(text==null)return [];
 check(typeof text==='string','彩蛋資料格式不符');
 const hits=[...text.matchAll(/【V6彩蛋證據 ([a-f0-9]{64})】/g)],ends=[...text.matchAll(/【V6彩蛋證據結束 ([a-f0-9]{64})】/g)],seen=new Set();
 check(hits.length===ends.length,'V6 彩蛋證據界線不完整');
 return hits.map((h,i)=>{
  const e=ends[i];check(e[1]===h[1]&&e.index>h.index&&(i+1===hits.length||e.index+e[0].length<=hits[i+1].index)&&!seen.has(h[1]),'V6 彩蛋證據界線或身分衝突');seen.add(h[1]);
  return {id:h[1],text:text.slice(h.index,e.index+e[0].length)}
 });
}
function assertPreserves(before,after){
 if(!before)return;
 check(after&&before.id===after.id&&before.world===after.world,'同步輪迴身分不符');
 for(const s of fields){
  const old=before[s]??[],incoming=after[s]??[];
  check(Array.isArray(old)&&Array.isArray(incoming),'同步分頁格式不符：'+s);
  const protectedRows=old.filter(v6);if(!protectedRows.length)continue;
  const ids=new Set();for(const r of protectedRows){
   check(typeof r.id==='string'&&!ids.has(r.id),'既有 V6 證據 ID 不唯一：'+s);ids.add(r.id);
   const matches=incoming.filter(x=>x?.id===r.id);
   check(matches.length===1&&eq(matches[0],r),'同步可能遺失或改寫 V6 考古證據，須獨立核對：'+s+'｜'+r.id);
  }
 }
 const old=blocks(before.easterEggs),next=blocks(after.easterEggs);
 for(const b of old){const found=next.filter(x=>x.id===b.id);check(found.length===1&&found[0].text===b.text,'同步可能遺失或改寫 V6 彩蛋證據，須獨立核對：'+b.id)}
}
// Compare the same stored snapshot inside the IDB write transaction.
function comparePut(db,store,item,expected){
 return new Promise((resolve,reject)=>{
  let tx,error,conflict=false;
  const conflictError=()=>Object.assign(new Error('同步期間本機資料已變更，請重新核對'),{code:'ARCHIVE_SYNC_SNAPSHOT_CONFLICT'});
  const next=structuredClone(item),expectedJson=JSON.stringify(expected??undefined);
  try{tx=db.transaction(store,'readwrite',{durability:'strict'})}catch(e){reject(e);return}
  tx.oncomplete=()=>conflict?reject(conflictError()):error?reject(error):resolve();
  tx.onabort=()=>reject(conflict?conflictError():error||tx.error||Error('同步寫入中止'));
  tx.onerror=()=>{};
  const os=tx.objectStore(store),q=os.get(next.id);
  q.onsuccess=()=>{
   if(JSON.stringify(q.result)!==expectedJson){conflict=true;tx.abort();return}
   try{os.put(next)}catch(e){error=e;tx.abort()}
  };
 });
}
return Object.freeze({NAME,run,assertPreserves,comparePut});
});
