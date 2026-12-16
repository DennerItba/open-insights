// Service Worker — WDTECH Fiscal Manager (PWA)
// Política estrita de segurança: NUNCA faz cache de /api/*, credenciais ou dados fiscais sensíveis.
// Não intercepta navegações nem requisições cross-origin para evitar ERR_TOO_MANY_REDIRECTS em proxies/túneis.
const CACHE_NAME = "wdtech-fiscal-shell-v5";
const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/branding/wdtech-v2.ico",
  "/branding/wdtech-64-v2.png",
  "/branding/wdtech-logo-v2.png",
  "/branding/apple-touch-icon-v2.png",
  "/branding/wdtech-192-v3.png",
  "/branding/wdtech-512-v3.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.mode === "navigate") {
    return;
  }
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }
  // Cache-first exclusivamente para assets estáticos de identidade visual e manifesto
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request)),
    );
  }
});
