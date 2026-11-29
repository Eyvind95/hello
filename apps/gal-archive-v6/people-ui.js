(()=>{'use strict';const c=GalArchiveV6People,b=GalArchiveV6,scanner=GalPredecessorChat,root=document.querySelector('main'),auth=GalArchiveV6GalleryAuth,$=id=>root.querySelector('#'+id);
let lease=null;let heart=null,manifest=null,person=null,kind='original',verified=null,page=0,busy=false,saved=new Map();
const zone='predecessor-raw',catalogKey='personal-catalog-v1',packageFormat='gal-archive-v6-personal-library-package';
const active=()=>auth.isActive(lease);
const assertActive=h=>{h.guard();if(h!==lease||!auth.isActive(h))throw Error('帳號工作階段已變更')};
const node=(tag,t)=>{const e=document.createElement(tag);if(t!==undefined)e.textContent=t;return e},status=t=>{if(auth.isActive(lease))$('status').textContent=t};
function selected(){return manifest?.entries.find(e=>e.personId===person&&e.kind===kind&&e.sha256===$('source').value)}
function filtered(){const q=$('search').value.toLowerCase();return verified?verified.rows.filter(r=>!q||r.text.toLowerCase().includes(q)):[]}
function controls(){$('loadSaved').disabled=busy||!saved.has(selected()?.sha256);$('exportPack').disabled=busy||!verified||!saved.has(verified.binding.sha256);$('batchSave').disabled=busy||!manifest||!$('batchRaw').files.length;$('packSave').disabled=busy||!$('singlePack').files.length;for(const k of ['heart','manifest','source','raw','batchRaw','singlePack'])$(k).disabled=busy;$('open').disabled=busy||!selected()||!$('raw').files.length;$('search').disabled=busy||!verified;for(const x of root.querySelectorAll('#people button,#tabs button'))x.disabled=busy||!manifest;$('prev').disabled=busy||!verified||page===0;$('next').disabled=busy||!verified||(page+1)*15>=filtered().length}
function clear(){verified=null;page=0;$('search').value='';$('summary').textContent='';$('page').textContent='';$('rows').replaceChildren()}
function choose(){clear();status('');$('raw').value='';$('source').replaceChildren();const p=manifest?.people.find(x=>x.id===person);$('person').textContent=p?p.name+'・'+(p.role==='junior'?'後輩':'前輩'):'';const entries=manifest?.entries.filter(e=>e.personId===person&&e.kind===kind)||[];for(const e of entries){const o=node('option',(saved.has(e.sha256)?'已保存｜':'待匯入｜')+e.filename+'｜'+e.rows+'則｜'+e.status);o.value=e.sha256;$('source').append(o)}$('availability').textContent=entries.length+' 份已列入私人清冊；'+entries.filter(e=>saved.has(e.sha256)).length+' 份已保存。';for(const x of root.querySelectorAll('#tabs button'))x.setAttribute('aria-pressed',String(x.dataset.kind===kind));for(const x of $('people').querySelectorAll('button'))x.setAttribute('aria-pressed',String(x.dataset.person===person));controls()}
async function run(fn){if(busy||!auth.isActive(lease))return;busy=true;controls();try{await fn()}catch(e){clear();status('停止：'+e.message)}finally{busy=false;controls()}}
function showPeople(preferred){person=manifest?.people.some(p=>p.id===preferred)?preferred:manifest?.people[0]?.id;$('people').replaceChildren();for(const p of manifest?.people||[]){const x=node('button',p.name);x.dataset.person=p.id;x.onclick=()=>{if(busy||!active())return;person=p.id;kind='original';choose();if(saved.has(selected()?.sha256))void run(loadSaved)};$('people').append(x)}choose()}
async function readLibrary(h){
 const [rows]=await h.execute(zone,[{store:'raw',type:'all'}]);assertActive(h);
 const catalog=rows.find(r=>r.hash===catalogKey&&r.personalCatalog===true);
 saved=new Map(rows.filter(r=>r.personalSource===true&&r.blob instanceof Blob).map(r=>[r.hash,r]));
 if(catalog){heart=b.validateManifest(catalog.heart);manifest=c.validate(catalog.manifest,heart);showPeople(person)}
 $('libraryStatus').textContent=saved.size+' 份原件已保存在此帳號本機；原件不會自動上傳雲端。';
}
async function saveCatalog(h,m,hb){
 c.validate(m,hb);assertActive(h);
 await h.atomicUpdate(zone,[{store:'raw',type:'get',key:catalogKey}],([old])=>{
  if(old&&!old.personalCatalog)throw Error('清冊鍵衝突');
  // A newer catalogue cannot silently discard a previously approved source or change its identity.
  if(old){for(const e of old.manifest.entries){const next=m.entries.find(x=>x.sha256===e.sha256);if(!next||JSON.stringify(next)!==JSON.stringify(e))throw Error('新清冊移除或改變既有來源，請先保全並獨立核定');}for(const p of old.manifest.people){const next=m.people.find(x=>x.id===p.id);if(!next||JSON.stringify(next)!==JSON.stringify(p))throw Error('新清冊改變既有人物身分')}}
  return {writes:[{store:'raw',type:old?'put':'add',value:{hash:catalogKey,personalCatalog:true,manifest:m,heart:hb}}],result:true}
 });assertActive(h)
}
async function storeVerified(h,bytes,result){
 assertActive(h);const e=result.binding,d=result.raw;
 const row={hash:e.sha256,chatId:e.chatId,title:d.title||e.person,status:e.status,finishedAt:d.finishedAt||'',count:d.count,blob:new Blob([bytes],{type:'application/json'}),personalSource:true,personalFormat:e.format};
 await h.atomicUpdate(zone,[{store:'raw',type:'get',key:e.sha256}],([old])=>{
  if(old){if(old.chatId!==row.chatId||old.status!==row.status||old.count!==row.count||!(old.blob instanceof Blob))throw Error('既有原件索引衝突');return {writes:old.personalSource?[]:[{store:'raw',type:'put',value:{...old,personalSource:true,personalFormat:e.format}}],result:true}}
  return {writes:[{store:'raw',type:'add',value:row}],result:true}
 });assertActive(h);
 const [stored]=await h.execute(zone,[{store:'raw',type:'get',key:e.sha256}]);assertActive(h);
 if(!stored||await b.digest(new Uint8Array(await stored.blob.arrayBuffer()))!==e.sha256)throw Error('保存後原件回讀雜湊不符');
 assertActive(h);saved.set(e.sha256,stored);
 $('libraryStatus').textContent=saved.size+' 份原件已保存於本帳號；可重新開啟閱讀。';
}
function present(result){verified=result;const x=verified.summary,e=verified.binding;$('summary').textContent=e.person+'｜'+kind+'｜'+x.count+'則｜'+x.status+'｜'+x.rowField+'｜'+(kind==='tea'?'獨立分支，不是物理聊天頂端':x.rowField==='candidateRows'?'接合閱讀候選，未宣告完整正史':'掃描器完成狀態')+'｜SHA-256 '+e.sha256;render()}
async function loadSaved(){const h=lease,e=selected(),row=saved.get(e?.sha256);if(!row)return;clear();const result=await c.verify(await row.blob.arrayBuffer(),manifest,heart,person,e.sha256,scanner);assertActive(h);present(result);status('已重新核對本機館藏')}
async function file(id,max){const f=$(id).files[0];if(!f||f.size<=0||f.size>max)throw Error('檔案不存在或超限');return f.arrayBuffer()}
$('heart').onchange=()=>run(async()=>{heart=null;manifest=null;person=null;$('people').replaceChildren();choose();heart=b.validateManifest(b.parse(await file('heart',65536)));status('已載入隔離清冊')});
$('manifest').onchange=()=>run(async()=>{const h=lease;manifest=null;person=null;$('people').replaceChildren();choose();if(!heart)throw Error('先載入隔離清冊');const next=c.validate(b.parse(await file('manifest',8*1024*1024)),heart);await saveCatalog(h,next,heart);manifest=next;showPeople();status('私人來源清冊已載入並保存')});
root.querySelectorAll('#tabs button').forEach(x=>x.onclick=()=>{kind=x.dataset.kind;choose();if(saved.has(selected()?.sha256))void run(loadSaved)});
$('source').onchange=()=>{clear();status('');$('raw').value='';controls();if(saved.has(selected()?.sha256))void run(loadSaved)};$('raw').onchange=()=>{clear();status('');controls()};
function render(){if(!verified)return;const rows=filtered();$('rows').replaceChildren();$('page').textContent=rows.length?(page+1)+' / '+Math.ceil(rows.length/15)+'（'+rows.length+'則）':'0 / 0';for(const r of rows.slice(page*15,page*15+15)){const a=node('article'),h=node('header','#'+r.index+'｜'+(r.role==='user'?'玩家':'GPT')+'｜'+r.id),p=node('pre',r.text||'[非文字內容或省略，請查證據]');a.className=r.role==='user'?'user':'assistant';a.append(h,p);if(r.nonTextOmitted||r.attachments?.length||r.appCardObservation)a.append(node('p','含非文字或附件證據；未補造圖片或正文。'));const d=node('details');d.append(node('summary','原始訊息證據'));d.addEventListener('toggle',()=>{if(d.open&&d.children.length===1)d.append(node('pre',JSON.stringify(r,null,2)))});a.append(d);$('rows').append(a)}controls()}
$('open').onclick=()=>run(async()=>{const h=lease;clear();const e=selected(),bytes=await file('raw',c.MAX),result=await c.verify(bytes,manifest,heart,person,e.sha256,scanner);assertActive(h);await storeVerified(h,bytes,result);present(result);status('原件核對通過，已保存供日後閱讀')});
$('loadSaved').onclick=()=>run(loadSaved);
$('batchRaw').onchange=controls;$('singlePack').onchange=controls;
$('batchSave').onclick=()=>run(async()=>{const h=lease,files=[...$('batchRaw').files];let count=0;for(const f of files){if(f.size<=0||f.size>c.MAX)throw Error('原件大小超限：'+f.name);const bytes=await f.arrayBuffer(),digest=await b.digest(new Uint8Array(bytes));assertActive(h);const e=manifest.entries.find(x=>x.sha256===digest);if(!e)throw Error('未核定原件：'+f.name+'；本批已保存 '+count+' 份，未覆寫舊資料');const result=await c.verify(bytes,manifest,heart,e.personId,e.sha256,scanner);await storeVerified(h,bytes,result);count++}choose();$('batchRaw').value='';status('批次核對完成：'+count+' 份');if(saved.has(selected()?.sha256))await loadSaved()});
function encodeBytes(a){let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)}
function decodeBytes(s){if(typeof s!=='string'||s.length>Math.ceil(c.MAX/3)*4)throw Error('單檔原件超限');const x=atob(s),a=new Uint8Array(x.length);for(let i=0;i<x.length;i++)a[i]=x.charCodeAt(i);if(encodeBytes(a)!==s)throw Error('單檔位元組編碼不符');return a}
$('exportPack').onclick=()=>run(async()=>{const h=lease,e=verified.binding,row=saved.get(e.sha256),bytes=new Uint8Array(await row.blob.arrayBuffer());await c.verify(bytes,manifest,heart,e.personId,e.sha256,scanner);assertActive(h);auth.download(h,JSON.stringify({format:packageFormat,version:1,heart,manifest,sha256:e.sha256,rawBase64:encodeBytes(bytes)}),'前輩個人館單檔_'+e.sha256.slice(0,12)+'.json')});
$('packSave').onclick=()=>run(async()=>{const h=lease,p=b.parse(await file('singlePack',Math.ceil(c.MAX/3)*4+9*1024*1024));if(p?.format!==packageFormat||p.version!==1)throw Error('這不是個人館單檔；考古候選請使用候選閱讀庫');const hb=b.validateManifest(p.heart),m=c.validate(p.manifest,hb);if(!heart||!manifest||JSON.stringify(hb)!==JSON.stringify(heart)||JSON.stringify(m)!==JSON.stringify(manifest))throw Error('單檔不能自行核定來源；請先獨立載入相同的私人清冊');const e=m.entries.find(x=>x.sha256===p.sha256);if(!e)throw Error('單檔未包含核定來源');const bytes=decodeBytes(p.rawBase64),result=await c.verify(bytes,m,hb,e.personId,e.sha256,scanner);assertActive(h);await storeVerified(h,bytes,result);kind=e.kind;showPeople(e.personId);$('source').value=e.sha256;present(result);$('singlePack').value='';status('單檔原件核對並保存完成')});
$('search').oninput=()=>{page=0;render()};$('prev').onclick=()=>{if(page>0){page--;render()}};$('next').onclick=()=>{page++;render()};choose();auth.start(root,async handle=>{lease=handle;await readLibrary(handle);choose();if(saved.has(selected()?.sha256))await loadSaved()},()=>{heart=null;manifest=null;person=null;saved.clear();clear();$('people').replaceChildren()});
})();