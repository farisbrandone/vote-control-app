#!/usr/bin/env python3
"""Rattache chaque bureau à sa commune officielle puis cherche sa position.

Usage : geocode_bv.py bureaux.csv sortie.csv
Colonne `precision` :
  lieu      établissement (école, église...) de même type et de même nom dans la commune
  localite  village ou quartier du même nom dans la commune
  commune   rien trouvé : point d'affichage dans la commune, À CONFIRMER sur le terrain
"""
import csv, json, math, re, sys, unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from rapidfuzz import fuzz, process
from shapely import STRtree
from shapely.geometry import Point, shape

RAW = Path(__file__).resolve().parent.parent / "raw"
# Noms ELECAM (chef-lieu) différents du nom officiel de l'arrondissement.
ALIAS = {"OLANGUINA": "ASSAMBA", "KOBDOMBO": "NYAKOKOMBO", "SA A": "SAA"}
ROMAN = {"1ER": "I", "2E": "II", "3E": "III", "4E": "IV", "5E": "V", "6E": "VI", "7E": "VII"}

def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s).strip()
    s = " ".join(ROMAN.get(w, w) for w in s.split())
    return ALIAS.get(s, s)

TYPES = {
    "ecole": r"ECOLE|ECOLES|EP|LYCEE|CES|CETIC|COLLEGE|SAR|MATERNELLE|GROUPE SCOLAIRE|SCHOOL|INSTITUT|CEBEC|UNIVERSITE",
    "culte": r"EGLISE|CHAPELLE|MISSION|MISSSION|PAROISSE|TEMPLE|MOSQUEE|CHURCH|EPC|UEBC|CATHEDRALE",
    "sante": r"HOPITAL|CENTRE DE SANTE|DISPENSAIRE|CSI|CMA|CLINIQUE",
    "public": r"MAIRIE|HOTEL DE VILLE|SOUS PREFECTURE|FOYER|TRIBUNAL|CENTRE DE JEUNESSE|MARCHE",
}
OSM_TYPE = dict(school="ecole", college="ecole", university="ecole", kindergarten="ecole",
                place_of_worship="culte", hospital="sante", clinic="sante", doctors="sante", health_post="sante",
                townhall="public", community_centre="public", marketplace="public", courthouse="public")
NOISE = set("""ECOLE ECOLES PUBLIQUE PUBLIQUES PUBLQUE PUB PRIMAIRE MATERNELLE BILINGUE EP GROUPE SCOLAIRE LYCEE CLASSIQUE TECHNIQUE
 CES CETIC COLLEGE SAR SM CATHOLIQUE CATHOL PRIVEE PRIVE LAIQUE PROTESTANTE EVANGELIQUE CEBEC EPC UEBC EGLISE CHAPELLE MISSION MISSSION PAROISSE
 TEMPLE MOSQUEE CASE COMMUNAUTAIRE CASECOMMUNAUTAIRE A PALABRE PALABRES ESPLANADE CHEFFERIE CHEFFERIES CHEF HANGAR FOYER MARCHE CARREFOUR
 CENTRE DE DU DES LA LE LES L D ET AU AUX JEUNESSE SANTE HOPITAL DISPENSAIRE CSI CMA MAIRIE DERRIERE FACE ENTREE PLACE FETES
 SCHOOL GOVERNMENT PRIMARY CHURCH VILLAGE QUARTIER NOTABLE DOMICILE CHEZ MR MME SALLE TERRAIN STADE BLOC""".split())
GENERIC = {"CENTRE", "VILLE", "CENTRE VILLE", "CENTRE ADMINISTRATIF", "ADMINISTRATIF", "URBAIN", "CENTRE URBAIN", "CAMP", "HAOUSSA",
           "PLATEAU", "NEW BELL", "CENTRE COMMERCIAL", "BAMILEKE", "SAINT", "NORD", "SUD", "EST", "OUEST"}
NUMERAL = re.compile(r"\s+(I{1,3}|IV|VI{0,3}|IX|X|\d+|[A-C])$")

def kind(name):
    for t, rx in TYPES.items():
        if re.search(rf"\b({rx})\b", name): return t
def core(name):
    return " ".join(w for w in name.split() if w not in NOISE)
def km(a, b):
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians(4)), (a[1] - b[1]) * 110.57)

def load_places():
    for e in json.load(open(RAW / "osm_cameroun.json"))["elements"]:
        t = e.get("tags", {}); c = e.get("center", e)
        if "lat" not in c: continue
        names = {t[k] for k in ("name", "name:fr", "alt_name", "official_name") if t.get(k)}
        k = "place" if "place" in t else OSM_TYPE.get(t.get("amenity")) or {"school": "ecole", "church": "culte"}.get(t.get("building"))
        for n in names: yield norm(n), k, (c["lon"], c["lat"]), "osm"
    for line in open(RAW / "geonames_CM.txt", encoding="utf-8"):
        f = line.rstrip("\n").split("\t")
        if f[6] != "P": continue
        for n in {f[1], f[2]}: yield norm(n), "place", (float(f[5]), float(f[4])), "geonames"

