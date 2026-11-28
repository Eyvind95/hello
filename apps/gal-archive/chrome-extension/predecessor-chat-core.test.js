'use strict';
const test=require('node:test'),a=require('node:assert/strict'),c=require('./predecessor-chat-core');
const r=(id,role='user',text='相同正文')=>({id,role,text,identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]});
test('upward overlap preserves identical text with distinct source IDs',()=>{
 const rows=c.mergeUp([r('3'),r('4','assistant')],[r('1'),r('2','assistant'),r('3')]);a.deepEqual(rows.map(x=>x.id),['1','2','3','4']);
 a.deepEqual(c.mergeUp(rows,[r('2','assistant'),r('3')]),rows);
});
test('no gap, reordered, changed ID content, or new tail accepted',()=>{
 const prev=[r('3'),r('4'),r('5')];
 for(const v of [[r('1')],[r('1'),r('4')],[r('3'),r('5')],[r('4'),r('3')],[r('3','user','changed')],[r('3'),r('4'),r('5'),r('6')],[r('3'),r('3')]])a.throws(()=>c.mergeUp(prev,v));
});
const raw={format:c.FORMAT,version:1,canonical:false,fidelity:'rendered-dom',status:'completed',runId:'run',title:'測試',chatId:'abc',sourceUrl:'https://chatgpt.com/c/abc',startedAt:'2026-11-25T00:00:00Z',finishedAt:'2026-11-25T00:01:00Z',count:2,rows:[{...r('1'),index:0},{...r('2','assistant'),index:1}],warnings:[],error:null,evidence:{bottomReached:true,topReached:true,bottomStableMs:3100,topStableMs:8400,continuity:true,firstId:'1',lastId:'2'}};
test('independent raw import requires boundary evidence; incomplete is not classifiable',()=>{
 a.equal(c.validateRaw(raw).size,2);
 a.throws(()=>c.validateRaw({...raw,evidence:{...raw.evidence,topStableMs:100}}));
 a.throws(()=>c.validateRaw({...raw,canonical:true}));a.throws(()=>c.validateRaw({...raw,chatId:'wrong'}));
 const hash='a'.repeat(64),data={format:c.CLASS,version:1,chatId:'abc',sourceSha256:hash,items:[{id:'i',title:'交接',category:'交接稿',messageIds:['1']}]};
 a.deepEqual(c.validateClassification(raw,data,hash),{items:1,covered:1,total:2});
 a.throws(()=>c.validateClassification({...raw,status:'failed'},data,hash));
 a.throws(()=>c.validateClassification(raw,{...data,sourceSha256:'b'.repeat(64)},hash));
 a.throws(()=>c.validateClassification(raw,{...data,items:[{...data.items[0],messageIds:['not-real']}]},hash));
 a.throws(()=>c.validateClassification(raw,{...data,items:[{...data.items[0],text:'rewrite'}]},hash));
});

test('top/bottom proof requires stable exact boundaries and respects known accessibility ordinals',()=>{
 const rows=[r('1'),r('2','assistant'),r('3')];
 a.equal(c.edgeProof(rows,rows,{edge:'top',atEdge:true,stableMs:8500,position:1,total:3}),true);
 a.equal(c.edgeProof(rows.slice(1),rows,{edge:'top',atEdge:true,stableMs:8500}),false);
 a.equal(c.edgeProof(rows,rows,{edge:'top',atEdge:true,stableMs:8500,position:2,total:4}),false);
 a.equal(c.edgeProof(rows,rows,{edge:'top',atEdge:true,stableMs:8500,loading:true}),false);
 a.equal(c.edgeProof(rows,rows,{edge:'bottom',atEdge:true,stableMs:3500,position:2,total:3}),false);
 a.equal(c.edgeProof(rows,rows,{edge:'bottom',atEdge:true,stableMs:3500,position:3,total:3}),true);
});
test('attachment-only rows accepted, repeated source IDs and positional evidence rejected',()=>{
 const media={...r('media'),text:'',attachments:[{kind:'attachment-reference',label:'file.pdf',url:null}]};
 a.equal(c.validateRows([media]).size,1);
 a.throws(()=>c.validateRows([{...media,attachments:[]}]));
 a.throws(()=>c.validateRows([{...media,identityBasis:'position'}]));
 a.throws(()=>c.validateRows([media,media]));
});

test('ten-message sample stops at ten, allows proven short chats, and cannot be imported as full history',()=>{
 const rows=Array.from({length:13},(_,i)=>({...r(String(i),i%2?'assistant':'user'),index:i}));
 a.equal(c.sampleReady(rows,false,false),false);
 a.equal(c.sampleReady(rows.slice(0,9),true,false),false);
 a.equal(c.sampleReady(rows.slice(0,9),true,true),true);
 a.equal(c.sampleReady(rows,true,false),true);
 a.deepEqual(c.sampleRows(rows).map(x=>x.id),rows.slice(3).map(x=>x.id));
 const tail=c.sampleRows(rows).map((x,index)=>({...x,index}));
 const sample={...raw,format:c.SAMPLE,scope:'sample-10',sampleLimit:10,importable:false,count:10,rows:tail,evidence:{...raw.evidence,topReached:false,topStableMs:0,firstId:'3',lastId:'12'}};
 a.equal(c.validateSample(sample).size,10);
 a.throws(()=>c.validateRaw(sample));a.throws(()=>c.validateRaw({...sample,format:c.FORMAT}));
 a.throws(()=>c.validateClassification(sample,{},'a'.repeat(64)));
 a.throws(()=>c.validateSample({...sample,count:9,rows:tail.slice(1)}));
 a.equal(c.validateSample({...sample,count:2,rows:raw.rows,evidence:raw.evidence}).size,2);
 a.equal(c.validateSample({...sample,status:'failed',count:0,rows:[],error:'failed'}).size,0);
});

test('temporary image references can rotate while preserving raw URL and evidence; other changes remain fatal',()=>{
 const old={...r('image'),attachments:[{kind:'image-reference',label:'附件',url:'blob:https://chatgpt.com/11111111-1111-4111-8111-111111111111'}]};
 const fresh={...old,attachments:[{...old.attachments[0],url:'blob:https://chatgpt.com/22222222-2222-4222-8222-222222222222'}]};
 const changes=[];a.deepEqual(c.mergeUp([old],[fresh],x=>changes.push(x)),[old]);a.equal(changes.length,1);a.equal(changes[0].bytesVerified,false);
 a.equal(c.fingerprint([old]),c.fingerprint([fresh]));
 for(const changed of [{...fresh,text:'正文改變'},{...fresh,structure:[{tag:'p',text:'改變'}]},{...fresh,attachments:[]},{...fresh,attachments:[{...fresh.attachments[0],label:'不同附件'}]},{...fresh,attachments:[{...fresh.attachments[0],url:'https://example.com/new.png'}]}]){
  a.throws(()=>c.mergeUp([old],[changed]),err=>err.overlapEvidence.messageId==='image'&&err.overlapEvidence.fields.length>0);
 }
});
test('twenty-message bounded proof and generic title rejection',()=>{
 const rows=Array.from({length:20},(_,i)=>({...r(String(i)),index:i}));
 a.equal(c.sampleReady(rows.slice(0,14),true,false,20),false);a.equal(c.sampleReady(rows,true,false,20),true);
 const sample={...raw,format:c.SAMPLE,scope:'sample-20',sampleLimit:20,importable:false,count:20,rows,evidence:{...raw.evidence,firstId:'0',lastId:'19',topReached:false,topStableMs:0}};
 a.equal(c.validateSample(sample).size,20);a.throws(()=>c.validateRaw(sample));
 a.throws(()=>c.validateSample({...sample,scope:'sample-10'}));
 for(const title of ['新對話','New chat','ChatGPT','新聊天 - ChatGPT'])a.equal(c.chatTitle(title),'');
 a.equal(c.chatTitle('小貓前輩 - ChatGPT'),'小貓前輩');
});

test('adaptive scan accelerates over repeated windows, never resets no-growth deadline on scrolling',()=>{
 a.equal(c.scrollStep(1000,0),850);a.equal(c.scrollStep(1000,3),1500);a.equal(c.scrollStep(1000,8),2500);
 a.equal(c.noNewRows(1000,60999),false);a.equal(c.noNewRows(1000,61000),true);
 a.equal(c.noNewRows(60000,61000),false);
 a.throws(()=>c.mergeUp([r('3')],[r('1')]));
 a.deepEqual(c.mergeUp([r('3')],[r('1'),r('2'),r('3')]).map(x=>x.id),['1','2','3']);
});

test('actual historyRun exits no-growth despite continued scroll movements',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 let now=1000,output,positions=[];
 const rows=[r('1'),r('2','assistant')];
 const host={scrollTop:100000,scrollHeight:100100,clientHeight:100};
 const b={host,rows:[],sample:20,bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{}};
 const ctx={Date:{now:()=>now},pc:{...c,validateSample:()=>{}},state:{bulk:b},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>{h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to));positions.push(h.scrollTop)},historySettled:async()=>{now+=700;return rows},historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:()=>{},sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length}),historyDownload:d=>{output=d;return 'sample.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'failed');a.match(output.error,/60秒未取得新訊息/);a.equal(output.count,2);
 a.ok(b.scrollStats.noGrowthWindows>8);a.ok(positions.some((v,i)=>i>0&&positions[i-1]-v>=250));a.ok(now<75000);
});

test('downward auto-scroll jump is detected without mistaking height changes or small jitter',()=>{
 a.equal(c.scrollReset(7037,22200.8,22875,22875,674),true);
 a.equal(c.scrollReset(7037,7038,22875,22875,674),false);
 a.equal(c.scrollReset(7037,22200.8,25000,22875,674),false);
 a.equal(c.scrollReset(7037,5000,22875,22875,674),false);
});
test('scroll recovery returns to intended target, records the reset and does not claim new rows',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  async function historySettled('));
 const trace=[],b={host:{scrollTop:22200.8,scrollHeight:22875,clientHeight:674},scrollStats:{scrollResets:0},rows:[r('1')]};
 const ctx={pc:c,historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>h.scrollTop=to};
 vm.runInNewContext(block+';globalThis.recover=historyRecoverScroll;',ctx);
 a.equal(ctx.recover(b,7037,22875,'test').target,7037);a.equal(b.host.scrollTop,7037);a.equal(b.rows.length,1);a.equal(b.scrollStats.scrollResets,1);a.equal(trace[0].event,'scroll-reset');
 a.equal(ctx.recover(b,7037,22875,'test'),null);
});

test('late single generic user image observation enriches row, preserves evidence, never removes it',()=>{
 const old=r('late'),fresh={...old,attachments:[{kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/11111111-1111-4111-8111-111111111111'}]};
 const changes=[];
 const rows=c.mergeUp([old],[r('older'),fresh],x=>changes.push(x));
 a.deepEqual(rows,[r('older'),fresh]);a.deepEqual(old.attachments,[]);
 a.equal(changes[0].type,'image-reference-appeared');a.deepEqual(changes[0].previousAttachments,[]);a.equal(changes[0].attachmentCountVerified,false);
 a.deepEqual(c.mergeUp(rows,[old],x=>changes.push(x)),rows);
 a.equal(changes[1].type,'image-reference-not-observed');
 for(const candidate of [{...fresh,text:'changed'},{...fresh,attachments:[...fresh.attachments,...fresh.attachments]},{...fresh,attachments:[{...fresh.attachments[0],label:'其他'}]},{...fresh,attachments:[{...fresh.attachments[0],url:'https://example.com/file'}]}])a.throws(()=>c.mergeUp([old],[candidate]));
 a.throws(()=>c.mergeUp([{...old,role:'assistant'}],[{...fresh,role:'assistant'}]));
 a.throws(()=>c.mergeUp([fresh],[{...fresh,attachments:[...fresh.attachments,...fresh.attachments]}]));
 const rejected=[];a.throws(()=>c.mergeUp([old,r('next')],[fresh,r('next','user','changed')],x=>rejected.push(x)));a.deepEqual(rejected,[]);
});

test('predecessor settle reads without clicking even when a long message has a fold control',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  async function historySettled('),src.indexOf('  function historyGuard('));
 let now=1000,reads=0,clicks=0;const rows=[r('1')];
 const control={click:()=>clicks++};
 const b={host:{scrollTop:100,scrollHeight:1000,clientHeight:100},scrollStats:{expansionClicks:0,expansionRestores:0,fingerprintChanges:0},stabilityIssues:[]};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyLoading:()=>false,historyRoot:()=>({querySelectorAll:()=>[control]}),expandButtons:()=>[control],historyVisible:()=>true,historyRead:(host,onFold)=>{reads++;onFold({messageId:'1',label:'顯示較多'});return rows},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyStatus:()=>{},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 a.deepEqual(await ctx.settle(b),rows);a.equal(clicks,0);a.equal(reads,3);a.equal(b.scrollStats.expansionClicks,0);
 a.match(src,/await expandCollapsed\(4\)/);
});
test('passive text keeps complete DOM content and strips only a proven trailing UI control',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyReadText('),src.indexOf('  function historyRead(host'));
 let label='顯示較多',after='',contained=true;const observed=[];
 const control={get innerText(){return label},getAttribute:()=>null};
 const body={get innerText(){return '正文\n顯示較少\n'+label},contains:()=>contained,childNodes:[control]};
 const nestedControl={get innerText(){return label},getAttribute:()=>null};
 const owner={querySelectorAll:()=>[control,nestedControl]};
 const ctx={expandButtons:()=>[control],historyVisible:()=>true,EXPAND_LABEL:/^顯示較多$/,document:{createRange:()=>({setStartAfter:()=>{},setEnd:()=>{},toString:()=>after})}};
 vm.runInNewContext(block+';globalThis.read=historyReadText;',ctx);
 a.equal(ctx.read(body,owner,'1',x=>observed.push(x)),'正文\n顯示較少');
 label='顯示較少';a.equal(ctx.read(body,owner,'1',()=>{}),'正文\n顯示較少');
 after='真正的後續正文';a.equal(ctx.read(body,owner,'1',()=>{}),body.innerText);
 after='';contained=false;a.equal(ctx.read(body,owner,'1',()=>{}),body.innerText);
 a.equal(observed[0].fullTextVerified,false);
});

test('virtualized height changes do not mask a large jump to bottom',()=>{
 // Synthetic coordinates representing the observed failure pattern.
 a.equal(c.scrollRecoveryTarget(19586,40543.2,41217,40478,674),20325);
 a.equal(c.scrollRecoveryTarget(27064,41568,42242,41217,674),28089);
 a.equal(c.scrollRecoveryTarget(15271,40886.4,41560,41217,674),15614);
 // Normal prepend/resize, small shift near bottom, and upward movement.
 a.equal(c.scrollRecoveryTarget(19586,20325,41217,40478,674),null);
 a.equal(c.scrollRecoveryTarget(39800,40543.2,41217,40478,674),null);
 a.equal(c.scrollRecoveryTarget(19586,19000,41217,40478,674),null);
 a.equal(c.scrollRecoveryTarget(19586,35000,41217,40478,674),null);
});
test('settle recovers across height change before accepting stable rows without expanding',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000;const rows=[r('1')],trace=[],positions=[];
 const b={host:{scrollTop:40543.2,scrollHeight:41217,clientHeight:674},scrollStats:{scrollResets:0,fingerprintChanges:0},stabilityIssues:[]};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyLoading:()=>false,historyRead:()=>rows,historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyStatus:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to;positions.push(to)},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 a.deepEqual(await ctx.settle(b,{upward:true,target:19586,targetHeight:40478}),rows);
 a.deepEqual(positions,[20325]);a.equal(b.scrollStats.scrollResets,1);a.equal(trace[0].expectedHeight,40478);a.equal(trace[0].currentHeight,41217);
});

test('breakthrough activates at five resets, tries three increasing steps, resets after growth',()=>{
 const state={resets:4,attempts:0};
 a.equal(c.breakthroughStep(state,674),0);
 state.resets=5;a.equal(c.breakthroughStep(state,674),3370);
 state.attempts=1;a.equal(c.breakthroughStep(state,674),5055);
 state.attempts=2;a.equal(c.breakthroughStep(state,674),6740);
 state.attempts=3;a.equal(c.breakthroughStep(state,674),0);
 state.resets=0;state.attempts=0;a.equal(c.breakthroughStep(state,674),0);
 a.equal(c.frontierPosition({top:10000,height:500000},501000,674),11000);
 a.equal(c.frontierPosition(null,501000,674),null);
 // No new window is accepted simply because its coordinate is plausible.
 a.throws(()=>c.mergeUp([r('anchor')],[r('unknown')]));
});
test('five repeated resets recover from the accepted frontier and cap strong attempts',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  async function historySettled('));
 const trace=[],b={host:{scrollTop:499326,scrollHeight:500000,clientHeight:674},scrollStats:{scrollResets:0},rows:[r('anchor')],breakthrough:{resets:4,attempts:0,frontier:{id:'anchor',top:10000,height:500000}}};
 const ctx={pc:c,historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>h.scrollTop=to};
 vm.runInNewContext(block+';globalThis.recover=historyRecoverScroll;',ctx);
 for(const expected of [6630,4945,3260,10000]){
  b.host.scrollTop=499326;a.equal(ctx.recover(b,450000,500000,'test').target,expected);
 }
 a.equal(b.scrollStats.breakthroughAttempts,3);a.equal(b.rows.length,1);
 a.equal(trace.filter(x=>x.event==='breakthrough-attempt').length,3);
});

test('zero range and known minimum prevent false completed tail',()=>{
 a.equal(c.scrollRange(674,674),0);
 a.equal(c.fullCoverageGate(4,179,0,false),false);
 a.equal(c.fullCoverageGate(4,179,20000,true),false);
 a.equal(c.fullCoverageGate(179,179,20000,false),false);
 a.equal(c.fullCoverageGate(179,179,20000,true),true);
 const fake={...raw,scannerVersion:'0.10.19',evidence:{...raw.evidence,scrollTrace:[{scrollHeight:674,clientHeight:674}],breakthroughState:{frontier:{height:674}}}};
 a.throws(()=>c.validateRaw(fake),/無有效捲動距離/);
 a.throws(()=>c.validateRaw({...raw,scannerVersion:'0.10.20'}),/缺少可捲動容器/);
 a.equal(c.validateRaw({...raw,scannerVersion:'0.10.20',evidence:{...raw.evidence,knownMinimum:2,hostProof:{maxRange:2000,observedMovement:true}}}).size,2);
});

test('overlap retry coordinates are rebased after virtualized height growth',()=>{
 const anchor={top:7245.6,height:189467};
 a.equal(c.rejoinTarget(anchor,210101,674,0),27879.6);
 a.equal(c.rejoinTarget(anchor,207817,674,0),25595.6);
 a.equal(c.rejoinTarget(anchor,207817,674,0,false),7245.6);
 a.equal(c.rejoinTarget(anchor,207817,674,-674),24921.6);
 a.equal(c.rejoinTarget(anchor,1000,674,-100000),0);
 a.throws(()=>c.mergeUp([r('anchor')],[r('unrelated')]),/沒有重疊/);
});
test('rejoin recovery suppresses further breakthroughs without dropping reset evidence',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  async function historySettled('));
 const b={host:{scrollTop:209427,scrollHeight:210101,clientHeight:674},scrollStats:{scrollResets:0},rows:[r('anchor')],breakthrough:{resets:4,attempts:0,frontier:null}};
 const ctx={pc:c,historyTrace:()=>{},historyScroll:(h,to)=>h.scrollTop=to};
 vm.runInNewContext(block+';globalThis.recover=historyRecoverScroll;',ctx);
 const actual=ctx.recover(b,7245.6,189467,'test',false);
 a.equal(actual.target,27879.6);a.equal(b.breakthrough.resets,5);a.equal(b.breakthrough.attempts,0);
});
test('actual historyRun rejoins after height changes during an unsuccessful upward probe',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 let now=1000,output,up=0,targets=[];
 const tail=[r('tail')],older=[r('older'),r('tail')],host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
 const b={host,rows:[],sample:10,bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{}};
 const ctx={Date:{now:()=>now},pc:{...c,sampleReady:rs=>rs.length===2,validateSample:()=>{}},state:{bulk:b},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{now+=700;if(!o.upward)return tail;targets.push({target:o.target,allowBoost:o.allowBoost});if(++up===1){host.scrollHeight+=20000;return [r('unrelated')]}return older},historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:()=>{},sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length}),historyDownload:d=>{output=d;return 'sample.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'completed');a.equal(output.count,2);a.equal(targets[0].target,9915);a.equal(targets[1].target,29957.5);a.equal(targets[1].allowBoost,false);a.equal(b.scrollStats.rejoinSuccesses,1);
});

test('formal historyRun reaches half-step after overlap loss and rejects disjoint evidence',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 for(const valid of [true,false]){
  let now=1000,output,up=0,targets=[],events=[],identityCalls=0;
  const tail=[r('tail')],older=[r('older'),r('tail')],host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
  const b={mode:'predecessor-history',host,rows:[],sample:0,knownMinimum:2,hostProof:{maxRange:10000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{}};
  const ctx={Date:{now:()=>now},pc:{...c,edgeProof:()=>true,validateRaw:()=>{},fullCoverageGate:()=>true},state:{bulk:b},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{now+=700;if(!o.upward)return tail;targets.push({target:o.target,allowBoost:o.allowBoost});if(++up===1){host.scrollHeight+=20000;return [r('unrelated')]}if(valid){host.scrollTop=0;return older}return [r('unrelated')]},historyRejoinByIdentity:async()=>{identityCalls++;throw Error('identity detour forbidden')},historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event,data)=>events.push({event,data}),sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length,warnings:[],evidence:{continuity:status==='completed'}}),historyDownload:d=>{output=d;return 'formal.json'}};
  vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
  a.equal(identityCalls,0);a.equal(targets[0].target,9915);a.equal(targets[1].target,29957.5);
  a.equal(targets[1].allowBoost,false);
  if(valid){a.equal(output.status,'completed');a.equal(output.count,2);a.ok(events.some(x=>x.event==='rejoin-success'&&x.data.ratio===.5));}
  else{a.equal(output.status,'failed');a.equal(output.count,1);a.match(output.error,/無法核對前後視窗連續性/);}
 }
});

