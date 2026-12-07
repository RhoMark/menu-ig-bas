#!/usr/bin/env python3
"""lint-new-recipes.py — Pre-flight validator pour les nouveaux Lots de recettes.

Usage :
    python3 scripts/lint-new-recipes.py /tmp/lot65-recipes.py
    python3 scripts/lint-new-recipes.py /tmp/lot65-recipes.py --cell italien/breakfast
    python3 scripts/lint-new-recipes.py /tmp/lot65-recipes.py --varname LOT65

12 checks bloquants avant injection :
 1. Schéma JSON (champs obligatoires, types, vocabulary fermé)
 2. IDs uniques + format (b/l/d/s/des + numéro)
 3. Cellule cible respectée (cuisine × type)
 4. Dénominations qualifiées (V2.43.0+) — "Lait" seul interdit
 5. Allergens auto-déduits (saumon → fish obligatoire)
 6. Tags cohérents (vegan + viande = erreur)
 7. CG estimée par recette (bloque si > seuil mealType)
 8. Couverture data-glycemic (ingrédients hors base signalés)
 9. Macros minimales (≥80% ingrédients calculables)
10. rest/advance cohérents, et toute attente obligatoire écrite dans les étapes
    (frigo, repos, trempage, congélateur…) reportée dans `rest` / `advance`
11. Doublons (Jaccard sur ingrédients vs catalogue existant)
12. Saisonnalité (avertit si la saison à venir n'est pas couverte)

Exit code :
    0  → tout vert, injection autorisée
    1  → warnings seulement, injection à valider à la main
    2  → erreurs bloquantes, injection interdite
"""

import sys
import re
import json
import argparse
import datetime as dt
import unicodedata
from pathlib import Path
from importlib import util as importlib_util

# ────────────────────────── COULEURS CONSOLE ──────────────────────────
RESET = "\033[0m"
RED = "\033[91m"
GREEN = "\033[92m"
YELLOW = "\033[93m"
BLUE = "\033[94m"
CYAN = "\033[96m"
BOLD = "\033[1m"
DIM = "\033[2m"

# ────────────────────────── RÉFÉRENCE ──────────────────────────
# Source UNIQUE des vocabulaires fermés : scripts/vocab.py. Partagé avec
# validate-recipe-data.py → impossible de diverger (cf. bug allergène V2.99.76).
# allergens / cuisines sont DÉRIVÉS de index.html (UI = source de vérité).
import vocab
from recipes_store import load_items, recipes_path_for  # catalogue data/recipes.js (V2.115.0)
VALID_TYPES = vocab.TYPES
VALID_CUISINES = vocab.cuisines()
VALID_SEASONS = vocab.SEASONS            # inclut "all" (recette toutes saisons)
VALID_SEASONS_CONCRETE = vocab.SEASONS_CONCRETE
VALID_DIFFICULTIES = vocab.DIFFICULTIES
VALID_EQUIPMENT = vocab.EQUIPMENT
VALID_ALLERGENS = vocab.allergens()
VALID_CATEGORIES = vocab.categories()  # rayons (V2.133.0 : « bakery » passait le lint, refusé par validate)

# V2.99.63 — Fractions hardcodées dans les steps (retour HedgeX 2026-05-26).
# Pattern bug : step dit « le demi-œuf battu » alors que la liste d'ingrédients
# scalée pour la famille affiche par ex. 2 œufs (cf. d99). La step ne suit pas
# le scaling. WARN level : peut aussi être un split intra-recette légitime
# (« la moitié pour la garniture, le reste pour la sauce ») → à juger à l'œil.
HARDCODED_FRACTION_NOUNS = (
    r"o?euf|œuf|citron|orange|pomme|tomate|oignon|tranche|gousse|carotte|"
    r"courgette|aubergine|poivron|concombre|avocat|mangue|melon|banane|"
    r"pasteque|pastèque|ananas|kiwi|ail|fenouil|navet|radis|panais"
)
HARDCODED_FRACTION_RE = re.compile(
    r"\b(?:demi[- ]|moitié\s+de\s+l[' ’]|½\s*|1/2\s+|¼\s*|1/4\s+|quart\s+(?:de|d[' ’]\s*))"
    r"(?:du?\s+|d[' ’]\s*)?"
    rf"({HARDCODED_FRACTION_NOUNS})s?\b",
    flags=re.IGNORECASE
)

# Champs obligatoires
REQUIRED_FIELDS = ["id", "name", "type", "cuisine", "seasons", "prep", "cook",
                   "diff", "cost", "kcal", "tags", "eq", "allergens", "ing", "steps"]

# Dénominations génériques interdites (V2.43.0+) si seules.
# Le regex matche "Lait" tout seul mais pas "Lait demi-écrémé".
GENERIC_NAMES_FORBIDDEN = {
    "lait": ["demi-écrémé", "demi-ecreme", "écrémé", "ecreme", "entier", "amande",
             "coco", "soja", "avoine", "riz", "noisette", "noix"],
    "riz": ["basmati", "long", "rond", "complet", "brun", "noir", "sauvage",
            "soufflé", "soufle", "gluant", "thaï", "thai",
            # V2.133.0 — variétés précises, achetables telles quelles
            "arborio", "carnaroli", "aplati", "poha"],
    "pâtes": ["complètes", "completes", "intégrales", "integrales", "sarrasin",
              "épeautre", "epeautre"],
    "pates": ["complètes", "completes", "intégrales", "integrales", "sarrasin",
              "épeautre", "epeautre"],
    "farine": ["t80", "t110", "t150", "pois chiche", "épeautre", "epeautre",
               "sarrasin", "amande", "coco", "complète", "complete", "maïs",
               "mais", "manioc", "riz", "mochiko", "châtaigne", "chataigne",
               "lentille", "millet", "blé complet", "ble complet"],
    "yaourt": ["nature", "grec", "brassé", "brasse", "brebis", "chèvre", "chevre",
               "végétal", "vegetal", "amande", "coco", "soja"],
    "beurre": ["doux", "demi-sel", "salé", "sale", "clarifié", "clarifie",
               "amande", "cacahuète", "cacahuete"],
    "pain": ["complet", "levain", "seigle", "pita", "naan", "tortilla",
             "blé entier", "ble entier", "intégral", "integral", "épeautre", "epeautre",
             "sarrasin"],
    "sucre": ["roux", "complet", "coco", "muscovado", "rapadura", "glace"],
    "huile": ["olive", "colza", "sésame", "sesame", "coco", "noix", "tournesol",
              "argan", "lin", "avocat", "noisette"],
}

