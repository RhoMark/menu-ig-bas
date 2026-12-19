#!/usr/bin/env node
/**
 * Métadonnées des foyers de la synchro, pour le tableau de bord.
 * Lancé par stats.mjs sous l'utilisateur mijoterie-sync, base en LECTURE SEULE.
 *
 * N'écrit sur la sortie standard que des métadonnées techniques : début de
 * l'identifiant aléatoire du foyer, dates, nombre d'appareils, taille du blob
 * chiffré. Aucun contenu : le serveur ne peut de toute façon rien lire.
 */
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.env.MIJOTERIE_SYNC_DB || "/var/lib/mijoterie-sync/sync.db", { readOnly: true });
const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name));

const liste = db.prepare("SELECT hid, created_at FROM households ORDER BY created_at").all().map(h => {
  const devs = db.prepare("SELECT approved, created_at, last_seen FROM devices WHERE hid = ?").all(h.hid);
  const blob = db.prepare("SELECT MAX(version) v, MAX(updated_at) maj, MAX(byte_size) o FROM blobs WHERE hid = ?").get(h.hid);
  const sec = tables.has("recovery") ? db.prepare("SELECT 1 FROM recovery WHERE hid = ?").get(h.hid) : null;
  const vus = devs.map(d => d.last_seen || d.created_at).filter(Boolean);
  return {
    id: h.hid.slice(0, 10),
    cree: h.created_at,
    appareils: devs.filter(d => d.approved).length,
    en_attente: devs.filter(d => !d.approved).length,
    dernier: vus.length ? Math.max(...vus) : h.created_at,
    secours: !!sec,
    versions: blob?.v || 0,
    maj_blob: blob?.maj || null,
    octets: blob?.o || 0,
  };
});
process.stdout.write(JSON.stringify({ foyers: liste }));
