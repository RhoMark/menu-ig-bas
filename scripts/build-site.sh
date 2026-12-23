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
# Photos utilisées par site/index.html et site/guides/ (garder les listes alignées).
PHOTOS=(des220 l12 l45 d110 d75 des15 l19 l165 l364 des248 des221 s178 l296 d20 l285 s186 d339)

mkdir -p "$OUT/fonts" "$OUT/img" "$OUT/guides" "$OUT/presse"
cp "$SRC"/site/*.html "$SRC"/site/style.css "$SRC"/site/robots.txt "$SRC"/site/sitemap.xml "$OUT/"
cp "$SRC/icon-source.svg" "$OUT/logo.svg"
cp "$SRC/icon-192.png" "$SRC/apple-touch-icon.png" "$OUT/"
cp "$SRC/vendor/fonts/nunito-latin-wght-normal.woff2" "$SRC/vendor/fonts/fraunces-latin-soft-normal.woff2" "$OUT/fonts/"
for p in "${PHOTOS[@]}"; do cp "$SRC/assets/recipes/$p.webp" "$OUT/img/"; done
# Captures de l'app (section « L'app en images »), prises avec une famille fictive.
cp -r "$SRC/site/img/app" "$OUT/img/"
# Rubrique Guides (pages statiques) et kit presse (logo PNG à télécharger).
cp "$SRC"/site/guides/*.html "$OUT/guides/"
cp "$SRC/icon-1024.png" "$OUT/presse/la-mijoterie-logo-1024.png"
# Données structurées schema.org (JSON-LD), déduites du contenu des pages.
python3 "$SRC/scripts/site-jsonld.py" "$OUT"

# Contrôle : chaque ressource locale citée par les pages existe (chemin
# résolu depuis le dossier de la page ; « dossier/ » = dossier/index.html).
missing=0
while IFS= read -r page; do
  dir="$(dirname "$page")"
  for f in $(grep -oE '(src|href)="[^"#:]+"' "$page" | sed -E 's/^(src|href)="//; s/"$//' | sort -u); do
    t="$f"; [[ "$t" == */ ]] && t="${t}index.html"
    [ -e "$dir/$t" ] || { echo "❌ ressource manquante dans ${page#"$OUT"/} : $f" >&2; missing=1; }
  done
done < <(find "$OUT" -name '*.html')
# Chaque page publiée figure dans le sitemap.
while IFS= read -r page; do
  rel="${page#"$OUT"/}"; rel="${rel%index.html}"
  grep -q "<loc>https://lamijoterie.eu/$rel</loc>" "$OUT/sitemap.xml" || { echo "❌ absente du sitemap : $rel" >&2; missing=1; }
done < <(find "$OUT" -name '*.html')
for f in $(grep -oE 'url\("[^"]+"\)' "$OUT/style.css" | grep -v 'data:' | sed -E 's/url\("//; s/"\)//'); do
  [ -e "$OUT/$f" ] || { echo "❌ ressource manquante (CSS) : $f" >&2; missing=1; }
done
[ "$missing" = 0 ] || exit 1
echo "✅ site assemblé dans $OUT ($(du -sh "$OUT" | cut -f1))"
