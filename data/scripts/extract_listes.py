#!/usr/bin/env python3
"""Extrait les listes municipales retenues (résolution ELECAM, PDF texte) : une ligne par commune et parti.

Usage : extract_listes.py RESOLUTION.pdf data/out/listes_municipales.csv
Les noms des candidats ne sont pas conservés : ils ne servent pas à la saisie.
"""
import csv, json, re, subprocess, sys
from collections import Counter, defaultdict
from difflib import get_close_matches
from pathlib import Path
import unicodedata

RAW = Path(__file__).resolve().parent.parent / "raw"
ROMAN = {"1ER": "I", "IER": "I", "1": "I", "2E": "II", "2EME": "II", "IIE": "II", "IIEME": "II", "3E": "III", "3EME": "III", "IIIE": "III", "4E": "IV", "4EME": "IV", "IVE": "IV",
         "5E": "V", "5EME": "V", "VE": "V", "6E": "VI", "6EME": "VI", "VIE": "VI", "7E": "VII", "7EME": "VII", "VIIE": "VII"}

def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s).strip()
    return " ".join(ROMAN.get(w, w) for w in s.split())

def blocs(text):
    """(région, département, commune, parti, sièges, page) pour chaque bloc du tableau."""
    region = ""
    for n, page in enumerate(text.split("\f"), 1):
        lignes = page.split("\n")
        cols = [m.start() for l in lignes if (m := re.search(r"(?<=\s)\d{1,2}\.\s+\S", l)) and m.start() > 50]
        c = min(cols, default=999); haut = []
        for l in lignes:
            if m := re.match(r"\s*(\d{1,2})\.\s+([A-ZÊ -]+?)\s*$", l):
                if m.start(1) < 60: region = m[2]; haut = []; continue
            if "ELECTIONS MUNICIPALES" in l: break
            if "POLITIQUE" in l: haut = []; continue
            l = l[:c - 1]
            mots = re.findall(r"\S+(?: \S+)*", l)
            if not mots: continue
            if m := re.search(r"\((\d+) si[eè]ges?\)", l):
                yield region, haut, int(m[1]), n; haut = []
            else: haut.append([(x.start(), x[0]) for x in re.finditer(r"\S+(?: \S+)*", l)])

def main(pdf, out):
    text = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True, check=True).stdout
    par_dep, pcode = defaultdict(dict), {}
    for f in json.load(open(RAW / "limites/cmr_admin3.geojson"))["features"]:
        p = f["properties"]
        par_dep[norm(p["adm2_name"])][norm(p["adm3_name"])] = (p["adm3_pcode"], p["adm1_name"], p["adm2_name"], p["adm3_name"])
    alias = json.load(open(Path(__file__).parent / "alias_communes.json"))
    listes, sieges, inconnus, approches = {}, defaultdict(Counter), Counter(), set()
    for region, haut, n, page in blocs(text):
        if not haut or len(haut[-1]) < 2 and len(haut) < 2: sys.exit(f"Bloc illisible page {page} : {haut}")
        plat = [x for l in haut for x in l]
        # Le département est la colonne de gauche, sauf nom de commune coupé au-dessus de lui (« MASSOK- »).
        i = next((i for i, x in enumerate(plat) if norm(x[1]) in par_dep), None)
        if i is None: sys.exit(f"Département illisible page {page} : {haut}")
        dep = plat[i][1]; reste = plat[:i] + plat[i + 1:]
        # Le parti est la colonne la plus à droite ; le reste est le nom de la commune (parfois sur deux lignes).
        droite = max(x[0] for x in reste)
        parti = " ".join(x[1] for x in reste if x[0] > droite - 8)
        commune = " ".join(x[1] for x in reste if x[0] <= droite - 8)
        d = norm(dep); d = alias["departements"].get(d, d); k = norm(commune); k = alias["communes"].get(f"{d}/{k}", k)
        choix = par_dep.get(d, {})
        if k not in choix:
            sans = {x.replace(" ", ""): x for x in choix}
            proche = get_close_matches(k.replace(" ", ""), sans, 1, 0.84)
            if not proche: inconnus[f"{d}/{k} (page {page}) parmi {sorted(choix)}"] += 1; continue
            approches.add((d, k, sans[proche[0]])); k = sans[proche[0]]
        listes.setdefault((choix[k], re.sub(r"\s+", " ", parti.replace(".", ""))), page); sieges[choix[k]][n] += 1
    print('Orthographes rapprochées :', sorted(approches))
    for x in inconnus: print("COMMUNE INCONNUE", x)
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["commune_pcode", "region", "departement", "commune", "sieges", "parti", "page"])
        for (c, parti), page in sorted(listes.items()): w.writerow([*c, sieges[c].most_common(1)[0][0], parti, page])
    conflits = {c[3]: dict(s) for c, s in sieges.items() if len(s) > 1}
    print(len(listes), "listes,", len(sieges), "communes,", len({p for _, p in listes}), "partis ; sièges contradictoires :", conflits)
    print(Counter(p for _, p in listes).most_common())
    return 1 if inconnus else 0

if __name__ == "__main__": sys.exit(main(*sys.argv[1:3]))