test('after remount formal scan tries advancing frontier only after old probes and preserves disjoint windows separately',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 for(const valid of [true,false]){
  let now=1000,output,up=0,targets=[],events=[];
  const tail=[r('tail')],older=[r('older'),r('tail')],first=[r('first'),r('older')],host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
  const b={mode:'predecessor-history',host,rows:[],sample:0,knownMinimum:3,hostProof:{maxRange:30000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{}};
  const ctx={Date:{now:()=>now},pc:{...c,edgeProof:(rows,all,o)=>o.edge==='bottom'||rows[0]?.id===first[0].id,validateRaw:()=>{},fullCoverageGate:()=>true},state:{bulk:b},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{now+=700;if(!o.upward)return tail;targets.push(o.target);up++;if(up===1){host.scrollTop=8000;return older}if(up===2){host.scrollTop=0;return [older[0]]}if(up===3){host.scrollHeight=30100;return [r('unrelated')]}if(valid&&o.target===28000){host.scrollTop=0;return first}return [r('unrelated')]},historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event,data)=>events.push({event,data}),sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length,warnings:[],evidence:{continuity:status==='completed'}}),historyDownload:d=>{output=d;return 'formal.json'}};
  vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
  const probes=events.filter(x=>x.event==='rejoin-attempt');
  const fallback=probes.findIndex(x=>x.data.basis==='verified-frontier');
  a.ok(fallback>0);a.equal(probes[fallback].data.target,28000);
  a.equal(b.unjoinedWindows.length,1);a.equal(b.unjoinedWindows[0].importable,false);
  a.equal(b.unjoinedWindows[0].rows[0].id,r('unrelated').id);
  a.ok(!b.rows.some(x=>x.id===r('unrelated').id));
  if(valid){a.equal(output.status,'completed');a.equal(output.count,3);a.ok(events.some(x=>x.event==='rejoin-success'&&x.data.basis==='verified-frontier'))}
  else{a.equal(output.status,'failed');a.equal(output.count,2)}
 }
});

test('two distinct delayed generic images enrich empty or exact ordered subset observations',()=>{
 const old=r('multi'),img=i=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/'+i.repeat(8)+'-1111-4111-8111-111111111111'});
 const fresh={...old,attachments:[img('1'),img('2')]},changes=[];
 a.deepEqual(c.mergeUp([old],[fresh],x=>changes.push(x)),[fresh]);
 a.equal(changes[0].currentAttachments.length,2);
 a.deepEqual(c.mergeUp([fresh],[old]),[fresh]);
 a.deepEqual(c.mergeUp([{...old,attachments:[img('1')]}],[fresh]),[fresh]);
 a.throws(()=>c.mergeUp([{...old,attachments:[img('3')]}],[fresh]));
 a.throws(()=>c.mergeUp([old],[{...fresh,attachments:[img('1'),img('1')]}]));
 a.throws(()=>c.mergeUp([old],[{...fresh,text:'changed'}]));
});
test('resume checkpoint rejects samples, false edges, other chats and unverified inherited checkpoints',()=>{
 const cp={...raw,status:'failed',scannerVersion:'0.10.21',error:'stopped',evidence:{...raw.evidence,topReached:false,continuity:false,windows:3,hostProof:{maxRange:2000,observedMovement:true}}};
 const rows=c.validateCheckpoint(cp,raw.sourceUrl);
 a.deepEqual(rows,[r('1'),r('2','assistant')]);
 a.throws(()=>c.validateCheckpoint(raw,raw.sourceUrl));
 a.throws(()=>c.validateCheckpoint(cp,'https://chatgpt.com/c/other'));
 a.throws(()=>c.validateCheckpoint({...cp,evidence:{...cp.evidence,hostProof:{maxRange:0,observedMovement:false}}},raw.sourceUrl));
 a.throws(()=>c.validateCheckpoint({...cp,evidence:{...cp.evidence,resume:{tailVerified:true,frontierVerified:false}}},raw.sourceUrl));
});
test('resume validates tail, fast return interior, and two adjacent frontier rows without accepting gaps',()=>{
 const saved=Array.from({length:30},(_,i)=>r(String(i)));
 const seeded=c.resumeSeed(saved,saved.slice(-3));
 a.equal(seeded.minIndex,27);a.equal(seeded.rows.length,30);a.equal(seeded.frontier,false);
 a.equal(c.resumeStep(674,27),3370);a.equal(c.resumeStep(674,12),0);
 a.throws(()=>c.resumeSeed(saved,saved.slice(5,10)));
 a.throws(()=>c.resumeSeed(saved,[saved[27],saved[29]]));
 a.throws(()=>c.resumeSeed(saved,[saved[28],{...saved[29],text:'different'}]));
 a.equal(c.resumeWindow(saved,saved.slice(0,1)).frontier,false);
 a.equal(c.resumeWindow(saved,saved.slice(0,2)).frontier,true);
 a.deepEqual(c.mergeUp(saved,[r('earlier'),...saved.slice(0,2)]).map(x=>x.id),['earlier',...saved.map(x=>x.id)]);
 a.throws(()=>c.validateRaw({...raw,evidence:{...raw.evidence,resume:{baseCount:2,tailVerified:true,frontierVerified:false,sourceSha256:'a'.repeat(64)}}}));
});

test('actual historyRun resumes from a validated tail, fast returns and then extends the checkpoint',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 const saved=Array.from({length:30},(_,i)=>r(String(i))),older=r('older');
 let now=1000,output,up=0;const trace=[],targets=[];
 const host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
 const b={host,rows:[],sample:0,knownMinimum:30,resumeRows:saved,resume:{baseCount:30,tailVerified:false,frontierVerified:false,minIndex:30,checkedWindows:0},hostProof:{maxRange:10000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{},chat:'/c/abc'};
 const ctx={Date:class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}},pc:{...c,validateRaw:()=>{}},state:{bulk:b},chrome:{storage:{local:{set:async()=>{}}}},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{
   now+=1000;if(!o.upward)return saved.slice(-3);
   targets.push(o.target);up++;
   if(up===1)return saved.slice(24,28);
   if(up===2)return saved.slice(8,12);
   if(up===3)return saved.slice(0,3);
   host.scrollTop=0;return [older,...saved.slice(0,3)];
 },historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push(event),sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length,rows:b.rows,evidence:{resume:b.resume}}),historyDownload:d=>{output=d;return 'resume.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'completed',output.error);a.equal(output.count,31);a.equal(output.rows[0].id,'older');
 a.equal(output.evidence.resume.tailVerified,true);a.equal(output.evidence.resume.frontierVerified,true);
 a.equal(targets[0],9500);a.ok(trace.includes('resume-tail-verified'));a.ok(trace.includes('resume-frontier-verified'));
});

test('repeated recovery destinations lock for three attempts instead of chasing alternating heights',()=>{
 const p={};a.equal(c.recoveryCycle(p,2982,674).delay,180);
 a.equal(c.recoveryCycle(p,8625,674).detected,false);
 const lock=c.recoveryCycle(p,2982,674);a.equal(lock.detected,true);a.equal(lock.destination,2982);a.equal(lock.delay,800);
 a.equal(c.recoveryCycle(p,8625,674).destination,2982);
 a.equal(c.recoveryCycle(p,2982,674).delay,2400);
 a.equal(c.recoveryCycle(p,8625,674).exhausted,true);
});
test('actual historySettled bounds recovery cycle and emits recoverable error',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000;const trace=[],delays=[];
 const b={host:{scrollTop:761642,scrollHeight:762316,clientHeight:674},scrollStats:{scrollResets:0},rows:[r('anchor')],breakthrough:{resets:0,attempts:3,frontier:null}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to},sleep:async ms=>{now+=ms;delays.push(ms);b.host.scrollHeight=b.host.scrollHeight===762316?756683:762316;b.host.scrollTop=b.host.scrollHeight-674}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 await a.rejects(ctx.settle(b,{upward:true,target:2982,targetHeight:756683,allowBoost:false}),e=>e.code==='HISTORY_RECOVERY_RETRY');
 a.equal(b.scrollStats.recoveryCycles,1);a.ok(delays.includes(800));a.ok(delays.includes(1600));a.ok(b.scrollStats.scrollResets<=9);
 a.equal(b.rows.length,1);
});
test('actual historyRun tries another overlap plan after bounded recovery failure',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 let now=1000,output,up=0;const targets=[];
 const tail=[r('tail')],older=[r('older'),r('tail')],host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
 const b={host,rows:[],sample:10,bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{}};
 const ctx={Date:{now:()=>now},pc:{...c,sampleReady:rs=>rs.length===2,validateSample:()=>{}},state:{bulk:b},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{now+=700;if(!o.upward)return tail;targets.push(o);if(++up===1)throw Object.assign(Error('頁面反覆自動返回底端；本次定位策略無法穩定'),{code:'HISTORY_RECOVERY_RETRY'});return older},historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:()=>{},sleep:async ms=>{now+=ms},historyPayload:(b,status,error)=>({status,error,count:b.rows.length}),historyDownload:d=>{output=d;return 'sample.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'completed');a.equal(output.count,2);a.equal(targets[1].allowBoost,false);a.equal(b.scrollStats.recoveryPlanRetries,1);
});

test('two resets per stable old window retain cross-window cycle evidence',()=>{
 const state={resets:4,attempts:3};
 let p=c.recoveryPolicy(state);
 c.recoveryCycle(p,10199.8,674);c.recoveryCycle(p,15832.8,674);
 // A successful read of the same old window is not historical progress.
 p=c.recoveryPolicy(state);
 const lock=c.recoveryCycle(p,10199.8,674);
 a.equal(lock.detected,true);a.equal(lock.crossWindow,true);a.equal(lock.destination,10199.8);
 a.equal(c.recoveryCycle(p,15832.8,674).destination,10199.8);
 p=c.recoveryPolicy(state);
 a.equal(c.recoveryCycle(p,10199.8,674).delay,2400);
 a.equal(c.recoveryCycle(p,15832.8,674).exhausted,true);
 c.alternateRecoveryPolicy(state);a.equal(state.recoveryAvoidFrontier,true);
 a.equal(c.recoveryPolicy(state).locked,null);
 c.clearRecoveryPolicy(state);a.equal(state.recoveryAvoidFrontier,undefined);
 a.deepEqual(c.recoveryPolicy(state).recent,[]);
});
test('actual historyRecoverScroll preserves a new probe rather than competing frontier compensation',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  async function historySettled('));
 const b={host:{scrollTop:765609,scrollHeight:766283,clientHeight:674},scrollStats:{scrollResets:0},rows:[r('anchor')],breakthrough:{resets:4,attempts:3,frontier:{id:'anchor',top:5700.8,height:761784}}};
 const ctx={pc:c,historyTrace:()=>{},historyScroll:(h,to)=>h.scrollTop=to};
 vm.runInNewContext(block+';globalThis.recover=historyRecoverScroll;',ctx);
 a.ok(Math.abs(ctx.recover(b,14137.4,766273,'test').target-10199.8)<.01);
 c.alternateRecoveryPolicy(b.breakthrough);b.host.scrollTop=765609;
 a.equal(ctx.recover(b,14137.4,766273,'test',false).target,14137.4);
 a.equal(b.scrollStats.frontierRestores,1);
});
test('actual historySettled detects A/B/A across independently stable old windows',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,phase=0,scrolls=0;const trace=[],rows=[r('old')];
 const b={host:{scrollTop:765609,scrollHeight:766283,clientHeight:674},scrollStats:{scrollResets:0,fingerprintChanges:0},stabilityIssues:[],rows,breakthrough:{resets:0,attempts:3,frontier:{id:'old',top:5700.8,height:761784}}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>rows,historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to;scrolls++},sleep:async ms=>{now+=ms;if(phase===0&&scrolls===1){b.host.scrollHeight=771916;b.host.scrollTop=771242}}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 await ctx.settle(b,{upward:true,target:14137.4,targetHeight:766273,allowBoost:false});
 a.equal(b.scrollStats.scrollResets,2);a.equal(b.scrollStats.recoveryCycles,undefined);
 phase=1;b.host.scrollHeight=766283;b.host.scrollTop=765609;
 await ctx.settle(b,{upward:true,target:14137.4,targetHeight:766273,allowBoost:false});
 a.equal(b.scrollStats.crossWindowCycles,1);
 a.equal(trace.find(x=>x.event==='recovery-cycle').crossWindow,true);
 a.equal(b.rows.length,1);
});

test('only proven composite code label and span split is equivalent; preserve both observations',()=>{
 const code='line one\n\nline two 99.7%',text='before\n'+code+'\nafter';
 const row={...r('code','assistant'),text,contentBasis:'composite-after-user-dom',structure:[{tag:'code',text:code}],domTextSegments:[{tag:'span',text:'before'},{tag:'span',text:code},{tag:'span',text:'after'}]};
 const metrics=x=>({...x,sourceTextNodes:x.domTextSegments.length,sourceTextCharacters:x.domTextSegments.reduce((n,z)=>n+z.text.length,0)});
 const a0=metrics(row),b0=metrics({...row,text:'before\n程式碼\n'+code+'\nafter',domTextSegments:[row.domTextSegments[0],{tag:'div',text:'程式碼'},{tag:'span',text:'line one'},{tag:'span',text:'\n\n'},{tag:'span',text:'line two 99'},{tag:'span',text:'.7%'},row.domTextSegments[2]]});
 const changes=[];a.deepEqual(c.mergeUp([a0],[b0],x=>changes.push(x)),[a0]);a.equal(changes[0].type,'code-render-label-variant');a.deepEqual(changes[0].current,b0);
 a.deepEqual(c.mergeUp([b0],[a0]),[b0]);
 a.throws(()=>c.mergeUp([a0],[{...b0,structure:[]}]));
 a.throws(()=>c.mergeUp([a0],[{...b0,text:b0.text.replace('99.7','99.8')}]));
 a.throws(()=>c.mergeUp([a0],[metrics({...b0,domTextSegments:b0.domTextSegments.map((z,i)=>i===1?{...z,tag:'span'}:z)})]));
 a.throws(()=>c.mergeUp([a0],[{...b0,sourceTextNodes:99}]));
});
test('bottom escape requires repeated actual edge resets, limited to two until progress',()=>{
 const state={resets:5};
 a.equal(c.bottomEscape(state,500,50000,51000,674),null);
 for(let i=0;i<2;i++)a.equal(c.bottomEscape(state,500,50326,51000,674),null);
 a.equal(c.bottomEscape(state,500,50326,51000,674),49989);
 for(let i=0;i<2;i++)a.equal(c.bottomEscape(state,500,50326,51000,674),null);
 a.equal(c.bottomEscape(state,500,50326,51000,674),49989);
 for(let i=0;i<4;i++)a.equal(c.bottomEscape(state,500,50326,51000,674),null);
 c.clearRecoveryPolicy(state);a.equal(state.bottomEscapeAttempts,undefined);
});
test('actual settle nudges up from bottom before returning to upper target',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000;const trace=[],moves=[],rows=[r('anchor')];
 const b={host:{scrollTop:50326,scrollHeight:51000,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:4,attempts:3,frontier:null,bottomEscapeHits:2}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>rows,historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push(event),historyScroll:(h,to)=>{h.scrollTop=to;moves.push(to)},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 await ctx.settle(b,{upward:true,target:500,targetHeight:51000,allowBoost:false});
 a.deepEqual(moves,[49989,500]);a.equal(b.scrollStats.bottomEscapeAttempts,1);a.equal(b.scrollStats.bottomEscapeDepartures,1);a.ok(trace.includes('bottom-escape-return'));a.equal(b.rows.length,1);
});

test('long alternate recovery can escape a far bottom even after two direct attempts, but is bounded',()=>{
 const state={resets:53,bottomEscapeAttempts:2,recoveryAvoidFrontier:true};
 for(let i=0;i<2;i++)a.equal(c.bottomEscape(state,1998.8,842380,843054,674),null);
 a.equal(c.bottomEscape(state,1998.8,842380,843054,674),842043);
 for(let i=0;i<2;i++)a.equal(c.bottomEscape(state,2841.3,842380,843054,674),null);
 a.equal(c.bottomEscape(state,2841.3,842380,843054,674),842043);
 for(let i=0;i<4;i++)a.equal(c.bottomEscape(state,2841.3,842380,843054,674),null);
 a.equal(c.escapeStageCount(842043,1998.8,674),13);
 a.equal(c.escapeStageCount(1410338,0,674),21);
 a.equal(c.escapeStageCount(5000000,0,674),24);
 a.equal(c.escapeStageCount(49989,500,674),1);
 a.equal(c.escapeStageTarget(100,0,2),50);
});
test('actual settle stages the long bottom return; verifies stable rows after landing',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000;const trace=[],moves=[],rows=[r('anchor')];
 const b={host:{scrollTop:842380,scrollHeight:843054,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:53,attempts:0,frontier:null,bottomEscapeHits:2,bottomEscapeAttempts:2,recoveryAvoidFrontier:true}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>rows,historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push(event),historyScroll:(h,to)=>{moves.push(to);h.scrollTop=Math.abs(h.scrollTop-to)>180000?842380:to},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 const result=await ctx.settle(b,{upward:true,target:1998.8,targetHeight:843054,allowBoost:false});
 a.deepEqual(result,rows);a.equal(moves.length,14);a.equal(moves[0],842043);a.ok(Math.abs(moves.at(-1)-1998.8)<.01);
 a.equal(b.scrollStats.stagedReturnLandings,13);a.equal(b.scrollStats.stagedReturnArrivals,1);a.equal(b.rows.length,1);
 a.ok(trace.includes('bottom-escape-arrived'));
});
test('actual long staged return fails closed when an intermediate waypoint snaps back',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,reads=0;const trace=[],rows=[r('anchor')];
 const b={host:{scrollTop:842380,scrollHeight:843054,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:53,attempts:0,frontier:null,bottomEscapeHits:2,bottomEscapeAttempts:2,recoveryAvoidFrontier:true}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>{reads++;return rows},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event)=>trace.push(event),historyScroll:(h,to)=>{h.scrollTop=Math.abs(h.scrollTop-to)>50000?842380:to},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 await a.rejects(ctx.settle(b,{upward:true,target:1998.8,targetHeight:843054,allowBoost:false}),e=>e.code==='HISTORY_RECOVERY_RETRY');
 a.equal(reads,0);a.equal(b.scrollStats.stagedReturnArrivals,undefined);a.equal(b.rows.length,1);a.ok(trace.includes('bottom-escape-stage-failed'));
});

// Synthetic coordinates only. Height changes may occur below a commanded waypoint.
for(const basis of ['direct','height-rebased','snap'])test('staged return with changing height: '+basis,async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,reads=0,moves=0;const trace=[],rows=[r('anchor')];
 const b={host:{scrollTop:838528,scrollHeight:839202,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:53,attempts:0,frontier:null,bottomEscapeHits:2,bottomEscapeAttempts:2,recoveryAvoidFrontier:true}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>{reads++;return rows},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to;if(++moves===2){if(basis==='snap'){h.scrollHeight+=947;h.scrollTop=h.scrollHeight-h.clientHeight}else{h.scrollHeight-=947;if(basis==='height-rebased')h.scrollTop-=947}}},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 const run=ctx.settle(b,{upward:true,target:3206.8,targetHeight:839202,allowBoost:false});
 if(basis==='snap'){await a.rejects(run,e=>e.code==='HISTORY_RECOVERY_RETRY');a.equal(reads,0);a.equal(b.scrollStats.stagedReturnArrivals,undefined);a.equal(trace.find(x=>x.event==='bottom-escape-stage').held,false)}
 else{a.deepEqual(await run,rows);a.equal(trace.find(x=>x.event==='bottom-escape-stage').landingBasis,basis);a.equal(b.scrollStats.stagedReturnLandings,13);a.equal(b.scrollStats.stagedReturnArrivals,1);a.ok(reads>0)}
 a.equal(b.rows.length,1);a.ok(now<61000);
});

// Intermediate reflow is bounded by the two coordinate frames, not identity evidence.
test('observed mixed-height intermediate landing is allowed but final landing and bottom snap are rejected',()=>{
 const first={start:851288,waypoint:785940.9538386419,actual:785070.375,height:852299,nowHeight:850315,viewport:674};
 const second={start:851276.8125,waypoint:786061.0884540265,actual:785191.1875,height:852288,nowHeight:850305,viewport:674};
 for(const v of [first,second]){a.equal(c.escapeLanding(v),'height-envelope');a.equal(c.escapeLanding({...v,final:true}),null);a.equal(c.escapeLanding({...v,actual:v.nowHeight-v.viewport}),null);a.equal(c.escapeLanding({...v,actual:v.actual-10000}),null)}
 a.equal(c.escapeLanding({...first,actual:first.start-5}),null);
});
test('actual staged return accepts mixed height intermediate landing and reaches strict final landing',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,moves=0,reads=0;const trace=[],rows=[r('anchor')];
 const b={host:{scrollTop:851625,scrollHeight:852299,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:53,attempts:0,frontier:null,bottomEscapeHits:2,bottomEscapeAttempts:2,recoveryAvoidFrontier:true}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>{reads++;return rows},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to;if(++moves===2){h.scrollHeight-=1984;h.scrollTop-=870.58}},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 a.deepEqual(await ctx.settle(b,{upward:true,target:1776.4,targetHeight:852299,allowBoost:false}),rows);
 a.equal(b.scrollStats.stagedEnvelopeLandings,1);a.equal(b.scrollStats.stagedReturnArrivals,1);a.equal(b.rows.length,1);a.ok(reads>0);a.equal(trace.find(x=>x.event==='bottom-escape-stage').landingBasis,'height-envelope');
});
test('actual bottom snap makes next long return smaller without counting a landing',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,moves=0;const trace=[],rows=[r('anchor')];
 const b={host:{scrollTop:842380,scrollHeight:843054,clientHeight:674},scrollStats:{scrollResets:0},rows,breakthrough:{resets:53,attempts:0,frontier:null,bottomEscapeHits:2,bottomEscapeAttempts:2,recoveryAvoidFrontier:true}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>rows,historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{h.scrollTop=to;if(++moves===2)h.scrollTop=h.scrollHeight-h.clientHeight},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 await a.rejects(ctx.settle(b,{upward:true,target:1998.8,targetHeight:843054,allowBoost:false}),e=>e.code==='HISTORY_RECOVERY_RETRY');
 a.equal(b.breakthrough.stagedEscapeBackoff,2);a.equal(b.scrollStats.stagedReturnLandings,undefined);a.equal(b.scrollStats.stagedReturnBackoffs,1);
 b.breakthrough.bottomEscapeHits=2;
 a.deepEqual(await ctx.settle(b,{upward:true,target:1998.8,targetHeight:843054,allowBoost:false}),rows);
 a.deepEqual(trace.filter(x=>x.event==='bottom-escape-return').map(x=>x.stages),[13,26]);a.equal(b.scrollStats.stagedReturnLandings,26);a.equal(b.rows.length,1);c.clearRecoveryPolicy(b.breakthrough);a.equal(b.breakthrough.stagedEscapeBackoff,undefined);
});

