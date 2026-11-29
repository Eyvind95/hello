(()=>{'use strict';const b=GalArchiveV6,c=GalArchiveV6Handover,root=document.querySelector('main'),auth=GalArchiveV6GalleryAuth,$=id=>root.querySelector('#'+id),labels={'author-supplied':'本人補件','reconstructed-candidate':'聊天原文復原候選','legacy-evidence':'歷史證據'};
let lease=null;let heart=null,bound=null,manifest=null,busy=false,url=null;
const status=s=>{if(auth.isActive(lease))$('status').textContent=s},option=(v,t)=>{const o=document.createElement('option');o.value=v;o.textContent=t;return o};
function selected(){return manifest?.entries.find(e=>e.personId===$('person').value&&e.id===$('version').value)}
function clear(){if(url)auth.revokeUrl(url);url=null;$('download').removeAttribute('href');$('download').removeAttribute('download');$('actions').hidden=true;status('')}
function controls(){for(const id of ['heart','people','manifest','person','version','raw','verify'])$(id).disabled=busy;$('people').disabled=busy||!heart;$('manifest').disabled=busy||!bound;$('person').disabled=busy||!manifest;$('version').disabled=busy||!selected();$('raw').disabled=busy||!selected();$('verify').disabled=busy||!selected()||!$('raw').files.length}
function versions(){clear();$('raw').value='';$('version').replaceChildren();const entries=manifest?.entries.filter(e=>e.personId===$('person').value).sort((a,b)=>a.ordinal-b.ordinal)||[];for(const e of entries)$('version').append(option(e.id,e.versionLabel+'｜'+labels[e.provenance]));describe()}
function describe(){clear();$('raw').value='';const e=selected();$('summary').textContent=e?e.person+'｜'+e.filename+'｜'+labels[e.provenance]+'｜'+e.pages+' 頁（清冊）｜'+e.bytes+' bytes｜SHA-256 '+e.sha256+'｜'+e.sourceRef:'此人物尚無交接稿清冊項目';controls()}
function persons(){clear();$('person').replaceChildren();for(const p of (manifest?bound.manifest.people:[]))$('person').append(option(p.id,p.name));versions()}
async function read(id,max){const f=$(id).files[0];if(!f||f.size<=0||f.size>max)throw Error('檔案不存在或超限');return f.arrayBuffer()}
async function run(fn){if(busy||!auth.isActive(lease))return;busy=true;clear();controls();try{await fn()}catch(e){clear();status('停止：'+e.message)}finally{busy=false;controls()}}
$('heart').onchange=()=>run(async()=>{heart=null;bound=null;manifest=null;$('people').value='';$('manifest').value='';persons();heart=b.validateManifest(b.parse(await read('heart',65536)));status('隔離清冊已載入')});
$('people').onchange=()=>run(async()=>{bound=null;manifest=null;$('manifest').value='';persons();bound=await c.bind(await read('people',8*1024*1024),heart);status('人物名錄已核對')});
$('manifest').onchange=()=>run(async()=>{manifest=null;persons();manifest=c.validate(b.parse(await read('manifest',8*1024*1024)),bound);persons();status('交接稿清冊已載入')});
$('person').onchange=versions;$('version').onchange=describe;$('raw').onchange=()=>{clear();controls()};
$('verify').onclick=()=>run(async()=>{const e=selected(),v=await c.verify(await read('raw',c.MAX),manifest,bound,e.personId,e.id);lease.guard();url=auth.objectUrl(lease,v.bytes,'application/pdf');$('download').href=url;$('download').download=v.entry.filename;$('actions').hidden=false;status('PDF 位元組核對通過，僅供閱讀')});
$('download').addEventListener('click',e=>{if(!auth.isActive(lease)||!url)e.preventDefault()});addEventListener('pagehide',clear);persons();auth.start(root,async handle=>{lease=handle;persons()},()=>{heart=null;bound=null;manifest=null;clear();$('summary').textContent='' });
})();
