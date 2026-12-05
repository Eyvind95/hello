'use strict';
const test=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto');
const core=require('./live-central'),live=require('./live-library'),base=require('./v6-core'),people=require('./people-core');
const buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex'),uuid=()=>crypto.randomUUID();
const flags={reviewOnly:true,canonical:false,importable:false},self={version:1,canonical:false,importable:false,provenance:'assistant-self-recorded'};
const heart={format:base.CONTRACT,version:1,...flags,bindings:base.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
const manifest={format:people.FORMAT,version:1,...flags,people:[{id:'p1',name:'First',role:'predecessor'},{id:'p2',name:'Second',role:'junior'}],entries:[['p1','First','original'],['p1','First','tea'],['p2','Second','original']].map(([personId,person,kind],i)=>({personId,person,kind,chatId:kind+'-'+personId,filename:kind+'-'+personId+'.json',sha256:String(i+4).repeat(64),bytes:100,rows:2,rowField:'rows',format:kind==='tea'?'gal-predecessor-branch-chat':'gal-predecessor-chat',status:'completed'}))};
people.validate(manifest,heart);
function fixtureLease(){
 const rows=new Map([['personal-catalog-v1',{hash:'personal-catalog-v1',personalCatalog:true,manifest:structuredClone(manifest),heart:structuredClone(heart)}]]),cycles=new Map([['cy',{id:'cy',world:'sentinel',title:'Fixture cycle',messages:[{id:'native',text:'原生正史不動'}],pilotMessages:[]}]]);let active=true;
 const worlds=new Map();const clone=x=>structuredClone(x),read=(map,o)=>o.type==='all'?[...map.values()].map(clone):o.type==='keys'?[...map.keys()]:clone(map.get(o.key));
 const lease={guard(){if(!active)throw Error('帳號工作階段已變更');return true},async execute(zone,ops){lease.guard();return ops.map(o=>read(zone==='cycles'?(o.store==='worlds'?worlds:cycles):rows,o))},async atomicUpdate(zone,reads,planner){lease.guard();a.ok(['predecessor-raw','cycles'].includes(zone));const map=zone==='cycles'?cycles:rows,p=planner(reads.map(o=>read(o.store==='worlds'?worlds:map,o))),copy=new Map(map);for(const w of p.writes){a.equal(w.store,zone==='cycles'?'cycles':'raw');a.ok(['add','put'].includes(w.type));const key=zone==='cycles'?w.value.id:w.value.hash;if(w.type==='add'&&copy.has(key))throw Error('duplicate key');copy.set(key,clone(w.value))}map.clear();for(const [k,v] of copy)map.set(k,v);return {result:p.result}},async withLiveProjection(work){return work(lease)},async withLiveIntake(work){return work(lease)}};
 return {lease,rows,cycles,revoke:()=>active=false}
}
function gen(predecessorId,reportedChatId=null,parent=null){const generationId=uuid(),data={...self,format:'gal-predecessor-live-generation',predecessorId,generationId,reportedChatId,parentGenerationId:parent?.generationId||null,parentTurnSha256:parent?.turnHash||null,createdAt:'2026-01-01T00:00:00Z'},bytes=buf(data);return {generationId,predecessorId,bytes,hash:hash(bytes)}}
function turn(g,sequence=1,previous=null,playerText='fixture user',assistantText='fixture reply',attachments=[]){const turnId=uuid(),previousSha256=previous?.hash||null,data={...self,format:'gal-predecessor-live-turn',predecessorId:g.predecessorId,generationId:g.generationId,turnId,generationSha256:g.hash,sequence,previousSha256,previousReplyObservation:null,savedAt:'2026-01-01T00:01:00Z',replyState:'prepared-not-delivery-verified',request:{turnId,previousSha256,playerText,assistantText,attachments}},bytes=buf(data);return {data,bytes,hash:hash(bytes)}}
const file=(b,n)=>new File([b],n),parse=async (...xs)=>core.parseFiles(xs.map((x,i)=>file(x.bytes||x,'fixture-'+i+'.json')));
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM6kAAAAASUVORK5CYII=','base64');
test('one mixed unordered intake routes people and tea, preserves exact WHIF and images, remembers unknown owner, appends and deduplicates',async()=>{
 const {lease,rows,cycles}=fixtureLease(),before=structuredClone(cycles.get('cy')),g=gen('p1','original-p1'),text='我：\n第一句  \n他：\n原文\n\n（另外的聊天）',t=turn(g,1,null,text,'reply 1',[{role:'user',ordinal:0,status:'saved',sha256:hash(PNG),bytes:PNG.length,mimeType:'image/png'}]),t2=turn(g,2,t,'second','reply 2'),tea=gen('p1','tea-p1',{generationId:g.generationId,turnHash:t2.hash}),tt=turn(tea,1,null,'tea only','tea reply'),junior=gen('custom-junior'),jt=turn(junior,1,null,'junior','junior reply');
 const incoming=await core.parseFiles([file(tt.bytes,'tea-turn.json'),file(t2.bytes,'turn2.json'),file(jt.bytes,'junior.json'),file(g.bytes,'generation.json'),file(tea.bytes,'tea-gen.json'),file(PNG,'actual.png'),file(junior.bytes,'junior-gen.json'),file(t.bytes,'turn1.json')]);
 let plan=await core.plan(lease,incoming);a.equal(plan.unresolved.length,1);a.equal(plan.routes.get(g.generationId).scope,'original');a.equal(plan.routes.get(tea.generationId).scope,'tea');a.equal(plan.routes.get(junior.generationId).personId,null);a.equal(rows.size,1);
 await a.rejects(core.commit(lease,plan),/未知人物/);a.equal(rows.size,1);
 const choices={owners:{'custom-junior':'p2'},generations:{[junior.generationId]:{scope:'original'},[g.generationId]:{cycleId:'cy'}}};plan=await core.plan(lease,incoming,choices);a.equal(plan.unresolved.length,0);
 a.deepEqual(await core.commit(lease,plan),{added:7,images:1,routes:3});a.deepEqual(cycles.get('cy'),before);
 let saved=await core.read(lease);a.equal(saved.chain.turns.get(g.generationId)[0].data.request.playerText,text);a.equal(saved.routes.get(tea.generationId).cycleId,null);
 a.equal(saved.routes.get(junior.generationId).personId,'p2');a.ok(core.hasWhif(text));a.equal(core.hasWhif('一般聊天'),false);
 const evidence=await core.cycleEvidence(lease,'cy');a.equal(evidence.length,2);a.equal(evidence[0].data.request.playerText,text);a.equal(evidence[0].hash,t.hash);
 a.equal((await live.readImages(lease,saved.chain.turns.get(g.generationId))).size,1);
 const replay=await core.plan(lease,incoming);a.equal(replay.unresolved.length,0);a.deepEqual(await core.commit(lease,replay),{added:0,images:0,routes:0});
 const t3=turn(g,3,t2,'third','reply 3'),next=await core.plan(lease,await parse(t3));a.equal(next.unresolved.length,0);a.deepEqual(await core.commit(lease,next),{added:1,images:0,routes:0});
 saved=await core.read(lease);a.equal(saved.chain.turns.get(g.generationId).length,3);a.equal((await core.cycleEvidence(lease,'cy')).length,3);a.deepEqual(cycles.get('cy'),before);
 const child=gen('custom-junior',null,{generationId:junior.generationId,turnHash:jt.hash}),ct=turn(child);const childPlan=await core.plan(lease,await parse(ct,child),{generations:{[child.generationId]:{inheritPerson:true}}});a.equal(childPlan.unresolved.length,0);a.equal(childPlan.routes.get(child.generationId).personId,'p2');a.equal(childPlan.routes.get(child.generationId).scope,'original');
});
test('reject missing chains, cross-person claims, cross-zone heart claims, mismatched attachments and stale plans without writing',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','original-p1'),t=turn(g),originalSize=rows.size;
 await a.rejects(core.plan(lease,await parse(t)),/缺少世代/);
 const wrong=gen('p1','original-p2');await a.rejects(core.plan(lease,await parse(wrong)),/人物|身分/);
 const privateChat=gen('p1','heart-0');await a.rejects(core.plan(lease,await parse(privateChat)),/人物|身分/);
 const duplicateTurn=JSON.parse(t.bytes);duplicateTurn.request.playerText='changed';await a.rejects(core.plan(lease,await parse(g,t,{bytes:buf(duplicateTurn)})),/UUID 重複/);
 const image=await core.parseFiles([file(PNG,'unknown.png')]);await a.rejects(core.plan(lease,image),/圖片未對應/);
 const plan=await core.plan(lease,await parse(g,t));a.equal(rows.size,originalSize);
 const g2=gen('p2','original-p2');await core.commit(lease,await core.plan(lease,await parse(g2)));
 await a.rejects(core.commit(lease,plan),/館藏已變更/);a.equal(rows.has(g.hash),false);
 const invalid=fixtureLease();const revoked=await core.plan(invalid.lease,await parse(g,t));invalid.revoke();await a.rejects(core.commit(invalid.lease,revoked),/帳號/);
});
test('large unordered batch needs no per-file classification and legacy records stay readable',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','original-p1'),entries=[g];let prev=null;for(let i=1;i<=128;i++){prev=turn(g,i,prev,'player '+i,'assistant '+i);entries.push(prev)}
 const incoming=await parse(...entries.reverse()),p=await core.plan(lease,incoming);a.equal(p.unresolved.length,0);a.equal(p.chain.turns.get(g.generationId).length,128);a.deepEqual(await core.commit(lease,p),{added:129,images:0,routes:1});
 const all=await core.read(lease);a.equal(all.chain.turns.get(g.generationId).at(-1).data.request.playerText,'player 128');
 const legacy=gen('legacy-alias'),lt=turn(legacy);for(const x of [legacy,lt]){const e=await live.parse(x.bytes);rows.set(e.hash,{hash:e.hash,personId:'p2',predecessorId:legacy.predecessorId,generationId:legacy.generationId,liveRecord:true,liveKind:e.kind,blob:e.blob})}
 const old=await core.read(lease);a.equal(old.routes.get(legacy.generationId).personId,'p2');a.equal(old.routes.get(legacy.generationId).scope,null);a.equal(old.chain.turns.get(legacy.generationId).length,1);a.equal(old.unresolved.length,1);const assigned=await core.plan(lease,{entries:[],images:[]},{generations:{[legacy.generationId]:{scope:'tea'}}});a.deepEqual(await core.commit(lease,assigned),{added:0,images:0,routes:1});a.equal((await core.read(lease)).routes.get(legacy.generationId).scope,'tea');
});

