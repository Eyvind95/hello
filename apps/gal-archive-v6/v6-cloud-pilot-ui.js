(()=>{'use strict';
const $=id=>document.getElementById(id),auth=globalThis.GalArchiveV6GalleryAuth,config=globalThis.GalArchiveV6CloudPilotConfig,root=document.querySelector('main');
const valid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v),enabled=config?.enabled===true&&typeof config.region==='string'&&/^[a-z]+-[a-z]+[0-9]$/.test(config.region)&&config.callableName==='galArchiveV6Cloud';
const label={empty:'本機與雲端皆空',equal:'相同版本；只核對共同版本索引','push-new':'上傳本機新增輪迴','pull-new':'新增雲端輪迴至本機','push-update':'上傳本機單邊更新','pull-update':'保存本機快照後下載雲端單邊更新',conflict:'雙邊變更、刪除或缺少共同版本證據；停止'};
let lease=null,client=null,adapter=null,busy=false,plan=null,receipt=null;
const active=h=>h&&h===lease&&auth.isActive(h),text=(id,s)=>{$(id).textContent=s};
function controls(){
 const ok=active(lease),ready=ok&&!!client;
 $('cloudPilotConnect').disabled=!ok||busy||!enabled;
 $('cloudPilotList').disabled=!ready||busy;
 $('cloudPilotCycle').disabled=!ready||busy||$('cloudPilotCycle').options.length<=1;
 $('cloudPilotPreview').disabled=!ready||busy||!valid($('cloudPilotCycle').value);
 const allowed=ready&&!busy&&plan?.cycleId===$('cloudPilotCycle').value&&!['conflict','empty'].includes(plan.choice);
 $('cloudPilotConfirm').disabled=!allowed;$('cloudPilotApply').disabled=!allowed||!$('cloudPilotConfirm').checked;
 $('cloudPilotDownload').disabled=!ok||busy||!receipt
}
function resetPlan(){if(plan)client?.cancel(plan.token);plan=null;receipt=null;$('cloudPilotConfirm').checked=false;text('cloudPilotPlan','');text('cloudPilotReceipt','');controls()}
function resetList(){const s=$('cloudPilotCycle');s.replaceChildren(new Option('請先核對清冊',''));text('cloudPilotListStatus','');resetPlan()}
async function work(fn){
 const h=lease;if(!active(h)||busy)return;busy=true;controls();
 try{await fn(h);h.guard()}
 catch(e){if(active(h))text('cloudPilotStatus','停止：'+String(e.message||e))}
 finally{if(active(h)){busy=false;controls()}}
}
async function authorize(h){
 if(!enabled)throw Error('正式連線尚未核定啟用');
 h.guard();const user=firebase.auth().currentUser;
 if(!user||user.uid!==h.uid||typeof user.getIdTokenResult!=='function')throw Error('缺少 Google 試行授權');
 const token=await user.getIdTokenResult(true);h.guard();
 if(!active(h)||firebase.auth().currentUser?.uid!==h.uid||token?.claims?.galArchiveV6Cloud!==true||token?.claims?.firebase?.sign_in_provider!=='google.com')throw Error('未獲 Google 帳號雲端試行授權')
}
$('cloudPilotConnect').onclick=()=>work(async h=>{
 resetList();client=null;adapter=null;controls();text('cloudPilotGate','正在核對試行授權…');
 try{
  await authorize(h);const functions=firebase.app().functions(config.region),call=functions.httpsCallable(config.callableName);h.guard();
  adapter=GalArchiveV6CloudTransport.create({lease:h,currentUid:()=>firebase.auth().currentUser?.uid||null,call});
  const baseline=GalArchiveV6CloudSync.baselineStore(localStorage,h.uid);
  client=GalArchiveV6CloudSync.create({lease:h,adapter,baseline,assertPreserves:ArchiveSyncFence.assertPreserves,worldAllowed:async w=>{
   if(['sentinel','adventure','road'].includes(w))return true;const [known]=await h.execute('cycles',[{store:'worlds',type:'get',key:w}]);h.guard();return known?.id===w
  }});
  text('cloudPilotGate','已核對試行授權；尚未讀取或寫入雲端。');text('cloudPilotStatus','請手動核對清冊。')
 }catch(e){if(active(h))text('cloudPilotGate','試行授權未通過：'+String(e.message||e));throw e}
});
$('cloudPilotList').onclick=()=>work(async h=>{
 if(!client)return;resetList();await authorize(h);text('cloudPilotStatus','正在唯讀核對清冊…');
 const [local]=await h.execute('cycles',[{store:'cycles',type:'all'}]);h.guard();
 const ids=new Map();for(const r of local){if(!valid(r.id)||ids.has(r.id))throw Error('本機清冊 ID 不符');ids.set(r.id,{local:r.title||r.id})}
 let cursor=null,pages=0,remoteCount=0;const seen=new Set();
 do{
  if(++pages>100)throw Error('雲端清冊超過試行限制');
  const page=await adapter.listPointers(cursor);h.guard();
  for(const p of page.pointers){GalArchiveV6CloudGeneration.validate(p,p.cycleId);if(!valid(p.cycleId)||seen.has(p.cycleId)||p.cycleId<=(cursor||''))throw Error('雲端清冊重複或錯序');seen.add(p.cycleId);remoteCount++;ids.set(p.cycleId,{...ids.get(p.cycleId),remote:true})}
  if(page.nextCursor!==null&&page.nextCursor<=(cursor||''))throw Error('雲端清冊游標未前進');cursor=page.nextCursor
 }while(cursor!==null);
 if(!active(h))return;
 const select=$('cloudPilotCycle');for(const [id,v] of [...ids].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))select.add(new Option((v.local||id)+'｜'+(v.local?'本機':'')+(v.remote?' 雲端':''),id));
 text('cloudPilotListStatus','本機 '+local.length+' 輪；雲端 '+remoteCount+' 輪。清冊並非跨頁原子快照，執行前仍會重查。');text('cloudPilotStatus','清冊核對完成，尚未寫入。')
});
$('cloudPilotCycle').onchange=()=>{resetPlan();text('cloudPilotStatus','請重新預檢目前輪迴。')};
$('cloudPilotConfirm').onchange=controls;
$('cloudPilotPreview').onclick=()=>work(async h=>{
 if(!client)return;resetPlan();await authorize(h);const id=$('cloudPilotCycle').value,p=await client.prepare(id);h.guard();if(!active(h)||$('cloudPilotCycle').value!==id){client.cancel(p.token);return}plan=p;
 text('cloudPilotPlan',[label[p.choice],'本機：'+(p.localTitle||'無')+'｜'+(p.localHash||'無'),'雲端：'+(p.remoteTitle||'無')+'｜'+(p.remoteHash||'無'),'共同版本：'+(p.base||'未建立')].join('\n'));text('cloudPilotStatus','唯讀預檢完成，尚未寫入。')
});
$('cloudPilotApply').onclick=()=>work(async h=>{
 if(!plan||!client||!$('cloudPilotConfirm').checked||['empty','conflict'].includes(plan.choice)||plan.cycleId!==$('cloudPilotCycle').value)return;
 if(!confirm('確認此次操作：'+label[plan.choice]+'？'))return;
 const p=plan;plan=null;$('cloudPilotConfirm').checked=false;receipt=null;text('cloudPilotReceipt','');await authorize(h);text('cloudPilotStatus','正在執行與回讀，勿切換帳號或關閉頁面…');
 try{const result=await client.apply(p.token,{confirmed:true});h.guard();receipt={format:'gal-archive-v6-cloud-sync-receipt',cycleId:p.cycleId,...result};text('cloudPilotReceipt',JSON.stringify(receipt,null,2));text('cloudPilotStatus','同步及兩端版本核對完成。')}
 catch(e){client.cancel(p.token);throw e}
});
$('cloudPilotDownload').onclick=()=>{if(active(lease)&&receipt)auth.download(lease,JSON.stringify(receipt,null,2),'V6_單輪同步收據.json')};
root.addEventListener('gallery:ready',()=>{text('cloudPilotGate',enabled?'部署設定存在，尚待核對 Google 專用授權。':'正式雲端連線未核定：目前所有雲端操作關閉。');controls()});
auth.start(root,async h=>{lease=h},()=>{lease=null;client=null;adapter=null;plan=null;receipt=null;busy=false});
})();
