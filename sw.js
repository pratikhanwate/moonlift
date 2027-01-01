// Keeps Moonlift working with no internet. Every file the game needs is saved on the first visit.
// The game opens from the saved copy at once when the network is missing or slow, and fresh files
// replace the saved ones in the background whenever the network is there.
// Change VERSION on every release so installed copies pick up the new files.
const VERSION='v2';
const CACHE='moonlift-'+VERSION;
const CORE=['./','index.html','manifest.webmanifest'];
const EXTRA=['icon-192.png','icon-512.png','icon-maskable.png','apple-touch-icon.png'];
const NET_WAIT=3000; // how long an opening page waits for the network before using the saved copy
const MATCH={ignoreSearch:true,ignoreVary:true};

// a redirected response can't answer a page load, so keep a clean copy
const clean=res=>res.redirected?res.blob().then(b=>new Response(b,{status:res.status,statusText:res.statusText,headers:res.headers})):Promise.resolve(res);
const save=(cache,req,res)=>res&&res.ok&&res.type==='basic'?clean(res).then(r=>cache.put(req,r)):Promise.resolve();
const grab=(cache,url)=>fetch(new Request(url,{cache:'reload'})).then(res=>{if(!res.ok)throw new Error(url+' '+res.status);return save(cache,url,res);});

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(CACHE).then(c=>Promise.all(CORE.map(u=>grab(c,u))).then(()=>Promise.all(EXTRA.map(u=>grab(c,u).catch(()=>{}))))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('moonlift-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

function fromCache(req){
  return caches.open(CACHE).then(c=>c.match(req,MATCH).then(hit=>hit||(req.mode==='navigate'?c.match('./',MATCH).then(h=>h||c.match('index.html',MATCH)):undefined)));
}
function fromNetwork(req){
  return fetch(req).then(res=>{caches.open(CACHE).then(c=>save(c,req,res.clone())).catch(()=>{});return res;});
}

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET'||new URL(req.url).origin!==location.origin)return;
  if(req.mode==='navigate'){
    // the newest page when the network answers quickly, otherwise the saved one
    const net=fromNetwork(req);
    e.waitUntil(net.catch(()=>{}));
    e.respondWith(new Promise(resolve=>{
      let done=false;
      const useCache=()=>{if(done)return;fromCache(req).then(hit=>{if(hit&&!done){done=true;resolve(hit);}else if(!done){net.then(r=>{done=true;resolve(r);},()=>{done=true;resolve(new Response('<h1>Moonlift needs the internet the first time</h1><p>Open it once while online, then it works offline.</p>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}}));});}});};
      const timer=setTimeout(useCache,NET_WAIT);
      net.then(res=>{clearTimeout(timer);if(done)return;if(res.ok){done=true;resolve(res);}else useCache();},()=>{clearTimeout(timer);useCache();});
    }));
    return;
  }
  // everything else: the saved copy first, refreshed in the background
  e.respondWith(fromCache(req).then(hit=>{
    const net=fromNetwork(req);
    if(hit){e.waitUntil(net.catch(()=>{}));return hit;}
    return net.catch(()=>Response.error());
  }));
});
