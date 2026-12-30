// Espace vendeur sans internet (portée : /vendeur). Le cache est rempli par
// installOffline() dans src/lib/repStore.ts ; ici on ne fait que le servir.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const cached = (key) => caches.open("vendeur").then((c) => c.match(key));

async function page(request) {
  const network = fetch(request);
  network.catch(() => {});
  try {
    // Réseau trop lent : la version du téléphone s'ouvre après 3 secondes.
    const res = await Promise.race([network, new Promise((_, no) => setTimeout(() => no(new Error("slow")), 3000))]);
    if (res.ok || res.type === "opaqueredirect") return res;
    return (await cached("/vendeur")) ?? res;
  } catch {
    return (await cached("/vendeur")) ?? network;
  }
}

async function file(request) {
  const hit = await cached(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open("vendeur")).put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (e.request.mode === "navigate") {
    if (url.pathname === "/vendeur") e.respondWith(page(e.request));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname === "/logo-maakoulat.jpeg") {
    e.respondWith(file(e.request)); // noms de fichiers uniques par version : jamais périmés
  }
});
