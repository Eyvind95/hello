(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6CloudTransport=api})(globalThis,function(){
'use strict';
const check=(v,m)=>{if(!v)throw Error(m)};
// call is an injected Firebase callable function, bound by application code to
// a reviewed service name. No arbitrary URL or bearer-token transport.
function create({lease,call,currentUid}){
 check(lease&&typeof lease.uid==='string'&&typeof lease.guard==='function'&&typeof call==='function'&&typeof currentUid==='function','缺少帳號專屬雲端工作階段');
 const uid=lease.uid;
 function guard(){lease.guard();check(currentUid()===uid,'雲端帳號已變更')}
 async function request(data){
  guard();const response=await call({...data,expectedUid:uid});guard();check(response&&response.data&&typeof response.data==='object','雲端回應格式不符');return response.data
 }
 return Object.freeze({
  maxBytes:4*1024*1024,
  listPointers:async cursor=>{const r=await request({op:'listPointers',cursor:cursor??null});check(Array.isArray(r.pointers)&&(r.nextCursor===null||typeof r.nextCursor==='string'),'雲端清冊回應不符');return r},
  readPointer:async cycleId=>{const r=await request({op:'readPointer',cycleId});check(Object.hasOwn(r,'pointer'),'缺少雲端索引');return r.pointer},
  readParts:async(cycleId,generation)=>{const r=await request({op:'readParts',cycleId,generation});check(Array.isArray(r.parts),'缺少雲端片段');return r.parts},
  createPart:async(cycleId,generation,part)=>{const r=await request({op:'createPart',cycleId,generation,part});check(r.staged===true,'片段保存未確認')},
  comparePublish:async(cycleId,prior,next)=>{const r=await request({op:'comparePublish',cycleId,prior,next});check(typeof r.committed==='boolean','發布結果不明');return r.committed}
 })
}
return Object.freeze({create});
});
