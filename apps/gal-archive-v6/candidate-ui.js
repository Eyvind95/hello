(()=>{'use strict';const c=GalArchiveV6Candidates,s=GalArchiveV6CandidateStore,base=GalArchiveV6,cat=GalArchiveV6Catalog,root=document.querySelector('main'),auth=GalArchiveV6GalleryAuth,$=id=>root.querySelector('#'+id);
let lease=null;let heart=null,approval=null,zone=new URLSearchParams(location.search).get('zone')==='predecessors'?'predecessors':'cycles',db=null,verified=null,bytes=null,items=[],allItems=[],page=0,busy=false,saved=[],index=null,catalogSection='',catalogPage=0;
const status=x=>{if(auth.isActive(lease))$('status').textContent=x};
function clear(){verified=null;bytes=null;items=[];allItems=[];page=0;for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).replaceChildren();$('summary').textContent='';$('units').replaceChildren();$('page').textContent=''}
function controls(){const catalogReady=!busy&&!!index;$('buildCatalog').disabled=busy||!heart||!approval||!db||!saved.length;$('catalogTarget').disabled=!catalogReady;$('catalogManager').disabled=!catalogReady;for(const b of $('catalogTabs').querySelectorAll('button'))b.disabled=!catalogReady;const n=index?catalogMatches().length:0;$('catalogPrev').disabled=!catalogReady||catalogPage===0;$('catalogNext').disabled=!catalogReady||(catalogPage+1)*20>=n;for(const b of $('catalogRows').querySelectorAll('button'))b.disabled=!catalogReady;for(const k of ['zone','heart','approval','candidate','backup'])$(k).disabled=busy;const ready=!busy&&!!heart&&!!approval;$('preview').disabled=!ready||!$('candidate').files.length;$('save').disabled=!ready||!verified||!bytes||!db;$('saved').disabled=!ready||!saved.length;$('load').disabled=!ready||!saved.length;$('export').disabled=!ready||!db||!saved.length;$('exportSelected').disabled=!ready||!db||!saved.length;$('restore').disabled=!ready||!db||!$('backup').files.length;for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).disabled=busy||!verified;$('prev').disabled=busy||!verified||page===0;$('next').disabled=busy||!verified||(page+1)*10>=items.length}
async function run(fn){if(busy||!auth.isActive(lease))return;busy=true;controls();try{await fn()}catch(e){status('停止：'+e.message)}finally{busy=false;controls()}}
async function refresh(){invalidateCatalog();saved=db?await db.list():[];lease.guard();$('capacity').textContent='已保存 '+saved.length+' 份・原始候選 '+(saved.reduce((n,r)=>n+r.binding.bytes,0)/1048576).toFixed(2)+' MiB（無固定館區總額，受瀏覽器配額限制）';if(navigator.storage?.estimate){try{const q=await navigator.storage.estimate();if(Number.isFinite(q.quota)&&Number.isFinite(q.usage))$('capacity').textContent+='；網站來源估計剩餘 '+(Math.max(0,q.quota-q.usage)/1048576).toFixed(0)+' MiB（非保證）'}catch(_){}};$('saved').replaceChildren(...saved.map(r=>{const o=document.createElement('option');o.value=r.hash;o.textContent=r.binding.label+'｜'+r.binding.mode+'｜'+r.hash.slice(0,12);return o}))}
async function open(){lease.guard();db=s.scoped(lease,zone);await refresh();lease.guard()}
async function file(id,max){const f=$(id).files[0];if(!f||f.size>max)throw Error('檔案不存在或超限');return f.arrayBuffer()}
const names=cat.names,attrs=cat.attrs;
function makeOptions(id,pairs){const select=$(id);select.replaceChildren();for(const [value,label] of [['','全部'],...pairs]){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o)}}
function filters(){const a=allItems.map(attrs);makeOptions('targetFilter',[...new Map(a.filter(x=>x.target).map(x=>[x.target,x.targetLabel]))]);makeOptions('managerFilter',[...new Set(a.map(x=>x.manager).filter(Boolean))].map(x=>[x,x]));makeOptions('sectionFilter',[...new Set(a.map(x=>x.section))].map(x=>[x,cat.label(x)]));}
function applyFilters(){items=allItems.filter(x=>{const a=attrs(x);return (!$('targetFilter').value||a.target===$('targetFilter').value)&&(!$('managerFilter').value||a.manager===$('managerFilter').value)&&(!$('sectionFilter').value||a.section===$('sectionFilter').value)});page=0;render()}
function node(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function renderUnit(x){
 const r=x.row||x,info=attrs(x),a=node('article'),author=r.role||(r.entryId?r.fragments?.[0]?.role:null),role=author==='user'?'玩家':author==='assistant'?'GPT':'證據／研究';
 if(author==='user'||author==='assistant')a.className=author;
 a.append(node('h3',r.title||r.originalEntry?.title||cat.label(info.section),'reader-heading'),node('header',[info.targetLabel,info.manager,role,r.sourceStatus||r.status||r.originalEntry?.status].filter(Boolean).join('｜')));
 function fragment(f,ordinal){const b=node('div',undefined,'evidence-fragment'),s=f.source||r.source||f,idx=f.sourceIndex??f.index??s.sourceIndex??s.index,range=f.rangeUtf16||(Number.isInteger(f.start)&&Number.isInteger(f.end)?[f.start,f.end]:null);
  b.append(node('small',['片段 '+(ordinal+1),idx!==undefined?'#'+idx:'',s.sourceId||s.id||'',s.chatId||'',s.sourceSha256||s.sha256||'',f.role==='user'?'玩家':f.role==='assistant'?'GPT':'',range?'UTF-16 '+range.join('–'):''].filter(Boolean).join('｜')),node('pre',typeof f.text==='string'?f.text:'[無正文；請查證據]'));a.append(b)
 }
 const fragments=Array.isArray(r.fragments)?r.fragments:null;
 if(fragments?.length)fragments.forEach(fragment);
 else if(typeof r.text==='string')a.append(node('pre',r.text));
 else if(x.jointResearch){a.append(node('p','共同研究完整證據包；展開下方可查看原始結構。'))}
 else a.append(node('p','此項為關聯或非文字證據；不補造正文。'));
 if(r.source||r.sourceId||r.chatId)a.append(node('p',[r.source?.chatId||r.chatId,r.source?.sourceId||r.sourceId,r.source?.sha256||r.sourceSha256].filter(Boolean).join('｜'),'reader-meta'));
 if(r.decision){const d=node('div',undefined,'reader-decision');d.append(node('strong','拒絕決定證據'),node('small',[r.decision.sourceId,r.decision.sourceIndex!==undefined?'#'+r.decision.sourceIndex:'',r.decision.rangeUtf16?'UTF-16 '+r.decision.rangeUtf16.join('–'):''].filter(Boolean).join('｜')),node('pre',typeof r.decision.text==='string'?r.decision.text:'[請查原始決定證據]'));a.append(d)}
 const details=node('details',undefined,'reader-details');details.append(node('summary','完整證據與原始結構'));details.addEventListener('toggle',()=>{if(details.open&&details.children.length===1)details.append(node('pre',JSON.stringify(x,null,2)))});a.append(details);return a
}
function render(){const b=verified.record.binding;$('summary').textContent=b.label+'｜'+b.mode+'｜'+items.length+' / '+allItems.length+' 個閱讀單位｜SHA-256 '+b.sha256+'｜僅供審閱'+(b.mode==='section-ledger'?'｜'+verified.payload.result.coverage.qualification+'（研究差異：額外 '+verified.payload.result.coverage.researchLedgerDifference.extra+'／未直接對應 '+verified.payload.result.coverage.researchLedgerDifference.missing+'）':'');$('page').textContent=items.length?(page+1)+' / '+Math.ceil(items.length/10):'0 / 0';$('units').replaceChildren();for(const x of items.slice(page*10,page*10+10)){$('units').append(renderUnit(x))}controls()}
function catalogMatches(){return index?cat.query(index,{section:catalogSection,target:$('catalogTarget').value,manager:$('catalogManager').value}):[]}
function invalidateCatalog(){index=null;catalogSection='';catalogPage=0;for(const k of ['catalogTarget','catalogManager','catalogTabs','catalogRows'])$(k).replaceChildren();for(const k of ['catalogStatus','catalogCount','catalogPage','catalogErrorText'])$(k).textContent='';$('catalogErrors').hidden=true}
function renderCatalog(){
 if(!index)return;const groups=catalogMatches();
 $('catalogCount').textContent=groups.length+' 組候選分類・'+groups.reduce((n,g)=>n+g.count,0)+' 個閱讀單位（不同版本分開，不等於唯一訊息數）';
 $('catalogPage').textContent=groups.length?(catalogPage+1)+' / '+Math.ceil(groups.length/20):'0 / 0';
 $('catalogRows').replaceChildren();
 for(const g of groups.slice(catalogPage*20,catalogPage*20+20)){
  const row=node('div',undefined,'catalog-entry'),info=node('div'),b=node('button','開啟');
  info.append(node('strong',cat.label(g.section)+'｜'+g.count+' 項'),node('small',[g.targetLabel,g.manager,g.label,g.hash.slice(0,12)].filter(Boolean).join('｜')));
  b.type='button';b.onclick=()=>run(async()=>{clear();const r=await db.get(g.hash);if(!r)throw Error('候選已不存在');show(await c.verifyRecord(r,approval,heart,zone));$('saved').value=g.hash;$('targetFilter').value=g.target;$('managerFilter').value=g.manager;$('sectionFilter').value=g.section;applyFilters();status('已重新核對並開啟指定分類');$('summary').scrollIntoView({block:'start'})});
  row.append(info,b);$('catalogRows').append(row);
 }
 for(const b of $('catalogTabs').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.section===catalogSection));controls()
}
function showCatalog(v){
 index=v;catalogSection='';catalogPage=0;
 makeOptions('catalogTarget',[...new Map(v.groups.filter(x=>x.target).map(x=>[x.target,x.targetLabel]))]);makeOptions('catalogManager',[...new Set(v.groups.map(x=>x.manager).filter(Boolean))].map(x=>[x,x]));
 const allowed=zone==='cycles'?cat.sections.slice(0,7):[...new Set(v.groups.map(x=>x.section))];
 $('catalogTabs').replaceChildren();for(const section of ['',...allowed]){const b=node('button',(section?cat.label(section):'全部'));b.type='button';b.dataset.section=section;b.onclick=()=>{catalogSection=section;catalogPage=0;renderCatalog()};$('catalogTabs').append(b)}
 $('catalogStatus').textContent='已核對 '+v.verified+' / '+v.total+' 份候選；未核定 '+v.unapproved+'；核對失敗 '+v.failures.length+'。';
 $('catalogErrors').hidden=!v.failures.length;$('catalogErrorText').textContent=v.failures.map(e=>e.hash+'｜'+e.message).join('\n');renderCatalog()
}
$('buildCatalog').onclick=()=>run(async()=>{invalidateCatalog();showCatalog(await cat.build({catalog:saved,approval,heart,zone,read:h=>db.get(h),onProgress:(done,total)=>{$('catalogStatus').textContent='核對候選 '+done+' / '+total}}));status('本館目錄建立完成；開啟時仍須重新核對')});
for(const k of ['catalogTarget','catalogManager'])$(k).onchange=()=>{catalogPage=0;renderCatalog()};
$('catalogPrev').onclick=()=>{if(catalogPage>0){catalogPage--;renderCatalog()}};$('catalogNext').onclick=()=>{if((catalogPage+1)*20<catalogMatches().length){catalogPage++;renderCatalog()}};
function show(v,b=null){verified=v;bytes=b;allItems=c.units(v.payload);filters();applyFilters()}
$('zone').onchange=()=>run(async()=>{clear();invalidateCatalog();zone=$('zone').value;$('candidate').value='';$('backup').value='';saved=[];$('saved').replaceChildren();await open();status('已切換獨立館區')});
$('heart').onchange=()=>run(async()=>{clear();invalidateCatalog();heart=null;heart=base.validateManifest(base.parse(await file('heart',65536)));status('已載入私人來源清冊')});
$('approval').onchange=()=>run(async()=>{clear();invalidateCatalog();approval=null;approval=c.validateApproval(base.parse(await file('approval',8*1024*1024)));status('已載入獨立候選核定清冊')});
$('candidate').onchange=()=>{clear();controls()};$('backup').onchange=controls;
$('preview').onclick=()=>run(async()=>{clear();const b=await file('candidate',c.MAX);show(await c.verify(b,approval,heart,zone),b);status('候選位元組核對通過，尚未保存')});
$('save').onclick=()=>run(async()=>{if(!confirm('保存此候選至本機獨立館區？'))return;const r=await db.save(bytes,approval,heart);await refresh();status('保存：新增 '+r.added+'，相同 '+r.unchanged)});
$('load').onclick=()=>run(async()=>{clear();const r=await db.get($('saved').value);if(!r)throw Error('候選不存在');show(await c.verifyRecord(r,approval,heart,zone));status('已保存候選重新核對通過')});
async function exportFiles(hashes=null){const b=await db.exportBackup(approval,heart,hashes);lease.guard();auth.download(lease,JSON.stringify(b),'v6-'+zone+(hashes?'-'+hashes[0].slice(0,12):'')+'-candidate-backup.json');status('已建立候選備份，請確認下載結果')}
$('export').onclick=()=>run(()=>exportFiles());$('exportSelected').onclick=()=>run(()=>exportFiles([$('saved').value]));
$('restore').onclick=()=>run(async()=>{const b=base.parse(await file('backup',Math.ceil(c.BACKUP_MAX/3)*4+16*1024*1024));await c.verifyBackup(b,approval,heart,zone);if(!confirm('整批還原本館候選？不會覆寫任何現有紀錄。'))return;const r=await db.restore(b,approval,heart);await refresh();status('還原：新增 '+r.added+'，相同 '+r.unchanged)});
for(const k of ['targetFilter','managerFilter','sectionFilter'])$(k).onchange=applyFilters;
$('prev').onclick=()=>{if(page>0){page--;render()}};$('next').onclick=()=>{if((page+1)*10<items.length){page++;render()}};
$('zone').value=zone;controls();auth.start(root,async handle=>{lease=handle;await open();status('已開啟帳號專屬候選庫')});
})();