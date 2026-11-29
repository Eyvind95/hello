const test=require('node:test'),a=require('node:assert/strict'),crypto=require('node:crypto'),live=require('./live-library'),library=require('./library-import'),auto=require('./v6-cloud-auto'),core=require('./v6-cloud-generation');
const buf=x=>Buffer.from(JSON.stringify(x)),hash=x=>crypto.createHash('sha256').update(x).digest('hex');
test('live verifies exact chain and rejects missing parents and altered turns',async()=>{
 const generationId=crypto.randomUUID(),turnId=crypto.randomUUID(),shared={version:1,canonical:false,importable:false,provenance:'assistant-self-recorded',predecessorId:'fixture',generationId},g=buf({...shared,format:'gal-predecessor-live-generation',createdAt:'2026-01-01T00:00:00Z',parentGenerationId:null,parentTurnSha256:null}),t=buf({...shared,format:'gal-predecessor-live-turn',turnId,generationSha256:hash(g),sequence:1,previousSha256:null,previousReplyObservation:null,savedAt:'2026-01-01T00:00:01Z',replyState:'prepared-not-delivery-verified',request:{turnId,previousSha256:null,playerText:'me',assistantText:'reply',attachments:[]}});
 const G=await live.parse(g),T=await live.parse(t);a.equal(live.verifyChain([T,G]).turns.get(generationId).length,1);a.throws(()=>live.verifyChain([T]),/缺少世代/);a.throws(()=>live.verifyChain([G,T,T]),/重複/);
 const bad=JSON.parse(t);bad.generationSha256='a'.repeat(64);const B=await live.parse(buf(bad));a.throws(()=>live.verifyChain([G,B]),/雜湊鏈/);
});
test('archaeology atomic commit rejects stale and unrelated modifications',async()=>{
 const old={id:'x',world:'sentinel',title:'X',updatedAt:'2026-01-01T00:00:00Z',messages:[{text:'original'}],pilotMessages:[]},after={...old,pilotMessages:[{text:'added'}]},p={changes:[{target:{cycleId:'x',worldKey:'sentinel',cycleTitle:'X'},before:old,after}]};let row=structuredClone(old),writes=0;
 const lease={guard(){},async execute(){return [structuredClone(row)]},async atomicUpdate(z,reads,fn){const out=fn([structuredClone(row)]);for(const w of out.writes){row=structuredClone(w.value);writes++}return {result:out.result}}};
 await a.rejects(library.commit(lease,p),/確認備份/);const altered=structuredClone(p);altered.changes[0].after.messages=[{text:'overwrite'}];await a.rejects(library.commit(lease,altered,{confirmed:true}),/非考古/);a.equal(writes,0);
 a.equal((await library.commit(lease,p,{confirmed:true})).changed,1);a.deepEqual(row.messages,old.messages);await a.rejects(library.commit(lease,p,{confirmed:true}),/已變更/);a.equal(writes,1);
});
test('auto sync skips unapproved new records and verified identical records',async()=>{
 const local=[{id:'new',world:'sentinel',updatedAt:'2026-01-01T00:00:00Z',messages:[]}],lease={guard(){},async execute(){return [local]}},adapter={async listPointers(){return {pointers:[],nextCursor:null}}},baseline={get:()=>null};
 const client={async prepare(){throw Error('unexpected write')},cancel(){}};
 const result=await auto.run({lease,adapter,baseline,client});a.equal(result.needsReview,1);a.equal(result.updated,0);a.equal(result.results[0].status,'manual-review');
 const h=await core.recordDigest(local[0]);const enabled=await auto.run({lease,adapter,baseline,client:{async prepare(){return {token:'t',choice:'push-new',localHash:h,remoteHash:null,base:null}},async apply(){return {status:'verified',cloudCommitted:true}},cancel(){}},allowNew:true});a.equal(enabled.updated,1);a.equal(enabled.needsReview,0);
});