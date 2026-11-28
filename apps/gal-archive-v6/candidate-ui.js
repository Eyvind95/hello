(()=>{'use strict';const c=GalArchiveV6Candidates,s=GalArchiveV6CandidateStore,base=GalArchiveV6,$=id=>document.getElementById(id);
let heart=null,approval=null,zone=new URLSearchParams(location.search).get('zone')==='predecessors'?'predecessors':'cycles',db=null,verified=null,bytes=null,items=[],allItems=[],page=0,busy=false,saved=[];
const status=x=>$('status').textContent=x;
function clear(){verified=null;bytes=null;items=[];allItems=[];page=0;for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).replaceChildren();$('summary').textContent='';$('units').replaceChildren();$('page').textContent=''}
function controls(){for(const k of ['zone','heart','approval','candidate','backup'])$(k).disabled=busy;const ready=!busy&&!!heart&&!!approval;$('preview').disabled=!ready||!$('candidate').files.length;$('save').disabled=!ready||!verified||!bytes||!db;$('saved').disabled=!ready||!saved.length;$('load').disabled=!ready||!saved.length;$('export').disabled=!ready||!db||!saved.length;$('exportSelected').disabled=!ready||!db||!saved.length;$('restore').disabled=!ready||!db||!$('backup').files.length;for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).disabled=busy||!verified;$('prev').disabled=busy||!verified||page===0;$('next').disabled=busy||!verified||(page+1)*10>=items.length}
async function run(fn){if(busy)return;busy=true;controls();try{await fn()}catch(e){status('停止：'+e.message)}finally{busy=false;controls()}}
async function refresh(){saved=db?await s.list(db,zone):[];$('capacity').textContent='已保存 '+saved.length+' 份・原始候選 '+(saved.reduce((n,r)=>n+r.binding.bytes,0)/1048576).toFixed(2)+' MiB（無固定館區總額，受瀏覽器配額限制）';if(navigator.storage?.estimate){try{const q=await navigator.storage.estimate();if(Number.isFinite(q.quota)&&Number.isFinite(q.usage))$('capacity').textContent+='；網站來源估計剩餘 '+(Math.max(0,q.quota-q.usage)/1048576).toFixed(0)+' MiB（非保證）'}catch(_){}};$('saved').replaceChildren(...saved.map(r=>{const o=document.createElement('option');o.value=r.hash;o.textContent=r.binding.label+'｜'+r.binding.mode+'｜'+r.hash.slice(0,12);return o}))}
async function open(){if(db)db.close();db=null;db=await s.open(indexedDB,zone);await refresh()}
async function file(id,max){const f=$(id).files[0];if(!f||f.size>max)throw Error('檔案不存在或超限');return f.arrayBuffer()}
const names={pilotMessages:'副駕駛聊天',quizLogs:'10題考核',easterEggs:'這輪彩蛋',casinoLogs:'賭場',realChatLogs:'現實聊天',rejectedEvents:'我拒絕的事件',jointResearch:'共同研究',heritage:'傳承交流',assessment:'傳承考核',unbound:'未綁定資料'};
function attrs(x){
 const t=x.target,manager=x.manager||x.row?.manager||'',section=x.section||(x.jointResearch?'jointResearch':x.kind==='heritage-assessment'?'assessment':x.kind==='heritage-exchange'?'heritage':x.groupId?'easterEggs':x.tab||'unbound');
 return {target:t?JSON.stringify([t.worldKey,t.cycleId]):'',targetLabel:t?(t.cycleTitle||t.cycleId)+'｜'+t.worldKey:'獨立／未綁定',manager,section};
}
function makeOptions(id,pairs){const select=$(id);select.replaceChildren();for(const [value,label] of [['','全部'],...pairs]){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o)}}
function filters(){const a=allItems.map(attrs);makeOptions('targetFilter',[...new Map(a.filter(x=>x.target).map(x=>[x.target,x.targetLabel]))]);makeOptions('managerFilter',[...new Set(a.map(x=>x.manager).filter(Boolean))].map(x=>[x,x]));makeOptions('sectionFilter',[...new Set(a.map(x=>x.section))].map(x=>[x,names[x]||x]));}
function applyFilters(){items=allItems.filter(x=>{const a=attrs(x);return (!$('targetFilter').value||a.target===$('targetFilter').value)&&(!$('managerFilter').value||a.manager===$('managerFilter').value)&&(!$('sectionFilter').value||a.section===$('sectionFilter').value)});page=0;render()}
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function renderUnit(x){
 const r=x.row||x,info=attrs(x),a=node('article'),role=r.role==='user'?'玩家':r.role==='assistant'?'GPT':'證據／研究';
 if(r.role==='user'||r.role==='assistant')a.className=r.role;
 a.append(node('h3',r.title||names[info.section]||info.section,'reader-heading'),node('header',[info.targetLabel,info.manager,role,r.sourceStatus||r.status].filter(Boolean).join('｜')));
 function fragment(f,ordinal){const b=node('div',undefined,'evidence-fragment'),s=f.source||r.source||f,idx=f.sourceIndex??f.index??s.sourceIndex??s.index,range=f.rangeUtf16||(Number.isInteger(f.start)&&Number.isInteger(f.end)?[f.start,f.end]:null);
  b.append(node('small',['片段 '+(ordinal+1),idx!==undefined?'#'+idx:'',s.sourceId||s.id||'',range?'UTF-16 '+range.join('–'):''].filter(Boolean).join('｜')),node('pre',typeof f.text==='string'?f.text:'[無正文；請查證據]'));a.append(b)
 }
 const fragments=Array.isArray(r.fragments)?r.fragments:null;
 if(fragments?.length)fragments.forEach(fragment);
 else if(typeof r.text==='string')a.append(node('pre',r.text));
 else if(x.jointResearch){a.append(node('p','共同研究完整證據包；展開下方可查看原始結構。'))}
 else a.append(node('p','此項為關聯或非文字證據；不補造正文。'));
 if(r.source||r.sourceId||r.chatId)a.append(node('p',[r.source?.chatId||r.chatId,r.source?.sourceId||r.sourceId,r.source?.sha256||r.sourceSha256].filter(Boolean).join('｜'),'reader-meta'));
 if(r.decision){const d=node('div',undefined,'reader-decision');d.append(node('strong','拒絕決定證據'),node('pre',typeof r.decision.text==='string'?r.decision.text:'[請查原始決定證據]'));a.append(d)}
 const details=node('details',undefined,'reader-details');details.append(node('summary','完整證據與原始結構'));details.addEventListener('toggle',()=>{if(details.open&&details.children.length===1)details.append(node('pre',JSON.stringify(x,null,2)))});a.append(details);return a
}
function render(){const b=verified.record.binding;$('summary').textContent=b.label+'｜'+b.mode+'｜'+items.length+' / '+allItems.length+' 個閱讀單位｜SHA-256 '+b.sha256+'｜僅供審閱';$('page').textContent=items.length?(page+1)+' / '+Math.ceil(items.length/10):'0 / 0';$('units').replaceChildren();for(const x of items.slice(page*10,page*10+10)){$('units').append(renderUnit(x))}controls()}
function show(v,b=null){verified=v;bytes=b;allItems=c.units(v.payload);filters();applyFilters()}
$('zone').onchange=()=>run(async()=>{clear();zone=$('zone').value;$('candidate').value='';$('backup').value='';saved=[];$('saved').replaceChildren();await open();status('已切換獨立館區')});
$('heart').onchange=()=>run(async()=>{clear();heart=null;heart=base.validateManifest(base.parse(await file('heart',65536)));status('已載入私人來源清冊')});
$('approval').onchange=()=>run(async()=>{clear();approval=null;approval=c.validateApproval(base.parse(await file('approval',8*1024*1024)));status('已載入獨立候選核定清冊')});
$('candidate').onchange=()=>{clear();controls()};$('backup').onchange=controls;
$('preview').onclick=()=>run(async()=>{clear();const b=await file('candidate',c.MAX);show(await c.verify(b,approval,heart,zone),b);status('候選位元組核對通過，尚未保存')});
$('save').onclick=()=>run(async()=>{if(!confirm('保存此候選至本機獨立館區？'))return;const r=await s.save(db,zone,bytes,approval,heart);await refresh();status('保存：新增 '+r.added+'，相同 '+r.unchanged)});
$('load').onclick=()=>run(async()=>{clear();const r=await s.get(db,zone,$('saved').value);if(!r)throw Error('候選不存在');show(await c.verifyRecord(r,approval,heart,zone));status('已保存候選重新核對通過')});
async function exportFiles(hashes=null){const b=await s.exportBackup(db,zone,approval,heart,hashes),url=URL.createObjectURL(new Blob([JSON.stringify(b)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='v6-'+zone+(hashes?'-'+hashes[0].slice(0,12):'')+'-candidate-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);status('已建立候選備份，請確認下載結果')}
$('export').onclick=()=>run(()=>exportFiles());$('exportSelected').onclick=()=>run(()=>exportFiles([$('saved').value]));
$('restore').onclick=()=>run(async()=>{const b=base.parse(await file('backup',Math.ceil(c.BACKUP_MAX/3)*4+16*1024*1024));await c.verifyBackup(b,approval,heart,zone);if(!confirm('整批還原本館候選？不會覆寫任何現有紀錄。'))return;const r=await s.restore(db,zone,b,approval,heart);await refresh();status('還原：新增 '+r.added+'，相同 '+r.unchanged)});
for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).onchange=applyFilters;
$('prev').onclick=()=>{if(page>0){page--;render()}};$('next').onclick=()=>{if((page+1)*10<items.length){page++;render()}};
$('zone').value=zone;run(open);
})();