// Synthetic references, no private chat text or URLs.
test('exact ordered attachment subset preserves both snapshots and allows strict adjacent merge',()=>{
 const img=i=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/'+i.repeat(8)+'-1111-4111-8111-111111111111'});
 const A=img('1'),B=img('2'),C=img('3'),old={...r('anchor'),attachments:[A]},live={...old,attachments:[B,A]},tail=r('tail','assistant'),earlier=r('earlier'),changes=[];
 a.deepEqual(c.mergeUp([old,tail],[earlier,live,tail],x=>changes.push(x)),[earlier,live,tail]);
 a.deepEqual(old.attachments,[A]);a.equal(changes[0].type,'image-reference-subset-enriched');
 a.deepEqual(changes[0].previousAttachments,[A]);a.deepEqual(changes[0].currentAttachments,[B,A]);
 a.equal(changes[0].bytesVerified,false);a.equal(changes[0].attachmentCountVerified,false);
 a.deepEqual(c.mergeUp([live,tail],[old,tail],x=>changes.push(x)),[live,tail]);a.equal(changes[1].type,'image-reference-subset-not-observed');
 for(const bad of [{...old,attachments:[B,C]},{...old,attachments:[A,A]},{...old,attachments:[A,{...B,label:'other'}]},{...old,attachments:[A,{...B,url:'https://example.com/image'}]},{...live,text:'changed'},{...live,structure:[{tag:'b',text:'changed'}]}])a.throws(()=>c.mergeUp([old,tail],[bad,tail]));
 a.throws(()=>c.mergeUp([live,tail],[{...live,attachments:[A,B,C]},tail]));
 a.throws(()=>c.mergeUp([old,tail],[earlier,live,r('unrelated'),tail]));
});

test('trusted wheel observation is passive, scoped and bounded',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyObserveWheel('),src.indexOf('  function historyStatus('));
 const ctx={};vm.runInNewContext(block+';globalThis.observe=historyObserveWheel;',ctx);
 const host={contains:x=>x==='inside',scrollTop:123,scrollHeight:456},b={host,rows:[r('anchor')]};
 ctx.observe(b,{isTrusted:false,target:'inside',deltaY:-30,deltaMode:0});
 ctx.observe(b,{isTrusted:true,target:'outside',deltaY:-30,deltaMode:0});
 a.equal(b.trustedWheelCount,undefined);
 for(let i=0;i<65;i++)ctx.observe(b,{isTrusted:true,target:'inside',deltaY:-30,deltaMode:0});
 a.equal(b.trustedWheelCount,65);a.equal(b.trustedWheelTrace.length,64);a.equal(b.trustedWheelOverflow,1);a.equal(b.trustedWheelTrace[0].scrollTop,123);a.equal(host.scrollTop,123);a.equal(b.rows.length,1);
});

test('predecessor status panel stays at bottom, supports compact view and moves without scrolling',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyPanelButton('),src.indexOf('  function historyAtBottom('));
 const element=()=>({style:{},children:[],hidden:false,setAttribute(k,v){this[k]=v},append(...nodes){this.children.push(...nodes)}});
 const ctx={document:{createElement:element},window:{innerWidth:450}};vm.runInNewContext(block+';globalThis.controls=historyPanelControls;globalThis.status=historyStatus;',ctx);
 const pane=element(),b={info:element(),summary:element(),download:{hidden:true},rows:[r('anchor')]};
 const bar=ctx.controls(pane,b);a.equal(pane.style.left,'50%');a.equal(pane.style.right,'auto');a.equal(pane.style.transform,'translateX(-50%)');a.equal(b.info.hidden,true);a.equal(bar.children[1].textContent,'移到右下');
 ctx.status(b,'測試');a.match(b.summary.textContent,/已保全 1 則/);a.match(b.info.textContent,/測試/);
 bar.children[1].onclick();a.equal(pane.style.right,'12px');a.equal(pane.style.left,'auto');a.equal(pane.style.transform,'none');a.equal(bar.children[1].textContent,'移到左下');
 bar.children[1].onclick();a.equal(pane.style.right,'auto');a.equal(pane.style.left,'12px');a.equal(pane.style.transform,'none');
 bar.children[1].onclick();a.equal(pane.style.left,'50%');a.equal(pane.style.transform,'translateX(-50%)');
 bar.children[0].onclick();a.equal(b.info.hidden,false);bar.children[0].onclick();a.equal(b.info.hidden,true);
 b.showPanelDetails();a.equal(b.info.hidden,false);b.download.hidden=false;ctx.status(b,'已下載');a.match(b.summary.textContent,/已結束/);
 a.equal(b.rows.length,1);a.equal(src.includes("top:auto;box-sizing:border-box;max-width:calc(100vw - 24px)"),true);
 a.equal(src.includes("active.scrollIntoView({block:'nearest'})"),false);
});

test('native history retry targets only unique sibling button outside turns',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('));
 const ctx={historyVisible:n=>n.visible!==false};vm.runInNewContext(block+';globalThis.find=historyNativeFailure;',ctx);
 const row={closest:()=>null,children:[]},status={textContent:'無法載入較早的訊息',closest:()=>null,parentElement:row},button={tagName:'BUTTON',textContent:'重試',getAttribute:()=>null};
 row.children=[status,button];const host={querySelectorAll:()=>[status],contains:n=>n===row};
 a.equal(ctx.find(host).button,button);status.closest=()=>({});a.equal(ctx.find(host),null);status.closest=()=>null;
 row.children=[status,button,{...button}];a.equal(ctx.find(host).reason,'ambiguous-button');row.children=[status,button];
 button.disabled=true;a.equal(ctx.find(host).reason,'disabled-button');button.disabled=false;
 status.textContent='正在載入較早的訊息…';a.equal(ctx.find(host),null);
});
test('native retry is bounded, deadline-preserving, and never certifies rows',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('));
 for(const mode of ['clear','persistent','deadline','ambiguous']){
  let now=1000,clicks=0,present=true;
  const row={closest:()=>null,children:[]},status={textContent:'無法載入較早的訊息',closest:()=>null,parentElement:row},button={tagName:'BUTTON',textContent:'重試',getAttribute:()=>null,click(){clicks++;if(mode==='clear')present=false}};
  row.children=[status,button];if(mode==='ambiguous')row.children.push({...button});
  const host={querySelectorAll:()=>present?[status]:[],contains:n=>n===row,scrollTop:0,scrollHeight:537121};
  const b={host,rows:[r('anchor')]};class Clock extends Date{constructor(){super(now)}static now(){return now}}
  const ctx={Date:Clock,historyVisible:()=>true,historyGuard:()=>{},historyStatus:()=>{},sleep:async ms=>{now+=ms}};
  vm.runInNewContext(block+';globalThis.retry=historyNativeRetry;',ctx);
  const run=ctx.retry(b,mode==='deadline'?1500:61000);
  if(mode==='clear'){a.equal(await run,true);a.equal(clicks,1);a.equal(b.nativeHistoryRetry.cleared,1)}
  else{await a.rejects(run,/原生歷史載入失敗/);a.equal(clicks,mode==='persistent'?8:mode==='deadline'?1:0);a.equal(b.nativeHistoryRetry.cleared,0)}
  a.equal(b.rows.length,1);a.equal(host.scrollTop,0);a.equal(b.resume,undefined);
  if(mode==='deadline')a.equal(now,1500);
 }
});
test('history progress timeout includes false top and retry cannot reset it',()=>{
 const fs=require('node:fs'),path=require('node:path');const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const run=src.slice(src.indexOf('  async function historyRun('),src.indexOf('  async function historyBegin('));
 a.match(run,/const growthLimit=b.sample\|\|b.isolated\?60000:180000;/);
 a.match(run,/const deadline=lastGrowth\+growthLimit;/);
 a.equal((run.match(/pc\.noNewRows\(lastGrowth,Date.now\(\),growthLimit\)/g)||[]).length,2);
 a.doesNotMatch(run,/noNewRows\(lastGrowth,Date.now\(\),growthLimit\)&&pos>2/);
 a.match(run,/nativeRetried\?null:target/);
});

test('native error cannot certify top while visible',()=>{
 const fs=require('node:fs'),path=require('node:path');const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 a.ok(src.includes("stableMs:Date.now()-topSince,loading:historyLoading(b.host)||!!historyNativeFailure(b.host)"));
});

test('native retry counter resets only on verified progress, without a fixed click cap',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('));
 let now=1000,clicks=0,present=true;
 const row={closest:()=>null,children:[]},status={textContent:'無法載入較早的訊息',closest:()=>null,parentElement:row},button={tagName:'BUTTON',textContent:'重試',getAttribute:()=>null,click(){clicks++;present=false}};
 row.children=[status,button];const host={querySelectorAll:()=>present?[status]:[],contains:n=>n===row,scrollTop:0,scrollHeight:537121};
 const b={host,rows:[r('anchor')],resume:{minIndex:100}};class Clock extends Date{constructor(){super(now)}static now(){return now}}
 const ctx={Date:Clock,historyVisible:()=>true,historyGuard:()=>{},historyStatus:()=>{},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.retry=historyNativeRetry;globalThis.progress=historyNativeProgress;',ctx);
 const deadline=61000;
 for(let i=0;i<6;i++){present=true;a.equal(await ctx.retry(b,deadline),true)}
 a.equal(clicks,6);a.equal(b.nativeHistoryRetry.sinceProgress,6);a.equal(b.nativeHistoryRetry.progressResets,0);
 for(let i=0;i<21;i++){b.resume.minIndex--;ctx.progress(b,'resume-earlier-index');present=true;a.equal(await ctx.retry(b,now+60000),true)}
 a.equal(clicks,27);a.equal(b.nativeHistoryRetry.progressResets,21);a.equal(b.nativeHistoryRetry.sinceProgress,1);
 const sameDeadline=now+60000;
 for(let i=0;i<5;i++){present=true;a.equal(await ctx.retry(b,sameDeadline),true)}
 a.equal(clicks,32);a.equal(b.rows.length,1);a.equal(b.nativeHistoryRetry.sinceProgress,6);a.equal(b.nativeHistoryRetry.progressResets,21);
 b.resume.minIndex--;ctx.progress(b,'resume-earlier-index');present=true;
 await a.rejects(ctx.retry(b,now+500),/重試等待逾時/);a.equal(clicks,33);a.equal(b.nativeHistoryRetry.trace.at(-1).event,'deadline');
 const run=src.slice(src.indexOf('  async function historyRun('),src.indexOf('  async function historyBegin('));
 a.equal((run.match(/historyNativeProgress\(b,/g)||[]).length,2);
 a.match(run,/if\(q.minIndex<b.resume.minIndex\)\{[\s\S]*?historyNativeProgress\(b,'resume-earlier-index'\)/);
 a.match(run,/if\(b.rows.length>lastCount\)\{[\s\S]*?historyNativeProgress\(b,'new-rows'\)/);
});

test('folded user trailing ellipsis requires exact source evidence and preserves both observations',()=>{
 const old=r('u','user','完整句子。\n…'),live=r('u','user','完整句子。'),obs={messageId:'u',label:'顯示較多',collapsed:true,rawLength:old.text.length+5,removedSuffix:'\n顯示較多',fullTextVerified:false};
 const ctx={source:[obs],current:new Map(),sourceSha256:'a'.repeat(64)},changes=[];
 a.deepEqual(c.mergeUp([old,r('next','assistant')],[r('prior','assistant'),live],x=>changes.push(x),ctx),[r('prior','assistant'),old,r('next','assistant')]);
 a.equal(changes[0].type,'folded-user-tail-variant');a.deepEqual(changes[0].previous,old);a.deepEqual(changes[0].current,live);a.equal(changes[0].fullTextVerified,false);
 for(const bad of [undefined,{...ctx,source:[]},{...ctx,source:[{...obs,rawLength:999}]},{...ctx,source:[{...obs,collapsed:false}]},{...ctx,currentOverflow:1},{...ctx,current:new Map([['u',obs]])}])a.throws(()=>c.mergeUp([old],[live],null,bad));
 for(const changed of [{...live,text:'完整句子'},{...live,structure:[{tag:'strong',text:'完整句子。'}]},{...live,role:'assistant'},{...live,attachments:[{kind:'image-reference',label:'使用者附件',url:null}]}])a.throws(()=>c.mergeUp([old],[changed],null,ctx));
 a.throws(()=>c.mergeUp([live],[old],null,ctx));
 a.throws(()=>c.mergeUp([old,r('next','assistant')],[live,r('different','assistant')],null,ctx));
});

test('same-run and checkpoint expanded fold controls allow only exact tail transition with both observations',()=>{
 const old=r('u','user','原文。\n…'),live=r('u','user','原文。'),tail=r('a','assistant');
 const obs=(row,label,collapsed)=>({messageId:row.id,label,collapsed,rawLength:row.text.length+label.length+1,removedSuffix:'\n'+label,fullTextVerified:false});
 const collapsed=obs(old,'顯示較多',true),expanded=obs(live,'顯示較少',false);
 const map=new Map([['c',collapsed],['e',expanded]]);
 for(const ctx of [{current:map},{source:[collapsed],sourceSha256:'a'.repeat(64),current:new Map([['e',expanded]])}]){
   const changes=[];a.deepEqual(c.mergeUp([old,tail],[r('earlier','assistant'),live,tail],x=>changes.push(x),ctx),[r('earlier','assistant'),old,tail]);
   a.equal(changes[0].fullTextVerified,false);a.deepEqual(changes[0].currentFoldObservation,expanded);a.deepEqual(changes[0].previous,old);a.deepEqual(changes[0].current,live);
 }
 for(const ctx of [{current:new Map([['e',expanded]])},{current:new Map([['c',collapsed]])},{current:new Map([['c',collapsed],['e',{...expanded,rawLength:999}]])},{current:map,currentOverflow:1},{current:new Map([['c',collapsed],['e',{...expanded,messageId:'other'}]])}])a.throws(()=>c.mergeUp([old,tail],[live,tail],null,ctx));
 for(const row of [{...live,text:'改文。'},{...live,structure:[{tag:'em',text:'原文。'}]},{...live,role:'assistant'}])a.throws(()=>c.mergeUp([old,tail],[row,tail],null,{current:map}));
 a.throws(()=>c.mergeUp([old,tail],[live,r('wrong','assistant')],null,{current:map}));
});
test('same-run accepted image observation bridges later exact ordered subset without claiming bytes',()=>{
 const img=n=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/00000000-0000-4000-8000-'+String(n).padStart(12,'0')});
 const old={...r('u'),attachments:[img(1)]},bridge={...old,attachments:[img(2)]},current={...old,attachments:[img(3),img(2)]},tail=r('a','assistant'),map=new Map(),changes=[];
 a.throws(()=>c.mergeUp([old,tail],[current,tail],null,{attachmentBridges:map}));
 const accepted=c.mergeUp([old,tail],[bridge,tail]);
 a.deepEqual(accepted,[old,tail]);c.rememberAttachmentObservations(map,accepted,[bridge,tail]);
 a.equal(map.get('u'),bridge);
 const result=c.mergeUp(accepted,[r('older','assistant'),current,tail],x=>changes.push(x),{attachmentBridges:map});
 a.deepEqual(result,[r('older','assistant'),current,tail]);a.equal(changes[0].type,'image-reference-accepted-window-bridge-enriched');
 a.deepEqual(changes[0].previousAttachments,old.attachments);a.deepEqual(changes[0].bridgeAttachments,bridge.attachments);a.deepEqual(changes[0].currentAttachments,current.attachments);
 a.equal(changes[0].bytesVerified,false);a.equal(changes[0].attachmentCountVerified,false);
 for(const bad of [{...current,attachments:[img(3),img(4)]},{...current,attachments:[img(2),img(2)]},{...current,text:'changed'}])a.throws(()=>c.mergeUp(accepted,[bad,tail],null,{attachmentBridges:map}));
 a.throws(()=>c.mergeUp(accepted,[current,r('wrong','assistant')],null,{attachmentBridges:map}));
 const invalid=new Map();c.rememberAttachmentObservations(invalid,accepted,[{...bridge,text:'changed'}]);a.equal(invalid.size,0);
 c.rememberAttachmentObservations(map,accepted,[old,tail]);a.equal(map.size,0);
 a.throws(()=>c.mergeUp(accepted,[current,tail],null,{attachmentBridges:map}));
});


test('native retries use increasing observation windows, reject flicker, and record offscreen geometry',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('));
 for(const mode of ['persistent','delayed','flicker','deadline']){
  let now=1000,clicks=[];
  const rect=(top,bottom)=>()=>({top,bottom,left:0,right:100});
  const row={closest:()=>null,children:[]},status={textContent:'無法載入較早的訊息',closest:()=>null,parentElement:row,getBoundingClientRect:rect(-700,-680)},button={tagName:'BUTTON',textContent:'重試',getAttribute:()=>null,getBoundingClientRect:rect(-700,-680),click(){clicks.push(now)}};
  row.children=[status,button];
  const present=()=>mode==='delayed'?now<6500:mode==='flicker'?!(now>=2500&&now<2750):true;
  const host={querySelectorAll:()=>present()?[status]:[],contains:n=>n===row,scrollTop:99900,scrollHeight:100000,getBoundingClientRect:rect(0,100)};
  const b={host,rows:[r('anchor')]};class Clock extends Date{constructor(){super(now)}static now(){return now}}
  const ctx={Date:Clock,historyVisible:()=>true,historyGuard:()=>{},historyStatus:()=>{},sleep:async ms=>{now+=ms}};
  vm.runInNewContext(block+';globalThis.retry=historyNativeRetry;',ctx);
  if(mode==='delayed'){a.equal(await ctx.retry(b,61000),true);a.deepEqual(clicks,[1000,3000]);a.equal(now,7000);a.equal(b.nativeHistoryRetry.cleared,1)}
  else{await a.rejects(ctx.retry(b,mode==='deadline'?4500:61000),/原生歷史載入失敗/);a.deepEqual(clicks,mode==='deadline'?[1000,3000]:[1000,3000,8000,18000,28000,38000,48000,58000]);a.equal(now,mode==='deadline'?4500:61000);a.equal(b.nativeHistoryRetry.cleared,0)}
  a.equal(b.nativeHistoryRetry.trace[0].buttonInHostViewport,false);a.equal(b.nativeHistoryRetry.trace[0].observationMs,2000);a.equal(b.rows.length,1);a.equal(host.scrollTop,99900);
 }
});


test('unresolved image frontier preserves an isolated evidence segment without accepting merge',()=>{
 const img=n=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/00000000-0000-4000-8000-'+String(n).padStart(12,'0')});
 const old={...r('u'),attachments:[img(1)]},live={...old,attachments:[img(2),img(3)]},a1=r('a','assistant'),u2=r('u2'),a2=r('a2','assistant'),prior=[r('p'),r('pa','assistant')],saved=[old,a1,u2,a2],window=[...prior,live,a1,u2];
 a.throws(()=>c.mergeUp(saved,window));const proof=c.isolateFrontierWindow(saved,window);
 a.equal(proof.newPrefixCount,2);a.equal(proof.matchedNeighbors,2);a.deepEqual(proof.old,old);a.deepEqual(proof.current,live);a.equal(proof.attachmentCountVerified,false);
 for(const bad of [[live,a1,u2],[...prior,live,a1],[...prior,live,u2,a1],[...prior,{...live,text:'changed'},a1,u2],[...prior,{...live,attachments:[img(1),img(2)]},a1,u2],[...prior,{...live,attachments:[img(2),img(2)]},a1,u2],[...prior,live,a1,{...u2,text:'changed'}],[...prior,live,a1,u2,r('unknown')]])a.equal(c.isolateFrontierWindow(saved,bad),null);
 const rows=saved.map((x,index)=>({...x,index})),segment={format:'gal-predecessor-frontier-evidence',importable:false,count:window.length,rows:window.map((x,index)=>({...x,index})),anchor:proof};
 const report={...raw,status:'failed',count:rows.length,rows,error:'unresolved',evidence:{...raw.evidence,continuity:false,lastId:a2.id,firstId:old.id,isolatedSegment:segment}};
 a.equal(c.validateRaw(report).size,4);a.throws(()=>c.validateRaw({...report,status:'completed',error:null,evidence:{...report.evidence,continuity:true}}));a.throws(()=>c.validateCheckpoint(report,raw.sourceUrl),/隔離取證/);
 a.throws(()=>c.validateRaw({...report,evidence:{...report.evidence,isolatedSegment:{...segment,anchor:{...proof,matchedNeighbors:99}}}}));
});

test('actual historyRun keeps original rows and exports independent earlier segment, never completed',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  const HISTORY_IMAGE_SINGLE_LIMIT='),src.indexOf('  function historyRead(host,'))+src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  function historyPayload('),src.indexOf('  function historyDownload('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 const img=n=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/00000000-0000-4000-8000-'+String(n).padStart(12,'0')});
 const saved=[{...r('u'),attachments:[img(1)]},r('a','assistant'),r('u2'),r('a2','assistant'),r('u3'),r('a3','assistant')];
 const live={...saved[0],attachments:[img(2),img(3)]},prefix=[r('p'),r('pa','assistant')],initial=[...prefix,live,...saved.slice(1,3)],earliest=r('earlier','assistant');
 let now=1000,output,up=0,storageWrites=0;const trace=[];
 const host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
 const b={host,rows:[],sample:0,knownMinimum:6,resumeRows:saved,resume:{baseCount:6,sourceSha256:'a'.repeat(64),tailVerified:false,frontierVerified:false,minIndex:6,checkedWindows:0},hostProof:{maxRange:10000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{},chat:'/c/abc',runId:'run',title:'test',startedAt:new Date(1000).toISOString(),attachmentChanges:[],foldObservations:new Map(),scrollTrace:[],stabilityIssues:[]};
 const ctx={Date:class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}},pc:c,state:{bulk:b},location:{origin:'https://chatgpt.com'},chrome:{runtime:{getManifest:()=>({version:'0.10.37'})},storage:{local:{set:async()=>storageWrites++}}},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{
   now+=1000;if(!o.upward)return saved.slice(2);
   up++;
   if(up===1){host.scrollTop=400;return initial}
   host.scrollTop=0;return [earliest,...prefix];
 },historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push(event),sleep:async ms=>{now+=ms},historyDownload:d=>{output=d;return 'isolated.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'failed',output.error);a.match(output.error,/隔離取證已達觀測頂端/);a.equal(output.count,6);
 a.deepEqual(JSON.parse(JSON.stringify(output.rows)),saved.map((x,index)=>({...x,index})));
 a.equal(output.evidence.continuity,false);a.equal(output.evidence.topReached,false);a.equal(output.evidence.resume.frontierVerified,false);
 a.equal(output.evidence.isolatedSegment.topReached,true);a.equal(output.evidence.isolatedSegment.importable,false);
 a.deepEqual(Array.from(output.evidence.isolatedSegment.rows,x=>x.id),['earlier','p','pa','u','a','u2']);
 a.equal(storageWrites,0);a.ok(trace.includes('isolated-frontier-start'));a.equal(c.validateRaw(output).size,6);a.throws(()=>c.validateCheckpoint(output,'https://chatgpt.com/c/abc'));
});

test('inter-window bottom jump restores last accepted viewport coordinate frame',()=>{
 const verified={top:0,height:1473455},height=1480395,viewport=730,bottom=1479664.75;
 const anchor=c.verifiedViewportAnchor(verified,bottom,height,viewport);
 a.deepEqual(anchor,verified);a.equal(c.rejoinTarget(anchor,height,viewport,-1095),5845);
 a.equal(c.rejoinTarget(anchor,height,viewport),6940);
 a.equal(c.verifiedViewportAnchor(verified,268,height,viewport),null);
 a.equal(c.verifiedViewportAnchor({top:1472725,height:1473455},bottom,height,viewport),null);
 a.equal(c.verifiedViewportAnchor(null,bottom,height,viewport),null);
 a.equal(c.verifiedViewportAnchor({top:0,height:800},100,830,730),null);
});
test('actual historyRun returns to verified isolated viewport after between-window bottom snap',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  const HISTORY_IMAGE_SINGLE_LIMIT='),src.indexOf('  function historyRead(host,'))+src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  function historyPayload('),src.indexOf('  function historyDownload('))+src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  async function historyBegin('));
 const img=n=>({kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/00000000-0000-4000-8000-'+String(n).padStart(12,'0')});
 const saved=[{...r('u'),attachments:[img(1)]},r('a','assistant'),r('u2'),r('a2','assistant'),r('u3'),r('a3','assistant')];
 const live={...saved[0],attachments:[img(2),img(3)]},prefix=[r('p'),r('pa','assistant')],initial=[...prefix,live,...saved.slice(1,3)],earliest=r('earlier','assistant');
 let now=1000,output,up=0,storageWrites=0,snapped=false;const trace=[];
 const host={scrollTop:10000,scrollHeight:10100,clientHeight:100};
 const b={host,rows:[],sample:0,knownMinimum:6,resumeRows:saved,resume:{baseCount:6,sourceSha256:'a'.repeat(64),tailVerified:false,frontierVerified:false,minIndex:6,checkedWindows:0},hostProof:{maxRange:10000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{},chat:'/c/abc',runId:'run',title:'test',startedAt:new Date(1000).toISOString(),attachmentChanges:[],foldObservations:new Map(),scrollTrace:[],stabilityIssues:[]};
 const ctx={Date:class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}},pc:c,state:{bulk:b},location:{origin:'https://chatgpt.com'},chrome:{runtime:{getManifest:()=>({version:'0.10.37'})},storage:{local:{set:async()=>storageWrites++}}},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to)),historySettled:async(b,o)=>{
   now+=1000;if(!o.upward)return saved.slice(2);
   up++;
   if(up===1){host.scrollTop=400;return initial}
   if(up===2){host.scrollTop=100;return [earliest,...prefix]}
   if(up===3){a.ok(o.target<1000,'must not probe snapped bottom');}
   host.scrollTop=0;return [earliest,...prefix];
 },historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push(event),sleep:async ms=>{now+=ms;if(ms===150&&up===2&&!snapped){host.scrollHeight+=500;host.scrollTop=host.scrollHeight-host.clientHeight;snapped=true}},historyDownload:d=>{output=d;return 'isolated.json'}};
 vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
 a.equal(output.status,'failed',output.error);a.match(output.error,/隔離取證已達觀測頂端/);a.equal(output.count,6);
 a.deepEqual(JSON.parse(JSON.stringify(output.rows)),saved.map((x,index)=>({...x,index})));
 a.equal(output.evidence.continuity,false);a.equal(output.evidence.topReached,false);a.equal(output.evidence.resume.frontierVerified,false);
 a.equal(output.evidence.isolatedSegment.topReached,true);a.equal(output.evidence.isolatedSegment.importable,false);
 a.deepEqual(Array.from(output.evidence.isolatedSegment.rows,x=>x.id),['earlier','p','pa','u','a','u2']);
 a.equal(storageWrites,0);a.ok(trace.includes('isolated-frontier-start'));a.ok(trace.includes('inter-window-bottom-return'));a.equal(output.evidence.scrollStats.interWindowBottomReturns,1);a.equal(c.validateRaw(output).size,6);a.throws(()=>c.validateCheckpoint(output,'https://chatgpt.com/c/abc'));
});

test('local checkpoint memory preserves bytes, separates chat and candidate, rejects tampering and invalid checkpoints',async()=>{
 const mem=require('./predecessor-checkpoint-memory'),store={},storage={get:async k=>({[k]:store[k]}),set:async v=>Object.assign(store,v)};
 const src=raw.sourceUrl,partial={...raw,status:'failed',error:'partial',evidence:{...raw.evidence,topReached:false,topStableMs:0,continuity:false,windows:2,hostProof:{maxRange:100,observedMovement:true}}};
 const bytes=new TextEncoder().encode('\uFEFF'+JSON.stringify(partial)),hash=await mem.digest(bytes);
 const auto=await mem.save(storage,bytes,src,c,hash,true);a.equal(auto.slot,'candidate');a.equal(await mem.read(storage,src,c),null);
 const pinned=await mem.save(storage,bytes,src,c,hash);
 a.equal(pinned.count,2);a.equal((await mem.read(storage,src,c)).hash,hash);
 a.equal(await mem.read(storage,'https://chatgpt.com/c/other',c),null);
 await a.rejects(mem.save(storage,bytes,'https://chatgpt.com/c/other',c,hash));
 await a.rejects(mem.save(storage,bytes,src,c,'0'.repeat(64)));
 const newer={...partial,runId:'new',count:3,rows:[{...r('0'),index:0},...partial.rows.map((x,i)=>({...x,index:i+1}))],evidence:{...partial.evidence,firstId:'0'}};
 const nb=new TextEncoder().encode(JSON.stringify(newer));a.equal((await mem.save(storage,nb,src,c,undefined,true)).slot,'candidate');
 a.equal((await mem.read(storage,src,c)).data.count,2);a.equal((await mem.read(storage,src,c,'candidate')).data.count,3);
 await a.rejects(mem.save(storage,new TextEncoder().encode(JSON.stringify({...partial,evidence:{...partial.evidence,resume:{tailVerified:true,frontierVerified:false}}})),src,c));
 store[mem.key(src)].raw+=' ';await a.rejects(mem.read(storage,src,c));
});
test('offline checkpoint chunks require strict order, complete exact bytes and original hash before save',async()=>{
 const mem=require('./predecessor-checkpoint-memory'),receiver=mem.createReceiver();
 const partial={...raw,status:'failed',error:'partial',evidence:{...raw.evidence,topReached:false,topStableMs:0,continuity:false,windows:2,hostProof:{maxRange:100,observedMovement:true}}};
 const bytes=new TextEncoder().encode('\uFEFF'+JSON.stringify(partial)+'\r\n'),hash=await mem.digest(bytes),mid=Math.floor(bytes.length/2);
 const part=(i,data)=>'GA1 '+i+'/2\n'+Buffer.from(data).toString('base64');
 const first=part(1,bytes.slice(0,mid)),second=part(2,bytes.slice(mid));
 a.throws(()=>receiver.append(second));a.throws(()=>receiver.append('GA1 1/2\nAB=='));
 a.equal(receiver.append(first).received,1);a.throws(()=>receiver.bytes());a.throws(()=>receiver.append(first));
 a.throws(()=>receiver.append(second.replace('/2','/3')));
 a.equal(receiver.append(second).ready,true);a.deepEqual(receiver.bytes(),bytes);
 const store={},storage={get:async k=>({[k]:store[k]}),set:async v=>Object.assign(store,v)};
 await a.rejects(mem.save(storage,receiver.bytes(),raw.sourceUrl,c,'0'.repeat(64)));a.deepEqual(store,{});
 await a.rejects(mem.save(storage,receiver.bytes(),'https://chatgpt.com/c/other',c,hash));a.deepEqual(store,{});
 a.equal((await mem.save(storage,receiver.bytes(),raw.sourceUrl,c,hash)).count,2);
 a.equal((await mem.read(storage,raw.sourceUrl,c)).hash,hash);
 a.equal(receiver.reset().received,0);a.throws(()=>receiver.bytes());
 a.throws(()=>receiver.append('GA1 1/4097\nYQ=='));
 a.throws(()=>receiver.append('GA1 1/1\n'+Buffer.alloc(mem.CHUNK_MAX+1).toString('base64')));
});
test('offline extension import page accepts paste, checks complete hash, and never calls network',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),mem=require('./predecessor-checkpoint-memory');
 const partial={...raw,status:'failed',error:'partial',evidence:{...raw.evidence,topReached:false,topStableMs:0,continuity:false,windows:2,hostProof:{maxRange:100,observedMovement:true}}};
 const bytes=new TextEncoder().encode(JSON.stringify(partial)),hash=await mem.digest(bytes),store={},nodes={};
 for(const id of ['chunk','save','reset','result','progress','source','hash'])nodes[id]={value:'',addEventListener(k,f){this[k]=f},focus(){}};
 const storage={get:async k=>({[k]:store[k]}),set:async v=>Object.assign(store,v)};
 const ctx={document:{getElementById:k=>nodes[k]},location:{search:'?'+new URLSearchParams({source:raw.sourceUrl,sha256:hash})},URLSearchParams,GalPredecessorChat:c,GalCheckpointMemory:mem,chrome:{storage:{local:storage}},fetch(){throw Error('network forbidden')}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'checkpoint-import.js'),'utf8'),ctx);
 a.equal(nodes.save.disabled,true);
 nodes.chunk.paste({preventDefault(){},clipboardData:{getData:()=> 'GA1 1/1\n'+Buffer.from(bytes).toString('base64')}});
 a.equal(nodes.chunk.value,'');a.equal(nodes.save.disabled,false);a.deepEqual(store,{});
 await nodes.save.onclick();a.match(nodes.result.textContent,/已記住 2 則/);a.match(nodes.result.textContent,/已回讀核對/);a.equal((await mem.read(storage,raw.sourceUrl,c)).hash,hash);
 a.equal(nodes.save.disabled,true);a.equal(nodes.chunk.disabled,true);
});

test('installed checkpoint imports only own non-web-accessible resource, verifies hash and readback',async()=>{
 const mem=require('./predecessor-checkpoint-memory'),id='a'.repeat(32),runtime={id,getURL:p=>'chrome-extension://'+id+'/'+p};
 const partial={...raw,status:'failed',error:'partial',evidence:{...raw.evidence,topReached:false,topStableMs:0,continuity:false,windows:2,hostProof:{maxRange:100,observedMovement:true}}};
 const bytes=new TextEncoder().encode('\uFEFF'+JSON.stringify(partial)+'\r\n'),hash=await mem.digest(bytes),store={},storage={get:async k=>({[k]:store[k]}),set:async v=>Object.assign(store,v)};
 let calls=0;
 const fetcher=async (url,opts)=>{calls++;a.equal(url,'chrome-extension://'+id+'/local-checkpoints/abc.json');a.equal(opts.redirect,'error');a.equal(opts.credentials,'omit');return new Response(bytes)};
 await a.rejects(mem.importInstalled(storage,runtime,raw.sourceUrl,c,'0'.repeat(64),fetcher));a.deepEqual(store,{});
 await a.rejects(mem.importInstalled(storage,{...runtime,getURL:()=> 'https://example.com/file.json'},raw.sourceUrl,c,hash,fetcher));a.deepEqual(store,{});
 await a.rejects(mem.importInstalled(storage,runtime,'https://chatgpt.com/c/other',c,hash,async()=>new Response(bytes)));a.deepEqual(store,{});
 await a.rejects(mem.importInstalled(storage,runtime,raw.sourceUrl,c,hash,async()=>new Response(null,{status:404})));a.deepEqual(store,{});
 const saved=await mem.importInstalled(storage,runtime,raw.sourceUrl,c,hash,fetcher);
 a.equal(saved.readback,true);a.equal(saved.count,2);a.equal(saved.hash,hash);
 a.equal((await mem.read(storage,raw.sourceUrl,c)).hash,hash);
 const again=await mem.importInstalled(storage,runtime,raw.sourceUrl,c,hash,async()=>{throw Error('must not fetch')});a.equal(again.unchanged,true);a.equal(calls,2);
 const manifest=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'manifest.json'),'utf8'));
 a.ok(!manifest.web_accessible_resources);a.ok(!manifest.host_permissions.some(x=>x.includes('127.0.0.1')||x.includes('file:')));
});


