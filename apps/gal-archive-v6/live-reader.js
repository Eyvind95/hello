(function(root){'use strict';
const labels={original:'原始聊天後續',supplement:'補充聊天後續',tea:'茶話會後續',heart:'聊心裡後續'};
function mount(host,{auth,getLease}){let epoch=0,urls=[],rows=[],page=0,images=new Map(),generationList=[],selected='';
const el=(t,v)=>{const n=host.ownerDocument.createElement(t);if(v!==undefined)n.textContent=v;return n};
function release(){for(const u of urls)try{auth.revokeUrl(u)}catch(_){}urls=[]}
function clear(){epoch++;release();host.replaceChildren();rows=[];images.clear();generationList=[];page=0;selected=''}
async function show(p,filters={}){clear();const seq=epoch,h=getLease();if(!h)return;const current=()=>{try{return seq===epoch&&h===getLease()&&h.guard()}catch(_){return false}};
 generationList=p.ordered.map(g=>({g,route:p.routes.get(g.data.generationId)})).filter(({route:r})=>r?.personId&&(!filters.personId||filters.personId===r.personId)&&(!filters.scope||filters.scope===r.scope)&&(!filters.cycleId||filters.cycleId===r.cycleId));
 if(!generationList.length){host.append(el('p','尚無此範圍的持續聊天紀錄。'));return}
 const total=generationList.reduce((n,x)=>n+(p.chain.turns.get(x.route.generationId)?.length||0),0),select=el('select'),status=el('p',generationList.length+' 世代；'+total+' 回合已核對。'),body=el('div'),controls=el('div'),prev=el('button','上一頁'),next=el('button','下一頁'),indicator=el('span');
 controls.className='actions';prev.type=next.type='button';const lab=el('label','世代');lab.append(select);controls.append(prev,indicator,next);host.append(status,lab,controls,body);
 for(const {g,route:r} of generationList){const o=el('option',(p.c.manifest.people.find(x=>x.id===r.personId)?.name||r.personId)+'｜'+(labels[r.scope]||'既有世代・待分類')+'｜'+g.data.createdAt+'｜'+(p.chain.turns.get(r.generationId)?.length||0)+' 回合'+(r.cycleId?'｜'+(p.cycles.find(c=>c.id===r.cycleId)?.title||'已綁定輪迴') :''));o.value=r.generationId;select.append(o)}
 async function draw(){const turnEpoch=++epoch;const alive=()=>{try{return turnEpoch===epoch&&h===getLease()&&h.guard()}catch(_){return false}};release();body.replaceChildren();prev.disabled=next.disabled=true;select.disabled=false;selected=select.value;rows=p.chain.turns.get(selected)||[];const shown=rows.slice(page*10,page*10+10);indicator.textContent=rows.length?(page+1)+' / '+Math.ceil(rows.length/10)+'（'+rows.length+' 回合）':'尚無回合';const entry=generationList.find(x=>x.route.generationId===selected);if(entry?.g.data.parentGenerationId)body.append(el('p','接續父世代：'+entry.g.data.parentGenerationId+'｜錨點 SHA-256 '+entry.g.data.parentTurnSha256));
  try{images=await root.GalArchiveV6Live.readImages(h,shown);if(!alive())return;for(const {data:d,hash} of shown){for(const [role,t] of [['user',d.request.playerText],['assistant',d.request.assistantText]]){const a=el('article');a.className=role==='user'?'user':'assistant';const whif=role==='user'&&/(?:^|\n)\s*(?:我|他)[：:]/u.test(t);a.append(el('header','#'+d.sequence+'｜'+(role==='user'?'玩家原始訊息'+(whif?'・含 WHIF 轉貼正文':''):'GPT・已準備回覆（送達未驗證）')+'｜'+d.savedAt),el('pre',t));for(const at of d.request.attachments.filter(x=>x.role===role)){const blob=images.get(at.sha256);a.append(el('p','附件 '+(at.ordinal+1)+'｜'+(blob?'原件已核對':at.status+'（尚無原圖）')));if(blob){const img=el('img');img.alt='回合附件 '+(at.ordinal+1);img.loading='lazy';const u=auth.objectUrl(h,blob,blob.type);urls.push(u);img.src=u;a.append(img)}}body.append(a)}const detail=el('details');detail.append(el('summary','本回合原始證據'),el('pre',hash+'\n'+JSON.stringify(d,null,2)));body.append(detail)}prev.disabled=page===0;next.disabled=(page+1)*10>=rows.length}catch(e){if(alive())body.append(el('p','閱讀停止：'+e.message))}
 }
 select.onchange=()=>{page=0;void draw()};prev.onclick=()=>{if(page>0){page--;void draw()}};next.onclick=()=>{page++;void draw()};if(current())await draw()
}
return Object.freeze({clear,show})}
root.GalArchiveV6LiveReader=Object.freeze({mount,labels});
})(globalThis);
