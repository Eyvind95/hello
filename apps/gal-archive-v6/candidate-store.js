(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./candidate-core'):root.GalArchiveV6Candidates);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6CandidateStore=api})(globalThis,function(core){
'use strict';
const STORE='packages',DB=Object.freeze({cycles:'gal-archive-v6-cycles-candidates',predecessors:'gal-archive-v6-predecessor-candidates'});
function name(zone){if(!Object.hasOwn(DB,zone))throw Error('禁止開啟其他館區');return DB[zone]}
function guard(db,zone){if(db.name!==name(zone)||db.version!==1||db.objectStoreNames.length!==1||!db.objectStoreNames.contains(STORE))throw Error('候選庫館區或結構不符')}
function open(idb,zone){return new Promise((resolve,reject)=>{const q=idb.open(name(zone),1);q.onupgradeneeded=()=>q.result.createObjectStore(STORE,{keyPath:'hash'});q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();resolve(q.result)};q.onerror=()=>reject(q.error);q.onblocked=()=>reject(Error('候選庫開啟受阻'))})}
function list(db,zone){guard(db,zone);return new Promise((resolve,reject)=>{const t=db.transaction(STORE,'readonly'),q=t.objectStore(STORE).getAll();t.oncomplete=()=>resolve(q.result);t.onabort=()=>reject(t.error||Error('讀取中止'));t.onerror=()=>reject(t.error||Error('讀取失敗'))})}
function commit(db,zone,records){
 guard(db,zone);return new Promise((resolve,reject)=>{const t=db.transaction(STORE,'readwrite',{durability:'strict'}),s=t.objectStore(STORE),q=s.getAll();let added=0,err=null;
 q.onsuccess=()=>{try{const existing=new Map(q.result.map(r=>[r.hash,r]));let bytes=0;for(const r of records){const old=existing.get(r.hash);if(old){if(JSON.stringify(old)!==JSON.stringify(r))throw Error('同候選身分資料或核定衝突，整批中止')}else{existing.set(r.hash,r);s.add(r);added++}}for(const r of existing.values())bytes+=r.binding.bytes;if(existing.size>core.LIMIT||bytes>core.TOTAL)throw Error('候選庫容量超限，整批中止')}catch(e){err=e;t.abort()}};
 t.oncomplete=()=>resolve({added,unchanged:records.length-added});t.onabort=()=>reject(err||t.error||Error('候選交易中止'));t.onerror=()=>{};
 });
}
async function save(db,zone,bytes,approval,heart){guard(db,zone);const v=await core.verify(bytes,approval,heart,zone);return commit(db,zone,[v.record])}
async function restore(db,zone,backup,approval,heart){guard(db,zone);const rows=await core.verifyBackup(backup,approval,heart,zone);return commit(db,zone,rows)}
async function exportBackup(db,zone,approval,heart){const records=await list(db,zone),b=core.backup(zone,records);await core.verifyBackup(b,approval,heart,zone);return b}
return Object.freeze({DB,open,guard,list,save,restore,exportBackup});
});
