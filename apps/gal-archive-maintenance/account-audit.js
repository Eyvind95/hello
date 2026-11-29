(()=>{'use strict';
const auth=GalArchiveV6GalleryAuth,api=GalArchiveV6AccountLocal,root=document.querySelector('main'),$=id=>root.querySelector('#'+id);
let lease=null,receipt=null,busy=false,revision=0;
function active(h){return h===lease&&auth.isActive(h)}
function clear(){revision++;receipt=null;busy=false;$('auditRows').replaceChildren();$('auditTotal').textContent='—';$('auditStatus').textContent='尚未核對。';$('auditDownload').disabled=true;$('auditRefresh').disabled=true}
async function refresh(){
 const h=lease;if(!active(h)||busy)return;clear();const rev=revision;busy=true;$('auditStatus').textContent='正在唯讀核對目前帳號…';
 try{
  const tables=[];
  for(const [zone,schema] of Object.entries(api.schemas)){
   const stores=Object.keys(schema);h.guard();
   const counts=await h.execute(zone,stores.map(store=>({store,type:'count'})));
   h.guard();if(!active(h)||revision!==rev)return;
   if(!Array.isArray(counts)||counts.length!==stores.length||counts.some(n=>!Number.isSafeInteger(n)||n<0))throw Error('資料表筆數不符');
   stores.forEach((store,i)=>tables.push({table:zone+'/'+store,rows:counts[i]}))
  }
  h.guard();if(!active(h)||revision!==rev)return;
  const total=tables.reduce((n,r)=>n+r.rows,0);if(!Number.isSafeInteger(total))throw Error('合計筆數不符');
  const fragment=document.createDocumentFragment();
  for(const r of tables){const tr=document.createElement('tr');for(const v of [r.table,r.rows]){const td=document.createElement('td');td.textContent=String(v);tr.append(td)}fragment.append(tr)}
  receipt={format:'gal-archive-v6-account-count-audit',version:1,origin:location.origin,checkedAt:new Date().toISOString(),tables,totalRows:total,zones:Object.keys(api.schemas).length,readOnlyRecords:true,recordsWritten:0,legacyRead:false,cloudChanged:false,pointInTimeProven:false,contentVerified:false};
  $('auditRows').replaceChildren(fragment);$('auditTotal').textContent=String(total);$('auditStatus').textContent='目前帳號清冊核對完成。';$('auditDownload').disabled=false
 }catch(e){if(active(h)&&revision===rev){$('auditStatus').textContent='清查停止：'+String(e.message||e);receipt=null}}
 finally{if(active(h)&&revision===rev){busy=false;$('auditRefresh').disabled=false}}
}
$('auditRefresh').onclick=refresh;
$('auditDownload').onclick=()=>{const h=lease;if(active(h)&&receipt&&!busy){h.guard();auth.download(h,JSON.stringify(receipt,null,2),'V6_帳號唯讀清冊.json')}};
root.addEventListener('gallery:ready',refresh);
auth.start(root,async h=>{lease=h},()=>{lease=null;clear()});
})();
