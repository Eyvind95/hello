'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../gal-archive/index.html'),'utf8');
test('main archive retains existing sixteen tabs and native importer, V6 preview only in existing dialog',()=>{
 const body=html.slice(html.indexOf('function renderContent()'),html.indexOf('function renderTab(r)'));for(const name of ['完整對話','事件簿','副駕駛聊天','賭場','現實聊天','我拒絕的事件','GPT 評語與總結','角色關係圖鑑','輪迴開場','世界觀（唯讀）','補充筆記','10題','與皮卡修改記錄','人格設定','這輪彩蛋','副駕駛閱讀'])a.ok(body.includes(name),name);
 a.ok(html.includes("const DB='gal-reincarnation-archive',STORE='cycles',WORLDSTORE='worlds'"));a.ok(html.includes("const fresh=galNativeBuildPlan(prepared,r)"));
 const dialog=html.slice(html.indexOf('function openPilotArchiveImport'),html.indexOf('function archiveCompleteMessageCount')),v6=dialog.slice(dialog.indexOf("if(b.data.format==='gal-archive-v6-cycle-review-bundle')"),dialog.indexOf("if(b.file.size>100*1024*1024)"));
 a.ok(v6.includes('v6.previewBundle'));a.ok(v6.includes('正式套用尚未開放'));a.ok(!v6.includes("get('paiApply').disabled=false"));a.ok(!v6.includes('preview={'));a.ok(!v6.includes('readwrite'));a.ok(dialog.includes("if(b.data.format===api.BUNDLE)"));a.ok(dialog.includes("const p=api.plan(r,v.a.data,v.pack,v.a.sha)"));
 for(const asset of ['chrome-extension/predecessor-chat-core.js?v=2','../gal-archive-v6/v6-core.js','../gal-archive-v6/candidate-core.js','../gal-archive-v6/v6-cycle-bridge.js']){a.ok(html.includes('<script src="./'+asset+'">'));a.ok(html.includes("'"+asset+"'"))}
});
