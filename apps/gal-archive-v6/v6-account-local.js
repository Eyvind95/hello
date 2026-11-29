/* Account-scoped storage foundation. Not yet connected to the existing galleries. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6AccountLocal=api})(globalThis,function(){
'use strict';
const schemas=Object.freeze({
 cycles:Object.freeze({cycles:'id',worlds:'id'}),
 handovers:Object.freeze({threads:'id',entries:'id',deletes:'id'}),
 snapshots:Object.freeze({snapshots:'id'}),
 'predecessor-raw':Object.freeze({raw:'hash',classes:'hash'}),
 heart:Object.freeze({sources:'hash'}),
 'cycle-candidates':Object.freeze({packages:'hash',catalog:'hash'}),
 'predecessor-candidates':Object.freeze({packages:'hash',catalog:'hash'}),
 tributes:Object.freeze({articles:'hash',catalog:'hash',heads:'assignmentId'}),
 'heart-tributes':Object.freeze({articles:'hash',catalog:'hash',heads:'assignmentId'})
});
const check=(v,m)=>{if(!v)throw Error(m)};
const uidOk=u=>typeof u==='string'&&u.length>0&&u.length<=128&&!/[\u0000-\u001f\u007f]/.test(u);
function name(uid,zone){check(uidOk(uid)&&Object.hasOwn(schemas,zone),'帳號或館區不符');return 'gal-archive-v6-account:'+encodeURIComponent(uid)+':'+zone}
function create({idb,currentUid,onClear}){
 check(idb&&typeof idb.open==='function'&&typeof currentUid==='function'&&typeof onClear==='function','缺少登入狀態或清除介面');
 let epoch=0,active=null,disposed=false;const sessions=new WeakMap();
 function revoke(){epoch++;const old=active;active=null;if(old){for(const t of old.transactions)try{t.abort()}catch(_){}for(const d of old.databases.values())d.close();old.databases.clear()}onClear()}
 function select(uid){
  check(!disposed,'帳號工作階段已關閉');
  // Always revoke first, even when the auth provider gives an invalid UID.
  revoke();
  if(uid===null)return null;
  check(uidOk(uid)&&currentUid()===uid,'登入帳號尚未確認');
  const token=Object.freeze({});active={uid,epoch,databases:new Map(),opening:new Map(),transactions:new Set()};sessions.set(token,active);return token;
 }
 function assert(token){const s=sessions.get(token);check(!disposed&&s&&active===s&&s.epoch===epoch&&currentUid()===s.uid,'帳號工作階段已失效');return s}
 function open(token,zone){
  const s=assert(token),dbName=name(s.uid,zone),schema=schemas[zone];
  if(s.databases.has(zone))return Promise.resolve(s.databases.get(zone));
  if(s.opening.has(zone))return s.opening.get(zone);
  const p=new Promise((resolve,reject)=>{
   const q=idb.open(dbName,1);let blocked=false,reason;
   q.onupgradeneeded=e=>{try{assert(token);check(e.oldVersion===0,'未知帳號資料庫版本');for(const [k,keyPath] of Object.entries(schema))q.result.createObjectStore(k,{keyPath})}catch(err){reason=err;q.transaction.abort()}};
   q.onblocked=()=>{blocked=true;reject(Error('帳號資料庫開啟受阻'))};
   q.onerror=()=>reject(reason||q.error||Error('帳號資料庫開啟失敗'));
   q.onsuccess=()=>{const d=q.result;try{check(!blocked,'帳號資料庫開啟已取消');assert(token);check(d.name===dbName&&d.version===1&&d.objectStoreNames.length===Object.keys(schema).length&&Object.keys(schema).every(k=>d.objectStoreNames.contains(k)),'帳號資料庫結構不符');const t=d.transaction(Object.keys(schema),'readonly');for(const [k,v] of Object.entries(schema))check(t.objectStore(k).keyPath===v,'帳號資料庫索引不符');d.onversionchange=()=>{d.close();if(s.databases.get(zone)===d)s.databases.delete(zone);if(active===s)revoke()};s.databases.set(zone,d);resolve(d)}catch(e){d.close();reject(e)}};
  });s.opening.set(zone,p);p.then(()=>s.opening.delete(zone),()=>s.opening.delete(zone));return p;
 }
 async function execute(token,zone,operations){
  assert(token);check(Array.isArray(operations)&&operations.length>0&&operations.length<=100000,'操作清冊不符');
  const schema=schemas[zone];check(schema,'未知館區');
  const ops=structuredClone(operations);
  for(const o of ops){check(o&&Object.hasOwn(schema,o.store)&&['all','get','add','put','delete'].includes(o.type),'未知資料操作');if(o.type==='get'||o.type==='delete')check(typeof o.key==='string'&&o.key.length>0,'紀錄鍵不符');if(o.type==='put'||o.type==='add')check(o.value&&typeof o.value[schema[o.store]]==='string'&&o.value[schema[o.store]].length>0,'紀錄身分不符')}
  const db=await open(token,zone),s=assert(token),mode=ops.some(o=>['add','put','delete'].includes(o.type))?'readwrite':'readonly';
  return new Promise((resolve,reject)=>{
   let t;try{t=db.transaction([...new Set(ops.map(o=>o.store))],mode,{durability:mode==='readwrite'?'strict':'default'})}catch(e){reject(e);return}
   s.transactions.add(t);let error;const results=[];
   function abort(e){error=e;try{t.abort()}catch(_){}}
   t.onabort=()=>{s.transactions.delete(t);reject(error||t.error||Error('帳號交易中止'))};t.onerror=()=>{};
   t.oncomplete=()=>{s.transactions.delete(t);try{assert(token);resolve(results)}catch(e){reject(Object.assign(e,{committed:mode==='readwrite'}))}};
   function next(i){try{assert(token);if(i===ops.length)return;const o=ops[i],st=t.objectStore(o.store),q=o.type==='all'?st.getAll():o.type==='get'?st.get(o.key):o.type==='delete'?st.delete(o.key):st[o.type](o.value);
    q.onsuccess=()=>{results.push(q.result);next(i+1)};
   }catch(e){abort(e)}}
   next(0);
  })
 }

 // Atomic read/modify/write for existing archive merge and CAS routes.
 // Planner is synchronous and receives detached results, never a raw DB handle.
 async function atomicUpdate(token,zone,reads,planner){
  assert(token);const schema=schemas[zone];
  check(schema&&Array.isArray(reads)&&reads.length>0&&reads.length<=100000&&typeof planner==='function','原子更新規格不符');
  const requests=structuredClone(reads);
  for(const o of requests)check(o&&Object.hasOwn(schema,o.store)&&['get','all'].includes(o.type)&&(o.type==='all'||typeof o.key==='string'&&o.key.length>0),'原子讀取規格不符');
  const db=await open(token,zone),s=assert(token);
  return new Promise((resolve,reject)=>{
   let t;try{t=db.transaction(Object.keys(schema),'readwrite',{durability:'strict'})}catch(e){reject(e);return}
   s.transactions.add(t);let error,result,changed=false;const rows=[];
   function abort(e){error=e;try{t.abort()}catch(_){}}
   t.onabort=()=>{s.transactions.delete(t);reject(error||t.error||Error('原子更新中止'))};t.onerror=()=>{};
   t.oncomplete=()=>{s.transactions.delete(t);try{assert(token);resolve({changed,result})}catch(e){reject(Object.assign(e,{committed:changed}))}};
   function write(ops,i){try{assert(token);if(i===ops.length)return;const o=ops[i],st=t.objectStore(o.store),q=o.type==='delete'?st.delete(o.key):st[o.type](o.value);q.onsuccess=()=>write(ops,i+1)}catch(e){abort(e)}}
   function read(i){try{assert(token);if(i===requests.length){
     const plan=planner(structuredClone(rows));assert(token);
     check(plan&&typeof plan==='object'&&Array.isArray(plan.writes)&&plan.writes.length<=100000&&typeof plan.then!=='function','原子更新必須同步回傳寫入清冊');
     const ops=structuredClone(plan.writes);result=structuredClone(plan.result);
     for(const o of ops){check(o&&Object.hasOwn(schema,o.store)&&['put','add','delete'].includes(o.type),'原子寫入規格不符');if(o.type==='delete')check(typeof o.key==='string'&&o.key.length>0,'紀錄鍵不符');else check(o.value&&typeof o.value[schema[o.store]]==='string'&&o.value[schema[o.store]].length>0,'紀錄身分不符')}
     changed=ops.length>0;write(ops,0);return;
    }
    const o=requests[i],st=t.objectStore(o.store),q=o.type==='all'?st.getAll():st.get(o.key);q.onsuccess=()=>{rows.push(q.result);read(i+1)};
   }catch(e){abort(e)}}
   read(0);
  })
 }
 // Rendering must also check the original token after asynchronous work.
 // callback is synchronous; do not pass an async callback.
 function render(token,callback){assert(token);check(typeof callback==='function','缺少畫面更新函式');return callback()}
 function dispose(){if(!disposed){disposed=true;revoke()}}
 return Object.freeze({select,execute,atomicUpdate,render,assertActive:token=>{assert(token);return true},dispose});
}
return Object.freeze({schemas,name,create});
});