# Map ingrédient (keyword) → allergen obligatoire
ALLERGEN_TRIGGERS = {
    "fish": ["saumon", "thon", "sardine", "maquereau", "cabillaud", "morue",
             "lieu", "merlu", "haddock", "anchois", "hareng", "truite", "loup",
             "dorade", "rouget", "sole", "limande", "bar", "carrelet", "poisson",
             "dashi", "bonite", "nuoc", "nuoc-mâm", "nuoc mam",
             # V2.140.6 — variantes trouvées en unifiant les noms de la liste de courses
             "daurade", "tilapia", "lotte", "espadon", "colin", "turbot", "raie",
             "églefin", "eglefin", "sandre", "brochet", "mulet", "flétan", "fletan", "surimi", "tarama"],
    # V2.129.0 — liste UE des 14 allergènes (règlement INCO 1169/2011, annexe II) :
    # crustacés et mollusques séparés, + arachide, céleri, lupin, sulfites.
    "shellfish": ["crevette", "gambas", "crabe", "homard", "langouste", "langoustine",
                  "écrevisse", "ecrevisse", "fruits de mer"],
    "molluscs": ["huître", "huitre", "moule", "coquillage", "calamar", "encornet", "poulpe",
                 "seiche", "saint-jacques", "pétoncle", "petoncle", "palourde", "coque",
                 "bulot", "bigorneau", "escargot", "sauce d'huître", "fruits de mer",
                 "calmar", "saint jacques", "st-jacques"],
    "peanuts": ["cacahuète", "cacahuete", "arachide"],
    # Céleri : aussi dans les bouillons du commerce (cubes, fonds) → `bouillon`.
    "celery": ["céleri", "celeri", "bouillon", "fond de volaille", "fond de veau"],
    "lupin": ["lupin"],
    # Sulfites (> 10 mg/kg) : vin, vinaigres de vin / balsamique / cidre / xérès,
    # fruits secs sulfités, moutarde (disulfite), mirin, cornichons.
    "sulphites": ["vin", "vinaigre de vin", "vinaigre balsamique", "vinaigre de cidre",
                  "vinaigre de xérès", "vinaigre de xeres", "vinaigre de framboise",
                  "abricot sec", "abricots secs", "raisins secs", "raisin sec", "sultanine",
                  "moutarde", "mirin", "cornichon"],
    "eggs": ["œuf", "oeuf", "jaune d'œuf", "blanc d'œuf", "jaune d'oeuf", "blanc d'oeuf",
             "mayonnaise", "mayo", "meringue", "boudoir", "biscuit cuillère", "biscuits cuillère",
             "tagliatelles fraîches", "pâtes fraîches", "pates fraiches"],
    "lactose": ["lait", "yaourt", "skyr", "fromage", "crème", "creme", "beurre", "mascarpone",
                "ricotta", "feta", "parmesan", "comté", "comte", "mozzarella", "burrata",
                "chèvre", "chevre", "brebis", "emmental", "gruyère", "gruyere",
                "cheddar", "manchego",
                "ghee", "paneer", "labneh", "kéfir", "kefir", "halloumi", "cottage", "taleggio",
                "fontina", "pecorino", "tomme", "reblochon", "crottin", "brie", "raclette",
                "cancoillotte", "kashkaval", "cotija", "faisselle", "petit-suisse"],
    "gluten": ["farine", "pain", "pâtes", "pates", "boulgour", "couscous",
               "semoule", "soba", "épeautre", "epeautre", "seigle", "orge",
               "tortilla", "pita", "brick", "filo", "biscuit", "brioche",
               "baguette", "spaghetti", "tagliatelle", "lasagne", "penne",
               # V2.130.0 — avoine = céréale à gluten (règlement INCO 1169/2011,
               # annexe II) sauf avoine certifiée « sans gluten » ; sauce soja
               # classique = brassée avec du blé (le tamari, souvent sans blé, est exclu).
               "avoine", "sauce soja", "ponzu",
               # V2.140.6 — « Boulghour » n'était pas reconnu (d34 sans gluten !)
               "boulghour", "bulgur", "freekeh", "frik", "blé", "chapelure", "crozet", "orzo",
               "orecchiette", "linguine", "linguini", "bucatini", "nouilles de blé",
               "vermicelles de blé", "berkoukes", "gressin", "naan", "chapati", "won-ton",
               "gyoza", "seitan", "ramen", "udon", "panko", "speculoos", "boudoir", "gochujang"],
    "nuts": ["amande", "noix", "noisette", "pistache", "cajou", "pécan", "pecan",
             "macadamia", "praline", "praliné", "gianduja", "amaretti", "frangipane"],
    "soy": ["soja", "tofu", "tempeh", "miso", "sauce soja", "edamame", "lait de soja",
            "shoyu", "natto", "doenjang", "gochujang"],
    "sesame": ["sésame", "sesame", "tahin", "tahini", "huile de sésame", "huile de sesame",
               "zaatar", "za'atar", "gomasio", "halva"],
    "mustard": ["moutarde"],
}

