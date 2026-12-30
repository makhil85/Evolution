// The build embeds a complete inventory. A failed update never replaces a playable release.
const version = __REVISION__;
const files = __INVENTORY__;
const root = self.registration.scope;
const key = 'evolution:' + root + ':';
const name = key + version;
const url = path => new URL(path, root).href;
const paths = new Set(files.map(([path]) => url(path)));
async function notify(data) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const client of clients) if (client.url.startsWith(root)) client.postMessage(data);
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(name);
  let cursor = 0, finished = 0, failure;
  const worker = async () => {
    while (!failure && cursor < files.length) {
      const [path, digest] = files[cursor++];
      try {
        const request = new Request(url(path), {cache:'reload', credentials:'same-origin'});
        const source = new URL(request.url);
        source.searchParams.set('release', version);
        const response = await fetch(new Request(source, {cache:'reload', credentials:'same-origin'}));
        if (!response.ok || response.redirected) throw Error(path);
        const hash = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
        if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') !== digest) throw Error(path);
        await cache.put(request, response);
        if (++finished % 5 === 0 || finished === files.length)
          await notify({type:'progress',finished,total:files.length});
      } catch (error) { failure = error; }
    }
  };
  await Promise.all(Array.from({length:4}, worker));
  if (failure) {
    await caches.delete(name);
    await notify({type:'failed'});
    throw failure;
  }
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.clients.claim();
  for (const old of await caches.keys()) if (old.startsWith(key) && old !== name) await caches.delete(old);
})()));
self.addEventListener('message', event => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting());
  if (event.data === 'verify') event.waitUntil((async () => {
    const cache = await caches.open(name);
    const stored = new Set((await cache.keys()).map(r => r.url));
    event.source.postMessage({type:'verified',ok:[...paths].every(p => stored.has(p)),version});
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const target = new URL(event.request.url);
  if (!target.href.startsWith(root)) return;
  target.search = '';
  target.hash = '';
  if (target.pathname.endsWith('/')) target.pathname += 'index.html';
  if (!paths.has(target.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(name);
    const hit = await cache.match(target.href);
    return hit || fetch(event.request);
  })());
});

