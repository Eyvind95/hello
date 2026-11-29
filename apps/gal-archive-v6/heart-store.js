(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6HeartStore=api})(globalThis,function(){
'use strict';
// Separate candidate storage. No legacy database access or cloud calls.
function open(indexedDB,core){return new Promise((resolve,reject)=>{const req=indexedDB.open(core.HEART_DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(core.HEART_STORE,{keyPath:'hash'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
function guard(db,core){if(db.name!==core.HEART_DB||db.version!==1||db.objectStoreNames.length!==1||!db.objectStoreNames.contains(core.HEART_STORE))throw Error('禁止寫入非聊心裡候選資料庫')}
async function save(db,core,scanner,manifest,slot,bytes){
 guard(db,core);const verified=await core.verifyHeartSource(bytes,manifest,slot,scanner);
 const row={hash:verified.summary.hash,binding:verified.binding,summary:verified.summary,blob:new Blob([bytes],{type:'application/json'})};
 return new Promise((resolve,reject)=>{const tx=db.transaction(core.HEART_STORE,'readwrite'),store=tx.objectStore(core.HEART_STORE);let changed=false,conflict=false;const q=store.get(row.hash);
 q.onsuccess=()=>{if(q.result){const prev=q.result;if(JSON.stringify(prev.binding)!==JSON.stringify(row.binding)||JSON.stringify(prev.summary)!==JSON.stringify(row.summary)){conflict=true;tx.abort()}return}store.add(row);changed=true};
 tx.oncomplete=()=>resolve(changed);tx.onerror=()=>reject(tx.error||Error('保存失敗'));tx.onabort=()=>reject(Error(conflict?'同原件的核定範圍或館位衝突，禁止覆寫':'保存中止'))});
}
function list(db,core){guard(db,core);return new Promise((resolve,reject)=>{const tx=db.transaction(core.HEART_STORE,'readonly'),q=tx.objectStore(core.HEART_STORE).getAll();tx.oncomplete=()=>resolve(q.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('讀取中止'))})}

function scoped(lease,core,scanner){
 const zone='heart',store='sources',same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const guard=()=>lease.guard();
 async function list(){guard();const [rows]=await lease.execute(zone,[{store,type:'all'}]);guard();return rows.filter(r=>r.heartEvidencePackage!==true)}
 async function save(manifest,slot,bytes){
  guard();const verified=await core.verifyHeartSource(bytes,manifest,slot,scanner);guard();
  const row={hash:verified.summary.hash,binding:verified.binding,summary:verified.summary,blob:new Blob([bytes],{type:'application/json'})};
  const result=await lease.atomicUpdate(zone,[{store,type:'get',key:row.hash}],([old])=>{
   if(old){if(!same(old.binding,row.binding)||!same(old.summary,row.summary))throw Error('同原件的核定範圍或館位衝突，禁止覆寫');return {writes:[],result:false}}
   return {writes:[{store,type:'add',value:row}],result:true}
  });guard();return result.result
 }
 return Object.freeze({list,save});
}
return Object.freeze({open,save,list,guard,scoped});
});
