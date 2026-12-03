'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),core=require('./v6-core'),candidate=require('./candidate-core'),bridge=require('./v6-cycle-bridge.js');
const root=path.resolve(__dirname,'..','..'),hash=b=>crypto.createHash('sha256').update(b).digest('hex'),buf=x=>Buffer.from(JSON.stringify(x));
const scripts=['apps/gal-archive/archive-pilot-import.js','apps/gal-archive/chrome-extension/predecessor-chat-core.js','apps/gal-archive-v6/v6-core.js','apps/gal-archive-v6/candidate-core.js','apps/gal-archive-v6/v6-cycle-bridge.js','apps/gal-archive-v6/v6-cycle-transaction.js'];
function fixture(){
 const rows=['甲😀乙','研究','另一輪'].map((text,index)=>({index,id:'r'+index,role:index===0?'user':'assistant',identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[],text}));
 const raw={format:'gal-predecessor-chat',version:1,canonical:false,fidelity:'rendered-dom',status:'completed',runId:'run',title:'synthetic',chatId:'ordinary',sourceUrl:'https://chatgpt.com/c/ordinary',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:rows.length,rows,warnings:[],error:null,evidence:{bottomReached:true,topReached:true,bottomStableMs:3100,topStableMs:8400,continuity:true,firstId:'r0',lastId:'r2'}};
 const sourceSha256=hash(buf(raw)),reviewId='test-review',manager='Synthetic',ref=(i,a,b)=>{const r=rows[i],text=r.text.slice(a,b);return {sourceKey:JSON.stringify([raw.chatId,sourceSha256,r.id]),chatId:raw.chatId,sourceSha256,sourceId:r.id,sourceIndex:i,role:r.role,rangeUtf16:[a,b],rangeCodePoint:[[...r.text.slice(0,a)].length,[...r.text.slice(0,b)].length],text,textSha256:hash(Buffer.from(text))}};
 const targets=[0,1].map(i=>{const target={worldKey:'world',cycleId:'cycle'+i,cycleTitle:'輪迴'+i},fs=i===0?[ref(0,0,1),ref(0,3,4)]:[ref(2,0,3)];return{target,pilotMessages:[{entryId:'section:'+hash(Buffer.from('entry'+i)),ordinal:0,fragments:fs,decision:null,originalEntry:{},canonical:false,importable:false}],quizLogs:[],easterEggs:[],casinoLogs:[],realChatLogs:[],rejectedEvents:[]}});
 const result={format:'gal-archive-v6-section-ledger-preview',version:1,status:'preview-only',reviewOnly:true,canonical:false,importable:false,manager,sourceSha256,packSha256:'a'.repeat(64),ledgerSha256:'b'.repeat(64),reviewId,targets,counts:{sections:{pilotMessages:2,quizLogs:0,easterEggs:0,casinoLogs:0,realChatLogs:0,rejectedEvents:0},rows:3,selected:2,excluded:1,ordinaryFragments:3,decisionReferences:0,researchGroups:0,researchReferences:0},coverage:{status:'five-sections-exact-plus-research-groups',researchLedgerDifference:{extra:0,missing:0},qualification:'synthetic'}};
 const p={format:'gal-archive-v6-offline-preview',version:1,mode:'section-ledger',zone:'cycles',kind:'cycle-archaeology',status:'preview-only',reviewOnly:true,canonical:false,importable:false,result},b=buf(p);
 const candidateApproval={format:candidate.FORMAT,version:1,reviewOnly:true,canonical:false,importable:false,entries:[{sha256:hash(b),bytes:b.length,mode:p.mode,zone:p.zone,reviewId,label:'synthetic'}]};
 const heartManifest={format:core.CONTRACT,version:1,reviewOnly:true,canonical:false,importable:false,bindings:core.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
 const trust={format:bridge.TRUST,version:1,heartManifest,candidateApproval},bundle={format:bridge.BUNDLE,version:1,reviewOnly:true,canonical:false,importable:false,sourceText:buf(raw).toString(),candidateText:b.toString()};
 const records=[...targets.map(({target:t})=>({id:t.cycleId,world:t.worldKey,title:t.cycleTitle,opening:'WHIF',messages:[{id:'native',text:'正史',images:[{id:'img',data:'synthetic'}]}],events:[{id:'event',status:'accepted'}],pilotMessages:[{id:'manual',manager:'Other',text:'原有前輩'}],easterEggs:'手動彩蛋',updatedAt:'2026-01-01T00:00:00.000Z'})),{id:'other',world:'world',title:'非目標',messages:[{text:'不動'}]}];
 return {bundle,trust,records};
}
test('actual Chromium isolated multi-cycle transaction, backup, CAS, exact rollback and no production writes',async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(p==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><meta charset="utf-8">'+scripts.map(s=>'<script src="/'+s+'"></script>').join(''))}if(!scripts.includes(p.slice(1))){res.writeHead(404);return res.end()}res.setHeader('Content-Type','application/javascript');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),page=await ctx.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));const origin='http://127.0.0.1:'+server.address().port;await page.goto(origin);
 const result=await page.evaluate(async f=>{
  const api=GalArchiveV6CycleTransaction,b=GalArchiveV6CycleBridge,name='gal-archive-v6-cycle-test-browser',eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),check=(x,m)=>{if(!x)throw Error(m)},reject=async(fn,part)=>{try{await fn()}catch(e){check(String(e.message).includes(part),'wrong refusal '+e.message);return}throw Error('expected rejection '+part)};
  const write=(db,store,rows)=>new Promise((resolve,reject)=>{const t=db.transaction(store,'readwrite');for(const row of rows)t.objectStore(store).put(row);t.oncomplete=resolve;t.onabort=()=>reject(t.error);t.onerror=()=>{}});
  const db=await api.open(name),other=await api.open(name),x=api.connect(db),y=api.connect(other);await write(db,'cycles',f.records);const original=await x.snapshot();
  await reject(()=>api.open('gal-reincarnation-archive'),'隔離');check((await indexedDB.databases()).every(d=>d.name!== 'gal-reincarnation-archive'),'production DB opened');
  const p=await x.prepare(f);check(eq(await x.snapshot(),original),'preview wrote');await reject(()=>x.apply(p.token),'明確確認');p.plan.changes[0].after.messages[0].text='tampered';
  const bad=await y.prepare(f);check(y.cancel(bad.token),'cancel');await reject(()=>y.apply(bad.token,{confirmed:true}),'不存在');
  // The second target changes after preview; the first must not be partially committed.
  const stale=await x.prepare(f),changed=structuredClone(f.records[1]);changed.messages[0].text='concurrent edit';await write(other,'cycles',[changed]);const conflict=await x.snapshot();
  await reject(()=>x.apply(stale.token,{confirmed:true}),'CAS conflict');check(eq(await x.snapshot(),conflict),'partial CAS write');await write(other,'cycles',[f.records[1]]);
  // Inject a failure after one real put was queued, not just before writes.
  const failure=await x.prepare(f),put=IDBObjectStore.prototype.put;let attempted=0;
  IDBObjectStore.prototype.put=function(...args){if(this.name==='cycles'&&++attempted===2)throw Error('synthetic second put failure');return put.apply(this,args)};
  try{await reject(()=>x.apply(failure.token,{confirmed:true}),'synthetic second put failure')}finally{IDBObjectStore.prototype.put=put}
  check(attempted===2&&eq(await x.snapshot(),original),'write failure left partial records, backup or receipt');
  const q=await y.prepare(f);const applied=await x.apply(p.token,{confirmed:true});check(applied.verified&&applied.receipt.changed===2,'apply');check(applied.backup.targets[0].after.messages[0].text==='正史','mutable preview leaked');
  const now=await x.snapshot();check(now.backups.length===1&&now.receipts.length===1,'atomic receipt');check(now.records.find(z=>z.id==='cycle0').pilotMessages[1].text.includes(b.gap),'missing gap');check(eq(now.records.find(z=>z.id==='other'),f.records[2]),'other cycle changed');
  for(const t of applied.backup.targets){const z=structuredClone(t.after);z.updatedAt=t.before.updatedAt;check(b.sameUnchanged(t.before,z),'non-target changed')}
  await reject(()=>y.apply(q.token,{confirmed:true}),'CAS conflict');check(eq(await x.snapshot(),now),'second connection partial write');
  await reject(()=>x.apply(p.token,{confirmed:true}),'不存在');const dup=await x.prepare(f),r=await x.apply(dup.token,{confirmed:true});check(r.status==='no-change'&&eq(await x.snapshot(),now),'duplicate writes');
  const id=applied.receipt.transactionId;db.close();other.close();const reopened=await api.open(name),z=api.connect(reopened);check((await z.verify(id)).verified,'reopen readback');
  await reject(()=>z.rollback(id),'明確確認');const edited=structuredClone(now.records.find(t=>t.id==='cycle1'));edited.opening='new edit';await write(reopened,'cycles',[edited]);const beforeRefusal=await z.snapshot();await reject(()=>z.rollback(id,{confirmed:true}),'回讀衝突');check(eq(await z.snapshot(),beforeRefusal),'rollback overwrote edit');await write(reopened,'cycles',[now.records.find(t=>t.id==='cycle1')]);
  const tamper=structuredClone(applied.backup);tamper.targets[0].before.opening='forged';await write(reopened,'importBackups',[tamper]);await reject(()=>z.rollback(id,{confirmed:true}),'雜湊');await write(reopened,'importBackups',[applied.backup]);
  attempted=0;IDBObjectStore.prototype.put=function(...args){if(this.name==='cycles'&&++attempted===2)throw Error('synthetic second restore failure');return put.apply(this,args)};
  try{await reject(()=>z.rollback(id,{confirmed:true}),'synthetic second restore failure')}finally{IDBObjectStore.prototype.put=put}
  check(attempted===2&&eq(await z.snapshot(),now),'failed rollback left partial records or receipt');
  const undone=await z.rollback(id,{confirmed:true});check(undone.receipt.status==='rolled-back','rollback status');const end=await z.snapshot();check(eq(end.records,original.records)&&eq(end.backups,[applied.backup]),'exact restore/backup');await reject(()=>z.rollback(id,{confirmed:true}),'已還原');reopened.close();return {ok:true,targets:2,backups:end.backups.length,receipts:end.receipts.length,restored:true};
 },fixture());a.deepEqual(result,{ok:true,targets:2,backups:1,receipts:1,restored:true});a.deepEqual(errors,[]);a.ok(requests.every(x=>x.startsWith(origin+'/')));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});

