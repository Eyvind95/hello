'use strict';
const authTest=require('./gallery-auth-test.cjs');
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),c=require('./people-core'),base=require('./v6-core'),scanner=require('../gal-archive/chrome-extension/predecessor-chat-core');
const root=path.resolve(__dirname,'../..'),buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex'),flags={reviewOnly:true,canonical:false,importable:false};
const heart={format:base.CONTRACT,version:1,...flags,bindings:base.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
function fixture(){
 const people=[{id:'p1',name:'Synthetic',role:'predecessor'},{id:'p2',name:'Junior',role:'junior'}],entries=[],files=[];
 for(const [kind,personId,join,count] of [['original','p1',false,17],['tea','p1',false,2],['original','p2',true,2]]){
  const chatId=kind+'-'+personId,rows=Array.from({length:count},(_,index)=>({id:'r'+index,index,role:index%2?'assistant':'user',text:index===16?'needle <img src=x>':kind+' '+personId+' row '+index,identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]}));
  const tea=kind==='tea',anchorSha256='a'.repeat(64);
  const raw={format:join?'gal-predecessor-prefix-supplement-evidence':tea?'gal-predecessor-branch-chat':scanner.FORMAT,version:1,canonical:false,fidelity:'rendered-dom',status:join?'joined-observed-prefix':'completed',runId:'run-'+chatId,title:'Synthetic',chatId,sourceUrl:'https://chatgpt.com/c/'+chatId,startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:join?1:count,rows:join?rows.slice(0,1):rows,warnings:[],error:null,evidence:{bottomReached:true,topReached:!tea,bottomStableMs:3100,topStableMs:tea?0:8400,continuity:true,firstId:rows[0].id,lastId:rows.at(-1).id},...(tea?{scope:'assistant-exclusive-boundary',importable:false}:{}),...(join?{importable:false,continuity:false,candidateRows:rows}:{})};
  if(tea)raw.evidence.branchBoundary={anchorId:'assistant|message:anchor',anchorSha256,verified:true,observedSha256:anchorSha256,firstNewId:rows[0].id};
  if(tea)scanner.validateBranch(raw);else if(join)scanner.validateRows(raw.candidateRows);else scanner.validateRaw(raw);
  const bytes=buf(raw);files.push(bytes);entries.push({personId,person:people.find(p=>p.id===personId).name,kind,filename:chatId+'.json',chatId,format:raw.format,status:raw.status,sha256:hash(bytes),bytes:bytes.length,rows:count,rowField:join?'candidateRows':'rows'});
 }
 const manifest={format:c.FORMAT,version:1,...flags,people,entries};c.validate(manifest,heart);return{manifest,files};
}
const allowed=new Set(['/apps/gal-archive-v6/gallery-auth.js','/apps/gal-archive-v6/v6-account-local.js','/apps/gal-archive-v6/people.html','/apps/gal-archive-v6/v6.css','/apps/gal-archive-v6/v6-core.js','/apps/gal-archive-v6/people-core.js','/apps/gal-archive-v6/people-ui.js','/apps/gal-archive/chrome-extension/predecessor-chat-core.js']);
test('actual Chromium personal museum: identities, pagination, tea and candidate scope, fail closed',async()=>{
 const f=fixture(),server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  await authTest.install(page,origin);await page.goto(origin+'/apps/gal-archive-v6/people.html');await authTest.login(page);await page.locator('#libraryImport summary').click();
  const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+'.json',mimeType:'application/json',buffer:b});
  const wait=t=>page.waitForFunction(t=>document.querySelector('#status').textContent.includes(t),t);
  const open=async b=>{await page.locator('#raw').evaluate(e=>e.closest('details').open=true);await upload('raw',b);await page.locator('#open').click();await wait('原件核對通過')};
  await upload('heart',buf(heart));await wait('已載入隔離清冊');await upload('manifest',buf(f.manifest));await wait('私人來源清冊已載入');
  await open(f.files[0]);a.equal(await page.locator('#rows article').count(),15);a.match(await page.locator('#page').textContent(),/1 \/ 2/);
  await page.locator('#next').click();a.equal(await page.locator('#rows article').count(),2);a.match(await page.locator('#rows').textContent(),/needle <img src=x>/);a.equal(await page.locator('#rows img').count(),0);
  await page.locator('#search').fill('needle');a.equal(await page.locator('#rows article').count(),1);await page.locator('#rows summary').click();await page.waitForFunction(()=>document.querySelector('#rows details pre')?.textContent.includes('r16'));
  await page.locator('#tabs button[data-kind="tea"]').click();a.equal(await page.locator('#rows article').count(),0);a.equal(await page.locator('#status').textContent(),'');a.ok(await page.locator('#open').isDisabled());
  await open(f.files[1]);a.match(await page.locator('#summary').textContent(),/獨立分支/);
  await page.locator('#people button[data-person="p2"]').click();a.equal(await page.locator('#rows article').count(),0);await open(f.files[2]);a.match(await page.locator('#summary').textContent(),/candidateRows.*未宣告完整正史/);a.equal(await page.locator('#rows article').count(),2);
  const tampered=Buffer.from(f.files[2]);tampered[tampered.length-1]^=1;await upload('raw',tampered);a.equal(await page.locator('#status').textContent(),'');await page.locator('#open').click();await wait('停止：');a.match(await page.locator('#status').textContent(),/SHA-256/);a.equal(await page.locator('#rows article').count(),0);
  const bad=structuredClone(f.manifest);bad.entries[0].chatId=heart.bindings[0].chatId;await upload('manifest',buf(bad));await wait('停止：');a.match(await page.locator('#status').textContent(),/聊心裡/);a.equal(await page.locator('#people button').count(),0);
  await upload('manifest',buf(f.manifest));await wait('私人來源清冊已載入');await open(f.files[0]);await page.reload();await page.waitForFunction(()=>!document.querySelector('main').hidden);await page.waitForFunction(()=>document.querySelector('#rows article'));a.equal(await page.locator('#rows article').count(),15);a.equal(await page.locator('#manifest').inputValue(),'');
  const packDownload=page.waitForEvent('download');await page.locator('#exportPack').click();const pack=JSON.parse(fs.readFileSync(await (await packDownload).path(),'utf8'));a.equal(pack.sha256,f.manifest.entries[0].sha256);a.deepEqual(Buffer.from(pack.rawBase64,'base64'),f.files[0]);
  await page.locator('#libraryImport summary').click();await upload('singlePack',buf(pack));await page.locator('#packSave').click();await wait('單檔原件核對並保存完成');a.equal(await page.locator('#rows article').count(),15);
  await authTest.switchTo(page,'test-B');a.equal(await page.locator('#rows article').count(),0);a.equal(await page.locator('#manifest').inputValue(),'');
  a.ok((await page.evaluate(()=>indexedDB.databases())).every(x=>['gal-archive-v6-account:test-A:predecessor-raw','gal-archive-v6-account:test-B:predecessor-raw'].includes(x.name)));a.deepEqual(errors,[]);a.ok(requests.every(x=>authTest.allowed(x,origin)));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
