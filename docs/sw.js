// Bump this version whenever the published shell changes.
const prefix=`stopar:${self.registration.scope}:`;
const cacheName=prefix+'4';
const shell=['index.html','app.js','style.css','data-worker.js','app.webmanifest','icon.svg'];
const urls=new Set(shell.map(file=>new URL(file,self.registration.scope).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})))));
});
self.addEventListener('message',event=>{
  if(event.data==='activate')event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const {method}=event.request;
  const url=event.request.url.split('#')[0];
  const key=url===self.registration.scope?url+'index.html':url;
  if(method==='GET'&&urls.has(key))event.respondWith(
    caches.open(cacheName).then(cache=>cache.match(key)).then(hit=>hit||fetch(event.request))
  );
});
