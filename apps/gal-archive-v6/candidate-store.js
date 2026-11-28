(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./candidate-core'):root.GalArchiveV6Candidates);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6CandidateStore=api})(globalThis,function(core){
'use strict';
const STORE='packages',META='catalog',VERSION=2,DB=Object.freeze({cycles:'gal-archive-v6-cycles-candidates',predecessors:'gal-archive-v6-predecessor-candidates'});
function name(zone){if(!Object.hasOwn(DB,zone))throw Error('禁止開啟其他館區');return DB[zone]}
function guard(db,zone){if(db.name!==name(zone)||db.version!==VERSION||db.objectStoreNames.length!==2||!db.objectStoreNames.contains(STORE)||!db.objectStoreNames.contains(META))throw Error('候選庫館區或結構不符')}
function meta(r,zone){
 if(!r||typeof r.hash!=='string'||!/^[a-f0-9]{64}$/.test(r.hash)||r.binding?.sha256!==r.hash||r.binding.zone!==zone||!Number.isSafeInteger(r.binding.bytes)||r.binding.bytes<=0||r.binding.bytes>core.MAX)throw Error('候選索引或館區損壞');
 return {hash:r.hash,binding:r.binding};
}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function open(idb,zone){return new Promise((resolve,reject)=>{const q=idb.open(name(zone),VERSION);let error;
 q.onupgradeneeded=e=>{const d=q.result,t=q.transaction;try{
  if(e.oldVersion===0){d.createObjectStore(STORE,{keyPath:'hash'});d.createObjectStore(META,{keyPath:'hash'})}
  else if(e.oldVersion===1){const m=d.createObjectStore(META,{keyPath:'hash'}),r=t.objectStore(STORE).openCursor();r.onsuccess=()=>{try{const cur=r.result;if(cur){m.add(meta(cur.value,zone));cur.continue()}}catch(ex){error=ex;t.abort()}}}
  else throw Error('未知候選庫版本');
 }catch(ex){error=ex;t.abort()}};
 q.onsuccess=()=>{try{guard(q.result,zone);q.result.onversionchange=()=>q.result.close();resolve(q.result)}catch(e){q.result.close();reject(e)}};
 q.onerror=()=>reject(error||q.error);q.onblocked=()=>reject(Error('候選庫升級受阻，請關閉舊候選頁面'))})}
function tx(db,zone,mode,work){guard(db,zone);return new Promise((resolve,reject)=>{const t=db.transaction([STORE,META],mode,{durability:mode==='readwrite'?'strict':'default'});let value,err;
 const stop=e=>{err=e;try{t.abort()}catch(_){}},ok=v=>{value=v},g=fn=>()=>{try{fn()}catch(e){stop(e)}};
 t.oncomplete=()=>resolve(value);t.onabort=()=>reject(err||t.error||Error('候選交易中止'));t.onerror=()=>{};
 try{work(t.objectStore(STORE),t.objectStore(META),ok,g)}catch(e){stop(e)}
 })}
function list(db,zone){return tx(db,zone,'readonly',(s,m,ok,g)=>{const q=m.getAll();q.onsuccess=g(()=>ok(q.result.map(r=>meta(r,zone))))})}
function get(db,zone,hash){return tx(db,zone,'readonly',(s,m,ok,g)=>{const q=s.get(hash),r=m.get(hash);let pending=2;const finish=g(()=>{if(--pending)return;if(!q.result&&!r.result){ok(null);return}if(!q.result||!r.result||!same(meta(q.result,zone),r.result))throw Error('候選索引與正文不符');ok(q.result)});q.onsuccess=finish;r.onsuccess=finish})}
function commit(db,zone,records){
 return tx(db,zone,'readwrite',(s,m,ok,g)=>{let i=0,added=0;
  // Read only the exact keys in this incoming batch. IDB quota is the
  // authoritative storage limit; any quota error aborts the whole transaction.
  const next=()=>{if(i===records.length){ok({added,unchanged:records.length-added});return}
   const r=records[i++],expected=meta(r,zone),q=s.get(r.hash),p=m.get(r.hash);let pending=2;
   const finish=g(()=>{if(--pending)return;
    if(q.result||p.result){if(!q.result||!p.result||!same(q.result,r)||!same(p.result,expected))throw Error('同候選身分資料或核定衝突，整批中止')}
    else{s.add(r);m.add(expected);added++}next();
   });q.onsuccess=finish;p.onsuccess=finish;
  };next();
 });
}
async function save(db,zone,bytes,approval,heart){guard(db,zone);const v=await core.verify(bytes,approval,heart,zone);return commit(db,zone,[v.record])}
async function restore(db,zone,backup,approval,heart){guard(db,zone);const rows=await core.verifyBackup(backup,approval,heart,zone);return commit(db,zone,rows)}
function snapshot(db,zone,hashes=null){return tx(db,zone,'readonly',(s,m,ok,g)=>{const q=m.getAll();q.onsuccess=g(()=>{
 const all=q.result.map(r=>meta(r,zone)),selected=hashes===null?all:hashes.map(h=>{const r=all.find(x=>x.hash===h);if(!r)throw Error('備份候選不存在');return r});
 if(new Set(selected.map(x=>x.hash)).size!==selected.length||selected.length>core.APPROVAL_LIMIT||selected.reduce((n,x)=>n+x.binding.bytes,0)>core.BACKUP_MAX)throw Error('單批備份超限，請選取候選分批備份');
 const records=[];let i=0;const next=()=>{if(i===selected.length){ok(records);return}const x=selected[i++],r=s.get(x.hash);r.onsuccess=g(()=>{if(!r.result||!same(meta(r.result,zone),x))throw Error('備份索引與正文不符');records.push(r.result);next()})};next();
 })})}
async function exportBackup(db,zone,approval,heart,hashes=null){const records=await snapshot(db,zone,hashes),b=core.backup(zone,records);await core.verifyBackup(b,approval,heart,zone);return b}
return Object.freeze({DB,VERSION,open,guard,list,get,save,restore,exportBackup});
});