test('skip selected generation and exclusive images without deleting saved history',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','original-p1'),t=turn(g),skip=gen('test-only'),st=turn(skip,1,null,'fixture','fixture',[{role:'user',ordinal:0,status:'saved',sha256:hash(PNG),bytes:PNG.length,mimeType:'image/png'}]);
 const incoming=await core.parseFiles([file(g.bytes,'g.json'),file(t.bytes,'t.json'),file(skip.bytes,'s.json'),file(st.bytes,'st.json'),file(PNG,'test.png')]);const p=await core.plan(lease,incoming,{skipGenerationIds:[skip.generationId]});a.equal(p.unresolved.length,0);a.equal(p.skippedFiles,2);a.equal(p.skippedImages,1);a.deepEqual(await core.commit(lease,p),{added:2,images:0,routes:1});a.equal(rows.has(skip.hash),false);a.equal(rows.has(st.hash),false);
 const replay=await core.plan(lease,incoming,{skipGenerationIds:[g.generationId,skip.generationId]});a.equal(replay.chain.generations.size,1);a.deepEqual(await core.commit(lease,replay),{added:0,images:0,routes:0});a.ok(rows.has(g.hash));
 const child=gen('test-only',null,{generationId:skip.generationId,turnHash:st.hash});await a.rejects(core.plan(lease,await parse(skip,st,child),{skipGenerationIds:[skip.generationId]}),/父世代|世代/);
});

test('all three heart slots route separately, auto-classify new aliases, preserve heart records and exclude them from cycle evidence',async()=>{
 const {lease,rows,cycles}=fixtureLease(),before=structuredClone(cycles.get('cy')),gens=base.SLOTS.map((id,i)=>gen(i===1?'heart-alias':id,i===1?null:'heart-'+i)),turns=gens.map((g,i)=>turn(g,1,null,'heart player '+i,'heart reply '+i)),p1=gen('p1','tea-p1'),pt=turn(p1);
 const incoming=await parse(...gens,...turns,p1,pt),p=await core.plan(lease,incoming,{owners:{'heart-alias':base.SLOTS[1]}});
 a.equal(p.unresolved.length,0);for(let i=0;i<3;i++){const r=p.routes.get(gens[i].generationId);a.equal(r.personId,base.SLOTS[i]);a.equal(r.scope,'heart');a.equal(r.cycleId,null)}
 await a.rejects(core.plan(lease,incoming,{owners:{'heart-alias':base.SLOTS[1]},generations:{[gens[0].generationId]:{cycleId:'cy'}}}),/聊心裡/);
 await a.rejects(core.plan(lease,incoming,{owners:{'heart-alias':base.SLOTS[1]},generations:{[gens[0].generationId]:{scope:'tea'}}}),/不得改寫/);
 a.deepEqual(await core.commit(lease,p),{added:8,images:0,routes:4});
 const saved=await core.read(lease);a.equal(saved.routes.get(p1.generationId).scope,'tea');a.equal(saved.chain.turns.get(gens[2].generationId)[0].data.request.assistantText,'heart reply 2');a.deepEqual(await core.cycleEvidence(lease,'cy'),[]);a.deepEqual(cycles.get('cy'),before);
 const next=turn(gens[1],2,turns[1],'continued','reply'),again=await core.plan(lease,await parse(next));a.equal(again.unresolved.length,0);a.equal(again.routes.get(gens[1].generationId).personId,base.SLOTS[1]);a.deepEqual(await core.commit(lease,again),{added:1,images:0,routes:0});
 await a.rejects(core.plan(lease,await parse(gen('heart-alias','original-p1'))),/人物|身分/);
});

test('documents use exact bytes, original filename and separate download-only storage; pending metadata remains intact',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','tea-p1'),doc=Buffer.from('exact\r\nTXT\u0000'),pdf=Buffer.from('%PDF-1.4\nfixture'),ref=(bytes,name,mime,ordinal)=>({role:'user',ordinal,status:'saved',sha256:hash(bytes),bytes:bytes.length,mimeType:mime,fileName:name}),pending={role:'user',ordinal:2,status:'pending',reason:'original unavailable',fileName:'missing.pdf',mimeType:'application/pdf'},t=turn(g,1,null,'fixture','reply',[ref(doc,'原文.txt','text/plain',0),ref(pdf,'report.pdf','application/pdf',1),pending]);
 const incoming=await core.parseFiles([file(doc,hash(doc)+'.attachment'),file(pdf,'report.pdf'),file(t.bytes,'t.json'),file(g.bytes,'g.json')]);a.equal(incoming.documents.length,2);
 const plan=await core.plan(lease,incoming);a.equal(plan.unresolved.length,0);a.deepEqual(await core.commit(lease,plan),{added:2,images:0,routes:1,documents:2});const read=await core.read(lease),turns=read.chain.turns.get(g.generationId),files=await live.readFiles(lease,turns);a.deepEqual(Buffer.from(await files.get(hash(doc)).arrayBuffer()),doc);a.equal(files.get(hash(pdf)).type,'application/octet-stream');a.deepEqual(turns[0].data.request.attachments[2],pending);a.equal((await live.readImages(lease,turns)).size,0);
 a.deepEqual(await core.commit(lease,await core.plan(lease,incoming)),{added:0,images:0,routes:0,documents:0});
 await a.rejects(core.parseFiles([file(doc,'0'.repeat(64)+'.attachment')]),/SHA-256/);await a.rejects(core.plan(lease,await core.parseFiles([file(Buffer.from('wrong'),'wrong.txt')])),/文件未對應/);
 const skipped=await core.plan(lease,incoming,{skipGenerationIds:[g.generationId]});a.equal(skipped.skippedDocuments,0); // already saved turn still references the files
 const fresh=fixtureLease(),skip=await core.plan(fresh.lease,incoming,{skipGenerationIds:[g.generationId]});a.equal(skip.skippedDocuments,2);a.equal(skip.fileRows.size,0);
 for(const bad of [ref(doc,'../bad.txt','text/plain',0),ref(doc,'a.txt','bad',0),{...pending,ordinal:0,reason:''}])await a.rejects(live.parse(turn(g,1,null,'x','y',[bad]).bytes),/附件/);
 const row=rows.get('live-file:'+hash(doc));rows.set(row.hash,{...row,blob:new Blob([Buffer.alloc(doc.length)])});await a.rejects(live.readFiles(lease,turns),/回讀不符/);
});