# Tags incompatibles
TAG_CONFLICTS = [
    # (tag1, allergens_qui_interdisent_tag1)
    ("vegan", ["fish", "shellfish", "molluscs", "eggs", "lactose"]),
    ("vegetarian", ["fish", "shellfish", "molluscs"]),
]

# Seuils CG par mealType (Harvard / GIF Sydney / CLAUDE.md)
CG_THRESHOLDS = {
    "breakfast": 9,   # 6-9
    "lunch":     14,  # 12-14 (sensibilité optimale midi)
    "dinner":    10,  # 8-10 (sensibilité réduite soir)
    "snack":     6,   # 4-6
    "dessert":   8,   # < 8
}

# Saison à venir selon date courante (HedgeX rule)
def upcoming_season(today=None):
    if today is None:
        today = dt.date.today()
    m = today.month
    # avril-juin → été ; juillet-septembre → automne ; octobre-décembre → hiver ; janvier-mars → printemps
    if m in (4, 5, 6): return "summer"
    if m in (7, 8, 9): return "autumn"
    if m in (10, 11, 12): return "winter"
    return "spring"

# ────────────────────────── HELPERS ──────────────────────────
def canonical(name):
    n = (name or "").strip().lower()
    n = n.replace('œ', 'oe').replace('æ', 'ae')
    n = ''.join(c for c in unicodedata.normalize('NFD', n) if unicodedata.category(c) != 'Mn')
    n = re.sub(r'\s*\([^)]*\)\s*', ' ', n)
    n = re.sub(r',.*$', '', n)
    n = re.sub(r'\ben poudre\b', ' ', n)
    n = re.sub(r'\bmoulu[es]?\b', ' ', n)
    n = re.sub(r'\s+', ' ', n).strip()
    return n

def lookup_glycemic(name, glyc_map):
    """Réplique la logique JS V2.99.18 (fallback étendu)."""
    c = canonical(name)
    if c in glyc_map: return glyc_map[c]
    # Strip prep
    PREP = re.compile(r'\b(rape|rapee|hache|hachee|emince|emincee|coupe|coupee|pele|pelee)\b')
    s = PREP.sub('', c).strip()
    if s and s in glyc_map: return glyc_map[s]
    # Strip qualifiers
    QUAL = re.compile(r'\s+(complet|complete|vert|verte|rouge|rouges|jaune|rose|mur|mure|frais|fraiche|sec|seche|leger|legere|doux|douce|ferme|nature|denoyaute|denoyautee|grille|grillee|cuit|cuite|fume|fumee)$')
    nq = QUAL.sub('', s).strip()
    nq = QUAL.sub('', nq).strip()
    if nq and nq in glyc_map: return glyc_map[nq]
    if nq and nq.endswith('s') and len(nq) > 3 and nq[:-1] in glyc_map: return glyc_map[nq[:-1]]
    # Pluriel naïf
    if s.endswith('s') and len(s) > 3 and s[:-1] in glyc_map: return glyc_map[s[:-1]]
    return None

NEGLIGIBLE_NUTRI = [
    "glacon", "eau", "eau de rose", "eau de fleur d'oranger", "eau froide",
    "eau bouillante", "eau chaude", "eau tiede", "feuille de laurier", "laurier",
    "herbes de provence", "bouquet garni", "clou de girofle", "girofle",
    "piment d'espelette", "piment doux", "piment vert", "piment rouge", "piment",
    "petale", "fleur", "colorant", "extrait", "vanille", "vanille en gousse",
    "gousse de vanille", "feuille de gelatine", "gelatine", "agar-agar",
    "bicarbonate de sodium", "bicarbonate", "sel", "fleur de sel", "sel fin",
    "sel noir kala namak", "poivre", "poivre noir", "poivre blanc",
]
def is_negligible(canon_name):
    if canon_name in NEGLIGIBLE_NUTRI: return True
    return any(k in canon_name for k in NEGLIGIBLE_NUTRI if len(k) >= 5)

def load_lot(path, varname):
    """Charge dynamiquement le fichier Python contenant LOTxx."""
    p = Path(path).resolve()
    if not p.exists():
        print(f"{RED}❌ Fichier introuvable : {p}{RESET}")
        sys.exit(2)
    spec = importlib_util.spec_from_file_location("lot_module", p)
    mod = importlib_util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, varname):
        # Auto-detect une variable commençant par LOT
        candidates = [k for k in dir(mod) if k.startswith("LOT") and isinstance(getattr(mod, k), list)]
        if candidates:
            varname = candidates[0]
            print(f"{DIM}  ↳ variable auto-détectée : {varname}{RESET}")
        else:
            print(f"{RED}❌ Variable {varname} introuvable dans {p}{RESET}")
            sys.exit(2)
    return getattr(mod, varname)

def load_existing_data(repo_root):
    index = Path(repo_root) / "index.html"
    content = index.read_text(encoding="utf-8")
    recipes = load_items(recipes_path_for(index))
    m = re.search(r'<script type="application/json" id="data-glycemic">\s*(\{.*?\})\s*</script>', content, re.DOTALL)
    glyc = json.loads(m.group(1))["items"]
    glyc_map = {canonical(it["id"]): it for it in glyc}
    return recipes, glyc_map

def jaccard(a, b):
    if not a or not b: return 0.0
    sa, sb = set(a), set(b)
    return len(sa & sb) / len(sa | sb)

# ────────────────────────── CHECKS ──────────────────────────
class Report:
    def __init__(self):
        self.errors = []
        self.warnings = []
        self.infos = []

    def err(self, rid, msg):
        self.errors.append((rid, msg))
    def warn(self, rid, msg):
        self.warnings.append((rid, msg))
    def info(self, rid, msg):
        self.infos.append((rid, msg))

