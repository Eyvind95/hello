'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),authTest=require('./gallery-auth-test.cjs'),core=require('./v6-cloud-generation.js'),service=require('./v6-cloud-service.cjs'),fence=require('../gal-archive/archive-sync-fence.js');
test('actual cloud pilot HTML defaults closed; synthetic enabled UI requires claim, preview, confirmation and UID isolation',async()=>{
 const root=path.resolve(__dirname,'../..'),allowed=new Set(['cloud-pilot.html','v6.css','v6-account-local.js','gallery-auth.js','v6-cloud-pilot-config.js','v6-cloud-generation.js','v6-cloud-transport.js','v6-cloud-sync.js','v6-cloud-pilot-ui.js'].map(x=>'/apps/gal-archive-v6/'+x).concat(['/apps/gal-archive/archive-sync-fence.js']));
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.statusCode=404;return res.end('not found')}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 const accounts=new Map();let calls=0,writes=0;
 const handler=service.createService({adapterForUid:uid=>{
  if(!accounts.has(uid))accounts.set(uid,{p:new Map(),g:new Map()});const {p,g}=accounts.get(uid),key=(c,id)=>c+'/'+id;
  return {listPointers:async cursor=>({pointers:[...p.values()].filter(v=>v.cycleId>(cursor||'')).sort((a,b)=>a.cycleId<b.cycleId?-1:1),nextCursor:null}),readPointer:async c=>structuredClone(p.get(c)??null),readParts:async(c,id)=>structuredClone(g.get(key(c,id))??[]),createPart:async(c,id,v)=>{const k=key(c,id);g.set(k,[...(g.get(k)||[]),structuredClone(v)]);writes++},comparePublish:async(c,old,next)=>{if(JSON.stringify(p.get(c)??null)!==JSON.stringify(old))return false;const body=await core.hydrate(next,g.get(key(c,next.generation))||[],c);if(old)fence.assertPreserves(await core.hydrate(old,g.get(key(c,old.generation)),c),body);p.set(c,structuredClone(next));return true}}
 }});
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),p=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[];
  p.on('pageerror',e=>errors.push(String(e)));await authTest.install(p,origin);
  await p.exposeFunction('__pilotRpc',async(uid,claim,data)=>{calls++;return {data:await handler({auth:{uid,token:{galArchiveV6Cloud:claim,firebase:{sign_in_provider:'google.com'}}},data})}});
  await p.route('https://www.gstatic.com/firebasejs/8.10.1/firebase-functions.js',r=>r.fulfill({contentType:'application/javascript',body:"firebase.app=()=>({functions:()=>({httpsCallable:()=>async data=>__pilotRpc(firebase.auth().currentUser.uid,window.__pilotClaim===true,data)})});"}));
  const url=origin+'/apps/gal-archive-v6/cloud-pilot.html';await p.goto(url);await authTest.login(p);
  a.match(await p.locator('#cloudPilotGate').textContent(),/正式雲端連線未核定/);a.equal(await p.locator('#cloudPilotConnect').isDisabled(),true);a.equal(calls,0);a.deepEqual(await p.evaluate(()=>indexedDB.databases()),[]);
  // Only the test harness substitutes a deployment config; repository defaults stay disabled.
  await p.route(origin+'/apps/gal-archive-v6/v6-cloud-pilot-config.js',r=>r.fulfill({contentType:'application/javascript',body:"globalThis.GalArchiveV6CloudPilotConfig=Object.freeze({enabled:true,region:'us-central1',callableName:'galArchiveV6Cloud'});"}));
  await p.reload();await authTest.ready(p,'test-A');
  await p.locator('#cloudPilotConnect').click();await p.waitForFunction(()=>document.querySelector('#cloudPilotGate')?.textContent.includes('未通過'));a.equal(calls,0);a.equal(await p.locator('#cloudPilotList').isDisabled(),true);
  await p.evaluate(()=>{window.__pilotClaim=true;firebase.auth().currentUser.getIdTokenResult=async()=>({claims:{galArchiveV6Cloud:window.__pilotClaim,firebase:{sign_in_provider:'google.com'}}})});
  await p.locator('#cloudPilotConnect').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotList').disabled);
  a.equal(calls,0);
  const row={id:'synthetic-cycle',world:'sentinel',title:'A_PRIVATE_SYNTHETIC',updatedAt:'2026-11-29T00:00:01Z',messages:[{id:'story',role:'me',text:'synthetic'}]};
  await p.evaluate(r=>GalArchiveV6GalleryAuth.capture().execute('cycles',[{store:'cycles',type:'add',value:r}]),row);
  await p.locator('#cloudPilotList').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotCycle').disabled);
  await p.locator('#cloudPilotCycle').selectOption(row.id);await p.locator('#cloudPilotPreview').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotConfirm').disabled);
  a.match(await p.locator('#cloudPilotPlan').textContent(),/上傳本機新增輪迴/);a.equal(writes,0);a.equal(await p.locator('#cloudPilotApply').isDisabled(),true);
  await p.locator('#cloudPilotConfirm').check();p.once('dialog',d=>d.dismiss());await p.locator('#cloudPilotApply').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotApply').disabled);a.equal(writes,0);
  // Revoke the claim after preview: apply fails before any callable write.
  await p.evaluate(()=>window.__pilotClaim=false);p.once('dialog',d=>d.accept());await p.locator('#cloudPilotApply').click();await p.waitForFunction(()=>document.querySelector('#cloudPilotStatus')?.textContent.includes('未獲'));
  a.equal(writes,0);a.equal(await p.locator('#cloudPilotApply').isDisabled(),true);
  await p.evaluate(()=>window.__pilotClaim=true);await p.locator('#cloudPilotPreview').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotConfirm').disabled);await p.locator('#cloudPilotConfirm').check();
  p.once('dialog',d=>d.accept());await p.locator('#cloudPilotApply').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotDownload').disabled);
  const receipt=JSON.parse(await p.locator('#cloudPilotReceipt').textContent());a.equal(receipt.cloudCommitted,true);a.equal(receipt.hash,await core.recordDigest(row));a.ok(writes>0);
  const download=p.waitForEvent('download');await p.locator('#cloudPilotDownload').click();a.deepEqual(JSON.parse(fs.readFileSync(await (await download).path(),'utf8')),receipt);
  await authTest.switchTo(p,'test-B');a.doesNotMatch(await p.locator('main').textContent(),/A_PRIVATE_SYNTHETIC/);a.equal(await p.locator('#cloudPilotDownload').isDisabled(),true);a.equal(await p.locator('#cloudPilotList').isDisabled(),true);
  await p.evaluate(()=>{window.__pilotClaim=true;firebase.auth().currentUser.getIdTokenResult=async()=>({claims:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'google.com'}}})});
  await p.locator('#cloudPilotConnect').click();await p.waitForFunction(()=>!document.querySelector('#cloudPilotList').disabled);await p.locator('#cloudPilotList').click();await p.waitForFunction(()=>document.querySelector('#cloudPilotListStatus')?.textContent.includes('本機 0 輪；雲端 0 輪'));
  a.equal(await p.locator('#cloudPilotCycle option').count(),1);a.deepEqual(errors,[]);await ctx.close()
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
