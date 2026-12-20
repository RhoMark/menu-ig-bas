#!/usr/bin/env node
/**
 * test-household-crypto.mjs — Phase 2·L (S3)
 *
 * Vérifie le module `householdCrypto` (clé de foyer + fichier foyer chiffré)
 * EXTRAIT de index.html (bloc entre les marqueurs @@household-crypto), donc
 * le vrai code, pas une copie. WebCrypto natif de Node ≥ 20.
 *
 * Scénario « 2 appareils » : A crée la clé, l'encode en QR et en code de
 * secours ; B la décode et ouvre le blob scellé par A → contenu identique.
 * Cas d'échec : mauvaise clé, blob altéré, blob recollé sur un autre foyer,
 * faute de frappe dans le code, QR étranger. Aucun prénom en clair dans le blob.
 *
 * Usage : node scripts/test-household-crypto.mjs   (exit 0 = OK, 1 = échec)
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// V2.191.0 — code de l'app dans src/app.jsx (index.html ne garde que les données).
const src = readFileSync(join(ROOT, "index.html"), "utf8") + "\n" + readFileSync(join(ROOT, "src/app.jsx"), "utf8");
const m = src.match(/\/\/ @@household-crypto:start\n([\s\S]*?)\/\/ @@household-crypto:end/);
if (!m) { console.error("❌ Bloc @@household-crypto introuvable dans index.html"); process.exit(1); }
const hc = new Function(`${m[1]}\nreturn householdCrypto;`)();

const household = {
  id: "h_test",
  members: [
    {id: 1, name: "Zéphyrine", birthYear: 1985, allergies: ["peanut"], healthProfile: "sopk"},
    {id: 2, name: "Barnabé", birthYear: 2011, allergies: [], healthProfile: "healthy"},
  ],
  menus: {"2026-10-19": {mon: {dinner: "d428"}}},
  ratings: {d428: {1: 5, 2: 4}},
  syncMeta: {hid: null, founderMemberId: 1},
};

let ok = 0;
async function check(label, fn) {
  try { await fn(); ok++; console.log(`✅ ${label}`); }
  catch (e) { console.error(`❌ ${label} — ${e.message}`); process.exitCode = 1; }
}
async function rejects(fn, code) {
  try { await fn(); } catch (e) { assert.equal(e.code, code, `code attendu ${code}, obtenu ${e.code}`); return; }
  throw new Error(`aurait dû échouer (${code})`);
}

// Appareil A (fondateur)
const hid = hc.newHid();
const keyA = hc.newKey();
const env = await hc.seal(household, hid, keyA);
const invite = hc.inviteString(hid, keyA);
const code = await hc.recoveryCode(keyA);

await check("hid opaque (hh_ + 22 caractères)", () => assert.match(hid, /^hh_[A-Za-z0-9_-]{22}$/));
await check("aucun prénom / allergie en clair dans le blob", () => {
  const s = JSON.stringify(env);
  for (const w of ["Zéphyrine", "Barnabé", "peanut", "sopk", "d428"]) assert.ok(!s.includes(w), w);
});
await check("B rejoint par QR → contenu identique", async () => {
  const {hid: h, rawKey} = hc.parseInvite(invite);
  assert.equal(h, hid);
  assert.deepEqual(await hc.open(env, rawKey), household);
});
await check("B rejoint par code de secours → contenu identique", async () => {
  assert.match(code, /^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/);
  assert.deepEqual(await hc.open(env, await hc.parseRecoveryCode(code)), household);
});
await check("code saisi en minuscules, sans tirets, O/0 confondus → accepté", async () => {
  const sloppy = code.replace(/-/g, " ").toLowerCase().replace(/0/g, "o");
  assert.deepEqual(await hc.open(env, await hc.parseRecoveryCode(sloppy)), household);
});
await check("faute de frappe dans le code → CODE_TYPO (avant déchiffrement)", async () => {
  const chars = code.split("");
  const i = chars.findIndex(c => c !== "-");
  chars[i] = chars[i] === "A" ? "B" : "A";
  await rejects(() => hc.parseRecoveryCode(chars.join("")), "CODE_TYPO");
});
await check("code tronqué → CODE_INVALID", () => rejects(() => hc.parseRecoveryCode(code.slice(0, 20)), "CODE_INVALID"));
await check("mauvaise clé → WRONG_KEY", () => rejects(() => hc.open(env, hc.newKey()), "WRONG_KEY"));
await check("blob altéré → WRONG_KEY", async () => {
  const ct = hc.fromB64url(env.ct); ct[5] ^= 1;
  await rejects(() => hc.open({...env, ct: hc.toB64url(ct)}, keyA), "WRONG_KEY");
});
await check("blob recollé sur un autre foyer (hid ≠ AAD) → WRONG_KEY", () =>
  rejects(() => hc.open({...env, hid: hc.newHid()}, keyA), "WRONG_KEY"));
await check("fichier étranger → FORMAT", () => rejects(() => hc.open({schema: "menu-ig-bas-export"}, keyA), "FORMAT"));
await check("QR étranger → INVITE_INVALID", () => rejects(() => hc.parseInvite("https://exemple.fr"), "INVITE_INVALID"));
await check("QR tronqué → INVITE_INVALID", () => rejects(() => hc.parseInvite(invite.slice(0, 40)), "INVITE_INVALID"));
await check("2 scellements du même foyer → IV différents", async () => {
  const env2 = await hc.seal(household, hid, keyA);
  assert.notEqual(env2.iv, env.iv);
});

// ── S5 — époque dans l'AAD ──
await check("époque 2 : ouverture OK ; époque falsifiée → WRONG_KEY", async () => {
  const e2 = await hc.seal(household, hid, keyA, 2);
  assert.equal(e2.epoch, 2);
  assert.deepEqual(await hc.open(e2, keyA), household);
  await rejects(() => hc.open({...e2, epoch: 1}, keyA), "WRONG_KEY");
  await rejects(() => hc.open({...e2, epoch: undefined}, keyA), "WRONG_KEY");
});

// ── S5 — emballage de clé (rotation) ──
const ecdh = () => crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
const pubB64 = async kp => hc.toB64url(new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)));
await check("rotation : l'admin emballe la nouvelle clé, B la déballe", async () => {
  const admin = await ecdh(), devB = await ecdh();
  const k2 = hc.newKey();
  const wrap = await hc.wrapKey(admin.privateKey, await pubB64(devB), k2, hid, 1, "devB");
  assert.deepEqual(await hc.unwrapKey(devB.privateKey, await pubB64(admin), wrap, hid, 1, "devB"), k2);
});
await check("rotation : un autre appareil (ou mauvais contexte) ne peut pas déballer", async () => {
  const admin = await ecdh(), devB = await ecdh(), devC = await ecdh();
  const wrap = await hc.wrapKey(admin.privateKey, await pubB64(devB), hc.newKey(), hid, 1, "devB");
  const adminPub = await pubB64(admin);
  await rejects(() => hc.unwrapKey(devC.privateKey, adminPub, wrap, hid, 1, "devB"), "UNWRAP_FAILED");
  await rejects(() => hc.unwrapKey(devB.privateKey, adminPub, wrap, hid, 2, "devB"), "UNWRAP_FAILED");
});

// ── S5 — fusion 3 voies ──
const M = (b, l, r) => hc.mergeHousehold(b, l, r);
const fam = (allergiesA, extra = {}) => ({members: [{id: 1, name: "Zéphyrine", allergies: allergiesA}, {id: 2, name: "Barnabé", allergies: []}], favorites: ["a"], menus: {w1: {mon: "x"}}, ...extra});
await check("fusion : favoris ajoutés des deux côtés → tous gardés", () => {
  const {merged} = M(fam([]), fam([], {favorites: ["a", "b"]}), fam([], {favorites: ["a", "c"]}));
  assert.deepEqual(merged.favorites, ["a", "b", "c"]);
});
await check("fusion : allergie ajoutée sur 2 appareils pour 2 membres → les deux gardées", () => {
  const l = fam(["peanuts"]); const r = fam([]); r.members[1].allergies = ["gluten"];
  const {merged, conflicts} = M(fam([]), l, r);
  assert.deepEqual(merged.members[0].allergies, ["peanuts"]);
  assert.deepEqual(merged.members[1].allergies, ["gluten"]);
  assert.equal(conflicts.length, 0);
});
await check("fusion : suppression d'allergie par l'admin + ajout ailleurs → suppression respectée", () => {
  const {merged} = M(fam(["peanuts"]), fam([]), fam(["peanuts", "fish"]));
  assert.deepEqual(merged.members[0].allergies, ["fish"]);
});
await check("fusion : semaine ajoutée ici + semaine modifiée là-bas → les deux", () => {
  const l = fam([], {menus: {w1: {mon: "x"}, w2: {tue: "y"}}});
  const r = fam([], {menus: {w1: {mon: "z"}}});
  assert.deepEqual(M(fam([]), l, r).merged.menus, {w1: {mon: "z"}, w2: {tue: "y"}});
});
await check("fusion : membre retiré à distance, non modifié ici → retiré", () => {
  const r = fam([]); r.members = [r.members[0]];
  assert.equal(M(fam([]), fam([]), r).merged.members.length, 1);
});
await check("fusion : membre retiré à distance mais modifié ici → conservé", () => {
  const l = fam([]); l.members[1].allergies = ["eggs"];
  const r = fam([]); r.members = [r.members[0]];
  const {merged} = M(fam([]), l, r);
  assert.deepEqual(merged.members.find(m => m.id === 2)?.allergies, ["eggs"]);
});
await check("fusion : même champ modifié des deux côtés → local gagne + conflit compté", () => {
  const l = fam([]); l.members[0].name = "Zéph";
  const r = fam([]); r.members[0].name = "Zézé";
  const {merged, conflicts} = M(fam([]), l, r);
  assert.equal(merged.members[0].name, "Zéph"); assert.equal(conflicts.length, 1);
});
await check("fusion : sans base (1re synchro) → le foyer partagé fait foi ; sans distant → local", () => {
  assert.equal(M(null, fam(["x"]), fam([])).merged.members[0].allergies.length, 0);
  assert.equal(M(null, fam(["x"]), null).merged.members[0].allergies[0], "x");
});

// Import d'une sauvegarde sur un appareil relié (bug V2.113.1 : l'import effaçait le lien)
const v2 = (house, device) => ({schema: 2, session: {activeHouseholdId: "h1", activeUserId: "u1"},
  users: {u1: {id: "u1", householdId: "h1", ...(device ? {device} : {})}}, households: {h1: {id: "h1", ...house}}});
const link = {hid: "hh_x", founderMemberId: 1};
const devSrv = {deviceId: "dev1", mode: "personal", boundMemberId: 1, server: {hid: "hh_x", approved: true, version: 7}};
await check("import : lien de foyer (syncMeta + appareil/serveur) conservé", () => {
  const cur = v2({syncMeta: link, ...fam(["peanuts"])}, devSrv);
  const imp = v2({...fam(["peanuts"]), menus: {w9: {mon: "b1"}}});
  const out = hc.keepLinkOnImport(cur, imp);
  assert.deepEqual(out.households.h1.syncMeta, link);
  assert.deepEqual(out.users.u1.device, devSrv);
  assert.deepEqual(out.households.h1.menus, {w9: {mon: "b1"}});
  assert.equal(imp.households.h1.syncMeta, undefined); // entrée non modifiée
});
await check("import : une allergie connue n'est jamais retirée par l'import", () => {
  const cur = v2({syncMeta: link, ...fam(["peanuts", "fish"])}, devSrv);
  const out = hc.keepLinkOnImport(cur, v2(fam(["gluten"])));
  assert.deepEqual(out.households.h1.members[0].allergies, ["gluten", "peanuts", "fish"]);
});
await check("import : appareil non relié → import inchangé", () => {
  const imp = v2(fam(["gluten"]));
  assert.equal(hc.keepLinkOnImport(v2(fam(["peanuts"])), imp), imp);
});

// ── S6 — PIN de membre ──
await check("PIN : haché (jamais en clair), bon PIN accepté, mauvais refusé", async () => {
  const rec = await hc.hashPin("4821");
  assert.ok(!JSON.stringify(rec).includes("4821"));
  assert.equal(await hc.checkPin("4821", rec), true);
  assert.equal(await hc.checkPin("4822", rec), false);
  assert.equal(await hc.checkPin("", rec), false);
  assert.equal(await hc.checkPin("4821", null), false);
  const rec2 = await hc.hashPin("4821");
  assert.notEqual(rec.hash, rec2.hash); // sel aléatoire
});
await check("PIN : moins de 4 chiffres ou lettres → refusé à la création", async () => {
  await rejects(() => hc.hashPin("123"), "PIN_INVALID");
  await rejects(() => hc.hashPin("12ab"), "PIN_INVALID");
  await rejects(() => hc.hashPin("1234567"), "PIN_INVALID");
});

// ── S6 — INV-3 : garde-fou avant envoi (appareil sans droits admin) ──
const ref6 = {id: "h1", members: [
  {id: 1, name: "Maman", allergies: ["peanuts"], healthProfile: "sopk", role: "admin"},
  {id: 2, name: "Léa", allergies: [], healthProfile: "healthy"},
], preferences: {globalAllergies: ["sesame"]}, syncMeta: {hid: "hh_x", founderMemberId: 1}, ratings: {}};
const clone = o => JSON.parse(JSON.stringify(o));
await check("garde-fou : rien de sensible changé → foyer inchangé (même objet)", () => {
  const cand = clone(ref6); cand.ratings = {d1: {2: 5}}; cand.members[1].likes = ["fraise"];
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.equal(g.refused, 0); assert.equal(g.house, cand);
});
await check("garde-fou : allergie retirée par un membre → remise ; ajout gardé", () => {
  const cand = clone(ref6); cand.members[0].allergies = []; cand.members[1].allergies = ["gluten"];
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.equal(g.refused, 1);
  assert.deepEqual(g.house.members[0].allergies, ["peanuts"]);
  assert.deepEqual(g.house.members[1].allergies, ["gluten"]);
});
await check("garde-fou : profil santé, rôle (auto-promotion), fondateur → remis", () => {
  const cand = clone(ref6); cand.members[0].healthProfile = "healthy"; cand.members[1].role = "coadmin";
  cand.syncMeta.founderMemberId = 2;
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.equal(g.refused, 3);
  assert.equal(g.house.members[0].healthProfile, "sopk");
  assert.equal("role" in g.house.members[1], false);
  assert.equal(g.house.syncMeta.founderMemberId, 1);
});
await check("garde-fou : membre supprimé → remis ; membre ajouté → écarté", () => {
  const cand = clone(ref6); cand.members = [cand.members[1], {id: 3, name: "Intrus", allergies: []}];
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.equal(g.refused, 2);
  assert.deepEqual(g.house.members.map(m => m.id), [1, 2]);
  assert.deepEqual(g.house.members[0], ref6.members[0]);
});
await check("garde-fou : allergie commune retirée → remise", () => {
  const cand = clone(ref6); cand.preferences.globalAllergies = [];
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.deepEqual(g.house.preferences.globalAllergies, ["sesame"]);
});
await check("garde-fou : PIN — le membre change le sien, pas celui d'un autre", async () => {
  const pin = await hc.hashPin("1111");
  const cand = clone(ref6); cand.members[1].pin = pin; cand.members[0].pin = pin;
  const g = hc.guardSecurity(ref6, cand, 2);
  assert.equal(g.refused, 1);
  assert.deepEqual(g.house.members[1].pin, pin);
  assert.equal("pin" in g.house.members[0], false);
});
await check("garde-fou + fusion : une suppression d'allergie faite par l'ADMIN (serveur) n'est pas annulée", () => {
  // L'admin a retiré l'allergie (version serveur) ; le membre n'a touché qu'à une note.
  const remote = clone(ref6); remote.members[0].allergies = [];
  const local = clone(ref6); local.ratings = {d1: {2: 4}};
  const {merged} = hc.mergeHousehold(ref6, local, remote);
  const g = hc.guardSecurity(remote, merged, 2);
  assert.equal(g.refused, 0);
  assert.deepEqual(g.house.members[0].allergies, []);
  assert.deepEqual(g.house.ratings, {d1: {2: 4}});
});

await check("fusion « Cuisiné » : deux appareils marquent deux repas différents → les deux gardés", () => {
  const base = {id: "h1", menus: {w1: {mon: {lunch: "l1"}, tue: {dinner: "d2"}}}};
  const a = clone(base); a.menus.w1.mon.cooked = {"lunch:l1": {at: "2026-10-27T12:30:00.000Z", by: 1}};
  const b = clone(base); b.menus.w1.tue.cooked = {"dinner:d2": {at: "2026-10-28T19:40:00.000Z", by: 2}};
  const {merged, conflicts} = hc.mergeHousehold(base, a, b);
  assert.equal(conflicts.length, 0);
  assert.equal(merged.menus.w1.mon.cooked["lunch:l1"].by, 1);
  assert.equal(merged.menus.w1.tue.cooked["dinner:d2"].by, 2);
});

console.log("━".repeat(28));
// ── C1.5 — Phrase de secours (BIP-39 français) ──
await check("secours : liste de 2048 mots, uniques sans accents et par 4 lettres", () => {
  const plain = w => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  assert.equal(hc.RECOVERY_WORDS.length, 2048);
  assert.equal(new Set(hc.RECOVERY_WORDS.map(plain)).size, 2048);
  assert.equal(new Set(hc.RECOVERY_WORDS.map(w => plain(w).slice(0, 4))).size, 2048);
});
await check("secours : vecteur BIP-39 (entropie nulle → abaisser ×11 + abeille)", async () => {
  const w = await hc.phraseFromEntropy(new Uint8Array(16));
  assert.deepEqual(w, [...Array(11).fill("abaisser"), "abeille"]);
});
await check("secours : aller-retour, saisie sans accents / en majuscules / 4 lettres / numérotée", async () => {
  for (let i = 0; i < 20; i++) {
    const {words, entropy} = await hc.newRecoveryPhrase();
    assert.equal(words.length, 12);
    assert.deepEqual(await hc.parseRecoveryPhrase(words.join(" ")), entropy);
    const sloppy = words.map((w, j) => `${j + 1}. ` + (j % 2 ? w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase() : w.slice(0, 4))).join(", ");
    assert.deepEqual(await hc.parseRecoveryPhrase(sloppy), entropy);
  }
});
await check("secours : 11 mots, mot inconnu, mots inversés → erreurs claires", async () => {
  const {words} = await hc.newRecoveryPhrase();
  await assert.rejects(() => hc.parseRecoveryPhrase(words.slice(0, 11).join(" ")), e => e.code === "PHRASE_COUNT");
  await assert.rejects(() => hc.parseRecoveryPhrase([...words.slice(0, 11), "zzzz"].join(" ")), e => e.code === "PHRASE_WORD" && /n° 12/.test(e.message));
  let typo = 0;
  for (let i = 0; i < 10; i++) {
    const w = (await hc.newRecoveryPhrase()).words;
    if (w[0] === w[1]) continue;
    try { await hc.parseRecoveryPhrase([w[1], w[0], ...w.slice(2)].join(" ")); } catch (e) { if (e.code === "PHRASE_TYPO") typo++; }
  }
  assert.ok(typo >= 7, `inversions détectées : ${typo}/10`); // contrôle 4 bits : ~94 % des erreurs détectées
});
await check("secours : clés dérivées stables et indépendantes ; emballage lié au foyer et à l'époque", async () => {
  const {entropy} = await hc.newRecoveryPhrase();
  const a = await hc.recoveryKeys(entropy), b = await hc.recoveryKeys(entropy);
  assert.equal(a.rid, b.rid); assert.equal(a.auth, b.auth); assert.deepEqual(a.kek, b.kek);
  assert.notEqual(a.rid, a.auth);
  const key = hc.newKey(), hid = hc.newHid();
  const w = await hc.wrapRecovery(a.kek, key, hid, 2);
  assert.deepEqual(await hc.unwrapRecovery(a.kek, w, hid, 2), key);
  await assert.rejects(() => hc.unwrapRecovery(a.kek, w, hid, 1));
  await assert.rejects(() => hc.unwrapRecovery(a.kek, w, hc.newHid(), 2));
});

// ── D6.6 — Sceau de sécurité signé par un appareil admin (INV-3 à la réception) ──
async function newDev() {
  const kp = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, false, ["sign", "verify"]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  return {kp, pub: hc.toB64url(raw), id: await hc.deviceIdOf(raw)};
}
const H = () => JSON.parse(JSON.stringify({
  members: [{id: 1, name: "Papa", allergies: [], role: "admin"}, {id: 2, name: "Fils", allergies: ["peanuts", "fish"], healthProfile: "t1d", pin: {v: 1, hash: "x"}}],
  preferences: {globalAllergies: ["sesame"]}, syncMeta: {hid: "hh_t", founderMemberId: 1}, menus: {w: {mon: "d1"}},
}));
const ADMIN = await newDev(), MEMBER = await newDev();
const admins = new Set([ADMIN.id]);

await check("sceau : signé par un admin → valide ; par un non-admin ou modifié → invalide", async () => {
  const s = await hc.signSecurity(H(), ADMIN);
  assert.equal(await hc.verifySecurity(s, admins), true);
  assert.equal(await hc.verifySecurity(await hc.signSecurity(H(), MEMBER), admins), false);
  const forged = {...s, proj: {...s.proj, members: s.proj.members.map(m => ({...m, allergies: []}))}};
  assert.equal(await hc.verifySecurity(forged, admins), false);
  const swapped = {...(await hc.signSecurity(H(), MEMBER)), deviceId: ADMIN.id};
  assert.equal(await hc.verifySecurity(swapped, admins), false); // clé publique ≠ appareil admin
});
await check("réception : allergie retirée sans sceau admin → remise ; ajout d'allergie → gardé ; menus intacts", async () => {
  const stamp = await hc.signSecurity(H(), ADMIN);
  const evil = H();
  evil.members[1].allergies = ["fish", "milk"]; // retire peanuts, ajoute milk
  evil.preferences.globalAllergies = [];
  evil.members[1].healthProfile = "healthy";
  evil.menus.w.mon = "d2";
  const {house, refused} = hc.enforceSecurity(stamp, evil, H());
  assert.ok(refused >= 3);
  assert.deepEqual([...house.members[1].allergies].sort(), ["fish", "milk", "peanuts"]);
  assert.deepEqual(house.preferences.globalAllergies, ["sesame"]);
  assert.equal(house.members[1].healthProfile, "t1d");
  assert.equal(house.menus.w.mon, "d2");
  assert.deepEqual(house.members[1].pin, {v: 1, hash: "x"}); // PIN non couvert
});
await check("réception : membre retiré → remis complet ; membre ajouté sans sceau → écarté ; rôle/fondateur remis", async () => {
  const stamp = await hc.signSecurity(H(), ADMIN);
  const evil = H();
  evil.members = [{...evil.members[0], role: "member"}, {id: 3, name: "Intrus", allergies: []}];
  evil.syncMeta.founderMemberId = 3;
  const {house} = hc.enforceSecurity(stamp, evil, H());
  assert.deepEqual(house.members.map(m => m.id), [1, 2]);
  assert.equal(house.members[1].name, "Fils");
  assert.equal(house.members[0].role, "admin");
  assert.equal(house.syncMeta.founderMemberId, 1);
});
await check("réception : retrait d'allergie signé par l'admin → accepté, et signalé par lostAllergies", async () => {
  const after = H(); after.members[1].allergies = ["fish"];
  const stamp = await hc.signSecurity(after, ADMIN, await hc.signSecurity(H(), ADMIN));
  assert.equal(stamp.n, 2);
  const {house, refused} = hc.enforceSecurity(stamp, after, H());
  assert.equal(refused, 0);
  assert.deepEqual(house.members[1].allergies, ["fish"]);
  assert.deepEqual(hc.lostAllergies(H(), house), [{member: "Fils", allergy: "peanuts"}]);
  assert.equal(hc.sameProjection(after, stamp), true);
  assert.equal(hc.sameProjection(H(), stamp), false);
});
await check("sceau le plus récent : n puis date", async () => {
  const a = {n: 2, at: 1}, b = {n: 1, at: 9};
  assert.equal(hc.newerStamp(a, b), a); assert.equal(hc.newerStamp(null, b), b); assert.equal(hc.newerStamp(null, null), null);
});

if (process.exitCode) { console.error("❌ householdCrypto : échec"); process.exit(1); }
console.log(`✅ householdCrypto : ${ok} vérifications OK`);
