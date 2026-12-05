#!/usr/bin/env python3
"""audit-photos.py — chaque recette du catalogue doit avoir sa photo (V2.166.0).

Vérifie que :
  - chaque recette a un champ `photo` ;
  - le fichier pointé existe dans le repo (assets/recipes/<id>.webp).

Usage :
    python3 scripts/audit-photos.py          # rapport, code 1 si manque
Utilisé par le hook pre-commit et la CI : un Lot de recettes ne passe
plus sans ses photos (cf. étape « Photos » du workflow blindé, CLAUDE.md).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from recipes_store import load_items  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
items = load_items()
no_field = [r["id"] for r in items if not r.get("photo")]
no_file = [r["id"] for r in items if r.get("photo") and not (REPO / r["photo"]).is_file()]
if no_field or no_file:
    if no_field:
        print(f"❌ {len(no_field)} recette(s) sans photo : {', '.join(no_field)}")
    if no_file:
        print(f"❌ {len(no_file)} photo(s) introuvable(s) : {', '.join(no_file)}")
    print("→ python3 scripts/generate-photos.py --ids <ids> ; relire tâches/05-recettes/galerie-photos.html ; "
          "python3 scripts/generate-photos.py --apply")
    sys.exit(1)
print(f"✅ Photos : {len(items)}/{len(items)} recettes")
