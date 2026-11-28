(()=>{'use strict';const c=GalArchiveV6Candidates,s=GalArchiveV6CandidateStore,base=GalArchiveV6,$=id=>document.getElementById(id);
let heart=null,approval=null,zone=new URLSearchParams(location.search).get('zone')==='predecessors'?'predecessors':'cycles',db=null,verified=null,bytes=null,items=[],page=0,busy=false,saved=[];
const status=x=>$('status').textContent=x;
function clear(){verified=null;bytes=null;items=[];page=0;$('summary').textContent='';$('units').replaceChildren();$('page').textContent=''}
function controls(){for(const k of ['zone','heart','approval','candidate','backup'])$(k).disabled=busy;const ready=!busy&&!!heart&&!!approval;$('preview').disabled=!ready||!$('candidate').files.length;$('save').disabled=!ready||!verified||!bytes||!db;$('saved').disabled=!ready||!saved.length;$('load').disabled=!ready||!saved.length;$('export').disabled=!ready||!db||!saved.length;$('restore').disabled=!ready||!db||!$('backup').files.length;$('prev').disabled=busy||!verified||page===0;$('next').disabled=busy||!verified||(page+1)*10>=items.length}
async function run(fn){if(busy)return;busy=true;controls();try{await fn()}catch(e){status('停止：'+e.message)}finally{busy=false;controls()}}
async function refresh(){saved=db?await s.list(db,zone):[];$('saved').replaceChildren(...saved.map(r=>{const o=document.createElement('option');o.value=r.hash;o.textContent=r.binding.label+'｜'+r.binding.mode+'｜'+r.hash.slice(0,12);return o}))}
async function open(){if(db)db.close();db=null;db=await s.open(indexedDB,zone);await refresh()}
async function file(id,max){const f=$(id).files[0];if(!f||f.size>max)throw Error('檔案不存在或超限');return f.arrayBuffer()}
function render(){const b=verified.record.binding;$('summary').textContent=b.label+'｜'+b.mode+'｜'+items.length+' 個閱讀單位｜SHA-256 '+b.sha256+'｜僅供審閱';$('page').textContent=items.length?(page+1)+' / '+Math.ceil(items.length/10):'0 / 0';$('units').replaceChildren();for(const x of items.slice(page*10,page*10+10)){const a=document.createElement('article'),p=document.createElement('pre');p.textContent=JSON.stringify(x,null,2);a.append(p);$('units').append(a)}controls()}
function show(v,b=null){verified=v;bytes=b;items=c.units(v.payload);page=0;render()}
$('zone').onchange=()=>run(async()=>{clear();zone=$('zone').value;$('candidate').value='';$('backup').value='';saved=[];$('saved').replaceChildren();await open();status('已切換獨立館區')});
$('heart').onchange=()=>run(async()=>{clear();heart=null;heart=base.validateManifest(base.parse(await file('heart',65536)));status('已載入私人來源清冊')});
$('approval').onchange=()=>run(async()=>{clear();approval=null;approval=c.validateApproval(base.parse(await file('approval',262144)));status('已載入獨立候選核定清冊')});
$('candidate').onchange=()=>{clear();controls()};$('backup').onchange=controls;
$('preview').onclick=()=>run(async()=>{clear();const b=await file('candidate',c.MAX);show(await c.verify(b,approval,heart,zone),b);status('候選位元組核對通過，尚未保存')});
$('save').onclick=()=>run(async()=>{if(!confirm('保存此候選至本機獨立館區？'))return;const r=await s.save(db,zone,bytes,approval,heart);await refresh();status('保存：新增 '+r.added+'，相同 '+r.unchanged)});
$('load').onclick=()=>run(async()=>{clear();const r=saved.find(x=>x.hash===$('saved').value);show(await c.verifyRecord(r,approval,heart,zone));status('已保存候選重新核對通過')});
$('export').onclick=()=>run(async()=>{const b=await s.exportBackup(db,zone,approval,heart),url=URL.createObjectURL(new Blob([JSON.stringify(b)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='v6-'+zone+'-candidate-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);status('已建立本館候選備份，請確認下載結果')});
$('restore').onclick=()=>run(async()=>{const b=base.parse(await file('backup',Math.ceil(c.TOTAL/3)*4+1024*1024));await c.verifyBackup(b,approval,heart,zone);if(!confirm('整批還原本館候選？不會覆寫任何現有紀錄。'))return;const r=await s.restore(db,zone,b,approval,heart);await refresh();status('還原：新增 '+r.added+'，相同 '+r.unchanged)});
$('prev').onclick=()=>{if(page>0){page--;render()}};$('next').onclick=()=>{if((page+1)*10<items.length){page++;render()}};
$('zone').value=zone;run(open);
})();