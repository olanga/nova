// Nova Drill Control - service worker.
// Strategy: network first (users always get the newest files when online),
// cached copy only when the network is unavailable.
//
// Release routine: bump APP_VERSION (use the same number as the footer in index.html)
// and add any NEW files to APP_SHELL. Editing existing files needs nothing else.
const APP_VERSION = '3.5.1';
const CACHE_NAME = 'nova-app-' + APP_VERSION;

const APP_SHELL = [
    './',
    './index.html',
    './manifest.webmanifest',
    './css/style.css',
    './js/main.js',
    './js/state.js',
    './js/constants.js',
    './js/migration.js',
    './js/screens.js',
    './js/csv.js',
    './js/validate.js',
    './js/reorder.js',
    './js/swipe.js',
    './js/ui.js',
    './js/editor.js',
    './js/runner.js',
    './js/bluetooth.js',
    './js/cloud.js',
    './js/utils.js',
    './js/stats.js',
    './js/remote.js',
    './js/mqtt.js',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-192.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            // A missing file must not block the install, so cache one by one
            .then(cache => Promise.all(APP_SHELL.map(url =>
                cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
            )))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(k => k.startsWith('nova-app-') && k !== CACHE_NAME)
                    .map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // Only our own GET requests; everything else (e.g. cloud drill sharing) goes straight to the network
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    event.respondWith(
        fetch(request, { cache: 'no-store' })
            .then(response => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
                }
                return response;
            })
            .catch(async () => {
                const cached = await caches.match(request, { ignoreSearch: true });
                if (cached) return cached;
                if (request.mode === 'navigate') return caches.match('./index.html');
                return Response.error();
            })
    );
});
