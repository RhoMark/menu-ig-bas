#!/usr/bin/env bash
# deploy.sh — mise en ligne sur le VPS (plan de déploiement lamijoterie.eu, étape D3)
#
#   bash scripts/deploy.sh beta            # préproduction : https://beta.lamijoterie.eu
#   bash scripts/deploy.sh prod            # production    : https://app.lamijoterie.eu
#   bash scripts/deploy.sh site            # site vitrine  : https://lamijoterie.eu
#   bash scripts/deploy.sh prod --rollback # revient à la release précédente
#   bash scripts/deploy.sh beta --dry-run  # montre ce qui serait envoyé, sans rien changer
#
# Règles :
#  - On déploie EXACTEMENT ce qui est commité (git archive HEAD), jamais des
#    fichiers locaux modifiés.
#  - Shadow obligatoire : « prod » refuse si beta ne sert pas déjà la même
#    version (à tester sur beta d'abord).
#  - Chaque mise en ligne = un nouveau dossier releases/<date>-<version> ; le
#    lien « current » bascule dessus. Retour arrière = rebasculer le lien.
#  - Connexion via l'hôte SSH « mijoterie-deploy » (~/.ssh/config) : utilisateur
#    sans sudo, clé limitée à rsync dans /srv/mijoterie (cf. deploy/README.md).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
HOST="${MIJOTERIE_DEPLOY_HOST:-mijoterie-deploy}"
TARGET="${1:-}"; shift || true
MODE="deploy"; DRY=""
for a in "$@"; do
  case "$a" in
    --rollback) MODE="rollback" ;;
    --dry-run)  DRY="--dry-run" ;;
    *) echo "Option inconnue : $a" >&2; exit 2 ;;
  esac
done

case "$TARGET" in
  beta) DIR="beta"; URL="https://beta.lamijoterie.eu" ;;
  prod) DIR="app";  URL="https://app.lamijoterie.eu" ;;
  site) DIR="site"; URL="https://lamijoterie.eu" ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
# Surcharges pour les tests locaux uniquement.
URL="${MIJOTERIE_DEPLOY_URL:-$URL}"
BETA_URL="${MIJOTERIE_DEPLOY_BETA_URL:-https://beta.lamijoterie.eu}"

APP_FILES=(index.html sw.js manifest.json tailwind.css html2pdf.bundle.min.js
  html2pdf.bundle.min.js.LICENSE.txt apple-touch-icon.png icon-192.png icon-512.png
  icon-1024.png icon-maskable-512.png icon-source.svg assets data vendor)