def check_schema(recipe, report):
    rid = recipe.get("id", "?")
    for f in REQUIRED_FIELDS:
        if f not in recipe:
            report.err(rid, f"champ obligatoire manquant : `{f}`")
    if recipe.get("type") not in VALID_TYPES:
        report.err(rid, f"type invalide : {recipe.get('type')!r} (attendu : {VALID_TYPES})")
    if recipe.get("cuisine") not in VALID_CUISINES:
        report.err(rid, f"cuisine invalide : {recipe.get('cuisine')!r}")
    if recipe.get("diff") not in VALID_DIFFICULTIES:
        report.err(rid, f"diff doit être 1, 2 ou 3 (reçu {recipe.get('diff')!r})")
    seasons = recipe.get("seasons", [])
    if not isinstance(seasons, list) or not all(s in VALID_SEASONS for s in seasons):
        report.err(rid, f"seasons invalide : {seasons!r}")
    for e in recipe.get("eq", []):
        if e not in VALID_EQUIPMENT:
            report.err(rid, f"eq invalide : {e!r} (attendu parmi {sorted(VALID_EQUIPMENT)})")
    for a in recipe.get("allergens", []):
        if a not in VALID_ALLERGENS:
            report.err(rid, f"allergen invalide : {a!r} (attendu parmi {sorted(VALID_ALLERGENS)})")
    if recipe.get("prep", 0) + recipe.get("cook", 0) <= 0:
        report.err(rid, f"prep+cook doit être > 0")
    ing = recipe.get("ing", [])
    for i in ing:
        if isinstance(i, list) and len(i) == 4 and i[3] not in VALID_CATEGORIES:
            report.err(rid, f"rayon invalide pour {i[0]!r} : {i[3]!r} (attendu parmi {sorted(VALID_CATEGORIES)})")
    if len(ing) < 2:
        report.err(rid, f"ing < 2 (au moins 2 ingrédients requis)")
    steps = recipe.get("steps", [])
    if len(steps) < 2:
        report.err(rid, f"steps < 2 (au moins 2 étapes requises)")
    elif len(steps) < 3:
        report.warn(rid, f"steps court : {len(steps)} (style ado-cuisine recommande ≥3)")

def check_ids_format(recipes, existing_recipes, report):
    valid_prefix = re.compile(r'^(b|l|d|s|des)\d+$')
    new_ids = set()
    existing_ids = {r["id"] for r in existing_recipes}
    for r in recipes:
        rid = r.get("id", "?")
        if not valid_prefix.match(rid):
            report.err(rid, f"id format invalide (attendu b/l/d/s/des + nombre)")
        if rid in existing_ids:
            report.err(rid, f"id déjà utilisé dans le catalogue")
        if rid in new_ids:
            report.err(rid, f"id en doublon dans ce Lot")
        new_ids.add(rid)

def check_cell(recipes, cell_arg, report):
    if not cell_arg:
        return
    try:
        target_cuisine, target_type = cell_arg.split("/")
    except ValueError:
        print(f"{YELLOW}⚠️ --cell mal formaté (attendu : cuisine/type){RESET}")
        return
    for r in recipes:
        if r.get("cuisine") != target_cuisine or r.get("type") != target_type:
            report.warn(r.get("id", "?"),
                       f"hors cellule cible {target_cuisine}/{target_type} "
                       f"({r.get('cuisine')}/{r.get('type')})")

def check_generic_names(recipes, report):
    for r in recipes:
        rid = r.get("id", "?")
        for ing_entry in r.get("ing", []):
            if not ing_entry: continue
            name = ing_entry[0].lower().strip()
            first = re.split(r'[\s,()]', name, maxsplit=1)[0]
            if first in GENERIC_NAMES_FORBIDDEN:
                qualifiers = GENERIC_NAMES_FORBIDDEN[first]
                if not any(q in name for q in qualifiers):
                    report.err(rid, f"dénomination générique interdite : '{ing_entry[0]}' "
                                    f"(qualifier requis parmi : {qualifiers[:3]}...)")

def check_one_name_per_item(recipes, report):
    # V2.140.0 — Un article = un nom dans la liste de courses (cf. vocab.INGREDIENT_RENAMES).
    for r in recipes:
        rid = r.get("id", "?")
        for ing in r.get("ing", []):
            if not ing: continue
            if ing[0] in vocab.INGREDIENT_RENAMES:
                report.err(rid, f"synonyme : '{ing[0]}' → utiliser « {vocab.INGREDIENT_RENAMES[ing[0]]} »")
            if re.match(vocab.COMPOUND_SPICES_RE, ing[0].strip(), re.I):
                report.err(rid, f"composé : '{ing[0]}' → un ingrédient par ligne (« Sel » + « Poivre noir »)")

