'use strict';
// Factory only. No exported deployed function, project ID, region or credentials.
// Inject Firebase Functions v2 onCall/HttpsError and the Admin SDK in a reviewed
// server entry point. Default deployment must remain disabled.
const service=require('./v6-cloud-service.cjs'),{createAdminAdapter}=require('./v6-cloud-admin-adapter.cjs');
function createPilotCallable({onCall,HttpsError,db,adminAuth,region,enabled=false}){
 if(typeof onCall!=='function'||typeof HttpsError!=='function'||typeof adminAuth?.getUser!=='function'||typeof region!=='string'||! /^[a-z]+-[a-z]+[0-9]$/.test(region))throw Error('缺少已核定的雲端部署介面');
 const handler=service.createService({adapterForUid:uid=>createAdminAdapter({db,uid})});
 return onCall({region,enforceAppCheck:true,maxInstances:2,concurrency:4,timeoutSeconds:60,memory:'512MiB'},async request=>{
  if(enabled!==true)throw new HttpsError('failed-precondition','雲端試行未啟用');
  const a=request?.auth;
  if(!request?.app?.appId||!a||typeof a.uid!=='string'||a.token?.galArchiveV6Cloud!==true||a.token?.firebase?.sign_in_provider!=='google.com'||!Number.isFinite(a.token?.auth_time))throw new HttpsError('permission-denied','缺少已核驗的 Google 與 App Check 試行授權');
  if(request.data?.expectedUid!==a.uid)throw new HttpsError('permission-denied','帳號工作階段不一致');
  let user;
  try{user=await adminAuth.getUser(a.uid)}catch(_){throw new HttpsError('permission-denied','目前帳號無法重新核驗')}
  const validAfter=Date.parse(user?.tokensValidAfterTime);
  if(!user||user.uid!==a.uid||user.disabled||user.customClaims?.galArchiveV6Cloud!==true||!Number.isFinite(validAfter)||a.token.auth_time*1000<validAfter)throw new HttpsError('permission-denied','帳號或試行授權已撤銷，請重新登入');
  try{return await handler(request)}
  catch(e){
   // Do not leak private document content, paths or raw SDK errors.
   if(e?.code===8||e?.code==='resource-exhausted')throw new HttpsError('resource-exhausted','雲端服務資源暫時不足；原有版本保留');
   throw new HttpsError('failed-precondition','雲端操作未完成，請重新核對版本；若曾發布，結果可能已提交')
  }
 })
}
module.exports=Object.freeze({createPilotCallable});
