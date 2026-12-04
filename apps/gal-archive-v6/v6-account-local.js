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
function create({idb,currentUid,onClear,migrationAccess=false}){
 check(idb&&typeof idb.open==='function'&&typeof currentUid==='function'&&typeof onClear==='function','缺少登入狀態或清除介面');
 let epoch=0,active=null,disposed=false;const sessions=new WeakMap();
 function revoke(reason){epoch++;const old=active;active=null;if(old){for(const t of old.transactions)try{t.abort()}catch(_){}for(const d of old.databases.values())d.close();old.databases.clear()}onClear(reason)}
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
 async function executeUnlocked(token,zone,operations){
  assert(token);check(Array.isArray(operations)&&operations.length>0,'操作清冊不符');
  const schema=schemas[zone];check(schema,'未知館區');
  const ops=structuredClone(operations);
  for(const o of ops){check(o&&Object.hasOwn(schema,o.store)&&['all','count','keys','get','add','put','delete'].includes(o.type),'未知資料操作');if(o.type==='get'||o.type==='delete')check(typeof o.key==='string'&&o.key.length>0,'紀錄鍵不符');if(o.type==='put'||o.type==='add')check(o.value&&typeof o.value[schema[o.store]]==='string'&&o.value[schema[o.store]].length>0,'紀錄身分不符')}
  const db=await open(token,zone),s=assert(token),mode=ops.some(o=>['add','put','delete'].includes(o.type))?'readwrite':'readonly';
  return new Promise((resolve,reject)=>{
   let t;try{t=db.transaction([...new Set(ops.map(o=>o.store))],mode,{durability:mode==='readwrite'?'strict':'default'})}catch(e){reject(e);return}
   s.transactions.add(t);let error;const results=[];
   function abort(e){error=e;try{t.abort()}catch(_){}}
   t.onabort=()=>{s.transactions.delete(t);reject(error||t.error||Error('帳號交易中止'))};t.onerror=()=>{};
   t.oncomplete=()=>{s.transactions.delete(t);try{assert(token);resolve(results)}catch(e){reject(Object.assign(e,{committed:mode==='readwrite'}))}};
   function next(i){try{assert(token);if(i===ops.length)return;const o=ops[i],st=t.objectStore(o.store),q=o.type==='all'?st.getAll():o.type==='count'?st.count():o.type==='keys'?st.getAllKeys():o.type==='get'?st.get(o.key):o.type==='delete'?st.delete(o.key):st[o.type](o.value);
    q.onsuccess=()=>{results.push(q.result);next(i+1)};
   }catch(e){abort(e)}}
   next(0);
  })
 }

 // Atomic read/modify/write for existing archive merge and CAS routes.
 // Planner is synchronous and receives detached results, never a raw DB handle.
 async function atomicUpdateUnlocked(token,zone,reads,planner){
  assert(token);const schema=schemas[zone];
  check(schema&&Array.isArray(reads)&&reads.length>0&&typeof planner==='function','原子更新規格不符');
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
     check(plan&&typeof plan==='object'&&Array.isArray(plan.writes)&&typeof plan.then!=='function','原子更新必須同步回傳寫入清冊');
     const ops=structuredClone(plan.writes);result=structuredClone(plan.result);
     for(const o of ops){check(o&&Object.hasOwn(schema,o.store)&&['put','add','delete'].includes(o.type),'原子寫入規格不符');if(o.type==='delete')check(typeof o.key==='string'&&o.key.length>0,'紀錄鍵不符');else check(o.value&&typeof o.value[schema[o.store]]==='string'&&o.value[schema[o.store]].length>0,'紀錄身分不符')}
     changed=ops.length>0;write(ops,0);return;
    }
    const o=requests[i],st=t.objectStore(o.store),q=o.type==='all'?st.getAll():st.get(o.key);q.onsuccess=()=>{rows.push(q.result);read(i+1)};
   }catch(e){abort(e)}}
   read(0);
  })
 }
 // All current scoped readers/writers cooperate with a per-account migration lock.
 // Old website versions and same-origin DevTools do not cooperate; external freeze remains mandatory.
 const lockName=uid=>'gal-archive-v6-migrate:'+encodeURIComponent(uid);
 const markerKey=uid=>lockName(uid)+':pending';
 const marker=uid=>globalThis.localStorage?.getItem(markerKey(uid))??null;
 const normalGuard=token=>{const s=assert(token);check(migrationAccess||marker(s.uid)===null,'帳號館藏有未完成的舊資料遷移，請回保全工具續行');return s};
 function migrationStorageEvent(e){if(!disposed&&!migrationAccess&&active&&e.key===markerKey(active.uid)&&e.newValue!==null)revoke('migration')}
 globalThis.addEventListener?.('storage',migrationStorageEvent);
 async function shared(token,work){
  const {uid}=assert(token),run=()=>{assert(token);check(marker(uid)===null,'帳號館藏有未完成的舊資料遷移，請回保全工具續行');return work()};
  return globalThis.navigator?.locks?.request?navigator.locks.request(lockName(uid),{mode:'shared'},run):run()
 }
 function execute(token,zone,operations){return shared(token,()=>executeUnlocked(token,zone,operations))}
 function atomicUpdate(token,zone,reads,planner){return shared(token,()=>atomicUpdateUnlocked(token,zone,reads,planner))}
 async function withBackup(token,work){
  const {uid}=normalGuard(token);check(globalThis.navigator?.locks?.request&&typeof work==='function','瀏覽器不支援完整備份專用鎖');
  return navigator.locks.request(lockName(uid),{mode:'exclusive'},async()=>{
   normalGuard(token);let active=true;
   const guard=()=>{check(active,'備份工作階段已結束');normalGuard(token);return true};
   const handle=Object.freeze({uid,guard,execute:(zone,ops)=>{guard();check(Array.isArray(ops)&&ops.every(o=>['all','count','keys','get'].includes(o.type)),'完整備份工作階段唯讀');return executeUnlocked(token,zone,ops)}});
   try{return await work(handle)}finally{active=false}
  })
 }
 // The direct cloud client compares exact bytes while holding the same local
 // exclusive lock as complete backups. Only single-record read/add/put is exposed.
 async function withCloudRow(token,work){
  const {uid}=normalGuard(token);check(globalThis.navigator?.locks?.request&&typeof work==='function','瀏覽器不支援同步專用鎖');
  return navigator.locks.request(lockName(uid),{mode:'exclusive'},async()=>{
   normalGuard(token);let active=true;
   const guard=()=>{check(active,'同步本機工作階段已結束');normalGuard(token);return true};
   const handle=Object.freeze({uid,guard,execute:(zone,ops)=>{guard();check(Array.isArray(ops)&&ops.length===1&&['get','add','put'].includes(ops[0].type),'同步只允許單筆核對與保存');return executeUnlocked(token,zone,ops)}});
   try{return await work(handle)}finally{active=false}
  })
 }
 async function withLiveProjection(token,work){
  const {uid}=normalGuard(token);check(globalThis.navigator?.locks?.request&&typeof work==='function','瀏覽器不支援持續聊天投影專用鎖');
  return navigator.locks.request(lockName(uid),{mode:'exclusive'},async()=>{
   normalGuard(token);let active=true;const guard=()=>{check(active,'持續聊天投影工作階段已結束');normalGuard(token);return true};
   const handle=Object.freeze({uid,guard,execute:(zone,ops)=>{guard();check(['cycles','predecessor-raw'].includes(zone)&&Array.isArray(ops)&&ops.every(o=>['all','get','keys'].includes(o.type)),'投影讀取範圍不符');return executeUnlocked(token,zone,ops)},atomicUpdate:(zone,reads,planner)=>{guard();check(['cycles','predecessor-raw'].includes(zone),'投影寫入範圍不符');return atomicUpdateUnlocked(token,zone,reads,rows=>{const p=planner(rows);check(p.writes.every(w=>w.type==='put'&&(zone==='cycles'?w.store==='cycles':w.store==='raw'&&w.value.liveRoute===true)),'投影只允許更新輪迴或世代分類');return p})}});
   try{return await work(handle)}finally{active=false}
  })
 }
 async function withLiveIntake(token,work){
  const {uid}=normalGuard(token);check(globalThis.navigator?.locks?.request&&typeof work==='function','瀏覽器不支援輪迴登記專用鎖');
  return navigator.locks.request(lockName(uid),{mode:'exclusive'},async()=>{
   normalGuard(token);let active=true;const guard=()=>{check(active,'輪迴登記工作階段已結束');normalGuard(token);return true};
   const handle=Object.freeze({uid,guard,execute:(zone,ops)=>{guard();check(['cycles','predecessor-raw'].includes(zone)&&Array.isArray(ops)&&ops.every(o=>['all','get','keys'].includes(o.type)),'登記讀取範圍不符');return executeUnlocked(token,zone,ops)},atomicUpdate:(zone,reads,planner)=>{guard();check(['cycles','predecessor-raw'].includes(zone),'登記寫入範圍不符');return atomicUpdateUnlocked(token,zone,reads,rows=>{const p=planner(rows);check(p.writes.every(w=>zone==='cycles'?['add','put'].includes(w.type)&&w.store==='cycles'&&w.value.liveCycleDeclarations:w.store==='raw'&&(w.type==='put'?w.value.liveRoute===true:w.type==='add'&&(w.value.liveRoute===true||w.value.liveRecord===true||w.value.liveFile===true||w.value.liveImage===true||w.value.localPerson===true))),'輪迴登記寫入範圍不符');return p})}});
   try{return await work(handle)}finally{active=false}
  })
 }
 async function withMigration(token,work){
  const {uid}=assert(token);check(migrationAccess===true&&globalThis.navigator?.locks?.request&&globalThis.localStorage&&typeof work==='function','瀏覽器不支援遷移專用鎖或持久狀態');
  return navigator.locks.request(lockName(uid),{mode:'exclusive'},async()=>{
   assert(token);let active=true;
   const guard=()=>{check(active,'遷移專用工作階段已結束');assert(token);return true};
   const handle=Object.freeze({uid,guard,pendingHash:()=>{guard();return marker(uid)},
    execute:(zone,ops)=>{guard();check(Array.isArray(ops)&&ops.every(o=>['all','count','get','add'].includes(o.type)),'遷移只允許新增，不允許覆寫或刪除');if(ops.some(o=>o.type==='add'))check(marker(uid)!==null,'尚未記錄遷移開始');return executeUnlocked(token,zone,ops)},
    begin:hash=>{guard();check(/^[a-f0-9]{64}$/.test(hash)&&(marker(uid)===null||marker(uid)===hash),'已有其他未完成遷移');localStorage.setItem(markerKey(uid),hash);check(marker(uid)===hash,'無法保存遷移狀態')},
    finish:hash=>{guard();check(marker(uid)===hash,'遷移狀態已改變');localStorage.removeItem(markerKey(uid));check(marker(uid)===null,'無法解除遷移鎖定')}
   });
   try{return await work(handle)}finally{active=false}
  })
 }
 // Rendering must also check the original token after asynchronous work.
 // callback is synchronous; do not pass an async callback.
 function render(token,callback){normalGuard(token);check(typeof callback==='function','缺少畫面更新函式');return callback()}
 function dispose(){if(!disposed){disposed=true;globalThis.removeEventListener?.('storage',migrationStorageEvent);revoke()}}
 return Object.freeze({select,execute,atomicUpdate,withBackup,withCloudRow,withLiveProjection,withLiveIntake,withMigration,render,assertActive:token=>{normalGuard(token);return true},dispose});
}

 // The auth observer calls observe only after its initial identity result.
 // An operation captures a fixed lease before awaiting file reads, dialogs or cloud calls.
 function createLifecycle({idb,currentUid,onClear,onReady,onError}){
  check([currentUid,onClear,onReady,onError].every(x=>typeof x==='function'),'登入生命週期介面不完整');
  let active=null,disposed=false,revision=0;
  const storage=create({idb,currentUid,onClear:reason=>{active=null;revision++;onClear(reason)}});
  // Hide any pre-existing content even before the first auth notification.
  onClear();
  function lease(token,uid){
   const guard=()=>storage.assertActive(token);
   return Object.freeze({uid,guard,
    execute:(zone,ops)=>storage.execute(token,zone,ops),
    atomicUpdate:(zone,reads,planner)=>storage.atomicUpdate(token,zone,reads,planner),
    withBackup:work=>storage.withBackup(token,work),
    withCloudRow:work=>storage.withCloudRow(token,work),
    withLiveProjection:work=>storage.withLiveProjection(token,work),
    withLiveIntake:work=>storage.withLiveIntake(token,work),
    render:callback=>storage.render(token,callback)});
  }
  function capture(){check(!disposed&&active?.ready,'帳號尚未完成載入');active.handle.guard();return active.handle}
  async function observe(uid){
   check(!disposed,'登入生命週期已關閉');
   if(active?.handle.uid===uid&&currentUid()===uid){active.handle.guard();return active.pending}
   let token;try{token=storage.select(uid)}catch(e){onError(e);throw e}
   if(!token)return null;
   const handle=lease(token,uid),entry={handle,ready:false,pending:null},stamp=revision;active=entry;
   entry.pending=(async()=>{
    try{
     const [cycles,worlds]=await handle.execute('cycles',[{store:'cycles',type:'all'},{store:'worlds',type:'all'}]);
     handle.guard();check(active===entry&&revision===stamp,'登入生命週期已更新');
     entry.ready=true;handle.render(()=>onReady(handle,{cycles,worlds}));handle.guard();return handle;
    }catch(e){
     if(active===entry&&revision===stamp){storage.select(null);onError(e)}
     throw e;
    }
   })();
   return entry.pending;
  }
  function lock(){if(!disposed)storage.select(null)}
  function dispose(){if(!disposed){disposed=true;storage.dispose()}}
  return Object.freeze({observe,capture,lock,dispose});
 }
 // Compatibility adapter for the canonical archive. All entry points are bound to
 // an immutable lease, not to whatever user happens to be logged in after await.
 function canonical(lease,{mergeCycle}){
  check(lease&&typeof lease.guard==='function'&&typeof mergeCycle==='function','缺少主館工作階段或合併規則');
  const guard=()=>lease.guard(),zone='cycles';
  const storeOk=store=>check(['cycles','worlds'].includes(store),'主館資料表不符');
  const get=(store,key)=>({store,type:'get',key});
  const put=(store,value)=>({store,type:'put',value});
  const copy=v=>structuredClone(v);
  function merged(value,prior){
   const next=copy(value);const result=mergeCycle(next,prior);
   check(!(result&&typeof result.then==='function')&&next.id===value.id,'主館合併規則不符');return next;
  }
  async function snapshot(){guard();const [cycles,worlds]=await lease.execute(zone,[{store:'cycles',type:'all'},{store:'worlds',type:'all'}]);guard();return {cycles,worlds}}
  async function operation(mode,payload,store='cycles'){
   guard();storeOk(store);
   if(mode==='readonly'){check(payload==null,'唯讀規格不符');const [rows]=await lease.execute(zone,[{store,type:'all'}]);guard();return rows}
   check(mode==='readwrite'&&payload&&['put','delete'].includes(payload.type),'主館操作不符');
   if(payload.type==='delete'){await lease.execute(zone,[{store,type:'delete',key:payload.id}]);guard();return payload.id}
   const value=copy(payload.item);
   if(store==='cycles'){const out=await lease.atomicUpdate(zone,[get(store,value.id)],([prior])=>({writes:[put(store,merged(value,prior))],result:value.id}));guard();return out.result}
   await lease.execute(zone,[put(store,value)]);guard();return value.id;
  }
  async function comparePut(store,value,expected){
   guard();storeOk(store);const item=copy(value),before=JSON.stringify(expected);
   const out=await lease.atomicUpdate(zone,[get(store,item.id)],([latest])=>{
    if(JSON.stringify(latest)!==before)throw Object.assign(Error('資料庫版本已變更，未覆蓋'),{code:'ARCHIVE_SYNC_SNAPSHOT_CONFLICT'});
    return {writes:[put(store,item)],result:item.id}
   });guard();return out.result;
  }
  async function updateCycle(id,planner){
   guard();check(typeof planner==='function','缺少主館更新規則');
   const out=await lease.atomicUpdate(zone,[get('cycles',id)],([latest])=>{
    check(latest&&latest.id===id,'輪迴已不存在');
    const decision=planner(latest);check(decision&&typeof decision.then!=='function'&&Object.hasOwn(decision,'record'),'主館更新計畫不符');
    check(decision.record===null||decision.record.id===id,'輪迴身分不符');
    return {writes:decision.record===null?[]:[put('cycles',decision.record)],result:decision.result}
   });guard();return out;
  }
  async function importBatch(cycles,worlds){
   guard();const c=copy(cycles),w=copy(worlds);
   check(Array.isArray(c)&&Array.isArray(w)&&c.length+w.length>0,'匯入清冊不符');
   for(const rows of [c,w])check(rows.every(v=>v&&typeof v.id==='string'&&v.id.length>0)&&new Set(rows.map(v=>v.id)).size===rows.length,'匯入紀錄重複或缺少身分');
   const writes=w.map(v=>put('worlds',v));
   if(!c.length){await lease.execute(zone,writes);guard();return {cycles:0,worlds:w.length}}
   const out=await lease.atomicUpdate(zone,c.map(v=>get('cycles',v.id)),prior=>({writes:[...writes,...c.map((v,i)=>put('cycles',merged(v,prior[i])))],result:{cycles:c.length,worlds:w.length}}));guard();return out.result;
  }
  // Standard JSON represents values, not object identity. Shared acyclic references
  // serialize normally; only ancestor cycles are invalid. Undefined optional object
  // fields are explicitly counted, never confused with missing message text.
  function jsonExact(value,report){
   const active=new Set();let omitted=0;
   function walk(v,path){
    if(v===null||typeof v==='string'||typeof v==='boolean')return;
    if(typeof v==='number'){check(Number.isFinite(v)&&!Object.is(v,-0),'正史含非無損 JSON 數值：'+path);return}
    check(typeof v==='object'&&v!==null&&(Array.isArray(v)||Object.getPrototypeOf(v)===Object.prototype),'正史含非 JSON 型別（'+(v?.constructor?.name||typeof v)+'）：'+path+'；完整原件請使用 .gab');
    check(!active.has(v),'正史含真正循環參照：'+path+'；完整原件請使用 .gab');
    active.add(v);const array=Array.isArray(v),keys=Object.keys(v);
    if(array)check(keys.length===v.length&&keys.every((k,i)=>k===String(i)),'正史含稀疏陣列或非標準欄位：'+path);
    for(const k of keys){
     if(!array&&v[k]===undefined){omitted++;continue}
     walk(v[k],path+(array?'['+k+']':'['+JSON.stringify(k)+']'))
    }
    active.delete(v)
   }
   walk(value,'$');if(report)report.undefinedObjectFields=omitted;return JSON.stringify(value)
  }
  function inspectJson(text){
   guard();check(typeof text==='string','正史 JSON 文字格式不符');
   const p=JSON.parse(text.replace(/^\uFEFF/,''));check(p&&p.format==='gal-ai-archive'&&Number.isInteger(p.version)&&p.version>=1&&p.version<=8&&Array.isArray(p.cycles)&&(p.worlds===undefined||Array.isArray(p.worlds)),'不支援的正史 JSON 備份版本或格式');
   const cycles=p.cycles,worlds=p.worlds||[],worldId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{2,128}$/.test(id);
   for(const rows of [cycles,worlds])check(rows.every(v=>v&&Object.getPrototypeOf(v)===Object.prototype&&typeof v.id==='string'&&v.id.trim())&&new Set(rows.map(v=>v.id)).size===rows.length,'正史清冊有重複或無效 ID');
   for(const w of worlds)check(worldId(w.id)&&typeof w.text==='string','世界觀 ID 或原文不符');
   for(const c of cycles){
    check(worldId(c.world)&&typeof c.title==='string'&&c.title.trim(),'輪迴世界觀或名稱不符');
    for(const k of ['messages','events','pilotMessages','quizLogs','changeLogs','casinoLogs','realChatLogs','rejectedEvents']){
     if(c[k]===undefined)continue;
     check(Array.isArray(c[k])&&c[k].every(r=>r&&Object.getPrototypeOf(r)===Object.prototype&&typeof r.id==='string'&&r.id.trim()&&typeof r.text==='string')&&new Set(c[k].map(r=>r.id)).size===c[k].length,'正史訊息身分或文字不符：'+k)
    }
   }
   jsonExact({cycles,worlds});return {cycles,worlds}
  }
  async function exportJson(){
   const {cycles,worlds}=await snapshot();guard();
   const report={},payload={format:'gal-ai-archive',version:8,exportedAt:new Date().toISOString(),worlds,cycles};
   let text=jsonExact(payload,report);if(report.undefinedObjectFields)text=text.slice(0,-1)+',"jsonExportNotes":'+JSON.stringify({undefinedObjectFields:report.undefinedObjectFields,meaning:'Optional undefined object fields omitted under standard JSON semantics; original values and reference identity are retained in full .gab backup.'})+'}';
   inspectJson(text);guard();return {text,cycles:cycles.length,worlds:worlds.length,...report}
  }
  async function importJson(text,{dryRun=false}={}){
   const {cycles,worlds}=inspectJson(text),rows=[...worlds.map(value=>({store:'worlds',value})),...cycles.map(value=>({store:'cycles',value}))];
   if(!rows.length)return {cycles:0,worlds:0,added:0,unchanged:0,dryRun};
   const reads=rows.map(({store,value})=>get(store,value.id));
   const out=await lease.atomicUpdate(zone,reads,prior=>{
    const writes=[];
    rows.forEach(({store,value},i)=>{
     const old=prior[i];
     if(old!==undefined){check(jsonExact(old)===jsonExact(value),'相同 ID 的內容不同，整批停止，未覆寫');return}
     writes.push({store,type:'add',value})
    });
    return {writes:dryRun?[]:writes,result:{cycles:cycles.length,worlds:worlds.length,added:dryRun?0:writes.length,plannedAdds:writes.length,unchanged:rows.length-writes.length,dryRun}}
   });guard();
   if(!dryRun){const saved=await lease.execute(zone,reads);guard();check(saved.every((v,i)=>v!==undefined&&jsonExact(v)===jsonExact(rows[i].value)),'正史匯入後回讀不符，請保留原件')}
   return out.result
  }
  return Object.freeze({uid:lease.uid,guard,snapshot,operation,comparePut,updateCycle,importBatch,exportJson,importJson});
 }

 // Handover adapter: all changes derive counts from the current transaction, not a stale UI thread.
 function handovers(lease){
  const zone='handovers',guard=()=>lease.guard(),all=store=>({store,type:'all'}),get=(store,key)=>({store,type:'get',key}),put=(store,value)=>({store,type:'put',value}),add=(store,value)=>({store,type:'add',value});
  const kinds=Object.freeze({file:'fileCount',note:'noteCount',review:'reviewCount','self-review':'selfReviewCount'});
  function validId(id){check(typeof id==='string'&&id.length>0&&id.length<=512,'交接稿身分不符')}
  function worldId(w){validId(w);return w}
  function shared(w){return '__gal-handover-shared-reviews__:'+encodeURIComponent(worldId(w))}
  function counts(t,rows){const next={...t};for(const [kind,key] of Object.entries(kinds))next[key]=rows.filter(x=>x.threadId===t.id&&x.kind===kind).length;check(next.selfReviewCount<=1,'交接對話自評重複');return next}
  function validEntry(e,threadId){
   check(e&&e.threadId===threadId&&Object.hasOwn(kinds,e.kind),'交接附件歸屬或類型不符');validId(e.id);
   if(e.kind==='file')check(e.blob instanceof Blob&&e.blob.size===e.size&&typeof e.name==='string'&&e.name.length>0,'交接附件大小或內容不符');
   else check(typeof e.text==='string'&&e.text.trim(),'交接文字不符');
  }
  function stamp(t){return new Date(Math.max(Date.now(),(Date.parse(t.updatedAt)||0)+1)).toISOString()}
  async function snapshot(w){guard();worldId(w);const [threads,entries,deletes]=await lease.execute(zone,[all('threads'),all('entries'),all('deletes')]);guard();const scoped=threads.filter(t=>t.worldId===w),ids=new Set(scoped.map(t=>t.id));ids.add(shared(w));return {threads:scoped,entries:entries.filter(e=>ids.has(e.threadId)),deletes:deletes.filter(e=>e.worldId===w)}}
  async function createThread(thread){
   guard();const t=structuredClone(thread);validId(t.id);worldId(t.worldId);check(!t.id.startsWith('__gal-handover-shared-reviews__:')&&typeof t.title==='string'&&t.title.trim()&&t.title.length<=180,'交接對話名稱不符');
   const out=await lease.atomicUpdate(zone,[get('threads',t.id),get('deletes','thread:'+t.id)],([old,deleted])=>{check(!old&&!deleted,'交接對話身分已使用');return {writes:[add('threads',counts(t,[]))],result:t.id}});guard();return out.result
  }
  async function append(w,threadId,entries){
   guard();worldId(w);validId(threadId);const incoming=structuredClone(entries);
   check(Array.isArray(incoming)&&incoming.length>0&&new Set(incoming.map(e=>e.id)).size===incoming.length,'附件清冊空白或重複');
   for(const e of incoming)validEntry(e,threadId);
   const out=await lease.atomicUpdate(zone,[get('threads',threadId),all('entries'),all('deletes')],([t,existing,deletes])=>{
    check(t&&t.worldId===w,'交接對話不存在或世界觀不符');check(!deletes.some(x=>x.id==='thread:'+threadId),'交接對話已刪除');
    const ids=new Set(existing.map(e=>e.id)),dead=new Set(deletes.map(e=>e.id));
    check(incoming.every(e=>!ids.has(e.id)&&!dead.has('entry:'+e.id)),'交接附件身分已使用');
    const next=counts({...t,updatedAt:stamp(t)},[...existing,...incoming]);return {writes:[...incoming.map(e=>add('entries',e)),put('threads',next)],result:next}
   });guard();return out.result
  }
  async function addSharedReview(w,entry){
   guard();const id=shared(w),e=structuredClone(entry);validEntry(e,id);check(e.kind==='review','共同評語僅允許評語');
   const out=await lease.atomicUpdate(zone,[get('entries',e.id),get('deletes','entry:'+e.id)],([old,deleted])=>{check(!old&&!deleted,'共同評語身分已使用');return {writes:[add('entries',e)],result:e.id}});guard();return out.result
  }

  const fieldsEqual=(a,b,fields)=>!!a&&!!b&&fields.every(k=>Object.hasOwn(a,k)===Object.hasOwn(b,k)&&a[k]===b[k]);
  async function editThread(w,expected,changes){
   guard();worldId(w);const old=structuredClone(expected),delta=structuredClone(changes);validId(old.id);
   check(old.worldId===w&&Object.keys(delta).length>0&&Object.keys(delta).every(k=>['title','author'].includes(k)),'交接修改欄位不符');
   if(Object.hasOwn(delta,'title'))check(typeof delta.title==='string'&&delta.title.trim()&&delta.title.length<=180,'名稱不符');
   if(Object.hasOwn(delta,'author'))check(typeof delta.author==='string'&&delta.author.length<=180,'作者不符');
   const out=await lease.atomicUpdate(zone,[get('threads',old.id),get('deletes','thread:'+old.id)],([latest,deleted])=>{
    check(!deleted&&fieldsEqual(latest,old,['id','worldId','title','author','updatedAt']),'交接對話已變更，請重新載入');
    return {writes:[put('threads',{...latest,...delta,updatedAt:stamp(latest)})]}
   });guard();return out.changed
  }
  async function editReview(w,expected,changes){
   guard();worldId(w);const old=structuredClone(expected),delta=structuredClone(changes);validId(old.id);
   check(['review','self-review'].includes(old.kind)&&Object.keys(delta).every(k=>['reviewer','subject','title','text'].includes(k)),'評語修改欄位不符');
   check(typeof delta.reviewer==='string'&&delta.reviewer.trim()&&delta.reviewer.length<=180,'評語者不符');
   const out=await lease.atomicUpdate(zone,[get('entries',old.id),get('threads',old.threadId),get('deletes','entry:'+old.id),get('deletes','thread:'+old.threadId)],([latest,thread,deleted,deadThread])=>{
    check(!deleted&&!deadThread&&fieldsEqual(latest,old,['id','threadId','kind','reviewer','subject','title','text','createdAt','updatedAt']),'原評語已變更，請重新載入');
    check(thread?.worldId===w||(old.kind==='review'&&old.threadId===shared(w)),'評語不屬目前世界觀');
    if(old.kind==='self-review')check(thread&&(!thread.author||thread.author===delta.reviewer),'自評者與作者不符');
    const next={...latest,...delta,updatedAt:stamp(latest)};validEntry(next,old.threadId);
    const writes=[put('entries',next)];if(thread)writes.push(put('threads',{...thread,updatedAt:stamp(thread)}));return {writes,result:next}
   });guard();return out.result
  }

  async function importNew(w,groups,reviews){
   guard();worldId(w);const batch=structuredClone({groups,reviews});check(Array.isArray(batch.groups)&&Array.isArray(batch.reviews),'交接備份清冊不符');
   const threadIds=new Set(),entryIds=new Set();
   const register=e=>{check(!entryIds.has(e.id),'備份附件身分重複');entryIds.add(e.id)};
   for(const {thread:t,entries} of batch.groups){
    validId(t.id);check(t.worldId===w&&!t.id.startsWith('__gal-handover-shared-reviews__:')&&!threadIds.has(t.id)&&typeof t.title==='string'&&t.title.trim()&&t.title.length<=180&&Array.isArray(entries),'備份對話不符');threadIds.add(t.id);
    for(const e of entries){validEntry(e,t.id);check(e.kind!=='review','共用評語須獨立保存');register(e)}counts(t,entries)
   }
   for(const e of batch.reviews){validEntry(e,shared(w));check(e.kind==='review','共用評語類型不符');register(e)}
   const sig=e=>JSON.stringify([e.reviewer||'',e.subject||'',e.title||'',e.text||'']);
   const out=await lease.atomicUpdate(zone,[all('threads'),all('entries'),all('deletes')],([threads,entries,deletes])=>{
    const dead=new Set(deletes.map(e=>e.id)),tids=new Set(threads.map(t=>t.id)),eids=new Set(entries.map(e=>e.id));
    check([...threadIds].every(id=>!tids.has(id)&&!dead.has('thread:'+id))&&[...entryIds].every(id=>!eids.has(id)&&!dead.has('entry:'+id)),'備份身分衝突，整批中止');
    const allowed=new Set(threads.filter(t=>t.worldId===w).map(t=>t.id));allowed.add(shared(w));
    const known=new Set(entries.filter(e=>e.kind==='review'&&allowed.has(e.threadId)).map(sig)),writes=[];
    for(const {thread,entries:items} of batch.groups){writes.push(add('threads',counts(thread,items)),...items.map(e=>add('entries',e)))}
    let addedReviews=0;for(const review of batch.reviews){const key=sig(review);if(known.has(key))continue;known.add(key);writes.push(add('entries',review));addedReviews++}
    return {writes,result:{threads:batch.groups.length,reviews:addedReviews}}
   });guard();return out.result
  }

  const del=(store,key)=>({store,type:'delete',key}),entryFields=['id','threadId','kind','name','mime','size','text','reviewer','subject','title','createdAt','updatedAt','order'];
  function marker(kind,id,w){const now=new Date().toISOString();return {id:kind+':'+id,kind,targetId:id,worldId:w,deletedAt:now,updatedAt:now}}
  // File bytes are immutable in the supported handover operations. Version and
  // visible metadata CAS reject stale deletes; this is not adversarial DB integrity.
  async function removeEntry(w,expected){
   guard();worldId(w);const old=structuredClone(expected);validId(old.id);validId(old.threadId);
   const out=await lease.atomicUpdate(zone,[get('entries',old.id),get('threads',old.threadId),all('entries'),get('deletes','entry:'+old.id),get('deletes','thread:'+old.threadId)],([e,t,rows,dead,deadThread])=>{
    check(!dead&&!deadThread&&fieldsEqual(e,old,entryFields),'交接內容已變更或刪除，請重新載入');
    check(t?.worldId===w||(old.kind==='review'&&old.threadId===shared(w)),'交接內容不屬目前世界觀');
    const writes=[del('entries',e.id),add('deletes',marker('entry',e.id,w))];
    if(t)writes.push(put('threads',counts({...t,updatedAt:stamp(t)},rows.filter(x=>x.id!==e.id))));
    return {writes,result:e.id}
   });guard();return out.result
  }
  async function removeThread(w,expected,expectedEntries){
   guard();worldId(w);const old=structuredClone(expected),before=structuredClone(expectedEntries);validId(old.id);
   check(old.worldId===w&&Array.isArray(before)&&before.every(e=>e.threadId===old.id)&&new Set(before.map(e=>e.id)).size===before.length,'交接刪除範圍不符');
   const out=await lease.atomicUpdate(zone,[get('threads',old.id),all('entries'),all('deletes')],([t,allRows,deletes])=>{
    const dead=new Set(deletes.map(e=>e.id));check(!dead.has('thread:'+old.id)&&fieldsEqual(t,old,['id','worldId','title','author','description','updatedAt']),'交接對話已變更，請重新載入');
    const rows=allRows.filter(e=>e.threadId===t.id),byId=new Map(before.map(e=>[e.id,e]));
    check(rows.length===before.length&&rows.every(e=>fieldsEqual(e,byId.get(e.id),entryFields)&&!dead.has('entry:'+e.id)),'交接附件已變更，拒絕刪除');
    const writes=[del('threads',t.id),add('deletes',marker('thread',t.id,w))];let preserved=0,removed=0;
    for(const e of rows){if(e.kind==='review'){writes.push(put('entries',{...e,threadId:shared(w),updatedAt:stamp(e)}));preserved++}else{writes.push(del('entries',e.id),add('deletes',marker('entry',e.id,w)));removed++}}
    return {writes,result:{preserved,removed}}
   });guard();return out.result
  }
  return Object.freeze({uid:lease.uid,guard,snapshot,createThread,append,addSharedReview,editThread,editReview,importNew,removeEntry,removeThread,sharedReviewId:shared});
 }

 // Read-only legacy inventory. Never called from login or the normal account UI.
 // expectedOwnerUid is an externally verified migration authorization, NOT inferred ownership.
 const legacySchemas=Object.freeze({
  'gal-reincarnation-archive':Object.freeze({zone:'cycles',versions:[1,2]}),
  'gal-archive-handovers-v1':Object.freeze({zone:'handovers',versions:[1,2,3]}),
  'gal-archive-time-machine':Object.freeze({zone:'snapshots',versions:[1]}),
  'gal-predecessor-chat-library-v1':Object.freeze({zone:'predecessor-raw',versions:[1]}),
  'gal-archive-v6-heart-preview':Object.freeze({zone:'heart',versions:[1]}),
  'gal-archive-v6-cycles-candidates':Object.freeze({zone:'cycle-candidates',versions:[1,2]}),
  'gal-archive-v6-predecessor-candidates':Object.freeze({zone:'predecessor-candidates',versions:[1,2]}),
  'gal-archive-v6-tributes':Object.freeze({zone:'tributes',versions:[1]}),
  'gal-archive-v6-heart-tributes':Object.freeze({zone:'heart-tributes',versions:[1]})
 });
 async function inventoryLegacy({idb,lease,expectedOwnerUid,confirm}){
  check(lease&&typeof lease.guard==='function'&&uidOk(expectedOwnerUid)&&lease.uid===expectedOwnerUid&&confirm==='READ-ONLY-LEGACY-INVENTORY','缺少外部核定的舊庫唯讀清冊授權');
  const guard=()=>lease.guard();guard();check(idb&&typeof idb.databases==='function','此瀏覽器無法安全列舉舊庫；停止，不試開未知庫');
  const known=await idb.databases();guard();const byName=new Map(known.map(x=>[x.name,x.version])),result=[];
  for(const [dbName,rule] of Object.entries(legacySchemas)){
   guard();if(!byName.has(dbName)){result.push({name:dbName,zone:rule.zone,state:'absent',stores:[]});continue}
   const version=byName.get(dbName);
   if(!rule.versions.includes(version)){result.push({name:dbName,zone:rule.zone,state:'unsupported-version',version,stores:[]});continue}
   const item=await new Promise((resolve,reject)=>{
    let stopped=false,reason;const q=idb.open(dbName);
    q.onupgradeneeded=()=>{reason=Error('舊資料庫於列舉後消失或改變，拒絕建立');q.transaction.abort()};
    q.onblocked=()=>{stopped=true;reject(Error('舊庫讀取受阻'))};
    q.onerror=()=>reject(reason||q.error||Error('舊庫讀取失敗'));
    q.onsuccess=()=>{const db=q.result;let tx;try{
     guard();check(!stopped&&db.name===dbName&&db.version===version,'舊庫版本改變，停止');
     const names=Array.from(db.objectStoreNames),expected=schemas[rule.zone];check(names.length&&names.every(n=>Object.hasOwn(expected,n)),'舊庫含未知資料表，停止');
     tx=db.transaction(names,'readonly');const stores=[];
     for(const n of names){const store=tx.objectStore(n);check(store.keyPath===expected[n]&&!store.autoIncrement,'舊庫索引結構不符');const row={name:n,keyPath:store.keyPath,count:null};stores.push(row);const req=store.count();req.onsuccess=()=>{try{guard();row.count=req.result}catch(e){reason=e;try{tx.abort()}catch(_){}}}}
     tx.oncomplete=()=>{db.close();try{guard();resolve({name:dbName,zone:rule.zone,state:'inventoried',version,stores,missingStores:Object.keys(expected).filter(n=>!names.includes(n))})}catch(e){reject(e)}};
     tx.onabort=()=>{db.close();reject(reason||tx.error||Error('舊庫唯讀交易中止'))};tx.onerror=()=>{};
    }catch(e){try{tx?.abort()}catch(_){}db.close();reject(e)}}
   });guard();result.push(item)
  }
  return {format:'gal-archive-v6-legacy-inventory',version:1,readOnly:true,ownershipProven:false,backupCreated:false,migrationAllowed:false,databases:result}
 }

 // A preservation pack is deliberately not an import grant. One old DB per pack.
 const PRESERVE_MAGIC='GAL-ARCHIVE-LEGACY-PRESERVE-V1\n',PRESERVE_LIMIT=256*1024*1024,PART_LIMIT=16*1024*1024,MANIFEST_LIMIT=32*1024*1024;
 const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 async function digestBytes(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')}
 async function preserveLegacy(args){return preserveLegacyInternal(args,null)}
 async function preserveLegacyPage(args){
  const {store,after=null,limit=32}=args;
  check(typeof store==='string'&&(after===null||typeof after==='string')&&Number.isInteger(limit)&&limit>=1&&limit<=128,'分批保全範圍不符');
  return preserveLegacyInternal(args,{store,after,limit})
 }
 const PAGE_ESTIMATE_LIMIT=96*1024*1024;
 function estimateLegacyRow(root,estimateLimit=PAGE_ESTIMATE_LIMIT){
  const seen=new Set(),stack=[root];let bytes=0,nodes=0;
  while(stack.length){
   const v=stack.pop();bytes+=64;check(++nodes<=2000000||estimateLimit!==PAGE_ESTIMATE_LIMIT,'單筆資料結構超限');
   if(typeof v==='string')bytes+=v.length*6;
   else if(typeof v==='bigint')bytes+=String(v).length*2;
   else if(v&&typeof v==='object'&&!seen.has(v)){
    seen.add(v);
    if(v instanceof Blob)bytes+=v.size;
    else if(v instanceof ArrayBuffer)bytes+=v.byteLength;
    else if(ArrayBuffer.isView(v))stack.push(v.buffer);
    else if(v instanceof Map){for(const [k,x] of v)stack.push(k,x)}
    else if(v instanceof Set){for(const x of v)stack.push(x)}
    else if(v instanceof Date||v instanceof RegExp){bytes+=String(v).length*6}
    else for(const k of Object.keys(v)){bytes+=k.length*6;stack.push(v[k])}
   }
   if(bytes>estimateLimit)return bytes;
  }return bytes
 }
 // Read-only capacity check: walk one cursor value at a time, never create
 // a DB, page pack or destination. Estimates are conservative heuristics;
 // oversize values are bounded and flagged, not silently omitted.
 async function probeLegacyCapacity(args){
  const {idb,lease,expectedOwnerUid,confirm}=args;
  check(confirm==='READ-ONLY-LEGACY-CAPACITY'&&lease?.uid===expectedOwnerUid&&uidOk(expectedOwnerUid),'缺少舊庫容量清查授權');
  const guard=()=>lease.guard();guard();
  const invArgs={idb,lease,expectedOwnerUid,confirm:'READ-ONLY-LEGACY-INVENTORY'},inventory=await inventoryLegacy(invArgs);guard();
  const tables=[];let totalRows=0,estimatedBytes=0,blockedRows=0;
  for(const dbInfo of inventory.databases.filter(d=>d.state==='inventoried')){
   guard();
   const result=await new Promise((resolve,reject)=>{
    let reason,stopped=false;const q=idb.open(dbInfo.name);
    q.onupgradeneeded=()=>{reason=Error('舊庫於容量清查時消失，拒絕建立');q.transaction.abort()};
    q.onblocked=()=>{stopped=true;reject(Error('舊庫容量清查受阻'))};
    q.onerror=()=>reject(reason||q.error||Error('舊庫容量清查失敗'));
    q.onsuccess=()=>{
     const db=q.result;let tx;try{
      guard();check(!stopped&&db.version===dbInfo.version&&db.name===dbInfo.name,'舊庫版本已改變');
      const names=dbInfo.stores.map(s=>s.name);
      check(JSON.stringify(Array.from(db.objectStoreNames))===JSON.stringify(names),'舊庫資料表已改變');
      tx=db.transaction(names,'readonly');const out=[];
      for(const desc of dbInfo.stores){
       const st=tx.objectStore(desc.name);check(st.keyPath===desc.keyPath&&!st.autoIncrement,'舊庫索引已變更');
       const row={dbName:dbInfo.name,zone:dbInfo.zone,store:desc.name,rows:0,estimatedBytes:0,largestObservedEstimate:0,oversizeRows:0,complexRows:0,firstBlockedOrdinal:null,estimateComplete:true};out.push(row);
       const cursor=st.openCursor();
       cursor.onsuccess=()=>{try{
        guard();const c=cursor.result;if(!c)return;
        check(typeof c.primaryKey==='string'&&c.value?.[st.keyPath]===c.primaryKey,'舊庫資料鍵不符');
        row.rows++;check(row.rows<=desc.count,'舊庫清查期間筆數增加');
        let estimate;try{estimate=estimateLegacyRow(c.value)}catch(e){if(!String(e.message).includes('單筆資料結構超限'))throw e;row.complexRows++;row.estimateComplete=false;row.firstBlockedOrdinal??=row.rows}
        if(estimate!==undefined){
         row.estimatedBytes+=estimate;check(Number.isSafeInteger(row.estimatedBytes),'容量估算超限');
         row.largestObservedEstimate=Math.max(row.largestObservedEstimate,estimate);
         if(estimate>PAGE_ESTIMATE_LIMIT){row.oversizeRows++;row.estimateComplete=false;row.firstBlockedOrdinal??=row.rows}
        }
        c.continue()
       }catch(e){reason=e;try{tx.abort()}catch(_){}}}
      }
      tx.oncomplete=()=>{db.close();try{guard();check(out.every((v,i)=>v.rows===dbInfo.stores[i].count),'舊庫容量清查筆數不符');resolve(out)}catch(e){reject(e)}};
      tx.onabort=()=>{db.close();reject(reason||tx.error||Error('舊庫容量清查交易中止'))};tx.onerror=()=>{};
     }catch(e){try{tx?.abort()}catch(_){}db.close();reject(e)}
    }
   });guard();
   for(const table of result){tables.push(table);totalRows+=table.rows;estimatedBytes+=table.estimatedBytes;blockedRows+=table.oversizeRows+table.complexRows}
  }
  check(Number.isSafeInteger(estimatedBytes),'整庫容量估算超限');
  const finalInventory=await inventoryLegacy(invArgs);guard();check(JSON.stringify(finalInventory)===JSON.stringify(inventory),'容量清查期間舊庫清冊改變');
  const unsupported=inventory.databases.filter(d=>d.state==='unsupported-version').length,found=inventory.databases.filter(d=>d.state==='inventoried').length;
  return {format:'gal-archive-v6-legacy-capacity-probe',version:1,readOnly:true,sourceDatabases:found,rows:totalRows,estimatedBytes,estimateComplete:blockedRows===0&&unsupported===0,blockedRows,unsupportedDatabases:unsupported,perRowEstimateLimit:PAGE_ESTIMATE_LIMIT,tables,inventory,readyForPreservation:found>0&&blockedRows===0&&unsupported===0,backupCreated:false,ownershipProven:false,migrationAllowed:false,pointInTimeProven:false}
 }
 async function preserveLegacyInternal({idb,lease,expectedOwnerUid,confirm,dbName},page){
  check(lease&&uidOk(expectedOwnerUid)&&lease.uid===expectedOwnerUid&&confirm==='READ-ONLY-LEGACY-PRESERVE','缺少明示舊庫保全授權');
  const guard=()=>lease.guard();guard();const rule=legacySchemas[dbName];check(rule&&typeof idb.databases==='function','未知舊庫或無法安全列舉');
  const found=(await idb.databases()).find(x=>x.name===dbName);guard();check(found&&rule.versions.includes(found.version),'舊庫不存在或版本不支援');
  const partition=page?{...page,hasMore:false,nextAfter:null,totalRows:null}:null;
  const source=await new Promise((resolve,reject)=>{
   let stopped=false,reason;const q=idb.open(dbName);
   q.onupgradeneeded=()=>{reason=Error('舊庫消失或版本變動，拒絕建立');q.transaction.abort()};
   q.onblocked=()=>{stopped=true;reject(Error('舊庫讀取受阻'))};q.onerror=()=>reject(reason||q.error||Error('舊庫讀取失敗'));
   q.onsuccess=()=>{const db=q.result;let tx;try{
    guard();check(!stopped&&db.version===found.version&&db.name===dbName,'舊庫版本不符');
    const names=Array.from(db.objectStoreNames),schema=schemas[rule.zone];check(names.length&&names.every(n=>Object.hasOwn(schema,n)),'舊庫資料表不符');
    if(page)check(names.includes(page.store),'分批資料表不存在');const selected=page?[page.store]:names;
    tx=db.transaction(selected,'readonly');const stores=[];let total=0,estimated=0;
    for(const n of selected){
     const st=tx.objectStore(n);check(st.keyPath===schema[n]&&!st.autoIncrement,'舊庫鍵不符');
     const info={name:n,keyPath:st.keyPath,indexes:Array.from(st.indexNames).map(k=>{const i=st.index(k);return {name:k,keyPath:i.keyPath,unique:i.unique,multiEntry:i.multiEntry}}),rows:[]};stores.push(info);
     if(page){const count=st.count();count.onsuccess=()=>{try{guard();partition.totalRows=count.result}catch(e){reason=e;try{tx.abort()}catch(_){}}}}
     const request=page&&page.after!==null?st.openCursor(IDBKeyRange.lowerBound(page.after,true)):st.openCursor();
     request.onsuccess=()=>{try{
      guard();const cursor=request.result;if(!cursor)return;
      if(page&&info.rows.length>=page.limit){partition.hasMore=true;return}
      const value=cursor.value;check(typeof cursor.primaryKey==='string'&&value?.[st.keyPath]===cursor.primaryKey,'舊庫紀錄鍵不符');
      if(page){const size=estimateLegacyRow(value);check(size<=PAGE_ESTIMATE_LIMIT,'單筆資料超過分批記憶體估算上限，需專用保全；未跳過');
       if(info.rows.length&&estimated+size>PAGE_ESTIMATE_LIMIT){partition.hasMore=true;return}estimated+=size}
      check(++total<=100000,'舊庫筆數超過單包限制，必須另行分批保全');
      info.rows.push({key:cursor.primaryKey,value});if(page)partition.nextAfter=cursor.primaryKey;cursor.continue()
     }catch(e){reason=e;try{tx.abort()}catch(_){}}}
    }
    tx.oncomplete=()=>{db.close();try{guard();resolve(stores)}catch(e){reject(e)}};tx.onabort=()=>{db.close();reject(reason||tx.error||Error('舊庫讀取交易中止'))};tx.onerror=()=>{};
   }catch(e){try{tx?.abort()}catch(_){}db.close();reject(e)}}
  });guard();
  const {stores,parts,partMeta,binaryBytes}=await encodeLegacyRows(source,guard);guard();
  const manifest={format:'gal-archive-legacy-preservation',version:1,dbName,dbVersion:found.version,zone:rule.zone,createdAt:new Date().toISOString(),readOnly:true,ownershipProven:false,migrationAllowed:false,...(partition?{partition}:{}),stores,parts:partMeta};
  const metadata=enc.encode(JSON.stringify(manifest));check(metadata.length<=MANIFEST_LIMIT&&metadata.length+binaryBytes<=PRESERVE_LIMIT,'單包容量超限，必須另行分批');
  const manifestSha256=await digestBytes(metadata);guard();const header=enc.encode(PRESERVE_MAGIC+String(metadata.length).padStart(12,'0')+'\n'),blob=new Blob([header,metadata,...parts],{type:'application/octet-stream'});
  const receipt={format:'gal-archive-legacy-preservation-receipt',version:1,dbName,dbVersion:found.version,bytes:blob.size,manifestSha256,counts:stores.map(s=>({name:s.name,count:s.rows.length})),...(partition?{partition,completeDatabase:false}:{}),ownershipProven:false,migrationAllowed:false};
  await verifyLegacyPack({blob,receipt,lease});guard();return {blob,receipt}
 }
 async function encodeLegacyRows(source,guard,{scoped=false}={}){
  const parts=[],partMeta=[];let binaryBytes=0,nodeCount=0;
  async function binary(blob){
   guard();check(scoped||binaryBytes+blob.size<=PRESERVE_LIMIT,'單包二進位內容超限，必須分批，未產生截斷備份');
   const indexes=[];for(let offset=0;offset<blob.size;offset+=PART_LIMIT){guard();const slice=blob.slice(offset,offset+PART_LIMIT),bytes=await slice.arrayBuffer();guard();const sha256=await digestBytes(bytes);guard();indexes.push(parts.length);parts.push(slice);partMeta.push({bytes:slice.size,sha256})}
   binaryBytes+=blob.size;return indexes
  }
  async function graph(value){
   const nodes=[],seen=new Map();
   async function visit(v,depth=0){
    guard();check(depth<=256&&(++nodeCount<=2000000||scoped),'資料結構超限，拒絕截斷');
    if(v===null)return ['null'];if(v===undefined)return ['undefined'];const type=typeof v;
    if(type==='string'||type==='boolean')return [type,v];
    if(type==='number')return ['number',Object.is(v,-0)?'-0':Number.isNaN(v)?'NaN':String(v)];
    if(type==='bigint')return ['bigint',String(v)];check(type==='object','舊庫含不支援型別');
    if(seen.has(v))return ['ref',seen.get(v)];const id=nodes.length;seen.set(v,id);nodes.push(null);let node;
    if(v instanceof Blob){node=['blob',v.type,v.size,typeof File!=='undefined'&&v instanceof File?{name:v.name,lastModified:v.lastModified}:null,await binary(v)]}
    else if(v instanceof ArrayBuffer){node=['buffer',v.byteLength,await binary(new Blob([v]))]}
    else if(ArrayBuffer.isView(v)){node=['view',v.constructor.name,v.byteOffset,v.byteLength,await visit(v.buffer,depth+1)]}
    else if(v instanceof Date)node=['date',String(v.getTime())];
    else if(v instanceof RegExp)node=['regexp',v.source,v.flags,v.lastIndex];
    else if(v instanceof Map){const entries=[];for(const [k,val] of v)entries.push([await visit(k,depth+1),await visit(val,depth+1)]);node=['map',entries]}
    else if(v instanceof Set){const items=[];for(const val of v)items.push(await visit(val,depth+1));node=['set',items]}
    else{const array=Array.isArray(v);check(array||Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null,'舊庫含未支援物件型別，拒絕遺漏');const fields=[];for(const key of Object.keys(v))fields.push([key,await visit(v[key],depth+1)]);node=[array?'array':'object',array?v.length:null,fields]}
    nodes[id]=node;return ['ref',id]
   }
   const root=await visit(value);return {root,nodes}
  }
  const stores=[];for(const st of source){const rows=[];for(const row of st.rows){guard();rows.push({key:row.key,graph:await graph(row.value)})}stores.push({...st,rows})}
  return {stores,parts,partMeta,binaryBytes};
 }
 async function verifyLegacyPack({blob,receipt,lease}){
  const guard=()=>lease.guard();guard();check(blob instanceof Blob&&receipt?.format==='gal-archive-legacy-preservation-receipt'&&receipt.version===1&&blob.size===receipt.bytes&&blob.size<=PRESERVE_LIMIT+PRESERVE_MAGIC.length+13,'備份收據或大小不符');
  const headLen=enc.encode(PRESERVE_MAGIC).length+13,head=dec.decode(await blob.slice(0,headLen).arrayBuffer());guard();check(head.startsWith(PRESERVE_MAGIC)&&/^\d{12}\n$/.test(head.slice(PRESERVE_MAGIC.length)),'備份檔頭不符');
  const len=Number(head.slice(PRESERVE_MAGIC.length));check(len>0&&len<=MANIFEST_LIMIT&&headLen+len<=blob.size,'備份清冊長度不符');
  const bytes=await blob.slice(headLen,headLen+len).arrayBuffer();guard();check(await digestBytes(bytes)===receipt.manifestSha256,'備份清冊雜湊不符');guard();
  const m=JSON.parse(dec.decode(bytes)),rule=legacySchemas[m.dbName];check(m.format==='gal-archive-legacy-preservation'&&m.version===1&&m.dbName===receipt.dbName&&m.dbVersion===receipt.dbVersion&&rule?.zone===m.zone&&rule.versions.includes(m.dbVersion)&&m.readOnly===true&&m.ownershipProven===false&&m.migrationAllowed===false&&Array.isArray(m.stores)&&Array.isArray(m.parts),'備份清冊規格不符');
  check(JSON.stringify(m.stores.map(s=>({name:s.name,count:s.rows.length})))===JSON.stringify(receipt.counts),'備份筆數不符');
  validatePartition(m,receipt);
  let offset=headLen+len;for(const p of m.parts){guard();check(Number.isInteger(p.bytes)&&p.bytes>0&&p.bytes<=PART_LIMIT&&/^[a-f0-9]{64}$/.test(p.sha256)&&offset+p.bytes<=blob.size,'備份二進位索引不符');const b=await blob.slice(offset,offset+p.bytes).arrayBuffer();guard();check(await digestBytes(b)===p.sha256,'備份二進位雜湊不符');offset+=p.bytes}
  guard();check(offset===blob.size,'備份有未核對尾端');return {manifest:m,verified:true,ownershipProven:false,migrationAllowed:false}
 }


 function validatePartition(m,receipt){
  if(!Object.hasOwn(m,'partition')){check(!Object.hasOwn(receipt,'partition')&&!Object.hasOwn(receipt,'completeDatabase'),'完整封包不得偽裝分批');return}
  const p=m.partition;check(p&&receipt.completeDatabase===false&&JSON.stringify(p)===JSON.stringify(receipt.partition),'分批收據不符');
  check(typeof p.store==='string'&&(p.after===null||typeof p.after==='string')&&Number.isInteger(p.limit)&&p.limit>=1&&p.limit<=128&&typeof p.hasMore==='boolean'&&Number.isSafeInteger(p.totalRows)&&p.totalRows>=0,'分批清冊不符');
  check(m.stores.length===1&&m.stores[0].name===p.store&&Object.hasOwn(schemas[m.zone],p.store),'分批資料表不符');
  const rows=m.stores[0].rows;check(Array.isArray(rows)&&rows.length<=p.limit&&rows.length<=p.totalRows,'分批筆數不符');
  let previous=p.after;for(const r of rows){check(typeof r.key==='string'&&(previous===null||r.key>previous),'分批鍵重疊或順序錯誤');previous=r.key}
  check(p.nextAfter===(rows.length?rows.at(-1).key:null)&&(!p.hasMore||rows.length>0),'分批續讀鍵不符')
 }
 async function auditLegacyPages(args){
  const {lease,dbName,store,pageCount,readPage}=args,guard=()=>lease.guard();
  guard();check(args.confirm==='READ-ONLY-LEGACY-PRESERVE'&&lease.uid===args.expectedOwnerUid&&Number.isInteger(pageCount)&&pageCount>=1&&pageCount<=100000&&typeof readPage==='function','分批核對授權或清冊不符');
  let after=null,total=null,version=null,seen=0,ended=false;const fingerprints=[];
  const fingerprint=async m=>{const {createdAt,...stable}=m;const sha=await digestBytes(enc.encode(JSON.stringify(stable)));guard();return sha};
  for(let i=0;i<pageCount;i++){
   guard();check(!ended,'終止頁後仍有額外資料');const pack=await readPage(i);guard();
   const {manifest:m}=await verifyLegacyPack({...pack,lease});guard();const p=m.partition;
   check(m.dbName===dbName&&p?.store===store&&p.after===after,'分批缺頁、重疊或資料庫不符');
   if(i===0){total=p.totalRows;version=m.dbVersion}check(p.totalRows===total&&m.dbVersion===version,'分批期間舊庫筆數或版本改變');
   const hash=await fingerprint(m),fresh=await preserveLegacyPage({...args,after,limit:p.limit}),freshResult=await verifyLegacyPack({...fresh,lease});
   check(await fingerprint(freshResult.manifest)===hash,'分批來源已變更，停止核對，不允許遷移');
   seen+=m.stores[0].rows.length;after=p.nextAfter;ended=!p.hasMore;fingerprints.push(hash)
  }
  guard();check(ended&&seen===total,'分批清冊未覆蓋完整資料表');
  return {format:'gal-archive-legacy-page-audit',version:1,dbName,dbVersion:version,store,pages:pageCount,rows:seen,fingerprints,coverageVerified:true,reReadMatched:true,pointInTimeProven:false,ownershipProven:false,migrationAllowed:false}
 }


 // Collection audit is a coverage receipt, not an ownership or migration grant.
 // The caller supplies saved page packs via a reader, one at a time.
 async function auditLegacyCollection(args){
  const {lease,plan,readPage}=args,guard=()=>lease.guard();guard();
  check(args.confirm==='READ-ONLY-LEGACY-PRESERVE'&&uidOk(args.expectedOwnerUid)&&lease.uid===args.expectedOwnerUid&&Array.isArray(plan)&&typeof readPage==='function','整庫清冊授權不符');
  const inventoryArgs={...args,confirm:'READ-ONLY-LEGACY-INVENTORY'},before=await inventoryLegacy(inventoryArgs);guard();
  check(before.databases.every(db=>db.state==='absent'||db.state==='inventoried'),'含未支援的舊庫版本，禁止判定完整');
  const required=before.databases.filter(db=>db.state==='inventoried').flatMap(db=>db.stores.map(st=>({dbName:db.name,dbVersion:db.version,store:st.name,rows:st.count})));
  const lookup=(dbName,store)=>JSON.stringify([dbName,store]),byKey=new Map();
  for(const p of plan){check(p&&typeof p.dbName==='string'&&typeof p.store==='string'&&Number.isInteger(p.pageCount)&&p.pageCount>=1&&p.pageCount<=100000,'分批清單不符');const k=lookup(p.dbName,p.store);check(!byKey.has(k),'清單含重複資料表');byKey.set(k,p.pageCount)}
  check(required.length===byKey.size&&required.every(r=>byKey.has(lookup(r.dbName,r.store))),'分批清單未精確涵蓋全部現存資料表');
  const receipts=[];
  for(const r of required){
   guard();const pageCount=byKey.get(lookup(r.dbName,r.store));
   const audit=await auditLegacyPages({...args,dbName:r.dbName,store:r.store,pageCount,readPage:i=>readPage(r.dbName,r.store,i)});guard();
   check(audit.dbVersion===r.dbVersion&&audit.rows===r.rows,'分批結果與舊庫清冊不符');receipts.push(audit)
  }
  const after=await inventoryLegacy(inventoryArgs);guard();
  check(JSON.stringify(before)===JSON.stringify(after),'核對期間資料庫清冊發生變動');
  return {format:'gal-archive-legacy-collection-audit',version:1,inventory:before,stores:receipts,rows:receipts.reduce((n,r)=>n+r.rows,0),coverageVerified:true,reReadMatched:true,pointInTimeProven:false,ownershipProven:false,migrationAllowed:false}
 }


 // File System Access adapter. Never called by normal login; the caller must
 // obtain a user-selected private directory and externally confirm ownership.
 const FILE_RECEIPT_LIMIT=1024*1024,COLLECTION_LIMIT=32*1024*1024;
 const finalName='collection.json';
 const fileStem=(table,index)=>'table-'+String(table+1).padStart(3,'0')+'-page-'+String(index+1).padStart(6,'0');
 async function readSavedJson(directory,filename,guard,limit){
  guard();const handle=await directory.getFileHandle(filename);guard();const file=await handle.getFile();guard();check(file.size>0&&file.size<=limit,'保全清冊檔案大小不符');
  const bytes=await file.arrayBuffer();guard();return {data:JSON.parse(dec.decode(bytes)),sha256:await digestBytes(bytes)}
 }
 async function writeFreshFile(directory,filename,blob,guard){
  guard();check(blob instanceof Blob,'保全檔案內容不符');
  // Fresh random collection directory, deterministic names within it.
  // The API has no exclusive-create primitive; external writers must stay out.
  try{await directory.getFileHandle(filename);throw Error('保全檔案已存在，禁止覆寫')}catch(e){if(e.name!=='NotFoundError')throw e}
  guard();const handle=await directory.getFileHandle(filename,{create:true});guard();const writable=await handle.createWritable({keepExistingData:false});
  try{guard();await writable.write(blob);guard();await writable.close();guard()}catch(e){try{await writable.abort()}catch(_){}throw e}
  const saved=await handle.getFile();guard();check(saved.size===blob.size,'落地檔案長度不符');return saved
 }
 async function saveLegacyCollection(args){
  const {lease,parentDirectory,limit=32}=args,guard=()=>lease.guard();guard();
  check(args.confirm==='READ-ONLY-LEGACY-PRESERVE'&&uidOk(args.expectedOwnerUid)&&lease.uid===args.expectedOwnerUid&&parentDirectory?.kind==='directory'&&Number.isInteger(limit)&&limit>=1&&limit<=128,'保全交付授權或資料夾不符');
  const inventory=await inventoryLegacy({...args,confirm:'READ-ONLY-LEGACY-INVENTORY'});guard();
  check(inventory.databases.every(db=>db.state==='absent'||db.state==='inventoried'),'含未支援舊庫版本');
  const name='gal-archive-preservation-'+crypto.randomUUID();try{await parentDirectory.getDirectoryHandle(name);throw Error('保全資料夾已存在')}catch(e){if(e.name!=='NotFoundError')throw e}
  guard();const directory=await parentDirectory.getDirectoryHandle(name,{create:true});guard();
  const plan=[];let table=0;
  for(const db of inventory.databases.filter(x=>x.state==='inventoried'))for(const st of db.stores){
   const pages=[];let after=null,hasMore=true,seen=0;
   while(hasMore){
    guard();check(pages.length<100000,'分批保全超過頁數限制');
    const pack=await preserveLegacyPage({...args,dbName:db.name,store:st.name,after,limit});guard();
    const p=pack.receipt.partition;check(pack.receipt.dbVersion===db.version&&p.totalRows===st.count,'原庫筆數或版本變動');
    const stem=fileStem(table,pages.length),dataFile=stem+'.galpreserve',receiptFile=stem+'.json';
    await writeFreshFile(directory,dataFile,pack.blob,guard);
    const receiptBytes=enc.encode(JSON.stringify(pack.receipt));check(receiptBytes.length<=FILE_RECEIPT_LIMIT,'分批收據過大');
    await writeFreshFile(directory,receiptFile,new Blob([receiptBytes]),guard);
    const savedReceipt=await readSavedJson(directory,receiptFile,guard,FILE_RECEIPT_LIMIT);guard();check(JSON.stringify(savedReceipt.data)===JSON.stringify(pack.receipt),'落地收據不符');
    const handle=await directory.getFileHandle(dataFile);guard();const saved=await handle.getFile();guard();
    await verifyLegacyPack({blob:saved,receipt:savedReceipt.data,lease});guard();
    pages.push({dataFile,receiptFile,receiptSha256:savedReceipt.sha256});seen+=pack.receipt.counts[0].count;after=p.nextAfter;hasMore=p.hasMore
   }
   check(seen===st.count,'保全分批未涵蓋資料表');plan.push({dbName:db.name,store:st.name,pageCount:pages.length,pages});table++
  }
  const readPage=(db,store,i)=>readCollectionPage(directory,plan,db,store,i,guard);
  const audit=await auditLegacyCollection({...args,plan,readPage});guard();check(JSON.stringify(audit.inventory)===JSON.stringify(inventory),'保全期間清冊變動');
  const manifest={format:'gal-archive-legacy-file-collection',version:1,name,plan,audit,ownershipProven:false,migrationAllowed:false};
  const bytes=enc.encode(JSON.stringify(manifest));check(bytes.length<=COLLECTION_LIMIT,'總清冊過大');
  const manifestSha256=await digestBytes(bytes);guard();
  await writeFreshFile(directory,finalName,new Blob([bytes]),guard);
  const reread=await readLegacyCollection({...args,directory,manifestSha256});guard();
  return {name,manifestSha256,rows:reread.audit.rows,pages:plan.reduce((n,p)=>n+p.pageCount,0),fileReadbackVerified:true,pointInTimeProven:false,ownershipProven:false,migrationAllowed:false}
 }
 async function readCollectionPage(directory,plan,db,store,i,guard){
  guard();const p=plan.find(x=>x.dbName===db&&x.store===store),entry=p?.pages[i];check(entry,'總清冊缺少分批檔案');
  const {data:receipt,sha256}=await readSavedJson(directory,entry.receiptFile,guard,FILE_RECEIPT_LIMIT);guard();check(sha256===entry.receiptSha256,'收據檔案雜湊不符');
  const handle=await directory.getFileHandle(entry.dataFile);guard();const blob=await handle.getFile();guard();return {blob,receipt}
 }
 async function openSavedCollection(args){
  const {lease,directory,manifestSha256}=args,guard=()=>lease.guard();guard();
  check(args.confirm==='READ-ONLY-LEGACY-PRESERVE'&&lease.uid===args.expectedOwnerUid&&uidOk(args.expectedOwnerUid)&&directory?.kind==='directory'&&/^[a-f0-9]{64}$/.test(manifestSha256),'總清冊回讀授權或外部雜湊不符');
  const {data:m,sha256}=await readSavedJson(directory,finalName,guard,COLLECTION_LIMIT);guard();
  check(sha256===manifestSha256&&m.format==='gal-archive-legacy-file-collection'&&m.version===1&&m.name===directory.name&&m.ownershipProven===false&&m.migrationAllowed===false&&Array.isArray(m.plan),'總清冊不符');
  const names=new Set([finalName]);for(let table=0;table<m.plan.length;table++){
   const p=m.plan[table];check(Array.isArray(p.pages)&&p.pages.length===p.pageCount&&p.pageCount>=1&&p.pageCount<=100000,'分批檔案清冊不符');
   for(let i=0;i<p.pages.length;i++){const e=p.pages[i],stem=fileStem(table,i);check(e.dataFile===stem+'.galpreserve'&&e.receiptFile===stem+'.json'&&/^[a-f0-9]{64}$/.test(e.receiptSha256),'分批檔名或收據雜湊不符');names.add(e.dataFile);names.add(e.receiptFile)}
  }
  const actual=new Set();for await(const [name,handle] of directory.entries()){guard();check(handle.kind==='file'&&names.has(name),'保全資料夾含未核對內容');actual.add(name)}
  check(actual.size===names.size,'保全資料夾缺檔');
  return m
 }
 // Offline verification uses only saved files and the independently retained manifest SHA.
 // No assertion about the current legacy database, historical ownership, or migration.
 async function verifySavedLegacyCollection(args){
  const {lease,directory,manifestSha256}=args,guard=()=>lease.guard();guard();
  const m=await openSavedCollection(args);guard();
  const previous=m.audit,inventory=previous?.inventory;
  check(previous?.format==='gal-archive-legacy-collection-audit'&&previous.version===1&&previous.coverageVerified===true&&previous.reReadMatched===true&&previous.pointInTimeProven===false&&previous.ownershipProven===false&&previous.migrationAllowed===false&&inventory?.format==='gal-archive-v6-legacy-inventory'&&inventory.version===1&&Array.isArray(inventory.databases)&&Array.isArray(previous.stores),'保存清冊格式不符');
  const expected=Object.entries(legacySchemas),required=[];
  check(inventory.databases.length===expected.length,'舊庫清冊數量不符');
  for(let i=0;i<expected.length;i++){
   const [name,rule]=expected[i],db=inventory.databases[i];check(db.name===name&&db.zone===rule.zone&&Array.isArray(db.stores),'舊庫清冊身分不符');
   if(db.state==='absent'){check(db.stores.length===0,'不存在的資料庫含資料表');continue}
   check(db.state==='inventoried'&&rule.versions.includes(db.version)&&db.stores.length>0,'舊庫清冊版本不符');
   const seen=new Set();for(const st of db.stores){check(Object.hasOwn(schemas[rule.zone],st.name)&&!seen.has(st.name)&&st.keyPath===schemas[rule.zone][st.name]&&Number.isSafeInteger(st.count)&&st.count>=0,'舊庫資料表清冊不符');seen.add(st.name);required.push({dbName:name,dbVersion:db.version,store:st.name,rows:st.count})}
   check(JSON.stringify(db.missingStores)===JSON.stringify(Object.keys(schemas[rule.zone]).filter(n=>!seen.has(n))),'缺少資料表清冊不符')
  }
  check(required.length===m.plan.length&&required.length===previous.stores.length,'保存清冊涵蓋不符');
  let rowTotal=0,pageTotal=0;
  for(let table=0;table<required.length;table++){
   guard();const r=required[table],p=m.plan[table],prior=previous.stores[table];
   check(p.dbName===r.dbName&&p.store===r.store&&prior.dbName===r.dbName&&prior.dbVersion===r.dbVersion&&prior.store===r.store&&prior.rows===r.rows&&prior.pages===p.pageCount&&Array.isArray(prior.fingerprints)&&prior.fingerprints.length===p.pageCount,'保存資料表涵蓋不符');
   let after=null,rows=0;
   for(let i=0;i<p.pageCount;i++){
    const pack=await readCollectionPage(directory,m.plan,r.dbName,r.store,i,guard),{manifest}=await verifyLegacyPack({...pack,lease});guard();
    const page=manifest.partition;
    check(manifest.dbName===r.dbName&&manifest.dbVersion===r.dbVersion&&page?.store===r.store&&page.after===after&&page.totalRows===r.rows&&page.hasMore===(i<p.pageCount-1),'保存分批順序或涵蓋不符');
    const {createdAt,...stable}=manifest;check(await digestBytes(enc.encode(JSON.stringify(stable)))===prior.fingerprints[i],'保存分批指紋不符');guard();
    // Validate graph semantics as well as raw checksums; discard decoded values per page.
    await decodeLegacyPack({...pack,lease});guard();rows+=manifest.stores[0].rows.length;after=page.nextAfter;pageTotal++
   }
   check(rows===r.rows,'保存分批總筆數不符');rowTotal+=rows
  }
  check(rowTotal===previous.rows,'保存總筆數不符');guard();
  return {manifest:m,manifestSha256,rows:rowTotal,pages:pageTotal,fileReadbackVerified:true,coverageVerified:true,currentSourceMatched:false,pointInTimeProven:false,ownershipProven:false,migrationAllowed:false}
 }
 async function readLegacyCollection(args){
  const {lease,directory,manifestSha256}=args,guard=()=>lease.guard();
  const {manifest:m}=await verifySavedLegacyCollection(args);guard();
  const audit=await auditLegacyCollection({...args,plan:m.plan,readPage:(db,store,i)=>readCollectionPage(directory,m.plan,db,store,i,guard)});guard();
  check(JSON.stringify(audit)===JSON.stringify(m.audit),'總清冊與現存原庫核對結果不符');
  return {audit,manifestSha256,fileReadbackVerified:true,pointInTimeProven:false,ownershipProven:false,migrationAllowed:false}
 }

 // Reconstruct verified data in memory only; no database handle or write route.
 async function decodeLegacyPack({blob,receipt,lease}){
  const guard=()=>lease.guard();guard();const {manifest:m}=await verifyLegacyPack({blob,receipt,lease});guard();
  const headLen=enc.encode(PRESERVE_MAGIC).length+13,head=dec.decode(await blob.slice(0,headLen).arrayBuffer());guard();
  let offset=headLen+Number(head.slice(PRESERVE_MAGIC.length));const parts=m.parts.map(p=>{const b=blob.slice(offset,offset+p.bytes);offset+=p.bytes;return b});
  const stores=await decodeGraphRows(m,parts,guard);
  return {dbName:m.dbName,dbVersion:m.dbVersion,zone:m.zone,stores,...(m.partition?{partition:structuredClone(m.partition),completeDatabase:false}:{}),decoded:true,ownershipProven:false,migrationAllowed:false}
 }
 async function decodeGraphRows(m,parts,guard,{scoped=false}={}){
  const binaryLimit=scoped?Number.MAX_SAFE_INTEGER:PRESERVE_LIMIT;
  const used=new Set();
  const int=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
  const binary=(indices,size,type='')=>{
   check(Array.isArray(indices)&&int(size,binaryLimit)&&typeof type==='string','二進位結構不符');
   let length=0;const slices=indices.map(i=>{check(int(i,parts.length-1)&&!used.has(i),'二進位索引重複或超界');used.add(i);length+=parts[i].size;return parts[i]});
   check(length===size,'二進位長度不符');return new Blob(slices,{type})
  };
  const viewTypes={Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,Int32Array,Uint32Array,Float32Array,Float64Array,BigInt64Array,BigUint64Array,DataView};
  if(typeof Float16Array==='function')viewTypes.Float16Array=Float16Array;
  let budget=0;
  async function graph(g){
   check(g&&Array.isArray(g.nodes)&&(scoped||g.nodes.length<=2000000),'圖形清冊不符');const nodes=g.nodes,values=new Array(nodes.length),state=new Uint8Array(nodes.length);
   async function value(r,depth=0){
    guard();check(depth<=256&&(++budget<=2000000||scoped)&&Array.isArray(r),'圖形參照超限');
    const [tag,x]=r;
    if(tag==='null'||tag==='undefined'){check(r.length===1,'空值不符');return tag==='null'?null:undefined}
    if(tag==='string'||tag==='boolean'){check(r.length===2&&typeof x===tag,'基本型別不符');return x}
    if(tag==='number'){check(r.length===2&&typeof x==='string','數值不符');const n=Number(x);check(x==='-0'||x==='NaN'||String(n)===x,'數值表示不符');return n}
    if(tag==='bigint'){check(r.length===2&&typeof x==='string'&&/^-?(0|[1-9][0-9]*)$/.test(x),'整數不符');return BigInt(x)}
    check(tag==='ref'&&r.length===2&&int(x,nodes.length-1),'未知參照');return node(x,depth+1)
   }
   async function node(i,depth){
    guard();check(depth<=256,'圖形巢狀超限');
    if(state[i]){check(state[i]===2||values[i]!==undefined,'非容器循環參照');return values[i]}
    const n=nodes[i];check(Array.isArray(n),'節點不符');state[i]=1;const k=n[0];let v;
    if(k==='blob'){
     check(n.length===5,'Blob 結構不符');const b=binary(n[4],n[2],n[1]);check(b.type===n[1],'Blob MIME 不符');
     if(n[3]===null)v=b;else{const f=n[3];check(f&&typeof f.name==='string'&&Number.isSafeInteger(f.lastModified),'File metadata 不符');v=new File([b],f.name,{type:n[1],lastModified:f.lastModified});check(v.name===f.name&&v.lastModified===f.lastModified,'File 回復不符')}
    }else if(k==='buffer'){check(n.length===3,'buffer 結構不符');v=await binary(n[2],n[1]).arrayBuffer();guard()}
    else if(k==='view'){
     check(n.length===5&&Object.hasOwn(viewTypes,n[1])&&int(n[2],binaryLimit)&&int(n[3],binaryLimit),'view 不符');
     const b=await value(n[4],depth+1),C=viewTypes[n[1]];check(b instanceof ArrayBuffer&&n[2]+n[3]<=b.byteLength,'view buffer 不符');
     if(C===DataView)v=new C(b,n[2],n[3]);else{check(n[3]%C.BYTES_PER_ELEMENT===0,'view 長度不符');v=new C(b,n[2],n[3]/C.BYTES_PER_ELEMENT)}
    }else if(k==='date'){check(n.length===2&&typeof n[1]==='string','日期不符');v=new Date(Number(n[1]));check(String(v.getTime())===n[1],'日期表示不符')}
    else if(k==='regexp'){check(n.length===4&&typeof n[1]==='string'&&typeof n[2]==='string'&&int(n[3],Number.MAX_SAFE_INTEGER),'正規表示式不符');v=new RegExp(n[1],n[2]);v.lastIndex=n[3]}
    else if(k==='map'||k==='set'){
     check(n.length===2&&Array.isArray(n[1]),'集合結構不符');v=k==='map'?new Map():new Set();values[i]=v;
     for(const item of n[1]){if(k==='map'){check(Array.isArray(item)&&item.length===2,'Map 項目不符');const key=await value(item[0],depth+1);check(!v.has(key),'Map key 重複');v.set(key,await value(item[1],depth+1))}else{const x=await value(item,depth+1);check(!v.has(x),'Set 重複');v.add(x)}}
    }else{
     check((k==='array'||k==='object')&&n.length===3&&Array.isArray(n[2])&&(k==='array'?int(n[1],4294967295):n[1]===null),'物件節點不符');
     v=k==='array'?new Array(n[1]):{};values[i]=v;const keys=new Set();
     for(const field of n[2]){check(Array.isArray(field)&&field.length===2&&typeof field[0]==='string'&&!keys.has(field[0])&&!(k==='array'&&field[0]==='length'),'欄位重複或不符');keys.add(field[0]);Object.defineProperty(v,field[0],{value:await value(field[1],depth+1),writable:true,enumerable:true,configurable:true})}
     check(k!=='array'||v.length===n[1],'陣列長度不符')
    }
    guard();values[i]=v;state[i]=2;return v
   }
   const v=await value(g.root);check(state.every(x=>x===2),'存在未使用圖形節點');return v
  }
  const schema=schemas[m.zone],names=new Set(),stores=[];
  for(const st of m.stores){
   guard();check(st&&Object.hasOwn(schema,st.name)&&!names.has(st.name)&&st.keyPath===schema[st.name]&&Array.isArray(st.rows)&&Array.isArray(st.indexes),'資料表清冊不符');names.add(st.name);
   const keys=new Set(),rows=[];
   for(const row of st.rows){check(row&&typeof row.key==='string'&&!keys.has(row.key),'紀錄鍵重複');keys.add(row.key);const v=await graph(row.graph);check(v&&Object.hasOwn(v,st.keyPath)&&v[st.keyPath]===row.key,'還原主鍵不符');rows.push(v)}
   stores.push({name:st.name,keyPath:st.keyPath,indexes:structuredClone(st.indexes),rows})
  }
  guard();check(names.size>0&&used.size===parts.length,'存在未使用的二進位資料');return stores
 }
 // Exact UID-scoped .gab v2: all nine logical stores, not legacy v1 normalized GHB.
 // Complete backup has no artificial byte ceiling. The soft page target only controls batching; a large row gets its own page.
 const SCOPED_MAGIC='GAL-ARCHIVE-SCOPED-COMPLETE-V2\n',SCOPED_PAGE_TARGET=8*1024*1024;
 const digits=n=>{check(Number.isSafeInteger(n)&&n>=0&&n<1e12,'清冊超出 V2 檔頭可表示範圍');return String(n).padStart(12,'0')};
 async function scopedBundlePage(zone,store,rows,guard,{scoped=false}={}){
  const keyPath=schemas[zone][store];
  const {stores,parts,partMeta,binaryBytes}=await encodeLegacyRows([{name:store,keyPath,indexes:[],rows:rows.map(value=>({key:value[keyPath],value}))}],guard,{scoped});guard();
  const metadata=enc.encode(JSON.stringify({zone,stores,parts:partMeta}));
  check(scoped||(metadata.length<=MANIFEST_LIMIT&&metadata.length+binaryBytes<=PRESERVE_LIMIT),'同步資料列超過現有傳輸編碼限制');
  const sha256=await digestBytes(metadata);guard();
  const blob=new Blob([digits(metadata.length),metadata,...parts]);
  return {blob,sha256,rows:rows.length}
 }
 // Reuse the lossless .gab row graph (including Blob/PDF/image bytes).
 async function encodeCloudRow(zone,store,row,guard){
  check(Object.hasOwn(schemas,zone)&&Object.hasOwn(schemas[zone],store)&&row&&typeof row[schemas[zone][store]]==='string','同步資料列身分不符');
  const p=await scopedBundlePage(zone,store,[row],guard,{scoped:true});guard();
  return {blob:p.blob,hash:await digestBytes(await p.blob.arrayBuffer())};
 }
 async function decodeCloudRow(zone,store,key,blob,hash,guard){
  guard();check(Object.hasOwn(schemas,zone)&&Object.hasOwn(schemas[zone],store)&&typeof key==='string'&&blob instanceof Blob&&blob.size>12,'同步資料列格式不符');
  check(await digestBytes(await blob.arrayBuffer())===hash,'同步資料列完整雜湊不符');guard();
  const h=dec.decode(await blob.slice(0,12).arrayBuffer());check(/^\d{12}$/.test(h),'同步分頁檔頭不符');
  const len=Number(h);check(Number.isSafeInteger(len)&&len>0&&len<=blob.size-12,'同步分頁清冊不符');
  const m=JSON.parse(dec.decode(await blob.slice(12,12+len).arrayBuffer()));guard();
  check(m.zone===zone&&Array.isArray(m.stores)&&m.stores.length===1&&m.stores[0].name===store&&m.stores[0].keyPath===schemas[zone][store]&&Array.isArray(m.stores[0].indexes)&&m.stores[0].indexes.length===0&&m.stores[0].rows?.length===1&&m.stores[0].rows[0].key===key&&Array.isArray(m.parts),'同步分頁資料表或主鍵不符');
  let offset=12+len;const parts=[];
  for(const p of m.parts){guard();check(Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=PART_LIMIT&&offset+p.bytes<=blob.size&&/^[a-f0-9]{64}$/.test(p.sha256),'同步附件索引不符');const b=blob.slice(offset,offset+p.bytes);offset+=p.bytes;check(await digestBytes(await b.arrayBuffer())===p.sha256,'同步附件雜湊不符');parts.push(b)}
  check(offset===blob.size,'同步資料列含額外位元組');const decoded=await decodeGraphRows(m,parts,guard,{scoped:true});guard();
  const row=decoded[0].rows[0];check(row&&row[schemas[zone][store]]===key,'同步解碼資料列主鍵不符');return row
 }
 async function inspectScopedBundle({blob,lease,expectedManifestSha256,onPage}){
  const guard=()=>lease.guard();guard();
  check(blob instanceof Blob,'完整備份檔案格式不符');
  const header=dec.decode(await blob.slice(0,SCOPED_MAGIC.length+12).arrayBuffer());guard();
  check(header.startsWith(SCOPED_MAGIC)&&/^\d{12}$/.test(header.slice(SCOPED_MAGIC.length)),'非 V6 完整備份 .gab v2');
  const n=Number(header.slice(SCOPED_MAGIC.length)),start=SCOPED_MAGIC.length+12;check(Number.isSafeInteger(n)&&n>0&&n<=blob.size-start,'完整備份清冊長度不符');
  const bytes=await blob.slice(start,start+n).arrayBuffer();guard();const manifestSha256=await digestBytes(bytes);guard();
  if(expectedManifestSha256!==undefined)check(expectedManifestSha256===manifestSha256,'完整備份外部 SHA-256 不符');
  const m=JSON.parse(dec.decode(bytes));check(m.format==='gal-archive-scoped-complete'&&m.version===2&&m.ownerUid===lease.uid&&Array.isArray(m.tables),'完整備份版本或帳號不符');
  const expected=Object.entries(schemas).flatMap(([zone,schema])=>Object.keys(schema).map(store=>[zone,store]));
  check(m.tables.length===expected.length,'完整備份資料表數量不符');
  let offset=start+n,rows=0,pages=0;const tables=[];
  for(let ti=0;ti<expected.length;ti++){
   const [zone,store]=expected[ti],t=m.tables[ti];check(t.zone===zone&&t.store===store&&Number.isSafeInteger(t.rows)&&t.rows>=0&&Array.isArray(t.pages)&&t.pages.length<=t.rows,'完整備份資料表清冊不符');
   let total=0,previous=null;
   for(const p of t.pages){
    guard();check(Number.isSafeInteger(p.bytes)&&p.bytes>12&&p.bytes<=blob.size-offset&&Number.isInteger(p.rows)&&p.rows>=1&&p.rows<=16&&/^[a-f0-9]{64}$/.test(p.sha256),'完整備份分頁清冊不符');
    const part=blob.slice(offset,offset+p.bytes);offset+=p.bytes;
    const h=dec.decode(await part.slice(0,12).arrayBuffer());guard();check(/^\d{12}$/.test(h),'分頁檔頭不符');
    const len=Number(h);check(Number.isSafeInteger(len)&&len>0&&len<=part.size-12,'分頁清冊長度不符');
    const metaBytes=await part.slice(12,12+len).arrayBuffer();guard();check(await digestBytes(metaBytes)===p.sha256,'分頁清冊雜湊不符');guard();
    const pm=JSON.parse(dec.decode(metaBytes));check(pm.zone===zone&&Array.isArray(pm.stores)&&pm.stores.length===1&&pm.stores[0].name===store&&Array.isArray(pm.stores[0].rows)&&pm.stores[0].rows.length===p.rows&&Array.isArray(pm.parts)&&Array.isArray(pm.stores[0].indexes)&&pm.stores[0].indexes.length===0,'分頁資料表不符');
    for(const row of pm.stores[0].rows){check(typeof row.key==='string'&&(previous===null||row.key>previous),'分頁鍵重複或錯序');previous=row.key}
    let po=12+len;const parts=[];
    for(const bp of pm.parts){
     guard();check(Number.isInteger(bp.bytes)&&bp.bytes>0&&bp.bytes<=PART_LIMIT&&po+bp.bytes<=part.size&&/^[a-f0-9]{64}$/.test(bp.sha256),'分頁二進位清冊不符');
     const b=part.slice(po,po+bp.bytes);po+=bp.bytes;const data=await b.arrayBuffer();guard();check(await digestBytes(data)===bp.sha256,'分頁附件雜湊不符');guard();parts.push(b)
    }
    check(po===part.size,'分頁含未核對資料');
    const decoded=await decodeGraphRows(pm,parts,guard,{scoped:true});guard();
    if(onPage){await onPage(zone,store,decoded[0].rows);guard()}
    total+=p.rows;pages++
   }
   check(total===t.rows,'完整備份資料表筆數不符');rows+=total;tables.push({zone,store,rows:total})
  }
  check(offset===blob.size,'完整備份含未核對尾端');guard();
  return {format:m.format,version:2,manifestSha256,rows,pages,tables,bytes:blob.size,verified:true,externalFileSaved:false}
 }
 async function exportScopedBundle({lease}){
  check(typeof lease?.withBackup==='function','缺少帳號專屬完整備份能力');lease.guard();
  return lease.withBackup(async l=>{
   const guard=()=>l.guard(),tables=[],parts=[];
   for(const [zone,schema] of Object.entries(schemas))for(const store of Object.keys(schema)){
    const [count]=await l.execute(zone,[{store,type:'count'}]);guard();check(Number.isSafeInteger(count)&&count>=0,'資料表筆數不符');
    const [keys]=await l.execute(zone,[{store,type:'keys'}]);guard();
    check(keys.length===count&&keys.every((k,i)=>typeof k==='string'&&(i===0||k>keys[i-1])),'備份主鍵清冊不符');
    const table={zone,store,rows:count,pages:[]};tables.push(table);
    // Read one value at a time so a page cannot retain sixteen huge records.
    let batch=[],estimate=0;
    const flush=async()=>{if(!batch.length)return;const p=await scopedBundlePage(zone,store,batch,guard,{scoped:true});table.pages.push({bytes:p.blob.size,sha256:p.sha256,rows:p.rows});parts.push(p.blob);batch=[];estimate=0};
    for(const key of keys){
     const [row]=await l.execute(zone,[{store,type:'get',key}]);guard();check(row?.[schema[store]]===key,'備份資料列身分不符');
     const bytes=estimateLegacyRow(row,SCOPED_PAGE_TARGET);
     if(batch.length&&(batch.length>=16||estimate+bytes>SCOPED_PAGE_TARGET))await flush();
     batch.push(row);estimate+=bytes;if(estimate>=SCOPED_PAGE_TARGET)await flush();
    }
    await flush()
   }
   const metadata=enc.encode(JSON.stringify({format:'gal-archive-scoped-complete',version:2,ownerUid:l.uid,createdAt:new Date().toISOString(),tables}));
   const blob=new Blob([SCOPED_MAGIC,digits(metadata.length),metadata,...parts],{type:'application/octet-stream'});
   const result=await inspectScopedBundle({blob,lease:l,expectedManifestSha256:await digestBytes(metadata)});guard();
   return {blob,receipt:result}
  })
 }
 // Restore only a V6 backup belonging to the same authenticated UID.
 // This does not open legacy stores or grant permission to migrate legacy data.
 async function restoreScopedBundle(args){
  const {blob,lease,expectedManifestSha256,dryRun=false}=args;
  check(typeof lease?.withMigration==='function'&&/^[a-f0-9]{64}$/.test(expectedManifestSha256)&&args.confirm==='RESTORE-SAME-UID-SCOPED-BUNDLE'&&args.externalFreezeConfirmed===true&&args.externalBackupConfirmed===true,'缺少同帳號還原確認、外部備份或雜湊');
  lease.guard();
  return lease.withMigration(async l=>{
   const guard=()=>l.guard(),base={blob,lease:l,expectedManifestSha256};
   const pending=l.pendingHash();check(pending===null||pending===expectedManifestSha256,'已有其他未完成遷移或還原，拒絕混用');
   const counts=new Map(),presentCounts=new Map(),expectedCounts=new Map(),key=(zone,store)=>zone+'/'+store;
   for(const [zone,schema] of Object.entries(schemas)){
    const stores=Object.keys(schema),values=await l.execute(zone,stores.map(store=>({store,type:'count'})));guard();
    stores.forEach((store,i)=>{const k=key(zone,store);counts.set(k,values[i]);presentCounts.set(k,0);expectedCounts.set(k,0)})
   }
   check(pending!==null||[...counts.values()].every(n=>n===0),'目的帳號已有資料，拒絕覆寫或未核定合併');
   const signature=async(zone,store,rows)=>{
    const keyPath=schemas[zone][store],v=await encodeLegacyRows([{name:store,keyPath,indexes:[],rows:rows.map(value=>({key:value[keyPath],value}))}],guard,{scoped:true});
    guard();return JSON.stringify({stores:v.stores,parts:v.partMeta})
   };
   let added=0;
   async function process(zone,store,rows,mode){
    const k=key(zone,store),keyPath=schemas[zone][store],reads=rows.map(v=>({store,type:'get',key:v[keyPath]}));
    const saved=await l.execute(zone,reads);guard();
    const existing=[],original=[],missing=[];
    rows.forEach((v,i)=>{if(saved[i]===undefined)missing.push(v);else{existing.push(saved[i]);original.push(v)}});
    if(existing.length)check(await signature(zone,store,existing)===await signature(zone,store,original),'目的資料與備份不同，未覆寫');guard();
    if(mode==='preflight'){presentCounts.set(k,presentCounts.get(k)+existing.length);expectedCounts.set(k,expectedCounts.get(k)+rows.length);return}
    if(mode==='verify'){check(missing.length===0,'還原後資料缺漏');return}
    if(missing.length){await l.execute(zone,missing.map(value=>({store,type:'add',value})));guard();added+=missing.length}
    const reread=await l.execute(zone,reads);guard();check(reread.every(v=>v!==undefined)&&await signature(zone,store,reread)===await signature(zone,store,rows),'還原分頁回讀不符');guard()
   }
   const proof=await inspectScopedBundle({...base,onPage:(z,s,rows)=>process(z,s,rows,'preflight')});guard();
   for(const [k,n] of counts)check(n===presentCounts.get(k),'目的庫含備份以外的紀錄');
   const alreadyPresent=[...presentCounts.values()].reduce((a,b)=>a+b,0);
   const tables=[...expectedCounts].map(([table,rows])=>({table,rows,alreadyPresent:presentCounts.get(table)}));
   if(dryRun)return {format:'gal-archive-scoped-restore-preflight',version:2,manifestSha256:expectedManifestSha256,rows:proof.rows,alreadyPresent,tables,recordsWritten:0,complete:false};
   guard();l.begin(expectedManifestSha256);
   await inspectScopedBundle({...base,onPage:(z,s,rows)=>process(z,s,rows,'write')});guard();
   await inspectScopedBundle({...base,onPage:(z,s,rows)=>process(z,s,rows,'verify')});guard();
   for(const [zone,schema] of Object.entries(schemas)){
    const stores=Object.keys(schema),values=await l.execute(zone,stores.map(store=>({store,type:'count'})));guard();
    stores.forEach((store,i)=>check(values[i]===expectedCounts.get(key(zone,store)),'還原後總筆數不符'))
   }
   l.finish(expectedManifestSha256);guard();
   return {format:'gal-archive-scoped-restore-receipt',version:2,manifestSha256:expectedManifestSha256,rows:proof.rows,alreadyPresent,added,tables,complete:true,destinationReadbackVerified:true,legacyChanged:false,cloudChanged:false}
  })
 }
 // The backup is not an ownership grant. This operation requires a separately
 // authorized UID + exact manifest digest, verified live source and external freeze.
 // The destination is initially empty; only an interrupted matching migration may resume.
 // No cross-database transaction exists, so a persistent marker hides incomplete data
 // from cooperating current V6 clients. Nothing is deleted or overwritten.
 async function migrateLegacyCollection(args){
  const {lease,manifestSha256,expectedOwnerUid,authorize,dryRun=false}=args;
  check(lease&&typeof lease.withMigration==='function'&&typeof authorize==='function'&&lease.uid===expectedOwnerUid&&uidOk(expectedOwnerUid)&&/^[a-f0-9]{64}$/.test(manifestSha256)&&args.confirm==='MIGRATE-VERIFIED-LEGACY-ADD-ONLY'&&args.externalFreezeConfirmed===true&&args.externalBackupConfirmed===true,'缺少遷移授權或外部確認');
  lease.guard();
  return lease.withMigration(async locked=>{
   const guard=()=>locked.guard(),base={...args,lease:locked,confirm:'READ-ONLY-LEGACY-PRESERVE'};
   const authorizeNow=async()=>{guard();check(await authorize({uid:locked.uid,manifestSha256})===true,'遷移專用授權失效');guard()};
   await authorizeNow();
   const pending=locked.pendingHash();check(pending===null||pending===manifestSha256,'存在其他未完成遷移，拒絕混用備份');
   const {manifest}=await verifySavedLegacyCollection(base);guard();
   await readLegacyCollection(base);guard();
   const counts=new Map(),expected=new Map(),existing=new Map();
   const key=(z,t)=>z+'/'+t;
   for(const [zone,schema] of Object.entries(schemas)){
    const stores=Object.keys(schema),values=await locked.execute(zone,stores.map(store=>({store,type:'count'})));guard();
    stores.forEach((store,i)=>{const k=key(zone,store);counts.set(k,values[i]);expected.set(k,0);existing.set(k,0)});
   }
   check(pending!==null||[...counts.values()].every(n=>n===0),'目的帳號已含資料，拒絕覆寫或未經核定合併');
   // A missing catalog is a known v1 schema, not an empty catalog in v2.
   // Rebuild only its documented deterministic projection; preserve original packages exactly.
   const derive=new Set();
   for(const db of manifest.audit.inventory.databases){
    if(db.state!=='inventoried')continue;
    if(['cycle-candidates','predecessor-candidates'].includes(db.zone)&&db.missingStores.includes('catalog')){
     check(db.version===1&&db.stores.some(st=>st.name==='packages'),'候選庫缺少非預期索引，停止');
     derive.add(db.zone)
    }
   }
   const sameRows=async(store,keyPath,a,b)=>{
    const build=async rows=>{const v=await encodeLegacyRows([{name:store,keyPath,indexes:[],rows:rows.map(value=>({key:value[keyPath],value}))}],guard);guard();return JSON.stringify({stores:v.stores,parts:v.partMeta})};
    check(await build(a)===await build(b),'目的資料與備份原文或二進位不一致');guard()
   };
   const process=async(zone,store,rows,mode)=>{
    guard();const k=key(zone,store),keyPath=schemas[zone][store];
    if(!rows.length)return 0;
    const keys=rows.map(v=>v[keyPath]);check(new Set(keys).size===keys.length,'遷移分批身分重複');
    const reads=keys.map(k=>({store,type:'get',key:k})),prior=await locked.execute(zone,reads);guard();
    const present=[],original=[],missing=[];
    for(let i=0;i<rows.length;i++)if(prior[i]===undefined)missing.push(rows[i]);else{present.push(prior[i]);original.push(rows[i])}
    if(present.length)await sameRows(store,keyPath,present,original);
    if(mode==='preflight'){expected.set(k,expected.get(k)+rows.length);existing.set(k,existing.get(k)+present.length);return 0}
    if(mode==='verify'){check(!missing.length,'目的資料缺漏');return 0}
    if(missing.length){
     await locked.execute(zone,missing.map(value=>({store,type:'add',value})));guard();
    }
    const saved=await locked.execute(zone,reads);guard();
    check(saved.every(v=>v!==undefined),'目的資料回讀缺漏');await sameRows(store,keyPath,saved,rows);
    return missing.length
   };
   const scan=async mode=>{
    let added=0;
    for(const p of manifest.plan){
     const rule=legacySchemas[p.dbName];check(rule,'未知遷移來源');
     for(let i=0;i<p.pageCount;i++){
      guard();const pack=await readCollectionPage(args.directory,manifest.plan,p.dbName,p.store,i,guard),decoded=await decodeLegacyPack({...pack,lease:locked});guard();
      check(decoded.dbName===p.dbName&&decoded.zone===rule.zone&&decoded.stores.length===1&&decoded.stores[0].name===p.store,'遷移來源館區不符');
      const rows=decoded.stores[0].rows;
      added+=await process(rule.zone,p.store,rows,mode);
      if(p.store==='packages'&&derive.has(rule.zone)){
       const zone=rule.zone==='cycle-candidates'?'cycles':'predecessors';
       const catalog=rows.map(r=>{check(typeof r.hash==='string'&&/^[a-f0-9]{64}$/.test(r.hash)&&r.binding?.sha256===r.hash&&r.binding.zone===zone&&Number.isSafeInteger(r.binding.bytes)&&r.binding.bytes>0&&r.binding.bytes<=64*1024*1024,'舊候選索引無法安全重建');return {hash:r.hash,binding:r.binding}});
       added+=await process(rule.zone,'catalog',catalog,mode)
      }
     }
    }
    return added
   };
   await scan('preflight');
   for(const [k,n] of counts)check(n===existing.get(k),'目的帳號含備份以外的紀錄，拒絕遷移');
   const sourceRows=manifest.audit.rows,targetRows=[...expected.values()].reduce((a,b)=>a+b,0),alreadyPresent=[...existing.values()].reduce((a,b)=>a+b,0);
   const tables=[...expected].map(([table,rows])=>({table,rows,alreadyPresent:existing.get(table)}));
   if(dryRun)return {format:'gal-archive-v6-migration-preflight',version:1,manifestSha256,sourceRows,targetRows,alreadyPresent,tables,derivedCatalogRows:targetRows-sourceRows,liveSourceMatched:true,backupVerified:true,readyForAddOnly:true,recordsWritten:0,complete:false,ownershipProven:false,pointInTimeProven:false};
   await authorizeNow();locked.begin(manifestSha256);guard();
   const added=await scan('write');guard();
   await scan('verify');guard();
   for(const [zone,schema] of Object.entries(schemas)){
    const stores=Object.keys(schema),values=await locked.execute(zone,stores.map(store=>({store,type:'count'})));guard();
    stores.forEach((store,i)=>check(values[i]===expected.get(key(zone,store)),'目的資料表總筆數不符'))
   }
   await readLegacyCollection(base);guard();await authorizeNow();locked.finish(manifestSha256);
   return {format:'gal-archive-v6-migration-receipt',version:1,manifestSha256,sourceRows,targetRows,alreadyPresent,added,tables,derivedCatalogRows:targetRows-sourceRows,liveSourceMatched:true,backupVerified:true,destinationReadbackVerified:true,complete:true,ownershipProven:false,pointInTimeProven:false,legacyDeleted:false,cloudChanged:false}
  })
 }
return Object.freeze({release:'V6.4.4',schemas,name,create,createLifecycle,encodeCloudRow,decodeCloudRow,canonical,handovers,inventoryLegacy,probeLegacyCapacity,preserveLegacy,verifyLegacyPack,decodeLegacyPack,preserveLegacyPage,auditLegacyPages,auditLegacyCollection,saveLegacyCollection,readLegacyCollection,verifySavedLegacyCollection,migrateLegacyCollection,exportScopedBundle,inspectScopedBundle,restoreScopedBundle});
});
