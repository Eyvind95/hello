'use strict';
const $=id=>document.getElementById(id);
$('releaseVersion').textContent='V'+chrome.runtime.getManifest().version;
const CHAT_PATTERN=/^\/(?:c\/[a-zA-Z0-9-]+|g\/[^/]+\/c\/[a-zA-Z0-9-]+)\/?$/;
let tab=null,chat=null;
const sendTab=message=>new Promise(resolve=>{if(!tab?.id)return resolve(null);chrome.tabs.sendMessage(tab.id,message,response=>resolve(chrome.runtime.lastError?null:response))});
function notice(message,bad=false){$('status').textContent=message;$('status').className='notice '+(bad?'bad':'good')}
(async()=>{
 try{
  [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  const u=new URL(tab?.url||'');if(u.origin==='https://chatgpt.com'&&CHAT_PATTERN.test(u.pathname))chat=u.pathname.replace(/\/$/,'');
 }catch(_){}
 $('predecessorTitle').value=String(tab?.title||'').replace(/\s*[-–|]\s*ChatGPT\s*$/i,'');
 $('current').textContent=chat?'目前對話：'+chat+'\n獨立 JSON 掃描，不上傳':'請開啟 ChatGPT 具體對話，或使用上方 Gal AI 獨立掃描器';
 for(const id of ['predecessorUp','predecessorTestTen','predecessorTestTwenty','predecessorConfig'])$(id).disabled=!chat;
 await refreshPredecessorSaved();
})().catch(e=>notice('讀取頁面失敗：'+String(e.message||e),true));

$('predecessorUp').onclick=async()=>{if(!chat)return notice('請先開啟 ChatGPT 聊天',true);const title=$('predecessorTitle').value.trim();if(!title)return notice('請填寫聊天名稱',true);const r=await sendTab({type:'predecessor-history-up',title});notice(r?.ok?'已開始；請回聊天頁面查看向上掃描狀態。':'無法開始：'+(r?.error||'請重新整理該聊天頁面'),!r?.ok)};

$('predecessorTestTen').onclick=async()=>{if(!chat)return notice('請先開啟 ChatGPT 聊天',true);const title=$('predecessorTitle').value.trim();if(!title)return notice('請填寫聊天名稱',true);const r=await sendTab({type:'predecessor-history-up',title,sample:true});notice(r?.ok?'已開始最近十則測試；請回聊天頁面。':'無法開始：'+(r?.error||'請重新整理該聊天頁面'),!r?.ok)};

$('predecessorTestTwenty').onclick=async()=>{if(!chat)return notice('請先開啟 ChatGPT 聊天',true);const title=$('predecessorTitle').value.trim();if(!title)return notice('請填寫聊天名稱',true);const r=await sendTab({type:'predecessor-history-up',title,sample:20});notice(r?.ok?'已開始最近二十則測試；請回聊天頁面。':'無法開始：'+(r?.error||'請重新整理該聊天頁面'),!r?.ok)};

// Toolbar entry points for the existing predecessor scanner; never start a fresh scan on a resume error.
async function refreshPredecessorSaved(){
  const info=$('predecessorSaved'),resume=$('predecessorResume');
  resume.disabled=true;
  if(!chat){info.textContent='請先開啟具體 ChatGPT 聊天';return}
  const result=await sendTab({type:'predecessor-popup-status',chat});
  if(!result?.ok){info.textContent='無法讀取保全：'+(result?.error||'頁面助手尚未連線');return}
  const pinned=result.pinned,candidate=result.candidate;
  info.textContent=pinned?'已記住 '+pinned.count+' 則｜'+pinned.runId+'\nSHA-256 '+pinned.hash:'尚無已記住保全；請使用完整掃描設定匯入';
  if(candidate&&(!pinned||candidate.count>pinned.count))info.textContent+='\n另有候選 '+candidate.count+' 則｜請到完整掃描設定核定';
  resume.disabled=!pinned||result.busy;
  if(result.busy)info.textContent+='\n本聊天正在操作，或仍有待關閉的保全面板';
}
$('predecessorResume').onclick=async()=>{
  if(!chat)return notice('請先開啟 ChatGPT 聊天',true);
  const title=$('predecessorTitle').value.trim();if(!title)return notice('請填寫聊天名稱',true);
  $('predecessorResume').disabled=true;
  const result=await sendTab({type:'predecessor-popup-resume',chat,title});
  notice(result?.ok?'已開始保全續掃；請回聊天頁面查看狀態。':'無法續掃：'+(result?.error||'頁面助手尚未連線'),!result?.ok);
  await refreshPredecessorSaved();
};
$('predecessorConfig').onclick=async()=>{
  if(!chat)return notice('請先開啟 ChatGPT 聊天',true);
  const result=await sendTab({type:'predecessor-popup-config',chat});
  notice(result?.ok?'已開啟完整掃描設定；請回聊天頁面操作。':'無法開啟：'+(result?.error||'頁面助手尚未連線'),!result?.ok);
};
