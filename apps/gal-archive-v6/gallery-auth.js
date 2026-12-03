/* Auth only: no Firestore or archive upload. One immutable UID per document. */
(()=>{'use strict';
const api=globalThis.GalArchiveV6AccountLocal,config={apiKey:'AIzaSyAP4hKop0wN9jrAN6_xx0fGhwInAAa5chI',authDomain:'eyvind95-182f0.firebaseapp.com',projectId:'eyvind95-182f0',storageBucket:'eyvind95-182f0.firebasestorage.app',messagingSenderId:'105770576221',appId:'1:105770576221:web:dd3a57ce4e051bda91a0b4',measurementId:'G-7HHMTE1W1T'};
let controller=null,lease=null,ready=false,root=null,auth=null,dead=false,pinned=null,unsubscribe=null,onRevoke=null;
const urls=new Set(),$=id=>document.getElementById(id);
function status(text){$('galleryAuthStatus').textContent=text}
function clear(){
 ready=false;lease=null;
 if(root){root.hidden=true;root.inert=true;try{onRevoke?.()}catch(_){}for(const n of root.querySelectorAll('input,textarea'))n.value='';root.remove()}
 for(const url of urls)URL.revokeObjectURL(url);urls.clear()
}
function fail(e){try{controller?.select(null)}catch(_){}clear();status('館區已鎖定：'+String(e?.message||e))}
function capture(){if(!ready||!lease)throw Error('館區尚未完成帳號驗證');lease.guard();return lease}
function isActive(handle){try{return !dead&&handle===lease&&!!handle.guard()}catch(_){return false}}
// A server-issued custom claim is an additional operational gate, not a
// same-origin browser security boundary or historical ownership proof.
async function requireLegacyOperator(handle){
 if(handle!==capture())throw Error('帳號工作階段不符');
 const user=auth.currentUser;if(!user||user.uid!==handle.uid||typeof user.getIdTokenResult!=='function')throw Error('缺少舊庫保全專用授權');
 const token=await user.getIdTokenResult(true);handle.guard();
 if(handle!==capture()||auth.currentUser?.uid!==handle.uid||token?.claims?.galArchiveLegacyPreserve!==true)throw Error('目前帳號未獲舊庫保全專用授權');
 return true
}
// A migration grant must bind this exact independently verified backup digest.
async function requireLegacyMigration(handle,manifestSha256){
 if(handle!==capture()||!/^[a-f0-9]{64}$/.test(manifestSha256))throw Error('遷移授權身分或雜湊不符');
 const user=auth.currentUser;if(!user||user.uid!==handle.uid||typeof user.getIdTokenResult!=='function')throw Error('缺少遷移專用授權');
 const token=await user.getIdTokenResult(true);handle.guard();
 if(handle!==capture()||auth.currentUser?.uid!==handle.uid||token?.claims?.galArchiveLegacyPreserve!==true||token?.claims?.galArchiveLegacyMigrationSha256!==manifestSha256)throw Error('未獲此備份與目前 Google 帳號綁定的遷移專用授權');
 return true
}
function objectUrl(handle,bytes,type){handle.guard();if(handle!==capture())throw Error('帳號已變更');const url=URL.createObjectURL(new Blob([bytes],{type}));urls.add(url);return url}
function revokeUrl(url){if(urls.has(url)){URL.revokeObjectURL(url);urls.delete(url)}}
function download(handle,bytes,filename,type='application/json'){
 const url=objectUrl(handle,bytes,type);
 const a=document.createElement('a');a.href=url;a.download=filename;a.click();
 setTimeout(()=>revokeUrl(url),60000)
}
async function start(main,initialize,cleanup=null,{migrationAccess=false}={}){
 root=main;onRevoke=cleanup;root.hidden=true;root.inert=true;
 const login=$('galleryLogin'),logout=$('galleryLogout');
 try{
  if(!api||!globalThis.firebase?.auth)throw Error('Google 驗證模組無法載入');
  const app=firebase.apps[0]||firebase.initializeApp(config);auth=app.auth();
  controller=api.create({idb:indexedDB,currentUid:()=>auth.currentUser?.uid||null,migrationAccess,onClear:reason=>{ready=false;lease=null;root.hidden=true;root.inert=true;if(reason==='migration'){dead=true;clear();login.disabled=true;logout.disabled=true;status('此帳號正在遷移，館區已清除。完成後請重新載入。')}}});
  login.onclick=async()=>{login.disabled=true;try{const p=new firebase.auth.GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'});await auth.signInWithPopup(p)}catch(e){if(!dead)status('登入失敗：'+e.message)}finally{if(!dead)login.disabled=!!auth.currentUser}};
  logout.onclick=async()=>{controller.select(null);clear();try{await auth.signOut()}catch(e){fail(e)}};
  try{await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)}catch(e){console.warn('登入保持設定：',e)}
  unsubscribe=auth.onAuthStateChanged(async user=>{
   if(dead)return;const uid=user?.uid||null;
   if(pinned!==null&&pinned!==uid){dead=true;controller.dispose();clear();login.disabled=true;logout.disabled=true;status('帳號已切換，重新載入館區。');setTimeout(()=>location.reload(),0);return}
   if(uid&&pinned===uid)return;
   login.disabled=!!uid;logout.disabled=!uid;
   if(!uid){controller.select(null);status('請先 Google 登入。未登入不開啟資料庫。');return}
   pinned=uid;
   try{
    const token=controller.select(uid),guard=()=>{controller.assertActive(token);return true};
    const handle=Object.freeze({uid,guard,execute:(zone,ops)=>controller.execute(token,zone,ops),atomicUpdate:(zone,reads,planner)=>controller.atomicUpdate(token,zone,reads,planner),withCloudRow:work=>controller.withCloudRow(token,work),withLiveProjection:work=>controller.withLiveProjection(token,work),...(migrationAccess?{withMigration:work=>controller.withMigration(token,work)}:{})});
    lease=handle;await initialize(handle);guard();if(dead||handle!==lease)return;
    ready=true;root.inert=false;root.hidden=false;root.dispatchEvent(new Event('gallery:ready'));status('已登入：'+(user.email||'Google 帳號')+'。僅使用本帳號的獨立本機館藏。')
   }catch(e){if(!dead&&auth.currentUser?.uid===uid)fail(e)}
  },fail);
  window.addEventListener('pagehide',()=>{dead=true;unsubscribe?.();controller.dispose();clear()},{once:true});
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 }catch(e){fail(e)}
}
globalThis.GalArchiveV6GalleryAuth=Object.freeze({start,capture,isActive,download,objectUrl,revokeUrl,requireLegacyOperator,requireLegacyMigration});
})();
