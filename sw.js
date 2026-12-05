const C = 'ctrlcat-cache-v1';
const A = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './assets/moneda.jpg',
  './assets/ctrl-cat.jpg'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(C).then(c => c.addAll(A)));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(x => x !== C).map(x => caches.delete(x)))
    )
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) {
    e.respondWith(
      caches.match(e.request).then(r =>
        r || fetch(e.request).then(v => {
          caches.open(C).then(c => c.put(e.request, v.clone()));
          return v;
        }).catch(() => caches.match('./index.html'))
      )
    );
  }
});