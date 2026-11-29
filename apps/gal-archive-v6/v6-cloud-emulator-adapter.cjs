'use strict';
// Emulator-only trusted publisher harness. No production credential or deployment path.
const sdk=require('firebase/firestore'),core=require('./v6-cloud-generation.js'),fence=require('../gal-archive/archive-sync-fence.js');
const PROJECT='demo-gal-archive-v6',keys=['format','version','cycleId','world','generation','updatedAt','bytes','partCount','sha256'];
const check=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function emulatorOnly(db){check(process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8189'&&db.app.options.projectId===PROJECT,'refuse non-demo Firestore')}
function pathId(s){check(typeof s==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(s),'unsafe path ID');return s}
function canonical(p,c){if(p===null)return null;core.validate(p,c);check(Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k)),'unexpected pointer fields');return Object.fromEntries(keys.map(k=>[k,p[k]]))}
function adapter({db,uid,withTrusted}){
 emulatorOnly(db);pathId(uid);check(typeof withTrusted==='function','trusted publisher required');
 const base=c=>['galArchiveV6Isolated',uid,'cycles',pathId(c)];
 const pointer=(d,c)=>sdk.doc(d,...base(c)),part=(d,c,g,i)=>sdk.doc(d,...base(c),'generations',pathId(g),'parts',String(i)),parts=(d,c,g)=>sdk.collection(d,...base(c),'generations',pathId(g),'parts');
 const readPointer=async c=>{const s=await sdk.getDocFromServer(pointer(db,c));return s.exists()?canonical(s.data(),c):null};
 const readParts=async(c,g)=>(await sdk.getDocsFromServer(parts(db,c,g))).docs.map(s=>{const p=s.data();check(s.id===String(p.index),'part document ID mismatch');return p});
 const createPart=async(c,g,p)=>withTrusted(async d=>{
  emulatorOnly(d);check(p.generation===g&&Number.isSafeInteger(p.index)&&p.index>=0&&p.index<Math.ceil(core.MAX_BYTES/core.PART_BYTES),'invalid part address');
  return sdk.runTransaction(d,async tx=>{const ref=part(d,c,g,p.index),s=await tx.get(ref);check(!s.exists(),'immutable part already exists');tx.set(ref,p)})
 });
 const comparePublish=async(c,old,next)=>withTrusted(async d=>{
  emulatorOnly(d);const p=canonical(next,c),expected=canonical(old,c);
  return sdk.runTransaction(d,async tx=>{
   const ref=pointer(d,c),s=await tx.get(ref),actual=s.exists()?canonical(s.data(),c):null;
   if(!eq(actual,expected))return false;
   async function readVersion(v){
    const rows=await Promise.all(Array.from({length:v.partCount},(_,i)=>tx.get(part(d,c,v.generation,i))));
    check(rows.every(x=>x.exists()),'missing staged part on server');
    return core.hydrate(v,rows.map(x=>x.data()),c);
   }
   const body=await readVersion(p);
   if(actual){const prior=await readVersion(actual);fence.assertPreserves(prior,body);check(Date.parse(p.updatedAt)>Date.parse(actual.updatedAt),'non-increasing revision')}
   tx.set(ref,p);return true;
  });
 });
 return Object.freeze({readPointer,readParts,createPart,comparePublish})
}
module.exports=Object.freeze({PROJECT,adapter});
