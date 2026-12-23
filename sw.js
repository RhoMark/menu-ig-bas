// Service Worker — La Mijoterie
// -----------------------------
// Permet à l'app de fonctionner hors-ligne (et de se charger très vite en
// ligne) en mettant en cache index.html, le manifest, les icônes, et TOUTES
// les dépendances runtime (Tailwind, React, ReactDOM, Babel) — désormais
// servies localement (vendor/), plus aucune dépendance CDN (Phase 2·L / S0).
//
// Stratégies :
// - Navigation (HTML) → network-first : on essaie le réseau pour récupérer
//   une version à jour de l'app ; fallback cache si offline.
// - Assets statiques (icônes, manifest, JSON, vendor/) → cache-first : on sert
//   depuis le cache si présent (rapide), sinon on télécharge et on cache.
//
// Versioning du cache : bumper CACHE_VERSION à chaque release qui modifie
// les ressources critiques. Les anciens caches sont purgés à l'activation.

const CACHE_VERSION = "menu-ig-bas-v2.191.4";

const CRITICAL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./apple-touch-icon.png",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./icon-source.svg",
  // V2.87.0 (issue #94) — Tailwind CSS bundlé localement (était CDN avant).
  "./tailwind.css?v=2.191.4",
  // V3.0 Phase 2·L (S0) — React/ReactDOM/Babel vendorisés en local (étaient
  // sur cdnjs, en best-effort dans CDN_ASSETS). Désormais CRITIQUES : mis en
  // cache dès l'install → l'app boote 100% hors-ligne au 1er lancement, plus
  // aucune requête réseau externe.
  "./vendor/react.production.min.js",
  "./vendor/react-dom.production.min.js",
  // V2.191.0 — Code de l'app compilé à l'avance (plus de Babel dans le navigateur)
  // et anciens scripts inline sortis d'index.html (CSP stricte).
  "./js/sw-register.js?v=2.191.4",
  "./js/theme-boot.js?v=2.191.4",
  "./js/css-check.js?v=2.191.4",
  "./js/app.js?v=2.191.4",
  // V2.115.0 — Catalogue de recettes sorti d'index.html (limite 5 Mo).
  // V2.140.2 — URL versionnée (?v=, bumpée avec CACHE_VERSION) : une page à jour ne
  // peut plus recevoir le catalogue de l'ancienne version (bug « Sel, poivre » en V2.140.0).
  "./data/recipes.js?v=2.191.4",
  // Refonte design (1A) — polices auto-hébergées (OFL), utilisées par l'interface V3.
  "./vendor/fonts/nunito-latin-wght-normal.woff2",
  "./vendor/fonts/fraunces-latin-soft-normal.woff2",
  "./vendor/fonts/app-icons.woff2?h=24ce83b7", // ?h= empreinte du fichier (audit-emoji-icons.py)
];

// V3.0 Phase 2·L (S0) — Plus aucune dépendance CDN runtime. React/Babel/Tailwind
// sont tous servis localement. Bloc conservé vide pour documenter l'historique.
const CDN_ASSETS = [];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    // Critique : doit réussir, sinon le SW ne s'installe pas.
    // V2.140.2 — cache: "reload" : on contourne le cache HTTP du navigateur (GitHub Pages
    // garde les fichiers 10 min), sinon la nouvelle version pouvait stocker l'ancien catalogue.
    await cache.addAll(CRITICAL_ASSETS.map(u => new Request(u, {cache: "reload"})));
    // CDN : best effort, on log les échecs sans bloquer l'install
    // (request "no-cors" → opaque response, mais le browser peut quand même la
    // restituer aux <script src="..."> tant que c'est servi depuis le cache).
    await Promise.allSettled(CDN_ASSETS.map(async (url) => {
      try {
        const resp = await fetch(url, {mode: "no-cors"});
        await cache.put(url, resp);
      } catch (e) {
        console.warn("[sw] CDN cache miss:", url, e);
      }
    }));
    // V3.0 Phase 0.7 (D1) — PLUS de skipWaiting() automatique ici. Un swap
    // silencieux en pleine session est dangereux pour une refonte majeure
    // (perte du contexte d'édition, état React réinitialisé sans prévenir).
    // Le nouveau SW reste donc en "waiting" jusqu'à ce que la PAGE le décide :
    // elle affiche une bannière « Nouvelle version — Recharger » et n'envoie
    // SKIP_WAITING (ci-dessous) que sur action explicite de l'utilisateur.
  })());
});

// V3.0 Phase 0.7 (D1) — La page demande l'activation immédiate du SW en
// attente (clic sur « Recharger »). On NE touche JAMAIS localStorage /
// IndexedDB : skipWaiting ne fait qu'activer la nouvelle version du cache.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // V3.0 Phase 2·L (S4) — API du serveur de synchro maison : JAMAIS en cache
  // (réponses signées, propres à l'instant ; un cache servirait un vieux foyer).
  if (url.origin === self.location.origin && url.pathname.includes("/api/")) return;
  // V2.173.0 — Tutos vidéo : lecture en flux (Range/206), jamais mis en cache.
  if (url.origin === self.location.origin && url.pathname.includes("/assets/tutos/") && url.pathname.endsWith(".mp4")) return;

  // Navigation HTML → network-first (récupère les mises à jour, fallback offline).
  const isNavigation = req.mode === "navigate" ||
                       (req.destination === "document") ||
                       url.pathname.endsWith("/") ||
                       url.pathname.endsWith("index.html");
  if (isNavigation) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE_VERSION);
        cache.put(req, fresh.clone()).catch(() => {});
        return fresh;
      } catch (e) {
        const cached = await caches.match(req) || await caches.match("./index.html") || await caches.match("./");
        return cached || new Response("Hors-ligne et page non disponible en cache.", {status: 503});
      }
    })());
    return;
  }

  // Reste (assets, CDN) → cache-first.
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const isCrossOrigin = url.origin !== self.location.origin;
      const fresh = await fetch(req, isCrossOrigin ? {mode: "no-cors"} : undefined);
      // On cache si statut OK ou opaque (cross-origin no-cors).
      if (fresh && (fresh.ok || fresh.type === "opaque")) {
        const cache = await caches.open(CACHE_VERSION);
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch (e) {
      return new Response("", {status: 503, statusText: "Offline"});
    }
  })());
});
