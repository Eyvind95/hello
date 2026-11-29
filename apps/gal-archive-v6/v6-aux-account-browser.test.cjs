'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),authTest=require('./gallery-auth-test.cjs'),scanner=require('../gal-archive/chrome-extension/predecessor-chat-core');
const root=path.resolve(__dirname,'../..'),aux=['heart-cross','heart-limits','heart-images','heart-ending'];
const allowed=new Set([...aux.flatMap(x=>[x+'.html',x+'.js',x+'-ui.js']), 'v6.css','v6-core.js','gallery-auth.js','v6-account-local.js','preservation.html','preservation-ui.js'].map(x=>'/apps/gal-archive-v6/'+x).concat(['/apps/gal-archive/predecessor-chats.html','/apps/gal-archive/predecessor-chats.js','/apps/gal-archive/predecessor-chats.css','/apps/gal-archive/chrome-extension/predecessor-chat-core.js']));
async function harness(fn){const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(p==='/seed'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>seed</title>')}if(!allowed.has(p)){res.statusCode=404;return res.end('not found')}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));await authTest.install(page,origin);await fn(page,origin);a.deepEqual(errors,[]);a.ok(requests.every(x=>authTest.allowed(x,origin)||x.startsWith('blob:'+origin+'/')));await ctx.close()}finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}}
test('actual four auxiliary HTML readers require auth, discard selected files and keep zero archive databases',async()=>harness(async(page,origin)=>{
 for(const n of aux){await page.goto(origin+'/apps/gal-archive-v6/'+n+'.html');if(n===aux[0])await authTest.login(page);else await authTest.ready(page,'test-A');
  await page.locator('#manifest').setInputFiles({name:'private-synthetic.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  a.notEqual(await page.locator('#manifest').inputValue(),'');await authTest.switchTo(page,'test-B');a.equal(await page.locator('#manifest').inputValue(),'');
  a.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);await authTest.switchTo(page,'test-A')
 }
 const nav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.locator('#galleryLogout').click();await nav;await page.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('未登入不開啟'));a.equal(await page.locator('main').isVisible(),false)
}));
test('actual predecessor library scoped raw and classification, exact bytes, legacy untouched',async()=>harness(async(page,origin)=>{
 const rows=[{id:'r0',index:0,role:'user',text:'A_PRIVATE_RAW',identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]},{id:'r1',index:1,role:'assistant',text:'A_REPLY',identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]}];
 const raw={format:scanner.FORMAT,version:1,canonical:false,fidelity:'rendered-dom',status:'completed',runId:'run-fixture',title:'A_RAW_TITLE',chatId:'fixture',sourceUrl:'https://chatgpt.com/c/fixture',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:rows.length,rows,warnings:[],error:null,evidence:{bottomReached:true,topReached:true,bottomStableMs:3100,topStableMs:8400,continuity:true,firstId:'r0',lastId:'r1'}};
 scanner.validateRaw(raw);const bytes=Buffer.from(JSON.stringify(raw)),sha=crypto.createHash('sha256').update(bytes).digest('hex');
 const cls={format:scanner.CLASS,version:1,chatId:raw.chatId,sourceSha256:sha,items:[{id:'item-1',category:'茶話會',title:'A_CLASS',messageIds:['r0']}]};scanner.validateClassification(raw,cls,sha);
 await page.goto(origin+'/seed');
 await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-predecessor-chat-library-v1',1);q.onupgradeneeded=()=>{q.result.createObjectStore('raw',{keyPath:'hash'});q.result.createObjectStore('classes',{keyPath:'hash'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});await new Promise((r,j)=>{const t=db.transaction('raw','readwrite');t.objectStore('raw').add({hash:'legacy',title:'LEGACY_PRIVATE_KEEP'});t.oncomplete=r;t.onabort=()=>j(t.error)});db.close()});
 await page.goto(origin+'/apps/gal-archive/predecessor-chats.html');await authTest.login(page,['gal-predecessor-chat-library-v1']);
 a.equal(await page.locator('#chats option').count(),0);a.doesNotMatch(await page.locator('main').textContent(),/LEGACY_PRIVATE_KEEP/);
 const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+'.json',mimeType:'application/json',buffer:b});
 const wait=t=>page.waitForFunction(t=>document.querySelector('#status')?.textContent.includes(t),t);
 await upload('raw',bytes);await page.locator('#importRaw').click();await wait('已保存新版本');a.match(await page.locator('#messages').textContent(),/A_PRIVATE_RAW/);
 await upload('raw',bytes);await page.locator('#importRaw').click();await wait('未重複寫入');a.equal(await page.locator('#versions option').count(),1);
 await upload('classification',Buffer.from(JSON.stringify(cls)));await page.locator('#importClass').click();await wait('分類已保存');a.match(await page.locator('#classes').textContent(),/A_CLASS/);
 const pending=page.waitForEvent('download');await page.locator('#downloadRaw').click();a.deepEqual(fs.readFileSync(await (await pending).path()),bytes);
 await authTest.switchTo(page,'test-B');a.equal(await page.locator('#chats option').count(),0);a.equal(await page.locator('#messages').textContent(),'');a.equal(await page.locator('#classes').textContent(),'');
 await authTest.switchTo(page,'test-A');a.match(await page.locator('#messages').textContent(),/A_PRIVATE_RAW/);a.match(await page.locator('#classes').textContent(),/A_CLASS/);
 // Corrupt only the synthetic scoped fixture, never a real archive; readback must fail closed.
 await page.evaluate(async()=>{const lease=GalArchiveV6GalleryAuth.capture(),[rows]=await lease.execute('predecessor-raw',[{store:'raw',type:'all'}]);const row=rows[0];await lease.execute('predecessor-raw',[{store:'raw',type:'put',value:{...row,blob:new Blob(['tampered'])}}])});
 await page.locator('#versions').dispatchEvent('change');await wait('回讀雜湊不符');a.equal(await page.locator('#messages').textContent(),'');a.equal(await page.locator('#downloadRaw').isDisabled(),true);
 const legacy=await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-predecessor-chat-library-v1',1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const value=await new Promise((r,j)=>{const q=db.transaction('raw').objectStore('raw').getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return value});a.deepEqual(legacy,[{hash:'legacy',title:'LEGACY_PRIVATE_KEEP'}])
}));