test('retrospective turn reading order is independent of chain, persists, and appends later turns',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'real second'),t2=turn(g,2,t1,'real third'),t3=turn(g,3,t2,'real first'),t4=turn(g,4,t3,'real fourth');
 const input=await parse(g,t1,t2,t3,t4),p=await core.plan(lease,input,{generations:{[g.generationId]:{cycleId:'cy'}}});await core.commit(lease,p);
 const original=[...rows.values()].filter(r=>r.liveRecord).map(r=>[r.hash,r.blob]);const originalBytes=await Promise.all(original.map(async ([h,b])=>[h,Buffer.from(await b.arrayBuffer())]));
 const prior=await core.read(lease),id=g.generationId;const fixed=await core.editReadingOrder(lease,prior,id,t3.hash,1,'Historical recovery; actual first turn');
 a.deepEqual(core.readingView(fixed,id).map(e=>e.data.sequence),[3,1,2,4]);
 a.deepEqual(core.readingView(fixed,id,'saved').map(e=>e.data.sequence),[1,2,3,4]);
 a.match(core.readingView(fixed,id)[0].historyNote,/Historical recovery/);
 await a.rejects(core.editReadingOrder(lease,prior,id,t1.hash,4,''),/館藏已變更/);
 for(const [h,b] of originalBytes)a.deepEqual(Buffer.from(await rows.get(h).blob.arrayBuffer()),b);
 const t5=turn(g,5,t4,'real fifth');await core.commit(lease,await core.plan(lease,await parse(t5)));
 const next=await core.read(lease);a.deepEqual(core.readingView(next,id).map(e=>e.data.sequence),[3,1,2,4,5]);
 a.deepEqual((await core.cycleEvidence(lease,'cy')).map(e=>e.data.sequence),[3,1,2,4,5]);
 const again=await core.editReadingOrder(lease,next,id,t3.hash,3,'');a.deepEqual(core.readingView(again,id).map(e=>e.data.sequence),[1,2,3,4,5]);a.equal(core.readingView(again,id)[2].historyNote,null);
});
test('assistant retrospective anchors are only a reading hint; unmatched anchors are flagged',async()=>{
 const {lease}=fixtureLease(),g=gen('p1','tea-p1'),t1=turn(g),t2=turn(g,2,t1);
 function hint(seq,prior,before,after){const raw=turn(g,seq,prior),data=raw.data;data.request.historicalPosition={beforeTurnSha256:before,afterTurnSha256:after,reason:'reported recovery'};const bytes=buf(data);return {bytes,hash:hash(bytes)}}
 const t3=hint(3,t2,t1.hash,null),t4=hint(4,t3,'0'.repeat(64),null);await core.commit(lease,await core.plan(lease,await parse(g,t1,t2,t3,t4)));
 const p=await core.read(lease);a.deepEqual(core.readingView(p,g.generationId).map(e=>e.data.sequence),[3,1,2,4]);a.match(core.readingView(p,g.generationId)[0].historyNote,/尚未由使用者核定/);a.match(core.readingView(p,g.generationId).at(-1).historyNote,/未能對應/);a.deepEqual(core.readingView(p,g.generationId,'saved').map(e=>e.data.sequence),[1,2,3,4]);
});

