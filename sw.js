const C='mygym-v1.057';
const FILES=['./','./index.html','./manifest.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>Promise.all(FILES.map(f=>fetch(new Request(f,{cache:'reload'})).then(r=>r.ok?c.put(f,r):null)))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);if(u.origin!==location.origin||u.pathname.endsWith('tasas.json')||u.pathname.indexOf('/gen/')>=0)return;
  const nav=r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('index.html');
  if(nav){
    // Con internet siempre la versión más nueva; sin internet (o muy lento), la guardada.
    e.respondWith((async()=>{
      const c=await caches.open(C);
      const net=fetch('./index.html',{cache:'no-store'}).then(async res=>{if(res.ok){await c.put('./index.html',res.clone());await c.put('./',res.clone())}return res});
      e.waitUntil(net.catch(()=>{}));
      try{return await Promise.race([net,new Promise((_,no)=>setTimeout(no,4000))])}
      catch(x){return (await c.match('./index.html'))||net}
    })());return}
  e.respondWith(caches.match(r,{ignoreSearch:true}).then(x=>x||fetch(r).catch(()=>caches.match('./index.html'))));
});
