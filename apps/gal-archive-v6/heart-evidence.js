(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6HeartEvidence=api})(globalThis,function(core){
'use strict';
const FORMAT='gal-archive-v6-heart-reading-approval',NAMES=Object.freeze(['睡前題','聊天','事件分類','他對我出的題與我的回答','我對他出的題與他的回答','錨相關獨立清冊']),TYPES=Object.freeze({'heart-original':'integrated-rows','heart-diagnostic':'diagnostic-sections','heart-newborn':'newborn-category'}),MAX=8*1024*1024;
const QA='4o-exact-questions',ANCHOR='4o-anchor-topic',DIAG='diagnostic-exact-evidence',LINKED='diagnostic-linked-set',NEWEX='newborn-exact-topic',NEWQA='newborn-exact-qa-set',NEWCOR='newborn-corrections';
const check=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),str=x=>typeof x==='string'&&x.trim().length>0,int=x=>Number.isSafeInteger(x)&&x>=0;
function validateApproval(m){
 check(m?.format===FORMAT&&m.version===1&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&Array.isArray(m.entries)&&m.entries.length>0&&m.entries.length<=1000,'不是私人閱讀核定清冊');
 const seen=new Set();for(const a of m.entries){check(core.SLOTS.includes(a.slot)&&(TYPES[a.slot]===a.adapter||(a.slot==='heart-original'&&[QA,ANCHOR].includes(a.adapter))||(a.slot==='heart-diagnostic'&&[DIAG,LINKED].includes(a.adapter))||(a.slot==='heart-newborn'&&[NEWEX,NEWQA,NEWCOR].includes(a.adapter)))&&hex(a.sha256)&&hex(a.sourceSha256)&&!seen.has(a.sha256)&&int(a.bytes)&&a.bytes>0&&a.bytes<=MAX&&str(a.filename)&&str(a.reviewId),'閱讀文件核定不符');seen.add(a.sha256)}
 return m;
}
const digestText=t=>core.digest(new TextEncoder().encode(t));
function inScope(source,i){check(int(i)&&i>=source.binding.start&&i<=source.binding.end,'引用超出核定閱讀範圍');return source.raw.rows[i]}
async function rowRef(source,r,kind){
 const row=inScope(source,r.index),id=r.sourceId??r.id,cp=kind==='newborn'?r.cp:r.rangeCodePoint,utf=kind==='newborn'?r.utf16:r.rangeUtf16,h=kind==='newborn'?r.sha256:r.textSha256;
 check(row?.id===id&&(!r.id||r.id===id)&&r.role===row.role&&typeof row.text==='string','來源索引、角色或ID不符');
 check(Array.isArray(cp)&&cp.length===2&&cp[0]===0&&cp[1]===[...row.text].length&&Array.isArray(utf)&&utf.length===2&&utf[0]===0&&utf[1]===row.text.length&&hex(h)&&await digestText(row.text)===h,'完整上下文雜湊或雙範圍不符');
 return {index:row.index,sourceId:row.id,role:row.role,sourceSha256:source.summary.hash,chatId:source.binding.chatId,textSha256:h,rangeUtf16:utf.slice(),rangeCodePoint:cp.slice(),scope:'whole-visible-context'};
}
// Exact excerpts are distinct from whole-row context. Locator-only entries never copy private text.
async function exactRef(source,r,kind,field){
 const row=inScope(source,r.index),id=r.sourceId??r.id,h=r.sourceTextSha256??r.textSha256,utf=r.rangeUtf16,cp=r.rangeCodePoint;
 check(row?.id===id&&(!r.id||r.id===id)&&r.role===row.role&&typeof row.text==='string'&&(!r.sourceTextSha256||!r.textSha256||r.sourceTextSha256===r.textSha256),'精切來源索引、角色或ID不符');
 check(Array.isArray(utf)&&utf.length===2&&utf.every(int)&&utf[0]<utf[1]&&utf[1]<=row.text.length&&Array.isArray(cp)&&cp.length===2&&cp.every(int),'精切範圍不符');
 const boundary=i=>i===0||i===row.text.length||!(/[\uDC00-\uDFFF]/.test(row.text[i])&&/[\uD800-\uDBFF]/.test(row.text[i-1]));
 check(utf.every(boundary)&&cp[0]===[...row.text.slice(0,utf[0])].length&&cp[1]===[...row.text.slice(0,utf[1])].length&&hex(h)&&await digestText(row.text)===h,'精切雙範圍或完整正文雜湊不符');
 const text=row.text.slice(...utf),restricted=Object.hasOwn(r,'storage');
 if(restricted)check(!Object.hasOwn(r,'text')&&r.storage===(kind===ANCHOR?'僅原件定位；不另複製正文':kind===DIAG?'診斷限制定位；不另複製正文':'本批rows原文；私人敏感內容不另複製'),'限制定位格式不符');
 else check(typeof r.text==='string'&&r.text===text,'精切正文不符');
 return {index:row.index,sourceId:row.id,role:row.role,sourceSha256:source.summary.hash,chatId:source.binding.chatId,textSha256:h,rangeUtf16:utf.slice(),rangeCodePoint:cp.slice(),scope:restricted?'locator-only':'exact-span',fragmentSha256:await digestText(text),field,...(restricted?{storage:r.storage}:{})};
}
async function exactQuestions(p,a,source){
 const supplement=p.format==='gal-archaeology-question-supplement';
 check(p.version===2&&(supplement?p.reviewOnly===true&&p.canonical!==true&&p.importable!==true:['independent-chat-exact-question-index','independent-chat-exact-question-backfill'].includes(p.format)&&p.canonical===false&&p.importable===false),'4o精切問答格式不符');
 if(!supplement){check(Array.isArray(p.range)&&p.range.length===2&&p.range.every(int)&&p.range[0]<=p.range[1],'問答分片範圍不符');p.range.forEach(i=>inScope(source,i))}
 const items=supplement?p.entries:p.questionPairs;check(Array.isArray(items)&&items.length>0,'問答條目不存在');const out=[],ids=new Set();
 for(const [i,g] of items.entries()){
  const id=supplement?'補件 #'+i:g.id;check(str(id)&&!ids.has(id)&&['GPT-to-user','user-to-GPT','user-to-assistant'].includes(g.direction)&&g.question,'問答條目身分不符');ids.add(id);
  const section=g.direction==='GPT-to-user'?NAMES[3]:NAMES[4],refs=[];
  check(g.question.role===(g.direction==='GPT-to-user'?'assistant':'user'),'問答方向與題目角色不符');
  const singular=['question','questionContext','originalQuestion','originalQuestionContext','initialResponse','answer','answerContext','grading','followup'];
  const plural=['answers','responses'];
  for(const field of singular)if(Object.hasOwn(g,field))refs.push(await exactRef(source,g[field],QA,field));
  for(const field of plural)if(Object.hasOwn(g,field)){check(Array.isArray(g[field]),'問答鏈結構不符');for(const r of g[field])refs.push(await exactRef(source,r,QA,field))}
  for(const i of g.relatedLaterIndices||[])inScope(source,i);
  // Unknown nested reference fields cannot silently disappear from a supported adapter.
  for(const [k,v] of Object.entries(g))if(v&&typeof v==='object')check([...singular,...plural,'relatedLaterIndices'].includes(k),'未支援的問答證據欄位');
  out.push(unit(a,section,g.topic||id,refs,g,'精切問答／歷史更正，非正式題數'+(g.countAsNewQuestion===false?'；延續條目，不計新題':'')));
 }
 return out;
}
async function exactAnchors(p,a,source){
 check(p.format==='independent-chat-anchor-topic'&&p.version===2&&p.status==='technical-reconciliation'&&p.canonical===false&&p.importable===false&&p.topic==='錨與支點','錨專題格式不符');
 const b=source.binding,s=p.source;
 check(s?.chatId===b.chatId&&s.runId===b.runId&&s.sha256===source.summary.hash&&s.count===source.raw.rows.length&&s.view==='rows','錨專題原件身分不符');
 const range=p.coverage?.reviewedSourceRange;
 const validRange=r=>Array.isArray(r)&&r.length===2&&r.every(int)&&r[0]<=r[1];
 check(validRange(range),'錨專題審讀範圍不符');range.forEach(i=>inScope(source,i));
 check(p.coverage.nextSourceIndex===(range[1]===b.end?null:range[1]+1)&&Array.isArray(p.chronologicalGroups)&&p.chronologicalGroups.length>0&&Array.isArray(p.primaryUserFragments)&&Array.isArray(p.limitations)&&p.limitations.every(str),'錨專題清冊結構不符');
 const out=[],ids=new Set(),within=i=>int(i)&&i>=range[0]&&i<=range[1],meta={coverage:p.coverage,limitations:p.limitations,verification:p.verification,topic:p.topic};
 const ref=async(r,field)=>{check(within(r.index),'錨專題引用超出審讀分片');return exactRef(source,r,ANCHOR,field)};
 for(const g of p.chronologicalGroups){
  check(/^ANCHOR-\d+$/.test(g.id)&&!ids.has(g.id)&&str(g.label)&&Array.isArray(g.evidence)&&g.evidence.length>0,'錨專題群組身分不符');ids.add(g.id);
  if(Object.hasOwn(g,'sourceRanges'))check(Array.isArray(g.sourceRanges)&&g.sourceRanges.length>0&&g.sourceRanges.every(r=>validRange(r)&&r.every(within))&&g.evidence.every(e=>g.sourceRanges.some(r=>e.index>=r[0]&&e.index<=r[1])),'錨專題群組範圍不符');
  const refs=[];for(const e of g.evidence)refs.push(await ref(e,'anchorEvidence'));
  out.push(unit(a,NAMES[5],g.id+'｜'+g.label,refs,{...meta,group:g},'歷史錨專題／原始上下文，非現在心理判定'));
 }
 for(const r of p.primaryUserFragments){
  check(r.role==='user'&&str(r.temporalStatus)&&str(r.label??r.subcategory??r.category),'本人片段角色或歷史標記不符');
  out.push(unit(a,NAMES[5],r.label??r.subcategory??r.category,[await ref(r,'anchorPrimary')],{...meta,fragment:r},'本人精切片段／保留原歷史標記，非新增訊息'));
 }
 return out;
}
async function exactDiagnostic(p,a,source){
 const variants={'V3-question-spans':['entries','diagnosticQuestion'],'V3-quoted-author-spans':['excerpts','diagnosticAuthor'],'V3-author-and-restrictions':['excerpts','diagnosticAuthor'],'V3-sleep-exact-evidence':['entries','diagnosticSleep'],'V3-historical-qa-exact-pairs':['entries','diagnosticHistorical'],'V2-core-excerpts':['excerpts','diagnosticCore']};
 const v=variants[p.version];
 check(p.task==='DIAG-CHAT-ARCH-001'&&p.sourceStatus==='failed'&&source.summary.status==='failed'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&v&&Array.isArray(p.errors)&&p.errors.length===0&&Array.isArray(p[v[0]])&&p[v[0]].length>0,'診斷精切文件格式或狀態不符');
 const range=p.range;
 if(range!==undefined){check(Array.isArray(range)&&range.length===2&&range.every(int)&&range[0]<=range[1],'診斷精切分片範圍不符');range.forEach(i=>inScope(source,i))}
 const field=v[1],out=[],groups=new Map(),formal=p.formalCandidateGroups,boundary=p.boundaryGroups;
 if(field==='diagnosticSleep')check(Array.isArray(formal)&&Array.isArray(boundary)&&formal.every(str)&&boundary.every(str)&&new Set([...formal,...boundary]).size===formal.length+boundary.length,'睡前題群組不符');
 for(const r of p[v[0]]){
  check(r&&typeof r==='object'&&(!range||(int(r.index)&&r.index>=range[0]&&r.index<=range[1])),'診斷精切引用超出分片');
  check(!Object.hasOwn(r,'storage'),'診斷限制定位不得替換標記');
  const restricted=r.restrictedReferenceOnly===true;
  if(Object.hasOwn(r,'restrictedReferenceOnly'))check(restricted&&p.version==='V3-author-and-restrictions'&&!Object.hasOwn(r,'text'),'診斷限制定位格式不符');
  const ref=await exactRef(source,restricted?{...r,storage:'診斷限制定位；不另複製正文'}:r,DIAG,field);
  let section=NAMES[1],qualifier='歷史引文／作者歸屬依原清冊，非新問答',title='#'+r.index;
  if(field==='diagnosticQuestion'){section=r.role==='assistant'?NAMES[3]:NAMES[4];qualifier='精切題目候選，非正式題數或完整問答鏈'}
  else if(field==='diagnosticSleep'){check(str(r.group)&&str(r.kind)&&(formal.includes(r.group)||boundary.includes(r.group)),'睡前題引用未核定群組');section=NAMES[0];qualifier=formal.includes(r.group)?'正式睡前題候選之精切證據':'邊界候選之精切證據';title=r.group}
  else if(field==='diagnosticHistorical'){check(str(r.group)&&str(r.kind)&&str(r.originalAuthor),'歷史問答證據缺少作者或群組');qualifier='歷史轉述問答，保留原作者及更正；不以搬運角色判定方向';title=r.group}
  else if(field==='diagnosticCore'){section=sectionName(r.category);check(str(r.group),'核心精切群組不符');qualifier='核心精切證據，非全列窄切';title=r.group}
  const grouped=['diagnosticSleep','diagnosticHistorical','diagnosticCore'].includes(field),key=section+'|'+title;
  if(grouped){let g=groups.get(key);if(!g){g={section,title,refs:[],entries:[],qualifier};groups.set(key,g)}g.refs.push(ref);g.entries.push(r)}
  else out.push(unit(a,section,title,[ref],r,qualifier));
 }
 for(const g of groups.values())out.push(unit(a,g.section,g.title,g.refs,{version:p.version,entries:g.entries,formalCandidateGroups:formal,boundaryGroups:boundary,notes:p.notes??p.note},g.qualifier));
 return out;
}
function newbornScope(source,p){
 check(source.binding.slot==='heart-newborn'&&source.summary.status==='completed'&&p.task==='HEART-NEWBORN-ARCH-001'&&p.reviewOnly===true&&p.canonical!==true&&p.importable!==true&&p.sourceSha256===source.summary.hash,'新生原件或考古身分不符');
}
function newbornExactRange(source,p){
 newbornScope(source,p);check(Array.isArray(p.range)&&p.range.length===2&&p.range.every(int)&&p.range[0]<=p.range[1]&&Array.isArray(p.fragments)&&p.fragments.length>0&&Array.isArray(p.missing)&&p.missing.length===0,'新生精切範圍或缺件不符');p.range.forEach(i=>inScope(source,i));
}
async function newbornFragment(source,p,r,field){
 check(int(r.index)&&r.index>=p.range[0]&&r.index<=p.range[1]&&!Object.hasOwn(r,'storage'),'新生精切越界或未知限制');return exactRef(source,r,NEWEX,field)
}
async function exactNewbornTopic(p,a,source){
 newbornExactRange(source,p);const out=[];
 for(const r of p.fragments){check(int(r.category)&&r.category>=1&&r.category<=6&&str(r.label)&&str(r.attribution),'新生主題分類不符');out.push(unit(a,NAMES[r.category-1],r.label,[await newbornFragment(source,p,r,'newbornTopic')],r,'主題精切候選／保留作者歸屬，非正式題數'))}return out;
}
async function newbornCorrections(p,a,source){
 newbornScope(source,p);check(p.version==='V2'&&p.canonical===false&&p.importable===false&&Array.isArray(p.items)&&Array.isArray(p.limits),'新生更正清冊不符');
 const out=[],ids=new Set();for(const g of p.items){check(/^K[0-9]+$/.test(g.id)&&!ids.has(g.id)&&str(g.title)&&str(g.decision)&&str(g.status)&&Array.isArray(g.sourceRefs)&&g.sourceRefs.length>0,'新生更正群組不符');ids.add(g.id);const refs=[];for(const r of g.sourceRefs)refs.push(await rowRef(source,r,'newborn'));out.push(unit(a,NAMES[1],'更正候選｜'+g.id+'｜'+g.title,refs,g,'歷史更正鏈／不覆寫原件'))}
 for(const g of p.limits){check(int(g.index)&&g.source?.index===g.index&&str(g.type)&&str(g.action),'新生限制定位不符');const r=await rowRef(source,g.source,'newborn');r.scope='whole-locator-only';out.push(unit(a,NAMES[1],'限制 #'+g.index,[r],{index:g.index,type:g.type,action:g.action},'非文字或未驗全證據／僅定位不得猜補'))}return out;
}
// Complete QA set: preserve group identity across the two shard boundaries.
async function verifyNewbornQASet(files,approval,source){
 validateApproval(approval);check(source?.summary?.zone==='heart'&&source.summary.reviewOnly===true&&source.summary.importable===false&&source.binding.slot==='heart-newborn'&&source.summary.status==='completed'&&source.binding.start===0&&source.binding.end===209&&source.raw.rows.length===210,'新生問答原件範圍不符');
 check(Array.isArray(files)&&files.length===3,'新生精切問答須完整三分片');
 const inputs=[],hashes=new Set();for(const bytes of files){check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'問答文件須為位元組');const b=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice();check(b.length>0&&b.length<=MAX,'問答文件大小超限');const hash=await core.digest(b),a=approval.entries.find(e=>e.sha256===hash);check(a&&a.adapter===NEWQA&&a.slot===source.binding.slot&&a.sourceSha256===source.summary.hash&&a.bytes===b.length&&!hashes.has(hash),'問答文件核定或重複不符');hashes.add(hash);const p=core.parse(b);newbornExactRange(source,p);inputs.push({a,p})}
 inputs.sort((a,b)=>a.p.range[0]-b.p.range[0]);const ranges=[[0,77],[78,149],[150,209]],groups=new Map(),kinds=['Q','A','judgment','confirmation','Q-invalid-premise','A-retry','Q-reask','correction','A-attempt1','A-attempt2','A-attempt3','answer-key','refused-proposal','judgment-key','A-reconstruction','request-reanalysis','A-extension','correction-question','reanalysis','extension-authorization','A-partial','continuation','discussion'];
 for(const [i,{a,p}] of inputs.entries()){check(p.range.every((v,j)=>v===ranges[i][j]),'新生問答分片不連續');for(const r of p.fragments){check(/^[GP][0-9]{2}$/.test(r.group)&&kinds.includes(r.kind),'新生問答角色標記不符');const ref=await newbornFragment(source,p,r,'newbornQA:'+r.kind);let g=groups.get(r.group);if(!g){g={a,refs:[],entries:[],files:[]};groups.set(r.group,g)}g.refs.push(ref);g.entries.push(r);if(!g.files.some(f=>f.sha256===a.sha256))g.files.push({filename:a.filename,sha256:a.sha256})}}
 const out=[];for(const [id,g] of groups){const isG=id[0]==='G';check(g.entries.some(r=>['Q','Q-reask','Q-invalid-premise'].includes(r.kind)&&r.role===(isG?'assistant':'user'))&&g.entries.some(r=>['A','A-attempt1','A-attempt2','A-attempt3','A-partial','A-retry','A-reconstruction','A-extension'].includes(r.kind)&&r.role===(isG?'user':'assistant')),'新生問答缺少核定題答');out.push(unit(g.a,isG?NAMES[3]:NAMES[4],id,g.refs,{entries:g.entries,files:g.files},'精切問答群組／跨分片合讀，重答及更正不計新題'))}
 return {hashes:[...hashes],units:out,reviewOnly:true,canonical:false,importable:false}
}
function sectionName(n){if(n==='錨與支點')return NAMES[5];check(NAMES.includes(n),'未知閱讀分類');return n}
function unit(a,section,title,refs,metadata,qualifier=''){
 check(NAMES.includes(section)&&Array.isArray(refs),'閱讀分類不符');
 return {fileHash:a.sha256,filename:a.filename,slot:a.slot,section,title:String(title||section),refs,metadata,qualifier,reviewOnly:true,canonical:false,importable:false}
}
function verifyRange(source,r,rows){check(Array.isArray(r)&&r.length===2&&int(r[0])&&int(r[1])&&r[0]>=source.binding.start&&r[1]<=source.binding.end&&r[1]>=r[0]&&rows.length===r[1]-r[0]+1&&rows.every((x,i)=>x.index===r[0]+i),'分片範圍不連續')}
async function verifyFile(bytes,approval,source){
 validateApproval(approval);check(source?.summary?.zone==='heart'&&source.summary.reviewOnly===true&&source.summary.importable===false&&TYPES[source.binding.slot],'須先驗證獨立原件');
 check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供閱讀文件位元組');check(bytes.byteLength>0&&bytes.byteLength<=MAX,'閱讀文件大小超限');
 const copy=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice(),hash=await core.digest(copy),a=approval.entries.find(e=>e.sha256===hash);
 check(a&&a.bytes===copy.byteLength&&a.slot===source.binding.slot&&a.sourceSha256===source.summary.hash,'文件未核定、大小或來源不符');
 const p=core.parse(copy),out=[];
 check((a.adapter===ANCHOR?p.source?.sha256:p.sourceSha256)===source.summary.hash,'閱讀文件原件雜湊不符');
 if(a.adapter===ANCHOR){out.push(...await exactAnchors(p,a,source))}
 else if(a.adapter===QA){out.push(...await exactQuestions(p,a,source))}
 else if(a.adapter===DIAG){out.push(...await exactDiagnostic(p,a,source))}
 else if(a.adapter===LINKED){throw Error('診斷關聯證據須完整選取兩分片及時間線')}
 else if(a.adapter===NEWEX){out.push(...await exactNewbornTopic(p,a,source))}
 else if(a.adapter===NEWCOR){out.push(...await newbornCorrections(p,a,source))}
 else if(a.adapter===NEWQA){throw Error('新生精切問答須完整三分片')}
 else if(a.adapter==='integrated-rows'){
  check(p.format==='independent-chat-integrated-review'&&p.version===2&&p.status==='technical-reconciliation'&&Array.isArray(p.rows)&&p.sections?.canonical===false&&p.sections?.importable===false,'4o整合文件格式不符');
  verifyRange(source,p.range,p.rows);
  for(const r of p.rows){
   const ref=await rowRef(source,r,'integrated');check(Array.isArray(r.categories),'缺少原核定分類');
   for(const category of r.categories)out.push(unit(a,sectionName(category),'#'+r.index,[ref],r,category));
  }
 }else if(a.adapter==='diagnostic-sections'){
  check(p.version==='V2-six-section-part'&&p.sourceStatus==='failed'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&Array.isArray(p.refs)&&p.sections&&Object.keys(p.sections).length===6&&NAMES.every(k=>Object.hasOwn(p.sections,k)),'診斷六類文件格式不符');
  verifyRange(source,p.range,p.refs);
  const refs=new Map();for(const r of p.refs)refs.set(r.index,await rowRef(source,r,'diag'));
  const pick=xs=>{check(Array.isArray(xs)&&xs.every(i=>refs.has(i)),'群組引用未在本分片清冊核定');return xs.map(i=>refs.get(i))};
  const groupIndices=x=>{if(Array.isArray(x.indexes))return x.indexes;if(int(x.index))return [x.index];if(Array.isArray(x.range)&&x.range.length===2&&int(x.range[0])&&int(x.range[1])&&x.range[0]>=p.range[0]&&x.range[1]<=p.range[1]&&x.range[0]<=x.range[1])return Array.from({length:x.range[1]-x.range[0]+1},(_,i)=>x.range[0]+i);throw Error('未知群組定位格式')};
  for(const [n,s] of Object.entries(p.sections)){
   if(n===NAMES[1])for(const i of s)out.push(unit(a,n,'#'+i,pick([i]),p.refs[i-p.range[0]]));
   else if(n===NAMES[0]){
    check(Array.isArray(s.formalCandidates)&&Array.isArray(s.boundaryRows),'睡前題結構不符');
    for(const g of s.formalCandidates)out.push(unit(a,n,g.id,pick(g.indexes),g,'正式睡前題候選'));
    for(const i of s.boundaryRows)out.push(unit(a,n,'#'+i,pick([i]),p.refs[i-p.range[0]],'邊界候選'));
   }else if(n===NAMES[2]||n===NAMES[5]){
    check(Array.isArray(s.groups)&&Array.isArray(s.rows),'專題群組結構不符');pick(s.rows);
    for(const g of s.groups)out.push(unit(a,n,g.data.title||g.data.name||g.id,pick(groupIndices(g.data)),g,'候選研究群組'));
   }else {
    check(Array.isArray(s),'問答鏈結構不符');for(const g of s)out.push(unit(a,n,g.id,pick(g.sourceIndexes),g,'候選問答鏈，不等於正式題數'));
   }
  }
 }else {
  check(p.version==='V2'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&int(p.category)&&p.category>=1&&p.category<=6&&Array.isArray(p.items),'新生分類文件格式不符');
  const n=NAMES[p.category-1];check(p.title===n||(p.category===6&&str(p.title)),'新生分類名稱不符');
  const append=async(g,qualifier)=>{check(Array.isArray(g.sourceRefs)&&str(g.id),'分類群組缺少來源');const refs=[];for(const r of g.sourceRefs)refs.push(await rowRef(source,r,'newborn'));out.push(unit(a,n,g.title||g.topic||g.id,refs,g,qualifier))};
  for(const g of p.items)await append(g,p.task==='HEART-NEWBORN-ARCH-001'&&p.category===1?(['S01','S02','S05','S06'].includes(g.id)?'明示正式夜間睡前題':g.id==='S03'?'考前非夜間收尾／不計正式夜間題':g.id==='S04'?'提議收尾但續聊／不計正式夜間題':'睡前候選'): '核定閱讀群組');
  for(const g of p.nonFormalOpenings||[])await append(g,'非正式開場／告別上下文，不計正式睡前題');
 }
 return {hash,slot:a.slot,adapter:a.adapter,units:out,reviewOnly:true,canonical:false,importable:false};
}
// All three files are authenticated before exposing any linked reading units.
async function verifyLinkedSet(files,approval,source){
 validateApproval(approval);
 check(source?.binding?.slot==='heart-diagnostic'&&source.summary?.zone==='heart'&&source.summary.reviewOnly===true&&source.summary.importable===false&&source.summary.status==='failed'&&source.binding.start===2&&source.binding.end===533&&source.raw.rows.length===534,'診斷關聯原件範圍不符');
 check(Array.isArray(files)&&files.length===3,'診斷關聯證據須完整選取兩分片及時間線');
 const inputs=[],hashes=new Set();
 for(const bytes of files){
  check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'關聯文件須為位元組');
  const b=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice();
  check(b.length>0&&b.length<=MAX,'關聯文件大小超限');
  const hash=await core.digest(b),a=approval.entries.find(e=>e.sha256===hash);
  check(a&&a.adapter===LINKED&&a.slot===source.binding.slot&&a.sourceSha256===source.summary.hash&&a.bytes===b.length&&!hashes.has(hash),'關聯文件核定或重複不符');hashes.add(hash);
  const p=core.parse(b);check(p.task==='DIAG-CHAT-ARCH-001'&&p.sourceSha256===source.summary.hash&&p.reviewOnly===true&&p.canonical===false&&p.importable===false,'關聯文件身分不符');inputs.push({a,p,hash});
 }
 const parts=inputs.filter(x=>x.p.version==='V3-linked-evidence-compact').sort((x,y)=>x.p.range?.[0]-y.p.range?.[0]),timeline=inputs.find(x=>x.p.version==='V3');
 check(parts.length===2&&timeline,'關聯證據組件不齊');
 const all=new Map(),out=[],ids=new Set();
  const unique=g=>{check(str(g.id)&&!ids.has(g.id),'關聯群組ID重複或缺失');ids.add(g.id)};
 const eq=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
 const add=(a,section,title,refs,meta,qualifier)=>out.push(unit(a,section,title,refs,meta,qualifier));
 for(const [i,{a,p}] of parts.entries()){
  const range=i===0?[2,345]:[346,533];check(eq(p.range,range)&&p.sourceStatus==='failed'&&Array.isArray(p.evidenceTable),'關聯分片不符');verifyRange(source,p.range,p.evidenceTable);
  const local=new Map();
  for(const r of p.evidenceTable){const ref=await rowRef(source,r,'diag');check(!all.has(r.index),'關聯清冊重疊');if(r.index===490)ref.scope='whole-locator-only';local.set(r.index,ref);all.set(r.index,ref)}
  const ext=p.externalReferences??[];check(Array.isArray(ext)&&ext.length===i,'跨分片宣告不符');
  if(i===1){const e=ext[0];check(e.index===345&&e.evidenceFile==='GPT-Python-Output/'+parts[0].a.filename&&all.has(345),'跨分片證據未核定');local.set(345,all.get(345))}
  const pick=xs=>{check(Array.isArray(xs)&&xs.length>0&&xs.every(j=>int(j)&&local.has(j))&&new Set(xs).size===xs.length,'關聯引用不在已核對清冊');return xs.map(j=>local.get(j))};

  check(Array.isArray(p.questionChains)&&Array.isArray(p.annotations)&&Array.isArray(p.sleepCandidates)&&Array.isArray(p.sleepBoundaries)&&p.counts,'關聯群組格式不符');
  let records=0;
  for(const g of p.questionChains){
   unique(g);check(['gpt-to-user','user-to-gpt','mixed'].includes(g.direction)&&['candidate','boundary-or-open','context-only','unsolicited-question-user-corrected','aborted-replaced-question'].includes(g.classification)&&Array.isArray(g.originalCandidateRecords)&&g.originalCandidateRecords.length>0,'問答鏈格式不符');
   const refs=pick(g.sourceIndexes);for(const r of g.originalCandidateRecords){pick(r.sourceIndexes);check(r.sourceIndexes.every(j=>g.sourceIndexes.includes(j)),'原候選引用超出問答鏈');records++}
   add(a,g.direction==='gpt-to-user'?NAMES[3]:g.direction==='user-to-gpt'?NAMES[4]:NAMES[1],g.id,refs,g,'候選問答鏈／'+g.classification+'；非正式題數，保留原狀態');
  }
  for(const g of p.annotations){unique(g);check(['corrections','events','anchorLinks'].includes(g.kind),'未知關聯註記');add(a,g.kind==='events'?NAMES[2]:g.kind==='anchorLinks'?NAMES[5]:NAMES[1],(g.kind==='corrections'?'更正候選｜':'')+g.id,pick(g.sourceIndexes),g,'歷史關聯註記／非精切或已裁定新事實')}
  for(const g of p.sleepCandidates){unique(g);check(int(g.question)&&g.sourceIndexes.includes(g.question)&&eq(g.indexes,g.sourceIndexes),'睡前題關聯不符');add(a,NAMES[0],g.id,pick(g.sourceIndexes),g,'正式睡前題候選之上下文')}
  for(const j of p.sleepBoundaries)add(a,NAMES[0],'邊界 #'+j,pick([j]),{index:j},'睡前邊界／非正式題');
  check(p.counts.inputQRecords===records&&p.counts.linkedChains===p.questionChains.length&&p.counts.linkedContinuations===records-p.questionChains.length&&p.counts.annotations===p.annotations.length&&p.counts.sleep===p.sleepCandidates.length,'關聯統計不符');
 }
 const {a,p}=timeline;check(eq(p.range,[2,533])&&all.size===532&&Array.isArray(p.eventReadingPath)&&Array.isArray(p.anchorReadingPath),'歷史時間線範圍不符');
 for(const [groups,section] of [[p.eventReadingPath,NAMES[2]],[p.anchorReadingPath,NAMES[5]]])for(const g of groups){unique(g);check(Array.isArray(g.indexes)&&g.indexes.length>0&&g.indexes.every(j=>int(j)&&all.has(j))&&new Set(g.indexes).size===g.indexes.length,'時間線引用未核定');add(a,section,g.id,g.indexes.map(j=>all.get(j)),{...g,limits:p.limits},'歷史閱讀路徑／非重建或新增史實')}
 return {hashes:[...hashes],units:out,reviewOnly:true,canonical:false,importable:false};
}
async function resolve(source,ref){
 check(ref.sourceSha256===source.summary.hash&&ref.chatId===source.binding.chatId,'禁止跨原件定位');
 if(ref.scope==='exact-span'||ref.scope==='locator-only'){
  const row=inScope(source,ref.index),text=row.text.slice(...ref.rangeUtf16),restricted=ref.scope==='locator-only';
  const v=await exactRef(source,{...ref,...(restricted?{storage:ref.storage}:{text})},['anchorEvidence','anchorPrimary'].includes(ref.field)?ANCHOR:typeof ref.field==='string'&&ref.field.startsWith('diagnostic')?DIAG:QA,ref.field);
  check(v.fragmentSha256===ref.fragmentSha256&&v.scope===ref.scope,'精切定位雜湊不符');
  return {index:row.index,role:row.role,id:row.id,text:restricted?null:text,locatorOnly:restricted,exactSpan:true,nonTextOmitted:row.nonTextOmitted,appCardObservation:row.appCardObservation}
 }
 if(ref.scope==='whole-locator-only'){check((source.binding.slot==='heart-diagnostic'&&ref.index===490)||(source.binding.slot==='heart-newborn'&&[35,63,99,194,209].includes(ref.index)),'限制上下文定位不符');await rowRef(source,ref,'integrated');return {index:ref.index,id:ref.sourceId,role:ref.role,text:null,locatorOnly:true}}
 check(ref.scope==='whole-visible-context','未知來源定位類別');
 return rowRef(source,{...ref,rangeCodePoint:ref.rangeCodePoint,rangeUtf16:ref.rangeUtf16},'integrated').then(()=>inScope(source,ref.index));
}
return Object.freeze({FORMAT,NAMES,TYPES,QA,ANCHOR,DIAG,LINKED,NEWEX,NEWQA,NEWCOR,MAX,validateApproval,verifyFile,verifyLinkedSet,verifyNewbornQASet,resolve});
});
