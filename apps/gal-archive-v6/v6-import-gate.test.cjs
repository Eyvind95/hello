'use strict';
const test=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto'),gate=require('./v6-import-gate.cjs'),core=require('./v6-core'),v3=require('../gal-archive/archive-archaeology-preview-v3.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex'),buf=x=>Buffer.from(JSON.stringify(x));
const manifest={format:core.CONTRACT,version:1,reviewOnly:true,canonical:false,importable:false,bindings:core.SLOTS.map((slot,i)=>({slot,label:'private fixture '+i,chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:4,status:i===1?'failed':'completed',start:i===1?2:0,end:3,scope:i===1?'user-authorized-partial':'complete-scan'}))};
const raw=(chatId='ordinary')=>({format:'gal-predecessor-chat',version:1,canonical:false,chatId,runId:'run',status:'completed',count:2,rows:[{id:'user|turn:u',index:0,role:'user',text:'前置',identityBasis:'turn-key',sourceCreatedAt:null,attachments:[],structure:[]},{id:'assistant|message:a',index:1,role:'assistant',text:'前段。跳過。末段。',identityBasis:'native-dom-id',sourceCreatedAt:null,attachments:[],structure:[]}],evidence:{topReached:true,bottomReached:true,continuity:true}});
const manager='Synthetic manager',target={worldKey:'fiction',cycleId:'cycle-a',cycleTitle:'Synthetic cycle'};
function fixture(chatId='ordinary'){
 const d=raw(chatId),bytes=buf(d),sha256=hash(bytes),o={bytes,sha256},source={sha256,chatId:d.chatId,runId:d.runId,status:d.status,count:d.count,reviewId:'review-fixture'};
 const e={sha256,chatId:d.chatId,sourceId:d.rows[1].id,sourceIndex:1,fragments:[{start:0,end:3,text:'前段。',kind:'commentary'},{start:6,end:9,text:'末段。',kind:'commentary'}]};
 const t={target,...Object.fromEntries(v3.SECTIONS.map(k=>[k,[]])),pilotMessages:[e]};
 const review={sources:[source],targets:[target],fragments:[],coverage:[{sha256,chatId:d.chatId,sourceId:d.rows[0].id,sourceIndex:0,disposition:'excluded',keys:[],reviewId:'review-fixture',reason:'synthetic excluded'},{sha256,chatId:d.chatId,sourceId:d.rows[1].id,sourceIndex:1,disposition:'selected',keys:[],reviewId:'review-fixture',reason:'synthetic selected'}]};
 const candidate={format:v3.FORMAT,version:3,manager,targets:[t]};
 const registry=[{sha256,chatId:d.chatId,reviewId:'route-fixture',managers:[manager],modes:Object.keys(gate.MODES)}];
 return {d,bytes,sha256,review,candidate,registry,input:{originals:[o],review,candidate}};
}
test('private chat IDs rejected even after changing bytes, and all routes reject them before legacy validation',async()=>{
 const f=fixture('heart-0');
 a.throws(()=>gate.operator({heartManifest:manifest,sourceRegistry:f.registry}),/聊心裡/);
 const g=gate.operator({heartManifest:manifest,sourceRegistry:[]});
 for(const mode of Object.keys(gate.MODES)){
  const input=mode==='archaeology'?f.input:mode==='joint'?{batches:[f.input]}:mode==='revision'?{bundle:{sources:[{sha256:f.sha256,sourceText:f.bytes.toString()}],targets:[]}}:['heritage','research-groups','section-ledger'].includes(mode)?{sourceBytes:f.bytes,approval:{sourceSha256:f.sha256,manager}}:mode==='staging'?{backup:{bytes:buf({}),sha256:hash(buf({}))},index:{bytes:buf({manager}),sha256:hash(buf({manager}))},source:{bytes:f.bytes,sha256:f.sha256}}:{sourceBytes:f.bytes,sourceSha256:f.sha256,manager};
  await a.rejects(g.plan(mode,input),/聊心裡/);
 }
});
test('same hash cannot be registered twice or used for a different manager or mode',async()=>{
 const f=fixture(),make=sourceRegistry=>gate.operator({heartManifest:manifest,sourceRegistry});
 a.throws(()=>make([...f.registry,...f.registry]),/重複/);
 const g=make([{...f.registry[0],modes:['unbound']}]);
 await a.rejects(g.plan('archaeology',f.input),/核定/);
 await a.rejects(g.plan('unbound',{sourceBytes:f.bytes,sourceSha256:f.sha256,manager:'Other',refs:[]}),/核定/);
 await a.rejects(g.plan('unbound',{sourceBytes:Buffer.from(f.bytes.toString()+' '),sourceSha256:f.sha256,manager,refs:[]}),/SHA-256/);
});
test('unbound preview retains original reference, null cycle and no write operations',async()=>{
 const f=fixture(),g=gate.operator({heartManifest:manifest,sourceRegistry:f.registry});
 const p=await g.plan('unbound',{sourceBytes:f.bytes,sourceSha256:f.sha256,manager,refs:[{sourceId:f.d.rows[1].id,index:1,rangeUtf16:[0,3],cycle:null,tab:'realChatLogs'}]});
 a.equal(p.zone,'predecessors');a.equal(p.importable,false);a.equal(p.result.records[0].text,'前段。');a.equal(p.result.cycleId,null);a.deepEqual(p.result.operations,[]);
 a.equal(g.apply,undefined);a.equal(g.restore,undefined);
});
test('archaeology enforces independent complete coverage even if caller disables it',async()=>{
 const f=fixture(),g=gate.operator({heartManifest:manifest,sourceRegistry:f.registry});
 const preview=v3.preview(f.input),ctx=preview.targets[0].pilotMessages[0].fragments[0].context,e=f.candidate.targets[0].pilotMessages[0];
 f.review.coverage[1].keys=e.fragments.map(x=>v3.coverageKey(target,manager,'pilotMessages',e,x,ctx));
 const p=await g.plan('archaeology',{...f.input,requireFullCoverage:false});
 a.equal(p.result.coverage.status,'complete-against-independent-ledger');a.equal(p.zone,'cycles');a.equal(p.result.counts.fragments,2);a.equal(p.importable,false);
 f.review.coverage.pop();await a.rejects(g.plan('archaeology',{...f.input,requireFullCoverage:false}),/覆蓋/);
});
