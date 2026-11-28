'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),{fixture,heart,buf}=require('./tea-test-fixture.cjs');
const root=path.resolve(__dirname,'../..'),allowed=new Set(['tea.html','v6.css','v6-core.js','people-core.js','tea-core.js','tea-ui.js'].map(x=>'/apps/gal-archive-v6/'+x).concat('/apps/gal-archive/chrome-extension/predecessor-chat-core.js'));
test('Chromium tea archaeology: exact cross-source evidence, plain text, fail closed',async()=>{
 const f=await fixture(),server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  await page.goto(origin+'/apps/gal-archive-v6/tea.html');const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+'.json',mimeType:'application/json',buffer:b});const wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t);
  await upload('heart',buf(heart));await wait('隔離清冊已載入');await upload('people',f.pm);await wait('人物名錄已核對');await upload('approval',buf(f.approve(f.pack)));await wait('閱讀核定清冊已載入');await upload('pack',buf(f.pack));
  await page.locator('#raw').setInputFiles(f.files.map((b,i)=>({name:'source-'+i+'.json',mimeType:'application/json',buffer:b})));await page.locator('#open').click();await wait('原件與精切片段核對通過');a.match(await page.locator('#summary').textContent(),/1 閱讀單位.*2 精確片段.*2 原件/);a.equal(await page.locator('#units article').count(),1);a.equal(await page.locator('#units img').count(),0);a.match(await page.locator('#units').textContent(),/Second 原件/);a.match(await page.locator('#units').textContent(),/證書重述（非原件）/);a.match(await page.locator('#units').textContent(),/<img src=x>/);
  await page.locator('#units details summary').first().click();await page.waitForFunction(()=>document.querySelector('#units details pre')?.textContent.includes('a😀'));
  await page.locator('#tabs button[data-category="tea"]').click();a.equal(await page.locator('#units article').count(),0);await page.locator('#tabs button[data-category="certificate-retelling"]').click();a.equal(await page.locator('#units article').count(),1);await page.locator('#search').fill('not-found');a.equal(await page.locator('#units article').count(),0);await page.locator('#search').fill('');
  const q=structuredClone(f.pack);q.packageId='pkg-2';q.units[0].id='unit-2';q.units[0].category='tea';const ap=f.approve(f.pack);ap.entries.push(f.approve(q).entries[0]);await upload('approval',buf(ap));await wait('閱讀核定清冊已載入');await page.locator('#open').click();await wait('停止：');a.match(await page.locator('#status').textContent(),/缺漏/);a.equal(await page.locator('#units article').count(),0);
  await page.locator('#pack').setInputFiles([{name:'second.json',mimeType:'application/json',buffer:buf(q)},{name:'first.json',mimeType:'application/json',buffer:buf(f.pack)}]);await page.locator('#open').click();await wait('原件與精切片段核對通過');a.match(await page.locator('#summary').textContent(),/2 閱讀單位.*4 精確片段.*2 原件.*2 閱讀分包/);a.equal(await page.locator('#units article').count(),2);a.equal(await page.locator('#group option').count(),3);await page.locator('#group').selectOption('group-1');a.equal(await page.locator('#units article').count(),1);await page.locator('#search').fill('not-found');a.equal(await page.locator('#units article').count(),0);await page.locator('#search').fill('');await page.locator('#group').selectOption('all');a.equal(await page.locator('#units article').count(),2);await page.locator('#tabs button[data-category="tea"]').click();a.equal(await page.locator('#group').inputValue(),'all');a.equal(await page.locator('#group option').count(),2);a.equal(await page.locator('#units article').count(),1);
  await upload('raw',f.files[0]);a.equal(await page.locator('#units article').count(),0);await page.locator('#open').click();await wait('停止：');a.ok(await page.locator('#limits').isHidden());a.equal(await page.locator('#units article').count(),0);a.ok(await page.locator('#group').isDisabled());a.equal(await page.locator('#group option').count(),1);
  a.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);a.deepEqual(errors,[]);a.ok(requests.every(x=>x.startsWith(origin+'/')));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});

test('local private browser runner accepts exact original >64 MiB and checks all rendered shards',async()=>{
 const os=require('node:os'),fsp=require('node:fs/promises'),crypto=require('node:crypto'),runner=require('./tea-replay-browser-local.cjs'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
 const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'gal-tea-private-browser-'));
 try{
  const f=await fixture(),pm=JSON.parse(f.pm),original=f.files[0],large=Buffer.alloc(64*1024*1024+1024,32);original.copy(large);
  const old=pm.entries[0].sha256,h=hash(large);pm.entries[0].sha256=h;pm.entries[0].bytes=large.length;
  const p=structuredClone(f.pack);p.units[0].fragments[0].sourceSha256=h;
  const q=structuredClone(p);q.packageId='pkg-2';q.units=Array.from({length:9},(_,i)=>({...structuredClone(p.units[0]),id:'unit-'+(i+2),title:'Additional '+i}));
  const ap=f.approve(p),qe=f.approve(q).entries[0];qe.unitCount=9;qe.fragmentCount=18;ap.entries.push(qe);
  const pb=buf(pm);ap.personInventorySha256=hash(pb);for(const e of ap.entries)e.sourceHashes=e.sourceHashes.map(x=>x===old?h:x);
  for(const [n,b] of [['heart.json',buf(heart)],['people.json',pb],['approval.json',buf(ap)],['a.json',large],['b.json',f.files[1]],['p.json',buf(p)],['q.json',buf(q)]])await fsp.writeFile(path.join(dir,n),b);
  const plan={version:1,heart:'heart.json',people:'people.json',approval:'approval.json',sources:['a.json','b.json'],packs:['p.json','q.json']},r=await runner.browserReplay(plan,dir);
  a.equal(r.browserPassed,true);a.equal(r.displayedUnits,10);a.equal(r.displayedFragments,20);a.equal(r.displayedPages,2);a.equal(r.missingShardRejected,true);a.equal(r.externalRequests,0);a.equal(r.persistentStorageEntries,0);a.ok(!JSON.stringify(r).includes('<img'));
 }finally{await fsp.rm(dir,{recursive:true,force:true})}
});
