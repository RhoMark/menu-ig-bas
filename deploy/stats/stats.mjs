#!/usr/bin/env node
/**
 * Statistiques de La Mijoterie sur le VPS : des COMPTES, jamais des personnes.
 *
 * Lancé chaque heure (mijoterie-stats.timer), en root car il doit :
 *  1. lire puis VIDER les journaux d'accès de Caddy (déjà sans adresse IP,
 *     cf. snippet « journal » de deploy/lamijoterie.caddy). Une ligne de journal
 *     vit donc une heure au plus ; seuls des totaux par jour sont gardés ;
 *  2. lire les métadonnées des foyers de la synchro, via foyers.mjs lancé sous
 *     l'utilisateur mijoterie-sync (base ouverte en lecture seule).
 *
 * Sortie (lisible par la clé en lecture seule du tableau de bord) :
 *   /var/lib/mijoterie-stats/jours/AAAA-MM-JJ.json  totaux du jour (additifs)
 *   /var/lib/mijoterie-stats/foyers.json            état des foyers (sans contenu)
 *
 * Env : MIJOTERIE_STATS_DIR, MIJOTERIE_STATS_LOGS (dossier des journaux Caddy),
 *       MIJOTERIE_SYNC_DB, MIJOTERIE_SYNC_BACKUP_DIR, MIJOTERIE_SYNC_USER.
 * Test local : node stats.mjs --test <journal.json> <dossier-sortie>
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, truncateSync, renameSync, statfsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));
const TEST = process.argv[2] === "--test";
const OUT = TEST ? process.argv[4] : (process.env.MIJOTERIE_STATS_DIR || "/var/lib/mijoterie-stats");
const LOGS = process.env.MIJOTERIE_STATS_LOGS || "/var/log/caddy";
const JOURNAUX = TEST ? [process.argv[3]] : ["mijoterie-site.log", "mijoterie-app.log"].map(f => join(LOGS, f));

// ---------------------------------------------------------------- robots
// Moteurs de recherche et robots d'IA suivis à part (utile pour le SEO / GEO).
const ROBOTS = [
  ["Google", /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google/i],
  ["Bing", /bingbot|BingPreview|msnbot/i],
  ["DuckDuckGo", /DuckDuckBot|DuckAssistBot/i],
  ["Qwant", /Qwant/i],
  ["Apple", /Applebot/i],
  ["ChatGPT", /GPTBot|OAI-SearchBot|ChatGPT-User/i],
  ["Claude", /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i],
  ["Perplexity", /PerplexityBot|Perplexity-User/i],
  ["Mistral", /MistralAI/i],
  ["Meta", /meta-externalagent|facebookexternalhit|meta-externalfetcher/i],
  ["Common Crawl", /CCBot/i],
];
const IA = new Set(["ChatGPT", "Claude", "Perplexity", "Mistral", "Meta", "Common Crawl"]);
const AUTRE_ROBOT = /bot|crawl|spider|slurp|preview|fetch|curl|wget|python|go-http|headless|monitor|lighthouse|scan|httpclient|java\/|okhttp|axios|node-fetch|uptime/i;

function robot(ua) {
  if (!ua) return "Inconnu";
  for (const [nom, re] of ROBOTS) if (re.test(ua)) return nom;
  return AUTRE_ROBOT.test(ua) ? "Autres robots" : null;
}
const appareil = ua => /Mobi|Android|iPhone|iPod/i.test(ua) ? "mobile" : /iPad|Tablet/i.test(ua) ? "tablette" : "ordinateur";

const NOS_HOTES = /(^|\.)lamijoterie\.eu$/i;
function referent(h) {
  try {
    const host = new URL(h).hostname.replace(/^www\./, "").toLowerCase();
    return host && !NOS_HOTES.test(host) ? host.slice(0, 60) : null;
  } catch { return null; }
}

// Date du jour à Paris (les totaux sont par jour local).
const jourParis = ts => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date(ts * 1000));

const plus = (obj, k, n = 1) => { obj[k] = (obj[k] || 0) + n; };
const vide = () => ({
  site: { vues: 0, pages: {}, referents: {}, appareils: {}, robots: {}, introuvables: {}, erreurs: 0 },
  app: { ouvertures: 0, verifications_maj: 0, telechargements_catalogue: 0, manifeste: 0, appareils: {}, robots: {}, introuvables: {}, erreurs: 0 },
});

// ---------------------------------------------------------------- journaux
function compterLigne(jours, l) {
  let e; try { e = JSON.parse(l); } catch { return; }
  const r = e.request; if (!r || !e.ts) return;
  const host = (r.host || "").toLowerCase();
  const zone = host === "app.lamijoterie.eu" ? "app" : (host === "lamijoterie.eu" ? "site" : null);
  if (!zone) return;
  const j = (jours[jourParis(e.ts)] ||= vide());
  const z = j[zone];
  const ua = r.headers?.["User-Agent"]?.[0] || "";
  const path = (r.uri || "/").split("?")[0].slice(0, 120);
  const ok = e.status === 200 || e.status === 304;
  if (e.status >= 500) z.erreurs++;
  if (e.status === 404 && Object.keys(z.introuvables).length < 40) plus(z.introuvables, path);
  const bot = robot(ua);
  if (bot) { if (r.method === "GET" && ok) plus(z.robots, bot); return; }
  if (r.method !== "GET" || !ok) return;

  if (zone === "site") {
    if (path === "/" || path.endsWith(".html") || path.endsWith("/")) {
      z.vues++;
      plus(z.pages, path);
      plus(z.appareils, appareil(ua));
      const ref = referent(r.headers?.Referer?.[0]);
      if (ref) plus(z.referents, ref);
    }
  } else {
    if (path === "/" || path === "/index.html") { z.ouvertures++; plus(z.appareils, appareil(ua)); }
    else if (path === "/sw.js") z.verifications_maj++;
    else if (path === "/manifest.json") z.manifeste++;
    else if (path === "/data/recipes.js" && e.status === 200) z.telechargements_catalogue++;
  }
}

function fusionner(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "number") a[k] = (a[k] || 0) + v;
    else if (v && typeof v === "object") fusionner((a[k] ||= {}), v);
  }
  return a;
}

function traiterJournaux() {
  const jours = {};
  for (const f of JOURNAUX) {
    if (!existsSync(f)) continue;
    // Lire puis vider aussitôt : Caddy écrit en ajout, il continue sur le fichier vidé.
    const texte = readFileSync(f, "utf8");
    if (!TEST) truncateSync(f, 0);
    for (const l of texte.split("\n")) if (l) compterLigne(jours, l);
    // Anciens fichiers tournés par Caddy (taille) : comptés puis vidés aussi.
    if (!TEST) for (const g of readdirSync(dirname(f)).filter(n => n.startsWith(f.split("/").pop().replace(/\.log$/, "-")))) {
      const p = join(dirname(f), g);
      for (const l of readFileSync(p, "utf8").split("\n")) if (l) compterLigne(jours, l);
      truncateSync(p, 0);
    }
  }
  const dir = join(OUT, "jours");
  mkdirSync(dir, { recursive: true });
  for (const [jour, totaux] of Object.entries(jours)) {
    const p = join(dir, `${jour}.json`);
    const avant = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : { date: jour, ...vide() };
    const res = fusionner(avant, totaux);
    res.maj = new Date().toISOString();
    ecrire(p, res);
  }
  return Object.keys(jours);
}

function ecrire(p, obj) {
  writeFileSync(p + ".tmp", JSON.stringify(obj, null, 1), { mode: 0o644 });
  renameSync(p + ".tmp", p);
}

// ---------------------------------------------------------------- foyers
function foyers() {
  const user = process.env.MIJOTERIE_SYNC_USER || "mijoterie-sync";
  let uid, gid;
  try {
    const l = readFileSync("/etc/passwd", "utf8").split("\n").find(x => x.startsWith(user + ":"));
    [uid, gid] = l.split(":").slice(2, 4).map(Number);
  } catch { return { erreur: `utilisateur ${user} introuvable` }; }
  const out = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", join(ICI, "foyers.mjs")],
    { uid, gid, env: { MIJOTERIE_SYNC_DB: process.env.MIJOTERIE_SYNC_DB || "/var/lib/mijoterie-sync/sync.db" }, encoding: "utf8" });
  const res = JSON.parse(out);
  // Dernière sauvegarde de la base + disque.
  const bdir = process.env.MIJOTERIE_SYNC_BACKUP_DIR || "/var/lib/mijoterie-sync/backups";
  try {
    const f = readdirSync(bdir).filter(n => /^sync-.*\.db$/.test(n)).sort().pop();
    res.sauvegarde = f ? { fichier: f, date: statSync(join(bdir, f)).mtime.toISOString() } : null;
  } catch { res.sauvegarde = null; }
  try { const s = statfsSync("/"); res.disque = { total: s.blocks * s.bsize, libre: s.bavail * s.bsize }; } catch {}
  res.maj = new Date().toISOString();
  return res;
}

// ---------------------------------------------------------------- main
mkdirSync(OUT, { recursive: true, mode: 0o755 });
const touches = traiterJournaux();
if (!TEST) ecrire(join(OUT, "foyers.json"), foyers());
console.log(`[stats] jours mis à jour : ${touches.join(", ") || "aucun"}`);