test('WHIF continuation splits exact source ranges, appends without replacing, separates GPT, supports manual classification and replay',async()=>{
 const {lease,rows,cycles}=fixtureLease(),g=gen('p1','original-p1'),old=cycles.get('cy');old.messages=[{id:'p',role:'me',text:'原有玩家'},{id:'a',role:'ai',text:'原有 Gal'}];old.events=[{id:'evt',status:'accepted',text:'keep'}];const before=structuredClone(old);
 const text='前置評論\r\n（我：）\r\n原有玩家\r\n（他：）\r\n原有 Gal',t1=turn(g,1,null,text,'first GPT'),t2=turn(g,2,t1,'**我：**\n新玩家😀\n**他：**\nGal 新劇情\n','second GPT'),t3=turn(g,3,t2,'純聊天','總結答覆'),t4=turn(g,4,t3,'我：只有玩家','ambiguous');
 const parsed=core.splitWhif(text);a.equal(parsed.kind,'paired');a.equal(parsed.prefix.text,'前置評論');for(const x of parsed.parts)a.equal(text.slice(...x.rangeUtf16),x.text);
 a.equal(core.splitWhif('~~~\n我：引用\n他：引用\n~~~').kind,'plain');a.equal(core.splitWhif('我：\n他：缺玩家').kind,'ambiguous');
 const p=await core.plan(lease,await parse(g,t1,t2,t3,t4),{generations:{[g.generationId]:{cycleId:'cy'}}}),preview=core.projectionPlan(p,{cycleIds:['cy']});a.equal(preview.stats.storyAdded,2);a.equal(preview.stats.overlap,2);a.equal(preview.stats.pilotAdded,3);a.equal(preview.stats.ambiguous,1);a.deepEqual(cycles.get('cy'),before);
 await core.commit(lease,p);a.deepEqual(cycles.get('cy'),before);const result=await core.applyProjection(lease,preview);a.equal(result.cycles,1);const c=cycles.get('cy');a.deepEqual(c.messages.map(x=>x.text),['原有玩家','原有 Gal','新玩家😀','Gal 新劇情']);a.deepEqual(c.events,before.events);a.deepEqual(c.pilotMessages.map(x=>x.text),['前置評論','first GPT','second GPT']);a.deepEqual(c.liveProjection[t1.hash].rows.messages,['p','a']);a.equal(c.messages[2].sourceLiveSha256,t2.hash);a.equal(c.messages[2].sourceKind,'live-whif-transcript');a.equal(c.pilotMessages[2].sourceLiveReplyState,'prepared-not-delivery-verified');
 const replay=core.projectionPlan(await core.read(lease),{cycleIds:['cy']});a.equal(replay.changes.length,0);a.equal((await core.applyProjection(lease,replay)).cycles,0);
 const manual=core.projectionPlan(await core.read(lease),{cycleIds:['cy'],manual:{hash:t3.hash,section:'gptEvaluations'}});a.equal(manual.stats.manualAdded,2);await core.applyProjection(lease,manual);a.deepEqual(cycles.get('cy').gptEvaluations.map(x=>x.text),['純聊天','總結答覆']);
 a.throws(()=>core.projectionPlan({...p,cycles:[cycles.get('cy')]},{cycleIds:['cy'],manual:{hash:t3.hash,section:'quizLogs'}}),/已分類/);
 a.equal((await core.cycleEvidence(lease,'cy')).length,4);a.equal(rows.get(t2.hash).blob.size,t2.bytes.length);
});
test('explicit Gal reply summary placeholders never enter story, even if tagged; original bytes and neighboring full pairs survive',async()=>{
 const {lease,rows,cycles}=fixtureLease(),g=gen('p1','original-p1'),turns=[];
 const add=(category,story,text)=>{const t=turn(g,turns.length+1,turns.at(-1)||null,text,'GPT review '+turns.length);t.data.request.classification={category,story,cycleId:null};t.bytes=buf(t.data);t.hash=hash(t.bytes);turns.push(t);return t};
 const first=add('pilotMessages',true,'我：前一則\n他：完整正文 A');
 const missing1=add('unclassified',false,'我：原玩家\n他：\n[14:25～14:55 的長段劇情原文；完整內容如本回使用者輸入，包含情節摘要。]');
 const missing2=add('unclassified',false,'我：原玩家\n他：\n[14:58 Gal回覆：摘要。]');
 const missing3=add('pilotMessages',true,'我：原玩家 A\n他：\n[15:06 Gal回覆：摘要 A。]\n我：原玩家 B\n他：\n[15:10 Gal回覆：摘要 B。]');
 const last=add('pilotMessages',true,'我：後一則\n他：完整正文 B');
 a.equal(core.splitWhif('我：測試\n他：[系統公告] 正常原文').kind,'paired');
 a.equal(core.splitWhif('我：測試\n他：完整正文提及 [15:06 Gal回覆：引用]。').kind,'paired');
 for(const t of [missing1,missing2,missing3])a.ok(core.splitWhif(t.data.request.playerText).missingOriginal);
 const plan=await core.plan(lease,await parse(g,...turns),{generations:{[g.generationId]:{cycleId:'cy'}}});
 const preview=core.projectionPlan(plan);a.equal(preview.stats.storyAdded,4);a.equal(preview.issues.length,3);a.ok(preview.issues.every(x=>x.reason.includes('摘要替代')));
 await core.commit(lease,plan);await core.applyProjection(lease,preview);
 const c=cycles.get('cy');a.deepEqual(c.messages.map(x=>x.text),['原生正史不動','前一則','完整正文 A','後一則','完整正文 B']);
 for(const t of [missing1,missing2,missing3]){a.equal(c.liveProjection[t.hash],undefined);a.equal(hash(Buffer.from(await rows.get(t.hash).blob.arrayBuffer())),t.hash)}
 a.ok(c.liveProjection[first.hash]&&c.liveProjection[last.hash]);const again=core.projectionPlan(await core.read(lease));a.equal(again.changes.length,0);a.equal(again.issues.length,3)
});
test('saved generation can be split at a future sequence, existing projected turns cannot be reassigned',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'我：A\n他：B','pilot'),t2=turn(g,2,t1,'我：C\n他：D','pilot2');
 cycles.set('next',{id:'next',world:'sentinel',title:'next',messages:[],pilotMessages:[]});
 await core.commit(lease,await core.plan(lease,await parse(g,t1),{generations:{[g.generationId]:{cycleId:'cy'}}}));
 await core.applyProjection(lease,core.projectionPlan(await core.read(lease)));
 await a.rejects(core.setCycleFrom(lease,g.generationId,1,'next'),/已收錄回合/);
 const changed=await core.setCycleFrom(lease,g.generationId,2,'next');a.equal(core.effectiveCycle(changed.stored.get(g.generationId),1),'cy');a.equal(core.effectiveCycle(changed.stored.get(g.generationId),2),'next');
 const p=await core.plan(lease,await parse(t2)),preview=core.projectionPlan(p);await core.commit(lease,p);await core.applyProjection(lease,preview);
 a.deepEqual(cycles.get('next').messages.map(x=>x.text),['C','D']);a.equal((await core.cycleEvidence(lease,'cy')).length,1);a.equal((await core.cycleEvidence(lease,'next')).length,1);
 const t3=turn(g,3,t2,'我：E\n他：F','pilot3'),q=await core.plan(lease,await parse(t3)),oldPlan=core.projectionPlan(q);await core.commit(lease,q);cycles.get('next').notes='concurrent';
 await a.rejects(core.applyProjection(lease,oldPlan),/預覽後變更/);a.equal(cycles.get('next').messages.length,2);await core.applyProjection(lease,core.projectionPlan(await core.read(lease)));a.equal(cycles.get('next').messages.length,4);
});
test('unbound and partially overlapping pairs remain raw; explicit matching anchors allow non-destructive historical insertion',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'我：A\n他：B','first'),t2=turn(g,2,t1,'我：C\n他：D','second'),t3=turn(g,3,t2,'我：E\n他：F','third');
 cycles.get('cy').messages=[{id:'1',role:'me',text:'A'},{id:'2',role:'ai',text:'B'},{id:'3',role:'me',text:'E'},{id:'4',role:'ai',text:'F'}];
 const p=await core.plan(lease,await parse(g,t1,t2,t3));a.equal(core.projectionPlan(p).stats.unbound,3);await core.commit(lease,p);
 await core.setCycleFrom(lease,g.generationId,1,'cy');const plan=core.projectionPlan(await core.read(lease));a.equal(plan.stats.storyAdded,2);await core.applyProjection(lease,plan);a.deepEqual(cycles.get('cy').messages.map(x=>x.text),['A','B','C','D','E','F']);
 const t4=turn(g,4,t3,'我：不同玩家\n他：F','fourth');const next=await core.plan(lease,await parse(t4));const conflict=core.projectionPlan(next);a.equal(conflict.stats.ambiguous,1);a.equal(conflict.stats.storyAdded,0);await core.commit(lease,next);await core.applyProjection(lease,conflict);a.equal(cycles.get('cy').messages.length,6);
});
test('auxiliary overlaps stay pending while story is saved, user can resolve one unique link and manually add egg evidence',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'我：A\n他：B','same reply'),t2=turn(g,2,t1,'彩蛋討論','reply');
 cycles.get('cy').pilotMessages=[{id:'old',role:'ai',manager:'First',text:'same reply'}];const p=await core.plan(lease,await parse(g,t1,t2),{generations:{[g.generationId]:{cycleId:'cy'}}});const q=core.projectionPlan(p);await core.commit(lease,p);await core.applyProjection(lease,q);a.equal(cycles.get('cy').messages.length,3);a.equal(cycles.get('cy').pilotMessages.length,1);a.equal(cycles.get('cy').liveProjection[t1.hash].pendingSections.length,1);
 const link=core.projectionPlan(await core.read(lease),{manual:{hash:t1.hash,section:'whif',resolvePending:'link'},cycleIds:['cy']});await core.applyProjection(lease,link);a.deepEqual(cycles.get('cy').liveProjection[t1.hash].rows.pilotMessages,['old']);a.equal(cycles.get('cy').liveProjection[t1.hash].pendingSections,undefined);
 const egg=core.projectionPlan(await core.read(lease),{manual:{hash:t2.hash,section:'easterEggs'},cycleIds:['cy']});await core.applyProjection(lease,egg);a.match(cycles.get('cy').easterEggs,/彩蛋討論/);a.equal(core.projectionPlan(await core.read(lease)).changes.length,0)
});

test('assistant classification routes all seven sections, ignores quoted markers, preserves story and rejects conflicting cycle binding',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),sections=['pilotMessages','quizLogs','gptEvaluations','casinoLogs','realChatLogs','easterEggs','rejectedEvents'],turns=[];let prev=null;
 function tagged(category,story,text,cycleId=null){const t=turn(g,turns.length+1,prev,text,'reply '+turns.length);t.data.request.classification={category,story,cycleId};t.bytes=buf(t.data);t.hash=hash(t.bytes);turns.push(t);prev=t;return t}
 for(const section of sections)tagged(section,false,section==='quizLogs'?'我：引文\n他：引文':'user '+section);
 tagged('quizLogs',true,'我：實際玩家\n他：實際 Gal');tagged('archive-only',false,'我：引文\n他：引文');tagged('unclassified',false,'待查');tagged('pilotMessages',true,'我：不完整');tagged('pilotMessages',false,'不同輪迴',uuid());
 const plan=await core.plan(lease,await parse(g,...turns),{generations:{[g.generationId]:{cycleId:'cy'}}});const preview=core.projectionPlan(plan);a.equal(preview.stats.storyAdded,2);a.equal(preview.issues.length,2);await core.commit(lease,plan);await core.applyProjection(lease,preview);const c=cycles.get('cy');
 a.deepEqual(c.messages.slice(-2).map(x=>x.text),['實際玩家','實際 Gal']);for(const k of sections.filter(k=>k!=='easterEggs'))a.equal(c[k].length,k==='quizLogs'?3:2,k);a.match(c.easterEggs,/user easterEggs/);a.equal(c.liveProjection[turns[7].hash].classification.category,'quizLogs');a.equal(Object.keys(c.liveProjection).length,8);a.equal(core.projectionPlan(await core.read(lease)).changes.length,0);
 const invalid=turn(g,turns.length+1,prev);invalid.data.request.classification={category:'guess',story:false,cycleId:null};await a.rejects(parse({bytes:buf(invalid.data)}),/分類格式/);
});

