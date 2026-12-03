/* V6 transition worker. A verified online auth-first document is mandatory.
 * Never replay old V5 HTML or cache authenticated/user-generated payloads.
 * Offline shell support is intentionally not enabled until its own acceptance. */
const VERSION='gal-archive-v6-online-transition-34',PREFIX='/hello/apps/gal-archive/';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('gal-archive-pwa-'))await caches.delete(k);
 await self.clients.claim()
})()));
self.addEventListener('message',event=>{if(event.data?.type==='GAL_ARCHIVE_WORKER_VERSION')event.ports[0]?.postMessage({version:VERSION,offlineShell:false})});
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==self.location.origin||!(u.pathname.startsWith(PREFIX)||u.pathname.startsWith('/hello/apps/gal-archive-v6/')))return;
 event.respondWith((async()=>{
  try{return await fetch(r,{cache:'no-store'})}
  catch(_){return new Response(r.mode==='navigate'?'輪迴檔案館 V6：請連網並完成 Google 驗證。為避免載入舊版或未隔離資料，離線不開啟館藏。':'輪迴檔案館 V6：資源暫時無法取得。',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})}
 })())
});
