'use strict';
const authTest=require('./gallery-auth-test.cjs');
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),c=require('./v6-core'),scanner=require('../gal-archive/chrome-extension/predecessor-chat-core');
const root=path.resolve(__dirname,'..','..');
function raw(id,status='completed'){const rows=Array.from({length:24},(_,i)=>({id:'r'+i,index:i,role:i%2?'assistant':'user',text:i===2?'<img src=x onerror=alert(1)> 原文😀':'Synthetic '+i,identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]}));return {format:scanner.FORMAT,version:1,canonical:false,fidelity:'rendered-dom',status,runId:'run-'+id,title:'Synthetic',chatId:id,sourceUrl:'https://chatgpt.com/c/'+id,startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:rows.length,rows,warnings:[],error:status==='completed'?null:'synthetic partial',evidence:{bottomReached:true,topReached:status==='completed',bottomStableMs:3100,topStableMs:status==='completed'?8400:0,continuity:status==='completed',firstId:'r0',lastId:'r23'}}}
async function fixture(){const rawFiles=[raw('a'),raw('b','failed'),raw('c')],bytes=rawFiles.map(x=>Buffer.from(JSON.stringify(x))),bindings=await Promise.all(rawFiles.map(async(r,i)=>({slot:c.SLOTS[i],label:'Synthetic '+i,chatId:r.chatId,runId:r.runId,sha256:await c.digest(bytes[i]),bytes:bytes[i].length,count:r.count,status:r.status,start:i===1?2:0,end:23,scope:i===1?'user-authorized-partial':'complete-scan'})));return{bytes,manifest:{format:c.CONTRACT,version:1,reviewOnly:true,canonical:false,importable:false,bindings}}}
const allowed=new Set(["/apps/gal-archive-v6/v6-account-local.js","/apps/gal-archive-v6/gallery-auth.js",'/apps/gal-archive-v6/index.html','/apps/gal-archive-v6/v6.css','/apps/gal-archive-v6/v6-core.js','/apps/gal-archive-v6/heart-store.js','/apps/gal-archive-v6/v6-ui.js','/apps/gal-archive/chrome-extension/predecessor-chat-core.js']);
test('actual Chromium: isolated raw viewer, persistent bytes, duplicate/concurrent save, conflict, no legacy write',async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const context=await browser.newContext(),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  const origin='http://127.0.0.1:'+server.address().port,f=await fixture();
  await authTest.install(page,origin);await page.goto(origin+'/apps/gal-archive-v6/index.html');await authTest.login(page);
  a.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name),['gal-archive-v6-account:test-A:heart']);
  // Seed a synthetic legacy DB after proving the page did not open one.
  await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onupgradeneeded=()=>{q.result.createObjectStore('cycles',{keyPath:'id'});q.result.createObjectStore('worlds',{keyPath:'id'})};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});await new Promise((resolve,reject)=>{const t=db.transaction('cycles','readwrite');t.objectStore('cycles').add({id:'sentinel',text:'unchanged'});t.oncomplete=resolve;t.onerror=()=>reject(t.error)});db.close()});
  const uploadManifest=()=>page.locator('#manifest').setInputFiles({name:'synthetic-bindings.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(f.manifest))});
  const uploadRaw=i=>page.locator('#raw').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:f.bytes[i]});
  await uploadManifest();await page.locator('#slot').selectOption(c.SLOTS[1]);await uploadRaw(1);await page.locator('#preview').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('尚未保存'));
  a.match(await page.locator('#summary').textContent(),/原始 24 則｜核定 22 則｜排除 2 則｜failed/);
  a.equal(await page.locator('#rows article').count(),20);a.match(await page.locator('#rows article').first().textContent(),/#2/);a.equal(await page.locator('#rows img').count(),0);
  await page.locator('#next').click();a.equal(await page.locator('#rows article').count(),2);
  page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存至本機候選庫');
  page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('未覆寫'));
  const result=await page.evaluate(async({manifest,b0,b1})=>{const c=GalArchiveV6,s=GalArchiveV6HeartStore,scanner=GalPredecessorChat,lease=GalArchiveV6GalleryAuth.capture(),d1=s.scoped(lease,c,scanner),d2=s.scoped(lease,c,scanner);{
   const a=await Promise.all([d1.save(manifest,c.SLOTS[0],Uint8Array.from(b0)),d2.save(manifest,c.SLOTS[0],Uint8Array.from(b0))]);
   const same=structuredClone(manifest);same.bindings[0]=Object.fromEntries(Object.entries(same.bindings[0]).reverse());const duplicate=await d1.save(same,c.SLOTS[0],Uint8Array.from(b0));
   const bad=structuredClone(manifest);bad.bindings[1].start=1;let conflict=false;try{await d2.save(bad,c.SLOTS[1],Uint8Array.from(b1))}catch(e){conflict=String(e.message).includes('衝突')}
   const list=await d1.list();return {changed:a.sort(),duplicate,conflict,count:list.length,rows:await Promise.all(list.map(async x=>({slot:x.binding.slot,hash:await c.digest(await x.blob.arrayBuffer()),start:x.binding.start})))};
  }},{manifest:f.manifest,b0:[...f.bytes[0]],b1:[...f.bytes[1]]});
  a.deepEqual(result.changed,[false,true]);a.equal(result.duplicate,false);a.equal(result.conflict,true);a.equal(result.count,2);for(const r of result.rows){const b=f.manifest.bindings.find(x=>x.slot===r.slot);a.equal(r.hash,b.sha256);a.equal(r.start,b.start)}
  await page.locator('[data-zone=cycles]').click();a.equal(await page.locator('#heart').isVisible(),false);a.equal(await page.locator('#cycles').isVisible(),true);await page.locator('[data-zone=predecessors]').click();a.equal(await page.locator('#predecessors').isVisible(),true);await page.locator('[data-zone=heart]').click();
  await page.reload();await authTest.ready(page,'test-A');await uploadManifest();await page.waitForFunction(()=>document.querySelector('#saved').options.length===2);await page.locator('#saved').selectOption(f.manifest.bindings[1].sha256);await page.locator('#loadSaved').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('重新核對通過'));a.match(await page.locator('#summary').textContent(),/核定 22 則/);
  await page.locator('#slot').selectOption(c.SLOTS[0]);await uploadRaw(1);await page.locator('#preview').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('停止：'));a.equal(await page.locator('#save').isDisabled(),true);a.equal(await page.locator('#rows article').count(),0);
  const legacy=await page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});const data=await new Promise((resolve,reject)=>{const t=db.transaction('cycles','readonly'),q=t.objectStore('cycles').getAll();t.oncomplete=()=>resolve(q.result);t.onerror=()=>reject(t.error)});db.close();return{data,dbs:await indexedDB.databases()}});
  a.deepEqual(legacy.data,[{id:'sentinel',text:'unchanged'}]);a.deepEqual(legacy.dbs.map(x=>x.name).sort(),['gal-archive-v6-account:test-A:heart','gal-reincarnation-archive'].sort());a.deepEqual(errors,[]);a.ok(requests.every(x=>authTest.allowed(x,origin)));
  await authTest.switchTo(page,'test-B');a.equal(await page.locator('#saved option').count(),0);a.equal(await page.locator('#rows article').count(),0);
  await authTest.switchTo(page,'test-A');await uploadManifest();a.equal(await page.locator('#saved option').count(),2);
  const scopedResult=await page.evaluate(async({manifest,bytes})=>{const account=GalArchiveV6AccountLocal;let uid='scoped-A';const ctl=account.createLifecycle({idb:indexedDB,currentUid:()=>uid,onClear:()=>{},onReady:()=>{},onError:()=>{}}),a=await ctl.observe(uid);
   const first=GalArchiveV6HeartStore.scoped(a,GalArchiveV6,GalPredecessorChat),raw=Uint8Array.from(bytes);
   if(!await first.save(manifest,GalArchiveV6.SLOTS[0],raw)||await first.save(manifest,GalArchiveV6.SLOTS[0],raw))throw Error('duplicate');
   const list=await first.list();if(list.length!==1||await GalArchiveV6.digest(await list[0].blob.arrayBuffer())!==manifest.bindings[0].sha256)throw Error('bytes');
   uid='scoped-B';const b=await ctl.observe(uid);let stale=false;try{await first.list()}catch(e){stale=true};const empty=(await GalArchiveV6HeartStore.scoped(b,GalArchiveV6,GalPredecessorChat).list()).length===0;ctl.dispose();return {ok:true,stale,empty};
  },{manifest:f.manifest,bytes:[...f.bytes[0]]});a.deepEqual(scopedResult,{ok:true,stale:true,empty:true});
  await context.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
