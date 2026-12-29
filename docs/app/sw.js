// SPDX-License-Identifier: MPL-2.0
const version='loom-studio-v21-midiweb-file-instructions';
const shell=['./','./index.html','./guide.html','./studio.js','./engine.js','./style.css','./manifest.webmanifest','./icon.png',
 './preview/worker.js','./preview/render.js','./preview/app.wasm','./lib/library.js','./lib/crates.js','./lib/device.js','./lib/editor.js','./lib/backup.js','./lib/model.js','./lib/dsp.js','./lib/fm1.js','./lib/loom_samples.js','./lib/fm1ports.js','./lib/idb.js','./lib/waveform.js','./samples/index.json'];
const sounds='loom-clips-v1';
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const store=await caches.open(version);
 await store.addAll(shell.map(url=>new Request(url,{cache:'reload'})));
 await self.skipWaiting()
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('loom-studio-')&&key!==version)await caches.delete(key);
 await self.clients.claim()
})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
 e.respondWith((async()=>{
  const store=await caches.open(e.request.url.endsWith('.wav')?sounds:version);
  return await store.match(e.request,{ignoreSearch:true})||fetch(e.request)
 })())
})