test('first-time live-only person registration is atomic, distinct, immutable and reusable',async()=>{
 const {lease,rows,cycles}=fixtureLease(),old=structuredClone(rows.get('personal-catalog-v1')),cycle=structuredClone(cycles.get('cy')),g=gen(uuid()),t=turn(g,1,null,'new user','new reply'),incoming=await parse(g,t);
 const proposed={newPeople:{[g.predecessorId]:{name:'First Junior',role:'junior',createdAt:'2026-01-01T00:00:00Z'}},generations:{[g.generationId]:{scope:'original'}}};
 const preview=await core.plan(lease,incoming,proposed);a.equal(preview.unresolved.length,0);a.equal(preview.newPeople.length,1);a.equal(preview.routes.get(g.generationId).personId,g.predecessorId);a.equal(rows.size,1);
 await a.rejects(core.plan(lease,incoming,{...proposed,newPeople:{[g.predecessorId]:{...proposed.newPeople[g.predecessorId],name:'First'}}}),/衝突|已存在/);
 await a.rejects(core.plan(lease,await parse(gen('p1','original-p1')),{newPeople:{p1:{name:'Fake junior',role:'junior',createdAt:'2026-01-01T00:00:00Z'}}}),/既有/);
 const skip=await core.plan(lease,incoming,{...proposed,skipGenerationIds:[g.generationId]});a.equal(skip.newPeople.length,0);
 a.deepEqual(await core.commit(lease,preview),{added:2,images:0,routes:1,people:1});
 a.deepEqual(rows.get('personal-catalog-v1'),old);a.deepEqual(cycles.get('cy'),cycle);
 const key=people.localPersonKey(g.predecessorId);a.equal(rows.get(key).person.name,'First Junior');
 const next=turn(g,2,t,'new user2','new reply2');const saved=await core.read(lease);a.equal(saved.c.manifest.people.find(x=>x.id===g.predecessorId).name,'First Junior');
 await people.rename(lease,g.predecessorId,'First Senior','First Junior');
 const plan=await core.plan(lease,await parse(next));a.equal(plan.unresolved.length,0);a.equal(plan.newPeople.length,0);a.equal(plan.routes.get(g.generationId).personId,g.predecessorId);
 a.deepEqual(await core.commit(lease,plan),{added:1,images:0,routes:0});a.deepEqual(await core.commit(lease,await core.plan(lease,incoming)),{added:0,images:0,routes:0});
 a.equal((await core.read(lease)).c.manifest.people.find(x=>x.id===g.predecessorId).name,'First Senior');a.equal(rows.get(key).person.name,'First Junior');a.deepEqual(rows.get('personal-catalog-v1'),old);
 const alias=gen('First Senior'),unverified=await core.plan(lease,await parse(alias));a.equal(unverified.routes.get(alias.generationId).personId,null);a.equal(unverified.unresolved.length,1)
});

test('historical classification supplements verify a separate chain, append missing labels, safely move owned rows and retain edited rows',async()=>{
 const {lease,rows,cycles}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'history user','history reply'),t2=turn(g,2,t1,'我：A\n他：B','pilot');
 const initial=await core.plan(lease,await parse(g,t1,t2),{generations:{[g.generationId]:{cycleId:'cy'}}});await core.commit(lease,initial);
 const old=await core.read(lease);await core.applyProjection(lease,core.projectionPlan(old));
 const original=await rows.get(t1.hash).blob.text(),story=structuredClone(cycles.get('cy').messages);
 const entry=(t,category,story=false,previousRevisionSha256=null)=>({sequence:t.data.sequence,turnSha256:t.hash,previousRevisionSha256,classification:{category,story,cycleId:null},reason:'reviewed'});
 function supplement(sequence,previous,entries){const data={...self,format:'gal-predecessor-live-classification-supplement',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,batchId:uuid(),sequence,previousSha256:previous?.hash||null,savedAt:'2026-01-01T01:00:00Z',entries};const bytes=buf(data);return {data,bytes,hash:hash(bytes)}}
 const s1=supplement(1,null,[entry(t1,'quizLogs'),entry(t2,'casinoLogs',true)]);
 const invalid=supplement(1,null,[{...entry(t1,'quizLogs'),turnSha256:'f'.repeat(64)}]);
 await a.rejects(core.plan(lease,await parse(invalid)),/原始回合 SHA/);
 const p=await core.plan(lease,await parse(s1)),projection=core.projectionPlan(p);
 a.equal(projection.stats.reclassified,1);a.equal(projection.stats.manualAdded,2);await core.commit(lease,p);await core.applyProjection(lease,projection);
 const c=cycles.get('cy');a.deepEqual(c.messages,story);a.equal(c.quizLogs.length,2);a.equal(c.casinoLogs.length,1);a.equal(c.pilotMessages.length,0);a.equal(await rows.get(t1.hash).blob.text(),original);a.equal(c.liveProjection[t2.hash].classificationHistory[0].rows[0].text,'pilot');
 const s2=supplement(2,s1,[entry(t1,'realChatLogs',false,s1.hash)]),second=await core.plan(lease,await parse(s2));await core.commit(lease,second);await core.applyProjection(lease,core.projectionPlan(second));a.equal(cycles.get('cy').quizLogs.length,0);a.equal(cycles.get('cy').realChatLogs.length,2);
 const s3=supplement(3,s2,[entry(t1,'gptEvaluations',false,s2.hash)]);cycles.get('cy').realChatLogs[0].text='edited';const third=await core.plan(lease,await parse(s3));await core.commit(lease,third);const blocked=core.projectionPlan(third);a.equal(blocked.changes.length,0);a.equal(blocked.issues.length,1);a.equal(cycles.get('cy').realChatLogs[0].text,'edited');
 const fresh=await core.read(lease);a.equal(core.tagOf(core.readingView(fresh,g.generationId)[0]).category,'gptEvaluations');a.equal(fresh.chain.turns.get(g.generationId).length,2);a.equal(fresh.chain.supplements.get(g.generationId).length,3);a.equal((await core.commit(lease,await core.plan(lease,await parse(s1,s2,s3)))).added,0)
});

test('verified successor may occupy independent junior gallery while immutable shared source lineage and ordinary branches remain valid',async()=>{
 const {lease,rows,cycles}=fixtureLease(),parent=gen('shared-source'),t=turn(parent),child=gen('shared-source',null,{generationId:parent.generationId,turnHash:t.hash}),ct=turn(child),incoming=await parse(ct,child,t,parent);
 const roots={owners:{'shared-source':'p1'},generations:{[parent.generationId]:{scope:'original',cycleId:'cy'}}};
 const undecided=await core.plan(lease,incoming,roots);a.equal(undecided.unresolved.length,1);a.equal(undecided.unresolved[0].needsSuccessor,true);await a.rejects(core.commit(lease,undecided),/未知人物/);
 const choice={...roots,generations:{...roots.generations,[child.generationId]:{successorPersonId:child.generationId}},newSuccessors:{[child.generationId]:{name:'Independent successor',createdAt:'2026-01-01T00:00:00Z'}}};
 const p=await core.plan(lease,incoming,choice);a.equal(p.unresolved.length,0);a.equal(p.routes.get(parent.generationId).personId,'p1');a.equal(p.routes.get(child.generationId).personId,child.generationId);a.equal(p.routes.get(child.generationId).successor,true);a.equal(p.routes.get(child.generationId).cycleId,null);a.equal(p.newPeople.length,1);a.equal(rows.size,1);
 a.deepEqual(await core.commit(lease,p),{added:4,images:0,routes:2,people:1});
 const read=await core.read(lease);a.equal(read.chain.generations.get(child.generationId).data.parentTurnSha256,t.hash);a.equal(read.chain.generations.get(child.generationId).data.predecessorId,'shared-source');a.equal(read.routes.get(child.generationId).personId,child.generationId);a.equal(rows.get(ct.hash).personId,child.generationId);a.equal(rows.get(t.hash).personId,'p1');a.equal((await core.commit(lease,await core.plan(lease,incoming))).added,0);
 const next=gen('shared-source',null,{generationId:child.generationId,turnHash:ct.hash}),nt=turn(next);const nextPlan=await core.plan(lease,await parse(nt,next),{generations:{[next.generationId]:{inheritPerson:true}}});a.equal(nextPlan.unresolved.length,0);a.equal(nextPlan.routes.get(next.generationId).personId,child.generationId);await core.commit(lease,nextPlan);
 const root2=gen('shared-source'),rt=turn(root2);const rp=await core.plan(lease,await parse(root2,rt),{generations:{[root2.generationId]:{scope:'original'}}});a.equal(rp.routes.get(root2.generationId).personId,'p1');
 await a.rejects(core.plan(lease,await parse(root2,rt),{generations:{[root2.generationId]:{scope:'original',successorPersonId:'p2'}}}),/父世代/);
 await a.rejects(core.plan(lease,incoming,{generations:{[child.generationId]:{successorPersonId:'p2'}}}),/尚未保存/);
 const normal=gen('shared-source',null,{generationId:parent.generationId,turnHash:t.hash}),n=turn(normal);const np=await core.plan(lease,await parse(normal,n));a.equal(np.routes.get(normal.generationId).personId,'p1');a.equal(np.unresolved.length,1);const same=await core.plan(lease,await parse(normal,n),{generations:{[normal.generationId]:{inheritPerson:true}}});a.equal(same.unresolved.length,0);a.equal(same.routes.get(normal.generationId).personId,'p1');
 const heartGen=gen(base.SLOTS[0],'heart-0'),ht=turn(heartGen),hc=gen(base.SLOTS[0],null,{generationId:heartGen.generationId,turnHash:ht.hash});await a.rejects(core.plan(lease,await parse(heartGen,ht,hc),{generations:{[hc.generationId]:{successorPersonId:'p2'}}}),/父世代/);
 a.equal(cycles.get('cy').messages[0].text,'原生正史不動');
});