local_version() { git show HEAD:sw.js | grep -oE 'CACHE_VERSION *= *"[^"]+"' | grep -oE '"[^"]+"' | tr -d '"'; }
# Vérifications envoyées directement au VPS (IP lue dans ~/.ssh/config) : un
# cache DNS local encore périmé ne doit pas faire croire à un échec.
VPS_IP="$(ssh -G "$HOST" 2>/dev/null | awk '/^hostname /{print $2}')"
vcurl() { # vcurl <url> [options curl…]
  local u="$1"; shift; local h="${u#https://}"; h="${h%%/*}"
  if [[ "$u" == https://* && "$VPS_IP" =~ ^[0-9.]+$ ]]; then
    curl --resolve "$h:443:$VPS_IP" "$@" "$u"
  else curl "$@" "$u"; fi
}
remote_version() { vcurl "$1/sw.js" -fsS --max-time 15 2>/dev/null | grep -oE 'CACHE_VERSION *= *"[^"]+"' | grep -oE '"[^"]+"' | tr -d '"' || true; }
# Noms <AAAAMMJJ-HHMMSS>-… → l'ordre alphabétique est l'ordre chronologique.
releases() { rsync --list-only "$HOST:$DIR/releases/" 2>/dev/null | awk '$1 ~ /^d/ && $NF!="." {print $NF}' | sort; }
current_release() { rsync --list-only -l "$HOST:$DIR/current" 2>/dev/null | sed -n 's#.* -> releases/##p' || true; }
switch_to() { # bascule le lien current → releases/$1
  local tmp; tmp="$(mktemp -d)"; ln -s "releases/$1" "$tmp/current"
  # On envoie le DOSSIER (qui ne contient que le lien) : envoyer le lien seul
  # vers « current » le déposerait DANS la release pointée par l'ancien lien.
  rsync -rl $DRY "$tmp/" "$HOST:$DIR/"; rm -r "$tmp"
}

# ---------- Retour arrière ----------
if [ "$MODE" = "rollback" ]; then
  mapfile -t R < <(releases)
  CUR="$(current_release)"; PREV=""
  for r in "${R[@]}"; do [ "$r" = "$CUR" ] && break; PREV="$r"; done
  [ -n "$PREV" ] || { echo "❌ Pas de release antérieure à « $CUR » sur $TARGET." >&2; exit 1; }
  echo "↩️  $TARGET : retour à $PREV"
  switch_to "$PREV"
  echo "✅ $URL sert maintenant $PREV (version en ligne : $(remote_version "$URL"))"
  exit 0
fi

# ---------- Préparation ----------
if [ "$TARGET" = "site" ]; then
  PATHS=(deploy/placeholder icon-192.png icon-512.png vendor/fonts)
else
  PATHS=("${APP_FILES[@]}")
fi
if [ -n "$(git status --porcelain -- "${PATHS[@]}")" ]; then
  echo "❌ Fichiers publics modifiés non commités — commite d'abord (on ne déploie que HEAD) :" >&2
  git status --short -- "${PATHS[@]}" >&2; exit 1
fi

VERSION="$(local_version)"
if [ "$TARGET" = "prod" ]; then
  BETA="$(remote_version "$BETA_URL")"
  if [ "$BETA" != "$VERSION" ]; then
    echo "❌ Shadow : beta sert « ${BETA:-rien} », pas « $VERSION ». Déploie et teste beta d'abord." >&2
    exit 1
  fi
fi

BUILD="$(mktemp -d)"; trap 'rm -r "$BUILD"' EXIT
git archive HEAD "${PATHS[@]}" | tar -x -C "$BUILD"
if [ "$TARGET" = "site" ]; then
  OUT="$BUILD/out"; mkdir "$OUT"
  cp -r "$BUILD/deploy/placeholder/." "$OUT/"
  cp "$BUILD"/icon-192.png "$BUILD"/icon-512.png "$OUT/"
  cp "$BUILD"/vendor/fonts/*.woff2 "$OUT/"
  REL="$(date +%Y%m%d-%H%M%S)-site"
else
  OUT="$BUILD"
  N=$(ls "$OUT/assets/recipes" | wc -l)
  echo "📦 $VERSION — $N photos"
  REL="$(date +%Y%m%d-%H%M%S)-${VERSION}"
fi

# ---------- Envoi ----------
# Release actuellement en ligne (cible du lien current), si elle existe.
PREV="$(current_release)"
# Jamais réécrire la release en ligne (2 mises en ligne dans la même seconde).
while [ "$REL" = "$PREV" ] || [ -n "$(rsync --list-only "$HOST:$DIR/releases/$REL" 2>/dev/null)" ]; do REL="$REL-b"; done
# --link-dest : les fichiers identiques à la release en ligne sont liés (hard
# link) au lieu d'être recopiés → seules les différences transitent et le
# disque ne grossit que des fichiers modifiés. Chemin ancré à la racine du
# dossier autorisé (/srv/mijoterie) : rrsync refuse les « .. ».
LINK=(); [ -n "$PREV" ] && LINK=(--link-dest="/$DIR/releases/$PREV/")
echo "⬆️  $TARGET : envoi de releases/$REL${PREV:+ (base : $PREV)}"
# --chmod : lisible par tous (Caddy tourne sous un autre utilisateur). Sans ça,
# le dossier temporaire (mktemp, 700) imposait ses droits à la release → 403.
rsync -a --delete --chmod=D755,F644 $DRY "${LINK[@]}" "$OUT/" "$HOST:$DIR/releases/$REL/"
[ -n "$DRY" ] && { echo "(simulation : rien n'a été modifié)"; exit 0; }

switch_to "$REL"

# ---------- Vérification + retour arrière automatique ----------
ok=1
code=$(vcurl "$URL/" -s -o /dev/null -w '%{http_code}' --max-time 15) || true
[ "$code" = "200" ] || { echo "❌ $URL/ répond $code"; ok=0; }
if [ "$TARGET" != "site" ] && [ "$ok" = 1 ]; then
  [ "$(remote_version "$URL")" = "$VERSION" ] || { echo "❌ $URL/sw.js ne sert pas $VERSION"; ok=0; }
fi
if [ "$ok" = 0 ]; then
  if [ -n "$PREV" ]; then
    echo "↩️  Retour automatique à $PREV"; switch_to "$PREV"
  fi
  exit 1
fi
echo "✅ $URL sert $REL"
[ "$TARGET" = "beta" ] && echo "→ Teste sur iPhone + ordi, puis : bash scripts/deploy.sh prod"
exit 0
