const CACHE_NAME = "anggoro-trans-v2";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./login.html",
  "./beranda.html",
  "./pesanan.html",
  "./detail_armada.html",
  "./tambah_armada.html",
  "./tambah_user.html",
  "./config.js",
  "./sw.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(APP_ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          return key !== CACHE_NAME ? caches.delete(key) : Promise.resolve();
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  const requestUrl = new URL(event.request.url);
  if (requestUrl.hostname === "script.google.com" ||
      requestUrl.hostname === "script.googleusercontent.com") {
    event.respondWith(fetch(event.request));
    return;
  }
  if (event.request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(function (response) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, copy);
          });
          return response;
        })
        .catch(function () {
          return caches.match(event.request).then(function (cached) {
            return cached || caches.match("./index.html");
          });
        })
    );
    return;
  }

  if (requestUrl.pathname.endsWith("/config.js")) {
    event.respondWith(
      fetch(event.request)
        .then(function (response) {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put(event.request, copy);
            });
          }
          return response;
        })
        .catch(function () {
          return caches.match(event.request).then(function (cached) {
            return cached || Response.error();
          });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(function (cached) {
      if (cached) return cached;
      return fetch(event.request).then(function (response) {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      });
    })
  );
});
}
