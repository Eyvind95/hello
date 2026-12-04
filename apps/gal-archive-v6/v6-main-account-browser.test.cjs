'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
test('actual main HTML: auth-first scoped text editing, fresh account empty, legacy DB untouched',async()=>{
 const root=path.resolve(__dirname,'../..'),server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname;
  if(name==='/seed'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>seed</title>')}
  const target=path.resolve(root,'.'+name);
  if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.statusCode=404;return res.end('not found')}
  res.setHeader('Content-Type',target.endsWith('.js')?'application/javascript; charset=utf-8':target.endsWith('.html')?'text/html; charset=utf-8':target.endsWith('.css')?'text/css; charset=utf-8':'application/octet-stream');res.end(fs.readFileSync(target))
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),page=await ctx.newPage(),errors=[],external=[];
  const base='http://127.0.0.1:'+server.address().port,coreRequests=[];
  page.on('request',r=>{const u=new URL(r.url());if(u.pathname.endsWith('/v6-account-local.js'))coreRequests.push(u.search)});
  await ctx.route('**/*',r=>{const u=r.request().url();if(u.startsWith(base+'/'))return r.continue();if(u.startsWith('https://www.gstatic.com/firebasejs/'))return r.fulfill({contentType:'application/javascript',body:''});external.push(u);return r.abort()});
  page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(base+'/seed');
  await page.evaluate(async()=>{
   const dbName='gal-archive-v6-account:owner-A:cycles';
   async function seed(name,version,record){const db=await new Promise((resolve,reject)=>{const req=indexedDB.open(name,version);req.onupgradeneeded=()=>{req.result.createObjectStore('cycles',{keyPath:'id'});req.result.createObjectStore('worlds',{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
    await new Promise((resolve,reject)=>{const tx=db.transaction('cycles','readwrite');tx.objectStore('cycles').put(record);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});db.close()}
   const r={id:'same',world:'sentinel',title:'A_PRIVATE_TITLE',hero:'A_PRIVATE_HERO',opening:'A_PRIVATE_OPENING',messages:[{id:'m1',role:'me',text:'A_PRIVATE_MESSAGE'}],events:[],pilotMessages:[],createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'};
   await seed(dbName,1,r);await seed('gal-reincarnation-archive',2,{...r,title:'LEGACY_DO_NOT_READ'});
  });
  await page.addInitScript(()=>{
   const opened=[],original=indexedDB.open.bind(indexedDB);indexedDB.open=(...args)=>{opened.push(args[0]);return original(...args)};window.__opens=opened;
   let listener=null,user=null;const fromUid=uid=>uid?{uid,email:uid+'@example.invalid'}:null;
   const stored=sessionStorage.getItem('test-auth');if(stored)user=fromUid(stored);
   const auth={get currentUser(){return user},setPersistence:async()=>{},onAuthStateChanged(fn){listener=fn;queueMicrotask(()=>fn(user));return ()=>{listener=null}},signInWithPopup:async()=>{},signOut:async()=>window.__emit(null)};
   window.__emit=uid=>{user=fromUid(uid);if(uid)sessionStorage.setItem('test-auth',uid);else sessionStorage.removeItem('test-auth');listener?.(user)};
   const fn=()=>auth;fn.Auth={Persistence:{LOCAL:'LOCAL'}};fn.GoogleAuthProvider=class{setCustomParameters(){}};
   window.firebase={apps:[{auth:fn}],auth:fn,initializeApp:()=>({auth:fn})};
  });
  const url=base+'/apps/gal-archive/index.html';await page.goto(url);
  await page.waitForFunction(()=>document.querySelector('#archiveAccountStatus')?.textContent.includes('未登入時'));
  a.equal(await page.locator('.app').isVisible(),false);a.deepEqual(await page.evaluate(()=>__opens),[]);
  await page.evaluate(()=>__emit('owner-A'));await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready');
  a.deepEqual(coreRequests,['?v=644']);a.equal(await page.evaluate(()=>GalArchiveV6AccountLocal.release),'V6.4.4');
  a.match(await page.title(),/V6\.4\.4/);a.match(await page.locator('h1').innerText(),/V6\.4\.4/);
  a.equal(await page.locator('nav[aria-label="三大館區"] a').count(),3);for(const link of await page.locator('nav[aria-label="三大館區"] a').all())a.equal(await link.isVisible(),true);
  a.equal(await page.locator('a[href="./predecessor-chats.html"]').isVisible(),true);a.match(await page.locator('#archiveAccountStatus').textContent(),/離線館藏尚未開放/);
  // Actual click navigation, not just visible anchors. Auth must persist across galleries.
  for(const [href,dest] of [['../gal-archive-v6/people.html','/apps/gal-archive-v6/people.html'],['../gal-archive-v6/index.html','/apps/gal-archive-v6/index.html'],['../gal-archive-v6/acknowledgements.html','/apps/gal-archive-v6/acknowledgements.html'],['../gal-archive-v6/tributes.html?zone=all','/apps/gal-archive-v6/tributes.html?zone=all'],['../gal-archive-v6/live-central.html','/apps/gal-archive-v6/live-central.html']]){
   const link=page.locator('a[data-v6-nav][href="'+href+'"]').last();a.equal(await link.isVisible(),true);
   await Promise.all([page.waitForURL(base+dest),link.click()]);
   if(!dest.endsWith('acknowledgements.html')){await page.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('已登入'));a.equal(await page.locator('main').isVisible(),true)}
   else a.match(await page.locator('h1').innerText(),/特別感謝/);
   a.equal(await page.locator('.gallery-nav a').count(),dest.endsWith('live-central.html')?5:4);if(dest.endsWith('live-central.html'))a.equal(await page.locator('#liveBack').isVisible(),true);
   a.equal(await page.locator('.gallery-version').innerText(),'V6.4.4');
   a.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).getPropertyValue('--bg').trim()),'#0b1020');
   const originalViewport=page.viewportSize();
   await page.setViewportSize({width:390,height:844});
   a.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.setViewportSize(originalViewport);

   await page.goto(url);await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready');
  }
  // An arbitrary target must not be enabled simply by adding the navigation attribute.
  a.equal(await page.evaluate(()=>{const link=document.createElement('a');link.dataset.v6Nav='';link.href='https://example.invalid/';document.querySelector('.app').append(link);const allowed=link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));link.remove();return allowed}),false);
  a.match(await page.locator('#cycles').innerText(),/A_PRIVATE_TITLE/);
  a.match(await page.locator('#content').innerText(),/A_PRIVATE_MESSAGE/);
  // Exact tab sequence, unified event view, persistent selection and account-scoped preference.
  a.deepEqual(await page.locator('#content .tabs button').evaluateAll(es=>es.map(e=>e.dataset.tab)),['chat','events','pilotChat','personality','gptReview','notes','quiz','easterEggs','opening','casinoLogs','lore','copilot']);
  const navOriginal=await page.evaluate(()=>current());await page.evaluate(async()=>{const api=archiveScopedGuard(),r=current();await api.comparePut('cycles',{...r,events:[{id:'nav-declined',status:'declined',text:'NAV_NATIVE_DECLINED'}],rejectedEvents:[{id:'nav-rejected',role:'me',text:'NAV_ARCH_REJECTED',rejectedEvidence:{decisionText:'NAV_DECISION'}}],realChatLogs:[{id:'nav-real',role:'me',text:'NAV_REAL_CHAT'}]},r);await refresh()});
  await page.locator('button[data-tab="events"]').click();a.match(await page.locator('#eventList').textContent(),/NAV_NATIVE_DECLINED/);a.match(await page.locator('#eventRejectedArchive').textContent(),/NAV_ARCH_REJECTED/);a.match(await page.locator('#eventRejectedArchive').textContent(),/NAV_DECISION/);a.equal(await page.locator('#eventRejectedArchive [data-event-status]').count(),0);
  await page.locator('button[data-tab="pilotChat"]').click();await page.locator('#cycleRealChat summary').click();await page.waitForFunction(()=>document.querySelector('#cycleRealChat')?.textContent.includes('NAV_REAL_CHAT'));
  await page.locator('button[data-tab="casinoLogs"]').click();await page.locator('button[data-cycle="same"]').click();a.equal(await page.locator('#content .tab.active').getAttribute('data-tab'),'casinoLogs');await page.reload();await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready');a.equal(await page.locator('#content .tab.active').getAttribute('data-tab'),'casinoLogs');
  await page.evaluate(async original=>{const api=archiveScopedGuard();await api.comparePut('cycles',original,current());await refresh()},navOriginal);await page.locator('button[data-tab="chat"]').click();
  // Summary view, copy, and cloud merge must all restore verified source order, not lexical role IDs.
  const summaryFixture=await page.evaluate(async()=>{const api=archiveScopedGuard(),r=current(),make=(id,index,role)=>({id,role,text:'SUMMARY_'+index,predecessorSource:{chatId:'summary-fixture',sha256:'a'.repeat(64),id,index},images:[]}),rows=[make('assistant-1',11,'ai'),make('assistant-2',13,'ai'),make('assistant-3',15,'ai'),make('user-1',10,'me'),make('user-2',12,'me'),make('user-3',14,'me')];await api.comparePut('cycles',{...r,gptEvaluations:rows},r);await refresh();const merged={...r,gptEvaluations:rows.slice()},other={...r,gptEvaluations:rows.slice().reverse()};archiveMergeExtras(merged,other);return {original:r,ordered:merged.gptEvaluations.map(x=>x.predecessorSource.index),copy:archiveExtraText({...r,gptEvaluations:rows},'gptEvaluations')}});
  a.deepEqual(summaryFixture.ordered,[10,11,12,13,14,15]);a.ok(summaryFixture.copy.indexOf('SUMMARY_10')<summaryFixture.copy.indexOf('SUMMARY_11'));
  await page.locator('button[data-tab="gptReview"]').click();a.deepEqual(await page.locator('#summaryChat .message').evaluateAll(es=>es.map(e=>e.classList.contains('me')?'me':'ai')),['me','ai','me','ai','me','ai']);a.deepEqual(await page.locator('#summaryChat .body').allTextContents(),[10,11,12,13,14,15].map(x=>'SUMMARY_'+x));
  await page.evaluate(async original=>{const api=archiveScopedGuard();await api.comparePut('cycles',original,current());await refresh()},summaryFixture.original);await page.locator('button[data-tab="chat"]').click();
  // Restore the original V5 audit rail on authenticated V6: all six kinds, clicks and scoped blue-point persistence.
  // Real WHIF clipboard buttons must remain usable without changing records.
  const copyBefore=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  await page.evaluate(()=>{window.__copiedBinding=null;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedBinding=text}}})});
  await page.locator('#copyCycleId').click();a.equal(await page.evaluate(()=>__copiedBinding),'same');
  await page.locator('#copyScanBinding').click();
  const copiedBinding=JSON.parse(await page.evaluate(()=>__copiedBinding));
  a.deepEqual(copiedBinding,await page.evaluate(()=>({format:'gal-archive-binding',worldName:WORLDS.find(w=>w.id===current().world)?.name||'',worldKey:current().world,cycleId:current().id,cycleTitle:current().title,cycleNumber:cycleOrdinal(current())})));
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]),copyBefore);
  await page.evaluate(()=>{delete navigator.clipboard;delete window.__copiedBinding});
  a.equal(await page.locator('#scopedCloudAuto').isDisabled(),true);
  await page.locator('#archiveHealthOpen').click();await page.locator('#archiveObservatoryModal').waitFor({state:'visible'});await page.keyboard.press('Escape');await page.locator('#archiveObservatoryModal').waitFor({state:'hidden'});
  await page.locator('#archiveReplayOpen').click();await page.locator('#archiveReplayModal').waitFor({state:'visible'});await page.locator('#archiveReplayClose').click();await page.locator('#archiveReplayModal').waitFor({state:'hidden'});
  const auditOriginal=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  await page.evaluate(async()=>{
   const api=archiveScopedGuard(),text='Synthetic audit fixture. '.repeat(45);
   const m=(id,role,minute,extra={})=>({id,role,text,sourceCreatedAt:'2026-01-01T00:'+minute+':00Z',...extra});
   await api.updateCycle('same',r=>({record:{...r,messages:[
    m('audit-me','me','10'),m('audit-ai','ai','11',{sourceKind:'gal-ai-native',sourceEventId:'native-a',chatKey:'audit-test',messageOrder:1,scanIndex:1}),
    m('audit-auto','ai','12',{sourceKind:'gal-ai-native',sourceEventId:'native-b',chatKey:'audit-test',messageOrder:2,scanIndex:2,autoContinue:{kind:'whif-adjacent-character-replies',previousSourceEventId:'native-a'}}),
    m('audit-time','me','08'),m('audit-next','ai','13'),m('audit-skip','me','14',{text:'made in heaven '+text}),m('audit-pair','me','15'),m('audit-end','ai','16')
   ],events:[{id:'audit-event',title:'accepted',text,status:'accepted',storyPlacement:{beforeId:'audit-next',sequence:0}},{id:'audit-declined',title:'declined',text,status:'declined'}],
   pilotMessages:[m('pilot-a','me','20'),m('pilot-b','ai','19')]},result:true}));
   await refresh();
  });
  a.equal(await page.locator('#archiveAuditTrack [data-audit-kind="event"]').count(),1);
  const auditKinds={pair:'archive-audit-flash',time:'archive-time-flash',event:'archive-event-flash',autoContinue:'archive-auto-continue-flash',skip:'archive-skip-flash'};
  const auditBefore=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  for(const [kind,flash] of Object.entries(auditKinds)){
   const mark=page.locator('#archiveAuditTrack [data-audit-kind="'+kind+'"]').first();a.equal(await mark.isVisible(),true,kind);
   const index=await mark.getAttribute('data-audit-jump');await mark.focus();await mark.press('Enter');
   a.equal(await page.locator('#chat [data-dialogue-index="'+index+'"]').evaluate((el,cls)=>el.classList.contains(cls),flash),true,kind);
  }
  await page.locator('#archiveAuditToggle').click();a.equal(await page.locator('#archiveAuditIssues').isVisible(),true);
  await page.locator('#archiveSkipBox summary').click();a.equal(await page.locator('#archiveSkipBox [data-audit-jump]').first().isVisible(),true);
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]),auditBefore);
  page.once('dialog',d=>d.accept('synthetic special review'));
  await page.locator('[data-message-id="audit-ai"] [data-special-action="mark"]').click();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&!!document.querySelector('#archiveAuditTrack [data-audit-kind="special"]'));
  const blue=page.locator('#archiveAuditTrack [data-audit-kind="special"]');a.equal(await blue.isVisible(),true);
  await blue.focus();await blue.press('Enter');a.equal(await page.locator('[data-message-id="audit-ai"]').evaluate(e=>e.classList.contains('archive-special-flash')),true);
  const marked=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  a.deepEqual({...marked,specialReviews:undefined,updatedAt:auditBefore.updatedAt},{...auditBefore,specialReviews:undefined});
  await page.locator('[data-message-id="audit-ai"] [data-special-action="resolve"]').click();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&!document.querySelector('#archiveAuditTrack [data-audit-kind="special"]'));
  a.equal(Object.values((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0])).specialReviews)[0].status,'resolved');
  // Actual file chooser and evidence modal: cancellation, valid marker, and wrong source rejection.
  const diagnostic={cycleId:'same',scanRunId:'test-diagnostic',nativeFormatAudit:{schemaVersion:1,failures:[{scanIndex:4,sourceMessageId:'synthetic-unmatched',sourceMarkerCount:1,role:'ai',originalDomText:auditBefore.messages.find(m=>m.id==='audit-next').text,originalNativeText:'synthetic native text',reason:'fixture format mismatch'}]}};
  // Give the intended row a unique exact source identity; identical text alone would be ambiguous.
  await page.evaluate(async()=>{await archiveScopedGuard().updateCycle('same',r=>({record:{...r,messages:r.messages.map(m=>m.id==='audit-next'?{...m,nativeSourceMessageId:'synthetic-unmatched'}:m)},result:true}));await refresh()});
  const beforeDiagnostic=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  async function pickDiagnostic(obj){const chooser=page.waitForEvent('filechooser');await page.locator('#archiveSpecialDiagnostic').click();await (await chooser).setFiles({name:'diagnostic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))})}
  await pickDiagnostic(diagnostic);await page.locator('#scopedSpecialPreview').waitFor({state:'visible'});
  await page.getByRole('button',{name:'關閉／不標記'}).click();
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]),beforeDiagnostic);
  await pickDiagnostic(diagnostic);await page.locator('#scopedSpecialPreview').waitFor({state:'visible'});
  await page.getByRole('button',{name:'確認新增 1 則藍點'}).click();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&!!document.querySelector('#archiveAuditTrack [data-audit-kind="special"]'));
  const diagnosed=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  a.deepEqual(diagnosed.messages,beforeDiagnostic.messages);a.deepEqual(diagnosed.events,beforeDiagnostic.events);
  a.equal(Object.values(diagnosed.specialReviews).filter(m=>m.status==='pending').length,1);
  await pickDiagnostic(diagnostic);await page.locator('#scopedSpecialPreview').waitFor({state:'visible'});
  a.equal(await page.getByRole('button',{name:'確認新增 0 則藍點'}).isDisabled(),true);
  await page.getByRole('button',{name:'關閉／不標記'}).click();
  await page.locator('button[data-tab="pilotChat"]').click();
  const pilotMark=page.locator('#pilotAuditTrack [data-audit-kind="time"]').first();a.equal(await pilotMark.isVisible(),true);
  const pilotIndex=await pilotMark.getAttribute('data-audit-jump');await pilotMark.focus();await pilotMark.press('Enter');
  a.equal(await page.locator('#pilotChatList [data-dialogue-index="'+pilotIndex+'"]').evaluate(e=>e.classList.contains('archive-time-flash')),true);
  a.equal(await page.locator('#pilotAuditTrack [data-audit-kind="pair"]').count(),0);
  await page.evaluate(async original=>{await archiveScopedGuard().updateCycle('same',()=>({record:original,result:true}));await refresh()},auditOriginal);
  await page.locator('button[data-tab="chat"]').click();
  // Sort two reversed, internally paired manual turns. Refuse cancellation, then confirm backup and compare-and-put.
  await page.evaluate(async()=>{const m=(id,role,minute)=>({id,role,text:id,sourceCreatedAt:'2026-01-01T00:'+minute+':00Z',sourceTimeOrigin:'manual'});await archiveScopedGuard().updateCycle('same',r=>({record:{...r,messages:[m('late-me','me','20'),m('late-ai','ai','21'),m('early-me','me','10'),m('early-ai','ai','11')],events:[]},result:true}));await refresh()});
  const beforeSort=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  const sortPlan=await page.evaluate(()=>archivePreviewCombinedStorySort(current()));
  a.ok(sortPlan.integrity.safe&&sortPlan.changed>0&&sortPlan.afterOrange<sortPlan.beforeOrange);
  page.once('dialog',d=>d.dismiss());await page.locator('#archiveSortCurrentChat').click();
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]),beforeSort);
  const sortDownload=page.waitForEvent('download');const confirmSort=async d=>d.accept();page.on('dialog',confirmSort);
  await page.locator('#archiveSortCurrentChat').click();await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#toast')?.textContent.includes('錯序修復完成'));page.off('dialog',confirmSort);
  a.deepEqual(JSON.parse(fs.readFileSync(await (await sortDownload).path(),'utf8')).cycle,beforeSort);
  const sorted=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);a.deepEqual(sorted.messages,sortPlan.updated.messages);a.deepEqual({...sorted,messages:beforeSort.messages,updatedAt:beforeSort.updatedAt},beforeSort);
  await page.evaluate(async original=>{await archiveScopedGuard().updateCycle('same',()=>({record:original,result:true}));await refresh()},auditOriginal);
  await page.locator('button[data-tab="opening"]').click();a.equal(await page.locator('#docEditor').inputValue(),'A_PRIVATE_OPENING');
  a.equal(await page.locator('#saveDoc').isVisible(),true);a.equal(await page.locator('#cloudBtn').isVisible(),false);
  const rejected=await page.evaluate(async()=>{try{await operation('readwrite',{type:'delete',id:'same'});return false}catch(e){return /唯讀/.test(e.message)}});a.equal(rejected,true);
  const before=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  await page.locator('#docEditor').click();a.equal(await page.locator('#docEditor').evaluate(el=>document.activeElement===el),true);
  await page.locator('#docEditor').fill('A_UPDATED_OPENING');await page.locator('#saveDoc').click();
  await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('內容已儲存'));
  const saved=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  a.equal(saved.opening,'A_UPDATED_OPENING');a.deepEqual({...saved,opening:before.opening,updatedAt:before.updatedAt},before);
  // Concurrent change after the editor opened: actual separate IDB connection.
  await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-archive-v6-account:owner-A:cycles',1);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
   await new Promise((r,j)=>{const tx=db.transaction('cycles','readwrite'),st=tx.objectStore('cycles'),q=st.get('same');q.onsuccess=()=>st.put({...q.result,personality:'A_CONCURRENT_CHANGE'});tx.oncomplete=r;tx.onabort=()=>j(tx.error)});db.close()});
  await page.locator('#docEditor').fill('A_STALE_EDIT');await page.locator('#saveDoc').click();await page.waitForFunction(()=>document.querySelector('#toast')?.textContent.includes('儲存停止'));
  const latest=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
  a.equal(latest.opening,'A_UPDATED_OPENING');a.equal(latest.personality,'A_CONCURRENT_CHANGE');a.equal(await page.locator('#docEditor').inputValue(),'A_STALE_EDIT');
  a.ok((await page.evaluate(()=>__opens)).every(x=>['gal-archive-v6-account:owner-A:cycles','gal-archive-v6-account:owner-A:snapshots','gal-archive-v6-account:owner-A:handovers','gal-archive-v6-account:owner-A:predecessor-raw'].includes(x)));
  // Other text sections use the identical protected route, but each must actually render and save.
  for(const [section,value] of [['personality','A_UPDATED_PERSONALITY'],['easterEggs','A_UPDATED_EASTER']]){
   await page.locator('button[data-tab="'+section+'"]').click();await page.evaluate(()=>refresh());
   const old=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
   await page.locator('#docEditor').fill(value);await page.locator('#saveDoc').click();
   await page.waitForFunction(()=>!archiveScopedDocBusy);
   const row=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0]);
   a.equal(row[section],value);const normalized={...row,updatedAt:old.updatedAt};if(Object.hasOwn(old,section))normalized[section]=old[section];else delete normalized[section];a.deepEqual(normalized,old);
  }
  await page.locator('#editCycle').click();await page.locator('#fieldHero').fill('A_EDITED_HERO');await page.locator('#saveCycle').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0])).hero,'A_EDITED_HERO');
  await page.locator('#editWorld').click();await page.locator('#worldEditor').fill('A_WORLD_TEXT');await page.locator('#saveWorld').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).worlds.find(w=>w.id==='sentinel'))).text,'A_WORLD_TEXT');
  page.once('dialog',dialog=>dialog.accept('A_NEW_WORLD'));await page.locator('#newWorld').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  await page.locator('#newCycle').click();await page.locator('#fieldTitle').fill('A_NEW_CYCLE');await page.locator('#saveCycle').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  const created=await page.evaluate(async()=>await archiveScopedGuard().snapshot());const w=created.worlds.find(x=>x.name==='A_NEW_WORLD'),cycle=created.cycles.find(x=>x.title==='A_NEW_CYCLE');
  a.ok(w&&cycle&&cycle.world===w.id);a.equal(created.cycles.length,2);
  // Exercise all scoped append sections plus note creation and saving.
  await page.locator('button[data-tab="casinoLogs"]').click();await page.locator('button[data-world="sentinel"]').click();a.equal(await page.locator('#content .tab.active').getAttribute('data-tab'),'casinoLogs');
  for(const [section,input,add,key,value] of [['chat','messageInput','addMessage','messages','A_NEW_MESSAGE'],['pilotChat','pilotInput','addPilotMessage','pilotMessages','A_NEW_PILOT'],['quiz','logInput','addLog','quizLogs','A_NEW_QUIZ'],['events','eventInput','addEvent','events','A_NEW_EVENT']]){
   await page.locator('button[data-tab="'+section+'"]').click();
   await page.locator('#'+input).fill(value);await page.locator('#'+add).click();await page.waitForFunction(()=>!archiveScopedDocBusy);
   const row=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
   a.ok(row[key]?.some(x=>x.text===value),section);
  }
  await page.locator('[data-event-status="accepted"]').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'))).events[0].status,'accepted');
  await page.locator('button[data-tab="notes"]').click();await page.locator('#addNoteSection').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  await page.locator('[data-note-title]').fill('A_NOTE_TITLE');await page.locator('[data-note-body]').fill('A_NOTE_BODY');await page.locator('[data-note-save]').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'))).noteSections[0].text,'A_NOTE_BODY');
  // Original note metadata and coexisting legacy text must survive a subsequent save.
  await page.evaluate(async()=>{const api=archiveScopedGuard(),r=(await api.snapshot()).cycles.find(x=>x.id==='same');await api.comparePut('cycles',{...r,notes:'LEGACY_NOTE_KEEP',noteSections:[{...r.noteSections[0],origin:{source:'original'}}]},r);await refresh()});
  await page.locator('[data-note-body]').fill('A_NOTE_EDITED');await page.locator('[data-note-save]').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  const nr=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  a.equal(nr.notes,'LEGACY_NOTE_KEEP');a.deepEqual(nr.noteSections[0].origin,{source:'original'});a.equal(nr.noteSections[0].text,'A_NOTE_EDITED');
  await page.locator('button[data-tab="chat"]').click();a.equal(await page.locator('#archiveComposeImages').count(),1);
  // Existing message editing must preserve identity, exact unmodified fields and other rows.
  for(const [section,key,selector,value] of [['chat','messages','[data-edit="0"]','A_EDITED_MESSAGE'],['pilotChat','pilotMessages','[data-pilotedit="0"]','A_EDITED_PILOT'],['quiz','quizLogs','[data-logedit="0"]','A_EDITED_QUIZ'],['events','events','[data-eventedit="0"]','A_EDITED_EVENT']]){
   await page.locator('button[data-tab="'+section+'"]').click();
   const before=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
   await page.locator(selector).click();await page.locator('.inline-message-editor textarea').fill(value);
   await page.locator('[data-scoped-inline-save]').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
   const after=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
   a.equal(after[key][0].text,value,section);a.deepEqual({...after[key][0],text:before[key][0].text},before[key][0]);
   a.deepEqual({...after,[key]:before[key],updatedAt:before.updatedAt},before);
  }
  await page.locator('button[data-tab="chat"]').click();await page.locator('[data-edit="0"]').click();await page.locator('.inline-message-editor textarea').fill('UNSAVED');await page.locator('[data-scoped-inline-cancel]').click();
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'))).messages[0].text,'A_EDITED_MESSAGE');
  // Actual scoped composer + inline append. Existing image data is never rewritten.
  const mainPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoSBEBAAJgAPmwrjrNAAAAAElFTkSuQmCC','base64');
  for(const [section,key,input,add] of [['chat','messages','messageInput','addMessage'],['pilotChat','pilotMessages','pilotInput','addPilotMessage'],['quiz','quizLogs','logInput','addLog'],['events','events','eventInput','addEvent']]){
   await page.locator('button[data-tab="'+section+'"]').click();await page.locator('#archiveComposeImages input').setInputFiles({name:'main.png',mimeType:'image/png',buffer:mainPng});await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#archiveComposeImages [data-scoped-image-count]')?.textContent.includes('新增圖片 1 張'));
   await page.locator('#'+input).fill('A_IMAGE_'+section);await page.locator('#'+add).click();await page.waitForFunction(()=>!archiveScopedDocBusy);
   const saved=await page.evaluate(async({key,section})=>(await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')[key].find(x=>x.text==='A_IMAGE_'+section),{key,section});
   a.equal(saved.images.length,1);a.match(saved.images[0].data,/^data:image\/(webp|jpeg);base64,/);
  }
  await page.locator('button[data-tab="chat"]').click();await page.locator('[data-edit="0"]').click();await page.locator('#archiveScopedInlineImages input').setInputFiles({name:'inline.png',mimeType:'image/png',buffer:mainPng});await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#archiveScopedInlineImages [data-scoped-image-count]')?.textContent.includes('新增圖片 1 張'));
  await page.locator('[data-scoped-inline-save]').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  const inlineSaved=await page.evaluate(async()=>(await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same').messages[0]);a.equal(inlineSaved.text,'A_EDITED_MESSAGE');a.equal(inlineSaved.images.length,1);
  await page.locator('[data-edit="0"]').click();await page.locator('#archiveScopedInlineImages input').setInputFiles({name:'cancel.png',mimeType:'image/png',buffer:mainPng});await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#archiveScopedInlineImages [data-scoped-image-count]')?.textContent.includes('新增圖片 1 張'));
  await page.locator('[data-scoped-image-remove]').click();await page.locator('[data-scoped-inline-cancel]').click();a.deepEqual(await page.evaluate(async()=>(await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same').messages[0]),inlineSaved);
  const thumb=page.locator('[data-archive-image-open="m1"]');await thumb.click();await page.waitForFunction(()=>document.querySelector('#archiveImageFull')?.naturalWidth===1&&!document.querySelector('#archiveImageModal').classList.contains('hidden'));
  const downloadImage=page.waitForEvent('download');await page.locator('#archiveImageDownload').click();const downloadedImage=fs.readFileSync(await (await downloadImage).path());a.deepEqual(downloadedImage,Buffer.from(inlineSaved.images[0].data.split(',')[1],'base64'));
  await page.locator('#archiveImageClose').click();a.equal(await page.locator('#archiveImageFull').getAttribute('src'),null);
  // Exercise capture-phase clipboard and drop routes using real File/DataTransfer objects.
  const emitImageFiles=async(kind,count,size=0)=>page.evaluate(({kind,count,size,bytes})=>{
   const dt=new DataTransfer();for(let i=0;i<count;i++)dt.items.add(new File([size?new Uint8Array(size):Uint8Array.from(bytes)],kind+'-'+i+'.png',{type:'image/png'}));
   const event=kind==='paste'?new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}):new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});
   return !document.querySelector('#messageInput').dispatchEvent(event);
  },{kind,count,size,bytes:[...mainPng]});
  await page.locator('#messageInput').fill('A_PASTE_DROP');
  a.equal(await emitImageFiles('paste',1),true);
  await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#archiveComposeImages [data-scoped-image-count]')?.textContent.includes('新增圖片 1 張'));
  a.equal(await emitImageFiles('drop',1),true);
  await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#archiveComposeImages [data-scoped-image-count]')?.textContent.includes('新增圖片 2 張'));
  const draftBeforeReject=await page.evaluate(()=>structuredClone(archiveScopedSectionDraft.images));
  const dbBeforeReject=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  a.equal(await emitImageFiles('drop',7),true);await page.waitForFunction(()=>!archiveScopedDocBusy&&archiveScopedSectionDraft.images.length===9);
  const draftAfterNine=await page.evaluate(()=>structuredClone(archiveScopedSectionDraft.images));a.deepEqual(draftAfterNine.slice(0,2),draftBeforeReject);a.equal(draftAfterNine.length,9);
  a.equal(await emitImageFiles('paste',1,25*1024*1024+1),true);await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.deepEqual(await page.evaluate(()=>archiveScopedSectionDraft.images),draftAfterNine);
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),dbBeforeReject);
  await page.locator('#addMessage').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  const pasted=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same').messages.find(x=>x.text==='A_PASTE_DROP'));
  a.deepEqual(pasted.images,draftAfterNine);
  // Remove only the selected raw array index, preserving opaque original records and other fields.
  await page.evaluate(async()=>{const api=archiveScopedGuard(),r=(await api.snapshot()).cycles.find(x=>x.id==='same'),next=structuredClone(r),m=next.messages.find(x=>x.id==='m1');m.images=[{...m.images[0],sourceMetadata:{keep:true}},{opaqueLegacy:'not-renderable'}, {...m.images[0],id:'remove-image',name:'remove-me.png'}];await api.comparePut('cycles',next,r);await refresh()});
  const imageRemovalBefore=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  await page.locator('[data-edit="0"]').click();
  a.equal(await page.locator('[data-scoped-image-toggle]').count(),2);
  await page.locator('[data-scoped-image-toggle="2"]').click();
  a.match(await page.locator('#archiveScopedInlineImages [data-scoped-image-count]').textContent(),/待移除 1 張/);
  await page.locator('[data-scoped-inline-cancel]').click();
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),imageRemovalBefore);
  await page.locator('[data-edit="0"]').click();await page.locator('[data-scoped-image-toggle="2"]').click();await page.locator('[data-scoped-image-toggle="2"]').click();
  a.doesNotMatch(await page.locator('#archiveScopedInlineImages [data-scoped-image-count]').textContent(),/待移除/);
  await page.locator('[data-scoped-image-toggle="2"]').click();await page.locator('[data-scoped-inline-save]').click();await page.waitForFunction(()=>!archiveScopedDocBusy&&!archiveScopedInline);
  const imageRemovalAfter=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  const expectedRemoval=structuredClone(imageRemovalBefore);expectedRemoval.messages.find(x=>x.id==='m1').images.splice(2,1);expectedRemoval.updatedAt=imageRemovalAfter.updatedAt;
  a.deepEqual(imageRemovalAfter,expectedRemoval);

  // Scoped bulk import: editable preview, source change refusal, explicit confirmation, atomic append.
  await page.locator('#toggleBulk').click();await page.locator('#bulkInput').fill('我：批次玩家\n第二行\n他：批次 AI');
  await page.locator('#previewBulk').click();a.equal(await page.locator('#bulkItems .smartitem').count(),2);
  const bulkBefore=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  await page.locator('#bulkInput').fill('我：變更原始輸入');await page.locator('#appendBulk').click();a.match(await page.locator('#bulkPreview').textContent(),/重新預覽/);
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),bulkBefore);
  await page.locator('#bulkInput').fill('我：批次玩家\n第二行\n他：批次 AI');await page.locator('#previewBulk').click();
  await page.locator('[data-scoped-bulk-field="text"][data-bulk-index="1"]').fill('確認後的 AI\n保留換行');
  page.once('dialog',d=>d.dismiss());await page.locator('#appendBulk').click();a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),bulkBefore);
  page.once('dialog',d=>d.accept());await page.locator('#appendBulk').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  const bulkAfter=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  a.deepEqual(bulkAfter.messages.slice(0,-2),bulkBefore.messages);a.deepEqual(bulkAfter.messages.slice(-2).map(x=>[x.role,x.text]),[['me','批次玩家\n第二行'],['ai','確認後的 AI\n保留換行']]);
  for(const [section,key] of [['quiz','quizLogs']]){
   await page.locator('button[data-tab="'+section+'"]').click();await page.locator('#logManager').fill('A_BULK_MANAGER');
   await page.locator('#toggleLogBulk').click();await page.locator('#logBulkInput').fill('我：問題\n他：回答');await page.locator('#previewLogBulk').click();
   await page.locator('[data-scoped-bulk-field="manager"][data-bulk-index="1"]').fill('A_REVIEWED_MANAGER');
   page.once('dialog',d=>d.accept());await page.locator('#appendLogBulk').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
   const r=await page.evaluate(async key=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')[key],key);
   a.deepEqual(r.slice(-2).map(x=>[x.role,x.manager,x.text]),[['me','','問題'],['ai','A_REVIEWED_MANAGER','回答']])
  }
  await page.locator('button[data-tab="chat"]').click();
  // Time machine uses a separate scoped snapshot zone, never the old fixed database.
  await page.locator('button[data-world="sentinel"]').click();await page.locator('#timeMachineOpen').click();await page.waitForFunction(()=>document.querySelector('#tmCycleName')?.textContent.includes('0 份'));
  await page.locator('#tmSave').click();await page.waitForFunction(()=>document.querySelector('#tmCycleName')?.textContent.includes('1 份'));
  const [snaps]=await page.evaluate(()=>archiveScopedLease.execute('snapshots',[{store:'snapshots',type:'all'}]));a.equal(snaps.length,1);a.equal(snaps[0].cycle.id,'same');
  await page.locator('#tmOld').selectOption(snaps[0].id);await page.locator('#tmCompare').click();await page.waitForFunction(()=>document.querySelector('#tmStatus')?.textContent.includes('比較完成'));
  a.match(await page.locator('#tmStatus').textContent(),/0 項變更/);
  // Simulate another cooperating tab updating the live record while the modal stays open.
  const tmOriginal=snaps[0].cycle;
  await page.evaluate(async()=>{const api=archiveScopedGuard(),r=(await api.snapshot()).cycles.find(x=>x.id==='same'),next=structuredClone(r);next.casinoLogs=[{id:'casino-tm',role:'me',text:'CASINO_TM'}];next.realChatLogs=[{id:'real-tm',role:'me',text:'REAL_TM'}];next.rejectedEvents=[{id:'rejected-tm',role:'me',text:'REJECTED_TM'}];next.customEvidence={changed:true};const image=next.messages.find(m=>m.images?.some(im=>typeof im.data==='string'));if(!image)throw Error('missing image fixture');const im=image.images.find(im=>typeof im.data==='string');im.data=im.data.slice(0,-5)+(im.data.at(-5)==='A'?'B':'A')+im.data.slice(-4);await api.comparePut('cycles',next,r)});
  await page.locator('#tmCompare').click();await page.waitForFunction(()=>!ArchiveTimeMachine.isBusy()&&document.querySelector('#tmStatus')?.textContent.includes('比較完成')&&!document.querySelector('#tmDownloadJSON').disabled);
  const tmDownload=page.waitForEvent('download');await page.locator('#tmDownloadJSON').click();await page.waitForFunction(()=>!ArchiveTimeMachine.isBusy());a.doesNotMatch(await page.locator('#tmStatus').textContent(),/⛔/);const diff=JSON.parse(fs.readFileSync(await (await tmDownload).path(),'utf8'));
  for(const type of ['casinoLogs','realChatLogs','rejectedEvents'])a.ok(diff.changes.some(x=>x.type===type&&x.change==='added'),type);
  a.ok(diff.changes.some(x=>x.key==='customEvidence'));a.ok(diff.changes.some(x=>x.imageChanged&&x.oldImageCount===x.newImageCount));
  await page.locator('#tmClose').click();await page.evaluate(async prior=>{const api=archiveScopedGuard(),r=(await api.snapshot()).cycles.find(x=>x.id==='same');await api.comparePut('cycles',prior,r);await refresh()},tmOriginal);
  // Actual handover UI: additive operations only, original file bytes and shared review isolation.
  await page.locator('#newHandover').click();await page.locator('#handoverTitle').fill('A_HANDOVER');await page.locator('#handoverAuthor').fill('A_AUTHOR');await page.locator('#handoverCreate').click();
  await page.waitForFunction(()=>document.querySelector('#handoverNote')&&!ArchiveHandover.isBusy());
  const longNote='A_HANDOVER_NOTE'+ '長'.repeat(100001)+'END_OF_FULL_NOTE';await page.locator('#handoverNote').fill(longNote);await page.locator('[data-ha-action="note"]').click();await page.waitForFunction(()=>document.querySelector('#handoverEntries')?.textContent.includes('A_HANDOVER_NOTE')&&!ArchiveHandover.isBusy());
  await page.locator('#handoverFiles').setInputFiles({name:'a.txt',mimeType:'text/plain',buffer:Buffer.from('A_FILE_BYTES')});await page.locator('[data-ha-action="upload"]').click();await page.waitForFunction(()=>document.querySelector('#handoverEntries')?.textContent.includes('a.txt')&&!ArchiveHandover.isBusy());
  const hand=await page.evaluate(async()=>{const r=await GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel');return {thread:r.threads[0],bytes:await r.entries.find(e=>e.kind==='file').blob.text()}});a.equal(hand.thread.fileCount,1);a.equal(hand.thread.noteCount,1);a.equal(hand.bytes,'A_FILE_BYTES');
  await page.locator('[data-ha-action="switch-view"][data-ha-view="reviews"]').click();await page.locator('#handoverReviewer').fill('A_REVIEWER');await page.locator('#handoverReviewText').fill('A_SHARED_REVIEW');await page.locator('[data-ha-action="add-review"]').click();await page.waitForFunction(()=>document.querySelector('#content')?.textContent.includes('A_SHARED_REVIEW')&&!ArchiveHandover.isBusy());
  await page.locator('[data-ha-action="switch-view"][data-ha-view="self"]').click();await page.locator('#handoverSelfText').fill('A_SELF_REVIEW');await page.locator('[data-ha-action="save-self"]').click();await page.waitForFunction(()=>document.querySelector('#handoverSelfText')?.value==='A_SELF_REVIEW'&&!ArchiveHandover.isBusy());
  await page.locator('#handoverSelfText').fill('A_SELF_UPDATED');await page.locator('[data-ha-action="save-self"]').click();await page.waitForFunction(()=>document.querySelector('#handoverStatus')?.textContent.includes('已保存')&&!ArchiveHandover.isBusy());
  await page.locator('[data-ha-action="switch-view"][data-ha-view="reviews"]').click();await page.locator('[data-ha-action="edit-review"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('[data-ha-action="add-review"]')?.textContent==='更新評語'&&document.querySelector('#handoverReviewText')?.value==='A_SHARED_REVIEW');await page.locator('#handoverReviewText').fill('A_SHARED_UPDATED');await page.locator('[data-ha-action="add-review"]').click();await page.waitForFunction(()=>document.querySelector('#handoverStatus')?.textContent.includes('已更新評語')&&!ArchiveHandover.isBusy());
  page.once('dialog',dialog=>dialog.accept('A_HANDOVER_RENAMED'));await page.locator('[data-ha-action="rename"]').click();await page.waitForFunction(()=>document.querySelector('#content h2')?.textContent==='A_HANDOVER_RENAMED'&&!ArchiveHandover.isBusy());
  await page.locator('[data-ha-action="switch-view"][data-ha-view="files"]').click();
  const fileDownload=page.waitForEvent('download');await page.locator('[data-ha-action="download"]').click();a.equal(fs.readFileSync(await (await fileDownload).path(),'utf8'),'A_FILE_BYTES');
  const edited=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));
  a.equal(edited.threads[0].title,'A_HANDOVER_RENAMED');a.equal(edited.threads[0].fileCount,1);a.equal(edited.entries.filter(e=>e.kind==='self-review').length,1);a.equal(edited.entries.find(e=>e.kind==='self-review').text,'A_SELF_UPDATED');a.equal(edited.entries.find(e=>e.kind==='review').text,'A_SHARED_UPDATED');
  const packDownload=page.waitForEvent('download');await page.locator('[data-ha-action="backup-thread"]').click();const packBytes=fs.readFileSync(await (await packDownload).path());
  a.ok(packBytes.toString('utf8',0,25).startsWith('GAL-ARCHIVE-HANDOVER-V3'));
  await page.waitForFunction(()=>!ArchiveHandover.isBusy());await page.locator('[data-ha-action="back"]').click();
  page.once('dialog',dialog=>dialog.accept());await page.locator('#handoverImportFile').setInputFiles({name:'test.ghb',mimeType:'application/octet-stream',buffer:packBytes});
  await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverStorageStatus')?.textContent.includes('已匯入 1 個交接對話'));
  const imported=await page.evaluate(async()=>{const r=await GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel');return {threads:r.threads,files:await Promise.all(r.entries.filter(e=>e.kind==='file').map(async e=>({id:e.id,text:await e.blob.text()}))),reviews:r.entries.filter(e=>e.kind==='review').length,self:r.entries.filter(e=>e.kind==='self-review').length,notes:r.entries.filter(e=>e.kind==='note').map(e=>e.text)}});
  a.equal(imported.threads.length,2,'import threads');a.equal(imported.files.length,2,'import attachment count');a.ok(imported.files.every(e=>e.text==='A_FILE_BYTES'),'import attachment bytes');a.equal(imported.reviews,1,'shared review deduplication');a.equal(imported.self,2,'import self-review count');a.deepEqual(imported.notes,[longNote,longNote],'long handover note survives exact GHB export and import');a.equal(new Set(imported.threads.map(x=>x.id)).size,2);
  await page.locator('[data-ha-action="back"]').click();
  // Truncation must fail before any new handover rows are added.
  await page.locator('#handoverImportFile').setInputFiles({name:'truncated.ghb',mimeType:'application/octet-stream',buffer:packBytes.subarray(0,packBytes.length-1)});
  await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverStorageStatus')?.textContent.includes('匯入停止'));
  const afterRejected=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));
  a.equal(afterRejected.threads.length,2);a.equal(afterRejected.entries.filter(e=>e.kind==='file').length,2);
  // Delete only the imported synthetic duplicate, not the original.
  const originalId=edited.threads[0].id,duplicateId=imported.threads.find(x=>x.id!==originalId).id;
  await page.locator('[data-handover-id="'+duplicateId+'"]').click();await page.waitForFunction(()=>document.querySelector('#handoverEntries')?.textContent.includes('a.txt'));
  page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-ha-action="delete-thread"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy());
  a.equal((await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'))).threads.length,2);
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-ha-action="delete-entry"]').filter({hasText:'刪除此備註'}).click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&!document.querySelector('#handoverEntries')?.textContent.includes('A_HANDOVER_NOTE'));
  const afterNote=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));a.equal(afterNote.threads.find(x=>x.id===duplicateId).noteCount,0);
  await page.locator('[data-ha-action="switch-view"][data-ha-view="self"]').click();await page.waitForFunction(()=>document.querySelector('#handoverSelfText')?.value==='A_SELF_UPDATED');
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-ha-action="delete-self"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverSelfText')?.value==='');
  const afterSelf=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));a.equal(afterSelf.threads.find(x=>x.id===duplicateId).selfReviewCount,0);a.equal(afterSelf.entries.filter(e=>e.kind==='self-review').length,1);
  await page.locator('[data-ha-action="switch-view"][data-ha-view="reviews"]').click();await page.locator('#handoverReviewer').fill('temporary fixture');await page.locator('#handoverReviewText').fill('TEMP_DELETE_REVIEW');await page.locator('[data-ha-action="add-review"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#content')?.textContent.includes('TEMP_DELETE_REVIEW'));
  page.once('dialog',dialog=>dialog.accept());await page.locator('.handover-entry').filter({hasText:'TEMP_DELETE_REVIEW'}).locator('[data-ha-action="delete-entry"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&!document.querySelector('#content')?.textContent.includes('TEMP_DELETE_REVIEW'));
  const afterReview=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));a.equal(afterReview.entries.filter(e=>e.kind==='review').length,1);a.equal(afterReview.entries.find(e=>e.kind==='review').text,'A_SHARED_UPDATED');
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-ha-action="delete-thread"]').click();await page.waitForFunction(id=>!ArchiveHandover.isBusy()&&!document.querySelector('[data-handover-id="'+id+'"]'),duplicateId);
  const afterDelete=await page.evaluate(()=>GalArchiveV6AccountLocal.handovers(archiveScopedLease).snapshot('sentinel'));a.equal(afterDelete.threads.length,1);a.equal(afterDelete.threads[0].id,originalId);a.equal(afterDelete.entries.filter(e=>e.kind==='review').length,1);a.ok(afterDelete.deletes.some(e=>e.id==='thread:'+duplicateId));
  await page.locator('[data-handover-id="'+originalId+'"]').click();await page.waitForFunction(()=>document.querySelector('#handoverFiles')&&!ArchiveHandover.isBusy());
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNoSBEBAAJgAPmwrjrNAAAAAElFTkSuQmCC','base64');
  await page.locator('#handoverFiles').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});await page.locator('[data-ha-action="upload"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverEntries')?.textContent.includes('fixture.png'));
  await page.locator('[data-ha-action="preview"]').click();await page.waitForFunction(()=>document.querySelector('#handoverPreview img')?.naturalWidth===1);
  const previewUrl=await page.locator('#handoverPreview img').getAttribute('src');await page.evaluate(()=>{const revoke=URL.revokeObjectURL;window.__previewRevocations=[];URL.revokeObjectURL=function(u){__previewRevocations.push(u);return revoke.call(URL,u)}});
  await page.locator('#handoverPreviewClose').click();a.equal(await page.locator('#handoverPreview').count(),0);a.ok((await page.evaluate(()=>__previewRevocations)).includes(previewUrl));
  await page.locator('#handoverFiles').setInputFiles([{name:'forged.png',mimeType:'image/png',buffer:Buffer.from('not an image')},{name:'download-only.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF synthetic')}]);await page.locator('[data-ha-action="upload"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverEntries')?.textContent.includes('download-only.pdf'));
  a.equal(await page.locator('.handover-entry').filter({hasText:'download-only.pdf'}).locator('[data-ha-action="preview"]').count(),0);
  await page.locator('.handover-entry').filter({hasText:'forged.png'}).locator('[data-ha-action="preview"]').click();await page.waitForFunction(()=>!ArchiveHandover.isBusy()&&document.querySelector('#handoverStatus')?.textContent.includes('圖片檔頭與宣告格式不符'));a.equal(await page.locator('#handoverPreview').count(),0);
  await page.locator('.handover-entry').filter({hasText:'fixture.png'}).locator('[data-ha-action="preview"]').click();await page.waitForFunction(()=>document.querySelector('#handoverPreview img')?.naturalWidth===1);
  const livePreview=await page.locator('#handoverPreview img').getAttribute('src');
  // Change account in the same document, synchronous clear before reload.
  const nav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());
  const cleared=await page.evaluate(url=>{__emit('owner-B');return document.documentElement.dataset.archiveAccount==='locked'&&!document.body.innerText.includes('A_PRIVATE_MESSAGE')&&document.querySelector('#content').childElementCount===0&&!document.querySelector('#handoverPreview')&&__previewRevocations.includes(url)},livePreview);
  a.equal(cleared,true);await nav;await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-B'));
  a.doesNotMatch(await page.locator('body').innerText(),/A_PRIVATE|LEGACY_DO_NOT_READ|A_HANDOVER_RENAMED/);a.equal(await page.locator('button[data-cycle]').count(),0);a.equal(await page.locator('[data-handover-id]').count(),0);
  a.ok((await page.evaluate(()=>__opens)).every(x=>['gal-archive-v6-account:owner-B:cycles','gal-archive-v6-account:owner-B:handovers','gal-archive-v6-account:owner-B:predecessor-raw'].includes(x)));
  const nav2=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.locator('#archiveAccountLogout').click();await nav2;
  await page.waitForFunction(()=>document.querySelector('#archiveAccountStatus')?.textContent.includes('未登入時'));
  a.equal(await page.locator('.app').isVisible(),false);a.deepEqual(await page.evaluate(()=>__opens),[]);
  await page.evaluate(()=>__emit('owner-A'));await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready');
  a.match(await page.locator('#content').innerText(),/A_EDITED_MESSAGE/);a.doesNotMatch(await page.locator('body').innerText(),/LEGACY_DO_NOT_READ/);
  // Revoke the real account session after the IndexedDB put is queued.
  await page.locator('button[data-tab="opening"]').click();await page.locator('#docEditor').fill('A_REVOKED_WRITE');
  await page.evaluate(()=>{const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){
   const request=original.apply(this,args);
   if(this.name==='cycles'){IDBObjectStore.prototype.put=original;__emit('owner-B');sessionStorage.setItem('revocation-proof',JSON.stringify({locked:document.documentElement.dataset.archiveAccount==='locked',cleared:document.querySelector('#content').childElementCount===0}))}
   return request
  }});
  const revokeNav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());
  await page.locator('#saveDoc').click();await revokeNav;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-B'));
  a.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('revocation-proof'))),{locked:true,cleared:true});
  a.equal(await page.locator('button[data-cycle]').count(),0);
  const restoreNav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.evaluate(()=>__emit('owner-A'));await restoreNav;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-A'));
  const restored=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  a.equal(restored.opening,'A_UPDATED_OPENING');a.equal(restored.hero,'A_EDITED_HERO');a.equal(restored.personality,'A_UPDATED_PERSONALITY');a.equal(restored.easterEggs,'A_UPDATED_EASTER');
  // Pause the actual image decoder, revoke the account while conversion is pending, then release it.
  await page.locator('button[data-tab="chat"]').click();
  const beforeImageSwitch=await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same'));
  await page.evaluate(()=>{const original=window.createImageBitmap.bind(window);window.createImageBitmap=async(...args)=>{window.__imageDecodeStarted=true;await new Promise(resolve=>{window.__releaseImageDecode=resolve});return original(...args)}});
  await page.locator('#archiveComposeImages input').setInputFiles({name:'revoked.png',mimeType:'image/png',buffer:mainPng});
  await page.waitForFunction(()=>window.__imageDecodeStarted&&archiveScopedDocBusy);
  const imageNav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());
  const imageCleared=await page.evaluate(()=>{__emit('owner-B');const clear=document.documentElement.dataset.archiveAccount==='locked'&&document.querySelector('#content').childElementCount===0&&!document.querySelector('#archiveComposeImages');window.__releaseImageDecode();return clear});
  a.equal(imageCleared,true);await imageNav;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-B'));
  a.equal(await page.locator('button[data-cycle]').count(),0);a.doesNotMatch(await page.locator('body').innerText(),/A_PASTE_DROP|revoked.png/);
  const imageReturn=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.evaluate(()=>__emit('owner-A'));await imageReturn;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-A'));
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),beforeImageSwitch);
  // A cooperating open main tab must immediately clear cached DOM when another tab starts migration.
  const secondTab=await ctx.newPage();await secondTab.goto(base+'/seed');await secondTab.addScriptTag({url:base+'/apps/gal-archive-v6/v6-account-local.js'});
  await secondTab.evaluate(()=>{const api=GalArchiveV6AccountLocal,uid='owner-A',controller=api.create({idb:indexedDB,currentUid:()=>uid,onClear:()=>{},migrationAccess:true}),token=controller.select(uid);window.__finishMigration=null;
   window.__migrationFence=controller.withMigration(token,async l=>{l.begin('a'.repeat(64));await new Promise(r=>window.__finishMigration=r);l.finish('a'.repeat(64))}).finally(()=>controller.dispose())
  });
  await secondTab.waitForFunction(()=>!!window.__finishMigration);
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='locked'&&document.querySelector('#content').childElementCount===0);
  a.match(await page.locator('#archiveAccountStatus').textContent(),/主館畫面已清除/);
  await secondTab.evaluate(async()=>{__finishMigration();await __migrationFence});await secondTab.close();
  await page.reload();await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-A'));
  a.deepEqual(await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles.find(x=>x.id==='same')),beforeImageSwitch);
  // Migrate the original synthetic V5 database into a fresh UID, then open the actual main page.
  const migrationReceipt=await page.evaluate(async()=>{
   const api=GalArchiveV6AccountLocal,uid='owner-migrated',controller=api.create({idb:indexedDB,currentUid:()=>uid,onClear:()=>{},migrationAccess:true}),token=controller.select(uid);
   const lease={uid,guard:()=>controller.assertActive(token),withMigration:fn=>controller.withMigration(token,fn)},base={idb:indexedDB,lease,expectedOwnerUid:uid};
   const opfs=await navigator.storage.getDirectory(),folder=await opfs.getDirectoryHandle('synthetic-main-migration',{create:true});
   try{
    const saved=await api.saveLegacyCollection({...base,confirm:'READ-ONLY-LEGACY-PRESERVE',parentDirectory:folder}),directory=await folder.getDirectoryHandle(saved.name);
    return await api.migrateLegacyCollection({...base,directory,manifestSha256:saved.manifestSha256,confirm:'MIGRATE-VERIFIED-LEGACY-ADD-ONLY',externalFreezeConfirmed:true,externalBackupConfirmed:true,authorize:async proof=>proof.uid===uid&&proof.manifestSha256===saved.manifestSha256})
   }finally{controller.dispose();await opfs.removeEntry(folder.name,{recursive:true})}
  });
  a.equal(migrationReceipt.complete,true);a.equal(migrationReceipt.sourceRows,1);a.equal(migrationReceipt.targetRows,1);
  const migratedNav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.evaluate(()=>__emit('owner-migrated'));await migratedNav;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-migrated'));
  a.match(await page.locator('#cycles').innerText(),/LEGACY_DO_NOT_READ/);a.match(await page.locator('#content').innerText(),/A_PRIVATE_MESSAGE/);
  await page.locator('button[data-tab="opening"]').click();a.equal(await page.locator('#docEditor').inputValue(),'A_PRIVATE_OPENING');
  await page.locator('#docEditor').fill('MIGRATED_NEW_EDIT');await page.locator('#saveDoc').click();await page.waitForFunction(()=>!archiveScopedDocBusy);
  a.equal((await page.evaluate(async()=> (await archiveScopedGuard().snapshot()).cycles[0])).opening,'MIGRATED_NEW_EDIT');
  // Canonical JSON allows shared values, reports absent optional fields, rejects real cycles and typed data.
  const jsonCases=await page.evaluate(async()=>{
   const api=GalArchiveV6AccountLocal,shared={range:[1,2]},row={id:'j',world:'sentinel',title:'JSON fixture',messages:[{id:'m',text:'原文',source:shared}],other:shared,optional:undefined};
   const rows=[row],lease={uid:'json-fixture',guard(){},execute:async(z,ops)=>ops.map(op=>op.store==='cycles'?rows:[]),atomicUpdate:async(z,ops,fn)=>{const p=fn(ops.map(op=>rows.find(r=>r.id===op.key)));return p}};
   const c=api.canonical(lease,{mergeCycle(){}}),out=await c.exportJson(),p=JSON.parse(out.text),same=await c.importJson(out.text,{dryRun:true});
   const big='x'.repeat(65*1024*1024);rows[0]={...row,opening:big};const large=await c.exportJson();const largeOk=JSON.parse(large.text).cycles[0].opening===big;
   const errors=[];for(const bad of [new Blob(['x']),new Date(0),[undefined]]){rows[0]={...row,invalid:bad};try{await c.exportJson();errors.push('accepted')}catch(e){errors.push(e.message)}}
   rows[0]={...row};rows[0].invalid=rows[0];try{await c.exportJson();errors.push('accepted')}catch(e){errors.push(e.message)}
   return {sharedEqual:JSON.stringify(p.cycles[0].messages[0].source)===JSON.stringify(p.cycles[0].other),omitted:out.undefinedObjectFields,notes:p.jsonExportNotes.undefinedObjectFields,unchanged:same.unchanged,sourceUnchanged:row.messages[0].source===row.other&&Object.hasOwn(row,'optional'),largeOk,errors}
  });a.ok(jsonCases.sharedEqual&&jsonCases.sourceUnchanged&&jsonCases.largeOk);a.equal(jsonCases.omitted,1);a.equal(jsonCases.notes,1);a.equal(jsonCases.unchanged,1);a.ok(jsonCases.errors.every(x=>x.includes('invalid')));a.match(jsonCases.errors[3],/真正循環參照/);
  // Actual canonical backup UI: exact JSON download, no overwrite, all-or-nothing add.
  const jsonDownload=page.waitForEvent('download');await page.locator('#exportCanonBtn').click();const exportedJson=JSON.parse(fs.readFileSync(await (await jsonDownload).path(),'utf8'));
  a.equal(exportedJson.cycles[0].opening,'MIGRATED_NEW_EDIT');a.equal(exportedJson.format,'gal-ai-archive');
  const canonicalBefore=await page.evaluate(()=>archiveScopedGuard().snapshot());
  const newRecord={...exportedJson.cycles[0],id:'imported-exact',title:'EXACT_IMPORTED',opening:'imported opening',originMetadata:{keep:true}};
  const conflicting={...exportedJson.cycles[0],opening:'DO_NOT_OVERWRITE'};
  const pack=cycles=>JSON.stringify({format:'gal-ai-archive',version:8,cycles,worlds:[]});
  await page.locator('#importBtn').click();await page.locator('#scopedImportPaste').fill(pack([newRecord,conflicting]));await page.locator('#scopedImportCheck').click();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#scopedImportStatus')?.textContent.includes('相同 ID'));
  a.equal(await page.locator('#scopedImportApply').isDisabled(),true);a.deepEqual(await page.evaluate(()=>archiveScopedGuard().snapshot()),canonicalBefore);
  await page.locator('#scopedImportPaste').fill(pack([newRecord,exportedJson.cycles[0]]));await page.locator('#scopedImportCheck').click();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#scopedImportStatus')?.textContent.includes('預檢通過'));
  a.match(await page.locator('#scopedImportStatus').textContent(),/新增 1，一致 1/);a.deepEqual(await page.evaluate(()=>archiveScopedGuard().snapshot()),canonicalBefore);
  page.once('dialog',d=>d.dismiss());await page.locator('#scopedImportApply').click();a.deepEqual(await page.evaluate(()=>archiveScopedGuard().snapshot()),canonicalBefore);
  page.once('dialog',d=>d.accept());await page.locator('#scopedImportApply').click();await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#scopedImportModal').classList.contains('hidden'));
  const afterCanonical=await page.evaluate(()=>archiveScopedGuard().snapshot());a.deepEqual(afterCanonical.cycles.find(x=>x.id==='imported-exact'),newRecord);a.deepEqual(afterCanonical.cycles.find(x=>x.id===canonicalBefore.cycles[0].id),canonicalBefore.cycles[0]);
  // Regression: an individual metadata page above the old 32 MiB ceiling must export and verify intact.
  // Isolated read-only fixture; never place large test data in the actual test account.
  const largeBackup=await page.evaluate(async()=>{
   const api=GalArchiveV6AccountLocal,big='x'.repeat(33*1024*1024),small={id:'b',text:'small'},large={id:'a',text:big,attachment:new Blob([new Uint8Array([1,2,3])])};
   const data=[large,small],lease={uid:'large-fixture',guard(){},withBackup:async fn=>fn(lease),execute:async(zone,ops)=>ops.map(op=>{const rows=zone==='cycles'&&op.store==='cycles'?data:[];if(op.type==='count')return rows.length;if(op.type==='keys')return rows.map(x=>x.id);if(op.type==='get')return rows.find(x=>x.id===op.key);throw Error('unexpected read')})};
   const {blob,receipt}=await api.exportScopedBundle({lease});let exact=false,smallOk=false;
   const proof=await api.inspectScopedBundle({blob,lease,expectedManifestSha256:receipt.manifestSha256,onPage:async(z,s,rows)=>{for(const r of rows){if(r.id==='a')exact=r.text===big&&String(new Uint8Array(await r.attachment.arrayBuffer()))==='1,2,3';if(r.id==='b')smallOk=r.text==='small'}}});
   let wrongHashRejected=false;try{await api.inspectScopedBundle({blob,lease,expectedManifestSha256:'0'.repeat(64)})}catch(e){wrongHashRejected=true}
   return {bytes:blob.size,rows:proof.rows,pages:proof.pages,exact,smallOk,wrongHashRejected}
  });a.ok(largeBackup.bytes>32*1024*1024);a.equal(largeBackup.rows,2);a.equal(largeBackup.pages,2);a.ok(largeBackup.exact&&largeBackup.smallOk&&largeBackup.wrongHashRejected);
  // Actual GAB download and selected-file verification, no write route.
  const gabDownload=page.waitForEvent('download');await page.locator('#exportBtn').click();const gabFile=await (await gabDownload).path();
  await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#scopedBackupStatus')?.textContent.includes('完整備份下載'));
  const receiptDownload=page.waitForEvent('download');await page.locator('#scopedBackupReceiptDownload').click();
  const gabReceipt=JSON.parse(fs.readFileSync(await (await receiptDownload).path(),'utf8'));a.equal(gabReceipt.rows,2);a.equal(gabReceipt.externalFileSaved,false);
  await page.locator('#importBtn').click();await page.locator('#scopedImportFile').setInputFiles({name:'actual.gab',mimeType:'application/octet-stream',buffer:fs.readFileSync(gabFile)});
  await page.waitForFunction(()=>!archiveScopedDocBusy);await page.locator('#scopedBackupHash').fill(gabReceipt.manifestSha256);
  await page.locator('#scopedImportCheck').click();await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#scopedImportStatus')?.textContent.includes('完整 .gab 核驗通過'));
  a.match(await page.locator('#scopedImportStatus').textContent(),/外部 SHA-256 一致/);a.equal(await page.locator('#scopedImportApply').isDisabled(),true);
  a.deepEqual(await page.evaluate(()=>archiveScopedGuard().snapshot()),afterCanonical);await page.locator('#scopedImportClose').click();
  // Actual scoped native overwrite uses the real validator and before/after snapshots.
  const nativeBefore=await page.evaluate(async()=>{const r=current();return {record:structuredClone(r),worldName:WORLDS.find(w=>w.id===r.world).name}});
  const nativeSource={format:'gal-ai-authoritative-scan',version:1,scope:'entire-opening-to-bottom',readOnlyUntilImported:true,scannerVersion:'0.10.108',coreVersion:'0.10.108',target:{cycleId:nativeBefore.record.id,worldName:nativeBefore.worldName},opening:'SYNTHETIC_NATIVE_OPENING',rawRows:3,messages:[{id:'native-me',role:'me',text:'SYNTHETIC_NATIVE_PLAYER',gameTime:null,scanIndex:1,sourceKind:'gal-ai-native',sourceEventId:'source-me',chatKey:'synthetic-native'},{id:'native-ai',role:'ai',text:'｜日期不詳｜\n｜時間不詳｜\nSYNTHETIC_NATIVE_AI',gameTime:null,scanIndex:2,sourceKind:'gal-ai-native',sourceEventId:'source-ai',chatKey:'synthetic-native'}],events:[],validation:{ok:true,integrityOk:true,nativeFormatComplete:true,pairs:1,events:0},nativeFormatAudit:{complete:true,checked:2,verified:2,failed:0},eventAudit:{complete:true,exportedEvents:0,ordinaryAiTotal:1,ordinaryAiVerified:1,unresolvedAccepted:0,unresolvedHeaders:0,unreadableHistoryMarkers:0,unverifiedCards:[]}};
  await page.locator('#galNativeOpen').click();await page.locator('#galNativeFile').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...nativeSource,target:{...nativeSource.target,cycleId:'wrong'}}))});
  await page.waitForFunction(()=>!archiveScopedDocBusy);await page.locator('#galNativePreview').click();a.equal(await page.locator('#galNativeApply').isDisabled(),true);
  await page.locator('#galNativeFile').setInputFiles({name:'native.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(nativeSource))});
  await page.waitForFunction(()=>!archiveScopedDocBusy);await page.locator('#galNativePreview').click();a.match(await page.locator('#galNativeStatus').textContent(),/來源核驗通過/);
  a.equal(await page.locator('#galNativeApply').isDisabled(),true);
  const nativeBackup=page.waitForEvent('download');await page.locator('#scopedNativeBackup').click();a.deepEqual(JSON.parse(fs.readFileSync(await (await nativeBackup).path(),'utf8')).cycle,nativeBefore.record);
  await page.locator('#scopedNativeBackupSaved').check();if(await page.locator('#galNativeConfirmLostAccepted').isVisible())await page.locator('#galNativeConfirmLostAccepted').check();
  page.once('dialog',d=>d.accept());await page.locator('#galNativeApply').click();await page.waitForFunction(()=>!archiveScopedDocBusy&&document.querySelector('#galNativeStatus')?.textContent.includes('逐欄回讀完成'));
  const nativeAfter=await page.evaluate(async()=>{const [s]=await archiveScopedLease.execute('snapshots',[{store:'snapshots',type:'all'}]);return {record:current(),snapshots:s}});
  a.equal(nativeAfter.record.opening,nativeSource.opening);a.equal(nativeAfter.record.messages.length,2);a.deepEqual(nativeAfter.snapshots.find(s=>s.kind==='before-native').cycle,nativeBefore.record);a.deepEqual(nativeAfter.snapshots.find(s=>s.kind==='after-native').cycle,nativeAfter.record);
  for(const k of Object.keys(nativeBefore.record))if(!['opening','messages','events','specialReviews','updatedAt'].includes(k))a.deepEqual(nativeAfter.record[k],nativeBefore.record[k]);
  await page.locator('#galNativeClose').click();
  // Live evidence belongs to a separate store and must not modify native canonical rows.
  const evidenceText='我：\n新 WHIF 原文  \n他：\n原始回覆\n';
  await page.evaluate(async text=>{
   const h=archiveScopedLease,c=GalArchiveV6LiveCentral,b=GalArchiveV6,p=GalArchiveV6People,flags={reviewOnly:true,canonical:false,importable:false},heart={format:b.CONTRACT,version:1,...flags,bindings:b.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))},manifest={format:p.FORMAT,version:1,...flags,people:[{id:'live-person',name:'Fixture predecessor',role:'predecessor'}],entries:[]};
   await h.execute('predecessor-raw',[{store:'raw',type:'add',value:{hash:'personal-catalog-v1',personalCatalog:true,manifest,heart}}]);
   const generationId=crypto.randomUUID(),turnId=crypto.randomUUID(),shared={version:1,canonical:false,importable:false,provenance:'assistant-self-recorded',predecessorId:'live-person',generationId},g=new TextEncoder().encode(JSON.stringify({...shared,format:'gal-predecessor-live-generation',reportedChatId:null,createdAt:'2026-01-01T00:00:00Z',parentGenerationId:null,parentTurnSha256:null})),t=new TextEncoder().encode(JSON.stringify({...shared,format:'gal-predecessor-live-turn',turnId,generationSha256:await b.digest(g),sequence:1,previousSha256:null,previousReplyObservation:null,savedAt:'2026-01-01T00:01:00Z',replyState:'prepared-not-delivery-verified',request:{turnId,previousSha256:null,playerText:text,assistantText:'LIVE_PILOT_REPLY',attachments:[]}}));
   const incoming=await c.parseFiles([new File([t],'turn.json'),new File([g],'gen.json')]);await c.commit(h,await c.plan(h,incoming,{generations:{[generationId]:{scope:'original',cycleId:current().id}}}));await refresh();
  },evidenceText);
  await page.locator('button[data-tab="chat"]').click();await page.locator('#cycleLiveEvidence > summary').click();await page.locator('#cycleLiveEvidence details > summary').click();a.equal(await page.locator('#cycleLiveEvidence pre').textContent(),evidenceText);a.match(await page.locator('#cycleLiveEvidence').textContent(),/非原生正史/);a.deepEqual(await page.evaluate(()=>current()),nativeAfter.record);
  await page.locator('button[data-tab="pilotChat"]').click();await page.locator('#cycleLiveEvidence > summary').click();await page.locator('#cycleLiveEvidence details > summary').click();await page.waitForFunction(()=>document.querySelector('#cycleLiveEvidence')?.textContent.includes('LIVE_PILOT_REPLY'));a.match(await page.locator('#cycleLiveEvidence').textContent(),/LIVE_PILOT_REPLY/);a.deepEqual(await page.evaluate(()=>current()),nativeAfter.record);
  // Seven non-canonical sections read original attachments without copying
  // blobs into the cycle or attaching GPT images to WHIF canonical text.
  const originalDoc='ATTACHMENT_ORIGINAL_BYTES',png64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM6kAAAAASUVORK5CYII=';
  await page.evaluate(async ({originalDoc,png64})=>{
   const h=archiveScopedLease,c=GalArchiveV6LiveCentral,b=GalArchiveV6,p=await c.read(h),g=p.ordered.find(e=>e.data.predecessorId==='live-person'),generationId=g.data.generationId,first=p.chain.turns.get(generationId)[0],shared={version:1,canonical:false,importable:false,provenance:'assistant-self-recorded',predecessorId:'live-person',generationId},doc=new TextEncoder().encode(originalDoc),png=Uint8Array.from(atob(png64),c=>c.charCodeAt(0)),docHash=await b.digest(doc),pngHash=await b.digest(png),sections=['pilotMessages','quizLogs','gptEvaluations','casinoLogs','realChatLogs','rejectedEvents','easterEggs'],files=[new File([doc],docHash+'.attachment'),new File([png],'fixture.png')],hashes=[];let previous=first.hash;
   for(let i=0;i<sections.length;i++){const turnId=crypto.randomUUID(),bytes=new TextEncoder().encode(JSON.stringify({...shared,format:'gal-predecessor-live-turn',turnId,generationSha256:g.hash,sequence:i+2,previousSha256:previous,previousReplyObservation:null,savedAt:'2026-01-01T00:02:00Z',replyState:'prepared-not-delivery-verified',request:{turnId,previousSha256:previous,playerText:'ATTACH_USER_'+i,assistantText:'ATTACH_REPLY_'+i,attachments:[{role:'user',ordinal:0,status:'saved',sha256:pngHash,bytes:png.length,mimeType:'image/png'},{role:'assistant',ordinal:0,status:'saved',sha256:docHash,bytes:doc.length,mimeType:'text/plain',fileName:'original.txt'}]}}));previous=await b.digest(bytes);hashes.push(previous);files.push(new File([bytes],'turn-'+i+'.json'))}
   const incoming=await c.parseFiles(files);await c.commit(h,await c.plan(h,incoming));for(let i=0;i<sections.length;i++)await c.applyProjection(h,c.projectionPlan(await c.read(h),{cycleIds:[current().id],manual:{hash:hashes[i],section:sections[i]}}));await refresh()
  },{originalDoc,png64});
  const afterAttach=await page.evaluate(()=>current());a.deepEqual(afterAttach.messages,nativeAfter.record.messages);a.deepEqual(afterAttach.events,nativeAfter.record.events);
  for(const [tab,scope] of [['pilotChat','#pilotChatList'],['quiz','#logChat'],['gptReview','#summaryChat'],['casinoLogs','#tabBody'],['pilotChat','#cycleRealChat'],['events','#eventRejectedArchive'],['easterEggs','#tabBody']]){
   await page.locator('button[data-tab="'+tab+'"]').click();if(scope==='#cycleRealChat')await page.locator('#cycleRealChat > summary').click();
   const user=page.locator(scope+' [data-live-attachment-role="user"]').first(),assistant=page.locator(scope+' [data-live-attachment-role="assistant"]').first();await user.locator('summary').click();await user.locator('img').waitFor();await assistant.locator('summary').click();const button=assistant.getByRole('button',{name:'下載原始文件'});await button.waitFor();const pending=page.waitForEvent('download');await button.click();const downloaded=await pending;a.equal(downloaded.suggestedFilename(),'original.txt');a.equal(fs.readFileSync(await downloaded.path(),'utf8'),originalDoc);
  }
  await page.locator('button[data-tab="chat"]').click();a.equal(await page.locator('[data-live-attachment-group]').count(),0);a.deepEqual(await page.evaluate(()=>current()),afterAttach);
  // Verify real IndexedDB and exclusive intake lock with a new cycle.
  const cycleDecl=await page.evaluate(async()=>{
   const h=archiveScopedLease,c=GalArchiveV6LiveCentral,b=GalArchiveV6,p=await c.read(h),g=p.ordered.find(e=>e.data.predecessorId==='live-person'),generationId=g.data.generationId,old=p.chain.turns.get(generationId).at(-1),cycleId=crypto.randomUUID(),turnId=crypto.randomUUID(),shared={version:1,canonical:false,importable:false,provenance:'assistant-self-recorded',predecessorId:'live-person',generationId},sequence=old.data.sequence+1,worldKey=current().world;
   const bytes=new TextEncoder().encode(JSON.stringify({...shared,format:'gal-predecessor-live-turn',turnId,generationSha256:g.hash,sequence,previousSha256:old.hash,previousReplyObservation:null,savedAt:'2026-01-01T00:03:00Z',replyState:'prepared-not-delivery-verified',request:{turnId,previousSha256:old.hash,playerText:'New fixture cycle',assistantText:'fixture opening',attachments:[],classification:{category:'pilotMessages',story:false,cycleId}}}));
   const declaration={...shared,format:'gal-predecessor-live-cycle-declaration',generationSha256:g.hash,turnId,turnSha256:await b.digest(bytes),sequence,action:'create',cycleId,worldKey,cycleNumber:999,hero:'New fixture hero',partner:''};
   const incoming=await c.parseFiles([new File([bytes],'turn.json'),new File([JSON.stringify(declaration)],'cycle-declaration.json'),new File([JSON.stringify({...declaration,action:'personality',hero:'',rangeUtf16:[0,'New fixture cycle'.length],previousPersonality:''})],'personality-declaration.json')]),plan=await c.plan(h,incoming),before=await h.execute('cycles',[{store:'cycles',type:'get',key:cycleId}]);if(before[0])throw Error('preview unexpectedly wrote cycle');
   const expected=c.projectionPlan(plan,{cycleIds:[cycleId]});const result=await c.commit(h,plan);await c.applyProjection(h,expected);
   const [created]=await h.execute('cycles',[{store:'cycles',type:'get',key:cycleId}]),saved=await c.read(h);await refresh();return {result,created,oldCycle:c.effectiveCycle(saved.routes.get(generationId),sequence-1),newCycle:c.effectiveCycle(saved.routes.get(generationId),sequence),cycleId}
  });
  a.equal(cycleDecl.result.cyclesCreated,1);a.equal(cycleDecl.created.title,'第999輪迴');a.equal(cycleDecl.created.personality,'New fixture cycle');a.deepEqual(cycleDecl.created.managerNames,['Fixture predecessor']);a.deepEqual(cycleDecl.created.messages,[]);a.equal(cycleDecl.created.pilotMessages.length,2);a.equal(cycleDecl.oldCycle,afterAttach.id);a.equal(cycleDecl.newCycle,cycleDecl.cycleId);a.deepEqual(await page.evaluate(id=>records.find(r=>r.id===id),afterAttach.id),afterAttach);
  await page.locator('button[data-cycle="'+cycleDecl.cycleId+'"]').click();await page.getByText('主角：New fixture hero ／ 負責副駕駛：Fixture predecessor',{exact:true}).waitFor();
  const afterMigrationNav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());await page.evaluate(()=>__emit('owner-B'));await afterMigrationNav;
  await page.waitForFunction(()=>document.documentElement.dataset.archiveAccount==='ready'&&document.querySelector('#archiveAccountStatus')?.textContent.includes('owner-B'));
  a.equal(await page.locator('button[data-cycle]').count(),0);a.doesNotMatch(await page.locator('body').innerText(),/MIGRATED_NEW_EDIT|LEGACY_DO_NOT_READ/);
  a.deepEqual(errors,[]);a.deepEqual(external,[]);
  await page.goto(base+'/seed');const old=await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('gal-reincarnation-archive',2);q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const row=await new Promise((r,j)=>{const q=db.transaction('cycles').objectStore('cycles').get('same');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});db.close();return row.title});a.equal(old,'LEGACY_DO_NOT_READ');
  await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
