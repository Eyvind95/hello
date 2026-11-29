'use strict';
const assert=require('node:assert/strict');
const SDK=new Set(['https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js','https://www.gstatic.com/firebasejs/8.10.1/firebase-auth.js']);
function allowed(url,origin){return url.startsWith(origin+'/')||SDK.has(url)}
async function install(page,origin){
 await page.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(SDK.has(url))return r.fulfill({contentType:'application/javascript',body:''});return r.abort()});
 await page.addInitScript(()=>{
  let listener=null;const userOf=uid=>uid?{uid,email:uid+'@example.invalid'}:null;
  let user=userOf(sessionStorage.getItem('gallery-test-auth'));
  const auth={get currentUser(){return user},setPersistence:async()=>{},onAuthStateChanged(fn){listener=fn;queueMicrotask(()=>fn(user));return ()=>{listener=null}},signInWithPopup:async()=>window.__galleryEmit('test-A'),signOut:async()=>window.__galleryEmit(null)};
  window.__galleryEmit=uid=>{user=userOf(uid);if(uid)sessionStorage.setItem('gallery-test-auth',uid);else sessionStorage.removeItem('gallery-test-auth');listener?.(user)};
  const fn=()=>auth;fn.Auth={Persistence:{LOCAL:'LOCAL'}};fn.GoogleAuthProvider=class{setCustomParameters(){}};
  window.firebase={apps:[{auth:fn}],auth:fn,initializeApp:()=>({auth:fn})};
 })
}
async function login(page,expectedBefore=[]){
 await page.waitForFunction(()=>document.querySelector('#galleryAuthStatus')?.textContent.includes('未登入不開啟'));
 assert.equal(await page.locator('main').isVisible(),false);
 assert.deepEqual((await page.evaluate(()=>indexedDB.databases())).map(x=>x.name).sort(),expectedBefore.slice().sort());
 await page.locator('#galleryLogin').click();
 await ready(page,'test-A')
}
async function ready(page,uid){await page.waitForFunction(uid=>document.querySelector('#galleryAuthStatus')?.textContent.includes(uid+'@example.invalid')&&document.querySelector('main')&&!document.querySelector('main').hidden,uid)}
async function switchTo(page,uid){
 const nav=page.waitForEvent('framenavigated',f=>f===page.mainFrame());
 const cleared=await page.evaluate(uid=>{__galleryEmit(uid);return !document.querySelector('main')},uid);
 assert.equal(cleared,true);await nav;await ready(page,uid)
}
module.exports={install,login,ready,switchTo,allowed};