test('original text anchor stops on exact source, records ID-only text difference, never verifies other ID',()=>{
 const row=(id,text,role='user')=>({id,text,role}),expected=row('u304','原文\n完整句子');
 a.equal(c.anchorTextMatch(expected,[row('other','原文\n完整句子','assistant')],true),null);
 a.equal(c.anchorTextMatch(expected,[row('other','原文')],true),null);
 a.equal(c.anchorTextMatch(expected,[row('other',expected.text)],false),null);
 a.equal(c.anchorTextMatch(expected,[row('other',expected.text),row('other2',expected.text)],true),null);
 a.equal(c.anchorTextMatch(expected,[row('other',expected.text)],true).identityVerified,false);
 a.equal(c.anchorTextMatch(expected,[row('u304','原文')],true).kind,'id-text-difference');
 a.equal(c.anchorTextMatch(expected,[expected],true).kind,'text-and-id');
 a.equal(c.anchorTextMatch(row('img',''),[row('other','')],true),null);
});
test('sequential navigation uses live rank only for direction, moves less than one viewport',()=>{
 a.equal(c.anchorTextDirection(304,[560,561]),-1);
 a.equal(c.anchorTextDirection(304,[300,301]),1);
 a.equal(c.anchorTextDirection(304,[],1),1);
 a.equal(c.anchorRelativeDelta(674,-1),-539);
 a.equal(c.anchorRelativeDelta(674,1),539);
 a.throws(()=>c.anchorRelativeDelta(0,1));
 a.equal(c.anchorBudget(false).idleMs,600000);
 a.equal(c.anchorBudget(false).hardMs,3600000);
 a.equal(c.anchorBudget(true).hardMs,8000);
});

test('live recovery reaches candidates but original match ends navigation without repositioning',()=>{
 const initial={top:5668.8,height:6343,client:674};
 const a1=c.anchorLiveRecoveryHint(304,[657,658,659,660],initial);
 a.equal(a1.top,0);
 const after={top:3508.8,height:9851,client:674};
 const a2=c.anchorLiveRecoveryHint(304,[653,654,655,656],after,a1);
 a.equal(a2.improved,true);a.equal(a2.top,0);
 const hit=c.anchorLiveRecoveryHint(304,[304,305,306,307],{top:6218.4,height:881919,client:674},a2);
 a.equal(hit.found,true);
 a.equal(c.anchorTextMatch({id:'u304',text:'original'},[{id:'u304',role:'user',text:'folded'}],true).kind,'id-text-difference');
});
test('anchor loop preserves first match, never scrolls or restarts after hit, no canonical writes',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'content.js'),'utf8');
 const body=source.slice(source.indexOf('async function historyAnchorCapture'),source.indexOf('const HISTORY_LAUNCHER'));
 a.ok(body.includes('pc.anchorTextMatch(expected,rows,uniqueText)'));
 const matched=body.slice(body.indexOf('if(hit){'),body.indexOf("if(captureOnly)throw Error"));
 a.ok(matched.includes('evidence.matchedRow=hit.row'));
 a.ok(matched.includes('evidence.observations=[first]'));
 a.ok(matched.includes('historyDownload(evidence)'));
 a.ok(!/\b(?:historyScroll|scrollIntoView|scrollBy|historySettled|historyNativeRetry)\s*\(/.test(matched));
 a.ok(!/\bcontinue\b/.test(matched));
 a.ok(body.includes('await historySettled(b,{deadline:Math.min(deadline,lastProgress+budget.idleMs)'));
 a.ok(body.includes('pc.anchorDiagnosticHint(targetIndex,indices,geo,policy,maxScreens,repeat)'));
 a.ok(body.includes('GalCheckpointMemory.decode(await options.file.arrayBuffer(),source,pc,expectedHash||undefined)'));
 a.ok(!body.includes('GalCheckpointMemory.save('));
 a.ok(!body.includes('idOnlyStarted'));
 a.ok(body.includes("positionBasis:'current-session-only; no saved scan coordinates'"));
 a.ok(!/\b(?:historyRun|historyRemember|historyPayload|mergeUp)\s*\(/.test(body));
 a.ok(!body.includes('scrollIntoView'));
});

test('history close is always in sticky header and download has its own row',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const part=src.slice(src.indexOf('  function historyPanelButton('),src.indexOf('  function historyPanelControls('));
 const ctx={};vm.runInNewContext(part+';globalThis.styleButton=historyPanelButton;',ctx);
 const btn=ctx.styleButton({style:{}},'#a13232');a.equal(btn.type,'button');a.match(btn.style.cssText,/background:#a13232!important/);a.match(btn.style.cssText,/min-height:36px/);
 const begin=src.slice(src.indexOf('  async function historyBegin('),src.indexOf('  async function historyAnchorCapture('));
 a.match(begin,/position:sticky;top:0/);a.match(begin,/header\.append\(h,b\.stop\)/);a.match(begin,/downloads\.append\(b\.download\)/);a.match(begin,/pane\.append\(header,b\.action,b\.summary,controls,downloads,b\.info\)/);
 a.match(src,/b\.download\.hidden=false;b\.stop\.textContent='✕ 關閉面板'/);
 const handlers=src.slice(src.indexOf('    b.download.onclick=event=>'),src.indexOf('    if(state.bulk===b)state.bulk=null;',src.indexOf('    b.download.onclick=event=>')));
 let removed=0,downloaded=0,prevented=0,stopped=0;
 const b={stop:{},download:{hidden:true},pane:{remove(){removed++}}};
 const event={preventDefault(){prevented++},stopPropagation(){stopped++}};
 vm.runInNewContext(handlers,{b,data:{},historyDownload(){downloaded++;return 'file.json'},historyStatus(){}});
 a.equal(b.download.hidden,false);b.stop.onclick(event);a.equal(removed,1);a.equal(downloaded,0);
 b.download.onclick(event);a.equal(downloaded,1);a.equal(removed,1);a.equal(prevented,2);a.equal(stopped,2);
});

 test('assistant native ID search is exact, role checked, and independent of old baseline text',()=>{
 const expected={id:'assistant|message:target',role:'assistant',text:null};
 const actual={...expected,text:'正文'};
 a.equal(c.anchorTextMatch(expected,[actual],false).kind,'id-only');
 a.equal(c.anchorTextMatch(expected,[actual],false).textExact,null);
 a.equal(c.anchorTextMatch(expected,[{...actual,role:'user'}],true),null);
 a.equal(c.anchorTextMatch({...expected,text:'正文'},[{...actual,id:'assistant|message:other'}],true),null);
 a.equal(c.anchorTextMatch(expected,[actual,actual],false),null);
 });

test('predecessor text projection ignores image count, duplicate references and URLs without changing originals',()=>{
 const image={kind:'image-reference',label:'使用者附件',url:'blob:https://chatgpt.com/11111111-1111-4111-8111-111111111111'};
 const old=r('user|turn:stable'),tail=r('assistant|message:next','assistant');
 const p={...old,attachments:[image,image]},q={...old,attachments:[{...image,url:'blob:https://chatgpt.com/22222222-2222-4222-8222-222222222222'}]};
 for(const raw of [old,p,q])a.deepEqual(c.mergeUp([c.withoutImages(old),tail],[c.withoutImages(raw),tail]),[old,tail]);
 a.equal(p.attachments.length,2);
 a.throws(()=>c.mergeUp([old,tail],[c.withoutImages({...p,text:'changed'}),tail]));
 a.throws(()=>c.mergeUp([old,tail],[c.withoutImages({...p,structure:[{tag:'b',text:'changed'}]}),tail]));
 const only=c.withoutImages({...p,text:''});a.equal(only.text,'');a.equal(only.nonTextOmitted,true);a.deepEqual(only.attachments,[]);a.equal(c.validateRows([only]).size,1);
 a.throws(()=>c.validateRows([{...only,nonTextOmitted:false}]));
 const file={kind:'attachment-reference',label:'notes.pdf',url:null};
 a.deepEqual(c.withoutImages({...p,attachments:[image,file]}).attachments,[file]);
});

test('wide navigation envelope tolerates local displacement but still detects genuine bottom return',()=>{
 a.equal(c.scrollRecoveryTarget(5000,6200,30000,30000,600),5000);
 a.equal(c.scrollRecoveryTarget(5000,6200,30000,30000,600,3),null);
 a.equal(c.scrollRecoveryTarget(5000,29400,30000,30000,600,3),5000);
 a.equal(c.scrollRecoveryTarget(28000,29400,30000,30000,600,3),28000);
 a.equal(c.scrollRecoveryTarget(5000,30400,31000,30000,600,3),6000);
});

test('composite evidence continues through exact displayed overlap without pretending native boundaries',()=>{
 const p={turnId:'turn',ids:['a','b'],declaredIds:['a','a','b'],bodyId:'a',boundaryVerified:false};
 const group={...r(c.compositeId(p.turnId,p.ids),'assistant','第一段\n第二段'),identityBasis:'unresolved-native-composite',compositeNative:p,compositeHtml:'<div>evidence</div>',structure:[{tag:'code',text:'第一段'}]};
 const tail=[r('x'),r('y','assistant')], earlier=r('z');
 const rows=c.mergeUp(tail,[earlier,group,...tail]);
 a.deepEqual(rows,[earlier,group,...tail]);
 a.deepEqual(c.mergeUp(rows,[r('w'),earlier,{...group,compositeHtml:'<div>remounted</div>'},...tail])[2],group);
 for(const bad of [{...group,text:'改文'},{...group,structure:[]},{...group,compositeNative:{...p,boundaryVerified:true}},{...group,compositeNative:{...p,declaredIds:['a','b']}}])a.throws(()=>c.mergeUp(rows,[earlier,bad,...tail]));
 for(const id of ['assistant|message:a','assistant|message:b','assistant|turn:turn']){a.throws(()=>c.validateRows([group,r(id,'assistant')]));a.throws(()=>c.mergeUp(rows,[r(id,'assistant'),earlier]));}
 a.throws(()=>c.mergeUp(tail,[group,r('unknown')]));
 const ev={...raw,format:c.COMPOSITE,importable:false,status:'failed',error:'分界待核對',count:rows.length,rows:rows.map((x,index)=>({...x,index})),evidence:{...raw.evidence,firstId:rows[0].id,lastId:rows.at(-1).id,continuity:false,unresolvedCompositeCount:1,windows:4,hostProof:{maxRange:1000,observedMovement:true}}};
 a.equal(c.validateCompositeEvidence(ev).size,rows.length);
 a.equal(c.validateCheckpoint(ev,ev.sourceUrl).length,rows.length);
 a.throws(()=>c.validateCheckpoint(ev,'https://chatgpt.com/c/wrong'));
 a.throws(()=>c.validateRaw(ev));a.throws(()=>c.validateRaw({...ev,format:c.FORMAT,importable:true}));
 a.throws(()=>c.validateCompositeEvidence({...ev,status:'completed'}));a.throws(()=>c.validateCompositeEvidence({...ev,evidence:{...ev.evidence,continuity:true}}));
 a.throws(()=>c.validateClassification(ev,{},'a'.repeat(64)));
});