test('retirement boundary splits one immutable generation, blocks even wrongly labelled tea from projection, and persists future append',async()=>{
 const {lease,rows,cycles}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g,1,null,'我：\nActive player\n他：\nActive Gal','Active GPT'),t2=turn(g,2,t1,'我：\nTea player\n他：\nTea quoted Gal','Retired GPT'),t3=turn(g,3,t2,'Tea next','Tea reply');
 const incoming=await parse(g,t1,t2),choice={generations:{[g.generationId]:{cycleId:'cy',teaFrom:2}}};
 const p=await core.plan(lease,incoming,choice);a.equal(p.unresolved.length,0);a.equal(core.scopeTurns(p,g.generationId,'original').length,1);a.equal(core.scopeTurns(p,g.generationId,'tea').length,1);a.equal(core.effectiveCycle(p.routes.get(g.generationId),2),null);a.equal(core.projectionPlan(p).stats.storyAdded,2);a.equal(core.projectionPlan(p).stats.unbound,0);
 a.throws(()=>core.projectionPlan(p,{manual:{hash:t2.hash,section:'messages',forceAppend:true}}),/茶話會/);
 await core.commit(lease,p);await core.applyProjection(lease,core.projectionPlan(await core.read(lease)));a.deepEqual(cycles.get('cy').messages.map(x=>x.text),['原生正史不動','Active player','Active Gal']);a.deepEqual((await core.cycleEvidence(lease,'cy')).map(e=>e.hash),[t1.hash]);
 const next=await core.plan(lease,await parse(t3));a.equal(core.scopeTurns(next,g.generationId,'tea').length,2);await core.commit(lease,next);const read=await core.read(lease);a.equal(read.stored.get(g.generationId).teaFrom,2);a.equal(read.chain.turns.get(g.generationId)[1].hash,t2.hash);a.equal((await core.commit(lease,await core.plan(lease,incoming))).added,0);
 await a.rejects(core.setTeaFrom(lease,g.generationId,1),/已有輪迴收錄/);await a.rejects(core.setCycleFrom(lease,g.generationId,2,'cy'),/茶話會/);await a.rejects(core.setTeaFrom(lease,g.generationId,5),/序號/);
 const child=gen('p1',null,{generationId:g.generationId,turnHash:t3.hash}),ct=turn(child),branch=await core.plan(lease,await parse(child,ct),{generations:{[child.generationId]:{inheritPerson:true}}});a.equal(branch.routes.get(child.generationId).scope,'tea');a.equal(core.effectiveCycle(branch.routes.get(child.generationId),1),null);
 const successor=await core.plan(lease,await parse(child,ct),{generations:{[child.generationId]:{successorPersonId:'p2'}}});a.equal(successor.routes.get(child.generationId).scope,'original');a.equal(successor.routes.get(child.generationId).cycleId,null);
 const row=rows.get(core.routeKey(g.generationId)),storage=require('./v6-account-local'),enc=await storage.encodeCloudRow('predecessor-raw','raw',row,()=>true),decoded=await storage.decodeCloudRow('predecessor-raw','raw',row.hash,enc.blob,enc.hash,()=>true);a.deepEqual(decoded,row);
 const heartGen=gen(base.SLOTS[0],'heart-0'),ht=turn(heartGen);await a.rejects(core.plan(lease,await parse(heartGen,ht),{generations:{[heartGen.generationId]:{teaFrom:1}}}),/退休茶話會/);
});
test('saved unprojected generation can be split with no original rewrite and unrelated archive-only stays original',async()=>{
 const {lease,rows}=fixtureLease(),g=gen('p1','original-p1'),t1=turn(g),t2=turn(g,2,t1);
 const p=await core.plan(lease,await parse(g,t1,t2));await core.commit(lease,p);const before=rows.get(t2.hash);
 const fresh=await core.setTeaFrom(lease,g.generationId,2);a.equal(fresh.stored.get(g.generationId).teaFrom,2);a.equal(core.scopeTurns(fresh,g.generationId,'original').length,1);a.equal(core.scopeTurns(fresh,g.generationId,'tea').length,1);a.deepEqual(rows.get(t2.hash),before);
});

test('attachment recovery links exact pending slot without rewriting the original chain, and rejects missing bytes and conflicts',async()=>{
 const {lease,rows,cycles}=fixtureLease(),g=gen('p1','tea-p1'),doc=Buffer.from('exact recovered\r\nTXT'),pending={role:'user',ordinal:0,status:'pending',reason:'inbox unavailable',fileName:'原始.txt',mimeType:'text/plain'},t1=turn(g,1,null,'original','reply',[pending]),t2=turn(g,2,t1,'next','next reply');
 const original=await parse(g,t1,t2);await core.commit(lease,await core.plan(lease,original));const before=structuredClone(cycles.get('cy'));
 const data={format:'gal-predecessor-live-attachment-supplement',version:1,canonical:false,importable:false,provenance:'attachment-recovery',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,sequence:1,turnId:t1.data.turnId,turnSha256:t1.hash,attachment:{role:'user',ordinal:0,status:'saved',sha256:hash(doc),bytes:doc.length,mimeType:'text/plain',fileName:'原始.txt'},source:{fileId:'file_fixture',driveFileId:'fixture-drive-id',method:'exact-file-id-drive-inbox-readback'}};
 const only=await parse(buf(data));await a.rejects(core.plan(lease,only),/缺少實際原件/);
 const input=await core.parseFiles([file(buf(data),'recovery.json'),file(doc,hash(doc)+'.attachment')]);const p=await core.plan(lease,input);a.equal(p.unresolved.length,0);a.deepEqual(await core.commit(lease,p),{added:1,images:0,routes:0,documents:1});
 const saved=await core.read(lease),view=core.readingView(saved,g.generationId),raw=saved.chain.turns.get(g.generationId);
 a.deepEqual(raw[0].data.request.attachments,[pending]);a.equal(raw[0].hash,t1.hash);a.equal(raw[1].hash,t2.hash);a.equal(raw[1].data.previousSha256,t1.hash);a.equal(view[0].effectiveAttachments[0].sha256,hash(doc));a.equal(view[0].effectiveAttachments[0].recoverySha256,hash(buf(data)));a.equal(view[0].attachmentSupplements.length,1);a.equal(view[1].attachmentSupplements.length,0);
 const files=await live.readFiles(lease,view);a.deepEqual(Buffer.from(await files.get(hash(doc)).arrayBuffer()),doc);a.deepEqual(cycles.get('cy'),before);a.deepEqual(await core.commit(lease,await core.plan(lease,input)),{added:0,images:0,routes:0,documents:0});
 for(const patch of [{turnSha256:'0'.repeat(64)},{generationSha256:'0'.repeat(64)},{attachment:{...data.attachment,ordinal:1}},{attachment:{...data.attachment,fileName:'other.txt'}},{source:{...data.source,fileId:'file_other'}}])await a.rejects(core.plan(lease,await parse(buf({...data,...patch}))),/歷史附件補件/);
 const fresh=fixtureLease(),combined=await core.parseFiles([file(buf(data),'recovery.json'),file(doc,hash(doc)+'.attachment'),file(t1.bytes,'turn.json'),file(t2.bytes,'turn2.json'),file(g.bytes,'generation.json')]);const skipped=await core.plan(fresh.lease,combined,{skipGenerationIds:[g.generationId]});a.equal(skipped.skippedDocuments,1);a.equal(skipped.fileRows.size,0);
 const row=rows.get('live-file:'+hash(doc));rows.set(row.hash,{...row,blob:new Blob([Buffer.alloc(doc.length)])});await a.rejects(live.readFiles(lease,view),/回讀不符/);
});

