// SPDX-License-Identifier: MPL-2.0
const version='loom-studio-v16-arrange-contrast';
const shell=['./','./index.html','./guide.html','./studio.js','./engine.js','./style.css','./manifest.webmanifest','./icon.png',
 './lib/library.js','./lib/crates.js','./lib/device.js','./lib/editor.js','./lib/backup.js','./lib/model.js','./lib/dsp.js','./lib/fm1.js','./lib/loom_samples.js','./lib/fm1ports.js','./lib/idb.js','./lib/waveform.js','./samples/index.json'];
const sounds='loom-clips-v1';
async function announce(message){
 for(const win of await self.clients.matchAll({includeUncontrolled:true}))if(win.url.startsWith(self.registration.scope))win.postMessage(message)
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const store=await caches.open(version);
 await store.addAll(shell.map(url=>new Request(url,{cache:'reload'})));
 await self.skipWaiting()
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('loom-studio-')&&key!==version)await caches.delete(key);
 await self.clients.claim()
})()));
let saving;
async function save(){
 const cache=await caches.open(sounds);
 const catalog=await (await (await caches.open(version)).match('./samples/index.json')).json();
 const required=catalog.filter(t=>t.essential);
 let done=0;
 async function worker(){
  while(required.length){
   const item=required.pop(),url='./samples/'+item.id+'.wav';
   if(!await cache.match(url)){
    const response=await fetch(url);
    if(!response.ok)throw Error('Missing sample');
    const data=await response.arrayBuffer();
    if(data.byteLength<item.frames*2+44)throw Error('Short sample');
    await cache.put(url,new Response(data,{headers:{'Content-Type':'audio/wav'}}))
   }
   if(++done%5===0)await announce('Saving offline samples · '+done)
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 await announce('Offline ready · '+done+' samples saved. Test after reopening in airplane mode.')
}
self.addEventListener('message',e=>{
 if(e.data==='status'){
  saving??=save().catch(()=>announce('Offline library incomplete. Try again online.')).finally(()=>saving=null);
  e.waitUntil(saving)
 }
});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
 e.respondWith((async()=>{
  const store=await caches.open(e.request.url.endsWith('.wav')?sounds:version);
  return await store.match(e.request,{ignoreSearch:true})||fetch(e.request)
 })())
})
