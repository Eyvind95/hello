'use strict';
// Read-only replay of independently reviewed legacy correspondence.
// This is NOT a migration writer or a source-identity grant.
const crypto=require('node:crypto'),core=require('./v6-core'),legacy=require('../gal-archive/archive-legacy-pilot-migration-preview.cjs'),stage=require('../gal-archive/archive-legacy-migration-stage-preview.cjs');
const check=(ok,m)=>{if(!ok)throw Error(m)},hash=b=>crypto.createHash('sha256').update(b).digest('hex'),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),str=x=>typeof x==='string'&&!!x.trim(),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),utf=s=>Buffer.from(s,'utf8');
const FORMAT='gal-archive-v6-legacy-audit-approval';
function read(b,h){check(Buffer.isBuffer(b)&&b.length>0&&hex(h)&&hash(b)===h,'獨立核定檔案 SHA-256 不符');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}
function audit({approval,heartManifest,sourceBytes,referenceBytes,unboundIndexBytes,targets}){
 check(approval?.format===FORMAT&&approval.version===1&&approval.accepted===true&&str(approval.reviewId)&&str(approval.manager)&&str(approval.chatId)&&Array.isArray(approval.targets)&&approval.targets.length>0&&Array.isArray(targets)&&targets.length===approval.targets.length,'缺少獨立遷移鑑識核定');
 core.validateManifest(heartManifest);
 const sourceSha256=approval.sourceSha256,raw=read(sourceBytes,sourceSha256),refs=read(referenceBytes,approval.referenceSha256),unboundIndex=read(unboundIndexBytes,approval.unboundIndexSha256);
 check(raw.chatId===approval.chatId&&raw.count===approval.sourceCount&&!heartManifest.bindings.some(b=>b.chatId===raw.chatId||b.sha256===sourceSha256),'來源或私人館身分不符');
 check(refs&&typeof refs==='object'&&!Array.isArray(refs),'精切引用清冊不符');
 const used=new Set(),targetIds=new Set(),inputIds=new Set(),results=[];
 function take(keys,unbound=false){check(Array.isArray(keys)&&keys.length>0,'缺少核定精切分片');return keys.flatMap(k=>{check(str(k)&&Object.hasOwn(refs,k)&&!used.has(k),'引用分片缺漏或重複');used.add(k);const a=refs[k];if(unbound)check(a&&a.sourceSha256===sourceSha256&&Array.isArray(a.refs),'未綁定分片來源不符');else check(Array.isArray(a),'輪迴引用分片格式不符');return unbound?a.refs:a})}
 check(unboundIndex.status==='preview-only'&&unboundIndex.canonical===false&&unboundIndex.importable===false&&unboundIndex.cycleId===null&&unboundIndex.manager===approval.manager&&unboundIndex.source?.sha256===sourceSha256&&unboundIndex.source?.chatId===raw.chatId&&Array.isArray(unboundIndex.parts),'未綁定索引核定不符');
 const unbound=legacy.previewUnbound({sourceBytes,sourceSha256,manager:approval.manager,refs:take(approval.unboundReferenceKeys,true)});
 const uc={realChatLogs:0,casinoLogs:0};for(const x of unbound.records)uc[x.tab]++;
 check(eq(uc,unboundIndex.counts),'未綁定引用計數不符');
 for(const t of approval.targets){
  check(str(t.cycleId)&&str(t.cycleTitle)&&str(t.worldKey)&&!targetIds.has(t.cycleId),'核定輪迴重複或不明');targetIds.add(t.cycleId);
  const matches=targets.filter(x=>x.cycleId===t.cycleId);check(matches.length===1&&!inputIds.has(t.cycleId),'輸入輪迴不唯一');inputIds.add(t.cycleId);
  const input=matches[0],backup=read(input.backupBytes,t.backupSha256),index=read(input.indexBytes,t.indexSha256),target={worldKey:t.worldKey,cycleId:t.cycleId,cycleTitle:t.cycleTitle};
  check(backup.id===t.cycleId&&backup.world===t.worldKey&&backup.title===t.cycleTitle&&index.cycleId===t.cycleId&&index.cycleTitle===t.cycleTitle&&index.manager===approval.manager&&index.source?.sha256===sourceSha256&&index.source?.chatId===raw.chatId&&index.backup?.sha256===t.backupSha256,'輪迴或歷史索引綁定不符');
  const p=legacy.previewLegacy({backupBytes:input.backupBytes,backupSha256:t.backupSha256,sourceBytes,sourceSha256,target,manager:approval.manager,candidateRefs:take(t.referenceKeys)});
  check(eq(p.counts,index.counts)&&p.candidateRefs.length===index.candidateRefs?.length,'既有核定統計與重算不符');
  for(const [i,x] of p.candidateRefs.entries()){const y=index.candidateRefs[i];check(Object.keys(y).every(k=>eq(x[k],y[k]))&&eq(x.matchedOldOrdinals,y.matchedOldOrdinals)&&x.sourceId===y.sourceId&&eq(x.rangeUtf16,y.rangeUtf16),'核定候選對照與重算不符')}
  const quiz=t.quizSha256===null?null:read(input.quizBytes,t.quizSha256);
  check(quiz!==null||input.quizBytes==null,'未核定考核補證');
  if(quiz)check(quiz.status==='preview-only'&&quiz.canonical===false&&quiz.importable===false&&quiz.manager===approval.manager&&quiz.chatId===raw.chatId&&quiz.sourceSha256===sourceSha256&&quiz.backupSha256===t.backupSha256&&eq(quiz.target,target)&&Array.isArray(quiz.quizMatches)&&Array.isArray(quiz.operations)&&quiz.operations.length===0,'考核補證身分不符');
  const plan=stage.stage({backup,raw,index,indexSha256:t.indexSha256,backupSha256:t.backupSha256,sourceSha256,quizRefs:quiz?quiz.quizMatches.map(x=>x.candidate):[],quizCandidateIndexSha256:t.quizSha256,unboundIndex,unboundIndexSha256:approval.unboundIndexSha256});
  if(quiz){
   check(plan.pendingQuiz.length===quiz.quizMatches.length&&quiz.counts.oldQuiz===backup.quizLogs.length&&quiz.counts.newQuiz===plan.pendingQuiz.length,'考核計數不符');
   for(const [i,x] of plan.pendingQuiz.entries()){const q=quiz.quizMatches[i];check(q.oldOrdinal===i&&q.candidateOrdinal===i&&eq(q.oldRecord,x.oldRecord)&&hash(utf(x.oldRecord.text))===q.oldTextSha256&&q.candidate.text===x.text&&q.candidate.textSha256===hash(utf(x.text))&&eq(q.candidate.attachmentReferences,x.attachmentReferences)&&eq(q.candidate.sourceCreatedAt,x.sourceCreatedAt)&&q.exactText===x.exactText&&q.normalizedText===x.whitespaceMatch&&q.automaticDelete===false&&q.automaticAssignManager===false,'考核原文、角色或處置不符')}
   const egg=quiz.protectedLegacyEggs;check(egg?.field==='easterEggs'&&plan.protectedEggs.value===egg.text&&hash(utf(egg.text))===egg.sha256&&egg.utf16===egg.text.length&&egg.codePoints===[...egg.text].length,'舊彩蛋保護不符');
   check(quiz.counts.exact===plan.pendingQuiz.filter(x=>x.exactText).length&&quiz.counts.different===plan.pendingQuiz.filter(x=>!x.exactText).length&&quiz.counts.unassigned===backup.quizLogs.filter(x=>!str(x.manager)).length,'考核核定統計不符');
  }
  const start={snapshot:backup,preview:null},staged=stage.applyPreview(start,backup,plan);
  check(eq(staged.snapshot,backup)&&eq(stage.applyPreview(staged,backup,plan),staged)&&eq(stage.rollbackPreview(staged,backup,plan),start)&&plan.operations.length===0,'暫存或還原驗證失敗');
  results.push({target,backupSha256:t.backupSha256,indexSha256:t.indexSha256,quizSha256:t.quizSha256,counts:p.counts,preservedOther:plan.protectedPilotOrdinals.length,quiz:{old:plan.protectedQuizOrdinals.length,pending:plan.pendingQuiz.length,exact:plan.pendingQuiz.filter(x=>x.exactText).length,different:plan.pendingQuiz.filter(x=>!x.exactText).length},protectedEggs:true,repeat:true,rollback:true,ledgerPartsReferenced:index.parts.length,operations:[]});
 }
 check(used.size===Object.keys(refs).length,'存在未核定精切分片');
 return {format:'gal-archive-v6-legacy-audit',version:1,status:'preview-only',canonical:false,importable:false,reviewOnly:true,reviewId:approval.reviewId,sourceSha256,referenceSha256:approval.referenceSha256,targets:results,unbound:{cycleId:null,counts:uc,indexSha256:approval.unboundIndexSha256,ledgerPartsReferenced:unboundIndex.parts.length},qualification:'重新核對原件、歷史快照、核定索引及精切引用；歷史分片雜湊沿用既有驗收，不代表本次逐檔重新讀取。文字匹配不授權身分綁定、刪除或替換。',operations:[]};
}
module.exports=Object.freeze({FORMAT,audit});
