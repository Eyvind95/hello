'use strict';
// Offline preview router. Trust registry supplied separately by the operator.
// No production write adapter or source data is bundled.
const crypto=require('node:crypto'),core=require('./v6-core');
const v3=require('../gal-archive/archive-archaeology-preview-v3.cjs'),joint=require('../gal-archive/archive-archaeology-preview-v3-joint.cjs'),heritage=require('../gal-archive/archive-heritage-preview.cjs'),revision=require('../gal-archive/archive-pilot-revision.js'),legacy=require('../gal-archive/archive-legacy-pilot-migration-preview.cjs'),stage=require('../gal-archive/archive-legacy-migration-stage-preview.cjs');
const research=require('./v6-research-groups.cjs'),sections=require('./v6-section-ledger.cjs');
const MODES=Object.freeze({'section-ledger':['cycles','cycle-archaeology'],'research-groups':['cycles','cycle-archaeology'],archaeology:['cycles','cycle-archaeology'],joint:['cycles','joint-research'],revision:['cycles','cycle-archaeology'],heritage:['predecessors','unbound-heritage'],legacy:['cycles','cycle-archaeology'],unbound:['predecessors','unbound-heritage'],staging:['cycles','cycle-archaeology']});
const check=(ok,msg)=>{if(!ok)throw Error(msg)},str=x=>typeof x==='string'&&x.trim().length>0,hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function read(bytes,sha){check(Buffer.isBuffer(bytes)&&hex(sha)&&digest(bytes)===sha,'原件位元組 SHA-256 不符');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
function operator({heartManifest,sourceRegistry}){
 core.validateManifest(heartManifest);
 const privateChats=new Set(heartManifest.bindings.map(b=>b.chatId)),privateHashes=new Set(heartManifest.bindings.map(b=>b.sha256)),registry=new Map();
 check(Array.isArray(sourceRegistry),'缺少獨立來源路由清冊');
 for(const row of sourceRegistry){
  check(row&&hex(row.sha256)&&str(row.chatId)&&str(row.reviewId)&&Array.isArray(row.managers)&&row.managers.length&&row.managers.every(str)&&new Set(row.managers).size===row.managers.length&&Array.isArray(row.modes)&&row.modes.length&&row.modes.every(x=>Object.hasOwn(MODES,x))&&new Set(row.modes).size===row.modes.length,'來源路由清冊無效');
  check(!privateChats.has(row.chatId)&&!privateHashes.has(row.sha256),'聊心裡不可註冊為輪迴或前輩來源');
  check(!registry.has(row.sha256),'來源路由雜湊重複');registry.set(row.sha256,structuredClone(row));
 }
 function source(bytes,hash,mode,manager=null){
  const raw=read(bytes,hash);
  check(!privateChats.has(raw.chatId)&&!privateHashes.has(hash),'聊心裡不可進入輪迴或前輩匯入');
  const r=registry.get(hash);check(r&&r.chatId===raw.chatId&&r.modes.includes(mode)&&(manager===null||r.managers.includes(manager)),'來源未獨立核定此館區、用途或管理者');
  return raw;
 }
 function permitted(hash,mode,manager){const r=registry.get(hash);check(r&&r.modes.includes(mode)&&r.managers.includes(manager),'來源未獨立核定此管理者')}
 function v3batch(input,mode){check(str(input?.candidate?.manager),'缺少管理者');check(Array.isArray(input.originals)&&input.originals.length,'缺少原件');for(const o of input.originals)source(o.bytes,o.sha256,mode,input.candidate.manager)}
 function wrap(mode,result){
  check(result&&result.canonical!==true&&result.importable!==true,'預覽不得升格為正式資料');
  return {format:'gal-archive-v6-offline-preview',version:1,mode,zone:MODES[mode][0],kind:MODES[mode][1],status:'preview-only',reviewOnly:true,canonical:false,importable:false,result};
 }
 async function plan(mode,input){
  check(Object.hasOwn(MODES,mode),'未知離線驗證用途');core.assertRoute(...MODES[mode]);check(input&&typeof input==='object','缺少輸入');
  switch(mode){
   case 'section-ledger': {
    source(input.sourceBytes,input.approval?.sourceSha256,mode,input.approval?.manager);
    return wrap(mode,sections.preview(input));
   }
   case 'research-groups': {
    source(input.sourceBytes,input.approval?.sourceSha256,mode,input.approval?.manager);
    return wrap(mode,research.preview(input));
   }
   case 'archaeology': {
    v3batch(input,mode);
    const p=v3.preview({...input,requireFullCoverage:true});
    check(p.coverage.status==='complete-against-independent-ledger','獨立覆蓋未通過，停止整合');
    return wrap(mode,p);
   }
   case 'joint': {
    check(Array.isArray(input.batches),'缺少共同研究批次');
    for(const b of input.batches)v3batch(b,mode);
    return wrap(mode,joint.jointPreview(input));
   }
   case 'heritage': {
    source(input.sourceBytes,input.approval?.sourceSha256,mode,input.approval?.manager);
    for(const row of [...(input.existing?.rows||[]),...(input.existing?.assessments||[])])check(!privateChats.has(row.chatId)&&!privateHashes.has(row.sourceSha256),'既有傳承庫含聊心裡資料，停止整合');
    return wrap(mode,heritage.plan(input));
   }
   case 'revision': {
    const b=input.bundle;check(Array.isArray(b?.sources)&&Array.isArray(b?.targets),'缺少修正版來源或目標');
    for(const s of b.sources){check(typeof s.sourceText==='string','缺少原始文字');source(Buffer.from(s.sourceText,'utf8'),s.sha256,mode)}
    for(const t of b.targets){const p=t.candidate;check(str(p?.manager),'缺少修正管理者');permitted(p.sourceSha256,mode,p.manager);for(const o of t.operations||[])if(o.old)permitted(o.old.sourceSha256,mode,p.manager)}
    return wrap(mode,await revision.inspect(input.records,b,input.receipt??null));
   }
   case 'legacy':
   case 'unbound': {
    source(input.sourceBytes,input.sourceSha256,mode,input.manager);
    return wrap(mode,mode==='legacy'?legacy.previewLegacy(input):legacy.previewUnbound(input));
   }
   case 'staging': {
    const file=(f)=>{check(f&&Buffer.isBuffer(f.bytes),'缺少實際證據檔');return read(f.bytes,f.sha256)};
    const backup=file(input.backup),index=file(input.index),raw=source(input.source?.bytes,input.source?.sha256,mode,index.manager);
    const quiz=input.quiz?file(input.quiz):[],unbound=input.unbound?file(input.unbound):null;
    check(Array.isArray(quiz),'考核引用檔須為原始陣列');
    const required=[...(index.parts||[]),...(unbound?.parts||[])],parts=input.parts||[];
    const supplied=new Map();for(const p of parts){check(str(p.path)&&!supplied.has(p.path),'證據分片重複');file(p);supplied.set(p.path,p.sha256)}
    const needed=new Map();for(const p of required){check(!needed.has(p.path)||needed.get(p.path)===p.sha256,'核定分片路徑衝突');needed.set(p.path,p.sha256)}
    check(needed.size===supplied.size&&[...needed].every(([p,h])=>supplied.get(p)===h),'核定分片位元組未齊');
    return wrap(mode,stage.stage({backup,raw,index,indexSha256:input.index.sha256,backupSha256:input.backup.sha256,sourceSha256:input.source.sha256,quizRefs:quiz,quizCandidateIndexSha256:input.quiz?.sha256??null,unboundIndex:unbound,unboundIndexSha256:input.unbound?.sha256??null}));
   }
  }
 }
 return Object.freeze({plan});
}
module.exports=Object.freeze({operator,MODES});
