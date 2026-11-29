'use strict';
const authTest=require('./gallery-auth-test.cjs');
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),c=require('./candidate-core'),base=require('./v6-core'),gate=require('./v6-import-gate.cjs');
const root=path.resolve(__dirname,'../..'),buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const heart={format:base.CONTRACT,version:1,reviewOnly:true,canonical:false,importable:false,bindings:base.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
async function fixture(){
 const rows=[{id:'user|turn:u',index:0,role:'user',text:'甲😀<img src=x>',identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]}],raw={format:'gal-predecessor-chat',version:1,canonical:false,chatId:'ordinary',runId:'run',status:'completed',count:1,rows,evidence:{topReached:true,bottomReached:true,continuity:true}};
 const sourceBytes=buf(raw),sourceSha256=hash(sourceBytes),manager='Fixture',g=gate.operator({heartManifest:heart,sourceRegistry:[{sha256:sourceSha256,chatId:raw.chatId,reviewId:'route-review',managers:[manager],modes:['unbound']}]});
 const p=await g.plan('unbound',{sourceBytes,sourceSha256,manager,refs:[{sourceId:rows[0].id,index:0,rangeUtf16:[0,rows[0].text.length],cycle:null,tab:'realChatLogs'}]});
 const p2=await g.plan('unbound',{sourceBytes,sourceSha256,manager,refs:[{sourceId:rows[0].id,index:0,rangeUtf16:[0,1],cycle:null,tab:'realChatLogs'}]});
 const group={format:'gal-archive-v6-offline-preview',version:1,mode:'research-groups',zone:'cycles',kind:'cycle-archaeology',status:'preview-only',reviewOnly:true,canonical:false,importable:false,result:{format:'gal-archive-v6-research-groups-preview',status:'preview-only',canonical:false,importable:false,counts:{groups:1},groups:[{canonical:false,importable:false,title:'Synthetic research',fragments:[{text:'末'},{text:'首'}]}]}};
 const files=[p,p2,group].map(buf),entries=files.map((b,i)=>({sha256:hash(b),bytes:b.length,mode:i===2?'research-groups':'unbound',zone:i===2?'cycles':'predecessors',reviewId:'review-'+i,label:'Candidate '+i}));
 return {files,approval:{format:c.FORMAT,version:1,reviewOnly:true,canonical:false,importable:false,entries}};
}
const allowed=new Set(["v6-account-local.js","gallery-auth.js",'candidates.html','v6.css','v6-core.js','candidate-core.js','candidate-store.js','candidate-ui.js','candidate-catalog.js']);
test('Chromium candidate UI, exact byte storage, independent zones, additive restore and atomic conflict',async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,n=p.split('/').pop();if(n==='seed.html'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>seed</title>')}if(!p.startsWith('/apps/gal-archive-v6/')||!allowed.has(n)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',n.endsWith('.js')?'application/javascript':n.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,'apps/gal-archive-v6',n)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),page=await ctx.newPage(),f=await fixture(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  // Create old v1 candidate store before opening v2. Migration must retain exact bytes.
  await page.goto(origin+'/apps/gal-archive-v6/seed.html');
  const v=await c.verify(f.files[0],f.approval,heart,'predecessors');
  await page.evaluate(async(record)=>{const d=await new Promise((resolve,reject)=>{const q=indexedDB.open('gal-archive-v6-predecessor-candidates',1);q.onupgradeneeded=()=>q.result.createObjectStore('packages',{keyPath:'hash'});q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)});await new Promise((resolve,reject)=>{const t=d.transaction('packages','readwrite');t.objectStore('packages').add(record);t.oncomplete=resolve;t.onabort=()=>reject(t.error)});d.close()},v.record);
  await authTest.install(page,origin);await page.goto(origin+'/apps/gal-archive-v6/candidates.html?zone=predecessors');await authTest.login(page,['gal-archive-v6-predecessor-candidates']);
  a.equal(await page.locator('#saved option').count(),0);a.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name).sort(),['gal-archive-v6-account:test-A:predecessor-candidates','gal-archive-v6-predecessor-candidates'].sort());
  const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+'.json',mimeType:'application/json',buffer:b});
  const manifests=async()=>{await upload('heart',buf(heart));await upload('approval',buf(f.approval))};
  await manifests();await upload('candidate',f.files[0]);await page.locator('#preview').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('尚未保存'));
  a.match(await page.locator('#units').textContent(),/甲😀<img src=x>/);a.equal(await page.locator('#units img').count(),0);
  page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='保存：新增 1，相同 0');
  page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='保存：新增 0，相同 1');
  const dl=page.waitForEvent('download');await page.locator('#export').click();const download=await dl,backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));a.equal(backup.records.length,1);a.deepEqual(Buffer.from(backup.records[0].data,'base64'),f.files[0]);a.equal((await page.evaluate(()=>indexedDB.databases())).find(x=>x.name==='gal-archive-v6-predecessor-candidates').version,1);
  await page.locator('#zone').selectOption('cycles');await page.waitForFunction(()=>document.querySelector('#status').textContent==='已切換獨立館區');a.equal(await page.locator('#saved option').count(),0);
  await upload('backup',buf(backup));await page.locator('#restore').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('停止：'));
  await upload('candidate',f.files[2]);await page.locator('#preview').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('尚未保存'));a.match(await page.locator('#units').textContent(),/Synthetic research/);a.deepEqual(await page.locator('.evidence-fragment pre').allTextContents(),['末','首']);
  page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='保存：新增 1，相同 0');
  await page.locator('#zone').selectOption('predecessors');await page.waitForFunction(()=>document.querySelector('#status').textContent==='已切換獨立館區');a.equal(await page.locator('#saved option').count(),1);
  const result=await page.evaluate(async({approval,heart,files})=>{
   const c=GalArchiveV6Candidates,s=GalArchiveV6CandidateStore,z='predecessors',lease=GalArchiveV6GalleryAuth.capture(),d=s.scoped(lease,z),e=s.scoped(lease,z);{
    const b=files.map(x=>Uint8Array.from(x)),v0=await c.verify(b[0],approval,heart,z),v1=await c.verify(b[1],approval,heart,z);
    const conflictApproval=structuredClone(approval);conflictApproval.entries[0].reviewId='different';
    const bad=await c.verify(b[0],conflictApproval,heart,z);let conflict=false;
    try{await d.restore(c.backup(z,[v1.record,bad.record]),conflictApproval,heart)}catch(x){conflict=x.message.includes('衝突')}
    const before=(await d.list()).length;
    const r=await Promise.all([d.save(b[1],approval,heart),e.restore(c.backup(z,[v1.record]),approval,heart)]);
    const out=await d.exportBackup(approval,heart);
    return{conflict,before,adds:r.map(x=>x.added).sort(),count:out.records.length,hashes:out.records.map(x=>x.hash).sort()};
   }
  },{approval:f.approval,heart,files:f.files.map(x=>[...x])});
  a.equal(result.conflict,true);a.equal(result.before,1);a.deepEqual(result.adds,[0,1]);a.equal(result.count,2);a.deepEqual(result.hashes,f.approval.entries.slice(0,2).map(x=>x.sha256).sort());
  await page.reload();await authTest.ready(page,'test-A');await manifests();await page.waitForFunction(()=>document.querySelector('#saved').options.length===2);await page.locator('#saved').selectOption(f.approval.entries[0].sha256);await page.locator('#load').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('重新核對通過'));
  a.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name).sort(),['gal-archive-v6-account:test-A:cycle-candidates','gal-archive-v6-account:test-A:predecessor-candidates','gal-archive-v6-predecessor-candidates'].sort());
  const more=await page.evaluate(async({heart,approval,files})=>{const c=GalArchiveV6Candidates,s=GalArchiveV6CandidateStore,z='predecessors',d=s.scoped(GalArchiveV6GalleryAuth.capture(),z);{
    const p=JSON.parse(new TextDecoder().decode(Uint8Array.from(files[0]))),entries=[],records=[];
    for(let i=0;i<105;i++){p.result.records[0].text='Synthetic extra '+i;const b=new TextEncoder().encode(JSON.stringify(p)),sha256=await GalArchiveV6.digest(b);entries.push({sha256,bytes:b.length,mode:'unbound',zone:z,reviewId:'bulk-'+i,label:'extra '+i});records.push(b)}
    const m={...approval,entries:[...approval.entries,...entries]};for(const b of records)await d.save(b,m,heart);
    const list=await d.list(),one=await d.exportBackup(m,heart,[entries[0].sha256]);
    return {count:list.length,metadataOnly:list.every(x=>!Object.hasOwn(x,'data')),selected:one.records.length,sha:one.records[0].hash,expected:entries[0].sha256};
  }},{heart,approval:f.approval,files:f.files.map(x=>[...x])});
  a.equal(more.count,107);a.equal(more.metadataOnly,true);a.equal(more.selected,1);a.equal(more.sha,more.expected);
  await page.reload();await authTest.ready(page,'test-A');await manifests();await page.waitForFunction(()=>document.querySelector('#saved').options.length===107);await page.locator('#buildCatalog').click();await page.waitForFunction(()=>document.querySelector('#catalogStatus').textContent.includes('已核對'));
  // Only the two packages from the currently selected approval are eligible; bulk extras remain unapproved.
  a.match(await page.locator('#catalogStatus').textContent(),/已核對 2 \/ 107.*未核定 105/);
  await page.locator('#catalogTabs button[data-section=realChatLogs]').click();
  a.equal(await page.locator('#catalogRows .catalog-entry').count(),2);
  await page.locator('#catalogRows button').first().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('指定分類'));
  a.equal(await page.locator('#sectionFilter').inputValue(),'realChatLogs');
  a.deepEqual(errors,[]);a.ok(requests.every(x=>authTest.allowed(x,origin)));
  await authTest.switchTo(page,'test-B');a.equal(await page.locator('#saved option').count(),0);a.equal(await page.locator('#units article').count(),0);
  await authTest.switchTo(page,'test-A');await manifests();a.equal(await page.locator('#saved option').count(),107);
  // The legacy v1 upgrade is still independently tested, but only via an explicit legacy test call after proving scoped UI left it untouched.
  const legacy=await page.evaluate(async()=>{const s=GalArchiveV6CandidateStore,d=await s.open(indexedDB,'predecessors');try{const rows=await s.list(d,'predecessors');return {version:d.version,hash:rows[0].hash,count:rows.length}}finally{d.close()}});
  a.deepEqual(legacy,{version:2,hash:f.approval.entries[0].sha256,count:1});
  const scopedResult=await page.evaluate(async({approval,heart,bytes})=>{const account=GalArchiveV6AccountLocal;let uid='scoped-A';const ctl=account.createLifecycle({idb:indexedDB,currentUid:()=>uid,onClear:()=>{},onReady:()=>{},onError:()=>{}}),a=await ctl.observe(uid);
   const first=GalArchiveV6CandidateStore.scoped(a,'predecessors'),raw=Uint8Array.from(bytes);
   if((await first.save(raw,approval,heart)).added!==1||(await first.save(raw,approval,heart)).unchanged!==1)throw Error('duplicate');
   const list=await first.list();if(list.length!==1||!(await first.get(list[0].hash)))throw Error('record');
   const backup=await first.exportBackup(approval,heart);if(backup.records.length!==1)throw Error('backup');
   if((await first.restore(backup,approval,heart)).unchanged!==1)throw Error('restore');
   uid='scoped-B';const b=await ctl.observe(uid);let stale=false;try{await first.list()}catch(e){stale=true};const empty=(await GalArchiveV6CandidateStore.scoped(b,'predecessors').list()).length===0;ctl.dispose();return {ok:true,stale,empty};
  },{approval:f.approval,heart,bytes:[...f.files[0]]});a.deepEqual(scopedResult,{ok:true,stale:true,empty:true});
  await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