def check_allergens_consistency(recipes, report):
    # V2.99.19 — Détection allergens fine, ingrédient par ingrédient (pas
    # concat global) pour éviter les faux positifs ("lait de coco" ≠ lactose).
    NON_LACTOSE_MILKS = re.compile(r"\blait\s+(de\s+|d')?(coco|amande|soja|avoine|riz|noisette|noix|chanvre|epeautre|épeautre)\b")
    # "Beurre d'amande / de cacahuète", "crème de marrons / de coco" = purées
    # végétales, PAS du laitier malgré les mots-clés beurre/crème. Les vrais
    # allergènes (nuts, peanut…) restent détectés par leurs propres mots-clés.
    NON_DAIRY_SPREADS = re.compile(r"\b(beurre|cr[èe]me)\s+(de\s+|d')(amandes?|cacahu[èe]tes?|noisettes?|noix\s+de\s+cajou|cajou|pistaches?|s[ée]same|coco|marrons?|ch[âa]taignes?)\b")
    # "Semoule/farine de maïs/riz/sarrasin" = sans gluten malgré le mot semoule/farine
    GLUTEN_FREE_FLOURS = re.compile(r'\b(semoule|farine|pâtes?|pates?)\s+(de\s+|d\')?(ma[iï]s|riz|sarrasin|pois\s+chiche|chataigne|châtaigne|coco|amande|manioc|tapioca|millet|teff|quinoa|sorgho|mochiko|lentille)\b')
    # "Riz gluant" : le nom contient "gluant" mais c'est juste sticky, pas gluten
    STICKY_RICE = re.compile(r'\briz\s+gluant\b')
    # "Tortilla de maïs" = SANS gluten (masa de maïs nixtamalisé), malgré le
    # mot-clé "tortilla" de la liste gluten (qui vise les tortillas de BLÉ).
    # Aligne le linter sur la réalité ET sur la convention du catalogue
    # (s89/s97/s98/s104 : "Tortilla de maïs" → allergens []). NE PAS étendre à
    # "tortilla de blé" ni "tortilla" seule (celles-là contiennent du gluten).
    CORN_TORTILLA = re.compile(r'tortilla\s+(de\s+|d\')?ma[iï]s')
    # "Noix de Saint-Jacques / de veau / de pétoncle / de jambon" = PAS un fruit
    # à coque, malgré le mot "noix" de la liste nuts. Convention du catalogue
    # (s53/d152 : "Noix de Saint-Jacques" → pas de tag nuts). On NE touche PAS à
    # "noix de coco/cajou/pécan/grenoble", "cerneaux de noix", "huile de noix",
    # qui restent nuts.
    NON_NUT_NOIX = re.compile(r'noix\s+de\s+(saint-jacques|st-jacques|st\s+jacques|p[ée]toncle|veau|jambon|joue|muscade|coco)')
    # V2.128.0 — « Noix de muscade » = épice ; « noix de coco » = hors liste UE
    # des fruits à coque (règlement INCO 1169/2011, annexe II). « Beurre pour le
    # moule » = le moule à gâteau, pas le coquillage. « (en remplacement tortilla) »
    # = mention de l'ingrédient remplacé, absent de la recette.
    MOULD = re.compile(r"\b(pour\s+le|du|le|au)\s+moule\b")
    REPLACED = re.compile(r"\(en remplacement[^)]*\)")
    EGG_COQUE = re.compile(r"meringue|(à la|a la)\s+coque|(œ|oe)ufs?\s+coque")
    # Graines / feuilles de moutarde : pas de disulfite (c'est la moutarde préparée
    # qui en contient) ; fruits secs « non traités » = non sulfités.
    NO_SULPHITE = re.compile(r"(graines?|feuilles?) de moutarde|non trait[ée]")
    DASHI_ONLY = re.compile(r"^bouillon dashi \(kombu\)$")
    GLUTEN_FREE_LABEL = re.compile(r"sans gluten|\btamari\b")
    CHOCOLATE = re.compile(r"\bchocolat\b")
    HOMEMADE = re.compile(r"\bmaison\b")

    for r in recipes:
        rid = r.get("id", "?")
        declared = set(r.get("allergens", []))
        detected = {}  # allergen → liste ingredients qui l'ont déclenché

        for ing_entry in r.get("ing", []):
            if not ing_entry: continue
            ing_name = ing_entry[0].lower()
            ing_name = REPLACED.sub("", ing_name)
            ing_canon = canonical(ing_entry[0])

            for allergen, keywords in ALLERGEN_TRIGGERS.items():
                for kw in keywords:
                    # V2.128.0 — pluriels inclus (« Amandes », « Œufs », « Cacahuètes ») :
                    # avant, \bamande\b ne trouvait pas « amandes effilées ».
                    if re.search(r'\b' + re.escape(kw) + r'(?:s|x)?\b', ing_name):
                        # Exceptions fines
                        if allergen == "lactose" and NON_LACTOSE_MILKS.search(ing_name):
                            continue  # lait végétal, pas lactose
                        if allergen == "lactose" and NON_DAIRY_SPREADS.search(ing_name):
                            continue  # beurre d'amande, crème de marrons… = pas laitier
                        if allergen == "gluten":
                            if GLUTEN_FREE_FLOURS.search(ing_name):
                                continue  # semoule/farine de maïs/riz/sarrasin = sans gluten
                            if STICKY_RICE.search(ing_name):
                                continue  # "riz gluant" = sticky, pas gluten
                            if CORN_TORTILLA.search(ing_name):
                                continue  # tortilla de maïs = sans gluten
                            if kw in ("avoine", "sauce soja", "ponzu") and GLUTEN_FREE_LABEL.search(ing_name):
                                continue  # avoine certifiée sans gluten / tamari
                        if allergen == "nuts" and kw == "noix" and NON_NUT_NOIX.search(ing_name):
                            continue  # "noix de Saint-Jacques/veau/pétoncle" = pas un fruit à coque
                        if allergen == "molluscs" and kw == "moule" and MOULD.search(ing_name):
                            continue  # « beurre pour le moule » = moule à gâteau
                        if allergen == "molluscs" and kw == "coque" and EGG_COQUE.search(ing_name):
                            continue  # « œuf à la coque » ≠ coquillage
                        if allergen == "celery" and kw == "bouillon" and DASHI_ONLY.search(ing_name):
                            continue  # dashi au kombu = algue, sans céleri
                        if allergen == "fish" and kw == "dashi" and DASHI_ONLY.search(ing_name):
                            continue  # dashi au kombu = algue, sans bonite
                        if allergen == "sulphites" and NO_SULPHITE.search(ing_name):
                            continue
                        detected.setdefault(allergen, []).append(ing_entry[0])
                        break

            # V2.167.0 — Chocolat du commerce : « peut contenir » lait, fruits à
            # coque et soja (lécithine) sur la quasi-totalité des étiquettes.
            # Règle projet : les TRACES comptent (CLAUDE.md, allergies). Une
            # préparation « maison » (cacao + purée…) n'est pas concernée.
            if CHOCOLATE.search(ing_name) and not HOMEMADE.search(ing_name):
                for allergen in ("lactose", "nuts", "soy"):
                    detected.setdefault(allergen, []).append(ing_entry[0] + " (traces)")

        for allergen, triggers in detected.items():
            if allergen not in declared:
                example = triggers[0]
                report.err(rid, f"allergen manquant : `{allergen}` (déclenché par '{example}')")

