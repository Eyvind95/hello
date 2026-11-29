'use strict';
const test=require('node:test'),a=require('node:assert/strict'),cat=require('./candidate-catalog'),c=require('./candidate-core'),base=require('./v6-core'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const heart={format:base.CONTRACT,version:1,reviewOnly:true,canonical:false,importable:false,bindings:base.SLOTS.map((slot,i)=>({slot,label:'fixture',chatId:'heart-'+i,runId:'run-'+i,sha256:String(i+1).repeat(64),bytes:1,count:3,status:i===1?'failed':'completed',start:i===1?1:0,end:2,scope:i===1?'user-authorized-partial':'complete-scan'}))};
const flags={status:'preview-only',canonical:false,importable:false};
const make=(manager,cycleId,worldKey,section)=>({format:'gal-archive-v6-offline-preview',version:1,mode:'archaeology',zone:'cycles',kind:'cycle-archaeology',reviewOnly:true,...flags,result:{format:'gal-predecessor-archaeology-preview-result',...flags,manager,coverage:{status:'complete-against-independent-ledger'},targets:[{target:{worldKey,cycleId,cycleTitle:'相同標題'},[section]:[{text:'相同正文'}]}]}});
async function fixture(){
 const payloads=[make('前輩甲','same','world1','pilotMessages'),make('前輩乙','same','world1','quizLogs'),make('前輩甲','same','world2','pilotMessages'),make('前輩甲','same','world1','pilotMessages')];
 payloads[3].result.targets[0].pilotMessages[0].version='different revision';
 const bytes=payloads.map(x=>Buffer.from(JSON.stringify(x))),entries=bytes.map((b,i)=>({sha256:hash(b),bytes:b.length,mode:'archaeology',zone:'cycles',reviewId:'review'+i,label:'version'+i})),approval={format:c.FORMAT,version:1,reviewOnly:true,canonical:false,importable:false,entries};
 const records=await Promise.all(bytes.map(b=>c.verify(b,approval,heart,'cycles').then(v=>v.record)));
 return {approval,records};
}
test('catalog separates worlds, managers, versions; exact approved reads only, no text retained',async()=>{
 const {approval,records}=await fixture(),reads=[],progress=[],unapproved={hash:'f'.repeat(64)},index=await cat.build({catalog:[...records,unapproved],approval,heart,zone:'cycles',read:async h=>{reads.push(h);return records.find(r=>r.hash===h)},onProgress:(d,t)=>progress.push([d,t])});
 a.equal(index.verified,4);a.equal(index.unapproved,1);a.equal(index.failures.length,0);a.equal(reads.length,4);a.deepEqual(progress.at(-1),[5,5]);a.equal(index.groups.length,4);
 a.equal(cat.query(index,{section:'pilotMessages',target:JSON.stringify(['world1','same'])}).length,2);
 a.equal(cat.query(index,{manager:'前輩乙',section:'quizLogs'}).length,1);
 a.ok(!JSON.stringify(index).includes('相同正文'));a.ok(!Object.hasOwn(index.groups[0],'data'));
});
test('corrupt and missing packages excluded and reported, no silent acceptance',async()=>{
 const {approval,records}=await fixture(),index=await cat.build({catalog:records,approval,heart,zone:'cycles',read:async h=>{const r=records.find(x=>x.hash===h);return r===records[0]?null:r===records[1]?{...r,data:r.data+'A'}:r}});
 a.equal(index.verified,2);a.equal(index.failures.length,2);a.equal(index.groups.length,2);
});
test('unbound parent manager retained without manufacturing cycle; all six categories stay distinct',()=>{
 const p={mode:'unbound',result:{manager:'後輩',records:[{cycleId:null,tab:'realChatLogs',text:'x'}]}};
 a.deepEqual(cat.attrs(c.units(p)[0]),{target:'',targetLabel:'獨立／未綁定',manager:'後輩',section:'realChatLogs'});a.equal(cat.sections.slice(0,6).length,6);a.equal(new Set(cat.sections).size,cat.sections.length)
});
