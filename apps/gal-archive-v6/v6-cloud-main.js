/* Direct Firestore synchronization; the existing per-UID rule is the access boundary. */
(()=>{'use strict';
const $=id=>document.getElementById(id),button=$('scopedCloudAuto'),status=$('archiveAutoSyncStatus'),lib=globalThis.GalArchiveV6FirestoreLibrary;
if(!button||!status||!lib)return;
const configured=()=>typeof firebase?.firestore==='function'&&!!navigator.locks;
let session=null,enabled=false,running=false,timer=null,poll=null,pendingRefresh=false,blocked=false;
const key=uid=>'gal-archive-v6-direct-auto:'+uid,paint=(message,state='idle')=>{status.textContent=message;status.dataset.state=state;button.setAttribute('aria-pressed',String(enabled));button.textContent=enabled?'關閉自動同步':'開啟自動同步';button.disabled=!session||!configured()||(running&&!enabled)};
function active(s){try{return s&&s===session&&archiveScopedReadable()&&s===archiveScopedLease&&s.guard()&&firebase.auth().currentUser?.uid===s.uid}catch(_){return false}}
function uiIdle(){return !archiveScopedDocBusy&&!archiveScopedInline&&!archiveScopedCycleDraft&&!archiveScopedWorldDraft&&!archiveScopedNativeDraft&&!archiveScopedImportDraft&&!archiveScopedSpecialPreview&&!window.ArchiveTimeMachine?.isOpen()&&!window.ArchiveObservatory?.isOpen()&&!window.ArchiveHandover?.isActive(world)&&$('archiveReplayModal').classList.contains('hidden')&&tab==='chat'&&!$('messageInput')?.value&&!$('bulkInput')?.value&&!(archiveScopedSectionDraft?.images?.length)&&!document.activeElement?.matches('textarea,input,select')}
function stop(){clearTimeout(timer);clearInterval(poll);timer=poll=null;session=null;enabled=false;running=false;pendingRefresh=false;blocked=false;paint('☁ 等待帳號確認')}
function schedule(delay=5000){if(!active(session)||!enabled||blocked)return;clearTimeout(timer);timer=setTimeout(()=>{timer=null;void run()},delay)}
async function run(){
 const s=session;if(running||!active(s)||!enabled||blocked||document.hidden||navigator.onLine===false||!uiIdle())return;
 running=true;const started=Date.now();let lastAt=started,last=null;const showProgress=()=>{if(!active(s)||!running)return;const seconds=Math.floor((Date.now()-started)/1000),waiting=Math.floor((Date.now()-lastAt)/1000);paint((enabled?'☁ '+lib.formatProgress(last):'☁ 正在安全停止；等待當前操作返回')+'｜'+seconds+' 秒'+(enabled&&waiting>=30?'｜此階段 '+waiting+' 秒未更新，可能等待網路或大型原件':'') ,'working')};const progress=x=>{last=x;lastAt=Date.now();if(x.result==='downloaded')pendingRefresh=true};const heartbeat=setInterval(showProgress,1000);showProgress();
 try{
  const outcome=await navigator.locks.request('gal-archive-v6-direct-sync:'+s.uid,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock)return null;const adapter=lib.createAdapter({db:firebase.firestore(),documentId:firebase.firestore.FieldPath.documentId(),lease:s,currentUid:()=>firebase.auth().currentUser?.uid||null}),base=lib.baseline(localStorage,s.uid),canContinue=()=>active(s)&&enabled&&uiIdle();
   const items=await lib.inspect({lease:s,adapter,base,canContinue,progress});return lib.apply({lease:s,adapter,base,items,confirmed:true,assertPreserves:ArchiveSyncFence.assertPreserves,canContinue,progress})
  });
  if(!active(s))return;clearInterval(heartbeat);if(!outcome){paint('☁ 其他分頁同步中');return}
  if(outcome.results.some(x=>x.status==='downloaded'))pendingRefresh=true;
  if(pendingRefresh&&uiIdle()){archiveScopedDocBusy=true;try{await refresh();await window.ArchiveHandover?.activateScoped(s);pendingRefresh=false}finally{if(active(s))archiveScopedDocBusy=false}}
  if(!active(s))return;
  if(!enabled){paint('☁ 自動同步已關閉；已完成的資料保留');return}
  if(outcome.stopped){blocked=true;paint('⚠ '+outcome.conflicts.length+' 筆衝突，自動同步停止；請開啟雲端同步核對','error');return}
  paint('☁ 已核對 '+outcome.checked+' 筆館藏；更新 '+outcome.updated+' 筆'+(pendingRefresh?'；畫面待刷新':''),'success');
 }catch(e){if(active(s)){if(!enabled){paint('☁ 自動同步已關閉；已完成的資料保留，重新開啟時再次核對')}else{paint('⚠ 同步暫停：'+String(e.message||e).slice(0,160),'error');if(String(e.message||e)==='同步已暫停'){blocked=false;pendingRefresh=true;paint('☁ 暫停以保護目前操作；閒置後重新核對')}else if(uiIdle()){blocked=true}else pendingRefresh=true}}}
 finally{clearInterval(heartbeat);if(active(s)){running=false;button.disabled=!configured()}}
}
function ready(){if(!archiveScopedReadable()){stop();return}if(active(session))return;session=archiveScopedLease;if(!configured()){paint('☁ Firestore 或安全同步鎖尚未就緒');return}try{enabled=localStorage.getItem(key(session.uid))==='true'}catch(_){enabled=false}paint(enabled?'☁ 自動同步已開啟，等待核對':'☁ 尚未開啟自動同步');poll=setInterval(()=>{if(enabled&&!blocked&&uiIdle()&&!document.hidden)void run()},300000);if(enabled)schedule()}
button.addEventListener('click',()=>{if(!active(session)||!configured())return;const s=session;if(enabled){enabled=false;blocked=false;clearTimeout(timer);timer=null;localStorage.setItem(key(s.uid),'false');paint(running?'☁ 正在安全停止；等待當前操作返回':'☁ 自動同步已關閉',running?'working':'idle');return}if(!confirm('已另存本機完整備份？開啟後，所有館區以同帳號 Firestore 直接同步。雙邊衝突停止；不自動刪除原件。大量資料首次同步會消耗 Firestore 讀寫及儲存配額。'))return;localStorage.setItem(key(s.uid),'true');enabled=true;blocked=false;paint('☁ 自動同步已開啟');schedule(0)});
window.addEventListener('archive:local-ready',ready);window.addEventListener('archive:local-changed',()=>schedule());window.addEventListener('online',()=>schedule());window.addEventListener('focus',()=>schedule());document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});window.addEventListener('pagehide',stop);
globalThis.ArchiveScopedCloud=Object.freeze({stop,schedule});ready();
})();