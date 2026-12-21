// E2E fenêtres natives <dialog> (V2.190.0) — Firefox headless piloté en WebDriver BiDi.
// Vérifie : confirmation maison (askConfirm) qui remplace window.confirm,
// Échap / bouton Annuler / bouton d'action, fiche recette en <dialog> modal,
// confirmation d'allergie médicale, lecteur de tuto vidéo.
// Les erreurs JS de la page (dont les violations de CSP) font échouer le test.
// Manuel (hors pre-commit, ~1 min) :
//   node scripts/e2e-dialogs.mjs "$PWD" <dossier-captures> [--csp]
// --csp : sert l'app avec la CSP stricte du VPS (snippet csp_app de deploy/lamijoterie.caddy).
import http from "node:http";
import { readFileSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { spawn } from "node:child_process";
const REPO = process.argv[2];
const SP = process.argv[3];
const WITH_CSP = process.argv.includes("--csp");
const CSP = (readFileSync(join(REPO, "deploy/lamijoterie.caddy"), "utf8")
  .match(/\(csp_app\)[\s\S]*?header Content-Security-Policy "([^"]+)"/) || [])[1];
if (WITH_CSP && !CSP) { console.error("❌ CSP de l'app introuvable dans deploy/lamijoterie.caddy"); process.exit(1); }

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".mp4": "video/mp4" };
const web = http.createServer((req, res) => {
  if (req.url === "/__blank") { res.writeHead(200, { "Content-Type": "text/html" }); res.end("<!doctype html><title>x</title>"); return; }
  const f = join(REPO, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!existsSync(f)) { res.writeHead(404); res.end(); return; }
  const h = { "Content-Type": TYPES[extname(f)] || "application/octet-stream" };
  if (WITH_CSP) h["Content-Security-Policy"] = CSP;
  res.writeHead(200, h); res.end(readFileSync(f));
});
await new Promise(r => web.listen(0, "127.0.0.1", r));
// E2E_ORIGIN=https://beta.lamijoterie.eu : même parcours sur l'app réellement servie
// (vraie CSP du VPS), dans un profil Firefox jetable, avec la famille fictive.
const ORIGIN = process.env.E2E_ORIGIN || `http://127.0.0.1:${web.address().port}`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const port = 9400 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(SP, "ffp-"));
// Profil neuf = page d'accueil de la distribution (fedoraproject.org sous Fedora) chargée en
// parallèle : ses erreurs de polices polluaient le relevé d'erreurs. On démarre sur about:blank.
writeFileSync(join(prof, "user.js"), [
  ["browser.startup.page", 0], ["browser.startup.homepage", "about:blank"],
  ["startup.homepage_welcome_url", ""], ["startup.homepage_welcome_url.additional", ""],
  ["browser.startup.homepage_override.mstone", "ignore"],
].map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n") + "\n");
const ff = spawn("firefox", ["--headless", "--no-remote", "--profile", prof, `--remote-debugging-port=${port}`, "--window-size=1100,1400"], { stdio: "ignore" });
let ws;
for (let i = 0; i < 60; i++) {
  try { ws = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((ok, ko) => { ws.onopen = ok; ws.onerror = ko; }); break; }
  catch { await sleep(500); }
}
let id = 0; const pend = new Map();
const pageErrors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === "log.entryAdded") {
    const p = m.params, t = p.text || "";
    // Erreurs JS + violations de CSP (« Content-Security-Policy » dans le texte).
    if (p.level === "error" && (p.type === "javascript" || /Content-Security-Policy|CSP/i.test(t))) pageErrors.push(t.slice(0, 300));
    else if (/Content-Security-Policy/i.test(t)) pageErrors.push(t.slice(0, 300));
  }
};
const cmd = (method, params) => new Promise((ok, ko) => { const i = ++id; pend.set(i, m => m.type === "error" ? ko(new Error(m.error + ": " + m.message)) : ok(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
await cmd("session.new", { capabilities: {} });
await cmd("session.subscribe", { events: ["log.entryAdded"] });
const ctx = (await cmd("browsingContext.getTree", {})).contexts[0].context;
const HELPERS = `
window.$btn = t => [...document.querySelectorAll("button")].find(b => b.textContent.trim().includes(t) || (b.getAttribute("aria-label") || "") === t);
window.$click = t => { const b = $btn(t); if (!b) throw new Error("bouton introuvable : " + t); b.click(); return true; };
window.$dlg = () => [...document.querySelectorAll("dialog.mj-modal")].filter(d => d.open);
window.$top = () => { const d = $dlg(); return d[d.length - 1] || null; };
`;
const ev = async expr => {
  const r = await cmd("script.evaluate", { expression: HELPERS + expr, target: { context: ctx }, awaitPromise: true });
  if (r.type === "exception") throw new Error("JS: " + JSON.stringify(r.exceptionDetails.text));
  return r.result?.value;
};
const nav = url => cmd("browsingContext.navigate", { context: ctx, url, wait: "complete" });
const shot = async name => { const r = await cmd("browsingContext.captureScreenshot", { context: ctx, origin: "viewport" }); writeFileSync(join(SP, name), Buffer.from(r.data, "base64")); };
const key = k => cmd("input.performActions", { context: ctx, actions: [{ type: "key", id: "kb", actions: [{ type: "keyDown", value: k }, { type: "keyUp", value: k }] }] });
const ESC = "";
async function waitFor(expr, label, ms = 20000) {
  for (let t = 0; t < ms; t += 300) { try { if (await ev(expr)) return; } catch {} await sleep(300); }
  await shot(`dialogs-echec-${label}.png`);
  throw new Error("timeout : " + label + " | " + (await ev("document.body.innerText.slice(0, 800)")));
}
const state = JSON.stringify({ schema: 2,
  users: { u1: { id: "u1", name: "Utilisateur", householdId: "h1", createdAt: "2026-01-01T00:00:00Z" } },
  households: { h1: { id: "h1", members: [
      { id: 1, name: "Zoé", birthYear: 1985, sex: "F", allergies: [], healthProfile: "healthy" },
      { id: 2, name: "Basile", birthYear: 1987, sex: "M", allergies: [], healthProfile: "healthy" }],
    preferences: { budgetWeekly: 150 }, menus: {}, ratings: {}, pantry: {}, manualItems: {}, journal: {}, favorites: [],
    settings: { onboarded: true, hasSeenTutorial: true, consentedAt: "2026-01-01T00:00:00Z" } } },
  session: { activeUserId: "u1", activeHouseholdId: "h1" } });

let ok = 0, ko = 0;
const check = async (label, expr) => {
  const v = await ev(expr).catch(e => "ERR " + e.message);
  if (v === true) { ok++; console.log("  ✅", label); } else { ko++; console.log("  ❌", label, "→", v); await shot(`dialogs-ko-${ok + ko}.png`); }
};
const navTo = async label => { await ev(`(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (b) { b.click(); return true; } const p = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Plus"); if (p) p.click(); return false; })()`); await sleep(400); await ev(`(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return true; })()`); };

try {
  // 1er chargement d'un profil neuf : localStorage peut lever SecurityError → on réessaie.
  for (let i = 0; ; i++) {
    await nav(ORIGIN + "/__blank");
    try { await ev(`localStorage.clear(); localStorage.setItem("menu-ig-bas-v2", ${JSON.stringify(state)}); true`); break; }
    catch (e) { if (i >= 3) throw e; await sleep(1000); }
  }
  await nav(ORIGIN + "/index.html");
  await waitFor(`document.body.innerText.includes("Planning")`, "boot", 60000);
  await waitFor(`!!navigator.serviceWorker.controller`, "sw", 30000);
  await sleep(2500);
  await waitFor(`document.body.innerText.includes("Planning")`, "boot2", 60000);
  console.log("• app démarrée" + (WITH_CSP ? " (avec la CSP du VPS)" : ""));

  // 1. Retirer un membre : confirmation maison, Annuler puis Échap puis Retirer.
  await navTo("Mon foyer");
  await waitFor(`!!$btn("Modifier Basile")`, "foyer");
  await ev(`$click("Modifier Basile")`);
  await waitFor(`!!$btn("Retirer Basile du foyer")`, "fiche");
  await ev(`$click("Retirer Basile du foyer")`);
  await waitFor(`!!$top()`, "confirm-ouvert");
  await check("confirmation = <dialog> modal", `$top().matches(":modal") && $top().innerText.includes("Retirer Basile du foyer ?")`);
  await check("bouton d'action explicite", `!!$btn("Retirer Basile") && $btn("Retirer Basile").closest("dialog") === $top()`);
  await check("focus sur Annuler (action sûre)", `document.activeElement && document.activeElement.textContent.trim() === "Annuler"`);
  await shot("dialogs-1-confirm.png");
  await ev(`[...$top().querySelectorAll("button")].find(b => b.textContent.trim() === "Annuler").click(); true`); await sleep(400);
  await check("Annuler ferme sans retirer", `$dlg().length === 0 && !!$btn("Retirer Basile du foyer")`);
  await ev(`$click("Retirer Basile du foyer")`);
  await waitFor(`!!$top()`, "confirm-2");
  await key(ESC); await sleep(400);
  await check("Échap ferme sans retirer", `$dlg().length === 0 && !!$btn("Retirer Basile du foyer")`);
  await ev(`$click("Retirer Basile du foyer")`);
  await waitFor(`!!$top()`, "confirm-3");
  await ev(`[...$top().querySelectorAll("button")].find(b => b.textContent.trim() === "Retirer Basile").click(); true`);
  await sleep(500);
  await check("« Retirer Basile » retire le membre", `$dlg().length === 0 && ![...document.querySelectorAll("button")].some(b => /Basile/.test(b.getAttribute("aria-label") || ""))`);

  // 2. Allergie médicale : la confirmation dédiée s'ouvre en <dialog>.
  await ev(`$click("Modifier Zoé")`);
  await waitFor(`[...document.querySelectorAll("button")].some(b => /Arachide/i.test(b.textContent))`, "allergies");
  await ev(`[...document.querySelectorAll("button")].find(b => /Arachide/i.test(b.textContent)).click(); true`);
  await waitFor(`!!$top()`, "allergie");
  await check("confirmation d'allergie = <dialog> modal", `$top().matches(":modal") && $top().innerText.includes("allergie médicale")`);
  await shot("dialogs-2-allergie.png");
  await ev(`$click("Oui, c'est une allergie médicale")`); await sleep(400);
  await check("allergie enregistrée, fenêtre fermée", `$dlg().length === 0`);

  // 3. Fiche recette : <dialog> modal, Échap ferme.
  await navTo("Planning");
  await sleep(600);
  for (const g of ["Générer automatiquement", "Générer mon premier menu"]) if (await ev(`!!$btn(${JSON.stringify(g)})`)) { await ev(`$click(${JSON.stringify(g)})`); break; }
  await waitFor(`!!document.querySelector("button.group.text-left, button.font-title")`, "menu", 30000).catch(() => {});
  await ev(`(() => { const ign = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Ignorer"); if (ign) ign.click(); return true; })()`);
  const opened = await ev(`(() => { const c = document.querySelector("button.group.text-left, button.font-title"); if (!c) return false; c.click(); return true; })()`);
  if (opened) {
    await waitFor(`!!$top()`, "recette");
    await check("fiche recette = <dialog> modal nommé", `$top().matches(":modal") && !!$top().getAttribute("aria-label")`);
    await shot("dialogs-3-recette.png");
    // Export PDF (html2pdf chargé à la demande) : doit marcher sous la CSP stricte.
    await ev(`$top().querySelector('[aria-label="Télécharger la recette en PDF"]').click(); true`);
    await waitFor(`typeof window.html2pdf === "function" && !document.body.innerText.includes("Génération du PDF en cours")`, "pdf", 40000);
    await check("export PDF de la fiche terminé", `typeof window.html2pdf === "function" && !!$top()`);
    await key(ESC); await sleep(400);
    await check("Échap ferme la fiche recette", `$dlg().length === 0`);
  } else { ko++; console.log("  ❌ aucune carte de recette trouvée sur le planning"); await shot("dialogs-ko-planning.png"); }

  // 4. Tuto vidéo : lecteur en <dialog>.
  await navTo("Tutos vidéo");
  await waitFor(`[...document.querySelectorAll("button")].some(b => (b.getAttribute("aria-label") || "").startsWith("Regarder le tuto"))`, "tutos");
  // V2.191.1 — lien sortant vers la chaîne YouTube : simple lien, jamais d'intégration.
  await check("liens YouTube + Instagram = simples liens sortants", `(() => { const ls = ["https://www.youtube.com/playlist?list=PLGKYgszAaszk", "https://www.instagram.com/lamijoterie.app/"].map(h => document.querySelector('a[href="' + h + '"]'));
    return (ls.every(a => a && a.rel.includes("noopener") && a.rel.includes("noreferrer")) && !document.querySelector('iframe, script[src*="youtube"], script[src*="instagram"]')) || "absent ou intégré"; })()`);
  await shot("dialogs-4-tutos.png");
  await ev(`[...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") || "").startsWith("Regarder le tuto")).click(); true`);
  await waitFor(`!!$top()`, "video");
  await check("lecteur vidéo = <dialog> modal", `$top().matches(":modal") && !!$top().querySelector("video, p")`);
  await key(ESC); await sleep(400);
  await check("Échap ferme le lecteur", `$dlg().length === 0`);

  await sleep(500);
  if (pageErrors.length === 0) { ok++; console.log("  ✅ aucune erreur JS ni violation de CSP"); }
  else { ko++; console.log("  ❌ erreurs dans la page (détail ci-dessous)"); }
} catch (e) {
  ko++; console.log("❌", e.message);
} finally {
  if (pageErrors.length) console.log("Erreurs de la page :\n - " + pageErrors.join("\n - "));
  try { await cmd("session.end", {}); } catch {}
  ff.kill(); web.close();
  console.log(ko ? `❌ ${ko} échec(s), ${ok} OK` : `✅ fenêtres natives : ${ok} vérifications OK`);
  process.exit(ko ? 1 : 0);
}
