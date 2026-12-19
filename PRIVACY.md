# Politique de confidentialité — La Mijoterie

**Dernière mise à jour : 19 décembre 2026 (V2.189.3)**

Cette page décrit comment l'application **La Mijoterie** gère tes données. Le principe directeur est simple : **tes données restent sur ton appareil**, et rien n'en sort sans que tu le décides. Quand tu le décides (code de transfert, synchro entre appareils), elles partent **chiffrées sur ton appareil** : le serveur ne peut pas les lire.

---

## 🔒 Ce qui est collecté

**Aucune donnée n'est collectée par nous ou par un tiers.**

L'application La Mijoterie est une **PWA (Progressive Web App)** qui s'exécute entièrement dans ton navigateur. Il n'y a pas de compte, pas de système de suivi. Deux options passent par notre serveur, **seulement si tu les lances** :
- le **code de transfert**, pour passer tes données sur un autre appareil (contenu chiffré, effacé sous 24 h) ;
- la **synchro du foyer partagé**, pour garder tes appareils à jour (foyer chiffré, voir plus bas).

Concrètement :
- ❌ Aucun analytics (Google Analytics, Plausible, Matomo, etc.)
- ❌ Aucun pixel publicitaire (Facebook, Google Ads, etc.)
- ❌ Aucun cookie
- ❌ Aucun compte, aucune adresse e-mail demandée
- ❌ Aucun script externe : React, Babel, Tailwind et les polices sont servis avec l'app elle-même

---

## 💾 Ce qui est stocké, et où

Tes données restent **sur ton appareil**, dans la mémoire de ton navigateur :

| Type de donnée | Où c'est stocké |
|---|---|
| Profil familial (membres, âges) | `localStorage` du navigateur, chiffré |
| Allergies, intolérances, exclusions | `localStorage` du navigateur, chiffré |
| Menus générés et historique | `localStorage` du navigateur, chiffré |
| Notes de recettes, journal | `localStorage` du navigateur, chiffré |
| Préférences (équipement, budget, etc.) | `localStorage` du navigateur, chiffré |
| Clés de chiffrement (non extractibles) | `IndexedDB` du navigateur |

**Conséquences à connaître :**
- Sans synchro, si tu effaces les données de ton navigateur, **tes données sont perdues**.
- Sans synchro, chaque navigateur ou appareil a **ses propres données**.
- Pour ne rien perdre : fais régulièrement une sauvegarde (**Sauvegarde → Exporter**), ou active la synchro.

Le contenu du `localStorage` est **chiffré au repos** avec **AES-GCM 256 bits** et une clé maître non extractible stockée dans IndexedDB : le navigateur garantit que cette clé ne peut pas sortir de ton appareil, même via un script malveillant.

⚠️ Si tu effaces le stockage du site (ou si Safari iOS le purge automatiquement après plusieurs jours sans visite), **la clé est perdue avec**. Une option de récupération est proposée à l'écran : importer une sauvegarde récente, récupérer le foyer partagé (kit de secours), ou tout réinitialiser.

### 🔑 Code de transfert (optionnel, à ta demande uniquement)

Pour passer tes données sur un autre appareil sans fichier (« Technique » ou « Paramètres » → Sauvegarde → « Code de transfert ») :
- l'app **chiffre tout sur ton appareil** (AES-GCM 256 bits) avec une clé tirée d'un code de 20 caractères affiché à l'écran. Ce code n'est **jamais envoyé** ;
- le serveur de La Mijoterie (hébergé en Allemagne, chez Hetzner) reçoit uniquement ce contenu chiffré, illisible pour lui, sous un identifiant lui aussi tiré du code ;
- il l'**efface dès la première récupération**, et dans tous les cas après **24 heures**.

---

## 🔄 Synchronisation entre tes appareils (option, désactivée par défaut)

Tu peux choisir de synchroniser ton foyer entre plusieurs appareils (téléphone, tablette, ordinateur ; 8 au maximum). **Tant que tu ne crées ou ne rejoins pas un foyer partagé, rien n'est envoyé.**

### Comment ça marche
- Ton foyer est **chiffré sur ton appareil** (AES-GCM 256 bits) avant d'être envoyé. La clé du foyer ne passe **jamais** par le serveur : elle va d'un appareil à l'autre par QR code (ou par le code écrit dessous).
- Le serveur est **aveugle** : il stocke un bloc chiffré qu'il ne peut pas lire.
- Chaque appareil a sa propre clé de signature ; un nouvel appareil doit être **approuvé** par un appareil administrateur du foyer.
- **Kit de secours** (optionnel) : une phrase de 12 mots, que toi seul connais, permet de récupérer le foyer si tous tes appareils sont perdus. Le serveur ne garde que la clé du foyer **emballée** par cette phrase : sans elle, il ne peut rien ouvrir.

### Ce que le serveur conserve
| Conservé | Jamais en clair sur le serveur |
|---|---|
| Un identifiant de foyer aléatoire (`hh_…`) | Prénoms, âges, allergies, profils santé |
| Le foyer chiffré (version actuelle + 2 précédentes ; les anciennes versions sont effacées après 30 jours) | Menus, notes, liste de courses, budget |
| Les clés **publiques** des appareils, leur nom **chiffré**, leur statut (approuvé, administrateur) | La clé du foyer, la phrase de secours |
| Si tu crées un kit de secours : la clé du foyer emballée par ta phrase, et une empreinte qui permet de vérifier la phrase | |
| Dates techniques (création, dernière synchro, n° de version) | |

