(()=>{'use strict';
const auth=GalArchiveV6GalleryAuth,api=GalArchiveV6AccountLocal,root=document.querySelector('main'),$=id=>root.querySelector('#'+id);
let lease=null,operator=false,busy=false,receipt=null;
const active=()=>auth.isActive(lease),picker=()=>typeof window.showDirectoryPicker==='function';
const status=msg=>{if(active())$('status').textContent=msg};
function controls(){
 const ok=active();$('checkOperator').disabled=!ok||busy;
 $('freeze').disabled=$('privateFolder').disabled=!ok||busy||!operator;
 $('preserve').disabled=!ok||busy||!operator||!picker()||!$('freeze').checked||!$('privateFolder').checked;
 $('verify').disabled=!ok||busy||!picker()||!/^[a-f0-9]{64}$/.test($('manifestHash').value.trim());
 $('manifestHash').disabled=busy||!ok;$('downloadReceipt').disabled=!ok||busy||!receipt
}
async function run(fn){if(busy||!active())return;const handle=lease;busy=true;receipt=null;$('result').textContent='';controls();
 try{await fn(handle);handle.guard()}catch(e){if(active())status('停止：'+String(e.message||e))}finally{busy=false;controls()}}
async function checkOperator(){
 operator=false;$('freeze').checked=$('privateFolder').checked=false;
 try{await auth.requireLegacyOperator(lease);lease.guard();operator=true;$('operatorStatus').textContent='專用操作授權已核對；仍須另行確認歷史所有權與凍結寫入。'}
 catch(e){if(active())$('operatorStatus').textContent='未獲專用授權：'+String(e.message||e)}
}
$('checkOperator').onclick=()=>run(checkOperator);
$('freeze').onchange=$('privateFolder').onchange=$('manifestHash').oninput=controls;
$('preserve').onclick=()=>run(async handle=>{
 if(!operator||!$('freeze').checked||!$('privateFolder').checked||!picker())throw Error('保全前置條件未完成');
 // Invoke picker synchronously in the user gesture before any awaited network call.
 const parentDirectory=await window.showDirectoryPicker({mode:'readwrite'});handle.guard();
 try{await auth.requireLegacyOperator(handle);handle.guard()}catch(e){operator=false;$('freeze').checked=$('privateFolder').checked=false;if(active())$('operatorStatus').textContent='專用授權已失效，須重新核對。';throw e}
 status('正在逐批保全與回讀，請勿關閉頁面或恢復舊版寫入。');
 const result=await api.saveLegacyCollection({idb:indexedDB,lease:handle,expectedOwnerUid:handle.uid,confirm:'READ-ONLY-LEGACY-PRESERVE',parentDirectory});
 handle.guard();receipt={...result,operation:'preservation',externalDirectoryIndependenceConfirmedByOperator:true};
 $('result').textContent=JSON.stringify(receipt,null,2);status('檔案保全與回讀完成。請另外保存總清冊 SHA-256；尚未獲准遷移。')
});
$('verify').onclick=()=>run(async handle=>{
 const manifestSha256=$('manifestHash').value.trim();if(!/^[a-f0-9]{64}$/.test(manifestSha256))throw Error('總清冊 SHA-256 不符');
 const directory=await window.showDirectoryPicker({mode:'read'});handle.guard();status('正在離線核對備份檔案。');
 const result=await api.verifySavedLegacyCollection({lease:handle,expectedOwnerUid:handle.uid,confirm:'READ-ONLY-LEGACY-PRESERVE',directory,manifestSha256});
 handle.guard();const {manifest,...summary}=result;receipt={...summary,operation:'offline-verification'};
 $('result').textContent=JSON.stringify(receipt,null,2);status('離線核對完成；未讀原庫，也未確認歷史所有權或授權遷移。')
});
$('downloadReceipt').onclick=()=>{if(active()&&!busy&&receipt)auth.download(lease,JSON.stringify(receipt,null,2),'gal-archive-preservation-receipt.json')};
root.addEventListener('gallery:ready',()=>{controls();if(!picker())status('此瀏覽器沒有資料夾選擇介面，保全與回讀停用。')},{once:true});
controls();auth.start(root,async handle=>{lease=handle},()=>{lease=null;operator=false;receipt=null;$('result').replaceChildren()});
})();
