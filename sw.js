/* 안다 아카이브 — 서비스 워커 (세션 BO 후반: 예전 PWA 캐시 워커 + 푸시 알림을 합쳤다)
   1) 예전 역할 그대로: 앱 껍데기(index.html·아이콘·manifest)를 캐시해 오프라인/느린 망에서도 뜨게 한다.
      Supabase API·CAPTCHA는 절대 캐시하지 않는다. 문서(index.html)는 네트워크 먼저, 실패하면 캐시.
   2) 새 역할: 푸시 알림 표시 + 알림 탭 → 앱을 KYPT 탭으로 연다.
   ★캐시 이름을 올렸다(anda-v1 → anda-v2): 이 파일이 설치되면 예전 캐시는 activate에서 지워진다. */
const CACHE = 'anda-v13';  // ★DS-11: 디자인 v2(활자 척도 · 종이와 선) — 예전 캐시를 비운다
const BASE = new URL(self.registration.scope);
const CORE = ['./index.html','./vendor/supabase.js','./vendor/purify.min.js'];
const SHELL = [...CORE,'./icon-192.png','./icon-512.png','./badge-96.png','./anda-archive.webmanifest'];
const absolute = path => new URL(path,BASE).href;
const appURL = absolute('./index.html');
const assets = new Set(SHELL.slice(1).map(absolute));
function cacheable(res){return res && res.ok && res.type==='basic' && !res.redirected && !/no-store|private/i.test(res.headers.get('cache-control')||'');}
self.addEventListener('install', e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    await c.addAll(CORE.map(path=>new Request(absolute(path),{cache:'reload'})));
    await Promise.all(SHELL.slice(CORE.length).map(path=>c.add(new Request(absolute(path),{cache:'reload'})).catch(()=>{})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e=>{
  e.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>/^anda-v\d+$/.test(k)&&k!==CACHE).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e=>{
  const req=e.request;
  const url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==BASE.origin||req.headers.has('authorization')||req.headers.has('range')||url.search) return;
  const isApp=(url.href===BASE.href||url.href===appURL) && req.mode==='navigate';
  const isVendor=url.pathname.startsWith(new URL('./vendor/',BASE).pathname) && /\.(?:js|css|woff2?|ttf)$/.test(url.pathname);
  if(!isApp&&!assets.has(url.href)&&!isVendor)return;
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    if(isApp){
      try{
        const res=await fetch(req,{cache:'no-cache'});
        if(cacheable(res)&&/text\/html/i.test(res.headers.get('content-type')||'')) await c.put(appURL,res.clone()).catch(()=>{});
        return res;
      }catch(_){return await c.match(appURL)||Response.error();}
    }
    const hit=await c.match(req);
    if(hit)return hit;
    const res=await fetch(req);
    if(cacheable(res))await c.put(req,res.clone()).catch(()=>{});
    return res;
  })());
});

/* ---------- 푸시 알림 (106 · kypt-nudge) ---------- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || '안다 아카이브';
  const url = d.url || '#//kypt';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    tag: d.tag || 'anda',
    renotify: true,
    icon: d.icon || './icon-192.png',      // 오른쪽 큰 그림 — 앱 아이콘
    badge: d.badge || './badge-96.png',    // 상태줄 작은 단색 표식 (컬러 아이콘을 넣으면 검은 네모가 된다)
    data: { url },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  /* ★세션 BP: 사이트가 하위 경로(예: /repo/)에 있을 수 있다 — 서비스 워커의 scope(= index.html이 있는 폴더)를 기준으로 만든다.
     예전엔 origin 기준 '/#//kypt' 라서 GitHub Pages 같은 곳에서 404로 갔다. */
  const raw = (e.notification.data && e.notification.data.url) || '#//kypt';
  const base = self.registration.scope;                                  // 예: https://user.github.io/repo/
  let target = new URL('#//kypt',base).href;
  try { const u = new URL(typeof raw==='string' && /^\/(?!\/)/.test(raw) ? raw.slice(1) : raw,base); if(u.origin===BASE.origin && u.pathname.startsWith(BASE.pathname)) target=u.href; } catch (_) {}
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === BASE.origin && new URL(w.url).pathname.startsWith(BASE.pathname)) {
        try { await w.focus(); } catch (_) {}
        try { if ('navigate' in w) { await w.navigate(target); } else { w.postMessage({ go: target }); } } catch (_) {}
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