test('history prepend: keep old coordinate frame even when live top differs by less than half a viewport',()=>{
 const viewport=704,oldHeight=381944,height=390242;
 const old={top:0,height:oldHeight},frontier={top:1755.2,height:oldHeight},live={top:1997.6,height};
 a.equal(c.verifiedViewportAnchor(old,live.top,height,viewport),null);
 a.ok(Math.abs(frontier.top-live.top)<viewport/2);
 a.equal(c.rejoinTarget(c.heightGrowthRejoinAnchor(old,height,viewport),height,viewport),8298);
 a.equal(c.rejoinTarget(c.heightGrowthRejoinAnchor(frontier,height,viewport),height,viewport),10053.2);
 a.equal(c.rejoinTarget(c.heightGrowthRejoinAnchor(frontier,389600,viewport),389600,viewport),9411.2);
 a.equal(c.rejoinTarget(c.heightGrowthRejoinAnchor(frontier,height,viewport),height,viewport,0,false),1755.2);
 for(const bad of [null,{top:-1,height:oldHeight},{top:Infinity,height:oldHeight},{top:oldHeight,height:oldHeight},live])a.equal(c.heightGrowthRejoinAnchor(bad,height,viewport),null);
 a.equal(c.heightGrowthRejoinAnchor(old,oldHeight+703,viewport),null);
 a.equal(c.heightGrowthRejoinAnchor(old,oldHeight-8298,viewport),null);
 const saved=[r('anchor'),r('later','assistant')];
 a.throws(()=>c.mergeUp(saved,[r('disjoint')]));
 a.deepEqual(c.mergeUp(saved,[r('older','assistant'),...saved]),[r('older','assistant'),...saved]);
});

test('native quoted code UI label is repaired in text and structure, never semantic prose',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const snippet=src.slice(src.indexOf('  function historyNativeQuotedCodeLabel('),src.indexOf('  function historyRead(host'));
 const ctx={historyVisible:()=>true,historyIssue:m=>Error(m)};
 vm.runInNewContext(snippet+';globalThis.fix=historyAssistantCodeText;globalThis.structure=historyAssistantStructureText;globalThis.proof=historyNativeQuotedCodeLabel;',ctx);
 const text=s=>({nodeType:3,nodeValue:s,textContent:s});
 const el=(tag,attrs={},children=[],rendered)=>{
   const n={nodeType:1,tagName:tag.toUpperCase(),childNodes:children,attrs,outerHTML:'<'+tag+'>',get children(){return this.childNodes.filter(x=>x.nodeType===1)},get textContent(){return this.childNodes.map(x=>x.textContent).join('')},get innerText(){return rendered??this.textContent},
    getAttribute:k=>attrs[k]??null,matches(q){return q.split(',').some(k=>k.trim().toUpperCase()===this.tagName||k.trim().startsWith('[')&&attrs[k.trim().slice(1,-1).split('=')[0]]!==undefined)},
    querySelectorAll(q){return this.children.flatMap(c=>[...(c.matches(q)?[c]:[]),...c.querySelectorAll(q)])},
    contains(x){return this===x||this.childNodes.some(c=>c===x||c.nodeType===1&&c.contains(x))},
    closest(q){for(let c=this;c;c=c.parentElement)if(c.matches(q))return c;return null},
    get previousElementSibling(){const x=this.parentElement?.children||[];return x[x.indexOf(this)-1]||null},get nextElementSibling(){const x=this.parentElement?.children||[];return x[x.indexOf(this)+1]||null}};
   children.forEach(c=>c.parentElement=n);return n;
 };
 const value='line A\nline B',label='程式碼';
 function build({labelText=label,excluded=true,copy=true,extra=false,sourceMarker=true,bodyGap=label+'\n'+value,codeValue=value}={}){
   const code=el('code',{},[el('span',{},[text(codeValue)])]);
   const header=el('div',excluded?{'data-markdown-copy':'exclude',contenteditable:'false'}:{},[el('div',{},[text(labelText)]),el('div',{},[el('button',{'aria-label':copy?'複製代碼':'其他'},[])])]);
   const source=el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code]);
   const wrapper=el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source]);
   const quote=el('blockquote',{},[...(extra?[el('p',{},[text('程式碼')])]:[]),el('div',{},[wrapper])],bodyGap);
   const body=el('div',{},[el('p',{},[text('before')]),quote,el('p',{},[text('after')])],'before\n\n'+bodyGap+'\n\nafter');
   return {body,quote,code};
 }
 const f=build(),expected='before\n\n'+value+'\n\nafter';
 a.equal(ctx.proof(f.code,f.body).label,label);
 a.equal(ctx.fix(f.body,{},'id',f.body.innerText),expected);
 a.equal(ctx.structure(f.quote,f.body),value);
 const empty=build({labelText:'',bodyGap:''});a.equal(ctx.proof(empty.code,empty.body),null);
 a.equal(ctx.fix(empty.body,{},'id',empty.body.innerText),expected);
 for(const options of [{excluded:false},{copy:false},{extra:true},{sourceMarker:false}]){
  const q=build(options);a.equal(ctx.proof(q.code,q.body),null);
  a.equal(ctx.structure(q.quote,q.body),q.quote.innerText);
  a.equal(ctx.fix(q.body,{},'id',q.body.innerText),q.body.innerText);
 }
 const genuine=build({labelText:'',codeValue:label+'\n'+value,bodyGap:label+'\n'+value});
 a.equal(ctx.fix(genuine.body,{},'id',genuine.body.innerText),genuine.body.innerText);
 a.equal(ctx.structure(genuine.quote,genuine.body),label+'\n'+value);
 const missing=build({bodyGap:label});a.equal(ctx.fix(missing.body,{},'id',missing.body.innerText),expected);
 // WATER-001: the quote has prose on both sides and the code is a
 // separately captured structure entry. Preserve the exact old prose projection.
 function mixedQuote({variant='label',excluded=true,copy=true,sourceMarker=true,extra=false,ambiguous=false,foreign=false}={}){
  const value='line A  \nline B  ',before='intro\nsecond\n\nquestion\n\nreply:',after='ending';
  const code=el('code',{},[el('span',{},[text(value)])]);
  const header=el('div',excluded?{'data-markdown-copy':'exclude',contenteditable:'false'}:{},[el('div',{},[text(label)]),el('button',{'aria-label':copy?'複製代碼':'其他'},[])]);
  const source=el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code]);
  const wrapper=el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source]);
  const group=el('div',{},[wrapper,...(extra?[el('p',{},[text('extra')])]:[])]);
  const gap=variant==='label'?label+'\n'+value:variant==='code'?value:variant==='absent'?'':'unexpected text';
  const raw=before+'\n\n'+(gap?gap+'\n\n':'')+after;
  const quote=el('blockquote',{},[el('p',{},[text('intro\nsecond')]),el('p',{},[text('question')]),el('p',{},[text('reply:')]),group,el('p',{},[text(after)]),...(ambiguous?[el('div',{},[text('extra')])]:[])],raw);
  const body=el('div',{},[el('p',{},[text('outside before')]),quote,el('p',{},[text('outside after')])],'outside before\n\n'+raw+'\n\noutside after');
  return {body:foreign?el('div'):body,quote,code,value,before,after,raw};
 }
 for(const variant of ['label','code','absent']){
  const q=mixedQuote({variant});
  a.equal(ctx.structure(q.quote,q.body),q.before+'\n\n'+q.after);
  a.equal(ctx.structure(q.code,q.body),q.value);
  a.equal(ctx.fix(q.body,{},'id',q.body.innerText),'outside before\n\n'+q.before+'\n\n'+q.value+'\n\n'+q.after+'\n\noutside after');
 }
 for(const options of [{excluded:false},{copy:false},{sourceMarker:false},{extra:true},{ambiguous:true},{foreign:true},{variant:'unknown'}]){
  const q=mixedQuote(options);
  a.equal(ctx.structure(q.quote,q.body),q.raw);
 }
 // Synthetic native DOM based on the observed 15-character rendering delta.
 const blank='\u3000\n\u3000\n\u3000\n\u3000\n\u3000';
 function blankBlock({gap='純文字\n'+blank,markers=true,copy=true,extra=false,repeat=false,codeValue=blank}={}){
  const code=el('code',{},[text(codeValue)]);
  const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text('純文字')]),el('button',{'aria-label':copy?'複製代碼':'其他'},[])]);
  const source=el('div',markers?{'data-code-block-source':'true'}:{},[code]);
  const wrapper=el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source,...(extra?[el('p',{},[text('純文字')])]:[])]);
  const body=el('div',{},[el('p',{},[text('before')]),wrapper,el('p',{},[text('after')]),...(repeat?[el('p',{},[text('before')])]:[])],'before\n\n'+(gap?gap+'\n\n':'')+'after'+(repeat?'\n\nbefore':''));
  return {body,code};
 }
 for(const gap of ['',blank,'純文字\n'+blank]){
  const f=blankBlock({gap}),proofs=[];a.equal(ctx.fix(f.body,{},'id',f.body.innerText,x=>proofs.push(x)),'before\n\nafter');a.equal(ctx.structure(f.code,f.body),blank);
  a.equal(proofs.length,gap?1:0);if(gap){a.equal(proofs[0].codeText,blank);a.equal(proofs[0].previousGap,'\n\n'+gap+'\n\n')}
 }
 for(const options of [{markers:false},{copy:false},{extra:true},{repeat:true},{gap:'純文字\n'+blank+'\nreal prose'},{codeValue:''}]){
  const f=blankBlock(options);a.equal(ctx.fix(f.body,{},'id',f.body.innerText),f.body.innerText);
 }
 // Actual fallback topology, reduced to non-private generic text:
 // response body > selection wrapper > multi-child Markdown root >
 // single-child DIV > native code block > source > code > span.
 function nestedBlank({rendered=true,rootMarker=true,identity=true,extraSelection=false,extraBody=false,quoted=false,actualProse=false}={}){
  const code=el('code',{},[el('span',{},[text(blank)])],rendered?blank:'');
  const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text('純文字')]),el('div',{},[el('div',{'data-code-block-controls':'true'},[el('button',{'aria-label':'複製代碼'},[])])])],rendered?'純文字':'');
  const source=el('div',{'data-code-block-source':'true'},[code]);
  const wrapper=el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source]);
  const group=el('div',{},[wrapper]),middle=quoted?el('blockquote',{},[group]):group;
  const gap=actualProse?'純文字\n'+blank+'\nreal prose':rendered?'純文字\n'+blank:'';
  const raw='intro\n\nbefore\n\n'+(gap?gap+'\n\n':'')+'after\n\nend';
  const root=el('div',rootMarker?{'data-markdown-text-style':'assistant-message'}:{},[el('p',{},[text('intro')]),el('p',{},[text('before')]),middle,el('p',{},[text('after')]),el('p',{},[text('end')])]);
  const selection=el('div',{'data-chatgpt-selection-message-id':identity?'native-test':'wrong-id'},[root,...(extraSelection?[el('p',{},[text('extra')])]:[])]);
  const body=el('div',{'data-response-body':'native-test'},[selection,...(extraBody?[el('p',{},[text('extra')])]:[])],raw);
  return {body,code};
 }
 for(const rendered of [true,false]){
  const f=nestedBlank({rendered}),proofs=[];
  a.equal(ctx.fix(f.body,{},'native-test',f.body.innerText,x=>proofs.push(x)),'intro\n\nbefore\n\nafter\n\nend');
  a.equal(ctx.structure(f.code,f.body),blank);a.equal(proofs.length,rendered?1:0);
 }
 for(const options of [{rootMarker:false},{identity:false},{extraSelection:true},{extraBody:true},{quoted:true},{actualProse:true}]){
  const f=nestedBlank(options);a.equal(ctx.fix(f.body,{},'native-test',f.body.innerText),f.body.innerText);
 }
 // TEA-BRANCH-006: the two actual failed DOM topologies, with private
 // content replaced by generic fixtures. Rendered code may be empty,
 // while the identity-bound native source nodes still hold exact text.
 function nativeRun({values=['first\nline','second\nline'],labels=['純文字','純文字'],projection='',wrongId=false,extraNode=false,unknownLabel=false,copy=true,sourceMarker=true,repeatAnchors=false,rendered=false}={}){
  const groups=values.map((v,i)=>{
   const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text(unknownLabel?'unknown':labels[i])]),el('button',{'aria-label':copy?'複製代碼':'其他'},[])],rendered?labels[i]:'');
   const code=el('code',{},[el('span',{},[text(v)])],rendered?v:'');
   const source=el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code]);
   return el('div',{},[el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source])]);
  });
  const raw='intro\n\nbefore\n\n'+(projection?projection+'\n\n':'')+'after\n\nend'+(repeatAnchors?'\n\nbefore\n\nafter':'');
  const root=el('div',{'data-markdown-text-style':'assistant-message'},[el('p',{},[text('intro')]),el('p',{},[text('before')]),...groups.slice(0,1),...(extraNode?[text('unaccounted')]:[]),...groups.slice(1),el('p',{},[text('after')]),el('p',{},[text('end')]),...(repeatAnchors?[el('p',{},[text('before')]),el('p',{},[text('after')])]:[])]);
  return el('div',{'data-response-body':'native-test'},[el('div',{'data-chatgpt-selection-message-id':wrongId?'wrong':'native-test'},[root])],raw);
 }
 for(const [values,labels] of [[['first\nline','second\nline'],['純文字','純文字']],[['// generic comment'],['JavaScript']]]){
  const expected='intro\n\nbefore\n\n'+values.join('\n\n')+'\n\nafter\n\nend';
  for(const projection of ['',values.join('\n\n'),labels.join('\n\n'),values.map((v,i)=>labels[i]+'\n'+v).join('\n\n')]){
   const body=nativeRun({values,labels,projection,rendered:!!projection});
   a.equal(ctx.fix(body,{},'assistant|message:native-test',body.innerText),expected);
  }
 }
 for(const options of [{wrongId:true},{extraNode:true},{unknownLabel:true},{copy:false},{sourceMarker:false},{repeatAnchors:true},{projection:'unaccounted prose'}]){
  const body=nativeRun(options);
  a.throws(()=>ctx.fix(body,{},'assistant|message:native-test',body.innerText),/正文與程式碼框不一致/);
 }
 // TEA-BRANCH-009: actual adjacent native fallback blocks render with
 // one LF between labeled code bodies, versus fully omitted projection.
 const pair=['first\nline','second\nline'];
 const hydratedPair=pair.map(v=>'純文字\n'+v).join('\n');
 const canonicalPair='intro\n\nbefore\n\n'+pair.join('\n\n')+'\n\nafter\n\nend';
 for(const projection of ['',hydratedPair]){
   const body=nativeRun({values:pair,projection,rendered:!!projection}),proofs=[];
   a.equal(ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),canonicalPair);
   a.equal(proofs.length,projection?1:0);
   if(projection){a.equal(proofs[0].kind,'native-adjacent-plain-code-projection');a.equal(proofs[0].previousProjection,'\n\n'+hydratedPair+'\n\n');a.equal(proofs[0].normalizedProjection,'\n\n'+pair.join('\n\n')+'\n\n')}
 }
 for(const options of [{wrongId:true},{extraNode:true},{copy:false},{sourceMarker:false},{repeatAnchors:true},{labels:['JavaScript','純文字'],projection:'JavaScript\n'+pair[0]+'\n純文字\n'+pair[1]},{projection:hydratedPair.replace('\n純文字','\nextra prose\n純文字')}]){
   const body=nativeRun({values:pair,projection:hydratedPair,rendered:true,...options}),proofs=[];
   try{a.notEqual(ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),canonicalPair)}catch(e){a.match(e.message,/正文與程式碼框不一致/)}
   a.equal(proofs.length,0);
 }
 // TEA-BRANCH-010: exclusive native root with a paragraph and two terminal
 // plain source groups. Synthetic text stands in for the private evidence.
 function terminalPair({suffix='',wrongId=false,extraNode=false,extraRoot=false,extraCode=false,label='純文字',copy=true,sourceMarker=true}={}){
  const aText='opening\nsecond line',values=['first\nline','second\nline'];
  const groups=values.map(v=>{
   const code=el('code',{},[el('span',{},[text(v),...(extraCode?[el('a',{},[text('extra')])]:[])])],'');
   const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text(label)]),el('button',{'aria-label':copy?'複製代碼':'other'},[])]);
   return el('div',{},[el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code])])]);
  });
  const root=el('div',{'data-markdown-text-style':'assistant-message'},[el('p',{},[text(aText)]),groups[0],...(extraNode?[text('unaccounted')]:[]),groups[1],...(extraRoot?[el('p',{},[text('other')])]:[])]);
  return {body:el('div',{'data-response-body':'native-test'},[el('div',{'data-chatgpt-selection-message-id':wrongId?'wrong':'native-test'},[root])],aText+suffix),expected:aText+'\n\n'+values.join('\n\n')};
 }
 for(const suffix of ['', '\n','\n\n','\n\n'+pair.join('\n\n'),'\n\n純文字\n\n純文字','\n\n'+hydratedPair,'\n\n'+pair.map(v=>'純文字\n'+v).join('\n\n')]){
  const {body,expected}=terminalPair({suffix}),proofs=[];
  a.equal(ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),expected);
  a.equal(proofs.length,1);a.equal(proofs[0].kind,'native-terminal-plain-code-run');a.equal(proofs[0].previousProjection,body.innerText);a.equal(proofs[0].normalizedProjection,expected);
 }
 for(const options of [{wrongId:true},{extraNode:true},{extraRoot:true},{extraCode:true},{label:'JavaScript'},{copy:false},{sourceMarker:false},{suffix:'\n\nunaccounted prose'}]){
  const {body}=terminalPair(options),proofs=[];
  a.throws(()=>ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),/正文與程式碼框不一致/);
  a.equal(proofs.length,0);
 }
 // HISTORY-YAML-001: exact twelve-node historical native layout.
 function yamlPair({wrongId=false,extraNode=false,copy=true,hidden=false,sourceMarker=true,badGap=false,rendered=false,wrongLabel=false,compact=false}={}){
  const values=['name: generic\nsteps:\n  - run: demo','condition A\nAND\ncondition B'];
  const group=(v,label,i)=>{
   const code=el('code',i===1&&hidden?{hidden:''}:{},[el('span',{},[text(v)])],rendered?v:'');
   const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text(label)]),el('button',{'aria-label':copy?'複製代碼':'other'},[])]);
   return {code,node:el('div',{},[el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code])])])};
  };
  const a1=group(values[0],wrongLabel?'unknown':'YAML',0),a2=group(values[1],'',1),b=['opening','intro','list','heading A','heading B','ending','tail'];
  const n=(tag,v)=>el(tag,{},[text(v)]);
  const root=el('div',{'data-markdown-text-style':'assistant-message'},[n('p',b[0]),n('p',b[1]),n('ul',b[2]),el('hr'),n('h1',b[3]),a1.node,el('hr'),n('h1',b[4]),a2.node,el('hr'),n('p',b[5]),n('p',b[6]),...(extraNode?[n('p','other')]:[])]);
  const raw=b.slice(0,3).join('\n\n')+(compact?'\n':'\n\n')+b[3]+(badGap?'\n\nunexpected\n\n':rendered?'\n\nYAML\n'+values[0]+'\n\n':compact?'\n':'\n\n')+b[4]+'\n\n'+(rendered?values[1]+'\n\n':'')+b.slice(5).join('\n\n');
  const body=el('div',{'data-response-body':'native-test'},[el('div',{'data-chatgpt-selection-message-id':wrongId?'wrong':'native-test'},[root])],raw);
  return {body,a1,a2,expected:b.slice(0,3).join('\n\n')+(compact?'\n':'\n\n')+[b[3],values[0],b[4],values[1],...b.slice(5)].join('\n\n')};
 }
 for(const compact of [false,true])for(const rendered of [false,true]){
  const f=yamlPair({rendered,compact}),proofs=[],verified=[];
  ctx.historyVisible=n=>n!==f.a2.code;
  a.equal(ctx.fix(f.body,{},'assistant|message:native-test',f.body.innerText,()=>{},()=>{},x=>proofs.push(x),n=>verified.push(n)),f.expected);
  a.equal(proofs.length,1);a.equal(proofs[0].kind,'native-yaml-rule-pair');a.deepEqual(verified,[f.a1.code,f.a2.code]);
  ctx.historyVisible=()=>true;
 }
 for(const options of [{wrongId:true},{extraNode:true},{copy:false},{hidden:true},{sourceMarker:false},{badGap:true},{wrongLabel:true}]){
  const f=yamlPair(options),proofs=[];
  a.throws(()=>ctx.fix(f.body,{},'assistant|message:native-test',f.body.innerText,()=>{},()=>{},x=>proofs.push(x)),/正文與程式碼框不一致/);
  a.equal(proofs.length,0);
 }
 // TEA-BRANCH-008: captured native exclusive plain-text block shape.
 function singleNative({projection='',wrongId=false,extraRoot=false,extraSource=false,extraCode=false,label='純文字',sourceMarker=true,copy=true,rendered=false}={}){
  const value='A literal line\n\nAnother line  ';
  const code=el('code',{},[el('span',{},[text(value),...(extraCode?[el('a',{},[text('link')])]:[])])],rendered?value:'');
  const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text(label)]),el('div',{},[el('button',{'aria-label':copy?'複製代碼':'other'},[])])]);
  const source=el('div',sourceMarker?{'data-code-block-source':'true'}:{},[code,...(extraSource?[el('p',{},[text('other text')])]:[])]);
  const group=el('div',{},[el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source])]);
  const root=el('div',{'data-markdown-text-style':'assistant-message'},[group,...(extraRoot?[el('p',{},[text('additional prose')])]:[])]);
  const body=el('div',{'data-response-body':'native-test'},[el('div',{'data-chatgpt-selection-message-id':wrongId?'wrong':'native-test'},[root])],projection);
  return {body,code,value};
 }
 const sample=singleNative();
 for(const projection of ['', '純文字', sample.value, '純文字\n'+sample.value]){
  const {body,code,value}=singleNative({projection,rendered:projection.includes(sample.value)}),proofs=[];
  a.equal(ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),value);
  a.equal(ctx.structure(code,body),value);a.equal(proofs.length,1);a.equal(proofs[0].previousProjection,projection);a.equal(proofs[0].codeText,value);
 }
 for(const options of [{wrongId:true},{extraRoot:true},{extraSource:true},{extraCode:true},{label:'JavaScript'},{sourceMarker:false},{copy:false},{projection:'unaccounted prose'}]){
  const {body}=singleNative(options),proofs=[];
  a.throws(()=>ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},()=>{},x=>proofs.push(x)),/正文與程式碼框不一致/);a.equal(proofs.length,0);
 }
 // TEA-BRANCH-007: independently observed hydrated JS viewer. Keep
 // the same code-only structure as native source, with a proof of PRE
 // removal, exact copy-source, and exact adjacent text projection.
 function hydrated({copyValue='// fixture',label='JavaScript',extra=false,wrongId=false,scrollButton=true,projection='JavaScript\n// fixture',codeValue='// fixture'}={}){
  const code=el('code',{},[el('span',{},[text(codeValue)])]);
  const pre=el('pre',{},[code]);
  const header=el('div',{'data-markdown-copy':'exclude',contenteditable:'false'},[el('div',{},[text(label)]),el('button',{'aria-label':'複製代碼'},[])]);
  const scroll=el('button',{'aria-hidden':'true','aria-label':'捲動至底部'},[]);
  const source=el('div',{},[el('div',{},[el('div',{},[el('div',{},[pre])])]),...(scrollButton?[scroll]:[]),...(extra?[el('p',{},[text('unaccounted')])]:[])]);
  const group=el('div',{'data-chatgpt-copy-code':copyValue},[el('div',{'data-code-block':'true','data-markdown-copy':'code-block'},[header,source])]);
  const root=el('div',{'data-markdown-text-style':'assistant-message'},[el('p',{},[text('before')]),group,el('p',{},[text('after')])]);
  const body=el('div',{'data-response-body':'native-test'},[el('div',{'data-chatgpt-selection-message-id':wrongId?'wrong':'native-test'},[root])],'before\n\n'+projection+'\n\nafter');
  return {body,pre,code};
 }
 for(const options of [{},{scrollButton:false},{projection:'// fixture'},{projection:'JavaScript'}]){
  const {body,pre,code}=hydrated(options),proofs=[];
  a.equal(ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},x=>proofs.push(x)),'before\n\n// fixture\n\nafter');
  a.equal(proofs.length,1);a.equal(proofs[0].pre,pre);a.equal(proofs[0].proof.codeText,code.textContent);a.equal(proofs[0].proof.removedStructure.tag,'pre');a.equal(proofs[0].proof.copySourceVerified,true);
 }
 for(const options of [{copyValue:'different'},{label:'other'},{extra:true},{wrongId:true},{projection:'JavaScript\n// fixture\nextra prose'},{codeValue:'// changed'}]){
  const {body}=hydrated(options),proofs=[];
  try{ctx.fix(body,{},'assistant|message:native-test',body.innerText,()=>{},x=>proofs.push(x))}catch(e){a.match(e.message,/正文與程式碼框不一致/)}
  a.equal(proofs.length,0);
 }
 // The comparator itself is unchanged; a row-only difference remains fatal.
 const normal={...r('anchor','assistant',expected),identityBasis:'native-dom-id',structure:[{tag:'blockquote',text:value},{tag:'code',text:value}]};
 const changed={...normal,text:f.body.innerText,structure:[{tag:'blockquote',text:label+'\n'+value},{tag:'code',text:value}]};
 a.throws(()=>c.mergeUp([normal],[changed]));
});


