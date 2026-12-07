/* Ivory Caisse — mise en cache hors-ligne avec mises à jour fiables. */
const CACHE = "ivory-caisse-v12";
const APP_SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

/* Dernière page d'accueil saine en cache. "./" (préchargé à l'installation) sert de
   secours si "./index.html" a été abîmé par une panne survenue avant ce correctif. */
function cachedShell() {
  return caches.match("./index.html").then((hit) =>
    hit && hit.ok ? hit : caches.match("./").then((root) => (root && root.ok ? root : undefined))
  );
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  /* API (paiement…) : toujours le réseau, jamais le cache */
  const path = new URL(event.request.url).pathname;
  if (path.startsWith("/api/")) return;
  /* Liens courts de téléchargement : redirection directe, hors cache */
  if (path === "/apk" || path === "/android" || path === "/telecharger" || path.endsWith(".apk") || path.startsWith("/stats") || path === "/compteur") return;

  // Navigation : réseau d'abord pour obtenir les mises à jour, cache en secours.
  // Une réponse d'erreur (503 du serveur, 404…) n'est JAMAIS mise en cache et ne remplace
  // jamais la caisse : on sert la dernière version saine. Sans ça, une panne serveur
  // affichait la page d'erreur ET écrasait l'index hors-ligne de la cliente.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
            return response;
          }
          return cachedShell().then((shell) => shell || response);
        })
        .catch(() => cachedShell())
    );
    return;
  }

  // Fichiers statiques : cache d'abord pour une ouverture instantanée hors-ligne.
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ||
        fetch(event.request).then((response) => {
          if (response.ok && new URL(event.request.url).origin === self.location.origin) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
    )
  );
});
