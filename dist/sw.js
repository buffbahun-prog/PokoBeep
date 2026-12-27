const prefix = 'pokobeep:' + self.registration.scope + ':';
// The local defaults keep a plain static checkout usable without Node.
// begin offline bundle
const cacheName = prefix + 'local';
const files = [
  './', './index.html', './style.css', './app.js', './manifest.webmanifest',
  './vendor/zxing.min.js', './vendor/code128.min.js', './storage.js', './inventory.js', './stock-alerts.js', './backup.js', './folder-ui.js', './fonts/nunito.woff2', './fonts/baloo.woff2',
  './img/icon-64.png', './img/icon-180.png', './img/icon-192.png', './img/icon-512.png',
  './img/maskable.png', './img/name.webp', './img/store.webp'
];
// end offline bundle

self.addEventListener('install', event => {
  // Revalidate stable URLs even when an older copy is in the HTTP cache.
  // Only activate after the complete new bundle is available offline.
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(path => new Request(path, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== cacheName).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const match = await cache.match(event.request, {ignoreSearch:true});
    return match || fetch(event.request);
  })());
});

// Keep an active count form intact. The page waits until editing ends.
self.addEventListener('notificationclick', event => {
  const data=event.notification.data;
  if(data?.kind!=='stock' || !Number.isSafeInteger(data.id) || data.id<1) return;
  event.notification.close();
  event.waitUntil((async()=>{
    const scope=self.registration.scope;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const app=windows.find(w=>{
      const url=new URL(w.url);
      return (url.origin+url.pathname===scope || url.origin+url.pathname===scope+'index.html') &&
        w.frameType!=='nested';
    });
    if(app) {
      try {
        await app.focus();
        app.postMessage({kind:'stock',id:data.id});
        return;
      } catch { /* The app may have closed while the notification was tapped. */ }
    }
    const url=new URL(scope);
    url.searchParams.set('stockProduct',String(data.id));
    await self.clients.openWindow(url.href);
  })());
});