test('shared native retry defaults to no click-count cap, retains backoff, deadline and cancellation',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('));
 for(const mode of ['sixth-clears','deadline','cancel']){
  let now=1000,clicks=0,present=true;const times=[];
  const row={closest:()=>null,children:[]},status={textContent:'無法載入較早的訊息',closest:()=>null,parentElement:row},button={tagName:'BUTTON',textContent:'重試',getAttribute:()=>null,click(){clicks++;times.push(now);if(mode==='sixth-clears'&&clicks===6)present=false}};
  row.children=[status,button];const host={querySelectorAll:()=>present?[status]:[],contains:n=>n===row,scrollTop:0,scrollHeight:537121};
  const b={host,rows:[]};class Clock extends Date{constructor(){super(now)}static now(){return now}}
  const ctx={Date:Clock,historyVisible:()=>true,historyGuard:()=>{},historyStatus:()=>{},sleep:async ms=>{now+=ms}};
  vm.runInNewContext(block+';globalThis.retry=historyNativeRetry;',ctx);
  const run=ctx.retry(b,61000,{guard:()=>{if(mode==='cancel'&&clicks>=4)throw Error('cancelled')}});
  if(mode==='sixth-clears'){a.equal(await run,true);a.equal(clicks,6);a.equal(b.nativeHistoryRetry.cleared,1);a.deepEqual(times,[1000,3000,8000,18000,28000,38000]);}
  else if(mode==='deadline'){await a.rejects(run,/重試等待逾時/);a.equal(now,61000);a.ok(clicks>3);}
  else{await a.rejects(run,/cancelled/);a.equal(clicks,4);}
  a.equal(b.rows.length,0);a.equal(host.scrollTop,0);
 }
});

 test('every upward native retry caller inherits the unlimited click policy',()=>{
 const fs=require('node:fs'),path=require('node:path');const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 a.match(src,/async function historyNativeRetry\(b,until,\{[^\n]*maxAttempts=Infinity/);
 a.match(src,/if\(\(upward\|\|b\.branch\?\.direction==='down'\)&&await historyNativeRetry\(b,until\)\)/);
 a.match(src,/if\(await historyNativeRetry\(b,deadline\)\)continue/);
 a.match(src,/const nativeRetried=await historyNativeRetry\(b,deadline\)/);
 a.doesNotMatch(src,/maxAttempts\s*:\s*3\b/);
 });

test('prefix continuation strips only verified export ordinals and retains strict overlap',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),ctx={pc:c};
 vm.runInNewContext(src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  async function historyPrefixSupplement('))+';globalThis.resume=historyPrefixResumeRows;globalThis.window=historyPrefixResumeWindow;globalThis.hints=historyPrefixRestoreHints;',ctx);
 const source='https://chatgpt.com/c/abc',saved=[r('later'),r('later2','assistant')],checkpoint={hash:'a'.repeat(64),data:{runId:'base'}};
 const rows=[r('user|turn:first'),r('assistant|message:last','assistant')];
 const prior={hash:'b'.repeat(64),data:{format:'gal-predecessor-prefix-supplement-evidence',version:1,status:'failed',canonical:false,importable:false,continuity:false,sourceUrl:source,chatId:'abc',runId:'prefix',candidateRows:null,base:{runId:'base',sha256:checkpoint.hash,count:2,firstId:'later'},count:2,rows:rows.map((r,index)=>({...r,index})),evidence:{observedTopVerified:true,originalCheckpointUnchanged:true,observedFirstId:rows[0].id,trace:[{count:2,top:1000,height:10000}]}}};
 const restored=ctx.resume(prior,checkpoint,saved,source);
 a.equal(restored[0].index,undefined);a.equal(prior.data.rows[0].index,0);
 a.equal(ctx.window(restored,rows).length,2);
 a.throws(()=>ctx.window(restored,[rows[0],{...rows[1],text:'changed'}]));
 a.throws(()=>ctx.window(restored,[rows[1],rows[0]]));
 a.equal(JSON.stringify(ctx.hints(prior,restored,{scrollHeight:10000,clientHeight:500})),'[1000]');
 a.equal(JSON.stringify(ctx.hints(prior,restored,{scrollHeight:10200,clientHeight:500})),'[1000,1200,1020]');
 a.equal(ctx.hints(prior,restored,{scrollHeight:1000,clientHeight:500}).length,0);
 a.equal(ctx.hints({...prior,data:{...prior.data,evidence:{trace:[{count:1,top:1000,height:10000}]}}},restored,{scrollHeight:10000,clientHeight:500}).length,0);
 prior.data.rows[0].index=1;a.throws(()=>ctx.resume(prior,checkpoint,saved,source));
});
test('prefix overlap captures conflict DOM immediately, retains matching variant, and does not accept it',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),calls=[];
 const ctx={pc:c,historyAnchorDomSnapshot:entry=>{calls.push(entry.row.id);return {status:'captured',messageId:entry.row.id}}};
 vm.runInNewContext(src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  async function historyPrefixSupplement('))+';globalThis.capture=historyPrefixConflictDom;globalThis.merge=historyPrefixMerge;',ctx);
 const old={...r('assistant|message:x','assistant','before\n\nafter'),identityBasis:'native-dom-id',structure:[{tag:'code',text:'\u3000'}]},changed={...old,text:'before\n\n純文字\n\u3000\n\nafter'};
 const observations=[],known=new Map([[old.id,old]]);
 ctx.capture([{row:changed}],known,observations);ctx.capture([{row:changed}],known,observations);ctx.capture([{row:old}],known,observations);
 ctx.capture([{row:old,blankCodeNormalizations:[{codeText:' '}]}],known,observations);a.equal(observations[2].kind,'blank-code-normalized');a.equal(observations[2].blankCodeNormalizations[0].codeText,' ');
 a.equal(calls.length,3);a.equal(observations[0].kind,'conflicting');a.equal(observations[1].kind,'matching');a.equal(observations[0].rawDom.status,'captured');
 a.throws(()=>ctx.merge([old],[changed]));a.equal(old.text,'before\n\nafter');
});

test('current position seed strictly checks contiguous first pair and all overlap',()=>{
 const saved=[r('3'),r('4','assistant'),r('5'),r('6','assistant')];
 a.deepEqual(c.resumeFrontierSeed(saved,[r('1'),r('2','assistant'),...saved.slice(0,2)]).rows.map(x=>x.id),['1','2','3','4','5','6']);
 for(const x of [[r('1'),saved[0]],[saved[0],saved[2]],[saved[1],saved[2]],[saved[0],{...saved[1],text:'changed'}],[saved[0],saved[1],r('other')]])a.throws(()=>c.resumeFrontierSeed(saved,x));
});
test('deferred-tail checkpoint can be resumed but never classified or marked complete before actual tail read',()=>{
 const rows=[r('1'),r('2','assistant'),r('3'),r('4','assistant')].map((x,index)=>({...x,index}));
 const cp={...raw,status:'failed',scannerVersion:'0.10.84',count:4,rows,error:'pending tail',evidence:{...raw.evidence,bottomReached:false,bottomStableMs:0,continuity:false,firstId:'1',lastId:'4',windows:4,knownMinimum:2,hostProof:{maxRange:500,observedMovement:true},resume:{currentPosition:true,baseCount:2,sourceRunId:'old',sourceSha256:'a'.repeat(64),sourceFirstId:'3',sourceLastId:'4',frontierVerified:true,tailVerified:false,minIndex:0,checkedWindows:1,frontierPair:['3','4'],inheritedBottom:{runId:'root',sha256:'b'.repeat(64),lastId:'4',bottomStableMs:3100,maxRange:500,observedMovement:true}}}};
 a.equal(c.validateCheckpoint(cp,raw.sourceUrl).length,4);a.equal(c.pendingTailProof(cp),true);
 a.throws(()=>c.validateRaw({...cp,status:'completed',error:null,evidence:{...cp.evidence,continuity:true}}));
 for(const patch of [{frontierPair:['2','3']},{sourceLastId:'wrong'},{frontierVerified:false},{inheritedBottom:{...cp.evidence.resume.inheritedBottom,bottomStableMs:100}},{sourceSha256:'bad'}])a.throws(()=>c.validateCheckpoint({...cp,evidence:{...cp.evidence,resume:{...cp.evidence.resume,...patch}}},raw.sourceUrl));
 a.throws(()=>c.validateCheckpoint({...cp,evidence:{...cp.evidence,hostProof:{maxRange:0,observedMovement:false}}},raw.sourceUrl));
 a.throws(()=>c.validateCheckpoint(cp,'https://chatgpt.com/c/other'));
});
test('current-position resume is explicit, before first bottom scroll, and completion awaits fresh tail',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'content.js'),'utf8');
 const run=src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  // Navigation only:'));
 a.ok(run.indexOf("if(b.resume?.currentPosition)")<run.indexOf('historyScroll(b.host,b.host.scrollHeight)'));
 a.match(run,/pc\.resumeFrontierSeed\(b\.resumeRows,live/);
 a.match(run,/if\(b\.resume\?\.currentPosition\)await historyVerifyDeferredTail\(b\);\s*status='completed'/);
 const verify=src.slice(src.indexOf('  async function historyVerifyDeferredTail'),src.indexOf('  async function historyRun(b)'));
 a.match(verify,/pc\.edgeProof\(rows,b\.rows/);a.match(verify,/pc\.resumeSeed\(b\.rows,rows/);
 a.ok(verify.indexOf('b.resume.tailVerified=true')>verify.indexOf('seed.rows.length!==b.rows.length'));
});

test('actual current-position historyRun never jumps to bottom before extending and proving top; changed tail stays pending',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyNativeFailure('),src.indexOf('  async function historySettled('))+src.slice(src.indexOf('  function historyIdentityWindow('),src.indexOf('  async function historyRejoinByIdentity('))+src.slice(src.indexOf('  async function historyVerifyDeferredTail('),src.indexOf('  async function historyBegin('));
 for(const badTail of [false,true]){
  const saved=[r('3'),r('4','assistant'),r('5'),r('6','assistant')],prefix=[r('1'),r('2','assistant')];
  let now=1000,output,firstRead=true;const trace=[],positions=[];
  const host={scrollTop:500,scrollHeight:2100,clientHeight:100};
  const b={host,rows:[],sample:0,knownMinimum:4,resumeRows:saved,resume:{currentPosition:true,baseCount:4,tailVerified:false,frontierVerified:false,minIndex:4,checkedWindows:0,sourceSha256:'a'.repeat(64)},hostProof:{maxRange:2000,observedMovement:true},bottomReached:false,topReached:false,bottomStableMs:0,topStableMs:0,windows:0,scrollStats:{attempts:0,overlapRetries:0,noGrowthWindows:0},overlapIssues:[],download:{},stop:{},pane:{},chat:'/c/abc'};
  const ctx={Date:class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}},pc:{...c,validateRaw:()=>{}},state:{bulk:b},chrome:{storage:{local:{set:async()=>{}}}},historyGuard:()=>{},historyLocateHost:async()=>{},historyHostObservation:()=>{},historyStatus:()=>{},historyScroll:(h,to)=>{h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,Math.max(0,to));positions.push({top:h.scrollTop,topVerified:b.topReached})},historySettled:async(b,o)=>{
   now+=1000;if(firstRead){firstRead=false;a.equal(host.scrollTop,500);return [...prefix,...saved.slice(0,2)]}
   if(o.upward){host.scrollTop=0;return [...prefix,...saved.slice(0,2)]}
   return badTail?[saved[2],{...saved[3],text:'changed tail'}]:saved.slice(-2);
  },historyAtBottom:h=>h.scrollTop===h.scrollHeight-h.clientHeight,historyLoading:()=>false,historyEdgeOrdinal:()=>({}),historyAttachmentChange:()=>{},historyTrace:(b,event)=>trace.push(event),sleep:async ms=>{now+=ms},historyRemember:async()=>{},historyPayload:(b,status,error)=>({status,error,count:b.rows.length,rows:b.rows,evidence:{resume:b.resume,bottomReached:b.bottomReached,topReached:b.topReached}}),historyDownload:d=>{output=d;return 'resume.json'}};
  vm.createContext(ctx);vm.runInContext(block+';globalThis.run=historyRun;',ctx);await ctx.run(b);
  a.equal(output.count,6);a.deepEqual(Array.from(output.rows,x=>x.id),['1','2','3','4','5','6']);
  a.ok(positions.length&&positions.every(x=>x.top!==2000||x.topVerified));
  a.ok(trace.includes('resume-current-frontier-verified'));a.equal(output.evidence.resume.frontierVerified,true);
  a.equal(output.status,badTail?'failed':'completed',output.error);a.equal(output.evidence.resume.tailVerified,!badTail);a.equal(output.evidence.bottomReached,!badTail);
  if(badTail)a.match(output.error,/內容或格式改變/);else a.ok(trace.includes('resume-deferred-tail-verified'));
 }
});

// WIND-001: numeric trace only, no private conversation data.
test('midrange exact bottom reset replay and bounded attempts',()=>{
 const state={resets:72,attempts:3};
 const observed=[[13464,78675,79587,76241],[16810,85165,86077,79587],[14180,78662,79574,76241]];
 for(let pass=0;pass<3;pass++){
  const got=observed.map(v=>c.midrangeBottomEscape(state,...v,912));
  a.deepEqual(got,[null,null,pass<2?78206:null]);
 }
 a.equal(state.midrangeEscapeAttempts,2);
 c.clearRecoveryPolicy(state);a.equal(state.midrangeEscapeAttempts,undefined);a.equal(state.midrangeEscapeHits,undefined);
});
test('midrange fallback rejects normal reflow, partial jumps, premature breakthrough and other ranges',()=>{
 for(const [state,args] of [
  [{resets:80,attempts:2},[13464,78675,79587,76241,912]],
  [{resets:4,attempts:3},[13464,78675,79587,76241,912]],
  [{resets:80,attempts:3},[13464,16810,79587,76241,912]],
  [{resets:80,attempts:3},[13464,78660,79587,76241,912]],
  [{resets:80,attempts:3},[13464,78675,79587,14376,912]],
  [{resets:80,attempts:3},[100,78675,79587,76241,912]],
  [{resets:80,attempts:3},[13464,199088,200000,196000,912]]
 ])for(let i=0;i<4;i++)a.equal(c.midrangeBottomEscape(state,...args),null);
});
for(const variant of ['held','snap','wrong-frontier','sample'])test('actual settle midrange staged recovery: '+variant,async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  function historyRecoverScroll('),src.indexOf('  function historyGuard('));
 let now=1000,reads=0;const trace=[],moves=[],rows=[r('anchor')],host={scrollTop:78675,scrollHeight:79587,clientHeight:912};
 const b={mode:'predecessor-history',sample:variant==='sample'?10:0,host,rows,scrollStats:{scrollResets:0},stabilityIssues:[],breakthrough:{resets:72,attempts:3,midrangeEscapeHits:2,frontier:{id:variant==='wrong-frontier'?'other':'anchor',top:11364,height:73418}}};
 const ctx={Date:{now:()=>now},pc:c,historyGuard:()=>{},historyStatus:()=>{},historyLoading:()=>false,historyRead:()=>{reads++;return rows},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{moves.push(to);h.scrollTop=variant==='snap'&&moves.length===2?78675:to},sleep:async ms=>{now+=ms}};
 vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
 const run=ctx.settle(b,{upward:true,target:13464,targetHeight:76241,allowBoost:false});
 if(variant==='snap'){await a.rejects(run,e=>e.code==='HISTORY_RECOVERY_RETRY');a.equal(reads,0);a.equal(b.scrollStats.stagedReturnArrivals,undefined)}
 else{a.deepEqual(await run,rows);a.ok(reads>0)}
 if(variant==='held'||variant==='snap'){a.equal(moves[0],78219);a.equal(trace.find(x=>x.event==='bottom-escape-start').basis,'stalled-midrange-frontier');a.equal(trace.find(x=>x.event==='bottom-escape-return').stages,2)}
 else a.equal(b.scrollStats.bottomEscapeAttempts,undefined);
 if(variant==='held'){a.equal(b.scrollStats.stagedReturnArrivals,1);a.equal(b.scrollStats.stagedReturnLandings,2)}
 a.equal(b.rows.length,1);a.ok(now<61000);
});

test('expanded user can fold again only with both exact observations',()=>{
 const old=r('u','user','原文。'),live=r('u','user','原文。\n…');
 const obs=(row,label,collapsed)=>({messageId:row.id,label,collapsed,rawLength:row.text.length+label.length+1,removedSuffix:'\n'+label,fullTextVerified:false});
 const e=obs(old,'顯示較少',false),f=obs(live,'顯示較多',true),changes=[];
 a.deepEqual(c.mergeUp([old],[live],x=>changes.push(x),{current:new Map([['e',e],['f',f]])}),[old]);
 a.equal(changes[0].direction,'expanded-to-collapsed');
 a.deepEqual(c.mergeUp([old],[live],null,{source:[e],sourceSha256:'a'.repeat(64),current:new Map([['f',f]])}),[old]);
 a.throws(()=>c.mergeUp([old],[live],null,{current:new Map([['f',f]])}));
 a.throws(()=>c.mergeUp([old],[{...live,text:live.text+'新文'}],null,{current:new Map([['e',e],['f',f]])}));
});
test('assistant interior control toggle is bound to observed offset, not global replacement',()=>{
 const old=r('a','assistant','第一段原文。\n\n顯示更多\n\n第二段原文。'),live={...old,text:old.text.replace('顯示更多','顯示較少')};
 const at=old.text.indexOf('顯示更多'),obs=(row,label,collapsed)=>({messageId:row.id,label,collapsed,rawLength:row.text.length,removedSuffix:'',fullTextVerified:false,inlineOffset:at,inlineBasis:'interactive-dom-range'});
 const e=obs(old,'顯示更多',true),f=obs(live,'顯示較少',false),changes=[],current=new Map([['e',e],['f',f]]);
 a.deepEqual(c.mergeUp([old],[live],x=>changes.push(x),{current}),[old]);
 a.equal(changes[0].type,'folded-assistant-inline-control-variant');a.equal(changes[0].fullTextVerified,false);
 const legacy={...e};delete legacy.inlineOffset;delete legacy.inlineBasis;
 a.deepEqual(c.mergeUp([old],[live],null,{source:[legacy],sourceSha256:'b'.repeat(64),current:new Map([['f',f]])}),[old]);
 a.deepEqual(c.mergeUp([live],[old],null,{current}),[live]);
 for(const ctx of [{current:new Map([['f',f]])},{current:new Map([['e',e],['f',{...f,inlineOffset:at+1}]])},{current:new Map([['e',e],['f',{...f,inlineBasis:null}]])},{current,currentOverflow:1},{source:[legacy],current:new Map([['f',f]])}])a.throws(()=>c.mergeUp([old],[live],null,ctx));
 for(const row of [{...live,text:live.text+'額外正文'},{...live,structure:[{tag:'strong',text:'第二段'}]},{...live,text:live.text.replace('第一段','另一段')},{...live,attachments:[{kind:'link',label:'x',url:'https://example.com'}]}])a.throws(()=>c.mergeUp([old],[row],null,{current}));
});

test('writing-block proof allows exact label transition and rejects malformed evidence',()=>{
 const old=r('a','assistant','前文。\n\n標題\n\n正文。\n\n顯示更多\n\n後文。'),live={...old,text:old.text.replace('顯示更多','顯示較少')};
 const at=old.text.indexOf('顯示更多'),start=old.text.indexOf('標題');
 const obs=(row,label,collapsed)=>({messageId:row.id,label,collapsed,rawLength:row.text.length,removedSuffix:'',fullTextVerified:false,inlineOffset:at,inlineBasis:'writing-block-aria-surface',inlineSurfaceOffset:start,inlineSurfaceLength:at+label.length-start,inlineControlTarget:'_r_fixture_',inlineExpanded:!collapsed});
 const e=obs(old,'顯示更多',true),f=obs(live,'顯示較少',false),changes=[];
 const ctx={current:new Map([['e',e],['f',f]])};
 a.deepEqual(c.mergeUp([old],[live],x=>changes.push(x),ctx),[old]);a.equal(changes[0].fullTextVerified,false);
 const legacy={messageId:old.id,label:e.label,collapsed:true,rawLength:old.text.length,removedSuffix:'',fullTextVerified:false};
 a.deepEqual(c.mergeUp([old],[live],null,{source:[legacy],sourceSha256:'a'.repeat(64),current:new Map([['f',f]])}),[old]);
 for(const bad of [{...f,inlineExpanded:false},{...f,inlineSurfaceOffset:start+1},{...f,inlineControlTarget:''},{...f,inlineSurfaceLength:0},{...f,inlineBasis:'unknown'}])a.throws(()=>c.mergeUp([old],[live],null,{current:new Map([['e',e],['f',bad]])}));
 a.throws(()=>c.mergeUp([old],[{...live,text:live.text+'真變動'}],null,ctx));
});


test('exclusive GPT branch boundary trims parent and keeps first new player exactly once',()=>{
 const old=r('user|turn:old'),anchor={...r('assistant|message:boundary','assistant','mother tail'),identityBasis:'native-dom-id'},u=r('user|turn:new'),g={...r('assistant|message:new','assistant'),identityBasis:'native-dom-id'};
 a.deepEqual(c.branchBoundary([old,anchor,u,g],[old,anchor,u,g],anchor).rows,[u,g]);
 const merged=c.mergeUp([u,g],[old,anchor,u]);
 a.deepEqual(c.branchBoundary(merged,[old,anchor,u],anchor).rows,[u,g]);
 a.equal(c.branchBoundary([u,g],[u,g],anchor),null);
 a.throws(()=>c.branchAnchor(old));
 a.throws(()=>c.branchAnchor({...anchor,id:'assistant|turn:boundary',identityBasis:'turn-key'}));
 a.throws(()=>c.branchBoundary([old,{...anchor,text:'changed'},u,g],[old,{...anchor,text:'changed'},u],anchor));
 a.throws(()=>c.branchBoundary(merged,[old,anchor],anchor));
 a.throws(()=>c.branchBoundary([old,anchor],[old,anchor],anchor));
 a.throws(()=>c.branchBoundary([old,anchor,g],[old,anchor,g],anchor));
 a.deepEqual(merged,[old,anchor,u,g]); // normal merge remains untouched
});
test('branch evidence is never a complete physical top or normal predecessor import',()=>{
 const anchor='assistant|message:boundary',hash='a'.repeat(64),rows=[{...r('user|turn:new'),index:0}];
 const data={format:'gal-predecessor-branch-chat',scope:'assistant-exclusive-boundary',version:1,canonical:false,importable:false,fidelity:'rendered-dom',status:'completed',runId:'branch-run',title:'茶話會',chatId:'branch-chat',sourceUrl:'https://chatgpt.com/c/branch-chat',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:00:05Z',count:1,rows,warnings:[],error:null,evidence:{bottomReached:true,bottomStableMs:3000,topReached:false,topStableMs:0,continuity:true,firstId:rows[0].id,lastId:rows[0].id,branchBoundary:{anchorId:anchor,anchorSha256:hash,observedSha256:hash,verified:true,firstNewId:rows[0].id}}};
 a.ok(c.validateBranch(data).has(rows[0].id));
 a.throws(()=>c.validateRaw(data));
 a.throws(()=>c.validateCheckpoint(data,data.sourceUrl));
 for(const e of [{topReached:true},{continuity:false},{bottomReached:false},{branchBoundary:{...data.evidence.branchBoundary,verified:false}},{branchBoundary:{...data.evidence.branchBoundary,observedSha256:'b'.repeat(64)}}])a.throws(()=>c.validateBranch({...data,evidence:{...data.evidence,...e}}));
 a.throws(()=>c.validateBranch({...data,importable:true}));
 a.throws(()=>c.validateBranch({...data,rows:[{...r(anchor,'assistant'),index:0}]}));
 a.ok(c.validateBranch({...data,status:'failed',error:'not found',evidence:{...data.evidence,continuity:false,branchBoundary:{anchorId:anchor,anchorSha256:hash,verified:false}}}));
});


test('branch code mismatch reproduces local upward movement but never accepts the mismatched read',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  async function historySettled('),src.indexOf('  function historyGuard('));
 for(const mode of ['recovers','persistent','other-error','normal-scan']){
  let now=1000,reads=0,moves=0;const trace=[],rows=[r('valid')],host={scrollTop:800,scrollHeight:1000,clientHeight:100};
  const b={host,branch:mode==='normal-scan'?null:{direction:'down'},rows:[],scrollStats:{fingerprintChanges:0},stabilityIssues:[]};
  const Clock=class extends Date{constructor(){super(now)}static now(){return now}};
  const ctx={Date:Clock,pc:c,historyGuard:()=>{},historyNativeRetry:async()=>false,historyLoading:()=>false,isGenerating:()=>false,historyRead:()=>{reads++;if(mode==='recovers'&&moves)return rows;throw Object.assign(Error(mode==='other-error'?'unrelated error':'GPT 正文與程式碼框不一致，無法安全確認完整正文'),{historyEvidence:{messageId:'assistant|message:test'}})},historyFoldObservation:()=>{},historyAttachmentChange:()=>{},historyStatus:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyScroll:(h,to)=>{a.ok(to<h.scrollTop);h.scrollTop=to;moves++},sleep:async ms=>{now+=ms}};
  vm.runInNewContext(block+';globalThis.settle=historySettled;',ctx);
  if(mode==='recovers'){a.deepEqual(await ctx.settle(b,{deadline:10000}),rows);a.equal(moves,1);a.ok(reads>3);a.equal(b.branchReadRecovery.length,1)}
  else {await a.rejects(ctx.settle(b,{deadline:12000}),/等待逾時/);a.equal(moves,mode==='persistent'?3:0)}
  a.equal(b.rows.length,0);a.ok(now<=12350);
 }
});
test('actual branch down starts at selected current GPT, strictly merges adjacent views, proves tail and never jumps to parent',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  async function historyBranchDown('),src.indexOf('  async function historyRun(b)'))+src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  function historyPrefixJoin('));
 for(const mode of ['normal','missing-anchor','changed-anchor','disjoint']){
  let now=1000;const moves=[],hash='a'.repeat(64),host={scrollTop:100,scrollHeight:300,clientHeight:100};
  const old=r('user|turn:old'),anchor={...r('assistant|message:anchor','assistant','parent'),identityBasis:'native-dom-id'},u=r('user|turn:u'),g={...r('assistant|message:g','assistant'),identityBasis:'native-dom-id'},u2=r('user|turn:u2'),g2={...r('assistant|message:g2','assistant'),identityBasis:'native-dom-id'};
  const b={host,branch:{row:anchor,hash,direction:'down'},rows:[],windows:0,scrollStats:{}};
  const Clock=class extends Date{constructor(){super(now)}static now(){return now}};
  const ctx={Date:Clock,pc:c,historyGuard:()=>{},historyStatus:()=>{},historyTrace:()=>{},historyHostObservation:()=>{},historyLoading:()=>false,historyNativeFailure:()=>null,historyEdgeOrdinal:()=>({}),historyAtBottom:h=>h.scrollTop===200,historyBranchDigest:async()=>hash,historyScroll:(h,to)=>{h.scrollTop=Math.max(0,Math.min(200,to));moves.push(h.scrollTop)},sleep:async ms=>{now+=ms},historySettled:async()=>{now+=700;if(host.scrollTop<=100)return mode==='missing-anchor'?[u,g]:mode==='changed-anchor'?[old,{...anchor,text:'changed'},u,g]:[old,anchor,u,g];if(mode==='disjoint')return [r('user|turn:unrelated')];if(host.scrollTop<200)return [g,u2];return [u2,g2]}};
  vm.runInNewContext(block+';globalThis.down=historyBranchDown;',ctx);
  if(mode==='normal'){await ctx.down(b);a.deepEqual(Array.from(b.rows,x=>x.id),[u.id,g.id,u2.id,g2.id]);a.equal(b.branchProof.verified,true);a.ok(b.bottomStableMs>=3000);a.equal(b.bottomReached,true);a.equal(moves[0],165)}
  else {await a.rejects(ctx.down(b));a.notEqual(b.bottomReached,true);a.ok(b.rows.every(x=>x.id!==anchor.id&&x.id!==old.id));if(mode!=='disjoint')a.equal(moves.length,0)}
  a.ok(moves.every(x=>x>=100));
 }
});

test('branch down long stable windows credit bounded actual progress, not stuck, oscillating, resized or stale windows',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  async function historyBranchDown('),src.indexOf('  async function historyRun(b)'))+src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  function historyPrefixJoin('));
 for(const mode of ['long','stuck','oscillate','resize','stale','geometry-budget']){
  let now=1000,moves=0,first=true;const hash='a'.repeat(64),host={scrollTop:100,scrollHeight:mode==='long'?40000:mode==='geometry-budget'?5000:20000,clientHeight:100};
  const anchor={...r('assistant|message:anchor','assistant','parent'),identityBasis:'native-dom-id'},u=r('user|turn:u'),g={...r('assistant|message:g','assistant','long reply'),identityBasis:'native-dom-id'},u2=r('user|turn:u2'),g2={...r('assistant|message:g2','assistant'),identityBasis:'native-dom-id'};
  const b={host,branch:{row:anchor,hash,direction:'down'},rows:[],windows:0,scrollStats:{}};
  const Clock=class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
  const ctx={Date:Clock,pc:c,historyGuard:()=>{},historyStatus:()=>{},historyTrace:()=>{},historyHostObservation:()=>{},historyLoading:()=>false,historyNativeFailure:()=>null,historyEdgeOrdinal:()=>({}),historyAtBottom:h=>h.scrollTop>=h.scrollHeight-h.clientHeight,historyBranchDigest:async()=>hash,historyScroll:(h,to)=>{moves++;if(mode==='stuck')return;if(mode==='oscillate'){h.scrollTop=moves%2?165:100;return}h.scrollTop=Math.min(h.scrollHeight-h.clientHeight,to);if(mode==='resize')h.scrollHeight++;if(mode==='geometry-budget'&&moves===2)h.scrollHeight=100000},sleep:async ms=>{now+=ms},historySettled:async()=>{now+=2000;if(first){first=false;return [anchor,u,g]}if(mode==='stale')return [u];if(mode==='long'&&host.scrollTop>=30000)return [g,u2,g2];return [u,g]}};
  vm.runInNewContext(block+';globalThis.down=historyBranchDown;',ctx);
  if(mode==='long'){
   await ctx.down(b);a.deepEqual(Array.from(b.rows,x=>x.id),[u.id,g.id,u2.id,g2.id]);a.ok(now>900000);a.equal(b.bottomReached,true);a.ok(b.branchDownProgress.verifiedForwardWindows>100);a.ok(b.branchDownProgress.verifiedForwardPixels>9000);
  }else{
   await a.rejects(ctx.down(b),/180秒/);
   a.notEqual(b.bottomReached,true);a.deepEqual(Array.from(b.rows,x=>x.id),[u.id,g.id]);
   if(mode==='oscillate')a.equal(b.branchDownProgress.verifiedForwardWindows,1);
   else if(mode!=='geometry-budget')a.equal(b.branchDownProgress.verifiedForwardWindows,0);
   if(mode==='geometry-budget'){a.ok(b.branchDownProgress.budgetRejectedWindows>0);a.equal(b.branchDownProgress.frontierRangeEnd,4900);a.ok(b.branchDownProgress.highWaterTop<=4902);a.ok(b.branchDownProgress.verifiedForwardPixels<=4802)}
  }
  a.equal(b.scrollStats.attempts,moves);a.ok(b.scrollStats.noGrowthWindows>0);
 }
});

test('history launch gate waits for routine polling but rejects actual busy, stale chat, and unclosed evidence',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),p=require('node:path');
 const src=fs.readFileSync(p.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyStartBlocker('),src.indexOf('  async function historyBegin('));
 for(const scenario of ['idle','routine','persistent','bulk','panel','sending','generating','changed','race']){
  let now=0,chat='/c/a',panel=false,generating=false;const state={scanning:scenario==='routine'||scenario==='persistent'||scenario==='race',bulk:null,activeSends:0,timeBusy:false};
  if(scenario==='bulk')state.bulk={};if(scenario==='panel')panel=true;if(scenario==='sending')state.activeSends=1;if(scenario==='generating')generating=true;if(scenario==='changed')chat='/c/b';
  const ctx={pc:{},valid:()=>true,path:()=>chat,state,HISTORY_PANEL:'panel',document:{getElementById:()=>panel},isGenerating:()=>generating,Date:{now:()=>now},sleep:async ms=>{now+=ms;if(scenario==='routine'&&now>=300)state.scanning=false;if(scenario==='race'&&now>=300){state.scanning=false;state.bulk={}}}};
  vm.runInNewContext(block+';globalThis.gate=historyStartGate;',ctx);
  const result=await ctx.gate('/c/a');
  if(scenario==='idle'||scenario==='routine'){a.equal(result,null);a.equal(now,scenario==='idle'?0:300)}
  else {a.equal(typeof result,'string');a.ok(result.length>0);if(scenario==='persistent')a.equal(now,5000);if(scenario==='race')a.equal(now,300)}
 }
});
test('both branch launch buttons call the same entry with explicit direction, visible errors and restored controls',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),p=require('node:path');
 const src=fs.readFileSync(p.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('      const launchBranch=async(direction)=>'),src.indexOf('      chrome.storage.local.get(branchKey).then'));
 for(const direction of ['up','down'])for(const scenario of ['success','busy','missing','stale','throws']){
  const calls=[],branchStart={},branchDown={},branchPick={},close={},branchInfo={},mode={},branchId={value:scenario==='missing'?'wrong':'anchor'},input={value:'聊天'};
  const branchRecord={row:{id:'anchor'},chat:'/c/a',hash:'a'.repeat(64)};
  const pane={isConnected:true,dataset:{chat:'/c/a'},remove(){this.isConnected=false}};
  const ctx={clearPick:()=>{},path:()=>scenario==='stale'?'/c/b':'/c/a',pane,branchStart,branchDown,branchPick,close,branchInfo,mode,branchId,input,branchRecord,historyBegin:async(...args)=>{calls.push(args);if(scenario==='throws')throw Error('failure');return scenario==='busy'?{ok:false,error:'busy'}:{ok:true}}};
  vm.runInNewContext(block,ctx);
  await (direction==='up'?branchStart.onclick():branchDown.onclick());
  if(scenario==='missing'||scenario==='stale')a.equal(calls.length,0);
  else {a.equal(calls.length,1);a.equal(calls[0][5].direction,direction);a.equal(calls[0][5].row.id,'anchor');a.equal(branchStart.disabled,false);a.equal(branchDown.disabled,false);a.equal(close.disabled,false)}
  if(scenario==='success')a.equal(pane.isConnected,false);
  else {a.equal(pane.isConnected,true);a.match(branchInfo.textContent,/⛔/);a.match(mode.textContent,/⛔/)}
 }
});


test('branch down accelerates only inside same fully verified native body, falls back on remount, reflow, changed text or intervening message',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  async function historyBranchDown('),src.indexOf('  async function historyRun(b)'))+src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  function historyPrefixJoin('));
 for(const mode of ['normal','remount','reflow','changed-text','intervening','no-native-id']){
  let now=1000,first=true,fastAttempted=false,failedFast=false,reads=0;
  const moves=[],trace=[],hash='a'.repeat(64),host={scrollTop:100,scrollHeight:6000,clientHeight:100,clientTop:0,getBoundingClientRect:()=>({top:0})};
  const anchor={...r('assistant|message:anchor','assistant','parent'),identityBasis:'native-dom-id'},u=r('user|turn:u'),g={...r('assistant|message:g','assistant','long reply'),identityBasis:mode==='no-native-id'?'turn-key':'native-dom-id'},u2=r('user|turn:u2'),g2={...r('assistant|message:g2','assistant'),identityBasis:'native-dom-id'};
  const b={host,branch:{row:anchor,hash,direction:'down'},rows:[],windows:0,scrollStats:{}};
  const element=(top,bottom)=>({isConnected:true,getBoundingClientRect:()=>({top:top-host.scrollTop,bottom:bottom-host.scrollTop})});
  const body=element(100,5000),otherBody=element(100,5000),changedBody=element(100,4900),early=element(0,99),later=element(5000,5300),last=element(5300,6000),intervening=element(700,750);
  const Clock=class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
  const ctx={Date:Clock,pc:c,historyGuard:()=>{},historyStatus:()=>{},historyTrace:(b,event,details)=>trace.push({event,...details}),historyHostObservation:()=>{},historyLoading:()=>false,historyNativeFailure:()=>null,historyEdgeOrdinal:()=>({}),historyAtBottom:h=>h.scrollTop>=5900,historyBranchDigest:async()=>hash,
   historyScroll:(h,to)=>{const from=h.scrollTop;h.scrollTop=Math.min(5900,Math.max(0,to));moves.push({from,to:h.scrollTop});if(h.scrollTop-from>200&&!fastAttempted){fastAttempted=true;failedFast=true}},
   sleep:async ms=>{now+=ms},historySettled:async()=>{
    now+=700;reads++;
    let rows,entries;
    if(first){first=false;rows=[anchor,u,g];entries=[{row:anchor,el:early},{row:u,el:early},{row:g,el:body,body}];}
    else if(host.scrollTop<4800){const bad=failedFast&&host.scrollTop>200;let row=g,el=body;
      if(bad&&mode==='remount')el=otherBody;
      if(bad&&mode==='reflow')el=changedBody;
      if(bad&&mode==='changed-text')row={...g,text:'changed'};
      if(host.scrollTop<=100)failedFast=false;
      rows=[row];entries=[{row,el,body:el}];
      if(mode==='intervening')entries.push({row:u2,el:intervening});
    }else if(host.scrollTop<5500){rows=[g,u2,g2];entries=[{row:g,el:body,body},{row:u2,el:later},{row:g2,el:last}];}
    else {rows=[u2,g2];entries=[{row:u2,el:later},{row:g2,el:last}]}
    if(mode==='intervening'&&first===false&&reads===1)entries.push({row:u2,el:intervening});
    b.branchDownEntries=entries;return rows;
   }};
  vm.runInNewContext(block+';globalThis.down=historyBranchDown;',ctx);
  await ctx.down(b);
  a.deepEqual(Array.from(b.rows,x=>x.id),[u.id,g.id,u2.id,g2.id]);a.equal(b.bottomReached,true);
  const fast=moves.filter(x=>x.to-x.from>200);
  if(mode==='normal'){a.ok(fast.length>=2);a.ok(b.scrollStats.interiorAdvances>=2);a.ok(reads<45);a.ok(fast.every(x=>x.to<=4800));}
  else if(['remount','reflow','changed-text'].includes(mode)){a.equal(b.scrollStats.interiorFallbacks,1);a.equal(b.scrollStats.interiorAdvances||0,0);a.equal(fast.length,1);a.ok(trace.some(x=>x.event==='branch-down-interior-rejected'))}
  else if(mode==='no-native-id'){a.equal(fast.length,0);a.equal(b.scrollStats.interiorAdvances||0,0)}
  else {a.ok(fast.every(x=>x.from>=750));}
 }
});


