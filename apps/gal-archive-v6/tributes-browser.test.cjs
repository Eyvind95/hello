'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),c=require('./tributes-core');
const root=__dirname,buf=p=>Buffer.from(JSON.stringify(p));
const p={format:c.FORMAT,version:1,assignmentId:'fixture-original',revision:1,previousSha256:null,author:'Synthetic author',subject:'Synthetic subject',scope:'original',review:'甲'.repeat(2000)+'<img src=x>',reflection:'原始\n感言😀'};
const allowed=new Set(['tributes.html','tributes-core.js','tributes-store.js','tributes-ui.js','v6-core.js','v6.css']);
test('Chromium tribute intake, exact export, immutable version chains, race and heart isolation',async()=>{
 const server=http.createServer((req,res)=>{const n=new URL(req.url,'http://localhost').pathname.split('/').pop();if(!allowed.has(n)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',n.endsWith('.js')?'application/javascript':n.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,n)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext({acceptDownloads:true}),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
 await page.goto(origin+'/tributes.html');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已開啟'));
 const upload=async p=>{await page.locator('#file').setInputFiles({name:'submission.json',mimeType:'application/json',buffer:buf(p)});await page.locator('#import').click()};
 await upload(p);await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('原始投稿核對通過'));
 a.equal(await page.locator('#bodyReview').textContent(),p.review);a.equal(await page.locator('#reader img').count(),0);
 page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存新版本');
 page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('未重複保存'));
 const d=page.waitForEvent('download');await page.locator('#download').click();a.deepEqual(fs.readFileSync(await (await d).path()),buf(p));
 const v=await c.verify(buf(p),'general'),q={...p,revision:2,previousSha256:v.hash,reflection:'second'};
 await page.locator('#revise').click();a.equal(await page.locator('#revision').inputValue(),'2');a.equal(await page.locator('#previous').inputValue(),v.hash);
 await page.locator('#reflection').fill(q.reflection);await page.locator('#prepare').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('文章結構通過'));
 page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存新版本');a.equal(await page.locator('#catalog button').count(),2);
 const result=await page.evaluate(async({p})=>{const c=GalArchiveV6Tributes,s=GalArchiveV6TributeStore,z='general',d=await s.open(indexedDB,z),e=await s.open(indexedDB,z);try{const list=await s.list(d,z),head=list.find(x=>x.revision===2),make=t=>new TextEncoder().encode(JSON.stringify({...p,revision:3,previousSha256:head.hash,reflection:t}));const r=await Promise.allSettled([s.save(d,z,make('branch A')),s.save(e,z,make('branch B'))]);return{results:r.map(x=>x.status).sort(),count:(await s.list(d,z)).length}}finally{d.close();e.close()}},{p});
 a.deepEqual(result.results,['fulfilled','rejected']);a.equal(result.count,3);
 await page.locator('#zone').selectOption('heart');await page.waitForFunction(()=>document.querySelector('#status').textContent==='已開啟獨立文章庫');a.equal(await page.locator('#catalog button').count(),0);
 await upload(p);await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('停止：'));a.equal(await page.locator('#save').isDisabled(),true);
 await upload({...p,scope:'heart'});await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('原始投稿核對通過'));page.once('dialog',d=>d.accept());await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#status').textContent==='已保存新版本');a.equal(await page.locator('#catalog button').count(),1);
 await page.reload();await page.waitForFunction(()=>document.querySelector('#catalog').querySelectorAll('button').length===3);await page.locator('#catalog button').last().click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('重新核對保存版本'));a.equal(await page.locator('#bodyReflection').textContent(),p.reflection);
 a.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name).sort(),['gal-archive-v6-tributes','gal-archive-v6-heart-tributes'].sort());a.deepEqual(errors,[]);a.ok(requests.every(x=>x.startsWith(origin+'/')));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
