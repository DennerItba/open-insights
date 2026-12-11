// Service Worker — WDTECH Fiscal Manager (PWA)
// Política estrita de segurança: NUNCA faz cache de /api/*, credenciais ou dados fiscais sensíveis.
const CACHE_NAME = "wdtech-fiscal-shell-v3";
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
      .then((cache) => cache.addAll(STATIC_ASSETS))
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
  const url = new URL(event.request.url);
  // Jamais interceptar ou cachear requisições de API ou métodos de escrita
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) {
    return;
  }
  // Cache-first apenas para assets estáticos de identidade visual e manifesto
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request)),
    );
    return;
  }
  // Demais rotas: network-first sem persistir dados sensíveis em cache
  event.respondWith(fetch(event.request));
});
