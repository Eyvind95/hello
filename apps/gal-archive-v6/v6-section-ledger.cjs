'use strict';
// Exact five-section coverage plus separately authenticated multi-source research.
// No persistence, production writes or semantic promotion.
const crypto=require('node:crypto'),native=require('../gal-archive/chrome-extension/predecessor-chat-core.js'),research=require('./v6-research-groups.cjs');
const SECTIONS=Object.freeze(['pilotMessages','quizLogs','easterEggs','casinoLogs','realChatLogs','rejectedEvents']);
const check=(v,m)=>{if(!v)throw Error(m)},str=x=>typeof x==='string'&&!!x.trim(),hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),int=x=>Number.isSafeInteger(x)&&x>=0,hash=b=>crypto.createHash('sha256').update(b).digest('hex'),key=(...x)=>JSON.stringify(x),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function read(b,h){check(Buffer.isBuffer(b)&&hex(h)&&hash(b)===h,'候選或原件位元組雜湊不符');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}
function bagAdd(m,k){m.set(k,(m.get(k)||0)+1)}
function difference(a,b){let n=0;for(const [k,v] of a)n+=Math.max(0,v-(b.get(k)||0));return n}
function preview({sourceBytes,packBytes,ledgerBytes,approval}){
 check(approval?.accepted===true&&str(approval.reviewId)&&str(approval.manager)&&str(approval.chatId)&&int(approval.sourceCount)&&approval.sourceCount>0&&Array.isArray(approval.targets)&&approval.targets.length>0,'缺少獨立核定');
 const raw=read(sourceBytes,approval.sourceSha256),pack=read(packBytes,approval.packSha256),ledger=read(ledgerBytes,approval.ledgerSha256);
 native.validateRaw(raw);check(raw.status==='completed'&&raw.chatId===approval.chatId&&raw.count===approval.sourceCount,'原件身分或狀態不符');
 check(pack?.status==='preview-only'&&pack.canonical===false&&pack.importable===false&&Array.isArray(pack.packs)&&pack.packs.length===approval.targets.length&&ledger?.canonical===false&&ledger.importable===false&&ledger.sourceSha256===approval.sourceSha256&&Array.isArray(ledger.rows)&&ledger.rows.length===raw.count&&pack.task===ledger.task,'候選及覆蓋清冊不符');
 const approved=new Map();for(const t of approval.targets){const k=key(t.worldKey,t.cycleId);check(str(t.worldKey)&&str(t.cycleId)&&str(t.cycleTitle)&&!approved.has(k)&&t.counts&&Object.keys(t.counts).length===SECTIONS.length&&SECTIONS.every(s=>int(t.counts[s]))&&int(t.groupCount)&&t.groupCount===t.counts.easterEggs&&int(t.referenceCount),'目標核定不符');approved.set(k,t)}
 const expected=new Map(),actual=new Map(),expectedEgg=new Map(),actualEgg=new Map(),rowsSeen=new Set();
 const fragment=(f,hasText)=>{check(f&&int(f.index)&&f.index<raw.rows.length,'片段來源越界');const r=raw.rows[f.index];check(r.index===f.index&&r.id===f.sourceId&&r.identityBasis!=='unresolved-native-composite'&&typeof r.text==='string'&&Array.isArray(f.rangeUtf16)&&f.rangeUtf16.length===2&&Array.isArray(f.rangeCodePoint)&&f.rangeCodePoint.length===2,'片段來源身分不符');
 const [a,b]=f.rangeUtf16,split=i=>i>0&&i<r.text.length&&/[\uD800-\uDBFF]/.test(r.text[i-1])&&/[\uDC00-\uDFFF]/.test(r.text[i]);
 check(int(a)&&int(b)&&b>a&&b<=r.text.length&&!split(a)&&!split(b),'片段UTF16範圍不符');const text=r.text.slice(a,b);
 check(equal(f.rangeCodePoint,[[...r.text.slice(0,a)].length,[...r.text.slice(0,b)].length])&&hash(Buffer.from(text))===f.textSha256&&(!hasText||text===f.text),'片段原文或雙範圍雜湊不符');
 return {sourceKey:key(raw.chatId,approval.sourceSha256,r.id),chatId:raw.chatId,sourceSha256:approval.sourceSha256,sourceId:r.id,sourceIndex:r.index,role:r.role,rangeUtf16:[a,b],rangeCodePoint:f.rangeCodePoint.slice(),textSha256:f.textSha256,...(hasText?{text}:{})};};
 const fragmentKey=(target,section,f)=>key(target.worldKey,target.cycleId,section,f.sourceId,f.sourceIndex,...f.rangeUtf16,f.textSha256);
 let excluded=0,selected=0;for(const [i,l] of ledger.rows.entries()){const r=raw.rows[i],t=approved.get(key(l.worldKey,l.cycleId));check(l.index===i&&r.index===i&&l.sourceId===r.id&&!rowsSeen.has(l.sourceId)&&l.role===r.role&&l.sourceCreatedAt===r.sourceCreatedAt&&l.textSha256===hash(Buffer.from(r.text))&&l.utf16Length===r.text.length&&l.codePointLength===[...r.text].length&&l.attachmentReferences===r.attachments.length&&l.canonical===false&&l.importable===false&&l.needsFullTextReview===false&&l.semanticReviewStatus==='visible_text_reviewed'&&t&&l.cycleTitle===t.cycleTitle&&str(l.reviewNote)&&Array.isArray(l.fragments),'逐列覆蓋清冊或原件不符');rowsSeen.add(l.sourceId);
 const included=l.fragments.length>0;check(l.coverageDisposition===(included?'candidate_or_research_history':'reviewed_excluded_with_reason'),'覆蓋處置不符');included?selected++:excluded++;
 for(const f of l.fragments){check(SECTIONS.includes(f.section)&&str(f.reason),'覆蓋片段分類不符');const x=fragment({...f,index:i,sourceId:r.id},false);bagAdd(f.section==='easterEggs'?expectedEgg:expected,fragmentKey(t,f.section,x))}}
 const researchResult=research.preview({sourceBytes,packBytes,approval});const targets=[],seen=new Set(),counts=Object.fromEntries(SECTIONS.map(s=>[s,0]));let decisions=0;
 for(const p of pack.packs){const k=key(p.worldKey,p.cycleId),t=approved.get(k);check(t&&!seen.has(k)&&p.cycleTitle===t.cycleTitle&&p.manager===approval.manager&&p.chatId===raw.chatId&&p.sourceSha256===approval.sourceSha256&&p.canonical===false&&p.importable===false&&p.status==='preview-only','候選目標不符');seen.add(k);const target={worldKey:p.worldKey,cycleId:p.cycleId,cycleTitle:p.cycleTitle},out={target};
 for(const section of SECTIONS){check(Array.isArray(p[section])&&p[section].length===t.counts[section],'候選分類計數不符');counts[section]+=p[section].length;
 if(section==='easterEggs'){out[section]=researchResult.groups.filter(g=>g.target.worldKey===p.worldKey&&g.target.cycleId===p.cycleId);for(const g of out[section])for(const x of g.fragments)bagAdd(actualEgg,fragmentKey(target,section,x));continue}
 out[section]=p[section].map((r,ordinal)=>{check(r.canonical===false,'候選條目不可升格');const primary=fragment(r,true);let fragments,decision=null;
 if(section==='rejectedEvents'){check(r.status==='explicitly-rejected-visible-excerpt'&&str(r.title)&&str(r.note)&&r.decisionEvidence&&r.decisionSourceId===r.decisionEvidence.sourceId&&r.decisionText===r.decisionEvidence.text,'拒絕決策證據不符');decision=fragment(r.decisionEvidence,true);check(decision.role==='user','拒絕決策作者不符');fragments=[primary];decisions++}
 else{check(str(r.reviewNote)&&Array.isArray(r.evidenceFragments)&&r.evidenceFragments.length>0,'缺少普通分類證據');fragments=r.evidenceFragments.map(x=>fragment(x,true));check(equal(primary,fragments[0])&&fragments.every(x=>x.sourceId===primary.sourceId),'主片段或來源不符')}
 const local=new Set();for(const x of fragments){const fk=fragmentKey(target,section,x);check(!local.has(fk),'條目重複片段');local.add(fk);bagAdd(actual,fk)}
 return {entryId:'section:'+hash(Buffer.from(key(approval.packSha256,p.worldKey,p.cycleId,p.manager,section,ordinal))),ordinal,fragments,decision,originalEntry:structuredClone(r),canonical:false,importable:false};});
 }targets.push(out)}
 check(difference(actual,expected)===0&&difference(expected,actual)===0,'五分頁覆蓋清冊不一致');
 const eggExtra=difference(actualEgg,expectedEgg),eggMissing=difference(expectedEgg,actualEgg);check(approval.researchLedgerDifference?.extra===eggExtra&&approval.researchLedgerDifference?.missing===eggMissing,'研究群組與歷史清冊差異未核定');
 return {format:'gal-archive-v6-section-ledger-preview',version:1,status:'preview-only',reviewOnly:true,canonical:false,importable:false,manager:approval.manager,sourceSha256:approval.sourceSha256,packSha256:approval.packSha256,ledgerSha256:approval.ledgerSha256,targets,counts:{sections:counts,rows:raw.count,selected,excluded,ordinaryFragments:[...actual.values()].reduce((a,b)=>a+b,0),decisionReferences:decisions,researchGroups:researchResult.counts.groups,researchReferences:researchResult.counts.references},coverage:{status:'five-sections-exact-plus-research-groups',researchLedgerDifference:{extra:eggExtra,missing:eggMissing},qualification:'彩蛋研究群組與歷史清冊為不同閱讀單位，不宣稱全六類一對一覆蓋；不等於正式匯入'},reviewId:approval.reviewId};
}
module.exports=Object.freeze({SECTIONS,preview});
