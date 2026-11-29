'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{operate}=require('./v6-legacy-claim-operator.cjs');
const base={projectId:'demo-gal-archive-v6',uid:'synthetic-owner',verifiedGoogleEmail:'owner@example.invalid',mode:'preserve',historicalOwnershipReviewed:true,otherAdminWritersFrozen:true};
function fixture(claims={unrelated:{keep:[1,true]},galArchiveV6Cloud:true}){
 let writes=0,user={uid:base.uid,email:base.verifiedGoogleEmail,emailVerified:true,disabled:false,providerData:[{providerId:'google.com',email:base.verifiedGoogleEmail}],customClaims:structuredClone(claims)};
 const auth={getUser:async()=>structuredClone(user),setCustomUserClaims:async(uid,next)=>{a.equal(uid,base.uid);writes++;user.customClaims=structuredClone(next)}};
 const run=(config,extra={})=>operate({auth,config,actualProjectId:base.projectId,...extra});
 const apply=config=>run(config,{apply:true,confirmation:'CONFIRM '+config.mode+' '+config.projectId+' '+config.uid});
 return {auth,run,apply,get writes(){return writes},get user(){return user}}
}
test('private operator preview, exact Google account, explicit confirmation and preservation of unrelated claims',async()=>{
 const f=fixture(),p=await f.run(base);a.equal(p.applied,false);a.equal(f.writes,0);
 await a.rejects(f.run(base,{actualProjectId:'wrong-project'}),/project/);
 await a.rejects(f.run({...base,verifiedGoogleEmail:'wrong@example.invalid'}),/Google/);
 await a.rejects(f.run(base,{apply:true,confirmation:'wrong'}),/確認/);a.equal(f.writes,0);
 a.equal((await f.apply(base)).readbackVerified,true);a.equal(f.user.customClaims.galArchiveLegacyPreserve,true);
 const mig={...base,mode:'migrate',manifestSha256:'a'.repeat(64),independentBackupVerified:true};
 await a.rejects(f.apply({...mig,independentBackupVerified:false}),/獨立備份/);
 await f.apply(mig);a.equal(f.user.customClaims.galArchiveLegacyMigrationSha256,mig.manifestSha256);
 await f.apply({...base,mode:'revoke-legacy'});a.deepEqual(f.user.customClaims,{unrelated:{keep:[1,true]},galArchiveV6Cloud:true});
});
test('regrant preserve invalidates old digest; missing preserve and concurrent claims stop',async()=>{
 const f=fixture({galArchiveLegacyPreserve:true,galArchiveLegacyMigrationSha256:'b'.repeat(64),other:1});
 await f.apply(base);a.deepEqual(f.user.customClaims,{galArchiveLegacyPreserve:true,other:1});
 const g=fixture();await a.rejects(g.apply({...base,mode:'migrate',manifestSha256:'a'.repeat(64),independentBackupVerified:true}),/保全授權/);
 const original=g.auth.getUser;let count=0;g.auth.getUser=async()=>{if(++count===2)g.user.customClaims.other=2;return original()};
 await a.rejects(g.apply(base),/另行變動/);a.equal(g.writes,0);
});
test('write uncertainty is not a no-write result; disabled or unverified user fails closed',async()=>{
 const f=fixture();const original=f.auth.setCustomUserClaims;f.auth.setCustomUserClaims=async(...args)=>{await original(...args);throw Error('lost reply')};
 await a.rejects(f.apply(base),e=>e.code==='CLAIM_WRITE_UNKNOWN');a.equal(f.writes,1);a.equal(f.user.customClaims.galArchiveLegacyPreserve,true);
 const g=fixture();g.user.disabled=true;await a.rejects(g.run(base),/停用/);a.equal(g.writes,0);
});