test('reviewed recovery batch independently verifies joined evidence, retains original status and is idempotent',async()=>{
 const f=fixture(),raw=JSON.parse(f.bundle.sourceText),p=JSON.parse(f.bundle.candidateText),lib=require('./library-import'),people=require('./people-core');
 raw.format='gal-predecessor-prefix-supplement-evidence';raw.status='joined-observed-prefix';raw.importable=false;raw.continuity=false;raw.candidateRows=raw.rows;raw.rows=raw.rows.slice(0,1);raw.count=1;
 const sourceBytes=buf(raw),sourceSha256=hash(sourceBytes);
 p.mode='reviewed-spans';p.result.format='gal-archive-v6-reviewed-spans-preview';p.result.sourceSha256=sourceSha256;p.result.coverage={status:'verified-visible-fragments-only',qualification:'synthetic visible only'};
 for(const t of p.result.targets)for(const e of t.pilotMessages)for(const x of e.fragments){x.sourceSha256=sourceSha256;x.sourceKey=JSON.stringify([raw.chatId,sourceSha256,x.sourceId])}
 const candidateText=JSON.stringify(p),candidateBytes=Buffer.from(candidateText),trust={...f.trust.candidateApproval,entries:[{sha256:hash(candidateBytes),bytes:candidateBytes.length,mode:p.mode,zone:p.zone,reviewId:p.result.reviewId,label:'synthetic joined'}]};
 const manifest={format:people.FORMAT,version:1,reviewOnly:true,canonical:false,importable:false,people:[{id:'owner',name:p.result.manager,role:'predecessor'}],entries:[{personId:'owner',person:p.result.manager,kind:'original',filename:'source.json',chatId:raw.chatId,sha256:sourceSha256,bytes:sourceBytes.length,rows:raw.candidateRows.length,format:raw.format,status:raw.status,rowField:'candidateRows'}]};
 const bundle={format:lib.RECOVERY,version:1,reviewOnly:true,canonical:false,importable:false,candidateTexts:[candidateText]};
 const args={records:f.records,bundle,trust,manifest,heart:f.trust.heartManifest,loadSource:async sha=>sha===sourceSha256?sourceBytes:null,repairOrder:true};
 const preview=await lib.plan(args);a.equal(preview.changes.length,2);const row=preview.changes[0].after.pilotMessages[1];a.equal(row.predecessorSource.sourceStatus,raw.status);a.equal(row.predecessorSource.continuity,false);a.equal(row.predecessorSource.rowField,'candidateRows');a.deepEqual(preview.changes[0].after.messages,f.records[0].messages);
 const records=f.records.map(x=>preview.changes.find(z=>z.target.cycleId===x.id)?.after||x),again=await lib.plan({...args,records});a.ok(again.changes.every(x=>JSON.stringify(x.before)===JSON.stringify(x.after)));
 await a.rejects(()=>lib.plan({...args,loadSource:async()=>null}),/缺少已保存/);await a.rejects(()=>lib.plan({...args,loadSource:async()=>Buffer.from('tampered')}),/大小不符/);
 const report=await lib.audit(records);a.equal(report.cycles[0].sections.pilotMessages.count,2);
});
