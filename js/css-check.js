// Extrait d'index.html (V2.191.0) : plus aucun script inline, pour une CSP stricte
// (script-src 'self'). Chargé de façon synchrone, à la même place qu'avant.
// V2.87.0 (issue #94) — Détecteur CSS Tailwind manquant : depuis cette
// version, Tailwind est bundlé localement (tailwind.css), plus de
// dépendance CDN. Le détecteur reste comme garde-fou ultime (cas où
// tailwind.css est introuvable, 404, ou corrompu dans le cache SW).
// Test : applique la classe `.hidden` et vérifie `display: none`.
window.addEventListener('load', function () {
  setTimeout(function () {
    try {
      var test = document.createElement('div');
      test.className = 'hidden';
      test.setAttribute('aria-hidden', 'true');
      document.body.appendChild(test);
      var ok = window.getComputedStyle(test).display === 'none';
      document.body.removeChild(test);
      if (ok) return;
      if (document.getElementById('tailwind-blocked-banner')) return;
      var b = document.createElement('div');
      b.id = 'tailwind-blocked-banner';
      b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#dc2626;color:white;padding:14px 18px;font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;box-shadow:0 2px 10px rgba(0,0,0,0.4);';
      b.innerHTML = "⚠ <strong>Le CSS de l'application n'a pas chargé.</strong><br>" +
        "Cause possible : <code style=\"background:rgba(255,255,255,0.2);padding:1px 5px;border-radius:3px;\">tailwind.css</code> introuvable (404) ou corrompu dans le cache. " +
        "<strong>Action :</strong> vide le cache (Outils développeur → Application → Effacer les données) puis recharge (Ctrl+Shift+R)." +
        " <button onclick=\"this.parentElement.remove()\" style=\"margin-left:12px;background:white;color:#dc2626;border:none;padding:5px 12px;border-radius:4px;cursor:pointer;font-weight:bold;font-family:inherit;font-size:13px;\">Fermer</button>";
      document.body.appendChild(b);
    } catch (e) { /* silencieux : si erreur DOM, on ne fait rien */ }
  }, 1500);
});
