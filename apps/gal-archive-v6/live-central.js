(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-core'):root.GalArchiveV6,n?require('./people-core'):root.GalArchiveV6People,n?require('./live-library'):root.GalArchiveV6Live);if(n)module.exports=api;else root.GalArchiveV6LiveCentral=api})(globalThis,function(base,people,live){
'use strict';
const zone='predecessor-raw',catalogKey='personal-catalog-v1',routeKey=id=>'live-route:'+id,imageKey=h=>'live-image:'+h,fileKey=h=>'live-file:'+h,orderKey=id=>'live-reading-order:'+id,check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rowRead={store:'raw',type:'all'},cycleRead={store:'cycles',type:'all'};
const isHeart=id=>base.SLOTS.includes(id),scopes=['original','supplement','tea','heart'];
function catalog(rows){const x=rows.find(r=>r.hash===catalogKey&&r.personalCatalog===true);check(x,'請先在歷代前輩記憶館保存私人來源清冊（只需一次）');const m=people.validate(x.manifest,x.heart);check(!m.people.some(p=>isHeart(p.id)),'前輩人物 ID 與聊心裡館位衝突');return {manifest:{...m,people:[...people.displayPeople(m,rows,x.heart),...x.heart.bindings.map(b=>({id:b.slot,name:b.label,role:'heart'}))]},heart:x.heart}}
function metadata(rows){return rows.filter(r=>r.personalCatalog||r.liveRecord||r.liveRoute||r.liveImage||r.liveFile||r.liveReadingOrder||r.personDisplayName).map(r=>r.liveReadingOrder?{hash:r.hash,generationId:r.generationId,order:r.order,notes:r.notes,updatedAt:r.updatedAt}:r.personDisplayName?{hash:r.hash,personId:r.personId,names:r.names}:r.personalCatalog?{hash:r.hash,manifest:r.manifest,heart:r.heart}:r.liveRoute?{hash:r.hash,route:r.route}:r.liveRecord?{hash:r.hash,personId:r.personId,predecessorId:r.predecessorId,generationId:r.generationId,kind:r.liveKind,size:r.blob?.size}:r.liveFile?{hash:r.hash,fileSha256:r.fileSha256,size:r.blob?.size}:{hash:r.hash,imageSha256:r.imageSha256,mimeType:r.mimeType,size:r.blob?.size}).sort((a,b)=>a.hash.localeCompare(b.hash))}

// Reading order is a separate, account-scoped projection; the immutable chain always uses sequence.
function readingOrders(rows,chain){
 const out=new Map();
 for(const r of rows.filter(x=>x.liveReadingOrder===true)){
  const turns=chain.turns.get(r.generationId)||[],hashes=new Set(turns.map(e=>e.hash));
  check(chain.generations.has(r.generationId)&&r.hash===orderKey(r.generationId)&&!out.has(r.generationId)&&Array.isArray(r.order)&&r.order.length>0&&new Set(r.order).size===r.order.length&&r.order.every(h=>hashes.has(h))&&r.notes&&typeof r.notes==='object'&&!Array.isArray(r.notes)&&Object.entries(r.notes).every(([h,n])=>hashes.has(h)&&typeof n==='string'&&n.trim()&&n.length<=512),'歷史閱讀順序資料不符');
  out.set(r.generationId,r);
 }
 return out;
}
function readingView(p,id,mode='history'){
 const original=p.chain.turns.get(id)||[],record=p.readingOrders?.get(id),byHash=new Map(original.map(e=>[e.hash,e]));
 if(mode==='saved')return original.map(e=>({...e,historyNote:record?.notes?.[e.hash]||e.data.request.historicalPosition?.reason||null}));
 const order=record?[...record.order]:[],notes={...(record?.notes||{})},covered=new Set(order);
 for(const e of original){
  if(covered.has(e.hash))continue;
  const hint=e.data.request.historicalPosition;
  if(hint){
   const before=hint.beforeTurnSha256,after=hint.afterTurnSha256,b=before===null?order.length:order.indexOf(before),a=after===null?-1:order.indexOf(after);
   const valid=(before===null||b>=0)&&(after===null||a>=0)&&b===a+1;
   if(valid)order.splice(b,0,e.hash);else order.push(e.hash);
   notes[e.hash]=hint.reason+(valid?'（自記錄位置，尚未由使用者核定）':'（補存位置未能對應，請手動調整）');
  }else order.push(e.hash);
  covered.add(e.hash)
 }
 return order.map(h=>({...byHash.get(h),historyNote:notes[h]||byHash.get(h).data.request.historicalPosition?.reason||null}));
}
async function editReadingOrder(lease,p,id,hash,position,note){
 lease.guard();check(p.routes.get(id)?.personId&&p.stored.has(id),'請先保存此世代分類');
 const view=readingView(p,id),old=p.readingOrders.get(id);check(view.some(e=>e.hash===hash)&&Number.isSafeInteger(position)&&position>=1&&position<=view.length,'閱讀位置不符');
 check(typeof note==='string'&&note.length<=512,'補存備註過長');
 const order=view.map(e=>e.hash).filter(h=>h!==hash);order.splice(position-1,0,hash);
 const notes={...(old?.notes||{})};for(const e of view)if(e.hash!==hash&&e.historyNote&&!Object.hasOwn(notes,e.hash))notes[e.hash]=e.historyNote.slice(0,512);if(note.trim())notes[hash]=note.trim();else delete notes[hash];
 const row={hash:orderKey(id),liveReadingOrder:true,generationId:id,order,notes,updatedAt:new Date().toISOString()};
 await lease.atomicUpdate(zone,[rowRead],([rows])=>{check(eq(metadata(rows),p.snapshot),'本機館藏已變更，請重新讀取後再調整');const prior=rows.find(r=>r.hash===row.hash);check(!prior||prior.liveReadingOrder===true,'閱讀順序紀錄鍵衝突');return {writes:[{store:'raw',type:prior?'put':'add',value:row}],result:true}});
 lease.guard();const fresh=await read(lease);check(eq(fresh.readingOrders.get(id),row),'閱讀順序保存後回讀不符');return fresh;
}
async function savedEntries(rows,guard){const out=[];for(const r of rows.filter(r=>r.liveRecord===true)){check(r.blob instanceof Blob,'本機持續聊天原件缺失');const e=await live.parse(new Uint8Array(await r.blob.arrayBuffer()));guard();check(r.hash===e.hash&&r.liveKind===e.kind&&r.predecessorId===e.data.predecessorId&&r.generationId===e.data.generationId,'本機持續聊天索引不符');out.push({...e,personId:r.personId})}return out}
function matchChat(g,c){const id=g.data.reportedChatId;if(id==null||id==='')return null;check(typeof id==='string','自記錄聊天 ID 不符');const privateBinding=c.heart.bindings.find(b=>b.chatId===id);if(privateBinding)return {personId:privateBinding.slot,scope:'heart'};const entries=c.manifest.entries.filter(e=>e.chatId===id);if(!entries.length)return null;const first=entries[0];check(entries.every(e=>e.personId===first.personId&&e.kind===first.kind),'聊天來源身分衝突');return {personId:first.personId,scope:first.kind==='tea'?'tea':first.kind==='supplement'?'supplement':'original'}}
function setUnique(map,key,value,message){if(value==null)return;check(!map.has(key)||map.get(key)===value,message);map.set(key,value)}
function knownRoutes(rows,chain,c){const out=new Map();for(const r of rows.filter(r=>r.liveRoute===true)){const v=r.route,g=chain.generations.get(v?.generationId);check(g&&r.hash===routeKey(v.generationId)&&v.predecessorId===g.data.predecessorId&&c.manifest.people.some(p=>p.id===v.personId)&&scopes.includes(v.scope)&&(isHeart(v.personId)===(v.scope==='heart'))&&(v.scope==='heart'?v.cycleId===null:(v.cycleId===null||typeof v.cycleId==='string')),'本機世代分類不符');check(!out.has(v.generationId),'世代分類重複');out.set(v.generationId,v)}return out}
function routePlan({chain,c,existing,routes,choices={},cycleIds=new Set()}){
 const owners=new Map(),out=new Map(),unresolved=[],byIdentity=new Map(),lockedScopes=new Set();
 for(const e of existing){check(c.manifest.people.some(p=>p.id===e.personId),'既有持續聊天人物已不存在');setUnique(owners,e.data.predecessorId,e.personId,'既有人物身分衝突')}
 for(const r of routes.values())setUnique(owners,r.predecessorId,r.personId,'既有世代人物衝突');
 const priorChats=new Map();for(const g of chain.generations.values()){const r=routes.get(g.data.generationId),id=g.data.reportedChatId;if(r&&id){const old=priorChats.get(id);check(!old||old.personId===r.personId&&old.scope===r.scope,'已保存聊天分類衝突');priorChats.set(id,r)}}
 for(const g of chain.generations.values()){const d=g.data,match=matchChat(g,c)||priorChats.get(d.reportedChatId);if(match)setUnique(owners,d.predecessorId,match.personId,'自記錄 ID 與原始聊天人物衝突');const exact=c.manifest.people.filter(p=>p.id===d.predecessorId||(p.historicalNames||[p.name]).includes(d.predecessorId));if(exact.length===1)setUnique(owners,d.predecessorId,exact[0].id,'自記錄 ID 與人物清冊衝突');byIdentity.set(d.predecessorId,true)}
 for(const id of byIdentity.keys()){const chosen=choices.owners&&Object.hasOwn(choices.owners,id)?choices.owners[id]:null;if(chosen){check(c.manifest.people.some(p=>p.id===chosen),'未知人物選擇');setUnique(owners,id,chosen,'不得重新綁定既有人物')}}
 const ordered=[],visiting=new Set(),done=new Set();function visit(id){if(done.has(id))return;check(!visiting.has(id),'世代循環');visiting.add(id);const g=chain.generations.get(id);if(g.data.parentGenerationId)visit(g.data.parentGenerationId);visiting.delete(id);done.add(id);ordered.push(g)}
 for(const id of [...chain.generations.keys()].sort((a,b)=>Date.parse(chain.generations.get(a).data.createdAt)-Date.parse(chain.generations.get(b).data.createdAt)||a.localeCompare(b)))visit(id);
 const knownChats=new Map();for(const g of ordered){const r=routes.get(g.data.generationId),id=g.data.reportedChatId;if(r&&id){const prior=knownChats.get(id);check(!prior||prior.personId===r.personId&&prior.scope===r.scope,'已保存聊天分類衝突');knownChats.set(id,r)}}
 for(const g of ordered){const d=g.data,id=d.generationId,personId=owners.get(d.predecessorId),old=routes.get(id),match=matchChat(g,c)||knownChats.get(d.reportedChatId),parent=out.get(d.parentGenerationId),choice=choices.generations?.[id]||{};
  check(!match||!personId||match.personId===personId,'世代人物與聊天來源衝突');check(!old||!match||old.scope===match.scope,'已保存世代與原始聊天分類衝突');
  const inherited=parent&&(!d.reportedChatId||d.reportedChatId===chain.generations.get(d.parentGenerationId)?.data.reportedChatId)?parent.scope:null;
  const fixed=old?.scope||match?.scope||(isHeart(personId)?'heart':null);if(fixed)lockedScopes.add(id);
  if(choice.scope){check(scopes.includes(choice.scope),'未知聊天分類');check(!fixed||choice.scope===fixed,'不得改寫已核定聊天分類')}
  const scope=fixed||choice.scope||inherited||null,cycleId=old?old.cycleId:(['tea','heart'].includes(scope)?null:(Object.hasOwn(choice,'cycleId')?choice.cycleId:((inherited&&scope!=='tea')?parent?.cycleId:null))||null);
  if(choice.cycleId)check(cycleIds.has(choice.cycleId)&&(!old||old.cycleId===choice.cycleId),'輪迴身分不存在或已綁定');
  check(scope!=='heart'||isHeart(personId),'聊心裡必須使用獨立館位');check(!isHeart(personId)||scope==='heart','聊心裡不可混入前輩館');check(!['tea','heart'].includes(scope)||cycleId===null&&!choice.cycleId,'茶話會及聊心裡不能綁定為輪迴正史');
  const r={generationId:id,predecessorId:d.predecessorId,personId:personId||null,scope,cycleId};out.set(id,r);
  if(personId&&scope&&d.reportedChatId){const prev=knownChats.get(d.reportedChatId);check(!prev||prev.personId===personId&&prev.scope===scope,'同一聊天不可混合分類');knownChats.set(d.reportedChatId,r)}
  if(!personId||!scope)unresolved.push({generationId:id,predecessorId:d.predecessorId,personId:personId||null,scope,createdAt:d.createdAt});
 }
 return {routes:out,unresolved,ordered,owners,lockedScopes}
}
async function parseFiles(files,guard=()=>{},progress=()=>{}){const entries=[],images=[],documents=[];let i=0;for(const f of files){guard();const name=f.name||'原件',marked=/^[a-f0-9]{64}\.attachment$/.test(name);check(f.size>0&&f.size<=live.MAX_DOCUMENT,'檔案大小不符：'+name);const bytes=new Uint8Array(await f.arrayBuffer());guard();const mime=marked?null:live.imageType(bytes);
 if(marked){const hash=await base.digest(bytes);check(name===hash+'.attachment','文件檔名與 SHA-256 不符：'+name);documents.push({hash,bytes:bytes.length,blob:new Blob([bytes],{type:'application/octet-stream'})})}
 else if(mime){check(bytes.length<=live.MAX_IMAGE,'圖片大小不符：'+name);images.push({hash:await base.digest(bytes),bytes:bytes.length,mime,blob:new Blob([bytes],{type:mime})})}
 else if(/\.json$/i.test(name)){try{entries.push(await live.parse(bytes))}catch(e){throw Error(name+'：'+e.message)}}
 else{documents.push({hash:await base.digest(bytes),bytes:bytes.length,blob:new Blob([bytes],{type:'application/octet-stream'})})}
 guard();progress(++i,files.length)}return {entries,images,documents}}

async function plan(lease,incoming,choices={}){lease.guard();const [rows]=await lease.execute(zone,[rowRead]),[cycles]=await lease.execute('cycles',[cycleRead]);lease.guard();const c=catalog(rows),existing=await savedEntries(rows,()=>lease.guard()),byHash=new Map(existing.map(e=>[e.hash,e]));
 const skip=new Set(choices.skipGenerationIds||[]),excluded=incoming.entries.filter(e=>skip.has(e.data.generationId)),included=incoming.entries.filter(e=>!skip.has(e.data.generationId));
 const omittedRefs=live.attachmentRefs(excluded),omittedDocuments=live.attachmentRefs(excluded,true);
 for(const e of included)if(!byHash.has(e.hash))byHash.set(e.hash,e);const chain=live.verifyChain([...byHash.values()]),stored=knownRoutes(rows,chain,c),resolution=routePlan({chain,c,existing,routes:stored,choices,cycleIds:new Set(cycles.map(c=>c.id))});
 const references=live.attachmentRefs([...byHash.values()]),docRefs=live.attachmentRefs([...byHash.values()],true);
 const imageRows=new Map();let skippedImages=0;for(const img of incoming.images){const a=references.get(img.hash),omitted=omittedRefs.get(img.hash);if(!a&&omitted&&omitted.bytes===img.bytes&&omitted.mimeType===img.mime){skippedImages++;continue}check(a&&a.bytes===img.bytes&&a.mimeType===img.mime,'圖片未對應已核對回合：'+img.hash);imageRows.set(img.hash,img)}
 const fileRows=new Map();let skippedDocuments=0;for(const doc of incoming.documents||[]){const a=docRefs.get(doc.hash),omitted=omittedDocuments.get(doc.hash);if(!a&&omitted&&omitted.bytes===doc.bytes){skippedDocuments++;continue}check(a&&a.bytes===doc.bytes,'文件未對應已核對回合：'+doc.hash);fileRows.set(doc.hash,doc)}

 const counts=new Map();for(const e of included){const r=resolution.routes.get(e.data.generationId);const k=r.generationId;const x=counts.get(k)||{...r,files:0,turns:0};x.files++;if(e.kind==='turn')x.turns++;counts.set(k,x)}
 for(const r of resolution.routes.values())if(!stored.has(r.generationId)&&!counts.has(r.generationId)&&existing.some(e=>e.data.generationId===r.generationId))counts.set(r.generationId,{...r,files:0,turns:0,legacy:true});
 return {c,cycles,existing,chain,byHash,stored,readingOrders:readingOrders(rows,chain),...resolution,imageRows,fileRows,snapshot:metadata(rows),summary:[...counts.values()],incoming:{entries:included,images:[...imageRows.values()],documents:[...fileRows.values()]},skippedFiles:excluded.length,skippedImages,skippedDocuments}
}
async function commit(lease,p){check(p.unresolved.length===0,'請先確認全部未知人物／分類');lease.guard();const outcome=await lease.atomicUpdate(zone,[rowRead],([rows])=>{check(eq(metadata(rows),p.snapshot),'本機館藏已變更，請重新核對');const byKey=new Map(rows.map(r=>[r.hash,r])),writes=[];let added=0,images=0,routes=0,documents=0;
  for(const e of p.byHash.values()){const r=p.routes.get(e.data.generationId),old=byKey.get(e.hash);check(r.personId&&r.scope,'世代分類缺失');if(old){check(old.liveRecord===true&&old.personId===r.personId&&old.liveKind===e.kind,'原件已綁定其他用途');continue}writes.push({store:'raw',type:'add',value:{hash:e.hash,liveRecord:true,liveKind:e.kind,personId:r.personId,predecessorId:e.data.predecessorId,generationId:e.data.generationId,blob:e.blob}});added++}
  for(const r of p.routes.values()){const key=routeKey(r.generationId),old=byKey.get(key);if(old){check(old.liveRoute===true&&eq(old.route,r),'世代分類已存在且不符');continue}writes.push({store:'raw',type:'add',value:{hash:key,liveRoute:true,route:r}});routes++}
  for(const [hash,img] of p.imageRows){const key=imageKey(hash),old=byKey.get(key);if(old){check(old.liveImage===true&&old.imageSha256===hash&&old.mimeType===img.mime&&old.blob?.size===img.bytes,'既有圖片鍵衝突');continue}writes.push({store:'raw',type:'add',value:{hash:key,liveImage:true,imageSha256:hash,mimeType:img.mime,blob:img.blob}});images++}
  for(const [hash,doc] of p.fileRows){const key=fileKey(hash),old=byKey.get(key);if(old){check(old.liveFile===true&&old.fileSha256===hash&&old.blob?.size===doc.bytes,'既有文件鍵衝突');continue}writes.push({store:'raw',type:'add',value:{hash:key,liveFile:true,fileSha256:hash,blob:doc.blob}});documents++}
  return {writes,result:{added,images,routes,...(p.fileRows.size?{documents}:{})}}});
 lease.guard();const final=await plan(lease,{entries:[],images:[]});check(final.unresolved.length===0&&[...p.byHash.keys()].every(h=>final.byHash.has(h)),'保存後世代回讀不符');for(const [hash,img] of p.imageRows){const [r]=await lease.execute(zone,[{store:'raw',type:'get',key:imageKey(hash)}]);lease.guard();check(r?.blob instanceof Blob&&await base.digest(new Uint8Array(await r.blob.arrayBuffer()))===hash,'保存後圖片回讀不符')}for(const [hash,doc] of p.fileRows){const [r]=await lease.execute(zone,[{store:'raw',type:'get',key:fileKey(hash)}]);lease.guard();check(r?.liveFile===true&&r.fileSha256===hash&&r.blob instanceof Blob&&r.blob.size===doc.bytes&&await base.digest(new Uint8Array(await r.blob.arrayBuffer()))===hash,'保存後文件回讀不符')}return outcome.result}
async function read(lease){return plan(lease,{entries:[],images:[]})}
function hasWhif(text){return typeof text==='string'&&/(?:^|\n)\s*(?:我|他)[：:]/u.test(text)}
async function cycleEvidence(lease,cycleId){lease.guard();const [keys]=await lease.execute(zone,[{store:'raw',type:'keys'}]);lease.guard();const routeKeys=keys.filter(k=>typeof k==='string'&&k.startsWith('live-route:'));if(!routeKeys.length)return [];const routes=await lease.execute(zone,routeKeys.map(key=>({store:'raw',type:'get',key})));lease.guard();if(!routes.some(r=>r?.liveRoute===true&&r.route?.cycleId===cycleId))return [];
 const p=await read(lease),out=[];for(const g of p.ordered){const r=p.routes.get(g.data.generationId);if(r?.cycleId!==cycleId||!['original','supplement'].includes(r.scope))continue;for(const e of readingView(p,r.generationId))out.push({...e,route:r,personName:p.c.manifest.people.find(x=>x.id===r.personId)?.name||r.personId})}return out
}
return Object.freeze({parseFiles,plan,commit,read,routePlan,routeKey,orderKey,readingView,editReadingOrder,cycleEvidence,hasWhif});
});