### Ce que le serveur ne conserve pas
- **Aucune adresse IP** n'est enregistrée, et les requêtes de synchro ne sont **jamais journalisées**. Pour l'app et le site, le serveur web compte seulement les pages servies (page, type d'appareil, nom du site d'origine) dans un journal **sans adresse IP ni cookie**, vidé chaque heure après comptage : il n'en reste que des totaux par jour. Pour limiter les abus, le serveur compte les requêtes en mémoire, sous forme d'empreinte (jamais l'adresse elle-même), pendant deux heures au plus, puis oublie tout.
- Aucun compte, aucun e-mail, aucun cookie, aucun traceur.

### Durée de conservation
- Anciennes versions du foyer : effacées après 30 jours (la plus récente et les 2 précédentes sont gardées).
- Foyer dont **aucun appareil ne s'est connecté depuis 6 mois** : effacé automatiquement du serveur (les données restent sur tes appareils).

---

## 📜 Tes droits RGPD

Le RGPD européen te donne plusieurs droits sur tes données.

### ✅ Droit d'accès
**Toutes tes données sont visibles dans l'application** (Mon foyer, Planning, Courses, Suivi, etc.). Le contenu du serveur étant chiffré avec ta clé, la sauvegarde (Sauvegarde → Exporter) reste la copie lisible de tes données.

### ✅ Droit de rectification
Tu peux modifier **toutes les données** depuis l'interface (membres, allergies, notes de recettes, etc.).

### ✅ Droit à l'effacement
- Sur ton appareil : **« Tout effacer et recommencer »** dans Paramètres → Zone dangereuse.
- Sur le serveur : depuis un appareil administrateur, **Mon foyer → Foyer partagé → « Supprimer le foyer du serveur »**. Le foyer chiffré, les appareils et le kit de secours sont effacés ; tes données restent sur tes appareils. Un administrateur peut aussi retirer un seul appareil (la clé du foyer est alors changée).

### ✅ Droit à la portabilité
**Sauvegarde → Exporter** télécharge un fichier JSON contenant **toutes tes données dans un format lisible et standard**.

---

## 🛡️ Sécurité

- L'app est servie en HTTPS depuis **app.lamijoterie.eu** (serveur Hetzner en Allemagne, certificat Let's Encrypt), avec des en-têtes de sécurité stricts.
- Les données stockées sur ton appareil sont chiffrées (AES-GCM 256 bits, clé non extractible).
- Tout ce qui part vers le serveur (code de transfert, synchro) est chiffré **sur ton appareil** avant l'envoi.
- Le serveur de synchro n'écoute qu'en local derrière le serveur web, et ses requêtes ne sont jamais journalisées.

---

## 🏢 Hébergement

- Hébergeur : **Hetzner Online GmbH**, Industriestr. 25, 91710 Gunzenhausen, Allemagne (Union européenne).
- Le serveur reçoit le code de transfert et le foyer partagé, toujours chiffrés par tes appareils.

---

## 🖼️ Photos des recettes générées par IA

Depuis la V2.126.0, les photos des recettes sont des **images générées par intelligence artificielle**, signalées comme telles dans l'app (« Image générée par IA », ou « IA » sur les petites vignettes), conformément à l'article 50 du règlement européen sur l'IA.

- Elles ont été créées **sur l'ordinateur du projet**, avec le modèle ouvert **FLUX.2 [klein]** de Black Forest Labs (Allemagne, licence Apache 2.0) : aucun service en ligne, aucun compte, aucune clé d'API.
- Elles sont produites **uniquement à partir du nom de la recette et de ses ingrédients**. **Aucune donnée personnelle** (foyer, allergies, menus, notes) n'est utilisée ni transmise.
- Les **menus ne sont pas générés par IA** : ils sont calculés par des règles fixes, sur ton appareil.

---

## 🍪 Cookies

L'application **n'utilise pas de cookies**. La persistance se fait via `localStorage` et `IndexedDB`, des mécanismes de stockage du navigateur qui ne sont jamais transmis automatiquement à un serveur.

---

## 🌐 Transferts internationaux

**Aucun transfert de tes données hors de l'Union européenne.** L'app et son serveur sont hébergés en Allemagne. L'ancienne adresse (GitHub Pages, États-Unis) ne sert que les fichiers de l'app, le temps du déménagement vers app.lamijoterie.eu : elle ne reçoit aucune donnée. Depuis cette ancienne adresse, le code de transfert envoie ton contenu chiffré directement au serveur en Allemagne ; la synchro n'y est pas proposée.

---

## 🧒 Mineurs

L'application peut être utilisée pour planifier des repas pour des enfants (membres mineurs du foyer). Les données les concernant (prénom, année de naissance, allergies) suivent les mêmes règles : stockées sur l'appareil, et chiffrées sur l'appareil si tu utilises le transfert ou la synchro. Elles ne font l'objet d'aucun traitement automatisé en dehors du calcul des menus et des quantités.

---

## 📞 Contact

Pour toute question sur cette politique ou sur tes données : **confidentialite@lamijoterie.eu**.

Tu peux aussi adresser une réclamation à la CNIL (www.cnil.fr).

---

*Cette politique est versionnée avec le code source de l'application.*
