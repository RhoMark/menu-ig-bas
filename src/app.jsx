// ============================================================================
// MENU IG BAS — V1
// App monofichier React. Stockage localStorage pour persistance basique.
// ============================================================================

const { useState, useEffect, useMemo, useReducer, useRef } = React;
// V2.115.0 — Catalogue chargé par <script src="data/recipes.js"> (cf. tête du fichier).
const RECIPES = (window.__DATA_RECIPES || (console.error("[dataRef] data/recipes.js manquant"), {items: []})).items;

// ----- Constantes ----------------------------------------------------------
const DAYS = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
const DAYS_SHORT = ["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"];
// Mapping JS getDay() (0=dimanche..6=samedi) → index dans DAYS (0=lundi..6=dimanche)
const SHOPPING_DAY_LABELS = {
  0: "Dimanche", 1: "Lundi", 2: "Mardi", 3: "Mercredi",
  4: "Jeudi", 5: "Vendredi", 6: "Samedi",
};
// V2.35.0 — Renvoie l'ordre des jours pour l'affichage planning, en commençant
// par le **lendemain** du shoppingDay (jour suivant les courses). Cohérent avec
// weekStartOf : pour sd=1 (lundi) la planning commence mardi, pour sd=4 (jeudi)
// elle commence vendredi.
function daysOrderedFor(shoppingDay = 1) {
  // shoppingDay+1 (JS getDay) → DAYS index : ((sd+1)+6)%7 = sd%7.
  const startIdx = shoppingDay % 7;
  const days = [];
  const daysShort = [];
  const offsetDays = [];
  for (let i = 0; i < 7; i++) {
    const idx = (startIdx + i) % 7;
    days.push(DAYS[idx]);
    daysShort.push(DAYS_SHORT[idx]);
    offsetDays.push(idx); // offset depuis lundi pour calcul de date
  }
  return {days, daysShort, offsetDays};
}
const ALL_MEALS = [
  {key:"breakfast", label:"Petit-déjeuner", icon:"☀"},
  {key:"lunch",     label:"Déjeuner",       icon:"🥗"},
  {key:"snack",     label:"Goûter",         icon:"🍪"},
  {key:"dinner",    label:"Dîner",          icon:"🌙"},
  {key:"dessert",   label:"Dessert",        icon:"🍰"},
];
// Repas "plats principaux" (hors dessert rattaché) pour la génération et l'affichage principal
function getMealsForProfile(profile) {
  const meals = [
    {key:"breakfast", label:"Petit-déjeuner", icon:"☀"},
    {key:"lunch",     label:"Déjeuner",       icon:"🥗"},
  ];
  if (profile?.snackEnabled) meals.push({key:"snack", label:"Goûter", icon:"🍪"});
  meals.push({key:"dinner", label:"Dîner", icon:"🌙"});
  return meals;
}
// Tous les slots (inclut dessert) pour aggrégation liste de courses
function getAllActiveSlots(profile) {
  const slots = ["breakfast", "lunch"];
  if (profile?.snackEnabled) slots.push("snack");
  slots.push("dinner");
  slots.push("dessert"); // dessert toujours présent, rattaché selon dessertTime
  return slots;
}
// Compatibilité : conservé pour certains helpers existants
const MEALS = [
  {key:"breakfast", label:"Petit-déjeuner", icon:"☀"},
  {key:"lunch",     label:"Déjeuner",       icon:"🥗"},
  {key:"dinner",    label:"Dîner",          icon:"🌙"},
];
// ----- Couche d'accès aux données de référence (V2 — base JSON locale) -----
// Les données de référence (catégories, allergènes, équipements, unités,
// ingrédients, tags) sont stockées dans des balises <script type="application/json">
// en haut du <body>. Cette section :
//  - charge ces blocs au démarrage (loadRefBlock + REF)
//  - expose une API stable (`dataRef.*`) que le reste de l'app utilise
// À terme : remplacer le chargement local par un fetch vers une API serveur,
// sans toucher au code des composants ni des helpers.
function loadRefBlock(id, fallback) {
  try {
    const el = document.getElementById(id);
    if (!el) { console.error(`[dataRef] bloc manquant: #${id}`); return fallback; }
    return JSON.parse(el.textContent);
  } catch (e) {
    console.error(`[dataRef] JSON invalide #${id}:`, e);
    return fallback;
  }
}
const REF = (() => {
  const categories  = loadRefBlock("data-categories",  {items:[]}).items;
  const allergens   = loadRefBlock("data-allergens",   {items:[]}).items;
  const equipment   = loadRefBlock("data-equipment",   {items:[]}).items;
  const tags        = loadRefBlock("data-tags",        {items:[]}).items;
  const cuisines    = loadRefBlock("data-cuisines",    {items:[]}).items;
  const ingredients = loadRefBlock("data-ingredients", {items:[]}).items;
  const unitsData   = loadRefBlock("data-units",       {items:[], aliases:{}});
  const glycemic    = loadRefBlock("data-glycemic",    {items:[]}).items;
  const prices      = loadRefBlock("data-prices",      {items:[]}).items;
  // V2.107.2 — Index doublement indexé : id brut ET canonicalName(id).
  // Depuis V2.99.61, canonicalName retire apostrophes et tirets (« huile
  // d'olive » → « huile dolive »), mais les id des tables les gardent → la
  // recherche directe échouait et retombait sur le 1er mot (« beurre
  // d'amande » lu comme « beurre », « lait d'amande » comme lait de vache,
  // « huile d'olive » sans prix). L'id brut reste prioritaire en cas de
  // collision (1er arrivé gagne pour les alias canoniques).
  const byIdAndCanon = (arr) => {
    const m = new Map(arr.map(x => [x.id, x]));
    for (const x of arr) {
      const k = canonicalName(x.id);
      if (!m.has(k)) m.set(k, x);
    }
    return m;
  };
  const ingredientsById = byIdAndCanon(ingredients);
  const unitsById       = new Map(unitsData.items.map(u => [u.id, u]));
  const glycemicById    = byIdAndCanon(glycemic);
  const pricesById      = byIdAndCanon(prices);
  const cuisinesById    = new Map(cuisines.map(c => [c.id, c]));
  return {
    categories, allergens, equipment, tags, cuisines, cuisinesById,
    ingredients, ingredientsById,
    units: unitsData.items, unitsById,
    unitAliases: unitsData.aliases,
    glycemic, glycemicById,
    prices, pricesById,
  };
})();
const dataRef = {
  // ----- Catégories rayon -----
  categoryLabel(id) {
    const c = REF.categories.find(c => c.id === id);
    return c ? c.label : id;
  },
  // ----- Allergènes -----
  allergens() { return REF.allergens; },
  allergenLabel(id) {
    const a = REF.allergens.find(a => a.id === id);
    return a ? a.label : id;
  },
  // ----- Équipement de cuisine -----
  equipment() { return REF.equipment; },
  // ----- Cuisines (V2.39.0+, issue #2) -----
  cuisines() { return REF.cuisines; },
  cuisineLabel(id) {
    const c = REF.cuisinesById?.get(id);
    return c ? c.label : id;
  },
  // ----- Unités -----
  canonicalUnit(unit) {
    const u = (unit || "").toString().trim().toLowerCase();
    return REF.unitAliases[u] || u;
  },
  // V2.189.1 — Libellé d'unité accordé : « 1 gousse », « 1,5 gousse », « 8 gousses »
  // (en français, pluriel à partir de 2). Abréviations (g, ml, c.à.s…) invariables.
  unitLabel(unit, n) {
    const def = REF.unitsById.get(dataRef.canonicalUnit(unit));
    if (!def) return unit;
    return n >= 2 && def.plural ? def.plural : def.label;
  },
  isDiscreteUnit(unit) {
    const u = dataRef.canonicalUnit(unit);
    const def = REF.unitsById.get(u);
    return def ? def.type === "discrete" : false;
  },
  // ----- Ingrédients -----
  ingredient(id) { return REF.ingredientsById.get(id) || null; },
  // Renvoie le poids/pièce (g) si l'ingrédient référencé est unitaire, sinon null.
  // Tente d'abord le nom canonique direct, puis le nom strippé des marqueurs de
  // préparation (râpée, hachée, mûre…).
  produceUnitWeight(canonName) {
    if (!canonName) return null;
    const direct = REF.ingredientsById.get(canonName);
    if (direct && direct.weightPerPiece != null) return direct.weightPerPiece;
    const stripped = stripProducePrep(canonName);
    if (stripped !== canonName) {
      const ind = REF.ingredientsById.get(stripped);
      if (ind && ind.weightPerPiece != null) return ind.weightPerPiece;
    }
    // V2.137.0 — Repli sur l'entrée nutritionnelle trouvée par dataRef.glycemic
    // (mêmes règles de nettoyage) : 116 lignes « Citron jaune 0,5 u » n'avaient
    // pas de poids, donc ni glucides ni kcal comptés.
    const g = dataRef.glycemic(canonName);
    if (g && g.id !== canonName) {
      const ind = REF.ingredientsById.get(canonicalName(g.id));
      if (ind && ind.weightPerPiece != null) return ind.weightPerPiece;
    }
    return null;
  },
  // ----- Tags -----
  tagLabel(id) {
    const t = REF.tags.find(t => t.id === id);
    return t ? t.label : id;
  },
  // ----- Glycémique (IG / glucides) -----
  // Cherche l'entrée glycémique pour un nom d'ingrédient. Tente plusieurs
  // niveaux de fallback : direct, prep strippée, qualifiers strippés
  // (V2.99.18), premier mot (V2.99.18). Permet à "boulgour complet",
  // "tomate ferme", "amandes" de retomber sur "boulgour", "tomate",
  // "amande" sans qu'on duplique toutes les variantes en base.
  glycemic(canonName) {
    if (!canonName) return null;
    // Niveau 1 : direct
    const direct = REF.glycemicById.get(canonName);
    if (direct) return direct;
    // Niveau 2 : strip prep (râpée, hachée, etc.)
    const stripped = stripProducePrep(canonName);
    if (stripped !== canonName) {
      const g = REF.glycemicById.get(stripped);
      if (g) return g;
    }
    // Niveau 3 (V2.99.18 → V2.99.26) : strip incrémental avec test après
    // CHAQUE étape (fix bug V2.99.25 où "haricots verts frais" → strip
    // "frais" → "haricots verts" (qui matche) mais on continuait au 2e
    // strip → "haricots" qui ne matche pas).
    // V2.99.28 — Enrichissement final des regex pour absorber les cas niche
    // identifiés (suffix "pour servir", préfixes fonctionnels "branche de"...).
    const QUAL = /\s+(complet|complete|complets|completes|vert|verte|verts|vertes|rouge|rouges|jaune|jaunes|rose|roses|mur|mure|murs|mures|frais|fraiche|fraiches|sec|seche|seches|sechees|leger|legere|legers|legeres|doux|douce|ferme|fermes|nature|denoyaute|denoyautee|denoyautes|denoyautees|grille|grillee|grilles|grillees|grillage|cuit|cuite|cuits|cuites|fume|fumee|fumes|fumees|entier|entiere|entiers|entieres|surgele|surgelee|surgeles|surgelees|congele|congelee|congeles|congelees|petit|petits|petite|petites|concasse|concassee|concasses|concassees|emiette|emiettee|emiettes|emiettees|vierge|rassis|rassise|precuit|precuite|nouveau|nouvelle|nouveaux|nouvelles|moyen|moyenne|moyens|moyennes|supplementaire|supplementaires|rape|rapee|rapes|rapees|trempe|trempee|trempes|trempees|larges|large|fin|fine|fins|fines|melange|melanges|melangee|melangees|tranche|tranches)$/;
    const SUFFIX_PHRASE = /\s+(en\s+boite|en\s+conserve|en\s+bocal|au\s+naturel|en\s+gousse|en\s+branche|en\s+brins?|en\s+morceau|en\s+morceaux|cuisine|fermier|fermiere|de\s+ble|de\s+france|type\s+\S+|sans\s+sucre|a\s+l'huile|a\s+chair\s+\S+|aux\s+cereales|de\s+nice|pour\s+servir|pour\s+le\s+plan|pour\s+accompagner|pour\s+\S+|en\s+saumure|en\s+adobo|en\s+cubes?|\d+\s*h)$/;
    const OU_VARIANT = /\s+ou\s+.+$/;
    const PCT_SUFFIX = /\s+\d+\s*%.*$/;
    const COLOR = /\s+(noir|noire|noirs|noires|blanc|blanche|blancs|blanches)(\s+et\s+\w+)?$/;
    // Préfixes fonctionnels à strip : "branche de celeri" → "celeri", "jus de citron"
    // → "citron", "sachet de the vert" → "the vert", etc.
    const PREFIX_FUNCTIONAL = /^(branche\s+de\s+|jus\s+de\s+|sachet\s+de\s+|gousse\s+de\s+|tasse\s+de\s+|bouquet\s+de\s+|copeaux?\s+de\s+|flocons?\s+de\s+|pepites?\s+(de\s+)?|plumets?\s+(verts?\s+)?(du\s+)?|pousses?\s+(de\s+|d')?|filet\s+de\s+|tranche\s+de\s+|morceaux?\s+de\s+|pate\s+a\s+|pate\s+de\s+|melasse\s+de\s+|salade\s+|date\s+|dates\s+|carre\s+(de\s+|d')?|saute\s+de\s+|paleron\s+de\s+|escalope\s+de\s+|dos\s+de\s+|epaule\s+(de\s+|d')?|cuisse\s+de\s+|filet\s+mignon\s+de\s+|viande\s+hachee\s+(de\s+|d')?)/;
    const PREFIX_MIX = /^(melange\s+de\s+|melange\s+|assortiment\s+de\s+|assortiment\s+)/;
    const tryLookup = (n) => {
      if (!n) return null;
      const g = REF.glycemicById.get(n);
      if (g) return g;
      if (n.endsWith("s") && n.length > 3) {
        const g2 = REF.glycemicById.get(n.slice(0, -1));
        if (g2) return g2;
      }
      return null;
    };

    let nq = stripped, next;
    // V2.99.28 — Préfixe fonctionnel ("branche de celeri" → "celeri", etc.)
    next = nq.replace(PREFIX_FUNCTIONAL, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    // Préfixe "melange de "
    next = nq.replace(PREFIX_MIX, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(PCT_SUFFIX, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(OU_VARIANT, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(SUFFIX_PHRASE, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    // V2.99.28 — Multiple PCT/OU/SUFFIX successifs (cas "pruneaux pour servir")
    next = nq.replace(SUFFIX_PHRASE, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(COLOR, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(QUAL, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    // V2.99.27 — strip "desossee" (épaule d'agneau désossée)
    next = nq.replace(/\s+(desosse|desossee|desosses|desossees)$/, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    next = nq.replace(QUAL, "").trim();
    if (next !== nq) { nq = next; const g = tryLookup(nq); if (g) return g; }
    // V2.99.27 — Pluriel multi-mots : "pommes de terre" → "pomme de terre",
    // "tomatillos" → "tomatillo". Strip "s" sur le premier mot seulement.
    const mwPlural = stripped.replace(/^(\S+)s\b/, "$1");
    if (mwPlural !== stripped) {
      const g = REF.glycemicById.get(mwPlural);
      if (g) return g;
    }
    // V2.99.27 — Dernière chance : strip dernier mot (variété/qualifier
    // niche). "poire conference" → "poire", "thon a l'huile d'olive" →
    // "thon". Conservateur : seulement si le nom a ≥2 mots et le 1er fait
    // ≥4 caractères (évite "lait coco" → "lait" qui perdrait l'info coco).
    const words = stripped.split(/\s+/);
    if (words.length >= 2 && words[0].length >= 4) {
      const firstWord = words[0];
      const g = REF.glycemicById.get(firstWord);
      if (g) return g;
      if (firstWord.endsWith("s") && firstWord.length > 3) {
        const g2 = REF.glycemicById.get(firstWord.slice(0, -1));
        if (g2) return g2;
      }
    }
    // Pluriel direct dernier recours
    if (stripped.endsWith("s") && stripped.length > 3) {
      const g = REF.glycemicById.get(stripped.slice(0, -1));
      if (g) return g;
    }
    return null;
  },
  // ----- Prix (V2.13.0) — €/100g sourcés -----
  // Lookup avec fallback chain : nom canonique direct → nom strippé.
  // Renvoie l'entrée complète {id, price, unit, source, ...} ou null.
  price(canonName) {
    if (!canonName) return null;
    const direct = REF.pricesById.get(canonName);
    if (direct) return direct;
    const stripped = stripProducePrep(canonName);
    if (stripped !== canonName) {
      const p = REF.pricesById.get(stripped);
      if (p) return p;
    }
    // V2.138.0 — Repli sur le produit de base (« oignon nouveau » → prix de
    // « oignon »), mêmes règles de nettoyage que l'entrée nutritionnelle.
    const g = dataRef.glycemic(canonName);
    if (g && canonicalName(g.id) !== canonName) {
      const p = REF.pricesById.get(canonicalName(g.id));
      if (p) return p;
    }
    return null;
  },
  // Convertit (qty, unit, name) en grammes. Renvoie null si non convertible.
  // Stratégie : g/kg/ml/l/cl direct ; "u" via weightPerPiece ; c.à.s/c.à.c
  // approximations standards ; autres unités discrètes ignorées.
  qtyToGrams(name, qty, unit) {
    const u = dataRef.canonicalUnit(unit);
    if (u === "g")  return qty;
    if (u === "kg") return qty * 1000;
    if (u === "ml" || u === "l" || u === "cl") {
      // Approximation 1 ml ≈ 1 g (vrai pour eau, lait ; ~10% off pour huile)
      const ml = u === "l" ? qty * 1000 : (u === "cl" ? qty * 10 : qty);
      return ml;
    }
    if (u === "c.à.s") return qty * 15;
    if (u === "c.à.c") return qty * 5;
    if (u === "u") {
      const w = dataRef.produceUnitWeight(canonicalName(name));
      return w ? qty * w : null;
    }
    // V2.82.4 (#17) — Conversions supplémentaires (sinon macros ignorent ces
    // ingrédients : 1059 occurrences listées pré-fix, dont sel/herbes/ail).
    const canon = canonicalName(name);
    if (u === "pincée")   return qty * 0.5;          // sel, poivre, fleur de sel, piment, muscade
    // V2.140.0 — gousse d'ail ≈ 4 g, mais gousse de cardamome ≈ 0,2 g et de vanille ≈ 3 g (ordres de grandeur)
    if (u === "gousse")   return qty * (canon.includes("cardamome") ? 0.2 : canon.includes("vanille") ? 3 : 4);
    if (u === "bouquet")  return qty * (HERB_BOUQUET_G[canon] ?? HERB_BOUQUET_G.default);
    if (u === "branche")  return qty * (HERB_BRANCHE_G[canon] ?? HERB_BRANCHE_G.default);
    if (u === "feuille")  return qty * (HERB_FEUILLE_G[canon] ?? HERB_FEUILLE_G.default);
    if (u === "cm")       return qty * 5;            // gingembre frais : 1 cm ≈ 5 g
    if (u === "tranche")  return qty * 30;           // tranche standard pain ≈ 30 g
    if (u === "étoile")   return qty * 0.5;          // anis étoilé
    // V2.137.0 — unités jusque-là ignorées (ordres de grandeur) : 280 lignes sans grammes.
    if (u === "brin" || u === "brins") return qty * (HERB_BRANCHE_G[canon] ?? HERB_BRANCHE_G.default);
    if (u === "cube")     return qty * 10;           // cube de bouillon ≈ 10 g
    if (u === "sachet")   return qty * 11;           // sachet de levure chimique ≈ 11 g
    if (u === "bâton" || u === "baton") return qty * 3; // bâton de cannelle ≈ 3 g
    if (u === "œuf")      return qty * 55;           // dans recettes : équivalent unité œuf
    return null;
  },
};
const SEASON_FR = {spring:"Printemps", summer:"Été", autumn:"Automne", winter:"Hiver"};

// ----- Validation catalogue ingrédients ------------------------------------
// Au démarrage, on parcourt toutes les recettes et on vérifie que chaque
// ingrédient (nom canonisé) a bien une entrée dans `data-ingredients`.
// Tout manquant est listé en console.warn pour faciliter l'enrichissement
// progressif du catalogue (cf. roadmap V2.1.x).
function validateRecipeCatalog(recipes, catalog) {
  const catalogIds = new Set(catalog.map(c => c.id));
  const missing = new Map();
  recipes.forEach(r => {
    r.ing.forEach(([name]) => {
      const k = canonicalName(name);
      if (!k) return;
      if (!catalogIds.has(k)) {
        if (!missing.has(k)) missing.set(k, {original: name, count: 0, recipes: new Set()});
        const m = missing.get(k);
        m.count++; m.recipes.add(r.id);
      }
    });
  });
  if (missing.size === 0) {
    console.log(`[catalogue] ✅ ${recipes.length} recettes — 100% des ingrédients ont une entrée catalogue (${catalog.length} entrées)`);
    return {ok: true, missing: []};
  }
  const list = [...missing.entries()].sort((a, b) => b[1].count - a[1].count);
  console.warn(`[catalogue] ⚠ ${missing.size} ingrédient(s) sans entrée catalogue (sur ${catalog.length} entrées) :`);
  list.forEach(([k, info]) => console.warn(`  • "${info.original}" → canon="${k}" — utilisé ${info.count}× (recettes : ${[...info.recipes].slice(0,3).join(", ")}${info.recipes.size>3?", …":""})`));
  return {ok: false, missing: list.map(([k, info]) => ({canon: k, original: info.original, count: info.count, recipes: [...info.recipes]}))};
}
// Exposer le résultat sur window pour debug et future intégration UI.
window.__catalogValidation = validateRecipeCatalog(RECIPES, REF.ingredients);

// V2.39.0 — Distribution par cuisine (issue #2 phase 1).
// Log la répartition des recettes entre les cuisines référencées dans
// `data-cuisines`. Warning si :
//  - une cuisine dépasse 40 % du catalogue (déséquilibre, à diversifier),
//  - "universel" dépasse 35 % (trop de recettes non taggées),
//  - une cuisine non-universel a < 15 recettes (pool insuffisant pour qu'un
//    utilisateur la sélectionne en préférée — cf rule maintenance CLAUDE.md).
function validateCuisineDistribution(recipes, cuisines) {
  const total = recipes.length;
  const counts = new Map(cuisines.map(c => [c.id, 0]));
  let untagged = 0;
  recipes.forEach(r => {
    const c = r.cuisine;
    if (!c) untagged++;
    else if (counts.has(c)) counts.set(c, counts.get(c) + 1);
    else console.warn(`[cuisines] ⚠ recette ${r.id} a une cuisine inconnue : "${c}"`);
  });
  const lines = [`[cuisines] 📊 Distribution sur ${total} recettes :`];
  cuisines.forEach(c => {
    const n = counts.get(c.id) || 0;
    const pct = (100 * n / total).toFixed(1);
    lines.push(`  ${c.emoji || ""} ${c.label.padEnd(15)} : ${String(n).padStart(3)} (${pct}%)`);
  });
  if (untagged > 0) lines.push(`  ⚠ ${untagged} recette(s) sans champ "cuisine"`);
  console.log(lines.join("\n"));
  const warnings = [];
  cuisines.forEach(c => {
    const n = counts.get(c.id) || 0;
    const pct = 100 * n / total;
    if (c.id === "universel" && pct > 35) warnings.push(`"universel" à ${pct.toFixed(1)}% : trop de recettes non taggées (cible < 35 %).`);
    else if (c.id !== "universel" && pct > 40) warnings.push(`"${c.label}" à ${pct.toFixed(1)}% : domine le catalogue (cible < 40 %).`);
    else if (c.id !== "universel" && n > 0 && n < 15) warnings.push(`"${c.label}" à ${n} recettes : pool insuffisant (cible ≥ 15 par cuisine).`);
  });
  if (warnings.length > 0) {
    console.warn("[cuisines] ⚠ Déséquilibres détectés :");
    warnings.forEach(w => console.warn("  • " + w));
  }
  return {ok: warnings.length === 0, distribution: Object.fromEntries(counts), warnings};
}
window.__cuisineValidation = validateCuisineDistribution(RECIPES, REF.cuisines || []);

// ----- Helpers -------------------------------------------------------------
// V2.35.0 — Le début de la "semaine affichée" est le LENDEMAIN du
// shoppingDay : on ne peut pas cuisiner avec des courses qu'on n'a pas
// encore faites le matin même. Donc shoppingDay=lundi → semaine affichée
// mardi → lundi suivant ; shoppingDay=jeudi → vendredi → jeudi suivant.
// shoppingDay : convention JS getDay() (0=Sun, 1=Mon, ..., 6=Sat).
function weekStartOf(date, shoppingDay = 1) {
  const dayAfter = (shoppingDay + 1) % 7;
  const d = new Date(date); d.setHours(0,0,0,0);
  const diff = (d.getDay() - dayAfter + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}
function addDays(d, n){ const x = new Date(d); x.setDate(x.getDate()+n); return x; }
// V2.35.0 — weekKey reste ancré sur le shoppingDay lui-même (= weekStart - 1
// jour) pour conserver la rétrocompatibilité avec les menus stockés depuis
// V2.27.0. Pour sd=1 (lundi), la clé est toujours le lundi ISO ; pour sd=4
// (jeudi), toujours le jeudi ISO. Aucune migration nécessaire.
function weekKey(d, shoppingDay = 1){
  const start = weekStartOf(d, shoppingDay);
  const k = new Date(start);
  k.setDate(k.getDate() - 1);
  return k.toISOString().slice(0,10);
}
function formatDateFR(d){
  return d.toLocaleDateString("fr-FR", {weekday:"long", day:"numeric", month:"long"});
}
function formatShort(d){
  return d.toLocaleDateString("fr-FR", {day:"numeric", month:"short"});
}
function getSeason(date) {
  const m = (date.getMonth()+1);
  if (m>=3 && m<=5) return "spring";
  if (m>=6 && m<=8) return "summer";
  if (m>=9 && m<=11) return "autumn";
  return "winter";
}
function matchesSeason(recipe, season, profile) {
  // V2.65.0 (#4) — Si profile.includeOutOfSeason, ne filtre plus rien.
  // L'utilisateur signale qu'il accepte de cuisiner hors saison ; un badge
  // ⚠ saisonnalité est affiché sur les recettes correspondantes (cards,
  // modal, planning) pour qu'il sache ce qu'il consomme.
  if (profile && profile.includeOutOfSeason) return true;
  return recipe.seasons.includes("all") || recipe.seasons.includes(season);
}
// V2.65.0 — Helper d'affichage du badge : true ssi recette pas dans la saison
// courante (ignore le toggle includeOutOfSeason — sert juste à savoir si on
// doit afficher l'avertissement).
function recipeIsOutOfSeason(recipe, season) {
  if (!recipe || !recipe.seasons) return false;
  return !(recipe.seasons.includes("all") || recipe.seasons.includes(season));
}
// V2.75.0 (issue #79 Module Réception) — Invités ponctuels.
// 4 catégories d'invités avec ratio portion (équivalent adulte) cohérent
// avec adultEquivalent() : adulte 1.0, ado 1.2 (pic appétit), enfant 0.55,
// petit enfant 0.35. Le ratio est paramétrable par foyer (les goûts varient,
// certains enfants mangent comme un adulte). Stocké dans preferences.guestRatios.
const GUEST_TYPES = [
  {key: "adulte",      label: "Adulte",       icon: "🧑", defaultRatio: 1.00},
  {key: "ado",         label: "Adolescent",   icon: "🧒", defaultRatio: 1.20},
  {key: "enfant",      label: "Enfant",       icon: "👶", defaultRatio: 0.55},
  {key: "petitEnfant", label: "Petit enfant", icon: "🍼", defaultRatio: 0.35},
];
function defaultGuestRatios() {
  return Object.fromEntries(GUEST_TYPES.map(t => [t.key, t.defaultRatio]));
}
// Calcule l'équivalent-adulte total des invités d'un slot.
// guests : tableau [{type:"adulte", count:2}, ...] (vide ou null = 0)
// ratios : objet {adulte:1.0, ado:1.2, ...} (fallback defaults si absent)
function guestEquivalents(guests, ratios) {
  if (!Array.isArray(guests) || guests.length === 0) return 0;
  const r = ratios || defaultGuestRatios();
  return guests.reduce((s, g) => s + (g.count || 0) * (r[g.type] ?? 0), 0);
}
function totalGuestCount(guests) {
  if (!Array.isArray(guests)) return 0;
  return guests.reduce((s, g) => s + (g.count || 0), 0);
}
function hasGuests(guests) {
  return totalGuestCount(guests) > 0;
}

// Calcule l'âge d'un membre à partir de birthYear (canonique depuis V2.8.1)
// avec fallback sur le champ legacy `age` pour les profils créés avant.
// L'année de naissance est invariante → l'âge se met à jour automatiquement
// sans intervention de l'utilisateur à chaque anniversaire.
function memberAge(member) {
  if (!member) return 0;
  if (member.birthYear) {
    const now = new Date().getFullYear();
    return Math.max(0, now - member.birthYear);
  }
  return member.age ?? 0;
}
// Échelle d'équivalents adultes révisée — tient compte de l'appétit des ados.
// Base : 1 = adulte 18-65 ans. Les ados en pleine croissance mangent souvent
// plus qu'un adulte moyen, d'où le coefficient 1.2 sur 12-17 ans.
// Référence indicative : ANSES (besoins caloriques par tranche d'âge).
function adultEquivalent(member) {
  const a = memberAge(member);
  if (a <= 3)  return 0.35;  // petit enfant
  if (a <= 7)  return 0.55;  // enfant
  if (a <= 11) return 0.80;  // pré-ado
  if (a <= 17) return 1.20;  // ado (pic d'appétit, surtout garçons)
  if (a <= 65) return 1.00;  // adulte
  return 0.85;                // sénior
}
function totalEquivalents(profile) {
  if (!profile.members?.length) return 1;
  return profile.members.reduce((s,m) => s + adultEquivalent(m), 0);
}

// V2.99.33 — Unité de consommation (UC) selon l'échelle d'équivalence OCDE
// utilisée par l'INSEE / CAF pour les statistiques budget des ménages.
// Différente de `adultEquivalent()` qui mesure l'appétit alimentaire.
// L'UC OCDE pondère plus faiblement les enfants car elle mesure le COÛT
// par personne (les enfants coûtent moins en alimentation que leur appétit
// le suggère, grâce aux portions plus petites + aliments moins chers).
//
// Échelle OCDE modifiée (Eurostat / INSEE) :
//   - 1er adulte du foyer (≥14 ans) = 1 UC
//   - Adulte/ado supplémentaire (≥14 ans) = 0,5 UC
//   - Enfant <14 ans = 0,3 UC
// Référence : INSEE "Unité de consommation" — https://insee.fr/fr/metadonnees/definition/c1802
function consumptionUnits(profile) {
  if (!profile?.members?.length) return 1;
  let uc = 0;
  let firstAdultCounted = false;
  for (const m of profile.members) {
    const age = memberAge(m);
    if (age < 14) {
      uc += 0.3;
    } else if (!firstAdultCounted) {
      uc += 1.0;
      firstAdultCounted = true;
    } else {
      uc += 0.5;
    }
  }
  // Edge case : foyer 100 % enfants → assure ≥ 1 UC pour cohérence
  return uc < 0.3 ? 1 : uc;
}

// V2.99.33 / V2.99.35 — Budget alimentaire hebdomadaire moyen recommandé.
// Source : CRÉDOC, enquête « Comportements et attitudes alimentaires en
// France » (CAF 2023), cahier de recherche C356 (80,82 €/sem/UC moyenne,
// 66,67 €/UC médiane). https://www.credoc.fr/download/pdf/Rech/C356.pdf
//
// V2.165.0 — Facteur d'inflation recalculé. L'enquête a été menée du 11 avril
// au 10 mai 2023 : les montants sont donc déjà en prix d'avril-mai 2023, la
// hausse 2023 était presque entièrement passée (l'ancien ×1,14 la comptait
// deux fois). Indice INSEE Alimentation : avr.-mai 2023 = 130,16 (base 2015),
// moyenne 2025 = 133,22 (base 2015) = 100 (base 2025), oct. 2026 = 101,42
// (base 2025) → 133,22 / 130,16 × 1,0142 = ×1,04. Recalculé par
// scripts/refresh-prices.py (constantes INSEE à mettre à jour).
const CAF_2023_AVG_PER_UC_PER_WEEK = 80.82;
const CAF_2023_MEDIAN_PER_UC_PER_WEEK = 66.67;
const FOOD_INFLATION_FACTOR_2023_TO_NOW = 1.04;
function recommendedWeeklyBudget(profile) {
  const uc = consumptionUnits(profile);
  return {
    uc,
    avg: Math.round(uc * CAF_2023_AVG_PER_UC_PER_WEEK * FOOD_INFLATION_FACTOR_2023_TO_NOW),
    median: Math.round(uc * CAF_2023_MEDIAN_PER_UC_PER_WEEK * FOOD_INFLATION_FACTOR_2023_TO_NOW),
    inflationFactor: FOOD_INFLATION_FACTOR_2023_TO_NOW,
  };
}
// Équivalents pour un repas donné, en tenant compte de l'attendance (qui est présent).
// Distinction sémantique (V2.34.0) :
//   - `attendees == null` (undefined absent du store) → défaut = toute la famille présente.
//   - `attendees === []` → choix explicite "personne ne mange ce repas à la maison"
//     (repas pris à l'extérieur). On retourne 0 → la liste de courses, le coût et
//     le swap budgétaire ignorent ce slot. Les invités du slot sont aussi ignorés
//     (un repas extérieur ne reçoit pas d'invités à la maison — sémantique propre).
// V2.75.0 (#79) — Étendu avec invités ponctuels :
//   - guests : tableau du slot.guests[meal] (vide/null = pas d'invités)
//   - guestRatios : profile.guestRatios (fallback defaults). Les invités
//     s'ajoutent au mult au-dessus de la famille présente.
function mealEquivalents(profile, attendees, guests, guestRatios) {
  // Repas extérieur : on ignore tout (famille absente + invités absents)
  if (Array.isArray(attendees) && attendees.length === 0) return 0;
  let base = 0;
  if (attendees == null) {
    base = profile.members?.reduce((s,m) => s + adultEquivalent(m), 0) ?? 0;
  } else if (Array.isArray(attendees)) {
    base = profile.members?.filter(m => attendees.includes(m.id))
      .reduce((s,m) => s + adultEquivalent(m), 0) ?? 0;
  } else {
    base = profile.members?.length ? 0 : 1;
  }
  const guestPortions = guestEquivalents(guests, guestRatios);
  // Fallback : si pas de membres ni invités, retourner 1 (legacy)
  if (base === 0 && guestPortions === 0 && (!profile.members?.length)) return 1;
  return base + guestPortions;
}

// ---------------------------------------------------------------------------
// Scaling sub-linéaire des aromates (V2.19.0)
// ---------------------------------------------------------------------------
// Les aromates (ail, oignon, échalote, gingembre, herbes, épices, sauces,
// vinaigres, citron…) ne suivent pas un scaling linéaire avec le nombre de
// mangeurs : un Dahl pour 8 personnes prend 3-4 gousses d'ail, pas 8.
// Référence terrain : ≤ 3 gousses + ≤ 2 oignons par 4 portions (cf
// tâches/leçons.md #12). Application : qty × √mult au lieu de qty × mult.
// Toutes les entrées de category "spices" sont aromatic by default ; pour
// les autres catégories, la liste explicite ci-dessous fait foi.
const NON_SPICES_AROMATICS = new Set([
  // produce — herbes fraîches + alliacées + agrumes utilisés comme aromate
  "ail", "aneth", "aneth ou ciboulette", "basilic", "ciboulette",
  "coriandre", "echalote", "estragon", "feuille de basilic thai",
  "gingembre", "herbe", "menthe",
  "oignon", "oignon / ciboule", "oignon nouveau", "oignon nouveaux", "oignon rouge",
  "persil", "persil plat", "romarin",
  "citron", "citron vert",
  // pantry — sauces, vinaigres, condiments concentrés, levures
  "moutarde", "moutarde a l'ancienne", "pate de miso",
  "sauce nuoc-mam", "sauce soja", "sauce soja salee",
  "vinaigre balsamique", "vinaigre blanc", "vinaigre de cidre",
  "vinaigre de vin", "vinaigre de xere", "vinaigrette maison",
  "concentre de tomate", "levure chimique",
]);
function isAromatic(canonName, category) {
  if (category === "spices") return true;
  return NON_SPICES_AROMATICS.has(canonName);
}
function scaleQty(baseQty, mult, ingredientName, category) {
  if (mult <= 0 || !Number.isFinite(mult)) return baseQty;
  const canon = canonicalName(ingredientName);
  if (isAromatic(canon, category)) {
    return baseQty * Math.sqrt(mult);
  }
  return baseQty * mult;
}

function recipeHasAllergen(recipe, allergens) {
  if (!allergens?.length) return false;
  return recipe.allergens.some(a => allergens.includes(a));
}
// Renvoie les allergies effectives à éviter pour un repas donné.
// Union des `globalAllergies` (foyer) et des `member.allergies` de chaque
// membre considéré présent. Si `attendees` est null ou vide, on inclut
// tous les membres (sécurité par défaut : la génération hebdomadaire ne
// connaît pas l'attendance précise, on exclut large).
function effectiveAllergies(profile, attendees) {
  const set = new Set(legacyAllergyExpand(profile.globalAllergies, profile));
  const members = profile.members || [];
  const ids = Array.isArray(attendees) ? attendees : null;
  const present = (ids && ids.length > 0) ? members.filter(m => ids.includes(m.id)) : members;
  present.forEach(m => legacyAllergyExpand(m.allergies, profile).forEach(a => set.add(a)));
  return [...set];
}
// V2.129.0 — Liste UE des 14 allergènes : l'arachide et les mollusques, jusque-là
// rangés sous « Fruits à coque » et « Crustacés », ont leur propre case. Une
// allergie déclarée avant reste couverte : tant que le foyer n'est pas migré
// (preferences.allergenTaxonomy < 2, ex. foyer reçu d'un appareil pas à jour),
// « nuts » implique aussi « peanuts » et « shellfish » aussi « molluscs ».
const ALLERGEN_SPLITS_V2 = {nuts: "peanuts", shellfish: "molluscs"};
function legacyAllergyExpand(list, profile) {
  const out = [...(list || [])];
  if ((profile?.allergenTaxonomy || 1) >= 2) return out;
  Object.entries(ALLERGEN_SPLITS_V2).forEach(([from, to]) => { if (out.includes(from) && !out.includes(to)) out.push(to); });
  return out;
}
// Migration du foyer (au chargement) : ajoute réellement les nouvelles cases
// aux allergies concernées et garde la liste des ajouts pour l'annoncer.
function migrateAllergenTaxonomy(h) {
  const prefs = h.preferences || (h.preferences = {});
  if ((prefs.allergenTaxonomy || 1) >= 2) return h;
  const notice = [];
  const expand = (list, who) => {
    const next = legacyAllergyExpand(list, {allergenTaxonomy: 1});
    const added = next.filter(a => !(list || []).includes(a));
    if (added.length) notice.push({who, added});
    return next;
  };
  prefs.globalAllergies = expand(prefs.globalAllergies, null);
  if (Array.isArray(h.members)) h.members = h.members.map(m => ({...m, allergies: expand(m.allergies, m.name || "")}));
  prefs.allergenTaxonomy = 2;
  if (notice.length) prefs.allergenNotice = notice;
  return h;
}
// Renvoie les membres ayant au moins une allergie qui matche les allergènes
// de la recette (sert aux indicateurs visuels in-app).
function membersAllergicTo(profile, recipeAllergens) {
  if (!recipeAllergens?.length) return [];
  return (profile.members || []).filter(m =>
    legacyAllergyExpand(m.allergies, profile).some(a => recipeAllergens.includes(a))
  );
}
function recipeHasExcluded(recipe, exclusions) {
  if (!exclusions?.length) return false;
  const lcExcl = exclusions.map(e => e.toLowerCase().trim()).filter(Boolean);
  return recipe.ing.some(([name]) =>
    lcExcl.some(ex => name.toLowerCase().includes(ex))
  );
}
// V2.92.0 (issue #10) — Retourne la liste des ingrédients d'une recette qui
// matchent une exclusion (sert au badge ⚠ et à la bannière fallback).
// Retourne [] si aucun conflit.
function recipeExclusionConflicts(recipe, exclusions) {
  if (!recipe || !exclusions?.length) return [];
  const lcExcl = exclusions.map(e => e.toLowerCase().trim()).filter(Boolean);
  const conflicts = new Set();
  recipe.ing.forEach(([name]) => {
    const lc = name.toLowerCase();
    lcExcl.forEach(ex => { if (lc.includes(ex)) conflicts.add(ex); });
  });
  return [...conflicts];
}
// V2.31.0 — Exclusions effectives par foyer (issue #9, spec V1 §2.4.2)
// = globalExclusions (foyer) ∪ (intersection des member.exclusions des présents)
// Logique préférentielle (≠ allergies médicales) : on n'exclut un ingrédient
// que si TOUS les membres présents au repas le veulent éviter (intersection).
// Si un seul présent ne l'exclut pas, l'ingrédient n'est pas filtré.
function effectiveExclusions(profile, attendees) {
  const global = new Set(profile?.globalExclusions || []);
  if (!profile?.members?.length) return [...global];
  const ids = Array.isArray(attendees) ? attendees : null;
  const present = (ids && ids.length > 0)
    ? profile.members.filter(m => ids.includes(m.id))
    : profile.members;
  if (present.length === 0) return [...global];
  let intersection = null;
  for (const m of present) {
    const exc = new Set(m.exclusions || []);
    if (intersection === null) {
      intersection = exc;
    } else {
      intersection = new Set([...intersection].filter(x => exc.has(x)));
    }
  }
  return [...new Set([...global, ...(intersection || [])])];
}
// V2.109.0 (issue #100) — Préférences positives « ❤ J'aime » par membre.
// member.likes = libellés d'ingrédients saisis (max LIKES_MAX). Effet = BOOST
// DOUX en génération (weightedPick), jamais un filtre : allergies, exclusions,
// plafonds nutritionnels, CG et saison sont appliqués en amont et gagnent
// toujours. Matching sur canonicalName, par mot entier :
//   « saumon » ✓ « Pavé de saumon », « Saumon fumé », « Saumon (ou truite) »
//   « pomme »  ✗ « Pomme de terre » (le mot suivant « de/du/des » = autre aliment)
const LIKES_MAX = 10;
function likeMatchesIngredient(likeCanon, ingCanon) {
  if (!likeCanon || !ingCanon) return false;
  if (ingCanon === likeCanon) return true;
  if (ingCanon.startsWith(likeCanon + " ")) {
    const next = ingCanon.slice(likeCanon.length + 1).split(" ")[0];
    return !["de", "du", "des", "a", "au", "aux"].includes(next);
  }
  // Complément de nom : « pavé de saumon », « purée de potiron ».
  return (" " + ingCanon + " ").includes(" de " + likeCanon + " ");
}
const _recipeCanonIngCache = new WeakMap();
function recipeCanonIngredients(recipe) {
  let c = _recipeCanonIngCache.get(recipe);
  if (!c) { c = recipe.ing.map(([name]) => canonicalName(name)); _recipeCanonIngCache.set(recipe, c); }
  return c;
}
// Retourne [{member, likes:[libellés matchés]}] pour les membres qui aiment
// au moins un ingrédient de la recette. [] si aucun like dans le foyer.
function recipeLikedBy(recipe, profile) {
  const members = profile?.members || [];
  if (!recipe || !members.some(m => m.likes?.length)) return [];
  const ings = recipeCanonIngredients(recipe);
  const out = [];
  for (const m of members) {
    const hits = (m.likes || []).filter(l => {
      const lc = canonicalName(l);
      return ings.some(ic => likeMatchesIngredient(lc, ic));
    });
    if (hits.length) out.push({member: m, likes: hits});
  }
  return out;
}
function recipeRespectsEquipment(recipe, availEq) {
  if (!availEq?.length) return true;
  return recipe.eq.every(e => availEq.includes(e));
}
// V3.0 (issue #98) — Mode « Vacances / camping – cuisine limitée ». Quand
// profile.campingMode est ON, la génération n'utilise plus l'équipement réel
// du foyer mais un ensemble réduit « réchaud à gaz + saladier » = le matériel
// réaliste en camping (un feu, pas de four / micro-ondes / robot / plancha).
// On réutilise tel quel recipeRespectsEquipment (recipe.eq ⊆ set) : il suffit
// de lui passer cet ensemble via ce helper partout où la génération filtre le
// matériel. Le champ `equipment` du foyer reste intact (on le restaure en
// désactivant le mode). Complément soft : boost des recettes `no-cook` dans
// weightedPick (fortes chaleurs / panne de gaz).
const CAMPING_EQUIPMENT = ["stove", "bowl"];
function effectiveEquipment(profile) {
  if (profile?.campingMode) return CAMPING_EQUIPMENT;
  return profile?.equipment || [];
}
function recipeRespectsTime(recipe, maxMinutes) {
  if (!maxMinutes) return true;
  return (recipe.prep + recipe.cook) <= maxMinutes;
}
// V2.99.2 — Durée de prep différenciée semaine / weekend.
// Cas d'usage : actifs (35h+) ont peu de temps lundi-vendredi (typique
// 30-45 min) mais peuvent passer 60-120 min en cuisine samedi/dimanche
// (batch cooking, plats mijotés, fête famille).
// Convention DAYS = ["lundi",...,"dimanche"], donc weekend = ["samedi","dimanche"].
function isWeekendDay(day) {
  return day === "samedi" || day === "dimanche";
}
// effectiveMaxPrep — retourne la cap temps appliquée pour un jour donné.
// Fallback rétrocompat : si maxPrepMinutesWeekend non défini, utilise
// maxPrepMinutes (= comportement V2.99.1 et antérieur).
// Pour les contextes hors-planning (LibraryView, Settings preview), passer
// `day = null` → on prend MAX(week, weekend) pour ne pas masquer des recettes
// que l'utilisateur PEUT faire le weekend.
function effectiveMaxPrep(profile, day) {
  const week = profile?.maxPrepMinutes ?? 60;
  const we = profile?.maxPrepMinutesWeekend ?? week;
  if (day == null) return Math.max(week, we);
  return isWeekendDay(day) ? we : week;
}
// Niveau culinaire (1 débutant, 2 intermédiaire, 3 confirmé).
// Une recette de difficulté `diff` n'est éligible que si le foyer maîtrise
// au moins ce niveau (skillLevel ≥ diff). Tolérant si l'un des deux manque.
function recipeRespectsSkill(recipe, skillLevel) {
  if (!skillLevel || !recipe.diff) return true;
  return recipe.diff <= skillLevel;
}
// Calcule l'IG moyen pondéré et la Charge Glycémique (CG) d'une recette
// pour 1 portion. Méthode :
//   - pour chaque ingrédient, on essaye d'obtenir (poids en g) + (IG, glucides/100g)
//   - glucides_g = qty_g × carbsPer100g / 100
//   - CG = Σ (IG_i × glucides_g_i) / 100
//   - IG moyen = Σ (IG_i × glucides_g_i) / Σ glucides_g_i
// Renvoie {ig, cg, carbs, covered, total} ou null si aucune donnée exploitable.
// `covered` = nombre d'ingrédients avec entrée glycémique trouvée.
// V2.137.0 — Féculents secs (riz, quinoa, lentilles, boulgour, pâtes…) :
// data-glycemic donne les valeurs du produit SEC, tel qu'acheté et tel que
// pesé dans les recettes (« Quinoa 60 g » = 60 g secs). Avant, ces entrées
// portaient les valeurs du produit CUIT → CG et kcal sous-estimées ≈ ×2,5-3.
// Une ligne écrite « cuit(e)(s) » (« Lentilles vertes cuites 150 g ») est
// ramenée au poids sec via `cookedYield` (poids cuit / poids sec).
// Normalisation avant le test : « précuite » (polenta instantanée, vendue
// sèche) ne doit PAS être prise pour « cuite ».
const COOKED_LINE_RE = /\b(cuit|cuite|cuits|cuites)\b/;
function nutriGrams(name, qty, unit, entry) {
  const grams = dataRef.qtyToGrams(name, qty, unit);
  if (grams == null || !entry?.cookedYield) return grams;
  const n = (name || "").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return COOKED_LINE_RE.test(n) ? grams / entry.cookedYield : grams;
}
function computeRecipeGlycemic(recipe) {
  if (!recipe?.ing?.length) return null;
  let weightedIgSum = 0;
  let totalCarbs = 0;
  let covered = 0;
  for (const [name, qty, unit] of recipe.ing) {
    const canon = canonicalName(name);
    const entry = dataRef.glycemic(canon);
    if (!entry) continue;
    const grams = nutriGrams(name, qty, unit, entry);
    if (grams == null || grams <= 0) continue;
    const carbs_g = grams * entry.carbsPer100g / 100;
    if (carbs_g <= 0.1) continue; // ingrédient référencé mais qty négligeable
    weightedIgSum += entry.ig * carbs_g;
    totalCarbs += carbs_g;
    covered++;
  }
  if (totalCarbs <= 0) return null;
  const ig = Math.round(weightedIgSum / totalCarbs);
  const cg = Math.round(weightedIgSum / 100);
  return {ig, cg, carbs: Math.round(totalCarbs), covered, total: recipe.ing.length};
}
// Classe une recette en tier visuel d'après sa CG (charge glycémique par
// portion). Référence Harvard : ≤10 bas, 11-19 modéré, ≥20 élevé.
function glycemicTier(cg) {
  if (cg == null) return "unknown";
  if (cg <= 10) return "low";
  if (cg <= 19) return "medium";
  return "high";
}
// V2.95.0 (issue #83) — Seuils CG par repas selon le rythme circadien
// glycémique. La sensibilité à l'insuline diminue en soirée (Stenvers et
// al, Diabetologia 2019 ; Morris et al, Diabetes Care 2015) : un même
// repas glucidique provoque une réponse glycémique plus forte le soir.
// → on relâche lunch (+20%) et on resserre dinner (-17%) par rapport
// aux seuils historiques 10-12.
//   breakfast : 6-9     (inchangé — réveil = pic d'insuline, glucides OK)
//   lunch     : 12-14   (relâché — sensibilité optimale midi)
//   dinner    : 8-10    (resserré — circadien)
//   snack     : 4-6     (inchangé)
//   dessert   : <8      (inchangé — règle par recette)
// Profils exemptés : sportifs endurance (timing prévaut sur seuil),
// sportifs force (pas de différenciation lunch/dinner).
const CG_TIERS_BY_MEAL = {
  breakfast: {low: 9, medium: 19},
  lunch:     {low: 14, medium: 19},
  dinner:    {low: 10, medium: 19},
  snack:     {low: 6, medium: 12},
  dessert:   {low: 8, medium: 15},
};
function glycemicTierForMeal(cg, mealType) {
  if (cg == null) return "unknown";
  const t = CG_TIERS_BY_MEAL[mealType] || {low: 10, medium: 19};
  if (cg <= t.low) return "low";
  if (cg <= t.medium) return "medium";
  return "high";
}
// V2.99.15 — Helper centralisé pour les foyers sportifs. Évite la duplication
// entre profileSkipsCircadianCg et les KPI/messages contextualisés sportifs.
const ATHLETE_PROFILES = new Set(["endurance_athlete", "strength_athlete", "intermittent_athlete"]);
function isAthleteHousehold(profile) {
  if (!profile?.members?.length) return false;
  return profile.members.some(m => ATHLETE_PROFILES.has(m.healthProfile));
}

// Skip la différenciation circadienne pour ces profils (cf. issue #83 + CLAUDE.md).
// V2.99.14 — Fix bug nommage : les profils sportifs ont été renommés
// `endurance_athlete` / `strength_athlete` / `intermittent_athlete` mais cette
// fonction testait encore les anciens noms `sportif_endurance` / `sportif_force`
// → la logique skip-circadien ne s'appliquait jamais. Les sportifs subissaient
// donc les seuils CG circadiens par repas (cf. V2.95.0) à tort, alors qu'ils
// devraient prioriser le timing des glucides sur le total. Régression
// silencieuse depuis le rename.
function profileSkipsCircadianCg(profile) {
  return isAthleteHousehold(profile);
}

// V2.82.0 (issue #17) — Macros par portion calculées auto depuis ingrédients.
// Symétrie avec computeRecipeGlycemic : on parse recipe.ing, on convertit
// qty → grammes, on somme protein/fat/carbs/kcal depuis data-glycemic
// (proteinPer100g + fatPer100g enrichis V2.82.0).
// V2.99.18 — Liste d'ingrédients nutritionnellement négligeables : ils
// sont en quantité dérisoire (1 pincée, 1 feuille, glaçons, eau aromatique)
// et leur absence de data-glycemic ne doit PAS pénaliser le ratio covered/
// total de la recette. Sans ce skip, des recettes par ailleurs bien
// couvertes (yaourt + fruits + amandes) tombaient en "couverture partielle"
// à cause d'une feuille de laurier ou de glaçons.
const NEGLIGIBLE_NUTRI_KEYWORDS = [
  "glacon", "glace pile",
  "eau", "eau de rose", "eau de fleur d'oranger", "eau froide",
  "eau bouillante", "eau chaude", "eau tiede",
  "feuille de laurier", "laurier",
  "herbes de provence", "bouquet garni",
  "clou de girofle", "girofle",
  "piment d'espelette", "piment doux", "piment vert", "piment rouge",
  "piment", "piment jalapeno",
  "petale de rose", "petale", "fleur",
  "colorant", "extrait",
  "vanille", "vanille en gousse", "gousse de vanille",
  "feuille de gelatine", "gelatine",
  "agar-agar", "bicarbonate de sodium", "bicarbonate",
  "sel", "fleur de sel", "sel fin", "sel noir kala namak",
  // V2.137.0 — formes canoniques réelles (singulier, apostrophes retirées) jamais reconnues avant.
  "herbe de provence", "sel marin", "gros sel", "eau glacee", "asafoetida", "sambar masala", "verveine",
  "poivre", "poivre noir", "poivre blanc",
];
function isNutriNegligible(canonName) {
  if (!canonName) return false;
  // Exact match privilégié
  if (NEGLIGIBLE_NUTRI_KEYWORDS.includes(canonName)) return true;
  // Match partiel pour les variantes (ex : "feuille de laurier sechee")
  return NEGLIGIBLE_NUTRI_KEYWORDS.some(k =>
    k.length >= 5 && canonName.includes(k)
  );
}

// kcal calculé via formule de Atwater : 4 kcal/g protéines + 4 kcal/g glucides
// + 9 kcal/g lipides. Si l'ingrédient n'est pas dans data-glycemic, on l'ignore
// (covered/total signale la couverture pour debug). Renvoie null si aucun
// ingrédient référencé n'a de qty exploitable.
// V2.99.18 — Les ingrédients négligeables (glaçons, sel, herbes de garniture)
// sont skippés sans pénaliser le ratio de couverture.
function computeRecipeMacros(recipe) {
  if (!recipe?.ing?.length) return null;
  let totalP = 0, totalF = 0, totalC = 0;
  let covered = 0;
  let countable = 0; // ingrédients non négligeables (vrai dénominateur)
  for (const [name, qty, unit] of recipe.ing) {
    const canon = canonicalName(name);
    // Skip silencieux des négligeables (n'incrémente ni covered ni countable)
    if (isNutriNegligible(canon)) continue;
    countable++;
    const entry = dataRef.glycemic(canon);
    if (!entry) continue;
    if (entry.proteinPer100g == null || entry.fatPer100g == null) continue;
    const grams = nutriGrams(name, qty, unit, entry);
    if (grams == null || grams <= 0) continue;
    totalP += grams * entry.proteinPer100g / 100;
    totalF += grams * entry.fatPer100g / 100;
    totalC += grams * (entry.carbsPer100g || 0) / 100;
    covered++;
  }
  if (covered === 0) return null;
  // Atwater : 4·P + 9·L + 4·G
  const kcalCalc = Math.round(4 * totalP + 9 * totalF + 4 * totalC);
  return {
    protein: Math.round(totalP * 10) / 10,
    fat: Math.round(totalF * 10) / 10,
    carbs: Math.round(totalC * 10) / 10,
    kcal: kcalCalc,
    covered,
    total: countable, // V2.99.18 : exclut les négligeables du dénominateur
  };
}
// recipeKcal : récupère kcal d'une recette. Priorité au `recipe.kcal` saisi
// manuellement (backward compat) ; sinon calcule depuis macros via Atwater.
// Si ni l'un ni l'autre n'est dispo, retourne 0.
function recipeKcal(recipe) {
  if (recipe?.kcal != null) return recipe.kcal;
  const macros = computeRecipeMacros(recipe);
  return macros?.kcal ?? 0;
}
// ============================================================================
// Garde-fou CG journalier multi-profils (V2.21.0 — Phase 3)
// ----------------------------------------------------------------------------
// Référence : Harvard School of Public Health (consensus international).
// ANSES/PNNS, EFSA et OMS n'ont pas de seuil quantitatif officiel sur la CG
// quotidienne. Cf CLAUDE.md projet section "Charge glycémique journalière"
// et tâches/leçons.md #13.
// ============================================================================
const HEALTH_PROFILE_CG_TARGETS = {
  diabetic_t2:           {low: 80,  medium: 100, high: 100},
  insulin_resistance:    {low: 80,  medium: 100, high: 100},
  pcos:                  {low: 80,  medium: 100, high: 100},
  gestational_diabetes:  {low: 80,  medium: 100, high: 100},
  diabetic_t1:           {low: 100, medium: 130, high: 130},
  dyslipidemia:          {low: 100, medium: 120, high: 120},
  hypertension:          {low: 100, medium: 120, high: 120},
  rebalancing:           {low: 100, medium: 120, high: 120},
  cardio_prevention:     {low: 100, medium: 120, high: 120},
  strength_athlete:      {low: 130, medium: 180, high: 180},
  endurance_athlete:     null, // CG totale non pertinente — timing > total
  // V2.84.0 (#76 L1) — Sport intermittent (tennis, padel, squash, badminton,
  // sports collectifs, crossfit). Référence : Bangsbo, ACSM. Seuil CG entre
  // healthy et endurance — l'athlète intermittent a besoin de glucides
  // disponibles pour les efforts répétés sans pic constant.
  intermittent_athlete:  {low: 110, medium: 150, high: 150},
  healthy:               {low: 120, medium: 150, high: 150},
};
const HEALTH_PROFILE_LABELS = {
  healthy:              "Sans contraintes IG/CG",
  diabetic_t2:          "Diabète type 2",
  diabetic_t1:          "Diabète type 1",
  insulin_resistance:   "Insulinorésistance",
  pcos:                 "SOPK",
  gestational_diabetes: "Diabète gestationnel",
  hypertension:         "Hypertension",
  dyslipidemia:         "Dyslipidémies",
  rebalancing:          "Rééquilibrage / surpoids",
  cardio_prevention:    "Prévention cardiovasculaire",
  strength_athlete:     "Sportif force",
  endurance_athlete:    "Sportif endurance",
  intermittent_athlete: "Sportif intermittent",
};
// V2.84.0 (#76 L5) — Critère "pre-competition-friendly" : repas adapté à la
// veille / jour d'une compétition (peu fibres pour pas surcharger l'intestin,
// peu lipides pour digestion rapide, IG bas-modéré pour glucides progressifs).
// Source : Burke LM Sports Nutrition Manual + IOC Consensus 2018.
// Critères concrets (par portion) :
//   - Charge glycémique ≤ 12 (équivalent tier bas-modéré)
//   - Lipides ≤ 12 g (digestion ≤ 2-3 h)
//   - Pas de légumineuses entières (ingrédient à carbonisation longue)
//   - Pas de crucifères crus en gros volume (chou, choux de Bruxelles)
// Cette fonction sera utilisée par le Livrable 3 (module compétition) pour
// filtrer le pool de recettes les jours marqués "compétition".
const HEAVY_FIBER_INGREDIENTS_RE = /\b(haricot|lentille|pois chiche|feve|flageolet|chou(?:-fleur|x| de bruxelles| rouge| kale)?|brocoli)\b/i;
function isPreCompetitionFriendly(recipe) {
  if (!recipe) return false;
  const macros = computeRecipeMacros(recipe);
  if (!macros) return false;
  if (macros.fat > 12) return false;
  const gly = computeRecipeGlycemic(recipe);
  if (gly?.cg != null && gly.cg > 12) return false;
  // Détection fibres lourdes : on accepte les légumineuses cuites en petite
  // quantité (< 50 g par portion) mais on évite si dominantes.
  for (const [name, qty, unit] of (recipe.ing || [])) {
    if (HEAVY_FIBER_INGREDIENTS_RE.test(name || "")) {
      const grams = dataRef.qtyToGrams(name, qty, unit);
      if (grams != null && grams > 50) return false;
    }
  }
  return true;
}
// V2.85.0 (#76 L3) — Module compétition. Permet de marquer un jour
// comme "jour de compé" et de moduler automatiquement les jours J-3 à J+2.
// Sources : ACSM/AND/DC 2016, IOC Consensus 2018, Burke LM Sports Nutrition.
//
// slot.competitionEvent = {
//   type: "endurance" | "force" | "intermittent" | "combat",
//   durationMin: int,           // durée prévue de l'épreuve
//   note: string,               // ex : "Marathon Paris", "Tournoi tennis"
// }
//
// Phases (J = jour de compé) :
//   J-3 à J-1 (carb-load) : uniquement si type=endurance ET durationMin >= 90
//   J0 (compe)             : tout type
//   J+1 à J+2 (recovery)   : tout type
//
const COMPETITION_TYPES = [
  {key: "endurance",    label: "Endurance",    icon: "🏃",
    desc: "Course, vélo, natation, triathlon, ski de fond — effort continu > 30 min"},
  {key: "intermittent", label: "Intermittent", icon: "🎾",
    desc: "Tennis, padel, squash, sports collectifs, crossfit — efforts répétés"},
  {key: "force",        label: "Force / explosif", icon: "🏋",
    desc: "Haltérophilie, sprint, sports de saut, lancer — effort court intense"},
  {key: "combat",       label: "Combat / catégorie de poids", icon: "🥊",
    desc: "Boxe, judo, MMA, lutte — gestion poids + récupération post-pesée"},
];
function isCompetitionType(t) {
  return COMPETITION_TYPES.some(ct => ct.key === t);
}
function slotCompetition(slot) {
  const e = slot?.competitionEvent;
  if (!e || !isCompetitionType(e.type)) return null;
  return e;
}
function dayHasCompetition(weekMenu, day) {
  const slot = weekMenu?.[day] || {};
  return slotCompetition(slot) !== null;
}
// V2.177.1 — Jours voisins calculés sur les VRAIES DATES, à travers les semaines.
// Avant : voisins cherchés par index dans DAYS (lundi→dimanche) à l'intérieur
// d'une seule semaine stockée. Or la semaine du planning commence le lendemain
// du jour de courses (mardi→lundi par défaut) : une compé le mardi avait sa
// « veille » sur le lundi de FIN de semaine, une compé le lundi sa récup sur le
// mardi 6 jours AVANT, et rien ne débordait sur la semaine voisine. Même bug
// pour la compensation du mode fête.
// Accès : slotAt(date) → slot du jour (n'importe quelle semaine).
function dayNameOf(date) {
  return DAYS[(date.getDay() + 6) % 7];
}
// Date réelle d'un jour (nom DAYS) dans la semaine de planning qui commence à weekStart.
function dateOfPlanningDay(weekStart, day, shoppingDay = 1) {
  return addDays(weekStart, (DAYS.indexOf(day) - (shoppingDay % 7) + 7) % 7);
}
// override = {wk, menu} : remplace la semaine `wk` (semaine en cours d'affichage
// ou de génération) par `menu`.
function makeSlotAt(menus, shoppingDay = 1, override = null) {
  return (date) => {
    const k = weekKey(date, shoppingDay);
    const m = (override && override.wk === k) ? override.menu : menus?.[k];
    return m?.[dayNameOf(date)] || {};
  };
}
// Phase compé d'un jour (fenêtre [J-3, J+2] autour d'un événement).
// Renvoie {event, eventDate, eventDay, dayOffset, phase} ou null.
// Phase :
//   "carb-load"          J-3 à J-1, endurance ≥ 90 min
//   "pre-compe-eve"      J-1 hors endurance longue
//   "compe"              J0
//   "recovery-immediate" J+1
//   "recovery-late"      J+2
// Priorité à l'événement le plus proche (J0 d'abord), si plusieurs compés se chevauchent.
function competitionPhaseAt(slotAt, date) {
  if (!slotAt || !date) return null;
  for (const off of [0, -1, 1, -2, 2, -3]) {
    const eventDate = addDays(date, -off);
    const event = slotCompetition(slotAt(eventDate));
    if (!event) continue;
    const longEndurance = event.type === "endurance" && (event.durationMin || 0) >= 90;
    let phase = null;
    if (off === 0) phase = "compe";
    else if (off === 1) phase = "recovery-immediate";
    else if (off === 2) phase = "recovery-late";
    else if (longEndurance) phase = "carb-load";
    else if (off === -1) phase = "pre-compe-eve";
    if (!phase) continue;
    return {event, eventDate, eventDay: dayNameOf(eventDate), dayOffset: off, phase};
  }
  return null;
}
// Veille et jour J : on ne pioche que des plats faciles à digérer (FAQ « Repas pré-compé »).
function competitionNeedsLightMeals(compP) {
  return !!compP && (compP.dayOffset === -1 || compP.dayOffset === 0);
}
// Label localisé d'une phase pour l'UI
function competitionPhaseLabel(phase) {
  switch (phase) {
    case "carb-load":          return "Carb-load (J-3 à J-1)";
    case "pre-compe-eve":      return "Veille de compé";
    case "compe":              return "Jour de compé";
    case "recovery-immediate": return "Récupération J+1";
    case "recovery-late":      return "Récupération J+2";
    default:                   return null;
  }
}
// Icône courte pour le header du jour
function competitionPhaseIcon(phase) {
  switch (phase) {
    case "carb-load":          return "↗";  // augmentation glucides
    case "pre-compe-eve":      return "📋";  // pré-compé léger
    case "compe":              return "🏆";  // jour J
    case "recovery-immediate": return "🔋";  // recharge immédiate
    case "recovery-late":      return "🔋";  // recharge tardive
    default:                   return null;
  }
}

// V2.84.1 (#76 L2) — Ratio protéine g/kg/jour par profil santé.
// Sources : ANSES (sédentaires), ACSM/AND/DC 2016 (endurance), Bangsbo
// (intermittent), ISSN (force). Valeurs au milieu des fourchettes.
function proteinRatioForProfile(healthProfile) {
  switch (healthProfile) {
    case "strength_athlete":     return 1.8;  // 1.6-2.2 (force, hypertrophie)
    case "intermittent_athlete": return 1.5;  // 1.4-1.6 (raquettes, sports co)
    case "endurance_athlete":    return 1.3;  // 1.2-1.4 (course, vélo, natation)
    case "rebalancing":          return 1.2;  // déficit calo, préservation masse
    default:                     return 0.83; // ANSES/OMS adulte sédentaire
  }
}
// V2.85.1 (#76 L4) — Cible hydratation par membre puis foyer.
// Base : 30-35 ml/kg/jour (EFSA, ANSES). Bonus sport : +500 à 1000 ml/h
// d'effort sportif hebdo réparti sur 7 jours.
// Si poids non saisi, défaut 70 kg.
function memberHydrationTarget(member) {
  if (!member) return 2100; // 30 ml × 70 kg défaut
  const weight = (typeof member.weight_kg === "number" && member.weight_kg > 0) ? member.weight_kg : 70;
  // Base 33 ml/kg (milieu de 30-35)
  let target = weight * 33;
  // Bonus sport : 750 ml/h en moyenne (milieu 500-1000), réparti sur 7 jours
  const sportH = (typeof member.weekly_sport_hours === "number" && member.weekly_sport_hours > 0) ? member.weekly_sport_hours : 0;
  target += (sportH * 750) / 7;
  return Math.round(target);
}
// Cible foyer = moyenne pondérée par adultEquivalent.
function householdHydrationTarget(profile) {
  if (!profile?.members?.length) return 2100;
  let weightedSum = 0, totalEq = 0;
  for (const m of profile.members) {
    const eq = adultEquivalent(m);
    if (eq <= 0) continue;
    weightedSum += memberHydrationTarget(m) * eq;
    totalEq += eq;
  }
  return totalEq > 0 ? Math.round(weightedSum / totalEq) : 2100;
}

// V2.84.1 (#76 L2) — Cible protéines journalière par portion adulte équivalente.
// Moyenne pondérée du foyer : Σ(weight_kg × ratio_profil × adultEq) / Σ(adultEq).
// Si poids non saisi, défaut 70 kg (adulte de référence ANSES).
function householdProteinTarget(profile) {
  if (!profile?.members?.length) return 58; // legacy default
  let weightedSum = 0, totalEq = 0;
  for (const m of profile.members) {
    const eq = adultEquivalent(m);
    if (eq <= 0) continue;
    const weight = (typeof m.weight_kg === "number" && m.weight_kg > 0) ? m.weight_kg : 70;
    const ratio = proteinRatioForProfile(m.healthProfile || "healthy");
    weightedSum += weight * ratio * eq;
    totalEq += eq;
  }
  return totalEq > 0 ? Math.round(weightedSum / totalEq) : 58;
}
// Calcule le seuil CG journalier du foyer = MIN des seuils par membre.
// Le profil le plus contraignant gagne (un menu compatible avec le membre
// le plus contraignant convient automatiquement à tous les autres).
// endurance_athlete est exclu du calcul (timing > total). Si tous les
// membres sont endurance ou aucun membre, retourne le seuil "healthy".
function householdCgTarget(profile) {
  if (!profile?.members?.length) return HEALTH_PROFILE_CG_TARGETS.healthy;
  const targets = profile.members
    .map(m => HEALTH_PROFILE_CG_TARGETS[m.healthProfile || "healthy"])
    .filter(t => t !== null);
  if (targets.length === 0) return HEALTH_PROFILE_CG_TARGETS.healthy;
  return {
    low:    Math.min(...targets.map(t => t.low)),
    medium: Math.min(...targets.map(t => t.medium)),
    high:   Math.min(...targets.map(t => t.high)),
  };
}
// Identifie le membre le plus contraignant (celui qui fixe le seuil bas
// du foyer). Utile pour afficher dans l'UI "cible CG : 80 / jour (à
// cause de Conjointe — SOPK)". Renvoie null si tous "healthy" ou aucun.
function householdCgLimitingMember(profile) {
  if (!profile?.members?.length) return null;
  const target = householdCgTarget(profile);
  if (!target) return null;
  // Trouve le 1er membre dont le low correspond au low foyer (et ≠ healthy).
  for (const m of profile.members) {
    const t = HEALTH_PROFILE_CG_TARGETS[m.healthProfile || "healthy"];
    if (t && t.low === target.low && (m.healthProfile && m.healthProfile !== "healthy")) {
      return m;
    }
  }
  return null;
}
// Calcule la CG cumulée d'une journée pour un foyer donné. Somme les CG
// des recettes assignées aux slots actifs (breakfast + lunch + snack +
// dinner + dessert). Renvoie {cg, covered, total} : `covered` = nombre
// de recettes avec CG calculable (data-glycemic + qty exploitable),
// `total` = nombre de slots actifs ce jour-là.
// V2.41.1 — Les slots avec `attendance === []` (repas pris à l'extérieur,
// 0 convive explicite) sont exclus du calcul : la recette n'est pas
// consommée par le foyer, sa CG ne doit pas peser sur la journée. Cohérent
// avec V2.34.0 (budget + liste de courses ignorent ces slots).
function computeDayCg(weekMenu, day, profile) {
  const slots = getAllActiveSlots(profile);
  const slot = weekMenu?.[day] || {};
  const attendance = slot.attendance || {};
  // V2.78.x (#81 V2) — Récolte les recettes festives structurées (2 ou 3)
  const feastObj = slotFeastObj(slot);
  const feastIsV2 = feastObj && feastObj.services >= 2;
  let totalCg = 0;
  let covered = 0;
  const addRecipe = (rid) => {
    if (!rid) return;
    const recipe = RECIPES.find(r => r.id === rid);
    if (!recipe) return;
    const g = computeRecipeGlycemic(recipe);
    if (g?.cg != null) { totalCg += g.cg; covered++; }
  };
  for (const meal of slots) {
    const att = attendance[meal];
    if (Array.isArray(att) && att.length === 0) continue; // repas extérieur
    // V2.78.x (#81 V2) — Mode fête V2 : agrège les CG des 2/3 plats festifs
    if (feastIsV2 && feastObj.meal === meal) {
      [feastObj.entryId, feastObj.mainId, feastObj.dessertId].forEach(addRecipe);
      continue;
    }
    addRecipe(slot[meal]);
  }
  return {cg: Math.round(totalCg), covered, total: slots.length};
}
// V2.82.0 (issue #17) — Agrégats macros journaliers / hebdomadaires.
// computeDayMacros : somme P/L/G/kcal des recettes d'une journée, en tenant
// compte des slots externalisés (attendance: []) et du mode fête V2 (3 plats).
function computeDayMacros(weekMenu, day, profile) {
  const slots = getAllActiveSlots(profile);
  const slot = weekMenu?.[day] || {};
  const attendance = slot.attendance || {};
  const feastObj = slotFeastObj(slot);
  const feastIsV2 = feastObj && feastObj.services >= 2;
  let totalP = 0, totalF = 0, totalC = 0, totalKcal = 0;
  let covered = 0;
  const addRecipe = (rid) => {
    if (!rid) return;
    const recipe = RECIPES.find(r => r.id === rid);
    if (!recipe) return;
    const m = computeRecipeMacros(recipe);
    if (!m) return;
    totalP += m.protein;
    totalF += m.fat;
    totalC += m.carbs;
    totalKcal += recipeKcal(recipe);
    covered++;
  };
  for (const meal of slots) {
    const att = attendance[meal];
    if (Array.isArray(att) && att.length === 0) continue;
    if (feastIsV2 && feastObj.meal === meal) {
      [feastObj.entryId, feastObj.mainId, feastObj.dessertId].forEach(addRecipe);
      continue;
    }
    addRecipe(slot[meal]);
  }
  return {
    protein: Math.round(totalP * 10) / 10,
    fat: Math.round(totalF * 10) / 10,
    carbs: Math.round(totalC * 10) / 10,
    kcal: Math.round(totalKcal),
    covered, total: slots.length,
  };
}
// computeWeeklyMacros : moyennes quotidiennes sur la semaine (en se basant sur
// les jours avec ≥ 1 recette servie, pour ne pas pénaliser les jours vides).
// Retourne aussi les cibles OMS/EFSA pour le foyer (g/jour, % AET).
function computeWeeklyMacros(weekMenu, profile) {
  if (!weekMenu) return null;
  let daysCovered = 0;
  let sumP = 0, sumF = 0, sumC = 0, sumKcal = 0;
  DAYS.forEach(day => {
    const dm = computeDayMacros(weekMenu, day, profile);
    if (dm.covered > 0) {
      sumP += dm.protein;
      sumF += dm.fat;
      sumC += dm.carbs;
      sumKcal += dm.kcal;
      daysCovered++;
    }
  });
  if (daysCovered === 0) return null;
  const avgP = sumP / daysCovered;
  const avgF = sumF / daysCovered;
  const avgC = sumC / daysCovered;
  const avgKcal = sumKcal / daysCovered;
  // V2.82.2 / V2.84.1 — Cibles exprimées PAR PORTION (= par adulte équivalent).
  // Les valeurs `avgP/F/C` sont des sommes "par portion" (computeRecipeMacros
  // retourne par portion, computeDayMacros somme sans pondérer par
  // mealEquivalents). La comparaison doit donc se faire par adulte, pas
  // pour le foyer entier (sinon un foyer de 4 verrait sa cible × 4 mais sa
  // valeur observée restée par-portion → carence apparente fictive).
  //
  // V2.84.1 (#76 L2) — Protéines dynamiques selon profil + poids :
  // - healthy / non-sportif : 0.83 g/kg/j (ANSES/OMS)
  // - endurance_athlete : 1.3 g/kg/j (ACSM/AND/DC 2016, milieu 1.2-1.4)
  // - intermittent_athlete : 1.5 g/kg/j (Bangsbo, milieu 1.4-1.6)
  // - strength_athlete : 1.8 g/kg/j (milieu 1.6-2.2)
  // - rebalancing : 1.2 g/kg/j (déficit calorique, préservation masse)
  // Moyenne pondérée par adultEquivalent du foyer, poids par défaut 70 kg
  // si non saisi.
  const proteinTarget = householdProteinTarget(profile);
  // Lipides : 20-35 % AET ; on prend 30 % comme milieu de cible
  const fatTargetKcal = avgKcal * 0.30;
  const fatTarget = Math.round(fatTargetKcal / 9);
  // Glucides : 45-55 % AET ; cible 50 %
  const carbsTargetKcal = avgKcal * 0.50;
  const carbsTarget = Math.round(carbsTargetKcal / 4);
  return {
    avgDayProtein: Math.round(avgP * 10) / 10,
    avgDayFat: Math.round(avgF * 10) / 10,
    avgDayCarbs: Math.round(avgC * 10) / 10,
    avgDayKcal: Math.round(avgKcal),
    daysCovered,
    targets: {
      protein: proteinTarget,
      fat: fatTarget,
      carbs: carbsTarget,
    },
    // Ratios % AET pour info (UI peut afficher)
    proteinPctAet: avgKcal > 0 ? Math.round(avgP * 4 / avgKcal * 100) : 0,
    fatPctAet: avgKcal > 0 ? Math.round(avgF * 9 / avgKcal * 100) : 0,
    carbsPctAet: avgKcal > 0 ? Math.round(avgC * 4 / avgKcal * 100) : 0,
  };
}
// Tier d'une CG journalière par rapport au seuil foyer.
// Renvoie 'low' / 'medium' / 'high' / 'unknown'.
function dayCgTier(cgValue, householdTarget) {
  if (cgValue == null || !householdTarget) return "unknown";
  if (cgValue <= householdTarget.low) return "low";
  if (cgValue <= householdTarget.medium) return "medium";
  return "high";
}

// V2.99.30 — Allocation CG par repas pour filtre HARD AVANT pick.
// Cf. discussion 2026-05-18 (foyer 2×T2 ne pouvait pas générer un planning
// <80 CG/j) : le design pré-V2.99.30 vérifiait la CG en POST-pick journalier
// puis re-rollait la journée entière, sans contrainte amont par repas. Le
// boost circadien dans weightedPick était stochastique (×1.3/×0.5), pas
// bloquant. Pour les foyers stricts (T2/SOPK/Insulin/Gestationnel : cible
// 80/100), l'algo acceptait des combinaisons légales selon ses règles
// internes mais dépassant le cap foyer.
//
// V2.99.30 inverse la logique : on alloue un budget CG par repas
// proportionnel à la cible foyer ET à l'ordre stratégique des picks
// (breakfast → dinner → lunch → dessert → snack), puis on FILTRE le pool
// AVANT le weightedPick. La CG devient une contrainte HARD, plus un
// garde-fou ex-post.
//
// L'ordre breakfast → dinner → lunch → dessert → snack reflète la
// physiologie : sensibilité insuline minimale le soir (dinner contraint
// tôt), maximale le midi (lunch absorbe le résidu).
//
// `cgConsumedSoFar` permet la réallocation dynamique : si breakfast a
// consommé moins que son alloc, le surplus profite aux repas suivants.
//
// Retour `Infinity` si profil n'a pas de cap CG (endurance_athlete).
const MEAL_CG_WEIGHTS = {
  breakfast: 15,
  dinner:    25,
  lunch:     30,
  dessert:   20,
  snack:     10,
};
const MEAL_PICK_ORDER = ["breakfast", "dinner", "lunch", "dessert", "snack"];
function mealCgMax(cgBudgetDay, mealType, cgConsumedSoFar) {
  if (cgBudgetDay == null || cgBudgetDay <= 0) return Infinity;
  const idx = MEAL_PICK_ORDER.indexOf(mealType);
  if (idx < 0) return Infinity;
  const remainingMeals = MEAL_PICK_ORDER.slice(idx);
  const remainingWeight = remainingMeals.reduce((s, m) => s + MEAL_CG_WEIGHTS[m], 0);
  const remainingBudget = Math.max(0, cgBudgetDay - cgConsumedSoFar);
  if (remainingWeight === 0) return Infinity;
  return remainingBudget * (MEAL_CG_WEIGHTS[mealType] / remainingWeight);
}

// V2.77.0 → V2.78.x (issue #81 Module Réception) — Mode fête + compensation glycémique.
// Le seuil CG est plus tolérant ce jour-là. Les jours J-1 et J+1 d'un festif
// voient leur seuil CG cible réduit de 15 % (compensation, ADA 2023 Standards
// of Care, écarts ponctuels).
//
// Format slot.feast (3 versions historiques, lecture rétro-compatible) :
//   V2.77.0 initial   : `true`                                    → legacy = dinner, 1 plat
//   V2.77.2           : `"lunch"` | `"dinner"`                    → 1 plat sur lunch/dinner
//   V2.78.x (cible)   : `{meal, services, entryId, mainId, dessertId}` → 2 ou 3 services structurés
//
// Migration : pas de réécriture au load (lazy reading). Les helpers
// `slotFeastObj()` ci-dessous renvoient toujours un objet structuré normalisé
// même pour les formats legacy. La migration en écriture se fait au prochain
// appel de `setSlotFeast` / `regenerateFeastPart` (via FeastEditorDialog).
const FEAST_COMPENSATION_FACTOR = 0.85; // −15 %
// V2.77.2 / V2.78.x — Helper qui résout slot.feast → "dinner" | "lunch" | null
function slotFeastMeal(slot) {
  const v = slot?.feast;
  if (!v) return null;
  if (v === "dinner" || v === "lunch") return v;
  if (v === true) return "dinner"; // legacy V2.77.0
  if (typeof v === "object" && (v.meal === "lunch" || v.meal === "dinner")) return v.meal;
  return null;
}
function slotIsFeast(slot) {
  return slotFeastMeal(slot) !== null;
}
function slotIsFeastOnMeal(slot, meal) {
  return slotFeastMeal(slot) === meal;
}
// V2.78.x (#81 V2) — Normalise slot.feast vers un objet structuré pour la
// lecture. Renvoie {meal, services, entryId, mainId, dessertId} même pour
// les formats legacy (V1 → services:1, mainId = slot[meal], entry/dessert null).
function slotFeastObj(slot) {
  const meal = slotFeastMeal(slot);
  if (!meal) return null;
  const v = slot?.feast;
  if (typeof v === "object") {
    return {
      meal: v.meal,
      services: v.services ?? (v.entryId ? 3 : 2),
      entryId: v.entryId ?? null,
      mainId: v.mainId ?? null,
      dessertId: v.dessertId ?? null,
    };
  }
  // Legacy V1 : 1 plat seulement (entrée + dessert absents)
  return {
    meal,
    services: 1,            // sentinelle « legacy V1, à compléter »
    entryId: null,
    mainId: slot[meal] || null,
    dessertId: null,
  };
}
// V2.78.x — Helpers d'accès direct aux ids des composantes festives
function slotFeastMain(slot)    { return slotFeastObj(slot)?.mainId    ?? null; }
function slotFeastEntry(slot)   { return slotFeastObj(slot)?.entryId   ?? null; }
function slotFeastDessert(slot) { return slotFeastObj(slot)?.dessertId ?? null; }
function slotFeastServices(slot){ return slotFeastObj(slot)?.services  ?? 0; }
function slotFeastIsLegacyV1(slot) { return slotFeastObj(slot)?.services === 1; }
function dayHasFeast(weekMenu, day) {
  return slotIsFeast(weekMenu?.[day]);
}
// V2.177.1 — Voisins J-1 / J+1 sur les vraies dates, à travers les semaines (cf. makeSlotAt).
function isCompensationAt(slotAt, date) {
  if (!slotAt || !date) return false;
  return [-1, 1].some(off => slotIsFeast(slotAt(addDays(date, off))));
}
function compensatedCgTarget(target) {
  if (!target) return target;
  return {
    low: Math.round(target.low * FEAST_COMPENSATION_FACTOR),
    medium: Math.round(target.medium * FEAST_COMPENSATION_FACTOR),
  };
}
// Sur un jour festif, on relaxe la cible CG (le repas festif consomme la marge).
// Sur un jour de compensation (J-1/J+1), on serre la cible.
// Sinon : cible normale du foyer.
function dayCgTargetWithFeastAt(slotAt, date, baseTarget) {
  if (!baseTarget) return baseTarget;
  if (slotIsFeast(slotAt(date))) {
    // Seuil festif = +25 % temporaire (tolère le repas festif)
    return {
      low: Math.round(baseTarget.low * 1.25),
      medium: Math.round(baseTarget.medium * 1.25),
    };
  }
  if (isCompensationAt(slotAt, date)) {
    return compensatedCgTarget(baseTarget);
  }
  return baseTarget;
}
// ============================================================================
// Notation par membre du foyer (V2.29.0 — issue #19)
// ----------------------------------------------------------------------------
// Schema : ratings[recipeId] peut être :
// - un nombre 1..5 (ancien format global, rétrocompat — pré-V2.29)
// - un objet { [memberId]: 1..5 } (nouveau format par membre)
// Migration automatique à l'écriture (cf rateRecipe dans App).
// ============================================================================
function getMemberRating(ratings, recipeId, memberId) {
  const r = ratings?.[recipeId];
  if (r == null) return null;
  if (typeof r === "number") return r; // ancien format
  return r[memberId] ?? null;
}
// Renvoie la note effective d'une recette pour la génération.
// = moyenne pondérée par adultEquivalent des membres ayant noté.
// Default 3 (neutre) si aucun membre n'a noté.
// Pour l'ancien format global (number), retourne directement la note.
function getEffectiveRating(ratings, recipeId, profile) {
  const r = ratings?.[recipeId];
  if (r == null) return 3;
  if (typeof r === "number") return r;
  if (!profile?.members?.length) return 3;
  let weightSum = 0, weightedRating = 0;
  for (const m of profile.members) {
    const score = r[m.id];
    if (score == null) continue;
    const weight = adultEquivalent(m);
    weightSum += weight;
    weightedRating += score * weight;
  }
  return weightSum > 0 ? weightedRating / weightSum : 3;
}
// ============================================================================
// Calcul de coût recette à partir de data-prices (V2.13.0)
// ----------------------------------------------------------------------------
// Pour chaque ingrédient : convertir qty → grammes, lookup prix €/100g, sommer.
// Renvoie {cost, coverage, missing} où coverage est la fraction des grammes
// couverts par data-prices. Si certains ingrédients manquent, on extrapole pas
// — c'est juste une info pour décider du fallback.
// Le résultat est mémoïsé par recipe.id pour éviter les recalculs.
// ============================================================================
const _recipeCostCache = new Map();
function computeRecipeCost(recipe) {
  if (!recipe?.id) return null;
  if (_recipeCostCache.has(recipe.id)) return _recipeCostCache.get(recipe.id);
  let cost = 0, coveredG = 0, totalG = 0;
  const missing = [];
  for (const ing of (recipe.ing || [])) {
    const [name, qty, unit] = ing;
    // V2.138.0 — « Lentilles vertes cuites 150 g » = ≈ 58 g de lentilles sèches achetées.
    const g = nutriGrams(name, qty, unit, dataRef.glycemic(canonicalName(name)));
    if (g == null || g <= 0) continue;
    totalG += g;
    const p = dataRef.price(canonicalName(name));
    if (p) {
      coveredG += g;
      cost += g / 100 * p.price;
    } else {
      missing.push(name);
    }
  }
  const coverage = totalG > 0 ? coveredG / totalG : 0;
  const result = {cost: Math.round(cost * 100) / 100, coverage, missing};
  _recipeCostCache.set(recipe.id, result);
  return result;
}
// recipeEffectiveCost — wrapper qui décide entre prix calculé et legacy.
// Si la couverture est ≥ 80%, on utilise le calcul (sources auditables).
// Sinon, on tombe sur le `recipe.cost` legacy (calibré ×1.25 sur conso réelle).
// Ce seuil garantit la transition douce de la V2.12 vers la V2.13 sans casser
// l'expérience utilisateur sur les recettes où data-prices est incomplet.
const COST_COVERAGE_THRESHOLD = 0.80;
function recipeEffectiveCost(recipe) {
  if (!recipe) return 0;
  const computed = computeRecipeCost(recipe);
  if (computed && computed.coverage >= COST_COVERAGE_THRESHOLD) return computed.cost;
  return recipe.cost ?? 0;
}
// Rendu "joli" d'un nombre : fractions unicode pour ¼ ½ ¾ ⅓ ⅔ (tolérance ±0.03),
// sinon décimal arrondi au 0.1 avec virgule française.
function prettyNumber(qty) {
  const FRACS = [[0.25,"¼"],[1/3,"⅓"],[0.5,"½"],[2/3,"⅔"],[0.75,"¾"]];
  const whole = Math.floor(qty + 1e-9);
  const frac = qty - whole;
  if (Math.abs(frac) < 0.03) return String(whole);
  for (const [v, sym] of FRACS) {
    if (Math.abs(frac - v) < 0.03) return whole > 0 ? `${whole} ${sym}` : sym;
  }
  const rounded = Math.round(qty * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
}

// Formatage d'une quantité d'ingrédient dans une recette (avec fractions autorisées).
// name optionnel : si fourni et que l'unité est "u" et que l'ingrédient est un fruit/légume
// référencé, on affiche "N (≈Xg/pièce)" pour que l'utilisateur voie le poids d'une pièce.
function formatQty(qty, unit, name) {
  const u = dataRef.canonicalUnit(unit);
  // Unités discrètes (œuf, gousse, c.à.c, c.à.s, u, pincée…) : arrondi à
  // l'entier dès que qty ≥ 0,75. Sous ce seuil on garde l'affichage
  // fractionnaire (½ pomme, ¼ gousse, 0,5 c.à.c…) qui a du sens en cuisine.
  const isDiscrete = dataRef.isDiscreteUnit(u);
  if (u === "u" && name) {
    const w = dataRef.produceUnitWeight(canonicalName(name));
    if (w) {
      const displayQty = qty >= 0.75 ? Math.round(qty) : qty;
      const display = qty >= 0.75 ? String(displayQty) : prettyNumber(qty);
      const total = Math.round(displayQty * w);
      return `${display} u (≈${w} g/pièce soit ${total} g)`;
    }
  }
  if (isDiscrete && qty >= 0.75) {
    return `${Math.round(qty)} ${dataRef.unitLabel(unit, Math.round(qty))}`;
  }
  const rounded = Math.round(qty * 10) / 10;
  const asStr = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
  return `${asStr} ${dataRef.unitLabel(unit, rounded)}`;
}
// ----- Canonicalisation des ingrédients pour la liste de courses -----------
// On agrège les ingrédients équivalents (Avocat / Avocat mûr / Avocats →
// "Avocat") pour ne pas avoir 2 lignes pour la même chose, et pour mieux
// déclencher la conversion kg/L (totaux fusionnés plus élevés).
// Note : la canonicalisation et la classification des unités sont désormais
// portées par dataRef.canonicalUnit() / dataRef.isDiscreteUnit() (cf. data-units).
// Canonicalisation du nom : minuscule, sans accents, sans parenthèses, sans
// qualificatifs ("mûr", "frais", "en boîte", etc.), au singulier.
function canonicalName(name) {
  let n = (name || "").toString().trim().toLowerCase();
  n = n.replace(/œ/g, "oe").replace(/æ/g, "ae");
  // strip accents
  n = n.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // V2.99.61 — neutralise apostrophes et tirets pour l'agrégation panier :
  // « za'atar » = « zaatar », « ras el-hanout » = « ras el hanout ». Appliqué
  // uniformément → aucun risque de fusion erronée, élimine cette classe de doublons.
  n = n.replace(/['’ʼ‘]/g, "");
  n = n.replace(/-/g, " ");
  // remove parenthetical content : "Citron (jus)" → "Citron"
  n = n.replace(/\s*\([^)]*\)\s*/g, " ");
  // remove tail descriptors after comma : "Citron, jus" → "Citron"
  n = n.replace(/,.*$/, "");
  // remove qualifiers that don't change the shopping item
  // V2.43.2 — strip multi-mot d'abord (le \b ne marche pas sur des espaces).
  // « Cannelle en poudre » → « Cannelle ». Idem « Curry en poudre ».
  n = n.replace(/\ben poudre\b/g, " ");
  // V2.43.2 :
  //  - Retiré `complet/complete/entier/entiere` : ces qualifiers SONT porteurs
  //    de sens en liste de courses (Riz complet ≠ Riz blanc, Lait entier ≠
  //    Lait écrémé, Pain complet ≠ Pain blanc).
  //  - Ajouté `moulu/moulue/moulus/moulues` : pour merger « Cumin » et
  //    « Cumin moulu » qui sont le même item shopping (épice = poudre par
  //    défaut). Idem coriandre, gingembre.
  // V2.74.0 — Retiré 7 familles de qualifiers porteurs de sens shopping
  // (rayons distincts au magasin) :
  //  - `fume*` : Saumon fumé ≠ Saumon frais, Magret fumé ≠ Magret frais,
  //    Paprika fumé (pimentón ahumado) ≠ Paprika doux, Tofu fumé ≠ Tofu.
  //  - `frais*` : Gingembre frais (rayon légumes) ≠ Gingembre moulu (épices),
  //    Thym/Basilic/Romarin/Aneth frais (botte herbes) ≠ séchés (pot épices),
  //    Saumon frais ≠ Saumon fumé, Thon frais (steak) ≠ Thon en boîte.
  //  - `sec/seche*` : Abricots secs (épicerie sucrée) ≠ Abricots frais,
  //    Raisins secs ≠ Raisins frais, herbes séchées ≠ fraîches.
  //  - `congele*/surgele*` : Banane congelée ≠ Banane fraîche, Fraises/
  //    Mangue surgelées (rayon surgelés) ≠ fraîches.
  //  - `en boite*/en bocal` : Thon en boîte au naturel ≠ Thon frais,
  //    Tomates en boîte ≠ Tomates fraîches.
  //  - `nature` : Yaourt nature ≠ aromatisé, Thon au naturel ≠ Thon à l'huile.
  // Restent strippés : mur (mûr, pas d'impact rayon), cuit (en pratique nos
  // recettes utilisent toujours les variantes cuites pour les légumineuses
  // — pois chiches/haricots — qui se trouvent au même rayon), egoutte (action
  // de prépa), moulu, bio, taille (gros/petit/jeune).
  // V2.138.0 — « nouveau / nouvelle » ne sont plus retirés : un oignon nouveau
  // (vendu en botte, ≈ 35 g) n'est pas un oignon (≈ 100 g), ni en liste de
  // courses ni en poids. Pluriels ramenés au singulier (« nouveaux » → « nouveau »).
  n = n.replace(/\bnouveaux\b/g, "nouveau").replace(/\bnouvelles\b/g, "nouvelle");
  const descriptors = /\b(mur|mure|murs|mures|cuit|cuite|cuits|cuites|degoutte|degouttee|egoutte|egouttee|moulu|moulue|moulus|moulues|bio|jeune|grosse|gros|petite|petit)\b/g;
  n = n.replace(descriptors, " ");
  // collapse spaces
  n = n.replace(/\s+/g, " ").trim();
  // V2.43.4 — Nettoyage trailing « ou » : « Framboises fraîches ou
  // surgelées » → après strip → « framboises ou ». Le « ou » seul
  // n'a plus de sens → on l'enlève. Mais on garde « ou » entre deux
  // mots significatifs (ex « mache ou roquette »).
  n = n.replace(/\sou\s*$/, "").trim();
  // singularize each word >3 chars finissant en "s" (sauf as/os/us/is comme "ananas", "pois", "riz")
  n = n.split(" ").map(w => {
    if (w.length > 3 && w.endsWith("s") && !/(as|os|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }).join(" ");
  return n;
}
// Renvoie le label affiché (canonique en majuscule initiale)
function displayCanonName(canon) {
  if (!canon) return "";
  return canon.charAt(0).toUpperCase() + canon.slice(1);
}
// V2.118.1 — Libellé affiché d'un article agrégé : le nom tel qu'écrit dans
// les recettes (accents, apostrophes, option entre parenthèses — règle
// « dénominations » de CLAUDE.md), le plus fréquent parmi ceux qui
// correspondent exactement à l'article. À défaut (ex. « Pomme râpée » rangée
// sous « Pomme »), le nom canonique. Avant : « Huile dolive », « Pates completes ».
function pickDisplayLabel(labels, canon) {
  let best = null, n = 0;
  for (const [lab, c] of Object.entries(labels || {})) {
    if (c > n && canonicalName(lab) === canon) { best = lab; n = c; }
  }
  return best || displayCanonName(canon);
}

// Fruits/légumes : la table de poids/pièce vit désormais dans <script id="data-ingredients">,
// et la résolution se fait via dataRef.produceUnitWeight() (cf. couche d'accès données).
// Descripteurs de préparation ("râpée", "hachée", "pelée"...) stripés SEULEMENT
// pour les produce : permet de fusionner "Pomme râpée" et "Pomme" au panier.
// On ne le fait pas globalement car ces descripteurs sont porteurs de sens
// pour d'autres catégories (ex : "Dinde hachée" ≠ "Dinde", "Tomates pelées" en pantry).
const PRODUCE_PREP_RE = /\b(bien|rape|rapee|rapes|rapees|hache|hachee|haches|hachees|emince|emincee|eminces|emincees|mixe|mixee|mixes|mixees|coupe|coupee|coupes|coupees|pele|pelee|peles|pelees|ecosse|ecossee|ecosses|ecossees|blanchi|blanchie|blanchis|blanchies)\b/g;
function stripProducePrep(canonName) {
  const s = (canonName || "").replace(PRODUCE_PREP_RE, " ").replace(/\s+/g, " ").trim();
  return s || canonName;
}

// V2.42.0 — Conversion des unités cuillère/pincée vers grammes (épices) ou ml
// (liquides aromatiques) pour l'agrégation de la liste de courses. Évite la
// redondance "3 lignes pour le même curry" quand des recettes utilisent
// c.à.c, c.à.s ou pincée pour un même ingrédient.
// Conventions culinaires standard : 1 c.à.c = 5 ml ou 2 g, 1 c.à.s = 15 ml ou
// 6 g, 1 pincée = 0,5 g.
const SPOON_TO_GRAMS = {"c.à.c": 2, "c.à.s": 6, "pincée": 0.5};
const SPOON_TO_ML = {"c.à.c": 5, "c.à.s": 15};
const LIQUID_AROMATIC_KEYS = ["huile", "vinaigre", "sauce", "lait", "jus", "sirop", "miel", "creme"];
function isLiquidAromatic(canonName) {
  if (!canonName) return false;
  // V2.140.4 — « commence par » : « Thon à l'huile » n'est pas un liquide (était compté en ml).
  return LIQUID_AROMATIC_KEYS.some(k => canonName.startsWith(k));
}
// V2.43.2 — Conversions herbes fraîches : bouquet / feuille / branche → g
// par herbe (les bouquets pèsent différemment selon l'herbe). Default si
// herbe inconnue : valeurs moyennes.
const HERB_BOUQUET_G = {default: 30, "menthe": 30, "menthe fraiche": 30, "persil": 40, "persil plat": 40, "basilic": 30, "coriandre": 30, "coriandre fraiche": 30, "ciboulette": 25, "estragon": 25, "aneth": 30};
const HERB_FEUILLE_G = {default: 0.3, "basilic": 0.5, "menthe": 0.3, "menthe fraiche": 0.3, "coriandre fraiche": 0.2, "laurier": 0.2, "feuille de laurier": 0.2};
// V2.138.1 — « Céleri branche, 1 branche » était compté 4 g (poids d'un brin d'herbe) au lieu d'une côte de céleri.
const HERB_BRANCHE_G = {default: 4, "celeri branche": 40, "thym": 2, "thym frais": 2, "thym seche": 2, "romarin": 3, "romarin frais": 3, "romarin seche": 3, "persil plat": 3, "menthe": 5, "menthe fraiche": 5};
const HERB_KEYWORDS = ["menthe", "persil", "basilic", "coriandre", "ciboulette", "estragon", "aneth", "thym", "romarin", "cerfeuil", "laurier"];
function isHerbFresh(canonName) {
  if (!canonName) return false;
  return HERB_KEYWORDS.some(h => canonName.includes(h));
}

// Renvoie {qty, unit} converti vers une unité de base si applicable, sinon null.
// V2.43.2 : règles élargies pour fusionner les redondances de cuillère.
//  - épices c.à.c/c.à.s/pincée → g (inchangé V2.42.0)
//  - pantry/dairy LIQUIDE aromatique c.à.c/c.à.s → ml (inchangé V2.42.0)
//  - pantry/dairy AUTRE (graines, cacao, tahini, farines, levures…) en
//    c.à.c/c.à.s/pincée → g (NOUVEAU V2.43.2)
//  - produce HERBE FRAÎCHE bouquet/feuille/branche → g via table par herbe
//    (NOUVEAU V2.43.2)
//  - produce HERBE FRAÎCHE c.à.c/c.à.s/pincée → g via SPOON_TO_GRAMS
//    (NOUVEAU V2.43.2)
// V2.55.0 — Racines/rhizomes frais saisis en cm, c.à.c, c.à.s ou g
// dans les recettes (typiquement le gingembre frais). On les normalise
// vers g pour fusionner avec les versions épice/poudre du même item.
const ROOT_FRESH_KEYWORDS = ["gingembre", "curcuma frais", "raifort"];
const ROOT_CM_TO_G = {default: 5, "gingembre": 5, "gingembre frais": 5, "curcuma frais": 4, "raifort": 8};
function isFreshRoot(canonName) {
  if (!canonName) return false;
  return ROOT_FRESH_KEYWORDS.some(k => canonName.includes(k));
}
function unitConvertForAggregation(qty, unit, canonName, category) {
  if (category === "spices") {
    const f = SPOON_TO_GRAMS[unit];
    if (f != null) return {qty: qty * f, unit: "g"};
  } else if (category === "pantry" || category === "dairy") {
    if (isLiquidAromatic(canonName)) {
      const f = SPOON_TO_ML[unit];
      if (f != null) return {qty: qty * f, unit: "ml"};
      // V2.55.0 — Saisie directe en g d'un liquide aromatique : on
      // convertit en ml (densité ≈ 1.0 pour huiles/miel/lait/sirop ;
      // approximation acceptable pour fusion liste de courses) afin
      // que les saisies hétérogènes g/ml/cuillères convergent vers ml.
      if (unit === "g") return {qty: qty, unit: "ml"};
    } else {
      // Default pantry/dairy non-liquide : conversion en grammes.
      const f = SPOON_TO_GRAMS[unit];
      if (f != null) return {qty: qty * f, unit: "g"};
    }
  } else if ((category === "produce" || category === "spices") && isHerbFresh(canonName)) {
    // V2.43.4 — Élargi à `spices` car certaines herbes (thym, laurier,
    // romarin) sont parfois en spices (séché en branche/feuille) et
    // doivent aussi se convertir pour fusionner avec leur version produce.
    if (unit === "bouquet") {
      const g = HERB_BOUQUET_G[canonName] ?? HERB_BOUQUET_G.default;
      return {qty: qty * g, unit: "g"};
    }
    if (unit === "feuille") {
      const g = HERB_FEUILLE_G[canonName] ?? HERB_FEUILLE_G.default;
      return {qty: qty * g, unit: "g"};
    }
    if (unit === "branche" || unit === "brin") {
      const g = HERB_BRANCHE_G[canonName] ?? HERB_BRANCHE_G.default;
      return {qty: qty * g, unit: "g"};
    }
    const f = SPOON_TO_GRAMS[unit];
    if (f != null) return {qty: qty * f, unit: "g"};
  } else if (category === "produce" && isFreshRoot(canonName)) {
    // V2.55.0 — Gingembre frais (et autres rhizomes) saisis en cm, cuillères
    // ou g. Tout converger vers g pour fusion.
    if (unit === "cm") {
      const g = ROOT_CM_TO_G[canonName] ?? ROOT_CM_TO_G.default;
      return {qty: qty * g, unit: "g"};
    }
    const f = SPOON_TO_GRAMS[unit];
    if (f != null) return {qty: qty * f, unit: "g"};
  }
  return null;
}
// Renvoie un hint type "≈ 1 c.à.s + 1 c.à.c" pour aider l'utilisateur à doser
// sans balance/verre doseur. Null si non pertinent (qty trop petite ou trop
// grande pour qu'une équivalence cuillère soit utile).
function formatSpoonHint(qty, unit) {
  if (unit === "g" && qty >= 1.5 && qty < 50) {
    const cas = Math.floor((qty + 0.0001) / 6);
    const rest = qty - cas * 6;
    const cac = Math.round(rest / 2);
    const parts = [];
    if (cas > 0) parts.push(`${cas} c.à.s`);
    if (cac > 0) parts.push(`${cac} c.à.c`);
    return parts.length ? `≈ ${parts.join(" + ")}` : null;
  }
  if (unit === "ml" && qty >= 4 && qty < 100) {
    const cas = Math.floor((qty + 0.0001) / 15);
    const rest = qty - cas * 15;
    const cac = Math.round(rest / 5);
    const parts = [];
    if (cas > 0) parts.push(`${cas} c.à.s`);
    if (cac > 0) parts.push(`${cac} c.à.c`);
    return parts.length ? `≈ ${parts.join(" + ")}` : null;
  }
  return null;
}

// Format spécifique liste de courses :
//   - produce en "u" avec poids connu → "N (≈Xg/pièce)" (N arrondi entier sup.)
//   - produce en "g" (vendu au poids) → arrondi au multiple de 50g (<500) ou 100g (≥500)
//   - g/ml → kg/L au-delà de 1000
//   - g/ml < 100 → hint cuillère "(≈ 1 c.à.s + 1 c.à.c)" si pertinent (V2.42.0)
//   - unités discrètes (u, gousse, tranche...) → entier supérieur (ceil)
function formatQtyShopping(qty, unit, name, category) {
  const u = dataRef.canonicalUnit(unit);
  const canon = name ? canonicalName(name) : null;
  const weight = canon ? dataRef.produceUnitWeight(canon) : null;
  // V2.140.5 — Agrumes : jus en ml avec l'équivalent en fruits ; zeste = fruits non traités.
  if (canon && category === "produce") {
    const jm = canon.match(/^jus d(?:e )?(.+)$/); // « jus de citron », « jus dorange »
    if (jm && JUICE_ML_PER_FRUIT[jm[1]] && u === "ml") {
      const n = Math.max(1, Math.ceil(qty / JUICE_ML_PER_FRUIT[jm[1]] - 0.15));
      return `${Math.round(qty)} ml (≈ ${n} ${pluralFruit(jm[1], n)})`;
    }
    if (/ pour le zeste$/.test(canon) && u === "u") {
      const n = Math.max(1, Math.ceil(qty - 0.15));
      return `${n} (peau non traitée)`;
    }
  }
  // V2.140.0 — Herbes fraîches : on les achète en bouquet. « 2 bouquets (≈ 70 g) ».
  if (u === "g" && category === "produce" && canon && isHerbFresh(canon)) {
    const bq = HERB_BOUQUET_G[canon] ?? Object.entries(HERB_BOUQUET_G).find(([k]) => k !== "default" && canon.startsWith(k))?.[1];
    if (bq) {
      const n = Math.max(1, Math.ceil(qty / bq - 0.15)); // 1,1 bouquet → 1 (tolérance)
      return `${n} bouquet${n > 1 ? "s" : ""} (≈ ${Math.round(qty)} g)`;
    }
  }
  // Produce "vendu au poids" → arrondi aux paliers 50g / 100g (avant conversion kg)
  if (u === "g" && category === "produce") {
    let rounded;
    if (qty < 500) rounded = Math.ceil(qty / 50) * 50;
    else rounded = Math.ceil(qty / 100) * 100;
    if (rounded >= 1000) {
      const kg = Math.round((rounded / 1000) * 100) / 100;
      const asStr = Number.isInteger(kg) ? String(kg) : String(kg).replace(".", ",");
      return `${asStr} kg`;
    }
    return `${rounded} g`;
  }
  if ((u === "g") && qty >= 1000) {
    const kg = qty / 1000;
    const rounded = Math.round(kg * 100) / 100;
    const asStr = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
    return `${asStr} kg`;
  }
  if ((u === "ml") && qty >= 1000) {
    const l = qty / 1000;
    const rounded = Math.round(l * 100) / 100;
    const asStr = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
    return `${asStr} L`;
  }
  // V2.42.0 — Petites quantités en g/ml hors produce : arrondi pratique +
  // hint cuillère pour éviter de devoir peser pour 5 g de curry.
  if (u === "g" && category !== "produce") {
    const rounded = qty >= 100 ? Math.round(qty / 5) * 5 : Math.round(qty * 10) / 10;
    const asStr = Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(".", ",");
    const hint = formatSpoonHint(rounded, "g");
    return hint ? `${asStr} g (${hint})` : `${asStr} g`;
  }
  if (u === "ml") {
    const rounded = qty >= 100 ? Math.round(qty / 5) * 5 : Math.round(qty);
    const asStr = String(rounded);
    const hint = formatSpoonHint(rounded, "ml");
    return hint ? `${asStr} ml (${hint})` : `${asStr} ml`;
  }
  if (dataRef.isDiscreteUnit(u)) {
    const ceiled = Math.ceil(qty - 1e-9); // 1.7 → 2, 4.0 → 4 (tolérance flottants)
    if (u === "u") {
      if (weight) return `${ceiled} (≈${weight} g/pièce)`;
      return `${ceiled}`;
    }
    return `${ceiled} ${dataRef.unitLabel(u, ceiled)}`;
  }
  return formatQty(qty, unit, name);
}

// ----- Helpers temps (préparation / cuisson / repos) -----------------------
// Une recette peut déclarer :
//   prep    : minutes de préparation active (obligatoire)
//   cook    : minutes de cuisson (obligatoire)
//   rest    : minutes de repos passif / frigo (optionnel)
//   advance : délai minimum avant service ("30min" | "1h" | "2h" | ... | "veille")
// Le temps "actif" pour le planning = prep+cook. Le rest est affiché à part.
function recipeActiveMinutes(recipe) {
  return (recipe.prep || 0) + (recipe.cook || 0);
}
function recipeRestMinutes(recipe) {
  return recipe.rest || 0;
}
// Retourne un objet {icon, label, shortLabel, minutes} si avance requise, sinon null.
function recipeAdvanceInfo(recipe) {
  if (!recipe.advance) return null;
  const adv = String(recipe.advance).toLowerCase().trim();
  if (adv === "veille" || adv === "nuit" || adv === "overnight") {
    return {icon: "🌙", label: "La veille", shortLabel: "veille", minutes: 720};
  }
  const m = adv.match(/^(\d+)\s*h$/);
  if (m) {
    const h = parseInt(m[1], 10);
    return {icon: "⏰", label: `${h}h à l'avance`, shortLabel: `${h}h`, minutes: h * 60};
  }
  const mm = adv.match(/^(\d+)\s*min$/);
  if (mm) {
    const mins = parseInt(mm[1], 10);
    return {icon: "⏰", label: `${mins}min à l'avance`, shortLabel: `${mins}min`, minutes: mins};
  }
  // V2.160.2 — Texte libre (« 4h au frais (idéalement la veille) ») : le libellé
  // court ne garde que la durée, sinon il déborde sur les tuiles voisines de la
  // fiche recette. Le texte complet reste disponible dans `note`.
  const note = String(recipe.advance).trim();
  const dur = adv.match(/(\d+)\s*h\s*(\d+)?|(\d+)\s*min/);
  const night = adv.search(/veille|nuit/);
  if (night >= 0 && (!dur || night < dur.index)) {
    return {icon: "🌙", label: "La veille", shortLabel: "veille", minutes: 720, note};
  }
  if (dur) {
    const minutes = dur[3] ? parseInt(dur[3], 10) : parseInt(dur[1], 10) * 60 + parseInt(dur[2] || 0, 10);
    const short = dur[3] ? `${dur[3]}min` : `${dur[1]}h${dur[2] || ""}`;
    return {icon: "⏰", label: `${short} à l'avance`, shortLabel: short, minutes, note};
  }
  return {icon: "⏰", label: adv, shortLabel: "⚠", minutes: 0, note};
}
// Libellé concis pour l'affichage (rest mis à part).
// Ex: "15min" ou "15min + 2h repos"
function recipeTimeLabel(recipe) {
  const active = recipeActiveMinutes(recipe);
  const rest = recipeRestMinutes(recipe);
  if (!rest) return `${active}min`;
  const restStr = rest >= 60
    ? (rest % 60 === 0 ? `${rest / 60}h` : `${Math.floor(rest / 60)}h${rest % 60}`)
    : `${rest}min`;
  return `${active}min + ${restStr} repos`;
}

// ----- Storage (V2 — modèle multi-tenant household/user) -------------------
// V1 (legacy)  : un seul "profile" + "menus" plats dans localStorage.
// V2 (actuel)  : structure préfigurant la BDD multi-compte :
//   { schema:2, users:{[id]:User}, households:{[id]:Household}, session:{activeUserId, activeHouseholdId} }
//
// Pour ne pas avoir à toucher tous les composants, le RUNTIME state (vu par
// React) reste plat avec les champs `profile`, `menus`, `ratings`, etc. — c'est
// une **projection** du household actif. À l'enregistrement, on re-projette en
// V2 dans le localStorage. Les composants ne savent pas (encore) qu'un modèle
// household existe — ils continueront à fonctionner tels quels.
//
// Migration V1 → V2 : automatique au chargement. V1 est conservé en backup.
const STORAGE_KEY_V1 = "menu-ig-bas-v1";
const STORAGE_KEY_V2 = "menu-ig-bas-v2";
// V3.0 Phase 0.7 — Schéma user-data le plus récent que CE build sait lire ET
// écrire. Garde anti-downgrade (B3) : si on charge des données d'un `schema`
// SUPÉRIEUR (course de cache : un appareil a déjà la V-suivante), on passe en
// LECTURE SEULE plutôt que d'écraser/tronquer des données plus récentes.
// À incrémenter en MÊME TEMPS qu'on introduit une migration vers un schéma N+1.
const SUPPORTED_SCHEMA = 2;
// Snapshots automatiques pré-migration (B1) : clé `menu-ig-bas-backup-<from>-<ISO>`.
const BACKUP_KEY_PREFIX = "menu-ig-bas-backup-";
const BACKUP_KEEP = 3; // on ne conserve que les 3 plus récents
// Champs reconnus dans `preferences` d'un household (whitelist anti-pollution).
const PREF_KEYS = ["location","globalAllergies","globalExclusions","budgetWeekly","budgetTolerance","equipment","maxPrepMinutes","maxPrepMinutesWeekend","skillLevel","dessertTime","snackEnabled","shoppingDay","preferredCuisines","batchCookingEnabled","batchCookingTarget","batchCookingDay","leftoverSuggestionsEnabled","journalEnabled","includeOutOfSeason","guestRatios","shoppingSubgroups","preferCommonIngredients","campingMode","allergenTaxonomy","allergenNotice"];
function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
}
function emptyHouseholdPreferences() {
  return {
    location: "",
    globalAllergies: [],
    allergenTaxonomy: 2,
    globalExclusions: [],
    budgetWeekly: 120,
    // Tolérance budget en % (V2.11.0) : Strict (0) / 5 / 10 / 15 / 20.
    // Le menu ne doit pas dépasser budgetWeekly × (1 + budgetTolerance/100).
    budgetTolerance: 10,
    equipment: ["stove","oven","bowl"],
    maxPrepMinutes: 45,
    // V2.99.2 — Cap temps de prep différencié semaine vs weekend.
    // Cas d'usage : actifs ont peu de temps lun-ven (default 45 min),
    // mais peuvent cuisiner plus longtemps sam-dim (default 90 min).
    // Si non défini (anciens foyers), fallback sur maxPrepMinutes.
    maxPrepMinutesWeekend: 90,
    skillLevel: 2,
    dessertTime: "dinner",
    snackEnabled: false,
    // shoppingDay (V2.25.0) : jour de référence pour la "semaine de menu",
    // typiquement le jour des courses. 0=dimanche, 1=lundi, ..., 6=samedi
    // (convention JavaScript Date.getDay()). Default 1 (lundi) =
    // comportement historique. Pour l'instant, n'affecte que l'ordre
    // d'affichage des jours dans le planning. Le stockage interne et les
    // calculs de fenêtre 7-jours restent alignés sur lundi (à refactorer
    // en V2.26.0+ si besoin remonté).
    shoppingDay: 1,
    // V2.40.0 (issue #2) — Cuisines préférées du foyer (max 3, ids dans
    // data-cuisines, hors "universel"). Vide = pondération neutre. Sinon,
    // pickFromPool applique un boost ×2 sur les recettes dont
    // recipe.cuisine ∈ preferredCuisines (cible ~50 % de share).
    preferredCuisines: [],
    // V2.47.0 (issue #12) — Mode batch cooking : génération qui privilégie
    // les recettes `batch-friendly` pour permettre une session de
    // préparation groupée le week-end. 3 paramètres :
    // - batchCookingEnabled : toggle global du foyer (défaut OFF).
    //   Override possible par semaine via menus[wk].batchCookingActive.
    // - batchCookingTarget : nombre de jours batch-friendly cibles sur 7
    //   (range 3-7, défaut 5). L'algo force ce nombre de slots batch-friendly
    //   pour lunch ET dinner.
    // - batchCookingDay : jour de la session batch (0=dim, 1=lun,…,6=sam,
    //   convention JS Date.getDay()). Défaut = shoppingDay+1 % 7
    //   (lendemain des courses, intuitif).
    batchCookingEnabled: false,
    batchCookingTarget: 5,
    batchCookingDay: 2,
    // V2.50.0 (issue #13) — Mode suggestions de réutilisation des restes.
    // Si ON et batch cooking OFF cette semaine, le composant LeftoverSuggestions
    // détecte les paires (recette J → recette J+1/J+2) où une recette
    // produces un terme de LEFTOVER_TERMS et la suivante peut le consommer.
    // Suggestion non-bloquante (popup avec bouton Appliquer / Ignorer).
    leftoverSuggestionsEnabled: true,
    // V2.52.0 (issue #24) — Journal bien-être : saisie hebdo de 3 indicateurs
    // (énergie, digestion, sommeil) + notes libres, stockés dans
    // household.journal[weekKey]. Désactivé par défaut (opt-in non envahissant).
    // Afficher / masquer les composants JournalEntry et JournalHistory.
    journalEnabled: false,
    // V2.65.0 (issue #4) — Toggle "Inclure recettes hors saison".
    // Si OFF (défaut) : matchesSeason filtre dur sur la saison de la
    // semaine courante. Si ON : pas de filtre saison ; les recettes hors
    // saison apparaissent dans les pools de génération + bibliothèque,
    // avec un badge ⚠ saisonnalité affiché sur leurs cartes / fiche
    // pour informer l'utilisateur du choix qu'il fait.
    includeOutOfSeason: false,
    // V2.75.0 (issue #79 Module Réception) — Ratios portion des 4 catégories
    // d'invités ponctuels. Cohérent avec adultEquivalent() : adulte 1.0,
    // ado 1.2 (pic appétit), enfant 0.55, petit enfant 0.35. Paramétrable
    // dans SettingsView car les goûts varient (certains enfants mangent
    // comme un adulte, certains ados sont moins gourmands).
    guestRatios: defaultGuestRatios(),
    // V2.92.0 (issue #93) — Sous-groupes dans la liste de courses (au sein
    // de chaque catégorie, regroupement par rayon : épices vs herbes
    // séchées, fromages vs yaourts, féculents secs vs huiles, etc.).
    // Inférence regex sur le nom canonisé — pas de modif data-ingredients.
    // Default ON ; toggle dans SettingsView pour user qui préfère la
    // flat list alphabétique historique.
    shoppingSubgroups: true,
    // V2.97.0 (issue #3) — Filtrage géographique simplifié : si ON, l'algo
    // pénalise (×0.3) les recettes taggées `epicerie-specialisee` (= contiennent
    // ≥2 ingrédients non trouvables en grande surface française standard,
    // comme tomatille, paneer, citron confit, chaat masala, etc.).
    // Pas un filtre dur — l'utilisateur garde accès aux recettes en bibliothèque,
    // mais elles seront rarement piochées par l'algo.
    // Default OFF : pas de pénalité, comportement historique.
    preferCommonIngredients: false,
    // V3.0 (issue #98) — Mode « Vacances / camping – cuisine limitée ».
    // Si ON : la génération ignore l'équipement réel du foyer et se limite
    // aux recettes réalisables au réchaud à gaz (eq ⊆ {stove, bowl}), et
    // booste les recettes `no-cook` (fortes chaleurs / panne de gaz). Le
    // champ `equipment` est conservé et restauré en désactivant le mode.
    // Default OFF : comportement historique (équipement du foyer). Pensé
    // comme un toggle temporaire à activer le temps des vacances.
    campingMode: false,
  };
}
function emptyHousehold(id) {
  return {
    id,
    members: [{id:1, name:"Adulte 1", birthYear: new Date().getFullYear() - 40, sex:"F", allergies:[], exclusions:[], healthProfile:"healthy"}],
    preferences: emptyHouseholdPreferences(),
    menus: {},
    ratings: {},
    pantry: {},
    // V2.99.81 (issue #98) — Ajouts manuels à la liste de courses, par
    // semaine : { [weekKey]: "texte libre multi-lignes" }. Pour noter des
    // produits hors recettes (hygiène, entretien…) et n'avoir qu'UNE liste.
    manualItems: {},
    journal: {},
    // V2.62.0 (issue #20) — Favoris au niveau du foyer (un set de
    // recipe IDs). Boost ×1.3 dans pickFromPool. Filtrable en
    // bibliothèque. Distinct de la notation 1-5★ (qui est par membre).
    favorites: [],
    settings: { onboarded: false, hasSeenTutorial: false },
  };
}
function emptyV2State() {
  const userId = makeId("u");
  const householdId = makeId("h");
  return {
    schema: 2,
    users:      { [userId]:      { id: userId, name: "Utilisateur", householdId, createdAt: new Date().toISOString() } },
    households: { [householdId]: emptyHousehold(householdId) },
    session:    { activeUserId: userId, activeHouseholdId: householdId },
  };
}
// Convertit un état V1 (profile + menus + ratings + pantryChecks + journal)
// en état V2 multi-tenant : un user, un household qui hérite des données.
function migrateV1toV2(v1) {
  const userId = makeId("u");
  const householdId = makeId("h");
  const prevProfile = v1.profile || {};
  const {members = [{id:1, name:"Adulte 1", birthYear: new Date().getFullYear() - 40, sex:"F"}], ...prefsFromProfile} = prevProfile;
  // Backfill V2.8.1 : si un membre a `age` mais pas `birthYear`, on déduit
  // l'année de naissance approximative (à ±1 an près, l'utilisateur peut
  // affiner). On garde `age` côté donnée pour rétrocompat éventuelle, mais
  // memberAge() préférera birthYear.
  const currentYear = new Date().getFullYear();
  const migratedMembers = members.map(m =>
    (m.birthYear || !m.age) ? m : {...m, birthYear: currentYear - m.age}
  );
  return {
    schema: 2,
    users:      { [userId]: { id: userId, name: "Utilisateur", householdId, createdAt: new Date().toISOString() } },
    households: {
      [householdId]: {
        id: householdId,
        members: migratedMembers,
        preferences: { ...emptyHouseholdPreferences(), ...prefsFromProfile },
        menus:    v1.menus        || {},
        ratings:  v1.ratings      || {},
        pantry:   v1.pantryChecks || {},
        manualItems: v1.manualItems || {},
        journal:  v1.journal      || {},
        settings: { onboarded: !!v1.onboarded },
      }
    },
    session: { activeUserId: userId, activeHouseholdId: householdId },
  };
}
// Projette un état V2 en runtime state plat (compatibilité composants).
function projectRuntime(v2) {
  const ah = v2.session.activeHouseholdId;
  const h = v2.households[ah] || emptyHousehold(ah);
  return {
    onboarded:    !!h.settings?.onboarded,
    // V2.57.0 (issue #84) — Tour onboarding affiché 1× après le setup.
    // Re-déclenchable via Settings → bouton "Refaire le tutoriel".
    hasSeenTutorial: !!h.settings?.hasSeenTutorial,
    // Consentement RGPD donné une fois et persisté (V2.11.0+).
    // Si null/undefined → l'app affiche le modal de bienvenue bloquant.
    consentedAt:  h.settings?.consentedAt || null,
    profile:      { ...h.preferences, members: h.members },
    menus:        h.menus    || {},
    ratings:      h.ratings  || {},
    pantryChecks: h.pantry   || {},
    // V2.99.81 (#97) — backfill lecture : états V2 antérieurs n'ont pas le champ.
    manualItems:  h.manualItems || {},
    journal:      h.journal  || {},
    favorites:    h.favorites || [],
    // Données multi-tenant brutes — préfixées `_` pour signaler qu'elles
    // ne doivent pas être lues/écrites directement par les composants.
    // À terme, exposées via un module `dataUser` (commutation de household, etc.).
    _schema:      2,
    _users:       v2.users,
    _households:  v2.households,
    _session:     v2.session,
  };
}
// Écrit le runtime state (vue projetée) dans le V2 shape pour persistance.
// Ne modifie que le household actif : les autres restent intacts (multi-foyer).
function applyRuntimeToV2(runtime) {
  const ah = runtime._session.activeHouseholdId;
  const prevHouse = runtime._households[ah] || emptyHousehold(ah);
  const {members, ...flatPrefs} = runtime.profile || {};
  const preferences = {};
  PREF_KEYS.forEach(k => { if (flatPrefs[k] !== undefined) preferences[k] = flatPrefs[k]; });
  return {
    schema: 2,
    users:  runtime._users,
    households: {
      ...runtime._households,
      [ah]: {
        ...prevHouse,
        id:           ah,
        members:      members || prevHouse.members,
        preferences:  { ...prevHouse.preferences, ...preferences },
        menus:        runtime.menus,
        ratings:      runtime.ratings,
        pantry:       runtime.pantryChecks,
        manualItems:  runtime.manualItems || {},
        journal:      runtime.journal,
        favorites:    runtime.favorites || [],
        settings:     { ...prevHouse.settings, onboarded: !!runtime.onboarded, hasSeenTutorial: !!runtime.hasSeenTutorial, consentedAt: runtime.consentedAt || null },
      },
    },
    session: runtime._session,
  };
}
// ============================================================================
// Module crypto (V2.11.0+) — chiffrement local AES-GCM 256 au repos.
// ----------------------------------------------------------------------------
// La clé est générée aléatoirement à la 1re ouverture, stockée dans IndexedDB
// avec extractable: false (le navigateur garantit qu'elle ne sort jamais de
// l'origin, même via XSS). Format de l'enveloppe : { encrypted, v, iv, ct }.
// Cette signature de chiffrement est volontairement la même que celle prévue
// pour V3.x — seule la dérivation de clé changera (Argon2id du mot de passe).
// ============================================================================
const cryptoStore = (() => {
  const DB_NAME   = "menu-ig-bas-secure";
  const DB_STORE  = "keys";
  const KEY_ID    = "master";
  const TEXT_ENC  = new TextEncoder();
  const TEXT_DEC  = new TextDecoder();

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  }
  function idbOp(mode, action) {
    return openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, mode);
      const store = tx.objectStore(DB_STORE);
      const result = action(store);
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror    = () => reject(tx.error);
    }));
  }
  const idbGet    = k => idbOp("readonly",  s => s.get(k));
  const idbSet    = (k,v) => idbOp("readwrite", s => s.put(v, k));
  const idbDelete = k => idbOp("readwrite", s => s.delete(k));

  function bufToB64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function getOrCreateKey() {
    const existing = await idbGet(KEY_ID);
    if (existing) return existing;
    const key = await crypto.subtle.generateKey(
      {name: "AES-GCM", length: 256},
      false, // extractable: false — la clé ne peut PAS sortir du navigateur
      ["encrypt", "decrypt"]
    );
    await idbSet(KEY_ID, key);
    console.info("[crypto] Nouvelle clé maître AES-GCM 256 générée");
    return key;
  }
  async function getKeyOnly() {
    return (await idbGet(KEY_ID)) || null;
  }
  async function deleteKey() {
    await idbDelete(KEY_ID);
  }

  async function encrypt(plaintext) {
    const key = await getOrCreateKey();
    const iv  = crypto.getRandomValues(new Uint8Array(12));
    const ct  = await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, TEXT_ENC.encode(plaintext));
    return {encrypted: true, v: 1, iv: bufToB64(iv), ct: bufToB64(ct)};
  }
  async function decrypt(envelope) {
    const key = await getKeyOnly();
    if (!key) {
      const err = new Error("CRYPTO_KEY_MISSING");
      err.code = "CRYPTO_KEY_MISSING";
      throw err;
    }
    const iv = b64ToBytes(envelope.iv);
    const ct = b64ToBytes(envelope.ct);
    const pt = await crypto.subtle.decrypt({name:"AES-GCM", iv}, key, ct);
    return TEXT_DEC.decode(pt);
  }

  return {encrypt, decrypt, getKeyOnly, deleteKey};
})();

// ============================================================================
// V3.0 Phase 2·L (S3) — Clé de foyer + fichier foyer chiffré (labo, gated
// window.__SYNC_ENABLED). DISTINCTE de la clé maître au repos (cryptoStore) :
// - clé maître = propre à CET appareil, non extractible, chiffre localStorage ;
// - clé de foyer = PARTAGÉE entre les appareils de la famille (QR / code de
//   secours, jamais via un serveur — INV-2), chiffre le « blob » du foyer.
// Le serveur (S4) ne verra que `hid` (opaque, aléatoire) + l'enveloppe.
// Enveloppe : {format:"mijoterie-foyer", v:1, hid, iv, ct, sealedAt} ; AES-GCM
// 256 avec AAD = hid → un blob ne peut pas être « recollé » sur un autre foyer.
// Bloc PUR (aucun accès stockage) → testé en Node : scripts/test-household-crypto.mjs
// ============================================================================
// @@household-crypto:start
const householdCrypto = (() => {
  const FORMAT = "mijoterie-foyer";
  const INVITE_PREFIX = "mijoterie:1:";
  const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford (sans I, L, O, U)
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function fail(code, msg) { const e = new Error(msg || code); e.code = code; return e; }
  function toB64url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromB64url(s) {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function toB32(bytes) {
    let bits = 0, value = 0, out = "";
    for (const b of bytes) {
      value = (value << 8) | b; bits += 8;
      while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
  }
  function fromB32(s, nBytes) {
    let bits = 0, value = 0;
    const out = [];
    for (const ch of s) {
      const v = B32.indexOf(ch);
      if (v < 0) throw fail("CODE_INVALID", "Caractère invalide dans le code");
      value = ((value << 5) | v) & 0xffffff; bits += 5;
      if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    if (out.length < nBytes) throw fail("CODE_INVALID", "Code trop court");
    return new Uint8Array(out.slice(0, nBytes));
  }
  // S5 : l'époque de la clé (incrémentée à chaque rotation) fait partie de
  // l'AAD → une enveloppe ne peut pas être « rétrogradée » d'époque. Époque 0
  // (foyers S3/S4) = AAD historique inchangée.
  const aad = (hid, epoch) => enc.encode(`${FORMAT}|v1|${hid}` + (epoch ? `|e${epoch}` : ""));
  const importKey = raw => crypto.subtle.importKey("raw", raw, {name: "AES-GCM"}, false, ["encrypt", "decrypt"]);

  function newHid() { return "hh_" + toB64url(crypto.getRandomValues(new Uint8Array(16))); }
  function newKey() { return crypto.getRandomValues(new Uint8Array(32)); }

  async function seal(household, hid, rawKey, epoch = 0) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
      {name: "AES-GCM", iv, additionalData: aad(hid, epoch)}, await importKey(rawKey),
      enc.encode(JSON.stringify(household))));
    return {format: FORMAT, v: 1, hid, ...(epoch ? {epoch} : {}), iv: toB64url(iv), ct: toB64url(ct), sealedAt: new Date().toISOString()};
  }
  async function open(envelope, rawKey) {
    if (!envelope || envelope.format !== FORMAT || envelope.v !== 1 || typeof envelope.hid !== "string"
        || typeof envelope.iv !== "string" || typeof envelope.ct !== "string") {
      throw fail("FORMAT", "Ce fichier n'est pas un fichier foyer La Mijoterie");
    }
    let pt;
    try {
      pt = await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64url(envelope.iv), additionalData: aad(envelope.hid, envelope.epoch || 0)},
        await importKey(rawKey), fromB64url(envelope.ct));
    } catch (e) {
      throw fail("WRONG_KEY", "Ce code ne correspond pas à ce fichier foyer (ou le fichier a été modifié)");
    }
    return JSON.parse(dec.decode(pt));
  }

  // Invitation QR : « mijoterie:1:<hid>:<clé base64url> » (~90 caractères).
  function inviteString(hid, rawKey) { return `${INVITE_PREFIX}${hid}:${toB64url(rawKey)}`; }
  function parseInvite(str) {
    const s = String(str || "").trim();
    if (!s.startsWith(INVITE_PREFIX)) throw fail("INVITE_INVALID", "Ce QR code n'est pas une invitation La Mijoterie");
    const [hid, k] = s.slice(INVITE_PREFIX.length).split(":");
    const raw = k ? fromB64url(k) : null;
    if (!/^hh_[A-Za-z0-9_-]{16,}$/.test(hid || "") || !raw || raw.length !== 32) {
      throw fail("INVITE_INVALID", "Invitation incomplète ou abîmée");
    }
    return {hid, rawKey: raw};
  }

  // Code de secours (saisie manuelle) : clé 32 o + 2 o de contrôle (SHA-256)
  // en base32 Crockford = 55 caractères, groupés par 5. Une faute de frappe
  // est détectée par le contrôle AVANT toute tentative de déchiffrement.
  async function checksum(rawKey) {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", rawKey)).slice(0, 2);
  }
  async function recoveryCode(rawKey) {
    const all = new Uint8Array(34);
    all.set(rawKey, 0); all.set(await checksum(rawKey), 32);
    return toB32(all).match(/.{1,5}/g).join("-");
  }
  async function parseRecoveryCode(str) {
    const norm = String(str || "").toUpperCase()
      .replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
    if (norm.length !== 55) throw fail("CODE_INVALID", `Le code doit contenir 55 caractères (${norm.length} saisis)`);
    const all = fromB32(norm, 34);
    const raw = all.slice(0, 32);
    const sum = await checksum(raw);
    if (sum[0] !== all[32] || sum[1] !== all[33]) throw fail("CODE_TYPO", "Code incorrect : vérifie chaque caractère");
    return raw;
  }

  // ── Phase 2·C (C1.5) — Kit de secours : phrase de 12 mots ──
  // Liste officielle BIP-39 française (2048 mots, licence MIT, Pavol Rusnak /
  // SatoshiLabs ; fichier source sha256 ebc3959a…7e59, ici en NFC). 12 mots = 128 bits aléatoires +
  // 4 bits de contrôle. Les mots sont uniques sans accents ET par leurs
  // 4 premières lettres : « abei » ou « abeille » suffisent pour « abeille ».
  const RECOVERY_WORDS = `
    abaisser abandon abdiquer abeille abolir aborder aboutir aboyer abrasif abreuver abriter abroger abrupt absence absolu absurde
    abusif abyssal académie acajou acarien accabler accepter acclamer accolade accroche accuser acerbe achat acheter aciduler acier
    acompte acquérir acronyme acteur actif actuel adepte adéquat adhésif adjectif adjuger admettre admirer adopter adorer adoucir
    adresse adroit adulte adverbe aérer aéronef affaire affecter affiche affreux affubler agacer agencer agile agiter agrafer
    agréable agrume aider aiguille ailier aimable aisance ajouter ajuster alarmer alchimie alerte algèbre algue aliéner aliment
    alléger alliage allouer allumer alourdir alpaga altesse alvéole amateur ambigu ambre aménager amertume amidon amiral amorcer
    amour amovible amphibie ampleur amusant analyse anaphore anarchie anatomie ancien anéantir angle angoisse anguleux animal annexer
    annonce annuel anodin anomalie anonyme anormal antenne antidote anxieux apaiser apéritif aplanir apologie appareil appeler apporter
    appuyer aquarium aqueduc arbitre arbuste ardeur ardoise argent arlequin armature armement armoire armure arpenter arracher arriver
    arroser arsenic artériel article aspect asphalte aspirer assaut asservir assiette associer assurer asticot astre astuce atelier
    atome atrium atroce attaque attentif attirer attraper aubaine auberge audace audible augurer aurore automne autruche avaler
    avancer avarice avenir averse aveugle aviateur avide avion aviser avoine avouer avril axial axiome badge bafouer
    bagage baguette baignade balancer balcon baleine balisage bambin bancaire bandage banlieue bannière banquier barbier baril baron
    barque barrage bassin bastion bataille bateau batterie baudrier bavarder belette bélier belote bénéfice berceau berger berline
    bermuda besace besogne bétail beurre biberon bicycle bidule bijou bilan bilingue billard binaire biologie biopsie biotype
    biscuit bison bistouri bitume bizarre blafard blague blanchir blessant blinder blond bloquer blouson bobard bobine boire
    boiser bolide bonbon bondir bonheur bonifier bonus bordure borne botte boucle boueux bougie boulon bouquin bourse
    boussole boutique boxeur branche brasier brave brebis brèche breuvage bricoler brigade brillant brioche brique brochure broder
    bronzer brousse broyeur brume brusque brutal bruyant buffle buisson bulletin bureau burin bustier butiner butoir buvable
    buvette cabanon cabine cachette cadeau cadre caféine caillou caisson calculer calepin calibre calmer calomnie calvaire camarade
    caméra camion campagne canal caneton canon cantine canular capable caporal caprice capsule capter capuche carabine carbone
    caresser caribou carnage carotte carreau carton cascade casier casque cassure causer caution cavalier caverne caviar cédille
    ceinture céleste cellule cendrier censurer central cercle cérébral cerise cerner cerveau cesser chagrin chaise chaleur chambre
    chance chapitre charbon chasseur chaton chausson chavirer chemise chenille chéquier chercher cheval chien chiffre chignon chimère
    chiot chlorure chocolat choisir chose chouette chrome chute cigare cigogne cimenter cinéma cintrer circuler cirer cirque
    citerne citoyen citron civil clairon clameur claquer classe clavier client cligner climat clivage cloche clonage cloporte
    cobalt cobra cocasse cocotier coder codifier coffre cogner cohésion coiffer coincer colère colibri colline colmater colonel
    combat comédie commande compact concert conduire confier congeler connoter consonne contact convexe copain copie corail corbeau
    cordage corniche corpus correct cortège cosmique costume coton coude coupure courage couteau couvrir coyote crabe crainte
    cravate crayon créature créditer crémeux creuser crevette cribler crier cristal critère croire croquer crotale crucial cruel
    crypter cubique cueillir cuillère cuisine cuivre culminer cultiver cumuler cupide curatif curseur cyanure cycle cylindre cynique
    daigner damier danger danseur dauphin débattre débiter déborder débrider débutant décaler décembre déchirer décider déclarer décorer
    décrire décupler dédale déductif déesse défensif défiler défrayer dégager dégivrer déglutir dégrafer déjeuner délice déloger demander
    demeurer démolir dénicher dénouer dentelle dénuder départ dépenser déphaser déplacer déposer déranger dérober désastre descente désert
    désigner désobéir dessiner destrier détacher détester détourer détresse devancer devenir deviner devoir diable dialogue diamant dicter
    différer digérer digital digne diluer dimanche diminuer dioxyde directif diriger discuter disposer dissiper distance divertir diviser
    docile docteur dogme doigt domaine domicile dompter donateur donjon donner dopamine dortoir dorure dosage doseur dossier
    dotation douanier double douceur douter doyen dragon draper dresser dribbler droiture duperie duplexe durable durcir dynastie
    éblouir écarter écharpe échelle éclairer éclipse éclore écluse école économie écorce écouter écraser écrémer écrivain écrou
    écume écureuil édifier éduquer effacer effectif effigie effort effrayer effusion égaliser égarer éjecter élaborer élargir électron
    élégant éléphant élève éligible élitisme éloge élucider éluder emballer embellir embryon émeraude émission emmener émotion émouvoir
    empereur employer emporter emprise émulsion encadrer enchère enclave encoche endiguer endosser endroit enduire énergie enfance enfermer
    enfouir engager engin englober énigme enjamber enjeu enlever ennemi ennuyeux enrichir enrobage enseigne entasser entendre entier
    entourer entraver énumérer envahir enviable envoyer enzyme éolien épaissir épargne épatant épaule épicerie épidémie épier épilogue
    épine épisode épitaphe époque épreuve éprouver épuisant équerre équipe ériger érosion erreur éruption escalier espadon espèce
    espiègle espoir esprit esquiver essayer essence essieu essorer estime estomac estrade étagère étaler étanche étatique éteindre
    étendoir éternel éthanol éthique ethnie étirer étoffer étoile étonnant étourdir étrange étroit étude euphorie évaluer évasion
    éventail évidence éviter évolutif évoquer exact exagérer exaucer exceller excitant exclusif excuse exécuter exemple exercer exhaler
    exhorter exigence exiler exister exotique expédier explorer exposer exprimer exquis extensif extraire exulter fable fabuleux facette
    facile facture faiblir falaise fameux famille farceur farfelu farine farouche fasciner fatal fatigue faucon fautif faveur
    favori fébrile féconder fédérer félin femme fémur fendoir féodal fermer féroce ferveur festival feuille feutre février
    fiasco ficeler fictif fidèle figure filature filetage filière filleul filmer filou filtrer financer finir fiole firme
    fissure fixer flairer flamme flasque flatteur fléau flèche fleur flexion flocon flore fluctuer fluide fluvial folie
    fonderie fongible fontaine forcer forgeron formuler fortune fossile foudre fougère fouiller foulure fourmi fragile fraise franchir
    frapper frayeur frégate freiner frelon frémir frénésie frère friable friction frisson frivole froid fromage frontal frotter
    fruit fugitif fuite fureur furieux furtif fusion futur gagner galaxie galerie gambader garantir gardien garnir garrigue
    gazelle gazon géant gélatine gélule gendarme général génie genou gentil géologie géomètre géranium germe gestuel geyser
    gibier gicler girafe givre glace glaive glisser globe gloire glorieux golfeur gomme gonfler gorge gorille goudron
    gouffre goulot goupille gourmand goutte graduel graffiti graine grand grappin gratuit gravir grenat griffure griller grimper
    grogner gronder grotte groupe gruger grutier gruyère guépard guerrier guide guimauve guitare gustatif gymnaste gyrostat habitude
    hachoir halte hameau hangar hanneton haricot harmonie harpon hasard hélium hématome herbe hérisson hermine héron hésiter
    heureux hiberner hibou hilarant histoire hiver homard hommage homogène honneur honorer honteux horde horizon horloge hormone
    horrible houleux housse hublot huileux humain humble humide humour hurler hydromel hygiène hymne hypnose idylle ignorer
    iguane illicite illusion image imbiber imiter immense immobile immuable impact impérial implorer imposer imprimer imputer incarner
    incendie incident incliner incolore indexer indice inductif inédit ineptie inexact infini infliger informer infusion ingérer inhaler
    inhiber injecter injure innocent inoculer inonder inscrire insecte insigne insolite inspirer instinct insulter intact intense intime
    intrigue intuitif inutile invasion inventer inviter invoquer ironique irradier irréel irriter isoler ivoire ivresse jaguar jaillir
    jambe janvier jardin jauger jaune javelot jetable jeton jeudi jeunesse joindre joncher jongler joueur jouissif journal
    jovial joyau joyeux jubiler jugement junior jupon juriste justice juteux juvénile kayak kimono kiosque label labial
    labourer lacérer lactose lagune laine laisser laitier lambeau lamelle lampe lanceur langage lanterne lapin largeur larme
    laurier lavabo lavoir lecture légal léger légume lessive lettre levier lexique lézard liasse libérer libre licence
    licorne liège lièvre ligature ligoter ligue limer limite limonade limpide linéaire lingot lionceau liquide lisière lister
    lithium litige littoral livreur logique lointain loisir lombric loterie louer lourd loutre louve loyal lubie lucide
    lucratif lueur lugubre luisant lumière lunaire lundi luron lutter luxueux machine magasin magenta magique maigre maillon
    maintien mairie maison majorer malaxer maléfice malheur malice mallette mammouth mandater maniable manquant manteau manuel marathon
    marbre marchand mardi maritime marqueur marron marteler mascotte massif matériel matière matraque maudire maussade mauve maximal
    méchant méconnu médaille médecin méditer méduse meilleur mélange mélodie membre mémoire menacer mener menhir mensonge mentor
    mercredi mérite merle messager mesure métal météore méthode métier meuble miauler microbe miette mignon migrer milieu
    million mimique mince minéral minimal minorer minute miracle miroiter missile mixte mobile moderne moelleux mondial moniteur
    monnaie monotone monstre montagne monument moqueur morceau morsure mortier moteur motif mouche moufle moulin mousson mouton
    mouvant multiple munition muraille murène murmure muscle muséum musicien mutation muter mutuel myriade myrtille mystère mythique
    nageur nappe narquois narrer natation nation nature naufrage nautique navire nébuleux nectar néfaste négation négliger négocier
    neige nerveux nettoyer neurone neutron neveu niche nickel nitrate niveau noble nocif nocturne noirceur noisette nomade
    nombreux nommer normatif notable notifier notoire nourrir nouveau novateur novembre novice nuage nuancer nuire nuisible numéro
    nuptial nuque nutritif obéir objectif obliger obscur observer obstacle obtenir obturer occasion occuper océan octobre octroyer
    octupler oculaire odeur odorant offenser officier offrir ogive oiseau oisillon olfactif olivier ombrage omettre onctueux onduler
    onéreux onirique opale opaque opérer opinion opportun opprimer opter optique orageux orange orbite ordonner oreille organe
    orgueil orifice ornement orque ortie osciller osmose ossature otarie ouragan ourson outil outrager ouvrage ovation oxyde
    oxygène ozone paisible palace palmarès palourde palper panache panda pangolin paniquer panneau panorama pantalon papaye papier
    papoter papyrus paradoxe parcelle paresse parfumer parler parole parrain parsemer partager parure parvenir passion pastèque paternel
    patience patron pavillon pavoiser payer paysage peigne peintre pelage pélican pelle pelouse peluche pendule pénétrer pénible
    pensif pénurie pépite péplum perdrix perforer période permuter perplexe persil perte peser pétale petit pétrir peuple
    pharaon phobie phoque photon phrase physique piano pictural pièce pierre pieuvre pilote pinceau pipette piquer pirogue
    piscine piston pivoter pixel pizza placard plafond plaisir planer plaque plastron plateau pleurer plexus pliage plomb
    plonger pluie plumage pochette poésie poète pointe poirier poisson poivre polaire policier pollen polygone pommade pompier
    ponctuel pondérer poney portique position posséder posture potager poteau potion pouce poulain poumon pourpre poussin pouvoir
    prairie pratique précieux prédire préfixe prélude prénom présence prétexte prévoir primitif prince prison priver problème procéder
    prodige profond progrès proie projeter prologue promener propre prospère protéger prouesse proverbe prudence pruneau psychose public
    puceron puiser pulpe pulsar punaise punitif pupitre purifier puzzle pyramide quasar querelle question quiétude quitter quotient
    racine raconter radieux ragondin raideur raisin ralentir rallonge ramasser rapide rasage ratisser ravager ravin rayonner réactif
    réagir réaliser réanimer recevoir réciter réclamer récolter recruter reculer recycler rédiger redouter refaire réflexe réformer refrain
    refuge régalien région réglage régulier réitérer rejeter rejouer relatif relever relief remarque remède remise remonter remplir
    remuer renard renfort renifler renoncer rentrer renvoi replier reporter reprise reptile requin réserve résineux résoudre respect
    rester résultat rétablir retenir réticule retomber retracer réunion réussir revanche revivre révolte révulsif richesse rideau rieur
    rigide rigoler rincer riposter risible risque rituel rival rivière rocheux romance rompre ronce rondin roseau rosier
    rotatif rotor rotule rouge rouille rouleau routine royaume ruban rubis ruche ruelle rugueux ruiner ruisseau ruser
    rustique rythme sabler saboter sabre sacoche safari sagesse saisir salade salive salon saluer samedi sanction sanglier
    sarcasme sardine saturer saugrenu saumon sauter sauvage savant savonner scalpel scandale scélérat scénario sceptre schéma science
    scinder score scrutin sculpter séance sécable sécher secouer sécréter sédatif séduire seigneur séjour sélectif semaine sembler
    semence séminal sénateur sensible sentence séparer séquence serein sergent sérieux serrure sérum service sésame sévir sevrage
    sextuple sidéral siècle siéger siffler sigle signal silence silicium simple sincère sinistre siphon sirop sismique situer
    skier social socle sodium soigneux soldat soleil solitude soluble sombre sommeil somnoler sonde songeur sonnette sonore
    sorcier sortir sosie sottise soucieux soudure souffle soulever soupape source soutirer souvenir spacieux spatial spécial sphère
    spiral stable station sternum stimulus stipuler strict studieux stupeur styliste sublime substrat subtil subvenir succès sucre
    suffixe suggérer suiveur sulfate superbe supplier surface suricate surmener surprise sursaut survie suspect syllabe symbole symétrie
    synapse syntaxe système tabac tablier tactile tailler talent talisman talonner tambour tamiser tangible tapis taquiner tarder
    tarif tartine tasse tatami tatouage taupe taureau taxer témoin temporel tenaille tendre teneur tenir tension terminer
    terne terrible tétine texte thème théorie thérapie thorax tibia tiède timide tirelire tiroir tissu titane titre
    tituber toboggan tolérant tomate tonique tonneau toponyme torche tordre tornade torpille torrent torse tortue totem toucher
    tournage tousser toxine traction trafic tragique trahir train trancher travail trèfle tremper trésor treuil triage tribunal
    tricoter trilogie triomphe tripler triturer trivial trombone tronc tropical troupeau tuile tulipe tumulte tunnel turbine tuteur
    tutoyer tuyau tympan typhon typique tyran ubuesque ultime ultrason unanime unifier union unique unitaire univers uranium
    urbain urticant usage usine usuel usure utile utopie vacarme vaccin vagabond vague vaillant vaincre vaisseau valable
    valise vallon valve vampire vanille vapeur varier vaseux vassal vaste vecteur vedette végétal véhicule veinard véloce
    vendredi vénérer venger venimeux ventouse verdure vérin vernir verrou verser vertu veston vétéran vétuste vexant vexer
    viaduc viande victoire vidange vidéo vignette vigueur vilain village vinaigre violon vipère virement virtuose virus visage
    viseur vision visqueux visuel vital vitesse viticole vitrine vivace vivipare vocation voguer voile voisin voiture volaille
    volcan voltiger volume vorace vortex voter vouloir voyage voyelle wagon xénon yacht zèbre zénith zeste zoologie
  `.trim().split(/\s+/);
  const plain = w => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  let wordIndex = null; // mot sans accent (et préfixe de 4 lettres) → index
  function lookupWord(tok) {
    if (!wordIndex) {
      wordIndex = new Map();
      RECOVERY_WORDS.forEach((w, i) => { wordIndex.set(plain(w), i); wordIndex.set(plain(w).slice(0, 4), i); });
    }
    const t = plain(tok);
    if (wordIndex.has(t)) return wordIndex.get(t);
    return t.length >= 4 && wordIndex.has(t.slice(0, 4)) ? wordIndex.get(t.slice(0, 4)) : -1;
  }
  async function phraseFromEntropy(ent) {
    const cs = new Uint8Array(await crypto.subtle.digest("SHA-256", ent))[0] >> 4; // 4 bits
    let bits = "";
    for (const b of ent) bits += b.toString(2).padStart(8, "0");
    bits += cs.toString(2).padStart(4, "0");
    return bits.match(/.{11}/g).map(x => RECOVERY_WORDS[parseInt(x, 2)]);
  }
  async function newRecoveryPhrase() {
    const ent = crypto.getRandomValues(new Uint8Array(16));
    return {words: await phraseFromEntropy(ent), entropy: ent};
  }
  // Saisie tolérante : majuscules, accents absents, virgules, numéros
  // (« 1. abeille »), mot complet ou ses 4 premières lettres.
  async function parseRecoveryPhrase(str) {
    const toks = String(str || "").split(/[\s,;.\-–]+/).filter(t => t && !/^\d+$/.test(t));
    if (toks.length !== 12) throw fail("PHRASE_COUNT", `La phrase de secours compte 12 mots (${toks.length} saisi${toks.length > 1 ? "s" : ""}).`);
    const idx = toks.map(lookupWord);
    const badAt = idx.findIndex(i => i < 0);
    if (badAt >= 0) throw fail("PHRASE_WORD", `Mot n° ${badAt + 1} inconnu : « ${toks[badAt]} ». Vérifie l'orthographe.`);
    const bits = idx.map(i => i.toString(2).padStart(11, "0")).join("");
    const ent = new Uint8Array(bits.slice(0, 128).match(/.{8}/g).map(b => parseInt(b, 2)));
    const cs = new Uint8Array(await crypto.subtle.digest("SHA-256", ent))[0] >> 4;
    if (cs !== parseInt(bits.slice(128), 2)) throw fail("PHRASE_TYPO", "Les mots sont connus mais la phrase est incorrecte : vérifie l'ordre et chaque mot.");
    return ent;
  }
  // Trois secrets indépendants tirés de la phrase (HKDF à sens unique) :
  //  rid  : retrouve le foyer sur le serveur (sans connaître son identifiant) ;
  //  auth : prouve qu'on a la phrase (le serveur n'en garde que le sha256) ;
  //  kek  : emballe la clé du foyer (jamais envoyée au serveur).
  async function recoveryKeys(entropy) {
    const ikm = await crypto.subtle.importKey("raw", entropy, "HKDF", false, ["deriveBits"]);
    const d = async (info, n) => new Uint8Array(await crypto.subtle.deriveBits({name: "HKDF", hash: "SHA-256",
      salt: enc.encode("mijoterie-recovery-v1"), info: enc.encode(info)}, ikm, n * 8));
    return {rid: toB64url(await d("id", 16)), auth: toB64url(await d("auth", 32)), kek: await d("kek", 32)};
  }
  const recAad = (hid, epoch) => enc.encode(`mijoterie-recovery|${hid}|${epoch}`);
  async function wrapRecovery(kek, rawKey, hid, epoch) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: recAad(hid, epoch)}, await importKey(kek), rawKey));
    return {iv: toB64url(iv), ct: toB64url(ct)};
  }
  async function unwrapRecovery(kek, wrap, hid, epoch) {
    try {
      return new Uint8Array(await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64url(wrap.iv), additionalData: recAad(hid, epoch)},
        await importKey(kek), fromB64url(wrap.ct)));
    } catch (e) { throw fail("RECOVERY_UNWRAP", "Clé du foyer illisible avec cette phrase."); }
  }

  // ── S4 — aides d'authentification serveur (pures) ──
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  // joinSecret = HKDF(clé de foyer, "mijoterie-join") : prouve au serveur qu'on
  // a scanné le QR, sans lui révéler la clé (HKDF à sens unique). Le serveur ne
  // garde que sha256(joinSecret).
  async function joinSecret(rawKey) {
    const ikm = await crypto.subtle.importKey("raw", rawKey, "HKDF", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({name: "HKDF", hash: "SHA-256",
      salt: enc.encode("mijoterie-join-v1"), info: enc.encode("join")}, ikm, 256);
    return toB64url(new Uint8Array(bits));
  }
  async function joinVerifier(secretB64) { return hex(await crypto.subtle.digest("SHA-256", fromB64url(secretB64))); }
  async function deviceIdOf(rawPub) { return toB64url(new Uint8Array(await crypto.subtle.digest("SHA-256", rawPub))).slice(0, 22); }
  // Chaîne signée par l'appareil — identique côté serveur (sync-server/server.mjs).
  async function signingString(method, path, ts, bodyText) {
    return `${method}\n${path}\n${ts}\n${hex(await crypto.subtle.digest("SHA-256", enc.encode(bodyText || "")))}`;
  }

  // ── S5 — Emballage de la clé de foyer pour un appareil (rotation) ──
  // ECDH P-256 (ma clé privée × clé publique de l'autre appareil) → HKDF lié
  // au contexte « hid|époque|appareil cible » → AES-GCM. Seuls l'émetteur et
  // l'appareil cible peuvent dériver la clé d'emballage ; le serveur, non.
  async function wrapKeyFor(myEcdhPriv, peerPubB64, ctx) {
    const peer = await crypto.subtle.importKey("raw", fromB64url(peerPubB64), {name: "ECDH", namedCurve: "P-256"}, false, []);
    const bits = await crypto.subtle.deriveBits({name: "ECDH", public: peer}, myEcdhPriv, 256);
    const hk = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({name: "HKDF", hash: "SHA-256", salt: enc.encode("mijoterie-wrap-v1"), info: enc.encode(ctx)},
      hk, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
  }
  const wrapCtx = (hid, epoch, targetDeviceId) => `${hid}|${epoch}|${targetDeviceId}`;
  async function wrapKey(myEcdhPriv, peerPubB64, rawKey, hid, epoch, targetDeviceId) {
    const k = await wrapKeyFor(myEcdhPriv, peerPubB64, wrapCtx(hid, epoch, targetDeviceId));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv}, k, rawKey));
    return {iv: toB64url(iv), ct: toB64url(ct)};
  }
  async function unwrapKey(myEcdhPriv, senderPubB64, wrap, hid, epoch, myDeviceId) {
    const k = await wrapKeyFor(myEcdhPriv, senderPubB64, wrapCtx(hid, epoch, myDeviceId));
    try {
      return new Uint8Array(await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64url(wrap.iv)}, k, fromB64url(wrap.ct)));
    } catch (e) { throw fail("UNWRAP_FAILED", "Nouvelle clé du foyer illisible pour cet appareil"); }
  }

  // ── S5 — Fusion 3 voies du foyer (base = dernier état synchronisé) ──
  // Règles : ce qu'un seul côté a modifié est gardé ; objets fusionnés clé par
  // clé ; tableaux d'objets à `id` (membres…) fusionnés par id ; tableaux de
  // valeurs simples (allergies, favoris…) fusionnés comme des ensembles (ajouts
  // des deux côtés gardés, suppression appliquée seulement si l'autre côté n'a
  // pas changé l'élément) ; même valeur modifiée des deux côtés → la version
  // locale (la plus récente envoyée) gagne, et le conflit est compté.
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
    return JSON.stringify(v === undefined ? null : v);
  }
  const same = (a, b) => stable(a) === stable(b);
  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  const hasId = arr => arr.length > 0 && arr.every(x => isObj(x) && (typeof x.id === "number" || typeof x.id === "string"));
  function merge3(base, local, remote, path, conflicts) {
    if (same(local, remote)) return local;
    if (base !== undefined && same(base, local)) return remote;
    if (base !== undefined && same(base, remote)) return local;
    if (isObj(local) && isObj(remote)) {
      const b = isObj(base) ? base : {};
      const out = {};
      for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
        const inL = k in local, inR = k in remote, inB = k in b;
        if (inL && inR) out[k] = merge3(inB ? b[k] : undefined, local[k], remote[k], path + "." + k, conflicts);
        else if (inL) { if (!(inB && same(b[k], local[k]))) out[k] = local[k]; } // supprimé à distance sans modif locale → supprimé
        else { if (!(inB && same(b[k], remote[k]))) out[k] = remote[k]; }
      }
      return out;
    }
    if (Array.isArray(local) && Array.isArray(remote)) {
      const b = Array.isArray(base) ? base : [];
      if ((hasId(local) || local.length === 0) && (hasId(remote) || remote.length === 0) && (hasId(local) || hasId(remote))) {
        const byId = arr => new Map(arr.map(x => [String(x.id), x]));
        const L = byId(local), R = byId(remote), B = byId(b.filter(isObj));
        const ids = [...L.keys(), ...[...R.keys()].filter(id => !L.has(id))];
        const out = [];
        for (const id of ids) {
          const l = L.get(id), r = R.get(id), bb = B.get(id);
          if (l && r) out.push(merge3(bb, l, r, `${path}[${id}]`, conflicts));
          else if (l) { if (!(bb && same(bb, l))) out.push(l); }
          else { if (!(bb && same(bb, r))) out.push(r); }
        }
        return out;
      }
      if ([...local, ...remote].every(x => x === null || typeof x !== "object")) {
        const has = (arr, x) => arr.some(y => same(y, x));
        const keepL = local.filter(x => has(remote, x) || !has(b, x));
        const addR = remote.filter(x => !has(local, x) && !has(b, x));
        return [...keepL, ...addR];
      }
    }
    conflicts.push(path);
    return local;
  }
  function mergeHousehold(base, local, remote) {
    const conflicts = [];
    if (!remote) return {merged: local, conflicts};
    if (!base) return {merged: remote, conflicts}; // 1re synchro : le foyer partagé fait foi
    return {merged: merge3(base, local, remote, "foyer", conflicts), conflicts};
  }

  // Import d'une sauvegarde sur un appareil relié à un foyer partagé : on garde
  // le lien (syncMeta du foyer actif + appareil/serveur de l'utilisateur actif),
  // sinon l'appareil quitte la synchro sans prévenir. Sécurité : un import ne
  // retire jamais une allergie déjà connue d'un membre (union par membre).
  function keepLinkOnImport(current, imported) {
    const cah = current?.session?.activeHouseholdId, cuid = current?.session?.activeUserId;
    const curHouse = current?.households?.[cah];
    if (!curHouse?.syncMeta?.hid || imported?.schema !== 2) return imported;
    const out = structuredClone(imported);
    const ah = out.session?.activeHouseholdId, uid = out.session?.activeUserId;
    const house = out.households?.[ah];
    if (!house) return imported;
    house.syncMeta = {...curHouse.syncMeta};
    const known = new Map((curHouse.members || []).map(m => [String(m.id), m.allergies || []]));
    house.members = (house.members || []).map(m => {
      const extra = (known.get(String(m.id)) || []).filter(a => !(m.allergies || []).some(x => same(x, a)));
      return extra.length ? {...m, allergies: [...(m.allergies || []), ...extra]} : m;
    });
    const dev = current.users?.[cuid]?.device;
    if (dev && out.users?.[uid]) out.users[uid] = {...out.users[uid], device: structuredClone(dev)};
    return out;
  }

  // ── S6 — PIN de membre (verrou familial, pas une sécurité forte) ──
  // PBKDF2-SHA256 + sel aléatoire : le foyer partagé ne contient jamais le PIN
  // en clair. Qui détient la clé du foyer lit déjà tout : le PIN sert seulement
  // à empêcher, sur un appareil partagé, de se faire passer pour un parent.
  const PIN_ITER = 150000;
  async function pinDigest(pin, salt, iter) {
    const k = await crypto.subtle.importKey("raw", enc.encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
    return toB64url(new Uint8Array(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt, iterations: iter}, k, 256)));
  }
  async function hashPin(pin) {
    if (!/^\d{4,6}$/.test(String(pin))) throw fail("PIN_INVALID", "Le PIN doit faire 4 à 6 chiffres.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return {v: 1, salt: toB64url(salt), iter: PIN_ITER, hash: await pinDigest(pin, salt, PIN_ITER)};
  }
  async function checkPin(pin, rec) {
    if (!rec?.hash || !/^\d{4,6}$/.test(String(pin))) return false;
    return (await pinDigest(pin, fromB64url(rec.salt), rec.iter || PIN_ITER)) === rec.hash;
  }

  // ── S6 — INV-3, garde-fou avant envoi ──
  // Un appareil SANS droits admin ne peut pas faire baisser la sécurité du
  // foyer partagé, même par un chemin détourné (import d'une vieille
  // sauvegarde, bug…). Par rapport au foyer de référence (dernier état du
  // serveur) : membre retiré → remis ; membre ajouté → écarté ; allergie
  // retirée → remise ; profil santé / rôle → remis ; PIN : seul le membre
  // lui-même change le sien. Ajouter une allergie passe toujours (plus sûr).
  function guardSecurity(ref, cand, actorId = null, opts = {}) {
    if (!isObj(ref) || !isObj(cand)) return {house: cand, refused: 0};
    let refused = 0;
    const out = structuredClone(cand);
    const refMembers = Array.isArray(ref.members) ? ref.members : [];
    const byId = new Map((Array.isArray(out.members) ? out.members : []).map(m => [String(m.id), m]));
    const refIds = new Set(refMembers.map(m => String(m.id)));
    refused += [...byId.keys()].filter(id => !refIds.has(id)).length;
    out.members = refMembers.map(rm => {
      const m = byId.get(String(rm.id));
      if (!m) { refused++; return structuredClone(rm); }
      const fixed = {...m};
      const lost = (rm.allergies || []).filter(a => !(m.allergies || []).some(x => same(x, a)));
      if (lost.length) { fixed.allergies = [...(m.allergies || []), ...lost]; refused += lost.length; }
      for (const f of ["healthProfile", "role", ...(opts.skipPin || String(rm.id) === String(actorId) ? [] : ["pin"])]) {
        if (same(m[f], rm[f])) continue;
        refused++;
        if (rm[f] === undefined) delete fixed[f]; else fixed[f] = rm[f];
      }
      return fixed;
    });
    const refG = ref.preferences?.globalAllergies || [];
    const curG = out.preferences?.globalAllergies || [];
    const lostG = refG.filter(a => !curG.some(x => same(x, a)));
    if (lostG.length) { out.preferences = {...(out.preferences || {}), globalAllergies: [...curG, ...lostG]}; refused += lostG.length; }
    const refFounder = ref.syncMeta?.founderMemberId;
    if (refFounder !== undefined && !same(out.syncMeta?.founderMemberId, refFounder)) {
      out.syncMeta = {...(out.syncMeta || {}), founderMemberId: refFounder}; refused++;
    }
    return refused ? {house: out, refused} : {house: cand, refused: 0};
  }

  // ── D6.6 — INV-3 à la RÉCEPTION : sceau de sécurité signé par un appareil admin ──
  // Le serveur ne voit que du chiffré : il ne peut pas vérifier qui a retiré une
  // allergie. Chaque appareil ADMIN signe (clé ECDSA de l'appareil, non extractible)
  // la « projection de sécurité » du foyer qu'il envoie : membres, allergies, profils
  // santé, rôles, allergies du foyer, fondateur. Un appareil qui reçoit le foyer
  // le ramène au niveau du sceau admin valide le plus récent : une allergie retirée
  // (ou un profil santé, un rôle, un membre changés) sans sceau admin est remise.
  // Ajouter une allergie passe toujours (plus sûr). Le PIN n'est pas couvert (verrou
  // familial seulement, l'auteur d'un changement de PIN n'est pas connu ici).
  const SEC_DOMAIN = "mijoterie-sceau-securite-v1\n"; // ≠ des chaînes de requête (« MÉTHODE\n… »)
  const sortStable = a => [...(Array.isArray(a) ? a : [])].sort((x, y) => (stable(x) < stable(y) ? -1 : stable(x) > stable(y) ? 1 : 0));
  function secProjection(house) {
    const ms = Array.isArray(house?.members) ? house.members : [];
    return {
      members: ms.map(m => ({id: m.id, allergies: sortStable(m.allergies), healthProfile: m.healthProfile ?? null, role: m.role ?? null}))
        .sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)),
      globalAllergies: sortStable(house?.preferences?.globalAllergies),
      founder: house?.syncMeta?.founderMemberId ?? null,
    };
  }
  async function signSecurity(house, dev, prev = null, now = Date.now()) {
    const body = {v: 1, n: (prev?.n || 0) + 1, at: now, deviceId: dev.id, pub: dev.pub, proj: secProjection(house)};
    const sig = await crypto.subtle.sign({name: "ECDSA", hash: "SHA-256"}, dev.kp.privateKey, enc.encode(SEC_DOMAIN + stable(body)));
    return {...body, sig: toB64url(new Uint8Array(sig))};
  }
  // Vrai seulement si le sceau est signé par un appareil que le serveur déclare
  // administrateur ET approuvé (adminIds), avec la clé publique de CET appareil
  // (deviceId = empreinte de la clé publique).
  async function verifySecurity(stamp, adminIds) {
    try {
      if (!isObj(stamp) || stamp.v !== 1 || !isObj(stamp.proj) || !adminIds?.has(stamp.deviceId)) return false;
      const raw = fromB64url(stamp.pub);
      if ((await deviceIdOf(raw)) !== stamp.deviceId) return false;
      const key = await crypto.subtle.importKey("raw", raw, {name: "ECDSA", namedCurve: "P-256"}, false, ["verify"]);
      const {sig, ...body} = stamp;
      return await crypto.subtle.verify({name: "ECDSA", hash: "SHA-256"}, key, fromB64url(sig), enc.encode(SEC_DOMAIN + stable(body)));
    } catch (e) { return false; }
  }
  const newerStamp = (a, b) => (!b ? a || null : !a ? b : ((a.n - b.n) || (a.at - b.at)) >= 0 ? a : b);
  const sameProjection = (house, stamp) => !!stamp && stable(secProjection(house)) === stable(stamp.proj);
  // Ramène `house` au niveau du sceau : copie des membres la plus complète connue
  // (house, sinon fallback) pour remettre un membre retiré ; ordre des membres de `house`.
  function enforceSecurity(stamp, house, fallback = null) {
    if (!isObj(stamp?.proj) || !isObj(house)) return {house, refused: 0};
    const p = stamp.proj;
    const pool = new Map();
    for (const h of [fallback, house]) for (const m of (Array.isArray(h?.members) ? h.members : [])) pool.set(String(m.id), m);
    const order = new Map((Array.isArray(house.members) ? house.members : []).map((m, i) => [String(m.id), i]));
    const pm = [...p.members].sort((a, b) => (order.get(String(a.id)) ?? 1e9) - (order.get(String(b.id)) ?? 1e9));
    const ref = structuredClone(house);
    ref.members = pm.map(x => {
      const m = {...structuredClone(pool.get(String(x.id)) || {id: x.id}), allergies: x.allergies};
      for (const f of ["healthProfile", "role"]) { if (x[f] === null) delete m[f]; else m[f] = x[f]; }
      return m;
    });
    ref.preferences = {...(ref.preferences || {}), globalAllergies: p.globalAllergies};
    if (p.founder !== null) ref.syncMeta = {...(ref.syncMeta || {}), founderMemberId: p.founder};
    return guardSecurity(ref, house, null, {skipPin: true});
  }
  // Allergies présentes avant et absentes après (alerte visible, même si c'est un admin).
  function lostAllergies(before, after) {
    const out = [];
    const am = new Map((Array.isArray(after?.members) ? after.members : []).map(m => [String(m.id), m]));
    for (const m of (Array.isArray(before?.members) ? before.members : [])) {
      const a = am.get(String(m.id));
      const gone = !a ? (m.allergies || []) : (m.allergies || []).filter(x => !(a.allergies || []).some(y => same(x, y)));
      for (const g of gone) out.push({member: m.name || String(m.id), allergy: g});
    }
    const ga = after?.preferences?.globalAllergies || [];
    for (const g of (before?.preferences?.globalAllergies || [])) if (!ga.some(y => same(g, y))) out.push({member: null, allergy: g});
    return out;
  }

  return {newHid, newKey, seal, open, inviteString, parseInvite, recoveryCode, parseRecoveryCode, toB64url, fromB64url,
    joinSecret, joinVerifier, deviceIdOf, signingString, wrapKey, unwrapKey, mergeHousehold, keepLinkOnImport, same, stable,
    hashPin, checkPin, guardSecurity, secProjection, signSecurity, verifySecurity, newerStamp, sameProjection, enforceSecurity, lostAllergies, newRecoveryPhrase, parseRecoveryPhrase, phraseFromEntropy, recoveryKeys, wrapRecovery, unwrapRecovery,
    RECOVERY_WORDS};
})();
// @@household-crypto:end

// Clés de foyer détenues par CET appareil : {[hid]: clé base64url}, stockées
// chiffrées par la clé maître non extractible (jamais en clair au repos) et
// HORS de l'état exporté (l'export JSON en clair ne contient donc pas la clé).
const householdKeyStore = (() => {
  const LS_KEY = "menu-ig-bas-hhkeys";
  async function readAll() {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    try { return JSON.parse(await cryptoStore.decrypt(JSON.parse(raw))); }
    catch (e) { console.error("[foyer] trousseau illisible :", e); return {}; }
  }
  // Entrée : "clé base64url" (S3/S4, époque 0) ou {k, e} (S5, après rotation).
  const entry = v => typeof v === "string" ? {k: v, e: 0} : v;
  async function get(hid) {
    const v = (await readAll())[hid];
    return v ? householdCrypto.fromB64url(entry(v).k) : null;
  }
  async function getEpoch(hid) {
    const v = (await readAll())[hid];
    return v ? (entry(v).e || 0) : 0;
  }
  async function put(hid, rawKey, epoch = 0) {
    const all = await readAll();
    all[hid] = {k: householdCrypto.toB64url(rawKey), e: epoch};
    localStorage.setItem(LS_KEY, JSON.stringify(await cryptoStore.encrypt(JSON.stringify(all))));
  }
  const hids = async () => Object.keys(await readAll());
  return {get, getEpoch, put, hids};
})();
// S5 — Dernier état synchronisé (« base » de la fusion 3 voies) : l'enveloppe
// telle qu'envoyée / reçue, donc déjà chiffrée par la clé de foyer.
const syncBaseStore = {
  get(hid) { try { return JSON.parse(localStorage.getItem("menu-ig-bas-syncbase-" + hid) || "null"); } catch (e) { return null; } },
  set(hid, env) { try { localStorage.setItem("menu-ig-bas-syncbase-" + hid, JSON.stringify(env)); } catch (e) { /* quota : la prochaine synchro repartira sans base */ } },
};

// Rôle d'un membre (S3) : calculé, jamais forcé sur les foyers non partagés →
// aucune migration de données pour les beta testeurs (shadow mode). Le
// fondateur est fixé à la création de la clé de foyer (household.syncMeta).
function memberRole(household, member) {
  if (member?.role) return member.role;
  return member && household?.syncMeta?.founderMemberId === member.id ? "admin" : "member";
}
// ── S6 — Qui agit sur cet appareil, avec quels droits (INV-3) ──
// Foyer non partagé : rien ne change, tout est permis comme avant (shadow mode).
// Appareil perso : l'acteur = le membre de l'appareil. Appareil partagé :
// l'acteur = le membre choisi (« c'est qui ? », PIN s'il en a un), oublié
// après 2 min sans activité ; les droits admin y exigent un PIN.
const ACTOR_IDLE_MS = 120000;
const activeMemberStore = (() => {
  let value = null; // {memberId, until}
  let timer = null;
  const subs = new Set();
  const emit = () => subs.forEach(f => f(value));
  const arm = () => { clearTimeout(timer); if (value) timer = setTimeout(() => { value = null; emit(); }, Math.max(0, value.until - Date.now())); };
  return {
    get: () => (value && value.until > Date.now() ? value : null),
    set(memberId) { value = memberId == null ? null : {memberId, until: Date.now() + ACTOR_IDLE_MS}; arm(); emit(); },
    touch() { if (value && value.until > Date.now()) { value = {...value, until: Date.now() + ACTOR_IDLE_MS}; arm(); } },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
})();
["pointerdown", "keydown"].forEach(ev => window.addEventListener(ev, () => activeMemberStore.touch(), {passive: true}));

function actorContext(state) {
  const ah = state?._session?.activeHouseholdId;
  const house = state?._households?.[ah];
  if (!house?.syncMeta?.hid) return {shared: false, deviceMode: null, actorId: null, actor: null, role: "admin", canAdmin: true, canPromote: true};
  const members = state.profile?.members || [];
  const dev = state._users?.[state._session?.activeUserId]?.device || {};
  const deviceMode = dev.mode === "shared" ? "shared" : "personal";
  const actorId = deviceMode === "personal" ? (dev.boundMemberId ?? null) : (activeMemberStore.get()?.memberId ?? null);
  const actor = members.find(m => m.id === actorId) || null;
  const role = actor ? memberRole(house, actor) : null;
  // Un appareil perso administrateur du serveur peut déjà faire entrer un appareil
  // (donc donner accès à tout le foyer) : il garde aussi la gestion du foyer.
  const deviceAdmin = deviceMode === "personal" && !!dev.server?.isAdmin;
  // V2.170.0 (revue de sécurité) — Un appareil perso INSCRIT sur le serveur de synchro
  // n'a les droits admin que si le serveur le dit admin (deviceAdmin) : sinon, un
  // appareil approuvé pourrait se déclarer « Papa » à l'étape « Qui es-tu ? » et
  // retirer une allergie pour tout le foyer. Un admin promeut un autre appareil
  // avec « Rendre admin ». Avant l'inscription au serveur (foyer tout juste créé),
  // la règle d'origine s'applique.
  const onServer = dev.server?.hid === house.syncMeta.hid;
  // V2.171.1 — Appareil perso PAS inscrit au serveur pour ce foyer (foyer tout juste
  // créé, ou données importées d'un foyer dont il n'a pas la clé) : rien ne part de
  // cet appareil vers le foyer partagé, il garde donc tous les droits sur SES données.
  // S'il rejoint plus tard sans être admin, le garde-fou avant envoi (guardSecurity)
  // et le sceau vérifié à la réception (D6.6) bloquent toute baisse de sécurité.
  const canAdmin = deviceAdmin || (deviceMode === "personal" ? !onServer
    : (role === "admin" || role === "coadmin") && !!actor?.pin);
  return {shared: true, deviceMode, actorId, actor, role, canAdmin, canPromote: deviceAdmin || (canAdmin && role === "admin")};
}
function useActorContext(state) {
  const [, setTick] = useState(0);
  useEffect(() => activeMemberStore.subscribe(() => setTick(x => x + 1)), []);
  return actorContext(state);
}

// Demande de PIN (modale unique, cf. PinPromptHost) : mode "check" → true/false,
// mode "create" → enregistrement haché du nouveau PIN, ou null si annulé.
const pinPrompt = (() => {
  let req = null;
  const subs = new Set();
  return {
    ask(opts) { return new Promise(resolve => { req?.resolve(opts.mode === "check" ? false : null); req = {...opts, resolve}; subs.forEach(f => f(req)); }); },
    done(v) { const r = req; req = null; subs.forEach(f => f(null)); r?.resolve(v); },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
})();
// 5 PIN faux de suite → 1 minute d'attente (par membre, en mémoire).
const pinLockout = (() => {
  const m = new Map();
  return {
    until: id => m.get(id)?.until || 0,
    fail(id) { const r = m.get(id) || {fails: 0, until: 0}; r.fails++; if (r.fails >= 5) { r.fails = 0; r.until = Date.now() + 60000; } m.set(id, r); return r.until > Date.now() ? 0 : 5 - r.fails; },
    reset: id => m.delete(id),
  };
})();
// Nouveau PIN pour un membre (stocké haché dans le foyer partagé).
async function promptNewPin(update, member) {
  const rec = await pinPrompt.ask({mode: "create", member});
  if (rec) update(s => ({profile: {...s.profile, members: (s.profile.members || []).map(x => x.id === member.id ? {...x, pin: rec} : x)}}));
  return rec;
}
// Appareil partagé : « c'est qui ? » → ce membre devient l'acteur (PIN s'il en a un).
async function activateMember(member) {
  if (!member) return false;
  if (activeMemberStore.get()?.memberId === member.id) { activeMemberStore.touch(); return true; }
  if (member.pin && !(await pinPrompt.ask({mode: "check", member}))) return false;
  activeMemberStore.set(member.id);
  return true;
}

// 1er adulte (≥ 18 ans) du foyer = admin fondateur par défaut ; sinon 1er membre.
function defaultFounderId(members) {
  const y = new Date().getFullYear();
  const adult = (members || []).find(m => m.birthYear && y - m.birthYear >= 18);
  return (adult || (members || [])[0] || {}).id ?? null;
}

// ----------------------------------------------------------------------------
// Backfill sur un objet V2 brut. Mutualisé entre les chemins de chargement.
// ----------------------------------------------------------------------------
function applyV2Backfills(v2) {
  // Backfill V2.8.1 : membres antérieurs à birthYear peuvent encore avoir
  // uniquement `age`. On déduit birthYear à ±1 an près.
  const currentYear = new Date().getFullYear();
  Object.values(v2.households || {}).forEach(h => {
    if (Array.isArray(h.members)) {
      h.members = h.members.map(m =>
        (m.birthYear || !m.age) ? m : {...m, birthYear: currentYear - m.age}
      );
    }
    migrateAllergenTaxonomy(h);
  });
  return v2;
}

// ----------------------------------------------------------------------------
// loadState : async depuis V2.11.0. Lit le blob (chiffré ou non), décrypte si
// besoin, applique les backfills, renvoie le runtime state. Lève une erreur
// `CRYPTO_KEY_MISSING` si le blob est chiffré mais la clé absente — capturé
// par AppLoader pour afficher l'écran de récupération.
// ----------------------------------------------------------------------------
async function loadState() {
  const raw2 = localStorage.getItem(STORAGE_KEY_V2);
  if (raw2) {
    let parsed;
    try { parsed = JSON.parse(raw2); } catch { parsed = null; }
    if (parsed?.encrypted) {
      // Format chiffré V2.11.0+ : on déchiffre puis on parse le JSON intérieur.
      const plaintext = await cryptoStore.decrypt(parsed); // peut throw CRYPTO_KEY_MISSING
      let v2;
      try { v2 = JSON.parse(plaintext); }
      catch (e) { console.error("[storage] payload chiffré illisible :", e); v2 = null; }
      // V3.0 Phase 0.7 (B3) — Garde anti-downgrade : données d'un schéma plus
      // récent que ce build → NE PAS écraser, basculer en lecture seule.
      if (v2 && typeof v2.schema === "number" && v2.schema > SUPPORTED_SCHEMA) {
        const err = new Error("SCHEMA_TOO_NEW"); err.code = "SCHEMA_TOO_NEW"; throw err;
      }
      if (v2 && v2.schema === 2 && v2.session?.activeHouseholdId && v2.households?.[v2.session.activeHouseholdId]) {
        return projectRuntime(applyV2Backfills(v2));
      }
      console.warn("[storage] payload chiffré présent mais structure invalide");
    } else if (parsed && typeof parsed.schema === "number" && parsed.schema > SUPPORTED_SCHEMA) {
      // Format clair d'un schéma plus récent (course de cache) — lecture seule.
      const err = new Error("SCHEMA_TOO_NEW"); err.code = "SCHEMA_TOO_NEW"; throw err;
    } else if (parsed && parsed.schema === 2 && parsed.session?.activeHouseholdId && parsed.households?.[parsed.session.activeHouseholdId]) {
      // Format clair V2.x antérieur : on charge tel quel, le prochain saveState
      // le ré-écrira en chiffré (migration transparente V2.10).
      console.info("[storage] format clair détecté — sera chiffré au prochain save (migration V2.10)");
      return projectRuntime(applyV2Backfills(parsed));
    } else {
      console.warn("[storage] V2 trouvé mais invalide, fallback sur V1 ou état neuf");
    }
  }
  const raw1 = localStorage.getItem(STORAGE_KEY_V1);
  if (raw1) {
    try {
      // V3.0 Phase 0.7 (B1) — Snapshot AVANT de transformer le schéma. V1 est
      // déjà conservé en clé séparée, mais on passe par le mécanisme générique
      // pour que le réflexe (et la restauration UI) couvrent toutes les futures
      // migrations (V2→V3…) de façon uniforme.
      snapshotBeforeMigration(1);
      const v1 = JSON.parse(raw1);
      const v2 = migrateV1toV2(v1);
      // L'écriture chiffrée se fera au premier saveState, on n'écrit rien ici.
      console.info("[storage] migration V1 → V2 préparée (chiffrement au prochain save)");
      return projectRuntime(applyV2Backfills(v2));
    } catch (e) {
      console.error("[storage] migration V1 a échoué :", e);
    }
  }
  return projectRuntime(emptyV2State());
}
// ----------------------------------------------------------------------------
// saveState : async, chiffre systématiquement avant d'écrire dans localStorage.
// Tous les saveState passés sont fire-and-forget côté React (useEffect ne wait
// pas la Promise) — c'est OK car le chiffrement prend ~5 ms.
// ----------------------------------------------------------------------------
async function saveState(runtime) {
  try {
    if (!runtime || !runtime._session) return;
    const v2 = applyRuntimeToV2(runtime);
    const envelope = await cryptoStore.encrypt(JSON.stringify(v2));
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(envelope));
  } catch (e) {
    console.error("[storage] saveState a échoué :", e);
  }
}

// ----------------------------------------------------------------------------
// V3.0 Phase 0.7 (B1) — Snapshots automatiques avant migration de schéma.
// Personne ne sauvegarde manuellement → avant toute réécriture destructive du
// schéma, on copie l'état courant (l'enveloppe telle quelle, chiffrée ou non)
// dans une clé horodatée, et on ne garde que les BACKUP_KEEP plus récents.
// Restaurable depuis Réglages. Généralise le réflexe « V1 gardé en backup ».
// ----------------------------------------------------------------------------
function listBackupKeys() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(BACKUP_KEY_PREFIX)) out.push(k);
    }
  } catch (e) { /* localStorage indispo */ }
  // L'ISO en suffixe trie lexicographiquement = chronologiquement.
  return out.sort().reverse();
}
function pruneBackups() {
  listBackupKeys().slice(BACKUP_KEEP).forEach(k => {
    try { localStorage.removeItem(k); } catch (e) { /* noop */ }
  });
}
function snapshotBeforeMigration(fromSchema) {
  try {
    // On photographie la clé active V2 si présente, sinon la V1 (1re migration).
    const raw = localStorage.getItem(STORAGE_KEY_V2) || localStorage.getItem(STORAGE_KEY_V1);
    if (!raw) return null; // install neuf : rien à sauvegarder
    const iso = new Date().toISOString().replace(/[:.]/g, "-");
    const key = `${BACKUP_KEY_PREFIX}${fromSchema}-${iso}`;
    localStorage.setItem(key, raw);
    pruneBackups();
    console.info("[storage] snapshot pré-migration créé :", key);
    return key;
  } catch (e) {
    console.error("[storage] snapshot pré-migration échoué :", e);
    return null;
  }
}
// Métadonnées affichables d'un backup (sans déchiffrer le contenu).
function backupMeta(key) {
  // Format : menu-ig-bas-backup-<fromSchema>-<ISO-avec-tirets>
  const rest = key.slice(BACKUP_KEY_PREFIX.length);
  const dash = rest.indexOf("-");
  const fromSchema = rest.slice(0, dash);
  const isoMangled = rest.slice(dash + 1); // ex 2026-06-11T08-30-00-000Z
  let when = isoMangled;
  // Re-transforme en ISO lisible : on remet ':' dans l'heure.
  const m = isoMangled.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  if (m) when = `${m[1]} ${m[2]}:${m[3]}:${m[4]}`;
  return { key, fromSchema, when };
}
function restoreBackup(key) {
  const raw = localStorage.getItem(key);
  if (!raw) throw new Error("Sauvegarde introuvable : " + key);
  // On détecte la cible : une enveloppe V2 (chiffrée ou claire schema:2) va dans
  // la clé V2 ; un état V1 brut va dans la clé V1. Le prochain loadState relit.
  let target = STORAGE_KEY_V2;
  try {
    const parsed = JSON.parse(raw);
    const isV2 = parsed?.encrypted === true || parsed?.schema === 2;
    if (!isV2) target = STORAGE_KEY_V1;
  } catch (e) { /* illisible : on tente V2 par défaut */ }
  localStorage.setItem(target, raw);
}

// ----- Menu generation -----------------------------------------------------
// Renvoie la liste des recettes breakfast/lunch/dinner servies dans les
// RECENT_DAYS jours précédant `currentWeekStart`, plus une carte
// `recipeId → timestamp ms de la semaine la plus récente d'utilisation`.
// La carte sert à départager les recettes lors d'un fallback en privilégiant
// la plus ancienne (cf. `pickFromPool` niveau 2).
//
// V2.33.0 — fenêtre réduite de 90 → 14 jours pour résoudre la dérive budget
// (issue #71). En 90 jours × 35 slots/semaine, le pool des recettes
// "non récentes" se réduisait à ~ 50 recettes (souvent les plus chères /
// exotiques) → `optimizeForBudget` ne trouvait plus de swap économique.
// 14 jours = ~ 70 utilisations max → `recentlyUsed` ≈ 35 recettes,
// laisse 165+ recettes accessibles pour les swaps budget.
//
// V2.45.0 (fix #82) — extension à breakfast pour cohérence avec la
// rotation glissante des breakfasts (cf. ligne 16089) et pour que
// countRecipeUsageRecent affiche bien "servie X fois" sur les fiches
// recette breakfast.
const RECENT_DAYS = 14;

// V2.50.0 (issue #13) — Vocabulaire fermé pour le tagging des restes.
// Une recette peut produire un ou plusieurs de ces termes (champ
// `producesLeftovers: ["poulet cuit"]`) et/ou en consommer (champ
// `usesLeftovers: ["poulet cuit"]`). Le matching est exact, terme à
// terme. Les 2 champs sont optionnels et absents par défaut.
//
// Utilisation : composant LeftoverSuggestions parcourt les paires de
// jours adjacents (J → J+1, J → J+2) et propose un swap quand un terme
// produit par J est consommé par une recette candidate du J+1 ou J+2.
// Désactivé si batchActiveThisWeek (le mode batch prépare tout d'un
// coup, pas de "reste du dîner d'hier").
const LEFTOVER_TERMS = [
  "riz cuit", "quinoa cuit", "lentilles cuites", "pois chiches cuits",
  "boulgour cuit", "pâtes cuites", "polenta cuite",
  "poulet cuit", "bœuf cuit", "porc cuit", "dinde cuite",
  "poisson cuit", "tofu cuit",
  "légumes rôtis", "ratatouille", "soupe de légumes",
  "bouillon maison", "pesto maison",
];
// V2.110.0 — Date RÉELLE d'un jour de menu stocké. Deux pièges :
// (1) weekKey passe par toISOString (UTC) → en France la clé tombe 1 à 2
// jours AVANT le début de semaine ; (2) la semaine commence le lendemain du
// jour de courses, donc « lundi » n'est pas clé + 0. L'ancien calcul
// (clé + index) datait mal les jours : la fenêtre « 14 jours » ne couvrait en
// pratique que la semaine précédente, et le délai desserts 7 jours ratait
// des jours. Même correctif que weekStartFromKey (V2.37.1), qui n'avait été
// appliqué qu'aux libellés. Le jour de courses se déduit du début de semaine.
function shoppingDayOfWeekStart(weekStart) {
  return (new Date(weekStart).getDay() + 6) % 7;
}
function menuDayDate(wk, dayIdx, shoppingDay) {
  const ws = weekStartFromKey(wk, shoppingDay);
  const jsDay = (dayIdx + 1) % 7;
  return addDays(ws, (jsDay - ws.getDay() + 7) % 7);
}
// V2.116.0 — « Cuisiné » : menus[wk][day].cooked["<repas>:<recetteId>"] =
// {at: ISO, by?: memberId}. Horodaté (chronologie requise par la gamification
// Phase 3, jamais un booléen) et lié à la recette : si la recette du créneau
// change, l'ancien marquage ne s'applique plus, sans rien avoir à effacer.
const cookedKey = (meal, recipeId) => `${meal}:${recipeId}`;
function cookedEntry(dayObj, meal, recipeId) {
  return (meal && recipeId && dayObj?.cooked?.[cookedKey(meal, recipeId)]) || null;
}
// Parcourt les cases de menu dont la date réelle tombe dans `windows`
// ([début, fin[ en dates), hors repas pris à l'extérieur.
function forEachMenuSlotIn(menus, shoppingDay, windows, meals, fn) {
  Object.entries(menus || {}).forEach(([wk, daysMap]) => {
    if (!daysMap || typeof daysMap !== "object") return;
    DAYS.forEach((day, idx) => {
      const slot = daysMap[day];
      if (!slot) return;
      const t = menuDayDate(wk, idx, shoppingDay).getTime();
      if (!windows.some(([from, to]) => t >= from.getTime() && t < to.getTime())) return;
      const attendance = slot.attendance || {};
      meals.forEach(m => {
        const id = slot[m];
        if (!id) return;
        // V2.43.1 — exclut les repas pris à l'extérieur (attendance===[])
        // pour autoriser leur re-proposition : la recette n'a pas été cuisinée.
        const att = attendance[m];
        if (Array.isArray(att) && att.length === 0) return;
        fn(id, t);
      });
    });
  });
}
// Anti-récurrence déjeuner/dîner/petit-déj : 14 jours AVANT la semaine ET
// 14 jours APRÈS (V2.110.0) — régénérer une semaine passée ou courante ne
// doit pas reprendre un plat déjà planifié la semaine suivante.
function recipesUsedRecently(menus, currentWeekStart, days = RECENT_DAYS) {
  const ws = new Date(currentWeekStart); ws.setHours(0,0,0,0);
  const sd = shoppingDayOfWeekStart(ws);
  const set = new Set();
  const lastUsedMap = new Map();
  const windows = [[addDays(ws, -days), ws], [addDays(ws, 7), addDays(ws, 7 + days)]];
  forEachMenuSlotIn(menus, sd, windows, ["breakfast","lunch","dinner"], (id, t) => {
    set.add(id);
    // lastUsedMap sert à « la plus ancienne d'abord » : une date future compte
    // comme très récente (on l'évite autant qu'une servie hier).
    const ts = t >= ws.getTime() ? ws.getTime() : t;
    const prev = lastUsedMap.get(id);
    if (prev == null || ts > prev) lastUsedMap.set(id, ts);
  });
  return {set, lastUsedMap};
}
// V2.33.0 — Compte combien de fois une recette a été servie dans les
// `days` derniers jours (default RECENT_DAYS = 14). Utilisé dans la fiche
// recette pour informer l'utilisateur "servie X fois ces 15 derniers jours".
function countRecipeUsageRecent(menus, recipeId, fromDate, days = RECENT_DAYS, shoppingDay = 1) {
  if (!recipeId || !menus) return 0;
  const end = new Date(fromDate);
  let count = 0;
  forEachMenuSlotIn(menus, shoppingDay, [[addDays(end, -days), end]], ["breakfast","lunch","dinner","snack","dessert"], (id) => {
    if (id === recipeId) count++;
  });
  return count;
}
// Sélection en cascade : on essaie d'abord d'éviter à la fois les recettes déjà
// servies cette semaine (hardAvoid, contrainte dure) et celles servies dans les
// 14 derniers jours (softAvoid). Si plus aucune recette « fraîche » n'est dispo,
// on choisit la plus ancienne hors-hardAvoid plutôt que de tirer au hasard
// dans tout le pool — ce qui évitait l'ancien bug "même recette que la semaine
// précédente alors que d'autres dormaient depuis 2 mois".
// V2.109.0 — `strict` : pour les SOUS-POOLS prioritaires (restes à
// utiliser, batch-friendly) qui ont un repli sur le pool principal. En mode
// strict, aucun repli best-effort : si rien ne respecte nutrition / CG /
// anti-doublon semaine, on renvoie null et l'appelant tente le pool suivant.
// Sans ça, un sous-pool d'1 recette (ex. hachis « bœuf cuit » en restes)
// était servi quoi qu'il arrive → plat en double dans la semaine et
// plafond viande rouge dépassé (2-3 % des semaines, mesuré).
function pickFromPool(pool, {hardAvoid = new Set(), softAvoid = new Set(), lastUsedMap = new Map(), ratings = {}, profile = null, favorites = null, costBias = 0, nutritionFilter = null, mealType = null, day = null, cgMax = Infinity, avoidSimilarTo = [], familySaturated = null, strict = false} = {}) {
  if (pool.length === 0) return null;
  // V2.99.2 — Filtre temps de prep par jour si `day` fourni.
  // Permet d'appliquer maxPrepMinutesWeekend (sam/dim) vs maxPrepMinutes
  // (lun-ven). Best-effort : si le pool filtré est vide, on retombe sur
  // le pool d'origine (mieux qu'un slot vide).
  if (day != null && profile) {
    const cap = effectiveMaxPrep(profile, day);
    const filtered = pool.filter(r => (r.prep + r.cook) <= cap);
    if (filtered.length > 0) pool = filtered;
  }
  // V2.71.0 (#75 niveau 2) — pré-filtre nutritionnel sur les seuils MAX
  // (œufs, viande rouge, charcuterie). Appliqué d'abord ; si le pool filtré
  // est vide, on tombe sur le pool d'origine (best-effort, le bandeau alertera).
  if (typeof nutritionFilter === "function") {
    const filtered = pool.filter(nutritionFilter);
    if (filtered.length > 0) pool = filtered;
    else if (strict) return null;
  }
  // V2.99.30 / V2.99.31 — Filtre HARD CG par repas (cf. mealCgMax).
  // V2.99.31 resserre le fallback (× 1.2 puis × 1.4 max au lieu de × 1.7)
  // suite au cas Ven 5 juin où un risotto à 45 CG passait dans le fallback
  // × 1.7 alors que le cap dinner T2 était 25.
  if (cgMax !== Infinity && cgMax > 0) {
    const cgOf = (r) => {
      const g = computeRecipeGlycemic(r);
      return (g && g.cg != null) ? g.cg : null;
    };
    let filtered = pool.filter(r => {
      const cg = cgOf(r);
      return cg == null || cg <= cgMax;
    });
    if (filtered.length === 0) {
      filtered = pool.filter(r => {
        const cg = cgOf(r);
        return cg == null || cg <= cgMax * 1.2;
      });
    }
    if (filtered.length === 0) {
      filtered = pool.filter(r => {
        const cg = cgOf(r);
        return cg == null || cg <= cgMax * 1.4;
      });
    }
    if (filtered.length > 0) pool = filtered;
    else if (strict) return null;
  }
  // V2.99.x — Anti-jumeaux intra-journée : écarte les plats trop similaires
  // (nom ou ingrédients) à ceux déjà placés ce jour. Souple : seulement si ≥3
  // candidats restent, pour ne jamais assécher un slot déjà contraint
  // (allergies/saison/IG), même esprit que l'anti-staple lunch/dinner.
  if (avoidSimilarTo && avoidSimilarTo.length > 0) {
    const filtered = pool.filter(r => !avoidSimilarTo.some(o => recipeSimilarity(r, o) >= SIMILAR_DAY_THRESHOLD));
    if (filtered.length >= 3) pool = filtered;
  }
  // V2.110.0 — Anti-jumeaux semaine (cf. makeDishFamilyGuard) : même règle
  // souple (≥3 candidats). Un sous-pool strict (restes, batch) n'a pas de
  // seuil : s'il ne reste que des jumeaux, on rend la main au pool principal.
  if (typeof familySaturated === "function") {
    const filtered = pool.filter(r => !familySaturated(r));
    if (filtered.length >= 3) pool = filtered;
    else if (strict) {
      if (filtered.length === 0) return null;
      pool = filtered;
    }
  }
  // Niveau 1 — recettes ni servies cette semaine, ni servies depuis 3 mois.
  let candidates = pool.filter(r => !hardAvoid.has(r.id) && !softAvoid.has(r.id));
  if (candidates.length > 0) return weightedPick(candidates, ratings, profile, favorites, costBias, mealType);
  if (strict) {
    // Sous-pool : on tolère le retour d'une recette « récente » (softAvoid)
    // mais jamais un doublon dans la semaine (hardAvoid).
    candidates = pool.filter(r => !hardAvoid.has(r.id));
    return candidates.length > 0 ? weightedPick(candidates, ratings, profile, favorites, costBias, mealType) : null;
  }
  // Niveau 2 — fraîches épuisées : on rouvre softAvoid mais on privilégie le plus ancien.
  candidates = pool.filter(r => !hardAvoid.has(r.id));
  if (candidates.length > 0) {
    const sorted = [...candidates].sort(byOldestFirst(lastUsedMap));
    const cutoff = Math.max(1, Math.ceil(sorted.length / 3));
    return weightedPick(sorted.slice(0, cutoff), ratings, profile, favorites, costBias, mealType);
  }
  // Niveau 3 — extrême (toutes en hardAvoid) : prendre la plus ancienne du pool entier
  // pour ne pas laisser un slot vide. Ne devrait jamais arriver tant que pool ≥ 7.
  return [...pool].sort(byOldestFirst(lastUsedMap))[0];
}

function byOldestFirst(lastUsedMap) {
  // Recettes jamais servies (timestamp absent → 0) passent devant les plus récentes.
  return (a, b) => (lastUsedMap.get(a.id) ?? 0) - (lastUsedMap.get(b.id) ?? 0);
}

function weightedPick(list, ratings, profile, favorites, costBias = 0, mealType = null) {
  // V2.29.0 — utilise getEffectiveRating si profile fourni (moyenne pondérée
  // par adultEquivalent des membres ayant noté). Sinon ancien comportement.
  // V2.40.0 (issue #2) — boost ×2 sur les recettes dont la cuisine est dans
  // `profile.preferredCuisines` (max 3, hors "universel"). Cible ~50 % de
  // share de recettes préférées sous distribution uniforme. Boost neutre
  // (×1) si aucune cuisine sélectionnée.
  // V2.62.0 (issue #20) — boost ×1.3 sur les recettes favorites du foyer.
  // Boost léger pour ne pas saturer (vs ×2 sur cuisine préférée).
  // V2.67.0 (issue #71) — biais coût `costBias` (0-1.5) appliqué quand le
  // budget hebdo est serré relativement au catalogue. Calculé dans
  // generateWeek à partir du ratio (catalog_mean × foyer × slots) / target.
  // Effet : `w *= (mean_pool_cost / max(0.3, recipe_cost))^costBias`. Le
  // poolMean est calculé sur la liste reçue (post-filtrage hard/softAvoid),
  // donc le bias est relatif au pool, pas au catalogue global.
  const preferred = new Set(profile?.preferredCuisines || []);
  const favSet = favorites instanceof Set ? favorites : new Set(Array.isArray(favorites) ? favorites : []);
  let poolMeanCost = 0;
  if (costBias > 0 && list.length > 0) {
    poolMeanCost = list.reduce((s, r) => s + recipeEffectiveCost(r), 0) / list.length;
  }
  // V2.109.0 (#100) — Boost « ❤ J'aime ». likeShare(r) = part des membres du
  // foyer qui aiment ≥1 ingrédient de r (même granularité foyer que les
  // exclusions en génération). Boost max auto-limité par la prévalence p des
  // recettes « aimées » dans la liste : bMax = min(1.5, (1-p)/(2p)) garantit
  // que leur probabilité de tirage reste ≤ 1/3 par slot (anti-monotonie) —
  // et vaut ≤ 1 (aucun boost) si elles sont déjà ≥ 1/3 du pool.
  const nMembers = profile?.members?.length || 0;
  const likeShare = new Map();
  if (nMembers > 0 && profile.members.some(m => m.likes?.length)) {
    list.forEach(r => {
      const n = recipeLikedBy(r, profile).length;
      if (n > 0) likeShare.set(r.id, n / nMembers);
    });
  }
  const likedP = list.length ? likeShare.size / list.length : 0;
  const likeBMax = likedP > 0 ? Math.max(1, Math.min(1.5, (1 - likedP) / (2 * likedP))) : 1;
  const weights = list.map(r => {
    const rating = profile ? getEffectiveRating(ratings, r.id, profile) : (ratings[r.id] ?? 3);
    let w;
    if (rating <= 1) w = 0.2;
    else if (rating < 2.5) w = 0.6;
    else if (rating < 3.5) w = 1.0;
    else if (rating < 4.5) w = 1.6;
    else w = 2.4;
    if (preferred.size > 0 && r.cuisine && preferred.has(r.cuisine)) w *= 2;
    if (favSet.has(r.id)) w *= 1.3;
    if (likeShare.has(r.id)) w *= 1 + (likeBMax - 1) * likeShare.get(r.id);
    if (costBias > 0 && poolMeanCost > 0) {
      const cost = Math.max(0.3, recipeEffectiveCost(r));
      w *= Math.pow(poolMeanCost / cost, costBias);
    }
    // V2.95.0 (#83) — Boost circadien CG : favorise les recettes dont la CG
    // tombe dans le tier "low" du repas concerné (lunch ≤14, dinner ≤10).
    // Pénalise légèrement le tier "high". Skip pour les sportifs (cf. CLAUDE.md
    // profileSkipsCircadianCg → endurance & force exemptés).
    if (mealType && !profileSkipsCircadianCg(profile)) {
      const g = computeRecipeGlycemic(r);
      if (g && g.cg != null) {
        const tier = glycemicTierForMeal(g.cg, mealType);
        if (tier === "low") w *= 1.3;        // boost recettes "conformes" au tier circadien
        else if (tier === "high") w *= 0.5;  // pénalité douce, pas exclusion
      }
    }
    // V2.97.0 (#3) — Pénalité épicerie spécialisée si profile.preferCommonIngredients
    // est ON. Concerne les recettes avec ≥2 ingrédients non trouvables en grande
    // surface française standard (tomatille, paneer, citron confit, chaat masala…).
    if (profile?.preferCommonIngredients && (r.tags || []).includes("epicerie-specialisee")) {
      w *= 0.3;
    }
    // V3.0 (issue #98) — Mode camping : boost des recettes sans cuisson.
    // La restriction matériel (eq ⊆ {stove, bowl}) est déjà appliquée en
    // amont par baseFilter via effectiveEquipment. Ici on privilégie en plus
    // les recettes `no-cook` (salades composées, assiettes froides) pour les
    // journées de forte chaleur ou en cas de panne de gaz. Boost modéré (×1.6)
    // pour surfacer sans écraser les plats chauds au réchaud.
    if (profile?.campingMode && (r.tags || []).includes("no-cook")) {
      w *= 1.6;
    }
    // V2.99.16 — Boost protéique pour foyer sportif. Sans ce levier, l'algo
    // pouvait sortir un menu IG-conforme mais protéiné-déficitaire pour un
    // foyer avec sportif force/endurance (cible 1.3-1.8 g/kg/j vs 0.83
    // sédentaire). Le KPI dashboard signalait la carence mais trop tard.
    // On boost à la génération sur lunch/dinner uniquement (petit-déj/snack/
    // dessert ont leurs propres logiques + contributions plus faibles à la
    // cible). Seuils protéines/portion : 20g+ riche (steak, légumineuses bien
    // dosées), 12-20g standard, <8g pauvre. Si macros null (ingrédients non
    // couverts par data-glycemic), comportement neutre = pas de pénalité.
    if (mealType && (mealType === "lunch" || mealType === "dinner") && isAthleteHousehold(profile)) {
      const macros = computeRecipeMacros(r);
      if (macros) {
        if (macros.protein >= 20)      w *= 1.5;
        else if (macros.protein >= 12) w *= 1.2;
        else if (macros.protein < 8)   w *= 0.7;
      }
    }
    return w;
  });
  const total = weights.reduce((a,b)=>a+b, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < list.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return list[i];
  }
  return list[list.length-1];
}

// ----- Staples (féculents/légumineuses) — anti-doublon midi/soir -----------
// Règle métier : on n'enchaîne pas le même féculent ou la même légumineuse
// au déjeuner ET au dîner du même jour (ex. riz midi → pas de riz le soir).
// Variantes regroupées sous un même token (« riz complet », « riz basmati », etc. → « riz »).
const STAPLE_TOKENS = [
  // Féculents
  ["riz",            /\briz\b/i],
  ["pâtes",          /\bpâtes\b|\bspaghettis?\b|\btagliatelles?\b|\blasagnes?\b|\bpennes?\b|\bfusillis?\b|\bmacaronis?\b|\bcoquillettes?\b|\bvermicelles?\b|\bnouilles?\b|\bravioli/i],
  ["boulgour",       /\bboulgour\b/i],
  ["semoule",        /\bsemoule\b|\bcouscous\b/i],
  ["quinoa",         /\bquinoa\b/i],
  ["sarrasin",       /\bsarrasin\b|\bkasha\b/i],
  ["polenta",        /\bpolenta\b/i],
  ["millet",         /\bmillet\b/i],
  ["épeautre",       /\bépeautre\b/i],
  ["orge",           /\borge\b/i],
  ["pomme de terre", /\bpommes?\s+de\s+terre\b|\bpatates?\b(?!\s+douce)/i],
  ["patate douce",   /\bpatates?\s+douces?\b/i],
  // Légumineuses
  ["lentilles",      /\blentilles?\b/i],
  ["pois chiches",   /\bpois\s+chiches?\b/i],
  ["haricots rouges",/\bharicots?\s+rouges?\b/i],
  ["haricots blancs",/\bharicots?\s+blancs?\b/i],
  ["haricots noirs", /\bharicots?\s+noirs?\b/i],
  ["haricots mungo", /\bharicots?\s+mungo\b/i],
  ["fèves",          /\bfèves?\b/i],
  ["pois cassés",    /\bpois\s+cassés?\b/i],
  ["edamame",        /\bedamame\b/i],
  ["soja",           /\bsoja\b|\btofu\b|\btempeh\b/i],
];

function recipeStaples(recipe) {
  const found = new Set();
  recipe.ing.forEach(([name]) => {
    STAPLE_TOKENS.forEach(([token, re]) => {
      if (re.test(name)) found.add(token);
    });
  });
  return found;
}

// V2.99.x — Garde-fou anti-jumeaux intra-journée (retour HedgeX 2026-06-03) :
// empêche deux plats trop similaires le même jour (ex : "Œufs cocotte épinards"
// au petit-déj ET "Œufs cocotte épinards et chèvre" au dîner). On croise nom ET
// ingrédients : deux jumeaux peuvent diverger sur l'un (chèvre/parmesan changent
// les ingrédients mais pas le plat) tout en restant identiques sur l'autre.
const SIMILAR_DAY_THRESHOLD = 0.65;
const NAME_STOPWORDS = new Set(["aux","au","à","a","et","de","des","du","la","le","les","l","d","en","sauce","maison","four","express","façon","style","sans","avec","une","un","ou","pour"]);
function recipeNameTokens(r) {
  const out = new Set();
  (r.name || "").toLowerCase().split(/[\s,()'’\-]+/).forEach(w => {
    if (w.length > 2 && !NAME_STOPWORDS.has(w)) out.add(w);
  });
  return out;
}
function recipeMainIngredients(r) {
  // ingrédients structurants : on ignore les épices (bruit aromatique)
  const out = new Set();
  (r.ing || []).forEach(ing => {
    if (!Array.isArray(ing) || !ing[0]) return;
    if (ing.length >= 4 && ing[3] === "spices") return;
    out.add(String(ing[0]).toLowerCase());
  });
  return out;
}
function setJaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  a.forEach(x => { if (b.has(x)) inter++; });
  return inter / (a.size + b.size - inter);
}
// Similarité = max(Jaccard ingrédients, Jaccard mots du nom). Coût négligeable
// (pool × ≤5 plats déjà placés dans la journée).
function recipeSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a.id === b.id) return 1;
  return Math.max(
    setJaccard(recipeMainIngredients(a), recipeMainIngredients(b)),
    setJaccard(recipeNameTokens(a), recipeNameTokens(b))
  );
}

// V2.110.0 — Anti-jumeaux SEMAINE par « famille de plat ». Deux tiramisus
// aux noms et ingrédients différents (fromage blanc vs mascarpone-fraises)
// passent sous le seuil de similarité ci-dessus, mais restent le même plat
// perçu. Famille = mot-tête du nom (« tiramisu », « taboulé », « crumble ») +
// le plat cité après « façon » (« panna cotta façon tiramisu »). Si le mot-tête
// est un ingrédient (« Salade de lentilles », « Pavé de saumon »), on garde
// aussi le mot suivant, sinon toutes les salades formeraient une seule famille.
const DISH_SKIP_WORDS = new Set(["verrine", "mini", "bouchee"]);
const DISH_ALIASES = {tagine: "tajine", daurade: "dorade"};
const DISH_STOPWORDS = new Set(["aux","au","et","de","des","du","la","le","les","en","sauce","maison","four","express","facon","style","sans","avec","une","un","ou","pour","sur","leger","legere","allege","allegee"]);
let dishIngredientHeads = null;
function dishWords(text) {
  return canonicalName(text.replace(/['’]/g, " ").replace(/panna cotta/gi, "pannacotta"))
    .split(/[\s—:\/]+/)
    .map(w => DISH_ALIASES[w] || w)
    .filter(w => w.length > 2 && !DISH_STOPWORDS.has(w));
}
const dishFamiliesCache = new WeakMap();
function recipeDishFamilies(r) {
  if (dishFamiliesCache.has(r)) return dishFamiliesCache.get(r);
  if (!dishIngredientHeads) {
    dishIngredientHeads = new Set();
    [...REF.ingredients, ...REF.glycemic].forEach(x => {
      const h = canonicalName(x.id).split(" ")[0];
      if (h) dishIngredientHeads.add(h);
    });
  }
  const out = new Set();
  const w = dishWords(r.name || "");
  while (w.length && DISH_SKIP_WORDS.has(w[0])) w.shift();
  if (w.length) out.add(dishIngredientHeads.has(w[0]) && w[1] ? w[0] + " " + w[1] : w[0]);
  const raw = (r.name || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const m of raw.matchAll(/\bfacon ([a-z]+(?: cotta)?)/g)) {
    const f = dishWords(m[1])[0];
    if (f && !dishIngredientHeads.has(f)) out.add(f);
  }
  dishFamiliesCache.set(r, out);
  return out;
}
function dishGroupOf(type) {
  if (type === "lunch" || type === "dinner") return "main";
  if (type === "dessert" || type === "snack") return "sweet";
  return null;
}
// Plats de la semaine (hors petit-déjeuner, qui a sa propre rotation), en
// sautant éventuellement la case qu'on est en train de (re)choisir.
let recipesByIdForDish = null;
function placedRecipesOfWeek(days, skip = null) {
  if (!recipesByIdForDish) recipesByIdForDish = new Map(RECIPES.map(r => [r.id, r]));
  const out = [];
  Object.entries(days || {}).forEach(([d, s]) => ["lunch","dinner","snack","dessert"].forEach(m => {
    if (skip && skip.day === d && skip.meal === m) return;
    const r = s?.[m] ? recipesByIdForDish.get(s[m]) : null;
    if (r) out.push(r);
  }));
  return out;
}
// Quotas hebdo par famille, calculés une fois par génération. Quota = 1 pour
// un plat signature ; une famille fréquente dans les pools de la saison (soupe
// en hiver, salade de fruits en été) garde un quota proportionnel à sa part :
// round(2 × part × créneaux), pour ne pas assécher la génération. Plats
// (déjeuner + dîner) et sucrés (dessert + goûter) sont comptés à part.
function dishFamilyQuotas(pools, profile) {
  const groups = {
    main:  {types: ["lunch", "dinner"],  slots: 14},
    sweet: {types: ["dessert", "snack"], slots: 7 + (profile?.snackEnabled ? 7 : 0)},
  };
  const quotas = {};
  for (const [g, def] of Object.entries(groups)) {
    const pool = def.types.flatMap(t => pools[t] || []);
    const share = new Map();
    pool.forEach(r => recipeDishFamilies(r).forEach(f => share.set(f, (share.get(f) || 0) + 1)));
    const n = Math.max(1, pool.length);
    quotas[g] = (f) => Math.max(1, Math.round(2 * (share.get(f) || 0) / n * def.slots));
  }
  return quotas;
}
// Prédicat « cette recette ajouterait une famille déjà à son quota parmi les
// plats placés cette semaine ».
function makeDishFamilyGuard(placed, quotas) {
  const count = new Map();
  placed.forEach(r => {
    const g = dishGroupOf(r.type);
    if (g) recipeDishFamilies(r).forEach(f => count.set(g + ":" + f, (count.get(g + ":" + f) || 0) + 1));
  });
  return (r) => {
    const g = dishGroupOf(r.type);
    if (!g || !quotas[g]) return false;
    for (const f of recipeDishFamilies(r)) {
      if ((count.get(g + ":" + f) || 0) >= quotas[g](f)) return true;
    }
    return false;
  };
}

// Renvoie les IDs servis dans le slot `mealKey` au cours des `days` jours
// précédant `weekStart`. Sert à empêcher qu'un goûter (ou dessert) du dimanche
// réapparaisse le lundi de la semaine suivante.
function recentMealSlots(menus, weekStart, mealKey, days = 7) {
  // V2.110.0 — dates réelles (cf. menuDayDate) + symétrique : les `days`
  // jours avant la semaine et les `days` jours après.
  const ws = new Date(weekStart); ws.setHours(0,0,0,0);
  const set = new Set();
  forEachMenuSlotIn(menus, shoppingDayOfWeekStart(ws),
    [[addDays(ws, -days), ws], [addDays(ws, 7), addDays(ws, 7 + days)]],
    [mealKey], (id) => set.add(id));
  return set;
}

function generateWeek({profile, ratings, menus, weekStart, keepLocked, favorites}) {
  const season = getSeason(weekStart);
  // Sécurité : on exclut large à la génération hebdo (allergies de TOUS les membres).
  // L'attendance par repas n'est connue qu'au remplacement manuel slot par slot.
  const allergies = effectiveAllergies(profile, null);
  const exclusions = effectiveExclusions(profile, null);
  const baseFilter = (type) => RECIPES.filter(r =>
    r.type === type &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, allergies) &&
    !recipeHasExcluded(r, exclusions) &&
    recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
    recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
    recipeRespectsSkill(r, profile.skillLevel) &&
    getEffectiveRating(ratings, r.id, profile) >= 3
  );
  const breakfasts = baseFilter("breakfast");
  const lunches    = baseFilter("lunch");
  const dinners    = baseFilter("dinner");
  const desserts   = baseFilter("dessert");
  const snacks     = baseFilter("snack");

  // V2.47.0 (issue #12) — Mode batch cooking : sous-pools batch-friendly
  // pour les `target` premiers jours du planning si le mode est actif
  // (override hebdo > preference globale).
  const isBatchActive = (() => {
    const sd2 = profile?.shoppingDay ?? 1;
    const wk = weekKey(weekStart, sd2);
    const weeklyOverride = menus[wk]?.batchCookingActive;
    if (typeof weeklyOverride === "boolean") return weeklyOverride;
    return !!profile?.batchCookingEnabled;
  })();
  const batchTarget = Math.max(3, Math.min(7, profile?.batchCookingTarget ?? 5));
  // V2.110.0 — quotas anti-jumeaux semaine (cf. dishFamilyQuotas).
  const familyQuotas = dishFamilyQuotas({lunch: lunches, dinner: dinners, dessert: desserts, snack: snacks}, profile);
  const lunchesBatch = isBatchActive ? lunches.filter(r => (r.tags || []).includes("batch-friendly")) : [];
  const dinnersBatch = isBatchActive ? dinners.filter(r => (r.tags || []).includes("batch-friendly")) : [];

  // V2.67.0 (issue #71) — biais coût en génération si le budget est serré
  // relativement au catalogue. Sur foyer HedgeX (4.4 adult-eq, 200 €), le
  // catalogue moyen × foyer × slots ≈ 364 € → ratio 1.82 → costBias ~ 1.0.
  // Bias appliqué dans weightedPick : pondération inverse au coût relatif au
  // pool. Effet : décale la distribution vers les recettes moins chères tout
  // en préservant la diversité (vs filtrage dur qui casse la rotation).
  // Limites : ratio 1-1.1 → bias 0 (catalogue OK), 1.1-2 → bias 0-1.5,
  // > 2 → bias plafonné à 1.5 (au-delà il faut élargir le catalogue).
  // V2.99.1 (#71 fix) — costBias cap relevé 1.5 → 3.0 et formule plus agressive.
  // Diagnostic : foyer 4.4 adult-eq + budget 200€ → ratio projeté 1.82. Avec
  // cap 1.5, le boost vers le bas du quartile n'était pas suffisant et le pool
  // restait dominé par les recettes ≥3€/portion. Cap 3.0 permet de forcer la
  // queue quand ratio ≥ 2.0 (catalogue fondamentalement trop cher pour le foyer).
  const costBias = (() => {
    const target = profile?.budgetWeekly;
    if (!target || target <= 0) return 0;
    const allActivePools = [breakfasts, lunches, dinners];
    if (profile?.snackEnabled) allActivePools.push(snacks);
    allActivePools.push(desserts);
    const allPoolRecipes = allActivePools.flat();
    if (allPoolRecipes.length === 0) return 0;
    const meanCost = allPoolRecipes.reduce((s, r) => s + recipeEffectiveCost(r), 0) / allPoolRecipes.length;
    const slotsPerWeek = allActivePools.length * 7;
    const foyerMult = totalEquivalents(profile);
    const projectedCost = meanCost * foyerMult * slotsPerWeek;
    const ratio = projectedCost / target;
    if (ratio <= 1.1) return 0;
    // Formule V2.99.1 : ratio 1.1 → 0, 1.5 → 0.8, 2.0 → 1.8, 2.5+ → 3.0 cap.
    return Math.min(3.0, (ratio - 1.1) * 2.0);
  })();
  const {set: recentlyUsed, lastUsedMap} = recipesUsedRecently(menus, weekStart);
  // V2.110.0 — plats servis à ±7 jours : jamais réintroduits, même par le
  // swap budget « élargi » (qui ramenait les recettes bon marché en boucle).
  const nearlyUsed = recipesUsedRecently(menus, weekStart, 7).set;
  const sd = profile?.shoppingDay ?? 1;
  // V2.27.0 — Lecture rétrocompat : on cherche d'abord la clé du shoppingDay
  // courant ; si absent, fallback sur l'ancienne clé "lundi" (anciens menus).
  const existing = menus[weekKey(weekStart, sd)] || (sd !== 1 ? (menus[weekKey(weekStart, 1)] || {}) : {});

  const days = {};
  const usedThisWeek = new Set();           // lunch + dinner anti-redondance
  // Cooldown 7 jours pour desserts/snacks → couvre la jonction dimanche → lundi
  // de la semaine suivante (un même dessert/goûter ne reviendra pas avant 8 jours).
  const dessertsCooldown = recentMealSlots(menus, weekStart, "dessert", 7);
  const snacksCooldown   = recentMealSlots(menus, weekStart, "snack",   7);

  // V2.71.0 (#75 niveau 2) — Pré-filtrage nutritionnel pendant la génération.
  // Running totals des axes MAX (œufs, viande rouge, charcuterie). Avant chaque
  // pickFromPool, on filtre du pool les recettes qui pousseraient au-dessus du
  // seuil. Si le pool filtré est vide, fallback best-effort sur le pool entier.
  // Les axes MIN (poisson, légumineuses) sont traités en POST-traitement par
  // optimizeForNutritionMins, qui swap des slots vers les manquants.
  const totalEqGen = totalEquivalents(profile);
  const nutTotals = {eggs: 0, redMeatGrams: 0, charcuterieGrams: 0, addedSugarsGrams: 0, saltGrams: 0};
  const nutThresholds = {
    eggsMax: 10 * totalEqGen,
    redMeatMax: 500 * totalEqGen,
    charcuterieMax: 100 * totalEqGen,
    // V2.99.37 (#75 L3a) — Sucres ajoutés. Limite stricte OMS 10 % AET = 50 g/j
    // utilisée comme cap dur. L'idéal 25 g/j est juste affiché à l'UI.
    addedSugarsMax: 50 * 7 * totalEqGen,
    // V2.99.38 (#75 L3b) — Sel. Limite OMS 5 g/j utilisée comme cap dur.
    // PNNS idéal 3 g/j juste affiché à l'UI.
    saltMax: 5 * 7 * totalEqGen,
  };
  // Init nutTotals avec les slots verrouillés (= conservés) pour que le filtre
  // tienne compte de la contribution déjà engagée. mealMult ici = totalEqGen
  // (l'attendance n'est pas encore définie sur les nouvelles générations).
  if (keepLocked) {
    DAYS.forEach(day => {
      const prevSlot = existing[day] || {};
      const lockedMap = prevSlot.locked || {};
      ["breakfast","lunch","dinner","snack","dessert"].forEach(meal => {
        if (!lockedMap[meal]) return;
        const rid = prevSlot[meal];
        if (!rid) return;
        const recipe = RECIPES.find(r => r.id === rid);
        if (!recipe) return;
        const att = (prevSlot.attendance || {})[meal];
        const mealMult = mealEquivalents(profile, att);
        if (mealMult <= 0) return;
        const c = recipeNutritionContribution(recipe, mealMult);
        nutTotals.eggs += c.eggs;
        nutTotals.redMeatGrams += c.redMeatGrams;
        nutTotals.charcuterieGrams += c.charcuterieGrams;
        nutTotals.addedSugarsGrams += c.addedSugarsGrams;
        nutTotals.saltGrams += c.saltGrams;
      });
    });
  }
  const accrueNutrition = (recipe, mealMult) => {
    if (!recipe || mealMult <= 0) return;
    const c = recipeNutritionContribution(recipe, mealMult);
    nutTotals.eggs += c.eggs;
    nutTotals.redMeatGrams += c.redMeatGrams;
    nutTotals.charcuterieGrams += c.charcuterieGrams;
    nutTotals.addedSugarsGrams += c.addedSugarsGrams;
    nutTotals.saltGrams += c.saltGrams;
  };
  // Closure qui produit un filtre adapté au mealMult d'un slot donné. Tolérance
  // d'arrondi côté œufs (+0.5) car certaines recettes ont des fractions d'œuf
  // dans des préparations partagées (cake, frittata familiale).
  // V2.71.1 — DOUBLE garde-fou pour empêcher les recettes mono-œufs très
  // chargées (frittata 6, tortilla 6, quiche 4, mini-bricks 8) de saturer
  // le budget hebdo en un seul slot :
  //   1. Cap par slot : aucune recette ne peut contribuer > 30 % du seuil
  //      hebdo en une seule pioche. Pour œufs/foyer 4.4 : 13.2 max/slot.
  //   2. Cap cumulé : la projection (running + cand) ne doit pas dépasser
  //      le seuil hebdo. Comportement V2.71.0 préservé.
  const SLOT_CAP_RATIO = 0.30;
  const makeNutritionFilter = (mealMult) => (recipe) => {
    const c = recipeNutritionContribution(recipe, mealMult);
    // 1) Cap par slot
    if (c.eggs > nutThresholds.eggsMax * SLOT_CAP_RATIO) return false;
    if (c.redMeatGrams > nutThresholds.redMeatMax * SLOT_CAP_RATIO) return false;
    if (c.charcuterieGrams > nutThresholds.charcuterieMax * SLOT_CAP_RATIO) return false;
    // V2.99.37 (#75 L3a) — Cap par slot sucres ajoutés (30 % du cap hebdo)
    if (c.addedSugarsGrams > nutThresholds.addedSugarsMax * SLOT_CAP_RATIO) return false;
    // V2.99.38 (#75 L3b) — Cap par slot sel (30 % du cap hebdo OMS 5g/jour)
    if (c.saltGrams > nutThresholds.saltMax * SLOT_CAP_RATIO) return false;
    // 2) Cap cumulé (projection running totals + candidat)
    if (nutTotals.eggs + c.eggs > nutThresholds.eggsMax + 0.5) return false;
    if (nutTotals.redMeatGrams + c.redMeatGrams > nutThresholds.redMeatMax) return false;
    if (nutTotals.charcuterieGrams + c.charcuterieGrams > nutThresholds.charcuterieMax) return false;
    // V2.99.37 (#75 L3a) — Cap cumulé sucres ajoutés (limite stricte OMS 10 % AET)
    if (nutTotals.addedSugarsGrams + c.addedSugarsGrams > nutThresholds.addedSugarsMax) return false;
    // V2.99.38 (#75 L3b) — Cap cumulé sel (limite OMS 5 g/jour)
    if (nutTotals.saltGrams + c.saltGrams > nutThresholds.saltMax) return false;
    return true;
  };

  // Garde-fou CG journalier — V2.99.30 refonte.
  // ANCIEN DESIGN (V2.23.0 → V2.99.29) : ex-post + re-roll x3
  //   On générait toute la journée puis on vérifiait dayCgTier. Si "high",
  //   on restaurait les snapshots et on repickait tout (3 tentatives).
  //   Problèmes : (1) re-rolls aveugles sans capitaliser sur ce qui marchait
  //   (2) boost circadien dans weightedPick stochastique ×1.3/×0.5 mais
  //   pas bloquant (3) pas de contrainte amont par repas ⇒ foyer T2 strict
  //   ne pouvait pas obtenir un planning <80 CG/j en pratique.
  //
  // NOUVEAU DESIGN (V2.99.30) : hard filter par repas avec budget proportionnel
  //   1. cgBudgetDay = cgTarget.medium (seuil de tolérance foyer)
  //   2. À chaque pick, calcul de cgMaxPerMeal proportionnel + dynamique
  //      (réalloc selon ce qui a déjà été consommé)
  //   3. pickFromPool filtre HARD le pool sur recette.cg ≤ cgMaxPerMeal
  //      (fallback gradué ×1.3 → ×1.7 → pool d'origine si vide)
  //   4. Re-roll réduit à 2 attempts (filet de sécurité, plus principal)
  //   5. Sportifs (cgTarget = null) : cgMaxPerMeal = Infinity (skip filter)
  const cgTarget = householdCgTarget(profile);
  const cgBudgetDay = cgTarget?.medium ?? null;  // null pour endurance_athlete
  const CG_MAX_DAY_ATTEMPTS = 2;

  // V2.177.1 — Jours voisins (fête, compétition) sur les vraies dates, à travers
  // les semaines. La semaine générée est lue dans `existing` (fêtes et compés y
  // sont déjà posées), pas dans `days` en construction (sinon un jour AVANT une
  // fête était généré sans connaître la fête).
  const slotAtGen = makeSlotAt(menus, sd, {wk: weekKey(weekStart, sd), menu: existing});
  const lightSlots = new Set(); // "jour|repas" protégés des optimisations budget / nutrition
  DAYS.forEach((day, i) => {
    const prev = existing[day] || {};
    const locked = prev.locked || {};
    const dayDate = dateOfPlanningDay(weekStart, day, sd);
    // Veille et jour J d'une compétition : déjeuner et dîner faciles à digérer
    // (isPreCompetitionFriendly), best-effort si le pool filtré est vide.
    const lightMeals = competitionNeedsLightMeals(competitionPhaseAt(slotAtGen, dayDate));
    const lightOf = (pool) => {
      if (!lightMeals) return pool;
      const f = pool.filter(isPreCompetitionFriendly);
      return f.length > 0 ? f : pool;
    };
    if (lightMeals) { lightSlots.add(day + "|lunch"); lightSlots.add(day + "|dinner"); }
    const lunchesD = lightOf(lunches), lunchesBatchD = lightOf(lunchesBatch);
    const dinnersD = lightOf(dinners), dinnersBatchD = lightOf(dinnersBatch);

    let slot = null;
    let attempt = 0;
    while (attempt < CG_MAX_DAY_ATTEMPTS) {
      attempt++;
      // Snapshot des sets mutables pour pouvoir restorer en cas de re-roll
      const usedSnapshot     = new Set(usedThisWeek);
      const dessertsSnapshot = new Set(dessertsCooldown);
      const snacksSnapshot   = new Set(snacksCooldown);
      // V2.71.0 (#75 niveau 2) — snapshot des compteurs nutrition pour
      // pouvoir restorer si la journée est re-roll au CG.
      const nutSnapshot = {...nutTotals};
      // V2.99.30 → V2.99.32 — Tracker du CG consommé dans la journée + budget
      // ajusté selon mode fête/compensation J-1/J+1.
      // V2.99.32 fix : avant, cgBudgetDay était calculé UNE FOIS hors boucle,
      // ignorant la compensation glycémique fête (+25%) et J-1/J+1 (-15%).
      // Désormais on appelle dayCgTargetWithFeastAt(slotAtGen, dayDate, cgTarget) qui
      // retourne le seuil ajusté pour ce jour précis.
      // V2.99.31 : 2e attempt durci (× 0.85) pour exclure plus de high-CG.
      let cgConsumedThisDay = 0;
      const adjustedCgTarget = cgTarget ? dayCgTargetWithFeastAt(slotAtGen, dayDate, cgTarget) : null;
      const cgBudgetDayAdjusted = adjustedCgTarget?.medium ?? null;
      const cgRelaxFactor = attempt === 1 ? 1.0 : 0.85;
      const cgBudgetThisDay = cgBudgetDayAdjusted != null ? cgBudgetDayAdjusted * cgRelaxFactor : null;
      // Helper local : récupère la CG d'une recette (ou null si non calculable)
      const recipeCg = (r) => {
        if (!r) return null;
        const g = computeRecipeGlycemic(r);
        return (g && g.cg != null) ? g.cg : null;
      };

      slot = {locked: {...locked}};
      // préserver l'attendance existante
      if (prev.attendance) slot.attendance = prev.attendance;
      // V2.75.0 (#79) — Préserver les invités ponctuels du slot (lecture seule
      // pour la génération, mais ils doivent rester pour la liste de courses).
      if (prev.guests) slot.guests = prev.guests;
      if (prev.guestNote) slot.guestNote = prev.guestNote;
      // V2.76.0 (#80) — Préserver l'apéro du jour (sec ou dînatoire).
      // Si l'apéro est dînatoire, le dinner sera ignoré ci-dessous.
      if (prev.apero) slot.apero = prev.apero;
      // V2.77.0 (#81) — Préserver le mode fête du jour.
      if (prev.feast) slot.feast = prev.feast;
      // V2.85.0 (#76 L3) — Préserver l'événement compétition du jour
      if (prev.competitionEvent) slot.competitionEvent = prev.competitionEvent;

      // Breakfast: rotation glissante semaine après semaine.
      // V2.45.0 (fix #82) — l'ancienne rotation `(i + attempt - 1) % length`
      // redémarrait à 0 chaque semaine ⇒ toujours les 7 mêmes breakfasts
      // alors que le pool en contient ~47. On ajoute un offset basé sur
      // le numéro de semaine pour faire défiler le pool. Avec 47 breakfasts,
      // on parcourt 6,7 semaines avant de revenir au début.
      if (keepLocked && locked.breakfast && prev.breakfast) {
        slot.breakfast = prev.breakfast;
      } else if (breakfasts.length > 0) {
        const weekIdx = Math.floor(weekStart.getTime() / (7 * 24 * 60 * 60 * 1000));
        const startIdx = (weekIdx * 7 + i + attempt - 1) % breakfasts.length;
        // V2.71.1 — Filtre nutritionnel sur le breakfast aussi : on respecte
        // la rotation V2.45.0 mais on saute les indices dont la recette
        // pousserait au-dessus du cap (slot ou cumulé). Si tout le pool est
        // déjà au-dessus, fallback rotation pure (best-effort).
        // V2.99.13 — Anti-récurrence intra-semaine sur breakfast (alignement
        // sur lunch/dinner). Sans cela, quand le filtre nutritionnel élimine
        // plusieurs candidats consécutifs, plusieurs jours retombent sur la
        // même recette (bug observé semaine 22-28 mai 2026 : "Smoothie bowl"
        // sorti 3 fois, "Baghrir" 2 fois consécutifs).
        const bfMm = mealEquivalents(profile, slot.attendance?.breakfast);
        const bfFilter = makeNutritionFilter(bfMm);
        // V2.99.30 — Filtre CG sur breakfast aussi : aligne sur lunch/dinner.
        // L'ancienne rotation glissante ne tenait pas compte de la CG ⇒ breakfasts
        // à 18 CG pouvaient consommer 22 % du budget T2 strict (80) sans contrôle.
        const bfCgMax = mealCgMax(cgBudgetThisDay, "breakfast", cgConsumedThisDay);
        const cgOk = (cand) => {
          if (bfCgMax === Infinity) return true;
          const cg = recipeCg(cand);
          return cg == null || cg <= bfCgMax;
        };
        const cgOkRelaxed = (cand, factor) => {
          if (bfCgMax === Infinity) return true;
          const cg = recipeCg(cand);
          return cg == null || cg <= bfCgMax * factor;
        };
        let chosen = null;
        // Niveau 1 : filtre nutri + anti-récurrence + CG strict
        for (let k = 0; k < breakfasts.length; k++) {
          const cand = breakfasts[(startIdx + k) % breakfasts.length];
          if (bfFilter(cand) && !usedThisWeek.has(cand.id) && cgOk(cand)) { chosen = cand; break; }
        }
        // Niveau 2 : relax CG × 1.3
        if (!chosen) {
          for (let k = 0; k < breakfasts.length; k++) {
            const cand = breakfasts[(startIdx + k) % breakfasts.length];
            if (bfFilter(cand) && !usedThisWeek.has(cand.id) && cgOkRelaxed(cand, 1.3)) { chosen = cand; break; }
          }
        }
        // Niveau 3 : relâche l'anti-récurrence mais garde nutri + CG relax × 1.5
        if (!chosen) {
          for (let k = 0; k < breakfasts.length; k++) {
            const cand = breakfasts[(startIdx + k) % breakfasts.length];
            if (bfFilter(cand) && cgOkRelaxed(cand, 1.5)) { chosen = cand; break; }
          }
        }
        // Niveau 4 : nutri seul (rotation pure CG-libre)
        if (!chosen) {
          for (let k = 0; k < breakfasts.length; k++) {
            const cand = breakfasts[(startIdx + k) % breakfasts.length];
            if (bfFilter(cand)) { chosen = cand; break; }
          }
        }
        // Niveau 5 : cas dégénéré
        if (!chosen) chosen = breakfasts[startIdx];
        slot.breakfast = chosen.id;
        usedThisWeek.add(chosen.id);
        // accrue nutrition (les locked sont déjà dans nutTotals via le pré-init)
        accrueNutrition(chosen, bfMm);
        // V2.99.30 — Tracker CG consommée
        const cgConsumed = recipeCg(chosen);
        if (cgConsumed != null) cgConsumedThisDay += cgConsumed;
      }

      // V2.47.0 (issue #12) — Mode batch cooking : pour les `batchTarget`
      // premiers jours, on pioche dans le sous-pool batch-friendly. Fallback
      // gracieux sur le pool normal si le sous-pool est épuisé (anti-récurrence).
      const useBatchPool = isBatchActive && i < batchTarget;

      // V2.50.1 (issue #13) — Restes : collecter les producesLeftovers des
      // jours J-1 et J-2 (uniquement si batch OFF, cohérence avec la
      // désactivation du composant LeftoverSuggestions). Ces termes
      // permettront de booster les recettes avec usesLeftovers matchant.
      const leftoverBoostTerms = [];
      if (!isBatchActive && profile?.leftoverSuggestionsEnabled !== false) {
        for (let priorOffset = 1; priorOffset <= 2; priorOffset++) {
          const priorIdx = i - priorOffset;
          if (priorIdx < 0) continue;
          const priorDay = DAYS[priorIdx];
          const priorSlot = days[priorDay];
          if (!priorSlot) continue;
          ["lunch","dinner"].forEach(m => {
            const id = priorSlot[m];
            if (!id) return;
            const r = RECIPES.find(x => x.id === id);
            if (r && Array.isArray(r.producesLeftovers)) {
              r.producesLeftovers.forEach(t => {
                if (!leftoverBoostTerms.includes(t)) leftoverBoostTerms.push(t);
              });
            }
          });
        }
      }
      const matchUsesPool = (pool) =>
        leftoverBoostTerms.length === 0
          ? []
          : pool.filter(r =>
              Array.isArray(r.usesLeftovers) &&
              r.usesLeftovers.some(t => leftoverBoostTerms.includes(t))
            );

      // V2.99.x — Plats déjà placés ce jour (pour le garde-fou anti-jumeaux).
      // Closure lue à chaque pioche : reflète breakfast (déjà posé) puis lunch,
      // dinner… au fur et à mesure. L'ordre breakfast→lunch→dinner→snack→dessert
      // garantit que chaque repas évite ceux déjà choisis le même jour.
      const placedToday = () => ["breakfast","lunch","dinner","snack","dessert"]
        .map(m => slot[m]).filter(Boolean)
        .map(id => RECIPES.find(r => r.id === id)).filter(Boolean);
      // V2.110.0 — Anti-jumeaux semaine : jours déjà construits + journée en cours.
      const weekFamilyGuard = () => makeDishFamilyGuard(placedRecipesOfWeek({...days, [day]: slot}), familyQuotas);

      // Lunch
      const lunchMealMult = mealEquivalents(profile, slot.attendance?.lunch);
      const lunchNutFilter = makeNutritionFilter(lunchMealMult);
      // V2.77.4 (#80) — Si apéro déjeunatoire (dinatoire + meal lunch), pas de lunch
      if (slotIsAperoDinatoireOnMeal(prev, "lunch")) {
        // pas de lunch ce jour (remplacé par l'apéro déjeunatoire)
      } else if ((slotFeastObj(prev)?.services >= 2) && slotFeastObj(prev)?.meal === "lunch") {
        // V2.78.x (#81 V2) — Mode fête structuré : les plats sont dans slot.feast, pas de lunch standard
      } else if (keepLocked && locked.lunch && prev.lunch) {
        slot.lunch = prev.lunch;
        usedThisWeek.add(prev.lunch);
      } else {
        // V2.99.30 — cgMax adaptatif au profil + budget restant après breakfast
        const lunchCgMax = mealCgMax(cgBudgetThisDay, "lunch", cgConsumedThisDay);
        let picked = null;
        // V2.50.1 — Priorité 1 : sous-pool usesLeftovers matchant les
        // produces des jours précédents (chaînage cohérent).
        const lunchUsesPool = matchUsesPool(lunchesD);
        if (lunchUsesPool.length > 0) {
          picked = pickFromPool(lunchUsesPool, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: lunchNutFilter, mealType: "lunch", day, cgMax: lunchCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard(), strict: true});
        }
        if (!picked && useBatchPool && lunchesBatchD.length > 0) {
          picked = pickFromPool(lunchesBatchD, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: lunchNutFilter, mealType: "lunch", day, cgMax: lunchCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard(), strict: true});
        }
        if (!picked) {
          picked = pickFromPool(lunchesD, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: lunchNutFilter, mealType: "lunch", day, cgMax: lunchCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard()});
        }
        if (picked) {
          slot.lunch = picked.id;
          usedThisWeek.add(picked.id);
          accrueNutrition(picked, lunchMealMult);
          // V2.99.30 — Tracker CG
          const cgC = recipeCg(picked);
          if (cgC != null) cgConsumedThisDay += cgC;
        }
      }
      // Note V2.71.0 : les slots locked sont déjà comptés en pré-init en
      // début de generateWeek, on n'accumule pas à nouveau ici.

      // Dinner — anti-doublon semaine + anti-récurrence 3 mois + pas le même féculent/légumineuse que le lunch du jour
      // V2.76.0 / V2.77.4 (#80) — Si apéro dînatoire ce jour (meal=dinner ou legacy sans meal), on ne pioche pas de dinner
      if (slotIsAperoDinatoireOnMeal(prev, "dinner")) {
        // pas de dinner ce jour
      } else if ((slotFeastObj(prev)?.services >= 2) && slotFeastObj(prev)?.meal === "dinner") {
        // V2.78.x (#81 V2) — Mode fête structuré : les plats sont dans slot.feast, pas de dinner standard
      } else if (keepLocked && locked.dinner && prev.dinner) {
        slot.dinner = prev.dinner;
        usedThisWeek.add(prev.dinner);
      } else {
        let dinnerPool = dinnersD;
        let dinnerBatchPool = dinnersBatchD;
        const lunchRecipe = slot.lunch ? RECIPES.find(r => r.id === slot.lunch) : null;
        if (lunchRecipe) {
          const lunchStaples = recipeStaples(lunchRecipe);
          if (lunchStaples.size > 0) {
            const stapleFilter = r => {
              const ds = recipeStaples(r);
              for (const s of lunchStaples) if (ds.has(s)) return false;
              return true;
            };
            const filtered = dinnersD.filter(stapleFilter);
            // Filtre conservé seulement si ≥ 3 candidats — sinon mieux vaut un doublon staple qu'un slot dégradé.
            if (filtered.length >= 3) dinnerPool = filtered;
            const filteredBatch = dinnersBatchD.filter(stapleFilter);
            if (filteredBatch.length >= 3) dinnerBatchPool = filteredBatch;
          }
        }
        const dinnerMealMult = mealEquivalents(profile, slot.attendance?.dinner);
        const dinnerNutFilter = makeNutritionFilter(dinnerMealMult);
        // V2.99.30 — cgMax adaptatif. Dinner pioche après lunch dans l'ordre
        // actuel ; sa physiologie soir (sensibilité insuline réduite) justifie
        // une allocation plus stricte mais on respecte l'ordre code.
        const dinnerCgMax = mealCgMax(cgBudgetThisDay, "dinner", cgConsumedThisDay);
        let picked = null;
        // V2.50.1 — Priorité 1 : sous-pool usesLeftovers matchant les
        // produces des jours précédents (intersect avec le filtre staple).
        const dinnerUsesPool = matchUsesPool(dinnerPool);
        if (dinnerUsesPool.length > 0) {
          picked = pickFromPool(dinnerUsesPool, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: dinnerNutFilter, mealType: "dinner", day, cgMax: dinnerCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard(), strict: true});
        }
        if (!picked && useBatchPool && dinnerBatchPool.length > 0) {
          picked = pickFromPool(dinnerBatchPool, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: dinnerNutFilter, mealType: "dinner", day, cgMax: dinnerCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard(), strict: true});
        }
        if (!picked) {
          picked = pickFromPool(dinnerPool, {hardAvoid: usedThisWeek, softAvoid: recentlyUsed, lastUsedMap, ratings, profile, favorites, costBias, nutritionFilter: dinnerNutFilter, mealType: "dinner", day, cgMax: dinnerCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard()});
        }
        if (picked) {
          slot.dinner = picked.id;
          usedThisWeek.add(picked.id);
          accrueNutrition(picked, dinnerMealMult);
          const cgC = recipeCg(picked);
          if (cgC != null) cgConsumedThisDay += cgC;
        }
      }

      // Snack (goûter) — anti-doublon sur 8 jours glissants (cf. snacksCooldown)
      if (profile.snackEnabled) {
        if (keepLocked && locked.snack && prev.snack) {
          slot.snack = prev.snack;
          snacksCooldown.add(prev.snack);
        } else if (snacks.length > 0) {
          const snackMealMult = mealEquivalents(profile, slot.attendance?.snack);
          const snackNutFilter = makeNutritionFilter(snackMealMult);
          const snackCgMax = mealCgMax(cgBudgetThisDay, "snack", cgConsumedThisDay);
          const picked = pickFromPool(snacks, {hardAvoid: snacksCooldown, ratings, profile, favorites, costBias, nutritionFilter: snackNutFilter, mealType: "snack", day, cgMax: snackCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard()});
          if (picked) {
            slot.snack = picked.id;
            snacksCooldown.add(picked.id);
            accrueNutrition(picked, snackMealMult);
            const cgC = recipeCg(picked);
            if (cgC != null) cgConsumedThisDay += cgC;
          }
        }
      }

      // Dessert — 1 par jour, anti-doublon sur 8 jours glissants (cf. dessertsCooldown)
      if (keepLocked && locked.dessert && prev.dessert) {
        slot.dessert = prev.dessert;
        dessertsCooldown.add(prev.dessert);
      } else if (desserts.length > 0) {
        const dessertMealMult = mealEquivalents(profile, slot.attendance?.dessert);
        const dessertNutFilter = makeNutritionFilter(dessertMealMult);
        const dessertCgMax = mealCgMax(cgBudgetThisDay, "dessert", cgConsumedThisDay);
        const picked = pickFromPool(desserts, {hardAvoid: dessertsCooldown, ratings, profile, favorites, costBias, nutritionFilter: dessertNutFilter, mealType: "dessert", day, cgMax: dessertCgMax, avoidSimilarTo: placedToday(), familySaturated: weekFamilyGuard()});
        if (picked) {
          slot.dessert = picked.id;
          dessertsCooldown.add(picked.id);
          accrueNutrition(picked, dessertMealMult);
          const cgC = recipeCg(picked);
          if (cgC != null) cgConsumedThisDay += cgC;
        }
      }

      // Garde-fou CG : calculer le tier de la journée. On accepte tout sauf
      // "high" (au-dessus du seuil élevé du foyer). On accepte aussi
      // "unknown" (data-glycemic insuffisante) pour ne pas bloquer.
      // V2.99.32 — Utilise adjustedCgTarget pour cohérence avec le budget
      // utilisé au pick (mode fête +25% / compensation J-1/J+1 -15%).
      const dayCg = computeDayCg({[day]: slot}, day, profile);
      const tier = dayCgTier(dayCg.covered > 0 ? dayCg.cg : null, adjustedCgTarget || cgTarget);
      if (tier !== "high") break;

      // tier "high" → re-roll. On restaure les sets pour la prochaine tentative.
      // Les recettes choisies durant cette tentative sont retirées des sets
      // afin que le re-roll puisse les sélectionner à nouveau pour un autre
      // jour ou les éviter pour celui-ci si le pickFromPool tire ailleurs.
      if (attempt < CG_MAX_DAY_ATTEMPTS) {
        usedThisWeek.clear();     usedSnapshot.forEach(id => usedThisWeek.add(id));
        dessertsCooldown.clear(); dessertsSnapshot.forEach(id => dessertsCooldown.add(id));
        snacksCooldown.clear();   snacksSnapshot.forEach(id => snacksCooldown.add(id));
        // V2.71.0 — restore nutTotals au snapshot d'avant la tentative
        Object.assign(nutTotals, nutSnapshot);
      }
    }

    days[day] = slot;
  });
  // Optimisation budget (V2.11.0) : si le coût total dépasse la tolérance,
  // on remplace itérativement les repas les plus chers par des alternatives
  // moins chères respectant toutes les contraintes (saison, allergies,
  // équipement, skill, anti-récurrence). Pure post-traitement, ne change rien
  // si pas de budget configuré.
  let result = optimizeForBudget({days, profile, season, ratings, recentlyUsed, nearlyUsed, frozen: lightSlots});
  // V2.71.0 (#75 niveau 2) — post-traitement : swap pour atteindre les MIN
  // (poisson 2/sem, gras 1/sem, légumineuses 2/sem). Pas de garantie, juste
  // best-effort en restant sous les MAX et hors slots verrouillés.
  result = optimizeForNutritionMins({days: result, profile, season, ratings, recentlyUsed, frozen: lightSlots});
  return result;
}

// optimizeForBudget — algorithme greedy de substitution post-génération.
// Critère d'arrêt : coût total ≤ budgetWeekly × (1 + budgetTolerance/100),
// OU plus aucune substitution possible, OU MAX_ITER atteint.
// À chaque itération, on cherche le swap qui produit la plus grosse économie.
// frozen : Set de "jour|repas" à ne pas remplacer (V2.177.1 : veille et jour J d'une compé).
function optimizeForBudget({days, profile, season, ratings, recentlyUsed, nearlyUsed = new Set(), frozen = new Set()}) {
  const target = profile.budgetWeekly;
  if (!target || target <= 0) return days;
  const tolerance = (profile.budgetTolerance ?? 10) / 100;
  const maxAllowed = target * (1 + tolerance);
  // V2.99.1 (#71 fix) — bump MAX_ITER 25 → 50 + seuil relax abaissé 5 % → 2 %.
  // Diagnostic foyer 4.4 eq + 200€ : saving moyen par swap ~ 8€, besoin de
  // ~130€ de gain ≈ 16 swaps → 25 iter suffisaient en théorie, mais la
  // condition `relaxedSaving ≥ 5 % du budget` (10€) éliminait la queue de
  // swaps mineurs nécessaires pour boucler. Seuil relax 2 % (4€) permet
  // davantage de petits swaps cumulés.
  // V2.67.0 (issue #71) — pools de candidats :
  //   strictPool : exclut recentlyUsed (préserve la rotation 14j)
  //   relaxedPool : inclut recentlyUsed (utilisé seulement si saving ≥ seuil
  //                 du budget, pour ne pas casser la diversité pour un swap mineur)
  const MAX_ITER = 50;
  const SAVING_THRESHOLD_RELAX = target * 0.02;

  const allergies  = effectiveAllergies(profile, null);
  const exclusions = effectiveExclusions(profile, null);
  const baseFilterStrict = (type) => RECIPES.filter(r =>
    r.type === type &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, allergies) &&
    !recipeHasExcluded(r, exclusions) &&
    recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
    recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
    recipeRespectsSkill(r, profile.skillLevel) &&
    getEffectiveRating(ratings, r.id, profile) >= 3 &&
    !recentlyUsed.has(r.id)
  );
  const baseFilterRelaxed = (type) => RECIPES.filter(r =>
    r.type === type &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, allergies) &&
    !recipeHasExcluded(r, exclusions) &&
    recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
    recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
    recipeRespectsSkill(r, profile.skillLevel) &&
    getEffectiveRating(ratings, r.id, profile) >= 3
  );

  const ALL_KEYS = ["breakfast","lunch","dinner","snack","dessert"];
  // V2.110.0 — les swaps budget ne réintroduisent pas de jumeau de semaine.
  const famQuotas = dishFamilyQuotas({lunch: baseFilterRelaxed("lunch"), dinner: baseFilterRelaxed("dinner"), dessert: baseFilterRelaxed("dessert"), snack: baseFilterRelaxed("snack")}, profile);

  for (let iter = 0; iter < MAX_ITER; iter++) {
    const cost = estimateWeekCost(days, profile);
    if (cost <= maxAllowed) return days;

    // Recense les recettes déjà utilisées cette semaine (pour éviter de
    // dupliquer un plat lors de la substitution).
    const usedThisWeek = new Set();
    DAYS.forEach(d => {
      const s = days[d] || {};
      ALL_KEYS.forEach(m => { if (s[m]) usedThisWeek.add(s[m]); });
    });

    let bestSwap = null; // {day, mealKey, newId, saving}
    for (const day of DAYS) {
      const slot = days[day] || {};
      const locked = slot.locked || {};
      const attendance = slot.attendance || {};
      for (const mealKey of ALL_KEYS) {
        if (locked[mealKey] || frozen.has(day + "|" + mealKey)) continue;
        const oldId = slot[mealKey];
        if (!oldId) continue;
        const oldRecipe = RECIPES.find(r => r.id === oldId);
        if (!oldRecipe) continue;
        const oldCost = recipeEffectiveCost(oldRecipe);
        const mealMult = mealEquivalents(profile, attendance[mealKey]);
        const twin = makeDishFamilyGuard(placedRecipesOfWeek(days, {day, meal: mealKey}), famQuotas);
        // 1er essai : pool strict (rotation 14j préservée)
        let candidates = baseFilterStrict(mealKey).filter(r =>
          recipeEffectiveCost(r) < oldCost &&
          r.id !== oldId &&
          !usedThisWeek.has(r.id) &&
          !twin(r)
        );
        let cheapest = null;
        if (candidates.length > 0) {
          cheapest = candidates.reduce((b, c) => recipeEffectiveCost(c) < recipeEffectiveCost(b) ? c : b);
        }
        let saving = cheapest ? (oldCost - recipeEffectiveCost(cheapest)) * mealMult : 0;
        // 2nd essai : pool élargi (autorise recentlyUsed) seulement si l'économie
        // est significative (≥ 5 % du target), pour ne pas casser la rotation
        // pour des swaps mineurs.
        const relaxedCandidates = baseFilterRelaxed(mealKey).filter(r =>
          recipeEffectiveCost(r) < oldCost &&
          r.id !== oldId &&
          !usedThisWeek.has(r.id) &&
          !nearlyUsed.has(r.id) &&
          !twin(r)
        );
        if (relaxedCandidates.length > 0) {
          const relaxedCheapest = relaxedCandidates.reduce((b, c) => recipeEffectiveCost(c) < recipeEffectiveCost(b) ? c : b);
          const relaxedSaving = (oldCost - recipeEffectiveCost(relaxedCheapest)) * mealMult;
          if (relaxedSaving > saving && relaxedSaving >= SAVING_THRESHOLD_RELAX) {
            cheapest = relaxedCheapest;
            saving = relaxedSaving;
          }
        }
        if (cheapest && saving > 0 && (!bestSwap || saving > bestSwap.saving)) {
          bestSwap = {day, mealKey, newId: cheapest.id, saving};
        }
      }
    }
    if (!bestSwap) break; // plus rien à substituer
    days[bestSwap.day][bestSwap.mealKey] = bestSwap.newId;
  }
  return days;
}

// V2.71.0 (#75 niveau 2) — Swap post-génération pour atteindre les seuils MIN
// nutrition : poisson ≥ 2 portions / sem, dont 1 grasse, légumineuses ≥ 2.
// Algorithme greedy par cible :
//   1. Calculer les totaux courants
//   2. Pour chaque MIN non atteint, parcourir les slots non verrouillés et
//      pas déjà couvrants ; chercher dans le pool une recette qui apporte
//      la propriété manquante ET respecte les MAX (œufs, viande rouge,
//      charcuterie). Faire le swap, mettre à jour les totaux.
//   3. S'arrêter quand toutes les MIN sont atteintes ou aucun swap possible.
// Note : on échange en priorité les slots dont la recette d'origine n'a
// AUCUNE des 3 propriétés (poisson, légumineuse) pour ne pas perdre une
// portion existante en gagnant une autre (ex : éviter de remplacer une
// recette légumineuse par du poisson si on a besoin d'une légumineuse).
function optimizeForNutritionMins({days, profile, season, ratings, recentlyUsed, frozen = new Set()}) {
  if (!profile || !profile.members?.length) return days;
  const allergies  = effectiveAllergies(profile, null);
  const exclusions = effectiveExclusions(profile, null);
  // Pool de candidats par type, filtré sur tous les critères durs (sauf rating
  // qui est softé : on accepte ≥ 2.5 pour élargir le pool de remplacement).
  const baseFilter = (type) => RECIPES.filter(r =>
    r.type === type &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, allergies) &&
    !recipeHasExcluded(r, exclusions) &&
    recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
    recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
    recipeRespectsSkill(r, profile.skillLevel) &&
    getEffectiveRating(ratings, r.id, profile) >= 2.5
  );
  const famQuotas = dishFamilyQuotas({lunch: baseFilter("lunch"), dinner: baseFilter("dinner"), dessert: baseFilter("dessert"), snack: baseFilter("snack")}, profile);
  const totalEq = totalEquivalents(profile);
  const eggsMax = 10 * totalEq;
  const redMeatMax = 500 * totalEq;
  const charcuterieMax = 100 * totalEq;
  const ALL_KEYS = ["breakfast","lunch","dinner","snack","dessert"];
  // 5 cibles MIN possibles (foyer) :
  const MIN_TARGETS = [
    {key: "fishOily",      need: 1, predicate: (c) => c.hasFishOily},
    {key: "fishAny",       need: 2, predicate: (c) => c.hasFishOily || c.hasFishLean},
    {key: "legume",        need: 2, predicate: (c) => c.hasLegume},
  ];
  // Helper : recalcule totaux courants pour la semaine
  const recompute = () => {
    const t = {eggs: 0, redMeatGrams: 0, charcuterieGrams: 0,
               fishOily: 0, fishLean: 0, legume: 0};
    DAYS.forEach(day => {
      const slot = days[day] || {};
      const att = slot.attendance || {};
      ALL_KEYS.forEach(meal => {
        const rid = slot[meal];
        if (!rid) return;
        const a = att[meal];
        if (Array.isArray(a) && a.length === 0) return;
        const recipe = RECIPES.find(r => r.id === rid);
        if (!recipe) return;
        const mm = mealEquivalents(profile, a);
        if (mm <= 0) return;
        const c = recipeNutritionContribution(recipe, mm);
        t.eggs += c.eggs;
        t.redMeatGrams += c.redMeatGrams;
        t.charcuterieGrams += c.charcuterieGrams;
        if (c.hasFishOily) t.fishOily++;
        if (c.hasFishLean) t.fishLean++;
        if (c.hasLegume) t.legume++;
      });
    });
    return t;
  };
  let totals = recompute();
  // Boucle de swap : max 6 tentatives totales (suffit pour 3 MIN avec marges).
  const MAX_NUT_SWAPS = 6;
  for (let it = 0; it < MAX_NUT_SWAPS; it++) {
    // Identifier le manque le plus criant (proportion need vs current)
    let target = null;
    if (totals.fishOily < 1) target = MIN_TARGETS[0];
    else if (totals.fishOily + totals.fishLean < 2) target = MIN_TARGETS[1];
    else if (totals.legume < 2) target = MIN_TARGETS[2];
    if (!target) break; // tous les MIN atteints
    // V2.109.0 — Anti-doublon : ne jamais introduire une recette déjà au menu.
    const usedIds = new Set();
    DAYS.forEach(d => ALL_KEYS.forEach(m => { const id = days[d]?.[m]; if (id) usedIds.add(id); }));
    let bestSwap = null;
    for (const day of DAYS) {
      const slot = days[day] || {};
      const locked = slot.locked || {};
      const att = slot.attendance || {};
      for (const mealKey of ALL_KEYS) {
        if (locked[mealKey] || frozen.has(day + "|" + mealKey)) continue;
        const oldId = slot[mealKey];
        if (!oldId) continue;
        const oldRecipe = RECIPES.find(r => r.id === oldId);
        if (!oldRecipe) continue;
        const a = att[mealKey];
        if (Array.isArray(a) && a.length === 0) continue;
        const mm = mealEquivalents(profile, a);
        if (mm <= 0) continue;
        const oldContrib = recipeNutritionContribution(oldRecipe, mm);
        // Si l'ancienne recette couvre déjà cette cible, swap inutile (on
        // perdrait la couverture pour la regagner).
        if (target.predicate(oldContrib)) continue;
        // Si elle couvre une autre MIN dont on a aussi besoin, ne pas la perdre.
        if (target.key !== "legume" && oldContrib.hasLegume && totals.legume <= 2) continue;
        if (target.key !== "fishOily" && oldContrib.hasFishOily && totals.fishOily <= 1) continue;
        if (target.key !== "fishAny" && (oldContrib.hasFishOily || oldContrib.hasFishLean) && totals.fishOily + totals.fishLean <= 2) continue;
        // Chercher un candidat cible dans le pool du même type.
        const twin = makeDishFamilyGuard(placedRecipesOfWeek(days, {day, meal: mealKey}), famQuotas);
        let candidates = baseFilter(mealKey).filter(r =>
          r.id !== oldId &&
          !usedIds.has(r.id) &&
          !twin(r) &&
          target.predicate(recipeNutritionContribution(r, 1))
        );
        // V2.110.0 — préférer une recette hors rotation 14 j (avant, ce swap
        // ramenait la même légumineuse d'une semaine sur l'autre).
        const fresh = candidates.filter(r => !recentlyUsed?.has(r.id));
        if (fresh.length > 0) candidates = fresh;
        if (candidates.length === 0) continue;
        // Évaluer chaque candidat : check qu'il ne pousse pas un MAX.
        for (const cand of candidates) {
          const candContrib = recipeNutritionContribution(cand, mm);
          const projEggs = totals.eggs - oldContrib.eggs + candContrib.eggs;
          const projRed  = totals.redMeatGrams - oldContrib.redMeatGrams + candContrib.redMeatGrams;
          const projCharc = totals.charcuterieGrams - oldContrib.charcuterieGrams + candContrib.charcuterieGrams;
          if (projEggs > eggsMax + 0.5) continue;
          if (projRed > redMeatMax) continue;
          if (projCharc > charcuterieMax) continue;
          // OK, swap candidat valide. On prend le 1er trouvé (greedy). On
          // pourrait ranker par cost ou diversité, à itérer si besoin.
          bestSwap = {day, mealKey, oldId, newId: cand.id, oldContrib, candContrib};
          break;
        }
        if (bestSwap) break;
      }
      if (bestSwap) break;
    }
    if (!bestSwap) break; // pas de swap possible pour cette cible
    // Appliquer le swap
    days[bestSwap.day][bestSwap.mealKey] = bestSwap.newId;
    // Mettre à jour les totaux
    totals.eggs += bestSwap.candContrib.eggs - bestSwap.oldContrib.eggs;
    totals.redMeatGrams += bestSwap.candContrib.redMeatGrams - bestSwap.oldContrib.redMeatGrams;
    totals.charcuterieGrams += bestSwap.candContrib.charcuterieGrams - bestSwap.oldContrib.charcuterieGrams;
    if (bestSwap.oldContrib.hasFishOily) totals.fishOily--;
    if (bestSwap.candContrib.hasFishOily) totals.fishOily++;
    if (bestSwap.oldContrib.hasFishLean) totals.fishLean--;
    if (bestSwap.candContrib.hasFishLean) totals.fishLean++;
    if (bestSwap.oldContrib.hasLegume) totals.legume--;
    if (bestSwap.candContrib.hasLegume) totals.legume++;
  }
  return days;
}

// ----- Ingredient aggregation (shopping list) ------------------------------
// V2.92.0 (issue #93) — Inférence sous-groupe d'un ingrédient.
// Approche regex sur le nom canonisé (vs Approche 1 = tag explicite sur 362
// items, abandonnée car beaucoup de maintenance pour priorité-basse).
// Retourne {id, label, order} ou null si pas de sous-groupe identifié →
// fallback "Divers" en fin de catégorie.
const SUBGROUPS = {
  produce: [
    {id:"herbes", label:"Herbes fraîches", order:1, re:/\b(basilic|persil|coriandre|menthe|thym|romarin|ciboulette|estragon|aneth|sauge|laurier|cerfeuil|origan frais|bouquet garni|verveine|citronnelle|herbe|feuille de curry|feuille de fenugrec)\b/},
    {id:"alliacees", label:"Alliacées", order:2, re:/\b(oignon|ail|echalote|poireau|cebette|ciboule|oignon rouge|oignon blanc|oignon nouveau|oignon vert)\b/},
    {id:"feuilles", label:"Légumes-feuilles", order:3, re:/\b(epinard|depinard|salade|laitue|kale|blette|mache|roquette|chou|chou kale|chou rouge|chou blanc|chou vert|chou frise|cresson|endive|pak choi|chou pak|bok choy|brocoli|radicchio|feuille de moutarde|kimchi|pissenlit|chicoree)\b/},
    {id:"racines", label:"Légumes-racines", order:4, re:/\b(carotte|betterave|panais|navet|celeri|topinambour|radis|rave|patate douce|pomme de terre|gingembre|raifort|crosne|rutabaga|jicama|chataigne deau)\b/},
    {id:"fruits-legumes", label:"Légumes-fruits", order:5, re:/\b(tomate|tomatille|courgette|aubergine|poivron|piment|concombre|courge|potiron|butternut|potimarron|avocat|fenouil|artichaut|dartichaut|asperge|gombo|maïs|mais|olives?)\b/},
    {id:"legumineuses-fraiches", label:"Légumineuses fraîches", order:6, re:/\b(petits? pois|pois|feve|haricot vert|haricot beurre|edamame|mange-tout|mange tout|pois gourmand|pois mange-tout|germe de soja|pousse de soja|lentille germee)\b/},
    {id:"champignons", label:"Champignons", order:7, re:/\b(champignon|cepe|girolle|shiitake|pleurote|morille|truffe|portobello)\b/},
    {id:"fruits", label:"Fruits frais", order:8, re:/\b(pomme|poire|banane|fraise|framboise|myrtille|cassis|mure|abricot|peche|nectarine|prune|pruneau|raisin|citron|citron vert|orange|pamplemousse|pomelo|clementine|mandarine|kiwi|mangue|ananas|melon|pasteque|figue|grenade|datte|cerise|litchi|papaye|pitaya|fruit|coing|rhubarbe|airelle|chataigne|zeste|zeste dorange|dorange)\b/},
  ],
  "meat-fish": [
    {id:"volailles", label:"Volailles et lapin", order:1, re:/\b(poulet|dinde|canard|pintade|caille|chapon|volaille|poularde|lapin)\b/},
    {id:"viandes-rouges", label:"Viandes rouges", order:2, re:/\b(boeuf|agneau|porc|veau|mouton|gibier|biche|cerf|sanglier|gigot)\b/},
    {id:"charcuteries", label:"Charcuteries", order:3, re:/\b(jambon|lardon|bacon|chorizo|saucisson|saucisse|pancetta|coppa|rosette|merguez|chipolata|bresaola|prosciutto|grisons|grison|poitrine fumee|allumette)\b/},
    {id:"poissons-gras", label:"Poissons gras", order:4, re:/\b(saumon|sardine|maquereau|thon|hareng|anchois)\b/},
    {id:"poissons-maigres", label:"Poissons maigres", order:5, re:/\b(cabillaud|lieu|merlu|sole|dorade|daurade|bar|loup|julienne|colin|raie|turbot|saint-pierre|truite|carrelet|tilapia|lotte|morue|haddock|espadon|merlan|eglefin|poisson)\b/},
    {id:"fruits-de-mer", label:"Fruits de mer", order:6, re:/\b(crevette|moule|huitre|saint-jacques|saint jacque|calamar|calmar|encornet|poulpe|seiche|gambas|langoustine|crabe|homard|tourteau|bigorneau|bulot|palourde|coque|fruit de mer)\b/},
  ],
  dairy: [
    {id:"oeufs", label:"Œufs et substituts", order:1, re:/\b(oeuf|oeufs|blanc d'oeuf|jaune d'oeuf)\b/},
    {id:"laits", label:"Laits et boissons", order:2, re:/^(lait|boisson|boisson d'amande|boisson d'avoine|boisson de soja|boisson de riz|lait de coco|lait d'amande|lait de soja|lait d'avoine|lait de riz)\b/},
    {id:"yaourts", label:"Yaourts et faisselles", order:3, re:/\b(yaourt|faisselle|fromage blanc|skyr|kefir)\b/},
    {id:"fromages", label:"Fromages", order:4, re:/\b(fromage|parmesan|feta|mozzarella|chevre|comte|gruyere|ricotta|emmental|brie|camembert|roquefort|bleu|halloumi|burrata|mascarpone|cheddar|raclette|reblochon|crottin|fontina|taleggio|tomme|pecorino|paneer|cottage|labneh|cancoillotte)\b/},
    {id:"cremes-beurres", label:"Crèmes et beurres", order:5, re:/\b(creme|beurre|ghee)\b/},
    {id:"vege", label:"Tofu, houmous & végé", order:6, re:/\b(tofu|tempeh|seitan|houmous|falafel)\b/},
  ],
  pantry: [
    // V2.140.6 — Ordre du tableau = ordre de TEST (premier qui correspond) ; l'ordre
    // d'AFFICHAGE est le champ `order`. « Huile d'olive » doit être testée avant « olive ».
    {id:"huiles-vinaigres", label:"Huiles et vinaigres", order:3, re:/^(huile|vinaigre|mirin|melasse)\b/}, // « Thon à l'huile » : pas une huile
    {id:"patisserie", label:"Farines et pâtisserie", order:7, re:/\b(farine|fecule|maizena|levure|bicarbonate|agar|gelatine|chapelure|extrait de vanille|eau de fleur|eau de rose|colorant|pate damande|pate d amande|meringue|biscuit|amaretti|pate a won|won ton|pate a gyoza)\b/},
    {id:"feculents-secs", label:"Féculents secs", order:1, re:/\b(riz|pates|pate complete|pates completes|quinoa|sarrasin|lentille|pois chiche|pois casse|haricot|flageolet|feve|boulgour|boulghour|orge|polenta|semoule|couscous|avoine|millet|epeautre|kasha|tapioca|freekeh|berkouke|crozet|orzo|orecchiette|spaghetti|linguine|tagliatelle|nouille|vermicelle|soba|flocon|makhana|edamame)\b/},
    {id:"boissons", label:"Boissons", order:9, re:/\b(the|cafe|vin|biere|cidre|rhum|jus|eau de coco|eau)\b/},
    {id:"conserves", label:"Conserves et bocaux", order:2, re:/\b(tomates? (concassees?|pelees?|sechees?|confites?)|tomate en boite|concentre de tomates?|en boite|en bocal|boite de|bocal de|olive|thon|anchois|sardine|mais doux|mais en grain|choucroute|feuille de vigne|chataigne|lait de coco|pousse de bambou|citron confit|oignon grelot|chipotle|capre|falafel)\b/},
    {id:"sucres-chocolats", label:"Sucres et chocolats", order:6, re:/\b(sucre|miel|sirop|chocolat|cacao|cassonade|stevia|erythritol|xylitol|confiture|creme de marron|granola)\b/},
    {id:"sauces-condiments", label:"Sauces et condiments", order:4, re:/\b(sauce|moutarde|miso|harissa|tahini|ketchup|mayo|mayonnaise|vinaigrette|pesto|wasabi|sambal|sriracha|cornichon|caprier|caper|gochujang|doenjang|pate de soja|pate de curry|curry|tamarin|tikka|melasse|bouillon|cube|dashi)\b/},
    {id:"oleagineux", label:"Oléagineux et fruits secs", order:5, re:/\b(amande|noix|noisette|pignon|pistache|cajou|graine|sesame|tournesol|chia|lin|courge|pavot|pecan|cacahuete|coco|abricot sec|raisin sec|raisins sec|pruneau|datte|figue sechee|figues sechee|cranberrie|cranberry|goji|baie)\b/},
    {id:"algues-champignons", label:"Algues et champignons secs", order:8, re:/\b(algue|nori|wakame|cepe|morille|champignon|konjac)\b/},
  ],
  spices: [
    {id:"epices", label:"Épices", order:1, re:/\b(cumin|curcuma|paprika|cannelle|cardamome|gingembre|muscade|girofle|safran|coriandre|fenugrec|sumac|piment|espelette|chipotle|ras-el-hanout|ras el hanout|garam masala|curry|tandoori|colombo|baharat|zaatar|chaat masala|ail en poudre|anis|badiane|carvi|cinq epices|fenouil|moutarde|asafoetida|sambar|masala|tonka|harissa|achiote|wasabi|matcha|epice)\b/},
    {id:"herbes-sechees", label:"Herbes séchées", order:2, re:/\b(thym|romarin|origan|laurier|sauge|estragon|herbes? de provence|menthe sechee|basilic seche|aneth|pandan|petale de rose|basilic)\b/},
    {id:"sel-poivre", label:"Sel, poivre & basique", order:3, re:/\b(sel|fleur de sel|poivre|piment d'espelette|vanille|levure|bicarbonate)\b/},
  ],
  bread: [
    {id:"pains-frais", label:"Pains frais", order:1, re:/\b(pain (?!complet)|baguette|miche|tartine)\b/},
    {id:"pains-speciaux", label:"Pains spéciaux", order:2, re:/\b(pain complet|pain au levain|pain de seigle|pain de mie complet|pain integral|pain aux cereales|naan|pita|tortilla|wrap|chapati|focaccia)\b/},
    {id:"crackers", label:"Crackers & biscottes", order:3, re:/\b(cracker|biscotte|cracotte|tartelette|toast|gressin)\b/},
    {id:"pates-galettes", label:"Pâtes à rouler & galettes", order:4, re:/\b(brick|filo|galette|spring roll|gyoza|won ton|pate a)\b/},
  ],
  // frozen + autres : pas de sous-groupes, render flat
};
function inferSubgroup(name, category) {
  const cat = SUBGROUPS[category];
  if (!cat) return null;
  const canon = canonicalName(name);
  // V2.140.5 — aussi au singulier (« Poireaux » partait dans « Divers »).
  const singular = str => str.split(" ").map(w => (w.length > 3 ? w.replace(/[sx]$/, "") : w)).join(" ");
  const sing = singular(canon);
  // V2.140.6 — et sur le nom brut, apostrophe = espace (« Épaule d'agneau », « Blanc d'œuf »).
  const loose = singular(String(name).toLowerCase().replace(/œ/g, "oe").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/['’ʼ‘]/g, " ").replace(/-/g, " ").replace(/\s+/g, " ").trim());
  for (const sg of cat) {
    if (sg.re.test(canon) || sg.re.test(sing) || sg.re.test(loose)) return {id: sg.id, label: sg.label, order: sg.order};
  }
  return null; // → bucket "Divers" en fin de catégorie
}

// V2.96.0 (issue #15) — Substitutions d'ingrédients à valeur nutritionnelle
// équivalente mais moins coûteux. Statique, audit manuel par paire. Le
// modèle volontairement conservateur : on ne substitue que si l'ingrédient
// de remplacement est objectivement moins cher ET garde le bénéfice nutritionnel
// principal (oméga-3, protéines, fibres, micronutriment dominant).
// Format : {fromRe, toLabel, rationale, savingsPctPer100g, category}
// `savingsPctPer100g` est l'économie en % du prix au 100g (estimation),
// calculée lors de la suggestion sur la vraie data-prices.
const INGREDIENT_SUBSTITUTIONS = [
  // Poissons gras — oméga-3
  {fromRe: /\bsaumon( frais)?\b/i, toLabel: "Maquereau frais",   toCanon: "maquereau", rationale: "Même densité d'oméga-3 (EPA + DHA), goût plus marqué", category: "oméga-3"},
  {fromRe: /\bsaumon( frais)?\b/i, toLabel: "Sardines fraîches", toCanon: "sardine",   rationale: "Plus riche en oméga-3 que le saumon, petits poissons donc faible accumulation métaux lourds", category: "oméga-3"},
  {fromRe: /\bcrevettes?\b/i,      toLabel: "Cabillaud",         toCanon: "cabillaud", rationale: "Protéines maigres équivalentes, plus économique", category: "protéines"},
  // Protéines végétales pour végétariser
  {fromRe: /\bboeuf hach[eé]\b/i,  toLabel: "Lentilles vertes cuites + champignons", toCanon: "lentilles vertes", rationale: "Substitut végétal complet (protéines + fer + fibres), version chili / bolognaise / hachis", category: "protéines"},
  {fromRe: /\bpoulet\b/i,          toLabel: "Tofu ferme mariné", toCanon: "tofu",      rationale: "Protéines végétales complètes, marinade compense le goût", category: "protéines"},
  // Céréales / pseudo-céréales
  {fromRe: /\bquinoa\b/i,          toLabel: "Sarrasin (kasha)",  toCanon: "sarrasin",  rationale: "Protéines complètes IG bas (~40), souvent moins cher que le quinoa", category: "féculents complets"},
  {fromRe: /\briz basmati( complet)?\b/i, toLabel: "Riz long complet", toCanon: "riz long complet", rationale: "Même profil glycémique IG bas, parfois moins cher selon les marques", category: "féculents complets"},
  // Oléagineux
  {fromRe: /\bamandes?\b/i,        toLabel: "Graines de tournesol", toCanon: "graines de tournesol", rationale: "Oléagineux comparable (gras mono-insaturés + vitamine E), 60% moins cher", category: "oléagineux"},
  {fromRe: /\bpignons?\b/i,        toLabel: "Graines de courge grillées", toCanon: "graines de courge", rationale: "Texture croquante, gras et magnésium équivalents, 85% moins cher", category: "oléagineux"},
  {fromRe: /\bnoix de cajou\b/i,   toLabel: "Cacahuètes non salées", toCanon: "cacahuetes", rationale: "Protéines + magnésium équivalents, 70% moins cher (attention allergie arachide)", category: "oléagineux"},
  // Fromages
  {fromRe: /\bparmesan\b/i,        toLabel: "Comté râpé",        toCanon: "comte",     rationale: "Fromage à pâte dure très parfumé, calcium + protéines, ~30% moins cher", category: "fromages"},
  {fromRe: /\bmascarpone\b/i,      toLabel: "Yaourt grec + crème", toCanon: "yaourt grec", rationale: "Texture crémeuse équivalente pour panna cotta / cheesecake, protéines plus, gras moins", category: "fromages crémeux"},
  {fromRe: /\bricotta\b/i,         toLabel: "Cottage cheese (faisselle)", toCanon: "fromage blanc", rationale: "Texture caillée comparable, protéines plus", category: "fromages crémeux"},
  // Herbes & épices
  {fromRe: /\bbasilic frais\b/i,   toLabel: "Basilic du potager (si tu en as)", toCanon: "basilic", rationale: "Zéro coût si tu cultives en pot ; sinon basilic séché en dépannage (3× moins parfumé)", category: "herbes"},
  {fromRe: /\bsafran\b/i,          toLabel: "Curcuma + une pointe de paprika", toCanon: "curcuma", rationale: "Couleur jaune-orangé similaire, antioxydants curcumine. Goût différent (terre vs floral) mais acceptable hors plat signature au safran", category: "épices"},
  // Légumes / fruits
  {fromRe: /\bmangue\b/i,          toLabel: "Abricots frais ou pêche", toCanon: "abricot", rationale: "Fruits jaunes-orangés bêta-carotène, plus économiques en saison (juin-août)", category: "fruits"},
  {fromRe: /\bavocat\b/i,          toLabel: "Houmous ou tahini", toCanon: "houmous", rationale: "Crémeux + bons gras, plus économique. Le houmous remplace en tartine, le tahini en sauce", category: "bons gras"},
];

// V2.96.0 (#15) — Suggère N substitutions économiques pour une liste de courses.
// Retourne array trié par savings décroissants, max 5 items.
function suggestBudgetSubstitutions(byCat, profile, actualCost, target) {
  if (!target || target <= 0 || actualCost <= target * 1.05) return []; // <5% de dépassement = OK
  const flat = [];
  Object.entries(byCat).forEach(([cat, list]) => {
    list.forEach(it => flat.push({...it, category: cat}));
  });
  const suggestions = [];
  const seen = new Set();
  for (const sub of INGREDIENT_SUBSTITUTIONS) {
    const matching = flat.filter(it => sub.fromRe.test(it.name) && !seen.has(it.name));
    if (!matching.length) continue;
    for (const it of matching) {
      seen.add(it.name);
      // Estimation savings : prix /100g de l'ingrédient actuel vs substitut
      const canonFrom = canonicalName(it.name);
      const pFrom = dataRef.price(canonFrom);
      const pTo = dataRef.price(sub.toCanon);
      if (!pFrom || !pTo) continue;
      // qty effective en grammes : approximation simple
      let grams = 0;
      if (it.unit === "g") grams = it.qty;
      else if (it.unit === "kg") grams = it.qty * 1000;
      else if (it.unit === "u") grams = it.qty * 100; // fallback
      else continue;
      const costFrom = grams / 100 * pFrom.price;
      const costTo   = grams / 100 * pTo.price;
      const savings  = costFrom - costTo;
      if (savings < 0.30) continue; // <30 cts, pas la peine de suggérer
      suggestions.push({
        from: it.label || it.name,
        to: sub.toLabel,
        rationale: sub.rationale,
        category: sub.category,
        savings: Math.round(savings * 100) / 100,
        qty: it.qty,
        unit: it.unit,
      });
    }
  }
  return suggestions.sort((a, b) => b.savings - a.savings).slice(0, 5);
}

function aggregateShoppingList(weekMenu, profile) {
  const activeSlots = getAllActiveSlots(profile); // inclut dessert + snack si activé
  const agg = {}; // key = `${lcName}|${unit}` → {name, qty, unit, category}
  // V2.75.0 (#79) — Invités ponctuels : lecture ratios foyer + slot.guests
  const guestRatios = profile.guestRatios || defaultGuestRatios();
  // Helper local : process une recette + mult et ajoute à agg.
  // Factorisé V2.76.0 (#80) pour réutilisation par la boucle apéro.
  const addRecipeToAgg = (recipe, mult) => {
    if (!recipe || mult <= 0) return;
    recipe.ing.forEach(([name, qty, unit, category]) => {
      let cName = canonicalName(name);
      let cUnit = dataRef.canonicalUnit(unit);
      let cQty = qty;
      // V2.140.6 — Même article au magasin, mais fiches nutritionnelles distinctes
      // (valeurs à réconcilier) : on regroupe seulement dans la liste de courses.
      if (SHOPPING_ALIASES[cName]) cName = SHOPPING_ALIASES[cName];
      // V2.140.6 — L'eau du robinet ne s'achète pas : pas de ligne « Eau ».
      if (/^eau( (bouillante|chaude|froide|glacee|tiede|fraiche))?$/.test(cName)) return;
      // V2.140.5 — Agrumes : jus seul, zeste ou fruit entier = 3 achats différents.
      const citrus = citrusUse(name, cQty, cUnit, category);
      if (citrus) { cName = citrus.canon; cQty = citrus.qty; cUnit = citrus.unit; }
      // V2.140.0 — Herbes fraîches exclues : elles s'achètent en bouquet et
      // restent en grammes (sinon « 50 g » devenait « 0,5 pièce de 100 g »
      // et ne fusionnait plus avec « 1 bouquet » converti en grammes).
      if (category === "produce" && !isHerbFresh(cName)) {
        const weight = dataRef.produceUnitWeight(cName);
        if (weight != null) {
          const stripped = stripProducePrep(cName);
          if (stripped !== cName && dataRef.ingredient(stripped)?.weightPerPiece != null) {
            cName = stripped;
          }
          if (cUnit === "g") {
            cQty = qty / weight;
            cUnit = "u";
          }
        }
      }
      // V2.138.0 — Féculent acheté SEC mais écrit « cuit » dans la recette
      // (« Lentilles vertes cuites 150 g ») : converti en poids sec à acheter,
      // fusionné avec « Lentilles vertes ». Avant, 150 g cuits + 70 g secs
      // s'additionnaient en « 220 g de lentilles ». Les légumineuses en
      // conserve (pois chiches, haricots : pas de cookedYield) ne bougent pas.
      let cookedToDry = false;
      if (cUnit === "g" || cUnit === "kg") {
        const gly = dataRef.glycemic(cName);
        const dry = gly?.cookedYield ? nutriGrams(name, cQty, cUnit, gly) : null;
        if (dry != null && dry !== dataRef.qtyToGrams(name, cQty, cUnit)) { cQty = dry; cUnit = "g"; cookedToDry = true; }
      }
      const conv = unitConvertForAggregation(cQty, cUnit, cName, category);
      if (conv) { cQty = conv.qty; cUnit = conv.unit; }
      const key = `${cName}|${cUnit}|${category}`;
      if (!agg[key]) {
        // `name` reste la clé stable (cases cochées, sous-groupes) ; `label` = affichage.
        agg[key] = {name: displayCanonName(cName), canon: cName, labels: {}, qty: 0, unit: cUnit, category};
      }
      if (!cookedToDry) agg[key].labels[name] = (agg[key].labels[name] || 0) + 1; // « cuites » ≠ ce qu'on achète
      agg[key].qty += scaleQty(cQty, mult, cName, category);
    });
  };
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const attendance = slot.attendance || {};
    const slotGuests = slot.guests || {};
    // V2.78.x (#81 V2) — Mode fête structuré sur ce slot : itère 2 ou 3 recettes festives
    const feastObj = slotFeastObj(slot);
    const feastIsV2 = feastObj && feastObj.services >= 2;
    activeSlots.forEach(meal => {
      // V2.76.0 / V2.77.4 (#80) — Apéro dînatoire/déjeunatoire saute le meal remplacé
      if (slotIsAperoDinatoireOnMeal(slot, meal)) return;
      // V2.78.x (#81 V2) — Mode fête V2 : on remplace le slot[meal] par les recettes festives
      if (feastIsV2 && feastObj.meal === meal) {
        const attendees = attendance[meal];
        const feastGuests = slot.feast?.guests; // V2.78
        const mult = mealEquivalents(profile, attendees, feastGuests, guestRatios);
        [feastObj.entryId, feastObj.mainId, feastObj.dessertId].filter(Boolean).forEach(rid => {
          const recipe = RECIPES.find(r => r.id === rid);
          addRecipeToAgg(recipe, mult);
        });
        return;
      }
      const rid = slot[meal];
      if (!rid) return;
      const recipe = RECIPES.find(r => r.id === rid);
      if (!recipe) return;
      const attendees = attendance[meal];
      const guests = slotGuests[meal];
      const mult = mealEquivalents(profile, attendees, guests, guestRatios);
      addRecipeToAgg(recipe, mult);
    });
    // V2.76.0 (#80) — Apéro : itère les recettes apéro avec mult héritant
    // de l'attendance dinner + invités spécifiques apéro.
    const apero = slotApero(slot);
    if (apero) {
      const aperoMult = aperoMealMult(slot, profile, guestRatios);
      apero.recipeIds.forEach(rid => {
        const recipe = RECIPES.find(r => r.id === rid);
        addRecipeToAgg(recipe, aperoMult);
      });
    }
  });
  mergeSameItemLines(agg);
  // group by category
  const byCat = {};
  Object.values(agg).forEach(item => {
    item.label = pickDisplayLabel(item.labels, item.canon);
    delete item.labels; delete item.canon;
    if (!byCat[item.category]) byCat[item.category] = [];
    byCat[item.category].push(item);
  });
  Object.values(byCat).forEach(list => list.sort((a,b) => a.name.localeCompare(b.name, "fr")));
  return byCat;
}
// V2.140.5 — Agrumes dans la liste de courses (retour HedgeX) : savoir si une
// recette veut le JUS (on peut acheter du jus en bouteille), le ZESTE (il faut
// des fruits non traités) ou le fruit entier (rondelles, quartiers).
//   « Jus de citron 2 c.à.s », « Citron (jus) 1 »      → « Jus de citron  70 ml (≈ 2 citrons) »
//   « Zeste de citron 1 c.à.c », « Citron (zeste + jus) » → « Citron pour le zeste  2 (peau non traitée) »
//   « Citron 1 », « Citron jaune 1 »                    → « Citron  2 »
// En français courant « citron » = citron jaune.
// Jus et zeste moyens d'un fruit : ordres de grandeur, non vérifiés.
const JUICE_ML_PER_FRUIT = {"citron": 40, "citron vert": 25, "orange": 80, "pamplemousse": 150};
const ZEST_G_PER_FRUIT = {"citron": 2, "citron vert": 1.5, "orange": 4, "pamplemousse": 6};
const VOLUME_TO_ML = {"ml": 1, "cl": 10, "l": 1000, "c.à.s": 15, "c.à.c": 5};
// V2.140.6 — Alias de liste de courses (noms canoniques) : même achat, données
// nutritionnelles différentes non réconciliées (cf. tâches : doublons de fiches).
const SHOPPING_ALIASES = {"edamame surgele": "edamame ecosse", "edamame decortique": "edamame ecosse",
  "flocon davoine complet": "flocon davoine", "flocon de noix de coco": "noix de coco rapee",
  "flocon de noix de coco rapee": "noix de coco rapee"};
const ZEST_SPOON_G = {"g": 1, "c.à.c": 2, "c.à.s": 6, "pincée": 0.5};
function citrusUse(name, qty, unit, category) {
  if (category !== "produce" || !name) return null;
  const raw = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, " ").trim();
  const m = raw.match(/^(?:(jus|zestes?)\s+d(?:e\s+|\s+))?(citron vert|citron jaune|citron|orange|pamplemousse)\b(.*)$/);
  if (!m) return null;
  const fruit = m[2] === "citron jaune" ? "citron" : m[2];
  const rest = m[3].trim();
  if (rest && !rest.startsWith("(")) return null; // « Orange sanguine », « Citron confit »… : article à part
  const paren = (rest.match(/\(([^)]*)\)/) || [null, ""])[1];
  const kind = m[1] === "jus" ? "juice" : m[1] ? "zest" : /zeste/.test(paren) ? "zest" : /^jus\b/.test(paren) ? "juice" : "whole";
  if (kind === "juice") {
    const ml = VOLUME_TO_ML[unit] != null ? qty * VOLUME_TO_ML[unit] : unit === "u" ? qty * JUICE_ML_PER_FRUIT[fruit] : null;
    return ml == null ? null : {canon: fruit === "orange" ? "jus d'orange" : `jus de ${fruit}`, qty: ml, unit: "ml"};
  }
  if (kind === "zest") {
    const fruits = unit === "u" ? qty : ZEST_SPOON_G[unit] != null ? qty * ZEST_SPOON_G[unit] / ZEST_G_PER_FRUIT[fruit] : null;
    return fruits == null ? null : {canon: `${fruit} pour le zeste`, qty: fruits, unit: "u"};
  }
  return {canon: fruit, qty, unit};
}
const pluralFruit = (fruit, n) => (n > 1 ? fruit.split(" ").map(w => w + "s").join(" ") : fruit);

// V2.140.0 — Un même article saisi dans des unités différentes selon les
// recettes (« Persil plat 50 g » + « 1 bouquet », « Olive noire 20 pièces » +
// « 275 g ») donnait 2 lignes dans la liste de courses. On fusionne les lignes
// de même nom et même rayon : tout est converti en grammes (dataRef.qtyToGrams,
// les mêmes conversions que les calories), puis ramené à l'unité la plus
// parlante : pièces si l'article a un poids à la pièce, ml pour un liquide,
// sinon grammes. Une quantité impossible à convertir reste sur sa ligne.
function mergeSameItemLines(agg) {
  const groups = {};
  for (const [key, it] of Object.entries(agg)) (groups[`${it.canon}|${it.category}`] ||= []).push(key);
  for (const keys of Object.values(groups)) {
    if (keys.length < 2) continue;
    const {canon, category} = agg[keys[0]];
    const conv = keys.map(k => ({k, g: dataRef.qtyToGrams(canon, agg[k].qty, agg[k].unit)})).filter(x => x.g != null);
    if (conv.length < 2) continue;
    const items = conv.map(x => agg[x.k]);
    const w = isHerbFresh(canon) ? null : dataRef.produceUnitWeight(canon);
    const grams = conv.reduce((s, x) => s + x.g, 0);
    const unit = w && items.some(it => it.unit === "u") ? "u"
      : items.some(it => it.unit === "ml" || it.unit === "l" || it.unit === "cl") ? "ml" : "g";
    const labels = {};
    items.forEach(it => Object.entries(it.labels).forEach(([l, n]) => { labels[l] = (labels[l] || 0) + n; }));
    conv.forEach(x => delete agg[x.k]);
    const key = `${canon}|${unit}|${category}`;
    agg[key] = {...items[0], labels, unit, qty: unit === "u" ? grams / w : grams};
  }
}

// V2.99.1 (#71 fix) — Estime le coût hebdo moyen projeté du catalogue pour
// un profil donné. Sert au bandeau "Pourquoi ce dépassement ?" et au check
// budget-vs-catalogue de generateWeek. Calcul : pour chaque type de slot
// actif, moyenne du coût × foyerMult × 7 jours, sommé.
function estimateProjectedCatalogCost(profile) {
  if (!profile) return 0;
  const activeSlots = getAllActiveSlots(profile);
  const foyerMult = totalEquivalents(profile);
  let total = 0;
  activeSlots.forEach(meal => {
    const pool = RECIPES.filter(r => r.type === meal);
    if (pool.length === 0) return;
    const meanCost = pool.reduce((s, r) => s + recipeEffectiveCost(r), 0) / pool.length;
    total += meanCost * foyerMult * 7;
  });
  return total;
}

function estimateWeekCost(weekMenu, profile) {
  const activeSlots = getAllActiveSlots(profile);
  let total = 0;
  const guestRatios = profile.guestRatios || defaultGuestRatios();
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const attendance = slot.attendance || {};
    const slotGuests = slot.guests || {};
    const feastObj = slotFeastObj(slot);
    const feastIsV2 = feastObj && feastObj.services >= 2;
    activeSlots.forEach(meal => {
      if (slotIsAperoDinatoireOnMeal(slot, meal)) return;
      // V2.78.x (#81 V2) — Coût du repas festif structuré (2 ou 3 recettes)
      if (feastIsV2 && feastObj.meal === meal) {
        const attendees = attendance[meal];
        const feastGuests = slot.feast?.guests;
        const mult = mealEquivalents(profile, attendees, feastGuests, guestRatios);
        if (mult <= 0) return;
        [feastObj.entryId, feastObj.mainId, feastObj.dessertId].filter(Boolean).forEach(rid => {
          const r = RECIPES.find(rr => rr.id === rid);
          if (r) total += recipeEffectiveCost(r) * mult;
        });
        return;
      }
      const rid = slot[meal];
      if (!rid) return;
      const recipe = RECIPES.find(r => r.id === rid);
      if (!recipe) return;
      const attendees = attendance[meal];
      const guests = slotGuests[meal];
      const mult = mealEquivalents(profile, attendees, guests, guestRatios);
      if (mult <= 0) return;
      total += recipeEffectiveCost(recipe) * mult;
    });
    // V2.76.0 (#80) — Coût de l'apéro
    const apero = slotApero(slot);
    if (apero) {
      const aperoMult = aperoMealMult(slot, profile, guestRatios);
      if (aperoMult > 0) {
        apero.recipeIds.forEach(rid => {
          const recipe = RECIPES.find(r => r.id === rid);
          if (recipe) total += recipeEffectiveCost(recipe) * aperoMult;
        });
      }
    }
  });
  return total;
}

// V2.76.0 (issue #80 Module Réception) — Apéro sec / dînatoire.
// V2.77.4 — Étendu pour supporter aussi le déjeuner (apéro déjeunatoire).
// L'apéro est stocké en slot.apero (singleton par jour). Champs :
//   - meal : "lunch" | "dinner" (sur quel repas) — défaut "dinner" si absent (legacy)
//   - mode : "sec" (en plus) | "dinatoire" (remplace le meal)
//             Quand mode === dinatoire + meal lunch → label "déjeunatoire"
//             Quand mode === dinatoire + meal dinner → label "dînatoire"
//   - recipeIds : ids des amuses-bouches piochés
//   - guests / note : invités ponctuels et note libre
// L'attendance est héritée du meal correspondant (modifiable via 👥).
const APERO_DEFAULT_COUNT = {sec: 4, dinatoire: 8};
function isAperoMode(mode) { return mode === "sec" || mode === "dinatoire"; }
function slotApero(slot) {
  return slot?.apero?.recipeIds?.length ? slot.apero : null;
}
// V2.77.4 — Meal sur lequel l'apéro est posé (fallback "dinner" pour legacy)
function aperoMealOf(slot) {
  const apero = slotApero(slot);
  if (!apero) return null;
  return apero.meal === "lunch" ? "lunch" : "dinner";
}
// V2.77.4 — True si apéro dinatoire pose un remplacement sur ce meal précis
function slotIsAperoDinatoireOnMeal(slot, meal) {
  const apero = slotApero(slot);
  return apero?.mode === "dinatoire" && aperoMealOf(slot) === meal;
}
// Label localisé : "déjeunatoire" si lunch + dinatoire, sinon "dînatoire" ou "sec"
function aperoLabel(apero) {
  if (!apero) return "";
  if (apero.mode === "sec") return "sec";
  return apero.meal === "lunch" ? "déjeunatoire" : "dînatoire";
}
// Multiplicateur portion d'un apéro (présence du meal hôte + invités apéro).
function aperoMealMult(slot, profile, guestRatios) {
  if (!slotApero(slot)) return 0;
  const hostMeal = aperoMealOf(slot);
  const aperoAtt = slot.attendance?.[hostMeal]; // héritée du meal hôte
  return mealEquivalents(profile, aperoAtt, slot.apero.guests, guestRatios);
}
function collectAperoEvents(weekMenu, profile) {
  const events = [];
  if (!weekMenu) return events;
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const apero = slotApero(slot);
    if (apero) {
      events.push({
        day,
        mode: apero.mode,
        meal: aperoMealOf(slot), // V2.77.4 — lunch ou dinner
        label: aperoLabel(apero), // sec / dînatoire / déjeunatoire
        guests: apero.guests,
        guestCount: totalGuestCount(apero.guests),
        note: apero.note || "",
        recipeCount: apero.recipeIds.length,
      });
    }
  });
  return events;
}

// V2.75.0 (#79) — Collecte les événements d'invités d'une semaine pour
// l'affichage de l'astérisque budget. Retourne un tableau d'objets
// {day, meal, count, types, note} pour chaque slot avec ≥ 1 invité.
function collectGuestEvents(weekMenu, profile) {
  const events = [];
  if (!weekMenu) return events;
  const activeSlots = getAllActiveSlots(profile);
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const slotGuests = slot.guests || {};
    const slotNotes = slot.guestNote || {};
    activeSlots.forEach(meal => {
      const guests = slotGuests[meal];
      const count = totalGuestCount(guests);
      if (count > 0) {
        events.push({
          day, meal,
          count,
          guests: guests, // array original
          note: slotNotes[meal] || "",
        });
      }
    });
  });
  return events;
}

// V2.61.1 / V2.72.1 (#90) — Ratio de présence sur une semaine, utilisé pour
// ajuster la cible budget proportionnellement aux slots non externalisés.
// Pondéré par mealEquivalents (= adultes équivalents présents) pour refléter
// le poids relatif d'un slot familial vs un slot solo.
// Returns 1 si pas de profil/slots ou pas d'ajustement nécessaire.
// Factorisé V2.72.1 pour partage entre MenuView (hebdo) et MonthView (mensuel).
function weekAttendanceRatio(weekMenu, profile) {
  if (!profile || !profile.members?.length) return 1;
  const activeSlots = getAllActiveSlots(profile);
  if (activeSlots.length === 0) return 1;
  const fullMult = totalEquivalents(profile);
  const guestRatios = profile.guestRatios || defaultGuestRatios();
  let multActual = 0, multIfFull = 0;
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const att = slot.attendance || {};
    const slotGuests = slot.guests || {};
    const feastObj = slotFeastObj(slot);
    const feastIsV2 = feastObj && feastObj.services >= 2;
    activeSlots.forEach(meal => {
      if (slotIsAperoDinatoireOnMeal(slot, meal)) {
        // V2.77.4 — L'apéro dînatoire/déjeunatoire remplace ce meal —
        // multIfFull compte quand même (un repas aurait été prévu),
        // multActual reflète l'apéro ci-dessous.
        multIfFull += fullMult;
        return;
      }
      // V2.78.x (#81 V2) — Mode fête V2 : utilise les invités stockés sur slot.feast
      if (feastIsV2 && feastObj.meal === meal) {
        multActual += mealEquivalents(profile, att[meal], slot.feast?.guests, guestRatios);
        multIfFull += fullMult;
        return;
      }
      // V2.75.0 (#79) — Inclure les invités dans le multActual
      // pour que le budget cible soit ajusté à la hausse si on accueille.
      multActual += mealEquivalents(profile, att[meal], slotGuests[meal], guestRatios);
      multIfFull += fullMult;
    });
    // V2.76.0 (#80) — Apéro compte aussi
    if (slotApero(slot)) {
      multActual += aperoMealMult(slot, profile, guestRatios);
    }
  });
  return multIfFull > 0 ? multActual / multIfFull : 1;
}

// V2.69.0 (issue #75) — Classification d'un ingrédient sur les axes nutritionnels
// surveillés par les recommandations OMS / WCRF / PNNS / EFSA :
//   egg          : œufs (compter en unités)
//   redMeat      : viande rouge cuite (sommer en grammes)
//   charcuterie  : viandes transformées (CIRC cancérogène certain ; limiter)
//   fishOily     : poisson gras (cible ≥ 1 portion / sem)
//   fishLean     : poisson maigre / fruits de mer (cible total ≥ 2 / sem avec gras)
//   legume       : légumineuses (cible ≥ 2 portions / sem)
// Renvoie null si aucune catégorie ne s'applique.
// Approche : regex sur canonicalName (qui supprime accents, parenthèses,
// qualifiants type « cuit », « frais »…). Filet de poulet, dinde, lapin
// = volaille blanche → null (non comptée en viande rouge).
function classifyNutritionIngredient(name, category) {
  const n = canonicalName(name || "");
  if (!n) return null;
  // V2.69.1 — Exception : "lardons de volaille" sont des dés de poulet/dinde
  // fumés, pas du porc transformé. Pas dans la classification CIRC groupe 1
  // qui vise les viandes rouges transformées. → ni charcuterie, ni viande
  // rouge (volaille blanche).
  if (/\blardon\s*(?:s)?\s*(?:de\s+)?volaille\b/.test(n)) return null;
  // Œufs : "œuf", "oeuf" (canonicalName remplace œ → oe)
  if (/\boeuf\b/.test(n)) return "egg";
  // Viande rouge : mammifères (boeuf, veau, porc, agneau, mouton, gibier).
  // Inclus filets, morceaux nommés (bavette, onglet, gigot, joue, épaule,
  // saute, mijote). Exclu : volaille, lapin.
  if (/\b(boeuf|veau|porc|agneau|mouton|gigot|bavette|onglet|joue|carre|carre d agneau|epaule d agneau|filet mignon de porc|sanglier|chevreuil|cerf|biche|gibier|tranche de boeuf)\b/.test(n)) {
    return "redMeat";
  }
  // Charcuterie : transformations carnées salées/fumées (CIRC groupe 1).
  // Note : "lardons de volaille" est intercepté plus haut et ne tombe pas ici.
  if (/\b(jambon|jambon cru|jambon blanc|bacon|lardon|saucisse|saucisson|chorizo|pancetta|prosciutto|salami|mortadelle|rillette|pate de campagne|andouille|boudin|lard|coppa|bresaola|guanciale|parmesan de jambon|charcuterie)\b/.test(n)) {
    return "charcuterie";
  }
  // Poissons gras (oméga-3 long-chain).
  if (/\b(saumon|sardine|maquereau|hareng|anchois|truite de mer|truite saumonee|thon)\b/.test(n)) return "fishOily";
  // Poissons maigres + fruits de mer.
  if (/\b(morue|cabillaud|lieu|merlu|colin|bar|daurade|dorade|sole|lotte|perche|brochet|sandre|loup|pageot|julienne|raie|carrelet|turbot|congre|roussette|saint pierre|baudroie|eglefin|merlan|julien|fletan|saumonette|truite arc en ciel|poisson)\b/.test(n)) return "fishLean";
  if (/\b(crevette|gambas|langoustine|homard|crabe|moule|huitre|coquille saint jacques|saint jacques|seiche|encornet|calmar|poulpe|ecrevisse|tourteau|tourteaux)\b/.test(n)) return "fishLean";
  // Légumineuses : lentilles, pois chiches, haricots secs, fèves, soja, tofu,
  // edamame, pois cassés. Exclus : haricot vert (= légume), petits pois frais.
  if (/\b(lentille|lentille corail|lentille verte|lentille beluga|pois chiche|haricot blanc|haricot noir|haricot rouge|haricot azuki|haricot coco|fève|feve|fevedoupin|soja|edamame|tofu|tempeh|pois casse|pois sec|fagiolo|cannellini|borlotti|flageolet|mungo)\b/.test(n)) return "legume";
  return null;
}

// V2.99.37 (issue #75 niveau 3a) — Sucres ajoutés.
// Liste blanche d'ingrédients sucrants explicites avec leur teneur en
// sucres "ajoutés" (g/100g). Sources : tables CIQUAL ANSES + USDA.
// Ne compte PAS les sucres naturels des fruits (qui sont OK dans un menu
// IG bas). Compte uniquement les sucres ajoutés au sens OMS.
// Seuil OMS 2015 : < 10 % AET, idéal < 5 % AET (≈ 25 g/jour/adulte 2000 kcal).
const ADDED_SUGAR_PATTERNS = [
  { regex: /\b(sucre|cassonade|muscovado|sucre de coco|sucre roux|sucre glace|sucre vanille)\b/, ratio: 1.00 },
  { regex: /\bmiel\b/,                                                       ratio: 0.82 },
  { regex: /\bsirop\b/,                                                      ratio: 0.65 },
  { regex: /\bmelass[ea]?\b|\bmelasse de grenade\b/,                         ratio: 0.65 },
  { regex: /\bconfiture\b|\bgelee\b|\bmarmelade\b/,                          ratio: 0.50 },
  { regex: /\bpate a tartiner|nutella\b/,                                    ratio: 0.55 },
  { regex: /\bpepites? de chocolat\b|\bchocolat (blanc|au lait)\b/,          ratio: 0.50 },
  { regex: /\bchocolat noir 70\b/,                                           ratio: 0.30 },
  { regex: /\bspeculoos\b|\bbiscuit\b/,                                      ratio: 0.30 },
];
function addedSugarsContributionFromIng(name, qty, unit) {
  const n = canonicalName(name || "");
  if (!n || qty == null || qty <= 0) return 0;
  // V2.99.39 — Exclure les ingrédients "non sucrés" / "sans sucre" qui
  // matchaient `\bsucre\b` alors qu'ils contiennent 0 sucre ajouté.
  // Ex : "cacao en poudre non sucré" → canonical "cacao non sucre".
  if (/\bnon sucre\b|\bsans sucre\b|\bsans sucre ajoute\b/.test(n)) return 0;
  // Conversion d'unité en grammes (simplifié pour les ingrédients sucrants)
  let grams;
  switch ((unit || "").toLowerCase()) {
    case "g":      grams = qty; break;
    case "kg":     grams = qty * 1000; break;
    case "ml":     grams = qty; break;                  // liquides ≈ 1 g/ml
    case "l":      grams = qty * 1000; break;
    case "c.à.s":
    case "cas":
    case "c.a.s":  grams = qty * 15; break;
    case "c.à.c":
    case "cac":
    case "c.a.c":  grams = qty * 5; break;
    // V2.99.40 — Pincée recalibrée à 0,5 g (convention culinaire FR).
    case "pincée":
    case "pincee": grams = qty * 0.5; break;
    default:       return 0;                            // unités non comptées
  }
  for (const p of ADDED_SUGAR_PATTERNS) {
    if (p.regex.test(n)) return grams * p.ratio;
  }
  return 0;
}

// V2.99.38 / V2.99.39 (issue #75 niveau 3b) — Sel (NaCl).
// Liste blanche par regex avec teneur en sel (g NaCl / 100g d'ingrédient).
// Sources : tables CIQUAL ANSES 2020.
//
// V2.99.39 — fix bugs critiques détectés sur cas réel (semaine 1930 g) :
// 1. "olive" matchait aussi "huile d'olive" (canonical → "huile d olive")
//    → 50ml d'huile × 0.05 = 2.5g sel imaginaire par recette. Fix : test
//    négatif explicite si "huile d olive" présent.
// 2. "bouillon" appliquait ratio 50 % (cube concentré) au bouillon liquide
//    reconstitué (250-500 ml par recette) → 125-250 g sel imaginaire ! Fix :
//    branche conditionnelle selon l'unité (ml/l → 0.5 %, autre → 50 %).
//
// Seuil OMS 2012 : ≤ 5 g/jour/adulte. PNNS idéal France 2024 : ≤ 3 g/jour.
// V2.99.39 — Patterns avec `s?` partout pour matcher singulier ET pluriel.
const SODIUM_PATTERNS = [
  { regex: /\b(fleur de sel|sel marin|sel rose|sel noir kala namak|gros sel|sel fin)\b/, ratio: 1.00 },
  { regex: /\bsels?\b/,                                                ratio: 1.00 },
  { regex: /\bnuoc[ -]?mam\b/,                                         ratio: 0.18 },
  { regex: /\bsauce soja\b/,                                           ratio: 0.14 },
  { regex: /\b(miso|miso blanc|miso rouge)\b/,                         ratio: 0.12 },
  { regex: /\banchois\b/,                                              ratio: 0.12 },
  { regex: /\b(harissa|gochujang|sriracha|pate de piment|tikka masala|ras el hanout|melange tandoori)\b/, ratio: 0.05 },
  { regex: /\b(prosciutto|jambon cru|saucissons?|chorizo|pancetta|coppa|bresaola|salami|pate de campagne|mortadelle)\b/, ratio: 0.045 },
  { regex: /\b(parmesan|pecorino|roquefort|gorgonzola|bleu)\b/,        ratio: 0.035 },
  { regex: /\b(bacon|lardons?|saucisses?|merguez|chipolatas?|andouille|boudin)\b/, ratio: 0.04 },
  { regex: /\b(saumon fume|truite fumee)\b/,                           ratio: 0.030 },
  { regex: /\b(feta|halloumi)\b/,                                      ratio: 0.030 },
  { regex: /\b(cornichons?|capres|pickles)\b/,                         ratio: 0.025 },
  { regex: /\b(jambon blanc|jambon)\b/,                                ratio: 0.025 },
  { regex: /\b(brie|crottin|chevre fermier|labneh)\b/,                 ratio: 0.020 },
  { regex: /\b(comte|emmental|cheddar|tomme|gruyere|raclette|reblochon)\b/, ratio: 0.015 },
  { regex: /\bbeurre demi[ -]sel\b/,                                   ratio: 0.014 },
  { regex: /\b(pains?|pita|tortillas?|feuille de brick|pate filo|galettes?|chapati|naan|brioche|gressins|biscottes?)\b/, ratio: 0.013 },
  { regex: /\b(thon en boite|thon naturel|sardines? en boite|maquereau en boite)\b/, ratio: 0.012 },
  { regex: /\b(haricots? (noirs|blancs|rouges)? cuits|pois chiches? cuits)\b/, ratio: 0.005 }, // boîte
  { regex: /\b(mozzarella|burrata|ricotta|fromage frais|chevre frais|mascarpone)\b/, ratio: 0.004 },
];
function saltContributionFromIng(name, qty, unit) {
  const n = canonicalName(name || "");
  if (!n || qty == null || qty <= 0) return 0;
  const u = (unit || "").toLowerCase();
  let grams;
  switch (u) {
    case "g":      grams = qty; break;
    case "kg":     grams = qty * 1000; break;
    case "ml":     grams = qty; break;
    case "l":      grams = qty * 1000; break;
    case "c.à.s":
    case "cas":
    case "c.a.s":  grams = qty * 15; break;
    case "c.à.c":
    case "cac":
    case "c.a.c":  grams = qty * 5; break;
    // V2.99.40 — Pincée recalibrée à 0,5 g (convention culinaire FR).
    // Auparavant 1 g (sur-estimation × 2 = +25-50 g de sel/sem sur ~35 pincées).
    case "pincée":
    case "pincee": grams = qty * 0.5; break;
    default:       return 0;
  }
  // V2.99.39 bug fix 1 — "olive" matche aussi "olives" (pluriel) MAIS PAS
  // "huile d olive" (canonical de "huile d'olive"). L'huile contient ~0 g sel.
  if (/\bolives?\b/.test(n)) {
    if (/huile d olive/.test(n)) return 0;
    return grams * 0.05;
  }
  // V2.99.39 bug fix 2 — "bouillon" : ratio dépend de l'unité.
  // Cube concentré (qty en g) : 50 % sel. Liquide reconstitué (ml/l) : 0,5 %.
  if (/\bbouillons?\b/.test(n)) {
    if (u === "ml" || u === "l") return grams * 0.005;
    return grams * 0.50;
  }
  for (const p of SODIUM_PATTERNS) {
    if (p.regex.test(n)) return grams * p.ratio;
  }
  return 0;
}

// V2.71.0 (issue #75 niveau 2) — Contribution nutritionnelle d'une recette
// pour un mealMult donné. Utilisé par le pré-filtre génération.
// Renvoie un objet plat additionable :
//   {eggs (unités), redMeatGrams, charcuterieGrams,
//    hasFishLean, hasFishOily, hasLegume}
// Les champs `has*` sont booléens (= 1 portion par recette servie, pas par
// ingrédient ; cohérent avec computeWeeklyNutritionTotals).
function recipeNutritionContribution(recipe, mealMult) {
  const c = {eggs: 0, redMeatGrams: 0, charcuterieGrams: 0,
             addedSugarsGrams: 0, saltGrams: 0,
             hasFishLean: false, hasFishOily: false, hasLegume: false};
  if (!recipe || mealMult <= 0) return c;
  (recipe.ing || []).forEach(ing => {
    const [name, qty, unit] = ing;
    const cls = classifyNutritionIngredient(name);
    if (cls === "egg") {
      if (unit === "u") c.eggs += qty * mealMult;
      else if (unit === "g") c.eggs += (qty / 50) * mealMult;
    } else if (cls === "redMeat" && unit === "g") {
      c.redMeatGrams += qty * mealMult;
    } else if (cls === "charcuterie" && unit === "g") {
      c.charcuterieGrams += qty * mealMult;
    } else if (cls === "fishOily") {
      c.hasFishOily = true;
    } else if (cls === "fishLean") {
      c.hasFishLean = true;
    } else if (cls === "legume") {
      c.hasLegume = true;
    }
    // V2.99.37 (#75 L3a) — Sucres ajoutés (lookup indépendant du classify).
    c.addedSugarsGrams += addedSugarsContributionFromIng(name, qty, unit) * mealMult;
    // V2.99.38 (#75 L3b) — Sel (lookup indépendant du classify).
    c.saltGrams += saltContributionFromIng(name, qty, unit) * mealMult;
  });
  return c;
}

// V2.69.0 (issue #75) — Agrégats nutritionnels de la semaine + seuils.
// Sources : OMS (sel, sucres, viande rouge, transformée), WCRF/AICR (red meat
// 500 g/sem cuit), PNNS (œufs 10/sem, légumineuses 2/sem), EFSA (poisson 2/sem
// dont 1 gras). Implémentation : niveau 1 — œufs / viande rouge / charcuterie
// / poisson / légumineuses. Niveau 2 (sel, sucres ajoutés, AGS, AGT) demande
// l'enrichissement macros (issue #17), reporté.
function computeWeeklyNutritionTotals(weekMenu, profile) {
  const activeSlots = getAllActiveSlots(profile);
  const totals = {
    eggs: 0,
    redMeatGrams: 0,
    charcuterieGrams: 0,
    addedSugarsGrams: 0,         // V2.99.37 (#75 L3a)
    saltGrams: 0,                // V2.99.38 (#75 L3b)
    fishPortions: 0,
    fishOilyPortions: 0,
    legumePortions: 0,
  };
  DAYS.forEach(day => {
    const slot = weekMenu[day] || {};
    const attendance = slot.attendance || {};
    activeSlots.forEach(meal => {
      const rid = slot[meal];
      if (!rid) return;
      const att = attendance[meal];
      if (Array.isArray(att) && att.length === 0) return; // repas extérieur
      const recipe = RECIPES.find(r => r.id === rid);
      if (!recipe) return;
      const mult = mealEquivalents(profile, att);
      if (mult <= 0) return;
      let hasFishLean = false, hasFishOily = false, hasLegume = false;
      (recipe.ing || []).forEach(ing => {
        const [name, qty, unit, cat] = ing;
        const cls = classifyNutritionIngredient(name, cat);
        if (cls === "egg") {
          // 1 unité = 1 œuf ; en grammes, ~50 g/œuf moyen → division.
          if (unit === "u") totals.eggs += qty * mult;
          else if (unit === "g") totals.eggs += (qty / 50) * mult;
        } else if (cls === "redMeat") {
          if (unit === "g") totals.redMeatGrams += qty * mult;
          // Si unité non standard (rare), on ignore (estimation prudente).
        } else if (cls === "charcuterie") {
          if (unit === "g") totals.charcuterieGrams += qty * mult;
        } else if (cls === "fishOily") {
          hasFishOily = true;
        } else if (cls === "fishLean") {
          hasFishLean = true;
        } else if (cls === "legume") {
          hasLegume = true;
        }
        // V2.99.37 — Sucres ajoutés (independent du classify ci-dessus)
        totals.addedSugarsGrams += addedSugarsContributionFromIng(name, qty, unit) * mult;
        // V2.99.38 — Sel (independent du classify)
        totals.saltGrams += saltContributionFromIng(name, qty, unit) * mult;
      });
      if (hasFishOily || hasFishLean) totals.fishPortions += 1;
      if (hasFishOily) totals.fishOilyPortions += 1;
      if (hasLegume) totals.legumePortions += 1;
    });
  });
  // Seuils foyer (basés sur totalEquivalents — tous adultes équivalents
  // partageant le même seuil). Les portions de poisson / légumineuse sont
  // par foyer (= "le foyer mange du poisson 2 fois cette semaine"), pas
  // par personne, donc seuil non multiplié.
  const totalEq = totalEquivalents(profile);
  const thresholds = {
    eggsMax: 10 * totalEq,                // 10 / pers / sem (PNNS)
    redMeatMax: 500 * totalEq,            // 500 g cuit / pers / sem (WCRF/AICR)
    charcuterieMax: 100 * totalEq,        // limite douce ~100 g / pers / sem (CIRC)
    addedSugarsTarget: 25 * 7 * totalEq,  // 25 g/jour idéal OMS (< 5 % AET) × 7 j × foyer
    addedSugarsMax: 50 * 7 * totalEq,     // 50 g/jour limite stricte OMS (< 10 % AET)
    saltTarget: 3 * 7 * totalEq,          // 3 g/jour idéal PNNS France 2024 × 7 × foyer
    saltMax: 5 * 7 * totalEq,             // 5 g/jour limite OMS 2012 × 7 × foyer
    fishMin: 2,                           // 2 portions / sem (EFSA, foyer)
    fishOilyMin: 1,                       // 1 portion grasse / sem (EFSA)
    legumeMin: 2,                         // 2 portions / sem (PNNS)
  };
  return {totals, thresholds, totalEq};
}

// ============================================================================
// COMPONENTS
// ============================================================================

// Modal de bienvenue affiché au tout premier lancement (RGPD V2.11.0).
// Bloque l'accès à l'app tant que l'utilisateur n'a pas pris connaissance
// du modèle « 100 % local, aucun serveur ». Une fois validé, on persiste
// `consentedAt: <ISO>` dans le household pour ne plus l'afficher.
// ===========================================================================
// V2.57.0 (issue #84) — Tour onboarding interactif au 1er lancement.
// V2.99.60 (retour beta) — Le tour s'affiche APRÈS le setup, donc on ne
// re-explique plus les étapes de config (famille, profils, allergènes,
// cuisines) déjà faites dans SetupView : redondance signalée par un beta-
// testeur. Il ne reste que l'intro recadrée + la découverte des fonctions
// (génération, recette, courses, batch, restes). Compteur dynamique.
// ===========================================================================
const TUTORIAL_STEPS = [
  {
    emoji: "✅",
    title: "Profil configuré, place à la cuisine !",
    body: "Ton foyer est paramétré (famille, profils santé, allergènes, préférences). Voici un tour express des fonctions clés pour bien démarrer. Tes données restent sur ton appareil, sans compte ni pistage ; la synchro entre appareils est une option chiffrée, désactivée par défaut.",
    highlight: "Tour rapide en 6 étapes (≈ 2 min). Tu peux passer à tout moment et reprendre depuis Paramètres.",
  },
  {
    emoji: "🍽",
    title: "Génère ton menu",
    body: "L'app crée 7 jours × 5 services (petit-déj / déjeuner / dîner / goûter / dessert) en respectant : profils santé, allergènes, saison, équipement, niveau, budget, anti-récurrence sur 14 jours.",
    highlight: "Bouton « Générer » sur le planning. Tu peux régénérer à tout moment, garder 🔒 les plats que tu aimes pour qu'ils restent, ou en changer un à la main.",
  },
  {
    emoji: "📖",
    title: "Fiche recette & filtres",
    body: "Touche un plat pour ouvrir sa recette : ingrédients, étapes expliquées pas à pas, charge glycémique (CG) et index glycémique (IG), allergènes, kcal, temps. Note tes recettes (1-5★) — les ≤2★ sont exclues. Imprime-la (🖨) ou télécharge-la en PDF (📄).",
    highlight: "Dis aussi ce que chacun aime (Paramètres → Membres → ❤) : ces recettes reviennent plus souvent. Bibliothèque consultable indépendamment du menu, avec filtres en icônes (type, saison, favoris ⭐, « ❤ Aime », note) et recherche multi-ingrédients (noix + poire).",
  },
  {
    emoji: "🛒",
    title: "Liste de courses agrégée",
    body: "À partir du planning, l'app calcule automatiquement la liste de courses : ingrédients fusionnés par nom canonique, quantités scalées par membre/présence, regroupés par catégorie (épicerie, fruits/légumes, viande/poisson…).",
    highlight: "Coche les articles déjà chez toi pour les exclure. Boutons 🖨 « Imprimer » (dialogue navigateur) ou 📄 « PDF » (téléchargement direct, fichier daté). Budget total estimé affiché.",
  },
  {
    emoji: "🍱",
    title: "Mode batch cooking",
    body: "Active depuis Paramètres pour préparer plusieurs repas en une session le week-end. L'algo privilégie les recettes batch-friendly (préparables à l'avance, conservables 3-4 j).",
    highlight: "L'icône 🍱 « Batch » du planning l'active ou le désactive juste pour la semaine courante. Une page « Préparation [Jour] » apparaît avec to-do séquentielle et estimation du temps total.",
  },
  {
    emoji: "♻📔",
    title: "Restes & journal bien-être (optionnel)",
    body: "Mode restes (Paramètres) : suggère pour le lendemain ou surlendemain une recette qui consomme les restes typiques (poulet rôti, riz cuit, ratatouille…). Journal bien-être (Paramètres) : saisie hebdo de 3 indicateurs (énergie, digestion, sommeil) + notes.",
    highlight: "Ces 2 modes sont opt-in et désactivés par défaut. Active-les si pertinent pour toi.",
  },
];

// V2.190.0 — Fenêtres superposées sur l'élément natif <dialog> (guide Modern
// Web Guidance « dialog ») : showModal() rend le reste de la page inerte
// (lecteurs d'écran, clavier), garde le focus dedans, passe au premier plan
// sans z-index, et Échap / geste retour appellent onClose. Le <dialog> couvre
// tout l'écran et porte la couleur de fond : un clic sur le fond (cible = le
// dialog) ferme comme avant via onClick, le contenu stoppe la propagation.
// Sans onClose, Échap ne ferme rien (écrans à choix obligatoire).
// Styles : .mj-modal (tailwind-input.css).
function Modal({onClose, className = "", label, labelledBy, children, onClick}) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Élément qui avait le focus à l'ouverture (avant l'autoFocus des enfants).
  const [invoker] = useState(() => document.activeElement);
  React.useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    const inner = d.contains(document.activeElement) ? document.activeElement : null;
    try { if (!d.open) d.showModal(); } catch (e) { d.setAttribute("open", ""); }
    if (inner) inner.focus({preventScroll: true});   // garde l'autoFocus d'un champ
    const onCancel = e => {
      e.preventDefault();                 // React décide de fermer (démontage)
      if (closeRef.current) closeRef.current();
    };
    // Si le navigateur ferme quand même (Échap répété sans geste), on suit.
    const onNativeClose = () => {
      if (!d.isConnected) return;
      if (closeRef.current) closeRef.current();
      else { try { d.showModal(); } catch (e) {} }
    };
    d.addEventListener("cancel", onCancel);
    d.addEventListener("close", onNativeClose);
    return () => {
      d.removeEventListener("cancel", onCancel);
      d.removeEventListener("close", onNativeClose);
      try { if (d.open) d.close(); } catch (e) {}
      if (invoker && invoker.isConnected && typeof invoker.focus === "function") {
        try { invoker.focus({preventScroll: true}); } catch (e) {}
      }
    };
  }, []);
  return (
    <dialog ref={ref} className={"mj-modal " + className} aria-label={label}
      aria-labelledby={labelledBy} onClick={onClick}>
      {children}
    </dialog>
  );
}

// V2.190.0 — Remplace window.confirm() : même question, mais aux couleurs de
// l'app, avec des boutons qui disent ce qu'ils font (« Supprimer » au lieu de
// « OK »). Promesse → true / false. Monté dans sa propre racine React pour
// marcher partout, y compris sur l'écran de récupération (avant l'app).
// Le 1er paragraphe du message sert de titre, les suivants d'explication.
function ConfirmDialog({message, ok, cancel, danger, onDone}) {
  const [title, ...rest] = String(message).split(/\n\n+/);
  const id = useMemo(() => "mjc-" + Math.random().toString(36).slice(2, 8), []);
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" labelledBy={id}
      onClose={() => onDone(false)} onClick={() => onDone(false)}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-md w-full p-5"
        onClick={e => e.stopPropagation()}>
        <h1 id={id} className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-3">{title}</h1>
        {rest.map((p, i) => (
          <p key={i} className="text-sm text-slate-700 dark:text-slate-200 mb-3 whitespace-pre-line">{p}</p>
        ))}
        <div className="flex gap-2 justify-end mt-4">
          <button autoFocus onClick={() => onDone(false)}
            className="px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded">{cancel}</button>
          <button onClick={() => onDone(true)}
            className={danger
              ? "px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded font-medium"
              : "bg-brand text-brand-on px-4 py-2 rounded-full text-sm font-semibold"}>{ok}</button>
        </div>
      </div>
    </Modal>
  );
}

function askConfirm(message, {ok = "Confirmer", cancel = "Annuler", danger = false} = {}) {
  // Tournage des tutos vidéo (rec.mjs) : réponse « oui » automatique.
  if (window.__MJ_AUTO_CONFIRM) return Promise.resolve(true);
  return new Promise(resolve => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = ReactDOM.createRoot(host);
    let settled = false;
    const done = v => {
      if (settled) return;
      settled = true;
      // Démonter hors du gestionnaire d'événement de cette même racine.
      setTimeout(() => { root.unmount(); host.remove(); resolve(v); }, 0);
    };
    root.render(<ConfirmDialog message={message} ok={ok} cancel={cancel} danger={danger} onDone={done} />);
  });
}

function OnboardingTour({onComplete, onSkip}) {
  const [step, setStep] = useState(0);
  const total = TUTORIAL_STEPS.length;
  const isLast = step === total - 1;
  const cur = TUTORIAL_STEPS[step];

  return (
    <Modal className="bg-slate-900/80 backdrop-blur-sm items-center justify-center p-4 overflow-auto">
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-2xl w-full p-6 my-8">
        <div className="flex items-start justify-between mb-4">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Étape {step + 1} sur {total}
          </div>
          <button onClick={onSkip}
            title={`Passer le tutoriel — tu pourras le rejouer depuis ${window.__V3_UI ? "Aide → Tutoriel" : "Paramètres"}.`}
            className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            ✕ Passer
          </button>
        </div>

        <div className="text-center mb-6">
          <div className="text-6xl mb-4">{cur.emoji}</div>
          <h2 className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mb-3">{cur.title}</h2>
          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{cur.body}</p>
        </div>

        {cur.highlight && (
          <div className="bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded p-3 mb-6">
            <p className="text-sm text-emerald-900 dark:text-emerald-100">
              <strong>💡 </strong>{cur.highlight}
            </p>
          </div>
        )}

        {/* Progression bar */}
        <div className="flex gap-1 mb-6">
          {TUTORIAL_STEPS.map((_, i) => (
            <div key={i} className={`h-1.5 flex-1 rounded-full transition ${
              i <= step ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-700"
            }`} />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          {step > 0 ? (
            <button onClick={() => setStep(step - 1)}
              className="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-md text-sm font-medium">
              ← Précédent
            </button>
          ) : <span />}
          {!isLast ? (
            <button onClick={() => setStep(step + 1)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-sm font-medium">
              Suivant →
            </button>
          ) : (
            <button onClick={onComplete}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-sm font-semibold">
              ✓ C'est parti !
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

// V2.179.0 — Écran de bienvenue refait (proposition de maquette d'Anyl, aux
// couleurs des visuels Instagram) : promesse à gauche sur le vert profond de
// la marque, trois points courts à droite, le détail replié. Le contenu RGPD
// reste complet dans « Lire le détail ». Styles : .wel-* (tailwind-input.css).
function ConsentModal({onConsent, onRestore}) {
  return (
    <div className="wel" role="dialog" aria-modal="true" aria-labelledby="wel-title">
      <section className="wel-hero">
        <div className="wel-brand"><img src="icon-source.svg" alt="" />La Mijoterie</div>
        <div className="wel-mid">
          <span className="wel-chip">Bienvenue</span>
          <h1 id="wel-title" className="wel-title">Un seul menu pour toute la tablée.</h1>
          <div className="wel-orn" aria-hidden="true"><i></i><svg viewBox="0 0 30 30"><path d="M15 3c-7 6-7 18 0 24 7-6 7-18 0-24z" fill="#D9B26A"/><path d="M15 9v18" stroke="#102620" strokeWidth="1.6"/></svg><i></i></div>
          <p className="wel-sub">Allergies, diabète, ado affamé : la semaine se compose pour tout le foyer.</p>
        </div>
        <div className="wel-tag">Sans compte · sans pub · sans pistage</div>
      </section>

      <main className="wel-main">
        <div className="wel-col">
          <h2 className="wel-h2">Avant de commencer</h2>
          <div className="wel-bar" aria-hidden="true"></div>
          <p className="wel-muted text-sm">Trois choses simples à savoir.</p>

          <div className="wel-cards">
            <div className="wel-card">
              <span className="wel-ic" aria-hidden="true">🛡</span>
              <div><b>Tes données restent chez toi</b>
                <p>Stockées et chiffrées sur cet appareil. Aucun compte, aucun traceur, et ça marche sans connexion.</p></div>
            </div>
            <div className="wel-card">
              <span className="wel-ic" aria-hidden="true">📥</span>
              <div><b>Pense à sauvegarder</b>
                <p>Si tu effaces les données du navigateur, elles disparaissent. Exporte une sauvegarde, ou active la synchro.</p></div>
            </div>
            <div className="wel-card">
              <span className="wel-ic" aria-hidden="true">📜</span>
              <div><b>Tes droits RGPD</b>
                <p>Tout est visible et modifiable. Un bouton efface tout, un autre exporte tout dans un fichier lisible.</p></div>
            </div>
          </div>

          <details className="wel-more">
            <summary>⚠ Lire le détail : ce que ça implique</summary>
            <h3>Tes données</h3>
            <ul>
              <li>Tout est stocké <strong>sur cet appareil</strong>, chiffré, dans la mémoire de ton navigateur.</li>
              <li><strong>Aucun compte</strong> à créer, et l'app fonctionne même sans connexion.</li>
              <li>Aucun outil de mesure d'audience, aucun traceur, aucun cookie tiers, aucun pixel publicitaire.</li>
            </ul>
            <h3>Synchro et sauvegardes</h3>
            <ul>
              <li>La <strong>synchro entre tes appareils</strong> est une option, <strong>désactivée par défaut</strong> (Mon foyer → Foyer partagé). Si tu l'actives, ton foyer est chiffré sur ton appareil avant d'aller sur notre serveur en Allemagne, qui ne peut pas le lire.</li>
              <li>Sans synchro, si tu effaces les données de ton navigateur, <strong>tes données disparaissent</strong>.</li>
              <li><strong>Fais des sauvegardes</strong> régulièrement (Sauvegarde → Exporter) ou active la synchro pour ne rien perdre.</li>
            </ul>
            <h3>Tes droits RGPD</h3>
            <ul>
              <li><strong>Accès</strong> et <strong>rectification</strong> : tu vois et modifies tout dans l'app.</li>
              <li><strong>Effacement</strong> : un bouton dans Paramètres efface tout en un clic.</li>
              <li><strong>Portabilité</strong> : un bouton dans Paramètres exporte tout dans un fichier lisible.</li>
            </ul>
          </details>

          <button onClick={onConsent} className="wel-btn">J'ai compris, commencer ›</button>
          {onRestore && (
            <button onClick={onRestore} className="wel-btn2">
              📥 J'ai compris — j'avais déjà La Mijoterie, récupérer mes données
            </button>
          )}
          <p className="wel-legal">
            En continuant, tu confirmes avoir compris ces principes. Tu peux relire ces informations à tout moment dans Paramètres → Données et confidentialité.
          </p>
        </div>
      </main>
    </div>
  );
}

// V3.0 Phase 0.7 (B1) — Carte « Sauvegardes automatiques » dans Réglages.
// Liste les snapshots pré-migration et permet d'en restaurer un. Composant
// autonome (gère son propre state) pour ne pas toucher aux hooks de SettingsView.
function BackupRestoreCard() {
  const [keys, setKeys] = useState(() => listBackupKeys());
  const [msg, setMsg] = useState(null);
  const onRestore = async (key) => {
    if (!(await askConfirm("Restaurer cette sauvegarde ?\n\nTes données actuelles seront remplacées par celles de la sauvegarde, puis l'app se rechargera.", {ok: "Restaurer", danger: true}))) return;
    try {
      restoreBackup(key);
      setMsg({type: "ok", txt: "Sauvegarde restaurée. Rechargement…"});
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      setMsg({type: "err", txt: "Échec de la restauration : " + (e.message || e)});
    }
  };
  return (
    <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
      <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3">🔄 Sauvegardes automatiques</h3>
      <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
        Avant chaque mise à jour majeure du <strong>format</strong> de tes données, l'app en crée
        automatiquement une copie de secours (les 3 plus récentes sont conservées). Si une mise à jour
        se passait mal, tu peux revenir à l'état d'avant ici. Ces copies restent <strong>uniquement sur cet appareil</strong>.
      </p>
      {keys.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 italic">
          Aucune sauvegarde automatique pour l'instant (aucune mise à jour de ce genre n'a encore eu lieu sur cet appareil).
        </p>
      ) : (
        <ul className="space-y-2">
          {keys.map(k => {
            const m = backupMeta(k);
            return (
              <li key={k} className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-3 py-2">
                <span className="text-sm text-slate-700 dark:text-slate-200">
                  📅 {m.when} <span className="text-xs text-slate-500 dark:text-slate-400">(format {m.fromSchema})</span>
                </span>
                <button onClick={() => onRestore(k)}
                  className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-xs font-medium">
                  Restaurer
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {msg && (
        <div className={`mt-3 text-sm rounded px-3 py-2 border ${msg.type === "err" ? "bg-red-50 dark:bg-red-950 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200" : "bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"}`}>
          {msg.txt}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// V3.0 Phase 2·L (S3) — Carte labo « Foyer partagé » (gated window.__SYNC_ENABLED).
// Créer la clé de foyer → l'inviter (QR + code de secours) → transporter le
// foyer dans un FICHIER CHIFFRÉ (en attendant le serveur maison, S4) →
// rejoindre sur un autre appareil + « Qui es-tu ? ». Rien n'est envoyé où que
// ce soit : le fichier se transmet à la main (câble, KDE Connect…).
// ============================================================================
let labTaps = [];
function labTap() {
  const now = Date.now();
  labTaps = labTaps.filter(t => now - t < 3000).concat(now);
  if (labTaps.length < 5) return;
  labTaps = [];
  try {
    const KEY = "menu-ig-bas-synclab";
    if (localStorage.getItem(KEY) === "on") localStorage.removeItem(KEY); else localStorage.setItem(KEY, "on");
  } catch (e) { return; }
  window.location.reload();
}
function loadVendorScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => window[globalName] ? resolve(window[globalName]) : reject(new Error(globalName + " absent"));
    s.onerror = () => reject(new Error(src + " introuvable"));
    document.head.appendChild(s);
  });
}
// Même logique que l'import JSON : sur Android, le joker « tout type » ouvre la
// galerie photos de Chrome au lieu des fichiers (cf. V2.110.3).
const jsonFileAccept = () => /Android/i.test(navigator.userAgent)
  ? ".json,application/json,text/plain,application/octet-stream" : "application/json,.json,*/*";

function QrCodeSvg({text, size = 240}) {
  const [qr, setQr] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let alive = true;
    loadVendorScript("vendor/qrcode-generator.js", "qrcode").then(qrcode => {
      const q = qrcode(0, "M"); q.addData(text); q.make();
      if (alive) setQr(q);
    }).catch(e => alive && setErr(e.message));
    return () => { alive = false; };
  }, [text]);
  if (err) return <p className="text-sm text-red-700 dark:text-red-300">QR indisponible ({err}) — utilise le code de secours.</p>;
  if (!qr) return <p className="text-sm text-slate-500">Génération du QR…</p>;
  const n = qr.getModuleCount(), m = 4, cells = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push(`M${c + m} ${r + m}h1v1h-1z`);
  return (
    <svg viewBox={`0 0 ${n + 2 * m} ${n + 2 * m}`} width={size} height={size} role="img" aria-label="QR code d'invitation au foyer"
      style={{background: "#ffffff", shapeRendering: "crispEdges", maxWidth: "100%", height: "auto"}}>
      <path d={cells.join("")} fill="#000000" />
    </svg>
  );
}

function QrScanner({onResult, onCancel}) {
  const videoRef = useRef(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let stream = null, stopped = false, raf = 0;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        // V2.169.3 — Caméra absente du navigateur (mode Isolement / Lockdown Mode, contexte
        // non sécurisé) : message clair au lieu de « undefined is not an object ».
        if (!navigator.mediaDevices?.getUserMedia) {
          setErr("La caméra n'est pas accessible dans ce navigateur (le mode Isolement d'Apple la bloque, par exemple). Touche « Annuler » et saisis à la main le code affiché sous le QR code sur l'autre appareil.");
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}, audio: false});
        if (stopped) return;
        const v = videoRef.current;
        v.srcObject = stream; await v.play();
        let detector = null;
        if ("BarcodeDetector" in window) {
          try {
            const formats = await window.BarcodeDetector.getSupportedFormats();
            if (formats.includes("qr_code")) detector = new window.BarcodeDetector({formats: ["qr_code"]});
          } catch (e) { detector = null; }
        }
        const jsQR = detector ? null : await loadVendorScript("vendor/jsQR.js", "jsQR");
        const tick = async () => {
          if (stopped) return;
          if (v.readyState >= 2 && v.videoWidth) {
            let found = null;
            if (detector) {
              const codes = await detector.detect(v).catch(() => []);
              found = codes[0]?.rawValue || null;
            } else {
              canvas.width = v.videoWidth; canvas.height = v.videoHeight;
              const ctx = canvas.getContext("2d", {willReadFrequently: true});
              ctx.drawImage(v, 0, 0);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              found = jsQR(img.data, img.width, img.height, {inversionAttempts: "dontInvert"})?.data || null;
            }
            if (found && !stopped) { stopped = true; onResult(found); return; }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) {
        setErr(e?.name === "NotAllowedError"
          ? "Accès à la caméra refusé. Autorise-le dans les réglages du navigateur, ou saisis à la main le code affiché sous le QR code."
          : "Caméra indisponible (" + (e?.message || e) + "). Saisis à la main le code affiché sous le QR code.");
      }
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, []);
  return (
    <div className="space-y-2">
      {err ? <p className="text-sm text-red-700 dark:text-red-300">{err}</p> : (
        <video ref={videoRef} playsInline muted aria-label="Caméra : vise le QR code du foyer"
          style={{width: "100%", maxWidth: 320, borderRadius: 8, background: "#000"}} />
      )}
      <button onClick={onCancel} className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-3 py-1.5 rounded text-xs font-medium">
        Annuler
      </button>
    </div>
  );
}

// ============================================================================
// D4 (2026-12-05) — Code de transfert : déplacer TOUTES ses données vers une
// autre adresse (github.io → app.lamijoterie.eu) ou un autre appareil, sans
// fichier. Le code (20 caractères, 100 bits) ne quitte jamais les appareils :
// on en tire l'identifiant du dépôt (envoyé au serveur) ET la clé AES-GCM
// (jamais envoyée). Le serveur ne garde que du chiffré, 24 h, une seule lecture.
// Bloc extrait tel quel par scripts/test-sync-server.mjs (marqueurs).
// ============================================================================
// @@transfer-crypto:start
const transferCrypto = (() => {
  const ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford : ni I, L, O, U (pas de confusion à la saisie)
  const enc = new TextEncoder();
  function toB64url(u8) {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromB64url(s) {
    const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/"));
    const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  // 20 caractères × 5 bits = 100 bits (256 est multiple de 32 → tirage uniforme).
  const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), x => ALPHA[x & 31]).join("");
  // Accepte le code tapé (tirets, espaces, minuscules, O/0, I/L/1) ou le lien du QR.
  function normalize(input) {
    let s = String(input || "");
    const m = s.match(/transfert=([0-9A-Za-z-]+)/);
    if (m) s = m[1];
    s = s.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
    return s.length === 20 && [...s].every(c => ALPHA.includes(c)) ? s : null;
  }
  const format = code => code.match(/.{4}/g).join("-");
  const link = code => "https://app.lamijoterie.eu/#transfert=" + format(code);
  async function derive(code) {
    const ikm = await crypto.subtle.importKey("raw", enc.encode(code), "HKDF", false, ["deriveBits", "deriveKey"]);
    const salt = enc.encode("mijoterie-transfert-v1");
    const tid = toB64url(new Uint8Array(await crypto.subtle.deriveBits(
      {name: "HKDF", hash: "SHA-256", salt, info: enc.encode("id")}, ikm, 128)));
    const key = await crypto.subtle.deriveKey({name: "HKDF", hash: "SHA-256", salt, info: enc.encode("cle")},
      ikm, {name: "AES-GCM", length: 256}, false, ["encrypt", "decrypt"]);
    return {tid, key};
  }
  async function seal(code, text) {
    const {tid, key} = await derive(code);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: enc.encode(tid)}, key, enc.encode(text)));
    return {tid, iv: toB64url(iv), ct: toB64url(ct)};
  }
  async function open(code, {iv, ct}) {
    const {tid, key} = await derive(code);
    const pt = await crypto.subtle.decrypt({name: "AES-GCM", iv: fromB64url(iv), additionalData: enc.encode(tid)}, key, fromB64url(ct));
    return new TextDecoder().decode(pt);
  }
  return {newCode, normalize, format, link, derive, seal, open};
})();
// @@transfer-crypto:end

// Adresse de l'API : même origine sur lamijoterie.eu (et serveur maison) ;
// depuis l'ancienne adresse github.io → sync.lamijoterie.eu (CORS autorisé).
const transferApi = {
  base() {
    const h = location.hostname;
    return (h === "lamijoterie.eu" || h.endsWith(".lamijoterie.eu") || h === "localhost" || h === "127.0.0.1" || h.endsWith(".local"))
      ? "/api/v1" : "https://sync.lamijoterie.eu/api/v1";
  },
  async post(path, body) {
    let res;
    try {
      res = await fetch(this.base() + path, {method: "POST", cache: "no-store",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify(body || {})});
    } catch (e) { const err = new Error("OFFLINE"); err.code = "OFFLINE"; throw err; }
    let j = {};
    try { j = await res.json(); } catch (e) { /* corps non JSON (proxy) */ }
    if (!res.ok) { const err = new Error(j.error || "HTTP_" + res.status); err.code = j.error || "HTTP_" + res.status; throw err; }
    return j;
  },
};
const TRANSFER_ERRORS = {
  OFFLINE: "Pas de connexion internet. Le transfert a besoin du réseau (pas l'app elle-même).",
  TRANSFER_UNKNOWN: "Code inconnu, déjà utilisé ou expiré (24 h). Crée un nouveau code sur l'appareil d'origine.",
  RATE_LIMITED: "Trop d'essais d'affilée. Réessaie dans une heure.",
  TOO_LARGE: "Tes données sont trop volumineuses pour un code de transfert : utilise « Exporter mes données ».",
  HTTP_413: "Tes données sont trop volumineuses pour un code de transfert : utilise « Exporter mes données ».",
  CAPACITY: "Le serveur de transfert est plein pour l'instant. Réessaie plus tard, ou utilise l'export en fichier.",
  DECRYPT: "Ce code ne permet pas d'ouvrir les données. Vérifie-le, ou crée un nouveau code.",
};
const transferErrorText = e => TRANSFER_ERRORS[e?.code] || `Le transfert a échoué (${e?.code || e?.message || e}).`;

// Carte « Code de transfert » (dans 💾 Sauvegarde). getExportText : texte de
// l'export (même contenu que le fichier) ; onReceived : import (modal habituel).
function TransferCard({getExportText, onReceived}) {
  const fromLink = useMemo(() => {
    const m = (location.hash || "").match(/transfert=([0-9A-Za-z-]+)/);
    return m ? m[1] : "";
  }, []);
  // D5 — ouverture demandée par la bannière « déménagement » (send) ou par
  // l'écran d'accueil « J'avais déjà La Mijoterie » (receive) : drapeau à usage unique.
  const asked = useMemo(() => { const a = window.__OPEN_TRANSFER || null; window.__OPEN_TRANSFER = null; return a; }, []);
  const [mode, setMode] = useState(fromLink ? "receive" : asked);
  const cardRef = useRef(null);
  useEffect(() => { if (fromLink || asked) cardRef.current?.scrollIntoView({behavior: "smooth", block: "start"}); }, []);
  const [sent, setSent] = useState(null);       // {code, expiresAt}
  const [input, setInput] = useState(fromLink);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);         // {type, text}

  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const text = await getExportText();
      const code = transferCrypto.newCode();
      const box = await transferCrypto.seal(code, text);
      const r = await transferApi.post("/transfers", box);
      setSent({code, expiresAt: r.expiresAt});
    } catch (e) {
      console.error("[transfert] envoi :", e);
      setMsg({type: "error", text: e?.code ? transferErrorText(e) : (e?.message || String(e))});
    } finally { setBusy(false); }
  };
  const receive = async (raw) => {
    const code = transferCrypto.normalize(raw ?? input);
    if (!code) { setMsg({type: "error", text: "Le code fait 20 caractères (ex. 7K2M-…). Vérifie la saisie."}); return; }
    setBusy(true); setMsg(null);
    try {
      const {tid} = await transferCrypto.derive(code);
      const box = await transferApi.post(`/transfers/${tid}/claim`);
      let text;
      try { text = await transferCrypto.open(code, box); }
      catch (e) { const err = new Error("DECRYPT"); err.code = "DECRYPT"; throw err; }
      if (location.hash.includes("transfert=")) history.replaceState(null, "", location.pathname + location.search);
      setInput("");
      onReceived(text);
    } catch (e) {
      console.error("[transfert] réception :", e);
      setMsg({type: "error", text: transferErrorText(e)});
    } finally { setBusy(false); }
  };

  return (
    <div ref={cardRef} className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700">
      <h4 className="font-semibold text-slate-800 dark:text-slate-100 mb-1">🔑 Code de transfert</h4>
      <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
        Pour tout déplacer vers un autre appareil ou la nouvelle adresse de l'app, sans fichier.
        Tes données sont chiffrées sur cet appareil avec un code que toi seul vois ; le serveur ne
        reçoit que du contenu illisible, l'efface à la première lecture et au plus tard après 24 h.
      </p>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => { setMode("send"); setMsg(null); }} disabled={busy}
          className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
          📲 Envoyer mes données
        </button>
        <button onClick={() => { setMode("receive"); setMsg(null); }} disabled={busy}
          className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded text-sm font-medium">
          📥 J'ai un code de transfert
        </button>
      </div>

      {mode === "send" && !sent && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Un code va être créé pour <strong>toutes</strong> tes données (foyer, allergies, menus, notes).
            Tes données restent aussi sur cet appareil.
          </p>
          <button onClick={send} disabled={busy}
            className="bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white px-4 py-2 rounded text-sm font-medium">
            {busy ? "Chiffrement et envoi…" : "Créer le code"}
          </button>
        </div>
      )}
      {mode === "send" && sent && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-slate-700 dark:text-slate-200">
            Sur l'autre appareil : <strong>Paramètres → Technique → 💾 Sauvegarde → « J'ai un code de transfert »</strong>,
            puis scanne ce QR code ou tape le code.
          </p>
          <QrCodeSvg text={transferCrypto.link(sent.code)} size={200} />
          <p className="font-mono text-lg font-bold text-slate-800 dark:text-slate-100 select-all">{transferCrypto.format(sent.code)}</p>
          {navigator.clipboard?.writeText && (
            <button onClick={() => navigator.clipboard.writeText(transferCrypto.format(sent.code))
                .then(() => setMsg({type: "info", text: "Code copié. Colle-le dans la nouvelle app (« J'ai un code de transfert » → 📋 Coller)."}))
                .catch(() => setMsg({type: "error", text: "Copie impossible : recopie le code à la main."}))}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
              📋 Copier le code
            </button>
          )}
          <p className="text-xs text-slate-500">
            Même téléphone ou tablette ? Copie le code puis colle-le dans la nouvelle app. Deux appareils ? Scanne le QR.
          </p>
          <p className="text-xs text-slate-500">
            Valable jusqu'à {new Date(sent.expiresAt).toLocaleString("fr-FR", {weekday: "long", hour: "2-digit", minute: "2-digit"})},
            une seule fois. Ne le partage qu'avec toi-même : il ouvre toutes tes données.
          </p>
          <button onClick={() => { setSent(null); setMode(null); }}
            className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-3 py-1.5 rounded text-xs font-medium">
            Terminé
          </button>
        </div>
      )}
      {mode === "receive" && (
        <div className="mt-3 space-y-2">
          {scanning ? (
            <QrScanner onResult={t => { setScanning(false); setInput(t); receive(t); }} onCancel={() => setScanning(false)} />
          ) : (
            <>
              <input value={input} onChange={e => setInput(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                autoCapitalize="characters" autoCorrect="off" spellCheck={false}
                className="w-full border border-slate-300 dark:border-slate-600 rounded px-2 py-1 text-sm font-mono" />
              <div className="flex flex-wrap gap-2">
                <button onClick={() => receive()} disabled={busy || !input.trim()}
                  className="bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white px-4 py-2 rounded text-sm font-medium">
                  {busy ? "Récupération…" : "Récupérer mes données"}
                </button>
                {navigator.clipboard?.readText && (
                  <button onClick={() => navigator.clipboard.readText().then(t => setInput(t.trim())).catch(() =>
                      setMsg({type: "error", text: "Le presse-papier n'est pas accessible : appui long dans la case → Coller."}))}
                    disabled={busy}
                    className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-4 py-2 rounded text-sm font-medium">
                    📋 Coller
                  </button>
                )}
                <button onClick={() => setScanning(true)} disabled={busy}
                  className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-4 py-2 rounded text-sm font-medium">
                  📷 Scanner le QR code
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Rien n'est remplacé sans ta confirmation : l'app t'affiche la date et la version des données reçues avant l'import.
              </p>
            </>
          )}
        </div>
      )}
      {msg && (
        <div className={`mt-3 text-sm rounded px-3 py-2 border ${msg.type === "error" ? "bg-red-50 dark:bg-red-950 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200" : "bg-blue-50 border-blue-300 text-blue-800"}`}>
          {msg.text}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// V3.0 Phase 2·L (S4) — Clé d'appareil + transport « serveur maison ».
// Paire ECDSA P-256 propre à CET appareil : privée NON extractible (IndexedDB),
// publique = son « badge » auprès du serveur (spec Q-F). Elle signe chaque
// requête ; le serveur (sync-server/server.mjs) vérifie, applique 8 appareils
// max + approbation admin, et ne stocke que des données chiffrées.
// ============================================================================
const deviceKeys = (() => {
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open("menu-ig-bas-secure", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("keys");
      r.onerror = () => reject(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction("keys", mode);
        const req = fn(tx.objectStore("keys"));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
      };
    });
  }
  let cache = null;
  async function get() {
    if (cache) return cache;
    let kp = await idb("readonly", s => s.get("device"));
    if (!kp) {
      kp = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, false, ["sign", "verify"]);
      await idb("readwrite", s => s.put(kp, "device"));
    }
    // S5 — 2ᵉ paire (ECDH P-256, privée non extractible) : reçoit la nouvelle
    // clé de foyer « emballée » par l'admin lors d'une rotation.
    let ek = await idb("readonly", s => s.get("device-ecdh"));
    if (!ek) {
      ek = await crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, false, ["deriveBits"]);
      await idb("readwrite", s => s.put(ek, "device-ecdh"));
    }
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
    const eraw = new Uint8Array(await crypto.subtle.exportKey("raw", ek.publicKey));
    cache = {kp, pub: householdCrypto.toB64url(raw), id: await householdCrypto.deviceIdOf(raw),
      ecdh: ek, ecdhPub: householdCrypto.toB64url(eraw)};
    return cache;
  }
  return {get};
})();

// Contrat SyncTransport (commun au futur SupabaseTransport, Phase 2) :
//   createHousehold(hid, labelCt, joinVerifier) · join(joinSecret, labelCt)
//   me(hid) · listDevices(hid) · approve(hid, id) · remove(hid, id)
//   pull(hid, sinceVersion) → {version, envelope|unchanged} · push(hid, baseVersion, envelope) → {version}
//   deleteHousehold(hid) (Phase 2·C, admin : efface le foyer du serveur)
//   recover(rid, auth) · get/set/deleteRecovery(hid) · setLabel(hid, labelCt) (C1.5, kit de secours)
function createLocalHomeTransport(base = "/api/v1") {
  let lastTs = 0;
  async function call(method, path, body) {
    const dev = await deviceKeys.get();
    const text = body === undefined ? "" : JSON.stringify(body);
    const ts = Math.max(Date.now(), lastTs + 1); lastTs = ts;
    // Phase 2·C — la base peut être absolue (serveur en ligne, autre domaine) :
    // on signe le CHEMIN seul (/api/v1/…), comme le serveur le voit.
    const url = new URL(base + path, window.location.href);
    const sig = new Uint8Array(await crypto.subtle.sign({name: "ECDSA", hash: "SHA-256"}, dev.kp.privateKey,
      new TextEncoder().encode(await householdCrypto.signingString(method, url.pathname + url.search, ts, text))));
    let res;
    try {
      res = await fetch(url.href, {method, body: text || undefined, cache: "no-store",
        headers: {"Content-Type": "application/json", "X-Mij-Device": dev.id, "X-Mij-Ts": String(ts), "X-Mij-Sig": householdCrypto.toB64url(sig)}});
    } catch (e) { const err = new Error("OFFLINE"); err.code = "OFFLINE"; throw err; }
    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) { const err = new Error(data.error || `HTTP_${res.status}`); err.code = data.error || `HTTP_${res.status}`; err.status = res.status; throw err; }
    return data;
  }
  const withPub = async (path, fields) => {
    const d = await deviceKeys.get();
    return call("POST", path, {pubkey: d.pub, ecdhPub: d.ecdhPub, ...fields});
  };
  return {
    createHousehold: (hid, labelCt, joinVerifier) => withPub("/households", {hid, labelCt, joinVerifier}),
    join: (joinSecret, labelCt) => withPub("/join", {joinSecret, labelCt}),
    me: hid => call("GET", `/households/${hid}/me`),
    setEcdh: async hid => call("PUT", `/households/${hid}/me/ecdh`, {ecdhPub: (await deviceKeys.get()).ecdhPub}),
    keywrap: hid => call("GET", `/households/${hid}/keywrap`),
    rotate: (hid, body) => call("POST", `/households/${hid}/rotate`, body),
    listDevices: hid => call("GET", `/households/${hid}/devices`),
    approve: (hid, id) => call("POST", `/households/${hid}/devices/${id}/approve`),
    remove: (hid, id) => call("DELETE", `/households/${hid}/devices/${id}`),
    setAdmin: (hid, id, isAdmin) => call("POST", `/households/${hid}/devices/${id}/admin`, {isAdmin}),
    deleteHousehold: hid => call("DELETE", `/households/${hid}`),
    // C1.5 — Kit de secours
    recover: (rid, auth) => withPub("/recover", {rid, auth}),
    getRecovery: hid => call("GET", `/households/${hid}/recovery`),
    setRecovery: (hid, body) => call("PUT", `/households/${hid}/recovery`, body),
    deleteRecovery: hid => call("DELETE", `/households/${hid}/recovery`),
    setLabel: (hid, labelCt) => call("PUT", `/households/${hid}/me/label`, {labelCt}),
    pull: (hid, since) => call("GET", `/households/${hid}/blob${since ? `?since=${since}` : ""}`),
    push: (hid, baseVersion, envelope) => call("PUT", `/households/${hid}/blob`, {baseVersion, envelope}),
  };
}
const homeTransport = createLocalHomeTransport();
// Phase 2·C (C3) — mêmes écrans pour le serveur maison (mijoterie.local, banc
// d'essai) et le serveur en ligne (app/beta.lamijoterie.eu → /api, VPS en
// Allemagne) : seuls les mots changent.
const SYNC_AT_HOME = /(^|\.)local$|^localhost$|^127\./.test(location.hostname);
const SYNC_WORDS = SYNC_AT_HOME ? {
  server: "serveur maison",
  title: "☁ Serveur maison (mini-PC)",
  keeps: "Le serveur de la maison",
  offline: "📴 Hors du WiFi de la maison : tes modifications sont gardées et partiront au retour.",
} : {
  server: "serveur de synchro",
  title: "☁ Synchro entre tes appareils",
  keeps: "Le serveur de La Mijoterie (hébergé en Allemagne)",
  offline: "📴 Pas de réseau : tes modifications sont gardées sur cet appareil et partiront au retour.",
};
const SYNC_ERRORS = {
  OFFLINE: SYNC_AT_HOME ? "Serveur maison injoignable : es-tu bien sur le WiFi de la maison ?"
    : "Pas de connexion Internet : tes modifications restent sur cet appareil et partiront au retour du réseau.",
  HTTP_502: SYNC_AT_HOME ? "Le serveur de synchro du mini-PC ne répond pas (service arrêté ?)."
    : "Le serveur de synchro ne répond pas pour le moment. Tes données restent sur cet appareil : réessaie dans quelques minutes.",
  HTTP_404: SYNC_AT_HOME ? "Serveur de synchro absent à cette adresse (ouvre l'app via https://mijoterie.local)."
    : "Serveur de synchro introuvable à cette adresse : ouvre l'app depuis https://app.lamijoterie.eu.",
  DEVICE_LIMIT: "Ce foyer a déjà 8 appareils : retires-en un avant d'en ajouter.",
  NOT_APPROVED: "Cet appareil attend encore l'approbation de l'administrateur.",
  UNKNOWN_DEVICE: `Cet appareil n'est pas (ou plus) inscrit sur le ${SYNC_WORDS.server}.`,
  ADMIN_ONLY: "Seul l'appareil administrateur peut faire ça.",
  JOIN_DENIED: `Ce QR / code ne correspond à aucun foyer inscrit sur le ${SYNC_WORDS.server}.`,
  CONFLICT: "Un autre appareil vient d'envoyer une modification : réessaie dans un instant (la synchro fusionne toute seule).",
  CLOCK_SKEW: "L'heure de cet appareil est décalée de plus de 2 minutes : corrige-la puis réessaie.",
  KEY_ROTATED: "La clé du foyer vient de changer : nouvelle synchro en cours.",
  NO_WRAP: "La clé du foyer a changé et cet appareil n'a pas reçu la nouvelle : rescanne le QR du foyer.",
  UNWRAP_FAILED: "Nouvelle clé du foyer illisible pour cet appareil : rescanne le QR du foyer.",
  LAST_ADMIN: "Impossible de retirer le dernier appareil administrateur.",
  TARGET_NOT_APPROVED: "Approuve d'abord cet appareil avant de le rendre administrateur.",
  // Phase 2·C — serveur en ligne
  RATE_LIMITED: "Trop de demandes en peu de temps : patiente une minute puis réessaie.",
  CAPACITY: "Le serveur de synchro est plein pour le moment. Tes données restent sur cet appareil ; réessaie plus tard.",
  ORIGIN_DENIED: "Le serveur de synchro refuse cette adresse de l'app. Ouvre l'app depuis son adresse officielle.",
  // C1.5 — Kit de secours
  RECOVERY_DENIED: "Cette phrase de secours ne correspond à aucun foyer sur le serveur (ou elle a été remplacée depuis).",
  RECOVERY_STALE: "Ce kit de secours n'est plus à jour : la clé du foyer a changé depuis. Il faut un appareil du foyer pour créer un nouveau kit.",
};
const syncErrorText = e => SYNC_ERRORS[e?.code]
  || (/^(PHRASE_|RECOVERY_UNWRAP)/.test(e?.code || "") ? e.message : `Erreur du ${SYNC_WORDS.server} : ${e?.code || e?.message || e}`);
function guessDeviceLabel() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Téléphone Android";
  return "Ordinateur";
}

// ============================================================================
// V3.0 Phase 2·L (S5) — Moteur de synchro automatique (labo).
// Un « cycle » : tirer le foyer du serveur → fusion 3 voies avec la version
// locale (base = dernier état synchronisé) → appliquer localement → renvoyer
// si besoin. Déclenché à l'ouverture, au retour au premier plan, au retour du
// réseau, toutes les 30 s, et 2,5 s après une modification du foyer. Hors
// WiFi : l'app continue sur ses données locales ; l'envoi se refait au retour.
// ============================================================================
const homeSyncStatus = (() => {
  let value = {state: "idle"};
  const subs = new Set();
  return {
    get: () => value,
    set(v) { value = {...value, ...v}; subs.forEach(f => f(value)); },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
})();
let homeSyncKick = () => {};
// D6.6 — Alerte visible partout (pas seulement dans la carte Foyer partagé) quand
// une allergie disparaît après une synchro, ou qu'un changement de sécurité est bloqué.
const homeSyncAlert = (() => {
  let value = null;
  const subs = new Set();
  return {get: () => value, set(v) { value = v; subs.forEach(f => f(value)); }, subscribe(f) { subs.add(f); return () => subs.delete(f); }};
})();
function SyncSecurityAlert() {
  const [a, setA] = useState(homeSyncAlert.get());
  useEffect(() => homeSyncAlert.subscribe(setA), []);
  if (!a) return null;
  const label = x => (typeof x === "string" ? dataRef.allergenLabel(x) : (x?.label || x?.name || JSON.stringify(x)));
  return (
    <div role="alert" className="no-print bg-red-50 dark:bg-red-950 border-b-2 border-red-500 text-red-900 dark:text-red-100 px-4 py-3 text-sm">
      <div className="max-w-5xl mx-auto flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          {a.lost.length > 0 && (
            <p>⚠ <strong>Allergie retirée par la synchro</strong> (décision d'un appareil administrateur) :{" "}
              {a.lost.map(l => `${l.member ? l.member + " — " : "Foyer — "}${label(l.allergy)}`).join(", ")}. Vérifie dans Mon foyer que c'est voulu.</p>
          )}
          {a.blocked > 0 && (
            <p>🔒 <strong>{a.blocked} changement(s) de sécurité bloqué(s)</strong> : un appareil sans droits administrateur a tenté de retirer une allergie ou de modifier un profil santé, un rôle ou un membre. Rien n'a été appliqué.</p>
          )}
        </div>
        <button onClick={() => homeSyncAlert.set(null)} className="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded text-xs font-semibold">J'ai vu</button>
      </div>
    </div>
  );
}
const householdHash = house => (house ? householdCrypto.stable(house) : "");

function homeSyncContext(st) {
  const ah = st._session?.activeHouseholdId;
  const uid = st._session?.activeUserId;
  const hid = st._households?.[ah]?.syncMeta?.hid;
  const srv = st._users?.[uid]?.device?.server;
  const active = !!(window.__SYNC_ENABLED && hid && srv?.hid === hid && srv?.approved);
  return {ah, uid, hid, srv, active};
}
const patchServer = (update, uid, patch) => update(s => {
  const u = s._users[uid] || {};
  return {_users: {...s._users, [uid]: {...u, device: {...(u.device || {}), server: {...(u.device?.server || {}), ...patch}}}}};
});

// D6.6 — Appareils administrateurs du foyer selon le serveur (pour vérifier les
// sceaux de sécurité). Rafraîchi toutes les 5 min, ou plus tôt (≥ 30 s) si un
// sceau vient d'un appareil inconnu de la liste.
const adminDevicesCache = {hid: null, at: 0, ids: new Set()};
async function adminDeviceIds(hid, wanted = []) {
  const c = adminDevicesCache, age = Date.now() - c.at;
  const missing = wanted.some(id => id && !c.ids.has(id));
  if (c.hid === hid && age < 300e3 && (!missing || age < 30e3)) return c.ids;
  const r = await homeTransport.listDevices(hid);
  c.hid = hid; c.at = Date.now();
  c.ids = new Set((r.devices || []).filter(d => d.isAdmin && d.approved).map(d => d.deviceId));
  return c.ids;
}

async function homeSyncCycle(getState, update) {
  const st0 = getState();
  const {ah, uid, hid, srv, active} = homeSyncContext(st0);
  if (!active) return {skipped: true};
  let key = await householdKeyStore.get(hid);
  if (!key) return {skipped: true};
  let epoch = await householdKeyStore.getEpoch(hid);
  const dev = await deviceKeys.get();
  if (!srv.ecdh) { await homeTransport.setEcdh(hid); patchServer(update, uid, {ecdh: true}); }

  const local = applyRuntimeToV2(st0).households[ah];
  const baseEnv = syncBaseStore.get(hid);
  let base = null;
  if (baseEnv) { try { base = await householdCrypto.open(baseEnv, key); } catch (e) { base = null; } }

  const r = await homeTransport.pull(hid, srv.version || 0);
  if ((r.epoch || 0) > epoch) {
    // Rotation faite par l'admin : on récupère NOTRE emballage de la nouvelle clé.
    const w = await homeTransport.keywrap(hid);
    const newKey = await householdCrypto.unwrapKey(dev.ecdh.privateKey, w.fromEcdhPub, w.wrap, hid, w.epoch, dev.id);
    if (base) syncBaseStore.set(hid, await householdCrypto.seal(base, hid, newKey, w.epoch)); // base gardée lisible
    await householdKeyStore.put(hid, newKey, w.epoch);
    key = newKey; epoch = w.epoch;
  }
  let remote = base, remoteVersion = srv.version || 0, remoteEnv = baseEnv;
  if (!r.unchanged) {
    if (r.envelope) { remote = await householdCrypto.open(r.envelope, key); remoteVersion = r.version; remoteEnv = r.envelope; }
    else { remote = null; remoteVersion = 0; remoteEnv = null; }
  }
  // D6.6 — INV-3 à la réception : le foyer reçu est ramené au niveau du dernier
  // sceau de sécurité signé par un appareil administrateur (cf. householdCrypto).
  const localStamp = local?.secStamp || null, remoteStamp = remote?.secStamp || null;
  let stamp = null, blocked = 0;
  if (localStamp || remoteStamp) {
    const ids = await adminDeviceIds(hid, [remoteStamp?.deviceId, localStamp?.deviceId]);
    const okR = !!remoteStamp && await householdCrypto.verifySecurity(remoteStamp, ids);
    const okL = !!localStamp && await householdCrypto.verifySecurity(localStamp, ids);
    stamp = householdCrypto.newerStamp(okR ? remoteStamp : null, okL ? localStamp : null);
  }
  if (stamp && remote && !r.unchanged) ({house: remote, refused: blocked} = householdCrypto.enforceSecurity(stamp, remote, base || local));
  let {merged, conflicts} = householdCrypto.mergeHousehold(base, local, remote);
  // S6 — INV-3 : sans droits admin, aucune baisse de sécurité ne part vers le foyer.
  const actor = actorContext(st0);
  let refused = 0;
  if (!actor.canAdmin && remote) ({house: merged, refused} = householdCrypto.guardSecurity(remote, merged, actor.actorId));
  merged.syncMeta = {...(merged.syncMeta || {}), hid};
  // Le sceau suit le foyer ; un appareil admin (selon le serveur) re-signe dès que
  // la sécurité du foyer a changé ou qu'aucun sceau valide n'existe.
  // (copie : `merged` peut être l'objet `local` lui-même, qui ne doit pas bouger)
  merged = {...merged};
  if (stamp) merged.secStamp = stamp; else delete merged.secStamp;
  if (srv.isAdmin && !householdCrypto.sameProjection(merged, stamp)) merged.secStamp = await householdCrypto.signSecurity(merged, dev, stamp);
  const lost = householdCrypto.lostAllergies(local, merged);

  // L'utilisateur a modifié pendant le cycle → on n'écrase rien, on recommence.
  if (!householdCrypto.same(applyRuntimeToV2(getState()).households[ah], local)) return {retry: true};
  const pulled = !householdCrypto.same(merged, local);
  if (pulled) {
    snapshotBeforeMigration(2);
    const v2 = applyRuntimeToV2(getState());
    v2.households[ah] = merged;
    update(() => projectRuntime(v2));
  }
  let version = remoteVersion, env = remoteEnv, pushed = false;
  // blocked > 0 : le serveur garde encore la version refusée → on renvoie la version corrigée.
  if (!remote || blocked || !householdCrypto.same(merged, remote)) {
    env = await householdCrypto.seal(merged, hid, key, epoch);
    try { version = (await homeTransport.push(hid, remoteVersion, env)).version; pushed = true; }
    catch (e) { if (e.code === "CONFLICT" || e.code === "KEY_ROTATED") return {retry: true}; throw e; }
  }
  if (env) syncBaseStore.set(hid, env);
  patchServer(update, uid, {version, epoch});
  return {ok: true, pulled, pushed, conflicts: conflicts.length, refused, blocked, lost: pulled ? lost : [], hash: householdHash(merged)};
}

function useHomeSync(state, update) {
  const ref = useRef(state);
  ref.current = state;
  const running = useRef(false), again = useRef(false), lastHash = useRef(null);
  const {active, ah} = homeSyncContext(state);
  const run = async () => {
    if (!homeSyncContext(ref.current).active) return;
    if (running.current) { again.current = true; return; }
    running.current = true;
    homeSyncStatus.set({state: "syncing"});
    try {
      let res = {retry: true};
      for (let i = 0; i < 3 && res.retry; i++) res = await homeSyncCycle(() => ref.current, update);
      if (res.ok) {
        lastHash.current = res.hash;
        homeSyncStatus.set({state: "ok", at: Date.now(), error: null,
          info: [res.conflicts ? `${res.conflicts} modification(s) simultanée(s) : la plus récente a été gardée.` : "",
            res.refused ? `🔒 ${res.refused} modification(s) réservée(s) à l'admin non envoyée(s) (allergie retirée, profil santé, membres…).` : "",
            res.blocked ? `🔒 ${res.blocked} modification(s) de sécurité reçue(s) sans l'accord d'un appareil administrateur : bloquée(s).` : ""]
            .filter(Boolean).join(" ") || null});
        if (res.blocked || res.lost?.length) homeSyncAlert.set({at: Date.now(), blocked: res.blocked || 0, lost: res.lost || []});
      } else if (res.retry) homeSyncStatus.set({state: "pending", error: null});
    } catch (e) {
      homeSyncStatus.set({state: e.code === "OFFLINE" || e.code === "HTTP_502" ? "offline" : "error", error: syncErrorText(e)});
      // Appareil retiré du foyer (ou inscription effacée) : on cesse de se croire inscrit,
      // ce qui arrête la synchro et rouvre « Rejoindre » / « Récupérer avec la phrase de secours ».
      if (e.code === "UNKNOWN_DEVICE") patchServer(update, homeSyncContext(ref.current).uid, {approved: false, isAdmin: false, removed: true});
    } finally {
      running.current = false;
      if (again.current) { again.current = false; setTimeout(run, 300); }
    }
  };
  homeSyncKick = run;
  // Déclencheurs : ouverture, premier plan, retour réseau, toutes les 30 s.
  useEffect(() => {
    if (!active) return;
    run();
    const onVis = () => { if (document.visibilityState === "visible") run(); };
    const t = setInterval(run, 30000);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", run);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", run); };
  }, [active, ah]);
  // Modification du foyer → envoi 2,5 s plus tard (regroupe les frappes).
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      const h = householdHash(applyRuntimeToV2(ref.current).households[ah]);
      if (h !== lastHash.current) { homeSyncStatus.set({state: "pending"}); run(); }
    }, 2500);
    return () => clearTimeout(t);
  }, [state]);
}

// S5 — Rotation de la clé du foyer (admin), après le retrait d'un appareil :
// nouvelle clé + époque, emballée pour chaque appareil restant, nouveau QR.
async function rotateHouseholdKey(getState, update) {
  const st = getState();
  const {ah, uid, hid} = homeSyncContext(st);
  const dev = await deviceKeys.get();
  const list = await homeTransport.listDevices(hid);
  const epoch = (list.epoch || 0) + 1;
  const k1 = await householdKeyStore.get(hid);
  const k2 = householdCrypto.newKey();
  const wraps = [], labels = [];
  let missing = 0;
  for (const d of list.devices) {
    const pub = d.deviceId === dev.id ? dev.ecdhPub : d.ecdhPub;
    if (!pub) missing++;
    else wraps.push({deviceId: d.deviceId, ...(await householdCrypto.wrapKey(dev.ecdh.privateKey, pub, k2, hid, epoch, d.deviceId))});
    // Les libellés (« iPhone de Papa ») étaient scellés avec l'ancienne clé : on les rescelle.
    try {
      if (d.labelCt) {
        const {label} = await householdCrypto.open(JSON.parse(d.labelCt), k1);
        labels.push({deviceId: d.deviceId, labelCt: JSON.stringify(await householdCrypto.seal({label}, "hh_libelle_appareil_v1", k2))});
      }
    } catch (e) { /* libellé déjà illisible : laissé tel quel */ }
  }
  if (!list.devices.some(d => d.deviceId === dev.id && d.ecdhPub)) await homeTransport.setEcdh(hid);
  const cur = await homeTransport.pull(hid, 0);
  const house = applyRuntimeToV2(getState()).households[ah];
  const env = await householdCrypto.seal(house, hid, k2, epoch);
  // C1.5 — Kit de secours : la nouvelle clé est aussi emballée avec la clé de la
  // phrase (rangée dans le foyer chiffré), sinon la phrase ne servirait plus à rien.
  const kek = house.syncMeta?.recovery?.kek;
  const recoveryWrap = kek ? await householdCrypto.wrapRecovery(householdCrypto.fromB64url(kek), k2, hid, epoch) : undefined;
  const res = await homeTransport.rotate(hid, {epoch, joinVerifier: await householdCrypto.joinVerifier(await householdCrypto.joinSecret(k2)),
    wraps, labels, baseVersion: cur.version || 0, envelope: env, ...(recoveryWrap ? {recoveryWrap} : {})});
  await householdKeyStore.put(hid, k2, epoch);
  syncBaseStore.set(hid, env);
  patchServer(update, uid, {version: res.version, epoch, ecdh: true});
  return {epoch, missing};
}

// S6.0 — Demande au navigateur de ne pas effacer le stockage de l'app quand
// il manque de place (sans effet sur un effacement à la fermeture voulu par
// l'utilisateur : d'où l'avertissement « un seul appareil admin »).
const requestPersistentStorage = () => { try { navigator.storage?.persist?.().catch(() => {}); } catch (e) { /* non supporté */ } };

// V2.169.3 — Sans IndexedDB (Safari en mode Isolement / Lockdown Mode : l'API est
// retirée), la clé du foyer et la clé d'appareil (non extractibles) ne peuvent pas
// être rangées : on l'explique au lieu d'échouer sur « Can't find variable: indexedDB ».
function FoyerLabCard(props) {
  if (typeof indexedDB !== "undefined") return <FoyerLabCardInner {...props} />;
  return (
    <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
      <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-2">🏠 Foyer partagé : synchroniser mes appareils</h3>
      <div className="border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 rounded p-3 text-sm text-amber-900 dark:text-amber-100 space-y-2">
        <p>⚠ Ce navigateur bloque le coffre de stockage dont la synchro a besoin pour garder la clé du foyer en sécurité.</p>
        <p>C'est le cas sur iPhone, iPad et Mac quand le <strong>mode Isolement</strong> (Lockdown Mode) est activé. Pour cette app seulement : ouvre app.lamijoterie.eu dans Safari → menu de la page (<strong>aA</strong>) → Réglages du site web → désactiver le mode Isolement, puis recharger. Tes autres sites restent protégés. Si l'app est installée sur l'écran d'accueil et que le message reste, supprime l'icône puis réinstalle-la depuis Safari après ce réglage.</p>
        <p>Tes données restent utilisables sur cet appareil ; seule la synchro est indisponible.</p>
      </div>
    </div>
  );
}

function FoyerLabCardInner({state, update}) {
  const ah = state._session?.activeHouseholdId;
  const rawHouse = state._households?.[ah] || {};
  const meta = rawHouse.syncMeta || null;
  const members = state.profile?.members || [];
  const me = state._users?.[state._session?.activeUserId] || {};
  const [hasKey, setHasKey] = useState(null);
  const [founderId, setFounderId] = useState(() => defaultFounderId(members));
  const [invite, setInvite] = useState(null); // {qr, code}
  const [msg, setMsg] = useState(null);
  const [join, setJoin] = useState(null); // {step, rawKey, hid, house, envHid}
  // V2.140.8 — Reprise d'une jonction interrompue (rechargement de la page, appli fermée) :
  // la clé du foyer est déjà rangée CHIFFRÉE dans le trousseau (householdKeyStore) dès la
  // demande ; ce marqueur ne contient que des identifiants opaques (hid, deviceId).
  const JOIN_PENDING_KEY = "menu-ig-bas-join-pending";
  const pendingJoin = {
    get() { try { return JSON.parse(localStorage.getItem(JOIN_PENDING_KEY) || "null"); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(JOIN_PENDING_KEY, JSON.stringify(v)); } catch (e) { /* stockage indisponible */ } },
    clear() { try { localStorage.removeItem(JOIN_PENDING_KEY); } catch (e) { /* idem */ } },
  };
  const cancelJoin = () => { pendingJoin.clear(); setJoin(null); };
  useEffect(() => {
    const p = pendingJoin.get();
    if (!p?.serverHid || join) return;
    let alive = true;
    householdKeyStore.get(p.serverHid).then(rawKey => {
      if (!alive) return;
      if (!rawKey) { pendingJoin.clear(); return; }
      setJoin({step: "pending", rawKey, hid: p.hid || null, serverHid: p.serverHid, deviceId: p.deviceId});
      say("ok", "Reprise de ta demande pour rejoindre le foyer : dès que l'administrateur l'approuve, choisis « Qui es-tu ? » ci-dessous.");
    }).catch(() => {});
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [codeInput, setCodeInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [labelInput, setLabelInput] = useState(() => guessDeviceLabel());
  const [devices, setDevices] = useState(null); // liste serveur (labels déchiffrés)
  const [busy, setBusy] = useState(false);
  const uid = state._session?.activeUserId;
  const srv = me.device?.server?.hid && me.device.server.hid === meta?.hid ? me.device.server : null;
  const [sync, setSync] = useState(() => homeSyncStatus.get());
  useEffect(() => homeSyncStatus.subscribe(setSync), []);
  const actor = useActorContext(state);
  // S6.0 — Nombre d'appareils administrateurs (un seul = foyer bloqué si on le perd).
  const [adminCount, setAdminCount] = useState(null);
  const refreshAdmins = async () => {
    try {
      const r = await homeTransport.me(meta.hid);
      setAdminCount(r.adminCount ?? null);
      if (!!r.isAdmin !== !!srv?.isAdmin) setServer({isAdmin: !!r.isAdmin});
    } catch (e) { /* hors WiFi : on garde la dernière valeur */ }
  };
  useEffect(() => { if (srv?.approved && meta?.hid) refreshAdmins(); }, [srv?.approved, meta?.hid]);
  const [, setTick] = useState(0); // rafraîchit « il y a X s »
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 10000); return () => clearInterval(t); }, []);

  useEffect(() => {
    let alive = true;
    if (!meta?.hid) { setHasKey(false); return; }
    householdKeyStore.get(meta.hid).then(k => alive && setHasKey(!!k)).catch(() => alive && setHasKey(false));
    return () => { alive = false; };
  }, [meta?.hid]);
  // Masquage auto de l'invitation : le QR / code ouvre TOUTES les données du foyer.
  useEffect(() => {
    if (!invite) return;
    const t = setTimeout(() => setInvite(null), 120000);
    return () => clearTimeout(t);
  }, [invite]);

  const say = (type, txt) => setMsg({type, txt});
  const currentHousehold = () => applyRuntimeToV2(state).households[ah];

  const createFoyer = async () => {
    try {
      snapshotBeforeMigration(2);
      const hid = householdCrypto.newHid();
      await householdKeyStore.put(hid, householdCrypto.newKey());
      const syncMeta = {hid, createdAt: new Date().toISOString(), founderMemberId: founderId};
      const uid = state._session.activeUserId;
      update(s => ({
        _households: {...s._households, [ah]: {...s._households[ah], syncMeta}},
        // L'appareil fondateur = appareil personnel de l'admin.
        _users: {...s._users, [uid]: {...s._users[uid], device: {deviceId: s._users[uid]?.device?.deviceId || makeId("dev"), mode: "personal", boundMemberId: founderId}}},
      }));
      setHasKey(true);
      requestPersistentStorage();
      say("ok", "Foyer partagé créé. Tu peux maintenant inviter un autre appareil.");
    } catch (e) { say("err", "Échec de la création : " + (e.message || e)); }
  };
  const showInvite = async () => {
    try {
      const raw = await householdKeyStore.get(meta.hid);
      setInvite({qr: householdCrypto.inviteString(meta.hid, raw), code: await householdCrypto.recoveryCode(raw)});
    } catch (e) { say("err", "Invitation impossible : " + (e.message || e)); }
  };
  const exportFoyer = async () => {
    try {
      const raw = await householdKeyStore.get(meta.hid);
      const env = await householdCrypto.seal(currentHousehold(), meta.hid, raw, await householdKeyStore.getEpoch(meta.hid));
      const blob = new Blob([JSON.stringify(env)], {type: "application/json"});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `foyer-mijoterie-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      say("ok", "Fichier foyer chiffré créé. Illisible sans le code du foyer : tu peux le transférer par câble ou KDE Connect.");
    } catch (e) { say("err", "Échec de l'export : " + (e.message || e)); }
  };

  // ── Rejoindre ──
  const gotKey = (rawKey, hid = null) => { setScanning(false); setJoin({step: "file", rawKey, hid}); setMsg(null); };
  const onScan = (text) => {
    try { const {hid, rawKey} = householdCrypto.parseInvite(text); gotKey(rawKey, hid); }
    catch (e) { setScanning(false); say("err", e.message); }
  };
  const onCode = async () => {
    try { gotKey(await householdCrypto.parseRecoveryCode(codeInput)); setCodeInput(""); }
    catch (e) { say("err", e.message); }
  };
  const onFoyerFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const env = JSON.parse(await file.text());
      if (join.hid && env.hid !== join.hid) throw new Error("Ce fichier appartient à un autre foyer que le QR scanné.");
      const house = await householdCrypto.open(env, join.rawKey);
      if (!house || !Array.isArray(house.members) || !house.id) throw new Error("Contenu du foyer invalide.");
      house.syncMeta = {...(house.syncMeta || {}), hid: env.hid};
      setJoin({...join, step: "who", house, envHid: env.hid, sealedAt: env.sealedAt, epoch: env.epoch || 0});
      setMsg(null);
    } catch (err) { say("err", err.message || String(err)); }
  };
  const confirmJoin = async (memberId, mode) => {
    try {
      snapshotBeforeMigration(2);
      const {house, envHid, rawKey} = join;
      await householdKeyStore.put(envHid, rawKey, join.epoch || 0);
      if (join.env) syncBaseStore.set(envHid, join.env); // base de fusion = foyer reçu du serveur
      const v2 = applyRuntimeToV2(state);
      const uid = v2.session.activeUserId;
      v2.households[house.id] = house; // les autres foyers éventuels restent intacts
      v2.users = {...v2.users, [uid]: {...v2.users[uid], householdId: house.id,
        device: {deviceId: v2.users[uid]?.device?.deviceId || makeId("dev"), mode, boundMemberId: mode === "personal" ? memberId : null,
          ...(join.server ? {server: join.server} : {})}}};
      v2.session = {...v2.session, activeHouseholdId: house.id};
      update(() => projectRuntime(v2));
      requestPersistentStorage();
      pendingJoin.clear();
      setJoin(null);
      say("ok", `Foyer rejoint : ${house.members.length} membre(s), ${Object.keys(house.menus || {}).length} semaine(s) de menus.`);
    } catch (e) { say("err", "Échec : " + (e.message || e)); }
  };

  // ── S4 — Serveur maison ──
  const LABEL_HID = "hh_libelle_appareil_v1"; // AAD fixe : le libellé est scellé avant de connaître le hid (jonction par code)
  const sealLabel = async (rawKey, label) => JSON.stringify(await householdCrypto.seal({label: String(label || "").slice(0, 60)}, LABEL_HID, rawKey));
  const setServer = (patch) => update(s => {
    const u = s._users[uid] || {};
    const dev = u.device || {deviceId: makeId("dev"), mode: "personal", boundMemberId: null};
    return {_users: {...s._users, [uid]: {...u, device: {...dev, server: {...(dev.server || {}), ...patch}}}}};
  });
  const run = async (fn) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { say("err", syncErrorText(e)); } finally { setBusy(false); } };

  const activateServer = () => run(async () => {
    const raw = await householdKeyStore.get(meta.hid);
    const secret = await householdCrypto.joinSecret(raw);
    const labelCt = await sealLabel(raw, labelInput);
    let r;
    try { r = await homeTransport.createHousehold(meta.hid, labelCt, await householdCrypto.joinVerifier(secret)); }
    catch (e) {
      if (e.code !== "HOUSEHOLD_EXISTS") throw e;
      r = await homeTransport.join(secret, labelCt); // foyer déjà inscrit par un autre appareil
    }
    // Foyer déjà inscrit par un autre appareil (cas d'un appareil qui avait la clé via S3) :
    // pas de « base » locale → au 1er cycle, le foyer du serveur fera foi.
    setServer({hid: meta.hid, deviceId: r.deviceId, isAdmin: !!r.isAdmin, approved: !!r.approved, version: 0, ecdh: true});
    requestPersistentStorage();
    if (!r.approved) { say("ok", "Demande envoyée : l'appareil administrateur doit l'approuver."); return; }
    if (r.isAdmin) {
      const env = await householdCrypto.seal(currentHousehold(), meta.hid, raw, await householdKeyStore.getEpoch(meta.hid));
      const p = await homeTransport.push(meta.hid, 0, env);
      syncBaseStore.set(meta.hid, env);
      setServer({version: p.version});
      say("ok", `Synchro activée : foyer envoyé (version ${p.version}). Le serveur ne peut pas le lire. La synchro est maintenant automatique.`);
    }
  });
  // Lien de foyer perdu (ex. import d'une sauvegarde par une version antérieure) :
  // la clé est toujours dans le trousseau et l'appareil toujours connu du serveur.
  const [orphanHids, setOrphanHids] = useState([]);
  useEffect(() => {
    let alive = true;
    if (meta?.hid) { setOrphanHids([]); return; }
    const linked = new Set(Object.values(state._households || {}).map(h => h?.syncMeta?.hid).filter(Boolean));
    householdKeyStore.hids().then(l => alive && setOrphanHids(l.filter(h => !linked.has(h)))).catch(() => {});
    return () => { alive = false; };
  }, [meta?.hid]);
  const reconnectFoyer = hid => run(async () => {
    const key = await householdKeyStore.get(hid);
    const r = await homeTransport.me(hid);
    let remoteMeta = {};
    if (r.approved) {
      const p = await homeTransport.pull(hid, 0);
      try { if (p.envelope) remoteMeta = (await householdCrypto.open(p.envelope, key)).syncMeta || {}; } catch (e) { /* clé changée : la synchro récupérera la nouvelle */ }
    }
    update(s => {
      const u = s._users[uid] || {};
      const dev = u.device || {};
      return {
        _households: {...s._households, [ah]: {...s._households[ah], syncMeta: {...remoteMeta, hid}}},
        _users: {...s._users, [uid]: {...u, device: {deviceId: dev.deviceId || makeId("dev"), mode: dev.mode || "personal",
          boundMemberId: dev.boundMemberId ?? (r.isAdmin ? remoteMeta.founderMemberId ?? null : null),
          server: {hid, deviceId: r.deviceId, isAdmin: !!r.isAdmin, approved: !!r.approved, version: 0, ecdh: !!r.hasEcdh}}}},
      };
    });
    say("ok", r.approved ? "Foyer reconnecté ✅ Tes données vont être fusionnées avec celles des autres appareils."
      : "Foyer reconnecté, en attente d'approbation par l'appareil administrateur.");
  });
  const syncNow = () => { setMsg(null); homeSyncKick(); };

  // ── C1.5 — Kit de secours (phrase de 12 mots) ──
  const [recStatus, setRecStatus] = useState(null); // {configured, upToDate, updatedAt}
  const [kit, setKit] = useState(null); // {step: "show"|"check", words, entropy, ask: [i, j], a: ["", ""]}
  const [recOpen, setRecOpen] = useState(false);
  const [recInput, setRecInput] = useState("");
  const loadRecovery = async () => { try { setRecStatus(await homeTransport.getRecovery(meta.hid)); } catch (e) { /* hors ligne */ } };
  useEffect(() => { if (srv?.approved && srv.isAdmin && meta?.hid) loadRecovery(); }, [srv?.approved, srv?.isAdmin, meta?.hid]);
  // Plus de kit visible au bout de 10 min (les mots ouvrent TOUT le foyer).
  useEffect(() => { if (!kit) return; const t = setTimeout(() => setKit(null), 600000); return () => clearTimeout(t); }, [kit?.words]);
  const startKit = async () => {
    const {words, entropy} = await householdCrypto.newRecoveryPhrase();
    const i = Math.floor(Math.random() * 6), j = 6 + Math.floor(Math.random() * 6);
    setKit({step: "show", words, entropy, ask: [i, j], a: ["", ""]}); setMsg(null);
  };
  const printKit = () => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
    document.body.appendChild(f);
    const d = f.contentDocument;
    d.open();
    d.write(`<!doctype html><meta charset="utf-8"><title>Kit de secours La Mijoterie</title>
<body style="font-family:Georgia,serif;padding:32px;color:#222">
<h1 style="font-size:22px">La Mijoterie — Kit de secours du foyer</h1>
<p>Imprimé le ${new Date().toLocaleDateString("fr-FR")}. Ces 12 mots permettent de retrouver tout le foyer si tous les appareils sont perdus.</p>
<ol style="columns:2;font-size:20px;line-height:1.9;font-family:ui-monospace,monospace">${kit.words.map(w => `<li>${w}</li>`).join("")}</ol>
<p style="margin-top:24px"><b>Range cette feuille en lieu sûr</b> (avec tes papiers importants). Quiconque a ces mots peut ouvrir le foyer : ne la photographie pas, ne l'envoie pas.</p>
<p>Pour récupérer : La Mijoterie → Mon foyer → Foyer partagé → « Récupérer avec la phrase de secours ».</p></body>`);
    d.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } finally { setTimeout(() => f.remove(), 60000); } }, 200);
  };
  const activateKit = () => run(async () => {
    // Vérification : les 2 mots demandés, retapés, doivent redonner la même phrase.
    const typed = kit.words.map((w, n) => n === kit.ask[0] ? kit.a[0] : n === kit.ask[1] ? kit.a[1] : w).join(" ");
    let ok = false;
    try { ok = householdCrypto.same([...await householdCrypto.parseRecoveryPhrase(typed)], [...kit.entropy]); } catch (e) { ok = false; }
    if (!ok) { say("err", `Ce ne sont pas les mots n° ${kit.ask[0] + 1} et n° ${kit.ask[1] + 1}. Reprends ta feuille.`); return; }
    const keys = await householdCrypto.recoveryKeys(kit.entropy);
    const raw = await householdKeyStore.get(meta.hid);
    const epoch = await householdKeyStore.getEpoch(meta.hid);
    await homeTransport.setRecovery(meta.hid, {rid: keys.rid, verifier: await householdCrypto.joinVerifier(keys.auth), epoch,
      wrap: await householdCrypto.wrapRecovery(keys.kek, raw, meta.hid, epoch)});
    // La clé d'emballage voyage DANS le foyer chiffré : tout appareil admin pourra
    // ré-emballer la nouvelle clé lors d'une rotation.
    update(s => ({_households: {...s._households, [ah]: {...s._households[ah],
      syncMeta: {...(s._households[ah].syncMeta || {}), recovery: {kek: householdCrypto.toB64url(keys.kek), setAt: new Date().toISOString()}}}}}));
    setKit(null);
    await loadRecovery();
    // Demande au navigateur de ne pas effacer les données de l'app quand il manque de place
    // (Chrome, Edge, Safari). Sans attendre : Firefox affiche une question à l'utilisateur et
    // la promesse reste en suspens tant qu'il n'a pas répondu. Ne protège pas du réglage
    // Firefox « effacer les données à la fermeture », d'où le conseil ci-dessous.
    try { navigator.storage?.persist?.().catch(() => {}); } catch (e) { /* non supporté */ }
    const ff = /Firefox\//.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);
    say("ok", "Kit de secours activé ✅ Si tu perds un jour tous tes appareils, ces 12 mots suffiront pour tout retrouver."
      + (ff ? " Firefox efface les données des sites à sa fermeture ? Ajoute une exception pour La Mijoterie : Paramètres → Vie privée et sécurité → Historique → « Gérer les exceptions » → l'adresse de l'app → Autoriser." : ""));
  });
  const disableKit = async () => {
    if (!(await askConfirm("Désactiver le kit de secours ?\n\nLa phrase actuelle ne marchera plus. Sans kit, perdre tous tes appareils = perdre le foyer.", {ok: "Désactiver le kit", danger: true}))) return;
    run(async () => {
      await homeTransport.deleteRecovery(meta.hid);
      update(s => {
        const {recovery, ...sm} = s._households[ah].syncMeta || {};
        return {_households: {...s._households, [ah]: {...s._households[ah], syncMeta: sm}}};
      });
      await loadRecovery();
      say("ok", "Kit de secours désactivé.");
    });
  };
  // Nouvel appareil, tous les autres perdus : la phrase seule rend le foyer.
  const recoverFoyer = () => run(async () => {
    const keys = await householdCrypto.recoveryKeys(await householdCrypto.parseRecoveryPhrase(recInput));
    const r = await homeTransport.recover(keys.rid, keys.auth);
    const key = await householdCrypto.unwrapRecovery(keys.kek, r.wrap, r.hid, r.epoch);
    await householdKeyStore.put(r.hid, key, r.epoch);
    try { await homeTransport.setLabel(r.hid, await sealLabel(key, labelInput)); } catch (e) { /* libellé facultatif */ }
    const p = await homeTransport.pull(r.hid, 0);
    if (!p.envelope) throw new Error("Foyer retrouvé, mais aucune donnée n'a été envoyée au serveur.");
    const house = await householdCrypto.open(p.envelope, key);
    if (!house || !Array.isArray(house.members) || !house.id) throw new Error("Contenu du foyer invalide.");
    house.syncMeta = {...(house.syncMeta || {}), hid: r.hid};
    setRecInput(""); setRecOpen(false);
    setJoin({step: "who", rawKey: key, hid: r.hid, house, envHid: r.hid, sealedAt: p.envelope.sealedAt, env: p.envelope, epoch: r.epoch,
      server: {hid: r.hid, deviceId: r.deviceId, isAdmin: true, approved: true, version: p.version, ecdh: true, epoch: r.epoch}});
    say("ok", "Foyer retrouvé ✅ Choisis qui tu es. Ensuite, dans « 📱 Appareils », retire les appareils perdus (cela change la clé du foyer).");
  });
  const checkApproval = () => run(async () => {
    const r = await homeTransport.me(meta.hid);
    setServer({approved: !!r.approved, isAdmin: !!r.isAdmin});
    say("ok", r.approved ? "Appareil approuvé ✅ Le foyer va se synchroniser automatiquement." : "Toujours en attente d'approbation.");
  });
  const loadDevices = () => run(async () => {
    const raw = await householdKeyStore.get(meta.hid);
    const r = await homeTransport.listDevices(meta.hid);
    const list = await Promise.all(r.devices.map(async d => {
      let label = "(sans nom)";
      try { if (d.labelCt) label = (await householdCrypto.open(JSON.parse(d.labelCt), raw)).label || label; } catch (e) { label = "(libellé illisible)"; }
      return {...d, label};
    }));
    setDevices({list, max: r.max});
  });
  const approveDevice = id => run(async () => { await homeTransport.approve(meta.hid, id); await loadDevices(); });
  // V2.140.8 — Effacement du foyer CÔTÉ SERVEUR (RGPD) : appareils, versions et clés
  // emballées supprimés là-bas ; les données restent sur chaque appareil.
  const deleteServerHousehold = async () => {
    if (!(await askConfirm("Supprimer le foyer du serveur ?\n\nTous les appareils arrêteront de se synchroniser. Tes données restent sur chaque appareil, et tu pourras réactiver la synchro plus tard.", {ok: "Supprimer du serveur", danger: true}))) return;
    run(async () => {
      await homeTransport.deleteHousehold(meta.hid);
      update(s => {
        const u = s._users[uid] || {};
        const {server, ...dev} = u.device || {};
        return {_users: {...s._users, [uid]: {...u, device: dev}}};
      });
      setDevices(null);
      say("ok", "Foyer supprimé du serveur. Tes données sont toujours sur cet appareil.");
    });
  };
  const setDeviceAdmin = (id, isAdmin) => run(async () => {
    await homeTransport.setAdmin(meta.hid, id, isAdmin);
    await loadDevices(); await refreshAdmins();
    say("ok", isAdmin ? "Cet appareil peut maintenant approuver et retirer des appareils." : "Cet appareil n'est plus administrateur.");
  });
  // Appareil partagé : fin de session → on envoie d'abord ce qui a été modifié avec ses droits.
  const endActorSession = async () => { try { await homeSyncKick(); } finally { activeMemberStore.set(null); } };
  // Retirer un appareil = lui couper le serveur PUIS changer la clé du foyer
  // (sinon il pourrait encore lire avec l'ancienne clé). Anciens QR invalidés.
  const removeDevice = id => run(async () => {
    await homeTransport.remove(meta.hid, id);
    const r = await rotateHouseholdKey(() => state, update);
    await loadDevices();
    say("ok", `Appareil retiré. Clé du foyer changée (n° ${r.epoch}) : les anciens QR et codes ne fonctionnent plus.`
      + (r.missing ? ` ${r.missing} appareil(s) sans clé de réception devront rescanner le nouveau QR.` : ""));
  });

  // Jonction via le serveur (remplace le fichier) : demande → attente d'approbation → réception.
  const requestServerJoin = () => run(async () => {
    const secret = await householdCrypto.joinSecret(join.rawKey);
    const r = await homeTransport.join(secret, await sealLabel(join.rawKey, labelInput));
    if (join.hid && r.hid !== join.hid) throw new Error("Le serveur a répondu pour un autre foyer que le QR scanné.");
    setJoin(j => ({...j, step: "pending", serverHid: r.hid, deviceId: r.deviceId}));
    // Clé rangée chiffrée tout de suite + marqueur : un rechargement ne perd plus la jonction.
    await householdKeyStore.put(r.hid, join.rawKey, 0);
    pendingJoin.set({serverHid: r.hid, deviceId: r.deviceId, hid: join.hid || null, at: Date.now()});
    if (r.approved) await fetchJoinedHousehold(r.hid, r.deviceId);
    else say("ok", "Demande envoyée ✅ Sur l'appareil administrateur : Foyer partagé → « Appareils » → Approuver.");
  });
  const fetchJoinedHousehold = async (hid, deviceId) => {
    const r = await homeTransport.pull(hid, 0);
    if (!r.envelope) throw new Error("Approuvé, mais aucun foyer n'a encore été envoyé au serveur.");
    const house = await householdCrypto.open(r.envelope, join.rawKey);
    if (!house || !Array.isArray(house.members) || !house.id) throw new Error("Contenu du foyer invalide.");
    house.syncMeta = {...(house.syncMeta || {}), hid};
    setJoin(j => ({...j, step: "who", house, envHid: hid, sealedAt: r.envelope.sealedAt, env: r.envelope, epoch: r.envelope.epoch || 0,
      server: {hid, deviceId, isAdmin: false, approved: true, version: r.version, ecdh: true}}));
    setMsg(null);
  };
  // Pendant l'attente, on vérifie toutes les 5 s si l'admin a approuvé.
  useEffect(() => {
    if (join?.step !== "pending" || !join.serverHid) return;
    let alive = true;
    const t = setInterval(async () => {
      try {
        const r = await homeTransport.me(join.serverHid);
        if (alive && r.approved) { clearInterval(t); await fetchJoinedHousehold(join.serverHid, join.deviceId); }
      } catch (e) { /* hors WiFi : on réessaiera */ }
    }, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [join?.step, join?.serverHid]);

  const btn = "px-4 py-2 rounded text-sm font-medium";
  const btnMain = `bg-emerald-600 hover:bg-emerald-700 text-white ${btn}`;
  const btnAlt = `bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 ${btn}`;
  const roleLabel = r => r === "admin" ? "Admin" : r === "coadmin" ? "Co-admin" : "Membre";
  const device = me.device;
  const deviceMember = members.find(m => m.id === device?.boundMemberId);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
      <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-1">🏠 Foyer partagé : synchroniser mes appareils</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        Option désactivée tant que tu ne crées ou ne rejoins pas un foyer. Ton foyer est chiffré sur ton appareil avant l'envoi : le serveur (en Allemagne) ne peut pas le lire.
      </p>

      {meta?.hid && hasKey && (
        <div className="space-y-3 mb-4">
          <ul className="space-y-1">
            {members.map(m => (
              <li key={m.id} className="text-sm text-slate-700 dark:text-slate-200">
                {m.name} — <strong>{roleLabel(memberRole(rawHouse, m))}</strong>
              </li>
            ))}
          </ul>
          {device && (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              📱 Cet appareil : {device.mode === "shared" ? "appareil partagé (famille)" : `personnel — ${deviceMember?.name || "membre inconnu"}`}
            </p>
          )}
          <p className="text-sm text-slate-600 dark:text-slate-300">
            👤 {actor.actor ? <>Tu agis en tant que <strong>{actor.actor.name}</strong> ({roleLabel(actor.role)}{actor.canAdmin ? " : gestion du foyer autorisée" : " : allergies à retirer, profils santé et membres réservés à l'admin"}).</>
              : actor.deviceMode === "shared" ? "Personne n'est sélectionné : choisis qui utilise la tablette."
              : actor.canAdmin ? "Appareil administrateur." : "Aucun membre attribué à cet appareil."}
          </p>
          {actor.deviceMode === "shared" && (
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-sm text-slate-600 dark:text-slate-300">C'est qui ?</span>
              {members.map(m => (
                <button key={m.id} onClick={() => activateMember(m)}
                  className={`${btn} ${actor.actorId === m.id ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100"}`}>
                  {m.pin ? "🔢 " : ""}{m.name}
                </button>
              ))}
              {actor.actorId != null && <button onClick={endActorSession} className={btnAlt}>Terminer</button>}
            </div>
          )}
          {actor.deviceMode === "shared" && actor.actor && (actor.role === "admin" || actor.role === "coadmin") && !actor.actor.pin && (
            <div className="flex flex-wrap gap-2 items-center text-sm border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 rounded p-3">
              <span>🔢 Sur un appareil partagé, gérer le foyer demande un PIN (sinon n'importe qui pourrait choisir ton prénom).</span>
              <button onClick={() => promptNewPin(update, actor.actor)} className={btnMain}>Créer mon PIN</button>
            </div>
          )}
          {srv?.approved && srv.isAdmin && adminCount === 1 && (
            <p className="text-sm border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 rounded p-3">
              ⚠ Cet appareil est le <strong>seul administrateur</strong>. Si son navigateur est effacé (nettoyage, réinitialisation, « supprimer les données à la fermeture »), plus personne ne pourra approuver de nouvel appareil. Ouvre « 📱 Appareils » ci-dessous et clique « Rendre admin » sur un 2ᵉ appareil d'adulte.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={showInvite} className={btnMain}>📲 Inviter un appareil</button>
            <button onClick={exportFoyer} className={btnAlt}>🔒 Exporter le fichier foyer chiffré</button>
          </div>
          {invite && (
            <div className="border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 rounded p-3 space-y-2">
              <p className="text-sm text-amber-900 dark:text-amber-100 font-medium">
                ⚠ Ce QR code et ce code ouvrent TOUTES les données du foyer (allergies, santé). Ne les montre qu'à un appareil de la famille, ne les photographie pas, ne les envoie pas. Masquage automatique dans 2 minutes.
              </p>
              <QrCodeSvg text={invite.qr} />
              <p className="text-xs text-slate-600 dark:text-slate-300">Code d'invitation (si la caméra ne marche pas) :</p>
              <p className="font-mono text-sm break-all text-slate-800 dark:text-slate-100 select-all">{invite.code}</p>
              <button onClick={() => setInvite(null)} className={btnAlt}>Masquer</button>
            </div>
          )}

          <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{SYNC_WORDS.title}</p>
            {!srv && (
              <>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {SYNC_WORDS.keeps} garde le foyer <strong>chiffré</strong> (il ne peut pas le lire) pour que les autres appareils le récupèrent sans fichier.
                </p>
                <div className="flex flex-wrap gap-2 items-center">
                  <input value={labelInput} onChange={e => setLabelInput(e.target.value)} placeholder="Nom de cet appareil"
                    className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm flex-1" />
                  <button onClick={activateServer} disabled={busy} className={btnMain}>☁ Activer la synchro</button>
                </div>
              </>
            )}
            {srv?.removed && (
              <p className="text-sm text-amber-800 dark:text-amber-200">⚠ Cet appareil a été retiré de ce foyer partagé (ou n'y est plus inscrit) : il ne se synchronise plus. Tes données restent sur l'appareil. Pour revenir dans un foyer : rejoins-le avec une invitation, ou récupère-le avec la phrase de secours (plus bas).</p>
            )}
            {srv && !srv.approved && !srv.removed && (
              <div className="flex flex-wrap gap-2 items-center">
                <p className="text-sm text-amber-800 dark:text-amber-200">⏳ En attente d'approbation par l'appareil administrateur.</p>
                <button onClick={checkApproval} disabled={busy} className={btnAlt}>Vérifier</button>
              </div>
            )}
            {srv && srv.approved && (
              <>
                <p className="text-sm text-slate-700 dark:text-slate-200" aria-live="polite">
                  {sync.state === "syncing" ? "🔄 Synchronisation…"
                    : sync.state === "pending" ? "⏳ Modifications en attente d'envoi…"
                    : sync.state === "offline" ? SYNC_WORDS.offline
                    : sync.state === "error" ? `⚠ ${sync.error}`
                    : sync.state === "ok" ? `☁ Synchronisé ${sync.at ? `il y a ${Math.max(0, Math.round((Date.now() - sync.at) / 1000))} s` : ""}`
                    : "☁ Synchro automatique activée"}
                </p>
                {sync.info && <p className="text-xs text-amber-800 dark:text-amber-200">{sync.info}</p>}
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Inscrit sur le serveur{srv.isAdmin ? " · appareil administrateur" : ""} · version {srv.version || 0}{srv.epoch ? ` · clé n° ${srv.epoch}` : ""}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={syncNow} disabled={busy || sync.state === "syncing"} className={btnAlt}>🔄 Synchroniser maintenant</button>
                  <button onClick={loadDevices} disabled={busy} className={btnAlt}>📱 Appareils</button>
                  {srv.isAdmin && <button onClick={deleteServerHousehold} disabled={busy} className={btnAlt}>🗑 Supprimer le foyer du serveur</button>}
                </div>
              </>
            )}
            {srv?.approved && srv.isAdmin && (
              <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">🛟 Kit de secours</p>
                {!kit && recStatus && (!recStatus.configured || !recStatus.upToDate) && (
                  <p className="text-sm border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 rounded p-3">
                    {recStatus.configured ? "⚠ Ton kit de secours n'est plus à jour (la clé du foyer a changé). Crée une nouvelle phrase."
                      : "⚠ Sans kit de secours, si tu perds tous tes appareils en même temps, le foyer est perdu : le serveur ne peut pas le lire. Une phrase de 12 mots, notée sur papier, suffit à tout retrouver."}
                  </p>
                )}
                {!kit && recStatus?.configured && recStatus.upToDate && (
                  <p className="text-sm text-slate-700 dark:text-slate-200">✅ Kit de secours actif et à jour (le {new Date(recStatus.updatedAt).toLocaleDateString("fr-FR")}). Garde ta feuille de 12 mots en lieu sûr.</p>
                )}
                {!kit && (
                  <div className="flex flex-wrap gap-2">
                    <button onClick={startKit} disabled={busy} className={recStatus?.configured && recStatus.upToDate ? btnAlt : btnMain}>
                      {recStatus?.configured ? "🔁 Nouvelle phrase de secours" : "🛟 Créer le kit de secours"}
                    </button>
                    {recStatus?.configured && <button onClick={disableKit} disabled={busy} className={btnAlt}>Désactiver</button>}
                  </div>
                )}
                {kit?.step === "show" && (
                  <div className="border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 rounded p-3 space-y-3">
                    <p className="text-sm text-amber-900 dark:text-amber-100">
                      Note ces <strong>12 mots dans l'ordre</strong>, sur papier ou dans ton gestionnaire de mots de passe (Bitwarden). Ils ouvrent TOUT le foyer : ne les photographie pas, ne les envoie à personne.
                    </p>
                    <ol className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 font-mono text-base text-slate-800 dark:text-slate-100">
                      {kit.words.map((w, n) => <li key={n}><span className="text-slate-500 dark:text-slate-400 text-sm">{n + 1}.</span> {w}</li>)}
                    </ol>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={printKit} className={btnAlt}>🖨 Imprimer</button>
                      <button onClick={() => setKit(k => ({...k, step: "check"}))} className={btnMain}>J'ai noté les 12 mots →</button>
                      <button onClick={() => setKit(null)} className={btnAlt}>Annuler</button>
                    </div>
                  </div>
                )}
                {kit?.step === "check" && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded p-3 space-y-2">
                    <p className="text-sm text-slate-700 dark:text-slate-200">Vérification : recopie deux mots depuis ta feuille.</p>
                    <div className="flex flex-wrap gap-2">
                      {kit.ask.map((n, x) => (
                        <label key={n} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">Mot n° {n + 1}
                          <input value={kit.a[x]} onChange={e => { const v = e.target.value; setKit(k => ({...k, a: k.a.map((y, z) => z === x ? v : y)})); }}
                            autoCapitalize="off" autoComplete="off" spellCheck={false}
                            className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 w-36" />
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={activateKit} disabled={busy || !kit.a[0].trim() || !kit.a[1].trim()} className={btnMain}>🛟 Activer le kit</button>
                      <button onClick={() => setKit(k => ({...k, step: "show"}))} className={btnAlt}>← Revoir les mots</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {devices && (
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">{devices.list.length} / {devices.max} appareils</p>
                <ul className="space-y-1">
                  {devices.list.map(d => (
                    <li key={d.deviceId} className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-3 py-2">
                      <span className="text-sm text-slate-700 dark:text-slate-200">
                        {d.label}{d.deviceId === srv?.deviceId ? " (cet appareil)" : ""}{d.isAdmin ? " · admin" : ""}
                        {!d.approved && <strong className="text-amber-800 dark:text-amber-200"> · en attente</strong>}
                      </span>
                      {srv?.isAdmin && d.deviceId !== srv.deviceId && (
                        <span className="flex gap-2">
                          {!d.approved && <button onClick={() => approveDevice(d.deviceId)} disabled={busy} className={btnMain}>Approuver</button>}
                          {d.approved && <button onClick={() => setDeviceAdmin(d.deviceId, !d.isAdmin)} disabled={busy} className={btnAlt}>{d.isAdmin ? "Retirer admin" : "Rendre admin"}</button>}
                          <button onClick={() => removeDevice(d.deviceId)} disabled={busy} className={btnAlt}>Retirer</button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {meta?.hid && hasKey === false && (
        <div className="border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950 rounded p-3 space-y-2 mb-4">
          <p className="text-sm text-amber-900 dark:text-amber-100">
            Ces données viennent d'un foyer partagé, mais la clé de ce foyer n'est pas sur cet appareil.
            Si un autre appareil de ton foyer est déjà synchronisé ici, utilise plutôt « Rejoindre un foyer existant » ci-dessous.
          </p>
          {/* V2.169.2 — Données importées (code de transfert, export) depuis un foyer partagé
              d'une autre adresse (ex. serveur maison) : la clé n'a pas suivi, on repart d'un
              nouveau foyer avec ces données. L'ancien foyer n'est pas touché. */}
          <p className="text-sm text-amber-900 dark:text-amber-100">
            Ton ancien foyer partagé était ailleurs (serveur maison, ancienne adresse) ? Crée un <strong>nouveau</strong> foyer partagé avec ces données. Qui est l'administrateur ?
          </p>
          <select value={founderId ?? ""} onChange={e => setFounderId(Number(e.target.value))}
            className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm">
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div><button onClick={async () => { if (await askConfirm("Créer un nouveau foyer partagé avec les données de cet appareil ?\n\nLes autres appareils devront le rejoindre en scannant le nouveau QR code.", {ok: "Créer le foyer"})) createFoyer(); }}
            disabled={busy} className={btnMain}>🔑 Créer un nouveau foyer partagé</button></div>
        </div>
      )}

      {!meta?.hid && !join && orphanHids.length > 0 && (
        <div className="border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950 rounded p-3 space-y-2 mb-4">
          <p className="text-sm text-sky-900 dark:text-sky-100">
            🔗 Cet appareil faisait partie d'un foyer partagé (sa clé est toujours là), mais le lien a été perdu, par exemple après l'import d'une sauvegarde.
          </p>
          <button onClick={() => reconnectFoyer(orphanHids[0])} disabled={busy} className={btnMain}>🔗 Reconnecter le foyer partagé</button>
        </div>
      )}

      {!meta?.hid && !join && (
        <div className="space-y-2 mb-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Créer la clé du foyer sur l'appareil principal. Qui est l'administrateur (gère membres et allergies) ?
          </p>
          <select value={founderId ?? ""} onChange={e => setFounderId(Number(e.target.value))}
            className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm">
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div><button onClick={createFoyer} className={btnMain}>🔑 Créer le foyer partagé</button></div>
        </div>
      )}

      <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
        {!join && !scanning && (
          <>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Rejoindre un foyer existant</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => { setScanning(true); setMsg(null); }} className={btnAlt}>📷 Scanner le QR code</button>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <input value={codeInput} onChange={e => setCodeInput(e.target.value)} placeholder="ou saisis le code d'invitation"
                autoCapitalize="characters" autoComplete="off" spellCheck={false}
                className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm font-mono flex-1" />
              <button onClick={onCode} disabled={!codeInput.trim()} className={btnAlt}>Valider le code</button>
            </div>
            {!srv?.approved && <div className="pt-2">
              {!recOpen ? (
                <button onClick={() => { setRecOpen(true); setMsg(null); }} className="text-sm text-emerald-700 dark:text-emerald-300 underline">
                  🛟 Tous tes appareils sont perdus ? Récupérer avec la phrase de secours
                </button>
              ) : (
                <div className="border border-slate-200 dark:border-slate-700 rounded p-3 space-y-2">
                  <p className="text-sm text-slate-700 dark:text-slate-200">Saisis les <strong>12 mots</strong> de ta phrase de secours, dans l'ordre (les accents et majuscules ne comptent pas ; les 4 premières lettres de chaque mot suffisent).</p>
                  <textarea value={recInput} onChange={e => setRecInput(e.target.value)} rows={3}
                    autoCapitalize="off" autoComplete="off" spellCheck={false} placeholder="mot1 mot2 mot3 …"
                    className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm font-mono w-full" />
                  <div className="flex flex-wrap gap-2 items-center">
                    <input value={labelInput} onChange={e => setLabelInput(e.target.value)} placeholder="Nom de cet appareil"
                      className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm flex-1" />
                    <button onClick={recoverFoyer} disabled={busy || !recInput.trim()} className={btnMain}>🛟 Récupérer le foyer</button>
                    <button onClick={() => { setRecOpen(false); setRecInput(""); }} className={btnAlt}>Annuler</button>
                  </div>
                </div>
              )}
            </div>}
          </>
        )}
        {scanning && <QrScanner onResult={onScan} onCancel={() => setScanning(false)} />}
        {join?.step === "file" && (
          <div className="space-y-2">
            <p className="text-sm text-emerald-800 dark:text-emerald-200">✅ Clé du foyer reçue. Récupère maintenant le foyer :</p>
            <div className="flex flex-wrap gap-2 items-center">
              <input value={labelInput} onChange={e => setLabelInput(e.target.value)} placeholder="Nom de cet appareil"
                className="border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1.5 text-sm flex-1" />
              <button onClick={requestServerJoin} disabled={busy} className={btnMain}>☁ Demander à rejoindre le foyer</button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">ou, en secours, avec le fichier foyer chiffré (foyer-mijoterie-….json) :</p>
            <label className={`${btnAlt} cursor-pointer inline-flex items-center`}>
              📂 Choisir le fichier foyer
              <input type="file" accept={jsonFileAccept()} onChange={onFoyerFile} className="sr-only" />
            </label>
            <div><button onClick={cancelJoin} className={btnAlt}>Annuler</button></div>
          </div>
        )}
        {join?.step === "pending" && (
          <div className="space-y-2">
            <p className="text-sm text-amber-800 dark:text-amber-200">
              ⏳ Demande envoyée. Sur l'appareil administrateur : 🏠 Foyer partagé → 📱 Appareils → <strong>Approuver</strong>. Cette page se met à jour toute seule.
            </p>
            <div><button onClick={cancelJoin} className={btnAlt}>Annuler</button></div>
          </div>
        )}
        {join?.step === "who" && (
          <div className="space-y-2">
            <p className="text-sm text-slate-700 dark:text-slate-200">
              Foyer déchiffré : <strong>{join.house.members.length} membre(s)</strong>, {Object.keys(join.house.menus || {}).length} semaine(s) de menus
              {join.sealedAt ? ` (fichier du ${join.sealedAt.slice(0, 10)})` : ""}.
              ⚠ Il remplacera sur cet appareil la version actuelle de ce foyer (une copie de secours est faite avant).
            </p>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Qui es-tu ?</p>
            <div className="flex flex-wrap gap-2">
              {join.house.members.map(m => (
                <button key={m.id} onClick={() => confirmJoin(m.id, "personal")} className={btnMain}>{m.name}</button>
              ))}
              <button onClick={() => confirmJoin(null, "shared")} className={btnAlt}>👪 Appareil partagé (famille)</button>
            </div>
            <div><button onClick={cancelJoin} className={btnAlt}>Annuler</button></div>
          </div>
        )}
      </div>

      {msg && (
        <div className={`mt-3 text-sm rounded px-3 py-2 border ${msg.type === "err" ? "bg-red-50 dark:bg-red-950 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200" : "bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"}`}>
          {msg.txt}
        </div>
      )}
    </div>
  );
}


// AppLoader (V2.11.0) : entoure App pour gérer le chargement async (déchiffrement
// au démarrage). Trois phases : "loading" → "ready" → App, ou "recovery" si la
// clé maître est absente alors qu'un blob chiffré existe.
function AppLoader() {
  const [phase, setPhase] = useState("loading"); // "loading" | "ready" | "recovery" | "too_new"
  const [initialState, setInitialState] = useState(null);

  useEffect(() => {
    loadState()
      .then(s => { setInitialState(s); setPhase("ready"); })
      .catch(e => {
        if (e?.code === "SCHEMA_TOO_NEW") {
          // V3.0 Phase 0.7 (B3) — données plus récentes que ce build : on NE
          // monte PAS <App> → aucun saveState possible → zéro écrasement.
          console.warn("[AppLoader] Données d'un schéma plus récent, lecture seule");
          setPhase("too_new");
        } else if (e?.code === "CRYPTO_KEY_MISSING") {
          console.warn("[AppLoader] Clé absente, écran de récupération");
          setPhase("recovery");
        } else {
          console.error("[AppLoader] Échec du chargement :", e);
          setPhase("recovery"); // fallback générique : on propose les mêmes options
        }
      });
  }, []);

  if (phase === "too_new") {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-50 dark:bg-slate-800 p-6">
        <div className="max-w-md text-center bg-white dark:bg-slate-900 rounded-xl shadow p-6 border border-slate-200 dark:border-slate-700">
          <div className="text-4xl mb-3">🆕</div>
          <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Données plus récentes détectées</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-4">
            Un de tes appareils a déjà une version plus récente de l'application.
            Pour éviter d'abîmer tes données, cette version ne les modifiera pas.
            Recharge pour récupérer la dernière version.
          </p>
          <button onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold">
            Recharger
          </button>
        </div>
      </div>
    );
  }
  if (phase === "loading") {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-50 dark:bg-slate-800">
        <div className="text-center">
          <div className="text-3xl mb-3">🥗</div>
          <div className="text-slate-600 dark:text-slate-300 text-sm">Chargement…</div>
        </div>
      </div>
    );
  }
  if (phase === "recovery") {
    return <RecoveryView onResolved={() => window.location.reload()} />;
  }
  return <App initialState={initialState} />;
}

// RecoveryView (V2.11.0) : affiché si on a un blob chiffré dans localStorage
// mais plus de clé en IndexedDB (cas rare : nettoyage navigateur, ITP Safari
// sur PWA inutilisée pendant ≥7 jours, réinstallation). Deux chemins propres.
function RecoveryView({onResolved}) {
  const fileInputRef = useRef(null);
  const [status, setStatus] = useState(null); // {type, msg}

  const onFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus({type:"info", msg:"Lecture du fichier…"});
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      // V2.14.3 : on accepte plusieurs formes
      //  - export standard : { schema: "menu-ig-bas-export", data: { schema: 2, households, ... } }
      //  - V2 brut : { schema: 2, households, ... }
      //  Les exports chiffrés (data.encrypted) ne sont PAS récupérables ici car
      //  on n'a justement pas la clé d'origine — on tombe en erreur explicite.
      let v2 = null;
      if (data?.schema === "menu-ig-bas-export" && data?.data?.schema === 2 && data?.data?.households) {
        v2 = data.data;
      } else if (data?.schema === 2 && data?.households) {
        v2 = data;
      } else if (data?.schema === "menu-ig-bas-export" && data?.data?.encrypted) {
        setStatus({type:"error", msg:"Cet export est chiffré et nécessite la clé d'origine, qui a disparu. Utilise un export plus ancien (non chiffré) si tu en as un."});
        return;
      }
      if (!v2) {
        setStatus({type:"error", msg:"Format de fichier non reconnu (besoin d'un export La Mijoterie, format V2 en clair)"});
        return;
      }
      // Re-chiffre avec la nouvelle clé locale (qui sera générée par cryptoStore.encrypt).
      const envelope = await cryptoStore.encrypt(JSON.stringify(v2));
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(envelope));
      setStatus({type:"success", msg:"Import réussi, rechargement…"});
      setTimeout(onResolved, 800);
    } catch (e) {
      console.error("[Recovery] Import échoué :", e);
      setStatus({type:"error", msg: "Import échoué : " + (e.message || "fichier invalide")});
    }
  };

  const onReset = async () => {
    if (!(await askConfirm("Tout effacer définitivement ?\n\nToutes tes données locales seront perdues.", {ok: "Tout effacer", danger: true}))) return;
    try {
      localStorage.removeItem(STORAGE_KEY_V2);
      localStorage.removeItem(STORAGE_KEY_V1);
      await cryptoStore.deleteKey();
      onResolved();
    } catch (e) {
      console.error("[Recovery] Reset échoué :", e);
      setStatus({type:"error", msg:"Reset échoué : " + (e.message || "erreur inconnue")});
    }
  };

  return (
    <Modal className="bg-slate-900/80 backdrop-blur-sm items-center justify-center p-4 overflow-auto">
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-xl w-full p-6 my-8">
        <h2 className="text-xl font-bold text-amber-700 dark:text-amber-300 mb-2">🔓 Données chiffrées sans clé</h2>
        <p className="text-sm text-slate-700 dark:text-slate-200 mb-3">
          Tes données sont présentes dans le navigateur mais <strong>la clé de chiffrement
          n'est plus accessible</strong>. Elles ne peuvent donc pas être lues.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
          Cela arrive typiquement après un nettoyage de stockage du navigateur, ou sur Safari iOS
          si l'app n'a pas été ouverte pendant plusieurs jours (politique ITP). Deux options :
        </p>

        <div className="space-y-3">
          <div className="border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950 rounded p-3">
            <div className="font-semibold text-emerald-900 dark:text-emerald-100 mb-2">📥 Restaurer depuis un fichier de sauvegarde</div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">
              Si tu as un fichier <code>mijoterie-export-*.json</code> (ou <code>menu-ig-bas-export-*.json</code>) récent, sélectionne-le.
              Tes données seront re-chiffrées avec une nouvelle clé locale.
            </p>
            <input ref={fileInputRef} type="file" accept=".json,application/json"
              onChange={onFileSelected} className="hidden" />
            <button onClick={() => fileInputRef.current?.click()}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded">
              Choisir un fichier JSON…
            </button>
          </div>

          <div className="border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 rounded p-3">
            <div className="font-semibold text-red-900 dark:text-red-100 mb-2">🗑 Tout réinitialiser</div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">
              Si tu n'as pas de backup, tu peux repartir à zéro. Toutes les données chiffrées
              seront supprimées définitivement.
            </p>
            <button onClick={onReset}
              className="bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-4 py-2 rounded">
              Tout effacer et recommencer
            </button>
          </div>
        </div>

        {status && (
          <div className={`mt-4 text-sm rounded px-3 py-2 ${
            status.type === "error" ? "bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200" :
            status.type === "success" ? "bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200" :
            "bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
          }`}>{status.msg}</div>
        )}
      </div>
    </Modal>
  );
}

function App({initialState}) {
  const [state, setState] = useState(initialState);
  const [currentWeek, setCurrentWeek] = useState(() => weekStartOf(new Date(), initialState?.profile?.shoppingDay ?? 1));
  // La carte 💾 Sauvegarde (code de transfert) vit dans « Technique » en UI V3, « Paramètres » sinon.
  const backupView = window.__V3_UI ? "technique" : "settings";
  const [view, setView] = useState(/transfert=/.test(location.hash) ? backupView : (state.onboarded ? "menu" : "setup"));
  const [selectedRecipe, setSelectedRecipe] = useState(null);
  const [printMode, setPrintMode] = useState(null); // null | "menu" | "shopping"

  useEffect(() => { saveState(state); }, [state]);

  // V2.27.0 — Si shoppingDay change, on réaligne currentWeek sur la nouvelle
  // fenêtre 7-jours pour que la vue planning reflète la nouvelle convention.
  useEffect(() => {
    const sd = state.profile?.shoppingDay ?? 1;
    setCurrentWeek(prev => weekStartOf(prev, sd));
  }, [state.profile?.shoppingDay]);

  const update = (updater) => setState(s => ({...s, ...(typeof updater === "function" ? updater(s) : updater)}));
  const updateProfile = (patch) => update(s => ({profile: {...s.profile, ...patch}}));
  // V3.0 Phase 2·L (S5) — synchro automatique avec le serveur maison (labo, inactif sinon).
  useHomeSync(state, update);

  const sd = state.profile?.shoppingDay ?? 1;
  const wk = weekKey(currentWeek, sd);
  // V2.27.0 — Lecture rétrocompat : si pas de menu pour la clé shoppingDay
  // courant, fallback sur l'ancienne clé "lundi" (anciens menus pré-V2.27).
  const wkLegacy = sd !== 1 ? weekKey(currentWeek, 1) : null;
  const legacyMenu = wkLegacy ? state.menus[wkLegacy] : null;
  const currentMenu = state.menus[wk] || legacyMenu || {};
  // V2.80.2 (#65) — Indicateur "menu en mode fallback" pour bandeau d'avertissement
  const isShoppingDayFallback = !state.menus[wk] && !!legacyMenu;

  const regenerate = ({keepLocked = true} = {}) => {
    const days = generateWeek({
      profile: state.profile,
      ratings: state.ratings,
      menus: state.menus,
      weekStart: currentWeek,
      keepLocked,
      favorites: state.favorites || [],
    });
    // V2.116.0 — Les repas déjà marqués « Cuisiné » restent dans l'historique
    // (chronologie réelle) même si la semaine est regénérée.
    update(s => {
      const prev = s.menus[wk] || {};
      const next = {...days};
      DAYS.forEach(d => { if (prev[d]?.cooked && next[d]) next[d] = {...next[d], cooked: prev[d].cooked}; });
      return {menus: {...s.menus, [wk]: next}};
    });
  };
  const regenerateSlot = (day, meal) => {
    const season = getSeason(currentWeek);
    let pool = RECIPES.filter(r =>
      r.type === meal &&
      matchesSeason(r, season, state.profile) &&
      !recipeHasAllergen(r, effectiveAllergies(state.profile, null)) &&
      !recipeHasExcluded(r, effectiveExclusions(state.profile, null)) &&
      recipeRespectsEquipment(r, effectiveEquipment(state.profile)) &&
      recipeRespectsTime(r, effectiveMaxPrep(state.profile, null)) &&
      recipeRespectsSkill(r, state.profile.skillLevel) &&
      getEffectiveRating(state.ratings, r.id, state.profile) >= 3
    );
    // V2.85.0 (#76 L3) — Filtre pré-compé : si ce jour est J-1 ou J0 d'une compé,
    // restreindre au pool isPreCompetitionFriendly (digestion rapide).
    // Best-effort : si le pool filtré est vide, on retombe sur le pool d'origine.
    // V2.177.1 — Sur les vraies dates (la veille peut être dans la semaine d'avant).
    const compP = competitionPhaseAt(makeSlotAt(state.menus, sd), dateOfPlanningDay(currentWeek, day, sd));
    if (competitionNeedsLightMeals(compP)) {
      const filtered = pool.filter(isPreCompetitionFriendly);
      if (filtered.length > 0) pool = filtered;
    }
    // avoid current week for same type
    const used = new Set();
    DAYS.forEach(d => {
      const slot = currentMenu[d] || {};
      if (meal === "lunch" || meal === "dinner") {
        if (slot.lunch && (d !== day || meal !== "lunch")) used.add(slot.lunch);
        if (slot.dinner && (d !== day || meal !== "dinner")) used.add(slot.dinner);
      } else if (meal === "dessert" || meal === "snack") {
        if (slot[meal] && d !== day) used.add(slot[meal]);
      }
    });
    // Cooldown 8 jours : pour dessert/snack, on étend l'évitement aux 7 jours précédents.
    if (meal === "dessert" || meal === "snack") {
      recentMealSlots(state.menus, currentWeek, meal, 7).forEach(id => used.add(id));
    }
    // Anti-staple : si on régénère un lunch (resp. dinner) et qu'il y a déjà un dinner (resp. lunch)
    // ce jour-là, on évite les recettes partageant féculent ou légumineuse.
    if (meal === "lunch" || meal === "dinner") {
      const otherMeal = meal === "lunch" ? "dinner" : "lunch";
      const otherId = currentMenu[day]?.[otherMeal];
      const otherRecipe = otherId ? RECIPES.find(r => r.id === otherId) : null;
      if (otherRecipe) {
        const otherStaples = recipeStaples(otherRecipe);
        if (otherStaples.size > 0) {
          const filtered = pool.filter(r => {
            const ds = recipeStaples(r);
            for (const s of otherStaples) if (ds.has(s)) return false;
            return true;
          });
          if (filtered.length >= 3) pool = filtered;
        }
      }
    }
    const isMain = (meal === "lunch" || meal === "dinner");
    const {set: softAvoid, lastUsedMap} = isMain
      ? recipesUsedRecently(state.menus, currentWeek)
      : {set: new Set(), lastUsedMap: new Map()};
    // V2.67.0 — biais coût aussi sur le remplacement single-slot, calculé
    // sur le seul pool de ce slot (pas tout le catalogue actif comme dans
    // generateWeek, suffisant ici).
    const slotCostBias = (() => {
      const target = state.profile?.budgetWeekly;
      if (!target || target <= 0 || pool.length === 0) return 0;
      const meanCost = pool.reduce((s, r) => s + recipeEffectiveCost(r), 0) / pool.length;
      const slotsPerWeek = getAllActiveSlots(state.profile).length * 7;
      const foyerMult = totalEquivalents(state.profile);
      const projectedCost = meanCost * foyerMult * slotsPerWeek;
      const ratio = projectedCost / target;
      if (ratio <= 1.1) return 0;
      return Math.min(1.5, (ratio - 1.1) * 1.5);
    })();
    // V2.99.x — Garde-fou anti-jumeaux : éviter un plat trop similaire à un
    // autre repas DÉJÀ présent ce jour-là (hors la case qu'on régénère).
    const placedSameDay = ["breakfast","lunch","dinner","snack","dessert"]
      .filter(m => m !== meal)
      .map(m => currentMenu[day]?.[m]).filter(Boolean)
      .map(id => RECIPES.find(r => r.id === id)).filter(Boolean);
    const picked = pickFromPool(pool, {hardAvoid: used, softAvoid, lastUsedMap, ratings: state.ratings, profile: state.profile, favorites: state.favorites || [], costBias: slotCostBias, day, avoidSimilarTo: placedSameDay,
      // V2.110.0 — pas de 2ᵉ tiramisu de la semaine via « Échanger » non plus.
      familySaturated: makeDishFamilyGuard(placedRecipesOfWeek(currentMenu, {day, meal}), dishFamilyQuotas({[meal]: pool}, state.profile))});
    if (picked) {
      update(s => ({menus: {...s.menus, [wk]: {...s.menus[wk], [day]: {...(s.menus[wk]?.[day]||{}), [meal]: picked.id}}}}));
    }
  };
  const toggleLock = (day, meal) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const locked = {...(daySlot.locked||{})};
      locked[meal] = !locked[meal];
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...daySlot, locked}}}};
    });
  };
  const replaceSlot = (day, meal, recipeId) => {
    update(s => ({
      menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...(s.menus[wk]?.[day]||{}), [meal]: recipeId}}},
    }));
  };
  // V2.52.0 (issue #24) — Mise à jour d'un champ du journal bien-être
  // pour la semaine courante. Le journal est stocké dans state.journal
  // (au niveau du household, pas du menu) avec la même clé que les menus.
  const setJournalField = (field, value) => {
    update(s => {
      const cur = (s.journal && s.journal[wk]) || {};
      const next = {...cur, [field]: value, updatedAt: new Date().toISOString()};
      return {journal: {...(s.journal || {}), [wk]: next}};
    });
  };

  // V2.47.0 (issue #12) — Toggle batch cooking au niveau de la semaine
  // courante. Override la préférence globale du foyer pour cette semaine.
  // Le booléen est stocké dans menus[wk].batchCookingActive (clé spéciale,
  // ignorée par l'itération DAYS).
  const toggleBatchActiveForWeek = () => {
    update(s => {
      const wkObj = s.menus[wk] || {};
      const cur = typeof wkObj.batchCookingActive === "boolean"
        ? wkObj.batchCookingActive
        : !!s.profile.batchCookingEnabled;
      return {menus: {...s.menus, [wk]: {...wkObj, batchCookingActive: !cur}}};
    });
  };
  const rateRecipe = (rid, score, memberId) => {
    // V2.29.0 — si memberId fourni, écrit ratings[rid][memberId] (par membre).
    // Sinon, ancien comportement (note globale, écrase tout).
    // V2.134.0 — score null = retirer la note (du membre ; ou toute la note
    // si elle est encore à l'ancien format global). La clé est SUPPRIMÉE (pas
    // mise à null) : la fusion du foyer partagé propage bien la suppression.
    update(s => {
      if (score == null) {
        const cur = s.ratings[rid];
        if (cur == null) return {ratings: s.ratings};
        const next = {...s.ratings};
        if (memberId == null || typeof cur !== "object") { delete next[rid]; return {ratings: next}; }
        const m = {...cur}; delete m[memberId];
        if (Object.keys(m).length) next[rid] = m; else delete next[rid];
        return {ratings: next};
      }
      if (memberId == null) {
        return {ratings: {...s.ratings, [rid]: score}};
      }
      const current = s.ratings[rid];
      const baseObj = (current && typeof current === "object") ? current : {};
      return {ratings: {...s.ratings, [rid]: {...baseObj, [memberId]: score}}};
    });
  };
  // S6 — Foyer partagé : qui note ? Appareil perso → sa propre ligne (l'admin
  // peut noter pour tous, ex. un jeune enfant). Appareil partagé → toucher la
  // ligne d'un membre le sélectionne (PIN s'il en a un) pendant 2 min.
  const canRateFor = memberId => {
    const c = actorContext(state);
    return !c.shared || c.deviceMode === "shared" || c.canAdmin || c.actorId === memberId;
  };
  const rateAs = async (rid, score, memberId) => {
    const c = actorContext(state);
    if (c.shared && c.deviceMode === "shared") {
      if (c.canAdmin && c.actorId !== memberId) { rateRecipe(rid, score, memberId); return; }
      if (!(await activateMember((state.profile.members || []).find(m => m.id === memberId)))) return;
    } else if (!canRateFor(memberId)) return;
    rateRecipe(rid, score, memberId);
  };
  const toggleCooked = (day, meal, recipeId) => {
    const by = actorContext(state).actorId; // S6 — qui a cuisiné (foyer partagé)
    const key = cookedKey(meal, recipeId);
    update(s => {
      const dayObj = s.menus[wk]?.[day] || {};
      const cooked = {...(dayObj.cooked || {})};
      if (cooked[key]) delete cooked[key];
      else cooked[key] = {at: new Date().toISOString(), ...(by != null ? {by} : {})};
      return {menus: {...s.menus, [wk]: {...(s.menus[wk] || {}), [day]: {...dayObj, cooked}}}};
    });
  };
  const togglePantry = (key) => {
    update(s => ({pantryChecks: {...s.pantryChecks, [wk]: {...(s.pantryChecks[wk]||{}), [key]: !s.pantryChecks[wk]?.[key]}}}));
  };
  // V2.99.81 (#97) — Ajouts manuels de la liste de courses (texte libre par
  // semaine). Écrit state.manualItems[wk] ; persiste comme le reste (chiffré,
  // 100% local). Apparaît dans l'écran ET dans le PDF/impression.
  const setManualItems = (text) => {
    update(s => ({manualItems: {...s.manualItems, [wk]: text}}));
  };
  // Présence par repas : ids = null → reset (tous présents), sinon liste d'ids
  const setAttendance = (day, meal, ids) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const prevAtt = daySlot.attendance || {};
      const nextAtt = {...prevAtt};
      if (ids == null) delete nextAtt[meal];
      else nextAtt[meal] = ids;
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...daySlot, attendance: nextAtt}}}};
    });
  };
  // V2.75.0 (issue #79 Module Réception) — Set invités ponctuels d'un slot.
  // guests : tableau [{type, count}, ...] (vide/null = retire les invités)
  // note : texte libre optionnel (max 50 chars, voir GuestEditorDialog)
  const setSlotGuests = (day, meal, guests, note) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const prevGuests = daySlot.guests || {};
      const prevNotes = daySlot.guestNote || {};
      const nextGuests = {...prevGuests};
      const nextNotes = {...prevNotes};
      const validGuests = Array.isArray(guests) ? guests.filter(g => g.count > 0) : [];
      if (validGuests.length === 0) {
        delete nextGuests[meal];
        delete nextNotes[meal];
      } else {
        nextGuests[meal] = validGuests;
        if (note && note.trim()) nextNotes[meal] = note.trim().slice(0, 50);
        else delete nextNotes[meal];
      }
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...daySlot, guests: nextGuests, guestNote: nextNotes}}}};
    });
  };

  // V2.76.0 (issue #80 Module Réception) — Apéro sec / dînatoire.
  // Génère N recettes dans le pool apero-sec ou apero-dinatoire, en respectant
  // saisonnalité, allergies, anti-récurrence (recently used) et cuisines préférées.
  // mode === "dinatoire" : supprime aussi slot.dinner (remplacé par l'apéro).
  const pickAperoRecipes = (mode, count, day) => {
    const profile = state.profile;
    const season = getSeason(currentWeek);
    const tag = mode === "dinatoire" ? "apero-dinatoire" : "apero-sec";
    const pool = RECIPES.filter(r =>
      (r.tags || []).includes(tag) &&
      matchesSeason(r, season, profile) &&
      !recipeHasAllergen(r, effectiveAllergies(profile, null)) &&
      !recipeHasExcluded(r, effectiveExclusions(profile, null))
    );
    if (pool.length === 0) return [];
    const {set: softAvoid, lastUsedMap} = recipesUsedRecently(state.menus, currentWeek);
    const hardAvoid = new Set();
    const picked = [];
    const maxN = Math.min(count, pool.length);
    for (let i = 0; i < maxN; i++) {
      const r = pickFromPool(pool, {hardAvoid, softAvoid, lastUsedMap, profile, ratings: state.ratings, favorites: state.favorites, day});
      if (!r) break;
      picked.push(r.id);
      hardAvoid.add(r.id);
    }
    return picked;
  };
  const setSlotApero = (day, mode, meal, guests, note) => {
    if (!isAperoMode(mode)) return;
    const targetMeal = (meal === "lunch" || meal === "dinner") ? meal : "dinner";
    // V2.77.4 — Conflit avec mode fête : refuser si meal cible déjà festif
    const wkSlots = state.menus[wk] || {};
    const daySlotPre = wkSlots[day] || {};
    if (slotFeastMeal && slotFeastMeal(daySlotPre) === targetMeal) {
      alert(`Le ${targetMeal === "lunch" ? "déjeuner" : "dîner"} de ce jour est en mode fête. Désactivez-le d'abord (bouton 🍾) pour ajouter un apéro à sa place.`);
      return;
    }
    const count = APERO_DEFAULT_COUNT[mode] || 4;
    const recipeIds = pickAperoRecipes(mode, count, day);
    if (recipeIds.length === 0) {
      alert(`Pool apéro ${mode} vide pour cette saison/profil. Ajoutez des recettes ou élargissez vos préférences.`);
      return;
    }
    const validGuests = Array.isArray(guests) ? guests.filter(g => g.count > 0) : [];
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const apero = {
        meal: targetMeal,
        mode,
        recipeIds,
        guests: validGuests,
        note: (note || "").trim().slice(0, 50),
      };
      const nextSlot = {...daySlot, apero};
      // V2.77.4 — Apéro dînatoire/déjeunatoire : supprime le meal hôte (remplacé)
      if (mode === "dinatoire") delete nextSlot[targetMeal];
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: nextSlot}}};
    });
  };
  const clearSlotApero = (day) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const nextSlot = {...daySlot};
      delete nextSlot.apero;
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: nextSlot}}};
    });
  };
  const regenerateSlotApero = (day) => {
    const daySlot = state.menus[wk]?.[day] || {};
    const apero = daySlot.apero;
    if (!apero) return;
    const count = apero.recipeIds.length || APERO_DEFAULT_COUNT[apero.mode];
    const newIds = pickAperoRecipes(apero.mode, count, day);
    if (newIds.length === 0) return;
    update(s => {
      const slot = s.menus[wk]?.[day] || {};
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...slot, apero: {...slot.apero, recipeIds: newIds}}}}};
    });
  };

  // V2.77.0 → V2.78.x (issue #81 V2) — Mode fête structuré entrée+plat+dessert.
  // pickFeastPart(kind, hostMeal, excludeIds) : pioche dans le pool festif
  //   - kind = "entry"   → r.type === "snack"            (entrée légère festive)
  //   - kind = "main"    → r.type === hostMeal (lunch|dinner) (plat festif)
  //   - kind = "dessert" → r.type === "dessert"          (dessert festif)
  // Filtres saison/allergies/exclusions/cuisines préférées appliqués.
  // excludeIds : ids déjà piochés pour ce slot (évite de tirer la même
  // recette en entrée ET en plat par exemple, peu probable mais propre).
  const pickFeastPart = (kind, hostMeal, excludeIds = new Set()) => {
    const profile = state.profile;
    const season = getSeason(currentWeek);
    const typeFilter = kind === "entry" ? "snack"
                     : kind === "dessert" ? "dessert"
                     : hostMeal; // "main" → lunch ou dinner
    const pool = RECIPES.filter(r =>
      (r.tags || []).includes("festif") &&
      r.type === typeFilter &&
      !excludeIds.has(r.id) &&
      matchesSeason(r, season, profile) &&
      !recipeHasAllergen(r, effectiveAllergies(profile, null)) &&
      !recipeHasExcluded(r, effectiveExclusions(profile, null))
    );
    if (pool.length === 0) return null;
    const {set: softAvoid, lastUsedMap} = recipesUsedRecently(state.menus, currentWeek);
    return pickFromPool(pool, {hardAvoid: excludeIds, softAvoid, lastUsedMap, profile, ratings: state.ratings, favorites: state.favorites});
  };
  // V2.77.0 legacy — conservé pour compat appels existants (kind="main")
  const pickFeastMeal = (meal) => pickFeastPart("main", meal);
  // V2.77.2 — Reproduit la logique cœur de regenerateSlot pour pioche standard,
  // utilisé par disableSlotFeast pour revenir à un meal non-festif après
  // désactivation du mode fête (sinon le slot garde la recette festive piochée).
  const pickStandardMeal = (day, meal, excludeId = null) => {
    const profile = state.profile;
    const season = getSeason(currentWeek);
    // V2.92.0 (issue #10) — filtres "durs" qui ne peuvent JAMAIS être relâchés.
    // Allergies = sécurité médicale, équipement/temps/compétence = pratique,
    // saison = cohérence, rating ≥ 3 = qualité. Le seul filtre relâchable
    // est `exclusions` (préférence ≠ allergie médicale, cf. effectiveExclusions).
    const passHardFilters = (r) =>
      r.type === meal &&
      matchesSeason(r, season, profile) &&
      !recipeHasAllergen(r, effectiveAllergies(profile, null)) &&
      recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
      recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
      recipeRespectsSkill(r, profile.skillLevel) &&
      getEffectiveRating(state.ratings, r.id, profile) >= 3 &&
      r.id !== excludeId;
    const exclusions = effectiveExclusions(profile, null);
    let pool = RECIPES.filter(r => passHardFilters(r) && !recipeHasExcluded(r, exclusions));
    // Fallback issue #10 : si <3 recettes éligibles après application des
    // exclusions, on relâche les exclusions (filtres durs restent en place).
    // La recette pioché aura recipeExclusionConflicts() non-vide → badge ⚠
    // sur la slot + bannière de tête expliquant la situation à l'utilisateur.
    if (pool.length < 3) {
      const fallbackPool = RECIPES.filter(passHardFilters);
      if (fallbackPool.length > pool.length) pool = fallbackPool;
    }
    if (pool.length === 0) return null;
    const usedThisWeek = new Set();
    DAYS.forEach(d => {
      const slot = state.menus[wk]?.[d] || {};
      if (slot.lunch && (d !== day || meal !== "lunch")) usedThisWeek.add(slot.lunch);
      if (slot.dinner && (d !== day || meal !== "dinner")) usedThisWeek.add(slot.dinner);
    });
    const {set: softAvoid, lastUsedMap} = recipesUsedRecently(state.menus, currentWeek);
    return pickFromPool(pool, {hardAvoid: usedThisWeek, softAvoid, lastUsedMap, profile, ratings: state.ratings, favorites: state.favorites, mealType: meal, day});
  };
  // V2.78.x (issue #81 V2) — Activation mode fête structuré.
  // params : day, meal (lunch|dinner), services (2|3), optionnel guests/note.
  // Pioche :
  //   - 1 plat principal (type === meal, tag festif)
  //   - 1 dessert (type === dessert, tag festif)
  //   - 1 entrée si services === 3 (type === snack, tag festif)
  // Stocke slot.feast = {meal, services, entryId, mainId, dessertId}.
  // Le slot[meal] standard est supprimé (remplacé par le plat festif).
  const enableSlotFeast = async (day, meal, services = 3, guestsArr = [], note = "") => {
    if (meal !== "lunch" && meal !== "dinner") return;
    if (services !== 2 && services !== 3) services = 3;
    const wkSlots = state.menus[wk] || {};
    const dayPre = wkSlots[day] || {};
    // Un seul slot festif par jour : si l'autre meal est déjà festif, refus
    const existingFeastMeal = slotFeastMeal(dayPre);
    if (existingFeastMeal && existingFeastMeal !== meal) {
      alert(`${existingFeastMeal === "lunch" ? "Le déjeuner" : "Le dîner"} de ce jour est déjà en mode fête. Désactivez-le d'abord.`);
      return;
    }
    // Refus si apéro dinatoire/déjeunatoire sur le même meal
    if (slotIsAperoDinatoireOnMeal(dayPre, meal)) {
      alert(`Le ${meal === "lunch" ? "déjeuner" : "dîner"} de ce jour est en apéro ${meal === "lunch" ? "déjeunatoire" : "dînatoire"}. Supprimez-le d'abord.`);
      return;
    }
    // Warning si déjà 2+ jours festifs cette semaine
    const feastDays = DAYS.filter(d => slotIsFeast(wkSlots[d])).length;
    if (feastDays >= 2 && !slotIsFeast(dayPre)) {
      if (!(await askConfirm(`Déjà ${feastDays} jour${feastDays > 1 ? "s" : ""} festif${feastDays > 1 ? "s" : ""} cette semaine. Continuer quand même ?\n\nLa science recommande max 2/semaine pour la tolérance glycémique.`, {ok: "Continuer"}))) return;
    }
    // Pioche les 3 (ou 2) recettes en évitant les doublons
    const picked = new Set();
    const mainRec = pickFeastPart("main", meal, picked);
    if (!mainRec) { alert(`Pool festif vide pour ${meal === "lunch" ? "déjeuner" : "dîner"}.`); return; }
    picked.add(mainRec.id);
    const dessertRec = pickFeastPart("dessert", meal, picked);
    if (!dessertRec) { alert("Pool festif dessert vide pour cette saison."); return; }
    picked.add(dessertRec.id);
    let entryRec = null;
    if (services === 3) {
      entryRec = pickFeastPart("entry", meal, picked);
      if (!entryRec) { alert("Pool festif entrée vide pour cette saison."); return; }
      picked.add(entryRec.id);
    }
    update(s => {
      const slot = s.menus[wk]?.[day] || {};
      const next = {...slot};
      // Remplace le slot[meal] standard (sera lu via slotFeastMain désormais)
      delete next[meal];
      const validGuests = Array.isArray(guestsArr) ? guestsArr.filter(g => g.count > 0) : [];
      next.feast = {
        meal,
        services,
        entryId: entryRec ? entryRec.id : null,
        mainId: mainRec.id,
        dessertId: dessertRec.id,
        guests: validGuests,
        note: (note || "").trim().slice(0, 50),
      };
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: next}}};
    });
  };
  // V2.77.2 / V2.78.x — Désactivation : re-pioche un meal standard à la place
  // du plat festif (sinon le slot resterait vide). Compatible legacy V1
  // (slot.feast === "lunch"|"dinner") : la recette festive piochée à
  // l'activation est remplacée par un meal standard.
  const disableSlotFeast = (day) => {
    const wkSlots = state.menus[wk] || {};
    const daySlot = wkSlots[day] || {};
    const feastMeal = slotFeastMeal(daySlot);
    if (!feastMeal) return;
    const currentMainId = slotFeastMain(daySlot);
    const replacement = pickStandardMeal(day, feastMeal, currentMainId);
    update(s => {
      const slot = s.menus[wk]?.[day] || {};
      const next = {...slot};
      delete next.feast;
      if (replacement) next[feastMeal] = replacement.id;
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: next}}};
    });
  };
  // V2.78.x — Régénération d'une partie du repas festif (entrée, plat, dessert).
  // kind ∈ {"entry","main","dessert"}. Compatible legacy V1 (string) : si
  // appelé en kind="main" sur un slot legacy, on garde le format V1.
  const regenerateFeastPart = (day, kind) => {
    const wkSlots = state.menus[wk] || {};
    const daySlot = wkSlots[day] || {};
    const feastObj = slotFeastObj(daySlot);
    if (!feastObj) return;
    const meal = feastObj.meal;
    // Évite la recette qu'on remplace + les 2 autres déjà piochées
    const exclude = new Set([feastObj.entryId, feastObj.mainId, feastObj.dessertId].filter(Boolean));
    const picked = pickFeastPart(kind, meal, exclude);
    if (!picked) {
      // V2.101.4 — Feedback au lieu d'un no-op silencieux quand le pool festif
      // de cette part est épuisé pour la saison (le 🎲 « ne faisait rien »).
      const lbl = kind === "entry" ? "l'entrée" : kind === "dessert" ? "le dessert" : "le plat";
      alert(`Aucune autre recette festive disponible pour ${lbl} à cette saison.`);
      return;
    }
    update(s => {
      const slot = s.menus[wk]?.[day] || {};
      const cur = typeof slot.feast === "object" ? slot.feast : null;
      const next = {...slot};
      if (cur) {
        // V2.78.x — slot.feast est un objet, on met à jour la partie demandée
        const field = kind === "entry" ? "entryId" : kind === "dessert" ? "dessertId" : "mainId";
        next.feast = {...cur, [field]: picked.id};
      } else {
        // Legacy V1 : seul kind="main" a du sens, on garde le format string
        // mais on stocke le nouvel id dans slot[meal]
        if (kind === "main") next[meal] = picked.id;
      }
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: next}}};
    });
  };
  // Compat appelants V1 (V2.77.x) : redirige vers regenerateFeastPart("main")
  const regenerateFeastMeal = (day, _meal) => regenerateFeastPart(day, "main");
  // V2.101.4 — Remplacement MANUEL d'une part festive (entrée/plat/dessert) :
  // écrit le bon champ de l'objet feast avec la recette choisie dans la liste.
  const replaceFeastPart = (day, kind, id) => {
    update(s => {
      const slot = s.menus[wk]?.[day] || {};
      const cur = typeof slot.feast === "object" ? slot.feast : null;
      if (!cur) return {};
      const field = kind === "entry" ? "entryId" : kind === "dessert" ? "dessertId" : "mainId";
      const next = {...slot, feast: {...cur, [field]: id}};
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: next}}};
    });
  };

  // V2.85.0 (#76 L3) — Module compétition.
  // Stocke un événement compé sur un jour. Phases (J-3 à J+2) calculées
  // à la lecture via competitionPhaseAt() — pas de pré-calcul stocké.
  const setCompetitionEvent = (day, type, durationMin, note) => {
    if (!isCompetitionType(type)) return;
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const event = {
        type,
        durationMin: Math.max(0, Math.min(600, durationMin || 0)),
        note: (note || "").trim().slice(0, 50),
      };
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...daySlot, competitionEvent: event}}}};
    });
  };
  const clearCompetitionEvent = (day) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const next = {...daySlot};
      delete next.competitionEvent;
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: next}}};
    });
  };

  // V2.62.0 (issue #20) — Toggle favori (étoile) sur une recette.
  // Stocké au niveau du foyer (pas par membre, V1).
  const toggleFavorite = (recipeId) => {
    update(s => {
      const cur = Array.isArray(s.favorites) ? s.favorites : [];
      const next = cur.includes(recipeId)
        ? cur.filter(id => id !== recipeId)
        : [...cur, recipeId];
      return {favorites: next};
    });
  };
  // V2.61.0 (issue #88) — Toggle "toute la journée à l'extérieur" pour
  // un jour donné. Fait l'update en 1 seul setState (batch) au lieu de
  // 5 appels setAttendance successifs (1 par slot). Comportement :
  // - Si tous les slots actifs du jour ont déjà attendance===[], on
  //   restaure (delete attendance[meal] = retour à toute la famille)
  // - Sinon, on met attendance===[] sur tous les slots (= externalisé)
  const toggleDayExternal = (day) => {
    update(s => {
      const daySlot = s.menus[wk]?.[day] || {};
      const prevAtt = daySlot.attendance || {};
      const allKeys = getAllActiveSlots(s.profile);
      const isAllExternal = allKeys.every(k => Array.isArray(prevAtt[k]) && prevAtt[k].length === 0);
      const nextAtt = {};
      if (!isAllExternal) {
        // Mettre tous les slots à [] (externalisés)
        allKeys.forEach(k => { nextAtt[k] = []; });
      }
      // Si déjà tous externalisés, on laisse nextAtt vide (= reset à
      // attendance: undefined sur tous les slots = toute la famille)
      return {menus: {...s.menus, [wk]: {...(s.menus[wk]||{}), [day]: {...daySlot, attendance: nextAtt}}}};
    });
  };

  // Print trigger
  // V2.110.2 — La page imprimable reste affichée jusqu'au retour de
  // l'utilisateur (cf. returnAfterPrint : iOS rend la main avant d'imprimer).
  useEffect(() => {
    if (!printMode) return;
    return returnAfterPrint(() => setPrintMode(null));
  }, [printMode]);

  // V2.91.0 (issue #22) — Export PDF dédié via html2pdf.js bundlé localement
  // (906 KB lazy-loaded au 1er clic, mis en cache SW pour les suivants).
  // Le mode "pdf-menu" / "pdf-shopping" rend la même PrintMenuPage /
  // PrintShoppingPage que l'impression, puis capture le DOM en PDF.
  // Fichier daté : menu-2026-05-15.pdf / liste-courses-2026-05-15.pdf.
  const [pdfMode, setPdfMode] = useState(null); // null | "menu" | "shopping"
  const [pdfBusy, setPdfBusy] = useState(false);
  // V2.184.3 — "print" : le PDF sert à imprimer via la feuille de partage (iOS installé).
  const [pdfIntent, setPdfIntent] = useState("save");
  const [printReady, setPrintReady] = useState(null); // File prêt, en attente d'un toucher
  const startPrint = (mode) => {
    if (printViaShare()) { setPrintReady(null); setPdfIntent("print"); setPdfMode(mode); }
    else printFromClick(() => setPrintMode(mode));
  };
  useEffect(() => {
    if (!pdfMode) return;
    let cancelled = false;
    const html = document.documentElement;
    const wasDark = html.classList.contains("dark");
    const generate = async () => {
      setPdfBusy(true);
      // V2.91.0 — force light mode pendant la capture pour que les classes
      // dark: ne s'appliquent pas (sinon le PDF est en sombre, illisible imprimé).
      if (wasDark) html.classList.remove("dark");
      try {
        // Lazy-load html2pdf au 1er usage (cache SW après).
        await loadHtml2Pdf();
        // Attend un tick pour laisser React rendre la PrintMenuPage/PrintShoppingPage
        // et le retrait de .dark se propager dans les styles.
        await new Promise(r => setTimeout(r, 400));
        if (cancelled) return;
        const root = document.querySelector(".print-page");
        if (!root) throw new Error("print-page introuvable");
        const wkDate = currentWeek instanceof Date ? currentWeek : new Date(currentWeek);
        // Date locale (toISOString passait en UTC → la veille en France).
        const wkYmd = `${wkDate.getFullYear()}-${String(wkDate.getMonth() + 1).padStart(2, "0")}-${String(wkDate.getDate()).padStart(2, "0")}`;
        const filename = pdfMode === "menu"
          ? `menu-${wkYmd}.pdf`
          : `liste-courses-${wkYmd}.pdf`;
        // Orientation A4 selon le contenu (menu = paysage, liste = portrait).
        const orientation = pdfMode === "menu" ? "landscape" : "portrait";
        const worker = window.html2pdf().set({
          filename,
          margin: [10, 10, 10, 10],
          image: {type: "jpeg", quality: 0.92},
          html2canvas: pdfCanvasOptions(root),
          jsPDF: {unit: "mm", format: "a4", orientation},
          pagebreak: {mode: ["css", "legacy"]},
        }).from(root);
        if (pdfIntent === "print") {
          const blob = await worker.outputPdf("blob");
          if (cancelled) return;
          const file = new File([blob], filename, {type: "application/pdf"});
          if (!(await sharePdfForPrint(file))) setPrintReady(file);
        } else {
          await worker.save();
        }
      } catch (e) {
        console.error("[pdf] export failed", e);
        alert("Échec de l'export PDF : " + (e.message || "erreur inconnue") + "\nL'impression standard reste disponible.");
      } finally {
        // Restaure le dark mode si initialement actif.
        if (wasDark) html.classList.add("dark");
        if (!cancelled) {
          setPdfBusy(false);
          setPdfMode(null);
          setPdfIntent("save");
        }
      }
    };
    generate();
    return () => { cancelled = true; };
  }, [pdfMode, currentWeek]);

  // Modal de consentement RGPD (V2.11.0) : bloque l'app tant que pas validé.
  // On le rend en plus du reste pour ne pas dérouter l'utilisateur (pas
  // d'écran blanc), mais le z-50 backdrop-blur assure le côté bloquant.
  if (!state.consentedAt) {
    return <ConsentModal onConsent={() => update({consentedAt: new Date().toISOString()})}
      onRestore={() => { window.__OPEN_TRANSFER = "receive"; setView(backupView); update({consentedAt: new Date().toISOString()}); }} />;
  }

  // V2.57.0 (issue #84) — Tour onboarding affiché 1× après le setup initial.
  // Conditions : consent OK + setup terminé (onboarded) + pas encore vu.
  // Re-déclenchable via Settings → bouton "Refaire le tutoriel".
  const showTutorial = state.onboarded && !state.hasSeenTutorial && view !== "setup";
  if (showTutorial) {
    return (
      <OnboardingTour
        onComplete={() => update({hasSeenTutorial: true})}
        onSkip={() => update({hasSeenTutorial: true})}
      />
    );
  }

  if (printMode === "menu") return <><PrintMenuPage weekStart={currentWeek} menu={currentMenu} profile={state.profile} /><PrintReturnHint /></>;
  if (printMode === "shopping") return <><PrintShoppingPage weekStart={currentWeek} menu={currentMenu} profile={state.profile} pantryChecks={state.pantryChecks[wk]||{}} manualItems={state.manualItems[wk]||""} /><PrintReturnHint /></>;

  // V2.91.0 (#22) — Pendant la génération PDF, on rend la même page que
  // l'impression mais sans déclencher window.print(). html2pdf capture le
  // .print-page racine, génère le PDF en arrière-plan, déclenche le
  // téléchargement, puis pdfMode revient à null (effect ci-dessus).
  if (pdfMode === "menu") return (
    <>
      <PrintMenuPage weekStart={currentWeek} menu={currentMenu} profile={state.profile} />
      <PdfGeneratingOverlay label={pdfIntent === "print" ? "Préparation de la page à imprimer…" : undefined} />
    </>
  );
  if (pdfMode === "shopping") return (
    <>
      <PrintShoppingPage weekStart={currentWeek} menu={currentMenu} profile={state.profile} pantryChecks={state.pantryChecks[wk]||{}} manualItems={state.manualItems[wk]||""} />
      <PdfGeneratingOverlay label={pdfIntent === "print" ? "Préparation de la page à imprimer…" : undefined} />
    </>
  );

  return (
    <div className="min-h-screen flex flex-col">
      {window.__V3_UI ? <V3Nav view={view} setView={setView} state={state} onTutorial={() => update({hasSeenTutorial: false})} /> : <TopBar view={view} setView={setView} />}
      {/* V2.164.0 — Planning : pas de plafond 1280 px (7 jours jusqu'à 240 px chacun,
          plafond posé sur MenuView). Les autres vues gardent max-w-7xl. */}
      <main className={`flex-1 container mx-auto px-4 py-6 ${view === "menu" ? "max-w-none" : "max-w-7xl"} ${window.__V3_UI ? "pb-28 md:pb-6 md:pl-64" : ""}`}>
        {/* #apercu-demenagement : aperçu de la bannière ailleurs que sur github.io (tests) */}
        {(location.hostname === "rhomark.github.io" || location.hash === "#apercu-demenagement") && (
          <MovingBanner onTransfer={() => { window.__OPEN_TRANSFER = "send"; setView(backupView); }} />
        )}
        <SyncSecurityAlert />
        {printReady && (
          <div role="status" className="fixed bottom-24 md:bottom-4 z-[70] no-print bg-slate-800 text-white pl-4 pr-2 py-2 rounded-lg shadow-lg text-sm flex items-center gap-2"
               style={{position: "fixed", left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100vw - 32px)"}}>
            <span>La page à imprimer est prête.</span>
            <button onClick={() => { const f = printReady; setPrintReady(null); sharePdfForPrint(f); }}
              className="px-3 py-1.5 rounded-full bg-white text-slate-900 font-semibold whitespace-nowrap">Imprimer…</button>
            <button onClick={() => setPrintReady(null)} aria-label="Annuler l'impression" className="w-8 h-8 text-white/70">✕</button>
          </div>
        )}
        {view === "foyer" && window.__V3_UI && (
          <SettingsView state={state} update={update} updateProfile={updateProfile} section="foyer" />
        )}
        {view === "journal" && window.__V3_UI && (
          <SettingsView state={state} update={update} updateProfile={updateProfile} section="journal"
            journal={{weekKey: wk, currentWeek, setJournalField}} />
        )}
        {view === "technique" && window.__V3_UI && (
          <SettingsView state={state} update={update} updateProfile={updateProfile} section="technique" setView={setView} />
        )}
        {view === "setup" && (
          <SetupView state={state} update={update} updateProfile={updateProfile}
            onDone={() => { update({onboarded:true}); regenerate({keepLocked:false}); setView("menu"); }} />
        )}
        {view === "menu" && <DefaultUiNotice />}
        {view === "menu" && (
          <AllergenNoticeBanner profile={state.profile} onDismiss={() => updateProfile({allergenNotice: null})} onOpen={() => setView(window.__V3_UI ? "foyer" : "settings")} />
        )}
        {view === "menu" && (
          <MenuView
            state={state}
            currentWeek={currentWeek}
            setCurrentWeek={setCurrentWeek}
            currentMenu={currentMenu}
            isShoppingDayFallback={isShoppingDayFallback}
            regenerate={regenerate}
            regenerateSlot={regenerateSlot}
            toggleLock={toggleLock}
            replaceSlot={replaceSlot}
            setAttendance={setAttendance}
            setSlotGuests={setSlotGuests}
            setSlotApero={setSlotApero}
            clearSlotApero={clearSlotApero}
            setCompetitionEvent={setCompetitionEvent}
            clearCompetitionEvent={clearCompetitionEvent}
            regenerateSlotApero={regenerateSlotApero}
            enableSlotFeast={enableSlotFeast}
            disableSlotFeast={disableSlotFeast}
            regenerateFeastMeal={regenerateFeastMeal}
            regenerateFeastPart={regenerateFeastPart}
            replaceFeastPart={replaceFeastPart}
            toggleDayExternal={toggleDayExternal}
            toggleBatchActiveForWeek={toggleBatchActiveForWeek}
            setJournalField={setJournalField}
            onSelectRecipe={(id, opts) => setSelectedRecipe({id, day: opts?.day, meal: opts?.meal})}
            onPrint={() => startPrint("menu")}
            onPdf={() => setPdfMode("menu")}
            pdfBusy={pdfBusy}
            onShopping={() => setView("shopping")}
          />
        )}
        {view === "library" && (
          <LibraryView state={state} onSelectRecipe={(id) => setSelectedRecipe({id})} rateRecipe={rateRecipe} onToggleFavorite={toggleFavorite} />
        )}
        {view === "shopping" && (
          <ShoppingView
            currentWeek={currentWeek}
            currentMenu={currentMenu}
            profile={state.profile}
            pantryChecks={state.pantryChecks[wk]||{}}
            onTogglePantry={togglePantry}
            manualItems={state.manualItems[wk]||""}
            onManualChange={setManualItems}
            onPrint={() => startPrint("shopping")}
            onPdf={() => setPdfMode("shopping")}
            pdfBusy={pdfBusy}
          />
        )}
        {view === "history" && (window.__V3_UI ? (
          <>
            <DashboardV3 state={state} setCurrentWeek={setCurrentWeek} onGo={() => setView("menu")} onJournal={() => setView("journal")} />
            <details className="mt-4 group">
              <summary className="cursor-pointer text-sm font-semibold text-brand py-2">Plus de détails (macros, hydratation, ingrédients les plus utilisés…)</summary>
              <HistoryView state={state} setCurrentWeek={setCurrentWeek} onGo={() => setView("menu")} />
            </details>
          </>
        ) : (
          <HistoryView state={state} setCurrentWeek={setCurrentWeek} onGo={() => setView("menu")} />
        ))}
        {view === "month" && (
          <MonthView
            state={state}
            currentWeek={currentWeek}
            setCurrentWeek={setCurrentWeek}
            update={update}
            onGoToWeek={(w) => { setCurrentWeek(w); setView("menu"); }}
          />
        )}
        {view === "faq" && (
          <FaqView />
        )}
        {view === "videos" && (
          <TutoVideosView />
        )}
        {view === "settings" && (
          <SettingsView state={state} update={update} updateProfile={updateProfile} section={window.__V3_UI ? "settings" : "all"} setView={setView} />
        )}
      </main>
      {selectedRecipe && (
        <RecipeModal
          recipe={RECIPES.find(r => r.id === selectedRecipe.id)}
          profile={state.profile}
          season={getSeason(currentWeek)}
          attendees={selectedRecipe.day && selectedRecipe.meal
            ? currentMenu[selectedRecipe.day]?.attendance?.[selectedRecipe.meal]
            : undefined}
          guests={selectedRecipe.day && selectedRecipe.meal
            ? (slotIsFeastOnMeal(currentMenu[selectedRecipe.day], selectedRecipe.meal)
                ? currentMenu[selectedRecipe.day]?.feast?.guests
                : currentMenu[selectedRecipe.day]?.guests?.[selectedRecipe.meal])
            : undefined}
          guestRatios={state.profile.guestRatios}
          catalogMode={!(selectedRecipe.day && selectedRecipe.meal)}
          ratings={state.ratings}
          recentUsageCount={countRecipeUsageRecent(state.menus, selectedRecipe.id, new Date(), RECENT_DAYS, state.profile?.shoppingDay ?? 1)}
          onRate={(score, memberId) => rateAs(selectedRecipe.id, score, memberId)}
          cooked={cookedEntry(currentMenu[selectedRecipe.day], selectedRecipe.meal, selectedRecipe.id)}
          onToggleCooked={selectedRecipe.day && selectedRecipe.meal
            ? () => toggleCooked(selectedRecipe.day, selectedRecipe.meal, selectedRecipe.id) : null}
          canRate={canRateFor}
          onClose={() => setSelectedRecipe(null)}
          isFavorite={(state.favorites || []).includes(selectedRecipe.id)}
          onToggleFavorite={toggleFavorite}
        />
      )}
      <PinPromptHost />
      <footer className={`no-print text-center py-3 text-xs ${window.__V3_UI ? "bg-surface-2 text-muted border-t border-line md:pl-60 mb-[calc(4rem+env(safe-area-inset-bottom))] md:mb-0" : "bg-slate-900 text-slate-400 dark:text-slate-500"}`}>
        {/* S3 — 5 touches rapides sur la version = bascule du labo « Foyer partagé »
            (indispensable sur une app iPhone installée : pas de barre d'adresse pour ?sync=lab). */}
        <span onClick={labTap}>La Mijoterie {(/V\d+\.\d+\.\d+/.exec(document.title)?.[0]) || ""}</span> · Tes données restent sur ton appareil ·{" "}
        <a href="https://github.com/RhoMark/menu-ig-bas/blob/main/PRIVACY.md"
          target="_blank" rel="noopener noreferrer"
          className={window.__V3_UI ? "underline hover:text-ink" : "underline hover:text-slate-200"}>Confidentialité</a>
      </footer>
    </div>
  );
}

// ----- TopBar --------------------------------------------------------------
// ----- ThemeToggle (V2.16.0) ------------------------------------------------
// Cycle 3 états : auto (suit prefers-color-scheme), light (forcé), dark (forcé).
// Persistance dans un localStorage SÉPARÉ ("menu-ig-bas-theme") — non chiffré
// car ce n'est pas une donnée santé. Ce stockage à part permet d'appliquer le
// thème AVANT le déchiffrement du V2 envelope (cf. <script> bootstrap dans
// <head>) et d'éviter le flash de page blanche au boot.
const THEME_STORAGE_KEY = "menu-ig-bas-theme";
function ThemeToggle({className = "no-print px-3 py-2 rounded-md text-sm font-medium hover:bg-emerald-600/50 transition flex items-center gap-1.5 text-white"}) {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_STORAGE_KEY) || "auto");
  // Applique le thème : auto → suit le système, sinon force la classe.
  useEffect(() => {
    const root = document.documentElement;
    let dark;
    if (theme === "auto") {
      localStorage.removeItem(THEME_STORAGE_KEY);
      dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
      dark = theme === "dark";
    }
    root.classList.toggle("dark", dark);
  }, [theme]);
  // En mode auto, on suit les changements système (l'OS bascule à 19h par ex.)
  useEffect(() => {
    if (theme !== "auto" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e) => document.documentElement.classList.toggle("dark", e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme]);
  const cycle = () => setTheme(t => t === "auto" ? "light" : t === "light" ? "dark" : "auto");
  const icon  = theme === "auto" ? "🌓" : theme === "dark" ? "🌙" : "☀";
  const label = theme === "auto" ? "Auto" : theme === "dark" ? "Sombre" : "Clair";
  return (
    <button onClick={cycle}
      title={`Thème : ${label} — clic pour changer`}
      aria-label={`Thème ${label}`}
      className={className}>
      <span className="text-base">{icon}</span>
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

// ===========================================================================
// V2.58.0 (issue #84) — FAQ inline avec recherche full-text.
// Données dans <script id="data-faq">. 11 sections, ~61 Q/R. Accordion
// repliable par section + recherche live qui filtre Q et A.
// ===========================================================================
function FaqView() {
  const [query, setQuery] = useState("");
  const [openSections, setOpenSections] = useState(() => new Set());
  const faqData = useMemo(() => loadRefBlock("data-faq", {sections: []}), []);
  const sections = faqData.sections || [];

  const q = query.trim().toLowerCase();
  const matches = (text) => !q || (text || "").toLowerCase().includes(q);

  // Filter sections : conserve une section si son label, ou n'importe quelle Q/A, contient la query
  const filtered = sections
    .map(s => ({
      ...s,
      qa: s.qa.filter(qa => matches(qa.q) || matches(qa.a)),
    }))
    .filter(s => matches(s.label) || s.qa.length > 0);

  // Si recherche active, on ouvre toutes les sections matchées
  const isSearchOpen = q.length > 0;

  const toggleSection = (id) => {
    setOpenSections(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
        {window.__V3_UI ? <PageHead title="Aide & FAQ" className="mb-2" /> : <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100 mb-2">❓ Aide & FAQ</h2>}
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          Réponses aux questions fréquentes sur l'app, les concepts nutritionnels, la privacy. Tout est consultable hors-ligne (aucune connexion réseau).
        </p>
        <input type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Rechercher dans la FAQ (ex: 'allergène', 'batch', 'export')…"
          className="w-full px-4 py-2 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400" />
        {q && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {filtered.reduce((s, sec) => s + sec.qa.length, 0)} résultat{filtered.reduce((s, sec) => s + sec.qa.length, 0) > 1 ? "s" : ""} dans {filtered.length} section{filtered.length > 1 ? "s" : ""}
          </p>
        )}
      </div>

      {filtered.length === 0 && (
        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded p-4 text-sm text-amber-900 dark:text-amber-100">
          Aucun résultat pour « {query} ». Essaie d'autres mots-clés, ou ouvre une issue GitHub si ta question n'est pas couverte.
        </div>
      )}

      {filtered.map(section => {
        const isOpen = isSearchOpen || openSections.has(section.id);
        return (
          <div key={section.id} className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
            <button onClick={() => toggleSection(section.id)}
              className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-700/50 transition">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{section.icon}</span>
                <h3 className="font-bold text-slate-800 dark:text-slate-100">{section.label}</h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {section.qa.length} question{section.qa.length > 1 ? "s" : ""}
                </span>
              </div>
              <span className="text-slate-400 dark:text-slate-500 text-sm">
                {isOpen ? "▼" : "▶"}
              </span>
            </button>
            {isOpen && (
              <div className="px-5 pb-4 space-y-4 border-t border-slate-200 dark:border-slate-700">
                {section.qa.map((qa, idx) => (
                  <div key={idx} className="pt-3">
                    <p className="font-semibold text-slate-800 dark:text-slate-100 mb-1">{qa.q}</p>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{qa.a}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded-lg p-4 text-sm text-emerald-900 dark:text-emerald-100">
        💡 Question manquante ? Ouvre une <a href="https://github.com/RhoMark/menu-ig-bas/issues" target="_blank" rel="noopener noreferrer" className="font-semibold underline hover:text-emerald-700 dark:hover:text-emerald-300">issue sur GitHub</a> ou propose une amélioration directement.
      </div>
    </div>
  );
}

// D5 (2026-12-05) — Déménagement github.io → app.lamijoterie.eu. Affichée
// UNIQUEMENT sur l'ancienne adresse. Aucune redirection automatique : les
// données (allergies !) ne suivent que par le code de transfert.
function MovingBanner({onTransfer}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-4 bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg p-4 text-sm text-amber-900 dark:text-amber-100">
      <div className="font-semibold mb-1">🏠 La Mijoterie déménage sur app.lamijoterie.eu</div>
      <p className="mb-2">
        Cette adresse va s'arrêter. Tes données ne suivent pas toutes seules : transfère-les avec un code,
        en 3 minutes. Elles restent aussi ici tant que tu ne les effaces pas.
      </p>
      {open && (
        <ol className="space-y-1 mb-3">
          <li><strong>1.</strong> Ouvre <a href="https://app.lamijoterie.eu" target="_blank" rel="noopener" className="underline font-semibold">app.lamijoterie.eu</a>
            {" "}(sur iPhone / iPad : dans Safari) et installe-la sur l'écran d'accueil, comme cette app-ci.</li>
          <li><strong>2.</strong> Dans la nouvelle app, choisis « <strong>J'avais déjà La Mijoterie</strong> ».</li>
          <li><strong>3.</strong> Reviens ici, appuie sur « <strong>Transférer mes données</strong> », crée le code et copie-le
            (ou scanne le QR si la nouvelle app est sur un autre appareil).</li>
          <li><strong>4.</strong> Colle le code dans la nouvelle app, vérifie ton foyer et tes allergies… c'est fait.</li>
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <button onClick={onTransfer} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
          🔑 Transférer mes données
        </button>
        <button onClick={() => setOpen(o => !o)}
          className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-4 py-2 rounded text-sm font-medium">
          {open ? "Masquer les étapes" : "Comment faire ?"}
        </button>
      </div>
    </div>
  );
}

function TopBar({view, setView}) {
  const tabs = [
    {key:"menu",     label:"Planning",      icon:"📅"},
    {key:"month",    label:"Vue mensuelle", icon:"🗓"},
    {key:"shopping", label:"Liste courses", icon:"🛒"},
    {key:"library",  label:"Recettes",      icon:"📖"},
    {key:"history",  label:"Historique",    icon:"📊"},
    {key:"faq",      label:"Aide",          icon:"❓"},
    {key:"settings", label:"Paramètres",    icon:"⚙"},
  ];
  return (
    <header className="no-print bg-gradient-to-r from-emerald-700 to-teal-600 dark:from-emerald-900 dark:to-teal-900 text-white shadow-lg">
      <div className="container mx-auto px-4 py-4 max-w-7xl flex items-center gap-6">
        <div className="flex items-center gap-3">
          <img src="icon-source.svg" alt="" className="w-9 h-9" />
          <div>
            <h1 className="text-xl font-bold leading-tight">La Mijoterie</h1>
            <p className="text-xs text-emerald-100">Planification familiale · V1</p>
          </div>
        </div>
        <nav className="flex-1 flex gap-1 flex-wrap">
          {tabs.map(t => (
            <button key={t.key}
              onClick={() => setView(t.key)}
              className={`px-3 py-2 rounded-md text-sm font-medium transition ${
                view === t.key ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow" : "hover:bg-emerald-600/50 dark:hover:bg-slate-700 text-white"
              }`}>
              <span className="mr-1">{t.icon}</span>{t.label}
            </button>
          ))}
        </nav>
        <ThemeToggle />
      </div>
    </header>
  );
}

// V2.173.0 — Tutos vidéo (Aide → Tutos vidéo). Fichiers auto-hébergés dans
// assets/tutos/ (même origine : aucun service tiers, aucun pistage), générés
// par le skill video-tuto, en écran plein vertical (V2.174.0) : vignettes puis
// lecteur plein écran. Rien n'est téléchargé avant d'ouvrir une vidéo (hors
// affiches). Non mis en cache hors-ligne (sw.js).
const TUTO_VIDEOS = [
  {id: "11-installer-iphone", title: "Installer l'app sur iPhone", desc: "Safari → Partager → « Sur l'écran d'accueil ».", sec: 30},
  {id: "09-installer-android", title: "Installer l'app sur Android", desc: "Chrome → menu ⋮ → « Ajouter à l'écran d'accueil ».", sec: 23},
  {id: "01-decouvrir", title: "Découvrir La Mijoterie", desc: "Menu, recettes, courses, allergies, synchro : le tour de l'app.", sec: 43},
  {id: "02-foyer",     title: "Créer ton foyer", desc: "Ajouter un membre, son profil santé et ses allergies.", sec: 34},
  {id: "03-menu",      title: "Ton menu de la semaine", desc: "Générer, changer un plat, garder ceux qu'on aime, régénérer.", sec: 24},
  {id: "10-presence",  title: "Qui mange à quel repas ?", desc: "Absents, repas pris à l'extérieur, journée dehors.", sec: 34},
  {id: "12-competition", title: "Préparer une compétition", desc: "Jour J, recharge en glucides avant, récupération après.", sec: 38},
  {id: "04-courses",   title: "La liste de courses", desc: "Cocher ce que tu as, les rayons, envoyer la liste.", sec: 21},
  {id: "05-recette",   title: "Cuisiner une recette", desc: "Quantités, étapes, « Cuisiné » et notes.", sec: 22},
  {id: "06-appareil",  title: "Ajouter un 2e appareil", desc: "Partager ton foyer chiffré avec un autre téléphone.", sec: 40},
  {id: "07-secours",   title: "Le kit de secours", desc: "Tout retrouver si tu perds tes appareils.", sec: 35},
  {id: "08-reception", title: "Recevoir : invités, apéro, fête", desc: "Invités ponctuels, apéro dînatoire, mode fête.", sec: 49},
];

// V2.174.1 — Adresse versionnée : le serveur met /assets/* en cache 7 jours, donc une
// vidéo refaite sous le même nom restait l'ancienne (vignettes 16:9 coupées sur iPhone).
// La version de l'app dans l'URL force le rechargement à chaque mise à jour.
const tutoUrl = (id, ext) => `assets/tutos/${id}.${ext}?v=${(document.title.match(/V(\d+\.\d+\.\d+)/) || [])[1] || "0"}`;

function TutoVideosView() {
  const [open, setOpen] = useState(null);     // tuto en cours de lecture (lecteur plein écran)
  const [failed, setFailed] = useState(false);
  const close = () => { setOpen(null); setFailed(false); };
  // Échap : géré par le <dialog> natif (composant Modal, V2.190.0).
  return (
    <div className="space-y-4">
      <div className="bg-surface rounded-card shadow-card border border-line p-5">
        <PageHead title="Tutos vidéo" className="mb-2" />
        <p className="text-sm text-muted">
          Chaque fonction en moins d'une minute, filmée dans l'app avec une famille fictive (et l'installation, sur un vrai téléphone). Touche une
          vidéo pour la regarder en plein écran. Elles sont muettes et hébergées par La Mijoterie : rien
          ne se charge avant que tu en ouvres une, et aucun service tiers n'est contacté. Une connexion
          est nécessaire pour les regarder.
        </p>
        {/* Simple lien sortant (aucune intégration YouTube : rien ne se charge depuis YouTube dans l'app). */}
        <p className="text-sm text-muted mt-2">
          Aussi sur{" "}
          <a href="https://www.youtube.com/playlist?list=PLGKYgszAaszk" target="_blank" rel="noopener noreferrer" className="font-semibold underline hover:text-emerald-700 dark:hover:text-emerald-300">YouTube (les 12 vidéos à la suite)</a>
          {" "}et, pour les recettes en vidéo,{" "}
          <a href="https://www.instagram.com/lamijoterie.app/" target="_blank" rel="noopener noreferrer" className="font-semibold underline hover:text-emerald-700 dark:hover:text-emerald-300">Instagram</a>
          {" "}(sites externes, avec leurs propres règles de confidentialité).
        </p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {TUTO_VIDEOS.map(v => (
          <button key={v.id} onClick={() => setOpen(v)} aria-label={`Regarder le tuto : ${v.title}`}
            className="flex flex-col justify-start text-left bg-surface rounded-card shadow-card border border-line overflow-hidden hover:shadow-lg transition">
            <div className="relative aspect-[9/16] bg-surface-2">
              <img src={tutoUrl(v.id, "webp")} alt="" loading="lazy" className="w-full h-full object-cover" />
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="w-14 h-14 rounded-full bg-black/55 text-white flex items-center justify-center">
                  <svg viewBox="0 0 24 24" className="w-7 h-7 ml-1" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" /></svg>
                </span>
              </span>
              <span className="absolute bottom-2 right-2 text-xs font-semibold text-white bg-black/60 rounded px-1.5 py-0.5">{v.sec} s</span>
            </div>
            <div className="p-2.5">
              <h3 className="font-semibold text-ink text-sm leading-snug">{v.title}</h3>
              <p className="text-xs text-muted mt-0.5">{v.desc}</p>
            </div>
          </button>
        ))}
      </div>
      {/* <dialog> au premier plan (top layer) : un ancêtre animé (transform) ne le décale pas. */}
      {open && (
        <Modal className="bg-black/95 items-center justify-center" onClose={close} onClick={close}
          label={`Tuto vidéo : ${open.title}`}>
          {failed ? (
            <p className="text-white text-center px-6">Vidéo indisponible hors connexion. Réessaie une fois en ligne.</p>
          ) : (
            <video key={open.id} className="max-h-full max-w-full h-full w-auto object-contain"
              src={tutoUrl(open.id, "mp4")} poster={tutoUrl(open.id, "webp")}
              autoPlay controls playsInline muted disablePictureInPicture
              onClick={e => e.stopPropagation()} onError={() => setFailed(true)} />
          )}
          <button onClick={close} aria-label="Fermer la vidéo"
            className="absolute top-3 right-3 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white text-2xl leading-none flex items-center justify-center"
            style={{marginTop: "env(safe-area-inset-top)"}}>✕</button>
        </Modal>
      )}
    </div>
  );
}

// ----- V3 — Navigation (refonte 1B) ----------------------------------------
// Nouvelle interface seulement (window.__V3_UI) : barre d'onglets en bas sur
// téléphone (4 onglets + « Plus »), barre latérale sur ordinateur (≥ md).
// Couleurs = tokens de la marque (tailwind-input.css). Icônes SVG tracées à la
// main (aucune bibliothèque externe).
const V3_ICON_PATHS = {
  menu: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  month: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2M14 17h2",
  shopping: "M5 9h14l-1.5 10h-11zM9 9l3-5 3 5",
  library: "M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z",
  history: "M5 19V11M10 19V6M15 19v-5M20 19V9",
  faq: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6M12 17h.01",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  foyer: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 11a2.5 2.5 0 1 0 0-5M17.5 20H21a4.5 4.5 0 0 0-4.5-4.5",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  tutorial: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.5v7l6-3.5z",
  videos: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  journal: "M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM6 3v18M10 8h5M10 12h5",
  technique: "M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
};
function V3Icon({name, className = "w-5 h-5"}) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden="true"><path d={V3_ICON_PATHS[name]} /></svg>
  );
}
const V3_TABS = [
  {key: "menu",     label: "Planning"},
  {key: "shopping", label: "Courses"},
  {key: "library",  label: "Recettes"},
  {key: "history",  label: "Suivi"},
  {key: "month",    label: "Vue mensuelle"},
  {key: "journal",  label: "Mon journal bien-être"},
  {key: "faq",      label: "FAQ"},
  {key: "videos",   label: "Tutos vidéo"},
  {key: "foyer",    label: "Mon foyer"},
  {key: "settings", label: "Paramètres"},
  {key: "technique", label: "Technique"},
];
const V3_FOOT_KEYS = ["foyer", "settings", "technique"]; // barre latérale : en bas, à côté du profil
const V3_HELP_KEYS = ["faq", "videos"];     // groupe « Aide » : FAQ + Tutos vidéo + Tutoriel (action)

// Pastille d'un membre (initiale sur fond doux) — mêmes couleurs partout.
const memberAvatarClass = m => ["bg-brand-soft text-brand", "bg-terracotta-soft text-terracotta", "bg-sage-soft text-ink"][((m?.id || 1) - 1) % 3];

// V2.159.0 — Avatar d'un membre : photo importée (m.photo, petite image JPEG
// gardée sur l'appareil), sinon icône choisie (m.avatar), sinon initiale.
const MEMBER_AVATARS = ["🐱", "🐶", "🐰", "🐦", "🐢", "🐿", "🐼", "🐟", "🐌", "👻", "🚀", "👑", "🌸", "🎸", "🎨"];
function MemberAvatar({m, className = "w-9 h-9", textClass = "font-bold"}) {
  if (m?.photo) return <img src={m.photo} alt="" className={`${className} rounded-full object-cover flex-shrink-0`} />;
  return (
    <span aria-hidden="true" className={`${className} rounded-full flex items-center justify-center flex-shrink-0 ${memberAvatarClass(m)} ${m?.avatar ? "text-[1.3em]" : textClass}`}>
      {m?.avatar || (m?.name || "?").trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
// Réduit une photo en vignette carrée 192 px (recadrage au centre, JPEG) :
// ~10-20 Ko, stockée chiffrée avec le reste du foyer, jamais envoyée ailleurs.
function photoToAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const S = 192, side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement("canvas"); c.width = c.height = S;
      c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image illisible")); };
    img.src = url;
  });
}
// Avatar cliquable de la fiche membre : bulle avec icônes, photo, initiale.
function MemberAvatarPicker({m, canEdit, onChange}) {
  const {openKey, pos, boxRef, toggle} = useAnchoredBubble();
  const btnRef = useRef(null);
  const close = () => toggle("avatar", btnRef.current);
  const onFile = async e => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try { onChange({photo: await photoToAvatar(f), avatar: null}); close(); }
    catch { alert("Cette image n'a pas pu être lue. Essaie une photo JPEG ou PNG."); }
  };
  const big = <MemberAvatar m={m} className="w-11 h-11" textClass="text-lg font-bold" />;
  if (!canEdit) return big;
  return (
    <span ref={boxRef} className="relative inline-block flex-shrink-0">
      <button ref={btnRef} type="button" onClick={e => toggle("avatar", e.currentTarget)} aria-expanded={openKey === "avatar"}
        aria-label={`Changer l'avatar de ${m.name || "ce membre"}`} className="relative block rounded-full focus:outline-none focus-visible:ring-2 ring-brand">
        {big}
        <span className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-surface border border-line text-[10px] leading-[16px] text-center text-muted">✏</span>
      </button>
      {openKey === "avatar" && (
        <AnchoredBubble pos={pos} label="Choisir un avatar">
          <div className="font-semibold text-sm text-slate-800 dark:text-slate-100 mb-2">Avatar de {m.name || "ce membre"}</div>
          <div className="grid grid-cols-5 gap-1.5">
            {MEMBER_AVATARS.map(a => (
              <button key={a} type="button" aria-label={`Avatar ${a}`} aria-pressed={m.avatar === a && !m.photo}
                onClick={() => { onChange({avatar: a, photo: null}); close(); }}
                className={`h-11 rounded-xl flex items-center justify-center text-2xl ${memberAvatarClass(m)} ${m.avatar === a && !m.photo ? "ring-2 ring-emerald-500" : "opacity-90 hover:opacity-100"}`}>{a}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <label className="flex-1 min-w-[8rem] cursor-pointer rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 text-center hover:bg-slate-100 dark:hover:bg-slate-800">
              📷 Importer une photo
              <input type="file" accept="image/*" className="hidden" onChange={onFile} />
            </label>
            {(m.photo || m.avatar) && (
              <button type="button" onClick={() => { onChange({avatar: null, photo: null}); close(); }}
                className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
                Initiale
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] italic">La photo est réduite en petite vignette et reste sur tes appareils (chiffrée). Elle n'apparaît jamais à l'impression ni dans le PDF.</p>
        </AnchoredBubble>
      )}
    </span>
  );
}

// Badge « qui est connecté sur cet appareil » (foyer partagé : membre de
// l'appareil perso ou membre choisi sur la tablette ; sinon le foyer entier).
// Appareil partagé : le badge ouvre « C'est qui ? » ; sinon il mène à Mon foyer.
function V3ProfileBadge({state, compact = false, side = false, active = false, onOpenFoyer}) {
  const actor = useActorContext(state);
  const [pick, setPick] = useState(false);
  const members = state.profile?.members || [];
  const roleTxt = r => r === "admin" ? "Admin" : r === "coadmin" ? "Co-admin" : "Membre";
  let initial, title, sub, cls, who = null;
  if (!actor.shared) { initial = "👪"; title = "Mon foyer"; sub = `${members.length} membre${members.length > 1 ? "s" : ""}`; cls = "bg-sage-soft text-ink"; }
  else if (actor.actor) { who = actor.actor; initial = actor.actor.name.trim().charAt(0).toUpperCase(); title = actor.actor.name; sub = roleTxt(actor.role) + (actor.deviceMode === "shared" ? " · tablette" : ""); cls = memberAvatarClass(actor.actor); }
  else { initial = "?"; title = actor.deviceMode === "shared" ? "Qui utilise ?" : "Profil non choisi"; sub = actor.deviceMode === "shared" ? "Appareil partagé" : "Appareil perso"; cls = "bg-surface-2 text-muted"; }
  const onClick = () => actor.deviceMode === "shared" ? setPick(o => !o) : onOpenFoyer();
  // V2.180.0 — Barre latérale : rappel des membres du foyer (pastilles empilées).
  const sideCard = side && (
    <button onClick={onClick} aria-current={active ? "page" : undefined} aria-label={`Mon foyer : ${title}, ${sub}`}
      title={actor.shared ? `Profil connecté sur cet appareil : ${title}` : "Ouvrir Mon foyer"} className="v3-foyer-card">
      <span className="v3-avatars">
        {members.slice(0, members.length > 4 ? 3 : 4).map(m => <MemberAvatar key={m.id} m={m} className="w-8 h-8" textClass="text-sm font-bold" />)}
        {members.length > 4 && <span className="w-8 h-8 rounded-full bg-surface-2 text-ink text-xs font-bold flex items-center justify-center flex-shrink-0">+{members.length - 3}</span>}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold truncate">{title}</span>
        <span className="block text-xs truncate text-[#C9DCD1]">{sub}</span>
      </span>
    </button>
  );
  return (
    <div className="relative">
      {side ? sideCard : <button onClick={onClick} aria-label={`Profil connecté : ${title}`} title={`Profil connecté sur cet appareil : ${title}`}
        className={compact ? "flex items-center" : "w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-surface-2 text-left"}>
        {who ? <MemberAvatar m={who} /> : <span className={`w-9 h-9 rounded-full flex items-center justify-center font-bold flex-shrink-0 ${cls}`}>{initial}</span>}
        {!compact && <span className="min-w-0"><span className="block font-semibold text-ink truncate">{title}</span><span className="block text-xs text-muted truncate">{sub}</span></span>}
      </button>}
      {pick && (
        <div className={`absolute z-50 w-56 bg-surface text-ink border border-line rounded-2xl shadow-card p-2 ${compact ? "right-0 top-11" : "left-0 bottom-16"}`}>
          <p className="px-2 py-1 text-xs font-bold text-muted">C'est qui ?</p>
          {members.map(m => (
            <button key={m.id} onClick={async () => { if (await activateMember(m)) setPick(false); }}
              className={`w-full flex items-center gap-2 px-2 py-2 rounded-xl text-left hover:bg-surface-2 ${actor.actorId === m.id ? "bg-brand-soft" : ""}`}>
              <MemberAvatar m={m} className="w-7 h-7" textClass="text-sm font-bold" />
              <span className="flex-1 text-ink font-semibold">{m.name}</span>{m.pin ? "🔢" : ""}
            </button>
          ))}
          {actor.actorId != null && <button onClick={() => { activeMemberStore.set(null); setPick(false); }} className="w-full px-2 py-2 rounded-xl text-left text-sm text-muted hover:bg-surface-2">Terminer (personne)</button>}
        </div>
      )}
    </div>
  );
}
const V3_BOTTOM_KEYS = ["menu", "shopping", "library", "history"];
const V3_MORE_KEYS = ["month", "foyer", "journal"]; // groupe « Plus » (barre latérale et feuille du téléphone)

// V2.180.0 — En-tête de page commun (charte des visuels) : titre Fraunces,
// trait or, sous-titre ; action éventuelle à droite.
function PageHead({title, sub, action, level = 1, className = ""}) {
  const H = level === 1 ? "h2" : "h3";
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <H className={`font-title font-semibold text-ink leading-tight ${level === 1 ? "text-3xl" : "text-2xl"}`}>{title}</H>
        <div className="v3-goldbar" aria-hidden="true"></div>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}
// Paramètres = deux onglets : « Menus » (vue settings) et « Technique » (vue technique).
function SettingsTabs({view, setView}) {
  return (
    <div className="v3-seg" role="tablist" aria-label="Paramètres">
      <button role="tab" aria-selected={view === "settings"} onClick={() => setView("settings")}>Menus</button>
      <button role="tab" aria-selected={view === "technique"} onClick={() => setView("technique")}>Technique</button>
    </div>
  );
}

function V3Nav({view, setView, state, onTutorial}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const go = key => { setView(key); setMoreOpen(false); };
  const tab = key => V3_TABS.find(t => t.key === key);
  const isSettings = view === "settings" || view === "technique";
  const more = V3_MORE_KEYS.map(tab);
  const tutorial = () => { setMoreOpen(false); onTutorial(); };
  const moreActive = V3_MORE_KEYS.includes(view) || V3_HELP_KEYS.includes(view) || isSettings;
  // Groupe « Aide » : titre + FAQ (vue) + Tutos vidéo + Tutoriel (relance le tour guidé).
  const helpGroup = (itemCls, labelCls) => (
    <div>
      <p className={labelCls}>Aide</p>
      <button onClick={() => go("faq")} aria-current={view === "faq" ? "page" : undefined}
        className={itemCls(view === "faq")}><V3Icon name="faq" />FAQ</button>
      <button onClick={() => go("videos")} aria-current={view === "videos" ? "page" : undefined}
        className={itemCls(view === "videos")}><V3Icon name="videos" />Tutos vidéo</button>
      <button onClick={tutorial} className={itemCls(false)}><V3Icon name="tutorial" />Tutoriel</button>
    </div>
  );
  const sideBtn = t => (
    <button key={t.key} onClick={() => go(t.key)} aria-current={view === t.key ? "page" : undefined} className="v3-side-item">
      <V3Icon name={t.key} />{t.label}
    </button>
  );
  const wordmark = (cream) => (
    <span className="flex items-center gap-2.5">
      <img src="icon-source.svg" alt="" className="w-8 h-8 flex-shrink-0" />
      <span className={`font-title text-2xl font-semibold tracking-tight ${cream ? "" : "text-ink"}`}>La Mijoterie</span>
    </span>
  );
  const sheetItem = active => `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold ${active ? "bg-brand-soft text-brand" : "text-ink hover:bg-surface-2"}`;
  const sheetLabel = "px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted";
  return (
    <>
      {/* Ordinateur : barre latérale vert profond (charte des visuels), rappel du foyer en bas */}
      <aside className="v3-forest no-print hidden md:flex fixed inset-y-0 left-0 w-60 flex-col z-30">
        <div className="px-5 pt-6 pb-3">{wordmark(true)}</div>
        <nav className="flex-1 overflow-y-auto px-3 space-y-0.5" aria-label="Navigation principale">
          {V3_BOTTOM_KEYS.map(k => sideBtn(tab(k)))}
          <p className="v3-side-label">Plus</p>
          {more.map(sideBtn)}
          {helpGroup(() => "v3-side-item", "v3-side-label")}
        </nav>
        <div className="px-3 pb-5 pt-3 space-y-1 border-t border-white/10">
          <V3ProfileBadge state={state} side active={view === "foyer"} onOpenFoyer={() => go("foyer")} />
          <button onClick={() => go("settings")} aria-current={isSettings ? "page" : undefined} className="v3-side-item">
            <V3Icon name="settings" />Paramètres
          </button>
          <ThemeToggle className="v3-side-item" />
        </div>
      </aside>

      {/* Téléphone : en-tête léger + barre d'onglets en bas */}
      <header className="no-print md:hidden sticky top-0 z-30 bg-canvas/95 backdrop-blur border-b border-line px-4 py-3 flex items-center justify-between">
        {wordmark(false)}
        <div className="flex items-center gap-1">
          <ThemeToggle className="flex items-center gap-1.5 px-3 py-2 rounded-full text-sm font-semibold text-muted hover:bg-surface-2" />
          <V3ProfileBadge state={state} compact onOpenFoyer={() => go("foyer")} />
        </div>
      </header>
      {moreOpen && (
        <div className="no-print md:hidden fixed inset-0 z-40" onClick={() => setMoreOpen(false)}>
          <div className="absolute right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] w-56 bg-surface border border-line rounded-2xl shadow-card p-2"
            onClick={e => e.stopPropagation()}>
            {more.map(t => (
              <button key={t.key} onClick={() => go(t.key)} aria-current={view === t.key ? "page" : undefined}
                className={sheetItem(view === t.key)}>
                <V3Icon name={t.key} />{t.label}
              </button>
            ))}
            {helpGroup(sheetItem, sheetLabel)}
            <div className="border-t border-line mt-1 pt-1">
              <button onClick={() => go("settings")} aria-current={isSettings ? "page" : undefined} className={sheetItem(isSettings)}>
                <V3Icon name="settings" />Paramètres
              </button>
            </div>
          </div>
        </div>
      )}
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]"
        aria-label="Navigation principale">
        <div className="grid grid-cols-5">
          {V3_TABS.filter(t => V3_BOTTOM_KEYS.includes(t.key)).map(t => (
            <button key={t.key} onClick={() => go(t.key)} aria-current={view === t.key ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-semibold ${view === t.key ? "text-brand" : "text-muted"}`}>
              <span className={`px-4 py-1 rounded-full ${view === t.key ? "bg-brand-soft" : ""}`}><V3Icon name={t.key} /></span>
              {t.label}
            </button>
          ))}
          <button onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen}
            className={`flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-semibold ${moreActive || moreOpen ? "text-brand" : "text-muted"}`}>
            <span className={`px-4 py-1 rounded-full ${moreActive ? "bg-brand-soft" : ""}`}><V3Icon name="more" /></span>
            Plus
          </button>
        </div>
      </nav>
    </>
  );
}

// ----- Setup Wizard --------------------------------------------------------
function SetupView({state, update, updateProfile, onDone}) {
  const [step, setStep] = useState(0);
  const p = state.profile;

  const addMember = () => {
    const newId = (p.members.at(-1)?.id || 0) + 1;
    updateProfile({members: [...p.members, {id:newId, name:`Membre ${p.members.length+1}`, birthYear: new Date().getFullYear() - 30, sex:"F"}]});
  };
  const updateMember = (id, patch) => {
    updateProfile({members: p.members.map(m => m.id === id ? {...m, ...patch} : m)});
  };
  const removeMember = (id) => {
    if (p.members.length <= 1) return;
    updateProfile({members: p.members.filter(m => m.id !== id)});
  };

  const steps = [
    {title:"La famille", content: (
      <div className="space-y-3">
        <p className="text-slate-600 dark:text-slate-300">Indiquez les membres de la famille. Les quantités des recettes seront ajustées automatiquement selon l'âge.</p>
        {p.members.map(m => (
          <div key={m.id} className="flex flex-wrap gap-2 items-end bg-slate-50 dark:bg-slate-800 p-3 rounded">
            <div className="flex-1 min-w-[160px]">
              <label className="text-xs text-slate-500 dark:text-slate-400 block">Prénom</label>
              <input value={m.name} onChange={e=>updateMember(m.id,{name:e.target.value})}
                className="border rounded px-2 py-1 w-full" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400 block">Année de naissance</label>
              <div className="flex items-center gap-2">
                <input type="number" min="1900" max={new Date().getFullYear()} value={m.birthYear || ""}
                  placeholder="Année"
                  onChange={e=>updateMember(m.id,{birthYear:parseInt(e.target.value)||0})}
                  className="border rounded px-2 py-1 w-24" />
                <span className="text-xs text-slate-500 dark:text-slate-400">{memberAge(m)} ans</span>
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400 block">Sexe</label>
              <select value={m.sex} onChange={e=>updateMember(m.id,{sex:e.target.value})}
                className="border rounded px-2 py-1">
                <option value="F">F</option><option value="M">M</option><option value="X">Autre</option>
              </select>
            </div>
            <div className="min-w-[200px]">
              <label className="text-xs text-slate-500 dark:text-slate-400 block" title="Détermine le seuil de charge glycémique (CG) journalière. Le profil le plus contraignant gagne pour le foyer.">
                Profil santé <span className="text-slate-400">ⓘ</span>
              </label>
              <select value={m.healthProfile || "healthy"} onChange={e=>updateMember(m.id,{healthProfile:e.target.value})}
                className="border rounded px-2 py-1 w-full">
                {Object.entries(HEALTH_PROFILE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            {p.members.length > 1 && (
              <button onClick={()=>removeMember(m.id)} className="text-red-500 hover:text-red-700 dark:text-red-300 text-sm">Retirer</button>
            )}
          </div>
        ))}
        <button onClick={addMember} className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:text-emerald-100 text-sm font-medium">+ Ajouter un membre</button>
        <div className="mt-4">
          <label className="text-sm font-medium block mb-1">Localisation</label>
          <input value={p.location} onChange={e=>updateProfile({location:e.target.value})}
            placeholder="Ex. Lyon, France ou 69002"
            className="border rounded px-3 py-2 w-full" />
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Utilisé pour adapter les ingrédients aux produits disponibles dans votre région.</p>
        </div>
      </div>
    )},
    {title:"Allergies & intolérances", content: (
      <div className="space-y-3">
        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded p-3">
          <p className="text-amber-900 dark:text-amber-100 text-sm font-medium">⚠ Allergies et intolérances — enjeu de sécurité</p>
          <p className="text-amber-800 dark:text-amber-200 text-xs mt-1">Étape facultative : ne coche que si nécessaire. Les allergènes sélectionnés passent en rouge et les recettes les contenant seront strictement exclues.</p>
        </div>
        <AllergenTiles selected={p.globalAllergies}
          onToggle={(k, active) => updateProfile({
            globalAllergies: active ? p.globalAllergies.filter(x => x !== k) : [...p.globalAllergies, k]
          })} />
      </div>
    )},
    {title:"Exclusions (goûts, préférences)", content: (
      <div className="space-y-3">
        <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded p-3">
          <p className="text-slate-700 dark:text-slate-200 text-sm font-medium">Exclusions préférentielles</p>
          <p className="text-slate-500 dark:text-slate-400 text-xs mt-1">Ingrédients simplement évités par goût ou conviction. Moins prioritaires que les allergies.</p>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">Ajoute les ingrédients à éviter, un par un :</p>
        <ExclusionsEditor listKey="global" value={p.globalExclusions} onChange={(arr) => updateProfile({globalExclusions: arr})} />
      </div>
    )},
    {title:"Budget & contraintes pratiques", content: (
      <div className="space-y-4">
        <div>
          <label className="text-sm font-medium block mb-1">Budget hebdomadaire maximal (€)</label>
          <input type="number" min="0" value={p.budgetWeekly}
            onChange={e=>updateProfile({budgetWeekly: parseInt(e.target.value)||0})}
            className="border rounded px-3 py-2 w-40" />
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Une alerte s'affichera si le menu dépasse ce montant.</p>
        </div>
        <div>
          <label className="text-sm font-medium block mb-2">⏱ Temps de préparation max par repas (minutes)</label>
          <div className="flex flex-wrap gap-4 items-end">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400 block mb-1">Semaine (lundi-vendredi)</label>
              <input type="number" min="10" max="180" step="5" value={p.maxPrepMinutes}
                onChange={e=>updateProfile({maxPrepMinutes: parseInt(e.target.value)||45})}
                className="border rounded px-3 py-2 w-32" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400 block mb-1">Weekend (samedi-dimanche)</label>
              <input type="number" min="10" max="240" step="5" value={p.maxPrepMinutesWeekend ?? p.maxPrepMinutes ?? 90}
                onChange={e=>updateProfile({maxPrepMinutesWeekend: parseInt(e.target.value)||90})}
                className="border rounded px-3 py-2 w-32" />
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            En semaine les actifs ont peu de temps (45 min typique). Le weekend permet plus de cuisine (plats mijotés, batch, recettes familiales). Si tu mets la même valeur partout, l'app fonctionne comme avant.
          </p>
        </div>
        <div>
          <label className="text-sm font-medium block mb-2">Équipement disponible</label>
          <EquipmentTiles selected={p.equipment}
            onToggle={(id, active) => updateProfile({equipment: active ? p.equipment.filter(x => x !== id) : [...p.equipment, id]})} />
        </div>
        {/* V2.40.0 (issue #2) — Cuisines préférées dans onboarding (parité avec Settings, leçon #18) */}
        <div>
          <label className="text-sm font-medium block mb-2">
            🌍 Cuisines préférées <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">(facultatif, max 3)</span>
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
            Choisis jusqu'à 3 cuisines pour booster leur présence dans les menus. Modifiable plus tard dans Paramètres.
          </p>
          <CuisineTiles selected={p.preferredCuisines || []}
            onToggle={(id, active) => { const cur = p.preferredCuisines || []; updateProfile({preferredCuisines: active ? cur.filter(x => x !== id) : [...cur, id]}); }} />
        </div>
      </div>
    )},
  ];

  return (
    <div className="max-w-3xl mx-auto">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Bienvenue 👋</h2>
        <p className="text-slate-600 dark:text-slate-300">Quelques minutes pour configurer votre profil familial.</p>
      </div>
      <div className="flex gap-2 mb-6">
        {steps.map((s, i) => (
          <div key={i} className={`flex-1 h-2 rounded ${i <= step ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-700"}`}></div>
        ))}
      </div>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-6">
        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-4">
          Étape {step+1}/{steps.length} — {steps[step].title}
        </h3>
        {steps[step].content}
        <div className="flex justify-between mt-6">
          <button onClick={()=>setStep(Math.max(0, step-1))}
            disabled={step===0}
            className="px-4 py-2 text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:text-slate-100 disabled:opacity-30">
            ← Retour
          </button>
          {step < steps.length-1 ? (
            <button onClick={()=>setStep(step+1)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2 rounded-md font-medium">
              Continuer →
            </button>
          ) : (
            <button onClick={onDone}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2 rounded-md font-medium">
              Générer mon premier menu 🚀
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ----- Menu View -----------------------------------------------------------
// V2.126.0 — Annonce de la nouvelle interface (bêta) dans l'interface
// classique : « Essayer » (bascule, mêmes données) ou « Plus tard » (masquée
// pour de bon sur cet appareil). Préférence d'affichage, non chiffrée.
// V2.129.0 — Annonce unique après la migration vers la liste UE des 14
// allergènes : dit qui a reçu « Arachide » / « Mollusques » automatiquement
// (par prudence, l'ancienne case les incluait) et comment les retirer.
function AllergenNoticeBanner({profile, onDismiss, onOpen}) {
  const notice = profile?.allergenNotice;
  if (!Array.isArray(notice) || !notice.length) return null;
  return (
    <div role="alert" className="no-print mb-4 bg-red-50 dark:bg-red-950 border border-red-300 dark:border-red-700 rounded-lg p-4 text-sm text-red-900 dark:text-red-100">
      <p className="font-bold mb-1">⚠ Allergies : la liste suit maintenant les 14 allergènes européens</p>
      <p className="mb-2">« Arachide (cacahuète) » et « Mollusques » ont leur propre case (avant, ils étaient compris dans « Fruits à coque » et « Crustacés »). Ont été ajoutés <strong>par prudence</strong>, pour que rien ne change dans les menus :</p>
      <ul className="list-disc pl-5 mb-2">
        {notice.map((n, i) => (
          <li key={i}><strong>{n.who || "Toute la famille"}</strong> : {n.added.map(a => dataRef.allergenLabel(a)).join(", ")}</li>
        ))}
      </ul>
      <p className="mb-3">Si une personne n'est pas concernée, décoche la case dans Mon foyer. Nouvelles cases disponibles : Céleri, Lupin, Sulfites.</p>
      <div className="flex flex-wrap gap-2">
        <button onClick={onOpen} className="bg-red-700 hover:bg-red-800 text-white px-3 py-1.5 rounded text-sm font-medium">Vérifier les allergies</button>
        <button onClick={onDismiss} className="px-3 py-1.5 rounded text-sm underline">J'ai compris</button>
      </div>
    </div>
  );
}

// V2.135.0 — Annonce unique quand la nouvelle interface arrive PAR DÉFAUT
// (pas choisie) : rassure (mêmes données) et offre le retour en un geste.
function DefaultUiNotice() {
  const KEY = "menu-ig-bas-v3-defaut-vu";
  const [hidden, setHidden] = useState(() => { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } });
  if (!window.__V3_BY_DEFAULT || hidden) return null;
  const ok = () => { try { localStorage.setItem(KEY, "vu"); } catch (e) { /* stockage indisponible */ } setHidden(true); };
  const back = () => { try { localStorage.setItem("menu-ig-bas-v3ui", "off"); localStorage.setItem(KEY, "vu"); } catch (e) { /* idem */ } window.location.reload(); };
  return (
    <div role="status" className="no-print mb-4 bg-brand-soft text-ink border border-line rounded-card p-4 flex flex-wrap items-center gap-3">
      <span className="text-2xl" aria-hidden="true">✨</span>
      <p className="flex-1 min-w-[220px] text-sm">
        <strong>Bienvenue dans la nouvelle interface.</strong> Tes menus, notes, listes et réglages sont les mêmes.
        Tu peux revenir à l'ancienne à tout moment (Paramètres → Technique).
      </p>
      <button onClick={ok} className="bg-brand text-brand-on px-4 py-2 rounded-full text-sm font-semibold">J'ai compris</button>
      <button onClick={back} className="text-sm underline text-muted">Revenir à l'ancienne</button>
    </div>
  );
}

function NewUiAnnouncement() {
  const KEY = "menu-ig-bas-v3-annonce";
  const [hidden, setHidden] = useState(() => { try { return !!localStorage.getItem(KEY); } catch (e) { return true; } });
  if (window.__V3_UI || hidden) return null;
  const dismiss = () => { try { localStorage.setItem(KEY, "vu"); } catch (e) { /* stockage indisponible */ } setHidden(true); };
  const tryIt = () => { try { localStorage.setItem("menu-ig-bas-v3ui", "on"); localStorage.setItem(KEY, "vu"); } catch (e) { /* idem */ } window.location.reload(); };
  return (
    <div className="no-print bg-emerald-50 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-700 rounded-lg p-4 flex flex-wrap items-center gap-3">
      <span className="text-2xl" aria-hidden="true">✨</span>
      <p className="flex-1 min-w-[220px] text-sm text-emerald-900 dark:text-emerald-100">
        <strong>Nouvelle interface disponible</strong> : plus lisible, photos des recettes, planning jour par jour sur téléphone.
        Tes données restent les mêmes et tu peux revenir en arrière à tout moment.
      </p>
      <button onClick={tryIt} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">Essayer</button>
      <button onClick={dismiss} className="text-sm text-emerald-800 dark:text-emerald-200 underline">Plus tard</button>
    </div>
  );
}

// V2.183.0 — Refonte étape C (inspirée de la maquette d'Anyl, charte conservée) :
// un jour à la fois, chaque repas en carte avec ses actions écrites en toutes
// lettres (Changer, Garder, Présents, Invités, ⋯). Rien n'est perdu : « Choisir
// dans la liste », apéro et mode fête sont dans « ⋯ » ; journée à l'extérieur et
// compétition restent sur la date. Interface classique : rendu historique inchangé.
function V3PlanningDay({day, date, slot, attendance, profile, profileMeals, dessertTime, season, dayCg, tier, adjustedCgTarget, targetLabel,
  isFeastDay, isCompDay, cgTarget, compPhase, compOtherWeek, isAllExternal, more, setMore, onToggleExternal, onCompetition, onRecipe,
  onChange, onPick, onLock, onPresence, onGuests, onApero, onFeast, onRegenApero, onClearApero, onFeastPick, onFeastRegen, onFeastOff}) {
  const nAll = profile.members.length;
  const tierPill = tier === "low" ? "bg-emerald-600" : tier === "medium" ? "bg-amber-500" : tier === "high" ? "bg-red-600" : "bg-slate-500";
  const title = date.toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long"});
  const chip = "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition";
  const act = "flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-bold leading-tight transition disabled:opacity-35 disabled:cursor-not-allowed";
  const actOff = "bg-surface-2 text-ink hover:bg-brand-soft";
  const actOn = "bg-brand text-brand-on";
  const photo = (rec, icon) => (
    <span className="relative block w-28 sm:w-full shrink-0 self-stretch sm:aspect-[2/1] bg-surface-2 overflow-hidden">
      {rec?.photo
        ? <><img src={rec.photo} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
            <span className="absolute right-1 bottom-1 text-[9px] leading-none bg-black/55 text-white px-1 py-0.5 rounded" title="Image générée par IA">IA</span></>
        : <span className="absolute inset-0 flex items-center justify-center text-4xl opacity-60" aria-hidden="true">{icon}</span>}
    </span>
  );
  const mealTag = (icon, label, cls = "bg-surface/95 text-ink") => (
    <span className={`absolute left-2 top-2 z-10 px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-sm ${cls}`}>{icon} {label}</span>
  );
  // Une carte de repas (ou de dessert)
  const mealCard = (mk, icon, label, recipe) => {
    const locked = !!slot.locked?.[mk];
    const att = attendance[mk];
    const nPresent = att == null ? nAll : att.length;
    const partial = att != null && nPresent < nAll;
    const isExternal = att != null && nPresent === 0;
    const guestN = totalGuestCount(slot.guests?.[mk]);
    const guestNote = slot.guestNote?.[mk];
    const isMain = mk === "lunch" || mk === "dinner";
    const feastHere = isMain && slotIsFeastOnMeal(slot, mk);
    const otherFeast = slotFeastMeal(slot);
    const feastBlocked = !!otherFeast && otherFeast !== mk;
    const adv = recipe ? recipeAdvanceInfo(recipe) : null;
    const conflicts = recipe && isMain ? recipeExclusionConflicts(recipe, effectiveExclusions(profile, null)) : [];
    const moreKey = `${day}:${mk}`;
    const moreOpen = more === moreKey;
    return (
      <div key={mk} className={`relative bg-surface rounded-card shadow-card border overflow-visible flex flex-col ${locked ? "border-gold ring-1 ring-gold" : "border-line"} ${isExternal ? "opacity-70" : ""}`}>
        <div className="relative flex sm:flex-col rounded-t-card overflow-hidden">
          {mealTag(icon, label)}
          {photo(recipe, icon)}
          <div className="flex-1 min-w-0 p-3 sm:px-4 pt-9 sm:pt-3">
            {recipe ? (
              <button type="button" onClick={() => onRecipe(recipe.id, mk)} className="text-left w-full group">
                <span className="block font-title text-[17px] sm:text-lg font-semibold leading-snug text-ink group-hover:text-brand">
                  {cookedEntry(slot, mk, recipe.id) && <span title="Cuisiné" className="mr-1">✅</span>}{recipe.name}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
                  <span>⏱ {recipeTimeLabel(recipe)}</span><span>🔥 {recipe.kcal} kcal</span>
                  {(recipe.tags || []).includes("batch-friendly") && <span title="Se prépare à l'avance, se garde 3-4 jours au frigo">🍱 Batch</span>}
                </span>
              </button>
            ) : <p className="text-muted italic text-sm">— rien de prévu</p>}
            <div className="mt-1.5 flex flex-wrap gap-1">
              {isExternal && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-100">🌃 Repas extérieur</span>}
              {partial && !isExternal && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100">👥 {nPresent}/{nAll} présents</span>}
              {guestN > 0 && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-fuchsia-100 text-fuchsia-900 dark:bg-fuchsia-900 dark:text-fuchsia-100">🎉 +{guestN} invité{guestN > 1 ? "s" : ""}{guestNote ? ` · ${guestNote}` : ""}</span>}
              {feastHere && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-900 dark:bg-rose-900 dark:text-rose-100">🍾 Repas festif</span>}
              {adv && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" title={`À préparer ${adv.label}`}>{adv.icon} {adv.shortLabel} à l'avance</span>}
              {recipe && recipeIsOutOfSeason(recipe, season) && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" title={`Hors saison (${SEASON_FR[season]} en cours)`}>⚠ Hors saison</span>}
              {conflicts.length > 0 && <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100" title="Pas assez de recettes sans cet ingrédient : l'exclusion a été relâchée">🚫 Contient : {conflicts.join(", ")}</span>}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-5 gap-1 p-2 mt-auto">
          <button type="button" onClick={() => onChange(mk)} className={`${act} ${actOff}`} title={feastHere ? "Repiocher dans le pool festif" : "Changer pour une autre recette au hasard"}>
            <span className="text-base leading-none" aria-hidden="true">🎲</span>Changer</button>
          <button type="button" onClick={() => onLock(mk)} aria-pressed={locked} className={`${act} ${locked ? actOn : actOff}`}
            title={locked ? "Gardé : ce repas ne bouge pas quand tu régénères. Touche pour le libérer." : "Garder ce repas quand tu régénères la semaine"}>
            <span className="text-base leading-none" aria-hidden="true">{locked ? "🔒" : "🔓"}</span>{locked ? "Gardé" : "Garder"}</button>
          <button type="button" onClick={() => onPresence(mk)} className={`${act} ${partial || isExternal ? "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" : actOff}`}
            title={partial ? `${nPresent}/${nAll} présents` : isExternal ? "Repas pris à l'extérieur" : "Qui mange à ce repas ? (tous présents)"}>
            <span className="text-base leading-none" aria-hidden="true">👥</span>{isExternal ? "Dehors" : partial ? `${nPresent}/${nAll}` : "Présents"}</button>
          <button type="button" onClick={() => onGuests(mk)} disabled={isExternal} className={`${act} ${guestN > 0 ? "bg-fuchsia-100 text-fuchsia-900 dark:bg-fuchsia-900 dark:text-fuchsia-100" : actOff}`}
            title={guestN > 0 ? `${guestN} invité(s) — touche pour modifier` : "Ajouter des invités à ce repas"}>
            <span className="text-base leading-none" aria-hidden="true">🎉</span>{guestN > 0 ? `+${guestN}` : "Invités"}</button>
          <div className="relative">
            <button type="button" onClick={() => setMore(moreOpen ? null : moreKey)} aria-expanded={moreOpen} aria-label={`Plus d'options : ${label}`}
              className={`${act} ${moreOpen ? actOn : actOff} w-full h-full`}>
              <span className="text-base leading-none" aria-hidden="true">⋯</span>Plus</button>
            {moreOpen && <div className="fixed inset-0 z-20" onClick={() => setMore(null)} aria-hidden="true" />}
            {moreOpen && (
              <div role="menu" className="absolute right-0 bottom-full mb-1 z-30 w-60 bg-surface text-ink rounded-2xl shadow-lg border border-line p-1.5 text-sm">
                <button role="menuitem" type="button" onClick={() => { setMore(null); onPick(mk); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-surface-2">🔀 Choisir dans la liste</button>
                {isMain && !slotApero(slot) && !feastHere && (
                  <button role="menuitem" type="button" disabled={isExternal} onClick={() => { setMore(null); onApero(mk); }} className="w-full text-left px-3 py-2 rounded-xl hover:bg-surface-2 disabled:opacity-40">🥂 Ajouter un apéro</button>
                )}
                {isMain && !slotApero(slot) && (
                  <button role="menuitem" type="button" disabled={isExternal || feastBlocked} onClick={() => { setMore(null); onFeast(mk); }}
                    title={feastBlocked ? `Mode fête déjà actif sur le ${otherFeast === "lunch" ? "déjeuner" : "dîner"}` : ""}
                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-surface-2 disabled:opacity-40">🍾 {feastHere ? "Arrêter le mode fête" : "Mode fête (entrée, plat, dessert)"}</button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };
  const aperoCard = (hostMeal) => {
    const apero = slot.apero;
    const recs = apero.recipeIds.map(id => RECIPES.find(r => r.id === id)).filter(Boolean);
    const n = totalGuestCount(apero.guests);
    return (
      <div key={`apero-${hostMeal}`} className="bg-surface rounded-card shadow-card border border-line p-4 flex flex-col gap-2">
        <p className="font-title text-lg font-semibold">🥂 Apéro {aperoLabel(apero)}{n > 0 && <span className="ml-2 text-sm font-sans font-bold text-fuchsia-700 dark:text-fuchsia-300">🎉 +{n}</span>}</p>
        {apero.note && <p className="text-sm italic text-muted">{apero.note}</p>}
        <ul className="text-sm space-y-1">
          {recs.map(r => <li key={r.id}><button type="button" onClick={() => onRecipe(r.id, "snack")} className="text-left hover:text-brand">• {r.name}</button></li>)}
        </ul>
        <div className="grid grid-cols-3 gap-1 mt-auto">
          <button type="button" onClick={() => onApero(hostMeal)} className={`${act} ${actOff}`}><span className="text-base leading-none" aria-hidden="true">✏</span>Modifier</button>
          <button type="button" onClick={onRegenApero} className={`${act} ${actOff}`}><span className="text-base leading-none" aria-hidden="true">🎲</span>Changer</button>
          <button type="button" onClick={onClearApero} className={`${act} ${actOff}`}><span className="text-base leading-none" aria-hidden="true">🗑</span>Retirer</button>
        </div>
      </div>
    );
  };
  const feastCard = (m, feastObj) => {
    const parts = [["entry", "🥗", "Entrée", feastObj.entryId], ["main", "🍽", "Plat", feastObj.mainId], ["dessert", "🍰", "Dessert", feastObj.dessertId]]
      .map(([k, ic, lb, id]) => [k, ic, lb, id ? RECIPES.find(r => r.id === id) : null]).filter(x => x[3]);
    const att = attendance[m.key];
    const nPresent = att == null ? nAll : att.length;
    const n = totalGuestCount(slot.feast?.guests);
    return (
      <div key={m.key} className="sm:col-span-2 bg-surface rounded-card shadow-card border border-rose-300 dark:border-rose-800 p-4">
        <p className="font-title text-lg font-semibold text-rose-800 dark:text-rose-200">🍾 Fête {m.key === "lunch" ? "du midi" : "du soir"} · {feastObj.services} services{n > 0 && <span className="ml-2 text-sm font-sans font-bold text-fuchsia-700 dark:text-fuchsia-300">🎉 +{n}</span>}</p>
        {slot.feast?.note && <p className="text-sm italic text-muted">{slot.feast.note}</p>}
        <div className="grid sm:grid-cols-3 gap-3 mt-3">
          {parts.map(([k, ic, lb, rec]) => (
            <div key={k} className="rounded-2xl border border-line overflow-hidden flex flex-col">
              <div className="relative flex sm:flex-col">{mealTag(ic, lb)}{photo(rec, ic)}
                <button type="button" onClick={() => onRecipe(rec.id, m.key)} className="flex-1 text-left p-3 pt-9 sm:pt-3 font-title font-semibold leading-snug hover:text-brand">{rec.name}
                  <span className="block font-sans font-normal text-xs text-muted mt-1">⏱ {recipeTimeLabel(rec)} · 🔥 {rec.kcal} kcal</span></button>
              </div>
              <div className="grid grid-cols-2 gap-1 p-2 mt-auto">
                <button type="button" onClick={() => onFeastRegen(k)} className={`${act} ${actOff}`}><span className="text-base leading-none" aria-hidden="true">🎲</span>Changer</button>
                <button type="button" onClick={() => onFeastPick(k, rec, m.key)} className={`${act} ${actOff}`}><span className="text-base leading-none" aria-hidden="true">🔀</span>Choisir</button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <button type="button" onClick={() => onPresence(m.key)} className={`${chip} border-line hover:border-brand`}>👥 {att != null && nPresent < nAll ? `${nPresent}/${nAll} présents` : "Présents"}</button>
          <button type="button" onClick={onFeastOff} className={`${chip} border-rose-300 text-rose-700 dark:text-rose-300 hover:border-rose-500`}>🍾 Arrêter le mode fête</button>
        </div>
      </div>
    );
  };
  const cards = [];
  profileMeals.forEach(m => {
    const hostApero = aperoMealOf(slot) === m.key;
    if (slotIsAperoDinatoireOnMeal(slot, m.key)) { cards.push(aperoCard(m.key)); return; }
    const feastObj = slotFeastObj(slot);
    if (feastObj && feastObj.meal === m.key && feastObj.services >= 2) { cards.push(feastCard(m, feastObj)); return; }
    if (hostApero && slot.apero?.mode === "sec") cards.push(aperoCard(m.key));
    cards.push(mealCard(m.key, m.icon, m.label, RECIPES.find(r => r.id === slot[m.key])));
    if (m.key === dessertTime) cards.push(mealCard("dessert", "🍰", "Dessert", RECIPES.find(r => r.id === slot.dessert)));
  });
  return (
    <section aria-label={title}>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 mb-3">
        <div className="min-w-0">
          <h2 className="font-title text-2xl sm:text-3xl font-semibold leading-tight first-letter:uppercase">{title}</h2>
          <p className="text-xs text-muted mt-0.5" title="Charge glycémique cumulée du jour. Référence Harvard School of Public Health ; le profil le plus contraignant du foyer fixe la cible.">
            <span className={`inline-block mr-1.5 px-2 py-0.5 rounded-full text-white font-bold ${tierPill}`}>{dayCg.covered > 0 ? `${dayCg.cg} CG` : "— CG"} · cible ≤ {adjustedCgTarget.low}</span>
            {targetLabel.replace(/^Cible CG ≤ \d+\/j /, "")}
            {isFeastDay && " · jour de fête (cible relâchée)"}{isCompDay && " · lendemain/veille de fête (cible réduite)"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onToggleExternal} aria-pressed={isAllExternal}
            title={isAllExternal ? "Restaurer la présence sur toute la journée" : "Toute la journée à l'extérieur : rien à préparer, exclu des courses et du budget"}
            className={`${chip} ${isAllExternal ? "bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-900 dark:text-sky-100" : "bg-surface border-line text-ink hover:border-brand"}`}>
            🌃 {isAllExternal ? "Journée dehors · annuler" : "Journée à l'extérieur"}</button>
          <button type="button" onClick={onCompetition}
            title={compPhase ? `${competitionPhaseLabel(compPhase.phase)} — touche pour modifier la compétition` : "Marquer ce jour comme jour de compétition (adaptation J-3 à J+2 automatique)"}
            className={`${chip} ${compPhase ? "bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900 dark:text-amber-100" : "bg-surface border-line text-ink hover:border-brand"}`}>
            {compPhase ? <>{competitionPhaseIcon(compPhase.phase)} {competitionPhaseLabel(compPhase.phase)}{compOtherWeek ? ` (${formatDateFR(compPhase.eventDate)})` : ""}</> : <>🏆 Compétition</>}</button>
        </div>
      </div>
      {isAllExternal && <p className="mb-3 text-sm text-muted">Toute la journée est prise à l'extérieur : rien à cuisiner, rien sur la liste de courses.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">{cards}</div>
    </section>
  );
}

function MenuView({state, currentWeek, setCurrentWeek, currentMenu, isShoppingDayFallback, regenerate, regenerateSlot, toggleLock, replaceSlot, onSelectRecipe, onPrint, onPdf, pdfBusy, onShopping, setAttendance, setSlotGuests, setSlotApero, clearSlotApero, regenerateSlotApero, enableSlotFeast, disableSlotFeast, regenerateFeastMeal, regenerateFeastPart, replaceFeastPart, setCompetitionEvent, clearCompetitionEvent, toggleDayExternal, toggleBatchActiveForWeek, setJournalField}) {
  const [replacePanel, setReplacePanel] = useState(null); // {day, meal}
  // V2.120.0 (refonte 1E) — Nouvelle interface sur téléphone : un seul jour à la
  // fois (sélecteur + balayage), aujourd'hui par défaut ; la semaine reste en
  // 7 colonnes sur ordinateur. null = « aujourd'hui si dans la semaine, sinon 1er jour ».
  const [v3Day, setV3Day] = useState(null);
  const v3Swipe = useRef(null);
  // Clé = date (et non l'objet Date) : un re-calage de currentWeek sur la même
  // semaine (ex. au démarrage) ne doit pas effacer le jour choisi.
  useEffect(() => { setV3Day(null); }, [currentWeek ? new Date(currentWeek).toDateString() : ""]);
  const [attendancePanel, setAttendancePanel] = useState(null); // {day, meal}
  const [guestPanel, setGuestPanel] = useState(null); // V2.75.0 (#79) {day, meal}
  const [aperoPanel, setAperoPanel] = useState(null); // V2.76.0 (#80) {day}
  const [feastPanel, setFeastPanel] = useState(null); // V2.78.x (#81 V2) {day, meal}
  const [competitionPanel, setCompetitionPanel] = useState(null); // V2.85.0 (#76 L3) {day}
  const [v3More, setV3More] = useState(null); // V2.183.0 — menu « ⋯ » ouvert : "jour:repas"
  const endOfWeek = addDays(currentWeek, 6);
  const cost = estimateWeekCost(currentMenu, state.profile);
  // V2.61.1 / V2.72.1 — Cible budget ajustée au prorata des slots non
  // externalisés (cf weekAttendanceRatio). Factorisé en helper partagée
  // avec MonthView (#90).
  const budgetAdjust = (() => {
    if (!state.profile.budgetWeekly || state.profile.budgetWeekly <= 0) return {ratio: 1, target: 0};
    const ratio = weekAttendanceRatio(currentMenu, state.profile);
    return {ratio, target: state.profile.budgetWeekly * ratio};
  })();
  const adjustedBudget = budgetAdjust.target || state.profile.budgetWeekly;
  // Bandeau budget V2.11.0 : 4 paliers selon le ratio cost/cible_ajustée vs tolérance.
  // - "under"   : ≤ 95% (vert clair, économies)
  // - "ok"      : 95-105% (vert, sur cible)
  // - "soft-over": 105% - (1+tolerance) (ambre, dans la marge)
  // - "hard-over": > (1+tolerance) (rouge, l'optimiseur n'a pas trouvé d'alternative)
  const budgetTier = (() => {
    if (!adjustedBudget || adjustedBudget <= 0) return null;
    const ratio = cost / adjustedBudget;
    const tol  = (state.profile.budgetTolerance ?? 10) / 100;
    if (ratio <= 0.95) return "under";
    if (ratio <= 1.05) return "ok";
    if (ratio <= 1 + tol) return "soft-over";
    return "hard-over";
  })();
  const season = getSeason(currentWeek);
  const profileMeals = getMealsForProfile(state.profile);
  const dessertTime = state.profile.dessertTime || "dinner";

  const hasAny = DAYS.some(d => currentMenu[d]?.breakfast || currentMenu[d]?.lunch || currentMenu[d]?.dinner);

  // V2.48.0 (issue #12 Phase 2) — État effectif du mode batch pour cette
  // semaine = override hebdo > préférence globale du foyer.
  const batchActiveThisWeek = (() => {
    const wkActive = currentMenu.batchCookingActive;
    if (typeof wkActive === "boolean") return wkActive;
    return !!state.profile.batchCookingEnabled;
  })();

  // V2.52.0 (issue #24) — Clé de la semaine courante pour le journal.
  const journalWeekKey = weekKey(currentWeek, state.profile?.shoppingDay ?? 1);
  const journalEnabled = !!state.profile.journalEnabled;

  // V2.164.0 — Largeur max = 7 jours × 240 px + 6 espaces de 12 px = 1752 px,
  // centrée dans la zone à droite du menu latéral.
  // V2.184.0 — Refonte étape C bis : sections nommées pour composer deux mises en
  // page (classique inchangée ; V3 = « Ma semaine », jour tout de suite, colonne à droite).
  const toolsJsx = (<>
            {(() => {
              const wkActive = currentMenu.batchCookingActive;
              const isActive = typeof wkActive === "boolean" ? wkActive : !!state.profile.batchCookingEnabled;
              const target = state.profile.batchCookingTarget ?? 5;
              const dayLbl = SHOPPING_DAY_LABELS[state.profile.batchCookingDay ?? 2];
              return (
                <ToolIcon icon="🍱" label={isActive ? `Batch ${target}/7` : "Batch"} onClick={toggleBatchActiveForWeek}
                  pressed={isActive} colors={isActive ? ["#fef3c7", "#fcd34d"] : null}
                  title={isActive
                    ? `Mode batch activé cette semaine : au moins ${target} jours sur 7 avec des plats à préparer à l'avance, session prévue ${dayLbl}. Touche pour le désactiver cette semaine.`
                    : "Mode batch désactivé cette semaine. Touche pour l'activer : le menu privilégiera les plats à préparer à l'avance."} />
              );
            })()}
            <ToolIcon icon="🖨" label="Imprimer" onClick={onPrint} title="Imprimer le menu de la semaine" />
            <ToolIcon icon={pdfBusy ? "⏳" : "📄"} label="PDF" onClick={onPdf} disabled={pdfBusy}
              title="Télécharger le menu de la semaine en PDF (.pdf)" />
  </>);
  const secFallback = <>
      {/* V2.80.2 (#65) — Bandeau d'avertissement si menu chargé via fallback rétrocompat shoppingDay */}
      {isShoppingDayFallback && (
        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-md p-3 flex items-start gap-2">
          <span className="text-2xl flex-shrink-0">⚠</span>
          <div className="flex-1">
            <p className="text-sm text-amber-900 dark:text-amber-100">
              <strong>Menu en mode rétrocompat.</strong> Ce menu a été généré pour une fenêtre lundi-dimanche.
              Régénère la semaine pour aligner le contenu sur ton jour des courses actuel
              ({SHOPPING_DAY_LABELS[state.profile?.shoppingDay ?? 1]}).
            </p>
          </div>
          <button onClick={() => regenerate({keepLocked: false})}
            className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-xs font-medium flex-shrink-0">
            <RefreshIcon /> Régénérer
          </button>
        </div>
      )}
  </>;
  const secPool = <>
      <PoolDiagnostic profile={state.profile} currentWeek={currentWeek} />
  </>;
  const secJournal = <>
      {journalEnabled && !window.__V3_UI && (
        <JournalEntry state={state} currentWeekKey={journalWeekKey} setJournalField={setJournalField} />
      )}
      {journalEnabled && !window.__V3_UI && (
        <JournalHistory state={state} currentWeek={currentWeek} profile={state.profile} />
      )}
  </>;
  const secLeftovers = <>
      {!batchActiveThisWeek && (
        <LeftoverSuggestions
          state={state}
          currentMenu={currentMenu}
          currentWeek={currentWeek}
          profile={state.profile}
          replaceSlot={replaceSlot}
          toggleLock={toggleLock}
          onSelectRecipe={onSelectRecipe} />
      )}
      {batchActiveThisWeek && (
        <BatchPreparation
          currentMenu={currentMenu}
          profile={state.profile}
          currentWeek={currentWeek}
          onSelectRecipe={onSelectRecipe} />
      )}
  </>;
  const secWeekBar = <>
      {/* V2.142.0 — Barre de la semaine épurée : navigation + budget (bulle au tap),
          actions principales en boutons, outils secondaires en icônes. */}
      {/* V2.142.1 — Téléphone : semaine + actions sur la 1re ligne, budget dessous,
          outils centrés en bas. Ordinateur : mêmes lignes, actions et outils à droite. */}
      {/* V2.145.0 — Ordinateur : semaine à gauche, budget à droite ; actions et outils dessous. */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-3 sm:p-4 grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-3">
          <div className="col-start-1 row-start-1 flex items-center gap-1 min-w-0">
            <button onClick={()=>setCurrentWeek(addDays(currentWeek,-7))} aria-label="Semaine précédente"
              className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-full text-xl leading-none text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600">‹</button>
            <div className="px-1 min-w-0">
              <p className="font-bold text-[15px] sm:text-lg text-slate-800 dark:text-slate-100 leading-tight">{currentWeek.getMonth() === endOfWeek.getMonth() ? currentWeek.getDate() : formatShort(currentWeek)} – {formatShort(endOfWeek)}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{SEASON_FR[season]} · {state.profile.members.length} pers<span className="hidden sm:inline">onne{state.profile.members.length>1?"s":""}</span><span className="sm:hidden">.</span></p>
            </div>
            <button onClick={()=>setCurrentWeek(addDays(currentWeek,7))} aria-label="Semaine suivante"
              className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-full text-xl leading-none text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600">›</button>
          </div>
          <div className="col-start-2 row-start-1 sm:col-start-1 sm:row-start-2 flex flex-col sm:flex-row gap-1.5 sm:gap-2 justify-self-end sm:justify-self-start">
            <button onClick={() => regenerate({keepLocked:true})}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs sm:text-sm font-semibold"
              title="Nouveau menu (les repas verrouillés 🔒 sont gardés)">
              <RefreshIcon /> Régénérer
            </button>
            <button onClick={onShopping} aria-label="Liste de courses"
              className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-1.5 sm:px-4 sm:py-2 rounded-full text-xs sm:text-sm font-semibold">
              🛒 <span className="sm:hidden">Courses</span><span className="hidden sm:inline">Liste de courses</span>
            </button>
          </div>
          <div className="col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-self-end">
            <BudgetChip cost={cost} adjustedBudget={adjustedBudget} budgetTier={budgetTier}
              budgetAdjust={budgetAdjust} profile={state.profile} currentMenu={currentMenu} />
          </div>
          <div className="col-span-2 row-start-3 sm:col-span-1 sm:col-start-2 sm:row-start-2 flex items-end justify-center sm:justify-end gap-2">
            {toolsJsx}
          </div>
      </div>
  </>;
  const secBanners = <>
      {/* V2.69.0 (issue #75) — Bandeau recos nutritionnelles OMS/WCRF/PNNS */}
      {hasAny && <NutritionBanner currentMenu={currentMenu} profile={state.profile} />}

      {/* V2.92.0 (issue #10) — Bannière fallback exclusions */}
      {hasAny && <ExclusionFallbackBanner currentMenu={currentMenu} profile={state.profile} />}
  </>;
  const secEmpty = <>
      {!hasAny && (
        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-12 text-center">
          <p className="text-slate-600 dark:text-slate-300 mb-4">Aucun menu pour cette semaine.</p>
          <button onClick={() => regenerate({keepLocked:false})}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-md font-medium">
            Générer automatiquement 🎲
          </button>
        </div>
      )}
  </>;
  const secDays = <>
      {hasAny && (() => {
        const cgTarget = householdCgTarget(state.profile);
        const cgLimitMember = householdCgLimitingMember(state.profile);
        const targetLabel = cgLimitMember
          ? `Cible CG ≤ ${cgTarget.low}/j (${cgLimitMember.name} — ${HEALTH_PROFILE_LABELS[cgLimitMember.healthProfile]})`
          : `Cible CG ≤ ${cgTarget.low}/j (foyer sans contraintes)`;
        return (
        <>
        <div className={`${window.__V3_UI ? "hidden " : ""}bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded-lg p-2 text-xs text-emerald-800 dark:text-emerald-200 mb-3`} title="Charge glycémique cumulée par jour. Référence Harvard School of Public Health. Le seuil du foyer = MIN des seuils par membre (le profil le plus contraignant gagne).">
          🩺 {targetLabel}
        </div>
        {(() => {
          if (!window.__V3_UI) return null;
          const ordered = daysOrderedFor(state.profile.shoppingDay ?? 1);
          const todayIdx = ordered.days.findIndex((_, i) => addDays(currentWeek, i).toDateString() === new Date().toDateString());
          const sel = v3Day ?? Math.max(0, todayIdx);
          // V2.183.0 — Refonte étape C : les 7 jours en bandeau (aussi sur ordinateur),
          // avec la CG du jour ; un seul jour affiché en dessous.
          const sdS = state.profile.shoppingDay ?? 1;
          const slotAtS = makeSlotAt(state.menus, sdS, {wk: weekKey(currentWeek, sdS), menu: currentMenu});
          return (
            <div className="grid grid-cols-7 gap-1 sm:gap-2 pt-2 pb-1 mb-2" role="tablist" aria-label="Jour affiché">
              {ordered.days.map((day, i) => {
                const d = addDays(currentWeek, i);
                const active = i === sel;
                const dcg = computeDayCg(currentMenu, day, state.profile);
                const tgt = dayCgTargetWithFeastAt(slotAtS, d, cgTarget);
                const t = dayCgTier(dcg.covered > 0 ? dcg.cg : null, tgt);
                const dot = t === "low" ? "bg-emerald-600" : t === "medium" ? "bg-amber-500" : t === "high" ? "bg-red-600" : "bg-slate-400";
                const att = currentMenu[day]?.attendance || {};
                const out = getAllActiveSlots(state.profile).every(k => Array.isArray(att[k]) && att[k].length === 0);
                const comp = competitionPhaseAt(slotAtS, d);
                return (
                  <button key={day} role="tab" aria-selected={active} onClick={() => setV3Day(i)}
                    aria-label={`${d.toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long"})}${i === todayIdx ? " (aujourd'hui)" : ""}`}
                    className={`relative min-w-0 flex flex-col items-center pt-2 pb-1.5 rounded-2xl border transition ${
                      active ? "bg-brand text-brand-on border-brand shadow-card" : `bg-surface text-ink hover:border-brand ${i === todayIdx ? "border-gold" : "border-line"}`}`}>
                    {i === todayIdx && <span className="absolute -top-2 px-1.5 rounded-full bg-gold text-[#17332B] text-[9px] sm:text-[10px] font-bold leading-4 whitespace-nowrap"><span className="sm:hidden">Auj.</span><span className="hidden sm:inline">Aujourd'hui</span></span>}
                    <span className={`text-[10px] sm:text-xs font-bold uppercase tracking-wide ${active ? "" : "text-muted"}`}>{ordered.daysShort[i].slice(0, 3)}</span>
                    <span className="font-title text-lg sm:text-2xl font-semibold leading-tight">{d.getDate()}</span>
                    <span className="flex items-center gap-1 h-4 text-[10px] sm:text-[11px] font-bold">
                      {out ? <span title="Journée à l'extérieur">🌃</span> : comp ? <span title={competitionPhaseLabel(comp.phase)}>{competitionPhaseIcon(comp.phase)}</span>
                        : <><span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" /><span className="hidden sm:inline">{dcg.covered > 0 ? `${dcg.cg} CG` : "—"}</span></>}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
        <div className={window.__V3_UI ? "" : "grid grid-cols-1 min-[1000px]:grid-cols-7 gap-3 max-w-xl mx-auto min-[1000px]:max-w-none"}
          onTouchStart={window.__V3_UI ? (e => { v3Swipe.current = {x: e.touches[0].clientX, y: e.touches[0].clientY}; }) : undefined}
          onTouchEnd={window.__V3_UI ? (e => {
            const s0 = v3Swipe.current; v3Swipe.current = null;
            if (!s0) return;
            const dx = e.changedTouches[0].clientX - s0.x, dy = e.changedTouches[0].clientY - s0.y;
            if (Math.abs(dx) < 70 || Math.abs(dx) < 1.5 * Math.abs(dy)) return; // geste surtout horizontal
            const ordered = daysOrderedFor(state.profile.shoppingDay ?? 1);
            const todayIdx = ordered.days.findIndex((_, i) => addDays(currentWeek, i).toDateString() === new Date().toDateString());
            const cur = v3Day ?? Math.max(0, todayIdx);
            setV3Day(Math.min(6, Math.max(0, cur + (dx < 0 ? 1 : -1))));
          }) : undefined}>
          {(() => {
            const ordered = daysOrderedFor(state.profile.shoppingDay ?? 1);
            const v3TodayIdx = ordered.days.findIndex((_, i) => addDays(currentWeek, i).toDateString() === new Date().toDateString());
            const v3Sel = v3Day ?? Math.max(0, v3TodayIdx);
            return ordered.days.map((day, displayIdx) => {
              // V2.35.0 — currentWeek est aligné sur le lendemain du shoppingDay
              // (= premier jour affiché), donc displayIdx donne directement
              // l'offset jour.
              const date = addDays(currentWeek, displayIdx);
              const slot = currentMenu[day] || {};
              const attendance = slot.attendance || {};
              const dayCg = computeDayCg(currentMenu, day, state.profile);
              // V2.77.0 (#81) — Seuil ajusté si jour festif (+25%) ou compensation J-1/J+1 (-15%)
              // V2.177.1 — voisins sur les vraies dates, semaines voisines comprises.
              const sdUi = state.profile.shoppingDay ?? 1;
              const wkUi = weekKey(currentWeek, sdUi);
              const slotAtUi = makeSlotAt(state.menus, sdUi, {wk: wkUi, menu: currentMenu});
              const adjustedCgTarget = dayCgTargetWithFeastAt(slotAtUi, date, cgTarget);
              const isFeastDay = dayHasFeast(currentMenu, day);
              const isCompDay = !isFeastDay && isCompensationAt(slotAtUi, date);
              // V2.85.0 (#76 L3) — Phase compétition du jour (si dans fenêtre J-3..J+2)
              const compPhase = competitionPhaseAt(slotAtUi, date);
              const compOtherWeek = compPhase && weekKey(compPhase.eventDate, sdUi) !== wkUi;
              const tier = dayCgTier(dayCg.covered > 0 ? dayCg.cg : null, adjustedCgTarget);
              const tierClass = tier === "low" ? "bg-emerald-600" : tier === "medium" ? "bg-amber-500" : tier === "high" ? "bg-red-600" : "bg-slate-500";
              const tierLabel = tier === "low" ? "OK" : tier === "medium" ? "Modéré" : tier === "high" ? "Élevé" : "?";
              const cgDisplay = dayCg.covered > 0 ? `${dayCg.cg} CG` : "— CG";
              // V2.61.0 (issue #88) — Détection "tout le jour externalisé" pour
              // affichage du bouton 🌃 et son état toggle.
              const allMealKeys = getAllActiveSlots(state.profile);
              const isAllExternal = allMealKeys.every(k => Array.isArray(attendance[k]) && attendance[k].length === 0);
              if (window.__V3_UI) {
                if (displayIdx !== v3Sel) return null;
                return (
                  <V3PlanningDay key={day} day={day} date={date} slot={slot} attendance={attendance} profile={state.profile}
                    profileMeals={profileMeals} dessertTime={dessertTime} season={season}
                    dayCg={dayCg} tier={tier} adjustedCgTarget={adjustedCgTarget} targetLabel={targetLabel}
                    isFeastDay={isFeastDay} isCompDay={isCompDay} cgTarget={cgTarget}
                    compPhase={compPhase} compOtherWeek={compOtherWeek} isAllExternal={isAllExternal}
                    more={v3More} setMore={setV3More}
                    onToggleExternal={() => toggleDayExternal(day)}
                    onCompetition={() => {
                      if (compPhase && compOtherWeek) setCurrentWeek(weekStartOf(compPhase.eventDate, sdUi));
                      setCompetitionPanel({day: compPhase ? compPhase.eventDay : day});
                    }}
                    onRecipe={(id, meal) => onSelectRecipe(id, {day, meal})}
                    onChange={meal => slotIsFeastOnMeal(slot, meal) ? regenerateFeastMeal(day, meal) : regenerateSlot(day, meal)}
                    onPick={meal => setReplacePanel({day, meal})}
                    onLock={meal => toggleLock(day, meal)}
                    onPresence={meal => setAttendancePanel({day, meal})}
                    onGuests={meal => setGuestPanel({day, meal})}
                    onApero={meal => setAperoPanel({day, meal})}
                    onFeast={meal => slotIsFeastOnMeal(slot, meal) ? disableSlotFeast(day) : setFeastPanel({day, meal})}
                    onRegenApero={() => regenerateSlotApero(day)}
                    onClearApero={async () => { if (await askConfirm("Supprimer l'apéro de ce jour ?", {ok: "Supprimer", danger: true})) clearSlotApero(day); }}
                    onFeastPick={(kind, rec, meal) => setReplacePanel({day, meal, feastKind: kind, poolType: kind === "entry" ? "snack" : kind === "dessert" ? "dessert" : meal, currentId: rec.id})}
                    onFeastRegen={kind => regenerateFeastPart(day, kind)}
                    onFeastOff={() => disableSlotFeast(day)} />
                );
              }
              return (
              <div key={day} className={`${window.__V3_UI
                  ? `bg-surface rounded-card shadow-card border border-line ${displayIdx !== v3Sel ? "hidden min-[1000px]:block" : ""}`
                  : "bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700"} overflow-hidden ${isAllExternal ? "opacity-60" : ""}`}>
                <div className={window.__V3_UI ? "bg-surface-2 text-ink px-3 py-2" : "bg-slate-800 text-white px-3 py-2"}>
                  {/* V2.143.1 — En-tête du jour : « Ven – 20 nov. » sur une ligne,
                      puis les icônes (sortie, compétition, festif) et la CG du jour. */}
                  <p className="font-bold leading-tight whitespace-nowrap">
                    <span className="capitalize">{ordered.daysShort[displayIdx]}</span>
                    <span className={`font-normal text-sm ${window.__V3_UI ? "text-muted" : "text-slate-300"}`}> – {formatShort(date)}</span>
                  </p>
                  <div className="flex items-center gap-1 mt-1.5">
                      <button onClick={() => toggleDayExternal(day)}
                        aria-label={isAllExternal ? "Restaurer la journée" : "Journée à l'extérieur"}
                        title={isAllExternal
                          ? "Restaurer la présence sur toute la journée (tous les repas redeviennent à préparer)"
                          : "Marquer toute la journée comme repas pris à l'extérieur (rien à préparer, exclu des courses et du budget)"}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm bg-black/5 dark:bg-white/10 transition ${isAllExternal ? "opacity-100 ring-1 ring-current" : "opacity-75 hover:opacity-100"}`}>
                        🌃
                      </button>
                      {isFeastDay && <span title="Repas festif aujourd'hui (cible CG relâchée temporairement, +25%)" className="w-7 h-7 rounded-lg flex items-center justify-center text-sm bg-black/5 dark:bg-white/10 transition">🍾</span>}
                      {isCompDay && <span title={`Compensation glycémique (J±1 d'un repas festif). Cible CG réduite à ${adjustedCgTarget.low}/j (vs ${cgTarget.low}/j normal). Référence : ADA 2023.`} className="w-7 h-7 rounded-lg flex items-center justify-center text-sm bg-black/5 dark:bg-white/10 transition">↘</span>}
                      {compPhase && (
                        <button onClick={() => {
                            // Compé dans la semaine voisine : on y va, puis on ouvre l'éditeur.
                            if (compOtherWeek) setCurrentWeek(weekStartOf(compPhase.eventDate, sdUi));
                            setCompetitionPanel({day: compPhase.eventDay});
                          }}
                          title={`${competitionPhaseLabel(compPhase.phase)} — ${compPhase.event.note || COMPETITION_TYPES.find(t => t.key === compPhase.event.type)?.label || ""}${compOtherWeek ? ` (${formatDateFR(compPhase.eventDate)})` : ""} (clic pour éditer)`}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-sm bg-black/5 dark:bg-white/10 transition hover:opacity-70">
                          {competitionPhaseIcon(compPhase.phase)}
                        </button>
                      )}
                      {!compPhase && (
                        <button onClick={() => setCompetitionPanel({day})}
                          aria-label="Jour de compétition"
                          title="Marquer ce jour comme jour de compétition (modulation J-3 à J+2 automatique)"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-sm bg-black/5 dark:bg-white/10 transition opacity-75 hover:opacity-100">
                          🏆
                        </button>
                      )}
                    <span className={`ml-auto whitespace-nowrap text-[11px] font-bold text-white px-2 py-1 rounded-lg ${tierClass}`} title={`Charge glycémique du jour : ${cgDisplay} (tier ${tierLabel}, cible ≤ ${adjustedCgTarget.low}${isFeastDay ? " — festif" : isCompDay ? " — compensation" : ""})`}>
                      {cgDisplay}
                    </span>
                  </div>
                </div>
                <div className="p-2 space-y-2">
                  {/* V2.76.0 (#80) — Card apéro réutilisable, placée à la position du dinner
                      (dînatoire = à la place du dinner ; sec = juste avant le dinner). */}
                  {(() => { return null; })()}
                  {profileMeals.map(m => {
                    // V2.77.3 / V2.77.4 (#80) — Card apéro rendue à la position du meal hôte (lunch ou dinner)
                    const aperoHostMeal = aperoMealOf(slot);
                    const aperoHere = aperoHostMeal === m.key;
                    const aperoCard = aperoHere ? (() => {
                      const apero = slot.apero;
                      const aperoRecipes = apero.recipeIds.map(id => RECIPES.find(r => r.id === id)).filter(Boolean);
                      const aperoGuestN = totalGuestCount(apero.guests);
                      const isDinatoire = apero.mode === "dinatoire";
                      const label = aperoLabel(apero);
                      return (
                        <div key={`apero-${day}`} className={`border rounded p-2 text-sm flex flex-col ${isDinatoire ? "bg-fuchsia-50 dark:bg-fuchsia-950 border-fuchsia-300 dark:border-fuchsia-700" : "bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700"}`}>
                          <span className="text-xs font-medium text-rose-700 dark:text-rose-300 mb-1">
                            🥂 Apéro {label} {apero.note && <span className="font-normal italic">· {apero.note}</span>}
                          </span>
                          <div className="flex gap-1.5 mb-1 flex-wrap">
                            <button title="Éditer invités / mode" onClick={()=>setAperoPanel({day, meal: aperoHostMeal})} className="text-xs hover:opacity-70">✏</button>
                            <button title="Régénérer les amuses-bouches" onClick={()=>regenerateSlotApero(day)} className="text-xs hover:opacity-70">🎲</button>
                            <button title="Supprimer l'apéro" onClick={async ()=>{ if (await askConfirm("Supprimer l'apéro de ce jour ?", {ok: "Supprimer", danger: true})) clearSlotApero(day); }} className="text-xs hover:opacity-70">🗑</button>
                            {aperoGuestN > 0 && <span className="text-xs text-fuchsia-700 dark:text-fuchsia-300 font-bold">🎉 +{aperoGuestN}</span>}
                          </div>
                          <ul className="text-xs space-y-0.5">
                            {aperoRecipes.map(r => (
                              <li key={r.id}>
                                <button onClick={() => onSelectRecipe(r.id, {day, meal: "snack"})}
                                  className="text-left hover:text-rose-800 dark:hover:text-rose-200 text-slate-700 dark:text-slate-200">
                                  • {r.name}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })() : null;
                    // Apéro dînatoire/déjeunatoire : remplace entièrement le meal hôte
                    if (slotIsAperoDinatoireOnMeal(slot, m.key)) return aperoCard;
                    // V2.78.x (#81 V2) — Mode fête structuré : remplace le slot par 3 sous-cards
                    const feastObj = slotFeastObj(slot);
                    if (feastObj && feastObj.meal === m.key && feastObj.services >= 2) {
                      const entryR = feastObj.entryId ? RECIPES.find(r => r.id === feastObj.entryId) : null;
                      const mainR = feastObj.mainId ? RECIPES.find(r => r.id === feastObj.mainId) : null;
                      const dessertR = feastObj.dessertId ? RECIPES.find(r => r.id === feastObj.dessertId) : null;
                      const feastGuestN = totalGuestCount(slot.feast?.guests);
                      const feastNote = slot.feast?.note;
                      const subCard = (kind, icon, label, rec) => rec ? (
                        <div className="border-t border-rose-200 dark:border-rose-800 pt-1.5 mt-1.5 first:border-t-0 first:pt-0 first:mt-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">{icon} {label}</span>
                            <span className="flex items-center gap-1.5">
                              <button title={`Choisir ${label.toLowerCase()} de fête dans la liste`} onClick={() => setReplacePanel({day, meal: m.key, feastKind: kind, poolType: kind === "entry" ? "snack" : kind === "dessert" ? "dessert" : m.key, currentId: rec.id})} className="text-[10px] hover:opacity-70">🔀</button>
                              <button title={`Repiocher ${label.toLowerCase()} au hasard`} onClick={() => regenerateFeastPart(day, kind)} className="text-[10px] hover:opacity-70">🎲</button>
                            </span>
                          </div>
                          <button onClick={() => onSelectRecipe(rec.id, {day, meal: m.key})}
                            className="text-left w-full hover:text-rose-800 dark:hover:text-rose-200 text-slate-800 dark:text-slate-100 text-xs font-medium">
                            {window.__V3_UI && rec.photo && (
                              <span className="relative block mb-1">
                                <img src={rec.photo} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover rounded-lg" />
                                <span className="absolute right-1 bottom-1 text-[9px] leading-none bg-black/55 text-white px-1 py-0.5 rounded" title="Image générée par IA">IA</span>
                              </span>
                            )}
                            {rec.name}
                          </button>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">⏱ {recipeTimeLabel(rec)} · {rec.kcal}kcal</div>
                        </div>
                      ) : null;
                      return (
                        <div key={m.key} className="border rounded p-2 text-sm flex flex-col bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-bold text-rose-700 dark:text-rose-300">🍾 Fête {m.key === "lunch" ? "(midi)" : "(soir)"} · {feastObj.services} services</span>
                          </div>
                          <div className="flex gap-1.5 mb-2 flex-wrap">
                            <button title={partial ? `${nPresent}/${nAll} présents` : "Présence (tous)"} onClick={()=>setAttendancePanel({day, meal:m.key})} className={`text-xs hover:opacity-70 ${partial ? "text-amber-600 font-bold" : ""}`}>👥{partial ? nPresent : ""}</button>
                            <button title="Désactiver le mode fête (retour à un repas standard, compensation J-1/J+1 annulée)"
                              onClick={() => disableSlotFeast(day)}
                              className="text-xs text-rose-600 dark:text-rose-400 font-bold hover:opacity-70">🍾</button>
                            {feastGuestN > 0 && <span className="text-xs text-fuchsia-700 dark:text-fuchsia-300 font-bold">🎉 +{feastGuestN}</span>}
                          </div>
                          {feastNote && <div className="text-[11px] italic text-rose-700 dark:text-rose-300 mb-1">{feastNote}</div>}
                          {subCard("entry", "🥗", "Entrée", entryR)}
                          {subCard("main", "🍽", "Plat", mainR)}
                          {subCard("dessert", "🍰", "Dessert", dessertR)}
                        </div>
                      );
                    }
                    const recipe = RECIPES.find(r => r.id === slot[m.key]);
                    const locked = slot.locked?.[m.key];
                    const attendees = attendance[m.key];
                    const nAll = state.profile.members.length;
                    const nPresent = attendees == null ? nAll : attendees.length;
                    const partial = attendees != null && nPresent < nAll;
                    const isExternal = attendees != null && nPresent === 0; // V2.34.1 — étiquette "🌃 Repas extérieur"
                    // V2.75.0 (#79) — Invités ponctuels sur ce slot
                    const slotGuestsForMeal = slot.guests?.[m.key];
                    const slotGuestNote = slot.guestNote?.[m.key];
                    const guestN = totalGuestCount(slotGuestsForMeal);
                    const showDessertHere = m.key === dessertTime; // affiche le dessert sous le bon repas
                    const dessertRecipe = showDessertHere ? RECIPES.find(r => r.id === slot.dessert) : null;
                    const dessertLocked = slot.locked?.dessert;
                    const dessertAttendees = attendance.dessert;
                    const dessertNPresent = dessertAttendees == null ? nAll : dessertAttendees.length;
                    const dessertPartial = dessertAttendees != null && dessertNPresent < nAll;
                    const dessertIsExternal = dessertAttendees != null && dessertNPresent === 0;
                    // V2.77.3 (#80) — Apéro sec : rendu au-dessus du dinner (pas en haut du jour)
                    const slotJsx = (
                      <div className={`border rounded p-2 text-sm flex flex-col min-h-[140px] ${locked ? "bg-amber-50 dark:bg-amber-950 border-amber-300 dark:border-amber-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">{m.icon} {m.label}</span>
                        <div className="flex gap-1.5 mb-2 flex-wrap">
                          <button title={partial ? `${nPresent}/${nAll} présents` : "Présence (tous)"} onClick={()=>setAttendancePanel({day, meal:m.key})} className={`text-xs hover:opacity-70 ${partial ? "text-amber-600 font-bold" : ""}`}>👥{partial ? nPresent : ""}</button>
                          {/* V2.75.0 (#79) — Bouton invités ponctuels (badge "+N" si présents) */}
                          <button title={guestN > 0 ? `${guestN} invité${guestN>1?"s":""} ponctuel${guestN>1?"s":""} — clic pour éditer` : "Ajouter des invités ponctuels"}
                            onClick={()=>setGuestPanel({day, meal:m.key})}
                            disabled={isExternal}
                            className={`text-xs hover:opacity-70 ${guestN > 0 ? "text-fuchsia-600 dark:text-fuchsia-400 font-bold" : ""} ${isExternal ? "opacity-30 cursor-not-allowed" : ""}`}>
                            🎉{guestN > 0 ? `+${guestN}` : ""}
                          </button>
                          {/* V2.76.0 / V2.77.4 (#80) — Bouton apéro sur lunch ou dinner */}
                          {(m.key === "lunch" || m.key === "dinner") && !slotApero(slot) && !slotIsFeastOnMeal(slot, m.key) && (
                            <button title={`Ajouter un apéro (sec ou ${m.key === "lunch" ? "déjeunatoire" : "dînatoire"})`}
                              onClick={()=>setAperoPanel({day, meal: m.key})}
                              disabled={isExternal}
                              className={`text-xs hover:opacity-70 ${isExternal ? "opacity-30 cursor-not-allowed" : ""}`}>🥂</button>
                          )}
                          {/* V2.77.0 / V2.78.x (#81 V2) — Toggle mode fête : ouvre le dialog pour choisir 2/3 services */}
                          {(m.key === "lunch" || m.key === "dinner") && !slotApero(slot) && (() => {
                            const isFeastHere = slotIsFeastOnMeal(slot, m.key);
                            const otherFeastMeal = slotFeastMeal(slot);
                            const otherFeastBlocks = otherFeastMeal && otherFeastMeal !== m.key;
                            const title = isFeastHere
                              ? "Désactiver le mode fête (le repas reviendra à un choix standard, compensation CG J-1/J+1 annulée)"
                              : otherFeastBlocks
                                ? `Mode fête déjà actif sur le ${otherFeastMeal === "lunch" ? "déjeuner" : "dîner"} de ce jour`
                                : "Activer le mode fête : entrée + plat + dessert festifs, compensation glycémique automatique sur J-1 et J+1 (-15% cible CG, ADA 2023)";
                            return (
                              <button title={title}
                                onClick={() => isFeastHere ? disableSlotFeast(day) : setFeastPanel({day, meal: m.key})}
                                disabled={isExternal || otherFeastBlocks}
                                className={`text-xs hover:opacity-70 ${isFeastHere ? "text-rose-600 dark:text-rose-400 font-bold" : ""} ${(isExternal || otherFeastBlocks) ? "opacity-30 cursor-not-allowed" : ""}`}>🍾</button>
                            );
                          })()}
                          <button title="Verrouiller" onClick={()=>toggleLock(day,m.key)} className="text-xs hover:opacity-70">
                            {locked ? "🔒" : "🔓"}
                          </button>
                          <button title="Remplacer" onClick={()=>setReplacePanel({day, meal:m.key})} className="text-xs hover:opacity-70">🔀</button>
                          <button title={slotIsFeastOnMeal(slot, m.key) ? "Repiocher dans le pool festif" : "Changer aléatoire"}
                            onClick={() => slotIsFeastOnMeal(slot, m.key) ? regenerateFeastMeal(day, m.key) : regenerateSlot(day, m.key)}
                            className="text-xs hover:opacity-70">🎲</button>
                        </div>
                        {recipe ? (
                          <button onClick={() => onSelectRecipe(recipe.id, {day, meal: m.key})}
                            className="text-left w-full hover:text-emerald-700 dark:text-emerald-300 font-medium text-slate-800 dark:text-slate-100">
                            {window.__V3_UI && recipe.photo && (
                              <span className="relative block mb-1.5">
                                <img src={recipe.photo} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover rounded-lg" />
                                <span className="absolute right-1 bottom-1 text-[9px] leading-none bg-black/55 text-white px-1 py-0.5 rounded" title="Image générée par IA">IA</span>
                              </span>
                            )}
                            <span className="flex items-start gap-1">
                              <span className="flex-1">{cookedEntry(slot, m.key, recipe.id) && <span title="Cuisiné" className="mr-0.5 text-emerald-600 dark:text-emerald-400">✅</span>}{recipe.name}</span>
                              {recipeAdvanceInfo(recipe) && (
                                <span title={`À préparer ${recipeAdvanceInfo(recipe).label}`}
                                      className="text-amber-600 text-sm flex-shrink-0">
                                  {recipeAdvanceInfo(recipe).icon}
                                </span>
                              )}
                              {/* V2.65.0 (issue #4) — Badge ⚠ saisonnalité */}
                              {recipeIsOutOfSeason(recipe, season) && (
                                <span title={`Hors saison (${SEASON_FR[season]} en cours).`}
                                      className="text-amber-600 text-sm flex-shrink-0">⚠</span>
                              )}
                              {/* V2.92.0 (#10) — Badge ⚠ exclusion (fallback : pool éligible <3) */}
                              {(() => {
                                if (m.key !== "lunch" && m.key !== "dinner") return null;
                                const excl = effectiveExclusions(state.profile, null);
                                const conflicts = recipeExclusionConflicts(recipe, excl);
                                if (conflicts.length === 0) return null;
                                return (
                                  <span title={`Cette recette contient un ingrédient exclus : ${conflicts.join(", ")}.\nL'algo a relâché les exclusions car le pool éligible était <3 recettes.`}
                                        className="text-orange-600 dark:text-orange-400 text-sm flex-shrink-0 font-bold">⚠🚫</span>
                                );
                              })()}
                            </span>
                            <span className="block text-xs text-slate-500 dark:text-slate-400 font-normal mt-0.5">
                              ⏱ {recipeTimeLabel(recipe)} · {recipe.kcal}kcal
                              {recipeAdvanceInfo(recipe) && (
                                <span className="ml-1 text-amber-700 dark:text-amber-300 font-semibold">· {recipeAdvanceInfo(recipe).shortLabel} avance</span>
                              )}
                              {(recipe.tags || []).includes("batch-friendly") && (
                                <span className="ml-1 text-amber-700 dark:text-amber-300" title="Recette batch-friendly : préparable à l'avance, conservable 3-4 jours au frigo.">🍱</span>
                              )}
                            </span>
                            {isExternal && (
                              <span className="block text-xs text-sky-700 dark:text-sky-300 font-semibold mt-0.5">🌃 Repas extérieur</span>
                            )}
                            {/* V2.75.0 (#79) — Badge invités + note sous la recette */}
                            {guestN > 0 && (
                              <span className="block text-xs text-fuchsia-700 dark:text-fuchsia-300 font-semibold mt-0.5">
                                🎉 +{guestN} invité{guestN > 1 ? "s" : ""}
                                {slotGuestNote && <span className="font-normal italic"> · {slotGuestNote}</span>}
                              </span>
                            )}
                            {/* V2.77.0 / V2.77.2 (#81) — Badge repas festif sur lunch ou dinner */}
                            {slotIsFeastOnMeal(slot, m.key) && (
                              <span className="block text-xs text-rose-700 dark:text-rose-300 font-semibold mt-0.5">
                                🍾 Repas festif
                              </span>
                            )}
                          </button>
                        ) : (
                          <p className="text-slate-400 dark:text-slate-500 italic">—</p>
                        )}
                        {/* Sous-panneau dessert attaché à ce repas */}
                        {showDessertHere && (
                          <div className={`mt-2 pt-2 border-t border-dashed ${dessertLocked ? "border-amber-400" : "border-slate-300 dark:border-slate-600"}`}>
                            {/* V2.59.0 — Même réorga que le slot principal : label seul,
                                boutons sur ligne séparée. */}
                            <span className="block text-[11px] font-medium text-rose-600 mb-1">🍰 Dessert</span>
                            <div className="flex gap-1.5 mb-1 flex-wrap">
                              <button title={dessertPartial ? `${dessertNPresent}/${nAll}` : "Présence (tous)"} onClick={()=>setAttendancePanel({day, meal:"dessert"})} className={`text-xs hover:opacity-70 ${dessertPartial ? "text-amber-600 font-bold" : ""}`}>👥{dessertPartial ? dessertNPresent : ""}</button>
                              {/* V2.75.0 (#79) — Bouton invités dessert */}
                              {(() => {
                                const dGuests = slot.guests?.dessert;
                                const dGuestN = totalGuestCount(dGuests);
                                return (
                                  <button title={dGuestN > 0 ? `${dGuestN} invité${dGuestN>1?"s":""}` : "Ajouter des invités"}
                                    onClick={()=>setGuestPanel({day, meal:"dessert"})}
                                    disabled={dessertIsExternal}
                                    className={`text-xs hover:opacity-70 ${dGuestN > 0 ? "text-fuchsia-600 dark:text-fuchsia-400 font-bold" : ""} ${dessertIsExternal ? "opacity-30 cursor-not-allowed" : ""}`}>
                                    🎉{dGuestN > 0 ? `+${dGuestN}` : ""}
                                  </button>
                                );
                              })()}
                              <button title="Verrouiller" onClick={()=>toggleLock(day,"dessert")} className="text-xs hover:opacity-70">{dessertLocked ? "🔒" : "🔓"}</button>
                              <button title="Remplacer" onClick={()=>setReplacePanel({day, meal:"dessert"})} className="text-xs hover:opacity-70">🔀</button>
                              <button title="Changer" onClick={()=>regenerateSlot(day,"dessert")} className="text-xs hover:opacity-70">🎲</button>
                            </div>
                            {dessertRecipe ? (
                              <button onClick={() => onSelectRecipe(dessertRecipe.id, {day, meal: "dessert"})}
                                className="text-left w-full hover:text-rose-700 dark:text-rose-300 text-xs text-slate-700 dark:text-slate-200">
                                {window.__V3_UI && dessertRecipe.photo && (
                                  <span className="relative block mb-1.5">
                                    <img src={dessertRecipe.photo} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover rounded-lg" />
                                    <span className="absolute right-1 bottom-1 text-[9px] leading-none bg-black/55 text-white px-1 py-0.5 rounded" title="Image générée par IA">IA</span>
                                  </span>
                                )}
                                <span className="flex items-start gap-1">
                                  <span className="flex-1 font-medium">{cookedEntry(slot, "dessert", dessertRecipe.id) && <span title="Cuisiné" className="mr-0.5 text-emerald-600 dark:text-emerald-400">✅</span>}{dessertRecipe.name}</span>
                                  {recipeAdvanceInfo(dessertRecipe) && (
                                    <span title={`À préparer ${recipeAdvanceInfo(dessertRecipe).label}`}
                                          className="text-amber-600 flex-shrink-0">
                                      {recipeAdvanceInfo(dessertRecipe).icon}
                                    </span>
                                  )}
                                  {/* V2.65.0 (issue #4) — Badge ⚠ saisonnalité */}
                                  {recipeIsOutOfSeason(dessertRecipe, season) && (
                                    <span title={`Hors saison (${SEASON_FR[season]} en cours).`}
                                          className="text-amber-600 flex-shrink-0">⚠</span>
                                  )}
                                </span>
                                <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  ⏱ {recipeTimeLabel(dessertRecipe)} · {dessertRecipe.kcal}kcal
                                  {recipeAdvanceInfo(dessertRecipe) && (
                                    <span className="ml-1 text-amber-700 dark:text-amber-300 font-semibold">· {recipeAdvanceInfo(dessertRecipe).shortLabel} avance</span>
                                  )}
                                </span>
                                {dessertIsExternal && (
                                  <span className="block text-[11px] text-sky-700 dark:text-sky-300 font-semibold mt-0.5">🌃 Repas extérieur</span>
                                )}
                                {/* V2.75.0 (#79) — Badge invités dessert */}
                                {(() => {
                                  const dGuests = slot.guests?.dessert;
                                  const dGuestN = totalGuestCount(dGuests);
                                  const dNote = slot.guestNote?.dessert;
                                  return dGuestN > 0 ? (
                                    <span className="block text-[11px] text-fuchsia-700 dark:text-fuchsia-300 font-semibold mt-0.5">
                                      🎉 +{dGuestN}
                                      {dNote && <span className="font-normal italic"> · {dNote}</span>}
                                    </span>
                                  ) : null;
                                })()}
                              </button>
                            ) : (
                              <p className="text-slate-400 dark:text-slate-500 italic text-xs">— aucun dessert</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                    // V2.77.3 / V2.77.4 (#80) — Mode sec : card apéro au-dessus du meal hôte
                    return (
                      <React.Fragment key={m.key}>
                        {aperoHere && slot.apero?.mode === "sec" && aperoCard}
                        {slotJsx}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
            });
          })()}
        </div>
        </>
        );
      })()}
  </>;
  return (
    <div className="space-y-4 max-w-[1752px] mx-auto">
      {secFallback}
      <NewUiAnnouncement />
      {window.__V3_UI ? (<>
        <PageHead title="Ma semaine"
          sub={`${currentWeek.getMonth() === endOfWeek.getMonth() ? currentWeek.getDate() : formatShort(currentWeek)} – ${formatShort(endOfWeek)} · ${SEASON_FR[season]} · ${state.profile.members.length} personne${state.profile.members.length > 1 ? "s" : ""}`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => setCurrentWeek(addDays(currentWeek, -7))} aria-label="Semaine précédente"
                className="w-10 h-10 rounded-full border border-line bg-surface text-xl leading-none text-ink hover:border-brand">‹</button>
              <button onClick={() => setCurrentWeek(addDays(currentWeek, 7))} aria-label="Semaine suivante"
                className="w-10 h-10 rounded-full border border-line bg-surface text-xl leading-none text-ink hover:border-brand">›</button>
              <button onClick={() => regenerate({keepLocked: true})} title="Nouveau menu (les repas gardés 🔒 ne bougent pas)"
                className="bg-emerald-600 text-white px-4 py-2 rounded-full text-sm font-semibold"><RefreshIcon /> Régénérer</button>
              <button onClick={onShopping} aria-label="Liste de courses"
                className="bg-slate-200 px-4 py-2 rounded-full text-sm font-semibold">🛒 <span className="sm:hidden">Courses</span><span className="hidden sm:inline">Liste de courses</span></button>
            </div>
          } />
        {secEmpty}
        <div className={`grid grid-cols-1 gap-5 items-start ${hasAny ? "xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}>
          {hasAny && <div className="min-w-0">{secDays}</div>}
          <div className={hasAny ? "space-y-4 min-w-0" : "space-y-4"}>
            {hasAny && <div className="bg-surface rounded-card shadow-card border border-line p-4">
              <p className="font-title text-lg font-semibold mb-2">Budget de la semaine</p>
              <BudgetChip cost={cost} adjustedBudget={adjustedBudget} budgetTier={budgetTier}
                budgetAdjust={budgetAdjust} profile={state.profile} currentMenu={currentMenu} />
            </div>}
            {secLeftovers}
            {secBanners}
            {secPool}
            {hasAny && <div className="bg-surface rounded-card shadow-card border border-line p-3 flex justify-center gap-3">{toolsJsx}</div>}
          </div>
        </div>
      </>) : (<>
        {secPool}
        {secJournal}
        {secLeftovers}
        {secWeekBar}
        {secBanners}
        {secEmpty}
        {secDays}
      </>)}

      {replacePanel && (
        <ReplaceDialog
          day={replacePanel.day}
          meal={replacePanel.meal}
          poolType={replacePanel.poolType}
          season={season}
          profile={state.profile}
          currentId={replacePanel.feastKind ? replacePanel.currentId : currentMenu[replacePanel.day]?.[replacePanel.meal]}
          feastMode={replacePanel.feastKind ? true : slotIsFeastOnMeal(currentMenu[replacePanel.day], replacePanel.meal)}
          onPick={(id) => {
            if (replacePanel.feastKind) replaceFeastPart(replacePanel.day, replacePanel.feastKind, id);
            else replaceSlot(replacePanel.day, replacePanel.meal, id);
            setReplacePanel(null);
          }}
          onClose={() => setReplacePanel(null)}
        />
      )}
      {attendancePanel && (
        <AttendanceDialog
          day={attendancePanel.day}
          meal={attendancePanel.meal}
          profile={state.profile}
          current={currentMenu[attendancePanel.day]?.attendance?.[attendancePanel.meal]}
          onSave={(ids) => { setAttendance(attendancePanel.day, attendancePanel.meal, ids); setAttendancePanel(null); }}
          onClose={() => setAttendancePanel(null)}
        />
      )}
      {/* V2.75.0 (issue #79) — Modal édition invités ponctuels */}
      {guestPanel && (
        <GuestEditorDialog
          day={guestPanel.day}
          meal={guestPanel.meal}
          profile={state.profile}
          currentGuests={currentMenu[guestPanel.day]?.guests?.[guestPanel.meal]}
          currentNote={currentMenu[guestPanel.day]?.guestNote?.[guestPanel.meal]}
          onSave={(guests, note) => { setSlotGuests(guestPanel.day, guestPanel.meal, guests, note); setGuestPanel(null); }}
          onClose={() => setGuestPanel(null)}
        />
      )}
      {/* V2.76.0 / V2.77.4 (issue #80) — Modal édition apéro (avec choix meal) */}
      {aperoPanel && (
        <AperoEditorDialog
          day={aperoPanel.day}
          meal={aperoPanel.meal}
          profile={state.profile}
          currentApero={currentMenu[aperoPanel.day]?.apero}
          onSave={(mode, meal, guests, note) => { setSlotApero(aperoPanel.day, mode, meal, guests, note); setAperoPanel(null); }}
          onClose={() => setAperoPanel(null)}
        />
      )}
      {/* V2.78.x (issue #81 V2) — Modal mode fête structuré */}
      {feastPanel && (
        <FeastEditorDialog
          day={feastPanel.day}
          meal={feastPanel.meal}
          profile={state.profile}
          onSave={(meal, services, guests, note) => { enableSlotFeast(feastPanel.day, meal, services, guests, note); setFeastPanel(null); }}
          onClose={() => setFeastPanel(null)}
        />
      )}
      {/* V2.85.0 (#76 L3) — Modal édition compétition */}
      {competitionPanel && (
        <CompetitionEditorDialog
          day={competitionPanel.day}
          currentEvent={currentMenu[competitionPanel.day]?.competitionEvent}
          onSave={(type, durationMin, note) => { setCompetitionEvent(competitionPanel.day, type, durationMin, note); setCompetitionPanel(null); }}
          onClear={() => { clearCompetitionEvent(competitionPanel.day); setCompetitionPanel(null); }}
          onClose={() => setCompetitionPanel(null)}
        />
      )}
    </div>
  );
}

// Dialogue de sélection des présents pour un repas donné
function AttendanceDialog({day, meal, profile, current, onSave, onClose}) {
  const all = profile.members;
  // Si current est undefined → considérer tout le monde présent
  const initial = current == null ? all.map(m => m.id) : current;
  const [selected, setSelected] = useState(initial);
  const toggle = (id) => {
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);
  };
  const allMeals = ALL_MEALS.find(m => m.key === meal) || {label:meal, icon:""};
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={e=>e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">Qui mange ? — {allMeals.icon} {allMeals.label} de {day}</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:text-slate-300">✕</button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Décoche les personnes absentes pour ce repas. Les quantités de la liste de courses seront ajustées automatiquement.</p>
        <div className="space-y-2">
          {all.map(m => (
            <label key={m.id} className={`flex items-center gap-2 px-3 py-2 rounded border cursor-pointer ${
              selected.includes(m.id) ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 opacity-60"
            }`}>
              <input type="checkbox" checked={selected.includes(m.id)} onChange={()=>toggle(m.id)} />
              <span className="flex-1 font-medium">{m.name}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">{memberAge(m)} ans · {m.sex}</span>
            </label>
          ))}
        </div>
        <div className="flex justify-between gap-2 mt-4">
          <button onClick={() => setSelected(all.map(m => m.id))} className="text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-slate-100 underline">Tous présents</button>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-slate-600 dark:text-slate-300">Annuler</button>
            <button onClick={() => onSave(selected.length === all.length ? null : selected)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-md text-sm font-medium">Enregistrer</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// V2.75.0 (issue #79 Module Réception) — Dialogue d'édition des invités
// ponctuels pour un slot donné. 4 catégories (adulte/ado/enfant/petit enfant)
// avec spinner numérique 0-20 + note optionnelle 50 chars max.
function GuestEditorDialog({day, meal, profile, currentGuests, currentNote, onSave, onClose}) {
  // Initialise un état complet : 1 ligne par catégorie, count = current ou 0
  const buildInitial = () => GUEST_TYPES.map(t => {
    const found = Array.isArray(currentGuests) ? currentGuests.find(g => g.type === t.key) : null;
    return {type: t.key, count: found ? (found.count || 0) : 0};
  });
  const [guests, setGuests] = useState(buildInitial);
  const [note, setNote] = useState(currentNote || "");
  const allMeals = ALL_MEALS.find(m => m.key === meal) || {label: meal, icon: ""};
  const ratios = profile.guestRatios || defaultGuestRatios();
  const update = (typeKey, newCount) => {
    setGuests(prev => prev.map(g => g.type === typeKey
      ? {...g, count: Math.max(0, Math.min(20, newCount))}
      : g));
  };
  const total = guests.reduce((s, g) => s + g.count, 0);
  const equivAdulte = guests.reduce((s, g) => s + g.count * (ratios[g.type] ?? 0), 0);
  const save = () => {
    const filtered = guests.filter(g => g.count > 0);
    onSave(filtered, note);
  };
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">🎉 Invités — {allMeals.icon} {allMeals.label} de {day}</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">✕</button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          Ajoutez les invités par catégorie. Les quantités d'ingrédients et le budget
          seront automatiquement ajustés.
        </p>
        <div className="space-y-2">
          {GUEST_TYPES.map(t => {
            const row = guests.find(g => g.type === t.key);
            const ratio = ratios[t.key] ?? t.defaultRatio;
            return (
              <div key={t.key} className="flex items-center gap-3 px-3 py-2 rounded border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700">
                <span className="text-2xl">{t.icon}</span>
                <div className="flex-1">
                  <div className="font-medium">{t.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">× {ratio.toFixed(2)} portion adulte</div>
                </div>
                <button onClick={() => update(t.key, row.count - 1)}
                  disabled={row.count === 0}
                  className="w-8 h-8 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">−</button>
                <span className="w-8 text-center font-bold text-lg">{row.count}</span>
                <button onClick={() => update(t.key, row.count + 1)}
                  disabled={row.count >= 20}
                  className="w-8 h-8 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">+</button>
              </div>
            );
          })}
        </div>
        <div className="mt-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Note (optionnel, max 50 caractères)
          </label>
          <input type="text" maxLength={50} value={note}
            onChange={e => setNote(e.target.value)}
            placeholder='ex : "Anniv Théo", "Dîner famille"'
            className="w-full px-3 py-2 text-sm rounded border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 focus:outline-none focus:border-fuchsia-500"/>
        </div>
        {total > 0 && (
          <div className="mt-3 p-2 rounded bg-fuchsia-50 dark:bg-fuchsia-950 border border-fuchsia-200 dark:border-fuchsia-800 text-xs">
            <strong>{total}</strong> invité{total > 1 ? "s" : ""} ·
            équivalent <strong>{equivAdulte.toFixed(2)}</strong> portion{equivAdulte > 1 ? "s" : ""} adulte
          </div>
        )}
        <div className="flex justify-between gap-2 mt-4">
          <button onClick={() => { setGuests(GUEST_TYPES.map(t => ({type: t.key, count: 0}))); setNote(""); }}
            className="text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 underline">
            Tout effacer
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-slate-600 dark:text-slate-300">Annuler</button>
            <button onClick={save}
              className="bg-fuchsia-600 hover:bg-fuchsia-700 text-white px-4 py-2 rounded-md text-sm font-medium">
              Enregistrer
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// V2.76.0 (issue #80 Module Réception) — Dialogue de création/édition d'apéro.
// Choix du mode (sec / dînatoire), nb d'invités par catégorie, note optionnelle.
function AperoEditorDialog({day, meal, profile, currentApero, onSave, onClose}) {
  // V2.77.4 — Meal initial : prop > apéro existant > "dinner" par défaut
  const initialMeal = (meal === "lunch" || meal === "dinner") ? meal
    : (currentApero?.meal === "lunch" ? "lunch" : "dinner");
  const [selectedMeal, setSelectedMeal] = useState(initialMeal);
  const [mode, setMode] = useState(currentApero?.mode || "sec");
  const buildInitial = () => GUEST_TYPES.map(t => {
    const found = Array.isArray(currentApero?.guests) ? currentApero.guests.find(g => g.type === t.key) : null;
    return {type: t.key, count: found ? (found.count || 0) : 0};
  });
  const [guests, setGuests] = useState(buildInitial);
  const [note, setNote] = useState(currentApero?.note || "");
  const ratios = profile.guestRatios || defaultGuestRatios();
  const update = (typeKey, newCount) => {
    setGuests(prev => prev.map(g => g.type === typeKey
      ? {...g, count: Math.max(0, Math.min(20, newCount))}
      : g));
  };
  const total = guests.reduce((s, g) => s + g.count, 0);
  const equivAdulte = (profile.members?.reduce((s,m)=>s+adultEquivalent(m),0) || 0)
    + guests.reduce((s, g) => s + g.count * (ratios[g.type] ?? 0), 0);
  const save = () => {
    onSave(mode, selectedMeal, guests.filter(g => g.count > 0), note);
  };
  // V2.77.4 — Label dinatoire selon meal : "déjeunatoire" pour lunch, "dînatoire" pour dinner
  const dinatoireLabel = selectedMeal === "lunch" ? "déjeunatoire" : "dînatoire";
  const mealLabel = selectedMeal === "lunch" ? "déjeuner" : "dîner";
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">🥂 Apéro — {day}</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">✕</button>
        </div>
        {/* V2.77.4 — Choix du meal hôte */}
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Sur quel repas ?</p>
        <div className="flex gap-2 mb-3">
          <label className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border cursor-pointer ${selectedMeal === "lunch" ? "bg-amber-50 dark:bg-amber-950 border-amber-400 dark:border-amber-600" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="aperoMeal" checked={selectedMeal === "lunch"} onChange={() => setSelectedMeal("lunch")} />
            <span className="text-sm font-medium">☀ Déjeuner</span>
          </label>
          <label className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border cursor-pointer ${selectedMeal === "dinner" ? "bg-indigo-50 dark:bg-indigo-950 border-indigo-400 dark:border-indigo-600" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="aperoMeal" checked={selectedMeal === "dinner"} onChange={() => setSelectedMeal("dinner")} />
            <span className="text-sm font-medium">🌙 Dîner</span>
          </label>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Type d'apéro</p>
        <div className="space-y-2 mb-4">
          <label className={`flex items-start gap-2 px-3 py-2 rounded border cursor-pointer ${mode === "sec" ? "bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="aperoMode" checked={mode === "sec"} onChange={() => setMode("sec")} className="mt-1" />
            <div className="flex-1">
              <div className="font-medium">Apéro sec</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">3-5 amuses-bouches en plus du {mealLabel}. Pour des invités de passage.</div>
            </div>
          </label>
          <label className={`flex items-start gap-2 px-3 py-2 rounded border cursor-pointer ${mode === "dinatoire" ? "bg-fuchsia-50 dark:bg-fuchsia-950 border-fuchsia-300 dark:border-fuchsia-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="aperoMode" checked={mode === "dinatoire"} onChange={() => setMode("dinatoire")} className="mt-1" />
            <div className="flex-1">
              <div className="font-medium">Apéro {dinatoireLabel}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">8 à 10 bouchées qui remplacent le {mealLabel}. ⚠ Le plat prévu au {mealLabel} sera retiré.</div>
            </div>
          </label>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Invités</p>
        <div className="space-y-2">
          {GUEST_TYPES.map(t => {
            const row = guests.find(g => g.type === t.key);
            const ratio = ratios[t.key] ?? t.defaultRatio;
            return (
              <div key={t.key} className="flex items-center gap-3 px-3 py-2 rounded border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700">
                <span className="text-xl">{t.icon}</span>
                <div className="flex-1">
                  <div className="font-medium text-sm">{t.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">× {ratio.toFixed(2)}</div>
                </div>
                <button onClick={() => update(t.key, row.count - 1)} disabled={row.count === 0}
                  className="w-7 h-7 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">−</button>
                <span className="w-7 text-center font-bold">{row.count}</span>
                <button onClick={() => update(t.key, row.count + 1)} disabled={row.count >= 20}
                  className="w-7 h-7 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">+</button>
              </div>
            );
          })}
        </div>
        <div className="mt-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Note (optionnel, max 50)</label>
          <input type="text" maxLength={50} value={note} onChange={e => setNote(e.target.value)}
            placeholder='ex : "Apéro Pierre & Marie"'
            className="w-full px-3 py-2 text-sm rounded border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 focus:outline-none focus:border-rose-500"/>
        </div>
        <div className="mt-3 p-2 rounded bg-rose-50 dark:bg-rose-950 border border-rose-200 dark:border-rose-800 text-xs">
          <strong>{profile.members?.length || 0}</strong> membre{(profile.members?.length || 0) > 1 ? "s" : ""}
          {total > 0 && <> + <strong>{total}</strong> invité{total > 1 ? "s" : ""}</>}
          {" · équivalent "}<strong>{equivAdulte.toFixed(1)}</strong> portion{equivAdulte > 1 ? "s" : ""} adulte
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 dark:text-slate-300">Annuler</button>
          <button onClick={save}
            className={`px-4 py-2 rounded-md text-sm font-medium text-white ${mode === "dinatoire" ? "bg-fuchsia-600 hover:bg-fuchsia-700" : "bg-rose-600 hover:bg-rose-700"}`}>
            {currentApero ? "Mettre à jour" : "Créer l'apéro"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// V2.78.x (issue #81 V2) — Dialog de création/édition mode fête structuré.
// Choix meal (lunch/dinner), services (2 ou 3 — l'utilisateur tranche à chaque
// activation), invités (réutilise GUEST_TYPES), note libre. À la validation
// onSave(meal, services, guests, note) déclenche la pioche des 2/3 recettes.
function FeastEditorDialog({day, meal, profile, onSave, onClose}) {
  const initialMeal = (meal === "lunch" || meal === "dinner") ? meal : "dinner";
  const [selectedMeal, setSelectedMeal] = useState(initialMeal);
  const [services, setServices] = useState(3);
  const buildInitial = () => GUEST_TYPES.map(t => ({type: t.key, count: 0}));
  const [guests, setGuests] = useState(buildInitial);
  const [note, setNote] = useState("");
  const ratios = profile.guestRatios || defaultGuestRatios();
  const update = (typeKey, newCount) => {
    setGuests(prev => prev.map(g => g.type === typeKey
      ? {...g, count: Math.max(0, Math.min(20, newCount))}
      : g));
  };
  const total = guests.reduce((s, g) => s + g.count, 0);
  const equivAdulte = (profile.members?.reduce((s,m)=>s+adultEquivalent(m),0) || 0)
    + guests.reduce((s, g) => s + g.count * (ratios[g.type] ?? 0), 0);
  const save = () => {
    onSave(selectedMeal, services, guests.filter(g => g.count > 0), note);
  };
  const mealLabel = selectedMeal === "lunch" ? "déjeuner" : "dîner";
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">🍾 Mode fête — {day}</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">✕</button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          Le {mealLabel} sera un repas festif structuré. La cible CG du jour est relâchée (+25 %)
          et les jours J-1 / J+1 sont compensés (−15 %, ADA 2023).
        </p>
        {/* Choix du meal hôte */}
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Sur quel repas ?</p>
        <div className="flex gap-2 mb-3">
          <label className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border cursor-pointer ${selectedMeal === "lunch" ? "bg-amber-50 dark:bg-amber-950 border-amber-400 dark:border-amber-600" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="feastMeal" checked={selectedMeal === "lunch"} onChange={() => setSelectedMeal("lunch")} />
            <span className="text-sm font-medium">☀ Déjeuner</span>
          </label>
          <label className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded border cursor-pointer ${selectedMeal === "dinner" ? "bg-indigo-50 dark:bg-indigo-950 border-indigo-400 dark:border-indigo-600" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="feastMeal" checked={selectedMeal === "dinner"} onChange={() => setSelectedMeal("dinner")} />
            <span className="text-sm font-medium">🌙 Dîner</span>
          </label>
        </div>
        {/* Choix du nombre de services */}
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Combien de services ?</p>
        <div className="space-y-2 mb-4">
          <label className={`flex items-start gap-2 px-3 py-2 rounded border cursor-pointer ${services === 2 ? "bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="feastServices" checked={services === 2} onChange={() => setServices(2)} className="mt-1" />
            <div className="flex-1">
              <div className="font-medium">🍽 2 services — plat + dessert</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Formule simple, repas familial festif.</div>
            </div>
          </label>
          <label className={`flex items-start gap-2 px-3 py-2 rounded border cursor-pointer ${services === 3 ? "bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
            <input type="radio" name="feastServices" checked={services === 3} onChange={() => setServices(3)} className="mt-1" />
            <div className="flex-1">
              <div className="font-medium">🥗 3 services — entrée + plat + dessert</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Repas complet pour grandes occasions.</div>
            </div>
          </label>
        </div>
        {/* Invités */}
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Invités</p>
        <div className="space-y-2">
          {GUEST_TYPES.map(t => {
            const row = guests.find(g => g.type === t.key);
            const ratio = ratios[t.key] ?? t.defaultRatio;
            return (
              <div key={t.key} className="flex items-center gap-3 px-3 py-2 rounded border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700">
                <span className="text-xl">{t.icon}</span>
                <div className="flex-1">
                  <div className="font-medium text-sm">{t.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">× {ratio.toFixed(2)}</div>
                </div>
                <button onClick={() => update(t.key, row.count - 1)} disabled={row.count === 0}
                  className="w-7 h-7 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">−</button>
                <span className="w-7 text-center font-bold">{row.count}</span>
                <button onClick={() => update(t.key, row.count + 1)} disabled={row.count >= 20}
                  className="w-7 h-7 rounded bg-slate-200 dark:bg-slate-700 disabled:opacity-30 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold">+</button>
              </div>
            );
          })}
        </div>
        <div className="mt-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Note (optionnel, max 50)</label>
          <input type="text" maxLength={50} value={note} onChange={e => setNote(e.target.value)}
            placeholder='ex : "Anniversaire Théo", "Repas de famille"'
            className="w-full px-3 py-2 text-sm rounded border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 focus:outline-none focus:border-rose-500"/>
        </div>
        <div className="mt-3 p-2 rounded bg-rose-50 dark:bg-rose-950 border border-rose-200 dark:border-rose-800 text-xs">
          <strong>{profile.members?.length || 0}</strong> membre{(profile.members?.length || 0) > 1 ? "s" : ""}
          {total > 0 && <> + <strong>{total}</strong> invité{total > 1 ? "s" : ""}</>}
          {" · équivalent "}<strong>{equivAdulte.toFixed(1)}</strong> portion{equivAdulte > 1 ? "s" : ""} adulte
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-4 py-2 text-slate-600 dark:text-slate-300">Annuler</button>
          <button onClick={save}
            className="px-4 py-2 rounded-md text-sm font-medium text-white bg-rose-600 hover:bg-rose-700">
            🍾 Activer la fête
          </button>
        </div>
      </div>
    </Modal>
  );
}

// V2.85.0 (issue #76 L3) — Dialog d'édition d'un événement compétition.
// Choix type (endurance/intermittent/force/combat), durée prévue, note.
// Sources des recos affichées : ACSM 2016, IOC 2018, Burke LM.
function CompetitionEditorDialog({day, currentEvent, onSave, onClear, onClose}) {
  const [type, setType] = useState(currentEvent?.type || "intermittent");
  const [durationMin, setDurationMin] = useState(currentEvent?.durationMin || 60);
  const [note, setNote] = useState(currentEvent?.note || "");
  const save = () => onSave(type, durationMin, note);
  const isEndurance = type === "endurance";
  const willCarbLoad = isEndurance && durationMin >= 90;
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-md w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">🏆 Jour de compétition — {day}</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">✕</button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          Marque ce jour comme jour de compétition. La veille et le jour J, l'app choisit des plats
          faciles à digérer ; de J-3 à J+2, un repère s'affiche sur chaque jour, même s'il tombe dans
          la semaine d'avant ou d'après. Sources : ACSM/AND/DC 2016, IOC Consensus 2018.
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2 font-semibold">Type de compétition</p>
        <div className="space-y-2 mb-3">
          {COMPETITION_TYPES.map(ct => (
            <label key={ct.key} className={`flex items-start gap-2 px-3 py-2 rounded border cursor-pointer ${type === ct.key ? "bg-amber-50 dark:bg-amber-950 border-amber-400 dark:border-amber-600" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}>
              <input type="radio" name="compType" checked={type === ct.key} onChange={() => setType(ct.key)} className="mt-1" />
              <div className="flex-1">
                <div className="font-medium text-sm">{ct.icon} {ct.label}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{ct.desc}</div>
              </div>
            </label>
          ))}
        </div>
        <div className="mb-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Durée prévue (minutes)
          </label>
          <input type="number" min="0" max="600" step="5" value={durationMin}
            onChange={e => setDurationMin(parseInt(e.target.value) || 0)}
            className="w-full px-3 py-2 text-sm rounded border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 focus:outline-none focus:border-amber-500"/>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {willCarbLoad ? "↗ Carb-load automatique J-3 à J-1 (endurance ≥ 90 min)." : "Pas de carb-load (réservé endurance ≥ 90 min)."}
          </p>
        </div>
        <div className="mb-3">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Note (optionnel, max 50)</label>
          <input type="text" maxLength={50} value={note}
            onChange={e => setNote(e.target.value)}
            placeholder='ex : "Marathon Paris", "Tournoi padel"'
            className="w-full px-3 py-2 text-sm rounded border bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 focus:outline-none focus:border-amber-500"/>
        </div>
        <div className="p-2 rounded bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 text-xs">
          <strong>Modulation auto J-3 à J+2 :</strong>
          <ul className="mt-1 ml-3 list-disc">
            {willCarbLoad && <li>J-3 à J-1 : repère carb-load (↗ glucides 8-12 g/kg/j)</li>}
            <li>Veille (J-1) et jour J : déjeuner et dîner faciles à digérer (peu de fibres et de graisses), choisis à la génération</li>
            <li>Jour J : manger 3-4 h avant l'épreuve</li>
            <li>J+1 à J+2 : repère récupération (🔋 ratio glucides:protéines 3:1)</li>
            {type === "combat" && <li>Post-pesée : 1-1.2 L eau + 1 g/kg glucides + sodium</li>}
          </ul>
        </div>
        <div className="flex justify-between gap-2 mt-4">
          {currentEvent ? (
            <button onClick={onClear} className="px-4 py-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950 rounded text-sm font-medium">
              🗑 Supprimer
            </button>
          ) : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-slate-600 dark:text-slate-300">Annuler</button>
            <button onClick={save}
              className="px-4 py-2 rounded-md text-sm font-medium text-white bg-amber-600 hover:bg-amber-700">
              {currentEvent ? "Mettre à jour" : "🏆 Activer"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// Helper de recherche : minuscules + suppression d'accents pour rendre le filtre
// indulgent (taper "saumon" matche "Saumon", "saumon" et "saumon fumé"). Mutualisable
// si on veut harmoniser plus tard avec la barre de recherche de LibraryView.
function normalizeForSearch(s) {
  // NFD décompose "é" → "e" + U+0301 (accent aigu combinant). On vire ensuite
  // toute la plage U+0300..U+036F (combining diacritical marks). Résultat :
  // recherche tolérante à l'absence d'accents (ex : "saumon fume" matche
  // "Saumon fumé").
  return (s || "").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// V2.101.1 (issue #99) \u2014 Recherche recette multi-crit\u00e8res. Les mots-cl\u00e9s
// s\u00e9par\u00e9s par \u00ab + \u00bb sont combin\u00e9s en ET : "noix + poire" ne remonte que les
// recettes qui matchent noix ET poire. Chaque crit\u00e8re est cherch\u00e9 dans le nom,
// les tags et les 5 premiers ingr\u00e9dients (on borne \u00e0 5 pour \u00e9viter de matcher
// des items mineurs omnipr\u00e9sents comme \u00ab sel \u00bb ou \u00ab huile d'olive \u00bb). Sans
// \u00ab + \u00bb, comportement mono-crit\u00e8re classique (une seule sous-cha\u00eene). Insensible
// casse/accents via normalizeForSearch. R\u00e9utilis\u00e9 par la Biblioth\u00e8que ET la
// modale \u00ab Remplacer \u00bb (source unique).
function recipeMatchesSearch(recipe, query) {
  const terms = (query || "").split("+").map(t => normalizeForSearch(t.trim())).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    normalizeForSearch(recipe.name),
    ...(recipe.tags || []).map(normalizeForSearch),
    ...(recipe.ing || []).slice(0, 5).map(([name]) => normalizeForSearch(name)),
  ];
  return terms.every(term => haystack.some(h => h.includes(term)));
}

function ReplaceDialog({day, meal, poolType, season, profile, currentId, feastMode, onPick, onClose}) {
  const [query, setQuery] = useState("");
  const [includeNonFeast, setIncludeNonFeast] = useState(false);
  const inputRef = useRef(null);
  // Auto-focus à l'ouverture pour permettre de taper directement sans clic.
  useEffect(() => { inputRef.current?.focus(); }, []);
  // V2.101.5 (#100) — effectiveType = type réel du pool (pour une PART festive :
  // dessert = "dessert", entrée = "snack"). Un DESSERT de fête peut donner accès
  // aux desserts NON festifs via un toggle (finir sur une note plus légère),
  // tout en gardant les desserts festifs par défaut. On ne relâche PAS pour
  // l'entrée/le plat (cohérence du repas de fête).
  const effectiveType = poolType || meal;
  const dessertEscape = feastMode && effectiveType === "dessert";
  const restrictFeast = feastMode && !(dessertEscape && includeNonFeast);
  // Pool de base : type/saison/allergies/exclusions, indépendant de la recherche.
  // V2.77.1 (#81) — En mode fête, restreint au tag "festif" pour cohérence
  // avec le toggle 🍾 (l'utilisateur reste dans la sélection festive).
  const basePool = RECIPES.filter(r =>
    // V2.101.4 — poolType permet de filtrer sur le type d'une PART festive
    // (entrée = snack, dessert = dessert) différent du repas hôte (lunch/dinner).
    r.type === effectiveType &&
    (!restrictFeast || (r.tags || []).includes("festif")) &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, effectiveAllergies(profile, null)) &&
    !recipeHasExcluded(r, effectiveExclusions(profile, null)) &&
    r.id !== currentId
  );
  // Filtre par recherche : délégué au helper partagé recipeMatchesSearch
  // (multi-critères « + » : "tomate + basilic". Voir sa définition). Source
  // unique avec la Bibliothèque.
  const pool = basePool.filter(r => recipeMatchesSearch(r, query));
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={onClose} onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-lg w-full max-h-[80vh] overflow-auto" onClick={e=>e.stopPropagation()}>
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-lg font-bold">Remplacer — {ALL_MEALS.find(m=>m.key===meal).label} de {day}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300">✕</button>
        </div>
        {/* V2.77.1 (#81) — Bandeau mode fête : restriction au pool festif */}
        {restrictFeast && (
          <div className="mb-3 p-2 rounded border bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-700 text-xs text-rose-800 dark:text-rose-200">
            🍾 <strong>Mode fête actif</strong> — {ALL_MEALS.find(m=>m.key===effectiveType)?.label?.toLowerCase() || "recette"}s de fête (recettes festives){dessertEscape ? "" : ". Désactive le mode fête sur ce repas (bouton 🍾) pour voir toutes les recettes."}
          </div>
        )}
        {/* V2.101.5 (#100) — Un dessert de fête peut piocher dans les desserts normaux */}
        {dessertEscape && (
          <label className="mb-3 flex items-center gap-2 text-xs cursor-pointer text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={includeNonFeast} onChange={e => setIncludeNonFeast(e.target.checked)} />
            <span>🍰 Inclure aussi les desserts <strong>non festifs</strong> (finir sur une note plus légère)</span>
          </label>
        )}
        {/* V2.18.0 — Barre de recherche : filtre par nom, tags ou ingrédient principal */}
        <div className="relative mb-3">
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="🔍 Rechercher (nom, ingrédient, tag — « + » pour cumuler)"
            className="w-full border border-slate-300 dark:border-slate-600 rounded-md px-3 py-2 pr-8 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => { setQuery(""); inputRef.current?.focus(); }}
              aria-label="Effacer la recherche"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-lg leading-none">
              ✕
            </button>
          )}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
          {pool.length} recette{pool.length > 1 ? "s" : ""} {query.trim() && `pour « ${query.trim()} »`} (sur {basePool.length} éligibles)
        </div>
        <div className="space-y-2">
          {pool.map(r => (
            <button key={r.id} onClick={() => onPick(r.id)}
              className="w-full text-left p-3 bg-slate-50 dark:bg-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950 hover:border-emerald-300 dark:hover:border-emerald-700 border border-slate-200 dark:border-slate-600 rounded transition">
              <p className="font-medium text-slate-800 dark:text-slate-100">
                {r.name}
                {recipeAdvanceInfo(r) && (
                  <span className="ml-1 text-amber-600" title={`À préparer ${recipeAdvanceInfo(r).label}`}>
                    {recipeAdvanceInfo(r).icon}
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ⏱ {recipeTimeLabel(r)} · {r.kcal}kcal · {recipeEffectiveCost(r).toFixed(2)}€/pers
                {recipeAdvanceInfo(r) && (
                  <span className="ml-1 text-amber-700 dark:text-amber-300 font-semibold">· {recipeAdvanceInfo(r).shortLabel} avance</span>
                )}
              </p>
            </button>
          ))}
          {pool.length === 0 && basePool.length === 0 && (
            <p className="text-slate-500 dark:text-slate-400 italic text-center py-4">Aucune alternative dans cette saison avec vos contraintes.</p>
          )}
          {pool.length === 0 && basePool.length > 0 && (
            <p className="text-slate-500 dark:text-slate-400 italic text-center py-4">
              Aucune recette ne correspond à « {query.trim()} ». Essaie un autre mot-clé ou efface la recherche.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

// V2.108.0 — Lazy-load html2pdf (partagé menu / liste / fiche recette).
// 906 KB chargés au 1er export seulement, puis servis par le cache SW.
function loadHtml2Pdf() {
  if (typeof window.html2pdf !== "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "html2pdf.bundle.min.js";
    s.onload = resolve;
    s.onerror = () => reject(new Error("html2pdf load failed"));
    document.head.appendChild(s);
  });
}

// V2.110.2 — Options html2canvas communes aux exports PDF.
// scrollX/scrollY = 0 : html2pdf capture un conteneur fixé en haut de
// l'écran, mais html2canvas décale par défaut la capture du défilement de
// la page → PDF blanc dès que la page est scrollée (quasi systématique sur
// iPhone, où le planning est long). Échelle plafonnée : Safari iOS renvoie
// un canvas vide sans erreur au-delà de sa limite de surface (~16,7 Mpx,
// valeur couramment citée, dépend de l'appareil).
function pdfCanvasOptions(el) {
  const w = Math.max(el?.scrollWidth || 0, 1100);
  const h = Math.max(el?.scrollHeight || 0, 800);
  const scale = Math.max(0.75, Math.min(2, Math.sqrt(16e6 / (w * h))));
  // V2.131.2 — html2canvas recopie TOUTE la page dans une iframe et attend
  // qu'elle soit « complete » (images comprises) avant de dessiner. Avec la
  // nouvelle interface (planning et fiche pleins de photos), Safari iPhone
  // n'y arrivait pas : préparation sans fin. On ne recopie plus que la feuille
  // à exporter et le chemin qui y mène (+ <head> pour les styles). html2pdf
  // dessine une COPIE de la feuille, placée dans `.html2pdf__overlay`.
  const ignoreElements = n => {
    if (n.nodeType !== 1 || document.head.contains(n)) return false;
    if (n.closest(".html2pdf__overlay") || n.querySelector(".html2pdf__overlay")) return false;
    return !(el && (n.contains(el) || el.contains(n)));
  };
  return {scale, useCORS: false, logging: false, backgroundColor: "#ffffff", scrollX: 0, scrollY: 0, ignoreElements};
}

// V2.110.2 — Impression compatible iPhone / iPad. Sur iOS, window.print()
// rend la main tout de suite et `afterprint` part AVANT la fermeture du
// dialogue (bug WebKit #245171) : démonter la page imprimable à ce moment-là
// faisait imprimer le planning ou des pages blanches. La vue d'impression
// reste donc montée jusqu'à la prochaine interaction avec la page (le
// dialogue système bloque les touches tant qu'il est ouvert). Renvoie une
// fonction d'annulation.
//
// V2.184.2 — iPhone : la fenêtre d'impression ne s'ouvrait plus du tout.
// window.print() était appelé dans un setTimeout après le rendu de la page
// A4 : hors du geste de l'utilisateur, iOS (app installée surtout) l'ignore
// sans rien dire. printFromClick() monte la page A4 tout de suite
// (flushSync) puis appelle window.print() DANS le toucher. Le retour à
// l'app reste géré par returnAfterPrint (prochaine touche).
function printFromClick(mount) {
  ReactDOM.flushSync(mount);
  window.print();
}
function returnAfterPrint(onReturn) {
  const handler = () => { cleanup(); onReturn(); };
  const cleanup = () => {
    clearTimeout(armTimer);
    window.removeEventListener("pointerdown", handler, true);
    window.removeEventListener("keydown", handler, true);
  };
  const armTimer = setTimeout(() => {
    window.addEventListener("pointerdown", handler, true);
    window.addEventListener("keydown", handler, true);
  }, 500);
  return cleanup;
}

// V2.131.0 — Partage natif (Web Share API) : la feuille de partage du système
// propose les apps installées (WhatsApp, Signal, Mail…), Imprimer et
// Enregistrer dans Fichiers. Absente de certains navigateurs (Firefox sur
// ordinateur notamment) → bouton masqué, 🖨 et 📄 restent.
const CAN_SHARE = typeof navigator !== "undefined" && typeof navigator.share === "function";
// V2.184.3 — iPhone / iPad, app installée sur l'écran d'accueil : window.print()
// ne fait RIEN (pas de fenêtre d'impression, aucun message), même appelé dans
// le toucher (vérifié par HedgeX sur iPhone 17 en V2.184.2). On passe alors par
// un PDF + la feuille de partage d'iOS, qui propose « Imprimer ».
// `navigator.standalone` n'existe que sur iOS/iPadOS (true = app installée).
// Fonction (et non constante) : lue au moment du toucher.
const printViaShare = () => typeof navigator !== "undefined" && navigator.standalone === true && typeof navigator.share === "function";

// Ouvre la feuille de partage avec le PDF. Renvoie false si iOS refuse faute de
// geste récent (NotAllowedError) : il faut alors un 2e toucher.
async function sharePdfForPrint(file) {
  try { await navigator.share({files: [file], title: file.name}); return true; }
  catch (e) {
    if (e?.name === "NotAllowedError") return false;
    if (e?.name !== "AbortError") console.error("[print] partage", e);
    return true;
  }
}

// V2.136.0 — Écran allumé pendant qu'une recette est ouverte (mains sales en
// cuisine : plus besoin de déverrouiller pour lire l'étape suivante).
// Screen Wake Lock API : Chrome/Android, Safari iOS/iPadOS (y compris l'app
// installée sur l'écran d'accueil depuis iOS 18.4). Le verrou est relâché par
// le système dès que l'app passe en arrière-plan : on le redemande au retour,
// et au premier toucher si Safari l'a refusé faute de geste de l'utilisateur.
// Toujours actif (décision HedgeX 2026-11-09, validé sur iPhone et iPad
// installés) : pas de bouton, pas de réglage. Aucune donnée ne sort.
const CAN_WAKE_LOCK = typeof navigator !== "undefined" && !!navigator.wakeLock && typeof navigator.wakeLock.request === "function";
function useScreenWakeLock(enabled) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!enabled || !CAN_WAKE_LOCK) { setHeld(false); return; }
    let lock = null, stopped = false, pending = false;
    const acquire = async () => {
      if (stopped || pending || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      pending = true;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (stopped) { l.release().catch(() => {}); return; }
        lock = l;
        setHeld(true);
        l.addEventListener("release", () => { if (!stopped) setHeld(false); });
      } catch (e) {
        if (!stopped) setHeld(false);
      } finally { pending = false; }
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    document.addEventListener("pointerdown", acquire, true);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      document.removeEventListener("pointerdown", acquire, true);
      if (lock && !lock.released) lock.release().catch(() => {});
    };
  }, [enabled]);
  return held;
}

// Icône « partager » façon Apple (carré ouvert + flèche vers le haut).
// V2.143.2 — Icône « régénérer » au trait (flèche circulaire), transparente,
// couleur du texte (currentColor) : remplace l'emoji 🔄.
function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1.1em" height="1.1em" fill="none" stroke="currentColor" strokeWidth="2.5"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{display: "inline-block", verticalAlign: "-0.2em"}}>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v5h-5" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2"
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{display: "inline-block", verticalAlign: "-0.125em"}}>
      <path d="M12 3v12" /><path d="M7.5 7.5 12 3l4.5 4.5" /><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
    </svg>
  );
}

// V2.172.0 (#105) — Mention discrète en fin de partage et d'impression, pour le
// bouche-à-oreille. Lien en clair, sans paramètre de suivi.
const MADE_WITH = "Préparé avec La Mijoterie · lamijoterie.eu";

// V2.133.0 — Liste de courses en texte : rayon par rayon, articles NON cochés
// seulement (cochés = déjà à la maison ou dans le panier), puis « Mes ajouts ».
function shoppingShareText(week, entries, checks, manualItems) {
  const lines = [`🛒 Liste de courses — semaine du ${formatShort(week)}`];
  for (const [cat, list] of entries) {
    const left = list.filter(it => !checks[`${it.name}|${it.unit}`]);
    if (!left.length) continue;
    lines.push("", dataRef.categoryLabel(cat).toUpperCase());
    for (const it of left) {
      const qty = formatQtyShopping(it.qty, it.unit, it.name, it.category);
      lines.push(`• ${it.label || it.name}${qty ? ` — ${qty}` : ""}`);
    }
  }
  const extra = (manualItems || "").split("\n").map(l => l.trim()).filter(l => l && !checks[`ajout|${l}`]);
  if (extra.length) { lines.push("", "AUTRES"); extra.forEach(l => lines.push(`• ${l}`)); }
  lines.push("", MADE_WITH);
  return lines.join("\n");
}

// Texte de secours quand le navigateur ne sait partager que du texte (pas de fichier).
// V2.161.0 — Quantités = celles affichées dans la fiche (foyer + convives).
function recipeShareText(recipe, mult = null, qtyLabel = "") {
  const ing = (recipe.ing || []).map(([n, q, u, c]) => `• ${n} : ${mult ? formatQty(scaleQty(q, mult, n, c), u, n) : `${+q} ${dataRef.unitLabel(u, +q)}`}`).join("\n");
  const steps = (recipe.steps || []).map((s, k) => `${k + 1}. ${s}`).join("\n");
  return `${recipe.name}\n\nIngrédients ${mult ? qtyLabel : "(pour 1 personne)"} :\n${ing}\n\nÉtapes :\n${steps}\n\n${MADE_WITH}`;
}

// Partage la fiche PDF (ou, à défaut / file = null, le texte). AbortError =
// l'utilisateur a fermé la feuille → rien à faire ; NotAllowedError = le toucher
// est « trop vieux » (génération longue, Safari) → on propose un 2e bouton.
async function shareRecipeFile(file, recipe, setPending, mult = null, qtyLabel = "") {
  try {
    if (file && navigator.canShare && navigator.canShare({files: [file]})) {
      await navigator.share({files: [file], title: recipe.name});
    } else {
      await navigator.share({title: recipe.name, text: recipeShareText(recipe, mult, qtyLabel)});
    }
  } catch (e) {
    if (e?.name === "NotAllowedError") setPending({file});
    else if (e?.name !== "AbortError") console.error("[share] recette", e);
  }
}

// V2.108.0 — Fiche recette imprimable / exportable PDF (A4 portrait).
// Styles inline (pas de classes dark:) → rendu identique à l'écran, à
// l'impression et dans html2canvas, quel que soit le thème de l'app.
// Privacy : liste les allergènes de la recette mais JAMAIS les noms des
// membres concernés (le PDF peut être partagé hors de l'appareil).
function RecipePrintSheet({recipe, mult, qtyLabel}) {
  const gly = computeRecipeGlycemic(recipe);
  const macros = computeRecipeMacros(recipe);
  const advance = recipeAdvanceInfo(recipe);
  const ink = "#0f172a", muted = "#475569", green = "#047857";
  const meta = [
    `⏱ Préparation ${recipe.prep} min`,
    `🔥 Cuisson ${recipe.cook} min`,
    recipe.rest > 0 ? `❄ Repos ${recipe.rest >= 60 ? `${Math.round(recipe.rest/60*10)/10} h` : `${recipe.rest} min`}` : null,
    `📊 Difficulté ${"★".repeat(recipe.diff)}${"☆".repeat(Math.max(0, 3 - recipe.diff))}`,
    `🔢 ${recipeKcal(recipe)} kcal/pers`,
    gly ? `📈 CG ${gly.cg} (${glycemicTier(gly.cg) === "low" ? "bas" : glycemicTier(gly.cg) === "medium" ? "modéré" : "élevé"})` : null,
    macros ? `P ${macros.protein} g · L ${macros.fat} g · G ${macros.carbs} g` : null,
  ].filter(Boolean);
  return (
    <div className="recipe-print-sheet" style={{background: "#fff", color: ink, padding: "8mm", fontSize: "11pt", lineHeight: 1.45, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif"}}>
      <div style={{borderBottom: `2px solid ${green}`, paddingBottom: "3mm", marginBottom: "4mm"}}>
        <h1 style={{fontSize: "18pt", fontWeight: 700, color: green, margin: 0}}>{recipe.name}</h1>
        <p style={{fontSize: "9.5pt", color: muted, margin: "2mm 0 0"}}>{meta.join("  ·  ")}</p>
        {advance && (
          <p style={{fontSize: "10pt", color: "#92400e", fontWeight: 600, margin: "2mm 0 0"}}>{advance.icon} À commencer {advance.label} avant le service{advance.note ? ` (${advance.note})` : ""}</p>
        )}
      </div>
      {recipe.allergens?.length > 0 && (
        <div style={{border: "1.5px solid #dc2626", background: "#fef2f2", color: "#991b1b", borderRadius: "2mm", padding: "2mm 3mm", marginBottom: "4mm", fontWeight: 600}}>
          ⚠ Contient : {recipe.allergens.map(a => dataRef.allergenLabel(a)).join(", ")}
        </div>
      )}
      <h2 style={{fontSize: "13pt", fontWeight: 700, margin: "0 0 1.5mm"}}>
        🧺 Ingrédients <span style={{fontSize: "9pt", fontWeight: 400, color: muted}}>{qtyLabel}</span>
      </h2>
      <table style={{width: "100%", borderCollapse: "collapse", marginBottom: "5mm"}}>
        <tbody>
          {recipe.ing.map(([name, qty, unit, cat], i) => (
            <tr key={i} style={{borderBottom: "1px dashed #cbd5e1", breakInside: "avoid"}}>
              <td style={{padding: "1mm 0"}}>☐ {name}</td>
              <td style={{padding: "1mm 0", textAlign: "right", whiteSpace: "nowrap", fontFamily: "ui-monospace, monospace", color: muted}}>
                {formatQty(scaleQty(qty, mult, name, cat), unit, name)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 style={{fontSize: "13pt", fontWeight: 700, margin: "0 0 1.5mm"}}>🍳 Étapes</h2>
      <ol style={{margin: 0, paddingLeft: 0, listStyle: "none"}}>
        {recipe.steps.map((s, i) => (
          <li key={i} style={{display: "flex", gap: "3mm", marginBottom: "2.5mm", breakInside: "avoid", pageBreakInside: "avoid"}}>
            <span style={{flexShrink: 0, width: "6.5mm", height: "6.5mm", borderRadius: "50%", background: green, color: "#fff", fontWeight: 700, fontSize: "9.5pt", display: "flex", alignItems: "center", justifyContent: "center"}}>{i + 1}</span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
      <p style={{marginTop: "6mm", paddingTop: "2mm", borderTop: "1px solid #e2e8f0", fontSize: "8pt", color: "#94a3b8"}}>
        🌿 {MADE_WITH} · {(/V\d+\.\d+\.\d+/.exec(document.title)?.[0]) || ""} · imprimé le {new Date().toLocaleDateString("fr-FR")} · CG : référence Harvard School of Public Health / GIF Sydney
      </p>
    </div>
  );
}

// ----- Recipe Modal --------------------------------------------------------
// V2.119.0 (refonte 1C) — Bandeau visuel de la fiche « magazine » : photo de
// la recette si elle existe (avec mention IA, AI Act art. 50), sinon un repli
// illustré par cuisine (dégradé sauge → terracotta + emoji de la cuisine).
function RecipeHero({recipe, className = "h-44 md:h-64"}) {
  const c = (dataRef.cuisines() || []).find(x => x.id === recipe.cuisine);
  if (recipe.photo) {
    return (
      <div className={`relative ${className} bg-surface-2`}>
        <img src={recipe.photo} alt="" loading="lazy" className="w-full h-full object-cover" />
        <span className="absolute right-2 bottom-2 text-[11px] bg-black/55 text-white px-2 py-0.5 rounded-full">Image générée par IA</span>
      </div>
    );
  }
  return (
    <div className="relative h-28 md:h-36 bg-gradient-to-br from-sage-soft via-surface-2 to-terracotta-soft flex items-center justify-center" aria-hidden="true">
      <span className="text-5xl md:text-6xl opacity-80">{(c && c.id !== "universel" && c.emoji) || "🍽"}</span>
    </div>
  );
}

function RecipeModal({recipe, profile, season = null, attendees, guests = null, guestRatios = null, ratings, recentUsageCount = 0, onRate, canRate = () => true, cooked = null, onToggleCooked = null, onClose, isFavorite = false, onToggleFavorite = null, catalogMode = false}) {
  // V2.161.0 — Convives ponctuels depuis le catalogue (hors planning) : on
  // ajoute des personnes pour cuisiner/partager la recette, les quantités
  // (écran, impression, PDF partagé) suivent. Éphémère : rien n'est enregistré,
  // la liste de courses et le budget de la semaine ne bougent pas.
  const [extraGuests, setExtraGuests] = useState({});
  // V2.162.0 — … et choisir qui mange parmi le foyer (« juste pour 2 ce soir »).
  // Par défaut tout le foyer ; on décoche les absents.
  const [absentIds, setAbsentIds] = useState([]);
  if (catalogMode) guests = GUEST_TYPES.map(t => ({type: t.key, count: extraGuests[t.key] || 0})).filter(g => g.count > 0);
  const guestWord = catalogMode ? "convive" : "invité";
  const hasContext = Array.isArray(attendees);
  const nAll = profile.members?.length || 0;
  const nPresent = hasContext ? attendees.length : nAll;
  const isExternal = hasContext && nPresent === 0; // V2.34.0 — repas pris à l'extérieur
  const isPartial = hasContext && nPresent > 0 && nPresent < nAll;
  // Si repas externe : on affiche les quantités pour la famille complète à titre indicatif
  // (sinon on aurait des qty × 0 dans toute la fiche, illisible).
  // V2.101.6 (#100) — Inclut les invités du slot (fête ou normal) dans l'échelle
  // des quantités affichées. Avant, mealEquivalents était appelé sans guests →
  // la fiche recette ignorait les invités (les quantités ne bougeaient pas).
  const guestN = isExternal ? 0 : totalGuestCount(guests);
  // V2.101.7 — Inclure les invités même SANS attendance explicite (cas courant :
  // tout le monde présent par défaut). Avant, quand l'attendance n'était pas
  // définie (hasContext=false), on tombait sur totalEquivalents(profile) qui
  // IGNORE les invités → les quantités ne changeaient pas quand on ajoutait des
  // invités (le libellé « +N invités » s'affichait pourtant, d'où l'incohérence).
  // mealEquivalents(profile, null|undefined, guests) = famille complète + invités.
  // Catalogue : membres cochés + convives. Personne de choisi → 1 portion adulte
  // (jamais de quantités à 0). Le libellé ne cite aucun prénom : il part aussi
  // dans l'impression, le PDF et le partage.
  const catMembers = catalogMode ? (profile.members || []).filter(m => !absentIds.includes(m.id)) : [];
  const catMult = catMembers.reduce((s, m) => s + adultEquivalent(m), 0) + guestEquivalents(guests, guestRatios);
  const catWho = [
    absentIds.length === 0 ? (nAll ? "la famille" : "") : catMembers.length ? `${catMembers.length} sur ${nAll} du foyer` : "",
    guestN > 0 ? `${guestN} convive${guestN > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(" + ");
  const mult = catalogMode ? (catMult || 1)
    : isExternal ? totalEquivalents(profile)
    : (hasContext || guestN > 0)
      ? mealEquivalents(profile, attendees, guests, guestRatios)
      : totalEquivalents(profile);
  const qtyLabel = catalogMode
    ? (catMult ? `(pour ${catWho}, soit ${mult.toFixed(1)} équiv. adultes)` : nAll ? "(personne de choisi : quantités pour 1 portion adulte)" : "(pour 1 portion adulte)")
    : isExternal
    ? `(famille complète à titre indicatif, soit ${mult.toFixed(1)} équiv. adultes)`
    : isPartial
    ? `(pour ${nPresent} présent${nPresent>1?"s":""} sur ${nAll}${guestN>0?` + ${guestN} invité${guestN>1?"s":""}`:""}, soit ${mult.toFixed(1)} équiv. adultes)`
    : `(pour la famille${guestN>0?` + ${guestN} ${guestWord}${guestN>1?"s":""}`:""}, soit ${mult.toFixed(1)} équiv. adultes)`;
  // V2.108.0 — Export fiche recette : "print" (dialogue d'impression natif,
  // qui propose aussi « Enregistrer en PDF ») ou "pdf" (fichier direct via
  // html2pdf). La fiche est rendue par portail en enfant direct de <body>,
  // hors écran ; en impression, le CSS `body.printing-recipe` masque tout
  // le reste. Les quantités imprimées = celles affichées (mult du slot).
  const [exportMode, setExportMode] = useState(null); // null | "print" | "pdf" | "share"
  // V2.131.0 — Partager (feuille de partage du système : WhatsApp, Mail,
  // Imprimer, Enregistrer dans Fichiers…). Le PDF est fabriqué ici puis remis
  // au système : rien ne passe par un serveur. Safari exige que navigator.share
  // suive de près le toucher ; si la génération a été trop longue, le fichier
  // prêt est gardé dans `pendingShare` et un 2e bouton le partage.
  const [pendingShare, setPendingShare] = useState(null); // {file: File | null} | null (null = texte)
  const sheetRootRef = useRef(null);
  // V2.136.1 — Écran allumé tant que la fiche est ouverte (toujours, sans réglage).
  useScreenWakeLock(true);
  useEffect(() => {
    if (!CAN_SHARE) return;
    const t = setTimeout(() => loadHtml2Pdf().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!exportMode) return;
    let cancelled = false;
    const body = document.body;
    if (exportMode === "print") {
      // V2.110.2 — Plus d'`afterprint` : sur iOS il part avant l'impression
      // et démontait la fiche (→ planning ou pages blanches imprimés).
      body.classList.add("printing-recipe");
      const stop = returnAfterPrint(() => { if (!cancelled) setExportMode(null); });
      return () => { cancelled = true; stop(); body.classList.remove("printing-recipe"); };
    }
    const watchdog = setTimeout(() => {
      if (cancelled) return;
      cancelled = true; setExportMode(null);
      // Partage : on propose d'envoyer la recette en texte plutôt que d'échouer.
      if (exportMode === "share") { setPendingShare({file: null}); return; }
      alert("La préparation de la fiche prend trop de temps sur cet appareil. Réessaie, ou utilise 🖨 puis « Enregistrer en PDF » depuis la fenêtre d'impression.");
    }, exportMode === "share" ? 20000 : 45000);
    (async () => {
      try {
        await loadHtml2Pdf();
        await new Promise(r => setTimeout(r, 150));
        const el = sheetRootRef.current?.querySelector(".recipe-print-sheet");
        if (cancelled || !el) return;
        const slug = canonicalName(recipe.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || recipe.id;
        const worker = window.html2pdf().set({
          filename: `recette-${slug}.pdf`,
          margin: [10, 10, 10, 10],
          image: {type: "jpeg", quality: 0.92},
          html2canvas: pdfCanvasOptions(el),
          jsPDF: {unit: "mm", format: "a4", orientation: "portrait"},
          pagebreak: {mode: ["css", "legacy"], avoid: ["li", "tr"]},
        }).from(el);
        if (exportMode === "share") {
          const blob = await worker.outputPdf("blob");
          if (cancelled) return;
          const file = new File([blob], `recette-${slug}.pdf`, {type: "application/pdf"});
          await shareRecipeFile(file, recipe, setPendingShare, mult, qtyLabel);
        } else {
          await worker.save();
        }
      } catch (e) {
        console.error("[pdf] export recette failed", e);
        alert("Échec de l'export PDF : " + (e.message || "erreur inconnue") + "\nL'impression (🖨) reste disponible, avec l'option « Enregistrer en PDF ».");
      } finally {
        clearTimeout(watchdog);
        if (!cancelled) setExportMode(null);
      }
    })();
    return () => { cancelled = true; clearTimeout(watchdog); };
  }, [exportMode]);
  // V2.119.0 (refonte 1C) — Sections de la fiche, partagées par la mise en page
  // classique et la mise en page « magazine » de la nouvelle interface.
  // Qui aime quoi (écran uniquement : la fiche imprimée/PDF n'affiche jamais de prénoms).
  const likedBlock = (() => {
            const liked = recipeLikedBy(recipe, profile);
            if (!liked.length) return null;
            return (
              <div className="flex flex-wrap gap-1 text-sm">
                {liked.map(({member, likes}) => (
                  <span key={member.id} className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200">
                    {member.name} <span className="text-rose-500 dark:text-rose-400">❤</span> {likes.join(", ")}
                  </span>
                ))}
              </div>
            );
          })();
  // V2.182.0 — Nouvelle interface : allergènes sur une ligne (bandeau rouge). Allergène
  // d'un membre ou de la famille = pastille rouge pleine + prénom (alerte visuelle rouge).
  const allergensLine = recipe.allergens?.length > 0 && (() => {
    const concerned = membersAllergicTo(profile, recipe.allergens);
    const familyHits = (profile.globalAllergies || []).filter(a => recipe.allergens.includes(a));
    const isCritical = concerned.length > 0 || familyHits.length > 0;
    return (
      <div className={`rounded-2xl border px-3 py-2 text-sm ${isCritical ? "bg-red-50 dark:bg-red-950/60 border-red-500" : "bg-danger-soft border-red-200 dark:border-red-900"}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-red-700 dark:text-red-300 mr-1">⚠ Contient</span>
          {recipe.allergens.map(a => {
            const memberHits = concerned.filter(m => (m.allergies || []).includes(a));
            const isHit = familyHits.includes(a) || memberHits.length > 0;
            const who = memberHits.length > 0 ? memberHits.map(m => m.name).join(", ") : familyHits.includes(a) ? "famille" : null;
            const label = dataRef.allergenLabel(a).replace(/\s*\(.*\)/, "");
            return (
              <span key={a} title={who ? `${label} — allergie : ${who}` : label}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${isHit ? "bg-red-600 text-white" : "bg-surface text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800"}`}>
                <span aria-hidden="true">{ALLERGEN_ICON[a] || "⚠"}</span>{label}{who ? ` · ${who}` : ""}
              </span>
            );
          })}
        </div>
        {isCritical && (
          <p className="font-bold mt-2 text-red-800 dark:text-red-200">⚠ Allergène incompatible avec votre foyer : cette recette ne devrait pas être proposée par la génération.</p>
        )}
      </div>
    );
  })();
  const allergensBlock = recipe.allergens?.length > 0 && (() => {
            const concerned = membersAllergicTo(profile, recipe.allergens);
            const familyHits = (profile.globalAllergies || []).filter(a => recipe.allergens.includes(a));
            const isCritical = concerned.length > 0 || familyHits.length > 0;
            return (
              /* V2.156.0 — Allergènes en icônes, comme dans Mon foyer (même icône par allergène).
                 Allergène d'un membre / de la famille = tuile rouge pleine + « ! » + prénom. */
              <div className={`border p-3 rounded-2xl text-sm ${isCritical ? "bg-red-50 dark:bg-red-950/60 border-red-500" : "border-red-200 dark:border-red-900"}`}>
                <div className="flex items-center gap-2 mb-2 font-semibold text-red-700 dark:text-red-300">
                  <span className="text-lg leading-none">⚠</span>Contient
                </div>
                <div className="flex flex-wrap gap-x-1 gap-y-2">
                  {recipe.allergens.map(a => {
                    const memberHits = concerned.filter(m => (m.allergies || []).includes(a));
                    const isFamilyHit = familyHits.includes(a);
                    const isHit = isFamilyHit || memberHits.length > 0;
                    const who = memberHits.length > 0 ? memberHits.map(m => m.name).join(", ") : isFamilyHit ? "famille" : null;
                    const label = dataRef.allergenLabel(a);
                    return (
                      <div key={a} className="w-[68px] flex flex-col items-center gap-1" title={who ? `${label} — allergie : ${who}` : label}>
                        <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[26px] ${isHit
                          ? "bg-red-600 text-white"
                          : "bg-red-100 dark:bg-red-900/60 text-red-600 dark:text-red-300 ring-1 ring-red-300 dark:ring-red-700"}`}>
                          {ALLERGEN_ICON[a] || "⚠"}
                          {isHit && <AlertBadge level="over" />}
                        </span>
                        <span className="text-[11px] leading-tight text-center w-full text-red-700 dark:text-red-300 font-semibold">{label.replace(/\s*\(.*\)/, "")}</span>
                        {who && <span className="text-[10px] leading-tight text-center w-full text-red-600 dark:text-red-400 italic">{who}</span>}
                      </div>
                    );
                  })}
                </div>
                {isCritical && (
                  <p className="font-bold mt-3 text-red-800 dark:text-red-200">⚠ Allergène incompatible avec votre foyer : cette recette ne devrait pas être proposée par la génération.</p>
                )}
              </div>
            );
          })();
  const externalBlock = isExternal && (
            <div className="bg-sky-50 dark:bg-sky-950 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 text-sm rounded p-3">
              🌃 <strong>Repas pris à l'extérieur</strong> — ce repas n'entre ni dans la liste de courses ni dans le budget de la semaine. Les quantités ci-dessous sont données pour la famille, à titre indicatif.
            </div>
          );
  const ingredientsBlock = (
          <div>
            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-2">🧺 Ingrédients <span className={`text-xs font-normal ${isExternal ? "text-sky-700 dark:text-sky-300 font-medium" : isPartial ? "text-amber-700 dark:text-amber-300 font-medium" : "text-slate-500 dark:text-slate-400"}`}>{qtyLabel}</span></h3>
            {catalogMode && (
              <div className="no-print mb-3">
                {nAll > 0 && (
                  <>
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">🏠 Qui mange ?</div>
                    <div className="flex flex-wrap gap-2 mb-3">
                      {profile.members.map(m => {
                        const on = !absentIds.includes(m.id);
                        return (
                          <button key={m.id} type="button" aria-pressed={on}
                            onClick={() => setAbsentIds(p => on ? [...p, m.id] : p.filter(id => id !== m.id))}
                            className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full border text-xs transition-opacity ${on
                              ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-semibold"
                              : "border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 opacity-60 line-through"}`}>
                            <MemberAvatar m={m} className="w-6 h-6" textClass="text-[11px] font-bold" />
                            {m.name || "Membre"}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">👥 Ajouter des convives</span>
                  {(guestN > 0 || absentIds.length > 0) && (
                    <button type="button" onClick={() => { setExtraGuests({}); setAbsentIds([]); }}
                      className="text-xs underline text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">Réinitialiser</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {GUEST_TYPES.map(t => {
                    const n = extraGuests[t.key] || 0;
                    const set = v => setExtraGuests(p => ({...p, [t.key]: Math.max(0, Math.min(20, v))}));
                    return (
                      <div key={t.key} className={`flex items-center gap-1 pl-2 pr-1 py-1 rounded-full border text-xs ${n > 0
                        ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"
                        : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"}`}>
                        <span className="text-base leading-none">{t.icon}</span>
                        <span>{t.label}</span>
                        <button type="button" onClick={() => set(n - 1)} disabled={n === 0} aria-label={`Retirer un convive ${t.label.toLowerCase()}`}
                          className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 disabled:opacity-30 font-bold leading-none">−</button>
                        <span className="w-4 text-center font-bold">{n}</span>
                        <button type="button" onClick={() => set(n + 1)} disabled={n >= 20} aria-label={`Ajouter un convive ${t.label.toLowerCase()}`}
                          className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 disabled:opacity-30 font-bold leading-none">+</button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            <ul className="space-y-1">
              {recipe.ing.map(([name,qty,unit,cat],i) => (
                <li key={i} className="flex justify-between gap-3 text-sm border-b border-dashed border-slate-200 dark:border-slate-700 py-1">
                  <span>{name}</span>
                  {/* V2.119.0 — Sur petit écran la quantité peut passer à la ligne (« 2 u (≈200 g/pièce soit 400 g) » débordait à 360 px). */}
                  <span className="font-mono text-slate-600 dark:text-slate-300 text-right sm:whitespace-nowrap">{formatQty(scaleQty(qty, mult, name, cat), unit, name)}</span>
                </li>
              ))}
            </ul>
          </div>
  );
  const stepsBlock = (
          <div>
            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-2">🍳 Étapes</h3>
            <ol className="space-y-3">
              {recipe.steps.map((s,i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex-shrink-0 w-7 h-7 rounded-full bg-emerald-600 text-white text-sm font-bold flex items-center justify-center">{i+1}</span>
                  <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{s}</p>
                </li>
              ))}
            </ol>
          </div>
  );
  const ratingBlock = (
          <div className="bg-slate-50 dark:bg-slate-800 rounded p-4 space-y-2">
            {onToggleCooked && (() => {
              const by = cooked?.by != null ? profile.members.find(m => m.id === cooked.by)?.name : null;
              const when = cooked ? new Date(cooked.at).toLocaleString("fr-FR", {weekday: "long", hour: "2-digit", minute: "2-digit"}) : "";
              return (
                <div className="flex flex-wrap items-center gap-2 pb-2 mb-1 border-b border-slate-200 dark:border-slate-700">
                  <button onClick={onToggleCooked}
                    className={`px-3 py-1.5 rounded text-sm font-medium border ${cooked
                      ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700"
                      : "border-emerald-600 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950"}`}>
                    {cooked ? "✅ Cuisiné" : "✓ Marquer comme cuisiné"}
                  </button>
                  {cooked && <span className="text-xs text-slate-600 dark:text-slate-300">{when}{by ? ` · par ${by}` : ""} — touche à nouveau pour annuler</span>}
                </div>
              );
            })()}
            <span className="font-medium text-slate-800 dark:text-slate-100 block">Notation par membre du foyer</span>
            {profile.members.map(m => {
              const memberRating = getMemberRating(ratings, recipe.id, m.id);
              const allowed = canRate(m.id);
              return (
                <div key={m.id} className="flex items-center gap-3 flex-wrap">
                  <span className="text-sm w-24 truncate text-slate-700 dark:text-slate-200">{m.name}</span>
                  <div className="flex gap-1">
                    {[1,2,3,4,5].map(n => (
                      <button key={n} onClick={() => onRate(n, m.id)} disabled={!allowed}
                        title={allowed ? undefined : `Seul(e) ${m.name} note depuis son appareil`}
                        className="text-xl hover:scale-110 transition disabled:hover:scale-100 disabled:cursor-default">
                        {n <= (memberRating||0) ? "⭐" : "☆"}
                      </button>
                    ))}
                  </div>
                  {memberRating != null && <span className="text-xs text-slate-600 dark:text-slate-300">({memberRating}/5)</span>}
                  {memberRating != null && allowed && (
                    <button onClick={() => onRate(null, m.id)} aria-label={`Retirer la note de ${m.name}`}
                      title="Retirer la note (comme si la recette n'avait jamais été notée)"
                      className="text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 underline">✕ Retirer</button>
                  )}
                </div>
              );
            })}
            {(() => {
              const eff = getEffectiveRating(ratings, recipe.id, profile);
              const noteFmt = eff.toFixed(1);
              return (
                <div className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2">
                  <span>Score effectif (moyenne pondérée par appétit) : <strong>{noteFmt}/5</strong></span>
                  {eff < 2 && <span className="text-red-600 dark:text-red-400">Sera évitée pour les prochains menus</span>}
                  {eff < 3 && eff >= 2 && <span className="text-amber-600 dark:text-amber-400">Sera dépriorité dans la génération</span>}
                </div>
              );
            })()}
          </div>
  );
  // V2.190.0 — Dans le <dialog> : hors de lui, la page est inerte (bouton
  // « Partager » inutilisable) et passe sous le premier plan.
  const floating = (
    <div className="contents" onClick={e => e.stopPropagation()}>
    {exportMode === "pdf" && <PdfGeneratingOverlay />}
    {exportMode === "share" && <PdfGeneratingOverlay label="Préparation de la fiche à partager…" />}
    {pendingShare && (
      <div className="fixed bottom-4 z-[70] no-print bg-slate-800 text-white pl-4 pr-2 py-2 rounded-lg shadow-lg text-sm flex items-center gap-2"
           style={{position: "fixed", left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100vw - 32px)"}}>
        <span>{pendingShare.file ? "La fiche PDF est prête." : "La fiche PDF n'a pas pu être préparée."}</span>
        <button onClick={() => { const f = pendingShare.file; setPendingShare(null); shareRecipeFile(f, recipe, setPendingShare, mult, qtyLabel); }}
          className="px-3 py-1.5 rounded-full bg-white text-slate-900 font-semibold whitespace-nowrap">{pendingShare.file ? "Partager" : "Partager en texte"}</button>
        <button onClick={() => setPendingShare(null)} aria-label="Annuler le partage" className="w-8 h-8 text-white/70">✕</button>
      </div>
    )}
    </div>
  );
  return (
    <>
    {exportMode && ReactDOM.createPortal(
      <div className="recipe-print-root" ref={sheetRootRef}>
        <style>{`@page { size: A4 portrait; margin: 1cm; }`}</style>
        <RecipePrintSheet recipe={recipe} mult={mult} qtyLabel={qtyLabel} />
      </div>,
      document.body
    )}
    {window.__V3_UI ? (
    <Modal className="no-print bg-black/50 md:items-center justify-center md:p-6" label={recipe.name} onClose={onClose} onClick={onClose}>
      {floating}
      <div
        className="relative bg-surface text-ink w-full md:max-w-5xl md:rounded-card md:shadow-card overflow-auto max-h-full md:max-h-[92vh]"
        onClick={e=>e.stopPropagation()}>
        {/* Seule une barre fine reste collée (règle 360 px de V2.113.1). */}
        <div className="sticky top-0 z-10 flex items-center gap-1 px-2 py-1.5 bg-surface/95 backdrop-blur border-b border-line">
          <button onClick={onClose} aria-label="Fermer la recette" className="w-10 h-10 rounded-full hover:bg-surface-2 text-muted text-xl">←</button>
          <span className="flex-1 min-w-0 truncate font-title font-semibold">{recipe.name}</span>
          {onToggleFavorite && (
            <button onClick={() => onToggleFavorite(recipe.id)} aria-label={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}
              title={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris (boost en génération)"}
              className={`w-10 h-10 rounded-full hover:bg-surface-2 text-xl ${isFavorite ? "" : "opacity-60"}`}>{isFavorite ? "⭐" : "☆"}</button>
          )}
          {/* V2.132.0 — Partager remplace 🖨 et 📄 là où il existe (la feuille de
              partage propose Imprimer et Enregistrer) ; sinon (Firefox ordinateur) ils restent. */}
          {CAN_SHARE ? (
            <button onClick={() => setExportMode("share")} disabled={!!exportMode} aria-label="Partager la recette"
              title="Partager la recette (message, mail, impression, enregistrement en PDF…)"
              className="w-10 h-10 rounded-full hover:bg-surface-2 text-lg disabled:opacity-40"><ShareIcon /></button>
          ) : (
            <>
              <button onClick={() => printViaShare() ? setExportMode("share") : printFromClick(() => { document.body.classList.add("printing-recipe"); setExportMode("print"); })} disabled={!!exportMode} aria-label="Imprimer la recette"
                title="Imprimer la recette (ou « Enregistrer en PDF » depuis la fenêtre d'impression)"
                className="w-10 h-10 rounded-full hover:bg-surface-2 text-lg disabled:opacity-40">🖨</button>
              <button onClick={() => setExportMode("pdf")} disabled={!!exportMode} aria-label="Télécharger la recette en PDF"
                title="Télécharger la recette en PDF (quantités de ce repas)"
                className="w-10 h-10 rounded-full hover:bg-surface-2 text-lg disabled:opacity-40">📄</button>
            </>
          )}
        </div>
        <RecipeHero recipe={recipe} />
        <div className="px-5 md:px-8 pt-5 pb-8 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-brand">
              {dataRef.cuisineLabel(recipe.cuisine)} · {ALL_MEALS.find(m => m.key === recipe.type)?.label || recipe.type}
            </p>
            <h2 className="font-title text-2xl md:text-3xl font-semibold leading-tight">{recipe.name}</h2>
            {/* V2.146.0 — Repères de la recette en icônes (détail dans une bulle au tap). */}
            <RecipeStatTiles recipe={recipe} season={season} recentUsageCount={recentUsageCount} squares />
          </div>
          {likedBlock}
          {allergensLine}
          {externalBlock}
          <div className="md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8 space-y-6 md:space-y-0">
            <div className="md:sticky md:top-16 self-start bg-surface-2/60 rounded-card p-4">{ingredientsBlock}</div>
            <div>{stepsBlock}</div>
          </div>
          {ratingBlock}
        </div>
      </div>
    </Modal>
    ) : (
    <Modal className="bg-black/60 items-center justify-center p-4 no-print" label={recipe.name} onClose={onClose} onClick={onClose}>
      {floating}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-2xl border border-slate-200 dark:border-slate-700 max-w-3xl w-full max-h-[90vh] overflow-auto" onClick={e=>e.stopPropagation()}>
        {/* V2.113.1 — Seule la barre titre + boutons reste collée en haut. Avant, tout
            l'en-tête (temps, macros, badges, tags) était « sticky » : sur un écran
            étroit (Galaxy S21, 360 px) il occupait presque toute la hauteur et ne
            laissait que 2 lignes pour faire défiler la recette. */}
        <div className="bg-gradient-to-r from-emerald-700 to-teal-600 text-white px-5 pt-2 sm:pt-4 pb-2 rounded-t-lg sticky top-0 z-10">
          {/* Téléphone : boutons sur leur propre ligne, titre sur toute la largeur. */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-start gap-1 sm:gap-3">
            <h2 className="text-lg sm:text-2xl font-bold leading-snug">{recipe.name}</h2>
            <div className="flex items-start justify-end gap-2 flex-shrink-0">
              {/* V2.62.0 (issue #20) — Toggle favori étoile, séparé de la
                  notation. Stocké au niveau du foyer. Boost ×1.3 dans
                  pickFromPool pour favoriser ces recettes en génération. */}
              {onToggleFavorite && (
                <button onClick={() => onToggleFavorite(recipe.id)}
                  title={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris (boost en génération)"}
                  className={`text-2xl transition hover:scale-110 ${isFavorite ? "" : "opacity-50 hover:opacity-100"}`}>
                  {isFavorite ? "⭐" : "☆"}
                </button>
              )}
              {/* V2.108.0 — Imprimer / exporter la fiche recette. V2.132.0 : Partager
                  les remplace là où il existe (Imprimer / Enregistrer y figurent). */}
              {CAN_SHARE ? (
                <button onClick={() => setExportMode("share")} disabled={!!exportMode}
                  title="Partager la recette (message, mail, impression, enregistrement en PDF…)"
                  aria-label="Partager la recette"
                  className="text-2xl transition hover:scale-110 opacity-80 hover:opacity-100 disabled:opacity-40"><ShareIcon /></button>
              ) : (
                <>
                  <button onClick={() => printViaShare() ? setExportMode("share") : printFromClick(() => { document.body.classList.add("printing-recipe"); setExportMode("print"); })} disabled={!!exportMode}
                    title="Imprimer la recette (ou « Enregistrer en PDF » depuis la fenêtre d'impression)"
                    aria-label="Imprimer la recette"
                    className="text-2xl transition hover:scale-110 opacity-80 hover:opacity-100 disabled:opacity-40">🖨</button>
                  <button onClick={() => setExportMode("pdf")} disabled={!!exportMode}
                    title="Télécharger la recette en PDF (quantités de ce repas)"
                    aria-label="Télécharger la recette en PDF"
                    className="text-2xl transition hover:scale-110 opacity-80 hover:opacity-100 disabled:opacity-40">📄</button>
                </>
              )}
              <button onClick={onClose} aria-label="Fermer la recette" className="text-white/80 hover:text-white text-2xl">✕</button>
            </div>
          </div>
        </div>
        <div className="bg-gradient-to-r from-emerald-700 to-teal-600 text-white px-5 pb-5">
            <div>
              <div className="flex flex-wrap gap-3 text-sm">
                <span>⏱ Préparation {recipe.prep} min</span>
                <span>🔥 Cuisson {recipe.cook} min</span>
                {recipe.rest > 0 && (
                  <span>❄ Repos {recipe.rest >= 60 ? `${Math.round(recipe.rest/60*10)/10}h` : `${recipe.rest} min`}</span>
                )}
                <span>📊 Difficulté {"⭐".repeat(recipe.diff)}</span>
                <span>🔢 {recipeKcal(recipe)} kcal/pers</span>
                {/* V2.82.0 (#17) — Macros par portion calculées depuis ingrédients */}
                {(() => {
                  const m = computeRecipeMacros(recipe);
                  if (!m) return null;
                  return (
                    <span className="bg-white/15 px-2 py-0.5 rounded font-medium"
                      title={`Calculé sur ${m.covered}/${m.total} ingrédients référencés. Précision Ciqual ±10-15%. Atwater : 4·P + 9·L + 4·G.`}>
                      P {m.protein}g · L {m.fat}g · G {m.carbs}g
                    </span>
                  );
                })()}
                <span>💰 ~{recipeEffectiveCost(recipe).toFixed(2)}€/pers</span>
                {recentUsageCount > 0 && (
                  <span className="bg-amber-500/90 text-white px-2 py-0.5 rounded-full font-medium" title="Nombre de fois où cette recette a été servie ces 15 derniers jours.">
                    🔁 {recentUsageCount}× / 15j
                  </span>
                )}
                {(() => {
                  const gly = computeRecipeGlycemic(recipe);
                  if (!gly) return null;
                  const tier = glycemicTier(gly.cg);
                  const cls = tier === "low" ? "bg-emerald-500 text-white"
                    : tier === "medium" ? "bg-amber-500 text-white"
                    : "bg-red-500 text-white";
                  const label = tier === "low" ? "IG bas ✓"
                    : tier === "medium" ? "IG modéré"
                    : "IG élevé ⚠ ";
                  // V2.95.0 (#83) — En tooltip, montre aussi le tier circadien
                  // par repas (lunch ≤14 / dinner ≤10).
                  const lunchTier = glycemicTierForMeal(gly.cg, "lunch");
                  const dinnerTier = glycemicTierForMeal(gly.cg, "dinner");
                  const lunchOk = lunchTier === "low" ? "✓" : lunchTier === "medium" ? "~" : "✗";
                  const dinnerOk = dinnerTier === "low" ? "✓" : dinnerTier === "medium" ? "~" : "✗";
                  return (
                    <span className={`${cls} px-2 py-0.5 rounded-full font-semibold`}
                      title={`IG moyen pondéré : ${gly.ig} · CG : ${gly.cg} (≤10 bas, 11-19 modéré, ≥20 élevé Harvard)\nCirca­dien : déjeuner ≤14 ${lunchOk} / dîner ≤10 ${dinnerOk} (sensibilité insuline plus haute le midi)\nCalculé sur ${gly.covered}/${gly.total} ingrédients (${gly.carbs}g glucides estimés)`}>
                      {label} · CG {gly.cg}
                    </span>
                  );
                })()}
                {/* V2.65.0 (issue #4) — Badge ⚠ saisonnalité */}
                {season && recipeIsOutOfSeason(recipe, season) && (
                  <span className="bg-amber-500 text-white px-2 py-0.5 rounded-full font-semibold"
                    title={`Cette recette n'est pas alignée sur la saison courante. Ses saisons préférées : ${(recipe.seasons || []).map(s => SEASON_FR?.[s] || s).join(", ")}.`}>
                    ⚠ Hors saison
                  </span>
                )}
              </div>
              {recipeAdvanceInfo(recipe) && (
                <div className="mt-2 inline-flex items-center gap-2 bg-amber-100 dark:bg-amber-900 text-amber-900 dark:text-amber-100 px-3 py-1.5 rounded-full text-sm font-medium">
                  <span>{recipeAdvanceInfo(recipe).icon}</span>
                  <span>À commencer {recipeAdvanceInfo(recipe).label} avant le service{recipeAdvanceInfo(recipe).note ? ` (${recipeAdvanceInfo(recipe).note})` : ""}</span>
                </div>
              )}
              {recipe.tags?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {recipe.tags.map(t => (
                    <span key={t} className="bg-white/20 px-2 py-0.5 rounded-full text-xs">{t}</span>
                  ))}
                </div>
              )}
            </div>
        </div>
        <div className="p-6 space-y-6">
          {likedBlock}
          {allergensBlock}
          {externalBlock}
          {ingredientsBlock}
          {stepsBlock}
          {ratingBlock}
        </div>
      </div>
    </Modal>
    )}
    </>
  );
}

// ----- V3 — Carte de recette de la bibliothèque (refonte 1F) ---------------
// Vignette (photo + mention IA, ou repli illustré), cuisine · repas, titre
// Fraunces, temps / kcal / coût, pastilles IG-CG, hors saison et allergies
// du foyer (rouge, jamais adoucie), note du foyer.
function LibraryCardV3({r, isFav, currentSeason, ratings, profile, onOpen, onToggleFav}) {
  const gly = computeRecipeGlycemic(r);
  const tier = gly ? glycemicTier(gly.cg) : null;
  const hits = (r.allergens || []).filter(a => (profile.globalAllergies || []).includes(a) || membersAllergicTo(profile, [a]).length > 0);
  const eff = getEffectiveRating(ratings, r.id, profile);
  const isRated = ratings[r.id] != null;
  const typeLabel = ALL_MEALS.find(m => m.key === r.type)?.label || r.type;
  return (
    <div className="relative flex">
    <button type="button" onClick={onOpen}
      className="flex-1 text-left bg-surface rounded-card shadow-card border border-line overflow-hidden hover:-translate-y-0.5 hover:shadow-lg transition flex flex-col">
      <div className="relative w-full">
        {r.photo
          ? <img src={r.photo} alt="" loading="lazy" className="w-full aspect-[16/9] object-cover bg-surface-2" />
          : <div className="w-full aspect-[16/9] bg-gradient-to-br from-sage-soft via-surface-2 to-terracotta-soft flex items-center justify-center text-4xl" aria-hidden="true">
              {((dataRef.cuisines() || []).find(c => c.id === r.cuisine && c.id !== "universel") || {}).emoji || "🍽"}
            </div>}
        {!onToggleFav && isFav && <span className="absolute left-2 top-2 bg-surface/90 rounded-full w-8 h-8 flex items-center justify-center text-base" title="Recette favorite">⭐</span>}
        {r.photo && <span className="absolute right-2 bottom-2 text-[10px] bg-black/55 text-white px-1.5 py-0.5 rounded-full">Image générée par IA</span>}
      </div>
      <div className="p-3.5 flex-1 flex flex-col gap-1.5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-brand">{dataRef.cuisineLabel(r.cuisine)} · {typeLabel}</p>
        <h3 className="font-title font-semibold text-[17px] leading-snug text-ink">
          {r.name}
          {recipeAdvanceInfo(r) && <span className="ml-1" title={`À préparer ${recipeAdvanceInfo(r).label}`}>{recipeAdvanceInfo(r).icon}</span>}
        </h3>
        <p className="text-sm text-muted">
          ⏱ {recipeActiveMinutes(r)} min{recipeRestMinutes(r) > 0 && ` + ${recipeRestMinutes(r) >= 60 ? Math.round(recipeRestMinutes(r)/60*10)/10 + " h" : recipeRestMinutes(r) + " min"} repos`} · {r.kcal} kcal · {recipeEffectiveCost(r).toFixed(2)} €
        </p>
        <div className="flex flex-wrap gap-1 text-xs font-semibold mt-auto pt-1">
          {gly && <span className={`px-2 py-0.5 rounded-full ${tier === "low" ? "bg-brand-soft text-brand" : tier === "medium" ? "bg-terracotta-soft text-terracotta" : "bg-danger-soft text-danger"}`}>
            {tier === "low" ? "IG bas" : tier === "medium" ? "IG modéré" : "IG élevé"} · CG {gly.cg}</span>}
          {recipeIsOutOfSeason(r, currentSeason) && <span className="px-2 py-0.5 rounded-full bg-terracotta-soft text-terracotta">Hors saison</span>}
          {hits.length > 0 && <span className="px-2 py-0.5 rounded-full bg-danger text-white" title="Contient un allergène d'un membre du foyer">🚫 {hits.map(a => dataRef.allergenLabel(a)).join(", ")}</span>}
          {isRated && <span className="px-2 py-0.5 rounded-full bg-surface-2 text-ink">★ {eff.toFixed(1)}</span>}
        </div>
      </div>
    </button>
    {onToggleFav && (
      <button type="button" onClick={onToggleFav} aria-pressed={isFav}
        aria-label={isFav ? `Retirer « ${r.name} » des favoris` : `Ajouter « ${r.name} » aux favoris`}
        title={isFav ? "Favori : touche pour retirer" : "Ajouter aux favoris (proposée plus souvent)"}
        className={`absolute right-2 top-2 w-10 h-10 rounded-full flex items-center justify-center text-lg shadow-card transition ${
          isFav ? "bg-gold text-white" : "bg-surface/90 text-muted hover:text-ink"}`}>{isFav ? "★" : "☆"}</button>
    )}
    </div>
  );
}

// ----- Library View --------------------------------------------------------
function LibraryView({state, onSelectRecipe, rateRecipe, onToggleFavorite}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  // V2.109.0 (#100) — Filtre « 💚 Avec ce qu'on aime » (affiché si ≥1 like).
  const [likedOnly, setLikedOnly] = useState(false);
  const hasLikes = (state.profile?.members || []).some(m => m.likes?.length);
  // V2.134.0 — Filtres saison et note (retours testeurs).
  // season : "all" | "now" | spring | summer | autumn | winter (toute-saison incluse).
  // rating : "all" | "rated" | "good" (≥ 4) | "bad" (≤ 2) | "unrated" ;
  // ratingWho : "foyer" (moyenne pondérée des membres ayant noté) ou id de membre.
  const [seasonF, setSeasonF] = useState("all");
  // V2.157.0 — Note = curseur double « Pas noté → 5 » : [lo, hi], 0 = pas encore notée.
  const [ratingRange, setRatingRange] = useState([0, 5]);
  const ratingActive = ratingRange[0] > 0 || ratingRange[1] < 5;
  const [ratingWho, setRatingWho] = useState("foyer");
  const members = state.profile?.members || [];
  const noteOf = r => {
    if (ratingWho === "foyer") return state.ratings[r.id] != null ? getEffectiveRating(state.ratings, r.id, state.profile) : null;
    return getMemberRating(state.ratings, r.id, Number(ratingWho));
  };
  const favSet = new Set(state.favorites || []);
  // V2.65.0 (issue #4) — Saison courante (basée sur aujourd'hui pour la
  // bibliothèque, vs currentWeek dans le planning). Sert à afficher le
  // badge ⚠ Hors saison sur les cartes.
  const currentSeason = getSeason(new Date());
  const filtered = RECIPES.filter(r => {
    if (filter !== "all" && r.type !== filter) return false;
    // V2.101.1 (#99) — Recherche multi-critères : nom + tags + ingrédients,
    // avec « + » = ET (ex : "noix + poire"). Cf. recipeMatchesSearch.
    if (!recipeMatchesSearch(r, query)) return false;
    if (favOnly && !favSet.has(r.id)) return false;
    if (likedOnly && hasLikes && recipeLikedBy(r, state.profile).length === 0) return false;
    if (seasonF !== "all") {
      const s = seasonF === "now" ? currentSeason : seasonF;
      if (!(r.seasons || []).includes(s) && !(r.seasons || []).includes("all")) return false;
    }
    if (ratingActive) {
      const n = noteOf(r);
      if (n == null) { if (ratingRange[0] > 0) return false; }
      else {
        const k = Math.round(n);
        if (k < Math.max(1, ratingRange[0]) || k > ratingRange[1]) return false;
      }
    }
    return true;
  });
  // V2.186.0 — Refonte, étape E (inspirée de la maquette d'Anyl) : en-tête de
  // page, grande recherche, repas et saisons en pastilles, curseur de note
  // gardé (demande HedgeX), étoile favori sur chaque carte.
  if (window.__V3_UI) {
    const chip = on => `inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-sm font-bold whitespace-nowrap border transition flex-shrink-0 ${
      on ? "bg-brand text-brand-on border-brand" : "bg-surface text-ink border-line hover:border-brand"}`;
    const MEALS = [{id: "all", label: "Toutes", icon: "🍽"}, {id: "breakfast", label: "Petit-déj", icon: "☕"}, {id: "lunch", label: "Déjeuner", icon: "🥗"},
      {id: "dinner", label: "Dîner", icon: "🌙"}, {id: "dessert", label: "Dessert", icon: "🍰"}, {id: "snack", label: "Goûter", icon: "🍪"}];
    const SEASONS = [{id: "now", label: `De saison (${SEASON_FR[currentSeason].toLowerCase()})`, icon: "🌿"}, {id: "spring", label: "Printemps", icon: "🌱"},
      {id: "summer", label: "Été", icon: "☀"}, {id: "autumn", label: "Automne", icon: "🌰"}, {id: "winter", label: "Hiver", icon: "❄"}];
    const anyFilter = filter !== "all" || query || favOnly || likedOnly || seasonF !== "all" || ratingActive;
    return (
      <div className="space-y-4">
        <PageHead title="Recettes"
          sub={`${RECIPES.length.toLocaleString("fr-FR")} recettes au catalogue`}
          action={
            <InfoTip title="Rechercher et filtrer">
              <p><strong>Recherche</strong> : nom, ingrédient ou étiquette. Cumule des ingrédients avec « + » : <em>noix + poire</em> ne montre que les recettes contenant les deux.</p>
              <p className="mt-2"><strong>Pastilles</strong> : un repas et une saison à la fois ; « De saison » suit la date du jour (les recettes toute saison sont incluses). <strong>Favoris</strong> : touche l'étoile d'une carte pour l'ajouter ; elle sera proposée plus souvent dans tes menus.</p>
              <p className="mt-2"><strong>Note</strong> : fais glisser les deux poignées. « Pas noté » à gauche inclut les recettes jamais notées ; 4 à 5 = les mieux notées.{members.length > 1 && " Par défaut c'est la note du foyer ; tu peux choisir celle d'un membre."}</p>
            </InfoTip>
          } />
        <div className="relative">
          <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">🔍</span>
          <input value={query} onChange={e => setQuery(e.target.value)} type="search"
            placeholder="Rechercher : lentilles, wrap, curry, noix + poire…" aria-label="Rechercher une recette"
            className="w-full h-12 rounded-full border border-line bg-surface text-ink text-[15px] pl-11 pr-4 shadow-card focus:outline-none focus:ring-2 focus:ring-brand" />
        </div>
        <div className="v3-chips flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Type de repas">
          {MEALS.map(m => (
            <button key={m.id} onClick={() => setFilter(m.id)} aria-pressed={filter === m.id} className={chip(filter === m.id)}>
              <span aria-hidden="true">{m.icon}</span>{m.label}
            </button>
          ))}
        </div>
        <div className="v3-chips flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Saison et favoris">
          {SEASONS.map(s => (
            <button key={s.id} onClick={() => setSeasonF(v => v === s.id ? "all" : s.id)} aria-pressed={seasonF === s.id} className={chip(seasonF === s.id)}>
              <span aria-hidden="true">{s.icon}</span>{s.label}
            </button>
          ))}
          <button onClick={() => setFavOnly(f => !f)} aria-pressed={favOnly} className={chip(favOnly)}>
            <span aria-hidden="true">⭐</span>Favoris{favSet.size ? ` (${favSet.size})` : ""}
          </button>
          {hasLikes && (
            <button onClick={() => setLikedOnly(f => !f)} aria-pressed={likedOnly} className={chip(likedOnly)}>
              <span aria-hidden="true">❤</span>Avec ce qu'on aime
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <RatingRangeSlider value={ratingRange} onChange={setRatingRange} />
          {ratingActive && members.length > 1 && (
            <select value={ratingWho} onChange={e => setRatingWho(e.target.value)} aria-label="Note de qui"
              className="h-9 rounded-full border border-line bg-surface text-ink px-3">
              <option value="foyer">Note du foyer</option>
              {members.map(m => <option key={m.id} value={String(m.id)}>Note de {m.name}</option>)}
            </select>
          )}
        </div>
        <div className="flex items-center gap-3 px-1">
          <p className="text-sm font-semibold text-muted" aria-live="polite">{filtered.length.toLocaleString("fr-FR")} recette{filtered.length > 1 ? "s" : ""} affichée{filtered.length > 1 ? "s" : ""}</p>
          {anyFilter && (
            <button onClick={() => { setFilter("all"); setQuery(""); setFavOnly(false); setLikedOnly(false); setSeasonF("all"); setRatingRange([0, 5]); }}
              className="text-sm font-bold text-brand underline">Tout effacer</button>
          )}
        </div>
        {filtered.length === 0 ? (
          <div className="bg-surface rounded-card border border-line p-8 text-center text-muted">Aucune recette ne correspond. Essaie d'enlever un filtre.</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
            {filtered.map(r => (
              <LibraryCardV3 key={r.id} r={r} isFav={favSet.has(r.id)} currentSeason={currentSeason}
                ratings={state.ratings} profile={state.profile} onOpen={() => onSelectRecipe(r.id)}
                onToggleFav={onToggleFavorite ? () => onToggleFavorite(r.id) : null} />
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {/* V2.157.0 — En-tête épuré : titre + recherche sur une ligne, filtres en icônes
          (un tap = activer / désactiver), note en curseur « Pas noté → 5 ». */}
      <div className="flex items-center gap-3 v3-filters">
        <h2 className={window.__V3_UI ? "font-title text-3xl font-semibold text-ink flex-shrink-0" : "text-xl font-bold flex-shrink-0"}>{window.__V3_UI ? "Recettes" : "📖 Bibliothèque"}</h2>
        <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="🔍 Rechercher"
          aria-label="Rechercher une recette" className="border rounded px-3 py-2 flex-1 min-w-0" />
        <InfoTip title="Rechercher et filtrer" className="flex-shrink-0">
          <p><strong>Recherche</strong> : nom, ingrédient ou étiquette. Cumule des ingrédients avec « + » : <em>noix + poire</em> ne montre que les recettes contenant les deux.</p>
          <p className="mt-2"><strong>Icônes</strong> : un tap active le filtre (coche verte), un second tap l'enlève. <strong>Favoris</strong> : tes recettes étoilées. {hasLikes && <><strong>Aime</strong> : recettes avec un ingrédient aimé par un membre. </>}Un seul type de repas et une seule saison à la fois ; « De saison » suit la date du jour (les recettes toute saison sont incluses).</p>
          <p className="mt-2"><strong>Note</strong> : fais glisser les deux poignées. « Pas noté » à gauche inclut les recettes jamais notées ; 4 à 5 = les mieux notées ; Pas noté à Pas noté = seulement celles à découvrir.{members.length > 1 && " Par défaut c'est la note du foyer ; tu peux choisir celle d'un membre."}</p>
        </InfoTip>
      </div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <IconToggleTiles compact selected={[filter]} onToggle={(id, active) => setFilter(active ? "all" : id)}
          items={[{id: "breakfast", label: "Petit-déj", icon: "☕"}, {id: "lunch", label: "Déjeuner", icon: "🥗"},
            {id: "dinner", label: "Dîner", icon: "🌙"}, {id: "dessert", label: "Dessert", icon: "🍰"},
            {id: "snack", label: "Goûter", icon: "🍪"}]} />
        <IconToggleTiles compact selected={[seasonF]} onToggle={(id, active) => setSeasonF(active ? "all" : id)}
          items={[{id: "now", label: "De saison", icon: "🌿"}, {id: "spring", label: "Printemps", icon: "🌱"},
            {id: "summer", label: "Été", icon: "☀"}, {id: "autumn", label: "Automne", icon: "🌰"},
            {id: "winter", label: "Hiver", icon: "❄"}]} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <IconToggleTiles compact
          selected={[favOnly && "fav", likedOnly && "liked"].filter(Boolean)}
          items={[{id: "fav", label: `Favoris${favSet.size ? ` (${favSet.size})` : ""}`, icon: "⭐"},
            ...(hasLikes ? [{id: "liked", label: "Aime", icon: "❤"}] : [])]}
          onToggle={id => id === "fav" ? setFavOnly(f => !f) : setLikedOnly(f => !f)} />
        <RatingRangeSlider value={ratingRange} onChange={setRatingRange} />
        {ratingActive && members.length > 1 && (
          <select value={ratingWho} onChange={e => setRatingWho(e.target.value)} aria-label="Note de qui" className="border rounded px-3 py-1.5">
            <option value="foyer">Note du foyer</option>
            {members.map(m => <option key={m.id} value={String(m.id)}>Note de {m.name}</option>)}
          </select>
        )}
      </div>
      <p className="text-sm text-slate-500 dark:text-slate-400 px-1" aria-live="polite">{filtered.length} recette{filtered.length > 1 ? "s" : ""}</p>
      {window.__V3_UI ? (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4">
        {filtered.map(r => (
          <LibraryCardV3 key={r.id} r={r} isFav={favSet.has(r.id)} currentSeason={currentSeason}
            ratings={state.ratings} profile={state.profile} onOpen={() => onSelectRecipe(r.id)} />
        ))}
      </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map(r => (
          <div key={r.id} className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 hover:shadow-lg transition p-4 cursor-pointer"
            onClick={() => onSelectRecipe(r.id)}>
            <div className="flex justify-between items-start mb-2">
              <h3 className="font-bold text-slate-800 dark:text-slate-100">
                {favSet.has(r.id) && (
                  <span className="text-amber-500 mr-1" title="Recette favorite (boost en génération)">⭐</span>
                )}
                {r.name}
                {recipeAdvanceInfo(r) && (
                  <span className="ml-1 text-amber-600" title={`À préparer ${recipeAdvanceInfo(r).label}`}>
                    {recipeAdvanceInfo(r).icon}
                  </span>
                )}
              </h3>
              <span className="text-xs bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded">{
                r.type === "breakfast" ? "☀ PD"
                : r.type === "lunch" ? "🥗 Déj"
                : r.type === "dinner" ? "🌙 Dîn"
                : r.type === "dessert" ? "🍰 Des"
                : r.type === "snack" ? "🍪 Goû"
                : r.type
              }</span>
            </div>
            <div className="flex flex-wrap gap-1 text-xs text-slate-500 dark:text-slate-400 mb-2 items-center">
              {r.seasons.includes("all") ? <span>🗓 Toute saison</span> :
                r.seasons.map(s => <span key={s}>🗓 {SEASON_FR[s]}</span>)}
              {/* V2.65.0 (issue #4) — Badge ⚠ saisonnalité */}
              {recipeIsOutOfSeason(r, currentSeason) && (
                <span className="bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200 px-1.5 py-0.5 rounded font-semibold border border-amber-300 dark:border-amber-700"
                  title={`Hors saison (saison courante : ${SEASON_FR[currentSeason]}).`}>
                  ⚠ Hors saison
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-x-2">
              <span>⏱ {recipeActiveMinutes(r)}min{recipeRestMinutes(r) > 0 && ` +${recipeRestMinutes(r)>=60?Math.round(recipeRestMinutes(r)/60*10)/10+'h':recipeRestMinutes(r)+'min'} repos`}</span>
              <span>🔢 {r.kcal}kcal</span>
              <span>💰 {recipeEffectiveCost(r).toFixed(2)}€</span>
              {recipeAdvanceInfo(r) && (
                <span className="text-amber-700 dark:text-amber-300 font-semibold">· {recipeAdvanceInfo(r).shortLabel} avance</span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between">
              <div>
                {(() => {
                  const eff = getEffectiveRating(state.ratings, r.id, state.profile);
                  const isRated = state.ratings[r.id] != null;
                  return [1,2,3,4,5].map(n => (
                    <span key={n} className={isRated && n <= Math.round(eff) ? "text-amber-400" : "text-slate-300"}>⭐</span>
                  ));
                })()}
              </div>
              {r.allergens.length > 0 && <span className="text-xs text-red-500">⚠ {r.allergens.length}</span>}
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}

// ----- Shopping View -------------------------------------------------------
// V2.92.0 (issue #93) — Helper qui sous-groupe une liste d'items au sein
// d'une catégorie. Retourne un array ordonné [{label, items}].
// Utilisé par ShoppingView et PrintShoppingPage.
function groupItemsBySubgroup(category, items) {
  if (!items?.length) return [];
  const buckets = new Map();
  items.forEach(it => {
    const sg = inferSubgroup(it.label || it.name, category); // libellé : garde les apostrophes (V2.140.6)
    const key = sg ? sg.id : "_divers";
    if (!buckets.has(key)) {
      buckets.set(key, {
        id: key,
        label: sg ? sg.label : "Divers",
        order: sg ? sg.order : 999,
        items: [],
      });
    }
    buckets.get(key).items.push(it);
  });
  return [...buckets.values()].sort((a, b) => a.order - b.order);
}

// ----- V3 — Liste de courses « au magasin » (refonte 1G, étape D V2.185.0) ---
// Mêmes données et mêmes cases cochées que l'interface classique (clé
// name|unité → aucune case perdue). Étape D (inspirée de la maquette d'Anyl,
// charte La Mijoterie) : en-tête de page, compteur « 2 / 37 pris » en grand,
// interrupteur « Masquer ce qui est pris », un bloc par rayon avec bandeau
// coloré + pastille « n restants », lignes séparées, « Mes ajouts » avec un
// champ d'ajout direct. Articles cochés rangés en bas de leur rayon.
const V3_RAYON = {
  produce:     {band: "bg-emerald-50 dark:bg-emerald-950/40", tile: "bg-emerald-700"},
  "meat-fish": {band: "bg-rose-50 dark:bg-rose-950/40",       tile: "bg-rose-600"},
  dairy:       {band: "bg-amber-50 dark:bg-amber-950/40",     tile: "bg-amber-500"},
  pantry:      {band: "bg-violet-50 dark:bg-violet-950/40",   tile: "bg-violet-600"},
  bread:       {band: "bg-orange-50 dark:bg-orange-950/40",   tile: "bg-orange-600"},
  spices:      {band: "bg-yellow-50 dark:bg-yellow-950/40",   tile: "bg-yellow-600"},
  frozen:      {band: "bg-sky-50 dark:bg-sky-950/40",         tile: "bg-sky-600"},
  _ajouts:     {band: "bg-brand-soft",                         tile: "bg-brand"},
};
function V3RayonCard({id, icon, title, left, children, footer}) {
  const c = V3_RAYON[id] || V3_RAYON.pantry;
  return (
    <section className="break-inside-avoid mb-4 bg-surface rounded-card shadow-card border border-line overflow-hidden" aria-label={title}>
      <div className={`flex items-center gap-3 px-4 py-3 border-b border-line ${c.band}`}>
        <span aria-hidden="true" className={`w-9 h-9 rounded-xl flex items-center justify-center text-white text-lg flex-shrink-0 ${c.tile}`}>{icon}</span>
        <h3 className="font-title text-lg font-semibold text-ink flex-1 min-w-0 leading-tight">{title}</h3>
        <span className={`text-xs font-bold rounded-full px-2.5 py-1 whitespace-nowrap ${left ? "bg-brand-soft text-brand" : "bg-surface text-muted"}`}>
          {left ? `${left} restant${left > 1 ? "s" : ""}` : "✓ tout est pris"}
        </span>
      </div>
      {children}
      {footer}
    </section>
  );
}
function ShoppingListV3({currentWeek, entries, totalItems, checkedCount, useSubgroups, pantryChecks, onTogglePantry,
                         manualItems, onManualChange, onPrint, onPdf, pdfBusy, substitutionsBlock, onShare}) {
  const [hideDone, setHideDone] = useState(false);
  const [editManual, setEditManual] = useState(false);
  const [draft, setDraft] = useState("");
  const manualLines = (manualItems || "").split("\n").map(l => l.trim()).filter(Boolean);
  const manualKey = l => `ajout|${l}`;
  const manualDone = manualLines.filter(l => pantryChecks[manualKey(l)]).length;
  const all = totalItems + manualLines.length, done = checkedCount + manualDone;
  const pct = all ? Math.round(100 * done / all) : 0;
  const addManual = () => {
    const v = draft.trim(); if (!v) return;
    if (!manualLines.includes(v)) onManualChange([...manualLines, v].join("\n"));
    setDraft("");
  };
  const removeManual = l => onManualChange(manualLines.filter(x => x !== l).join("\n"));
  // Fonction (pas un composant) : un composant défini ici serait remonté à chaque rendu.
  const row = ({k, label, qty, onRemove}) => {
    const got = !!pantryChecks[k];
    if (got && hideDone) return null;
    return (
      <li key={k} className="flex items-center">
        <label className={`flex-1 min-w-0 flex items-center gap-3 py-3 pl-4 pr-4 cursor-pointer select-none ${got ? "" : "hover:bg-surface-2"}`}>
          <input type="checkbox" checked={got} onChange={() => onTogglePantry(k)} className="sr-only peer" />
          <span aria-hidden="true" className={`w-6 h-6 rounded-full border-2 flex-shrink-0 flex items-center justify-center text-sm font-bold peer-focus-visible:ring-2 peer-focus-visible:ring-brand ${
            got ? "bg-brand border-brand text-brand-on" : "border-line"}`}>{got ? "✓" : ""}</span>
          <span className={`flex-1 min-w-0 text-[15px] font-semibold ${got ? "line-through text-muted font-normal" : "text-ink"}`}>{label}</span>
          {qty && <span className={`text-sm font-semibold text-right ${got ? "text-muted font-normal" : "text-muted"}`}>{qty}</span>}
        </label>
        {onRemove && (
          <button onClick={onRemove} aria-label={`Retirer « ${label} » de mes ajouts`} title="Retirer"
            className="w-10 h-10 mr-1 rounded-full text-muted hover:text-danger hover:bg-surface-2 flex-shrink-0">✕</button>
        )}
      </li>
    );
  };
  const sortDone = items => [...items].sort((a, b) =>
    (pantryChecks[`${a.name}|${a.unit}`] ? 1 : 0) - (pantryChecks[`${b.name}|${b.unit}`] ? 1 : 0));
  const itemRows = items => sortDone(items).map(it => (
    row({k: `${it.name}|${it.unit}`, label: it.label || it.name,
      qty: formatQtyShopping(it.qty, it.unit, it.name, it.category)})
  ));
  const pill = "inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-line bg-surface text-ink text-sm font-bold shadow-card hover:border-brand disabled:opacity-60";
  const manualLeft = manualLines.length - manualDone;
  return (
    <div className="space-y-4">
      <PageHead title="Liste de courses"
        sub={`Semaine du ${formatShort(currentWeek)} · rangée par rayon`}
        action={
          <div className="flex flex-wrap gap-2">
            {CAN_SHARE && entries.length > 0 && (
              <button onClick={onShare} className={pill} title="Envoyer la liste (articles restants) par message, mail…"><ShareIcon /> Partager</button>
            )}
            <button onClick={onPrint} className={pill} title="Imprimer la liste de courses">🖨 Imprimer</button>
            <button onClick={onPdf} disabled={pdfBusy} className={pill} title="Télécharger la liste de courses en PDF (.pdf)">{pdfBusy ? "⏳" : "📄"} PDF</button>
          </div>
        } />
      <div className="bg-surface rounded-card shadow-card border border-line p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <p className="flex-1 min-w-[10rem] flex items-baseline gap-2">
            <span className="font-title text-4xl font-semibold text-ink leading-none">{done} / {all}</span>
            <span className="font-title text-xl text-muted">pris</span>
            <span className="ml-auto text-sm font-bold text-brand">{pct} %</span>
          </p>
          <button role="switch" aria-checked={hideDone} onClick={() => setHideDone(v => !v)}
            className="flex items-center gap-2.5 text-sm font-semibold text-ink">
            <span aria-hidden="true" className={`relative w-11 h-6 rounded-full transition-colors ${hideDone ? "bg-brand" : "bg-surface-2 border border-line"}`}>
              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${hideDone ? "left-[22px]" : "left-0.5"}`}></span>
            </span>
            Masquer ce qui est pris
          </button>
        </div>
        <div className="h-2.5 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-label="Articles pris" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-brand rounded-full transition-all" style={{width: `${pct}%`}} />
        </div>
        <p className="text-xs text-muted">Coche ce qui est déjà chez toi ou dans le panier : l'article est barré ici et retiré de la liste imprimée.</p>
      </div>
      {substitutionsBlock}
      {entries.length === 0 && (
        <div className="bg-surface rounded-card border border-line p-8 text-center text-muted">Aucun menu généré cette semaine : la liste se remplit toute seule dès que le Planning a des repas.</div>
      )}
      <div className="columns-1 md:columns-2 gap-4">
        {entries.map(([cat, list]) => {
          const left = list.filter(it => !pantryChecks[`${it.name}|${it.unit}`]).length;
          if (hideDone && left === 0) return null;
          const groups = useSubgroups ? groupItemsBySubgroup(cat, list) : null;
          const full = dataRef.categoryLabel(cat);
          const sp = full.indexOf(" ");
          const icon = sp > 0 ? full.slice(0, sp) : "🛒", title = sp > 0 ? full.slice(sp + 1) : full;
          return (
            <V3RayonCard key={cat} id={cat} icon={icon} title={title} left={left}>
              {groups && groups.length > 1 ? groups.map(g => {
                const rows = itemRows(g.items).filter(Boolean);
                if (hideDone && g.items.every(it => pantryChecks[`${it.name}|${it.unit}`])) return null;
                return (
                  <div key={g.id}>
                    <h4 className="px-4 pt-3 pb-0.5 text-[11px] uppercase tracking-wide font-bold text-sage">{g.label}</h4>
                    <ul className="divide-y divide-line">{rows}</ul>
                  </div>
                );
              }) : <ul className="divide-y divide-line">{itemRows(list)}</ul>}
            </V3RayonCard>
          );
        })}
        <V3RayonCard id="_ajouts" icon="+" title="Mes ajouts" left={manualLeft}
          footer={
            <div className="p-4 space-y-2 border-t border-line">
              {editManual ? (
                <>
                  <textarea value={manualItems} onChange={e => onManualChange(e.target.value)} rows={5} autoFocus
                    aria-label="Mes ajouts, un article par ligne"
                    placeholder={"Dentifrice\nSacs congélation\nCroquettes chat"}
                    className="w-full rounded-xl border border-line bg-surface-2 text-ink text-[15px] p-3 resize-y focus:outline-none focus:ring-2 focus:ring-brand" />
                  <button onClick={() => setEditManual(false)} className="text-sm font-bold text-brand">Terminé</button>
                </>
              ) : (
                <>
                  <form className="flex gap-2" onSubmit={e => { e.preventDefault(); addManual(); }}>
                    <input value={draft} onChange={e => setDraft(e.target.value)} aria-label="Ajouter un article"
                      placeholder="Ajouter : pain, café, lessive…"
                      className="flex-1 min-w-0 h-11 rounded-full border border-line bg-surface-2 text-ink text-[15px] px-4 focus:outline-none focus:ring-2 focus:ring-brand" />
                    <button type="submit" disabled={!draft.trim()}
                      className="h-11 px-4 rounded-full bg-brand text-brand-on text-sm font-bold disabled:opacity-50 whitespace-nowrap">+ Ajouter</button>
                  </form>
                  <p className="text-xs text-muted">
                    Produits hors recettes (hygiène, entretien, animalerie…), repris dans la liste imprimée.
                    {manualLines.length > 1 && <> <button onClick={() => setEditManual(true)} className="font-bold text-brand underline">Tout modifier</button></>}
                  </p>
                </>
              )}
            </div>
          }>
          {!editManual && manualLines.length > 0 && (
            <ul className="divide-y divide-line">{[...manualLines].sort((a, b) => (pantryChecks[manualKey(a)] ? 1 : 0) - (pantryChecks[manualKey(b)] ? 1 : 0))
              .map(l => row({k: manualKey(l), label: l, onRemove: () => removeManual(l)}))}</ul>
          )}
        </V3RayonCard>
      </div>
    </div>
  );
}

function ShoppingView({currentWeek, currentMenu, profile, pantryChecks, onTogglePantry, manualItems, onManualChange, onPrint, onPdf, pdfBusy}) {
  const byCat = useMemo(() => aggregateShoppingList(currentMenu, profile), [currentMenu, profile]);
  const entries = Object.entries(byCat);
  const totalItems = entries.reduce((s, [,list]) => s + list.length, 0);
  const checkedCount = entries.reduce((s, [,list]) =>
    s + list.filter(it => pantryChecks[`${it.name}|${it.unit}`]).length, 0);
  // V2.99.81 (#97) — Nb de lignes non vides dans les ajouts manuels (badge).
  const manualLineCount = (manualItems || "").split("\n").filter(l => l.trim()).length;
  // V2.92.0 (#93) — Toggle sous-groupes (défaut ON). Persisté dans profile
  // pour cohérence multi-vue (ShoppingView + PrintShoppingPage).
  const useSubgroups = profile?.shoppingSubgroups !== false;
  // V2.96.0 (#15) — Suggestions de substitution si dépassement budget >5%.
  const menuCost = useMemo(() => {
    let total = 0;
    DAYS.forEach(d => {
      const slot = currentMenu[d]; if (!slot) return;
      ["breakfast","lunch","dinner","snack","dessert"].forEach(m => {
        const id = slot[m]; if (!id) return;
        const rec = RECIPES.find(r => r.id === id); if (!rec) return;
        const mealMult = mealEquivalents(profile, slot.attendance?.[m]);
        total += recipeEffectiveCost(rec) * mealMult;
      });
    });
    return total;
  }, [currentMenu, profile]);
  const substitutions = useMemo(
    () => suggestBudgetSubstitutions(byCat, profile, menuCost, profile?.budgetWeekly),
    [byCat, profile, menuCost]
  );

  // V2.96.0 (#15) — Suggestions de substitutions économiques si over budget
  // (bloc partagé par les deux interfaces).
  const substitutionsBlock = substitutions.length > 0 && (
        <details className="bg-emerald-50 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-700 rounded-lg p-4 group">
          <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-100">
            <span className="text-lg">💰</span>
            <span>Économies possibles — {substitutions.length} substitution{substitutions.length > 1 ? "s" : ""} suggérée{substitutions.length > 1 ? "s" : ""}</span>
            <span className="ml-auto text-xs text-emerald-700 dark:text-emerald-300 group-open:hidden">▼ Voir</span>
            <span className="ml-auto text-xs text-emerald-700 dark:text-emerald-300 hidden group-open:inline">▲ Replier</span>
          </summary>
          <div className="mt-3 text-sm text-slate-800 dark:text-slate-100 space-y-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Le coût estimé de cette semaine ({menuCost.toFixed(2)}€) dépasse ton budget ({profile?.budgetWeekly}€). Voici des substituts à valeur nutritionnelle équivalente :
            </p>
            <ul className="space-y-2 text-sm">
              {substitutions.map((s, i) => (
                <li key={i} className="border-l-2 border-emerald-400 dark:border-emerald-600 pl-3">
                  <div>
                    <strong>« {s.from} »</strong> → <strong className="text-emerald-700 dark:text-emerald-300">{s.to}</strong>
                    {" "}<span className="text-emerald-700 dark:text-emerald-300 font-semibold">(−{s.savings.toFixed(2)}€)</span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 italic">{s.rationale} · catégorie : {s.category}</div>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500 dark:text-slate-400 italic">
              Suggestions statiques basées sur l'équivalence nutritionnelle principale. À toi de juger si ça convient à ton menu (goût, plat signature…). Tu peux modifier ta recette manuellement après régénération si tu veux appliquer la substitution.
            </p>
          </div>
        </details>
  );

  // V2.133.0 — Partager la liste en TEXTE (lisible directement dans WhatsApp /
  // Signal, instantané) : seulement les articles restants (non cochés).
  const shareList = () => {
    const text = shoppingShareText(currentWeek, entries, pantryChecks, manualItems);
    navigator.share({title: `Liste de courses — semaine du ${formatShort(currentWeek)}`, text})
      .catch(e => { if (e?.name !== "AbortError") console.error("[share] liste", e); });
  };
  if (window.__V3_UI) return (
    <ShoppingListV3 currentWeek={currentWeek} entries={entries} totalItems={totalItems} checkedCount={checkedCount}
      useSubgroups={useSubgroups} pantryChecks={pantryChecks} onTogglePantry={onTogglePantry}
      manualItems={manualItems} onManualChange={onManualChange} onPrint={onPrint} onPdf={onPdf} pdfBusy={pdfBusy}
      substitutionsBlock={substitutionsBlock} onShare={shareList} />
  );

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold">🛒 Liste de courses</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Semaine du {formatShort(currentWeek)} · {totalItems} articles
          {checkedCount > 0 && <span className="ml-2 text-emerald-700 dark:text-emerald-300">· {checkedCount} déjà coché{checkedCount > 1 ? "s" : ""} (exclus de l'impression)</span>}
        </p>
        <div className="flex-1"></div>
        {CAN_SHARE && entries.length > 0 && (
          <button onClick={shareList} aria-label="Partager la liste de courses"
            title="Envoyer la liste (articles restants) par message, mail…"
            className="bg-emerald-700 hover:bg-slate-900 text-white px-4 py-2 rounded-md text-sm font-medium"><ShareIcon /> Partager</button>
        )}
        <button onClick={onPrint} className="bg-slate-700 hover:bg-slate-900 text-white px-4 py-2 rounded-md text-sm font-medium">
          🖨 Imprimer la liste
        </button>
        <button onClick={onPdf} disabled={pdfBusy}
          className="bg-rose-600 hover:bg-rose-700 disabled:bg-slate-400 disabled:cursor-wait text-white px-4 py-2 rounded-md text-sm font-medium"
          title="Télécharger la liste de courses en PDF (.pdf)">
          {pdfBusy ? "⏳ PDF…" : "📄 PDF"}
        </button>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 -mt-2 px-1">
        💡 Coche les articles que tu as déjà chez toi : ils seront barrés ici et exclus du PDF imprimé.
        Sous-groupes par rayon (épices, fromages, féculents…) {useSubgroups ? "activés" : "désactivés"} — modifiable dans Paramètres.
      </p>
      {substitutionsBlock}
      {entries.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-8 text-center text-slate-500 dark:text-slate-400">
          Aucun menu généré cette semaine.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {entries.map(([cat, list]) => {
            const groups = useSubgroups ? groupItemsBySubgroup(cat, list) : null;
            return (
              <div key={cat} className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4">
                <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3 pb-2 border-b">{dataRef.categoryLabel(cat)}</h3>
                {groups && groups.length > 1 ? (
                  <div className="space-y-3">
                    {groups.map(g => (
                      <div key={g.id}>
                        <h4 className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold mb-1">{g.label}</h4>
                        <ul className="space-y-1">
                          {g.items.map((it,i) => {
                            const key = `${it.name}|${it.unit}`;
                            const got = pantryChecks[key];
                            return (
                              <li key={`${g.id}_${i}`} className="flex items-center gap-2">
                                <input type="checkbox" checked={!!got} onChange={() => onTogglePantry(key)} />
                                <span className={`flex-1 ${got ? "line-through text-slate-400 dark:text-slate-500" : "text-slate-700 dark:text-slate-200"}`}>{it.label || it.name}</span>
                                <span className="font-mono text-sm text-slate-600 dark:text-slate-300">{formatQtyShopping(it.qty, it.unit, it.name, it.category)}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {list.map((it,i) => {
                      const key = `${it.name}|${it.unit}`;
                      const got = pantryChecks[key];
                      return (
                        <li key={i} className="flex items-center gap-2">
                          <input type="checkbox" checked={!!got} onChange={() => onTogglePantry(key)} />
                          <span className={`flex-1 ${got ? "line-through text-slate-400 dark:text-slate-500" : "text-slate-700 dark:text-slate-200"}`}>{it.label || it.name}</span>
                          <span className="font-mono text-sm text-slate-600 dark:text-slate-300">{formatQtyShopping(it.qty, it.unit, it.name, it.category)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {/* V2.99.81 (#97) — Ajouts manuels : produits hors recettes (hygiène,
          entretien…) pour n'avoir qu'UNE seule liste au magasin. Par semaine,
          persisté localement (chiffré), repris dans le PDF / l'impression. */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">✍ Mes ajouts</h3>
          {manualLineCount > 0 && (
            <span className="text-xs bg-teal-100 dark:bg-teal-900 text-teal-800 dark:text-teal-200 px-2 py-0.5 rounded-full">
              {manualLineCount} ligne{manualLineCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
          Produits hors recettes que tu ne veux pas oublier (hygiène, entretien, animalerie…).
          Une ligne = un article. Ils s'ajoutent à la liste imprimée / au PDF de cette semaine.
        </p>
        <textarea
          value={manualItems}
          onChange={(e) => onManualChange(e.target.value)}
          rows={4}
          placeholder={"Dentifrice\nSacs congélation\nCroquettes chat"}
          className="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm p-2 font-mono resize-y focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
      </div>
    </div>
  );
}

// V2.37.1 — Helpers pour filtrer les semaines stockées sous un autre
// shoppingDay (anciennes ancres après changement du paramètre).
// ---------------------------------------------------------------------------
// `isCurrentShoppingDayKey(wk, sd)` : on probe une date au milieu de la semaine
// représentée par wk, on re-calcule `weekKey(probe, sd)` et on compare. Si
// match, la clé est cohérente avec le shoppingDay courant ; sinon c'est un
// orphelin d'une ancienne configuration.
// `weekStartFromKey(wk, sd)` : renvoie le Date du PREMIER JOUR AFFICHÉ de la
// semaine (= weekStartOf appliqué à une probe interne). Évite le bug de label
// « Semaine du 3 juin » quand la semaine affichée commence en réalité le
// vendredi 5 juin (sd=4) : `new Date(wk)` retombe sur la veille à cause du
// décalage TZ + de l'ancrage shoppingDay.
function isCurrentShoppingDayKey(wk, shoppingDay) {
  const probe = new Date(wk);
  probe.setDate(probe.getDate() + 3); // mid-week, sûr d'être DANS la semaine
  return weekKey(probe, shoppingDay) === wk;
}
function weekStartFromKey(wk, shoppingDay) {
  const probe = new Date(wk);
  probe.setDate(probe.getDate() + 3);
  return weekStartOf(probe, shoppingDay);
}

// ----- Tendances : agrégats sur les N dernières semaines (V2.37.0, issue #23)
// ---------------------------------------------------------------------------
// Trois statistiques principales :
//   - Diversité : nombre de recettes uniques sur la fenêtre, et taux de
//     diversité par semaine (uniques/slots renseignés). Lit aussi
//     `totalSlots` pour donner le contexte (ex : "76 uniques / 280 slots").
//   - Budget réel vs cible : moyenne des coûts hebdo réels (estimateWeekCost),
//     comparée à `profile.budgetWeekly`, en absolu et en delta %.
//   - CG moyenne quotidienne : moyenne des CG par jour sur tous les jours
//     "couverts" (≥ 1 ingrédient référencé), comparée au seuil foyer.
// Renvoie aussi `perWeek[]` pour l'affichage détaillé par semaine.
function computeRecentStats(menus, profile, count = 8) {
  const weekKeys = Object.keys(menus).sort().reverse().slice(0, count);
  const target = profile?.budgetWeekly || 0;
  const sd = profile?.shoppingDay ?? 1;
  const cgTarget = householdCgTarget(profile);
  const activeSlots = getAllActiveSlots(profile);
  const totalUnique = new Set();
  const perWeek = [];
  let totalSlotsCount = 0;
  let totalCost = 0;
  let costSamplesCount = 0;
  const dayCgValues = [];
  // V2.64.0 — agrégats supplémentaires #23 :
  // - ingredientFreq : Map<canonicalName, {count, label}> sur tous les
  //   slots assignés (excl. extérieur). count = nb de fois où l'ingrédient
  //   apparaît dans une recette servie.
  // - dietaryCounts : ventilation viande / poisson / végé / vegan.
  //   Classement mutuellement exclusif, ordre de priorité :
  //     tag vegan > tag vegetarian > allergens fish|shellfish > sinon meat.
  // V2.66.0 — Filtre top 10 sur les 4 grandes catégories alimentaires
  // (demande HedgeX) : produce (fruits & légumes), pantry (épicerie),
  // dairy (œufs, produits laitiers, tofu), meat-fish (viandes & poissons).
  // Exclut spices (sel/poivre/cumin saturent sinon), frozen (doublon
  // produce), bread (pain/pâte secondaire au comptage).
  const TOP_INGREDIENT_CATEGORIES = new Set(["produce", "pantry", "dairy", "meat-fish"]);
  const ingredientFreq = new Map();
  const dietaryCounts = {meat: 0, fish: 0, vegetarian: 0, vegan: 0};
  for (const wk of weekKeys) {
    const weekMenu = menus[wk];
    if (!weekMenu) continue;
    const uniqueIds = new Set();
    let slotsCount = 0;
    DAYS.forEach(day => {
      const slot = weekMenu[day] || {};
      const attendance = slot.attendance || {};
      activeSlots.forEach(meal => {
        const rid = slot[meal];
        if (!rid) return;
        // V2.41.1 — exclut les repas pris à l'extérieur (attendance === [])
        // de la diversité et du compte des slots, cohérent V2.34.0.
        const att = attendance[meal];
        if (Array.isArray(att) && att.length === 0) return;
        uniqueIds.add(rid);
        slotsCount++;
        totalUnique.add(rid);
        // V2.64.0 — collecte ingrédients + classification diététique
        const recipe = RECIPES.find(r => r.id === rid);
        if (recipe) {
          (recipe.ing || []).forEach(ing => {
            const rawName = ing[0];
            const cat = ing[3];
            if (!rawName) return;
            // V2.66.0 — filtre 4 catégories majeures uniquement
            if (!TOP_INGREDIENT_CATEGORIES.has(cat)) return;
            const canon = canonicalName(rawName);
            if (!canon) return;
            const prev = ingredientFreq.get(canon);
            if (prev) prev.count++;
            else ingredientFreq.set(canon, {count: 1, label: canonicalName(rawName) === canon ? rawName : displayCanonName(canon)});
          });
          const tags = recipe.tags || [];
          const allergens = recipe.allergens || [];
          if (tags.includes("vegan")) dietaryCounts.vegan++;
          else if (tags.includes("vegetarian")) dietaryCounts.vegetarian++;
          else if (allergens.includes("fish") || allergens.includes("shellfish") || allergens.includes("molluscs")) dietaryCounts.fish++;
          else dietaryCounts.meat++;
        }
      });
    });
    if (slotsCount === 0) continue; // semaine vide → on ignore
    totalSlotsCount += slotsCount;
    const cost = estimateWeekCost(weekMenu, profile);
    totalCost += cost;
    costSamplesCount++;
    const dayCgs = [];
    // V2.82.2 (#17) — Macros agrégées sur la semaine
    let weekP = 0, weekF = 0, weekC = 0, weekKcal = 0, weekMacroDays = 0;
    DAYS.forEach(day => {
      const dc = computeDayCg(weekMenu, day, profile);
      if (dc.covered > 0) {
        dayCgs.push(dc.cg);
        dayCgValues.push(dc.cg);
      }
      const dm = computeDayMacros(weekMenu, day, profile);
      if (dm.covered > 0) {
        weekP += dm.protein;
        weekF += dm.fat;
        weekC += dm.carbs;
        weekKcal += dm.kcal;
        weekMacroDays++;
      }
    });
    const weekAvgCg = dayCgs.length > 0
      ? Math.round(dayCgs.reduce((a, b) => a + b, 0) / dayCgs.length)
      : null;
    perWeek.push({
      wk,
      weekStart: weekStartFromKey(wk, sd),
      slotsCount,
      uniqueCount: uniqueIds.size,
      diversityPct: Math.round(uniqueIds.size / slotsCount * 100),
      cost: Math.round(cost * 100) / 100,
      costDeltaPct: target > 0 ? Math.round((cost - target) / target * 100) : null,
      avgDayCg: weekAvgCg,
      // V2.82.2 — Macros moyennes quotidiennes de la semaine
      avgDayProtein: weekMacroDays > 0 ? Math.round(weekP / weekMacroDays * 10) / 10 : null,
      avgDayFat: weekMacroDays > 0 ? Math.round(weekF / weekMacroDays * 10) / 10 : null,
      avgDayCarbs: weekMacroDays > 0 ? Math.round(weekC / weekMacroDays * 10) / 10 : null,
      avgDayKcal: weekMacroDays > 0 ? Math.round(weekKcal / weekMacroDays) : null,
    });
  }
  const avgCost = costSamplesCount > 0 ? totalCost / costSamplesCount : 0;
  // V2.64.0 — top 10 par fréquence
  const topIngredients = [...ingredientFreq.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const dietaryTotal = dietaryCounts.meat + dietaryCounts.fish + dietaryCounts.vegetarian + dietaryCounts.vegan;
  // V2.82.2 (#17) — Moyennes macros sur l'ensemble de la fenêtre
  const weeksWithMacros = perWeek.filter(w => w.avgDayProtein != null);
  const avgDayProteinGlobal = weeksWithMacros.length > 0
    ? Math.round(weeksWithMacros.reduce((s, w) => s + w.avgDayProtein, 0) / weeksWithMacros.length * 10) / 10
    : null;
  const avgDayFatGlobal = weeksWithMacros.length > 0
    ? Math.round(weeksWithMacros.reduce((s, w) => s + w.avgDayFat, 0) / weeksWithMacros.length * 10) / 10
    : null;
  const avgDayCarbsGlobal = weeksWithMacros.length > 0
    ? Math.round(weeksWithMacros.reduce((s, w) => s + w.avgDayCarbs, 0) / weeksWithMacros.length * 10) / 10
    : null;
  const avgDayKcalGlobal = weeksWithMacros.length > 0
    ? Math.round(weeksWithMacros.reduce((s, w) => s + w.avgDayKcal, 0) / weeksWithMacros.length)
    : null;
  return {
    weeksCount: perWeek.length,
    totalUnique: totalUnique.size,
    totalSlots: totalSlotsCount,
    avgCost,
    targetCost: target,
    avgCostDeltaPct: target > 0 && costSamplesCount > 0
      ? Math.round((avgCost - target) / target * 100) : null,
    avgDayCg: dayCgValues.length > 0
      ? Math.round(dayCgValues.reduce((a, b) => a + b, 0) / dayCgValues.length)
      : null,
    cgTarget,
    avgDayProtein: avgDayProteinGlobal,
    avgDayFat: avgDayFatGlobal,
    avgDayCarbs: avgDayCarbsGlobal,
    avgDayKcal: avgDayKcalGlobal,
    perWeek,
    topIngredients,
    dietaryCounts,
    dietaryTotal,
  };
}

// ----- V3 — Tableau de bord « Suivi » (refonte 1I, V2.135.0) ----------------
// Remplace l'en-tête « Historique & suivi » dans la nouvelle interface. Mêmes
// calculs que l'historique (computeRecentStats) + « Cuisiné » et journal.
// Période : semaine (barres par jour) / mois (4 sem.) / trimestre (13 sem.).
// Graphiques en SVG maison (aucune lib) : barres CG avec repère de la cible
// du foyer, répartition des repas en barre empilée (palette validée, libellés
// directs + légende chiffrée, jamais la couleur seule), tableau des semaines.
const DASH_PERIODS = [{key: "week", label: "Semaine", n: 1}, {key: "month", label: "Mois", n: 4}, {key: "quarter", label: "Trimestre", n: 13}];
const DASH_DIET = [
  {key: "meat", label: "Viande", color: "rgb(var(--viz-1))"},
  {key: "fish", label: "Poisson", color: "rgb(var(--viz-2))"},
  {key: "vegetarian", label: "Végétarien", color: "rgb(var(--viz-3))"},
  {key: "vegan", label: "Vegan", color: "rgb(var(--viz-4))"},
];

function DashKpi({icon, label, value, sub, tone, tile}) {
  return (
    <div className="bg-surface rounded-card shadow-card border border-line p-4 min-w-0">
      {/* V2.187.0 — icône dans une tuile colorée (refonte, étape F). */}
      <span aria-hidden="true" className={`w-10 h-10 rounded-xl flex items-center justify-center text-white text-lg mb-3 ${tile || "bg-brand"}`}>{icon}</span>
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="font-title text-3xl font-semibold text-ink mt-1 leading-none">{value}</p>
      {sub && <p className={`text-xs mt-1.5 ${tone === "good" ? "text-brand font-semibold" : tone === "warn" ? "text-terracotta font-semibold" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

// Barres verticales + ligne de cible. bars = [{label, value|null, hint}].
function DashBarChart({bars, target, unit}) {
  const [hover, setHover] = useState(null);
  // Largeur réelle mesurée : le texte garde sa taille sur téléphone (un SVG
  // simplement réduit rendrait les étiquettes illisibles à 360 px).
  const boxRef = useRef(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = boxRef.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const H = W < 480 ? 180 : 220, L = 34, R = 8, T = 18, B = 26;
  const vals = bars.map(b => b.value).filter(v => v != null);
  const raw = Math.max(10, target || 0, ...vals) * 1.1;
  const step = raw > 100 ? 40 : raw > 50 ? 20 : 10;
  const max = Math.ceil(raw / step) * step;
  const y = v => T + (H - T - B) * (1 - v / max);
  const bw = (W - L - R) / Math.max(1, bars.length);
  const ticks = Array.from({length: Math.floor(max / step) + 1}, (_, i) => i * step).filter((v, i, a) => a.length <= 5 || i % 2 === 0);
  const every = Math.ceil(bars.length / Math.max(1, Math.floor((W - L) / 48)));
  return (
    <div className="relative" ref={boxRef}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img"
        aria-label={`Charge glycémique moyenne par jour : ${bars.map(b => `${b.label} ${b.value ?? "—"}`).join(", ")}${target ? ` ; cible ${target}` : ""}`}>
        {ticks.map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="rgb(var(--line))" strokeWidth="1" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--muted))">{v}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = L + i * bw, w = Math.min(36, bw * 0.6), cx = x + bw / 2;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)}>
              <rect x={x} y={T} width={bw} height={H - T - B} fill="transparent" />
              {b.value != null && b.value > 0 && (
                <path d={`M${cx - w / 2},${y(0)} V${y(b.value) + 4} q0,-4 4,-4 h${w - 8} q4,0 4,4 V${y(0)} Z`}
                  fill="rgb(var(--brand))" opacity={hover == null || hover === i ? 1 : 0.55} />
              )}
              {i % every === 0 && (
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="rgb(var(--muted))">{b.label}</text>
              )}
            </g>
          );
        })}
        {target > 0 && (
          <g>
            <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} stroke="rgb(var(--terracotta))" strokeWidth="2" strokeDasharray="6 4" />
            <text x={W - R} y={y(target) - 5} textAnchor="end" fontSize="11" fontWeight="700" fill="rgb(var(--ink))">cible ≤ {target}</text>
          </g>
        )}
      </svg>
      {hover != null && bars[hover] && (
        <div className="absolute top-0 pointer-events-none bg-ink text-canvas text-xs rounded-lg px-2.5 py-1.5 shadow-card"
          style={{left: `${Math.min(80, Math.max(2, (L + (hover + 0.5) * bw) / W * 100 - 8))}%`}}>
          <strong>{bars[hover].hint || bars[hover].label}</strong> : {bars[hover].value ?? "pas de repas"}{bars[hover].value != null ? ` ${unit}` : ""}
        </div>
      )}
    </div>
  );
}

function DashboardV3({state, setCurrentWeek, onGo, onJournal}) {
  const [period, setPeriod] = useState("month");
  const profile = state.profile;
  const sd = profile?.shoppingDay ?? 1;
  const n = DASH_PERIODS.find(p => p.key === period).n;
  // V2.187.0 — Le suivi s'arrête à la semaine en cours : des semaines futures déjà
  // générées (Vue mensuelle) poussaient la semaine en cours hors de « Mois ».
  const nowKey = weekKey(new Date(), sd);
  const weeksAll = Object.keys(state.menus).filter(wk => isCurrentShoppingDayKey(wk, sd) && wk <= nowKey).sort().reverse();
  const menus = Object.fromEntries(weeksAll.map(wk => [wk, state.menus[wk]]));
  const stats = useMemo(() => computeRecentStats(menus, profile, n), [state.menus, profile, n]);
  const target = stats.cgTarget?.low ?? null;
  const used = stats.perWeek.map(w => w.wk);
  // Repas cuisinés (« Cuisiné ») et journal bien-être sur les mêmes semaines.
  let cooked = 0;
  const energy = [], sleep = [];
  used.forEach(wk => {
    DAYS.forEach(d => { cooked += Object.keys(state.menus[wk]?.[d]?.cooked || {}).length; });
    const j = state.journal?.[wk];
    if (j?.energy != null) energy.push(j.energy);
    if (j?.sleep != null) sleep.push(j.sleep);
  });
  const avg = a => a.length ? (a.reduce((s, v) => s + v, 0) / a.length).toFixed(1).replace(".", ",") : "—";
  const planned = stats.totalSlots;
  // Barres : jours de la dernière semaine (Semaine) ou semaines (Mois / Trimestre).
  const bars = period === "week" && stats.perWeek[0]
    ? Array.from({length: 7}, (_, i) => {
        const date = addDays(stats.perWeek[0].weekStart, i);
        const day = DAYS[(date.getDay() + 6) % 7];
        const dc = computeDayCg(state.menus[stats.perWeek[0].wk], day, profile);
        return {label: DAYS_SHORT[(date.getDay() + 6) % 7], value: dc.covered > 0 ? Math.round(dc.cg) : null, hint: formatShort(date)};
      })
    : [...stats.perWeek].reverse().map(w => ({label: formatShort(w.weekStart).replace(/\.$/, ""), value: w.avgDayCg, hint: `Semaine du ${formatShort(w.weekStart)}`}));
  const dt = stats.dietaryTotal || 0;
  const weeksN = Math.max(1, stats.weeksCount);
  const fishPerWeek = stats.dietaryCounts.fish / weeksN;
  const tips = [];
  if (target && stats.avgDayCg != null && stats.avgDayCg > target) tips.push({icon: "📈", text: `Charge glycémique moyenne (${stats.avgDayCg}/jour) au-dessus de la cible du foyer (${target}). Remplace un féculent par des légumineuses ou des légumes sur 1 ou 2 repas : le planning propose les recettes « IG bas » en priorité.`});
  if (stats.weeksCount && fishPerWeek < 2) tips.push({icon: "🐟", text: `${fishPerWeek.toFixed(1).replace(".", ",")} repas de poisson par semaine : le repère est de 2, dont 1 poisson gras (sardine, maquereau, saumon). Astuce : la Bibliothèque filtre par saison pour trouver des idées.`});
  if (planned && cooked / planned < 0.3) tips.push({icon: "✅", text: `${cooked} repas marqués « Cuisiné » sur ${planned} prévus. Touche « Marquer comme cuisiné » sur la fiche : ce tableau de bord reflétera ce que vous mangez vraiment.`});
  if (stats.avgCostDeltaPct != null && stats.avgCostDeltaPct > 10) tips.push({icon: "💶", text: `Budget moyen ${stats.avgCostDeltaPct} % au-dessus de ta cible : remplacer 1 ou 2 plats de viande par des légumineuses allège vite la note.`});
  // Le journal bien-être a sa propre carte en bas de page (V2.187.0).
  return (
    <div className="space-y-4">
      <PageHead title="Suivi"
        sub={stats.weeksCount ? `${stats.weeksCount} semaine${stats.weeksCount > 1 ? "s" : ""} avec des repas planifiés` : "Aucune semaine planifiée pour l'instant"}
        action={
          <div className="v3-seg" role="tablist" aria-label="Période">
            {DASH_PERIODS.map(p => (
              <button key={p.key} role="tab" aria-selected={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>
            ))}
          </div>
        } />
      {!stats.weeksCount ? (
        <div className="bg-surface rounded-card border border-line p-8 text-center text-muted">
          Génère un premier menu : le tableau de bord se remplit au fil des semaines.
          <div className="mt-3"><button onClick={onGo} className="bg-brand text-brand-on px-4 py-2 rounded-full text-sm font-semibold">Aller au planning</button></div>
        </div>
      ) : (<>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <DashKpi icon="📊" tile="bg-brand" label="CG moyenne / jour" value={stats.avgDayCg ?? "—"}
          sub={target && stats.avgDayCg != null ? (stats.avgDayCg <= target ? `✓ dans la cible (≤ ${target})` : `▲ au-dessus de ${target}`) : null}
          tone={target && stats.avgDayCg != null ? (stats.avgDayCg <= target ? "good" : "warn") : null} />
        <DashKpi icon="✅" tile="bg-sky-600" label="Repas cuisinés" value={cooked} sub={`sur ${planned} prévus`} />
        <DashKpi icon="💶" tile="bg-amber-500" label="Budget / semaine" value={`${Math.round(stats.avgCost)} €`}
          sub={stats.targetCost ? `cible ${stats.targetCost} €${stats.avgCostDeltaPct != null ? ` · ${stats.avgCostDeltaPct > 0 ? "+" : ""}${stats.avgCostDeltaPct} %` : ""}` : "estimation"}
          tone={stats.avgCostDeltaPct != null ? (stats.avgCostDeltaPct <= 0 ? "good" : stats.avgCostDeltaPct > 10 ? "warn" : null) : null} />
        <DashKpi icon="💪" tile="bg-violet-600" label="Énergie" value={avg(energy)} sub={energy.length ? "sur 5 · journal" : "journal non renseigné"} />
        <DashKpi icon="🌙" tile="bg-rose-600" label="Sommeil" value={avg(sleep)} sub={sleep.length ? "sur 5 · journal" : "journal non renseigné"} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <section className="lg:col-span-3 bg-surface rounded-card shadow-card border border-line p-4">
          <h3 className="font-title text-lg font-semibold text-ink">Charge glycémique moyenne par jour</h3>
          <p className="text-xs text-muted mb-2">{period === "week" ? "Jour par jour, dernière semaine planifiée" : "Semaine par semaine"} · ligne pointillée : cible du foyer (référence Harvard / GIF Sydney)</p>
          <DashBarChart bars={bars} target={target} unit="CG / jour" />
        </section>
        <section className="lg:col-span-2 bg-surface rounded-card shadow-card border border-line p-4">
          <h3 className="font-title text-lg font-semibold text-ink">Répartition des repas</h3>
          <p className="text-xs text-muted mb-3">{dt} repas planifiés · repère : 2 poissons par semaine</p>
          <ul className="space-y-3">
            {DASH_DIET.map(d => {
              const c = stats.dietaryCounts[d.key], pct = dt ? Math.round(100 * c / dt) : 0;
              return (
                <li key={d.key} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 text-sm">
                  <span className="font-semibold text-ink">{d.label}</span>
                  <span className="h-3 rounded-full bg-surface-2 overflow-hidden" role="img" aria-label={`${d.label} : ${c} repas, ${pct} %`}>
                    <span className="block h-full rounded-full" style={{width: `${pct}%`, minWidth: c ? "0.75rem" : 0, background: d.color}} />
                  </span>
                  <span className="text-right whitespace-nowrap"><strong className="text-ink">{c}</strong><span className="text-muted"> · {pct} %</span></span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <section className="bg-surface rounded-card shadow-card border border-line p-4 overflow-x-auto">
        <h3 className="font-title text-lg font-semibold text-ink mb-2">Semaine par semaine</h3>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-1.5 pr-3 font-bold">Semaine</th><th className="py-1.5 pr-3 font-bold text-right">Repas</th>
            <th className="py-1.5 pr-3 font-bold text-right">CG / jour</th><th className="py-1.5 pr-3 font-bold text-right">Budget</th>
            <th className="py-1.5 pr-3 font-bold text-right">Diversité</th><th className="py-1.5 font-bold text-right">Cuisinés</th>
          </tr></thead>
          <tbody>
            {stats.perWeek.map(w => {
              const c = DAYS.reduce((s, d) => s + Object.keys(state.menus[w.wk]?.[d]?.cooked || {}).length, 0);
              return (
                <tr key={w.wk} className="border-t border-line">
                  <td className="py-2 pr-3"><button onClick={() => { setCurrentWeek(w.weekStart); onGo(); }} className="text-brand font-semibold underline">{formatShort(w.weekStart)}</button></td>
                  <td className="py-2 pr-3 text-right">{w.slotsCount}</td>
                  <td className="py-2 pr-3 text-right">{w.avgDayCg ?? "—"}{target && w.avgDayCg != null && w.avgDayCg > target ? " ▲" : ""}</td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap">{w.cost.toFixed(0)} €</td>
                  <td className="py-2 pr-3 text-right">{w.diversityPct} %</td>
                  <td className="py-2 text-right">{c}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {tips.length > 0 && (
        <section className="bg-surface rounded-card shadow-card border border-line p-4">
          <h3 className="font-title text-lg font-semibold text-ink mb-3">Pistes pour les prochaines semaines</h3>
          <ul className="space-y-3">
            {tips.map((tp, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-ink">
                <span aria-hidden="true" className="w-8 h-8 rounded-lg bg-brand-soft text-brand flex items-center justify-center flex-shrink-0">{tp.icon}</span>
                <span className="pt-1">{tp.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      </>)}
      {onJournal && (
        <section className="bg-surface rounded-card shadow-card border border-line p-4 flex items-center gap-3">
          <span aria-hidden="true" className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center text-lg flex-shrink-0">📔</span>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-ink">Mon journal bien-être</p>
            <p className="text-sm text-muted">Énergie, digestion, sommeil : quelques repères par semaine, facultatif. Rien ne quitte ton appareil.</p>
          </div>
          <button onClick={onJournal} className="h-10 px-4 rounded-full border border-line bg-surface text-ink text-sm font-bold hover:border-brand whitespace-nowrap">
            {state.profile?.journalEnabled ? "Ouvrir" : "Découvrir"}
          </button>
        </section>
      )}
    </div>
  );
}

// ----- History View --------------------------------------------------------
function HistoryView({state, setCurrentWeek, onGo}) {
  const sd = state.profile?.shoppingDay ?? 1;
  const ratedCount = Object.keys(state.ratings).length;
  // V2.37.1 — Filtre les semaines stockées sous une AUTRE valeur de shoppingDay
  // (vestiges d'une session précédente où HedgeX avait un autre jour de
  // courses). Pas de suppression : si l'utilisateur rebascule, elles
  // réapparaîtront. Le filtre s'applique à la liste, aux Tendances, et aux
  // counters d'en-tête.
  const allKeys = Object.keys(state.menus);
  const weeks = allKeys.filter(wk => isCurrentShoppingDayKey(wk, sd)).sort().reverse();
  const hiddenCount = allKeys.length - weeks.length;
  const filteredMenus = Object.fromEntries(weeks.map(wk => [wk, state.menus[wk]]));
  const stats = computeRecentStats(filteredMenus, state.profile, 8);
  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4">
        <h2 className="text-xl font-bold mb-3">📊 Historique & suivi</h2>
        {hiddenCount > 0 && (
          <p className="text-xs bg-sky-50 dark:bg-sky-950 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200 rounded p-2 mb-3">
            ℹ {hiddenCount} semaine{hiddenCount > 1 ? "s" : ""} stockée{hiddenCount > 1 ? "s" : ""} sous un autre jour de courses sont masquée{hiddenCount > 1 ? "s" : ""}. Bascule le paramètre « Jour des courses » pour les voir — aucune donnée n'a été supprimée.
          </p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Semaines planifiées" value={weeks.length} />
          <Stat label="Recettes notées" value={ratedCount} />
          <Stat label="Recettes dans la base" value={RECIPES.length} />
          <Stat label="Note moyenne" value={(() => {
            // V2.29.0 — calcule la moyenne des effectives ratings (rétrocompat
            // ancien format global + nouveau format par membre).
            if (ratedCount === 0) return "—";
            const sum = Object.keys(state.ratings).reduce((acc, rid) => acc + getEffectiveRating(state.ratings, rid, state.profile), 0);
            return (sum / ratedCount).toFixed(1);
          })()} />
        </div>
      </div>
      {/* V2.37.0 — Bloc Tendances (issue #23). 8 dernières semaines remplies. */}
      {stats.weeksCount > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4">
          <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-1">📈 Tendances ({stats.weeksCount} dernière{stats.weeksCount > 1 ? "s" : ""} semaine{stats.weeksCount > 1 ? "s" : ""})</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Calculé sur les semaines stockées qui contiennent au moins une recette assignée.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
            {/* Diversité */}
            <div className="bg-sky-50 dark:bg-sky-950 rounded p-3 border border-sky-100 dark:border-sky-900">
              <p className="text-xs text-sky-700 dark:text-sky-300 uppercase tracking-wide font-semibold">🎲 Diversité</p>
              <p className="text-2xl font-bold text-sky-900 dark:text-sky-100 mt-1">
                {stats.totalUnique} <span className="text-base font-normal text-sky-700 dark:text-sky-300">recettes uniques</span>
              </p>
              <p className="text-xs text-sky-700 dark:text-sky-300 mt-1">
                sur {stats.totalSlots} services planifiés ({Math.round(stats.totalUnique / stats.totalSlots * 100)} % du total)
              </p>
            </div>
            {/* Budget */}
            <div className={`rounded p-3 border ${
              stats.targetCost === 0 ? "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
              : stats.avgCostDeltaPct == null ? "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
              : Math.abs(stats.avgCostDeltaPct) <= 10 ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-100 dark:border-emerald-900"
              : stats.avgCostDeltaPct <= 25 ? "bg-amber-50 dark:bg-amber-950 border-amber-100 dark:border-amber-900"
              : "bg-red-50 dark:bg-red-950 border-red-100 dark:border-red-900"
            }`}>
              <p className="text-xs uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300">💰 Budget moyen</p>
              <p className="text-2xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                {stats.avgCost.toFixed(2)} € <span className="text-base font-normal text-slate-600 dark:text-slate-400">/ sem</span>
              </p>
              {stats.targetCost > 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Cible {stats.targetCost.toFixed(0)} € · <span className={`font-semibold ${
                    stats.avgCostDeltaPct == null ? ""
                    : stats.avgCostDeltaPct <= 0 ? "text-emerald-700 dark:text-emerald-300"
                    : stats.avgCostDeltaPct <= 10 ? "text-emerald-700 dark:text-emerald-300"
                    : stats.avgCostDeltaPct <= 25 ? "text-amber-700 dark:text-amber-300"
                    : "text-red-700 dark:text-red-300"
                  }`}>{stats.avgCostDeltaPct >= 0 ? "+" : ""}{stats.avgCostDeltaPct} %</span>
                </p>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Aucune cible configurée (Paramètres)</p>
              )}
            </div>
            {/* CG moyenne */}
            <div className={`rounded p-3 border ${
              stats.avgDayCg == null ? "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700"
              : stats.avgDayCg <= stats.cgTarget.low ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-100 dark:border-emerald-900"
              : stats.avgDayCg <= stats.cgTarget.medium ? "bg-amber-50 dark:bg-amber-950 border-amber-100 dark:border-amber-900"
              : "bg-red-50 dark:bg-red-950 border-red-100 dark:border-red-900"
            }`}>
              <p className="text-xs uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300">🩺 CG moyenne</p>
              <p className="text-2xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                {stats.avgDayCg ?? "—"} <span className="text-base font-normal text-slate-600 dark:text-slate-400">/ jour</span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                Cible foyer ≤ {stats.cgTarget.low} · {
                  stats.avgDayCg == null ? "—"
                  : stats.avgDayCg <= stats.cgTarget.low ? <span className="text-emerald-700 dark:text-emerald-300 font-semibold">dans la cible ✓</span>
                  : stats.avgDayCg <= stats.cgTarget.medium ? <span className="text-amber-700 dark:text-amber-300 font-semibold">modéré</span>
                  : <span className="text-red-700 dark:text-red-300 font-semibold">au-dessus ⚠</span>
                }
              </p>
            </div>
          </div>
          {/* V2.82.2 (#17) — Macros moyennes quotidiennes sur la fenêtre */}
          {stats.avgDayProtein != null && (
            <div className="mb-4">
              <p className="text-xs uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300 mb-2">🍱 Macros moyennes / jour</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded p-3 border bg-blue-50 dark:bg-blue-950 border-blue-100 dark:border-blue-900">
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-blue-700 dark:text-blue-300">💪 Protéines</p>
                  <p className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {stats.avgDayProtein} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">g/j</span>
                  </p>
                </div>
                <div className="rounded p-3 border bg-amber-50 dark:bg-amber-950 border-amber-100 dark:border-amber-900">
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-amber-700 dark:text-amber-300">🥑 Lipides</p>
                  <p className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {stats.avgDayFat} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">g/j</span>
                  </p>
                </div>
                <div className="rounded p-3 border bg-emerald-50 dark:bg-emerald-950 border-emerald-100 dark:border-emerald-900">
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-emerald-700 dark:text-emerald-300">🌾 Glucides</p>
                  <p className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {stats.avgDayCarbs} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">g/j</span>
                  </p>
                </div>
                <div className="rounded p-3 border bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300">🔢 Apport</p>
                  <p className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {stats.avgDayKcal} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">kcal/j</span>
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-1">
                Calculé sur les ingrédients (Ciqual ±10-15 %). Cibles OMS/EFSA dans le bandeau 🩺 du planning.
              </p>
            </div>
          )}
          {/* V2.85.1 (#76 L4) — Cible hydratation foyer (base 30-35 ml/kg/j + bonus sport) */}
          {(() => {
            const hydroTarget = householdHydrationTarget(state.profile);
            const hasSport = state.profile?.members?.some(m => (m.weekly_sport_hours || 0) > 0);
            return (
              <div className="mb-4">
                <p className="text-xs uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300 mb-2">💧 Hydratation</p>
                <div className="rounded p-3 border bg-sky-50 dark:bg-sky-950 border-sky-100 dark:border-sky-900">
                  <p className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    {(hydroTarget / 1000).toFixed(1)} <span className="text-sm font-normal text-slate-600 dark:text-slate-400">L par jour</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    Cible foyer (base 30-35 ml/kg + bonus sport){hasSport ? " — inclut les heures de sport hebdomadaires" : " (saisis poids et heures de sport pour ajuster)"}.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-1">
                    Source : EFSA, ANSES. Augmenter en cas de chaleur, fièvre, allaitement.
                  </p>
                </div>
              </div>
            );
          })()}
          {/* V2.64.0 — Répartition viande / poisson / végé / vegan */}
          {stats.dietaryTotal > 0 && (
            <div className="mb-4">
              <p className="text-xs uppercase tracking-wide font-semibold text-slate-700 dark:text-slate-300 mb-2">🥕 Répartition des repas</p>
              <div className="flex w-full h-6 rounded overflow-hidden border border-slate-200 dark:border-slate-700">
                {stats.dietaryCounts.meat > 0 && (
                  <div className="bg-rose-400 dark:bg-rose-700 h-full" style={{width: `${stats.dietaryCounts.meat / stats.dietaryTotal * 100}%`}} title={`Viande : ${stats.dietaryCounts.meat} repas`} />
                )}
                {stats.dietaryCounts.fish > 0 && (
                  <div className="bg-sky-400 dark:bg-sky-700 h-full" style={{width: `${stats.dietaryCounts.fish / stats.dietaryTotal * 100}%`}} title={`Poisson : ${stats.dietaryCounts.fish} repas`} />
                )}
                {stats.dietaryCounts.vegetarian > 0 && (
                  <div className="bg-emerald-400 dark:bg-emerald-700 h-full" style={{width: `${stats.dietaryCounts.vegetarian / stats.dietaryTotal * 100}%`}} title={`Végétarien : ${stats.dietaryCounts.vegetarian} repas`} />
                )}
                {stats.dietaryCounts.vegan > 0 && (
                  <div className="bg-lime-500 dark:bg-lime-600 h-full" style={{width: `${stats.dietaryCounts.vegan / stats.dietaryTotal * 100}%`}} title={`Vegan : ${stats.dietaryCounts.vegan} repas`} />
                )}
              </div>
              <div className="flex flex-wrap gap-3 mt-2 text-xs">
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span className="inline-block w-3 h-3 rounded-sm bg-rose-400 dark:bg-rose-700" />
                  Viande {stats.dietaryCounts.meat} ({Math.round(stats.dietaryCounts.meat / stats.dietaryTotal * 100)} %)
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span className="inline-block w-3 h-3 rounded-sm bg-sky-400 dark:bg-sky-700" />
                  Poisson {stats.dietaryCounts.fish} ({Math.round(stats.dietaryCounts.fish / stats.dietaryTotal * 100)} %)
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span className="inline-block w-3 h-3 rounded-sm bg-emerald-400 dark:bg-emerald-700" />
                  Végétarien {stats.dietaryCounts.vegetarian} ({Math.round(stats.dietaryCounts.vegetarian / stats.dietaryTotal * 100)} %)
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span className="inline-block w-3 h-3 rounded-sm bg-lime-500 dark:bg-lime-600" />
                  Vegan {stats.dietaryCounts.vegan} ({Math.round(stats.dietaryCounts.vegan / stats.dietaryTotal * 100)} %)
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                Repères OMS/WCRF : viande rouge ≤ 500 g/sem (~3-4 services), 2 portions de poisson/sem dont 1 gras, légumineuses ≥ 2/sem.
              </p>
            </div>
          )}
          {/* V2.64.0 — Top 10 ingrédients par fréquence */}
          {stats.topIngredients.length > 0 && (
            <details className="mb-4 text-sm">
              <summary className="cursor-pointer text-slate-700 dark:text-slate-200 font-medium hover:text-slate-900 dark:hover:text-white">
                🔝 Top {stats.topIngredients.length} ingrédients ▾
              </summary>
              <div className="mt-2 space-y-1">
                {(() => {
                  const maxCount = stats.topIngredients[0].count;
                  return stats.topIngredients.map((ing, i) => (
                    <div key={ing.label} className="flex items-center gap-2 text-xs">
                      <span className="w-5 text-right text-slate-400 dark:text-slate-500 font-mono">{i + 1}.</span>
                      <span className="w-40 truncate text-slate-700 dark:text-slate-200" title={ing.label}>{ing.label}</span>
                      <div className="flex-1 bg-slate-100 dark:bg-slate-800 rounded h-4 relative overflow-hidden">
                        <div className="bg-emerald-400 dark:bg-emerald-600 h-full rounded" style={{width: `${ing.count / maxCount * 100}%`}} />
                      </div>
                      <span className="w-12 text-right font-mono text-slate-600 dark:text-slate-300">{ing.count}×</span>
                    </div>
                  ));
                })()}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                Comptage par occurrence dans les recettes servies (tous slots actifs sauf repas externes), {stats.weeksCount} semaine{stats.weeksCount > 1 ? "s" : ""}. Limité aux 4 catégories alimentaires principales : fruits & légumes, épicerie, œufs/produits laitiers/tofu, viandes & poissons. Sel, épices, surgelés et boulangerie exclus.
              </p>
            </details>
          )}
          {/* Détail par semaine */}
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-700 dark:text-slate-200 font-medium hover:text-slate-900 dark:hover:text-white">
              Détail par semaine ▾
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 dark:text-slate-400">
                  <tr className="border-b border-slate-200 dark:border-slate-700">
                    <th className="text-left py-1">Semaine du</th>
                    <th className="text-right py-1">Coût</th>
                    <th className="text-right py-1">Δ cible</th>
                    <th className="text-right py-1">CG / j</th>
                    <th className="text-right py-1">Uniques</th>
                    <th className="text-right py-1">Slots</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.perWeek.map(w => (
                    <tr key={w.wk} className="border-b border-slate-100 dark:border-slate-800">
                      <td className="py-1">{formatShort(w.weekStart)}</td>
                      <td className="text-right font-mono">{w.cost.toFixed(2)} €</td>
                      <td className={`text-right font-mono ${
                        w.costDeltaPct == null ? "text-slate-400"
                        : Math.abs(w.costDeltaPct) <= 10 ? "text-emerald-700 dark:text-emerald-300"
                        : w.costDeltaPct <= 25 ? "text-amber-700 dark:text-amber-300"
                        : "text-red-700 dark:text-red-300"
                      }`}>{w.costDeltaPct == null ? "—" : `${w.costDeltaPct >= 0 ? "+" : ""}${w.costDeltaPct} %`}</td>
                      <td className={`text-right font-mono ${
                        w.avgDayCg == null ? "text-slate-400"
                        : w.avgDayCg <= stats.cgTarget.low ? "text-emerald-700 dark:text-emerald-300"
                        : w.avgDayCg <= stats.cgTarget.medium ? "text-amber-700 dark:text-amber-300"
                        : "text-red-700 dark:text-red-300"
                      }`}>{w.avgDayCg ?? "—"}</td>
                      <td className="text-right font-mono">{w.uniqueCount}</td>
                      <td className="text-right font-mono text-slate-500 dark:text-slate-400">{w.slotsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4">
        <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3">Semaines passées</h3>
        {weeks.length === 0 ? (
          <p className="text-slate-500 dark:text-slate-400 italic">Aucune semaine enregistrée pour le moment.</p>
        ) : (
          <div className="space-y-2">
            {weeks.map(w => {
              // V2.37.1 — utilise le canonical weekStart (premier jour affiché)
              // au lieu de `new Date(wk)` qui retombait sur la veille du
              // shoppingDay à cause du décalage TZ.
              const d = weekStartFromKey(w, sd);
              return (
                <button key={w} onClick={() => { setCurrentWeek(d); onGo(); }}
                  className="w-full text-left p-3 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:bg-emerald-950 rounded flex justify-between items-center">
                  <span>Semaine du {formatShort(d)}</span>
                  <span className="text-sm text-emerald-600">Voir →</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
function Stat({label, value}) {
  return (
    <div className="bg-emerald-50 dark:bg-emerald-950 rounded p-3">
      <p className="text-xs text-emerald-700 dark:text-emerald-300 uppercase tracking-wide">{label}</p>
      <p className="text-2xl font-bold text-emerald-900 dark:text-emerald-100">{value}</p>
    </div>
  );
}

// ----- Vue mensuelle (V2.14.0) ---------------------------------------------
// Affiche 5 semaines glissantes à partir de currentWeek (ancre) avec :
// - cartes hebdo (date, coût coloré, repas remplis, verrous)
// - récap mensuel : coût total, diversité, recettes uniques
// - action "Régénérer toutes les semaines vides" pour planifier 1 mois en 1 clic
// Réutilise les helpers existants : addDays, weekKey, estimateWeekCost,
// generateWeek, getAllActiveSlots, recipeEffectiveCost, etc.
function MonthView({state, currentWeek, setCurrentWeek, update, onGoToWeek}) {
  const activeSlots = getAllActiveSlots(state.profile);
  const slotsPerDay = activeSlots.length;
  const slotsPerWeek = slotsPerDay * 7;
  const monthFmt = new Intl.DateTimeFormat("fr-FR", {month: "long", year: "numeric"});

  // Les 5 semaines glissantes à partir de currentWeek (ancre)
  const sd = state.profile?.shoppingDay ?? 1;
  const weekInfos = [0,1,2,3,4].map(i => {
    const ws = addDays(currentWeek, i * 7);
    const wk = weekKey(ws, sd);
    // Fallback rétrocompat : ancienne clé "lundi" si nouvelle pas trouvée.
    const menu = state.menus[wk] || (sd !== 1 ? state.menus[weekKey(ws, 1)] : null) || {};
    let filled = 0, locks = 0;
    DAYS.forEach(d => {
      const slot = menu[d] || {};
      const locked = slot.locked || {};
      activeSlots.forEach(m => {
        if (slot[m]) filled++;
        if (locked[m]) locks++;
      });
    });
    const cost = estimateWeekCost(menu, state.profile);
    // V2.72.1 (#90) — cible budget ajustée par semaine au prorata des slots
    // non externalisés (cohérent avec la vue hebdo). Si l'utilisateur a marqué
    // des repas comme extérieurs (attendance===[]), la cible de cette semaine
    // est réduite proportionnellement.
    const ratio = weekAttendanceRatio(menu, state.profile);
    const weekBudget = (state.profile.budgetWeekly || 0) * ratio;
    return {ws, wk, menu, cost, filled, locks, ratio, weekBudget};
  });

  const monthlyCost = weekInfos.reduce((s, w) => s + w.cost, 0);
  // V2.72.1 (#90) — cumul des cibles ajustées (vs anciennement
  // budgetWeekly × 5 qui ignorait les ajustements de présence).
  const monthlyBudget = weekInfos.reduce((s, w) => s + w.weekBudget, 0);
  const monthlyBudgetFull = (state.profile.budgetWeekly || 0) * 5;
  const tol = (state.profile.budgetTolerance ?? 10) / 100;
  const monthlyMax = monthlyBudget * (1 + tol);
  // Ratio moyen pondéré pour l'affichage (= monthlyBudget / monthlyBudgetFull
  // si budgetWeekly > 0, sinon 1)
  const monthlyAttendanceRatio = monthlyBudgetFull > 0 ? monthlyBudget / monthlyBudgetFull : 1;
  const hasMonthlyAdjust = monthlyAttendanceRatio < 0.999 && monthlyBudgetFull > 0;

  // Diversité : nombre de recettes uniques utilisées sur les 5 semaines
  const allRecipes = new Set();
  let totalSlotsUsed = 0;
  weekInfos.forEach(w => {
    DAYS.forEach(d => {
      const slot = w.menu[d] || {};
      activeSlots.forEach(m => {
        if (slot[m]) { allRecipes.add(slot[m]); totalSlotsUsed++; }
      });
    });
  });

  // Bandeau coût mensuel : tier identique à MenuView mais sur 5 semaines
  const monthlyTier = (() => {
    if (!monthlyBudget) return null;
    const ratio = monthlyCost / monthlyBudget;
    if (ratio <= 0.95) return "under";
    if (ratio <= 1.05) return "ok";
    if (ratio <= 1 + tol) return "soft-over";
    return "hard-over";
  })();

  const tierColors = {
    under:       "bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700",
    ok:          "bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700",
    "soft-over": "bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700",
    "hard-over": "bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200 border-red-300 dark:border-red-700",
  };
  const tierLabels = {
    under:       "Sous le budget mensuel ✓",
    ok:          "Dans le budget mensuel ✓",
    "soft-over": "Légèrement au-dessus (dans la tolérance)",
    "hard-over": "Au-dessus de la tolérance ⚠ ",
  };

  const regenerateEmpty = () => {
    update(s => {
      const newMenus = {...s.menus};
      let count = 0;
      weekInfos.forEach(w => {
        if (w.filled === 0) {
          newMenus[w.wk] = generateWeek({
            profile: s.profile,
            ratings: s.ratings,
            menus: newMenus,           // utilise les semaines déjà ajoutées pour anti-récurrence
            weekStart: w.ws,
            keepLocked: false,
            favorites: s.favorites || [],
          });
          count++;
        }
      });
      console.info(`[month] ${count} semaine(s) vide(s) régénérée(s)`);
      return {menus: newMenus};
    });
  };

  const emptyCount = weekInfos.filter(w => w.filled === 0).length;

  // V2.187.0 — Refonte, étape F (inspirée de la maquette d'Anyl) : mêmes
  // calculs, présentation de la nouvelle interface.
  if (window.__V3_UI) {
    const v3Tier = {under: "bg-brand-soft text-brand", ok: "bg-brand-soft text-brand",
      "soft-over": "bg-terracotta-soft text-terracotta", "hard-over": "bg-danger-soft text-danger"};
    const pill = "inline-flex items-center gap-1 h-10 px-4 rounded-full border border-line bg-surface text-ink text-sm font-bold shadow-card hover:border-brand";
    const divPct = totalSlotsUsed > 0 ? Math.round(allRecipes.size / totalSlotsUsed * 100) : 0;
    const barPct = monthlyBudget > 0 ? Math.min(100, monthlyCost / monthlyBudget * 100) : 0;
    return (
      <div className="space-y-4">
        <PageHead title="Vue mensuelle"
          sub={`Du ${formatShort(currentWeek)} au ${formatShort(addDays(currentWeek, 34))} · ${monthFmt.format(addDays(currentWeek, 14))}`}
          action={
            <div className="flex gap-2">
              <button onClick={() => setCurrentWeek(addDays(currentWeek, -28))} className={pill} aria-label="4 semaines plus tôt">‹ 4 sem.</button>
              <button onClick={() => setCurrentWeek(addDays(currentWeek, 28))} className={pill} aria-label="4 semaines plus tard">4 sem. ›</button>
            </div>
          } />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <section className="md:col-span-2 bg-surface rounded-card shadow-card border border-line p-4 sm:p-5">
            {monthlyBudgetFull > 0 ? (<>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className={`text-xs font-bold rounded-full px-2.5 py-1 ${v3Tier[monthlyTier] || "bg-surface-2 text-muted"}`}>{tierLabels[monthlyTier]}</span>
                <span className="ml-auto text-sm font-semibold text-muted">5 semaines</span>
              </div>
              <p className="flex items-baseline gap-2 flex-wrap">
                <span className="font-title text-4xl font-semibold text-ink leading-none">{monthlyCost.toFixed(2).replace(".", ",")} €</span>
                <span className="font-title text-xl text-muted">/ {monthlyBudget.toFixed(0)} €</span>
              </p>
              {hasMonthlyAdjust && (
                <p className="text-xs text-muted mt-1">Cible ajustée : {Math.round(monthlyAttendanceRatio * 100)} % de présence (cible pleine {monthlyBudgetFull.toFixed(0)} €).</p>
              )}
              <div className="mt-3 h-2.5 rounded-full bg-surface-2 overflow-hidden" role="progressbar" aria-label="Budget du mois utilisé"
                aria-valuenow={Math.round(barPct)} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-full rounded-full ${monthlyTier === "hard-over" ? "bg-danger" : monthlyTier === "soft-over" ? "bg-terracotta" : "bg-brand"}`} style={{width: `${barPct}%`}} />
              </div>
            </>) : (
              <p className="text-sm text-muted">Indique un budget par semaine dans Paramètres pour suivre le coût du mois.</p>
            )}
          </section>
          <section className="bg-surface rounded-card shadow-card border border-line p-4 sm:p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">Diversité</p>
            <p className="font-title text-4xl font-semibold text-ink leading-none mt-2">{allRecipes.size}</p>
            <p className="text-sm text-muted mt-1">recette{allRecipes.size > 1 ? "s" : ""} différente{allRecipes.size > 1 ? "s" : ""} sur {totalSlotsUsed} repas</p>
          </section>
        </div>
        {emptyCount > 0 && (
          <div className="bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-card p-4 flex items-center justify-between flex-wrap gap-3">
            <p className="text-sm text-ink flex-1 min-w-[14rem]">
              <strong>{emptyCount} semaine{emptyCount > 1 ? "s" : ""} vide{emptyCount > 1 ? "s" : ""}</strong> dans cette vue. Génère-les d'un coup : les recettes ne se répètent pas d'une semaine à l'autre.
            </p>
            <button onClick={regenerateEmpty} className="h-11 px-5 rounded-full bg-brand text-brand-on text-sm font-bold shadow-card whitespace-nowrap">
              Générer {emptyCount > 1 ? `les ${emptyCount} semaines` : "la semaine"}
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {weekInfos.map((w, i) => {
            const ratio = state.profile.budgetWeekly > 0 ? w.cost / state.profile.budgetWeekly : 0;
            const tier = !state.profile.budgetWeekly ? null : ratio <= 0.95 ? "under" : ratio <= 1.05 ? "ok" : ratio <= 1 + tol ? "soft-over" : "hard-over";
            const isEmpty = w.filled === 0, isCurrent = i === 0;
            return (
              <button key={w.wk} onClick={() => onGoToWeek(w.ws)}
                className={`text-left rounded-card p-4 transition hover:-translate-y-0.5 flex flex-col gap-1.5 ${
                  isEmpty ? "border-2 border-dashed border-line bg-transparent" : `bg-surface shadow-card border-2 ${isCurrent ? "border-brand" : "border-line"}`}`}>
                <span className="font-title text-lg font-semibold text-ink leading-tight">Semaine {i + 1}{isCurrent ? " · en cours" : ""}</span>
                <span className="text-sm text-muted">{formatShort(w.ws)} → {formatShort(addDays(w.ws, 6))}</span>
                {isEmpty ? (
                  <span className="text-sm italic text-muted">Aucun repas planifié</span>
                ) : (<>
                  <span className={`self-start text-xs font-bold rounded-full px-2.5 py-1 ${tier ? v3Tier[tier] : "bg-surface-2 text-ink"}`}>💰 {w.cost.toFixed(2).replace(".", ",")} €</span>
                  <span className="text-sm font-semibold text-ink">🍽 {w.filled} / {slotsPerWeek} repas</span>
                  {w.locks > 0 && <span className="text-xs text-muted">{w.locks} plat{w.locks > 1 ? "s" : ""} gardé{w.locks > 1 ? "s" : ""}</span>}
                </>)}
                <span className="mt-auto pt-1 text-sm font-bold text-brand">Voir / éditer ›</span>
              </button>
            );
          })}
        </div>
        {totalSlotsUsed > 0 && (
          <div className="bg-surface rounded-card shadow-card border border-line p-4 flex items-start gap-3">
            <span aria-hidden="true" className="w-9 h-9 rounded-xl bg-gold text-white flex items-center justify-center flex-shrink-0">💡</span>
            <p className="text-sm text-ink">
              <strong>Astuce diversité :</strong> sur ces 5 semaines, tu utilises <strong>{allRecipes.size} recettes différentes</strong> sur {totalSlotsUsed} repas ({divPct} %).
              {allRecipes.size / totalSlotsUsed < 0.7 && <span className="text-terracotta"> Tu pourrais varier davantage en régénérant certaines semaines.</span>}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header navigation mensuelle */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center gap-3">
        <button onClick={() => setCurrentWeek(addDays(currentWeek, -28))}
          className="px-3 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded">← 4 sem.</button>
        <div className="flex-1">
          <h2 className={window.__V3_UI ? "font-title text-3xl font-semibold text-ink" : "text-xl font-bold text-slate-800 dark:text-slate-100"}>{window.__V3_UI ? "Vue mensuelle" : "🗓 Vue mensuelle"}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Du {formatShort(currentWeek)} au {formatShort(addDays(currentWeek, 34))}
            {' · '}{monthFmt.format(addDays(currentWeek, 14))}
          </p>
        </div>
        <button onClick={() => setCurrentWeek(addDays(currentWeek, 28))}
          className="px-3 py-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded">4 sem. →</button>
      </div>

      {/* Bandeau coût mensuel */}
      {monthlyBudgetFull > 0 && (
        <div className={`rounded-lg shadow p-4 border ${monthlyTier ? tierColors[monthlyTier] : "bg-slate-100 dark:bg-slate-700"}`}>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex-1">
              <div className="text-sm font-semibold mb-1">{tierLabels[monthlyTier]}</div>
              <div className="text-2xl font-bold">
                {monthlyCost.toFixed(2)} €
                <span className="text-sm font-normal opacity-75">
                  {' '}/ {monthlyBudget.toFixed(0)} € (5 semaines)
                </span>
              </div>
              {/* V2.72.1 (#90) — affichage cible ajustée si présence < 100% */}
              {hasMonthlyAdjust && (
                <div className="text-xs opacity-75 mt-1"
                  title={`Cible originale 5 sem. : ${monthlyBudgetFull.toFixed(0)} €. ${Math.round((1-monthlyAttendanceRatio)*100)}% des repas du mois sont pris à l'extérieur ; la cible est réduite d'autant.`}>
                  cible ajustée · {Math.round(monthlyAttendanceRatio*100)} % présence (vs {monthlyBudgetFull.toFixed(0)} € pleine)
                </div>
              )}
              <div className="mt-2 h-2 w-full max-w-md bg-white/60 rounded-full overflow-hidden">
                <div className={`h-full ${
                  monthlyTier === "hard-over" ? "bg-red-500" :
                  monthlyTier === "soft-over" ? "bg-amber-500" : "bg-emerald-500"
                }`} style={{width: `${Math.min(100, (monthlyCost / monthlyBudget) * 100).toFixed(0)}%`}} />
              </div>
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="text-xs uppercase tracking-wide opacity-75">Diversité</span>
              <span className="text-2xl font-bold">{allRecipes.size}</span>
              <span className="text-xs opacity-75">recettes sur {totalSlotsUsed} repas</span>
            </div>
          </div>
        </div>
      )}

      {/* Action batch régénération */}
      {emptyCount > 0 && (
        <div className="bg-sky-50 dark:bg-sky-950 border border-sky-200 dark:border-sky-800 rounded-lg p-4 flex items-center justify-between flex-wrap gap-3">
          <div className="text-sm text-sky-900 dark:text-sky-100">
            <strong>{emptyCount} semaine{emptyCount>1?"s":""} vide{emptyCount>1?"s":""}</strong> dans cette vue.
            Tu peux les générer toutes en un clic, l'anti-récurrence reste respectée.
          </div>
          <button onClick={regenerateEmpty}
            className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded text-sm font-medium">
            🎲 Générer les {emptyCount} semaine{emptyCount>1?"s":""} vide{emptyCount>1?"s":""}
          </button>
        </div>
      )}

      {/* Grille 5 cartes hebdo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {weekInfos.map((w, i) => {
          const ratio = state.profile.budgetWeekly > 0 ? w.cost / state.profile.budgetWeekly : 0;
          const tier = !state.profile.budgetWeekly ? null
            : ratio <= 0.95 ? "under"
            : ratio <= 1.05 ? "ok"
            : ratio <= 1 + tol ? "soft-over"
            : "hard-over";
          const isEmpty = w.filled === 0;
          const isCurrent = i === 0;
          return (
            <button key={w.wk}
              onClick={() => onGoToWeek(w.ws)}
              className={`text-left bg-white dark:bg-slate-800 rounded-lg shadow-sm hover:shadow-md transition p-3 border-2 ${
                isCurrent ? "border-emerald-500" : "border-slate-200 dark:border-slate-700"
              }`}>
              <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                Semaine {i+1}{isCurrent && " · en cours"}
              </div>
              <div className="font-semibold text-slate-800 dark:text-slate-100 text-sm mb-2">
                {formatShort(w.ws)} → {formatShort(addDays(w.ws, 6))}
              </div>
              {isEmpty ? (
                <div className="text-slate-400 dark:text-slate-500 italic text-sm py-2">Aucun repas planifié</div>
              ) : (
                <>
                  <div className={`inline-block px-2 py-0.5 rounded text-xs font-medium mb-2 ${
                    tier ? tierColors[tier] : "bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                  }`}>
                    💰 {w.cost.toFixed(2)}€
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 mb-1">
                    🍽 {w.filled} / {slotsPerWeek} repas
                  </div>
                  {w.locks > 0 && (
                    <div className="text-xs text-slate-600 dark:text-slate-300">🔒 {w.locks} verrouillé{w.locks>1?"s":""}</div>
                  )}
                </>
              )}
              <div className="text-xs text-emerald-600 mt-2 font-medium">Voir / Éditer →</div>
            </button>
          );
        })}
      </div>

      {/* Hint diversité */}
      {totalSlotsUsed > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-4 text-sm text-slate-600 dark:text-slate-300">
          💡 <strong>Astuce diversité :</strong> sur ces 5 semaines, tu utilises{" "}
          <strong>{allRecipes.size} recettes uniques</strong> sur {totalSlotsUsed} repas
          {' '}({totalSlotsUsed > 0 ? Math.round(allRecipes.size/totalSlotsUsed*100) : 0}% de diversité).
          {totalSlotsUsed > 0 && allRecipes.size / totalSlotsUsed < 0.7 && (
            <span className="text-amber-700 dark:text-amber-300"> Tu pourrais varier davantage en régénérant certaines semaines.</span>
          )}
        </div>
      )}
    </div>
  );
}

// Textarea contrôlé pour exclusions : conserve le texte brut (newlines autorisés)
// et ne nettoie en tableau qu'à chaque changement, sans bloquer la saisie.
// V2.148.0 — Exclusions préférentielles : même saisie que « Ce que … aime »
// (puces + champ avec suggestions), sans limite de nombre.
function ExclusionsEditor({value = [], onChange, listKey}) {
  return <ChipListEditor value={value} onChange={onChange} listKey={`excl-${listKey}`} icon="🚫"
    chipCls="bg-amber-50 dark:bg-amber-950 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
    iconCls="text-amber-600 dark:text-amber-400" btnCls="bg-amber-600"
    placeholder="Ex. champignons, olives, menthe…"
    hint={`${value.length} ingrédient${value.length > 1 ? "s" : ""} évité${value.length > 1 ? "s" : ""} — tape un ingrédient puis Entrée ou « Ajouter ».`} />;
}

// V2.109.0 (#100) — Saisie des « ❤ J'aime » d'un membre : puces + champ avec
// autocomplétion native (<datalist>) sur les libellés de data-ingredients.
// Saisie libre acceptée (ex. « potiron » même s'il n'est pas en table).
function LikesEditor({value, onChange, memberId}) {
  return <ChipListEditor value={value} onChange={onChange} listKey={`likes-${memberId}`} max={LIKES_MAX} icon="❤"
    chipCls="bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"
    iconCls="text-rose-500 dark:text-rose-400" btnCls="bg-emerald-600"
    placeholder="Ex. saumon, lentilles, potiron…"
    hint={`${value.length}/${LIKES_MAX} — ces ingrédients sont un peu plus souvent proposés, sans jamais passer devant les allergies, les exclusions ni les repères nutritionnels.`} />;
}

function ChipListEditor({value = [], onChange, listKey, max, icon, chipCls, iconCls, btnCls, placeholder, hint}) {
  const [draft, setDraft] = useState("");
  const listId = `dl-${listKey}`;
  const full = max ? value.length >= max : false;
  const add = () => {
    const v = draft.trim();
    if (!v || full) return;
    const c = canonicalName(v);
    if (!value.some(x => canonicalName(x) === c)) onChange([...value, v]);
    setDraft("");
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {value.map(l => (
          <span key={l} className={`text-xs px-2 py-1 rounded border inline-flex items-center gap-1 ${chipCls}`}>
            <span className={iconCls}>{icon}</span> {l}
            <button onClick={() => onChange(value.filter(x => x !== l))} aria-label={`Retirer ${l}`} className="opacity-60 hover:opacity-100">✕</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2 mt-2">
        <input value={draft} onChange={e => setDraft(e.target.value)} list={listId} disabled={full}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          placeholder={full ? `Maximum ${max} atteint` : placeholder}
          className="border rounded px-3 py-2 flex-1 text-sm" />
        <button onClick={add} disabled={full || !draft.trim()}
          className={`text-sm px-3 py-2 rounded text-white disabled:opacity-40 ${btnCls}`}>Ajouter</button>
      </div>
      <datalist id={listId}>
        {REF.ingredients.map(i => <option key={i.id} value={i.label} />)}
      </datalist>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

// Calcule la taille du pool éligible par type de repas pour la saison courante
function computePoolSizes(profile, currentWeek) {
  const season = getSeason(currentWeek);
  const filter = type => RECIPES.filter(r =>
    r.type === type &&
    matchesSeason(r, season, profile) &&
    !recipeHasAllergen(r, effectiveAllergies(profile, null)) &&
    !recipeHasExcluded(r, effectiveExclusions(profile, null)) &&
    recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
    recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
    recipeRespectsSkill(r, profile.skillLevel)
  ).length;
  return {
    season,
    breakfast: filter("breakfast"),
    lunch: filter("lunch"),
    dinner: filter("dinner"),
    dessert: filter("dessert"),
    snack: filter("snack"),
  };
}

// V2.33.0 — Cible "0 récurrence sur RECENT_DAYS jours" (14 jours par défaut).
// 14 jours × 7 jours/sem ≈ 14 lunchs et 14 dîners distincts pour ne JAMAIS
// répéter sur 2 semaines. Au-dessus, l'algo dispose d'une marge (le pool
// s'élargit puisque les recettes sortent de `recentlyUsed` après 14j).
// Tant que le pool est en-dessous, l'algo rouvrira progressivement les
// recettes plus anciennes (cf. `pickFromPool` niveau 2).
const ROTATION_TARGET_RECENT = 14;

// ===========================================================================
// V2.52.0 (issue #24) — Journal bien-être hebdo.
// Saisie de 3 sliders 1-5 (énergie, digestion, sommeil) + notes libres,
// auto-save par champ. Stocké dans state.journal[weekKey].
// Affiché si profile.journalEnabled === true (défaut OFF, opt-in).
// ===========================================================================
function JournalEntry({state, currentWeekKey, setJournalField}) {
  const entry = (state.journal && state.journal[currentWeekKey]) || {};
  const energy = entry.energy ?? null;
  const digestion = entry.digestion ?? null;
  const sleep = entry.sleep ?? null;
  const notes = entry.notes ?? "";
  const updatedAt = entry.updatedAt ? new Date(entry.updatedAt) : null;

  const SCALE = [1, 2, 3, 4, 5];
  const SCALE_LABELS = {1: "très bas", 2: "bas", 3: "correct", 4: "bon", 5: "très bon"};
  const COLORS = {
    1: "bg-red-500 hover:bg-red-600",
    2: "bg-orange-500 hover:bg-orange-600",
    3: "bg-amber-500 hover:bg-amber-600",
    4: "bg-emerald-500 hover:bg-emerald-600",
    5: "bg-green-600 hover:bg-green-700",
  };

  const SliderRow = ({label, icon, value, onSet}) => (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{icon} {label}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {value ? `${value}/5 · ${SCALE_LABELS[value]}` : "non renseigné"}
        </span>
      </div>
      <div className="flex gap-1.5">
        {SCALE.map(n => (
          <button key={n}
            onClick={() => onSet(n)}
            title={`${n}/5 — ${SCALE_LABELS[n]}`}
            className={`flex-1 py-2 rounded text-xs font-semibold text-white transition ${
              value === n
                ? COLORS[n] + " ring-2 ring-offset-2 ring-slate-700 dark:ring-slate-200 dark:ring-offset-slate-800"
                : "bg-slate-300 dark:bg-slate-600 hover:bg-slate-400 dark:hover:bg-slate-500"
            }`}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <details className="bg-violet-50 dark:bg-violet-950 border border-violet-200 dark:border-violet-800 rounded-lg p-4 group">
      <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-violet-900 dark:text-violet-100">
        <span className="text-lg">📔</span>
        <span>Journal bien-être</span>
        {(energy || digestion || sleep) && (
          <span className="font-normal text-sm text-violet-700 dark:text-violet-300">
            · saisi {updatedAt ? `il y a ${Math.max(0, Math.floor((Date.now() - updatedAt.getTime()) / (24*60*60*1000)))}j` : ""}
          </span>
        )}
        <span className="ml-auto text-xs text-violet-700 dark:text-violet-300 group-open:hidden">▼ Saisir</span>
        <span className="ml-auto text-xs text-violet-700 dark:text-violet-300 hidden group-open:inline">▲ Replier</span>
      </summary>
      <div className="mt-4 space-y-4">
        <p className="text-xs text-violet-800 dark:text-violet-200 italic">
          Comment t'es-tu senti(e) cette semaine ? Saisie hebdomadaire optionnelle, auto-sauvegardée. Aucune donnée ne quitte ton appareil.
        </p>
        <SliderRow label="Énergie" icon="⚡" value={energy} onSet={(n) => setJournalField("energy", n)} />
        <SliderRow label="Digestion" icon="🌿" value={digestion} onSet={(n) => setJournalField("digestion", n)} />
        <SliderRow label="Sommeil" icon="🌙" value={sleep} onSet={(n) => setJournalField("sleep", n)} />
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">📝 Notes (optionnel)</label>
          <textarea value={notes}
            onChange={e => setJournalField("notes", e.target.value.slice(0, 500))}
            placeholder="Ressenti général, événements, ce qui a marché ou pas…"
            rows={3}
            className="w-full px-3 py-2 text-sm border border-violet-200 dark:border-violet-800 bg-white dark:bg-slate-800 rounded resize-none focus:outline-none focus:ring-2 focus:ring-violet-400" />
          <span className="text-xs text-slate-500 dark:text-slate-400">{notes.length}/500</span>
        </div>
      </div>
    </details>
  );
}

// V2.52.0 — Vue historique du journal sur les 12 dernières semaines.
// Affiche sparklines + liste détaillée. Affichée si journalEnabled ET au
// moins 1 entrée existante.
function JournalHistory({state, currentWeek, profile}) {
  const sd = profile?.shoppingDay ?? 1;
  const journal = state.journal || {};

  // Récupère les 12 dernières semaines (semaines courante + 11 précédentes)
  const weeks = [];
  for (let i = 0; i < 12; i++) {
    const wkDate = addDays(currentWeek, -7 * i);
    const wkk = weekKey(wkDate, sd);
    weeks.push({key: wkk, date: wkDate, entry: journal[wkk] || null});
  }
  weeks.reverse(); // ancien → récent

  const entriesWithData = weeks.filter(w => w.entry && (w.entry.energy || w.entry.digestion || w.entry.sleep));

  if (entriesWithData.length === 0) return null;

  // Sparkline simple : barres verticales colorées
  const Sparkline = ({field, color}) => (
    <div className="flex items-end gap-0.5 h-8">
      {weeks.map(w => {
        const v = w.entry?.[field];
        if (!v) return <div key={w.key} className="flex-1 bg-slate-200 dark:bg-slate-700 rounded-sm" style={{height: "10%", opacity: 0.3}} />;
        return <div key={w.key} className={`flex-1 ${color} rounded-sm`} style={{height: `${v * 20}%`, minHeight: 4}} title={`${formatShort(w.date)} · ${v}/5`} />;
      })}
    </div>
  );

  return (
    <details className="bg-violet-50 dark:bg-violet-950 border border-violet-200 dark:border-violet-800 rounded-lg p-4 group">
      <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-violet-900 dark:text-violet-100">
        <span className="text-lg">📊</span>
        <span>Historique journal · {entriesWithData.length} semaine{entriesWithData.length > 1 ? "s" : ""} renseignée{entriesWithData.length > 1 ? "s" : ""}</span>
        <span className="ml-auto text-xs text-violet-700 dark:text-violet-300 group-open:hidden">▼ Voir</span>
        <span className="ml-auto text-xs text-violet-700 dark:text-violet-300 hidden group-open:inline">▲ Replier</span>
      </summary>
      <div className="mt-4 space-y-3">
        <p className="text-xs text-violet-800 dark:text-violet-200 italic">
          12 dernières semaines (de la plus ancienne à la plus récente).
        </p>
        <div className="space-y-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="w-20 font-medium text-slate-700 dark:text-slate-200">⚡ Énergie</span>
            <div className="flex-1"><Sparkline field="energy" color="bg-amber-500" /></div>
          </div>
          <div className="flex items-center gap-3">
            <span className="w-20 font-medium text-slate-700 dark:text-slate-200">🌿 Digestion</span>
            <div className="flex-1"><Sparkline field="digestion" color="bg-emerald-500" /></div>
          </div>
          <div className="flex items-center gap-3">
            <span className="w-20 font-medium text-slate-700 dark:text-slate-200">🌙 Sommeil</span>
            <div className="flex-1"><Sparkline field="sleep" color="bg-indigo-500" /></div>
          </div>
        </div>
        <div className="border-t border-violet-200 dark:border-violet-800 pt-3 space-y-1">
          {entriesWithData.slice().reverse().map(w => (
            <div key={w.key} className="text-xs text-slate-700 dark:text-slate-200">
              <span className="font-medium">Sem du {formatShort(w.date)}</span>
              {" — "}
              <span>⚡ {w.entry.energy ?? "–"}/5</span>
              {" · "}
              <span>🌿 {w.entry.digestion ?? "–"}/5</span>
              {" · "}
              <span>🌙 {w.entry.sleep ?? "–"}/5</span>
              {w.entry.notes && (
                <span className="text-slate-500 dark:text-slate-400 italic" title={w.entry.notes}>
                  {" — \""}{w.entry.notes.length > 60 ? w.entry.notes.slice(0, 60) + "…" : w.entry.notes}{"\""}
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-violet-700 dark:text-violet-300 italic">
          Les corrélations avec la composition des menus seront proposées à terme (informatif, pas un diagnostic médical).
        </p>
      </div>
    </details>
  );
}

// ===========================================================================
// V2.50.0 (issue #13) — Suggestions de réutilisation des restes.
// Détecte les paires (recette J → recette J+1/J+2) où la recette J
// produces un terme et la recette J+1/J+2 peut le consommer (usesLeftovers).
// UX non-bloquante : encart repliable au-dessus du planning, suggestions
// avec bouton "Appliquer" (swap le slot) ou "Ignorer" (cache local pour
// cette semaine, non persisté). Désactivé si batchActiveThisWeek (cohérent :
// le batch prépare tout d'un coup, pas de "reste du dîner d'hier").
// ===========================================================================
// V2.69.0 (issue #75) — Bandeau recos nutritionnelles OMS / WCRF / PNNS / EFSA.
// Affiche uniquement les axes en alerte (pas de bruit visuel quand tout va bien).
// Statut par axe :
//   ok      : valeur dans la plage cible (vert) — masqué pour ne pas surcharger
//   warning : valeur proche du seuil (ambre) — affiché
//   over    : seuil dépassé (rouge) ou minimum non atteint
// Pour un menu vide ou un foyer sans repas planifié, le composant ne rend rien.
// V2.92.0 (issue #10) — Bannière affichée quand au moins une slot active
// contient une recette qui viole les exclusions préférentielles du foyer.
// Cas typique : exclusions trop nombreuses → pool éligible < 3, pickStandardMeal
// a relâché les exclusions (cf. fallback dans pickStandardMeal). On le détecte
// au render en re-vérifiant les conflits sur le menu courant.
function ExclusionFallbackBanner({currentMenu, profile}) {
  const exclusions = effectiveExclusions(profile, null);
  if (!exclusions.length) return null;
  const conflicts = [];
  DAYS.forEach(day => {
    const slot = currentMenu[day]; if (!slot) return;
    ["lunch","dinner"].forEach(meal => {
      const id = slot[meal]; if (!id) return;
      const rec = RECIPES.find(r => r.id === id); if (!rec) return;
      const conflictIngredients = recipeExclusionConflicts(rec, exclusions);
      if (conflictIngredients.length) {
        conflicts.push({day, meal, recipe: rec, ingredients: conflictIngredients});
      }
    });
  });
  if (conflicts.length === 0) return null;
  const uniqueIngredients = [...new Set(conflicts.flatMap(c => c.ingredients))];
  return (
    <details className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg p-4 group">
      <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-amber-900 dark:text-amber-100">
        <span className="text-lg">⚠</span>
        <span>Tes exclusions ont rendu impossible la génération sans elles cette semaine</span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 group-open:hidden">▼ Détails</span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 hidden group-open:inline">▲ Replier</span>
      </summary>
      <div className="mt-3 text-sm text-slate-800 dark:text-slate-100 space-y-2">
        <p>
          Pour {conflicts.length} repas, le pool de recettes éligibles est trop maigre après application
          de tes exclusions (<em>{uniqueIngredients.join(", ")}</em>). L'algo a pioché quand même, mais
          la ou les recettes contiennent ces ingrédients exclus — elles sont marquées d'un badge <span className="font-mono">⚠ exclusion</span> sur le planning.
        </p>
        <ul className="list-disc pl-5 text-xs space-y-1">
          {conflicts.slice(0, 6).map(c => (
            <li key={`${c.day}_${c.meal}`}>
              <strong className="capitalize">{c.day} {c.meal === "lunch" ? "midi" : "soir"}</strong> — «{" "}
              {c.recipe.name} » contient : {c.ingredients.join(", ")}
            </li>
          ))}
          {conflicts.length > 6 && <li className="text-slate-500">… et {conflicts.length - 6} autre{conflicts.length - 6 > 1 ? "s" : ""}</li>}
        </ul>
        <p className="text-xs text-slate-600 dark:text-slate-300 italic">
          Conseil : assouplis tes exclusions (Paramètres → Membres → Exclusions) ou enrichis ton catalogue.
          Note : les <strong>allergies</strong> médicales ne sont jamais relâchées — ce fallback ne concerne
          que les <strong>préférences</strong> de goût.
        </p>
      </div>
    </details>
  );
}

// V2.142.0 — Petite icône d'outil façon iOS (carré arrondi + nom dessous).
// pressed = interrupteur activé (aria-pressed), colors = dégradé de fond.
function ToolIcon({icon, label, onClick, title, pressed, disabled, colors}) {
  const [, c2] = colors || [null, null];
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} aria-label={title || label}
      aria-pressed={pressed === undefined ? undefined : !!pressed}
      className="w-[64px] flex flex-col items-center gap-1 group disabled:opacity-50 disabled:cursor-wait">
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center text-[24px] transition-transform group-active:scale-90 group-hover:bg-slate-100 dark:group-hover:bg-white/5 ${colors ? "ic-tint bg-amber-50 dark:bg-amber-400/10" : "text-slate-600 dark:text-slate-300"}`}
        style={colors ? {"--ic": "#b45309", "--ic-dark": c2} : undefined}>{icon}</span>
      <span className="text-[11px] leading-tight text-slate-600 dark:text-slate-300 truncate w-full text-center">{label}</span>
    </button>
  );
}

// V2.142.0 — Budget de la semaine : une pastille compacte (montant + jauge) ;
// tout le détail (source des prix, cible ajustée, conseils, invités) dans la bulle.
function BudgetChip({cost, adjustedBudget, budgetTier, budgetAdjust, profile, currentMenu}) {
  const {openKey, pos, boxRef, toggle} = useAnchoredBubble();
  const budget = profile.budgetWeekly > 0 ? profile.budgetWeekly : 0;
  const hasAdjust = budgetAdjust.ratio < 0.999 && budget > 0;
  const target = hasAdjust ? adjustedBudget : budget;
  const level = budgetTier === "hard-over" ? "over" : budgetTier === "soft-over" ? "warning" : budgetTier ? "ok" : null;
  const levelText = {under: "Sous le budget", ok: "Dans le budget", "soft-over": "Dans la tolérance", "hard-over": "Au-dessus"}[budgetTier];
  const guestEvents = collectGuestEvents(currentMenu, profile);
  const aperoEvents = collectAperoEvents(currentMenu, profile);
  const hasAnyEvent = guestEvents.length > 0 || aperoEvents.length > 0;
  // Âge des prix (alerte au-delà de 6 mois)
  let mostRecent = null;
  for (const p of REF.prices) {
    if (!p.updatedAt) continue;
    const d = new Date(p.updatedAt + (p.updatedAt.length === 7 ? "-01" : ""));
    if (!isNaN(d) && (!mostRecent || d > mostRecent)) mostRecent = d;
  }
  const now = new Date();
  const ageMonths = mostRecent ? (now.getFullYear() - mostRecent.getFullYear()) * 12 + (now.getMonth() - mostRecent.getMonth()) : null;
  const stale = ageMonths !== null && ageMonths > 6;
  const pct = target > 0 ? Math.min(100, cost / target * 100) : 0;
  const barCls = level === "over" ? "bg-red-500" : level === "warning" ? "bg-amber-500" : "bg-emerald-500";
  const euros = v => `${Math.round(v)} €`;
  return (
    <div ref={boxRef} className="relative">
      <button type="button" onClick={e => toggle("budget", e.currentTarget)} aria-expanded={openKey === "budget"}
        aria-label={`Budget : ${cost.toFixed(2)} €${target ? ` sur ${euros(target)}` : ""}${levelText ? ` — ${levelText}` : ""}`}
        className={`w-full sm:w-auto flex items-center justify-center gap-2.5 px-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-white/5 ${openKey === "budget" ? "bg-slate-100 dark:bg-white/10" : ""}`}>
        <span className="relative w-9 h-9 flex items-center justify-center text-[28px] ic-tint" style={{"--ic": "#15803d", "--ic-dark": "#86efac"}}>
          💰
          <AlertBadge level={level === "ok" ? (stale ? "warning" : null) : level} />
        </span>
        <span className="flex flex-col items-stretch">
          <span className="text-base text-slate-800 dark:text-slate-100 leading-tight">
            <strong>{euros(cost)}</strong>{hasAnyEvent && <span className="text-fuchsia-600 dark:text-fuchsia-400 font-bold">*</span>}
            {target > 0 && <span className="text-slate-500 dark:text-slate-400"> / {euros(target)}</span>}
          </span>
          {target > 0 && (
            <span className="mt-1 h-1 w-full bg-slate-200 dark:bg-slate-600 rounded-full overflow-hidden">
              <span className={`block h-full ${barCls}`} style={{width: `${pct.toFixed(0)}%`}} />
            </span>
          )}
        </span>
      </button>
      {openKey === "budget" && (
        <AnchoredBubble pos={pos} label="Budget de la semaine">
          <BubbleHeader icon="💰" title="Budget de la semaine"
            value={`${cost.toFixed(2)} €${target > 0 ? ` / ${euros(target)}` : ""}`} level={level} levelText={levelText} />
          {target > 0 && (
            <div className="mt-2 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div className={`h-full ${barCls}`} style={{width: `${pct.toFixed(0)}%`}} />
            </div>
          )}
          {!budget && <p className="mt-2">Aucun budget défini : fixe-le dans Mon foyer pour que le menu s'y adapte.</p>}
          {hasAdjust && (
            <p className="mt-2">Cible ajustée à {Math.round(budgetAdjust.ratio * 100)} % de {budget} € : certains repas sont pris à l'extérieur cette semaine.</p>
          )}
          {budgetTier === "hard-over" && (
            <div className="mt-2 leading-relaxed">
              <p>Le menu n'a pas trouvé d'alternative moins chère. Pour un foyer de {totalEquivalents(profile).toFixed(1)} adulte-équiv., le catalogue coûte en moyenne {Math.round(estimateProjectedCatalogCost(profile))} €/semaine. Pistes :</p>
              <ul className="list-disc ml-4 mt-1 space-y-0.5">
                <li>augmenter le budget ou la tolérance, si c'est réaliste</li>
                <li>mettre en ⭐ favoris des recettes peu chères (elles sortent plus souvent)</li>
                <li>vérifier tes filtres (équipement, niveau, temps) : trop stricts, ils laissent surtout des recettes chères</li>
                <li>activer 🥬 « Privilégier les ingrédients locaux »</li>
              </ul>
            </div>
          )}
          {hasAnyEvent && (
            <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              {guestEvents.map((ev, i) => {
                const mealInfo = ALL_MEALS.find(m => m.key === ev.meal) || {label: ev.meal};
                return <div key={`g${i}`}>* {ev.note ? `${ev.note} ` : ""}({ev.day} {mealInfo.label.toLowerCase()}, +{ev.count} invité{ev.count > 1 ? "s" : ""})</div>;
              })}
              {aperoEvents.map((ev, i) => (
                <div key={`a${i}`}>* 🥂 Apéro {ev.label} {ev.note ? `"${ev.note}" ` : ""}({ev.day} {ev.meal === "lunch" ? "midi" : "soir"}{ev.guestCount > 0 ? `, +${ev.guestCount} invité${ev.guestCount > 1 ? "s" : ""}` : ""})</div>
              ))}
            </div>
          )}
          <p className={`mt-2 text-[11px] italic ${stale ? "text-amber-700 dark:text-amber-400 font-semibold not-italic" : "text-slate-500 dark:text-slate-400"}`}>
            {stale ? `⚠ Prix datés de ${ageMonths} mois. ` : ""}Estimation sur les prix médians français (Open Prices, Carrefour Drive, INSEE), relevés début 2026, revalidés sur l'indice INSEE d'octobre 2026.
          </p>
        </AnchoredBubble>
      )}
    </div>
  );
}

// V2.141.0 / V2.142.0 — Bulle de détail ancrée sous un bouton (façon popover iOS).
// boxRef = conteneur en position relative qui accueille la bulle ; la bulle reste
// dans l'écran (bornée à la largeur de la fenêtre), la flèche pointe le bouton.
// Fermeture : tap ailleurs, Échap, redimensionnement, ou re-tap du même bouton.
function useAnchoredBubble() {
  const [pos, setPos] = useState(null); // {key, top, left, width, arrow}
  const boxRef = useRef(null);
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onDown = e => { if (boxRef.current && !boxRef.current.contains(e.target)) close(); };
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  const toggle = (key, el) => {
    if (pos?.key === key) { setPos(null); return; }
    const box = boxRef.current;
    if (!box || !el) return;
    const b = box.getBoundingClientRect(), a = el.getBoundingClientRect();
    // V2.146.1 — Bornes = écran, ou le premier parent qui rogne son contenu
    // (fenêtre de la fiche recette en overflow) : sinon la bulle était coupée.
    let lo = 0, hi = document.documentElement.clientWidth || window.innerWidth;
    for (let el2 = box.parentElement; el2 && el2 !== document.body; el2 = el2.parentElement) {
      const cs = getComputedStyle(el2);
      if (/(hidden|auto|scroll|clip)/.test(cs.overflowX + cs.overflow)) {
        const r = el2.getBoundingClientRect();
        lo = Math.max(lo, r.left); hi = Math.min(hi, r.right);
        break;
      }
    }
    const w = Math.min(340, hi - lo - 16);
    const center = a.left + a.width / 2;
    const vLeft = Math.max(lo + 8, Math.min(hi - w - 8, center - w / 2));
    setPos({key, top: a.bottom - b.top + 10, left: vLeft - b.left, width: w, arrow: center - vLeft});
  };
  return {openKey: pos?.key || null, pos, boxRef, toggle};
}

function AnchoredBubble({pos, label, children}) {
  if (!pos) return null;
  return (
    <div role="dialog" aria-label={label}
      className="absolute z-30 rounded-2xl bg-white dark:bg-slate-900 shadow-xl border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 text-left font-normal"
      style={{top: pos.top, left: pos.left, width: pos.width}}>
      <span className="absolute -top-[7px] w-3 h-3 rotate-45 bg-white dark:bg-slate-900 border-l border-t border-slate-200 dark:border-slate-700"
        style={{left: pos.arrow - 6}} />
      {children}
    </div>
  );
}

// En-tête de bulle : icône, titre, valeur, statut coloré.
const BUBBLE_LEVEL = {
  over:    {txt: "Hors repère", pill: "bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200", badge: "bg-red-500"},
  warning: {txt: "À surveiller", pill: "bg-amber-100 dark:bg-amber-900 text-amber-800 dark:text-amber-200", badge: "bg-amber-500"},
  ok:      {txt: "Dans le repère", pill: "bg-emerald-100 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-200", badge: "bg-emerald-500"},
};
function BubbleHeader({icon, title, value, level, levelText}) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-lg leading-none">{icon}</span>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm text-slate-800 dark:text-slate-100">{title}</div>
        {value && <div className="text-slate-700 dark:text-slate-200 mt-0.5">{value}</div>}
      </div>
      {level && <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium ${BUBBLE_LEVEL[level].pill}`}>{levelText || BUBBLE_LEVEL[level].txt}</span>}
    </div>
  );
}

// Pastille « ! » façon notification iOS, dans le coin d'une icône.
function AlertBadge({level}) {
  if (!level || level === "ok") return null;
  return <span className={`absolute -top-1 -right-1 w-[18px] h-[18px] rounded-full text-white text-[11px] font-bold leading-[14px] text-center border-2 border-white dark:border-slate-800 ${BUBBLE_LEVEL[level].badge}`}>!</span>;
}

// V2.146.0 — Fiche recette : temps, calories, macros, IG, coût, difficulté,
// alertes et étiquettes en icônes au trait colorées ; le détail s'ouvre dans
// une bulle au tap (même modèle que les repères nutritionnels).
const RECIPE_TAG_TILES = {
  "batch-friendly": {icon: "🍱", name: "Batch", c: ["#b45309", "#fcd34d"], detail: "Se prépare à l'avance et se conserve 3 à 4 jours au frigo : idéale pour une session de batch cooking."},
  vegetarian: {icon: "🌿", name: "Végétarien", c: ["#15803d", "#86efac"], detail: "Sans viande ni poisson."},
  vegan: {icon: "🌱", name: "Végan", c: ["#15803d", "#86efac"], detail: "Sans aucun produit d'origine animale (ni viande, ni poisson, ni lait, ni œuf, ni miel)."},
  quick: {icon: "⚡", name: "Rapide", c: ["#a16207", "#fde047"], detail: "Prête rapidement : peu de préparation et de cuisson."},
  "no-cook": {icon: "❄", name: "Sans cuisson", c: ["#0369a1", "#7dd3fc"], detail: "Aucune cuisson nécessaire."},
  "kid-friendly": {icon: "🧒", name: "Enfants", c: ["#be185d", "#f9a8d4"], detail: "Plat qui plaît généralement aux enfants."},
};
function RecipeStatTiles({recipe, season, recentUsageCount, squares = false}) {
  const {openKey, pos, boxRef, toggle} = useAnchoredBubble();
  const gly = computeRecipeGlycemic(recipe);
  const tier = gly ? glycemicTier(gly.cg) : null;
  const m = computeRecipeMacros(recipe);
  const adv = recipeAdvanceInfo(recipe);
  const restLbl = recipe.rest >= 60 ? `${Math.round(recipe.rest / 60 * 10) / 10} h` : `${recipe.rest} min`;
  const macroNote = m ? `Par portion. Calculé sur ${m.covered}/${m.total} ingrédients référencés (table Ciqual, précision ±10-15 %).` : "";
  const g = v => `${Math.round(v)} g`;
  const tiles = [
    {key: "time", icon: "⏱", value: `${recipe.prep + recipe.cook} min`, name: "Temps", c: ["#0369a1", "#7dd3fc"],
      detail: `Préparation : ${recipe.prep} min (travail actif). Cuisson : ${recipe.cook} min.`},
    recipe.rest > 0 && {key: "rest", icon: "❄", value: restLbl, name: "Repos", c: ["#0e7490", "#67e8f9"],
      detail: "Temps d'attente passif (frigo, marinade, prise au froid) : rien à faire pendant ce temps."},
    adv && {key: "advance", icon: adv.icon, value: adv.shortLabel, name: "À l'avance", c: ["#4338ca", "#a5b4fc"], level: "warning",
      detail: `À commencer ${adv.label} avant le repas.${adv.note ? ` (${adv.note})` : ""}`},
    {key: "kcal", icon: "🔥", value: `${recipeKcal(recipe)}`, name: "kcal", c: ["#c2410c", "#fdba74"], detail: "Calories par portion."},
    m && {key: "prot", icon: "💪", value: g(m.protein), name: "Protéines", c: ["#6d28d9", "#c4b5fd"], detail: macroNote},
    m && {key: "fat", icon: "💧", value: g(m.fat), name: "Lipides", c: ["#4d7c0f", "#bef264"], detail: macroNote},
    m && {key: "carb", icon: "🌾", value: g(m.carbs), name: "Glucides", c: ["#a16207", "#fde047"], detail: macroNote},
    gly && {key: "ig", icon: "📈", value: `CG ${gly.cg}`, name: tier === "low" ? "IG bas" : tier === "medium" ? "IG modéré" : "IG élevé",
      c: tier === "low" ? ["#15803d", "#86efac"] : tier === "medium" ? ["#b45309", "#fcd34d"] : ["#b91c1c", "#fca5a5"],
      level: tier === "low" ? "ok" : tier === "medium" ? "warning" : "over",
      levelText: tier === "low" ? "Bas" : tier === "medium" ? "Modéré" : "Élevé",
      detail: `IG moyen pondéré : ${gly.ig}. Charge glycémique par portion : ${gly.cg} (≤ 10 bas, 11-19 modéré, ≥ 20 élevé — Harvard). Calculé sur ${gly.covered}/${gly.total} ingrédients.`},
    {key: "cost", icon: "💰", value: `${recipeEffectiveCost(recipe).toFixed(2)} €`, name: "par pers.", c: ["#15803d", "#86efac"],
      detail: "Coût estimé par personne, sur les prix médians français (Open Prices, Carrefour Drive, INSEE)."},
    {key: "diff", icon: "📊", value: <>{"●".repeat(recipe.diff)}<span className="opacity-30">{"●".repeat(Math.max(0, 3 - recipe.diff))}</span></>,
      name: "Difficulté", c: ["#475569", "#cbd5e1"], detail: `Niveau ${recipe.diff} sur 3 : ${["facile", "facile", "intermédiaire", "confirmé"][recipe.diff] || ""}.`,
      minor: true, chip: `Difficulté : ${["facile", "facile", "intermédiaire", "confirmé"][recipe.diff] || recipe.diff}`},
    recentUsageCount > 0 && {key: "recent", icon: "🔁", value: `${recentUsageCount}×`, name: "en 15 jours", c: ["#c2410c", "#fdba74"], level: "warning",
      detail: `Servie ${recentUsageCount} fois ces 15 derniers jours.`},
    season && recipeIsOutOfSeason(recipe, season) && {key: "season", icon: "⚠", value: null, name: "Hors saison", c: ["#b91c1c", "#fca5a5"], level: "warning",
      detail: "Cette recette n'est pas de saison (le filtre saisonnier est désactivé dans les réglages)."},
    ...(recipe.tags || []).map(t => RECIPE_TAG_TILES[t] && {key: `tag-${t}`, value: null, minor: true, ...RECIPE_TAG_TILES[t],
      chip: t === "kid-friendly" ? "Plaît aux enfants" : RECIPE_TAG_TILES[t].name}),
  ].filter(Boolean);
  const open = tiles.find(t => t.key === openKey);
  const bubble = open && (
    <AnchoredBubble pos={pos} label={open.name}>
      <BubbleHeader icon={open.icon} title={open.key === "ig" ? "Index et charge glycémiques" : open.key === "kcal" ? "Calories" : open.key === "cost" ? "Coût" : open.name}
        value={open.value} level={open.level === "ok" || open.key === "ig" ? open.level : null} levelText={open.levelText} />
      <p className="mt-2 leading-relaxed">{open.detail}</p>
    </AnchoredBubble>
  );
  // V2.182.0 — Nouvelle interface : repères principaux en carrés (inspiré de la maquette
  // d'Anyl) ; difficulté et étiquettes (végétarien, rapide, enfants…) en ligne discrète.
  if (squares) {
    const main = tiles.filter(t => !t.minor), minor = tiles.filter(t => t.minor);
    return (
      <div ref={boxRef} className="relative space-y-2.5">
        <div className="grid grid-cols-4 md:grid-cols-7 gap-1.5 sm:gap-2">
          {main.map(t => {
            const tint = {"--ic": t.c[0], "--ic-dark": t.c[1]};
            const active = openKey === t.key;
            return (
              <button key={t.key} type="button" onClick={e => toggle(t.key, e.currentTarget)} aria-expanded={active}
                aria-label={`${t.name}${t.value && typeof t.value === "string" ? ` : ${t.value}` : ""}`}
                className={`relative min-h-[86px] rounded-2xl border bg-surface p-1.5 sm:p-2 flex flex-col items-center justify-center gap-0.5 transition hover:border-brand ${active ? "border-brand ring-2 ring-brand/20" : "border-line"}`}>
                <span className="relative text-[20px] leading-none ic-tint" style={tint}>{t.icon}<AlertBadge level={t.level} /></span>
                {t.value !== null && <span className="font-title text-lg font-semibold leading-tight ic-tint whitespace-nowrap" style={tint}>{t.value}</span>}
                <span className="text-[11px] leading-tight text-muted text-center">{t.name}</span>
              </button>
            );
          })}
        </div>
        {minor.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {minor.map(t => (
              <button key={t.key} type="button" onClick={e => toggle(t.key, e.currentTarget)} aria-expanded={openKey === t.key}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-line text-xs font-semibold text-muted hover:text-ink hover:border-brand">
                <span aria-hidden="true">{t.icon}</span>{t.chip}
              </button>
            ))}
          </div>
        )}
        {bubble}
      </div>
    );
  }
  return (
    <div ref={boxRef} className="relative flex flex-wrap gap-x-1 gap-y-3">
      {tiles.map(t => {
        const tint = {"--ic": t.c[0], "--ic-dark": t.c[1]};
        const active = openKey === t.key;
        return (
          <button key={t.key} type="button" onClick={e => toggle(t.key, e.currentTarget)} aria-expanded={active}
            aria-label={`${t.name}${t.value && typeof t.value === "string" ? ` : ${t.value}` : ""}`}
            className="w-[64px] sm:w-[70px] flex flex-col items-center gap-0.5 focus:outline-none group">
            <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[28px] transition-transform group-active:scale-90 ic-tint ${active ? "bg-slate-100 dark:bg-white/10" : ""}`} style={tint}>
              {t.icon}
              <AlertBadge level={t.level} />
            </span>
            <span className="text-sm font-bold leading-tight mt-0.5 ic-tint whitespace-nowrap max-w-full truncate" style={tint}>{t.value !== null ? t.value : "\u00a0"}</span>
            <span className="text-[11px] leading-tight text-muted text-center w-full truncate">{t.name}</span>
          </button>
        );
      })}
      {bubble}
    </div>
  );
}

// V2.147.0 — Allergènes en icônes au trait (grille façon iOS). Coché = icône
// et nom en rouge sur fond rouge pâle + pastille « ! » (alerte visuelle rouge
// exigée pour les allergies) ; non coché = icône grise.
const ALLERGEN_ICON = {
  gluten: "🌾", lactose: "🥛", eggs: "🥚", nuts: "🌰", peanuts: "🥜", fish: "🐟", shellfish: "🦐",
  molluscs: "🐚", soy: "🫛", sesame: "🫓", mustard: "🌭", celery: "🥒", lupin: "🪻", sulphites: "🍷",
};
function AllergenTiles({selected = [], onToggle, isLocked}) {
  // V2.171.1 — Sur iPhone/iPad, l'infobulle (title) d'un bouton désactivé ne
  // s'affiche jamais : on écrit en clair pourquoi une allergie ne se retire pas.
  const anyLocked = !!isLocked && dataRef.allergens().some(({id}) => isLocked(selected.includes(id)));
  return (
    <div>
    {anyLocked && (
      <p className="text-xs text-sky-900 dark:text-sky-100 bg-sky-50 dark:bg-sky-950 border border-sky-300 dark:border-sky-700 rounded p-2 mb-2">
        🔒 Certaines allergies sont verrouillées : les modifier est réservé à un appareil administrateur du foyer
        (pour en ajouter un : sur l'appareil admin, Mon foyer → Foyer partagé → « 📱 Appareils » → « Rendre admin »).
      </p>
    )}
    <div className="flex flex-wrap gap-x-1 gap-y-2">
      {dataRef.allergens().map(({id: k, label: v}) => {
        const active = selected.includes(k);
        const locked = isLocked ? isLocked(active) : false;
        return (
          <button key={k} type="button" disabled={locked} aria-pressed={active}
            title={locked ? "Réservé à l'admin et aux co-admins du foyer" : v}
            aria-label={`${v}${active ? " : allergie cochée" : ""}`}
            onClick={() => onToggle(k, active)}
            className="w-[68px] flex flex-col items-center gap-1 focus:outline-none group disabled:cursor-not-allowed disabled:opacity-60">
            <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[26px] transition-transform group-active:scale-90 ${active
              ? "bg-red-100 dark:bg-red-900/60 text-red-600 dark:text-red-300 ring-1 ring-red-300 dark:ring-red-700"
              : "text-slate-400 dark:text-slate-500 group-hover:bg-slate-100 dark:group-hover:bg-white/5"}`}>
              {ALLERGEN_ICON[k] || "⚠"}
              {active && <AlertBadge level="over" />}
            </span>
            <span className={`text-[11px] leading-tight text-center w-full ${active ? "text-red-700 dark:text-red-300 font-semibold" : "text-slate-600 dark:text-slate-300"}`}>
              {v.replace(/\s*\(.*\)/, "")}
            </span>
          </button>
        );
      })}
    </div>
    </div>
  );
}

// V2.149.0 — Équipement en icônes au trait : coché = icône verte sur fond vert
// pâle + pastille ✓ ; non coché = icône grise.
const EQUIPMENT_ICON = {
  stove: "🔥", oven: "🎛", microwave: "📟", blender: "🧃", "stand-mixer": "🧁", grill: "🍖", bbq: "🪵",
  wok: "🥡", "pressure-cooker": "🎚", "multi-cooker": "🔌", "air-fryer": "🌀", steamer: "☁", "cast-iron": "🥘", bowl: "🥗",
};
function EquipmentTiles({selected = [], onToggle}) {
  return <IconToggleTiles items={dataRef.equipment().map(e => ({...e, icon: EQUIPMENT_ICON[e.id] || "🍳"}))}
    selected={selected} onToggle={onToggle} />;
}
// V2.157.0 — Curseur double « Pas noté → 5 » (bibliothèque). value = [lo, hi],
// 0 = pas encore notée. Deux <input range> superposés, seules les poignées
// captent le doigt (cf. .range-dual dans tailwind-input.css).
function RatingRangeSlider({value, onChange}) {
  const [lo, hi] = value;
  const lab = v => v === 0 ? "Pas noté" : `${v} ★`;
  const summary = lo === 0 && hi === 5 ? "Toutes" : lo === hi ? (lo === 0 ? "Pas encore notées" : `${lo} ★`) : `${lab(lo)} à ${lab(hi)}`;
  // Le centre des poignées (22 px) va de 11 px à largeur − 11 px.
  const pos = v => `calc(11px + ${v} * (100% - 22px) / 5)`;
  return (
    <div className="flex items-center gap-3">
      <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
        <span className="text-lg text-amber-500 dark:text-amber-400" aria-hidden="true">⭐</span>Note
      </span>
      <div className="w-52">
        <div className="range-dual">
          <div className="range-dual-track" />
          <div className="range-dual-fill" style={{left: pos(lo), right: `calc(11px + ${5 - hi} * (100% - 22px) / 5)`}} />
          <input type="range" min="0" max="5" step="1" value={lo} aria-label="Note minimale"
            onChange={e => onChange([Math.min(Number(e.target.value), hi), hi])} />
          <input type="range" min="0" max="5" step="1" value={hi} aria-label="Note maximale"
            onChange={e => onChange([lo, Math.max(Number(e.target.value), lo)])} />
        </div>
        <div className="relative h-3 text-[10px] leading-3 text-slate-500 dark:text-slate-400" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map(v => (
            <span key={v} className={`absolute whitespace-nowrap ${v === 0 ? "" : "-translate-x-1/2"}`}
              style={{left: v === 0 ? 0 : pos(v)}}>{v === 0 ? "Pas noté" : v}</span>
          ))}
        </div>
      </div>
      <span className={`whitespace-nowrap font-semibold ${lo === 0 && hi === 5 ? "text-slate-500 dark:text-slate-400" : "text-amber-700 dark:text-amber-300"}`}>{summary}</span>
    </div>
  );
}

// V2.151.0 — Bouton « i » autonome : ouvre une bulle d'explications au tap.
function InfoTip({title, children, className = ""}) {
  const {openKey, pos, boxRef, toggle} = useAnchoredBubble();
  return (
    <span ref={boxRef} className={`relative inline-block ${className}`}>
      <button type="button" onClick={e => toggle("info", e.currentTarget)} aria-label={`En savoir plus : ${title}`} aria-expanded={openKey === "info"}
        className="w-7 h-7 rounded-full text-lg leading-none text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700">ℹ</button>
      {openKey === "info" && (
        <AnchoredBubble pos={pos} label={title}>
          <div className="font-semibold text-sm text-slate-800 dark:text-slate-100 mb-1">{title}</div>
          <div className="leading-relaxed">{children}</div>
        </AnchoredBubble>
      )}
    </span>
  );
}

function CuisineTiles({selected, onToggle}) {
  return <IconToggleTiles max={3} selected={selected} onToggle={onToggle}
    items={dataRef.cuisines().filter(c => c.id !== "universel").map(c => ({id: c.id, label: c.label, icon: c.emoji}))} />;
}
// V2.150.0 — Grille d'icônes à cocher (équipement, cuisines). max = nombre
// maximal de cases cochées (les autres se grisent une fois le max atteint).
function IconToggleTiles({items, selected = [], onToggle, max, compact}) {
  const atMax = max ? selected.length >= max : false;
  return (
    <div className="flex flex-wrap gap-x-1 gap-y-2">
      {items.map(({id, label, icon}) => {
        const active = selected.includes(id);
        const disabled = !active && atMax;
        return (
          <button key={id} type="button" aria-pressed={active} aria-label={label} disabled={disabled}
            title={disabled ? `Maximum ${max} : désélectionnes-en une avant d'en ajouter une autre.` : label}
            onClick={() => onToggle(id, active)}
            className={`${compact ? "w-[62px]" : "w-[72px]"} flex flex-col items-center gap-1 focus:outline-none group disabled:opacity-40 disabled:cursor-not-allowed`}>
            <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[26px] transition-transform group-active:scale-90 ${active
              ? (window.__V3_UI ? "bg-brand-soft text-brand ring-1 ring-brand/40" : "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-300 dark:ring-emerald-700")
              : "text-slate-400 dark:text-slate-500 group-hover:bg-slate-100 dark:group-hover:bg-white/5"}`}>
              {icon}
              {active && <span className={`absolute -top-1 -right-1 w-[18px] h-[18px] rounded-full ${window.__V3_UI ? "bg-brand text-brand-on" : "bg-emerald-500 text-white"} text-[10px] font-bold leading-[14px] text-center border-2 border-white dark:border-slate-800`}>✓</span>}
            </span>
            <span className={`text-[11px] leading-tight text-center w-full ${active ? (window.__V3_UI ? "text-brand font-semibold" : "text-emerald-800 dark:text-emerald-200 font-semibold") : "text-slate-600 dark:text-slate-300"}`}>
              {label.replace(/\s*\(.*\)/, "")}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// V2.154.0 — Fiche membre épurée : Allergies / Évite / Aime en icônes avec
// compteur ; un tap ouvre l'éditeur correspondant (un seul à la fois).
function MemberPrefsTiles({name, counts, profile, startOpen, allergies, excl, likes, info,
    profileIcon = "✏", profileLabel = "Profil", panelTitles = {}}) {
  const [open, setOpen] = useState(startOpen || null);
  const tiles = [
    {key: "profile", icon: profileIcon, label: profileLabel, c: ["#475569", "#cbd5e1"], n: null, body: profile},
    {key: "allergies", icon: "⚠", label: "Allergies", c: ["#dc2626", "#f87171"], n: counts.allergies, body: allergies},
    {key: "excl", icon: "🚫", label: "Évite", c: ["#b45309", "#fcd34d"], n: counts.excl, body: excl},
    {key: "likes", icon: "❤", label: "Aime", c: ["#e11d48", "#fb7185"], n: counts.likes, body: likes},
  ].filter(t => t.body !== undefined);
  const cur = tiles.find(t => t.key === open);
  return (
    <div>
      <div className="flex items-start gap-1">
        {tiles.map(t => {
          const tint = {"--ic": t.c[0], "--ic-dark": t.c[1]};
          const active = open === t.key;
          return (
            <button key={t.key} type="button" onClick={() => setOpen(active ? null : t.key)} aria-expanded={active}
              aria-label={t.n === null ? `${t.label} : ${name}` : `${t.label} : ${t.n}`}
              className="w-[68px] flex flex-col items-center gap-0.5 focus:outline-none group">
              <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[26px] transition-transform group-active:scale-90 ic-tint ${active ? "bg-slate-100 dark:bg-white/10" : ""}`} style={tint}>
                {t.icon}
              </span>
              <span className="text-sm font-bold leading-tight ic-tint" style={tint}>{t.n === null ? "\u00a0" : t.n}</span>
              <span className="text-[11px] leading-tight text-slate-600 dark:text-slate-300">{t.label}</span>
            </button>
          );
        })}
        <InfoTip title={`Préférences de ${name}`} className="ml-auto">
          {info || <>
          <p><strong>Profil</strong> : prénom, année de naissance, sexe et profil santé (il fixe le seuil de charge glycémique ; pour le foyer, le profil le plus contraignant gagne).</p>
          <p className="mt-2"><strong>Allergies</strong> : aucune recette contenant l'allergène (ou ses traces) n'est proposée. Une confirmation est demandée à l'ajout.</p>
          <p className="mt-2"><strong>Évite</strong> : ingrédients que ce membre préfère éviter par goût. Une recette n'est écartée que si <strong>tous les membres présents</strong> au repas évitent l'ingrédient.</p>
          <p className="mt-2"><strong>Aime</strong> : jusqu'à 10 ingrédients favoris. Les recettes qui en contiennent reviennent un peu plus souvent (au plus ~1 repas sur 3), sans jamais passer devant les allergies, les exclusions ni les repères nutritionnels.</p>
          </>}
        </InfoTip>
      </div>
      {cur && (
        <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-sm">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
            {panelTitles[cur.key] ? panelTitles[cur.key] : cur.key === "profile" ? `Profil de ${name}` : cur.key === "allergies" ? `Allergies / intolérances de ${name}` : cur.key === "excl" ? `Ce que ${name} évite` : `Ce que ${name} aime`}
          </p>
          {cur.body}
        </div>
      )}
    </div>
  );
}

function NutritionBanner({currentMenu, profile}) {
  // V2.141.0 — Grille d'icônes façon iOS : un tap ouvre une bulle de détail.
  const {openKey, pos, boxRef, toggle: toggleBubble} = useAnchoredBubble();
  const {totals, thresholds, totalEq} = computeWeeklyNutritionTotals(currentMenu, profile);
  if (!totalEq || totalEq <= 0) return null;
  // V2.73.1 — Affichage de TOUS les axes (HedgeX, 2026-05-08), même quand
  // c'est OK (vert), pour visibilité totale. Comparaison sur valeurs ARRONDIES
  // (cohérent avec l'affichage : "44/44" doit afficher warning, pas over,
  // même si la valeur interne est 44.2 et qu'elle s'arrondit à 44).
  // Niveaux :
  //   ok       (vert)  : MAX ≤ 85% threshold OR MIN ≥ threshold OR charc = 0
  //   warning  (ambre) : MAX 85-100% threshold OR MIN partiel OR charc > 0
  //   over     (rouge) : MAX > threshold OR MIN nul (loin du seuil)
  const eggsR = Math.round(totals.eggs);
  const redR = Math.round(totals.redMeatGrams);
  const charcR = Math.round(totals.charcuterieGrams);
  const eggsMaxR = Math.round(thresholds.eggsMax);
  const redMaxR = Math.round(thresholds.redMeatMax);
  const charcMaxR = Math.round(thresholds.charcuterieMax);
  const items = [];
  // Œufs (max)
  items.push((() => {
    const lvl = eggsR > eggsMaxR ? "over"
              : eggsR > eggsMaxR * 0.85 ? "warning"
              : "ok";
    return {key: "eggs", level: lvl, icon: "🥚",
      label: `Œufs : ${eggsR} / ${eggsMaxR}`,
      detail: lvl === "ok" ? `Sous le repère PNNS 10 / pers / sem (foyer ≤ ${eggsMaxR}).`
            : lvl === "warning" ? `Approche du repère PNNS 10 / pers / sem (foyer ≤ ${eggsMaxR}).`
            : `Au-dessus du repère PNNS ≤ 10 / pers / sem (foyer ≤ ${eggsMaxR}).`};
  })());
  // Viande rouge
  const redFmt = redR >= 1000 ? `${(redR/1000).toFixed(1)} kg` : `${redR} g`;
  const redMaxFmt = redMaxR >= 1000 ? `${(redMaxR/1000).toFixed(1)} kg` : `${redMaxR} g`;
  items.push((() => {
    const lvl = redR > redMaxR ? "over"
              : redR > redMaxR * 0.85 ? "warning"
              : "ok";
    return {key: "red", level: lvl, icon: "🥩",
      label: `Viande rouge : ${redFmt} / ${redMaxFmt}`,
      detail: lvl === "ok" ? `Sous le repère WCRF/AICR 500 g cuit / pers / sem.`
            : lvl === "warning" ? `Approche du repère WCRF/AICR 500 g / pers / sem (foyer ≤ ${redMaxFmt}).`
            : `Au-dessus du repère WCRF/AICR. Risque colorectal au-delà.`};
  })());
  // Charcuterie (CIRC groupe 1 : idéal = 0)
  items.push((() => {
    const lvl = charcR > charcMaxR ? "over"
              : charcR > 0 ? "warning"
              : "ok";
    return {key: "charc", level: lvl, icon: "🥓",
      label: `Charcuterie : ${charcR} g / ${charcMaxR}`,
      detail: lvl === "ok" ? `Aucune charcuterie cette semaine ✓ (CIRC/OMS recommande de limiter fortement).`
            : lvl === "warning" ? `Présence détectée. Le CIRC/OMS classe les viandes transformées en groupe 1 cancérogène certain — à limiter fortement.`
            : `Au-dessus du repère soft ≤ ${charcMaxR} g foyer. CIRC/OMS recommande de limiter fortement.`};
  })());
  // Poisson total (min 2)
  items.push((() => {
    const v = totals.fishPortions, t = thresholds.fishMin;
    const lvl = v >= t ? "ok" : v >= 1 ? "warning" : "over";
    return {key: "fish", level: lvl, icon: "🐟",
      label: `Poisson : ${v} / ${t} portions`,
      detail: lvl === "ok" ? `Repère EFSA ≥ 2 portions / sem atteint ✓ (dont ${totals.fishOilyPortions} gras).`
            : lvl === "warning" ? `Repère EFSA ≥ 2 portions / sem (foyer). 1 portion sur 2 atteinte. Actuellement gras : ${totals.fishOilyPortions}.`
            : `Aucune portion de poisson cette semaine. Repère EFSA ≥ 2 portions / sem (dont 1 grasse).`};
  })());
  // Poisson gras (min 1)
  items.push((() => {
    const v = totals.fishOilyPortions, t = thresholds.fishOilyMin;
    const lvl = v >= t ? "ok" : "warning";
    return {key: "fishOily", level: lvl, icon: "🐠",
      label: `Poisson gras : ${v} / ${t} portion`,
      detail: lvl === "ok" ? `Repère EFSA ≥ 1 portion grasse / sem atteint ✓.`
            : `Repère EFSA ≥ 1 portion grasse / sem (saumon, sardine, maquereau, hareng, anchois, truite, thon).`};
  })());
  // Légumineuses (min 2)
  items.push((() => {
    const v = totals.legumePortions, t = thresholds.legumeMin;
    const lvl = v >= t ? "ok" : v >= 1 ? "warning" : "over";
    return {key: "legume", level: lvl, icon: "🫘",
      label: `Légumineuses : ${v} / ${t} portions`,
      detail: lvl === "ok" ? `Repère PNNS ≥ 2 portions / sem atteint ✓.`
            : lvl === "warning" ? `1 portion / 2 visées. Repère PNNS ≥ 2 portions / sem (lentilles, pois chiches, haricots secs, fèves, soja, tofu, edamame).`
            : `Aucune portion de légumineuses cette semaine. Repère PNNS ≥ 2 portions / sem.`};
  })());
  // V2.99.37 (#75 L3a) — Sucres ajoutés (idéal OMS 5 % AET = 25 g/j/adulte ;
  // limite stricte 10 % AET = 50 g/j/adulte ; pondéré par foyer).
  items.push((() => {
    const v = Math.round(totals.addedSugarsGrams);
    const target = Math.round(thresholds.addedSugarsTarget);
    const max = Math.round(thresholds.addedSugarsMax);
    const lvl = v <= target ? "ok"
              : v <= max ? "warning"
              : "over";
    const perDay = totalEquivalents(profile) > 0 ? Math.round(v / 7 / totalEquivalents(profile)) : 0;
    return {key: "addedSugars", level: lvl, icon: "🍬",
      label: `Sucres ajoutés : ${v} g / ${target} g (idéal)`,
      detail: lvl === "ok" ? `Sous l'idéal OMS < 5 % AET (~25 g/j/adulte). ${perDay} g/jour/adulte moyen.`
            : lvl === "warning" ? `Entre l'idéal (${target} g) et la limite stricte OMS (${max} g, < 10 % AET). ${perDay} g/jour/adulte moyen — réduire desserts/sirops/miel.`
            : `Au-dessus de la limite stricte OMS < 10 % AET. ${perDay} g/jour/adulte moyen. Risque insulinique et caries — privilégier fruits frais aux sucres ajoutés.`};
  })());
  // V2.99.38 (#75 L3b) — Sel (PNNS idéal 3 g/j/adulte ; OMS limite 5 g/j).
  // V2.99.40 — Message contextualisé : moyenne France ANSES 9-10 g/j adulte
  // (87 % de la population dépasse OMS 5 g/j). Donc dépasser 3 g/j est
  // "normal au regard de la moyenne" mais visons mieux.
  items.push((() => {
    const v = Math.round(totals.saltGrams * 10) / 10;
    const target = Math.round(thresholds.saltTarget * 10) / 10;
    const max = Math.round(thresholds.saltMax * 10) / 10;
    const lvl = v <= target ? "ok"
              : v <= max ? "warning"
              : "over";
    const perDay = totalEquivalents(profile) > 0 ? (v / 7 / totalEquivalents(profile)).toFixed(1) : "0";
    return {key: "salt", level: lvl, icon: "🧂",
      label: `Sel : ${v} g / ${target} g (idéal)`,
      detail: lvl === "ok" ? `Sous l'idéal PNNS ≤ 3 g/j/adulte (${perDay} g/j adulte moyen). Excellent — moyenne FR : 9-10 g/j.`
            : lvl === "warning" ? `${perDay} g/j/adulte. Sous la limite OMS (${max/7/(totalEquivalents(profile)||1)} g/j) mais au-dessus de l'idéal PNNS (3 g/j). Moyenne FR : 9-10 g/j, donc tu fais déjà mieux. Pour viser PNNS idéal : réduire sauces salées (soja, miso), charcuteries, fromages affinés.`
            : `${perDay} g/j/adulte — au-dessus de la limite OMS 5 g/j. Risque HTA et cardiovasculaire — privilégier herbes/épices à la place du sel, limiter charcuteries et fromages affinés. (À titre indicatif, la moyenne française est à 9-10 g/j, donc ce score reste meilleur que la majorité.)`};
  })());
  // V2.82.1 (#17) — Macros (protéines / lipides / glucides) moyennes quotidiennes.
  // Cibles OMS/EFSA pondérées par adultEquivalent foyer.
  const macros = computeWeeklyMacros(currentMenu, profile);
  if (macros) {
    // Protéines : cible 0.83 g/kg/j (adulte standard ~70 kg = 58 g). Tier :
    //   ok       : ≥ 90 % cible
    //   warning  : 70-90 % OU > 130 % (excès)
    //   over     : < 70 % (carence) OU > 150 % (très excès, risque rein)
    items.push((() => {
      const v = macros.avgDayProtein, t = macros.targets.protein;
      const pct = t > 0 ? v / t * 100 : 100;
      const lvl = (pct >= 90 && pct <= 130) ? "ok"
                : (pct >= 70 && pct <= 150) ? "warning"
                : "over";
      // V2.99.15 — Messages contextualisés foyer sportif. La cible protéique
      // est déjà calculée par proteinRatioForProfile (1.3-1.8 g/kg/j pour
      // sportifs vs 0.83 sédentaire) mais les messages génériques de carence
      // sous-estimaient l'enjeu pour les sportifs (perte de masse musculaire,
      // récupération dégradée). On personnalise.
      const athlete = isAthleteHousehold(profile);
      const sourceLabel = athlete ? `cible sportive ${t} g/j (ratio profil)`
                                  : `OMS 0.83 g/kg/j, foyer ${t} g/j`;
      return {key: "macroP", level: lvl, icon: "💪",
        label: `Protéines : ${v} / ${t} g·j`,
        detail: lvl === "ok" ? `Cible atteinte ✓ (${sourceLabel}).`
              : pct < 70 ? (athlete
                  ? `Carence critique pour sportif (${Math.round(pct)} % cible). Perte de masse musculaire et récupération dégradée à court terme. Booster systématiquement chaque repas : œufs au petit-déj, viande/poisson/légumineuses au déjeuner ET dîner, yaourt grec / oléagineux en collation.`
                  : `Carence protéique (< 70 % cible). Risque musculaire à terme.`)
              : pct > 150 ? `Excès (> 150 % cible). Modérer la viande / poisson, surveiller la fonction rénale.`
              : pct < 90 ? (athlete
                  ? `Sous-couverture sportive (${Math.round(pct)} % cible). Renforcer : œufs / yaourt grec au petit-déj, oléagineux en snack, poisson gras 2×/sem, légumineuses 2-3×/sem.`
                  : `Sous-couverture (${Math.round(pct)} % cible). Ajouter légumineuses, œufs, poisson.`)
              : `Au-delà de la cible (${Math.round(pct)} %). Acceptable ponctuellement.`};
    })());
    // Lipides : cible 20-35 % AET (OMS). Atwater : 1g L = 9 kcal.
    items.push((() => {
      const pct = macros.fatPctAet;
      const lvl = (pct >= 20 && pct <= 35) ? "ok"
                : (pct >= 15 && pct <= 40) ? "warning"
                : "over";
      return {key: "macroF", level: lvl, icon: "🥑",
        label: `Lipides : ${macros.avgDayFat} g·j · ${pct}% AET`,
        detail: lvl === "ok" ? `Cible OMS 20-35 % AET atteinte ✓.`
              : pct < 15 ? `Apport lipidique trop bas (< 15 % AET). Risque carence vitamines liposolubles (A, D, E, K) et oméga-3.`
              : pct > 40 ? `Apport lipidique élevé (> 40 % AET). Vérifier les acides gras saturés (issue #75 V3).`
              : `Hors cible OMS 20-35 % AET (${pct} %). À surveiller sur la durée.`};
    })());
    // Glucides : cible 45-55 % AET (OMS).
    items.push((() => {
      const pct = macros.carbsPctAet;
      const lvl = (pct >= 45 && pct <= 55) ? "ok"
                : (pct >= 40 && pct <= 60) ? "warning"
                : "over";
      return {key: "macroC", level: lvl, icon: "🌾",
        label: `Glucides : ${macros.avgDayCarbs} g·j · ${pct}% AET`,
        detail: lvl === "ok" ? `Cible OMS 45-55 % AET atteinte ✓.`
              : pct < 40 ? `Apport glucidique bas (< 40 % AET). Régime hypoglucidique — surveille l'énergie / cétose si non voulu.`
              : pct > 60 ? `Apport glucidique élevé (> 60 % AET). Privilégier IG bas et fibres.`
              : `Hors cible OMS 45-55 % AET (${pct} %). Acceptable si IG bas dominant.`};
    })());
  }
  // Tri : over > warning > ok
  const order = {over: 0, warning: 1, ok: 2};
  items.sort((a, b) => order[a.level] - order[b.level]);
  // Fond d'icône par repère (dégradé doux, façon icône d'app iOS / macOS).
  const TILE_BG = {
    macroC: ["#fef9c3", "#fde047", "#a16207"], salt: ["#f1f5f9", "#cbd5e1", "#475569"], macroF: ["#ecfccb", "#bef264", "#4d7c0f"],
    eggs: ["#fef3c7", "#fcd34d", "#b45309"], red: ["#fee2e2", "#fca5a5", "#b91c1c"], charc: ["#fce7f3", "#f9a8d4", "#be185d"],
    fish: ["#e0f2fe", "#7dd3fc", "#0369a1"], fishOily: ["#ccfbf1", "#5eead4", "#0f766e"], legume: ["#f5e6d3", "#d6b48c", "#78350f"],
    addedSugars: ["#fae8ff", "#f0abfc", "#a21caf"], macroP: ["#ede9fe", "#c4b5fd", "#6d28d9"],
  };
  const LEVEL = BUBBLE_LEVEL;
  const SHORT = {red: "Viande", addedSugars: "Sucres"}; // nom court sous l'icône (complet dans la bulle)
  const split = label => { const i = label.indexOf(" : "); return i < 0 ? [label, ""] : [label.slice(0, i), label.slice(i + 3)]; };
  const alerts = items.filter(it => it.level !== "ok").length;
  const sources = {key: "sources", icon: "📚",
    detail: `OMS, EFSA, ANSES/PNNS, WCRF/AICR. Repères calculés pour le foyer (${totalEq.toFixed(1)} adultes équivalents). Repas pris à l'extérieur exclus. Macros calculés depuis les ingrédients (Atwater, précision Ciqual ±10-15 %).`};
  const openItem = openKey === "sources" ? sources : items.find(it => it.key === openKey);
  const openParts = openItem && openItem.key !== "sources" ? split(openItem.label) : null;
  return (
    <section ref={boxRef} className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-3 no-print">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Repères nutritionnels</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {alerts === 0 ? "· tout est dans les repères" : `· ${alerts} à surveiller`}
        </span>
        <button type="button" onClick={e => toggleBubble("sources", e.currentTarget)}
          aria-label="Sources des repères" aria-expanded={openKey === "sources"}
          className="ml-auto w-7 h-7 rounded-full text-lg leading-none text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700">ℹ</button>
      </div>
      <div className="flex flex-wrap gap-x-1 gap-y-3">
        {items.map(it => {
          const [name, value] = split(it.label);
          const [, c2, fgc] = TILE_BG[it.key] || ["#f1f5f9", "#cbd5e1", "#475569"];
          const active = openKey === it.key;
          return (
            <button key={it.key} type="button" onClick={e => toggleBubble(it.key, e.currentTarget)}
              aria-label={`${name} : ${value} — ${LEVEL[it.level].txt}`} aria-expanded={active}
              className="w-[74px] flex flex-col items-center gap-1 focus:outline-none group">
              <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[30px] transition-transform group-active:scale-90 ic-tint ${active ? "bg-slate-100 dark:bg-white/10" : ""}`}
                style={{"--ic": fgc, "--ic-dark": c2}}>
                {it.icon}
                <AlertBadge level={it.level} />
              </span>
              <span className="text-[11px] leading-tight text-slate-700 dark:text-slate-200 text-center w-full truncate">{SHORT[it.key] || name}</span>
            </button>
          );
        })}
      </div>
      {openItem && (
        <AnchoredBubble pos={pos} label={openParts ? openParts[0] : "Sources"}>
          <BubbleHeader icon={openItem.icon} title={openParts ? openParts[0] : "Sources"}
            value={openParts ? openParts[1] : null} level={openParts ? openItem.level : null} />
          <p className="mt-2 leading-relaxed">{openItem.detail}</p>
        </AnchoredBubble>
      )}
    </section>
  );
}

function LeftoverSuggestions({state, currentMenu, currentWeek, profile, replaceSlot, toggleLock, onSelectRecipe}) {
  const [ignored, setIgnored] = useState(() => new Set());

  const enabled = profile.leftoverSuggestionsEnabled !== false; // default ON

  const suggestions = useMemo(() => {
    if (!enabled) return [];

    const season = getSeason(currentWeek);
    const allergies = effectiveAllergies(profile, null);
    const exclusions = effectiveExclusions(profile, null);

    const baseFilter = (type) => RECIPES.filter(r =>
      r.type === type &&
      matchesSeason(r, season, profile) &&
      !recipeHasAllergen(r, allergies) &&
      !recipeHasExcluded(r, exclusions) &&
      recipeRespectsEquipment(r, effectiveEquipment(profile)) &&
      recipeRespectsTime(r, effectiveMaxPrep(profile, null)) &&
      recipeRespectsSkill(r, profile.skillLevel) &&
      getEffectiveRating(state.ratings, r.id, profile) >= 3
    );

    // Recettes déjà utilisées cette semaine (à éviter en swap)
    const usedThisWeek = new Set();
    DAYS.forEach(d => {
      ["lunch","dinner"].forEach(m => {
        const id = currentMenu[d]?.[m];
        if (id) usedThisWeek.add(id);
      });
    });

    const found = [];
    DAYS.forEach((srcDay, srcIdx) => {
      ["lunch","dinner"].forEach(srcMeal => {
        const srcId = currentMenu[srcDay]?.[srcMeal];
        if (!srcId) return;
        const srcRecipe = RECIPES.find(x => x.id === srcId);
        if (!srcRecipe || !Array.isArray(srcRecipe.producesLeftovers)) return;

        srcRecipe.producesLeftovers.forEach(term => {
          // Pour chaque jour J+1 et J+2 dans la même semaine
          for (let offset = 1; offset <= 2; offset++) {
            const tgtIdx = srcIdx + offset;
            if (tgtIdx >= 7) break;
            const tgtDay = DAYS[tgtIdx];
            ["lunch","dinner"].forEach(tgtMeal => {
              const currentId = currentMenu[tgtDay]?.[tgtMeal];
              const currentRecipe = currentId ? RECIPES.find(x => x.id === currentId) : null;
              // Si le slot cible utilise déjà ce terme, déjà optimisé — skip
              if (currentRecipe && Array.isArray(currentRecipe.usesLeftovers) && currentRecipe.usesLeftovers.includes(term)) return;

              // Candidats : recettes qui usesLeftovers ce term, non utilisées cette semaine
              const candidates = baseFilter(tgtMeal).filter(r =>
                Array.isArray(r.usesLeftovers) && r.usesLeftovers.includes(term) &&
                !usedThisWeek.has(r.id) &&
                r.id !== currentId
              );
              if (candidates.length === 0) return;
              const suggested = candidates[0];

              const sugKey = `${srcDay}_${srcMeal}_${tgtDay}_${tgtMeal}_${term}`;
              if (ignored.has(sugKey)) return;

              found.push({
                key: sugKey,
                srcDay, srcMeal, srcRecipe,
                tgtDay, tgtMeal, currentRecipe, suggested,
                term,
              });
            });
          }
        });
      });
    });

    // Limite à 3 suggestions max pour éviter saturation utilisateur
    return found.slice(0, 3);
  }, [enabled, currentMenu, currentWeek, profile, state.ratings, ignored]);

  if (!enabled || suggestions.length === 0) return null;

  const dayLabel = (d) => d.charAt(0).toUpperCase() + d.slice(1);
  const mealLabel = (m) => m === "lunch" ? "midi" : "soir";

  return (
    <details open className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg p-4 group">
      <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-amber-900 dark:text-amber-100">
        <span className="text-lg">♻</span>
        <span>{suggestions.length} suggestion{suggestions.length > 1 ? "s" : ""} de réutilisation des restes</span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 group-open:hidden">▼ Voir</span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 hidden group-open:inline">▲ Replier</span>
      </summary>
      <ul className="mt-3 space-y-3 text-sm">
        {suggestions.map(s => (
          <li key={s.key} className="border-t border-amber-200 dark:border-amber-800 pt-2">
            <p className="text-slate-800 dark:text-slate-100">
              <strong>{dayLabel(s.srcDay)} {mealLabel(s.srcMeal)}</strong>
              {" "}({s.srcRecipe.name}) produira typiquement du <em>{s.term}</em>.
            </p>
            <p className="text-slate-700 dark:text-slate-200 mt-1">
              → <strong>{dayLabel(s.tgtDay)} {mealLabel(s.tgtMeal)}</strong>,
              {" "}remplacer
              {" "}{s.currentRecipe ? <em>« {s.currentRecipe.name} »</em> : <em>(repas vide)</em>}
              {" "}par
              {" "}<button onClick={() => onSelectRecipe(s.suggested.id)} className="font-semibold text-emerald-800 dark:text-emerald-300 hover:underline">« {s.suggested.name} »</button>
              {" "}?
            </p>
            <div className="mt-2 flex gap-2">
              <button onClick={() => {
                  // V2.50.1 — Apply : remplace le slot ET le verrouille
                  // pour éviter qu'une régénération suivante l'écrase.
                  // L'utilisateur peut déverrouiller manuellement si besoin.
                  replaceSlot(s.tgtDay, s.tgtMeal, s.suggested.id);
                  const wasLocked = currentMenu[s.tgtDay]?.locked?.[s.tgtMeal];
                  if (!wasLocked) toggleLock(s.tgtDay, s.tgtMeal);
                }}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-medium">
                ✓ Appliquer & verrouiller
              </button>
              <button onClick={() => setIgnored(prev => new Set([...prev, s.key]))}
                className="px-3 py-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded text-xs">
                Ignorer
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-amber-700 dark:text-amber-300 italic">
        Les suggestions sont basées sur les recettes taguées <code>producesLeftovers</code> / <code>usesLeftovers</code>. Désactivable dans Paramètres.
      </p>
    </details>
  );
}

// ===========================================================================
// V2.48.0 (issue #12 Phase 2) — Page "Préparation [Jour]" pour le mode
// batch cooking. Affichée quand le mode batch est actif pour la semaine
// courante. Liste les recettes batch-friendly du planning, triées par
// temps de cuisson décroissant (pour cuisson longue → préparation des
// autres en parallèle), avec les étapes de chaque recette en to-do
// (checkbox locale, non persistée). Estimation temps total avec
// chevauchement simple (longestCook + 70% du total prep).
// ===========================================================================
function BatchPreparation({currentMenu, profile, currentWeek, onSelectRecipe}) {
  const [done, setDone] = useState(() => new Set());
  const toggleStep = (key) => setDone(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Récupère toutes les recettes lunch+dinner batch-friendly du planning
  const batchRecipes = [];
  DAYS.forEach((day, i) => {
    ["lunch","dinner"].forEach(meal => {
      const id = currentMenu[day]?.[meal];
      if (!id) return;
      const r = RECIPES.find(x => x.id === id);
      if (!r) return;
      if (!(r.tags || []).includes("batch-friendly")) return;
      batchRecipes.push({...r, _day: day, _meal: meal, _dayIdx: i});
    });
  });

  // Date de la session : trouve dans la fenêtre [currentWeek, +6] le jour
  // qui correspond à profile.batchCookingDay (JS getDay).
  const batchDay = profile.batchCookingDay ?? 2;
  let batchDate = null;
  for (let i = 0; i < 7; i++) {
    const d = addDays(currentWeek, i);
    if (d.getDay() === batchDay) { batchDate = d; break; }
  }
  const dayLabel = SHOPPING_DAY_LABELS[batchDay];

  // Estimation temps total : on prend la cuisson la plus longue (qui occupe
  // le four/cocotte) + 70% du total prep restant (chevauchement partiel
  // pendant les cuissons). Heuristique simple, sous-estime un peu si peu
  // de cuissons longues.
  const sortedByCook = [...batchRecipes].sort((a, b) => (b.cook || 0) - (a.cook || 0));
  const longestCook = sortedByCook[0]?.cook || 0;
  const totalPrep = batchRecipes.reduce((s, r) => s + (r.prep || 0), 0);
  const estimatedMin = Math.round(longestCook + totalPrep * 0.7);

  if (batchRecipes.length === 0) {
    return (
      <div className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg p-4">
        <p className="text-sm text-amber-900 dark:text-amber-100">
          🍱 <strong>Mode batch actif</strong> — mais aucune recette batch-friendly trouvée dans le planning.
          {" "}Régénère le menu de la semaine pour appliquer le mode batch (cible : ≥{profile.batchCookingTarget ?? 5}/7 jours).
        </p>
      </div>
    );
  }

  return (
    <details className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg p-4 group">
      <summary className="cursor-pointer flex flex-wrap items-center gap-2 font-semibold text-amber-900 dark:text-amber-100">
        <span className="text-lg">🍱</span>
        <span>Session de préparation</span>
        {batchDate && (
          <span className="font-normal text-sm">
            — {dayLabel} {formatShort(batchDate)}
          </span>
        )}
        <span className="font-normal text-sm">
          · {batchRecipes.length} recette{batchRecipes.length > 1 ? "s" : ""}
        </span>
        <span className="font-normal text-sm">
          · ≈ {estimatedMin} min
        </span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 group-open:hidden">▼ Voir la to-do</span>
        <span className="ml-auto text-xs text-amber-700 dark:text-amber-300 hidden group-open:inline">▲ Replier</span>
      </summary>

      <div className="mt-3 space-y-3 text-sm">
        <p className="text-xs text-amber-800 dark:text-amber-200 italic">
          Ordre conseillé : commence par les recettes à cuisson longue. Pendant qu'elles cuisent, prépare les ingrédients des suivantes (mise en place). Coche chaque étape au fur et à mesure (avancement non sauvegardé : utile en session, pas après refresh).
        </p>

        <ol className="space-y-4">
          {sortedByCook.map((r, idx) => {
            const total = (r.prep || 0) + (r.cook || 0);
            return (
              <li key={r.id + "_" + r._day + "_" + r._meal} className="border-t border-amber-200 dark:border-amber-800 pt-3">
                <div className="flex flex-wrap items-baseline gap-2 mb-1">
                  <span className="font-bold text-amber-900 dark:text-amber-100">
                    {idx + 1}.
                  </span>
                  <button
                    onClick={() => onSelectRecipe(r.id, {day: r._day, meal: r._meal})}
                    className="text-left font-semibold text-emerald-800 dark:text-emerald-200 hover:underline">
                    {r.name}
                  </button>
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    ⏱ prep {r.prep || 0}′ · cuisson {r.cook || 0}′ · total {total}′
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto">
                    → {r._day} {r._meal === "lunch" ? "🍴 déj" : "🌙 dîner"}
                  </span>
                </div>
                <ul className="space-y-1 ml-4">
                  {(r.steps || []).map((step, stepIdx) => {
                    const key = `${r.id}_${r._day}_${r._meal}_${stepIdx}`;
                    const isDone = done.has(key);
                    return (
                      <li key={stepIdx} className="flex items-start gap-2">
                        <input type="checkbox"
                          checked={isDone}
                          onChange={() => toggleStep(key)}
                          className="mt-0.5 flex-shrink-0" />
                        <span className={isDone
                          ? "text-slate-400 dark:text-slate-500 line-through"
                          : "text-slate-700 dark:text-slate-200"}>
                          {step}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>

        <div className="border-t border-amber-300 dark:border-amber-700 pt-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          <p><strong>📦 Conservation :</strong> 3-4 jours au frigo dans des boîtes hermétiques. Étiquette chaque boîte avec le nom de la recette et la date.</p>
          <p><strong>🔥 Réchauffage :</strong> doucement à la poêle (feu doux, couvert) ou micro-ondes 50 % puissance. Évite les chocs thermiques (= goût altéré + bactéries).</p>
          <p><strong>❄ Congélation :</strong> les mijotés, soupes et chilis se congèlent bien (3 mois max). Évite les recettes à base de salade verte ou de poisson cru.</p>
        </div>
      </div>
    </details>
  );
}

// V2.143.0 — Recettes éligibles en grille d'icônes façon iOS (même style que
// les Repères nutritionnels) : un tap sur un type de repas ouvre une bulle.
function PoolDiagnostic({profile, currentWeek}) {
  const pool = useMemo(() => computePoolSizes(profile, currentWeek), [profile, currentWeek]);
  const {openKey, pos, boxRef, toggle} = useAnchoredBubble();
  const filtersHint = "Pour élargir le choix : retire des allergies ou exclusions, ajoute de l'équipement, ou augmente le temps de préparation maximum dans les réglages du foyer.";
  const meals = [
    {key: "breakfast", icon: "☀", name: "Petits-déj", full: "Petits-déjeuners", min: 3, colors: ["#fef9c3", "#fde68a", "#b45309"]},
    {key: "lunch", icon: "🥗", name: "Déjeuners", full: "Déjeuners", min: 7, colors: ["#dcfce7", "#86efac", "#15803d"], rotation: true},
    {key: "dinner", icon: "🌙", name: "Dîners", full: "Dîners", min: 7, colors: ["#e0e7ff", "#a5b4fc", "#4338ca"], rotation: true},
    {key: "dessert", icon: "🍰", name: "Desserts", full: "Desserts", min: 5, colors: ["#fce7f3", "#f9a8d4", "#be185d"]},
    ...(profile.snackEnabled ? [{key: "snack", icon: "🍪", name: "Goûters", full: "Goûters", min: 4, colors: ["#ffedd5", "#fdba74", "#c2410c"]}] : []),
  ].map(m => {
    const n = pool[m.key];
    const level = n < m.min ? "over" : (m.rotation && n < ROTATION_TARGET_RECENT) ? "warning" : "ok";
    const detail = level === "over"
      ? `Moins de ${m.min} recettes possibles : certaines se répéteront dans la semaine. ${filtersHint}`
      : level === "warning"
      ? `Pour ne jamais revoir la même recette pendant 2 semaines, il en faudrait ${ROTATION_TARGET_RECENT}. Le menu reprendra d'abord celles servies il y a le plus longtemps.`
      : `Assez de choix pour varier les menus (minimum conseillé : ${m.min}).`;
    return {...m, n, level, detail};
  });
  const alerts = meals.filter(m => m.level !== "ok").length;
  const open = meals.find(m => m.key === openKey);
  return (
    <section ref={boxRef} className="relative bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-3 no-print">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">Recettes éligibles</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          · {SEASON_FR[pool.season]}{alerts > 0 ? ` · ${alerts} à surveiller` : ""}
        </span>
        <button type="button" onClick={e => toggle("info", e.currentTarget)}
          aria-label="Qu'est-ce que les recettes éligibles ?" aria-expanded={openKey === "info"}
          className="ml-auto w-7 h-7 rounded-full text-lg leading-none text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700">ℹ</button>
      </div>
      <div className="flex flex-wrap gap-x-1 gap-y-3">
        {meals.map(m => (
          <button key={m.key} type="button" onClick={e => toggle(m.key, e.currentTarget)}
            aria-label={`${m.full} : ${m.n} recettes — ${BUBBLE_LEVEL[m.level].txt}`} aria-expanded={openKey === m.key}
            className="w-[74px] flex flex-col items-center gap-0.5 focus:outline-none group">
            <span className={`relative w-11 h-11 rounded-xl flex items-center justify-center text-[30px] transition-transform group-active:scale-90 ic-tint ${openKey === m.key ? "bg-slate-100 dark:bg-white/10" : ""}`}
              style={{"--ic": m.colors[2], "--ic-dark": m.colors[1]}}>
              {m.icon}
              <AlertBadge level={m.level} />
            </span>
            <span className="text-sm font-bold leading-tight mt-0.5 ic-tint" style={{"--ic": m.colors[2], "--ic-dark": m.colors[1]}}>{m.n}</span>
            <span className="text-[11px] leading-tight text-slate-500 dark:text-slate-400 text-center w-full truncate">{m.name}</span>
          </button>
        ))}
      </div>
      {openKey === "info" && (
        <AnchoredBubble pos={pos} label="Recettes éligibles">
          <BubbleHeader icon="🎯" title="Recettes éligibles" value={`Saison : ${SEASON_FR[pool.season]}`} />
          <p className="mt-2 leading-relaxed">
            Nombre de recettes parmi lesquelles le menu peut choisir cette semaine : celles de la saison qui
            respectent les allergies et exclusions du foyer, ton équipement, ton niveau et le temps de préparation maximum.
          </p>
        </AnchoredBubble>
      )}
      {open && (
        <AnchoredBubble pos={pos} label={open.full}>
          <BubbleHeader icon={open.icon} title={open.full} value={`${open.n} recette${open.n > 1 ? "s" : ""} possible${open.n > 1 ? "s" : ""}`}
            level={open.level} levelText={open.level === "over" ? "Trop peu" : open.level === "warning" ? "Juste" : "Suffisant"} />
          <p className="mt-2 leading-relaxed">{open.detail}</p>
        </AnchoredBubble>
      )}
    </section>
  );
}

// ----- Settings View -------------------------------------------------------
// S6 — Modale PIN unique (vérifier ou créer), au-dessus de tout le reste.
function PinPromptHost() {
  const [req, setReq] = useState(null);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => pinPrompt.subscribe(r => { setReq(r); setPin(""); setPin2(""); setErr(null); setBusy(false); }), []);
  if (!req) return null;
  const name = req.member?.name || "ce membre";
  const creating = req.mode === "create";
  const cancel = () => pinPrompt.done(creating ? null : false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (creating) {
        if (pin !== pin2) { setErr("Les deux PIN ne sont pas identiques."); return; }
        pinPrompt.done(await householdCrypto.hashPin(pin));
        return;
      }
      const wait = pinLockout.until(req.member.id) - Date.now();
      if (wait > 0) { setErr(`Trop d'essais : réessaie dans ${Math.ceil(wait / 1000)} s.`); return; }
      if (await householdCrypto.checkPin(pin, req.member.pin)) { pinLockout.reset(req.member.id); pinPrompt.done(true); return; }
      const left = pinLockout.fail(req.member.id);
      setPin("");
      setErr(left > 0 ? `PIN incorrect (encore ${left} essai${left > 1 ? "s" : ""}).` : "PIN incorrect. Trop d'essais : attends 1 minute.");
    } catch (e2) { setErr(e2.message || String(e2)); }
    finally { setBusy(false); }
  };
  const input = "border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-3 py-2 text-lg font-mono tracking-widest w-full";
  return (
    <Modal className="bg-black/50 items-center justify-center p-4" onClose={cancel} onClick={cancel}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()}
        className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-sm w-full p-5 space-y-3">
        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100">{creating ? `🔢 Nouveau PIN pour ${name}` : `🔢 PIN de ${name}`}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {creating ? "4 à 6 chiffres. Il empêche quelqu'un d'autre de choisir ce prénom sur un appareil partagé. Il est enregistré brouillé, jamais en clair."
            : "Tape le PIN pour continuer en tant que ce membre."}
        </p>
        <input type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={6} autoFocus
          aria-label="PIN" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))} className={input} />
        {creating && (
          <input type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={6}
            aria-label="Confirmer le PIN" placeholder="Confirmer" value={pin2} onChange={e => setPin2(e.target.value.replace(/\D/g, ""))} className={input} />
        )}
        {err && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{err}</p>}
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={cancel} className="px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded">Annuler</button>
          <button type="submit" disabled={busy || pin.length < 4 || (creating && pin2.length < 4)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded font-medium">{creating ? "Enregistrer" : "Valider"}</button>
        </div>
      </form>
    </Modal>
  );
}

// V2.181.0 — Suit une media query (ex. téléphone) et se met à jour au redimensionnement.
function useMediaQuery(q) {
  const [ok, setOk] = useState(() => !!window.matchMedia && window.matchMedia(q).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(q), h = e => setOk(e.matches);
    setOk(mq.matches); mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [q]);
  return ok;
}
function SettingsView({state, update, updateProfile, section = "all", journal: journal_ = null, setView = null}) {
  const p = state.profile;
  // S6 — Foyer partagé : droits de l'acteur (INV-3). Foyer non partagé → full = true.
  const actor = useActorContext(state);
  const full = actor.canAdmin;
  const canTaste = id => full || actor.actorId === id;
  const lockTitle = full ? undefined : "Réservé à l'admin et aux co-admins du foyer";
  // pendingImport : null tant qu'aucun fichier n'a été choisi pour import,
  // sinon { payload, fileName }. Utilisé pour afficher le modal de
  // confirmation in-app (Safari iOS bloque silencieusement confirm/alert
  // appelés après un FileReader async).
  const [pendingImport, setPendingImport] = useState(null);
  // importStatus : { type: "info" | "error", msg } affiché dans le panneau
  // Sauvegarde. Remplace les alert() natifs (mêmes blocages iOS).
  const [importStatus, setImportStatus] = useState(null);
  // Alternative au file picker : sur PWA iOS standalone, l'input file ne
  // déclenche pas toujours `change` après sélection. Le textarea de paste
  // est un fallback 100% fiable (l'utilisateur colle le contenu JSON).
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState("");
  // V2.80.3 (#74) — Modal purge des semaines orphelines shoppingDay
  const [purgeOrphansOpen, setPurgeOrphansOpen] = useState(false);
  const [purgeConfirmed, setPurgeConfirmed] = useState(false);
  // Modal de confirmation pour la saisie d'une allergie (issue #8). On force
  // l'utilisateur à confirmer qu'il s'agit bien d'une allergie médicale et pas
  // d'une simple préférence (qui doit aller dans Exclusions). Évite de bloquer
  // par erreur des recettes potentiellement bonnes.
  // Forme : null ou {scope:"global"|"member", allergenId, memberId?, memberName?}.
  const [pendingAllergy, setPendingAllergy] = useState(null);
  const [openMemberId, setOpenMemberId] = useState(null); // V2.181.0 : fiche ouverte (Mon foyer en cartes)
  const addMember = () => {
    const newId = (p.members.at(-1)?.id || 0) + 1;
    updateProfile({members: [...p.members, {id:newId, name:`Membre ${p.members.length+1}`, birthYear: new Date().getFullYear() - 30, sex:"F", allergies:[]}]});
  };
  const updateMember = (id, patch) => updateProfile({members: p.members.map(m => m.id === id ? {...m, ...patch} : m)});
  const removeMember = (id) => { if (full && p.members.length > 1) updateProfile({members: p.members.filter(m => m.id !== id)}); };
  // V2.181.1 — Retirer un membre : confirmation (sa fiche, dont ses allergies, est effacée).
  const askRemoveMember = async (m) => {
    if (!full || p.members.length <= 1) return;
    const nom = m.name || "ce membre";
    if (!(await askConfirm(`Retirer ${nom} du foyer ?\n\nSa fiche est effacée : profil santé, allergies, ce qu'il évite et ce qu'il aime. Les menus ne tiendront plus compte de ${nom}.`, {ok: `Retirer ${nom}`, danger: true}))) return;
    removeMember(m.id);
    setOpenMemberId(null);
  };

  // ----- Allergies : ajout avec confirmation, suppression directe -----
  const tryAddGlobalAllergy = (allergenId) => {
    setPendingAllergy({scope: "global", allergenId});
  };
  const removeGlobalAllergy = (allergenId) => {
    if (!full) return;
    updateProfile({globalAllergies: (p.globalAllergies || []).filter(x => x !== allergenId)});
  };
  const tryAddMemberAllergy = (memberId, allergenId) => {
    if (!canTaste(memberId)) return; // Q-A : un membre peut ajouter une allergie à SON profil
    const member = p.members.find(m => m.id === memberId);
    setPendingAllergy({scope: "member", memberId, memberName: member?.name || "?", allergenId});
  };
  const removeMemberAllergy = (memberId, allergenId) => {
    if (!full) return; // retirer une allergie = admin / co-admin uniquement (INV-3)
    const member = p.members.find(m => m.id === memberId);
    updateMember(memberId, {allergies: (member?.allergies || []).filter(x => x !== allergenId)});
  };
  const confirmPendingAllergy = () => {
    if (!pendingAllergy) return;
    const {scope, memberId, allergenId} = pendingAllergy;
    if (scope === "global") {
      updateProfile({globalAllergies: [...(p.globalAllergies || []), allergenId]});
    } else if (scope === "member" && memberId) {
      const member = p.members.find(m => m.id === memberId);
      updateMember(memberId, {allergies: [...(member?.allergies || []), allergenId]});
    }
    setPendingAllergy(null);
  };
  const cancelPendingAllergy = () => setPendingAllergy(null);

  const resetAll = async () => {
    if (await askConfirm("Effacer toutes les données ?\n\nProfil, menus et notes de cet appareil seront supprimés.", {ok: "Tout effacer", danger: true})) {
      localStorage.removeItem(STORAGE_KEY_V1);
      localStorage.removeItem(STORAGE_KEY_V2);
      window.location.reload();
    }
  };

  // ----- Export / Import (sync manuelle entre appareils) -----
  // Sérialise tout le bloc V2 du localStorage dans un JSON téléchargeable, et
  // permet de le restaurer sur un autre appareil. Format auto-portant : on
  // inclut un schema ("menu-ig-bas-export") + version d'app pour validation.
  // V2.14.2 : déchiffre AVANT d'écrire le fichier d'export. Sinon le JSON
  // contient l'enveloppe chiffrée et devient irrécupérable dès que la clé
  // AES locale (IndexedDB) disparaît — typiquement sur "Clear site data" ou
  // changement d'appareil. L'export doit rester portable pour servir de
  // backup.
  // Contenu de l'export (fichier ET code de transfert D4). Lève une Error au
  // message lisible par l'utilisateur si rien n'est exportable.
  const buildExportPayload = async () => {
    const raw = localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) throw new Error("Aucune donnée à exporter pour l'instant.");
    let dataObj;
    try { dataObj = JSON.parse(raw); }
    catch (e) {
      console.error("[export] localStorage non-JSON :", e);
      throw new Error("Format de stockage invalide.");
    }
    if (dataObj?.encrypted) {
      try {
        const plaintext = await cryptoStore.decrypt(dataObj);
        dataObj = JSON.parse(plaintext);
      } catch (e) {
        console.error("[export] déchiffrement échoué :", e);
        throw new Error("Impossible de déchiffrer les données pour l'export (clé locale absente). Export annulé.");
      }
    }
    const appVersion = (document.title.match(/V(\d+\.\d+\.\d+)/)?.[1]) || "?";
    return {
      schema: "menu-ig-bas-export",
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appVersion,
      data: dataObj,
    };
  };

  const exportData = async () => {
    let payload;
    try { payload = await buildExportPayload(); }
    catch (e) { alert(e.message); return; }
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"});
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `mijoterie-export-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("[export] échec :", e);
      alert("Échec de l'export. Voir la console pour le détail.");
    }
  };

  // Logique commune : valide + parse le texte JSON et déclenche le modal.
  // Renvoie true si le payload est valide et le modal va s'afficher, false sinon.
  const processImportText = (rawText, sourceLabel) => {
    let text = rawText;
    try {
      // Strip BOM UTF-8 si présent (Windows / certains éditeurs).
      if (typeof text === "string" && text.charCodeAt(0) === 0xFEFF) {
        text = text.slice(1);
        console.log("[import] BOM UTF-8 retiré");
      }
      const payload = JSON.parse(text);
      console.log("[import] JSON parsé, schema:", payload?.schema, "appVersion:", payload?.appVersion);
      // Accepte deux formats : V2 en clair ({schema:2, users, households, session})
      // ou enveloppe chiffrée legacy V2.10–V2.14.1 ({encrypted, iv, ct}). Cette
      // dernière n'est restaurable que sur l'appareil d'origine où la clé AES
      // existe encore dans IndexedDB — on la garde pour permettre la
      // récupération après un Clear site data partiel (le user a témoigné).
      const data = payload?.data;
      const isV2Plain = data?.schema === 2;
      const isEncryptedV2 = data?.encrypted === true && typeof data?.iv === "string" && typeof data?.ct === "string";
      if (payload?.schema !== "menu-ig-bas-export" || !data || (!isV2Plain && !isEncryptedV2)) {
        setImportStatus({type: "error", msg: "Ce fichier n'est pas un export La Mijoterie (V2). Schema détecté : " + (payload?.schema || "absent")});
        return false;
      }
      if (isEncryptedV2) {
        console.info("[import] payload chiffré détecté — sera restauré tel quel et déchiffré au prochain chargement (nécessite la même clé locale)");
      }
      setImportStatus(null);
      setPendingImport({payload, fileName: sourceLabel});
      return true;
    } catch (err) {
      console.error("[import] échec parse:", err);
      setImportStatus({type: "error", msg: `JSON invalide : ${err.message || err}`});
      return false;
    }
  };

  const onImportFile = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) {
      console.log("[import] aucun fichier sélectionné");
      return;
    }
    console.log("[import] fichier sélectionné:", file.name, "taille:", file.size);
    setImportStatus({type: "info", msg: `Lecture du fichier « ${file.name} » (${Math.round(file.size/1024)} Ko)…`});
    try {
      // file.text() (Promise-based) au lieu de FileReader.readAsText() : sur
      // iOS Safari, FileReader sur un fichier de l'app Files / iCloud peut
      // rester pendu sans jamais déclencher onload ni onerror.
      let text;
      if (typeof file.text === "function") {
        text = await file.text();
      } else {
        text = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = () => reject(r.error || new Error("FileReader error"));
          r.readAsText(file);
        });
      }
      console.log("[import] lecture terminée, longueur texte:", text?.length);
      processImportText(text, file.name);
    } catch (err) {
      console.error("[import] échec lecture fichier:", err);
      setImportStatus({type: "error", msg: `Lecture impossible : ${err.message || err}`});
    } finally {
      if (input) input.value = "";
    }
  };

  const handleImportFromPaste = () => {
    if (!pasteText.trim()) {
      setImportStatus({type: "error", msg: "La zone de texte est vide."});
      return;
    }
    setImportStatus({type: "info", msg: `Lecture du texte collé (${Math.round(pasteText.length/1024)} Ko)…`});
    const ok = processImportText(pasteText, "(collé depuis le presse-papier)");
    if (ok) { setPasteMode(false); setPasteText(""); }
  };

  // Lecture du presse-papier via l'API Clipboard moderne. Plus fiable sur
  // PWA iOS standalone que le long-press → Coller (parfois bloqué silencieusement).
  // Demande une permission utilisateur au premier appel sur certains browsers.
  const tryPasteFromClipboard = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
      setImportStatus({type: "error", msg: "Le presse-papier n'est pas accessible sur ce navigateur. Tapez ou collez manuellement dans la zone."});
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setImportStatus({type: "error", msg: "Le presse-papier est vide. Copie d'abord le contenu de ton fichier de sauvegarde (.json)."});
        return;
      }
      setPasteText(text);
      setImportStatus({type: "info", msg: `Texte collé (${Math.round(text.length/1024)} Ko). Cliquez « Importer ce contenu » pour valider.`});
    } catch (e) {
      console.error("[clipboard] échec readText:", e);
      setImportStatus({type: "error", msg: `Lecture du presse-papier refusée : ${e.message || "permission requise par le navigateur"}.`});
    }
  };
  const confirmImport = () => {
    try {
      // Appareil relié à un foyer partagé : l'import garde le lien de synchro
      // (les données importées partent alors vers les autres appareils).
      const data = householdCrypto.keepLinkOnImport(applyRuntimeToV2(state), pendingImport.payload.data);
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(data));
      window.location.reload();
    } catch (err) {
      console.error("[import-apply] échec :", err);
      setImportStatus({type: "error", msg: `Échec de l'écriture : ${err.message || err}`});
      setPendingImport(null);
    }
  };
  const cancelImport = () => setPendingImport(null);

  // Tuiles réutilisées par plusieurs sections (une seule définition).
  const tileBatch = (<>
      {/* V2.47.0 (issue #12) — Mode batch cooking : préparation groupée
          V2.47.1 — fix : pas de disabled sur slider/select pour permettre
          la pré-config avant activation. Ordre jours aligné sur shoppingDay
          (lundi en premier). Doc inline "Comment ça marche". */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        {/* V2.153.0 — Épuré : icônes à cocher + réglages compacts, explications dans la bulle « i ». */}
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">Batch cooking et courses</h3>
          <InfoTip title="Batch cooking et courses" className="ml-auto">
            <p><strong>Batch</strong> : préparer plusieurs repas en une session pour gagner du temps en semaine. Activé par défaut, le menu privilégie les recettes à préparer à l'avance (3-4 jours au frigo) sur le nombre de jours choisi (<strong>cible</strong>) ; les autres jours gardent la variété. Le bouton Batch du planning l'active ou le coupe juste pour une semaine.</p>
            <p className="mt-2"><strong>Session</strong> : le jour où tu cuisines (souvent samedi ou dimanche, ou le lendemain des courses).</p>
            <p className="mt-2"><strong>Restes</strong> : quand un plat laisse des restes (poulet rôti, riz cuit, soupe…), propose le lendemain une recette qui les utilise. Coupé les semaines en mode batch.</p>
            <p className="mt-2"><strong>Rayons</strong> : dans la liste de courses, regroupe les articles par rayon (herbes fraîches, légumes-racines, poissons gras…) pour suivre l'ordre du magasin.</p>
            <p className="mt-2"><strong>Grande surface</strong> : évite (sans les interdire) les recettes qui demandent une épicerie spécialisée (paneer, miso, sumac…). Utile sans épicerie du monde à proximité.</p>
            <p className="mt-2 italic">Conservation : 3-4 jours au frigo en boîtes hermétiques ; plats mijotés et soupes se congèlent bien (3 mois max).</p>
          </InfoTip>
        </div>
        <IconToggleTiles
          selected={[p.batchCookingEnabled && "batch", p.leftoverSuggestionsEnabled !== false && "leftovers",
            p.shoppingSubgroups !== false && "aisles", p.preferCommonIngredients && "common"].filter(Boolean)}
          items={[{id: "batch", label: "Batch", icon: "🍱"}, {id: "leftovers", label: "Restes", icon: "♻"},
            {id: "aisles", label: "Rayons", icon: "🏷"}, {id: "common", label: "Grande surface", icon: "🛒"}]}
          onToggle={(id, active) => updateProfile({
            batch: {batchCookingEnabled: !active}, leftovers: {leftoverSuggestionsEnabled: !active},
            aisles: {shoppingSubgroups: !active}, common: {preferCommonIngredients: !active},
          }[id])} />
        <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 text-sm ${p.batchCookingEnabled ? "" : "opacity-70"}`}>
          <label className="flex items-center gap-2">
            <span className="text-lg text-slate-500 dark:text-slate-400" aria-hidden="true">🎯</span>Cible
            <input type="range" min="3" max="7" step="1" value={p.batchCookingTarget ?? 5}
              onChange={e => updateProfile({batchCookingTarget: parseInt(e.target.value, 10)})} className="w-28" />
            <strong className="whitespace-nowrap">{p.batchCookingTarget ?? 5}/7 j</strong>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-lg text-slate-500 dark:text-slate-400" aria-hidden="true">📅</span>Session
            <select value={p.batchCookingDay ?? 2}
              onChange={e => updateProfile({batchCookingDay: parseInt(e.target.value, 10)})}
              className="border rounded px-3 py-1.5">
              {[1,2,3,4,5,6,0].map(d => (
                <option key={d} value={d}>{SHOPPING_DAY_LABELS[d]}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
  </>);
  const tileJournal = (<>
      {/* V2.52.0 (issue #24) — Journal bien-être : section dédiée car
          fonctionnalité indépendante (énergie / digestion / sommeil), opt-in. */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        <h3 className="font-bold text-slate-800 dark:text-slate-100">📔 Journal bien-être</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Saisie hebdomadaire optionnelle de 3 indicateurs (énergie, digestion, sommeil) + notes libres. Affichée en haut du planning courant si activée. Toutes les données restent sur ton appareil (aucune transmission externe).
        </p>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={!!p.journalEnabled}
            onChange={e => updateProfile({journalEnabled: e.target.checked})} />
          <span className="text-sm font-medium">Activer le journal bien-être</span>
        </label>
        <p className="text-xs text-slate-500 dark:text-slate-400 italic">
          À terme, des corrélations seront proposées entre la composition des menus et le ressenti (informatif, pas un diagnostic médical). Cf. <code className="text-xs">issue #85</code> pour l'intégration future avec Apple Santé / Oura / Polar.
        </p>
      </div>
  </>);
  const tileCuisines = (<>
      {/* V2.40.0 (issue #2) — Cuisines préférées : multi-select max 3, hors universel */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        {/* V2.151.0 — Épuré : titre + compteur, explications dans la bulle « i ». */}
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">Cuisines préférées</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">· {(p.preferredCuisines || []).length}/3</span>
          <InfoTip title="Cuisines préférées" className="ml-auto">
            <p>Choisis jusqu'à 3 cuisines préférées du foyer. Les recettes de ces cuisines sont mises en avant lors de la génération (boost ×2, cible ~50 % des plats). Aucune sélection = pondération neutre.</p>
            <p className="mt-2">Les recettes « universel » (sans signature culturelle marquée) gardent toujours une pondération neutre : elles assurent la diversité des menus.</p>
          </InfoTip>
        </div>
        <CuisineTiles selected={p.preferredCuisines || []}
          onToggle={(id, active) => { const cur = p.preferredCuisines || []; updateProfile({preferredCuisines: active ? cur.filter(x => x !== id) : [...cur, id]}); }} />
      </div>
  </>);
  // V2.181.0 — Fiche complète d'un membre (partagée : liste classique et « Modifier » de la
  // nouvelle interface). head = en-tête pastille/prénom (inutile sous une carte qui l'affiche).
  const renderMemberFiche = (m, head = true) => {
        const memberAllergies = m.allergies || [];
        const own = actor.actorId === m.id;
        const mRole = memberRole(state._households?.[state._session?.activeHouseholdId], m);
        return (
          <div key={m.id} className={window.__V3_UI ? "bg-surface-2 dark:bg-surface-2 p-4 rounded-2xl mb-3 space-y-3 border border-line" : "bg-slate-50 dark:bg-slate-800 p-3 rounded mb-2 space-y-2"}>
            {/* Refonte 1H — en-tête de la fiche membre : pastille, prénom, âge, profil santé, allergies (rouge) */}
            {window.__V3_UI && head && (
              <div className="flex items-center gap-3">
                <MemberAvatarPicker m={m} canEdit={canTaste(m.id)} onChange={patch => updateMember(m.id, patch)} />
                <div className="flex-1 min-w-0">
                  <p className="font-title text-lg font-semibold leading-tight truncate">{m.name || "Sans nom"}</p>
                  <p className="text-sm text-muted">{memberAge(m)} ans · {HEALTH_PROFILE_LABELS[m.healthProfile || "healthy"]}{actor.shared ? ` · ${mRole === "admin" ? "Admin" : mRole === "coadmin" ? "Co-admin" : "Membre"}` : ""}</p>
                </div>
                {memberAllergies.length > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-danger text-white text-xs font-bold" title={memberAllergies.map(a => dataRef.allergenLabel(a)).join(", ")}>
                    🚫 {memberAllergies.length} allergie{memberAllergies.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
            )}
            {/* V2.154.0 — Préférences du membre en 3 icônes (Allergies / Évite / Aime) :
                le tap ouvre l'éditeur dessous ; explications dans la bulle « i ». */}
            <MemberPrefsTiles name={m.name || "ce membre"}
              startOpen={!m.name ? "profile" : null}
              profile={<div className="space-y-2">
            <div className="flex flex-wrap gap-2 items-end">
              <input value={m.name} disabled={!full} title={lockTitle} onChange={e=>updateMember(m.id,{name:e.target.value})} className="border rounded px-2 py-1 flex-1 min-w-[140px]" />
              <div className="flex items-center gap-1">
                <input type="number" min="1900" max={new Date().getFullYear()} value={m.birthYear || ""}
                  placeholder="Année"
                  title="Année de naissance"
                  onChange={e=>updateMember(m.id,{birthYear:parseInt(e.target.value)||0})}
                  disabled={!full}
                  className="border rounded px-2 py-1 w-24" />
                <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{memberAge(m)} ans</span>
              </div>
              <select value={m.sex} disabled={!full} onChange={e=>updateMember(m.id,{sex:e.target.value})} className="border rounded px-2 py-1">
                <option value="F">F</option><option value="M">M</option><option value="X">Autre</option>
              </select>
              <select value={m.healthProfile || "healthy"} disabled={!full} onChange={e=>updateMember(m.id,{healthProfile:e.target.value})} className="border rounded px-2 py-1 min-w-[180px]" title="Profil santé : détermine le seuil de charge glycémique journalière. Pour le foyer, le profil le plus contraignant gagne.">
                {Object.entries(HEALTH_PROFILE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
              {full && p.members.length > 1 && <button onClick={()=>askRemoveMember(m)} className="text-red-500 text-sm">Retirer</button>}
            </div>
            {/* S6 — Foyer partagé : rôle (promotion co-admin, adultes seulement) + PIN optionnel */}
            {actor.shared && (
              <div className="flex flex-wrap gap-2 items-center text-xs text-slate-600 dark:text-slate-300">
                <span>{mRole === "admin" ? "👑 Admin" : mRole === "coadmin" ? "🛡 Co-admin" : "👤 Membre"}</span>
                {actor.canPromote && mRole !== "admin" && (memberAge(m) >= 18
                  ? <button onClick={() => updateMember(m.id, {role: mRole === "coadmin" ? "member" : "coadmin"})}
                      className="underline text-emerald-700 dark:text-emerald-300">{mRole === "coadmin" ? "Rétrograder en membre" : "Promouvoir co-admin"}</button>
                  : <span className="text-slate-400 dark:text-slate-500">(co-admin réservé aux adultes)</span>)}
                <span>· {m.pin ? "🔢 PIN défini" : "pas de PIN"}</span>
                {(full || own) && (
                  <button onClick={() => promptNewPin(update, m)} className="underline text-emerald-700 dark:text-emerald-300">{m.pin ? "Changer le PIN" : "Définir un PIN"}</button>
                )}
                {m.pin && (full || own) && (
                  <button onClick={() => { const {pin, ...rest} = m; updateProfile({members: p.members.map(x => x.id === m.id ? rest : x)}); }}
                    className="underline text-red-600 dark:text-red-400">Supprimer le PIN</button>
                )}
              </div>
            )}
            {/* V2.84.0 (#76 L1) — Champs sportifs (poids + heures hebdo) si profil athlète */}
            {(m.healthProfile === "strength_athlete" || m.healthProfile === "endurance_athlete" || m.healthProfile === "intermittent_athlete") && (
              <fieldset disabled={!full} className="flex flex-wrap gap-2 items-center text-sm pl-2 border-l-2 border-emerald-300 dark:border-emerald-700">
                <span className="text-xs text-slate-500 dark:text-slate-400">🏃 Profil sportif :</span>
                <div className="flex items-center gap-1">
                  <input type="number" min="20" max="200" step="1" value={m.weight_kg || ""}
                    placeholder="Poids"
                    title="Poids en kg — sert au calcul des cibles protéines (g/kg/j) et hydratation (ml/kg/j)"
                    onChange={e=>updateMember(m.id, {weight_kg: parseFloat(e.target.value) || null})}
                    className="border rounded px-2 py-1 w-20" />
                  <span className="text-xs text-slate-500 dark:text-slate-400">kg</span>
                </div>
                <div className="flex items-center gap-1">
                  <input type="number" min="0" max="40" step="0.5" value={m.weekly_sport_hours || ""}
                    placeholder="Sport/sem"
                    title="Heures de sport par semaine — ajuste les cibles glucides (g/kg/j) selon l'intensité d'entraînement"
                    onChange={e=>updateMember(m.id, {weekly_sport_hours: parseFloat(e.target.value) || null})}
                    className="border rounded px-2 py-1 w-20" />
                  <span className="text-xs text-slate-500 dark:text-slate-400">h sport/sem</span>
                </div>
              </fieldset>
            )}
              </div>}
              counts={{allergies: memberAllergies.length, excl: (m.exclusions || []).length, likes: (m.likes || []).length}}
              allergies={<AllergenTiles selected={memberAllergies}
                  isLocked={active => active ? !full : !canTaste(m.id)}
                  onToggle={(k, active) => active ? removeMemberAllergy(m.id, k) : tryAddMemberAllergy(m.id, k)} />}
              excl={<fieldset disabled={!canTaste(m.id)} className="min-w-0">
                  <ExclusionsEditor listKey={m.id} value={m.exclusions || []} onChange={(arr) => updateMember(m.id, {exclusions: arr})} />
                </fieldset>}
              likes={<fieldset disabled={!canTaste(m.id)} className="min-w-0">
                  <LikesEditor memberId={m.id} value={m.likes || []} onChange={(arr) => updateMember(m.id, {likes: arr})} />
                </fieldset>} />
          </div>
        );
  };
  // V2.181.0 — Refonte, étape B : « Mon foyer » en cartes (inspiré de la maquette d'Anyl).
  // Cartes des membres → « Modifier » ouvre la fiche complète (sous la carte sur téléphone,
  // sous la grille sinon) ; allergies de toute la famille affichées directement.
  const isPhone = useMediaQuery("(max-width: 639px)");
  const openMember = p.members.find(m => m.id === openMemberId) || null;
  const household = state._households?.[state._session?.activeHouseholdId];
  const memberFichePanel = openMember && (
    <section key="fiche" className="sm:col-span-full bg-surface border-2 border-brand/40 rounded-card shadow-card p-4 sm:p-5" aria-label={`Fiche de ${openMember.name || "ce membre"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="font-title text-2xl font-semibold text-ink truncate min-w-0">Fiche de {openMember.name || "ce membre"}</h3>
        <div className="flex items-center gap-2 flex-shrink-0">
          {full && p.members.length > 1 && (
            <button onClick={() => askRemoveMember(openMember)} aria-label={`Retirer ${openMember.name || "ce membre"} du foyer`}
              className="px-4 py-1.5 rounded-full border border-danger/50 text-danger text-sm font-bold hover:bg-danger-soft">Retirer du foyer</button>
          )}
          <button onClick={() => setOpenMemberId(null)} className="px-4 py-1.5 rounded-full border border-line bg-surface-2 text-sm font-bold text-muted hover:text-ink">Fermer</button>
        </div>
      </div>
      {renderMemberFiche(openMember, false)}
    </section>
  );
  const memberCard = m => {
    const al = m.allergies || [];
    const mRole = memberRole(household, m);
    const open = openMemberId === m.id;
    return (
      <React.Fragment key={m.id}>
        <div className={`bg-surface rounded-card shadow-card p-4 flex flex-col gap-3 border ${open ? "border-brand ring-2 ring-brand/25" : "border-line"}`}>
          <MemberAvatarPicker m={m} canEdit={canTaste(m.id)} onChange={patch => updateMember(m.id, patch)} />
          <div className="min-w-0">
            <p className="font-title text-xl font-semibold leading-tight text-ink truncate">{m.name || "Sans nom"}</p>
            <p className="text-sm text-muted">{memberAge(m)} ans{actor.shared ? ` · ${mRole === "admin" ? "Admin" : mRole === "coadmin" ? "Co-admin" : "Membre"}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="px-2.5 py-0.5 rounded-full bg-brand-soft text-brand text-xs font-bold">{HEALTH_PROFILE_LABELS[m.healthProfile || "healthy"]}</span>
            {al.length > 0
              ? <span className="px-2.5 py-0.5 rounded-full bg-danger text-white dark:text-[#1B1916] text-xs font-bold">🚫 Allergie : {al.map(a => dataRef.allergenLabel(a)).join(", ")}</span>
              : <span className="px-2.5 py-0.5 rounded-full bg-sage-soft text-ink text-xs font-bold">Aucune allergie</span>}
          </div>
          <button onClick={() => setOpenMemberId(open ? null : m.id)} aria-expanded={open}
            aria-label={`${open ? "Fermer la fiche de" : "Modifier"} ${m.name || "ce membre"}`}
            className={`mt-auto self-start px-4 py-1.5 rounded-full text-sm font-bold border ${open ? "bg-brand text-brand-on border-brand" : "bg-surface-2 text-brand border-line hover:border-brand"}`}>
            {open ? "Fermer" : "Modifier"}
          </button>
        </div>
        {open && isPhone && memberFichePanel}
      </React.Fragment>
    );
  };
  const membersWithAllergies = p.members.filter(m => (m.allergies || []).length > 0);
  const foyerV3 = (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {p.members.map(memberCard)}
        {full && (
          <button onClick={() => { const newId = (p.members.at(-1)?.id || 0) + 1; addMember(); setOpenMemberId(newId); }}
            aria-label="+ Ajouter un membre"
            className="min-h-[10rem] rounded-card border-2 border-dashed border-line text-muted hover:text-brand hover:border-brand flex flex-col items-center justify-center gap-1 font-bold">
            <span className="text-3xl leading-none" aria-hidden="true">+</span>Ajouter un membre
          </button>
        )}
      </div>
      {!isPhone && memberFichePanel}

      <section className="bg-surface border border-line rounded-card shadow-card p-4 sm:p-5 space-y-3">
        <PageHead level={2} title="Allergies et intolérances"
          sub="Sécurité d'abord : une allergie cochée ici exclut, pour tout le monde, les recettes qui contiennent l'allergène ou ses traces." />
        <fieldset disabled={!full} title={lockTitle} className={`min-w-0 ${full ? "" : "opacity-70"}`}>
          <AllergenTiles selected={p.globalAllergies}
            onToggle={(k, active) => active ? removeGlobalAllergy(k) : tryAddGlobalAllergy(k)} />
        </fieldset>
        {membersWithAllergies.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-sm text-muted">Allergies propres à un membre :</span>
            {membersWithAllergies.map(m => (
              <button key={m.id} onClick={() => setOpenMemberId(m.id)} title={`Ouvrir la fiche de ${m.name}`}
                className="px-2.5 py-1 rounded-full bg-danger text-white dark:text-[#1B1916] text-xs font-bold hover:opacity-90">
                🚫 {m.name} : {m.allergies.map(a => dataRef.allergenLabel(a)).join(", ")}
              </button>
            ))}
          </div>
        )}
      </section>

      <fieldset disabled={!full} title={lockTitle} className={`min-w-0 grid gap-4 lg:grid-cols-2 ${full ? "" : "opacity-70"}`}>
        <section className="bg-surface border border-line rounded-card shadow-card p-4 sm:p-5 space-y-3">
          <PageHead level={2} title="Ce qu'on évite par goût"
            sub="Moins prioritaire que les allergies. Tape un ingrédient évité par toute la famille ; pour un seul membre, passe par sa fiche." />
          <ExclusionsEditor listKey="global" value={p.globalExclusions} onChange={(arr) => updateProfile({globalExclusions: arr})} />
        </section>
        <section className="bg-surface border border-line rounded-card shadow-card p-4 sm:p-5 space-y-3">
          <PageHead level={2} title="Où vit le foyer" sub="Ta ville, pour adapter les ingrédients aux produits de ta région." />
          <input value={p.location} onChange={e => updateProfile({location: e.target.value})}
            placeholder="Ex. Lyon, France" className="border rounded px-3 py-2 w-full" />
        </section>
      </fieldset>

      {window.__SYNC_ENABLED && <FoyerLabCard state={state} update={update} />}
    </>
  );
  return (
    <div className={`v3-settings space-y-4 ${section === "foyer" && window.__V3_UI ? "max-w-6xl" : "max-w-3xl"}`}>
      {window.__V3_UI ? (
        <PageHead title={section === "foyer" ? "Mon foyer" : section === "journal" ? "Mon journal bien-être" : "Paramètres"}
          sub={section === "foyer" ? `${p.members.length} membre${p.members.length > 1 ? "s" : ""}${p.location ? ` · ${p.location}` : " · ajoute ta ville pour adapter les produits à ta région"}`
            : section === "settings" ? "Ce que l'app prend en compte pour composer tes menus."
            : section === "technique" ? "Sauvegarde, transfert vers un autre appareil, données et confidentialité." : null}
          action={(section === "settings" || section === "technique") && setView
            ? <SettingsTabs view={section} setView={setView} /> : null} />
      ) : <h2 className="text-xl font-bold">⚙ Paramètres</h2>}
      {actor.shared && !full && (
        <p className="text-sm border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950 text-sky-900 dark:text-sky-100 rounded p-3">
          🔒 Foyer partagé : {actor.actor ? <>tu es <strong>{actor.actor.name}</strong></> : "personne n'est sélectionné sur cet appareil"}.
          Retirer une allergie, changer un profil santé, ajouter ou retirer un membre et régler les menus sont réservés à l'admin et aux co-admins.
          {actor.actor ? " Tu peux ajouter une allergie à ton profil et modifier tes goûts." : ""}
          {actor.deviceMode !== "shared" ? " Pour donner les droits à cet appareil : sur l'appareil admin, Mon foyer → Foyer partagé → « 📱 Appareils » → « Rendre admin »." : ""}
          {actor.deviceMode === "shared" ? " Choisis qui utilise la tablette dans Mon foyer → Foyer partagé." : ""}
        </p>
      )}

      {/* Nouvelle interface : « Mon foyer » (membres + allergies communes) est sa propre section. */}
      {section === "foyer" && window.__V3_UI && foyerV3}
      {(section === "all" || (section === "foyer" && !window.__V3_UI)) && (<>
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
        <h3 className={window.__V3_UI ? "font-title text-2xl font-semibold mb-3" : "font-bold text-slate-800 dark:text-slate-100 mb-3"}>{section === "foyer" ? "Membres" : window.__V3_UI ? "Mon foyer" : "Famille"}</h3>
        {p.members.map(m => renderMemberFiche(m))}
        {full && <button onClick={addMember} className="text-emerald-700 dark:text-emerald-300 text-sm font-medium">+ Ajouter un membre</button>}
      </div>

      {/* S6 — Réglages du foyer (allergies communes, structure des menus) : admin / co-admin (INV-3) */}
      <fieldset disabled={!full} title={lockTitle} className={`space-y-4 min-w-0 ${full ? "" : "opacity-70"}`}>
      {/* V2.155.0 — Carte « Toute la famille » sur le modèle de la fiche membre :
          en-tête + icônes Lieu / Allergies / Évite, éditeur au tap, explications dans la bulle « i ». */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4 space-y-3">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="w-11 h-11 rounded-full flex items-center justify-center text-xl flex-shrink-0 bg-brand-soft text-brand">👪</span>
          <div className="flex-1 min-w-0">
            <p className="font-title text-lg font-semibold leading-tight truncate">Toute la famille</p>
            <p className="text-sm text-muted truncate">{p.members.length} membre{p.members.length > 1 ? "s" : ""}{p.location ? ` · ${p.location}` : ""}</p>
          </div>
          {(p.globalAllergies || []).length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-danger text-white text-xs font-bold" title={p.globalAllergies.map(a => dataRef.allergenLabel(a)).join(", ")}>
              🚫 {p.globalAllergies.length} allergie{p.globalAllergies.length > 1 ? "s" : ""}
            </span>
          )}
        </div>
        <MemberPrefsTiles name="toute la famille" profileIcon="📍" profileLabel="Lieu"
          counts={{allergies: (p.globalAllergies || []).length, excl: (p.globalExclusions || []).length}}
          panelTitles={{profile: "Localisation du foyer", allergies: "Allergies / intolérances de toute la famille", excl: "Ce que toute la famille évite"}}
          profile={<input value={p.location} disabled={!full} onChange={e=>updateProfile({location:e.target.value})}
            placeholder="Ex. Lyon, France" className="border rounded px-3 py-2 w-full" />}
          allergies={<AllergenTiles selected={p.globalAllergies}
            onToggle={(k, active) => active ? removeGlobalAllergy(k) : tryAddGlobalAllergy(k)} />}
          excl={<ExclusionsEditor listKey="global" value={p.globalExclusions} onChange={(arr) => updateProfile({globalExclusions: arr})} />}
          info={<>
            <p><strong>Lieu</strong> : la ville du foyer, pour adapter les ingrédients aux produits disponibles dans ta région.</p>
            <p className="mt-2"><strong>Allergies</strong> : elles s'appliquent à tous les membres. Pour une allergie qui ne concerne qu'une personne, utilise l'icône Allergies de sa fiche.</p>
            <p className="mt-2"><strong>Évite</strong> : ingrédients évités pour toute la famille, par goût (ce ne sont pas des allergies). Pour un seul membre, utilise l'icône Évite de sa fiche.</p>
          </>} />
      </div>
      </fieldset>
      {/* Nouvelle interface : le foyer partagé (labo) termine « Mon foyer ». */}
      {section === "foyer" && window.__SYNC_ENABLED && <FoyerLabCard state={state} update={update} />}
      </>)}

      {/* Réglages des menus — classique : ordre d'origine ; nouvelle interface :
          Repas → Cuisines → Batch → Contraintes → Ratios (journal dans sa section). */}
      {(section === "all" || section === "settings") && (
      <fieldset disabled={!full} title={lockTitle} className={`space-y-4 min-w-0 ${full ? "" : "opacity-70"}`}>

      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        {/* V2.152.0 — Épuré : icônes à cocher, explications dans la bulle « i ». */}
        <div className="flex items-center gap-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">Repas et rythme</h3>
          <InfoTip title="Repas et rythme" className="ml-auto">
            <p><strong>Dessert midi / soir</strong> : le dessert reste unique dans la journée et apparaît au repas choisi (soir par défaut).</p>
            <p className="mt-2"><strong>Goûter</strong> : ajoute un goûter chaque jour, entre le déjeuner et le dîner.</p>
            <p className="mt-2"><strong>Hors saison</strong> : par défaut, le menu et la bibliothèque ne proposent que des recettes de saison (ratatouille en été…). Active-le pour cuisiner hors saison (légumes surgelés, envies) : ces recettes portent alors un badge ⚠.</p>
            <p className="mt-2"><strong>Jour des courses</strong> : le planning commence ce jour-là (si tu fais tes courses le jeudi, choisis Jeudi).</p>
          </InfoTip>
        </div>
        <div className="flex flex-wrap items-start gap-x-1 gap-y-2">
          <IconToggleTiles selected={[p.dessertTime || "dinner"]}
            items={[{id: "lunch", label: "Dessert midi", icon: "☀"}, {id: "dinner", label: "Dessert soir", icon: "🌙"}]}
            onToggle={id => updateProfile({dessertTime: id})} />
          <IconToggleTiles selected={[p.snackEnabled && "snack", p.includeOutOfSeason && "season"].filter(Boolean)}
            items={[{id: "snack", label: "Goûter", icon: "🍪"}, {id: "season", label: "Hors saison", icon: "❄"}]}
            onToggle={(id, active) => updateProfile(id === "snack" ? {snackEnabled: !active} : {includeOutOfSeason: !active})} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-lg text-slate-500 dark:text-slate-400" aria-hidden="true">🛒</span>
          Jour des courses
          <select value={p.shoppingDay ?? 1}
            onChange={e => updateProfile({shoppingDay: parseInt(e.target.value, 10)})}
            className="border rounded px-3 py-1.5 ml-1">
            {[1,2,3,4,5,6,0].map(d => (
              <option key={d} value={d}>{SHOPPING_DAY_LABELS[d]}</option>
            ))}
          </select>
        </label>
      </div>
{section === "all" ? (<>{tileBatch}{tileJournal}{tileCuisines}</>) : (<>{tileCuisines}{tileBatch}</>)}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        {/* V2.153.0 — Épuré : champs compacts, explications et source du budget dans la bulle « i ». */}
        {(() => {
          // V2.99.33 — Recommandation contextuelle CAF 2023
          const rec = recommendedWeeklyBudget(p);
          const userBudget = p.budgetWeekly || 0;
          const pctOfAvg = rec.avg > 0 ? Math.round(100 * userBudget / rec.avg) : 0;
          let positioning = null;
          if (userBudget > 0) {
            if (pctOfAvg < 75) positioning = "économique";
            else if (pctOfAvg <= 110) positioning = "dans la moyenne";
            else if (pctOfAvg <= 150) positioning = "au-dessus de la moyenne";
            else positioning = "confortable";
          }
          return (<>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-slate-800 dark:text-slate-100">Contraintes pratiques</h3>
              <InfoTip title="Contraintes pratiques" className="ml-auto">
                <p><strong>Budget</strong> : selon les statistiques officielles, le budget alimentaire moyen d'un foyer comme le tien ({rec.uc.toFixed(1)} unité{rec.uc >= 2 ? "s" : ""} de consommation) est de <strong>{rec.avg} €/semaine</strong> (médiane : {rec.median} €), inflation comprise{positioning ? <> ; ton budget est à {pctOfAvg} % de cette moyenne</> : null}.</p>
                <p className="mt-1 text-[11px] italic">Source : CRÉDOC, enquête Comportements et attitudes alimentaires 2023, échelle OCDE (1er adulte = 1 UC, adulte/ado ≥ 14 ans = 0,5 UC, enfant &lt; 14 ans = 0,3 UC) ; hausse des prix alimentaires d'avril 2023 à octobre 2026 de +4 % (indice INSEE Alimentation), appliquée automatiquement.</p>
                <p className="mt-2"><strong>Tolérance</strong> : de combien le menu peut dépasser le budget au maximum.</p>
                <p className="mt-2"><strong>Temps max</strong> : temps de préparation maximum par repas, en semaine et le week-end.</p>
                <p className="mt-2"><strong>Camping</strong> : avec des moyens de cuisson réduits (réchaud, pas de four), le menu se limite aux recettes réchaud + saladier et met en avant les recettes sans cuisson. Ton équipement habituel revient dès que tu le désactives.</p>
              </InfoTip>
            </div>
            {window.__V3_UI ? (
              /* V2.188.1 — Budget et temps en curseurs (choix de HedgeX, d'après la maquette d'Anyl). */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-card border border-line bg-surface-2/50 p-4 space-y-3">
                  <label className="block">
                    <span className="text-sm font-bold text-ink">Budget par semaine : {p.budgetWeekly || 0} €</span>
                    <input type="range" min={20} max={Math.max(600, p.budgetWeekly || 0)} step={5} value={p.budgetWeekly || 0}
                      onChange={e => updateProfile({budgetWeekly: parseInt(e.target.value) || 0})}
                      className="w-full mt-2 h-6 cursor-pointer" />
                  </label>
                  <p className="text-xs text-muted">Moyenne pour ton foyer : {rec.avg} €/sem{positioning ? ` · ton budget est ${positioning}` : ""}</p>
                  <div>
                    <p className="text-sm font-bold text-ink mb-2">Dépassement accepté</p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Dépassement accepté du budget">
                      {[[0, "Strict"], [5, "± 5 %"], [10, "± 10 %"], [15, "± 15 %"], [20, "± 20 %"]].map(([v, l]) => {
                        const on = (p.budgetTolerance ?? 10) === v;
                        return (
                          <button key={v} type="button" aria-pressed={on} onClick={() => updateProfile({budgetTolerance: v})}
                            className={`h-10 px-4 rounded-full text-sm font-bold border ${on ? "bg-brand text-brand-on border-brand" : "bg-surface text-ink border-line hover:border-brand"}`}>{l}</button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="rounded-card border border-line bg-surface-2/50 p-4 space-y-4">
                  <label className="block">
                    <span className="text-sm font-bold text-ink">Temps max en semaine : {p.maxPrepMinutes || 45} min</span>
                    <input type="range" min={10} max={Math.max(180, p.maxPrepMinutes || 0)} step={5} value={p.maxPrepMinutes || 45}
                      onChange={e => updateProfile({maxPrepMinutes: parseInt(e.target.value) || 45})}
                      className="w-full mt-2 h-6 cursor-pointer" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-bold text-ink">Temps max le week-end : {p.maxPrepMinutesWeekend ?? p.maxPrepMinutes ?? 90} min</span>
                    <input type="range" min={10} max={Math.max(180, p.maxPrepMinutesWeekend ?? 0)} step={5} value={p.maxPrepMinutesWeekend ?? p.maxPrepMinutes ?? 90}
                      onChange={e => updateProfile({maxPrepMinutesWeekend: parseInt(e.target.value) || 90})}
                      className="w-full mt-2 h-6 cursor-pointer" />
                  </label>
                  <p className="text-xs text-muted">Temps de préparation maximum par repas. Les recettes plus longues sont écartées dès que le choix le permet.</p>
                </div>
              </div>
            ) : (<>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-lg text-slate-500 dark:text-slate-400" aria-hidden="true">💰</span>Budget
                <input type="number" value={p.budgetWeekly} onChange={e=>updateProfile({budgetWeekly: parseInt(e.target.value)||0})}
                  className="border rounded px-2 py-1.5 w-20" />
                <span className="text-slate-500 dark:text-slate-400">€/sem</span>
              </label>
              <label className="flex items-center gap-2">
                Tolérance
                <select value={p.budgetTolerance ?? 10} onChange={e=>updateProfile({budgetTolerance: parseInt(e.target.value)||0})}
                  className="border rounded px-2 py-1.5">
                  <option value={0}>Stricte</option>
                  <option value={5}>± 5 %</option>
                  <option value={10}>± 10 %</option>
                  <option value={15}>± 15 %</option>
                  <option value={20}>± 20 %</option>
                </select>
              </label>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 -mt-1">
              Moyenne pour ton foyer : {rec.avg} €/sem{positioning ? ` · ton budget est ${positioning}` : ""}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <span className="flex items-center gap-2"><span className="text-lg text-slate-500 dark:text-slate-400" aria-hidden="true">⏱</span>Temps max</span>
              <span className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 whitespace-nowrap">Semaine
                <input type="number" value={p.maxPrepMinutes} onChange={e=>updateProfile({maxPrepMinutes: parseInt(e.target.value)||45})}
                  className="border rounded px-2 py-1.5 w-16" />
              </label>
              <label className="flex items-center gap-1.5 whitespace-nowrap">Week-end
                <input type="number" value={p.maxPrepMinutesWeekend ?? p.maxPrepMinutes ?? 90} onChange={e=>updateProfile({maxPrepMinutesWeekend: parseInt(e.target.value)||90})}
                  className="border rounded px-2 py-1.5 w-16" />
              </label>
              <span className="text-slate-500 dark:text-slate-400">min</span>
              </span>
            </div>
            </>)}
          </>);
        })()}
        <div className="flex items-center gap-2 text-sm">
          <span>Équipement{p.campingMode ? " : réchaud + saladier" : ""}</span>
          <button type="button" onClick={() => updateProfile({campingMode: !p.campingMode})} aria-pressed={!!p.campingMode}
            title="Mode vacances / camping : cuisine limitée au réchaud + saladier (explications dans la bulle « i »)"
            className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium ${p.campingMode
              ? "bg-emerald-100 dark:bg-emerald-900/60 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"
              : "border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"}`}>
            <span className="text-base">⛺</span> Camping{p.campingMode ? " ✓" : ""}
          </button>
        </div>
        <div className={p.campingMode ? "opacity-50 pointer-events-none" : ""}>
          <EquipmentTiles selected={p.equipment}
            onToggle={(id, active) => updateProfile({equipment: active ? p.equipment.filter(x => x !== id) : [...p.equipment, id]})} />
        </div>
      </div>
      {/* V2.75.0 (#79) — Section Ratios invités */}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-3">
        <h3 className="font-bold text-slate-800 dark:text-slate-100">🎉 Portions des invités</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Quand tu ajoutes des invités à un repas (bouton « Invités » sur le plat),
          les quantités et le budget sont ajustés avec ces portions.
          Change-les si tes invités habituels mangent plus ou moins.
          Repère : 1 = une portion d'adulte.
        </p>
        <div className="space-y-2">
          {GUEST_TYPES.map(t => {
            const ratios = p.guestRatios || defaultGuestRatios();
            const val = ratios[t.key] ?? t.defaultRatio;
            return (
              <div key={t.key} className="flex items-center gap-3">
                <span className="text-xl">{t.icon}</span>
                <label className="flex-1 text-sm">{t.label}</label>
                <input type="number" step="0.05" min="0" max="2"
                  value={val}
                  onChange={e => {
                    const v = parseFloat(e.target.value);
                    if (isNaN(v) || v < 0) return;
                    updateProfile({guestRatios: {...(p.guestRatios || defaultGuestRatios()), [t.key]: Math.min(2, v)}});
                  }}
                  className="border rounded px-2 py-1 w-24 text-right" />
                <button
                  onClick={() => updateProfile({guestRatios: {...(p.guestRatios || defaultGuestRatios()), [t.key]: t.defaultRatio}})}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline">
                  Défaut ({t.defaultRatio.toFixed(2)})
                </button>
              </div>
            );
          })}
        </div>
      </div>
      </fieldset>
      )}

      {/* Nouvelle interface : « Mon journal bien-être » (activation + saisie + historique). */}
      {section === "journal" && (<>
      <fieldset disabled={!full} title={lockTitle} className={`space-y-4 min-w-0 ${full ? "" : "opacity-70"}`}>
      {tileJournal}
      </fieldset>
      {p.journalEnabled && journal_ && journal_.setJournalField && (<>
        <JournalEntry state={state} currentWeekKey={journal_.weekKey} setJournalField={journal_.setJournalField} />
        <JournalHistory state={state} currentWeek={journal_.currentWeek} profile={state.profile} />
      </>)}
      </>)}

      {/* Technique (nouvelle interface) — classique : même ordre qu'avant. */}
      {(section === "all" || section === "technique") && (<>

      {/* V2.80.3 (#74) — Maintenance : purge des semaines orphelines shoppingDay */}
      {(() => {
        const sd2 = state.profile?.shoppingDay ?? 1;
        const orphanKeys = Object.keys(state.menus || {}).filter(wk => !isCurrentShoppingDayKey(wk, sd2));
        if (orphanKeys.length === 0) return null;
        return (
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-2">🧹 Maintenance</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
              <strong>{orphanKeys.length} semaine{orphanKeys.length > 1 ? "s" : ""}</strong> {orphanKeys.length > 1 ? "sont stockées" : "est stockée"} sous un ancien
              jour des courses (avant que tu le changes). Elles n'apparaissent plus dans le suivi
              mais prennent encore un peu de place sur cet appareil.
            </p>
            <button onClick={() => setPurgeOrphansOpen(true)}
              className="bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded text-sm font-medium">
              🗑 Voir et purger ({orphanKeys.length})
            </button>
          </div>
        );
      })()}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
        <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3">💾 Sauvegarde / restauration</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
          Tes données (foyer, menus, notes) restent dans ce navigateur, sur cet appareil.
          Pour les garder à l'abri ou les copier sur un autre appareil (iPad, iPhone, ordinateur…),
          exporte-les dans un fichier, envoie-le-toi (AirDrop, mail…), puis importe-le sur l'autre appareil.
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportData} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
            ⬇ Exporter mes données
          </button>
          {/* Pattern label+input : plus fiable que ref.click() (notamment iOS Safari). */}
          <label className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 rounded text-sm font-medium cursor-pointer inline-flex items-center">
            ⬆ Importer depuis un fichier
            {/* Android : le joker « tout type » fait ouvrir le sélecteur photos/caméra de Chrome
                au lieu des fichiers → types non-média uniquement. iOS garde le joker (validé). */}
            <input type="file" accept={/Android/i.test(navigator.userAgent) ? ".json,application/json,text/plain,application/octet-stream" : "application/json,.json,*/*"} onChange={onImportFile} className="sr-only" />
          </label>
          <button onClick={() => { setPasteMode(m => !m); setImportStatus(null); }} className="bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-100 px-4 py-2 rounded text-sm font-medium">
            {pasteMode ? "✕ Annuler" : "📋 Coller du texte"}
          </button>
        </div>
        {pasteMode && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Si le bouton « Importer depuis un fichier » ne réagit pas (ça arrive sur iPhone avec l'app installée),
              ouvre ton fichier de sauvegarde (.json) dans une app de notes ou un éditeur de texte,
              copie tout son contenu, puis utilise l'un des deux moyens ci-dessous.
            </p>
            <button
              onClick={tryPasteFromClipboard}
              className="bg-emerald-100 dark:bg-emerald-900 hover:bg-emerald-200 dark:bg-emerald-800 text-emerald-900 dark:text-emerald-100 px-3 py-1.5 rounded text-xs font-medium border border-emerald-300 dark:border-emerald-700"
            >
              📋 Coller depuis le presse-papier
            </button>
            <textarea
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              onPaste={e => {
                // Capture explicite du paste : sur certains browsers/PWAs, le
                // contenu collé n'arrive pas dans le state React via onChange,
                // d'où ce handler manuel.
                const t = e.clipboardData?.getData("text/plain");
                if (t) {
                  e.preventDefault();
                  setPasteText(t);
                }
              }}
              placeholder='Ou colle ici à la main (appui long → Coller)…'
              rows={6}
              className="w-full border border-slate-300 dark:border-slate-600 rounded px-2 py-1 text-xs font-mono"
            />
            <button
              onClick={handleImportFromPaste}
              disabled={!pasteText.trim()}
              className="bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white px-4 py-2 rounded text-sm font-medium"
            >
              Importer ce contenu
            </button>
          </div>
        )}
        {importStatus && (
          <div className={`mt-3 text-sm rounded px-3 py-2 border ${importStatus.type === "error" ? "bg-red-50 dark:bg-red-950 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200" : "bg-blue-50 border-blue-300 text-blue-800"}`}>
            {importStatus.msg}
          </div>
        )}
        <TransferCard
          getExportText={async () => JSON.stringify(await buildExportPayload())}
          onReceived={text => processImportText(text, "(code de transfert)")} />
      </div>
      {/* V3.0 Phase 0.7 — Restauration des snapshots auto (B1) + opt-in UI V3 (C2). */}
      <BackupRestoreCard />
{section === "all" && (<>
      {window.__SYNC_ENABLED && <FoyerLabCard state={state} update={update} />}
</>)}
      {/* Refonte design — V2.126.0 : nouvelle interface ouverte à tous en
          bêta (opt-in) ; retour à l'interface classique toujours possible. */}
      {true && (
        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-2">
          <h3 className="font-bold text-slate-800 dark:text-slate-100">✨ Interface</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {window.__V3_UI
              ? "Tu utilises la nouvelle interface. Tes données sont les mêmes : tu peux revenir en arrière à tout moment."
              : "Plus lisible, avec les photos des recettes, le planning jour par jour sur téléphone et une liste de courses pensée pour le magasin. Mêmes données, retour possible à tout moment."}
          </p>
          <button onClick={() => {
              try { localStorage.setItem("menu-ig-bas-v3ui", window.__V3_UI ? "off" : "on"); } catch (e) { /* stockage indisponible */ }
              window.location.reload();
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
            {window.__V3_UI ? "← Revenir à l'interface classique" : "✨ Essayer la nouvelle interface"}
          </button>
        </div>
      )}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
        <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-3">🔒 Données et confidentialité</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
          L'app garde tes données <strong>uniquement dans ton navigateur</strong>, sur cet appareil.
          Aucun serveur ne reçoit tes données, sauf si tu le choisis : un code de transfert (contenu chiffré sur ton appareil, effacé sous 24 h) ou la synchro du foyer partagé (foyer chiffré sur ton appareil, gardé tant que tu l'utilises). Dans les deux cas, le serveur ne peut pas lire le contenu.
        </p>
        <div className="bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded p-3 mb-3 text-xs text-emerald-900 dark:text-emerald-100">
          <span className="font-semibold">🔐 Chiffrement actif</span> — Tes données sont chiffrées sur
          ton appareil (AES 256 bits). La clé est rangée par le navigateur de façon à ne jamais pouvoir
          être copiée hors de cet appareil, même par un programme malveillant.
        </div>
        <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded p-3 mb-3 text-xs text-amber-900 dark:text-amber-100">
          <span className="font-semibold">⚠ Conseil important</span> — Si tu effaces les données du site dans
          ton navigateur, la clé part avec. Sur iPhone et iPad, Safari peut aussi effacer les données d'un site
          qu'on n'a pas ouvert depuis environ 7 jours.
          <strong> Exporte tes données régulièrement</strong> (section Sauvegarde plus haut) : c'est
          ton filet de sécurité en cas de pépin.
        </div>
        <div className="text-sm space-y-2 mb-3">
          <div className="font-semibold text-slate-700 dark:text-slate-200">Tes droits (RGPD) :</div>
          <ul className="list-disc list-inside text-slate-700 dark:text-slate-200 space-y-1 ml-1">
            <li><strong>Accès &amp; rectification</strong> : toutes tes données sont visibles et modifiables dans l'app (foyer, allergies, menus, notes…).</li>
            <li><strong>Effacement</strong> : bouton « Tout effacer » ci-dessous (zone dangereuse).</li>
            <li><strong>Portabilité</strong> : bouton « Exporter mes données » dans la section Sauvegarde plus haut, en fichier lisible.</li>
            <li><strong>Pas de profilage</strong>, rien n'est transmis à des tiers, aucune mesure d'audience.</li>
          </ul>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {state.consentedAt && <>Consentement initial donné le {new Date(state.consentedAt).toLocaleDateString("fr-FR")}.{" "}</>}
          Politique complète :{" "}
          <a href="https://github.com/RhoMark/menu-ig-bas/blob/main/PRIVACY.md"
            target="_blank" rel="noopener noreferrer"
            className="text-emerald-700 dark:text-emerald-300 underline">politique de confidentialité</a>.
        </p>
      </div>
      {/* V2.57.0 (issue #84) — Re-déclencher le tutoriel onboarding.
          Nouvelle interface : dans le menu « Aide → Tutoriel » (pas ici). */}
      {section === "all" && (
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5 space-y-2">
        <h3 className="font-bold text-slate-800 dark:text-slate-100">🎓 Aide & tutoriel</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Le tour guidé d'introduction (6 étapes pédagogiques) est affiché une seule fois après la création du foyer. Tu peux le rejouer à tout moment.
        </p>
        <button onClick={async () => {
          if (await askConfirm("Rejouer le tour guidé d'introduction (6 étapes) ?", {ok: "Rejouer"})) {
            update({hasSeenTutorial: false});
          }
        }} className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
          🎓 Refaire le tutoriel
        </button>
      </div>
      )}
      <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 p-5">
        <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-1">Zone dangereuse</h3>
        <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">Efface toutes les données de l'app sur cet appareil. Exporte-les d'abord si tu veux pouvoir revenir en arrière.</p>
        <button onClick={resetAll} className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded">
          Tout effacer et recommencer
        </button>
      </div>
      </>)}

      {pendingAllergy && (
        <Modal className="bg-black/50 items-center justify-center p-4" onClose={cancelPendingAllergy} onClick={cancelPendingAllergy}>
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-md w-full p-5" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-red-800 dark:text-red-200 mb-3">⚠ Confirmer une allergie médicale</h3>
            <p className="text-sm text-slate-700 dark:text-slate-200 mb-3">
              Vous allez ajouter <strong>{dataRef.allergenLabel(pendingAllergy.allergenId)}</strong>
              {pendingAllergy.scope === "member"
                ? <> aux allergies de <strong>{pendingAllergy.memberName}</strong>.</>
                : <> aux allergies de <strong>toute la famille</strong>.</>}
            </p>
            <div className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded p-3 text-sm text-amber-900 dark:text-amber-100 mb-4">
              Confirmez qu'il s'agit bien d'une <strong>allergie ou intolérance médicale</strong>, pas d'une simple préférence (goût, éthique, religion). Pour une simple préférence, utilisez plutôt la rubrique <strong>{window.__V3_UI ? "« Ce qu'on évite par goût » (ou « Évite » dans la fiche du membre)" : "« Exclusions préférentielles » ci-dessous"}</strong> : ces ingrédients seront évités, mais pourront être proposés en dernier recours si la base devient trop restreinte.
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={cancelPendingAllergy} className="px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded">Annuler</button>
              <button onClick={confirmPendingAllergy} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded font-medium">Oui, c'est une allergie médicale</button>
            </div>
          </div>
        </Modal>
      )}

      {pendingImport && (
        <Modal className="bg-black/50 items-center justify-center p-4" onClose={cancelImport} onClick={cancelImport}>
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 max-w-md w-full p-5" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-3">Confirmer l'import</h3>
            <div className="text-sm text-slate-700 dark:text-slate-200 space-y-1 mb-4">
              <div>📄 Fichier : <span className="font-mono text-xs break-all">{pendingImport.fileName}</span></div>
              <div>📅 Date d'export : {pendingImport.payload.exportedAt?.slice(0, 19).replace("T", " ") || "?"}</div>
              <div>🏷 Version d'origine : {pendingImport.payload.appVersion || "?"}</div>
            </div>
            <div className="bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded p-3 text-sm text-amber-900 dark:text-amber-100 mb-4">
              ⚠ Tes données actuelles (foyer, menus, notes) seront <strong>remplacées</strong>. C'est définitif : exporte-les d'abord si tu veux garder l'état actuel.
            </div>
            {state._households?.[state._session?.activeHouseholdId]?.syncMeta?.hid && pendingImport.payload.data?.schema === 2 && (
              <div className="bg-sky-50 dark:bg-sky-950 border border-sky-300 dark:border-sky-700 rounded p-3 text-sm text-sky-900 dark:text-sky-100 mb-4">
                🏠 Cet appareil reste dans le foyer partagé : les données importées seront envoyées aux autres appareils du foyer. Les allergies déjà connues sont conservées.
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <button onClick={cancelImport} className="px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded">
                Annuler
              </button>
              <button onClick={confirmImport} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded font-medium">
                Confirmer l'import
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* V2.80.3 (#74) — Modal d'aperçu et purge des semaines orphelines shoppingDay */}
      {purgeOrphansOpen && (() => {
        const sd3 = state.profile?.shoppingDay ?? 1;
        const orphanKeys = Object.keys(state.menus || {}).filter(wk => !isCurrentShoppingDayKey(wk, sd3)).sort().reverse();
        const orphanInfos = orphanKeys.map(wk => {
          const slotsObj = state.menus[wk] || {};
          let filled = 0;
          DAYS.forEach(d => {
            const sl = slotsObj[d] || {};
            ["breakfast","lunch","dinner","snack","dessert"].forEach(k => { if (sl[k]) filled++; });
          });
          return {wk, filled};
        });
        const close = () => { setPurgeOrphansOpen(false); setPurgeConfirmed(false); };
        const exportOrphans = () => {
          const subset = Object.fromEntries(orphanKeys.map(k => [k, state.menus[k]]));
          const appVersion = (document.title.match(/V(\d+\.\d+\.\d+)/)?.[1]) || "?";
          const payload = {
            schema: "menu-ig-bas-orphan-weeks",
            schemaVersion: 1,
            exportedAt: new Date().toISOString(),
            appVersion,
            shoppingDayCurrent: sd3,
            menus: subset,
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"});
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `mijoterie-semaines-orphelines-${new Date().toISOString().slice(0,10)}.json`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        };
        const doPurge = () => {
          update(s => ({menus: Object.fromEntries(Object.entries(s.menus || {}).filter(([k]) => isCurrentShoppingDayKey(k, sd3)))}));
          close();
        };
        return (
          <Modal className="bg-black/50 items-center justify-center p-4" onClose={close} onClick={close}>
            <div className="bg-white dark:bg-slate-800 rounded-lg shadow-xl border border-slate-200 dark:border-slate-700 p-5 max-w-lg w-full max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-lg font-bold">🧹 Purger les semaines orphelines</h3>
                <button onClick={close} className="text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300">✕</button>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
                <strong>{orphanKeys.length}</strong> semaine{orphanKeys.length > 1 ? "s" : ""} {orphanKeys.length > 1 ? "ont été générées" : "a été générée"} sous un ancien jour des courses.
                La suppression est <strong>définitive</strong> — un export JSON est recommandé avant pour pouvoir restaurer ces données si besoin.
              </p>
              <div className="border border-slate-200 dark:border-slate-700 rounded p-2 max-h-48 overflow-y-auto mb-3 bg-slate-50 dark:bg-slate-900">
                <ul className="text-xs space-y-1">
                  {orphanInfos.map(info => (
                    <li key={info.wk} className="flex justify-between font-mono">
                      <span>📅 {info.wk}</span>
                      <span className="text-slate-500 dark:text-slate-400">{info.filled} repas prévu{info.filled > 1 ? "s" : ""}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button onClick={exportOrphans}
                className="w-full mb-3 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-sm font-medium">
                💾 Exporter ces semaines en JSON (sauvegarde recommandée)
              </button>
              <label className="flex items-start gap-2 mb-3 cursor-pointer p-2 rounded border bg-amber-50 dark:bg-amber-950 border-amber-300 dark:border-amber-700">
                <input type="checkbox" checked={purgeConfirmed} onChange={e => setPurgeConfirmed(e.target.checked)} className="mt-0.5" />
                <span className="text-xs text-amber-900 dark:text-amber-100">
                  Je comprends que cette suppression est <strong>définitive</strong> et que je ne pourrai plus récupérer ces semaines
                  (sauf si j'ai exporté le JSON ci-dessus).
                </span>
              </label>
              <div className="flex gap-2 justify-end">
                <button onClick={close} className="px-4 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-600 rounded">
                  Annuler
                </button>
                <button onClick={doPurge} disabled={!purgeConfirmed}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 dark:disabled:bg-slate-600 disabled:cursor-not-allowed text-white rounded font-medium">
                  🗑 Supprimer définitivement
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
}

// V2.91.0 (#22) — Overlay fixé pendant la génération PDF. Volontairement
// `position: fixed` + `print:hidden` pour qu'il ne soit pas capté par
// html2canvas (qui ne snapshot que le contenu .print-page).
// V2.131.1 — z-[70] : au-dessus de la fiche recette plein écran (z-50), sinon
// invisible pendant la préparation (boutons grisés seuls → « l'app plante »).
function PdfGeneratingOverlay({label = "Génération du PDF en cours…"}) {
  return (
    <div role="status" className="fixed bottom-4 right-4 z-[70] bg-emerald-600 text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-2 text-sm print:hidden"
         style={{position: "fixed"}}>
      <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
      <span>{label}</span>
    </div>
  );
}

// V2.110.2 — Après le dialogue d'impression (iOS surtout), la page A4 reste
// affichée : on indique comment revenir (cf. returnAfterPrint).
function PrintReturnHint() {
  return (
    <div className="fixed bottom-4 z-50 bg-slate-800 text-white px-4 py-3 rounded-lg shadow-lg text-sm no-print"
         style={{position: "fixed", left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap"}}>
      ← Touche l'écran pour revenir à l'app
    </div>
  );
}

// ----- Print: Menu A4 paysage -----------------------------------------------
function PrintMenuPage({weekStart, menu, profile}) {
  const mult = totalEquivalents(profile);
  // Construit les lignes à imprimer selon la config (goûter, placement dessert)
  const rows = [];
  rows.push({key:"breakfast", label:"Petit-déjeuner", icon:"☀"});
  rows.push({key:"lunch", label:"Déjeuner", icon:"🥗"});
  if ((profile.dessertTime || "dinner") === "lunch") {
    rows.push({key:"dessert", label:"Dessert", icon:"🍰"});
  }
  if (profile.snackEnabled) {
    rows.push({key:"snack", label:"Goûter", icon:"🍪"});
  }
  rows.push({key:"dinner", label:"Dîner", icon:"🌙"});
  if ((profile.dessertTime || "dinner") === "dinner") {
    rows.push({key:"dessert", label:"Dessert", icon:"🍰"});
  }
  // V2.16.0 : on force bg-white dark:bg-slate-800 + text-slate-900 sur le wrapper d'impression
  // pour que la prévisualisation reste lisible même quand l'app est en mode
  // sombre (sinon le body en bg-slate-900 transparait derrière la table A4).
  return (
    <div className="print-page p-6 text-[10pt] font-sans bg-white text-slate-900">
      <style>{`
        @page { size: A4 landscape; margin: 1cm; }
        body { background: white !important; }
      `}</style>
      <div className="flex justify-between items-end mb-3 border-b-2 border-emerald-700 pb-2">
        <div>
          <h1 className="text-xl font-bold text-emerald-800 dark:text-emerald-200">La Mijoterie — Semaine du {formatShort(weekStart)} au {formatShort(addDays(weekStart,6))}</h1>
          <p className="text-xs text-slate-600 dark:text-slate-300">{profile.members.length} pers. (≈ {mult.toFixed(1)} adultes équivalents) · {SEASON_FR[getSeason(weekStart)]}</p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">Imprimé le {new Date().toLocaleDateString("fr-FR")}</div>
      </div>
      {(() => {
        // V2.35.0 — weekStart pointe sur le lendemain du shoppingDay (=
        // premier jour de la semaine de menus), donc addDays(weekStart, i)
        // donne directement la date du i-ème jour. Cohérent avec MenuView.
        const orderedPrint = daysOrderedFor(profile?.shoppingDay ?? 1);
        return (
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-emerald-700 text-white">
            <th className="border border-emerald-800 p-1 w-[90px]"></th>
            {orderedPrint.days.map((d,i) => (
              <th key={d} className="border border-emerald-800 p-1">
                <div className="capitalize">{d}</div>
                <div className="text-[8pt] font-normal opacity-80">{formatShort(addDays(weekStart,i))}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(m => (
            <tr key={m.key}>
              <td className={`border border-slate-300 dark:border-slate-600 p-1 font-bold ${m.key === "dessert" ? "bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200" : m.key === "snack" ? "bg-amber-50 dark:bg-amber-950" : "bg-slate-100 dark:bg-slate-700"}`}>{m.icon} {m.label}</td>
              {orderedPrint.days.map(d => {
                const slot = menu[d] || {};
                // V2.101.7 — Rendu des repas de FÊTE dans le menu imprimé. Les
                // recettes festives vivent dans slot.feast (entrée/plat/dessert),
                // pas dans slot[meal] : l'ancien code affichait donc "—" pour un
                // repas de fête. On affiche aussi le nombre d'invités du slot
                // (fête ou repas normal) pour que le papier reflète les convives.
                const feastObj = slotFeastObj(slot);
                let cellRecipes = [];
                let feastMark = false;
                let guestN = 0;
                if (feastObj && feastObj.services >= 2 && feastObj.meal === m.key) {
                  cellRecipes = [feastObj.entryId, feastObj.mainId].filter(Boolean).map(id => RECIPES.find(x => x.id === id)).filter(Boolean);
                  feastMark = true; guestN = totalGuestCount(feastObj.guests);
                } else if (feastObj && feastObj.services >= 2 && m.key === "dessert" && feastObj.dessertId) {
                  cellRecipes = [RECIPES.find(x => x.id === feastObj.dessertId)].filter(Boolean);
                  feastMark = true; guestN = totalGuestCount(feastObj.guests);
                } else {
                  const r = RECIPES.find(x => x.id === slot[m.key]);
                  if (r) { cellRecipes = [r]; guestN = totalGuestCount(slot.guests?.[m.key]); }
                }
                return (
                  <td key={d} className={`border border-slate-300 dark:border-slate-600 p-1 align-top ${(feastMark || m.key === "dessert") ? "bg-rose-50 dark:bg-rose-950/30" : ""}`}>
                    {cellRecipes.length > 0 ? (
                      <>
                        {(feastMark || guestN > 0) && (
                          <div className="text-[8pt] font-bold text-rose-700 dark:text-rose-300 mb-1">
                            {feastMark ? "🍾 Fête" : ""}{guestN > 0 ? `${feastMark ? " · " : ""}👥 +${guestN} invité${guestN>1?"s":""}` : ""}
                          </div>
                        )}
                        {cellRecipes.map((r, ri) => (
                          <div key={ri} className={ri > 0 ? "mt-1 pt-1 border-t border-dashed border-slate-200 dark:border-slate-700" : ""}>
                            <div className="font-medium">
                              {r.name}
                              {recipeAdvanceInfo(r) && (
                                <span className="ml-1 text-amber-700 dark:text-amber-300" title={`À préparer ${recipeAdvanceInfo(r).label}`}>
                                  {recipeAdvanceInfo(r).icon}
                                </span>
                              )}
                            </div>
                            <div className="text-[8pt] text-slate-500 dark:text-slate-400">
                              ⏱{recipeActiveMinutes(r)}min
                              {recipeRestMinutes(r) > 0 && ` +${recipeRestMinutes(r)>=60?Math.round(recipeRestMinutes(r)/60*10)/10+'h':recipeRestMinutes(r)+'min'} repos`}
                              {' · '}{r.kcal}kcal
                              {recipeAdvanceInfo(r) && (
                                <span className="text-amber-700 dark:text-amber-300 font-bold"> · {recipeAdvanceInfo(r).shortLabel} avance</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </>
                    ) : <span className="text-slate-400 dark:text-slate-500 italic">—</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
        );
      })()}
      <p className="text-[8pt] text-slate-500 dark:text-slate-400 mt-3 text-center">{MADE_WITH} · {(/V\d+\.\d+\.\d+/.exec(document.title)?.[0]) || ""}</p>
    </div>
  );
}

// ----- Print: Shopping list ------------------------------------------------
// On exclut les articles déjà cochés (« j'ai dans le placard ») de l'impression.
function PrintShoppingPage({weekStart, menu, profile, pantryChecks, manualItems}) {
  const byCatRaw = aggregateShoppingList(menu, profile);
  let skipped = 0;
  const byCat = {};
  Object.entries(byCatRaw).forEach(([cat, list]) => {
    const filtered = list.filter(it => {
      const k = `${it.name}|${it.unit}`;
      if (pantryChecks[k]) { skipped++; return false; }
      return true;
    });
    if (filtered.length) byCat[cat] = filtered;
  });
  return (
    <div className="print-page p-6 text-[10pt] bg-white text-slate-900">
      <style>{`
        @page { size: A4 portrait; margin: 1.2cm; }
        body { background: white !important; }
      `}</style>
      <div className="border-b-2 border-amber-600 pb-2 mb-3">
        <h1 className="text-xl font-bold text-amber-800 dark:text-amber-200">🛒 Liste de courses — Semaine du {formatShort(weekStart)}</h1>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {profile.members.length} personne(s) · Imprimé le {new Date().toLocaleDateString("fr-FR")}
          {skipped > 0 && <span className="ml-2 text-emerald-700 dark:text-emerald-300">· {skipped} article(s) déjà coché(s) exclu(s)</span>}
        </p>
      </div>
      <div className="columns-2 gap-6">
        {Object.entries(byCat).map(([cat, list]) => {
          const useSubgroups = profile?.shoppingSubgroups !== false;
          const groups = useSubgroups ? groupItemsBySubgroup(cat, list) : null;
          return (
            <div key={cat} className="mb-4 break-inside-avoid">
              <h2 className="font-bold text-slate-800 dark:text-slate-100 border-b border-slate-400 mb-1">{dataRef.categoryLabel(cat)}</h2>
              {groups && groups.length > 1 ? (
                <div className="space-y-2">
                  {groups.map(g => (
                    <div key={g.id}>
                      <h3 className="text-[8pt] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold">{g.label}</h3>
                      <ul className="text-[9.5pt]">
                        {g.items.map((it,i) => (
                          <li key={`${g.id}_${i}`} className="flex items-baseline gap-2 py-0.5">
                            <span className="inline-block border border-slate-400 w-3 h-3 flex-shrink-0"></span>
                            <span className="flex-1">{it.label || it.name}</span>
                            <span className="font-mono text-slate-700 dark:text-slate-200 text-[9pt]">{formatQtyShopping(it.qty, it.unit, it.name, it.category)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <ul className="text-[9.5pt]">
                  {list.map((it,i) => (
                    <li key={i} className="flex items-baseline gap-2 py-0.5">
                      <span className="inline-block border border-slate-400 w-3 h-3 flex-shrink-0"></span>
                      <span className="flex-1">{it.label || it.name}</span>
                      <span className="font-mono text-slate-700 dark:text-slate-200 text-[9pt]">{formatQtyShopping(it.qty, it.unit, it.name, it.category)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {/* V2.99.81 (#97) — Ajouts manuels (hors recettes) repris dans le PDF /
          l'impression : une ligne saisie = un article coché à la main. */}
      {(manualItems || "").split("\n").map(l => l.trim()).filter(Boolean).length > 0 && (
        <div className="mt-2 break-inside-avoid">
          <h2 className="font-bold text-slate-800 border-b border-slate-400 mb-1">✍ Mes ajouts</h2>
          <ul className="text-[9.5pt] columns-2 gap-6">
            {(manualItems || "").split("\n").map(l => l.trim()).filter(Boolean).map((line, i) => (
              <li key={i} className="flex items-baseline gap-2 py-0.5 break-inside-avoid">
                <span className="inline-block border border-slate-400 w-3 h-3 flex-shrink-0"></span>
                <span className="flex-1">{line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[8pt] text-slate-500 mt-3 text-center">{MADE_WITH}</p>
    </div>
  );
}

// ============================================================================
ReactDOM.createRoot(document.getElementById("root")).render(<AppLoader />);
