(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6Candidates=api})(globalThis,function(core){
'use strict';
const FORMAT='gal-archive-v6-candidate-approval',BACKUP='gal-archive-v6-candidate-backup',MAX=64*1024*1024,BACKUP_MAX=128*1024*1024,APPROVAL_LIMIT=20000;
const routes=Object.freeze({'reviewed-spans':Object.freeze(['cycles','cycle-archaeology','gal-archive-v6-reviewed-spans-preview']),'section-ledger':Object.freeze(['cycles','cycle-archaeology','gal-archive-v6-section-ledger-preview']),archaeology:Object.freeze(['cycles','cycle-archaeology','gal-predecessor-archaeology-preview-result']),joint:Object.freeze(['cycles','joint-research','gal-predecessor-joint-preview-result']),'research-groups':Object.freeze(['cycles','cycle-archaeology','gal-archive-v6-research-groups-preview']),heritage:Object.freeze(['predecessors','unbound-heritage',null]),unbound:Object.freeze(['predecessors','unbound-heritage','gal-predecessor-unbound-evidence-preview'])});
const check=(v,m)=>{if(!v)throw Error(m)},obj=x=>x&&typeof x==='object'&&!Array.isArray(x),str=x=>typeof x==='string'&&x.trim().length>0,hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),exact=(o,ks)=>obj(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
function route(mode){check(Object.hasOwn(routes,mode),'不允許保存此種預覽');return routes[mode]}
function validateApproval(m){
 check(exact(m,['format','version','reviewOnly','canonical','importable','entries'])&&m.format===FORMAT&&m.version===1&&m.reviewOnly===true&&m.canonical===false&&m.importable===false&&Array.isArray(m.entries)&&m.entries.length<=APPROVAL_LIMIT,'候選核定清冊格式不符');
 const seen=new Set();for(const r of m.entries){check(exact(r,['sha256','bytes','mode','zone','reviewId','label'])&&hex(r.sha256)&&!seen.has(r.sha256)&&Number.isSafeInteger(r.bytes)&&r.bytes>0&&r.bytes<=MAX&&str(r.reviewId)&&r.reviewId.length<=256&&str(r.label)&&r.label.length<=200&&route(r.mode)[0]===r.zone,'候選核定身分、大小或館區不符');seen.add(r.sha256)}
 return m;
}
function encode(bytes){const a=bytes instanceof ArrayBuffer?new Uint8Array(bytes):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)}
function decode(s){check(typeof s==='string'&&s.length<=Math.ceil(MAX/3)*4,'候選編碼過大');const v=atob(s),a=new Uint8Array(v.length);for(let i=0;i<v.length;i++)a[i]=v.charCodeAt(i);check(encode(a)===s,'非標準候選編碼');return a}
const sections=Object.freeze(['pilotMessages','quizLogs','easterEggs','casinoLogs','realChatLogs','rejectedEvents']);
function sectionLedger(r,visibleOnly=false){
 const nat=n=>Number.isSafeInteger(n)&&n>=0, pair=a=>Array.isArray(a)&&a.length===2&&a.every(nat)&&a[1]>a[0], counts=Object.fromEntries(sections.map(s=>[s,0])),ids=new Set(),targets=new Set(),diff=r.coverage?.researchLedgerDifference;
 check(r.version===1&&r.reviewOnly===true&&str(r.manager)&&str(r.reviewId)&&hex(r.sourceSha256)&&hex(r.packSha256)&&hex(r.ledgerSha256)&&r.coverage?.status===(visibleOnly?'verified-visible-fragments-only':'five-sections-exact-plus-research-groups')&&str(r.coverage.qualification)&&(visibleOnly||nat(diff?.extra)&&nat(diff?.missing))&&Array.isArray(r.targets)&&r.targets.length>0,'分頁整合覆蓋或核定不符');
 let ordinaryFragments=0,decisionReferences=0,researchGroups=0,researchReferences=0;const boundChats=new Set();
 function ref(f){check(obj(f)&&str(f.chatId)&&str(f.sourceId)&&f.sourceSha256===r.sourceSha256&&nat(f.sourceIndex)&&f.sourceIndex<r.counts.rows&&['user','assistant'].includes(f.role)&&pair(f.rangeUtf16)&&pair(f.rangeCodePoint)&&typeof f.text==='string'&&f.text.length===f.rangeUtf16[1]-f.rangeUtf16[0]&&[...f.text].length===f.rangeCodePoint[1]-f.rangeCodePoint[0]&&hex(f.textSha256)&&f.sourceKey===JSON.stringify([f.chatId,f.sourceSha256,f.sourceId]),'整合候選引用不符');boundChats.add(f.chatId)}
 check(obj(r.counts)&&nat(r.counts.rows)&&r.counts.rows>0&&nat(r.counts.selected)&&nat(r.counts.excluded)&&r.counts.selected+r.counts.excluded===r.counts.rows,'整合覆蓋列數不符');
 for(const t of r.targets){const b=t.target,k=JSON.stringify([b?.worldKey,b?.cycleId]);check(str(b?.worldKey)&&str(b?.cycleId)&&str(b?.cycleTitle)&&!targets.has(k)&&exact(t,['target',...sections]),'整合目標不符');targets.add(k);
 for(const s of sections){check(Array.isArray(t[s]),'分頁缺漏');counts[s]+=t[s].length;for(const [i,g] of t[s].entries()){const egg=s==='easterEggs',id=egg?g?.groupId:g?.entryId;
 check(str(id)&&id.startsWith(egg?'research:':'section:')&&hex(id.slice(id.indexOf(':')+1))&&!ids.has(id)&&g.ordinal===i&&g.canonical===false&&g.importable===false&&Array.isArray(g.fragments)&&g.fragments.length>0,'整合閱讀單位身分不符');ids.add(id);g.fragments.forEach(ref);
 const unique=new Set(g.fragments.map(f=>JSON.stringify([f.sourceId,...f.rangeUtf16])));check(unique.size===g.fragments.length,'整合片段重複');
 if(egg){check(g.manager===r.manager&&g.target?.worldKey===b.worldKey&&g.target.cycleId===b.cycleId&&g.target.cycleTitle===b.cycleTitle&&g.reviewId===r.reviewId&&['confirmed','uncertain'].includes(g.sourceStatus)&&g.primaryFragment===0&&obj(g.originalGroup)&&JSON.stringify([...new Set(g.fragments.map(f=>f.sourceId))])===JSON.stringify(g.sourceIds),'研究群組不符');researchGroups++;researchReferences+=g.fragments.length}
 else{check(obj(g.originalEntry)&&g.fragments.every(f=>f.sourceId===g.fragments[0].sourceId),'普通分頁片段來源不符');ordinaryFragments+=g.fragments.length;if(s==='rejectedEvents'){ref(g.decision);check(g.decision.role==='user'&&g.originalEntry.status==='explicitly-rejected-visible-excerpt','拒絕決策不符');decisionReferences++}else check(g.decision===null,'非拒絕分頁不可混入決策')}
 }}}
 check(boundChats.size===1&&exact(r.counts.sections,sections)&&sections.every(s=>r.counts.sections[s]===counts[s])&&r.counts.ordinaryFragments===ordinaryFragments&&r.counts.decisionReferences===decisionReferences&&r.counts.researchGroups===researchGroups&&r.counts.researchReferences===researchReferences,'整合閱讀計數不符');
}
function inspect(p,mode,heart){
 const [zone,kind,fmt]=route(mode);core.assertRoute(zone,kind);
 check(p?.format==='gal-archive-v6-offline-preview'&&p.version===1&&p.mode===mode&&p.zone===zone&&p.kind===kind&&p.status==='preview-only'&&p.reviewOnly===true&&p.canonical===false&&p.importable===false&&obj(p.result),'不是核定的離線預覽');
 const r=p.result;check(r.status==='preview-only'&&r.canonical===false&&r.importable===false&&(!fmt||r.format===fmt),'內層預覽狀態不符');
 if(mode==='section-ledger'||mode==='reviewed-spans')sectionLedger(r,mode==='reviewed-spans');
 if(mode==='archaeology')check(r.coverage?.status==='complete-against-independent-ledger'&&Array.isArray(r.targets),'缺少完整獨立覆蓋');
 if(mode==='joint')check(Array.isArray(r.targets)&&r.targets.every(t=>Array.isArray(t.managers)&&t.managers.every(m=>m.coverage?.status==='complete-against-independent-ledger')),'共同研究管理者覆蓋不符');
 if(mode==='research-groups')check(Array.isArray(r.groups)&&r.counts?.groups===r.groups.length&&r.groups.every(g=>Array.isArray(g.fragments)&&g.canonical===false&&g.importable===false),'研究群組不符');
 if(mode==='heritage')check(Array.isArray(r.proposedStore?.rows)&&Array.isArray(r.proposedStore?.assessments)&&[...r.proposedStore.rows,...r.proposedStore.assessments].every(x=>x.cycleBinding===null&&x.canonical===false&&!Object.hasOwn(x,'cycleId')),'未綁定資料不得分配輪迴');
 if(mode==='unbound')check(r.cycleId===null&&Array.isArray(r.records)&&r.records.every(x=>x.cycleId===null)&&Array.isArray(r.operations)&&r.operations.length===0,'未綁定預覽不可含寫入');
 const blocked=new Set(heart.bindings.flatMap(b=>[b.chatId,b.sha256])),stack=[p];let nodes=0;
 while(stack.length){const x=stack.pop();check(++nodes<=2000000,'候選結構過大');if(typeof x==='string')check(!blocked.has(x),'禁止聊心裡原件身分跨館');else if(x&&typeof x==='object'){check(x.canonical!==true&&x.importable!==true,'候選不得含正式升格資料');for(const v of Object.values(x))stack.push(v)}}
 return p;
}
async function verify(bytes,approval,heart,zone){
 validateApproval(approval);core.validateManifest(heart);
 check(zone==='cycles'||zone==='predecessors','不支援此候選館區');check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供原始位元組');
 // Snapshot caller-owned mutable bytes before any await.
 const copy=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice();
 check(copy.length>0&&copy.length<=MAX,'候選大小超限');
 const h=await core.digest(copy),a=approval.entries.find(x=>x.sha256===h);
 check(a&&a.zone===zone&&a.bytes===copy.length,'候選未獨立核定、大小或館區不符');
 const payload=inspect(core.parse(copy),a.mode,heart);
 const binding={sha256:h,bytes:a.bytes,mode:a.mode,zone:a.zone,reviewId:a.reviewId,label:a.label};
 return {record:{hash:h,binding,data:encode(copy)},payload};
}
async function verifyRecord(record,approval,heart,zone){
 check(exact(record,['hash','binding','data']),'候選備份紀錄格式不符');
 const v=await verify(decode(record.data),approval,heart,zone);
 check(record.hash===v.record.hash&&JSON.stringify(record.binding)===JSON.stringify(v.record.binding),'備份核定資訊不符');return v;
}
async function verifyBackup(backup,approval,heart,zone){
 check(exact(backup,['format','version','zone','reviewOnly','canonical','importable','records'])&&backup.format===BACKUP&&backup.version===1&&backup.zone===zone&&backup.reviewOnly===true&&backup.canonical===false&&backup.importable===false&&Array.isArray(backup.records)&&backup.records.length<=APPROVAL_LIMIT,'候選備份館區或狀態不符');
 let size=0;const hashes=new Set(),out=[];
 for(const r of backup.records){check(typeof r?.data==='string'&&r.data.length<=Math.ceil(MAX/3)*4,'候選備份超限');const v=await verifyRecord(r,approval,heart,zone);check((size+=v.record.binding.bytes)<=BACKUP_MAX,'單批備份超限，請分批還原');check(!hashes.has(v.record.hash),'候選備份重複');hashes.add(v.record.hash);out.push(v.record)}
 return out;
}
function backup(zone,records){return {format:BACKUP,version:1,zone,reviewOnly:true,canonical:false,importable:false,records}}
function units(p){
 const r=p.result;if(p.mode==='research-groups')return r.groups;
 if(p.mode==='heritage')return [...r.proposedStore.rows,...r.proposedStore.assessments];
 if(p.mode==='unbound')return r.records.map(x=>({...x,manager:x.manager||r.manager||''}));
 return r.targets.flatMap(t=>p.mode==='joint'?[...t.managers.flatMap(m=>Object.entries(m.sections).flatMap(([section,rows])=>rows.map(row=>({target:t.target,manager:m.manager,section,row})))),...(t.jointResearch?[{target:t.target,jointResearch:t.jointResearch}]:[])]:['pilotMessages','quizLogs','easterEggs','casinoLogs','realChatLogs','rejectedEvents'].flatMap(section=>(t[section]||[]).map(row=>({target:t.target,manager:r.manager,section,row}))));
}
return Object.freeze({FORMAT,BACKUP,MAX,BACKUP_MAX,APPROVAL_LIMIT,routes,validateApproval,verify,verifyRecord,verifyBackup,backup,units});
});