test('branch overlap rejection preserves old and new observation before restoration, never promotes it',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8'),block=src.slice(src.indexOf('  async function historyBranchDown('),src.indexOf('  async function historyRun(b)'))+src.slice(src.indexOf('  function historyPrefixMerge('),src.indexOf('  function historyPrefixJoin('));
 for(const field of ['text','structure']){
  let now=1000,reads=0;
  const hash='a'.repeat(64),host={scrollTop:100,scrollHeight:1000,clientHeight:100};
  const anchor={...r('assistant|message:anchor','assistant','parent'),identityBasis:'native-dom-id'},u=r('user|turn:u'),g={...r('assistant|message:g','assistant','before\n\n// comment\n\nafter'),identityBasis:'native-dom-id',structure:[{tag:'code',text:'// comment'}]},u2=r('user|turn:u2');
  const changed=field==='text'?{...g,text:g.text.replace('// comment','JavaScript\n// comment')}:{...g,structure:[...g.structure,{tag:'strong',text:'before'}]};
  const b={host,branch:{row:anchor,hash,direction:'down'},rows:[],windows:0,scrollStats:{}};
  const Clock=class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
  const ctx={Date:Clock,pc:c,historyGuard:()=>{},historyStatus:()=>{},historyTrace:()=>{},historyHostObservation:()=>{},historyLoading:()=>false,historyNativeFailure:()=>null,historyAtBottom:()=>false,historyBranchDigest:async()=>hash,
   historyAnchorDomSnapshot:entry=>({status:'captured',messageId:entry.row.id,projection:entry.projection}),
   historyScroll:(h,to)=>{h.scrollTop=to},sleep:async ms=>{now+=ms},historySettled:async()=>{
    now+=700;reads++;const rows=reads===1?[anchor,u,g]:[changed,u2];
    b.branchDownEntries=rows.map(row=>({row,projection:reads===1?'initial':'remounted'}));return rows;
   }};
  vm.runInNewContext(block+';globalThis.down=historyBranchDown;',ctx);
  await a.rejects(ctx.down(b),/無法復原向下連續視窗/);
  a.deepEqual(Array.from(b.rows,x=>x.id),[u.id,g.id]);a.equal(b.rows[1],g);a.notEqual(b.bottomReached,true);
  a.equal(b.branchOverlapEvidence.length,4);
  const first=b.branchOverlapEvidence[0];a.equal(first.messageId,g.id);a.deepEqual(Array.from(first.fields),[field]);a.equal(first.previous.row,g);a.equal(first.current.row,changed);a.equal(first.previousRawDom.projection,'initial');a.equal(first.currentRawDom.projection,'remounted');a.equal(first.accepted,false);
 }
});

test('stop immediately exports immutable accepted branch rows while scan is still pending; finalization never downloads twice',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  async function historyRun(b)'),src.indexOf('  // Navigation only:'));
 for(const mode of ['pending','download-error','build-error','terminal-error']){
  let release,entered,output=[],builds=0,attempts=0,closed=0;
  const ready=new Promise(resolve=>{entered=resolve});
  const rows=[r('user|turn:one'),r('assistant|message:two','assistant')];
  const b={branch:{direction:'down'},rows:rows.slice(),stop:{},download:{hidden:true},action:{},summary:{},info:{},pane:{remove(){closed++}}};
  const state={bulk:b};
  const ctx={state,Date,pc:{...c,validateBranch:data=>{a.equal(data.status,mode==='terminal-error'?'failed':'cancelled');a.equal(data.evidence.continuity,false);a.equal(data.evidence.branchBoundary.verified,false)}},
   historyLocateHost:async()=>{},historyGuard:()=>{},historyBranchDown:async()=>{await new Promise(resolve=>{release=resolve;entered()})},
   historyScanPayload:(b,status,error)=>{
    if(mode==='terminal-error'&&status==='completed')throw Error('terminal build failed');
    return {status,error,count:b.rows.length,rows:b.rows.slice(),canonical:false,importable:false,evidence:{continuity:false,branchBoundary:{verified:false}}}
   },
   historyPrepareDownload:data=>{builds++;if(mode==='build-error'&&builds===1)throw Error('blob allocation failed');return {filename:'stop.json',blob:{text:async()=>JSON.stringify(data)},immutable:JSON.stringify(data)}},
   historyTriggerDownload:p=>{attempts++;if(mode==='download-error'&&attempts===1)throw Error('download unavailable');output.push(p.immutable);return p.filename},
   historyStatus(){},historyRemember:async()=>{throw Error('branch must not write local resume memory')}
  };
  vm.runInNewContext(block+';globalThis.run=historyRun;globalThis.stop=historyRequestStop;',ctx);
  const pending=ctx.run(b);
  await ready;a.equal(typeof release,'function');
  if(mode==='terminal-error'){release();await pending;a.equal(output.length,1);a.equal(JSON.parse(output[0]).status,'failed');a.equal(state.bulk,null);continue}
  ctx.stop(b);a.equal(b.cancelled,true);a.equal(state.bulk,b);a.equal(b.download.hidden,false);
  if(mode==='pending'){a.equal(output.length,1);a.equal(builds,1);ctx.stop(b);a.equal(attempts,1)}
  if(mode==='download-error'){a.equal(output.length,0);a.match(b.info.textContent,/下載觸發失敗/);b.download.onclick();a.equal(output.length,1);a.equal(builds,1)}
  if(mode==='build-error'){a.equal(output.length,0);a.match(b.info.textContent,/保全建立失敗/);b.download.onclick();a.equal(output.length,1);a.equal(builds,2)}
  const saved=JSON.parse(output[0]);a.equal(saved.status,'cancelled');a.equal(saved.count,2);a.equal(saved.evidence.stopRequest.acceptedRowsOnly,true);
  // Simulate stale async diagnostics/new rows; repeated download must use the exact original immutable file.
  b.rows.push(r('user|turn:late'));release();await pending;
  a.equal(state.bulk,null);a.equal(output.length,1);a.match(b.stop.textContent,/關閉面板/);
  b.download.onclick();a.equal(output.length,2);a.equal(output[0],output[1]);b.stop.onclick();a.equal(closed,1);
 }
});
test('stop source wiring retains a cancellation guard and cannot overwrite stop UI with scan progress',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 a.match(src,/b\.stop\.onclick=event=>historyRequestStop\(b,event\)/);
 a.match(src,/function historyStatus\(b,msg\)\{\s*if\(b\.stopRequested\)return/);
 a.match(src,/if\(b\.cancelled\|\|e\.code==='HISTORY_RECOVERY_RETRY'\)throw e/);
 a.match(src,/historyRun\(b\)\.catch\(/);
});

test('predecessor scan launcher stays on the lower right',()=>{const fs=require('node:fs'),path=require('node:path');const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');const launcher=src.slice(src.indexOf('function historyLauncher()'));a.match(launcher,/button\.style\.cssText='position:fixed!important;left:16px!important;right:auto!important;transform:none!important;bottom:108px!important;/)});


test('split native generated-image and following assistant text retain distinct IDs; incomplete or ambiguous activity rejected',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  function historyResponseIdentity('),src.indexOf('  // A rendered assistant body'))+src.slice(src.indexOf('  function historySplitImageRole('),src.indexOf('  const HISTORY_IMAGE_SINGLE_LIMIT'));
 const ctx={historyVisible:n=>n.visible!==false,isUserDescendant:n=>!!n.closest('[data-user-message-bubble="true"]'),historyIssue:msg=>Error(msg),Node:{DOCUMENT_POSITION_FOLLOWING:4}};
 vm.runInNewContext(block+';globalThis.prove=historyGeneratedImageProof;globalThis.proveApp=historyUnavailableAppProof;globalThis.proveGallery=historyCompositeGalleryProof;globalThis.identify=historyResponseIdentity;',ctx);
 const matches=(n,s)=>s.split(',').some(part=>{const p=part.trim(),m=p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m?n.hasAttribute(m[1])&&(m[2]===undefined||n.getAttribute(m[1])===m[2]):n.tagName.toLowerCase()===p});
 const el=(tag,attrs={},kids=[],innerText='')=>{
  const n={nodeType:1,tagName:tag.toUpperCase(),attrs,children:kids,childNodes:kids,innerText,textContent:innerText,visible:true,
   get attributes(){return Object.keys(this.attrs).map(name=>({name}))}, getAttribute(k){return Object.hasOwn(this.attrs,k)?this.attrs[k]:null},hasAttribute(k){return Object.hasOwn(this.attrs,k)},
   querySelectorAll(s){const out=[];for(const child of this.children){if(matches(child,s))out.push(child);out.push(...child.querySelectorAll(s))}return out},
   contains(x){return this===x||this.children.some(child=>child.contains(x))},
   closest(s){for(let p=this;p;p=p.parentElement)if(matches(p,s))return p;return null},
   querySelector(s){return this.querySelectorAll(s)[0]||null},matches(s){return matches(this,s)},compareDocumentPosition(other){let root=this;while(root.parentElement)root=root.parentElement;const flat=[];const walk=n=>{flat.push(n);for(const x of n.children)walk(x)};walk(root);return flat.indexOf(this)<flat.indexOf(other)?4:0}
  };kids.forEach(k=>k.parentElement=n);return n
 };
 function fixture(mode='valid'){
  const id='image-id',tid='text-id',uid='user-id';
  const role=(v)=>el('h4',{'data-conversation-role':v},[],v==='assistant'?'ChatGPT 說：':'你說：');
  const user=el('div',{},[role('user'),el('div',{'data-chatgpt-search-unit-key':'fallback:0:user','data-chatgpt-search-message-ids':mode==='wrong-user'?'other':uid},[el('div',{'data-user-message-bubble':'true'},[],'fixture request')])]);
  const img=el('img'),preview=el('button',{'data-testid':'generated-image-preview','aria-label':'產生的圖片 1'},[img]);
  const body=el('div',{'data-response-body':id,'data-chatgpt-search-message-ids':mode==='wrong-image'?'other':id},[el('div',{'data-testid':'generated-image-gallery'},[preview,el('button',{'aria-label':'編輯生成的圖像 1'}),el('button',{'aria-label':'分享生成的圖像 1'})]),...(mode==='caption'?[el('p',{},[],'unexpected text')]:[])]);
  const imageBlock=el('div',{},[el('span',{'hidden':'','data-chatgpt-agent-turn-start':''}),body]);
  const textId=mode==='same-id'?id:tid;
  const textBody=el('div',{'data-response-body':textId},[el('div',{'data-chatgpt-selection-message-id':mode==='wrong-selection'?'other':textId},[el('div',{'data-markdown-text-style':'assistant-message'},[el('p',{},[],'fixture confirmation')])])],'fixture confirmation');
  const text=el('div',{},[el('div',{'data-chatgpt-search-unit-key':'fallback:2:assistant','data-content-search-unit-key':'fallback:2:assistant','data-chatgpt-search-message-ids':mode==='extra-id'?textId+' other':textId+' '+textId},[role(mode==='wrong-role'?'user':'assistant'),textBody])]);
  const activity=el('div',{'data-spacing':'activity'},mode==='swapped'?[user,text,imageBlock]:[user,imageBlock,text,...(mode==='extra-block'?[el('div')]:[])]);
  const owner=el('div',{'data-turn-key':uid},[el('div',{'data-talvt-turn-state':mode==='incomplete'?'pending':'complete'},[activity])]);
  if(mode==='hidden-text')textBody.visible=false;
  if(mode==='hidden-image')img.visible=false;
  return {owner,body,textBody,img,id,tid,userBubble:user.children[1].children[0],activity}
 }
 const x=fixture();
 a.equal(ctx.prove(x.body,x.owner).id,'assistant|message:'+x.id);a.equal(ctx.prove(x.body,x.owner).image,x.img);
 a.equal(ctx.identify(x.textBody,x.owner),x.tid);
 for(const mode of ['wrong-user','wrong-image','same-id','wrong-selection','extra-id','wrong-role','swapped','extra-block','incomplete','hidden-text','hidden-image','caption']){
  const f=fixture(mode);a.equal(ctx.prove(f.body,f.owner),null,mode);
 }

 // Exercise the actual historyRead pipeline, not merely the image proof.
 // Text extraction is stubbed; native identities, fallback reconciliation,
 // row ordering, real core validation, and window merge run unchanged.
 const read=src.slice(src.indexOf('  function historySplitLegacyCovered('),src.indexOf('  function historyEdgeOrdinal('));
 let active,legacy,root;
 Object.assign(ctx,{historyRoot:()=>root,historyOwner:n=>n.closest('[data-turn-key]')||n,
  outerUsers:()=>[active.userBubble],assistantElements:()=>[legacy],assistantFallbackTexts:new WeakMap(),
  historyReadText:n=>n.innerText,historyAssistantCodeText:(body,owner,id,t)=>t,
  historyAssistantStructureText:n=>n.innerText,getVisibleSourceTime:()=>null,
  HISTORY_STRUCT:'p',HISTORY_ATTACHMENT:'img,a',HISTORY_SKIP:'button,[hidden]',USER_BUBBLE_SELECTOR:'[data-user-message-bubble="true"]',
  RESPONSE_LABEL:/^(?:ChatGPT\s*(?:說|said)|你說|You said|Assistant)\s*[:：]?$/i,
  historyAttachment:()=>({kind:'image-reference',label:'',url:null}),getComputedStyle:()=>({display:'block'}),pc:c});
 vm.runInNewContext(read+';globalThis.read=historyRead;',ctx);
 function readFixture(mode='valid',locator='owner'){
   active=fixture(mode);root=el('main',{},[active.owner]);legacy=locator==='owner'?active.owner:locator==='text-parent'?active.textBody.parentElement:active.textBody;
   if(locator==='unrelated'){legacy=el('div',{},[],'unknown');legacy.parentElement=active.owner;active.owner.children.push(legacy)}
   if(mode==='extra-visible'){const node={nodeType:3,nodeValue:'uncaptured prose',parentElement:active.owner};active.owner.childNodes=[...active.owner.children,node]}
   if(mode==='extra-attachment'){const node=el('img');node.parentElement=active.owner;active.owner.children.push(node)}
   return ctx.read(null);
 }
 const expected=['user|turn:user-id','assistant|message:image-id','assistant|message:text-id'];
 for(const locator of ['owner','text-parent','text-body']){
   const rows=readFixture('valid',locator);a.deepEqual(Array.from(rows,x=>x.id),expected);
   a.equal(rows[1].nonTextOmitted,true);a.equal(rows[2].text,'fixture confirmation');a.equal(c.validateRows(rows).size,3);
   const joined=c.mergeUp([rows[2],r('user|turn:later')],rows);
   a.deepEqual(Array.from(joined,x=>x.id),[...expected,'user|turn:later']);
 }
 for(const mode of ['extra-visible','extra-attachment'])a.throws(()=>readFixture(mode),/回合內多個同角色來源/);
 a.throws(()=>readFixture('valid','unrelated'),/回合內多個同角色來源/);

 // HEART-APP-001: same real historyRead pipeline, but no hidden agent
 // start marker and only the native unavailable app status/retry UI.
 function appFixture(mode='valid'){
   const f=fixture(),body=f.body,block=body.parentElement;
   const status=el('span',{role:'status'},[],mode==='wrong-status'?'unknown':'無法開啟 應用程式');
   const retry=el('button',{type:'button'},[],mode==='wrong-retry'?'other':'重試');
   const wrap=el('span',{},[status]),head=el('div',{},[wrap,retry,...(mode==='extra-prose'?[el('p',{},[],'unknown')]:[])]);
   body.children=body.childNodes=[head];head.parentElement=body;
   const markerModes=['start-marker','dated-marker','marker-text','marker-visible','marker-extra','marker-nested','marker-attribute'];
   const start=block.children[0];
   block.children=block.childNodes=markerModes.includes(mode)?[start,body]:[body];
   if(markerModes.includes(mode)){
     if(mode==='marker-text')start.textContent='unexpected';
     if(mode==='marker-visible')delete start.attrs.hidden;
     if(mode==='marker-extra'){const extra=el('span',{},[],'unexpected');extra.parentElement=block;block.childNodes=[start,extra,body];block.children=[start,extra,body]}
     if(mode==='marker-nested'){const extra=el('span');extra.parentElement=start;start.children=start.childNodes=[extra]}
     if(mode==='marker-attribute')start.attrs['data-message-id']='unexpected-id';
   }
   f.textBody.innerText=f.textBody.textContent=mode==='wrong-reply'?'other':'「Your Year with ChatGPT」目前不適用於你的帳號。';
   if(mode==='wrong-id')body.attrs['data-chatgpt-search-message-ids']='other';
   if(mode==='hidden-status')status.visible=false;
   if(mode==='extra-block'){const n=el('div');n.parentElement=f.activity;f.activity.children.push(n)}
   if(mode==='wrong-role')f.textBody.parentElement.children[0].attrs['data-conversation-role']='user';
   if(mode==='incomplete')f.activity.parentElement.attrs['data-talvt-turn-state']='pending';
   if(['dated','dated-marker','bad-date'].includes(mode)){
     const state=f.owner.children[0],label='12月26日週五 下午10:11';
     const span=el('span',{},[],'12月26日週五'),time=el('time',{datetime:'2025-12-26T14:11:48.252Z'},[span],label);
     const date=el('div',{role:'separator','data-markdown-copy':'exclude','aria-label':mode==='bad-date'?'wrong':label},[time],label);
     const container=el('div',{'data-content-search-turn-key':'fallback-turn-3'},[date,state]);
     f.owner.children=f.owner.childNodes=[container];container.parentElement=f.owner;
   }
   return f;
 }
 for(const mode of ['valid','start-marker','wrong-status','wrong-retry','extra-prose','marker-text','marker-visible','marker-extra','marker-nested','marker-attribute','wrong-reply','wrong-id','hidden-status','extra-block','wrong-role','incomplete']){
   const f=appFixture(mode),proof=ctx.proveApp(f.body,f.owner);
   if(!['valid','start-marker'].includes(mode)){a.equal(proof,null,mode);continue}
   a.equal(proof.id,'assistant|message:'+f.id);a.equal(proof.observation.followingMessageId,'assistant|message:'+f.tid);
   active=f;root=el('main',{},[f.owner]);legacy=f.owner;
   const rows=ctx.read(null);a.deepEqual(Array.from(rows,x=>x.id),expected);
   a.equal(rows[1].text,'');a.equal(rows[1].nonTextOmitted,true);a.equal(rows[1].contentBasis,'native-app-unavailable-card');
   a.equal(rows[1].appCardObservation.status,'無法開啟 應用程式');a.equal(rows[1].appCardObservation.retryClicked,false);
   a.equal(rows[2].text,'「Your Year with ChatGPT」目前不適用於你的帳號。');a.equal(c.validateRows(rows).size,3);
   a.deepEqual(Array.from(c.mergeUp([rows[2],r('user|turn:later')],rows),x=>x.id),[...expected,'user|turn:later']);
   const extra={nodeType:3,nodeValue:'uncaptured prose',parentElement:f.owner};f.owner.childNodes=[...f.owner.children,extra];
   a.throws(()=>ctx.read(null),/回合內多個同角色來源/);
 }
 for(const mode of ['dated','dated-marker','bad-date']){
   const f=appFixture(mode);active=f;root=el('main',{},[f.owner]);legacy=f.owner;
   if(mode!=='bad-date')a.deepEqual(Array.from(ctx.read(null),x=>x.id),expected);
   else a.throws(()=>ctx.read(null),/回合內多個同角色來源/);
 }
 // DIAG-GALLERY-001: two native IDs in a single two-image display;
 // only the display unit is proven, not the ID-to-image mapping.
 function galleryFixture(mode='valid'){
   const f=fixture(),activity=f.activity,user=activity.children[0],ids=['image-id','image-id-2'],declared=ids.join(' ');
   const img=(i,alt)=>el('img',{src:'blob:https://chatgpt.com/image-'+i,alt});
   const selected=mode==='selected2'?2:1,main=img(selected,'產生的圖片 '+selected);
   const preview=el('button',{type:'button','data-testid':'generated-image-preview','aria-label':'產生的圖片 '+selected,'aria-hidden':'false'},[main]);
   const edit=el('button',{'aria-label':'編輯生成的圖像 '+selected},[],'編輯');
   const share=el('button',{'aria-label':'分享生成的圖像 '+selected});
   const gallery=el('div',{'data-testid':'generated-image-gallery'},[el('div',{},[preview,edit,share])]);
   const group=el('div',{role:'group','aria-label':'生成的圖像'},[1,2].map(i=>el('button',{type:'button','aria-label':'顯示生成的圖像 '+i,'aria-pressed':String(i===selected)},[img(mode==='same-blob'?1:i,'')])));
   const body=el('div',{'data-response-body':declared,'data-chatgpt-search-message-ids':mode==='bad-ids'?'other':declared},[el('div',{},[gallery,group])]);
   const middle=el('div',{},[el('span',{hidden:'','data-chatgpt-agent-turn-start':''}),el('div',{},[el('div')])]);
   const block=el('div',{},[el('h4',{'data-conversation-role':'assistant'},[],'ChatGPT 說：'),body]);
   activity.children=activity.childNodes=[user,middle,block];activity.children.forEach(n=>n.parentElement=activity);
   f.owner.outerHTML='<div>gallery evidence</div>';
   if(mode==='extra-prose'){const node={nodeType:3,nodeValue:'unexpected prose',parentElement:body};body.childNodes=[...body.children,node]}
   if(mode==='extra-outside'){const node={nodeType:3,nodeValue:'unexpected prose',parentElement:f.owner};f.owner.childNodes=[...f.owner.children,node]}
   if(mode==='pending')activity.parentElement.attrs['data-talvt-turn-state']='pending';
   if(mode==='wrong-ordinal')group.children[1].attrs['aria-label']='顯示生成的圖像 3';
   if(mode==='extra-id')body.attrs['data-response-body']=body.attrs['data-chatgpt-search-message-ids']=declared+' third';
   if(mode==='bad-active')group.children[1].attrs['aria-pressed']='true';
   if(mode==='unmatched-main')main.attrs.src='blob:https://chatgpt.com/other';
   return {...f,body,ids,main,group}
 }
 for(const mode of ['valid','selected2','bad-ids','same-blob','extra-prose','extra-outside','pending','wrong-ordinal','extra-id','bad-active','unmatched-main']){
   const f=galleryFixture(mode),proof=ctx.proveGallery(f.body,f.owner);
   if(!['valid','selected2'].includes(mode)){a.equal(proof,null,mode);continue}
   a.equal(proof.compositeNative.boundaryVerified,false);a.equal(proof.compositeNative.imageCount,2);
   a.deepEqual(Array.from(proof.compositeNative.ids),f.ids);a.equal(proof.images[mode==='selected2'?1:0],f.main);
   active=f;root=el('main',{},[f.owner]);legacy=f.owner;
   const rows=ctx.read(null,()=>{},()=>{},true);
   a.equal(rows.length,2);a.equal(rows[1].identityBasis,'unresolved-native-composite');a.equal(rows[1].text,'');
   a.equal(c.validateRows(rows).size,2);a.throws(()=>ctx.read(null),/原生訊息 ID/);
   for(const id of f.ids)a.throws(()=>c.validateRows([...rows,r('assistant|message:'+id,'assistant')]));
   a.throws(()=>c.validateRows([rows[0],{...rows[1],compositeNative:{...rows[1].compositeNative,boundaryVerified:true}}]));
 }
 // The old standalone image role is still accepted, without any text sibling.
 const standalone=fixture(),body=standalone.body;
 const owner=el('div',{'data-turn-key':'standalone-turn'},[el('div',{'data-talvt-turn-state':'complete'},[el('div',{},[el('h4',{'data-conversation-role':'assistant'}),body])])]);
 a.equal(ctx.prove(body,owner).id,'assistant|message:'+standalone.id);
});

test('composite gallery byte capture and inheritance keep distinct ordinals without native-ID assignment',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto').webcrypto;
 const src=fs.readFileSync(path.join(__dirname,'content.js'),'utf8');
 const block=src.slice(src.indexOf('  const HISTORY_IMAGE_SINGLE_LIMIT='),src.indexOf('  // Legacy locators'));
 const p={kind:'generated-image-gallery',turnId:'turn',ids:['first','second'],declaredIds:['first','second'],bodyId:'first second',boundaryVerified:false,imageCount:2};
 const row={...r(c.compositeId(p.turnId,p.ids),'assistant',''),text:'',identityBasis:'unresolved-native-composite',compositeNative:p,compositeHtml:'<div>gallery</div>',nonTextOmitted:true,structure:[],attachments:[]};
 const b={mode:'predecessor-history',chat:'/c/abc'},ctx={crypto,AbortSignal,Uint8Array,Date,btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary'),state:{bulk:b},path:()=>b.chat,fetch:async url=>({ok:true,blob:async()=>new Blob([Uint8Array.from([137,80,78,71,13,10,26,10,url.endsWith('1')?1:2])],{type:'image/png'})})};
 vm.runInNewContext(block+';globalThis.capture=historyCaptureGeneratedImages;globalThis.inherit=historyInheritGeneratedImages;globalThis.exportAssets=historyGeneratedImageExport;',ctx);
 const images=[1,2].map(i=>({isConnected:true,complete:true,naturalWidth:1536,naturalHeight:1024,currentSrc:'blob:https://chatgpt.com/img-'+i}));
 const entry={row,compositeGallery:{id:row.id,images}};
 await ctx.capture(b,[entry]);await ctx.capture(b,[entry]);
 const assets=JSON.parse(JSON.stringify(ctx.exportAssets(b,[row])));
 a.equal(assets.length,2);a.deepEqual(assets.map(x=>x.ordinal),[1,2]);a.ok(assets.every(x=>x.status==='captured'&&x.messageId===row.id&&x.nativeImageMappingVerified===false&&x.identityBasis==='composite-gallery-ordinal'&&x.attempts===1));
 a.notEqual(assets[0].sha256,assets[1].sha256);a.equal(ctx.exportAssets(b,[]).length,0);
 const resumed={};await ctx.inherit(resumed,{rows:[row],evidence:{generatedImageAssets:assets}});
 a.equal(ctx.exportAssets(resumed,[row]).length,2);
 for(const bad of [{...assets[0],ordinal:3},{...assets[0],nativeImageMappingVerified:true},{...assets[0],sha256:'0'.repeat(64)},{...assets[0],messageId:'assistant|message:first'}]){
   const dest={};await ctx.inherit(dest,{rows:[row],evidence:{generatedImageAssets:[bad]}});a.equal(ctx.exportAssets(dest,[row]).length,0);
 }
 const rawEvidence={...raw,format:c.COMPOSITE,importable:false,status:'failed',error:'分界待核對',rows:[{...r('user|turn:turn'),index:0},{...row,index:1}],count:2,evidence:{...raw.evidence,continuity:false,unresolvedCompositeCount:1}};
 a.equal(c.validateCompositeEvidence(rawEvidence).size,2);a.throws(()=>c.validateRaw(rawEvidence));a.throws(()=>c.validateCompositeEvidence({...rawEvidence,status:'completed'}));
});
