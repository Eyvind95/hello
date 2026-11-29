'use strict';
// Generate a reviewable, self-contained Firebase Functions source package.
// This command does not authenticate, deploy, modify production rules or enable the website.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const region=process.argv[2],project=process.argv[3];
if(!/^[a-z]+-[a-z]+[0-9]$/.test(region||'')||!/^[a-z][a-z0-9-]{5,29}$/.test(project||''))throw Error('Usage: node prepare-cloud-deployment.cjs REGION PROJECT_ID');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'gal-archive-v6-cloud-')),functions=path.join(root,'functions');
const copy=(from,to)=>{fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to)};
for(const file of ['v6-cloud-callable-factory.cjs','v6-cloud-service.cjs','v6-cloud-admin-adapter.cjs','v6-cloud-generation.js'])copy(path.join(__dirname,file),path.join(functions,'apps','gal-archive-v6',file));
copy(path.join(__dirname,'../gal-archive/archive-sync-fence.js'),path.join(functions,'apps','gal-archive','archive-sync-fence.js'));
fs.writeFileSync(path.join(root,'firebase.json'),JSON.stringify({functions:[{source:'functions',codebase:'gal-archive-v6',runtime:'nodejs22'}]},null,2)+'\n');
fs.writeFileSync(path.join(functions,'package.json'),JSON.stringify({name:'gal-archive-v6-cloud',private:true,version:'1.0.0',main:'index.cjs',engines:{node:'22'},dependencies:{'firebase-admin':'13.4.0','firebase-functions':'6.4.0'}},null,2)+'\n');
fs.writeFileSync(path.join(functions,'index.cjs'),`'use strict';\nconst {initializeApp}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth'),{getFirestore}=require('firebase-admin/firestore'),{onCall,HttpsError}=require('firebase-functions/v2/https');\nconst {createPilotCallable}=require('./apps/gal-archive-v6/v6-cloud-callable-factory.cjs');\nconst expectedProject=${JSON.stringify(project)};\nconst app=initializeApp();\nif((app.options.projectId||process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT)!==expectedProject)throw Error('Deployment project mismatch');\nexports.galArchiveV6Cloud=createPilotCallable({onCall,HttpsError,db:getFirestore(app),adminAuth:getAuth(app),region:${JSON.stringify(region)},enabled:process.env.GAL_ARCHIVE_V6_CLOUD_ENABLED==='true'});\n`);
console.log(root);