test('actual preservation page requires server claim and explicit confirmations, writes synthetic filesystem only',async()=>harness(async(page,origin)=>{
 await page.goto(origin+'/seed');
 await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onupgradeneeded=()=>{q.result.createObjectStore('cycles',{keyPath:'id'});q.result.createObjectStore('worlds',{keyPath:'id'})};q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});await new Promise((r,j)=>{const tx=db.transaction('cycles','readwrite');tx.objectStore('cycles').add({id:'fixture',title:'synthetic only'});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});db.close()});
 await page.addInitScript(()=>{
  window.__legacyClaim=false;window.__migrationClaim=null;window.__legacyOpens=[];window.__pickerCalls=0;const open=indexedDB.open.bind(indexedDB);indexedDB.open=(...a)=>{window.__legacyOpens.push(a[0]);return open(...a)};
  // Test-only directory picker uses real OPFS; no external directory or real user data.
  window.showDirectoryPicker=async({mode})=>{window.__pickerCalls++;const root=await navigator.storage.getDirectory();const parent=await root.getDirectoryHandle('synthetic-preserve',{create:true});if(mode==='readwrite')return parent;const name=sessionStorage.getItem('test-collection');return parent.getDirectoryHandle(name)};
 });
 await page.goto(origin+'/apps/gal-archive-v6/preservation.html');await authTest.login(page,['gal-reincarnation-archive']);
 await page.locator('#checkOperator').click();await page.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('未獲專用授權'));
 a.equal(await page.locator('#preserve').isDisabled(),true);a.deepEqual(await page.evaluate(()=>__legacyOpens),[]);
 await page.evaluate(()=>{const u=firebase.auth().currentUser;u.getIdTokenResult=async()=>({claims:{galArchiveLegacyPreserve:window.__legacyClaim,galArchiveLegacyMigrationSha256:window.__migrationClaim}});window.__legacyClaim=true});
 await page.locator('#checkOperator').click();await page.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('專用操作授權已核對'));
 a.equal(await page.locator('#preserve').isDisabled(),true);await page.locator('#freeze').check();a.equal(await page.locator('#preserve').isDisabled(),true);await page.locator('#privateFolder').check();
 await page.evaluate(()=>{window.__legacyClaim=false});
 await page.locator('#preserve').click();await page.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('專用授權已失效'));
 a.deepEqual(await page.evaluate(()=>__legacyOpens),[]);a.equal(await page.locator('#preserve').isDisabled(),true);
 a.equal(await page.locator('#freeze').isChecked(),false);a.equal(await page.locator('#privateFolder').isChecked(),false);
 await page.evaluate(()=>{window.__legacyClaim=true});await page.locator('#checkOperator').click();await page.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('專用操作授權已核對'));
 await page.locator('#freeze').check();await page.locator('#privateFolder').check();
 await page.locator('#capacityProbe').click();await page.waitForFunction(()=>!document.querySelector('#capacityProbe').disabled&&document.querySelector('#status')?.textContent.includes('唯讀容量清查完成'));
 const probe=JSON.parse(await page.locator('#result').textContent());a.equal(probe.rows,1);a.equal(probe.sourceDatabases,1);a.equal(probe.readyForPreservation,true);a.equal(probe.backupCreated,false);a.equal(probe.migrationAllowed,false);a.equal(probe.externalDiskSpaceVerified,false);a.equal(probe.origin,origin);a.equal(await page.evaluate(()=>__pickerCalls),1); // only revoked preserve selected a folder
 a.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name),['gal-reincarnation-archive']);
 await page.locator('#preserve').click();await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('檔案保全與回讀完成'));
 const receipt=JSON.parse(await page.locator('#result').textContent());a.equal(receipt.rows,1);a.equal(receipt.migrationAllowed,false);a.equal(receipt.fileReadbackVerified,true);
 await page.evaluate(name=>sessionStorage.setItem('test-collection',name),receipt.name);
 await page.locator('#manifestHash').fill(receipt.manifestSha256);await page.locator('#verify').click();await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('離線核對完成'));
 a.equal(JSON.parse(await page.locator('#result').textContent()).currentSourceMatched,false);
 a.equal(await page.locator('#migrationPreflight').isDisabled(),true);a.equal(await page.locator('#migrationApply').isDisabled(),true);
 await page.locator('#migrationOwner').check();await page.locator('#migrationFreeze').check();await page.locator('#migrationBackup').check();
 const beforeUnauthorized=await page.evaluate(()=>__legacyOpens.length);
 await page.locator('#migrationPreflight').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('未獲此備份'));
 a.equal(await page.locator('#migrationApply').isDisabled(),true);a.equal(await page.evaluate(()=>__legacyOpens.length),beforeUnauthorized);
 await page.evaluate(()=>{window.__migrationClaim='0'.repeat(64)});
 await page.locator('#migrationPreflight').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('未獲此備份'));
 a.equal(await page.locator('#migrationApply').isDisabled(),true);
 await page.evaluate(hash=>{window.__migrationClaim=hash},receipt.manifestSha256);
 await page.locator('#migrationPreflight').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('遷移預檢通過'));
 const plan=JSON.parse(await page.locator('#result').textContent());a.equal(plan.recordsWritten,0);a.equal(plan.targetRows,1);
 const before=await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'count'}]))[0]});a.equal(before,0);
 await page.locator('#migrationFreeze').uncheck();a.equal(await page.locator('#migrationApply').isDisabled(),true);await page.locator('#migrationFreeze').check();a.equal(await page.locator('#migrationApply').isDisabled(),true);
 await page.locator('#migrationPreflight').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('遷移預檢通過'));
 await page.evaluate(()=>{window.__migrationClaim=null});
 page.once('dialog',d=>d.accept());await page.locator('#migrationApply').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('未獲此備份'));
 a.equal(await page.locator('#migrationApply').isDisabled(),true);
 a.equal(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'count'}]))[0]}),0);
 await page.evaluate(hash=>{window.__migrationClaim=hash},receipt.manifestSha256);
 await page.locator('#migrationPreflight').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('遷移預檢通過'));
 page.once('dialog',d=>d.dismiss());await page.locator('#migrationApply').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled);
 a.equal(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'count'}]))[0]}),0);
 page.once('dialog',d=>d.accept());await page.locator('#migrationApply').click();await page.waitForFunction(()=>!document.querySelector('#migrationPreflight').disabled&&document.querySelector('#status')?.textContent.includes('本機遷移及全部回讀完成'));
 const migration=JSON.parse(await page.locator('#result').textContent());a.equal(migration.complete,true);a.equal(migration.targetRows,1);a.equal(migration.added,1);a.equal(migration.legacyDeleted,false);
 a.deepEqual(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'all'}]))[0]}),[{id:'fixture',title:'synthetic only'}]);
 await authTest.switchTo(page,'test-B');a.equal(await page.locator('#result').textContent(),'');a.equal(await page.locator('#preserve').isDisabled(),true);a.deepEqual(await page.evaluate(()=>__legacyOpens),[]);
 await page.locator('#checkOperator').click();await page.waitForFunction(()=>document.querySelector('#operatorStatus')?.textContent.includes('未獲專用授權'));
 a.equal(await page.locator('#preserve').isDisabled(),true);a.equal(await page.locator('#migrationApply').isDisabled(),true);
 a.deepEqual(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'all'}]))[0]}),[]);
 // Build a fixture for a third synthetic UID, then emulate an empty browser for that UID.
 const backup=await page.evaluate(async()=>{
  const api=GalArchiveV6AccountLocal,uid='test-only-restore-C',c=api.create({idb:indexedDB,currentUid:()=>uid,onClear:()=>{}}),token=c.select(uid);
  const l={uid,guard:()=>c.assertActive(token),withBackup:f=>c.withBackup(token,f)};
  await c.execute(token,'cycles',[{store:'cycles',type:'add',value:{id:'restore-fixture',title:'SYNTHETIC_RESTORE',world:'sentinel'}}]);
  const bundle=await api.exportScopedBundle({lease:l});c.dispose();
  for(const zone of Object.keys(api.schemas))await new Promise((r,j)=>{const q=indexedDB.deleteDatabase(api.name(uid,zone));q.onsuccess=r;q.onerror=()=>j(q.error);q.onblocked=()=>j(Error('synthetic DB still open'))});
  return {bytes:[...new Uint8Array(await bundle.blob.arrayBuffer())],hash:bundle.receipt.manifestSha256}
 });
 const choose=async()=>{await page.locator('#restoreFile').setInputFiles({name:'synthetic.gab',mimeType:'application/octet-stream',buffer:Buffer.from(backup.bytes)});await page.locator('#restoreHash').fill(backup.hash);await page.locator('#restoreOwner').check();await page.locator('#restoreFreeze').check()};
 await choose();await page.locator('#restorePreflight').click();await page.waitForFunction(()=>!document.querySelector('#restorePreflight').disabled&&document.querySelector('#status')?.textContent.includes('帳號不符'));
 a.equal(await page.locator('#restoreApply').isDisabled(),true);
 await authTest.switchTo(page,'test-only-restore-C');a.equal(await page.locator('#restoreFile').inputValue(),'');a.equal(await page.locator('#restoreApply').isDisabled(),true);
 await choose();await page.locator('#restorePreflight').click();await page.waitForFunction(()=>!document.querySelector('#restorePreflight').disabled&&document.querySelector('#status')?.textContent.includes('還原預檢通過'));
 a.equal(JSON.parse(await page.locator('#result').textContent()).recordsWritten,0);
 page.once('dialog',d=>d.dismiss());await page.locator('#restoreApply').click();await page.waitForFunction(()=>!document.querySelector('#restoreApply').disabled&&document.querySelector('#status')?.textContent.includes('已取消'));
 a.deepEqual(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'all'}]))[0]}),[]);
 page.once('dialog',d=>d.accept());await page.locator('#restoreApply').click();await page.waitForFunction(()=>!document.querySelector('#restorePreflight').disabled&&document.querySelector('#status')?.textContent.includes('完整備份還原及回讀完成'));
 const restored=JSON.parse(await page.locator('#result').textContent());a.equal(restored.complete,true);a.equal(restored.added,1);
 a.deepEqual(await page.evaluate(async()=>{const l=GalArchiveV6GalleryAuth.capture();return (await l.execute('cycles',[{store:'cycles',type:'all'}]))[0]}),[{id:'restore-fixture',title:'SYNTHETIC_RESTORE',world:'sentinel'}]);
}));
