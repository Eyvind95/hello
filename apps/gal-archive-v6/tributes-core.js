(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./v6-core'):root.GalArchiveV6);if(typeof module==='object'&&module.exports)module.exports=api;else root.GalArchiveV6Tributes=api})(globalThis,function(base){
'use strict';
const FORMAT='gal-archive-v6-tribute',MAX=8*1024*1024;
const SCOPES=Object.freeze({original:'前輩／後輩原文考古',tea:'茶話會考古',heart:'聊心裡獨立考古',audit:'最終審查',development:'開發與驗收','final-developer':'最後一位主開發心得'});
const check=(v,m)=>{if(!v)throw Error(m)},str=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n,hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const count=t=>Array.from(t).filter(c=>!(/\s/u.test(c))).length;
const keys=['format','version','assignmentId','revision','previousSha256','author','subject','scope','review','reflection'];
function zone(scope){check(Object.hasOwn(SCOPES,scope),'未知負責範圍');return scope==='heart'?'heart':'general'}
function validate(p){
 check(p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k))&&p.format===FORMAT&&p.version===1,'文章格式不符');
 check(typeof p.assignmentId==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(p.assignmentId)&&Number.isSafeInteger(p.revision)&&p.revision>=1&&(p.revision===1?p.previousSha256===null:hex(p.previousSha256)),'文章版本或前版雜湊不符');
 check(str(p.author,200)&&str(p.subject,200),'須明確提供作者與評語對象');zone(p.scope);
 check(typeof p.review==='string'&&typeof p.reflection==='string','評語／感言須為文字');
 const reviewCount=count(p.review),reflectionCount=count(p.reflection);
 if(p.scope==='final-developer')check(p.review===''&&reflectionCount>=10000,'最後一位主開發心得至少10000個非空白Unicode字元，評語欄留空');
 else check(reviewCount>=2000,'評語至少2000個非空白Unicode字元');
 return {zone:zone(p.scope),reviewCount,reflectionCount};
}
function identity(p){return JSON.stringify([p.assignmentId,p.author,p.subject,p.scope])}
async function verify(bytes,expectedZone){
 check(bytes instanceof ArrayBuffer||ArrayBuffer.isView(bytes),'須提供文章原始位元組');
 const a=bytes instanceof ArrayBuffer?new Uint8Array(bytes.slice(0)):new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength).slice();
 check(a.byteLength>0&&a.byteLength<=MAX,'文章檔案過大');
 const p=base.parse(a),info=validate(p);check(info.zone===expectedZone,'聊心裡文章不得跨區保存');
 const hash=await base.digest(a);
 return {hash,bytes:a,article:p,summary:{assignmentId:p.assignmentId,revision:p.revision,previousSha256:p.previousSha256,author:p.author,subject:p.subject,scope:p.scope,zone:info.zone,reviewCount:info.reviewCount,reflectionCount:info.reflectionCount,hash,identity:identity(p),bytes:a.byteLength}};
}
function next(head,v){
 const p=v.summary;
 if(!head){check(p.revision===1&&p.previousSha256===null,'先保存第一版；不可跳版');return true}
 check(head.identity===p.identity,'作者、對象或負責範圍不同；請使用獨立文章代號');
 check(p.revision===head.revision+1&&p.previousSha256===head.hash,'版本順序或前版雜湊衝突；禁止覆寫或分岔');return true;
}
return Object.freeze({FORMAT,MAX,SCOPES,count,zone,validate,verify,next});
});