#!/usr/bin/env python3
"""site-jsonld.py — ajoute les données structurées (JSON-LD schema.org) aux pages du site vitrine.

    python3 scripts/site-jsonld.py <dossier du site assemblé>

Appelé par scripts/build-site.sh sur le dossier de SORTIE : les pages sources ne
contiennent pas de JSON-LD, tout est déduit de ce qu'elles affichent déjà
(titre, description, URL canonique, image, date « Mis à jour le », FAQ).
Un nouveau guide reçoit donc sa fiche automatiquement, sans rien à écrire.

Fiches produites (un seul bloc @graph par page) :
  - toutes les pages : Organization (La Mijoterie), WebSite, Person (Charles), WebPage ;
  - accueil          : + SoftwareApplication (l'app) + FAQPage (la FAQ affichée) ;
  - guides/x.html    : + Article (auteur Charles, dates avec fuseau) + BreadcrumbList ;
  - guides/          : + CollectionPage avec la liste des guides ;
  - a-propos.html    : AboutPage.
Le script échoue (code 1) si une page n'a pas de canonique ou si un guide n'a pas de date.
"""
import html
import json
import re
import sys
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

SITE = "https://lamijoterie.eu"
APP = "https://app.lamijoterie.eu"
MOIS = {m: i + 1 for i, m in enumerate(
    "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split())}

ORG = {
    "@type": "Organization", "@id": f"{SITE}/#org", "name": "La Mijoterie", "url": f"{SITE}/",
    "logo": f"{SITE}/presse/la-mijoterie-logo-1024.png", "email": "contact@lamijoterie.eu",
    "founder": {"@id": f"{SITE}/a-propos.html#charles"},
    "sameAs": ["https://github.com/RhoMark/menu-ig-bas", "https://www.youtube.com/@LaMijoterie", "https://www.instagram.com/lamijoterie.app/", "https://www.facebook.com/lamijoterie/", "https://fr.pinterest.com/lamijoterie_eu/"],
}
PERSON = {
    "@type": "Person", "@id": f"{SITE}/a-propos.html#charles", "name": "Charles",
    "jobTitle": "Créateur de La Mijoterie", "url": f"{SITE}/a-propos.html",
    "worksFor": {"@id": f"{SITE}/#org"},
}
WEBSITE = {
    "@type": "WebSite", "@id": f"{SITE}/#website", "name": "La Mijoterie", "url": f"{SITE}/",
    "inLanguage": "fr-FR", "publisher": {"@id": f"{SITE}/#org"},
}
APPLI = {
    "@type": "SoftwareApplication", "@id": f"{SITE}/#app", "name": "La Mijoterie", "url": APP,
    "applicationCategory": "LifestyleApplication", "operatingSystem": "Web, iOS, Android, Windows, macOS, Linux",
    "inLanguage": "fr-FR",
    "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"},
    "publisher": {"@id": f"{SITE}/#org"},
    "license": "https://www.gnu.org/licenses/agpl-3.0.html",
}


def meta(page, attr, name):
    m = re.search(rf'<meta {attr}="{re.escape(name)}" content="([^"]*)"', page)
    return html.unescape(m.group(1)) if m else None


def text(fragment):
    t = re.sub(r"<[^>]+>", " ", fragment)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def date_maj(page):
    m = re.search(r'class="updated">Mis à jour le (\d{1,2})(?:er)? (\w+) (\d{4})', page)
    if not m or m.group(2) not in MOIS:
        return None
    # Date + heure + fuseau (Google signale un fuseau manquant) : 8 h, heure de Paris.
    d = datetime(int(m.group(3)), MOIS[m.group(2)], int(m.group(1)), 8, tzinfo=ZoneInfo("Europe/Paris"))
    return d.isoformat()


def graph_for(rel, page, out):
    canon = re.search(r'<link rel="canonical" href="([^"]+)"', page)
    if not canon:
        raise SystemExit(f"❌ JSON-LD : pas d'URL canonique dans {rel}")
    url = canon.group(1)
    title = meta(page, "property", "og:title") or text(re.search(r"<title>(.*?)</title>", page, re.S).group(1)).split(" — ")[0]
    desc = meta(page, "name", "description")
    image = meta(page, "property", "og:image")
    nodes = [ORG, WEBSITE, PERSON]
    webpage = {"@type": "WebPage", "@id": f"{url}#page", "url": url, "name": title, "inLanguage": "fr-FR",
               "isPartOf": {"@id": f"{SITE}/#website"}}
    if desc:
        webpage["description"] = desc
    if image:
        webpage["primaryImageOfPage"] = {"@type": "ImageObject", "url": image}

    if rel == "index.html":
        nodes.append(APPLI)
        webpage["about"] = {"@id": f"{SITE}/#app"}
        qa = re.findall(r"<details><summary>(.*?)</summary>(.*?)</details>", page, re.S)
        if qa:
            nodes.append({"@type": "FAQPage", "@id": f"{url}#faq", "url": url, "inLanguage": "fr-FR",
                          "mainEntity": [{"@type": "Question", "name": text(q),
                                          "acceptedAnswer": {"@type": "Answer", "text": text(a)}} for q, a in qa]})
    elif rel == "a-propos.html":
        webpage["@type"] = "AboutPage"
        webpage["about"] = {"@id": f"{SITE}/#org"}
        webpage["mainEntity"] = {"@id": f"{SITE}/a-propos.html#charles"}
    elif rel == "guides/index.html":
        webpage["@type"] = "CollectionPage"
        guides = []
        for href in dict.fromkeys(re.findall(r'href="([a-z0-9-]+\.html)"', page)):
            g = out / "guides" / href
            if g.exists():
                gp = g.read_text(encoding="utf-8")
                guides.append({"@type": "ListItem", "position": len(guides) + 1, "url": f"{SITE}/guides/{href}",
                               "name": meta(gp, "property", "og:title") or href})
        webpage["mainEntity"] = {"@type": "ItemList", "itemListElement": guides}
    elif rel.startswith("guides/"):
        d = date_maj(page)
        if not d:
            raise SystemExit(f"❌ JSON-LD : pas de date « Mis à jour le … » dans {rel}")
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", page, re.S)
        art = {"@type": "Article", "@id": f"{url}#article", "headline": text(h1.group(1)) if h1 else title,
               "description": desc, "url": url, "mainEntityOfPage": {"@id": f"{url}#page"},
               "datePublished": d, "dateModified": d, "inLanguage": "fr-FR",
               "author": {"@type": "Person", "@id": f"{SITE}/a-propos.html#charles", "name": "Charles",
                          "url": f"{SITE}/a-propos.html"},
               "publisher": {"@id": f"{SITE}/#org"}}
        if image:
            art["image"] = image
        nodes.append(art)
        nodes.append({"@type": "BreadcrumbList", "@id": f"{url}#fil", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Accueil", "item": f"{SITE}/"},
            {"@type": "ListItem", "position": 2, "name": "Guides", "item": f"{SITE}/guides/"},
            {"@type": "ListItem", "position": 3, "name": art["headline"], "item": url}]})
        webpage["breadcrumb"] = {"@id": f"{url}#fil"}
    elif d := date_maj(page):
        webpage["dateModified"] = d

    nodes.insert(3, webpage)
    return {"@context": "https://schema.org", "@graph": nodes}


def main():
    out = Path(sys.argv[1])
    n = 0
    for f in sorted(out.rglob("*.html")):
        rel = f.relative_to(out).as_posix()
        page = f.read_text(encoding="utf-8")
        if "application/ld+json" in page:
            continue
        data = json.dumps(graph_for(rel, page, out), ensure_ascii=False, indent=1).replace("</", "<\\/")
        page = page.replace("</head>", f'<script type="application/ld+json">\n{data}\n</script>\n</head>', 1)
        f.write_text(page, encoding="utf-8")
        n += 1
    print(f"✅ JSON-LD ajouté à {n} page(s)")


if __name__ == "__main__":
    main()