def _is_egg(name):
    # Même logique que le fix data V2.99.80 : œuf/oeuf mais pas bœuf ni cœur.
    low = name.lower()
    if "bœuf" in low or "boeuf" in low or "cœur" in low or "coeur" in low:
        return False
    return "œuf" in low or "oeuf" in low

def check_ingredient_category(recipes, report):
    # V2.99.80 — Garde-fou rayon. La clé d'agrégation de la liste de courses
    # est `nom|unité|catégorie` : un même ingrédient réparti sur 2 catégories
    # apparaît sur 2 lignes (2 rayons). L'œuf taggé `produce` tombait dans
    # « Divers / 🥬 Fruits et légumes » au lieu de « Œufs et substituts »
    # (`dairy`) → œuf affiché 2 fois. Il doit TOUJOURS être en `dairy`.
    for r in recipes:
        rid = r.get("id", "?")
        for ing_entry in r.get("ing", []):
            if not ing_entry or len(ing_entry) < 4:
                continue
            name, category = ing_entry[0], ing_entry[3]
            if _is_egg(name) and category != "dairy":
                report.err(rid, f"œuf mal catégorisé : '{name}' en `{category}` → "
                                f"doit être `dairy` (« 🥚 Œufs, produits laitiers et "
                                f"tofu »), sinon dédoublé dans la liste de courses")

def check_tags_consistency(recipes, report):
    for r in recipes:
        rid = r.get("id", "?")
        tags = set(r.get("tags", []))
        allergens = set(r.get("allergens", []))
        # Chocolat noir : « lactose » déclaré pour les TRACES possibles, ce qui
        # ne contredit pas le tag vegan (aucun ingrédient laitier réel).
        dairy_only_traces = not any(
            re.search(r"\b(lait|yaourt|skyr|fromage|cr[èe]me|beurre|ghee|ricotta|mascarpone|feta|parmesan|mozzarella|ch[èe]vre)\b", i[0].lower())
            and not re.search(r"\blait\s+(de\s+|d')?(coco|amande|soja|avoine|riz|noisette)|\b(beurre|cr[èe]me)\s+(de|d')", i[0].lower())
            for i in r.get("ing", []) if i)
        for tag, forbidden_allergens in TAG_CONFLICTS:
            if tag in tags:
                conflicts = set(forbidden_allergens) & allergens
                if tag == "vegan" and dairy_only_traces:
                    conflicts.discard("lactose")
                if conflicts:
                    report.err(rid, f"tag `{tag}` incompatible avec allergens : {conflicts}")
        # quick + (prep+cook)>30
        if "quick" in tags and (r.get("prep", 0) + r.get("cook", 0)) > 30:
            report.err(rid, f"tag `quick` mais prep+cook = {r.get('prep',0)+r.get('cook',0)} min (>30)")
        # festif sans contexte ado-friendly = warning
        if "festif" in tags and "kid-friendly" in tags:
            # OK
            pass

def check_cg_threshold(recipes, glyc_map, report):
    """V2.127.0 — CG calculée par le VRAI code de l'app (scripts/recipe-cg.mjs).
    Avant : estimation Python divisée par 4 portions alors que les quantités
    sont PAR PORTION → CG sous-estimée 4×, 465 recettes « élevées » passées.
    Seuils par repas = CG_TIERS_BY_MEAL de l'app : au-delà du « bas » → avertissement,
    au-delà du « modéré » (tier high) → bloquant."""
    import subprocess
    repo = Path(__file__).resolve().parent.parent
    try:
        out = subprocess.run(["node", str(repo / "scripts" / "recipe-cg.mjs")],
                             input=json.dumps(recipes, ensure_ascii=False), capture_output=True,
                             text=True, check=True, timeout=60).stdout
        results = json.loads(out)
    except Exception as e:  # node absent ou extraction cassée : on le dit, on ne laisse pas passer en silence
        report.err("lot", f"CG non calculable (node scripts/recipe-cg.mjs) : {e}")
        return
    for res in results:
        rid, cg, tier, meal = res["id"], res["cg"], res["tier"], res["type"]
        if cg is None:
            continue
        if tier == "high":
            report.err(rid, f"CG {cg} trop élevée pour un {meal} (seuil modéré dépassé, cf. CG_TIERS_BY_MEAL)")
        elif tier == "medium":
            report.warn(rid, f"CG {cg} modérée pour un {meal} (cible basse : {CG_THRESHOLDS.get(meal, '?')})")

def check_glycemic_coverage(recipes, glyc_map, report, all_missing):
    for r in recipes:
        rid = r.get("id", "?")
        countable = 0
        covered = 0
        missing_in_recipe = []
        for ing in r.get("ing", []):
            if not ing: continue
            c = canonical(ing[0])
            if is_negligible(c): continue
            countable += 1
            if lookup_glycemic(ing[0], glyc_map):
                covered += 1
            else:
                missing_in_recipe.append(ing[0])
                all_missing[c] = all_missing.get(c, 0) + 1
        if countable == 0: continue
        ratio = covered / countable
        if ratio < 0.5:
            report.err(rid, f"couverture nutri {ratio:.0%} ({covered}/{countable}). "
                            f"Manquants : {missing_in_recipe[:3]}...")
        elif ratio < 0.8:
            report.warn(rid, f"couverture nutri {ratio:.0%} ({covered}/{countable}). "
                             f"Manquants : {missing_in_recipe[:3]}...")

def check_rest_advance(recipes, report):
    for r in recipes:
        rid = r.get("id", "?")
        rest = r.get("rest")
        if rest is not None and rest >= 120 and not r.get("advance"):
            report.err(rid, f"rest={rest} min ≥120 mais champ `advance` manquant")