test('classified attachment views use original effective references and never project to native story or retired routes',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),doc=Buffer.from('private source document'),ref={role:'assistant',ordinal:0,status:'saved',sha256:hash(doc),bytes:doc.length,mimeType:'text/plain',fileName:'fixture.txt'},sections=['pilotMessages','quizLogs','gptEvaluations','casinoLogs','realChatLogs','rejectedEvents','easterEggs'],turns=[];
 for(let i=0;i<sections.length;i++)turns.push(turn(g,i+1,turns.at(-1), 'source '+i,'reply '+i,[{role:'user',ordinal:0,status:'pending',reason:'missing'},ref]));
 const incoming=await core.parseFiles([file(g.bytes,'gen.json'),...turns.map(t=>file(t.bytes,'turn.json')),file(doc,hash(doc)+'.attachment')]);await core.commit(lease,await core.plan(lease,incoming,{generations:{[g.generationId]:{cycleId:'cy'}}}));
 for(let i=0;i<sections.length;i++)await core.applyProjection(lease,core.projectionPlan(await core.read(lease),{cycleIds:['cy'],manual:{hash:turns[i].hash,section:sections[i]}}));
 const cycle=cycles.get('cy'),entries=await core.cycleEvidence(lease,'cy');
 for(let i=0;i<sections.length;i++){const groups=core.sectionAttachmentGroups(cycle,entries,sections[i]);a.equal(groups.length,2);a.ok(groups.every(x=>x.hash===turns[i].hash));a.equal(groups[0].attachments[0].status,'pending');a.deepEqual(groups[1].attachments,[ref]);a.equal(groups[1].rowId,sections[i]==='easterEggs'?null:cycle[sections[i]].find(r=>r.role==='ai').id)}
 a.deepEqual(core.sectionAttachmentGroups(cycle,entries,'messages'),[]);a.deepEqual(core.sectionAttachmentGroups(cycle,entries,'events'),[]);a.deepEqual(core.sectionAttachmentGroups({...cycle,id:'other'},entries,'pilotMessages'),[]);
 a.deepEqual(core.sectionAttachmentGroups(cycle,entries.map(e=>({...e,route:{...e.route,teaFrom:1}})),'pilotMessages'),[]);
 const recovered={...entries[0].effectiveAttachments[1],role:'user',recoverySha256:'f'.repeat(64)},updated=[{...entries[0],effectiveAttachments:[recovered,ref]},...entries.slice(1)];a.deepEqual(core.sectionAttachmentGroups(cycle,updated,'pilotMessages')[0].attachments,[recovered]);
 const altered=structuredClone(cycle);altered.pilotMessages[0].sourceLiveField='assistantText';a.equal(core.sectionAttachmentGroups(altered,entries,'pilotMessages')[0].rowId,null);a.deepEqual(core.sectionAttachmentGroups({...cycle,pilotMessages:[]},entries,'pilotMessages'),[]);
 a.equal((await live.readFiles(lease,[{kind:'turn',effectiveAttachments:[ref]}])).get(ref.sha256).size,doc.length);a.deepEqual(cycle.messages,[{id:'native',text:'原生正史不動'}]);
});

test('new live cycle declaration creates only an empty cycle, binds exact opening turn, registers manager, and is idempotent',async()=>{
 const {lease,cycles,rows}=fixtureLease(),g=gen('p1','original-p1'),id=uuid(),old=turn(g,1),start=turn(g,2,old,'explicitly open a new cycle','opening reply');
 start.data.request.classification={category:'pilotMessages',story:false,cycleId:id};start.bytes=buf(start.data);start.hash=hash(start.bytes);
 const d={...self,format:'gal-predecessor-live-cycle-declaration',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,turnId:start.data.turnId,turnSha256:start.hash,sequence:2,action:'create',cycleId:id,worldKey:'sentinel',cycleNumber:18,hero:'Fixture hero',partner:''};
 await core.commit(lease,await core.plan(lease,await parse(g,old),{generations:{[g.generationId]:{cycleId:'cy'}}}));
 const before=structuredClone(cycles.get('cy')),incoming=await parse(start,buf(d)),p=await core.plan(lease,incoming);a.equal(p.declarations.pending.length,1);a.equal(cycles.has(id),false);a.equal(core.effectiveCycle(p.routes.get(g.generationId),1),'cy');a.equal(core.effectiveCycle(p.routes.get(g.generationId),2),id);
 const result=await core.commit(lease,p);a.equal(result.cyclesCreated,1);a.equal(result.cycleDeclarations,1);a.deepEqual(cycles.get('cy'),before);a.equal(cycles.get(id).title,'第18輪迴');a.deepEqual(cycles.get(id).managerNames,['First']);a.deepEqual(cycles.get(id).messages,[]);a.equal((await core.read(lease)).chain.turns.get(g.generationId)[1].hash,start.hash);
 const replay=await core.plan(lease,incoming);a.equal(replay.declarations.pending.length,0);a.deepEqual(await core.commit(lease,replay),{added:0,images:0,routes:0});
 const j=gen('p2','original-p2'),jt=turn(j,1,null,'explicitly manage existing cycle','reply');jt.data.request.classification={category:'pilotMessages',story:false,cycleId:id};jt.bytes=buf(jt.data);jt.hash=hash(jt.bytes);const jd={...d,action:'join',predecessorId:j.predecessorId,generationId:j.generationId,generationSha256:j.hash,sequence:1,turnId:jt.data.turnId,turnSha256:jt.hash,hero:'',partner:''};
 await core.commit(lease,await core.plan(lease,await parse(j,jt,buf(jd))));a.deepEqual(cycles.get(id).managerNames,['First','Second']);a.deepEqual(cycles.get(id).messages,[]);
 for(const change of [{worldKey:'invented-world'},{cycleNumber:0},{turnSha256:'f'.repeat(64)}]){const f=fixtureLease();await a.rejects(async()=>core.plan(f.lease,await parse(g,old,start,buf({...d,...change})),{generations:{[g.generationId]:{cycleId:'cy'}}}),/輪迴登記|世界觀/)}
 const other=fixtureLease();other.cycles.set('duplicate',{id:'duplicate',world:'sentinel',title:'第十八輪迴'});await a.rejects(core.plan(other.lease,await parse(g,old,start,buf(d))),/編號已存在/);
 const retired=fixtureLease();await a.rejects(core.plan(retired.lease,await parse(g,old,start,buf(d)),{generations:{[g.generationId]:{teaFrom:1}}}),/退休茶話會/);
});

