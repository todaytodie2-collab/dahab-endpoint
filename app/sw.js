/* Cache only this app's public shell. Never intercept APIs, media, config or credentials. */
'use strict';
const CACHE = 'dahab-miniapp-shell-v1';
const SHELL = ['./', './index.html', './app.js', './styles.css', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const urls = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('dahab-miniapp-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const clean = new URL(request.url);
  clean.search = '';
  if (request.method !== 'GET' || request.headers.has('X-Dahab-Web-Session') || !urls.has(clean.href)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok && response.type !== 'opaque') {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(clean.href, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(clean.href)) || Response.error()));
});
