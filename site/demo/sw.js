// Stands in for the testdrive server, so the unchanged run page works on static hosting.
// Saves succeed and stay in the browser: results and attachments live in the Cache API.
const MEDIA = 'testdrive-demo-media';
const scope = new URL(self.registration.scope).pathname;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(scope)) return;
  const isMedia = url.pathname.startsWith(scope + 'media/'), isResults = url.pathname === scope + 'results.json';
  if (e.request.method === 'PUT') {
    e.respondWith(isMedia || isResults ? keep(e.request, url) : new Response('ok'));
  } else if (isResults) {
    e.respondWith(caches.match(url.pathname).then((r) => r || fetch(e.request))); // the sample results until the first save
  } else if (isMedia) {
    e.respondWith(caches.match(url.pathname).then((r) => r || new Response('not found', { status: 404 })));
  }
});

async function keep(request, url) {
  const body = await request.blob();
  const type = request.headers.get('content-type') || body.type || 'application/octet-stream';
  await (await caches.open(MEDIA)).put(url.pathname, new Response(body, { headers: { 'content-type': type } }));
  return new Response('ok');
}