def single(points):
    """Un seul lieu plausible (dispersion < 4 km), sinon homonymes : on s'abstient."""
    pts = list(dict.fromkeys(points))
    return pts[0] if pts and all(km(pts[0], p) < 4 for p in pts) else None

def lookup(q, index):
    """Nom exact, sinon orthographe très proche pour les noms assez longs."""
    if len(q) < 4 or q in GENERIC or q.isdigit(): return None
    if q in index: return single(index[q])
    if len(q) >= 7:
        best = process.extract(q, index.keys(), scorer=fuzz.ratio, score_cutoff=90, limit=3)
        # Les numéros doivent être identiques : « MEKON II » n'est pas « MEKON III ».
        best = [b for b in best if (NUMERAL.findall(b[0]) == NUMERAL.findall(q))]
        if best: return single(index[best[0][0]])
    return None

def main(src, out):
    communes = {}
    for f in json.load(open(RAW / "limites/cmr_admin3.geojson"))["features"]:
        p = f["properties"]
        communes[(norm(p["adm1_name"]), norm(p["adm2_name"]), norm(p["adm3_name"]))] = (p, shape(f["geometry"]))
    keys = list(communes); geoms = [communes[k][1] for k in keys]; tree = STRtree(geoms)
    places, facil = defaultdict(lambda: defaultdict(list)), defaultdict(lambda: defaultdict(list))
    for name, k, pt, _ in load_places():
        if not k or not name: continue
        for i in tree.query(Point(pt), predicate="within"):
            if k == "place": places[keys[i]][name].append(pt)
            elif core(name): facil[keys[i]][(k + ":" + core(name))].append(pt)

    rows = list(csv.DictReader(open(src, encoding="utf-8"))); sites, stats, missing = {}, Counter(), set()
    for r in rows:
        ck = tuple(norm(r[c]) for c in ("region", "departement", "commune"))
        if ck not in communes: missing.add(ck); continue
        prop, poly = communes[ck]; site = (ck, r["lieu"])
        if site not in sites:
            n = norm(r["lieu"]); c = core(n); t = kind(n); pos = prec = None; via = ""
            if t and len(c) >= 4 and c not in GENERIC and (p := single(facil[ck].get(f"{t}:{c}", []))):
                pos, prec, via = p, "lieu", c
            if not pos:
                # Nom du site d'abord, puis villages rattachés ; le numéro final n'est ignoré qu'en dernier.
                ress = [norm(x) for x in r["ressorts"].split(" | ")]
                cand = [c, *ress]; cand += [NUMERAL.sub("", x) for x in cand]
                # Le nom de la commune ne désigne son chef-lieu que si le site le porte lui-même.
                cand = [q for q in cand if q != ck[2] or ck[2] in n]
                for q in cand:
                    if p := lookup(q, places[ck]): pos, prec, via = p, "localite", q; break
            sites[site] = [pos, prec or "commune", via]
        stats[sites[site][1]] += 1
    if missing: sys.exit(f"Communes inconnues : {sorted(missing)}")

    # Sites sans position : spirale régulière autour du centre, à l'intérieur de la commune.
    rank = Counter()
    for site, s in sites.items():
        if s[0]: continue
        poly = communes[site[0]][1]; c = poly.representative_point()
        r0 = math.sqrt(poly.area / math.pi) * .5
        while True:
            i = rank[site[0]]; rank[site[0]] += 1
            a = i * 2.399963; d = r0 * math.sqrt((i % 400 + .5) / 400)
            if poly.contains(p := Point(c.x + d * math.cos(a), c.y + d * math.sin(a))): break
        s[0] = (p.x, p.y)

    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["code", "region", "departement", "commune", "commune_pcode", "position", "lieu", "bureau", "ressorts", "inscrits", "lon", "lat", "precision", "correspondance"])
        for r in rows:
            ck = tuple(norm(r[c]) for c in ("region", "departement", "commune")); p = communes[ck][0]
            pos, prec, via = sites[(ck, r["lieu"])]
            w.writerow([f"{p['adm3_pcode'][4:]}-{int(r['position']):04d}", p["adm1_name"], p["adm2_name"], p["adm3_name"], p["adm3_pcode"],
                        r["position"], r["lieu"], r["bureau"], r["ressorts"], r["inscrits"], f"{pos[0]:.6f}", f"{pos[1]:.6f}", prec, via])
    print(len(rows), "bureaux", dict(stats), {k: f"{v/len(rows):.0%}" for k, v in stats.items()})

if __name__ == "__main__":
    main(*sys.argv[1:3])
