'use strict';
const authTest=require('./gallery-auth-test.cjs');
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),base=require('./v6-core'),people=require('./people-core'),c=require('./handover-core');
const root=path.resolve(__dirname,'../..'),flags={reviewOnly:true,canonical:false,importable:false},buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const heart={format:base.CONTRACT,version:1,...flags,bindings:base.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
const pm=buf({format:people.FORMAT,version:1,...flags,people:[{id:'p1',name:'Synthetic',role:'predecessor'},{id:'p2',name:'Junior',role:'junior'}],entries:[]});
const files=Array.from({length:11},(_,i)=>Buffer.from('%PDF-1.4\n% fixture '+i+'\n%%EOF\n')),entries=files.map((f,i)=>({id:'doc-'+i,personId:'p1',person:'Synthetic',ordinal:i+1,versionLabel:i===10?'final':'V'+(i+1),provenance:i<5?'reconstructed-candidate':'author-supplied',filename:'fixture-'+i+'.pdf',sourceRef:'evidence-'+i,sha256:hash(f),bytes:f.length,pages:1}));
const m={format:c.FORMAT,version:1,...flags,personInventorySha256:hash(pm),entries:entries.slice().reverse()};
const allowed=new Set(['gallery-auth.js','v6-account-local.js','handover.html','v6.css','v6-core.js','people-core.js','handover-core.js','handover-ui.js'].map(x=>'/apps/gal-archive-v6/'+x));
test('Chromium handover shelf: ordered independent versions, exact download, stale URL removal and isolation',async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  await authTest.install(page,origin);await page.goto(origin+'/apps/gal-archive-v6/handover.html');await authTest.login(page);const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+(id==='raw'?'.pdf':'.json'),mimeType:id==='raw'?'application/pdf':'application/json',buffer:b});const wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t);
  await upload('heart',buf(heart));await wait('隔離清冊已載入');await upload('people',pm);await wait('人物名錄已核對');await upload('manifest',buf(m));await wait('交接稿清冊已載入');
  a.deepEqual(await page.locator('#version option').evaluateAll(o=>o.map(x=>x.value)),entries.map(x=>x.id));a.match(await page.locator('#summary').textContent(),/聊天原文復原候選/);
  await upload('raw',files[0]);await page.locator('#verify').click();await wait('PDF 位元組核對通過');const download=page.waitForEvent('download');await page.locator('#download').click();const d=await download;a.equal(d.suggestedFilename(),'fixture-0.pdf');a.deepEqual(fs.readFileSync(await d.path()),files[0]);
  await page.locator('#version').selectOption('doc-10');a.ok(await page.locator('#actions').isHidden());a.equal(await page.locator('#download').getAttribute('href'),null);a.match(await page.locator('#summary').textContent(),/本人補件/);
  await upload('raw',files[0]);await page.locator('#verify').click();await wait('停止：');a.ok(await page.locator('#actions').isHidden());
  await upload('raw',files[10]);await page.locator('#verify').click();await wait('PDF 位元組核對通過');
  await page.locator('#person').selectOption('p2');a.ok(await page.locator('#actions').isHidden());a.ok(await page.locator('#verify').isDisabled());a.match(await page.locator('#summary').textContent(),/尚無交接稿/);
  await page.locator('#person').selectOption(entries[0].personId);await page.locator('#version').selectOption('doc-10');await upload('raw',files[10]);await page.locator('#verify').click();await wait('PDF 位元組核對通過');await authTest.switchTo(page,'test-B');a.ok(await page.locator('#actions').isHidden());a.equal(await page.locator('#download').getAttribute('href'),null);
  a.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);a.deepEqual(errors,[]);a.ok(requests.every(x=>authTest.allowed(x,origin)||x.startsWith('blob:'+origin+'/')));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
