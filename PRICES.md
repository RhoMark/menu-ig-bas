# Méthodologie des prix — Mijoterie

**Dernière mise à jour : 2 décembre 2026 (V2.165.0) — revalidation INSEE**

---

## 🎯 Objectif

Calculer le coût d'une recette à partir d'**un prix par ingrédient** sourcé et daté, plutôt que d'un coût figé par recette. Bénéfices :

- **Audit possible** : chaque prix a sa source (Open Prices, Carrefour Drive, INSEE, Que Choisir).
- **Cohérence** : deux recettes utilisant 100 g de poulet ont le même coût pour cet ingrédient.
- **Mise à jour groupée** : un prix qui change se propage à toutes les recettes qui l'utilisent.
- **Personnalisation future** (issue #16) : l'utilisateur pourra surcharger les prix qui ne correspondent pas à ses habitudes d'achat.

---

## 📊 Sources utilisées

### Couche 1 — Open Prices (32 ingrédients)

[**prices.openfoodfacts.org**](https://prices.openfoodfacts.org) — projet open source européen lancé fin 2024 par l'équipe Open Food Facts. Données crowdsourcées (utilisateurs scannent leurs tickets de caisse). License ODbL.

Pour chaque ingrédient, on a calculé la **médiane** sur les datapoints France des 6-12 derniers mois, après rejet des outliers (top/bottom 10 %).

Chaque entrée Open Prices porte la mention `Open Prices, médiane FR (N datapoints)` dans son champ `source`.

### Couche 2 — Carrefour Drive Q1 2026 (~80 ingrédients)

Pour les ingrédients qu'Open Prices ne couvre pas suffisamment (tags OFF inexistants ou peu denses), prix relevés sur Carrefour Drive Q1 2026, cross-checkés avec INSEE (indices alimentaires).

Source : `Carrefour Drive Q1 2026 (cross-check INSEE)`.

### Couche 3 — INSEE catégoriel (~25 ingrédients)

Pour les commodités (sel, sucre, oignon, etc.) où l'INSEE publie des indices catégoriels, on a utilisé ces moyennes nationales calibrées Q1 2026.

Source : `INSEE catégorie alimentaire Q1 2026`.

### Couche 4 — Estimations (~3 ingrédients)

Pour les rares ingrédients niche absents partout (ex: pak choï, certains exotiques), estimation Carrefour/Lidl Q1 2026 calibrée sur les données utilisateur réelles (×1.25 sur consommation 2026).

Source : `Estimation Carrefour/Lidl Q1 2026 (calibré utilisateur ×1.25)`.

---

## 🔢 Format de stockage

```json
{
  "id": "lentille verte",
  "price": 0.38,
  "unit": "100g",
  "source": "Open Prices, médiane FR (100 datapoints)",
  "updatedAt": "2026-04",
  "notes": "Optionnel : précisions"
}
```

- `id` : nom canonique de l'ingrédient (aligné sur la canonicalisation de `data-ingredients`)
- `price` : prix en euros
- `unit` : unité de référence (toujours `100g` pour le moment ; 1 ml ≈ 1 g pour les liquides)
- `source` : provenance auditable
- `updatedAt` : mois de la mise à jour (format `YYYY-MM`)
- `notes` : contexte additionnel optionnel

---

## ⚙️ Calcul d'un coût de recette

Le coût d'une recette est calculé à la volée (pas stocké) :

```
Pour chaque ingrédient (name, qty, unit) :
  1. Convertir qty en grammes (cf. dataRef.qtyToGrams)
  2. Lookup prix par canon → fallback sur strippé (cf. dataRef.price)
  3. Si trouvé : cost += (g / 100) × price
  4. Sinon : ingrédient marqué "missing", contribue à 0
Coverage = grammes_couverts / grammes_totaux
```

### Décision : computed vs legacy

```
Si coverage ≥ 80 % → on utilise le coût calculé (sources auditables)
Si coverage < 80 % → on retombe sur recipe.cost legacy (×1.25 calibré sur conso utilisateur)
```

Ce seuil garantit une transition douce de la V2.12 vers la V2.13. À mesure que le catalogue de prix s'étoffera, plus de recettes basculeront en mode calculé.

---

## ⚠️ Biais connu (V2.13.0)

Sur les 118 recettes actuellement en mode calculé, l'écart médian avec le legacy ×1.25 est de **-19 %**. Plusieurs hypothèses combinées :

1. **Open Prices est biaisé vers le bas** — les contributeurs scannent souvent les promos.
2. **Achats utilisateur premium** — les utilisateurs (et particulièrement HedgeX qui a calibré la V2.12) achètent peut-être des variantes AOP / bio / label rouge plus chères que la médiane retail.
3. **Couverture imparfaite** — les ingrédients premium d'une recette peuvent être les manquants, ce qui sous-estime leur impact.

**Conséquence** : les recettes en mode calculé affichent un coût ~15-20 % plus bas que la consommation réelle. Le coût *relatif* entre recettes reste cohérent (l'optimiseur budget continue de bien fonctionner). Le coût *absolu* affiché est inférieur au panier réel.

**Mitigation prévue** :
- **#16 (V3.x)** — saisie utilisateur des prix réels, qui surchargeront les valeurs par défaut.
- **Enrichissement progressif** de `data-prices` lors des sessions catalogue (cadence : après chaque release feature).

---

## 🔁 Revalidation de décembre 2026 (issue #101)

L'audit mensuel a signalé des prix de 7 mois (relevés avril-mai 2026). Démarche :

1. **Indice INSEE Alimentation (définitif, base 2025)** : avril 2026 = 101,18 ; mai 2026 = 101,49 ;
   octobre 2026 = 101,42. Écart avril→octobre +0,24 %, mai→octobre −0,07 % : en dessous de l'arrondi
   au centime et très loin de la précision ±15-20 %. **Prix conservés**, `updatedAt` passé à `2026-10`
   et mention « revalidé indice INSEE Alimentation oct. 2026 » ajoutée à chaque `source`.
2. **Open Prices re-téléchargé** (38 055 prix France, juin→décembre 2026) puis médianes recalculées
   avec la même méthode (rejet 10 % haut/bas) sur ~130 ingrédients. **Non retenu** : écarts de −68 % à
   +173 % pour des produits dont l'indice INSEE n'a pas bougé (ex. noix −68 %, mozzarella −61 %, thé vert
   +173 %). Les données récentes sont trop minces par ingrédient (souvent 10 à 30 relevés) et reflètent
   surtout les magasins de quelques contributeurs, avec en plus les fruits et légumes de l'été mélangés à
   ceux de l'hiver. Remplacer les prix par ces médianes aurait dégradé l'estimation.
3. **Facteur d'inflation du budget de référence corrigé : ×1,14 → ×1,04.** Le budget CRÉDOC (enquête
   « Comportements et attitudes alimentaires » 2023) a été collecté du 11 avril au 10 mai 2023, donc
   déjà en prix 2023 : l'ancien calcul ajoutait toute la hausse 2023 une seconde fois. Nouveau calcul :
   moyenne 2025 (133,22, base 2015) / avr.-mai 2023 (130,16, base 2015) × octobre 2026 (101,42, base 2025)
   = 1,038. Réserve : le passage en base 2025 s'accompagne d'une nouvelle nomenclature (eCOICOP v2), le
   chaînage est donc une approximation à ±0,5 % près.

**Procédure pour les prochaines alertes** : relever le dernier indice INSEE Alimentation définitif ;
si l'écart depuis le `updatedAt` des prix reste sous ~2 %, revalider comme ci-dessus ; au-delà,
appliquer l'écart (par catégorie si l'INSEE la publie) et ne refaire un relevé Open Prices que
pour les ingrédients où les données sont denses (≥ 50 relevés). Mettre à jour `INSEE_LATEST`
dans `scripts/refresh-prices.py`.

---

## 🔄 Évolution

Cette table est appelée à grossir et à être mise à jour régulièrement. Chaque entrée porte sa date (`updatedAt`) et sa source pour permettre :

- l'identification des prix obsolètes (typiquement > 12 mois)
- le tri par fraîcheur lors des audits
- la traçabilité en cas de contestation

À terme (après #16), un utilisateur pourra :
1. Voir tous les prix avec leurs sources
2. Surcharger localement ceux qui ne correspondent pas à ses achats réels
3. Conserver ces overrides chiffrés dans son profil

---

*Cette politique de prix est versionnée dans le code source. Toute modification passe par un commit public et est tracée dans l'historique git.*
