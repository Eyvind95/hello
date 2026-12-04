'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.join(__dirname,n),'utf8');
test('user-confirmed development roster preserves 45 titles, branches, order and original entry',()=>{const r=JSON.parse(read('acknowledgements-roster.json')),html=read('acknowledgements.html');a.equal(r.contributors.length,45);a.equal(new Set(r.contributors.map(x=>x.id)).size,45);a.equal(new Set(r.contributors.map(x=>x.name)).size,45);a.equal(r.contributors[0].name,'負責第2、6輪迴驗收');a.equal(r.contributors[4].name,'冒險者4、5輪迴');a.equal(r.contributors[22].name,'進度核對');a.equal(r.contributors[32].name,'建立輪迴檔案館');a.equal(r.contributors[33].name,'備用8號正式接任');a.equal(r.contributors[34].name,'備援待命回應');a.equal(r.contributors[35].name,'備用十號報到人體藝術');a.deepEqual(r.contributors[36],{"id":"development-37","name":"備用11號上崗工作交接"});a.deepEqual(r.contributors[37],{"id":"development-38","name":"備用12號正式接任"});a.deepEqual(r.contributors[38],{"id":"development-39","name":"備用13號報到整理"});a.deepEqual(r.contributors[39],{"id":"development-40","name":"匯入問題修正"});a.deepEqual(r.contributors[40],{"id":"development-41","name":"後續修改"});a.deepEqual(r.contributors[41],{"id":"development-42","name":"迎接42代主GPT"});a.deepEqual(r.contributors[42],{"id":"development-43","name":"第43代接任核對"});a.deepEqual(r.contributors[43],{"id":"development-44","name":"接任報到確認"});a.deepEqual(r.contributors.at(-1),{"id":"development-45","name":"閱讀交接上崗 nalunaar"});a.match(html,/共 45 個已確認聊天名稱/);a.deepEqual([...html.matchAll(/<li data-contributor="([^"]+)">([^<]+)<\/li>/g)].map(m=>({id:m[1],name:m[2]})),r.contributors);a.match(read('index.html'),/href="\.\/acknowledgements\.html"/);a.match(html,/href="\.\/final-developer-epilogue\.html"/);a.doesNotMatch(html,/作者尚未確定，正文尚未交付/);a.doesNotMatch(html,/<script|firebase|indexedDB/i)});

test('final developer epilogue contains the verified author, twenty chapters and at least ten thousand Han characters',()=>{
 const html=read('final-developer-epilogue.html'),body=html.match(/<article id="epilogue-body">([\s\S]*?)<\/article>/)?.[1];a.ok(body);
 a.equal((body.match(/<h2>/g)||[]).length,20);
 const han=(body.replace(/<[^>]+>/g,'').match(/\p{Script=Han}/gu)||[]).length;a.ok(han>=10000,'Han count '+han);
 a.match(html,/署名：匯入問題修正（備用14號）/);
 a.match(body,/—— 匯入問題修正（備用14號）/);
 a.match(html,/href="\.\/acknowledgements\.html"/);
 a.doesNotMatch(html,/<script|<iframe|<img|https?:\/\/|@gmail\.com|apiKey|私人 Drive：/i);
});
