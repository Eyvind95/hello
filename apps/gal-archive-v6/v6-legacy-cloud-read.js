(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-account-local'):root.GalArchiveV6AccountLocal);if(n)module.exports=api;else root.GalArchiveV6LegacyCloudRead=api})(globalThis,function(local){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)},valid=x=>typeof x==='string'&&x.length>0&&x.length<=500&&!x.includes('/'),date=x=>typeof x==='string'&&Number.isFinite(Date.parse(x)),sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),b=>b.toString(16).padStart(2,'0')).join('');
async function read({db,lease,currentUid,canContinue=()=>true}){
 const guard=()=>{lease.guard();check(currentUid()===lease.uid&&canContinue(),'帳號已變更或已取消');return true};guard();
 const root=db.collection('galArchive').doc(lease.uid),old=db.collection('users').doc(lease.uid);
 const seen=new Set(),out=[],skips=[],add=(zone,store,row,source)=>{guard();const key=row[local.schemas[zone][store]],id=JSON.stringify([zone,store,key]);check(valid(key)&&!seen.has(id),'舊雲端資料鍵重複');seen.add(id);out.push({zone,store,key,row,source})};
 async function list(root,name){guard();const s=await root.collection(name).get({source:'server'});guard();check(s.size<=10000,'舊集合筆數超限');return s.docs}
 for(const [r,label] of [[root,'galArchive'],[old,'users']]){
  for(const d of await list(r,'worlds')){const v=d.data();check(v.id===d.id&&valid(v.id),'舊世界觀 ID 不符');if(seen.has(JSON.stringify(['cycles','worlds',v.id])))continue;add('cycles','worlds',v,label)}
  for(const d of await list(r,'cycles')){const m=d.data();check(valid(d.id)&&m.id===d.id&&Number.isSafeInteger(m.partCount)&&m.partCount>0&&m.partCount<=10000,'舊輪迴索引不符');
   if(seen.has(JSON.stringify(['cycles','cycles',d.id])))continue;
   const s=await d.ref.collection('parts').orderBy('index').get({source:'server'});guard();check(s.size===m.partCount,'舊輪迴分段數不符');let total=0;const chunks=s.docs.map((x,i)=>{const p=x.data();check(p.index===i&&typeof p.data==='string','舊輪迴分段索引不符');total+=p.data.length;check(total<=256*1024*1024,'舊輪迴過大');return p.data});
   const v=JSON.parse(chunks.join(''));check(v.id===d.id&&v.world===m.world&&valid(v.world),'舊輪迴正文與索引身分不符');
   const fresh=await d.ref.get({source:'server'});guard();check(fresh.exists&&JSON.stringify(fresh.data())===JSON.stringify(m),'舊輪迴讀取期間已變更');
   add('cycles','cycles',v,label)
  }
 }
 const marks=new Map();for(const d of await list(root,'handoverDeletes')){const v=d.data();check(v.id===d.id&&['thread','entry'].includes(v.kind)&&valid(v.targetId)&&valid(v.worldId)&&date(v.deletedAt)&&v.id===v.kind+':'+v.targetId,'舊交接刪除記錄不符');const {schemaVersion,...row}=v;marks.set(v.id,row);add('handovers','deletes',row,'galArchive')}
 const dead=(kind,id,v)=>{const m=marks.get(kind+':'+id);return !!m&&!(Date.parse(v.updatedAt||v.createdAt||'')>Date.parse(m.deletedAt))};
 const parents=new Map();for(const d of await list(root,'handoverThreads')){const v=d.data();check(v.id===d.id&&valid(v.worldId)&&typeof v.title==='string','舊交接對話身分不符');if(dead('thread',v.id,v)){skips.push('deleted-thread:'+v.id);continue}const {schemaVersion,...row}=v;parents.set(v.id,row);add('handovers','threads',row,'galArchive')}
 function worldFor(v){return parents.get(v.threadId)?.worldId||(v.threadId?.startsWith('__gal-handover-shared-reviews__:')?decodeURIComponent(v.threadId.slice('__gal-handover-shared-reviews__:'.length)):null)}
 for(const d of await list(root,'handoverEntries')){const v=d.data();check(v.id===d.id&&valid(v.threadId)&&['note','review','self-review'].includes(v.kind),'舊交接文字格式不符');if(dead('entry',v.id,v)||dead('thread',v.threadId,v)){skips.push('deleted-entry:'+v.id);continue}check(worldFor(v)===v.worldId,'舊交接文字歸屬不符');const {worldId,schemaVersion,...row}=v;add('handovers','entries',row,'galArchive')}
 for(const d of await list(root,'handoverFiles')){const m=d.data();if(m.status!=='ready'){skips.push('incomplete-file:'+d.id);continue}check(m.id===d.id&&m.kind==='file'&&valid(m.threadId)&&Number.isSafeInteger(m.size)&&m.size>=0&&m.size<=50*1024*1024&&m.chunkSize===128*1024&&m.partCount===Math.ceil(m.size/m.chunkSize),'舊附件索引不符');
  if(dead('entry',m.id,m)||dead('thread',m.threadId,m)){skips.push('deleted-file:'+m.id);continue}check(worldFor(m)===m.worldId,'舊附件歸屬不符');
  const pieces=[];for(let i=0;i<m.partCount;i++){guard();const p=await d.ref.collection('parts').doc(String(i).padStart(6,'0')).get({source:'server'});guard();const v=p.exists?p.data():null,a=v?.data?.toUint8Array?.();check(v?.index===i&&a instanceof Uint8Array&&a.length===Math.min(m.chunkSize,m.size-i*m.chunkSize)&&sha(v.sha256)&&await hash(a)===v.sha256,'舊附件分段驗證失敗');pieces.push(a)}
  const fresh=await d.ref.get({source:'server'});guard();check(fresh.exists&&JSON.stringify(fresh.data())===JSON.stringify(m),'舊附件索引已變更');
  const blob=new Blob(pieces,{type:m.mime||'application/octet-stream'});check(blob.size===m.size,'舊附件長度不符');
  add('handovers','entries',{id:m.id,threadId:m.threadId,kind:'file',name:m.name,mime:m.mime,size:m.size,blob,createdAt:m.createdAt,updatedAt:m.updatedAt,order:Date.parse(m.createdAt)||0},'galArchive')
 }
 return {rows:out,skips};
}
async function preview(args){const {lease}=args,guard=()=>{lease.guard();check(args.currentUid()===lease.uid&&(args.canContinue?.()??true),'帳號已變更或已取消')};const {rows,skips}=await read(args),items=[];
 for(const x of rows){guard();const [old]=await lease.execute(x.zone,[{store:x.store,type:'get',key:x.key}]);guard();const h=(await local.encodeCloudRow(x.zone,x.store,x.row,guard)).hash,existing=old===undefined?null:(await local.encodeCloudRow(x.zone,x.store,old,guard)).hash;items.push({zone:x.zone,store:x.store,key:x.key,source:x.source,hash:h,existing,choice:existing===null?'add':existing===h?'equal':'conflict'})}
 return {items,skips};
}
async function apply(args,plan,{confirmed=false}={}){
 check(confirmed===true,'須確認完整備份');const {lease}=args,guard=()=>{lease.guard();check(args.currentUid()===lease.uid&&(args.canContinue?.()??true),'帳號已變更或已取消')};
 const {rows,skips}=await read(args);const expected=new Map(plan.items.map(x=>[JSON.stringify([x.zone,x.store,x.key]),x]));check(rows.length===expected.size&&JSON.stringify(skips)===JSON.stringify(plan.skips),'舊雲端清冊已變更');
 // Re-verify the entire source list before any local writes.
 for(const x of rows){const p=expected.get(JSON.stringify([x.zone,x.store,x.key]));check(p&&p.source===x.source&&(await local.encodeCloudRow(x.zone,x.store,x.row,guard)).hash===p.hash,'舊雲端原件已變更，重新預覽')}
 let added=0;
 for(const x of rows){guard();const p=expected.get(JSON.stringify([x.zone,x.store,x.key]));if(p.choice!=='add')continue;
  await lease.withCloudRow(async l=>{const g=()=>{guard();l.guard()};g();const [old]=await l.execute(x.zone,[{store:x.store,type:'get',key:x.key}]);g();check(old===undefined,'本機已有資料，拒絕覆寫');
   // Keep legacy deletion evidence; never apply it as a destructive operation.
   await l.execute(x.zone,[{store:x.store,type:'add',value:x.row}]);g();const [saved]=await l.execute(x.zone,[{store:x.store,type:'get',key:x.key}]);check((await local.encodeCloudRow(x.zone,x.store,saved,g)).hash===p.hash,'舊資料補入回讀失敗');g();added++
  })
 }
 return {added,conflicts:plan.items.filter(x=>x.choice==='conflict').length,skipped:skips.length}
}
return Object.freeze({read,preview,apply});
});