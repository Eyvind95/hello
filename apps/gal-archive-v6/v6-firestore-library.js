(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-account-local'):root.GalArchiveV6AccountLocal,n?require('./v6-cloud-sync'):root.GalArchiveV6CloudSync);if(n)module.exports=api;else root.GalArchiveV6FirestoreLibrary=api})(globalThis,function(local,sync){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x),MAX=256*1024*1024+12,PART=384*1024,FORMAT='gal-archive-v6-direct-row',eq=(a,b)=>a===null||b===null?a===b:['format','version','zone','store','key','id','generation','hash','bytes','parts'].every(k=>a[k]===b[k]);
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
async function identity(zone,store,key){check(Object.hasOwn(local.schemas,zone)&&Object.hasOwn(local.schemas[zone],store)&&typeof key==='string'&&key.length>0&&key.length<=4096,'館藏主鍵不符');return digest(new TextEncoder().encode(JSON.stringify([zone,store,key])))}
async function validate(p,id){check(p&&Object.keys(p).length===10&&p.format===FORMAT&&p.version===1&&p.id===id&&sha(id)&&await identity(p.zone,p.store,p.key)===id&&uuid(p.generation)&&sha(p.hash)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=MAX&&p.parts===Math.ceil(p.bytes/PART),'雲端館藏索引不符');return p}
const b64=a=>{let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)};
const un64=s=>{check(typeof s==='string'&&s.length<=Math.ceil(PART/3)*4,'雲端片段大小不符');const a=Uint8Array.from(atob(s),x=>x.charCodeAt(0));check(b64(a)===s,'雲端片段編碼不符');return a};
// Stable attempt identity: retrying the same exact bytes from the same prior pointer
// reuses immutable staged parts. Different prior pointers or hashes never reuse them.
async function attemptGeneration(id,hash,prior){const h=await digest(new TextEncoder().encode(JSON.stringify(['gal-archive-v6-direct-attempt-v1',id,hash,prior?.generation??null])));return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-'+(8+(parseInt(h[16],16)&3)).toString(16)+h.slice(17,20)+'-'+h.slice(20,32)}
function createAdapter({db,lease,currentUid,documentId='__name__'}){
 const guard=()=>{lease.guard();check(currentUid()===lease.uid,'雲端帳號已變更');return true};
 guard();check(db&&typeof db.runTransaction==='function'&&/^[a-zA-Z0-9_-]{1,128}$/.test(lease.uid),'缺少可信 Firestore 工作階段');
 const rows=db.collection('galArchive').doc(lease.uid).collection('v6Sync').doc('library').collection('rows');
 const ref=id=>{guard();check(sha(id),'雲端主鍵不符');return rows.doc(id)};
 const collection=(id,g)=>{check(uuid(g),'版本 ID 不符');return ref(id).collection('generations').doc(g).collection('parts')};
 async function list({canContinue=()=>true,progress=()=>{}}={}){let cursor=null;const map=new Map();do{guard();check(canContinue(),'同步已暫停');progress({phase:'remote-index',done:map.size});let q=rows.orderBy(documentId).limit(100);if(cursor)q=q.startAfter(cursor);const s=await q.get({source:'server'});guard();for(const d of s.docs){check(!map.has(d.id)&&(!cursor||d.id>cursor),'索引重複或錯序');map.set(d.id,await validate(d.data(),d.id));cursor=d.id}progress({phase:'remote-index',done:map.size});if(s.size<100)break;check(map.size<=100000,'雲端清冊超限')}while(true);return map}
 async function pointer(id){const s=await ref(id).get({source:'server'});guard();return s.exists?validate(s.data(),id):null}
 async function read(p,{canContinue=()=>true,progress=()=>{}}={}){await validate(p,p.id);guard();const col=collection(p.id,p.generation);let cursor=-1,parts=[];
  while(parts.length<p.parts){check(canContinue(),'同步已暫停');progress({phase:'read-parts',part:parts.length,parts:p.parts});const s=await col.orderBy('index').startAfter(cursor).limit(Math.min(16,p.parts-parts.length)).get({source:'server'});guard();check(s.size>0,'雲端片段缺漏');
   for(const doc of s.docs){const v=doc.data(),i=parts.length;check(doc.id===String(i).padStart(6,'0')&&v.generation===p.generation&&v.index===i&&sha(v.sha256),'雲端片段身分不符');const a=un64(v.data);check(a.length===v.bytes&&a.length===Math.min(PART,p.bytes-i*PART)&&await digest(a)===v.sha256,'雲端片段內容不符');parts.push(a);cursor=i}
  }
  check(canContinue(),'同步已暫停');progress({phase:'verify-row',part:parts.length,parts:p.parts});const extra=await col.orderBy('index').startAfter(cursor).limit(1).get({source:'server'});guard();check(extra.empty,'雲端版本存在額外片段');
  const blob=new Blob(parts);check(blob.size===p.bytes&&await digest(await blob.arrayBuffer())===p.hash,'雲端完整原件雜湊不符');guard();return blob
 }
 async function publish({zone,store,key,id,encoded,prior,canContinue=()=>true,progress=()=>{}}){
  const runGuard=()=>{guard();check(canContinue(),'同步已暫停')};
  runGuard();check(await identity(zone,store,key)===id&&encoded.blob.size>0&&encoded.blob.size<=MAX&&sha(encoded.hash),'待上傳資料不符');
  check(eq(await pointer(id),prior),'雲端版本已改變');
  const p={format:FORMAT,version:1,zone,store,key,id,generation:await attemptGeneration(id,encoded.hash,prior),hash:encoded.hash,bytes:encoded.blob.size,parts:Math.ceil(encoded.blob.size/PART)};
  const col=collection(id,p.generation);
  for(let start=0;start<p.parts;start+=8){runGuard();progress({phase:'upload-parts',part:start,parts:p.parts});const values=[];for(let i=start;i<Math.min(p.parts,start+8);i++){const a=new Uint8Array(await encoded.blob.slice(i*PART,(i+1)*PART).arrayBuffer());values.push({generation:p.generation,index:i,bytes:a.length,sha256:await digest(a),data:b64(a)})}
   runGuard();await db.runTransaction(async tx=>{runGuard();const refs=values.map(v=>col.doc(String(v.index).padStart(6,'0'))),snaps=await Promise.all(refs.map(r=>tx.get(r)));runGuard();for(let j=0;j<values.length;j++){const v=values[j],s=snaps[j];if(s.exists){const old=s.data();check(Object.keys(v).every(k=>old[k]===v[k]),'暫存片段衝突')}else tx.set(refs[j],v)}});runGuard()
  }
  await read(p,{canContinue,progress});runGuard();progress({phase:'publish-row',part:p.parts,parts:p.parts});
  try{await db.runTransaction(async tx=>{runGuard();const r=ref(id),s=await tx.get(r);runGuard();const old=s.exists?await validate(s.data(),id):null;runGuard();check(eq(old,prior),'雲端版本發布衝突');tx.set(r,p)})}catch(cause){throw Object.assign(Error('索引發布結果未確認；原版本與暫存片段皆保留，請重新核對'),{cause,code:'PUBLICATION_UNKNOWN'})}
  guard();check(eq(await pointer(id),p),'發布後索引已變動，請重新核對');return p
 }
 return Object.freeze({list,pointer,read,publish,guard});
}
function baseline(storage,uid){const key=id=>'gal-archive-v6-direct-base:'+uid+':'+id;return {get:id=>{const v=storage.getItem(key(id));check(v===null||sha(v),'共同版本索引不符');return v},set:(id,v)=>{check(sha(v),'共同版本索引不符');storage.setItem(key(id),v);check(storage.getItem(key(id))===v,'共同版本保存失敗')}}}
async function inspect({lease,adapter,base,canContinue=()=>true,progress=()=>{}}){
 const guard=()=>{lease.guard();adapter.guard();check(canContinue(),'同步已暫停')},remote=await adapter.list({canContinue,progress}),items=[];guard();
 // Worlds first, then cycles. All other stores follow the lossless backup schema.
 const tables=Object.entries(local.schemas).flatMap(([zone,schema])=>Object.keys(schema).map(store=>({zone,store}))).sort((a,b)=>rank(a)-rank(b));
 function rank(x){return x.zone==='cycles'&&x.store==='worlds'?-2:x.zone==='cycles'&&x.store==='cycles'?-1:0}
 for(const [tableIndex,{zone,store}] of tables.entries()){guard();progress({phase:'inspect',done:items.length,zone,store,table:tableIndex+1,tables:tables.length,row:0,rows:null});const [keys]=await lease.execute(zone,[{store,type:'keys'}]);guard();const ids=new Map();
  for(const key of keys){guard();const id=await identity(zone,store,key);check(!ids.has(id),'本機主鍵重複');ids.set(id,key)}
  for(const [id,p] of remote)if(p.zone===zone&&p.store===store){check(!ids.has(id)||ids.get(id)===p.key,'雲端主鍵衝突');ids.set(id,p.key)}
  let rowIndex=0;for(const [id,key] of ids){guard();progress({phase:'inspect',done:items.length,zone,store,table:tableIndex+1,tables:tables.length,row:rowIndex,rows:ids.size});const [r]=await lease.execute(zone,[{store,type:'get',key}]);guard();const l=r===undefined?null:(await local.encodeCloudRow(zone,store,r,guard)).hash,p=remote.get(id)||null,b=base.get(id);guard();const choice=sync.classify(l,p?.hash??null,b);items.push({id,key,zone,store,localHash:l,remote:p,base:b,choice});rowIndex++}
 }
 return items
}
async function apply({lease,adapter,base,items,confirmed=false,assertPreserves,canContinue=()=>true,progress=()=>{}}){
 check(confirmed===true,'須先確認備份與同步方向');
 const guard=()=>{lease.guard();adapter.guard();check(canContinue(),'同步已暫停')},results=[];
 // Never treat an absent row as deletion; and stop BEFORE writing when known conflicts exist.
 if(items.some(x=>x.choice==='conflict'))return {results,checked:items.length,updated:0,conflicts:items.filter(x=>x.choice==='conflict'),stopped:true};
 for(const [i,x] of items.entries()){guard();const {zone,store,key,id,choice}=x;const report=extra=>progress({phase:'apply',done:i,total:items.length,zone,store,...extra});report({});
  if(choice==='empty'){report({done:i+1});continue}
  if(choice==='equal'&&x.base===x.localHash){results.push({id,status:'unchanged'});report({done:i+1});continue}
  if(choice==='equal'){const current=await adapter.pointer(id);guard();check(eq(current,x.remote),'預覽後雲端已變更');const [row]=await lease.execute(zone,[{store,type:'get',key}]);guard();check(row!==undefined&&(await local.encodeCloudRow(zone,store,row,guard)).hash===x.localHash,'預覽後本機已變更');base.set(id,x.localHash);results.push({id,status:'verified'});report({done:i+1});continue}
  let expected=x.localHash,remote=x.remote;
  check(eq(await adapter.pointer(id),remote)&&base.get(id)===x.base,'同步預覽已失效');
  if(choice.startsWith('push')){
   const [r]=await lease.execute(zone,[{store,type:'get',key}]);guard();check(r!==undefined,'本機來源已消失');
   const encoded=await local.encodeCloudRow(zone,store,r,guard);check(encoded.hash===expected,'本機版本已變更');
   if(remote&&zone==='cycles'&&store==='cycles'){const prior=await local.decodeCloudRow(zone,store,key,await adapter.read(remote,{canContinue,progress:report}),remote.hash,guard);assertPreserves(prior,r)}
   await adapter.publish({zone,store,key,id,encoded,prior:remote,canContinue,progress:report});guard();base.set(id,expected);results.push({id,status:'uploaded'})
  }else if(choice.startsWith('pull')){
   const blob=await adapter.read(remote,{canContinue,progress:report}),next=await local.decodeCloudRow(zone,store,key,blob,remote.hash,guard);guard();
   await lease.withCloudRow(async locked=>{const g=()=>{locked.guard();guard()};g();
    const [old]=await locked.execute(zone,[{store,type:'get',key}]);g();const hash=old===undefined?null:(await local.encodeCloudRow(zone,store,old,g)).hash;check(hash===expected,'本機版本已改變');
    if(old!==undefined&&zone==='cycles'&&store==='cycles')assertPreserves(old,next);
    check(eq(await adapter.pointer(id),remote),'下載前雲端版本已變更');g();
    await locked.execute(zone,[{store,type:old===undefined?'add':'put',value:next}]);g();
    const [saved]=await locked.execute(zone,[{store,type:'get',key}]);check((await local.encodeCloudRow(zone,store,saved,g)).hash===remote.hash,'本機同步後回讀不符');g()
   });guard();base.set(id,remote.hash);results.push({id,status:'downloaded'})
  }
  report({done:i+1,result:results.at(-1)?.status});
 }
 return {results,checked:items.length,updated:results.filter(x=>['uploaded','downloaded'].includes(x.status)).length,conflicts:[],stopped:false}
}
function formatProgress(x){
 if(!x)return '等待開始核對';
 if(x.phase==='remote-index')return '讀取雲端索引｜已讀 '+x.done+' 筆';
 if(x.phase==='inspect')return '核對本機與雲端｜資料表 '+x.table+'/'+x.tables+'｜'+x.zone+'/'+x.store+'｜本表 '+x.row+(x.rows===null?'':'/'+x.rows)+'｜累計 '+x.done+' 筆';
 const row='同步 '+x.done+'/'+x.total+' 筆｜'+x.zone+'/'+x.store;
 const label={'upload-parts':'上傳片段','read-parts':'讀回片段','verify-row':'完整雜湊核對','publish-row':'確認雲端版本'}[x.phase];
 return row+(label?'｜'+label+' '+x.part+'/'+x.parts:'');
}
return Object.freeze({identity,validate,createAdapter,baseline,inspect,apply,formatProgress,attemptGeneration,PART,MAX});
});