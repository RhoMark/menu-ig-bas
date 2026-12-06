#!/usr/bin/env bash
# build-site.sh — assemble le site vitrine (lamijoterie.eu) dans un dossier.
#
#   bash scripts/build-site.sh <racine source> <dossier de sortie>
#
# <racine source> : le repo (aperçu local) ou l'extraction de `git archive`
# (scripts/deploy.sh site). Le site n'embarque que ce qu'il affiche : pages,
# feuille de style, logo, icônes, 2 polices et quelques photos de recettes.
#
# Aperçu local :
#   bash scripts/build-site.sh . /tmp/site && python3 -m http.server -d /tmp/site 8001
set -euo pipefail
SRC="${1:?racine source}"; OUT="${2:?dossier de sortie}"
# Photos utilisées par site/index.html (garder les deux listes alignées).
PHOTOS=(des220 l12 l45 d110 d75 des15)

mkdir -p "$OUT/fonts" "$OUT/img"
cp "$SRC"/site/*.html "$SRC"/site/style.css "$SRC"/site/robots.txt "$SRC"/site/sitemap.xml "$OUT/"
cp "$SRC/icon-source.svg" "$OUT/logo.svg"
cp "$SRC/icon-192.png" "$SRC/apple-touch-icon.png" "$OUT/"
cp "$SRC/vendor/fonts/nunito-latin-wght-normal.woff2" "$SRC/vendor/fonts/fraunces-latin-soft-normal.woff2" "$OUT/fonts/"
for p in "${PHOTOS[@]}"; do cp "$SRC/assets/recipes/$p.webp" "$OUT/img/"; done
# Captures de l'app (section « L'app en images »), prises avec une famille fictive.
cp -r "$SRC/site/img/app" "$OUT/img/"

# Contrôle : chaque ressource locale citée par les pages existe.
missing=0
for f in $(grep -ohE '(src|href)="[^"#:]+"' "$OUT"/*.html | sed -E 's/^(src|href)="//; s/"$//' | sort -u); do
  [ "$f" = "./" ] && continue
  [ -e "$OUT/$f" ] || { echo "❌ ressource manquante : $f" >&2; missing=1; }
done
for f in $(grep -oE 'url\("[^"]+"\)' "$OUT/style.css" | grep -v 'data:' | sed -E 's/url\("//; s/"\)//'); do
  [ -e "$OUT/$f" ] || { echo "❌ ressource manquante (CSS) : $f" >&2; missing=1; }
done
[ "$missing" = 0 ] || exit 1
echo "✅ site assemblé dans $OUT ($(du -sh "$OUT" | cut -f1))"
