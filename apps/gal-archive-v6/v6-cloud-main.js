/* Account-scoped automatic sync. Production remains locked until the verified
 * callable and App Check configuration are explicitly enabled. */
(()=>{'use strict';
const config=globalThis.GalArchiveV6CloudPilotConfig,$=id=>document.getElementById(id),button=$('scopedCloudAuto'),status=$('archiveAutoSyncStatus');
if(!button||!status)return;
const configured=config?.enabled===true&&/^[a-z]+-[a-z]+[0-9]$/.test(config.region||'')&&config.callableName==='galArchiveV6Cloud'&&typeof config.appCheckSiteKey==='string'&&config.appCheckSiteKey.length>0;
let session=null,enabled=false,running=false,timer=null,poll=null,pendingRefresh=false,appCheckReady=false;
const key=uid=>'gal-archive-v6-auto-enabled:'+uid,paint=(text,state='idle')=>{status.textContent=text;status.dataset.state=state;button.setAttribute('aria-pressed',String(enabled));button.textContent=enabled?'關閉自動同步':'開啟自動同步';button.disabled=!configured||!session};
function active(s){try{return s&&s===session&&archiveScopedReadable()&&s===archiveScopedLease&&s.guard()&&firebase.auth().currentUser?.uid===s.uid}catch(_){return false}}
function uiIdle(){return !archiveScopedDocBusy&&!archiveScopedInline&&!archiveScopedCycleDraft&&!archiveScopedWorldDraft&&!archiveScopedNativeDraft&&!archiveScopedImportDraft&&!archiveScopedSpecialPreview&&!window.ArchiveTimeMachine?.isOpen()&&!window.ArchiveObservatory?.isOpen()&&!window.ArchiveHandover?.isActive(world)&&$('archiveReplayModal').classList.contains('hidden')&&tab==='chat'&&!document.querySelector('#messageInput')?.value&&!document.querySelector('#bulkInput')?.value&&!(archiveScopedSectionDraft?.images?.length)&&!document.activeElement?.matches('textarea,input,select')}
function stop(){clearTimeout(timer);clearInterval(poll);timer=poll=null;session=null;enabled=false;running=false;pendingRefresh=false;paint(configured?'☁ 等待帳號確認':'☁ 正式雲端端點尚未部署')}
async function sdk(name){if(name==='firebase-functions'&&firebase.app().functions||name==='firebase-app-check'&&firebase.appCheck)return;await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://www.gstatic.com/firebasejs/8.10.1/'+name+'.js';s.onload=resolve;s.onerror=()=>reject(Error('雲端 SDK 載入失敗'));document.head.append(s)})}
async function clientFor(s){
 s.guard();const user=firebase.auth().currentUser;if(user?.uid!==s.uid)throw Error('登入帳號已變更');
 const token=await user.getIdTokenResult(true);if(!active(s)||token?.claims?.galArchiveV6Cloud!==true||token?.claims?.firebase?.sign_in_provider!=='google.com')throw Error('尚未獲得正式雲端同步授權');
 await sdk('firebase-app-check');if(!active(s))throw Error('帳號已變更');
 if(!appCheckReady){firebase.appCheck().activate(config.appCheckSiteKey,true);appCheckReady=true}
 await sdk('firebase-functions');if(!active(s))throw Error('帳號已變更');
 const adapter=GalArchiveV6CloudTransport.create({lease:s,currentUid:()=>firebase.auth().currentUser?.uid||null,call:firebase.app().functions(config.region).httpsCallable(config.callableName)}),baseline=GalArchiveV6CloudSync.baselineStore(localStorage,s.uid);
 const client=GalArchiveV6CloudSync.create({lease:s,adapter,baseline,assertPreserves:ArchiveSyncFence.assertPreserves,worldAllowed:async w=>{if(['sentinel','adventure','road'].includes(w))return true;const [row]=await s.execute('cycles',[{store:'worlds',type:'get',key:w}]);s.guard();return row?.id===w}});
 return {adapter,baseline,client}
}
function schedule(delay=1500){if(!configured||!active(session)||!enabled)return;clearTimeout(timer);timer=setTimeout(()=>{timer=null;void run()},delay)}
async function run(){
 const s=session;if(running||!active(s)||!enabled||document.hidden||navigator.onLine===false||!uiIdle())return;
 running=true;paint('☁ 正在核對本機與雲端版本','working');
 try{
  if(!navigator.locks)throw Error('瀏覽器未支援安全同步鎖');
  const outcome=await navigator.locks.request('gal-archive-v6-auto:'+s.uid,{mode:'exclusive',ifAvailable:true},async lock=>{
   if(!lock)return null;const {adapter,baseline,client}=await clientFor(s);if(!active(s)||!enabled)return null;
   return GalArchiveV6CloudAuto.run({lease:s,adapter,baseline,client,allowNew:true,canContinue:()=>active(s)&&enabled&&uiIdle()})
  });
  if(!active(s))return;if(!outcome){paint('☁ 其他分頁同步中');return}
  if(outcome.results.some(x=>x.localCommitted))pendingRefresh=true;
  if(pendingRefresh&&uiIdle()){archiveScopedDocBusy=true;try{await refresh();pendingRefresh=false}finally{if(active(s))archiveScopedDocBusy=false}}
  if(!active(s))return;
  paint('☁ 已核對 '+outcome.checked+'/'+outcome.total+' 輪；更新 '+outcome.updated+'，待人工 '+outcome.needsReview+(pendingRefresh?'；畫面待刷新':''),outcome.needsReview?'error':'success');
 }catch(e){if(active(s)){paint('⚠ 同步暫停：'+String(e.message||e).slice(0,160),'error');if(!uiIdle())pendingRefresh=true}}
 finally{if(active(s))running=false}
}
function ready(){if(!configured||!archiveScopedReadable()){stop();return}if(active(session))return;session=archiveScopedLease;try{enabled=localStorage.getItem(key(session.uid))==='true'}catch(_){enabled=false}paint(enabled?'☁ 自動同步已開啟，等待核對':'☁ 尚未開啟自動同步');poll=setInterval(()=>{if(enabled&&uiIdle()&&!document.hidden)void run()},120000);if(enabled)schedule()}
button.addEventListener('click',()=>{if(!active(session)||!configured)return;const s=session;if(enabled){enabled=false;clearTimeout(timer);timer=null;localStorage.setItem(key(s.uid),'false');paint('☁ 自動同步已關閉');return}if(!confirm('已另存本機完整備份？開啟後，同帳號已核對的單邊更新及新輪迴將自動同步。雙邊衝突與曾刪除的輪迴停止，不自動清除資料。現階段僅正史輪迴。'))return;localStorage.setItem(key(s.uid),'true');enabled=true;paint('☁ 自動同步已開啟');schedule(0)});
window.addEventListener('archive:local-ready',ready);window.addEventListener('archive:local-changed',()=>schedule());window.addEventListener('online',()=>schedule());window.addEventListener('focus',()=>schedule());document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});window.addEventListener('pagehide',stop);
globalThis.ArchiveScopedCloud=Object.freeze({stop,schedule});
ready();
})();