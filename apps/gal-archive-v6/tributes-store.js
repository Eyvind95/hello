(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./tributes-core'):root.GalArchiveV6Tributes);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6TributeStore=api})(globalThis,function(c){
'use strict';
const DB=Object.freeze({general:'gal-archive-v6-tributes',heart:'gal-archive-v6-heart-tributes'});
function name(z){if(!Object.hasOwn(DB,z))throw Error('未知文章館區');return DB[z]}
function guard(db,z){if(db.name!==name(z)||db.version!==1||db.objectStoreNames.length!==3||!['articles','catalog','heads'].every(k=>db.objectStoreNames.contains(k)))throw Error('文章資料庫不符')}
function open(idb,z){return new Promise((resolve,reject)=>{const q=idb.open(name(z),1);q.onupgradeneeded=()=>{q.result.createObjectStore('articles',{keyPath:'hash'});q.result.createObjectStore('catalog',{keyPath:'hash'});q.result.createObjectStore('heads',{keyPath:'assignmentId'})};q.onsuccess=()=>{try{guard(q.result,z);q.result.onversionchange=()=>q.result.close();resolve(q.result)}catch(e){q.result.close();reject(e)}};q.onerror=()=>reject(q.error);q.onblocked=()=>reject(Error('文章資料庫開啟受阻'))})}
function transact(db,z,mode,work){guard(db,z);return new Promise((resolve,reject)=>{const t=db.transaction(['articles','catalog','heads'],mode);let val,err;const ok=v=>{val=v},safe=fn=>()=>{try{fn()}catch(e){err=e;t.abort()}};t.oncomplete=()=>resolve(val);t.onabort=()=>reject(err||t.error||Error('交易中止'));t.onerror=()=>{};try{work(t.objectStore('articles'),t.objectStore('catalog'),t.objectStore('heads'),ok,safe)}catch(e){err=e;t.abort()}})}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function save(db,z,bytes){const v=await c.verify(bytes,z);return transact(db,z,'readwrite',(a,m,h,ok,safe)=>{const old=a.get(v.hash),meta=m.get(v.hash),head=h.get(v.summary.assignmentId);let pending=3;const done=safe(()=>{if(--pending)return;
 if(old.result||meta.result){if(!old.result||!meta.result||!same(meta.result,v.summary)||!same(old.result.summary,v.summary))throw Error('文章索引衝突');const x=new Uint8Array(old.result.bytes);if(x.length!==v.bytes.length||!x.every((b,i)=>b===v.bytes[i]))throw Error('既有文章位元組衝突');ok({added:false,hash:v.hash});return}
 c.next(head.result,v);a.add({hash:v.hash,bytes:v.bytes,summary:v.summary});m.add(v.summary);h.put(v.summary);ok({added:true,hash:v.hash});
 });old.onsuccess=done;meta.onsuccess=done;head.onsuccess=done})}
function list(db,z){return transact(db,z,'readonly',(a,m,h,ok,safe)=>{const q=m.getAll();q.onsuccess=safe(()=>ok(q.result))})}
async function load(db,z,hash){const r=await transact(db,z,'readonly',(a,m,h,ok,safe)=>{const q=a.get(hash),p=m.get(hash);let left=2;const done=safe(()=>{if(--left)return;if(!q.result||!p.result||!same(q.result.summary,p.result))throw Error('文章或索引缺失');ok(q.result)});q.onsuccess=done;p.onsuccess=done});const v=await c.verify(r.bytes,z);if(v.hash!==hash||!same(r.summary,v.summary))throw Error('文章回讀雜湊不符');return v}

function scoped(lease,z){
 name(z);const zone=z==='heart'?'heart-tributes':'tributes',guard=()=>lease.guard();
 const read=(store,key)=>({store,type:'get',key});
 async function list(){guard();const [rows]=await lease.execute(zone,[{store:'catalog',type:'all'}]);guard();return rows}
 async function save(bytes){
  guard();const v=await c.verify(bytes,z);guard();
  const out=await lease.atomicUpdate(zone,[read('articles',v.hash),read('catalog',v.hash),read('heads',v.summary.assignmentId)],([old,meta,head])=>{
   if(old||meta){if(!old||!meta||!same(meta,v.summary)||!same(old.summary,v.summary))throw Error('文章索引衝突');const x=new Uint8Array(old.bytes);if(x.length!==v.bytes.length||!x.every((b,i)=>b===v.bytes[i]))throw Error('既有文章位元組衝突');return {writes:[],result:{added:false,hash:v.hash}}}
   c.next(head,v);return {writes:[{store:'articles',type:'add',value:{hash:v.hash,bytes:v.bytes,summary:v.summary}},{store:'catalog',type:'add',value:v.summary},{store:'heads',type:'put',value:v.summary}],result:{added:true,hash:v.hash}}
  });guard();return out.result
 }
 async function load(hash){
  guard();const [r,p]=await lease.execute(zone,[read('articles',hash),read('catalog',hash)]);guard();if(!r||!p||!same(r.summary,p))throw Error('文章或索引缺失');
  const v=await c.verify(r.bytes,z);guard();if(v.hash!==hash||!same(r.summary,v.summary))throw Error('文章回讀雜湊不符');return v
 }
 return Object.freeze({list,save,load});
}

// The embedded reader is a read-only view over the same account-scoped stores as the central catalog.
function mountReader(link,zone,getLease){
 const doc=link.ownerDocument,panel=doc.createElement('section');panel.className='gallery-tools';panel.hidden=true;link.parentElement.after(panel);let subject='',subjects=[],epoch=0;
 const el=(tag,t)=>{const e=doc.createElement(tag);if(t!==undefined)e.textContent=t;return e};
 function reset(name='',names=[name]){subject=name;subjects=[...new Set([name,...names])];epoch++;panel.hidden=true;panel.replaceChildren();link.removeAttribute('aria-current')}
 function valid(e,lease){try{return e===epoch&&!panel.hidden&&getLease()===lease&&lease.guard()}catch(_){return false}}
 link.addEventListener('click',async event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||!subject)return;
  const lease=getLease();if(!lease)return;event.preventDefault();
  if(!panel.hidden){reset(subject,subjects);return}
  const name=subject,names=[...subjects],e=++epoch;panel.hidden=false;link.setAttribute('aria-current','true');
  const title=el('h3',name+'・評語與感言'),status=el('p','正在讀取本帳號已保存文章…'),list=el('div'),article=el('article'),close=el('button','關閉評語與感言'),central=el('a','開啟主館評語與感言');
  close.type='button';close.onclick=()=>reset(subject,subjects);central.href='./tributes.html?zone=all';panel.replaceChildren(title,status,list,article,close,doc.createTextNode('　'),central);
  try{const db=scoped(lease,zone),rows=(await db.list()).filter(r=>names.includes(r.subject)).sort((a,b)=>a.scope.localeCompare(b.scope)||a.author.localeCompare(b.author,'zh-Hant')||b.revision-a.revision);
   if(!valid(e,lease))return;status.textContent=rows.length?'已收錄 '+rows.length+' 個文章版本，與主館共用資料':'尚未收錄此人物的投稿；請由主館一次匯入，不需在這裡重複匯入。';
   let selection=0;
   for(const row of rows){const item=el('div'),button=el('button','閱讀');item.className='catalog-entry';button.type='button';item.append(el('span',row.author+'｜'+c.SCOPES[row.scope]+'｜第'+row.revision+'版'),button);list.append(item);
    button.onclick=async()=>{const current=++selection;article.replaceChildren(el('p','正在核對正文…'));try{const v=await db.load(row.hash);if(!valid(e,lease)||current!==selection)return;article.replaceChildren(el('h3',v.article.author+'・第'+v.article.revision+'版'),el('h4','評語'),el('pre',v.article.review),el('h4','感言'),el('pre',v.article.reflection))}catch(err){if(valid(e,lease)&&current===selection)article.replaceChildren(el('p','讀取停止：'+err.message))}}
   }
  }catch(err){if(valid(e,lease))status.textContent='讀取停止：'+err.message}
 });
 return Object.freeze({reset});
}
return Object.freeze({DB,open,save,list,load,scoped,mountReader});
});