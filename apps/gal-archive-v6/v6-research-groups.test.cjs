'use strict';
const test=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto'),api=require('./v6-research-groups.cjs');
const buf=x=>Buffer.from(JSON.stringify(x)),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function fixture(){
 const raw={format:'gal-predecessor-chat',version:1,canonical:false,fidelity:'rendered-dom',status:'completed',runId:'run',title:'synthetic',chatId:'ordinary',sourceUrl:'https://chatgpt.com/c/ordinary',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T00:01:00Z',count:2,rows:['甲😀乙','引用'].map((text,index)=>({index,id:'r'+index,role:index?'assistant':'user',identityBasis:'turn-key',sourceCreatedAt:null,structure:[],attachments:[],text})),warnings:[],error:null,evidence:{bottomReached:true,topReached:true,bottomStableMs:3100,topStableMs:8400,continuity:true,firstId:'r0',lastId:'r1'}};
 const sourceBytes=buf(raw),sourceSha256=hash(sourceBytes);
 const f=(index,a,b)=>{const r=raw.rows[index],text=r.text.slice(a,b);return {index,sourceId:r.id,rangeUtf16:[a,b],rangeCodePoint:[[...r.text.slice(0,a)].length,[...r.text.slice(0,b)].length],text,textSha256:hash(Buffer.from(text))}};
 const g=(title,fs,status)=>({title,status,canonical:false,text:fs[0].text,sourceIds:[...new Set(fs.map(x=>x.sourceId))],evidenceFragments:fs});
 const p={format:'gal-predecessor-archaeology-preview',version:3,status:'preview-only',canonical:false,importable:false,worldKey:'world',cycleId:'cycle',cycleTitle:'Synthetic cycle',manager:'Manager',chatId:raw.chatId,sourceSha256,easterEggs:[g('same title',[f(1,0,2),f(0,0,1),f(0,3,4)],'uncertain'),g('same title',[f(0,0,1),f(1,0,2)],'confirmed')]};
 const pack={status:'preview-only',canonical:false,importable:false,packs:[p]};
 const input=()=>{const packBytes=buf(pack);return{sourceBytes,packBytes,approval:{accepted:true,reviewId:'synthetic-review',manager:p.manager,chatId:raw.chatId,sourceCount:raw.count,sourceSha256,packSha256:hash(packBytes),targets:[{worldKey:p.worldKey,cycleId:p.cycleId,cycleTitle:p.cycleTitle,groupCount:2,referenceCount:5}]}}};
 return {raw,pack,p,input};
}
test('groups preserve independent order, repeated sources and uncertainty; not merged by title or text',()=>{const f=fixture(),p=api.preview(f.input());a.deepEqual(p.counts,{groups:2,references:5,uniqueSources:2});a.equal(p.importable,false);a.notEqual(p.groups[0].groupId,p.groups[1].groupId);a.equal(p.groups[0].sourceStatus,'uncertain');a.deepEqual(p.groups[0].fragments.map(x=>x.sourceIndex),[1,0,0]);a.deepEqual(p.groups[0].fragments.map(x=>x.text),['引用','甲','乙']);a.deepEqual(p.groups[0].originalGroup,f.p.easterEggs[0]);a.deepEqual(api.preview(f.input()),p)});
test('hash, independent target, counts, source, exact UTF16/codepoint and group order enforced',()=>{
 for(const mutate of [f=>f.p.easterEggs[0].sourceIds.reverse(),f=>f.p.easterEggs[0].text='joined',f=>f.p.easterEggs[0].evidenceFragments[0].text='wrong',f=>f.p.easterEggs[0].evidenceFragments[1].rangeUtf16=[1,2],f=>f.p.easterEggs[0].evidenceFragments[1].rangeCodePoint=[0,2],f=>f.p.easterEggs[0].evidenceFragments.push(f.p.easterEggs[0].evidenceFragments[0]),f=>f.p.easterEggs[0].evidenceFragments.pop(),f=>f.p.easterEggs[0].status='invented',f=>f.p.importable=true]){const f=fixture();mutate(f);a.throws(()=>api.preview(f.input()))}
 for(const mutate of [i=>i.approval.accepted=false,i=>i.approval.targets[0].cycleTitle='wrong',i=>i.approval.targets[0].referenceCount=6,i=>i.approval.packSha256='a'.repeat(64),i=>i.approval.sourceSha256='b'.repeat(64)]){const i=fixture().input();mutate(i);a.throws(()=>api.preview(i))}
});