# Attente obligatoire écrite dans les étapes mais absente de `rest` (retour HedgeX
# 2026-12-07 : mhalbi « au frais au moins 2h » sans rest → recette impossible à
# servir à l'heure). L'app n'affiche « ❄ Repos » et « ⏰ à l'avance » que si les
# champs sont remplis : le texte seul ne prévient pas l'utilisateur.
_WAIT_RE = re.compile(r"(frais|frigo|réfrigérateur|congélateur|repos|reposer|repose|mariner|macérer|macère|tremper|trempage|trempé|"
                      r"lever|pousser|refroidir|figer|prendre|infuser|égoutter|gonfler|durcir|raffermi|dégorger|réserve|tiédir|saumure)")
# Attente facultative, conditionnelle, ou simple conseil de conservation : pas une contrainte.
_SOFT_OPT_RE = re.compile(r"(idéal|encore mieux|meilleur)")  # annulé par « minimum » / « au moins »
_OPT_RE = re.compile(r"(si tu|si ta|si ton|si possible|immédiatement,? ou|se garde|se conserve|conserve|"
                     r"astuce|peut être|peuvent être|peut se|jusqu'à|facultati|pour gagner du temps|restes?\b|lunchbox|batch|"
                     r"ou laisse|ou garde|ou frais|surgelé|congelé|immédiatement|si ce n|dans les \d|maximum)")
_COOK_RE = re.compile(r"(cuire|cuisson|au four|mijote|bouillir|à feu|poêle|enfourne)")
_COLD_RE = re.compile(r"(frais|frigo|réfrigér|congél|repos|mariner|tremper|lever|pousser)")
_DUR_RE = re.compile(r"(\d+(?:[,.]\d+)?)(?:\s*(?:-|à)\s*\d+(?:[,.]\d+)?)?\s*(h\b|heures?|min\b|minutes?)")
_NIGHT_RE = re.compile(r"(une nuit|toute la nuit|la veille|nuit entière)")

def required_wait_minutes(recipe):
    """Plus longue attente OBLIGATOIRE (≥ 30 min) écrite dans les étapes, et la phrase qui la porte."""
    best, where = 0, ""
    # L'attente peut aussi être écrite dans le nom d'un ingrédient
    # (« Pois chiches secs trempés 12 h ») : on le lit comme une étape (V2.172.1).
    ing_names = [i[0] for i in recipe.get("ing", []) if isinstance(i, list) and i and isinstance(i[0], str)]
    for step in list(recipe.get("steps", [])) + ing_names:
        for sent in re.split(r"(?<=[.!;])\s+", step):
            sl = sent.lower()
            # « La veille (ou 15 min avant) » : on retient la variante la plus courte,
            # donc la nuit ne compte que si elle n'a pas d'alternative entre parenthèses.
            no_alt = re.sub(r"\(\s*ou [^)]*\)", "", sl)
            # « minimum » / « au moins » rend l'attente obligatoire même si un « idéalement » suit.
            if not _WAIT_RE.search(sl) or _OPT_RE.search(sl) or (_SOFT_OPT_RE.search(sl) and not re.search(r"(minimum|au moins)", sl)):
                continue
            if _COOK_RE.search(sl) and not _COLD_RE.search(sl):
                continue
            # Une durée de cuisson (« laisse cuire 30 min ») n'est pas une attente.
            durs = [float(m.group(1).replace(",", ".")) * (60 if m.group(2).startswith("h") else 1)
                    for m in _DUR_RE.finditer(sl) if not _COOK_RE.search(sl[max(0, m.start() - 25):m.start()])]
            v = min(durs) if durs else (480 if _NIGHT_RE.search(no_alt) else 0)
            if v >= 30 and v > best:
                best, where = v, sent.strip()
    return int(best), where

def check_steps_rest(recipes, report):
    for r in recipes:
        need, where = required_wait_minutes(r)
        rest = r.get("rest") or 0
        if need and rest < need * 0.8:
            report.err(r.get("id", "?"), f"les étapes imposent ~{need} min d'attente (« {where[:90]} ») "
                                         f"mais rest={rest} : renseigner `rest` (et `advance` si ≥ 120 min)")

# V2.99.x — Unités d'ingrédients pièges (retour HedgeX 2026-06-03).
# Certains ingrédients ont un `weightPerPiece` = pièce vendue (tête, botte) alors
# que la recette en utilise une sous-unité. Ex : "Ail" en "u" = 1 tête (100 g) →
# une recette affichait 400 g d'ail. La bonne unité est "gousse" (≈4 g).
FORBIDDEN_INGREDIENT_UNITS = {
    "Ail": ({"u"}, "gousse"),   # ail : jamais en tête, toujours en gousse
}
def check_ingredient_units(recipes, report):
    for r in recipes:
        rid = r.get("id", "?")
        for ing in r.get("ing", []):
            if not isinstance(ing, list) or len(ing) < 3:
                continue
            name, unit = ing[0], ing[2]
            rule = FORBIDDEN_INGREDIENT_UNITS.get(name)
            if rule and unit in rule[0]:
                report.err(rid, f"« {name} » mesuré en \"{unit}\" interdit "
                                f"(pièce vendue, surdosage) → utiliser \"{rule[1]}\"")

def check_doublons(recipes, existing_recipes, report):
    for r in recipes:
        rid = r.get("id", "?")
        name_lower = r.get("name", "").lower()
        new_ing = {canonical(i[0]) for i in r.get("ing", []) if i}
        for existing in existing_recipes:
            if existing.get("cuisine") != r.get("cuisine"): continue
            if existing.get("type") != r.get("type"): continue
            ex_ing = {canonical(i[0]) for i in existing.get("ing", []) if i}
            j = jaccard(new_ing, ex_ing)
            ex_name = existing.get("name", "").lower()
            if j > 0.7:
                report.warn(rid, f"doublon potentiel avec '{existing['name']}' "
                                 f"({existing['id']}, Jaccard {j:.0%})")
                break
            # Match approximatif sur le nom
            if name_lower and ex_name and len(name_lower) > 10:
                common = sum(1 for w in name_lower.split() if w in ex_name and len(w) > 3)
                if common >= 3:
                    report.warn(rid, f"nom proche : '{existing['name']}' ({existing['id']})")
                    break

