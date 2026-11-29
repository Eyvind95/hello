'use strict';
const test=require('node:test'),a=require('node:assert/strict'),{createPilotCallable}=require('./v6-cloud-callable-factory.cjs');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code}}
function fixture(enabled=true){
 let reads=0,quota=0,options,user={uid:'owner',disabled:false,customClaims:{galArchiveV6Cloud:true},tokensValidAfterTime:'2026-01-01T00:00:00Z'};
 const db={doc:p=>({get:async()=>{reads++;return {exists:false}}}),runTransaction:async f=>f({get:async()=>({exists:false}),set:()=>quota++})};
 const handle=createPilotCallable({enabled,region:'us-central1',db,adminAuth:{getUser:async()=>user},HttpsError,onCall:(o,f)=>{options=o;return f}});
 const request={app:{appId:'test-app'},auth:{uid:'owner',token:{galArchiveV6Cloud:true,firebase:{sign_in_provider:'google.com'},auth_time:Date.parse('2026-11-29T00:00:00Z')/1000}},data:{op:'readPointer',cycleId:'cycle',expectedUid:'owner'}};
 return {handle,request,get reads(){return reads},get quota(){return quota},get options(){return options},setUser:v=>user=v}
}
test('disabled callable factory and verified App Check, revocation and live custom claim gates',async()=>{
 const off=fixture(false);await a.rejects(off.handle(off.request),e=>e.code==='failed-precondition');a.equal(off.quota,0);
 const f=fixture();a.equal(f.options.enforceAppCheck,true);a.equal(f.options.maxInstances,2);
 for(const r of [{...f.request,app:null},{...f.request,data:{...f.request.data,expectedUid:'other'}},{...f.request,auth:{...f.request.auth,token:{...f.request.auth.token,auth_time:0}}}])await a.rejects(f.handle(r),e=>e.code==='permission-denied');
 a.equal(f.quota,0);a.equal(f.reads,0);
 f.setUser({uid:'owner',disabled:false,customClaims:{},tokensValidAfterTime:'2026-01-01T00:00:00Z'});await a.rejects(f.handle(f.request),e=>e.code==='permission-denied');
 a.equal(f.quota,0);
 f.setUser({uid:'owner',disabled:false,customClaims:{galArchiveV6Cloud:true},tokensValidAfterTime:'2026-01-01T00:00:00Z'});
 a.deepEqual(await f.handle(f.request),{pointer:null});a.equal(f.quota,1);a.equal(f.reads,1)
});
