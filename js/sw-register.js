// Extrait d'index.html (V2.191.0) : plus aucun script inline, pour une CSP stricte
// (script-src 'self'). Chargé de façon synchrone, à la même place qu'avant.
if ("serviceWorker" in navigator) {
  // V3.0 Phase 0.7 (D1) — Bannière de mise à jour NON intrusive.
  // Avant : le SW faisait skipWaiting() → l'app pouvait se faire remplacer en
  // pleine session (dangereux pour la refonte V3). Maintenant : quand une
  // nouvelle version est prête mais "en attente", on affiche une bannière et
  // c'est l'UTILISATEUR qui déclenche le rechargement. On ne purge JAMAIS les
  // données locales (localStorage / IndexedDB).
  var swReloading = false;
  function showUpdateBanner(waitingWorker) {
    if (document.getElementById("sw-update-banner")) return; // déjà affichée
    var bar = document.createElement("div");
    bar.id = "sw-update-banner";
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483647;" +
      "background:#0f766e;color:#fff;padding:10px 14px;display:flex;gap:12px;" +
      "align-items:center;justify-content:center;font:14px/1.4 system-ui,sans-serif;" +
      "box-shadow:0 -2px 12px rgba(0,0,0,.25)";
    var txt = document.createElement("span");
    txt.textContent = "Une nouvelle version est disponible.";
    var btn = document.createElement("button");
    btn.textContent = "Recharger";
    btn.style.cssText = "background:#fff;color:#0f766e;border:0;border-radius:6px;" +
      "padding:6px 14px;font-weight:600;cursor:pointer";
    btn.onclick = function () {
      btn.disabled = true; btn.textContent = "Mise à jour…";
      if (waitingWorker) waitingWorker.postMessage({type: "SKIP_WAITING"});
    };
    var later = document.createElement("button");
    later.textContent = "Plus tard";
    later.style.cssText = "background:transparent;color:#fff;border:1px solid rgba(255,255,255,.5);" +
      "border-radius:6px;padding:6px 12px;cursor:pointer";
    later.onclick = function () { bar.remove(); };
    bar.appendChild(txt); bar.appendChild(btn); bar.appendChild(later);
    document.body.appendChild(bar);
  }
  // Quand le SW en attente s'active (après SKIP_WAITING), recharger une fois.
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (swReloading) return;
    swReloading = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then(reg => {
      console.log("[SW] enregistré, scope:", reg.scope);
      // Cas 1 : un worker est déjà en attente au chargement.
      if (reg.waiting && navigator.serviceWorker.controller) {
        showUpdateBanner(reg.waiting);
      }
      // Cas 2 : une mise à jour est trouvée pendant la session.
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          // installed + un controller existant = vraie mise à jour (pas 1re install).
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            showUpdateBanner(reg.waiting || nw);
          }
        });
      });
    }).catch(err => {
      console.warn("[SW] échec d'enregistrement:", err);
    });
  });
}
