(()=>{'use strict';
const auth=GalArchiveV6GalleryAuth,api=GalArchiveV6AccountLocal,root=document.querySelector('main'),$=id=>root.querySelector('#'+id);
let lease=null,operator=false,busy=false,receipt=null,migrationPlan=null,restorePlan=null;
const active=()=>auth.isActive(lease),picker=()=>typeof window.showDirectoryPicker==='function';
const status=msg=>{if(active())$('status').textContent=msg};
function controls(){
 const ok=active();$('checkOperator').disabled=!ok||busy;
 $('freeze').disabled=$('privateFolder').disabled=!ok||busy||!operator;
 $('capacityProbe').disabled=!ok||busy||!operator||!$('freeze').checked;
 $('preserve').disabled=!ok||busy||!operator||!picker()||!$('freeze').checked||!$('privateFolder').checked;
 $('verify').disabled=!ok||busy||!picker()||!/^[a-f0-9]{64}$/.test($('manifestHash').value.trim());
 $('manifestHash').disabled=busy||!ok;$('downloadReceipt').disabled=!ok||busy||!receipt;
 for(const id of ['migrationOwner','migrationFreeze','migrationBackup'])$(id).disabled=!ok||busy;
 const migrationReady=ok&&!busy&&picker()&&/^[a-f0-9]{64}$/.test($('manifestHash').value.trim())&&['migrationOwner','migrationFreeze','migrationBackup'].every(id=>$(id).checked);
 $('migrationPreflight').disabled=!migrationReady;$('migrationApply').disabled=!migrationReady||migrationPlan?.hash!==$('manifestHash').value.trim();
 for(const id of ['restoreFile','restoreHash','restoreOwner','restoreFreeze'])$(id).disabled=!ok||busy;
 const restoreReady=ok&&!busy&&!!$('restoreFile').files?.[0]&&/^[a-f0-9]{64}$/.test($('restoreHash').value.trim())&&$('restoreOwner').checked&&$('restoreFreeze').checked;
 $('restorePreflight').disabled=!restoreReady;$('restoreApply').disabled=!restoreReady||restorePlan?.hash!==$('restoreHash').value.trim()||restorePlan?.file!==$('restoreFile').files?.[0]
}
async function run(fn){if(busy||!active())return;const handle=lease;busy=true;receipt=null;$('result').textContent='';status('正在處理本次操作…');controls();
 try{await fn(handle);handle.guard()}catch(e){if(active())status('停止：'+String(e.message||e))}finally{busy=false;controls()}}
async function checkOperator(){
 operator=false;$('freeze').checked=$('privateFolder').checked=false;
 try{await auth.requireLegacyOperator(lease);lease.guard();operator=true;$('operatorStatus').textContent='專用操作授權已核對；仍須另行確認歷史所有權與凍結寫入。'}
 catch(e){if(active())$('operatorStatus').textContent='未獲專用授權：'+String(e.message||e)}
}
$('checkOperator').onclick=()=>run(checkOperator);
$('freeze').onchange=$('privateFolder').onchange=controls;
const invalidateMigration=()=>{migrationPlan=null;controls()};
$('manifestHash').oninput=invalidateMigration;
for(const id of ['migrationOwner','migrationFreeze','migrationBackup'])$(id).onchange=invalidateMigration;
$('capacityProbe').onclick=()=>run(async handle=>{
 if(!operator||!$('freeze').checked)throw Error('請先核對授權並凍結寫入');
 await auth.requireLegacyOperator(handle);handle.guard();
 status('正在唯讀清查資料表及逐筆容量，不寫入任何館藏…');
 const result=await api.probeLegacyCapacity({idb:indexedDB,lease:handle,expectedOwnerUid:handle.uid,confirm:'READ-ONLY-LEGACY-CAPACITY'});
 handle.guard();let estimate=null;try{estimate=await navigator.storage?.estimate?.()??null}catch(_){}handle.guard();
 receipt={...result,operation:'capacity-probe',origin:location.origin,browserStorageEstimate:estimate?{usage:estimate.usage??null,quota:estimate.quota??null}:null,externalDiskSpaceVerified:false,secureContext:isSecureContext,directoryPickerAvailable:picker(),webLocksAvailable:!!navigator.locks?.request};
 $('result').textContent=JSON.stringify(receipt,null,2);status(result.readyForPreservation?'唯讀容量清查完成；尚未建立備份。':'唯讀容量清查發現阻擋條件或無舊庫；不得將此當成完整備份。')
});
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
async function migration(handle,dryRun){
 const manifestSha256=$('manifestHash').value.trim();
 if(!/^[a-f0-9]{64}$/.test(manifestSha256)||!['migrationOwner','migrationFreeze','migrationBackup'].every(id=>$(id).checked)||!picker())throw Error('遷移前置條件未完成');
 if(!dryRun&&migrationPlan?.hash!==manifestSha256)throw Error('請先對同一份備份完成預檢');
 if(!dryRun&&!window.confirm('確認將此備份新增至目前 Google 帳號？原庫保留；中途停止時需續行同一備份。')){status('已取消本次遷移，未寫入資料。');return}
 migrationPlan=null;
 const directory=await window.showDirectoryPicker({mode:'read'});handle.guard();
 const authorize=()=>auth.requireLegacyMigration(handle,manifestSha256);
 await authorize();handle.guard();
 status(dryRun?'正在核對來源、備份及目的庫，不寫入館藏。':'正在分批遷移及逐筆回讀。勿恢復其他分頁或舊版寫入。');
 const result=await api.migrateLegacyCollection({idb:indexedDB,lease:handle,expectedOwnerUid:handle.uid,confirm:'MIGRATE-VERIFIED-LEGACY-ADD-ONLY',externalFreezeConfirmed:true,externalBackupConfirmed:true,directory,manifestSha256,dryRun,authorize});
 handle.guard();receipt={...result,operation:dryRun?'migration-preflight':'migration',historicalOwnershipConfirmedByOperator:true,externalDirectoryIndependenceConfirmedByOperator:true};
 if(dryRun)migrationPlan={hash:manifestSha256};
 $('result').textContent=JSON.stringify(receipt,null,2);
 status(dryRun?'遷移預檢通過；尚未寫入館藏。':'本機遷移及全部回讀完成；舊庫保留，雲端未更動。')
}
$('migrationPreflight').onclick=()=>run(handle=>migration(handle,true));
$('migrationApply').onclick=()=>run(handle=>migration(handle,false));
const invalidateRestore=()=>{restorePlan=null;controls()};
$('restoreFile').onchange=$('restoreOwner').onchange=$('restoreFreeze').onchange=$('restoreHash').oninput=invalidateRestore;
async function restore(handle,dryRun){
 const blob=$('restoreFile').files?.[0],expectedManifestSha256=$('restoreHash').value.trim();
 if(!blob||!/^[a-f0-9]{64}$/.test(expectedManifestSha256)||!$('restoreOwner').checked||!$('restoreFreeze').checked)throw Error('還原前置條件未完成');
 if(!dryRun&&(restorePlan?.file!==blob||restorePlan?.hash!==expectedManifestSha256))throw Error('請先完成此份備份的預檢');
 if(!dryRun&&!window.confirm('確認還原目前帳號的完整備份？目的庫非空將拒絕，中途停止須續行同一備份。')){status('已取消本次還原，未寫入資料。');return}
 restorePlan=null;
 status(dryRun?'正在核對完整備份與目的庫，尚未寫入。':'正在逐頁還原及回讀，勿關閉頁面或恢復其他寫入。');
 const result=await api.restoreScopedBundle({blob,lease:handle,expectedManifestSha256,confirm:'RESTORE-SAME-UID-SCOPED-BUNDLE',externalFreezeConfirmed:true,externalBackupConfirmed:true,dryRun});handle.guard();
 receipt={...result,operation:dryRun?'scoped-restore-preflight':'scoped-restore',ownershipAndExternalBackupConfirmedByOperator:true};
 if(dryRun)restorePlan={file:blob,hash:expectedManifestSha256};
 $('result').textContent=JSON.stringify(receipt,null,2);status(dryRun?'還原預檢通過；尚未寫入館藏。':'同帳號完整備份還原及回讀完成。')
}
$('restorePreflight').onclick=()=>run(h=>restore(h,true));
$('restoreApply').onclick=()=>run(h=>restore(h,false));
$('downloadReceipt').onclick=()=>{if(active()&&!busy&&receipt)auth.download(lease,JSON.stringify(receipt,null,2),'gal-archive-preservation-receipt.json')};
root.addEventListener('gallery:ready',()=>{controls();if(!picker())status('此瀏覽器沒有資料夾選擇介面，保全與回讀停用。')},{once:true});
controls();auth.start(root,async handle=>{lease=handle},()=>{lease=null;operator=false;receipt=null;migrationPlan=null;restorePlan=null;$('restoreFile').value='';$('restoreHash').value='';$('result').replaceChildren()},{migrationAccess:true});
})();
