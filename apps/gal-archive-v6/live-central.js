(function(root,factory){const n=typeof module==='object'&&module.exports,api=factory(n?require('./v6-core'):root.GalArchiveV6,n?require('./people-core'):root.GalArchiveV6People,n?require('./live-library'):root.GalArchiveV6Live);if(n)module.exports=api;else root.GalArchiveV6LiveCentral=api})(globalThis,function(base,people,live){
'use strict';
const zone='predecessor-raw',catalogKey='personal-catalog-v1',routeKey=id=>'live-route:'+id,imageKey=h=>'live-image:'+h,fileKey=h=>'live-file:'+h,orderKey=id=>'live-reading-order:'+id,check=(v,m)=>{if(!v)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rowRead={store:'raw',type:'all'},cycleRead={store:'cycles',type:'all'};
const isHeart=id=>base.SLOTS.includes(id),scopes=['original','supplement','tea','heart'];
function catalog(rows){const x=rows.find(r=>r.hash===catalogKey&&r.personalCatalog===true);check(x,'請先在歷代前輩記憶館保存私人來源清冊（只需一次）');const m=people.validate(x.manifest,x.heart);check(!m.people.some(p=>isHeart(p.id)),'前輩人物 ID 與聊心裡館位衝突');return {manifest:{...m,people:[...people.displayPeople(m,rows,x.heart),...x.heart.bindings.map(b=>({id:b.slot,name:b.label,role:'heart'}))]},heart:x.heart}}
function metadata(rows){return rows.filter(r=>r.personalCatalog||r.liveRecord||r.liveRoute||r.liveImage||r.liveFile||r.liveReadingOrder||r.personDisplayName||r.localPerson).map(r=>r.liveReadingOrder?{hash:r.hash,generationId:r.generationId,order:r.order,notes:r.notes,updatedAt:r.updatedAt}:r.personDisplayName?{hash:r.hash,personId:r.personId,names:r.names}:r.localPerson?{hash:r.hash,localPerson:true,person:r.person,createdAt:r.createdAt}:r.personalCatalog?{hash:r.hash,manifest:r.manifest,heart:r.heart}:r.liveRoute?{hash:r.hash,route:r.route}:r.liveRecord?{hash:r.hash,personId:r.personId,predecessorId:r.predecessorId,generationId:r.generationId,kind:r.liveKind,size:r.blob?.size}:r.liveFile?{hash:r.hash,fileSha256:r.fileSha256,size:r.blob?.size}:{hash:r.hash,imageSha256:r.imageSha256,mimeType:r.mimeType,size:r.blob?.size}).sort((a,b)=>a.hash.localeCompare(b.hash))}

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
 const original=(p.chain.turns.get(id)||[]).map(e=>{const attachmentSupplements=p.chain.attachmentRecovery?.get(e.hash)||[];return {...e,classificationSupplement:p.chain.effective?.get(e.hash)||null,attachmentSupplements,effectiveAttachments:e.data.request.attachments.map(a=>{const s=attachmentSupplements.find(x=>x.data.attachment.role===a.role&&x.data.attachment.ordinal===a.ordinal);return s?{...s.data.attachment,recoverySha256:s.hash}:a})}}),record=p.readingOrders?.get(id),byHash=new Map(original.map(e=>[e.hash,e]));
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
function effectiveScope(route,sequence){return route?.teaFrom!==undefined&&sequence>=route.teaFrom?'tea':route?.scope||null}
function scopeTurns(p,id,scope){const route=p.routes.get(id);return (p.chain.turns.get(id)||[]).filter(e=>!scope||effectiveScope(route,e.data.sequence)===scope)}
function scopeMatches(p,id,scope){const ts=p.chain.turns.get(id)||[];return !scope|| (ts.length?scopeTurns(p,id,scope).length>0:effectiveScope(p.routes.get(id),1)===scope)}
function validTeaFrom(r,chain){return r.teaFrom===undefined||['original','supplement'].includes(r.scope)&&!isHeart(r.personId)&&Number.isSafeInteger(r.teaFrom)&&r.teaFrom>=1&&r.teaFrom<=(chain.turns.get(r.generationId)?.length||0)+1}
function effectiveCycle(route,sequence){if(!['original','supplement'].includes(effectiveScope(route,sequence)))return null;let id=route?.cycleId||null;for(const b of route?.cycleRanges||[]){if(b.from>sequence)break;id=b.cycleId}return id}
function validRanges(r,chain){return r.cycleRanges===undefined||Array.isArray(r.cycleRanges)&&r.cycleRanges.every((b,i)=>b&&Number.isSafeInteger(b.from)&&b.from>=1&&b.from<=(chain.turns.get(r.generationId)?.length||0)+1&&(i===0||b.from>r.cycleRanges[i-1].from)&&(b.cycleId===null||typeof b.cycleId==='string'&&b.cycleId.length>0))&&['original','supplement'].includes(r.scope)}
function knownRoutes(rows,chain,c){const out=new Map();for(const r of rows.filter(r=>r.liveRoute===true)){const v=r.route,g=chain.generations.get(v?.generationId);check(g&&r.hash===routeKey(v.generationId)&&v.predecessorId===g.data.predecessorId&&c.manifest.people.some(p=>p.id===v.personId)&&scopes.includes(v.scope)&&(isHeart(v.personId)===(v.scope==='heart'))&&(v.scope==='heart'?v.cycleId===null:(v.cycleId===null||typeof v.cycleId==='string')),'本機世代分類不符');check(validRanges(v,chain),'本機輪迴分段不符');check(validTeaFrom(v,chain),'本機退休茶話會分界不符');check(!out.has(v.generationId),'世代分類重複');out.set(v.generationId,v)}return out}
function routePlan({chain,c,existing,routes,choices={},cycleIds=new Set()}){
 const owners=new Map(),out=new Map(),unresolved=[],byIdentity=new Map(),lockedScopes=new Set(),recordOwners=new Map(),successorEligible=new Set();
 for(const e of existing){check(c.manifest.people.some(p=>p.id===e.personId),'既有持續聊天人物已不存在');setUnique(recordOwners,e.data.generationId,e.personId,'既有世代原件人物衝突')}
 for(const r of routes.values()){check(!recordOwners.has(r.generationId)||recordOwners.get(r.generationId)===r.personId,'世代分類與原件人物衝突');check(r.successor===undefined||r.successor===true&&chain.generations.get(r.generationId)?.data.parentGenerationId,'接棒人物證據不符')}
 for(const g of chain.generations.values()){const d=g.data;if(d.parentGenerationId)continue;setUnique(owners,d.predecessorId,recordOwners.get(d.generationId),'既有人物身分衝突');setUnique(owners,d.predecessorId,routes.get(d.generationId)?.personId,'既有世代人物衝突')}
 const priorChats=new Map();for(const g of chain.generations.values()){const r=routes.get(g.data.generationId),id=g.data.reportedChatId;if(r&&id){const old=priorChats.get(id);check(!old||old.personId===r.personId&&old.scope===r.scope,'已保存聊天分類衝突');priorChats.set(id,r)}}
 for(const g of chain.generations.values()){const d=g.data,match=matchChat(g,c)||priorChats.get(d.reportedChatId);if(match&&!d.parentGenerationId)setUnique(owners,d.predecessorId,match.personId,'自記錄 ID 與原始聊天人物衝突');const exact=c.manifest.people.filter(p=>p.id===d.predecessorId||(!p.local&&(p.historicalNames||[p.name]).includes(d.predecessorId)));if(exact.length===1)setUnique(owners,d.predecessorId,exact[0].id,'自記錄 ID 與人物清冊衝突');byIdentity.set(d.predecessorId,true)}
 for(const id of byIdentity.keys()){const chosen=choices.owners&&Object.hasOwn(choices.owners,id)?choices.owners[id]:null;if(chosen){check(c.manifest.people.some(p=>p.id===chosen),'未知人物選擇');setUnique(owners,id,chosen,'不得重新綁定既有人物')}}
 const ordered=[],visiting=new Set(),done=new Set();function visit(id){if(done.has(id))return;check(!visiting.has(id),'世代循環');visiting.add(id);const g=chain.generations.get(id);if(g.data.parentGenerationId)visit(g.data.parentGenerationId);visiting.delete(id);done.add(id);ordered.push(g)}
 for(const id of [...chain.generations.keys()].sort((a,b)=>Date.parse(chain.generations.get(a).data.createdAt)-Date.parse(chain.generations.get(b).data.createdAt)||a.localeCompare(b)))visit(id);
 const knownChats=new Map();for(const g of ordered){const r=routes.get(g.data.generationId),id=g.data.reportedChatId;if(r&&id){const prior=knownChats.get(id);check(!prior||prior.personId===r.personId&&prior.scope===r.scope,'已保存聊天分類衝突');knownChats.set(id,r)}}
 for(const g of ordered){const d=g.data,id=d.generationId,old=routes.get(id),match=matchChat(g,c)||knownChats.get(d.reportedChatId),parent=out.get(d.parentGenerationId),choice=choices.generations?.[id]||{},recordPerson=recordOwners.get(id);
  const basePerson=parent?.personId||owners.get(d.predecessorId)||null,eligible=!!(parent?.personId&&['original','supplement'].includes(parent.scope)&&!d.reportedChatId&&!match&&!isHeart(parent.personId));
  if(eligible&&!old&&!recordPerson)successorEligible.add(id);
  check(!choice.successorPersonId||eligible&&!old&&!recordPerson,'只允許尚未保存且有父世代證據的接棒人物');
  const successor=old?.successor===true||!!choice.successorPersonId,personId=old?.personId||recordPerson||choice.successorPersonId||basePerson;
  if(successor){check(eligible&&personId!==parent.personId&&c.manifest.people.some(p=>p.id===personId&&p.role==='junior'),'獨立接棒必須對應不同的後輩館位');}
  else check(!personId||!basePerson||personId===basePerson,'未核定接棒的人物身分衝突');
  check(!match||!personId||match.personId===personId,'世代人物與聊天來源衝突');check(!old||!match||old.scope===match.scope,'已保存世代與原始聊天分類衝突');
  const inheritedBase=parent&&(!d.reportedChatId||d.reportedChatId===chain.generations.get(d.parentGenerationId)?.data.reportedChatId)?parent.scope:null;
  const anchorSequence=(chain.turns.get(d.parentGenerationId)||[]).find(e=>e.hash===d.parentTurnSha256)?.data.sequence||1,retiredParent=!!(!old&&!successor&&inheritedBase&&parent.teaFrom!==undefined&&effectiveScope(parent,anchorSequence)==='tea'),inherited=retiredParent?'tea':inheritedBase;
  const fixed=old?.scope||match?.scope||(isHeart(personId)?'heart':null);if(fixed)lockedScopes.add(id);
  if(choice.scope){check(scopes.includes(choice.scope),'未知聊天分類');check(!fixed||choice.scope===fixed,'不得改寫已核定聊天分類')}
  const scope=fixed||choice.scope||inherited||null,cycleId=old?old.cycleId:(['tea','heart'].includes(scope)?null:(Object.hasOwn(choice,'cycleId')?choice.cycleId:((inherited&&!successor&&scope!=='tea')?effectiveCycle(parent,(chain.turns.get(d.parentGenerationId)||[]).find(e=>e.hash===d.parentTurnSha256)?.data.sequence||1):null))||null);
  if(choice.cycleId)check(cycleIds.has(choice.cycleId)&&(!old||old.cycleId===choice.cycleId),'輪迴身分不存在或已綁定');
  check(scope!=='heart'||isHeart(personId),'聊心裡必須使用獨立館位');check(!isHeart(personId)||scope==='heart','聊心裡不可混入前輩館');check(!['tea','heart'].includes(scope)||cycleId===null&&!choice.cycleId,'茶話會及聊心裡不能綁定為輪迴正史');
  check(!successor||['original','supplement'].includes(scope),'接棒後輩不可綁定茶話會或聊心裡');
  const needsSuccessor=eligible&&!old&&!recordPerson&&!choice.inheritPerson&&!successor;
  check(!old||choice.teaFrom===undefined||choice.teaFrom===old.teaFrom,'已保存世代請使用退休分段設定');
  const teaFrom=old?old.teaFrom:(retiredParent&&['original','supplement'].includes(scope)?1:choice.teaFrom);
  const r={generationId:id,predecessorId:d.predecessorId,personId:personId||null,scope,cycleId,...(successor?{successor:true}:{}),...(old?.cycleRanges?{cycleRanges:old.cycleRanges}:{}),...(teaFrom!==undefined?{teaFrom}:{})};check(validTeaFrom(r,chain),'退休茶話會起始保存序號不符');out.set(id,r);
  if(personId&&scope&&d.reportedChatId){const prev=knownChats.get(d.reportedChatId);check(!prev||prev.personId===personId&&prev.scope===scope,'同一聊天不可混合分類');knownChats.set(d.reportedChatId,r)}
  if(!personId||!scope||needsSuccessor)unresolved.push({generationId:id,predecessorId:d.predecessorId,personId:personId||null,scope,createdAt:d.createdAt,needsSuccessor});
 }
 return {routes:out,unresolved,ordered,owners,lockedScopes,successorEligible}
}
async function parseFiles(files,guard=()=>{},progress=()=>{}){const entries=[],images=[],documents=[];let i=0;for(const f of files){guard();const name=f.name||'原件',marked=/^[a-f0-9]{64}\.attachment$/.test(name);check(f.size>0,'檔案大小不符：'+name);const bytes=new Uint8Array(await f.arrayBuffer());guard();const mime=marked?null:live.imageType(bytes);
 if(marked){const hash=await base.digest(bytes);check(name===hash+'.attachment','文件檔名與 SHA-256 不符：'+name);documents.push({hash,bytes:bytes.length,blob:new Blob([bytes],{type:'application/octet-stream'})})}
 else if(mime){images.push({hash:await base.digest(bytes),bytes:bytes.length,mime,blob:new Blob([bytes],{type:mime})})}
 else if(/\.json$/i.test(name)){try{entries.push(await live.parse(bytes))}catch(e){throw Error(name+'：'+e.message)}}
 else{documents.push({hash:await base.digest(bytes),bytes:bytes.length,blob:new Blob([bytes],{type:'application/octet-stream'})})}
 guard();progress(++i,files.length)}return {entries,images,documents}}

// Assistant-reported declarations are proposals. Only central intake's
// explicit confirmation can create a cycle or append its verified manager.
function cycleOrdinal(r){
 const s=String(r.title||''),m=s.match(/第\s*([0-9０-９]+)\s*(?:周目|週目|輪迴|輪目|周|週)/);
 if(m)return Number(m[1].replace(/[０-９]/g,x=>String(x.charCodeAt(0)-65296)));
 const z=s.match(/第\s*([零〇一二兩三四五六七八九十百千]+)\s*(?:周目|週目|輪迴|輪目|周|週)/);
 if(z){const digits={'零':0,'〇':0,'一':1,'二':2,'兩':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};let n=0,p=0;for(const x of z[1]){if(Object.hasOwn(digits,x))p=digits[x];else{const unit={'十':10,'百':100,'千':1000}[x];n+=(p||1)*unit;p=0}}return n+p}
 const n=Number(r.number);return Number.isSafeInteger(n)&&n>=1?n:null
}
function managerNames(r){return [...new Set((r.managerNames?.length?r.managerNames:[r.manager||'']).flatMap(x=>String(x).split(/[、，,;；\r\n]+/)).map(x=>x.trim()).filter(Boolean))]}
function declarationPlan({chain,c,cycles,worlds,routes,stored,existing,unresolved}){
 const map=new Map(cycles.map(x=>[x.id,x])),original=new Map(map),known=new Set(['sentinel','adventure','road',...worlds.map(w=>w.id),...cycles.map(x=>x.world)]),seen=new Set(existing.map(e=>e.hash)),changes=new Map(),pending=[],routeUpdates=new Set();
 const priority=d=>d.action==='create'?0:d.action==='join'?1:2;
 const all=chain.cycleDeclarations||[],source=e=>chain.turns.get(e.data.generationId)[e.data.sequence-1].data;
 const cardOrder=(a,b)=>Date.parse(source(a).savedAt)-Date.parse(source(b).savedAt)||a.data.sequence-b.data.sequence||a.hash.localeCompare(b.hash);
 const newest=new Map();for(const e of all.filter(e=>e.data.action==='personality').sort(cardOrder))newest.set(e.data.cycleId,e.hash);
 const declarations=all.filter(e=>!seen.has(e.hash)).sort((a,b)=>priority(a.data)-priority(b.data)||(a.data.action==='personality'?cardOrder(a,b):a.data.sequence-b.data.sequence||a.hash.localeCompare(b.hash)));
 for(const e of declarations){const d=e.data,r=routes.get(d.generationId),person=c.manifest.people.find(x=>x.id===r?.personId);pending.push({hash:e.hash,data:d,personName:person?.name||null});
  if(unresolved.some(x=>x.generationId===d.generationId))continue;
  check(person&&!isHeart(person.id)&&['original','supplement'].includes(effectiveScope(r,d.sequence)),'退休茶話會／聊心裡不得登記輪迴');
  check(known.has(d.worldKey),'輪迴登記世界觀不存在');
  const anchor=chain.turns.get(d.generationId)[d.sequence-1],tag=chain.effective.get(anchor.hash)?.classification||anchor.data.request.classification;check(tag?.cycleId===d.cycleId&&!['archive-only','unclassified'].includes(tag.category),'輪迴登記的有效分類已變更，請重新核對');
  let cycle=map.get(d.cycleId);const proof={action:d.action,generationId:d.generationId,turnSha256:d.turnSha256,personId:person.id,worldKey:d.worldKey,cycleNumber:d.cycleNumber};
  if(d.action==='personality'){
   check(cycle&&cycle.world===d.worldKey&&cycleOrdinal(cycle)===d.cycleNumber&&managerNames(cycle).includes(person.name)&&effectiveCycle(r,d.sequence)===d.cycleId&&tag.category==='pilotMessages'&&tag.story===false,'人格登記只允許本輪已核定副駕駛及明確玩家設定回合');
   const value=anchor.data.request.playerText.slice(...d.rangeUtf16),current=cycle.personality??'',done=cycle.liveCycleDeclarations?.[e.hash],item=pending.at(-1);
   // New declarations need no claimed old value. Preserve existing proofs for retry.
   Object.assign(proof,{rangeUtf16:d.rangeUtf16,previousPersonality:done?done.previousPersonality:current,personality:value});
   item.personality=value;item.previousPersonality=current;
   if(done){check(eq(done,proof),'人格登記回讀衝突');item.alreadyApplied=true;continue}
   // Retain every declaration, without rolling back a newer player card.
   if(newest.get(d.cycleId)!==e.hash){item.superseded=true;continue}
   cycle={...cycle,personality:value,updatedAt:new Date(Math.max(Date.parse(anchor.data.savedAt),(Date.parse(cycle.updatedAt)||0)+1)).toISOString(),liveCycleDeclarations:{...(cycle.liveCycleDeclarations||{}),[e.hash]:proof}};
   map.set(cycle.id,cycle);changes.set(cycle.id,{id:cycle.id,before:original.get(cycle.id)||null,after:cycle});continue
  }
  const already=cycle?.liveCycleDeclarations?.[e.hash];
  if(already){check(eq(already,proof)&&cycle.world===d.worldKey&&cycleOrdinal(cycle)===d.cycleNumber&&managerNames(cycle).includes(person.name),'輪迴登記回讀衝突')}
  else if(d.action==='create'){
   check(!cycle,'輪迴 UUID 已存在；不得覆寫，請使用已存在輪迴登記');
   check(![...map.values()].some(x=>x.world===d.worldKey&&cycleOrdinal(x)===d.cycleNumber),'同世界觀輪迴編號已存在；不得重建');
   const stamp=chain.turns.get(d.generationId)[d.sequence-1].data.savedAt;
   cycle={id:d.cycleId,world:d.worldKey,number:d.cycleNumber,title:'第'+d.cycleNumber+'輪迴',hero:d.hero.trim(),partner:d.partner.trim(),manager:person.name,managerNames:[person.name],opening:'',lore:'',notes:'',noteSections:[],personality:'',easterEggs:'',messages:[],events:[],pilotMessages:[],quizLogs:[],gptEvaluations:[],changeLogs:[],casinoLogs:[],realChatLogs:[],rejectedEvents:[],managers:{quiz:'',changes:''},createdAt:stamp,updatedAt:stamp,liveCycleDeclarations:{[e.hash]:proof}};
   map.set(cycle.id,cycle);changes.set(cycle.id,{id:cycle.id,before:null,after:cycle})
  }else{
   check(cycle&&cycle.world===d.worldKey&&cycleOrdinal(cycle)===d.cycleNumber,'接管輪迴 UUID、世界觀或編號不符');
   const names=managerNames(cycle);if(!names.includes(person.name))names.push(person.name);
   cycle={...cycle,manager:names.join('、'),managerNames:names,updatedAt:new Date(Math.max(Date.parse(chain.turns.get(d.generationId)[d.sequence-1].data.savedAt), (Date.parse(cycle.updatedAt)||0)+1)).toISOString(),liveCycleDeclarations:{...(cycle.liveCycleDeclarations||{}),[e.hash]:proof}};
   map.set(cycle.id,cycle);changes.set(cycle.id,{id:cycle.id,before:original.get(cycle.id)||null,after:cycle})
  }
  const prior=(r.cycleRanges||[]).find(x=>x.from===d.sequence);check(!prior||prior.cycleId===d.cycleId,'輪迴登記與既有分段衝突');
  const next={...r,cycleRanges:[...(r.cycleRanges||[]).filter(x=>x.from!==d.sequence),{from:d.sequence,cycleId:d.cycleId}].sort((a,b)=>a.from-b.from)};
  // An already projected turn must never move to a different cycle.
  for(const t of chain.turns.get(d.generationId)||[])for(const old of cycles)if(old.liveProjection?.[t.hash])check(effectiveCycle(next,t.data.sequence)===old.id,'輪迴登記會改動已收錄回合；請先人工保全與校正');
  routes.set(d.generationId,next);if(stored.has(d.generationId)&&!eq(stored.get(d.generationId),next))routeUpdates.add(d.generationId)
 }
 return {cycles:[...map.values()].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),changes:[...changes.values()],pending,routeUpdates}
}
async function plan(lease,incoming,choices={}){lease.guard();const [rows]=await lease.execute(zone,[rowRead]),[baseCycles,worlds]=await lease.execute('cycles',[cycleRead,{store:'worlds',type:'all'}]);let cycles=baseCycles;lease.guard();let c=catalog(rows);const existing=await savedEntries(rows,()=>lease.guard()),byHash=new Map(existing.map(e=>[e.hash,e]));
 const skip=new Set(choices.skipGenerationIds||[]),excluded=incoming.entries.filter(e=>skip.has(e.data.generationId)),included=incoming.entries.filter(e=>!skip.has(e.data.generationId));
 const omittedRefs=live.attachmentRefs(excluded),omittedDocuments=live.attachmentRefs(excluded,true);
 for(const e of included)if(!byHash.has(e.hash))byHash.set(e.hash,e);const chain=live.verifyChain([...byHash.values()]),stored=knownRoutes(rows,chain,c),cycleIds=new Set(cycles.map(c=>c.id));
 const prior=routePlan({chain,c,existing,routes:stored,choices:{},cycleIds}),newPeople=[];
 const inventory=rows.find(r=>r.hash===catalogKey&&r.personalCatalog===true).manifest;
 for(const [id,proposal] of Object.entries(choices.newPeople||{})){
  if(![...chain.generations.values()].some(g=>g.data.predecessorId===id))continue;
  check(!prior.owners.has(id)&&!choices.owners?.[id],'既有人物身分不可另建新人館位');
  check(proposal&&typeof proposal==='object'&&typeof proposal.createdAt==='string'&&Number.isFinite(Date.parse(proposal.createdAt)),'新人登記格式不符');
  newPeople.push(people.newPersonRecord(inventory,[...rows,...newPeople],c.heart,id,proposal.name,proposal.role,proposal.createdAt))
 }
 for(const [id,proposal] of Object.entries(choices.newSuccessors||{})){
  const g=chain.generations.get(id);if(!g)continue;
  check(g.data.parentGenerationId&&!g.data.reportedChatId&&!stored.has(id)&&!existing.some(e=>e.data.generationId===id)&&choices.generations?.[id]?.successorPersonId===id,'新人接棒必須有未保存的父世代證據');
  check(proposal&&typeof proposal.createdAt==='string'&&Number.isFinite(Date.parse(proposal.createdAt)),'接棒新人登記格式不符');
  newPeople.push(people.newPersonRecord(inventory,[...rows,...newPeople],c.heart,id,proposal.name,'junior',proposal.createdAt))
 }
 if(newPeople.length)c=catalog([...rows,...newPeople]);
 const resolution=routePlan({chain,c,existing,routes:stored,choices,cycleIds});
 const declarations=declarationPlan({chain,c,cycles,worlds,routes:resolution.routes,stored,existing,unresolved:resolution.unresolved});cycles=declarations.cycles;
 for(const route of resolution.routes.values())if(route.teaFrom!==undefined)checkRetirementProjection(chain,cycles,route);
 const references=live.attachmentRefs([...byHash.values()]),docRefs=live.attachmentRefs([...byHash.values()],true);
 const imageRows=new Map();let skippedImages=0;for(const img of incoming.images){const a=references.get(img.hash),omitted=omittedRefs.get(img.hash);if(!a&&omitted&&omitted.bytes===img.bytes&&omitted.mimeType===img.mime){skippedImages++;continue}check(a&&a.bytes===img.bytes&&a.mimeType===img.mime,'圖片未對應已核對回合：'+img.hash);imageRows.set(img.hash,img)}
 const fileRows=new Map();let skippedDocuments=0;for(const doc of incoming.documents||[]){const a=docRefs.get(doc.hash),omitted=omittedDocuments.get(doc.hash);if(!a&&omitted&&omitted.bytes===doc.bytes){skippedDocuments++;continue}check(a&&a.bytes===doc.bytes,'文件未對應已核對回合：'+doc.hash);fileRows.set(doc.hash,doc)}

 // A new recovery reference must have the exact original bytes in this plan or an already verified local blob.
 const priorHashes=new Set(existing.map(e=>e.hash)),verifiedRecoveryBlobs=new Set();
 for(const e of included.filter(e=>e.kind==='attachment'&&!priorHashes.has(e.hash))){
  const a=e.data.attachment,doc=live.isDocument(a),key=doc?fileKey(a.sha256):imageKey(a.sha256);if(verifiedRecoveryBlobs.has(key))continue;
  const old=rows.find(r=>r.hash===key),candidate=(doc?fileRows:imageRows).get(a.sha256);
  if(old){check((doc?old.liveFile===true&&old.fileSha256===a.sha256:old.liveImage===true&&old.imageSha256===a.sha256&&old.mimeType===a.mimeType)&&old.blob instanceof Blob&&old.blob.size===a.bytes&&await base.digest(new Uint8Array(await old.blob.arrayBuffer()))===a.sha256,'歷史附件補件的既有原件回讀不符');lease.guard()}
  else check(candidate&&candidate.bytes===a.bytes,'歷史附件補件缺少實際原件：'+a.sha256);
  verifiedRecoveryBlobs.add(key)
 }
 const counts=new Map();for(const e of included){const r=resolution.routes.get(e.data.generationId);const k=r.generationId;const x=counts.get(k)||{...r,files:0,turns:0};x.files++;if(e.kind==='turn')x.turns++;counts.set(k,x)}
 for(const r of resolution.routes.values())if(!stored.has(r.generationId)&&!counts.has(r.generationId)&&existing.some(e=>e.data.generationId===r.generationId))counts.set(r.generationId,{...r,files:0,turns:0,legacy:true});
 return {c,cycles,baseCycles,worlds,choices:structuredClone(choices),declarations,existing,chain,byHash,stored,newPeople,readingOrders:readingOrders(rows,chain),...resolution,imageRows,fileRows,snapshot:metadata(rows),summary:[...counts.values()],incoming:{entries:included,images:[...imageRows.values()],documents:[...fileRows.values()]},skippedFiles:excluded.length,skippedImages,skippedDocuments}
}
async function commit(lease,p){
 check(p.unresolved.length===0,'請先確認全部未知人物／分類');lease.guard();
 if(p.declarations?.pending.length){
  check(lease.withLiveIntake,'瀏覽器未提供安全輪迴登記鎖');
  return lease.withLiveIntake(async h=>{
   const fresh=await plan(h,p.incoming,p.choices);
   check(eq(fresh.snapshot,p.snapshot)&&eq(fresh.declarations.pending,p.declarations.pending)&&eq(fresh.declarations.changes,p.declarations.changes)&&eq([...fresh.routes],[...p.routes])&&fresh.unresolved.length===0,'輪迴登記預覽後變更，請重新核對');
   const changes=fresh.declarations.changes;
   if(changes.length){
    const out=await h.atomicUpdate('cycles',[cycleRead,{store:'worlds',type:'all'}],([current,worlds])=>{
     check(eq(current,fresh.baseCycles)&&eq(worlds,fresh.worlds),'輪迴或世界觀已變更，取消登記');
     return {writes:changes.map(x=>({store:'cycles',type:x.before?'put':'add',value:x.after})),result:changes.map(x=>x.after)}
    });
    const saved=await h.execute('cycles',changes.map(x=>({store:'cycles',type:'get',key:x.id})));check(eq(saved,out.result),'輪迴登記已寫入但回讀不符，請重新核對')
   }
   // Cross-zone storage cannot transact both databases at once. The exact
   // declaration proof in each cycle makes a partial commit retryable.
   const result=await commitRaw(h,fresh);return {...result,cycleDeclarations:fresh.declarations.pending.length,cyclesCreated:changes.filter(x=>!x.before).length}
  })
 }
 return commitRaw(lease,p)
}
async function commitRaw(lease,p){check(p.unresolved.length===0,'請先確認全部未知人物／分類');lease.guard();const outcome=await lease.atomicUpdate(zone,[rowRead],([rows])=>{check(eq(metadata(rows),p.snapshot),'本機館藏已變更，請重新核對');const byKey=new Map(rows.map(r=>[r.hash,r])),writes=[];let added=0,images=0,routes=0,documents=0;
  for(const person of p.newPeople||[]){check(!byKey.has(person.hash),'新人館位已存在');writes.push({store:'raw',type:'add',value:person})}
  for(const e of p.byHash.values()){const r=p.routes.get(e.data.generationId),old=byKey.get(e.hash);check(r.personId&&r.scope,'世代分類缺失');if(old){check(old.liveRecord===true&&old.personId===r.personId&&old.liveKind===e.kind,'原件已綁定其他用途');continue}writes.push({store:'raw',type:'add',value:{hash:e.hash,liveRecord:true,liveKind:e.kind,personId:r.personId,predecessorId:e.data.predecessorId,generationId:e.data.generationId,blob:e.blob}});added++}
  for(const r of p.routes.values()){const key=routeKey(r.generationId),old=byKey.get(key);if(old){check(old.liveRoute===true,'世代分類鍵衝突');if(eq(old.route,r))continue;check(p.declarations?.routeUpdates.has(r.generationId)&&eq(old.route,p.stored.get(r.generationId)),'世代分類已存在且不符');writes.push({store:'raw',type:'put',value:{hash:key,liveRoute:true,route:r}});routes++;continue}writes.push({store:'raw',type:'add',value:{hash:key,liveRoute:true,route:r}});routes++}
  for(const [hash,img] of p.imageRows){const key=imageKey(hash),old=byKey.get(key);if(old){check(old.liveImage===true&&old.imageSha256===hash&&old.mimeType===img.mime&&old.blob?.size===img.bytes,'既有圖片鍵衝突');continue}writes.push({store:'raw',type:'add',value:{hash:key,liveImage:true,imageSha256:hash,mimeType:img.mime,blob:img.blob}});images++}
  for(const [hash,doc] of p.fileRows){const key=fileKey(hash),old=byKey.get(key);if(old){check(old.liveFile===true&&old.fileSha256===hash&&old.blob?.size===doc.bytes,'既有文件鍵衝突');continue}writes.push({store:'raw',type:'add',value:{hash:key,liveFile:true,fileSha256:hash,blob:doc.blob}});documents++}
  return {writes,result:{added,images,routes,...(p.fileRows.size?{documents}:{}),...(p.newPeople?.length?{people:p.newPeople.length}:{})}}});
 lease.guard();const final=await plan(lease,{entries:[],images:[]});check(final.unresolved.length===0&&[...p.byHash.keys()].every(h=>final.byHash.has(h)),'保存後世代回讀不符');for(const r of p.routes.values())check(eq(final.stored.get(r.generationId),r),'輪迴／世代分類保存後回讀不符');for(const person of p.newPeople||[]){const [r]=await lease.execute(zone,[{store:'raw',type:'get',key:person.hash}]);lease.guard();check(eq(r,person)&&final.c.manifest.people.some(x=>x.id===person.person.id),'新人館位保存後回讀不符')}for(const [hash,img] of p.imageRows){const [r]=await lease.execute(zone,[{store:'raw',type:'get',key:imageKey(hash)}]);lease.guard();check(r?.blob instanceof Blob&&await base.digest(new Uint8Array(await r.blob.arrayBuffer()))===hash,'保存後圖片回讀不符')}for(const [hash,doc] of p.fileRows){const [r]=await lease.execute(zone,[{store:'raw',type:'get',key:fileKey(hash)}]);lease.guard();check(r?.liveFile===true&&r.fileSha256===hash&&r.blob instanceof Blob&&r.blob.size===doc.bytes&&await base.digest(new Uint8Array(await r.blob.arrayBuffer()))===hash,'保存後文件回讀不符')}return outcome.result}
async function read(lease){return plan(lease,{entries:[],images:[]})}
function hasWhif(text){return splitWhif(text).kind!=='plain'}
// Recognize explicit archival substitution markers, not ordinary short or bracketed dialogue.
function summarizedWhifReply(text){
 return /^\[\s*\d{1,2}[:：]\d{2}\s*Gal\s*回覆[：:][\s\S]+\]$/iu.test(text)
 || /^\[\s*\d{1,2}[:：]\d{2}\s*[～〜~－–—-]\s*\d{1,2}[:：]\d{2}\s*的長段[^\]\n]*原文[；;]\s*完整內容如本回使用者輸入[\s\S]*\]$/u.test(text)
}
function splitWhif(text){
 if(typeof text!=='string')return {kind:'plain',parts:[]};
 // Only explicit line-leading speaker markers. A quoted marker inside a code
 // fence is not a new WHIF speaker. Preserve exact offsets in the raw string.
 const markers=[];let fence=null,offset=0;
 for(const line of text.split(/(?<=\n)/u)){
  const f=/^[ \t]*(`{3,}|~{3,})/u.exec(line);
  if(f){if(!fence)fence=f[1][0];else if(fence===f[1][0])fence=null}
  if(!fence&&!f){const m=/^[ \t]*(?:\*\*)?(?:[（(][ \t]*)?(我|他)[ \t]*(?:[）)][ \t]*)?[：:][ \t]*(?:[）)][ \t]*)?(?:\*\*)?[ \t]*/u.exec(line);if(m)markers.push({role:m[1]==='我'?'me':'ai',start:offset,body:offset+m[0].length})}
  offset+=line.length
 }
 const slice=(a,b,role)=>{while(a<b&&/\s/u.test(text[a]))a++;while(b>a&&/\s/u.test(text[b-1]))b--;return {role,text:text.slice(a,b),rangeUtf16:[a,b]}};
 if(!markers.length)return {kind:'plain',parts:[]};
 const parts=markers.map((m,i)=>slice(m.body,markers[i+1]?.start??text.length,m.role)),prefix=slice(0,markers[0].start,'me');
 if(parts.length%2||parts.some((x,i)=>x.role!==(i%2?'ai':'me')||!x.text))return {kind:'ambiguous',parts:[],reason:'角色未成對或正文空白'};
 if(parts.some(x=>x.role==='ai'&&summarizedWhifReply(x.text)))return {kind:'ambiguous',parts:[],reason:'Gal AI 正文為摘要替代標記，原文未保存；整回保留原件，待補證',missingOriginal:true};
 return {kind:'paired',parts,prefix:prefix.text?prefix:null}
}
const projectionKeys=['messages','pilotMessages','quizLogs','casinoLogs','realChatLogs','gptEvaluations','rejectedEvents','easterEggs'];
const liveId=(hash,section,ordinal)=>'live:'+hash+':'+section+':'+ordinal;
const sameText=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.replace(/\r\n?/g,'\n').trim()===b.replace(/\r\n?/g,'\n').trim();
function pairMatches(rows,pair){const out=[];for(let i=0;i+1<rows.length;i++)if(rows[i].role==='me'&&rows[i+1].role==='ai'&&sameText(rows[i].text,pair[0].text)&&sameText(rows[i+1].text,pair[1].text))out.push(i);return out}
function projectionRows(entry,section,parts){
 const d=entry.data,attachments=d.request.attachments||[];
 return parts.map((part,i)=>({id:liveId(entry.hash,section,i),role:part.role,manager:section==='messages'||part.role==='me'?'':entry.personName||entry.route?.personId||d.predecessorId,text:part.text,images:[],sourceKind:section==='messages'?'live-whif-transcript':'live-gpt-transcript',sourceLiveSha256:entry.hash,sourceLiveGenerationId:d.generationId,sourceLiveTurnId:d.turnId,sourceLiveSequence:d.sequence,sourcePartIndex:i,sourceEventId:'live:'+entry.hash+':'+section,sourceLiveRangeUtf16:part.rangeUtf16,sourceLiveField:part.field||'playerText',sourceLiveRole:part.field==='assistantText'?'assistant':'user',sourceLiveReplyState:part.field==='assistantText'?d.replyState:null,sourceLiveSavedAt:d.savedAt,...(tagOf(entry)?{sourceLiveCategory:tagOf(entry).category}:{}),sourceLiveAttachments:structuredClone(attachments.filter(a=>a.role===(part.field==='assistantText'?'assistant':'user'))),...(section==='gptEvaluations'?{author:part.role==='ai'?(entry.personName||d.predecessorId):'',review:'',summary:part.role==='ai'?part.text:'',createdAt:d.savedAt,updatedAt:d.savedAt}:{}),...(section==='rejectedEvents'?{sourceLiveClassification:tagOf(entry)?'assistant-reported-rejection-discussion':'user-confirmed-rejection-discussion'}:{})}))
}
const tagOf=e=>e.classificationSupplement?.classification||e.data.request.classification||null;
function storySplit(e){const tag=tagOf(e),split=splitWhif(e.data.request.playerText);return tag&&!tag.story&&!split.missingOriginal?{kind:'plain',parts:[]}:split}
function tagConflict(e,id){const tag=tagOf(e);return !!(tag?.cycleId&&tag.cycleId!==id)}
function checkRetirementProjection(chain,cycles,route){const hashes=new Set((chain.turns.get(route.generationId)||[]).filter(e=>effectiveScope(route,e.data.sequence)==='tea').map(e=>e.hash));for(const c of cycles){check(!Object.keys(c.liveProjection||{}).some(h=>hashes.has(h))&&!projectionKeys.filter(k=>k!=='easterEggs').some(k=>Array.isArray(c[k])&&c[k].some(row=>hashes.has(row?.sourceLiveSha256)))&&![...hashes].some(h=>typeof c.easterEggs==='string'&&c.easterEggs.includes('【持續聊天彩蛋討論｜'+h+'】')),'退休後已有輪迴收錄，請先保全與人工校正；不會自動刪除正史')}}
function entriesFor(p,cycleId){const out=[];for(const g of p.ordered){const route=p.routes.get(g.data.generationId);if(!route||!['original','supplement'].includes(route.scope))continue;for(const e of readingView(p,route.generationId))if(effectiveCycle(route,e.data.sequence)===cycleId)out.push({...e,route,personName:p.c.manifest.people.find(x=>x.id===route.personId)?.name||route.personId})}return out}
function projectionPlan(p,{cycleIds=null,manual=null}={}){
 const ids=cycleIds?new Set(cycleIds):null,changes=[],issues=[],stats={storyAdded:0,pilotAdded:0,manualAdded:0,reclassified:0,overlap:0,already:0,plain:0,ambiguous:0,unbound:0};
 if(manual){for(const [id,ts] of p.chain.turns)if(ts.some(e=>e.hash===manual.hash&&['tea','heart'].includes(effectiveScope(p.routes.get(id),e.data.sequence))))throw Error('茶話會及聊心裡不可加入輪迴分頁')}
 const owners=new Map();for(const r of p.cycles)for(const [h,v] of Object.entries(r.liveProjection||{})){check(!owners.has(h),'持續聊天投影來源跨輪迴重複');owners.set(h,r.id)}
 for(const g of p.ordered){const route=p.routes.get(g.data.generationId);if(!route||!['original','supplement'].includes(route.scope))continue;for(const e of readingView(p,route.generationId)){if(!['original','supplement'].includes(effectiveScope(route,e.data.sequence)))continue;const id=effectiveCycle(route,e.data.sequence);if(!id||!p.cycles.some(r=>r.id===id)){if(tagOf(e)?.category!=='archive-only'&&(tagOf(e)&&tagOf(e).category!=='unclassified'||storySplit(e).kind!=='plain'))stats.unbound++;continue}if(owners.has(e.hash)&&owners.get(e.hash)!==id)throw Error('已收錄回合與輪迴分段衝突：'+e.hash)}}
 for(const old of p.cycles){if(ids&&!ids.has(old.id))continue;
  const next=structuredClone(old),ledger=structuredClone(old.liveProjection||{}),original=old.messages||[],turns=entriesFor(p,old.id),reports=[];
  // Existing messages are never reordered or overwritten. A matching prior pair
  // can be linked only if unique across both the incoming history and old story.
  const pairs=new Map();for(const e of turns){const s=storySplit(e);if(!tagConflict(e,old.id)&&s.kind==='paired')for(let i=0;i<s.parts.length;i+=2){const k=JSON.stringify(s.parts.slice(i,i+2).map(x=>x.text.replace(/\r\n?/g,'\n').trim()));pairs.set(k,(pairs.get(k)||0)+1)}}
  let lastAnchor=-1;
  const futureAnchor=new Map();
  for(const e of turns){
   const prior=ledger[e.hash];if(prior){const pos=(prior.rows?.messages||[]).map(id=>original.findIndex(x=>x.id===id)).filter(i=>i>=0);if(pos.length)futureAnchor.set(e.hash,[Math.min(...pos),Math.max(...pos)]);continue}
   const s=storySplit(e);if(tagConflict(e,old.id)||s.kind!=='paired')continue;
   const pos=[];let ok=true;for(let i=0;i<s.parts.length;i+=2){const pair=s.parts.slice(i,i+2),k=JSON.stringify(pair.map(x=>x.text.replace(/\r\n?/g,'\n').trim())),hits=pairMatches(original,pair);if(hits.length!==1||pairs.get(k)!==1){ok=false;break}pos.push(hits[0],hits[0]+1)}
   if(ok&&pos.every((n,i)=>!i||n>pos[i-1]))futureAnchor.set(e.hash,[pos[0],pos.at(-1)])
  }
  for(let ti=0;ti<turns.length;ti++){
   const e=turns[ti],d=e.data,tag=tagOf(e),split=storySplit(e),choice=manual?.hash===e.hash?manual.section:null;
   const tagged=tag&&!['archive-only','unclassified'].includes(tag.category)?tag.category:null;
   const auxiliary=tagged||'pilotMessages',selected=choice||tagged;
   if(manual&&manual.hash!==e.hash)continue;
   const force=choice==='messages'&&manual?.forceAppend===true&&split.kind==='paired';
   const issue=reason=>{issues.push({cycleId:old.id,hash:e.hash,generationId:d.generationId,sequence:d.sequence,reason});stats.ambiguous++};
   if(tagConflict(e,old.id)){issue('前輩標記的輪迴 UUID 與本機綁定不同，未收錄或移動');continue}
   if(e.classificationSupplement&&ledger[e.hash]&&ledger[e.hash].classificationRevisionSha256!==e.classificationSupplement.revisionSha256){
    const l=ledger[e.hash],revision=e.classificationSupplement.revisionSha256;check(l.generationId===d.generationId&&l.turnId===d.turnId,'已收錄來源身分衝突');
    const previousTag=l.classification||{category:l.kind==='whif'?'pilotMessages':l.kind,story:l.kind==='whif',cycleId:null};
    if(['category','story','cycleId'].every(k=>previousTag[k]===tag[k])){l.classification=structuredClone(tag);l.classificationRevisionSha256=revision;reports.push({hash:e.hash,sequence:d.sequence,rows:l.rows,linked:0});continue}
    // Never remove story, linked evidence, edited records, or ambiguous rows automatically.
    const from=previousTag.category,to=tag.category,owned=(l.rows?.[from]||[]),allowed=projectionKeys.filter(k=>!['messages','easterEggs'].includes(k));
    if(previousTag.story!==tag.story||!allowed.includes(from)||!allowed.includes(to)||l.pendingSections?.length||Object.keys(l.rows||{}).some(k=>k!=='messages'&&k!==from)){
     issue('分類補件已保存，但既有收錄涉及劇情／彩蛋／待核對或特殊分類，需人工校正；沒有重複寫入');continue
    }
    const src=next[from]||[],dest=next[to]||[],move=owned.map(id=>src.find(x=>x.id===id));
    const splitOld=previousTag.story?splitWhif(d.request.playerText):null;
    const parts=previousTag.story?[...(splitOld.prefix?[splitOld.prefix]:[]),...(d.request.assistantText.trim()?[{role:'ai',text:d.request.assistantText,rangeUtf16:[0,d.request.assistantText.length],field:'assistantText'}]:[])]:[['me','playerText'],['ai','assistantText']].flatMap(([role,field])=>d.request[field].trim()?[{role,field,text:d.request[field],rangeUtf16:[0,d.request[field].length]}]:[]);
    const expectedRows=projectionRows(e,from,parts);
    const safe=move.length===expectedRows.length&&move.every((m,i)=>{const want=expectedRows[i];return m&&m.id===want.id&&m.sourceLiveSha256===e.hash&&m.role===want.role&&m.text===want.text&&m.sourceLiveField===want.sourceLiveField&&eq(m.sourceLiveRangeUtf16,want.sourceLiveRangeUtf16)&&!(m.images||[]).length&&(!m.updatedAt||m.updatedAt===m.sourceLiveSavedAt)&&(!m.summary||m.summary===want.summary)&&(!m.review||m.review===want.review)});
    const additions=projectionRows(e,to,parts);
    if(!safe||from!==to&&additions.some(m=>dest.some(x=>x.id===m.id||x.role===m.role&&sameText(x.text||x.summary,m.text)))){
     issue('分類補件與已收錄紀錄有編輯、附件、連結或重複疑慮；保留原有分頁，等待核對');continue
    }
    if(from!==to){next[from]=src.filter(x=>!owned.includes(x.id));next[to]=[...dest,...additions];delete l.rows[from];l.rows[to]=additions.map(x=>x.id);stats.reclassified+=move.length}
    l.classificationHistory=[...(l.classificationHistory||[]),{classification:previousTag,revisionSha256:l.classificationRevisionSha256||null,rows:structuredClone(move)}];
    l.classification=structuredClone(tag);l.classificationRevisionSha256=revision;l.kind=tag.story?'whif':to;reports.push({hash:e.hash,sequence:d.sequence,rows:l.rows,linked:0});continue
   }
   if(tag?.category==='archive-only'){if(choice)throw Error('此回合標記僅保存原件');continue}
   if(ledger[e.hash]){const l=ledger[e.hash];check(l.generationId===d.generationId&&l.turnId===d.turnId,'已收錄來源身分衝突');if(choice&&manual?.resolvePending){
    check(['link','append'].includes(manual.resolvePending)&&Array.isArray(l.pendingSections)&&l.pendingSections.length,'此回合無待核對分類');
    const history=[];for(const part of l.pendingSections){
     const key=part.section,arr=next[key]||[],field=part.field;check(['playerText','assistantText'].includes(field)&&projectionKeys.includes(key)&&key!=='messages'&&key!=='easterEggs','待核對來源欄位不符');
     const [a,b]=part.rangeUtf16,raw=d.request[field];check(Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&b>a&&b<=raw.length&&Number.isInteger(part.ordinal),'待核對來源範圍不符');
     const m=projectionRows(e,key,[{role:part.role,text:raw.slice(a,b),rangeUtf16:[a,b],field}])[0];m.id=liveId(e.hash,key,part.ordinal);m.sourcePartIndex=part.ordinal;
     const exact=arr.filter(x=>x.role===m.role&&(x.role==='me'||(x.manager||x.author)===m.manager)&&sameText(x.text||x.summary,m.text));
     let id;if(manual.resolvePending==='link'){check(exact.length===1,'無唯一同正文紀錄，不能猜測連結');id=exact[0].id}
     else{check(!arr.some(x=>x.id===m.id),'待核對紀錄 ID 重複');next[key]=[...arr,m];stats.manualAdded++;id=m.id}
     l.rows[key]=[...new Set([...(l.rows[key]||[]),id])];history.push({...part,resolution:manual.resolvePending,targetId:id})
    }
    l.resolvedPending=[...(l.resolvedPending||[]),...history];delete l.pendingSections;reports.push({hash:e.hash,sequence:d.sequence,rows:l.rows,linked:0});continue
   }
   if(choice&&l.kind!==(force?'whif':choice))throw Error('此回合已分類到其他分頁，請勿重複收錄');const anchor=futureAnchor.get(e.hash);if(anchor)lastAnchor=Math.max(lastAnchor,anchor[1]);if(l.pendingSections?.length)issue('此前副駕駛／分類文字與舊館藏可能重複，仍待核對');stats.already++;continue}
   if(choice&& !projectionKeys.includes(choice))throw Error('不支援的手動分類');
   if(split.kind==='ambiguous'||tag?.story&&split.kind!=='paired'){issue(split.reason||'前輩標記含劇情，但我／他未完整成對');continue}
   if(split.kind==='plain'&&!selected){stats.plain++;continue}
   if(choice&&split.kind==='paired'&&!force)throw Error('含劇情的回合請使用自動拆分，不能整回改成其他分類');
   if(choice==='messages'&&!force)throw Error('完整對話必須有明確我／他標記');
   const partsBySection={};
   let linked=[],newStory=[],positions=[],storyBefore=null;
   if(split.kind==='paired'){
    const proposed=projectionRows(e,'messages',split.parts);
    for(let i=0;i<split.parts.length;i+=2){
     const pair=split.parts.slice(i,i+2),k=JSON.stringify(pair.map(x=>x.text.replace(/\r\n?/g,'\n').trim())),hits=force?[]:pairMatches(original,pair);
     if(hits.length>1||hits.length&&pairs.get(k)!==1||hits.length&&original[hits[0]].sourceLiveSha256&&original[hits[0]].sourceLiveSha256!==e.hash){issue('原有劇情存在多重或跨回合相同配對，須人工核對');linked=null;break}
     if(hits.length){const at=hits[0];if(at<lastAnchor||positions.length&&at<=positions.at(-1)){issue('原有對話配對順序衝突');linked=null;break}linked.push(original[at].id,original[at+1].id);positions.push(at,at+1)}
     else{
      // A matching full AI body with a different player is a partial overlap.
      if(!force&&original.some(x=>x.role==='ai'&&sameText(x.text,pair[1].text)||x.role==='ai'&&typeof x.text==='string'&&x.text.replace(/\s+/gu,'')===pair[1].text.replace(/\s+/gu,''))){issue('Gal AI 正文重疊但玩家配對不同');linked=null;break}
      newStory.push(...proposed.slice(i,i+2))
     }
    }
    if(linked===null)continue;
    if(linked.length&&newStory.length){issue('同一回合部分重疊，須核對後再加入');continue}
    const later=turns.slice(ti+1).map(x=>futureAnchor.get(x.hash)).find(Boolean);
    // Existing history may include a later anchor. Do not silently insert a
    // late historical recovery unless the destination is unambiguous.
    if(newStory.length&&later&&!force){if(later[0]===lastAnchor+1)storyBefore=original[later[0]].id;else{issue('歷史補存與現有對話之間有未定位紀錄，須核對位置');continue}}
    if(positions.length){lastAnchor=positions.at(-1);stats.overlap+=linked.length}
    if(newStory.length)partsBySection.messages=newStory;
    const pilot=[...(split.prefix?[split.prefix]:[]),...(d.request.assistantText.trim()?[{role:'ai',text:d.request.assistantText,rangeUtf16:[0,d.request.assistantText.length],field:'assistantText'}]:[])];
    if(pilot.length)partsBySection[auxiliary]=auxiliary==='easterEggs'?pilot:projectionRows(e,auxiliary,pilot)
   }else{
    const parts=[['me','playerText'],['ai','assistantText']].flatMap(([role,field])=>d.request[field].trim()?[{role,field,text:d.request[field],rangeUtf16:[0,d.request[field].length]}]:[]);
    if(!parts.length){issue('回合沒有可分類文字');continue}if(selected==='easterEggs')partsBySection[selected]=parts;else partsBySection[selected]=projectionRows(e,selected,parts)
   }
   const rows={...(linked.length?{messages:linked}:{})};
   const pendingSections=[];
   for(const [key,items] of Object.entries(partsBySection)){
    if(key==='easterEggs'){
     const oldText=next.easterEggs||'',header='【持續聊天彩蛋討論｜'+e.hash+'】',block=header+'\n已指定分類（不自動認定彩蛋成立）\n'+items.map(m=>(m.role==='me'?'皮卡：':'GPT：')+'\n'+m.text).join('\n\n');
     check(typeof oldText==='string','彩蛋欄位格式不符');if(oldText.includes(header))check(oldText.includes(block),'既有彩蛋證據文字不同，請核對');else{next.easterEggs=oldText+(oldText?'\n\n':'')+block;stats.manualAdded++}rows.easterEggs=[header];continue
    }
    const arr=next[key]||[];check(Array.isArray(arr),'輪迴分頁格式不符：'+key);
    if(items.some(m=>arr.some(x=>x.id===m.id)))throw Error('持續聊天穩定 ID 已存在但缺少投影清冊');
    let additions=items,links=[];
    if(key!=='messages'&&!force){
     const reported=p.chain.generations.get(d.generationId)?.data.reportedChatId;
     const keep=[];for(const m of items){
      const exact=arr.filter(x=>x.role===m.role&&(x.role==='me'||(x.manager||x.author)===m.manager)&&sameText(x.text||x.summary,m.text));
      const proven=exact.filter(x=>x.sourceLiveSha256===e.hash&&(x.sourceLiveField===m.sourceLiveField||x.sourceLiveRole===m.sourceLiveRole)||reported&&x.predecessorSource?.chatId===reported);
      if(exact.length===1&&proven.length===1){links.push(proven[0].id);continue}
      if(exact.length){pendingSections.push({section:key,role:m.role,reason:'舊館藏同正文但來源未能唯一確認',rangeUtf16:m.sourceLiveRangeUtf16,field:m.sourceLiveField,ordinal:m.sourcePartIndex});continue}
      keep.push(m)
     }
     additions=keep;
    }
    if(key==='messages'&&storyBefore){const at=arr.findIndex(x=>x.id===storyBefore);check(at>=0,'歷史插入錨點已不存在');next[key]=[...arr.slice(0,at),...additions,...arr.slice(at)]}
    else if(additions.length)next[key]=[...arr,...additions];
    rows[key]=[...links,...additions.map(m=>m.id)];
    if(key==='messages')stats.storyAdded+=additions.length;else if((!choice||force)&&key==='pilotMessages')stats.pilotAdded+=additions.length;else stats.manualAdded+=additions.length
   }
   if(pendingSections.length)issue('部分副駕駛／分類文字與舊館藏可能重複；原件完整保留，未猜測合併');
   ledger[e.hash]={generationId:d.generationId,turnId:d.turnId,sequence:d.sequence,sourceSha256:e.hash,kind:split.kind==='paired'?'whif':selected,rows,...(tag?{classification:structuredClone(tag)}:{}),...(e.classificationSupplement?{classificationRevisionSha256:e.classificationSupplement.revisionSha256}:{}),...(pendingSections.length?{pendingSections}:{})};reports.push({hash:e.hash,sequence:d.sequence,rows,linked:linked.length})
  }
  if(reports.length){next.liveProjection=ledger;changes.push({id:old.id,before:old,after:next,reports})}
 }
 if(manual&&!changes.some(x=>x.reports.some(r=>r.hash===manual.hash))&&!p.cycles.some(r=>r.liveProjection?.[manual.hash]))throw Error('所選回合未綁定輪迴或無法分類');
 return {changes,issues,stats,cycleIds:cycleIds?Array.from(cycleIds):null,manual}
}
async function applyProjection(lease,expected){
 check(lease.withLiveProjection,'瀏覽器未提供安全投影鎖');
 return lease.withLiveProjection(async h=>{
  const p=await read(h),fresh=projectionPlan(p,{cycleIds:expected.cycleIds,manual:expected.manual});
  check(eq(fresh,expected),'持續聊天或輪迴在預覽後變更，請重新核對');
  const changes=fresh.changes;if(!changes.length)return {...fresh.stats,issues:fresh.issues,cycles:0};
  const out=await h.atomicUpdate('cycles',changes.map(x=>({store:'cycles',type:'get',key:x.id})),rows=>{
   const writes=[];for(let i=0;i<changes.length;i++){const c=changes[i];check(eq(rows[i],c.before),'輪迴已變更，取消整批投影');
    const next={...c.after,updatedAt:new Date(Math.max(Date.now(),(Date.parse(c.before.updatedAt)||0)+1)).toISOString()};writes.push({store:'cycles',type:'put',value:next})}
   return {writes,result:writes.map(w=>w.value)}
  });h.guard();const saved=await h.execute('cycles',changes.map(x=>({store:'cycles',type:'get',key:x.id})));check(eq(saved,out.result),'投影已寫入但回讀不符，請保留原件並核對');
  return {...fresh.stats,issues:fresh.issues,cycles:changes.length}
 })
}
async function setCycleFrom(lease,generationId,from,cycleId){
 check(lease.withLiveProjection,'瀏覽器未提供安全投影鎖');
 return lease.withLiveProjection(async h=>{
  const p=await read(h),old=p.stored.get(generationId);check(old&&['original','supplement'].includes(old.scope),'只允許已保存的原始／補充世代');
  check(Number.isSafeInteger(from)&&from>=1&&from<=(p.chain.turns.get(generationId)?.length||0)+1,'起始保存序號不符');
  check(cycleId===null||p.cycles.some(c=>c.id===cycleId),'輪迴不存在');check(cycleId===null||old.teaFrom===undefined||from<old.teaFrom,'退休後茶話會不可綁定輪迴');
  const ranges=[...(old.cycleRanges||[]).filter(x=>x.from<from),{from,cycleId}],route={...old,cycleRanges:ranges};
  for(const e of p.chain.turns.get(generationId)||[])for(const c of p.cycles)if(c.liveProjection?.[e.hash])check(effectiveCycle(route,e.data.sequence)===c.id,'已收錄回合不能直接改綁，請先保全與人工校正');
  await h.atomicUpdate(zone,[rowRead],([rows])=>{check(eq(metadata(rows),p.snapshot),'館藏已變更');return {writes:[{store:'raw',type:'put',value:{hash:routeKey(generationId),liveRoute:true,route}}],result:true}});
  const fresh=await read(h);check(eq(fresh.stored.get(generationId),route),'輪迴分段回讀不符');return fresh
 })
}
async function setTeaFrom(lease,generationId,from){
 check(lease.withLiveProjection,'瀏覽器未提供安全投影鎖');
 return lease.withLiveProjection(async h=>{
  const p=await read(h),old=p.stored.get(generationId);check(old&&['original','supplement'].includes(old.scope),'只允許已保存的原始／補充世代設定退休分界');
  const route={...old,teaFrom:from};check(validTeaFrom(route,p.chain),'退休茶話會起始保存序號不符');checkRetirementProjection(p.chain,p.cycles,route);
  await h.atomicUpdate(zone,[rowRead],([rows])=>{check(eq(metadata(rows),p.snapshot),'館藏已變更');return {writes:[{store:'raw',type:'put',value:{hash:routeKey(generationId),liveRoute:true,route}}],result:true}});
  const fresh=await read(h);check(eq(fresh.stored.get(generationId),route),'退休茶話會分界回讀不符');return fresh
 })
}
async function cycleEvidence(lease,cycleId){lease.guard();const [keys]=await lease.execute(zone,[{store:'raw',type:'keys'}]);lease.guard();const routeKeys=keys.filter(k=>typeof k==='string'&&k.startsWith('live-route:'));if(!routeKeys.length)return [];const routes=await lease.execute(zone,routeKeys.map(key=>({store:'raw',type:'get',key})));lease.guard();if(!routes.some(r=>r?.liveRoute===true&&(r.route?.cycleId===cycleId||r.route?.cycleRanges?.some(b=>b.cycleId===cycleId))))return [];
 const p=await read(lease),out=[];for(const g of p.ordered){const r=p.routes.get(g.data.generationId);if(!r||!['original','supplement'].includes(r.scope))continue;for(const e of readingView(p,r.generationId))if(effectiveCycle(r,e.data.sequence)===cycleId)out.push({...e,route:{...r,cycleId},personName:p.c.manifest.people.find(x=>x.id===r.personId)?.name||r.personId})}return out
}
// Read-only attachment view: use the original turn plus independently verified
// recovery references, never the stale copy embedded in projected text rows.
const attachmentSections=new Set(['pilotMessages','quizLogs','gptEvaluations','casinoLogs','realChatLogs','rejectedEvents','easterEggs']);
function sectionAttachmentGroups(cycle,entries,section){
 if(!attachmentSections.has(section))return [];
 const out=[],seen=new Set();
 for(const e of entries){
  const d=e.data,l=cycle.liveProjection?.[e.hash];
  if(seen.has(e.hash)||!l||l.sourceSha256!==e.hash||l.generationId!==d.generationId||l.turnId!==d.turnId||l.sequence!==d.sequence||!['original','supplement'].includes(effectiveScope(e.route,d.sequence))||effectiveCycle(e.route,d.sequence)!==cycle.id)continue;
  const ids=l.rows?.[section];if(!Array.isArray(ids)||!ids.length)continue;
  const rows=section==='easterEggs'?[]:(cycle[section]||[]).filter(r=>ids.includes(r.id));
  if(section==='easterEggs'){if(!ids.includes('【持續聊天彩蛋討論｜'+e.hash+'】')||typeof cycle.easterEggs!=='string'||!cycle.easterEggs.includes('【持續聊天彩蛋討論｜'+e.hash+'】'))continue}
  else if(!rows.length)continue;
  seen.add(e.hash);
  for(const role of ['user','assistant']){
   const attachments=(e.effectiveAttachments||d.request.attachments||[]).filter(a=>a.role===role);
   if(!attachments.length)continue;
   const field=role==='user'?'playerText':'assistantText',rowRole=role==='user'?'me':'ai';
   // A linked or deleted text row may not carry the source field. Keep the
   // original attachment in a separately labelled source panel in that case.
   const owned=rows.filter(r=>r.sourceLiveSha256===e.hash&&r.sourceLiveGenerationId===d.generationId&&r.sourceLiveTurnId===d.turnId&&r.sourceLiveField===field&&r.sourceLiveRole===role&&r.role===rowRole);
   out.push({hash:e.hash,generationId:d.generationId,turnId:d.turnId,sequence:d.sequence,role,rowId:owned.length===1?owned[0].id:null,attachments})
  }
 }
 return out
}
return Object.freeze({sectionAttachmentGroups,parseFiles,plan,commit,read,routePlan,routeKey,orderKey,readingView,editReadingOrder,cycleEvidence,hasWhif,splitWhif,storySplit,tagOf,effectiveScope,scopeTurns,scopeMatches,effectiveCycle,projectionPlan,applyProjection,setCycleFrom,setTeaFrom});
});
