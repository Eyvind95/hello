'use strict';
// Trusted private operator CLI. No default project, UID or credentials.
// Run with a separately authenticated Admin SDK, outside the public website.
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline/promises');
const check=(v,m)=>{if(!v)throw Error(m)},sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const uidOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v),projectOk=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(v);
const modes=['preserve','migrate','revoke-legacy'];
function validate(config){
 check(config&&Object.getPrototypeOf(config)===Object.prototype&&Object.keys(config).every(k=>['projectId','uid','verifiedGoogleEmail','mode','manifestSha256','historicalOwnershipReviewed','otherAdminWritersFrozen','independentBackupVerified'].includes(k)),'授權設定含未知欄位');
 check(projectOk(config.projectId)&&uidOk(config.uid)&&typeof config.verifiedGoogleEmail==='string'&&config.verifiedGoogleEmail.includes('@')&&modes.includes(config.mode),'缺少明確 project、UID、Google email 或操作');
 if(config.mode==='migrate')check(sha(config.manifestSha256)&&config.independentBackupVerified===true,'遷移授權須先核對獨立備份與外部清冊 SHA-256');
 else check(config.manifestSha256===undefined,'非遷移操作不得指定清冊雜湊');
 check(config.historicalOwnershipReviewed===true&&config.otherAdminWritersFrozen===true,'須先核對歷史歸屬並凍結其他 custom claims 寫入');
 return config
}
function same(a,b){
 const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
}
async function operate({auth,config,actualProjectId,apply=false,confirmation=null}){
 const c=validate(config);check(actualProjectId===c.projectId,'Admin SDK project 不符');
 const load=async()=>{
  const u=await auth.getUser(c.uid);
  check(u?.uid===c.uid&&!u.disabled&&u.emailVerified===true&&u.email===c.verifiedGoogleEmail&&u.providerData?.some(p=>p.providerId==='google.com'&&p.email===c.verifiedGoogleEmail),'指定帳號不符、停用或非已驗證 Google 帳號');
  return structuredClone(u.customClaims||{})
 };
 const before=await load(),next=structuredClone(before);
 if(c.mode==='preserve'){next.galArchiveLegacyPreserve=true;delete next.galArchiveLegacyMigrationSha256}
 if(c.mode==='migrate'){check(before.galArchiveLegacyPreserve===true,'尚未核發保全授權');next.galArchiveLegacyMigrationSha256=c.manifestSha256}
 if(c.mode==='revoke-legacy'){delete next.galArchiveLegacyPreserve;delete next.galArchiveLegacyMigrationSha256}
 check(Buffer.byteLength(JSON.stringify(next))<=1000,'custom claims 超過容量，不覆寫');
 const changed=!same(before,next),receipt={format:'gal-archive-v6-operator-claim-receipt',version:1,mode:c.mode,projectId:c.projectId,uid:c.uid,changed,applied:false,otherClaimsPreserved:true,historicalOwnershipProvenByTool:false,backupVerifiedByTool:false,atomicAcrossAdminWriters:false};
 if(!apply)return receipt;
 check(confirmation==='CONFIRM '+c.mode+' '+c.projectId+' '+c.uid,'未提供精確操作確認');
 check(same(await load(),before),'custom claims 已另行變動；停止');
 if(changed){
  try{await auth.setCustomUserClaims(c.uid,next)}catch(cause){throw Object.assign(Error('授權寫入結果不明，請重新讀取指定帳號，勿直接重試'),{cause,code:'CLAIM_WRITE_UNKNOWN'})}
  try{check(same(await load(),next),'授權回讀不符')}catch(cause){throw Object.assign(Error('授權寫入已返回，但回讀未完成；請重新核對'),{cause,code:'CLAIM_READBACK_UNKNOWN'})}
 }
 return {...receipt,applied:changed,readbackVerified:true}
}
async function cli(){
 const [filename,mode,...rest]=process.argv.slice(2);check(filename&&['--check','--apply'].includes(mode)&&rest.length===0,'用法：node v6-legacy-claim-operator.cjs <私人設定JSON> --check|--apply');
 check(!process.env.FIREBASE_AUTH_EMULATOR_HOST&&!process.env.FIRESTORE_EMULATOR_HOST,'偵測到 emulator 設定，拒絕正式授權操作');
 const config=validate(JSON.parse(fs.readFileSync(path.resolve(filename),'utf8')));
 const {initializeApp,applicationDefault,deleteApp}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth');
 const app=initializeApp({credential:applicationDefault(),projectId:config.projectId},'gal-v6-private-operator');
 try{
  const args={auth:getAuth(app),config,actualProjectId:app.options.projectId};
  const preview=await operate(args);console.log(JSON.stringify(preview,null,2));
  if(mode==='--apply'){
   check(process.stdin.isTTY&&process.stdout.isTTY,'正式授權需互動式終端確認');
   const rl=readline.createInterface({input:process.stdin,output:process.stdout});
   let confirmation;try{confirmation=await rl.question('輸入 CONFIRM '+config.mode+' '+config.projectId+' '+config.uid+'：')}finally{rl.close()}
   console.log(JSON.stringify(await operate({...args,apply:true,confirmation}),null,2))
  }
 }finally{await deleteApp(app)}
}
if(require.main===module)cli().catch(e=>{console.error(String(e.message||e));process.exitCode=1});
module.exports=Object.freeze({validate,operate});
