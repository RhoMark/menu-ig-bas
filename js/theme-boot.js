// Extrait d'index.html (V2.191.0) : plus aucun script inline, pour une CSP stricte
// (script-src 'self'). Chargé de façon synchrone, à la même place qu'avant.
// V2.16.0 — Mode sombre/clair via classe `dark` sur <html>
// Configuration Tailwind : mode `class` (toggle manuel) configuré dans
// tailwind.config.js, pas besoin de tailwind.config inline (V2.87.0+).
// Application immédiate du thème AVANT le mount React pour éviter le FOUC
// (Flash of Unstyled Content : page blanche apparaît brièvement avant que
// React ne charge si on attendait l'init React pour appliquer la classe).
// Préférence stockée en localStorage, fallback sur prefers-color-scheme.
(function applyTheme() {
  try {
    var saved = localStorage.getItem('menu-ig-bas-theme'); // 'light' | 'dark' | null (auto)
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    var dark = saved === 'dark' || (!saved && prefersDark);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) { /* localStorage indispo : on reste en clair */ }
})();

// V3.0 Phase 0.7 (C1/C2) — Harnais shadow mode de la future interface V3.
// Le flag vit en localStorage ('menu-ig-bas-v3ui'), DÉFAUT OFF pour tous les
// installs existants → la refonte V3 (à venir) naîtra gated derrière ce flag,
// invisible aux beta testeurs. HedgeX peut l'activer pour son SEUL navigateur
// via ?ui=v3 (et revenir via ?ui=classic) pour dogfooder sur la prod réelle.
// Lu ici, AVANT React, pour être disponible dès le premier rendu.
// V2.135.0 — 3 états : 'on' (choisie), 'off' (classique CHOISIE : jamais
// rebasculée), absent (= défaut). V2.139.0 : V3_DEFAULT = true (bascule
// validée après pilote ?ui=default) ; ?ui=classic / ?ui=v3 fixent un choix.
(function resolveV3UI() {
  try {
    var KEY = 'menu-ig-bas-v3ui', PILOT = 'menu-ig-bas-v3-pilot';
    var V3_DEFAULT = true; // V2.139.0 : bascule validée par HedgeX, nouvelle interface pour tous
    var ui = new URLSearchParams(window.location.search).get('ui');
    if (ui === 'v3') localStorage.setItem(KEY, 'on');
    else if (ui === 'classic') localStorage.setItem(KEY, 'off');
    else if (ui === 'default') { localStorage.removeItem(KEY); localStorage.setItem(PILOT, 'on'); }
    var v = localStorage.getItem(KEY);
    var byDefault = v !== 'on' && v !== 'off' && (V3_DEFAULT || localStorage.getItem(PILOT) === 'on');
    window.__V3_UI = v === 'on' || byDefault;
    window.__V3_BY_DEFAULT = byDefault; // pour l'annonce unique « nouvelle interface par défaut »
    // Refonte design (1A) : fond, couleurs et polices de la marque via la
    // classe ui-v3 (tailwind-input.css). Sans elle, rien ne change.
    if (window.__V3_UI) document.documentElement.classList.add('ui-v3');
  } catch (e) { window.__V3_UI = false; }
})();

// Synchro du foyer (Phase 2·C, C5 — V2.170.0) : la carte « Synchroniser mes
// appareils » est visible pour tous, mais RIEN n'est envoyé tant que
// l'utilisateur ne crée ou ne rejoint pas un foyer (INV-4 : opt-in).
// Masquer la carte sur ce navigateur : ?sync=off ; la réafficher : ?sync=on.
// Pas de synchro sur l'ancienne adresse github.io (aucun serveur derrière, D5).
(function resolveSync() {
  try {
    var KEY = 'menu-ig-bas-synclab';
    // Nettoyage : une ponctuation collée par copier-coller (« ?sync=off, ») ne doit pas faire échouer.
    var s = (new URLSearchParams(window.location.search).get('sync') || '').replace(/[^a-z]/gi, '').toLowerCase();
    if (s === 'on' || s === 'lab') localStorage.setItem(KEY, 'on');
    else if (s === 'off') localStorage.setItem(KEY, 'off');
    window.__SYNC_ENABLED = localStorage.getItem(KEY) !== 'off' && location.hostname !== 'rhomark.github.io';
  } catch (e) { window.__SYNC_ENABLED = false; }
})();
