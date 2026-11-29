'use strict';
// Private local-only browser acceptance. No private source bytes are served by HTTP.
const fs=require('node:fs/promises'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright');
const base=require('./v6-core'),{replay}=require('./tea-replay-local.cjs');
const check=(ok,m)=>{if(!ok)throw Error(m)},root=path.resolve(__dirname,'../..');
const allowed=new Set(['tea.html','v6.css','v6-core.js','people-core.js','tea-core.js','tea-ui.js','gallery-auth.js','v6-account-local.js'].map(x=>'/apps/gal-archive-v6/'+x).concat('/apps/gal-archive/chrome-extension/predecessor-chat-core.js'));
async function browserReplay(plan,planDir){
 const core=await replay(plan,planDir),resolve=f=>path.resolve(planDir,f),server=http.createServer(async(req,res)=>{
  try{const p=new URL(req.url,'http://localhost').pathname;if(req.method!=='GET'||!allowed.has(p)){res.writeHead(404);res.end();return}let bytes=await fs.readFile(path.join(root,p));if(p.endsWith('/tea.html')){let html=bytes.toString('utf8');for(const sdk of ['firebase-app.js','firebase-auth.js']){const tag='<script src="https://www.gstatic.com/firebasejs/8.10.1/'+sdk+'"></script>';check(html.includes(tag),'local replay auth bootstrap missing');html=html.replace(tag,'')}bytes=Buffer.from(html)}res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(bytes)}catch{res.writeHead(500);res.end()}
 });
 let browser,ctx;const requests=[],blocked=[],errors=[];
 try{
  await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true});
  ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
  await ctx.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin||!allowed.has(u.pathname)||route.request().method()!=='GET'){blocked.push(true);return route.abort()}return route.continue()});
  // Only this loopback audit runner substitutes an in-memory identity. No production page bypass.
  await ctx.addInitScript(()=>{const user={uid:'local-private-replay',email:'local-replay@invalid'},auth={currentUser:user,setPersistence:async()=>{},onAuthStateChanged(fn){queueMicrotask(()=>fn(user));return ()=>{}}};const fn=()=>auth;fn.Auth={Persistence:{LOCAL:'LOCAL'}};window.firebase={apps:[{auth:fn}],auth:fn,initializeApp:()=>({auth:fn})}});
  const page=await ctx.newPage();page.setDefaultTimeout(180000);page.on('pageerror',()=>errors.push(true));page.on('request',r=>requests.push(r.url()));
  const wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t,{timeout:180000});
  const upload=(id,f)=>page.locator('#'+id).setInputFiles(Array.isArray(f)?f.map(resolve):resolve(f));
  const open=async()=>{await page.locator('#open').click();await page.waitForFunction(()=>{const s=document.querySelector('#status').textContent;return s.includes('原件與精切片段核對通過')||s.includes('停止：')},null,{timeout:180000})};
  await page.goto(origin+'/apps/gal-archive-v6/tea.html');await page.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('local-replay@invalid')&&!document.querySelector('main').hidden);
  await upload('heart',plan.heart);await wait('隔離清冊已載入');
  await upload('people',plan.people);await wait('人物名錄已核對');
  await upload('approval',plan.approval);await wait('閱讀核定清冊已載入');
  const packs=plan.packs.slice().reverse();await upload('pack',packs);await upload('raw',plan.sources.slice().reverse());await open();
  check((await page.locator('#status').textContent()).includes('原件與精切片段核對通過'),'browser verify');
  const expected=core.unitCount+' 閱讀單位｜'+core.fragmentCount+' 精確片段｜'+core.sources.length+' 原件｜'+core.packages.length+' 閱讀分包';
  check((await page.locator('#summary').textContent()).includes(expected),'summary counts');
  check(await page.locator('#group option').count()===core.readingGroups+1,'group count');
  check(await page.locator('#units article').count()===Math.min(8,core.unitCount),'page count');
  // Match rendered plain text to approved package order, not file chooser order.
  const approved=new Map(core.packages.map((p,i)=>[p.packageId,i])),units=[];
  const ordered=[];for(const f of plan.packs){const p=base.parse(await fs.readFile(resolve(f)));check(approved.has(p.packageId),'pack identity');ordered.push(p)}
  ordered.sort((a,b)=>approved.get(a.packageId)-approved.get(b.packageId));
  for(const p of ordered)units.push(...p.units);
  let displayed=0,displayedFragments=0,displayedPages=0;
  for(let start=0;start<units.length;start+=8){
   const cards=page.locator('#units article'),slice=units.slice(start,start+8);
   check(await cards.count()===slice.length,'page units');
   for(let i=0;i<slice.length;i++){
    const card=cards.nth(i),u=slice[i];check(await card.locator('h3').textContent()===u.title,'unit title/order');
    const texts=await card.locator('.evidence-fragment > pre').allTextContents();
    check(texts.length===u.fragments.length&&texts.every((t,j)=>t===u.fragments[j].text),'visible exact fragment');
    displayedFragments+=texts.length;displayed++;
   }
   check(await page.locator('#units img,#units script,#units iframe').count()===0,'unsafe rendered elements');
   displayedPages++;if(start+8<units.length)await page.locator('#next').click();
  }
  check(displayed===core.unitCount&&displayedFragments===core.fragmentCount&&await page.locator('#next').isDisabled(),'all pages');
  await page.locator('#group').selectOption('group-0');check(await page.locator('#units article').count()>0,'group navigation');
  const first=page.locator('#units article').first(),firstTitle=await first.locator('h3').textContent();
  await first.locator('.evidence-fragment details summary').first().click();
  await page.waitForFunction(()=>document.querySelector('#units .evidence-fragment details pre')!==null);
  const sourceText=await first.locator('.evidence-fragment details pre').first().textContent(),u=units.find(x=>x.title===firstTitle&&x.fragments[0].text===sourceText.slice(x.fragments[0].start,x.fragments[0].end));
  check(!!u,'original disclosure');
  await page.locator('#search').fill('private-replay-no-match-79dd381a');check(await page.locator('#units article').count()===0,'search filter');await page.locator('#search').fill('');
  const category=units[0].category;await page.locator('#tabs button[data-category="'+category+'"]').click();check(await page.locator('#group').inputValue()==='all'&&await page.locator('#units article').count()>0,'category reset');
  let missingShardRejected=null;
  if(packs.length>1){await upload('pack',packs.slice(1));check(await page.locator('#units article').count()===0,'stale content after selection');await open();check((await page.locator('#status').textContent()).includes('缺漏')&&await page.locator('#units article').count()===0&&await page.locator('#group').isDisabled(),'missing shard rejection');missingShardRejected=true}
  check((await page.evaluate(()=>indexedDB.databases())).length===0&&await page.evaluate(()=>localStorage.length===0&&sessionStorage.length===0),'unexpected storage');
  check(errors.length===0&&blocked.length===0&&requests.every(x=>new URL(x).origin===origin),'unexpected page error or network');
  return {format:'gal-archive-v6-private-browser-replay-receipt',version:1,reviewOnly:true,canonical:false,importable:false,core,browserPassed:true,displayedUnits:displayed,displayedFragments,displayedPages,readingGroups:core.readingGroups,missingShardRejected,externalRequests:0,pageErrors:0,persistentStorageEntries:0,method:'local fresh headless Chromium, file chooser inputs, all visible titles/excerpts compared, loopback static allowlist; auth SDK tags removed only in local response and in-memory synthetic auth supplied, no real account or persistent storage; not user interactive Chrome or semantic approval'};
 }finally{if(ctx)await ctx.close();if(browser)await browser.close();if(server.listening)await new Promise(r=>server.close(r))}
}
async function main(args){check(args.length===2,'usage');const p=path.resolve(args[0]),out=path.resolve(args[1]);const s=await fs.stat(p);check(s.isFile()&&s.size>0&&s.size<=1024*1024,'plan size');const plan=base.parse(await fs.readFile(p)),receipt=await browserReplay(plan,path.dirname(p));await fs.writeFile(out,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({browserPassed:true,displayedUnits:receipt.displayedUnits,displayedFragments:receipt.displayedFragments,displayedPages:receipt.displayedPages,missingShardRejected:receipt.missingShardRejected}))}
if(require.main===module)main(process.argv.slice(2)).catch(()=>{console.error('私人瀏覽器回放失敗；沒有建立成功收據。請本機檢查檔案、核定與 Chromium。');process.exitCode=1});
module.exports={browserReplay};