test('cycle declaration recovery is retryable across the two stores, and never resurrects an accepted deleted cycle',async()=>{
 const {lease,cycles,rows}=fixtureLease(),g=gen('p1','original-p1'),id=uuid(),t=turn(g);t.data.request.classification={category:'pilotMessages',story:false,cycleId:id};t.bytes=buf(t.data);t.hash=hash(t.bytes);
 const d={...self,format:'gal-predecessor-live-cycle-declaration',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,turnId:t.data.turnId,turnSha256:t.hash,sequence:1,action:'create',cycleId:id,worldKey:'adventure',cycleNumber:7,hero:'Fixture hero',partner:''},incoming=await parse(g,t,buf(d)),p=await core.plan(lease,incoming);
 const update=lease.atomicUpdate;lease.atomicUpdate=async(zone,...args)=>{if(zone==='predecessor-raw')throw Error('simulated storage interruption');return update(zone,...args)};
 await a.rejects(core.commit(lease,p),/simulated storage interruption/);a.ok(cycles.has(id));a.equal(rows.size,1);
 lease.atomicUpdate=update;const retry=await core.plan(lease,incoming);a.equal(retry.declarations.changes.length,0);a.equal((await core.commit(lease,retry)).cycleDeclarations,1);a.equal((await core.read(lease)).routes.get(g.generationId).cycleRanges[0].cycleId,id);
 cycles.delete(id);const replay=await core.plan(lease,incoming);a.equal(replay.declarations.pending.length,0);await core.commit(lease,replay);a.equal(cycles.has(id),false);
});

test('multiple new cycles and the old cycle can be projected in one batch, independently of record-key order',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),old=turn(g,1),ids=[uuid(),uuid()],turns=[old],declarations=[];
 for(let i=0;i<2;i++){const cycleId=ids[i],x=turn(g,i+2,turns.at(-1),'New fixture '+i,'reply '+i);x.data.request.classification={category:'pilotMessages',story:false,cycleId};x.bytes=buf(x.data);x.hash=hash(x.bytes);turns.push(x);declarations.push(buf({...self,format:'gal-predecessor-live-cycle-declaration',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,turnId:x.data.turnId,turnSha256:x.hash,sequence:i+2,action:'create',cycleId,worldKey:i?'road':'sentinel',cycleNumber:18,hero:'Fixture hero '+i,partner:''}))}
 const incoming=await parse(g,...turns,...declarations),plan=await core.plan(lease,incoming,{generations:{[g.generationId]:{cycleId:'cy'}}}),expected=core.projectionPlan(plan,{cycleIds:['cy',...ids]});
 await core.commit(lease,plan);const reversed=[...cycles].reverse();cycles.clear();for(const x of reversed)cycles.set(...x);
 await core.applyProjection(lease,expected);for(let i=0;i<ids.length;i++){a.equal(cycles.get(ids[i]).pilotMessages.length,2);a.equal(cycles.get(ids[i]).pilotMessages[0].text,'New fixture '+i);a.deepEqual(cycles.get(ids[i]).messages,[])}a.deepEqual(cycles.get('cy').messages,[{id:'native',text:'原生正史不動'}]);
});

test('personality declaration replaces the complete card without a claimed old value, preserves evidence and rejects invalid sources',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),id=uuid();
 function tag(x){x.data.request.classification={category:'pilotMessages',story:false,cycleId:id};x.bytes=buf(x.data);x.hash=hash(x.bytes);return x}
 const t1=tag(turn(g,1,null,'Open a new cycle','opening')),t2=tag(turn(g,2,t1,'Set official card:\n種族：狼\n屬性：水  \n技能：冰錐','reply'));
 const d={...self,format:'gal-predecessor-live-cycle-declaration',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,sequence:1,turnId:t1.data.turnId,turnSha256:t1.hash,action:'create',cycleId:id,worldKey:'adventure',cycleNumber:7,hero:'Fixture',partner:''};
 const start=t2.data.request.playerText.indexOf('種族：');
 const update={...d,action:'personality',hero:'',sequence:2,turnId:t2.data.turnId,turnSha256:t2.hash,rangeUtf16:[start,t2.data.request.playerText.length]};
 const incoming=await parse(g,t1,t2,buf(d),buf(update)),plan=await core.plan(lease,incoming);
 a.equal(cycles.has(id),false);a.equal(plan.declarations.pending[1].personality,t2.data.request.playerText.slice(start));await core.commit(lease,plan);
 a.equal(cycles.get(id).personality,t2.data.request.playerText.slice(start));a.deepEqual(cycles.get(id).messages,[]);a.deepEqual(cycles.get(id).managerNames,['First']);a.equal((await core.read(lease)).chain.turns.get(g.generationId)[1].hash,t2.hash);
 const before=structuredClone(cycles.get(id));await core.commit(lease,await core.plan(lease,incoming));a.deepEqual(cycles.get(id),before);
 const t3=tag(turn(g,3,t2,'Revised card:\n屬性：冰','reply')),upd={...update,sequence:3,turnId:t3.data.turnId,turnSha256:t3.hash,rangeUtf16:[t3.data.request.playerText.indexOf('屬性'),t3.data.request.playerText.length]};
 const good={...upd,previousPersonality:'legacy stale claim'};const updatePlan=await core.plan(lease,await parse(t3,buf(good)));a.equal(updatePlan.declarations.pending[0].previousPersonality,before.personality);await core.commit(lease,updatePlan);a.equal(cycles.get(id).personality,'屬性：冰');a.equal(cycles.get(id).liveCycleDeclarations[hash(buf(good))].previousPersonality,before.personality);
 const t4=tag(turn(g,4,t3,'wrong bounds','reply')),bad={...good,sequence:4,turnId:t4.data.turnId,turnSha256:t4.hash,rangeUtf16:[0,99999]};
 await a.rejects(async()=>core.plan(lease,await parse(t4,buf(bad))),/人格登記/);
 const foreign=gen('p2','original-p2'),ft=tag(turn(foreign,1,null,'unrelated card','reply')),fd={...good,predecessorId:foreign.predecessorId,generationId:foreign.generationId,generationSha256:foreign.hash,sequence:1,turnId:ft.data.turnId,turnSha256:ft.hash,rangeUtf16:[0,ft.data.request.playerText.length],previousPersonality:'屬性：冰'};
 await a.rejects(async()=>core.plan(lease,await parse(foreign,ft,buf(fd)),{generations:{[foreign.generationId]:{cycleId:id}}}),/人格登記/);
});

test('latest complete personality wins unordered intake and delayed older proposals cannot roll it back',async()=>{
 const {lease,cycles}=fixtureLease(),g=gen('p1','original-p1'),id=uuid();
 const tag=t=>{t.data.request.classification={category:'pilotMessages',story:false,cycleId:id};t.bytes=buf(t.data);t.hash=hash(t.bytes);return t};
 const t1=tag(turn(g,1,null,'Open','reply')),t2=tag(turn(g,2,t1,'old card','reply')),t3=tag(turn(g,3,t2,'middle card','reply')),t4=tag(turn(g,4,t3,'new card  \n','reply'));
 const d={...self,format:'gal-predecessor-live-cycle-declaration',predecessorId:g.predecessorId,generationId:g.generationId,generationSha256:g.hash,sequence:1,turnId:t1.data.turnId,turnSha256:t1.hash,action:'create',cycleId:id,worldKey:'adventure',cycleNumber:7,hero:'Fixture',partner:''};
 const card=t=>({...d,action:'personality',hero:'',sequence:t.data.sequence,turnId:t.data.turnId,turnSha256:t.hash,rangeUtf16:[0,t.data.request.playerText.length]});
 const p=await core.plan(lease,await parse(g,t1,t2,t3,t4,buf(d),buf(card(t4)),buf(card(t2))));
 a.equal(p.declarations.pending.find(x=>x.data.sequence===2).superseded,true);a.equal(p.declarations.pending.find(x=>x.data.sequence===4).previousPersonality,'');
 await core.commit(lease,p);a.equal(cycles.get(id).personality,'new card  \n');const before=structuredClone(cycles.get(id));
 const late=await core.plan(lease,await parse(buf(card(t3))));a.equal(late.declarations.pending[0].superseded,true);a.equal(late.declarations.changes.length,0);await core.commit(lease,late);a.deepEqual(cycles.get(id),before);
 const t5=tag(turn(g,5,t4,'full new card','reply')),plan=await core.plan(lease,await parse(t5,buf(card(t5))));
 cycles.set(id,{...cycles.get(id),personality:'concurrent edit'});await a.rejects(core.commit(lease,plan),/預覽後變更/);a.equal(cycles.get(id).personality,'concurrent edit');
 await core.commit(lease,await core.plan(lease,await parse(t5,buf(card(t5)))));a.equal(cycles.get(id).personality,'full new card');a.deepEqual(cycles.get(id).messages,[]);
});
