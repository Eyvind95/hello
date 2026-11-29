'use strict';
// Local-only exact-byte replay. No network, no database, no publishing or approval changes.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const base=require('./v6-core'),tea=require('./tea-core'),people=require('./people-core'),scanner=require('../gal-archive/chrome-extension/predecessor-chat-core');
const check=(x,m)=>{if(!x)throw Error(m)},hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const flags={reviewOnly:true,canonical:false,importable:false};
async function bounded(file,max){const h=await fs.open(file,'r');try{const s=await h.stat();check(s.isFile()&&s.size>0&&s.size<=max,'本機檔案大小或種類不符');const b=await h.readFile();check(b.length===s.size,'讀取期間檔案大小改變');return b}finally{await h.close()}}
async function replay(plan,root){
 check(plan?.version===1&&typeof plan.heart==='string'&&typeof plan.people==='string'&&typeof plan.approval==='string'&&Array.isArray(plan.sources)&&plan.sources.length>0&&plan.sources.length<=64&&Array.isArray(plan.packs)&&plan.packs.length>0&&plan.packs.length<=64&&[...plan.sources,...plan.packs].every(s=>typeof s==='string'&&s.length>0),'回放計畫格式不符');
 const load=(file,max)=>bounded(path.resolve(root,file),max);
 const heartBytes=await load(plan.heart,8*1024*1024),personBytes=await load(plan.people,8*1024*1024),approvalBytes=await load(plan.approval,8*1024*1024);
 const heart=base.parse(heartBytes),approval=base.parse(approvalBytes),bound=await tea.bind(personBytes,heart);tea.validateApproval(approval,bound);
 const packs=[];let packSize=0;for(const f of plan.packs){const b=await load(f,tea.MAX);packSize+=b.length;check(packSize<=64*1024*1024,'閱讀分包總大小超限');packs.push(b)}
 const raw=[];for(const f of plan.sources)raw.push(await load(f,people.MAX));
 let branchValidationCalls=0;
 const probe={...scanner,validateBranch(r){branchValidationCalls++;return scanner.validateBranch(r)}};
 // Deliberate reverse order: the core must restore approved order itself.
 const v=await tea.verifyMany(packs.slice().reverse(),approval,bound,raw,probe);
 check(branchValidationCalls===v.sources.size,'原件分支驗證次數異常');
 let missingPartRejected=null;
 if(packs.length>1){const before=branchValidationCalls;try{await tea.verifyMany(packs.slice(1),approval,bound,raw,probe);missingPartRejected=false}catch(e){missingPartRejected=/分包缺漏/.test(e.message)}check(missingPartRejected&&branchValidationCalls===before,'缺包未被原子拒絕')}
 const primary=new Map();
 for(const u of v.units){if(!['primary','primaryFragments'].includes(u.metadata.layer))continue;for(const f of u.fragments){const k=f.sourceSha256+':'+f.index;if(!primary.has(k))primary.set(k,[]);primary.get(k).push([f.start,f.end])}}
 const sources=[...v.sources].map(([sha,s])=>{
  let fullPrimaryRows=0,emptyRows=0,partialPrimaryRows=0;
  for(const r of s.rows){if(!r.text.length){emptyRows++;continue}const ranges=(primary.get(sha+':'+r.index)||[]).sort((a,b)=>a[0]-b[0]);let end=0;for(const [a,z] of ranges){if(a>end)break;end=Math.max(end,z)}if(end===r.text.length)fullPrimaryRows++;else if(ranges.length)partialPrimaryRows++}
  return {sha256:sha,bytes:s.binding.bytes,rows:s.rows.length,fullPrimaryRows,partialPrimaryRows,emptyRows}
 });
 const receipt={format:'gal-archive-v6-local-tea-replay-receipt',version:1,...flags,originalReplayPassed:true,personId:v.pack.personId,deliverySha256:v.pack.deliverySha256,heartSha256:hash(heartBytes),personInventorySha256:bound.sha256,approvalSha256:hash(approvalBytes),packages:v.packages.map(id=>{const e=approval.entries.find(x=>x.packageId===id);return {packageId:id,sha256:e.sha256,bytes:e.bytes,unitCount:e.unitCount,fragmentCount:e.fragmentCount}}),sources,branchValidationCalls,unitCount:v.units.length,fragmentCount:v.fragmentCount,readingGroups:tea.readingGroups(v.units).length,missingPartRejected,method:'actual local Node core verifyMany; not browser UI, semantic acceptance, original server image verification, or deployment'};
 return receipt
}
async function main(args){check(args.length===2,'用法: node tea-replay-local.cjs <private-plan.json> <new-private-receipt.json>');const planPath=path.resolve(args[0]);const plan=base.parse(await bounded(planPath,1024*1024));const receipt=await replay(plan,path.dirname(planPath));await fs.writeFile(path.resolve(args[1]),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({originalReplayPassed:true,unitCount:receipt.unitCount,fragmentCount:receipt.fragmentCount,missingPartRejected:receipt.missingPartRejected}));}
if(require.main===module)main(process.argv.slice(2)).catch(()=>{console.error('本機回放失敗：未核定、缺包、原件或片段驗證失敗，或收據檔已存在。沒有建立成功收據。');process.exitCode=1});
module.exports={replay};
