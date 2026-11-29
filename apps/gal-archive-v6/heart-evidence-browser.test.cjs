'use strict';
const test=require('node:test'),a=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('playwright'),c=require('./heart-evidence'),base=require('./v6-core'),scanner=require('../gal-archive/chrome-extension/predecessor-chat-core');
const root=path.resolve(__dirname,'../..'),buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex'),flags={reviewOnly:true,canonical:false,importable:false};
function fixture(){
 const rawFiles=base.SLOTS.map((slot,i)=>{const rows=['excluded program','excluded answer','甲😀<img src=x>','GPT reply'].map((text,index)=>({id:'r'+index,index,role:index%2?'assistant':'user',text,identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[]})),complete=i!==1;return {format:scanner.FORMAT,version:1,canonical:false,fidelity:'rendered-dom',status:complete?'completed':'failed',runId:'run-'+i,title:'Synthetic',chatId:'heart-'+i,sourceUrl:'https://chatgpt.com/c/heart-'+i,startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:4,rows,warnings:[],error:complete?null:'synthetic',evidence:{bottomReached:true,topReached:complete,bottomStableMs:3100,topStableMs:complete?8400:0,continuity:complete,firstId:'r0',lastId:'r3'}}});
 const bytes=rawFiles.map(buf),bindings=rawFiles.map((r,i)=>({slot:base.SLOTS[i],label:'Synthetic '+i,chatId:r.chatId,runId:r.runId,sha256:hash(bytes[i]),bytes:bytes[i].length,count:4,status:r.status,start:i===1?2:0,end:3,scope:i===1?'user-authorized-partial':'complete-scan'}));
 const ref=(i)=>{const r=rawFiles[1].rows[i];return{index:i,sourceId:r.id,role:r.role,rangeUtf16:[0,r.text.length],rangeCodePoint:[0,[...r.text].length],textSha256:hash(Buffer.from(r.text))}};
 const p={sourceSha256:bindings[1].sha256,version:'V2-six-section-part',sourceStatus:'failed',...flags,range:[2,3],refs:[ref(2),ref(3)],sections:{[c.NAMES[0]]:{formalCandidates:[],boundaryRows:[3]},[c.NAMES[1]]:[2,3],[c.NAMES[2]]:{rows:[2,3],groups:[{id:'event',data:{range:[2,3]}}]},[c.NAMES[3]]:[],[c.NAMES[4]]:[{id:'question',sourceIndexes:[2,3]}],[c.NAMES[5]]:{rows:[],groups:[]}}};
 const bad=structuredClone(p);bad.sections[c.NAMES[1]].push(0);
 const docs=[p,bad].map(buf),approval={format:c.FORMAT,version:1,...flags,entries:docs.map((b,i)=>({slot:base.SLOTS[1],adapter:c.TYPES[base.SLOTS[1]],filename:'doc'+i+'.json',reviewId:'synthetic',bytes:b.length,sha256:hash(b),sourceSha256:bindings[1].sha256}))};
 return{bytes,docs,approval,manifest:{format:base.CONTRACT,version:1,...flags,bindings}}
}
const allowed=new Set(['/apps/gal-archive-v6/heart-evidence.html','/apps/gal-archive-v6/v6.css','/apps/gal-archive-v6/v6-core.js','/apps/gal-archive-v6/heart-evidence.js','/apps/gal-archive-v6/heart-evidence-ui.js','/apps/gal-archive/chrome-extension/predecessor-chat-core.js']);
test('actual Chromium Heart six tabs and original locator, no DB or external network',async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname;if(!allowed.has(p)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(fs.readFileSync(path.join(root,p)))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{browser=await chromium.launch({headless:true,args:['--no-sandbox']});const ctx=await browser.newContext(),page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port,f=fixture(),errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(r.url()));
  await page.goto(origin+'/apps/gal-archive-v6/heart-evidence.html');
  const upload=(id,b)=>page.locator('#'+id).setInputFiles({name:id+'.json',mimeType:'application/json',buffer:b});
  await upload('manifest',buf(f.manifest));await page.locator('#slot').selectOption(base.SLOTS[1]);await upload('raw',f.bytes[1]);await upload('approval',buf(f.approval));await upload('files',f.docs[0]);await page.locator('#open').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已核對 1 份'));
  a.match(await page.locator('#source').textContent(),/原件 4｜核定範圍 2｜failed/);a.equal(await page.locator('#tabs button').count(),6);
  await page.locator('#tabs button[data-index="1"]').click();a.equal(await page.locator('#units article').count(),2);await page.locator('#units article button').first().click();
  await page.waitForFunction(()=>document.querySelector('#units pre')?.textContent.includes('甲😀'));
  a.match(await page.locator('#units').textContent(),/甲😀<img src=x>/);a.equal(await page.locator('#units img').count(),0);a.doesNotMatch(await page.locator('#units').textContent(),/excluded program|excluded answer/);
  await page.locator('#tabs button[data-index="2"]').click();a.equal(await page.locator('#units article button').count(),2);
  await upload('files',f.docs[1]);await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('停止：'));a.equal(await page.locator('#units article').count(),0);
  await upload('files',f.docs[0]);await page.locator('#slot').selectOption(base.SLOTS[0]);await upload('raw',f.bytes[0]);await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('停止：'));a.equal(await page.locator('#units article').count(),0);
  const s=JSON.parse(f.bytes[0]),question=s.rows[2],answer=s.rows[3],h=f.manifest.bindings[0].sha256;
  const qa={format:'independent-chat-exact-question-index',version:2,canonical:false,importable:false,sourceSha256:h,range:[2,3],questionPairs:[{id:'q',direction:'user-to-GPT',question:{index:2,sourceId:question.id,role:question.role,text:'😀',rangeUtf16:[1,3],rangeCodePoint:[1,2],sourceTextSha256:hash(Buffer.from(question.text))},responses:[{index:3,sourceId:answer.id,role:answer.role,rangeUtf16:[0,answer.text.length],rangeCodePoint:[0,[...answer.text].length],sourceTextSha256:hash(Buffer.from(answer.text)),storage:'本批rows原文；私人敏感內容不另複製'}]}]};
  const qb=buf(qa),ap={format:c.FORMAT,version:1,...flags,entries:[{slot:base.SLOTS[0],adapter:c.QA,filename:'qa.json',reviewId:'synthetic',bytes:qb.length,sha256:hash(qb),sourceSha256:h}]};
  await upload('approval',buf(ap));await upload('files',qb);await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已核對 1 份'));
  await page.locator('#tabs button[data-index="4"]').click();await page.locator('#units article button').first().click();await page.waitForFunction(()=>document.querySelector('#units .evidence-fragment pre')?.textContent==='😀');
  await page.locator('#units article button').nth(1).click();await page.waitForFunction(()=>document.querySelector('#units .evidence-fragment pre')?.textContent.includes('僅核對'));
  a.doesNotMatch(await page.locator('#units').textContent(),/GPT reply/);
  a.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);a.deepEqual(errors,[]);a.ok(requests.every(x=>x.startsWith(origin+'/')));await ctx.close();
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r))}
});