def check_seasonality(recipes, report):
    upcoming = upcoming_season()
    for r in recipes:
        rid = r.get("id", "?")
        seasons = r.get("seasons", [])
        if upcoming not in seasons and "all" not in seasons and len(seasons) < 4:
            report.info(rid, f"seasons ne contient pas la saison à venir ({upcoming}). "
                             f"Vérifier intention.")

def check_step_hardcoded_fractions(recipes, report):
    """V2.99.63 — Détecte 'demi-œuf' / 'moitié de l'oignon' / '½ tranche'
    dans les steps : chiffres bruts de la recette de base qui ne suivent
    pas le scaling famille (cf. d99 « le demi-œuf battu » alors que la liste
    affiche par ex. 2 œufs). WARN, pas erreur : peut être un split intra-
    recette légitime (à juger à l'œil)."""
    for r in recipes:
        rid = r.get("id", "?")
        for i, step in enumerate(r.get("steps", []) or [], 1):
            for m in HARDCODED_FRACTION_RE.finditer(step):
                noun = m.group(1).lower()
                report.warn(rid,
                    f"step {i} : « {m.group(0)} » — fraction hardcodée. "
                    f"Préfère « le/les {noun} » (référence à la liste scalée). "
                    f"Si c'est un split intra-recette légitime, ignore.")
                break  # un seul flag par step pour éviter le bruit

# ────────────────────────── PRINT REPORT ──────────────────────────
def print_report(report, lot, all_missing):
    print(f"\n{BOLD}━━━ Rapport lint pour {len(lot)} recettes ━━━{RESET}")

    if report.errors:
        print(f"\n{RED}{BOLD}❌ ERREURS BLOQUANTES ({len(report.errors)}){RESET}")
        for rid, msg in report.errors:
            print(f"  {RED}● {rid:6}{RESET} {msg}")
    if report.warnings:
        print(f"\n{YELLOW}{BOLD}⚠️  WARNINGS ({len(report.warnings)}){RESET}")
        for rid, msg in report.warnings:
            print(f"  {YELLOW}● {rid:6}{RESET} {msg}")
    if report.infos:
        print(f"\n{BLUE}ℹ️  INFOS ({len(report.infos)}){RESET}")
        for rid, msg in report.infos:
            print(f"  {BLUE}● {rid:6}{RESET} {msg}")

    if all_missing:
        print(f"\n{CYAN}{BOLD}📋 INGRÉDIENTS À AJOUTER À data-glycemic ({len(all_missing)}){RESET}")
        for name, count in sorted(all_missing.items(), key=lambda x: -x[1])[:15]:
            print(f"  {CYAN}●{RESET} {count:2}× {name}")
        if len(all_missing) > 15:
            print(f"  {DIM}... et {len(all_missing) - 15} autres{RESET}")
        print(f"\n  {DIM}→ Lance : python3 scripts/auto-enrich-glycemic.py /tmp/lotXX.py{RESET}")

    print(f"\n{BOLD}━━━ VERDICT ━━━{RESET}")
    if report.errors:
        print(f"{RED}{BOLD}❌ INJECTION BLOQUÉE — {len(report.errors)} erreurs à corriger{RESET}\n")
        return 2
    elif report.warnings or all_missing:
        print(f"{YELLOW}{BOLD}⚠️  INJECTION POSSIBLE MAIS VÉRIFIER WARNINGS{RESET}\n")
        return 1
    else:
        print(f"{GREEN}{BOLD}✅ TOUT VERT — INJECTION AUTORISÉE{RESET}\n")
        return 0

# ────────────────────────── MAIN ──────────────────────────
def main():
    parser = argparse.ArgumentParser(description="Lint pre-flight pour nouveaux Lots de recettes")
    parser.add_argument("file", help="Fichier Python avec LOTxx (ex: /tmp/lot65-recipes.py)")
    parser.add_argument("--varname", default="LOT", help="Nom de la variable LOT (auto-détecté si non précisé)")
    parser.add_argument("--cell", default=None, help="Cellule cible : cuisine/type (ex: italien/breakfast)")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    print(f"{BOLD}📋 lint-new-recipes.py — pre-flight check{RESET}")
    print(f"  fichier : {args.file}")
    if args.cell:
        print(f"  cellule cible : {args.cell}")
    print()

    lot = load_lot(args.file, args.varname)
    print(f"  ↳ {len(lot)} recettes chargées")

    existing_recipes, glyc_map = load_existing_data(repo_root)
    print(f"  ↳ catalogue existant : {len(existing_recipes)} recettes, {len(glyc_map)} ingrédients data-glycemic")

    report = Report()
    all_missing = {}

    # 13 checks
    for r in lot:
        check_schema(r, report)
    check_ids_format(lot, existing_recipes, report)
    check_cell(lot, args.cell, report)
    check_generic_names(lot, report)
    check_one_name_per_item(lot, report)
    check_allergens_consistency(lot, report)
    check_ingredient_category(lot, report)
    check_tags_consistency(lot, report)
    check_cg_threshold(lot, glyc_map, report)
    check_glycemic_coverage(lot, glyc_map, report, all_missing)
    check_rest_advance(lot, report)
    check_steps_rest(lot, report)
    check_ingredient_units(lot, report)
    check_doublons(lot, existing_recipes, report)
    check_seasonality(lot, report)
    check_step_hardcoded_fractions(lot, report)

    exit_code = print_report(report, lot, all_missing)
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
