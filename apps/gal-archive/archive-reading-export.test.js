'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path'),c=require('./archive-reading-export');
const fixture=()=>({id:'cycle-1',world:'road',title:'第1輪迴',hero:'燃冰',messages:[{id:'1',role:'me',text:'玩家'},{id:'2',role:'ai',text:'長'.repeat(34000)}],events:[{id:'e',status:'accepted',text:'已接事件',storyPlacement:{beforeId:'2'}},{id:'e2',status:'accepted',text:'未定位'}],pilotMessages:[]});
test('reading ZIP names and boundaries match library conventions',()=>{
 const f=fixture(),before=JSON.stringify(f),files=c.plan([f],[{id:'road',name:'公路求生'}]);const names=[...files.keys()];
 a.ok(names.some(k=>k.endsWith('公路求生｜第01輪迴・燃冰｜完整劇情｜001_00001-00001.txt')));
 a.ok(names.some(k=>k.endsWith('公路求生｜第01輪迴・燃冰｜完整劇情｜002_00002-00002.txt')));
 const joined=names.filter(k=>k.includes('含事件閱讀版｜')).map(k=>Buffer.from(files.get(k)).toString()).join('');
 const player=joined.indexOf('\n玩家\n'),event=joined.indexOf('\n已接事件\n');a.ok(player>=0&&event>player);a.doesNotMatch(joined,/\n未定位\n/);
 const index=JSON.parse(Buffer.from(files.get('00・閱讀索引.json')));a.deepEqual(index.cycles[0].unplacedAcceptedEventIndexes,[2]);a.equal(JSON.stringify(f),before);a.equal(index.canonical,false);
 a.throws(()=>c.plan([f,f],[]),/重複/);
});
test('ZIP UTF-8 filenames, CRC32, central directory and exact content',async()=>{
 const files=c.plan([fixture()],[]),b=Buffer.from(await c.zip(files).arrayBuffer());let at=0;
 for(const [name,bytes] of files){
  a.equal(b.readUInt32LE(at),0x04034b50);a.equal(b.readUInt16LE(at+6),0x800);
  const len=b.readUInt16LE(at+26),size=b.readUInt32LE(at+18);a.equal(b.subarray(at+30,at+30+len).toString(),name);
  a.equal(b.readUInt32LE(at+14),c.crc32(bytes));a.deepEqual(b.subarray(at+30+len,at+30+len+size),Buffer.from(bytes));at+=30+len+size;
 }
 a.equal(b.readUInt32LE(at),0x02014b50);a.equal(b.readUInt32LE(b.length-22),0x06054b50);a.equal(b.readUInt16LE(b.length-12),files.size);a.equal(b.readUInt32LE(b.length-6),at);
 a.equal(c.crc32(Buffer.from('123456789')),0xcbf43926);
});
test('website and legacy standalone include reading exporter, V6 transition does not replay cached exporter',()=>{
 const html=fs.readFileSync(p.join(__dirname,'index.html'),'utf8'),sw=fs.readFileSync(p.join(__dirname,'sw.js'),'utf8');
 a.match(html,/id="readingZipBtn"/);a.match(html,/ArchiveReadingExport\.plan\(cycles,WORLDS\)/);a.match(html,/downloadReadingZip\(records,/);a.match(html,/downloadReadingZip\(\[r\],b\)/);a.match(html,/ArchiveReadingExport\.cycleReadingName/);a.ok(html.includes("'archive-reading-export.js?v=640'"));a.match(sw,/gal-archive-v6-online-transition-37/);a.match(sw,/cache:'no-store'/);a.doesNotMatch(sw,/caches\.match|cache\.put|\.addAll\(/);const version=html.match(/<title>輪迴檔案館 (V\d+\.\d+(?:\.\d+)?)｜Gal AI<\/title>/)?.[1],manifest=JSON.parse(fs.readFileSync(p.join(__dirname,'chrome-extension/manifest.json'),'utf8'));a.ok(version);a.ok(html.includes('<h1>輪迴檔案館 '+version+'</h1>'));a.ok(html.includes('gal-archive-chrome-v'+manifest.version+'.zip'));
});

test('three known world names and identical cycle titles remain separated',()=>{
 const worlds=['sentinel','adventure','road'].map((id,i)=>({id,name:['全員精神穩定，感情除外','身為冒險者就可以這樣那樣','公路求生'][i]}));
 const cycles=worlds.map((w,i)=>({...fixture(),id:'cycle-'+i,world:w.id}));
 const names=[...c.plan(cycles,worlds).keys()];
 for(const w of ['哨嚮','冒險者','公路求生'])a.ok(names.some(k=>k.startsWith(w+'/')&&k.includes(w+'｜第01輪迴・燃冰｜完整劇情｜')));
});

test('event book merges rejected source records only in reading view and excludes them from story',()=>{const f=fixture();f.events.push({id:'declined',status:'declined',text:'NATIVE_DECLINED'});f.rejectedEvents=[{id:'rejected',role:'me',text:'ARCH_REJECTED',rejectedEvidence:{decisionText:'NO_ACCEPT'},predecessorSource:{index:12}},{id:'live',role:'ai',text:'LIVE_REJECTION',sourceLiveSha256:'abc',sourceLiveSequence:2}];f.changeLogs=[{text:'LEGACY_CHANGE'}];const before=JSON.stringify(f),files=c.plan([f],[]),names=[...files.keys()],read=label=>names.filter(k=>k.includes(label)).map(k=>Buffer.from(files.get(k)).toString()).join('');a.match(read('｜事件簿｜'),/NATIVE_DECLINED/);a.match(read('｜事件簿｜'),/ARCH_REJECTED/);a.match(read('｜事件簿｜'),/NO_ACCEPT/);a.match(read('｜事件簿｜'),/LIVE_REJECTION/);a.doesNotMatch(read('含事件閱讀版｜'),/ARCH_REJECTED|LIVE_REJECTION|NATIVE_DECLINED/);a.ok(!names.some(k=>k.includes('我拒絕的事件')||k.includes('修改紀錄')));a.equal(JSON.stringify(f),before);const index=JSON.parse(Buffer.from(files.get('00・閱讀索引.json')));a.equal(index.cycles[0].events,3);a.equal(index.cycles[0].rejectedEvents,2)});

test('summary reading export preserves two-sided source order, legacy summary and old review; excludes deleted rows and story',()=>{const f=fixture();f.gptEvaluations=[{id:'u',role:'me',text:'PLAYER_SUMMARY_REQUEST',predecessorSource:{index:731}},{id:'a',role:'ai',author:'Cat',summary:'GPT_SUMMARY',review:'LEGACY_REVIEW',sourceLiveSha256:'fixture',sourceLiveSequence:1},{id:'deleted',role:'ai',text:'DELETED_SUMMARY',deleted:true}];const before=JSON.stringify(f),files=c.plan([f],[]),names=[...files.keys()],read=label=>names.filter(k=>k.includes(label)).map(k=>Buffer.from(files.get(k)).toString()).join('');const s=read('｜總結｜');a.ok(s.indexOf('PLAYER_SUMMARY_REQUEST')>=0&&s.indexOf('GPT_SUMMARY')>s.indexOf('PLAYER_SUMMARY_REQUEST'));a.match(s,/Cat/);a.match(s,/LEGACY_REVIEW/);a.match(s,/731/);a.match(s,/fixture/);a.doesNotMatch(s,/DELETED_SUMMARY/);a.doesNotMatch(read('完整劇情｜'),/PLAYER_SUMMARY_REQUEST|GPT_SUMMARY/);a.equal(JSON.parse(Buffer.from(files.get('00・閱讀索引.json'))).cycles[0].summary,2);a.equal(JSON.stringify(f),before)});

test('summary original indices repair assistant/user ID grouping without changing unrelated positions or source records',()=>{const src=(id,index,sha='a'.repeat(64),chatId='original')=>({id,role:id.startsWith('assistant')?'ai':'me',text:id,predecessorSource:{chatId,sha256:sha,index}});const a1=src('assistant-1',11),a2=src('assistant-2',13),a3=src('assistant-3',15),u1=src('user-1',10),u2=src('user-2',12),u3=src('user-3',14),other=src('other',0,'b'.repeat(64)),manual={id:'manual',role:'me',text:'manual'};const old=[a1,other,a2,a3,manual,u1,u2,u3],before=JSON.stringify(old),ordered=[u1,other,a1,u2,manual,a2,u3,a3];a.deepEqual(c.orderSummaryRows(old),ordered);a.deepEqual(c.orderSummaryRows(ordered),ordered);a.equal(JSON.stringify(old),before);const f=fixture();f.gptEvaluations=old;const files=c.plan([f],[]),txt=[...files].filter(([k])=>k.includes('｜總結｜')).map(([,b])=>Buffer.from(b).toString()).join('');a.ok(txt.indexOf('user-1')<txt.indexOf('assistant-1')&&txt.indexOf('assistant-1')<txt.indexOf('user-2')&&txt.indexOf('user-2')<txt.indexOf('assistant-2'));a.deepEqual(f.gptEvaluations,old)});
