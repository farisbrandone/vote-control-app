#!/usr/bin/env python3
"""Assemble les pages lues par ocr_pages.py en une liste de bureaux, validée commune par commune.

Usage : assembler_ocr.py DOSSIER_OCR sortie.csv rapport.csv
Une commune est « complete » si ses positions vont de 1 à N sans trou et si ses totaux imprimés (bureaux et électeurs)
correspondent. Sinon elle est « incomplete » : page manquante ou chiffre mal lu, à vérifier sur les images.
"""
import csv, json, re, sys, unicodedata
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

def sans(s): return re.sub(r'[^A-Z0-9]', '', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().upper().replace('|', 'I'))
def chiffre(s):
    s = s.replace('O', '0').replace('o', '0').replace('l', '1').replace('I', '1').replace('|', '1').replace(' ', '').replace('\u202f', '')
    return int(s) if re.fullmatch(r'\d{1,6}', s) else None

def espacer(b, mots):
    """Texte de RapidOCR, avec les espaces retrouvés grâce aux mots de Tesseract situés dans la même boîte."""
    x0, y0, x1, y1, txt = b[:5]
    dedans = [m for m in mots if x0 - 6 <= (m[0] + m[2]) / 2 <= x1 + 6 and y0 - 6 <= (m[1] + m[3]) / 2 <= y1 + 6]
    dedans.sort(key=lambda m: m[0])
    joint = ' '.join(m[4] for m in dedans)
    if dedans and sans(joint) == sans(txt): return joint.replace('|', 'I')
    # Lettres presque identiques (une ou deux lues différemment) : on garde le découpage en mots de Tesseract,
    # mais les lettres de RapidOCR, plus fiables, réparties selon la longueur de chaque mot.
    proche = SequenceMatcher(None, sans(joint), sans(txt)).ratio() if dedans else 0
    if proche >= 0.9 and ' ' not in txt.strip() and len(sans(joint)) == len(sans(txt)):
        # Même longueur : découpage de Tesseract appliqué aux lettres de RapidOCR.
        sortie, i, brut = [], 0, re.sub(r'\s', '', txt)
        for m in dedans:
            n = len(re.sub(r'\s', '', m[4]))
            sortie.append(brut[i:i + n]); i += n
        if i == len(brut): return ' '.join(x for x in sortie if x)
    if dedans and proche >= 0.85 and ' ' not in txt.strip():
        longueurs, brut, sortie, i = [len(sans(m[4])) for m in dedans], txt.strip(), [], 0
        if sum(longueurs) == len(sans(brut)) == len(brut):
            for n in longueurs: sortie.append(brut[i:i + n]); i += n
            return ' '.join(x for x in sortie if x)
    # Sinon : insérer les espaces de Tesseract dans le texte de RapidOCR, mot par mot quand les lettres concordent.
    s, sortie = txt, []
    for m in dedans:
        k = sans(m[4])
        if k and sans(s).startswith(k):
            n, i = 0, 0
            while i < len(s) and n < len(k):
                if sans(s[i]): n += 1
                i += 1
            sortie.append(s[:i]); s = s[i:]
        else: return txt
    return ' '.join(sortie + ([s] if s else [])).strip()

import math
from collections import Counter
LEXIQUE = Counter()
def apprendre(texte):
    for m in re.findall(r"[A-Z0-9]+", sans_accent(texte).upper()): 
        if len(m) >= 2 or m in ('A', 'I', 'D', 'L'): LEXIQUE[m] += 1
def sans_accent(s): return unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()

COURTS = {'DE', 'DU', 'LA', 'LE', 'ET', 'AU', 'EP', 'GS', 'CS', 'II', 'IV', 'A', 'I', 'D'}

def decouper(texte):
    """Redécoupe en mots connus les morceaux collés (« ECOLEPUBLIQUEDEATTA » → « ECOLE PUBLIQUE DE ATTA »)."""
    total = sum(LEXIQUE.values()) or 1
    def morceau(m):
        if len(m) < 9 or m in LEXIQUE and LEXIQUE[m] > 20: return m
        n = len(m); cout = [0.0] + [math.inf] * n; prec = [0] * (n + 1)
        for j in range(1, n + 1):
            for i in range(max(0, j - 24), j):
                w = m[i:j]
                c = 2 + 0.25 * -math.log(LEXIQUE[w] / total) if LEXIQUE.get(w) and (len(w) > 2 or w in COURTS) and (w != m or LEXIQUE[w] > 20) and len(w) <= 14 else 4.0 + 1.2 * len(w)
                if cout[i] + c < cout[j]: cout[j], prec[j] = cout[i] + c, i
        mots, j = [], n
        while j: mots.append(m[prec[j]:j]); j = prec[j]
        mots = mots[::-1]
        # Les lettres inconnues restent collées entre elles.
        sortie = []
        for w in mots:
            if sortie and not LEXIQUE.get(w) and not LEXIQUE.get(sortie[-1]): sortie[-1] += w
            else: sortie.append(w)
        return ' '.join(sortie)
    return re.sub(r"[A-Z0-9]{9,}", lambda x: morceau(x[0]), texte)

def page(d):
    r, mots = d['rapide'], d['tesseract']
    texte = ' '.join(b[4] for b in r)
    trouve = lambda motif: next((b for b in r if re.search(motif, b[4])), None)
    reg, dep, com = trouve(r'^REGION\s*:'), trouve(r'^DEPARTEMENT\s*:'), trouve(r'COMMUNE\s*:')
    if not (reg and com): return None
    region = re.sub(r'^REGION\s*:\s*', '', reg[4]).strip()
    departement = re.sub(r'^DEPARTEMENT\s*:\s*', '', dep[4]).strip() if dep else ''
    if dep and not departement:
        voisin = [b for b in r if abs(b[1] - dep[1]) < 8 and dep[2] < b[0] < com[0]]
        departement = ' '.join(b[4] for b in sorted(voisin))
    avant = re.match(r'^(.*?)\s*COMMUNE\s*:', com[4])
    if avant and avant[1] and not departement: departement = avant[1].strip()
    commune = re.sub(r'^.*COMMUNE\s*:\s*', '', com[4]).strip()
    if not commune:
        voisin = [b for b in r if abs(b[1] - com[1]) < 8 and b[0] > com[2]]
        commune = ' '.join(b[4] for b in sorted(voisin))
    entete = [trouve(m) for m in (r'^Pos', r'^Bureau', r'Ressorts|LOCATION', r'^Effectif')]
    if not all(entete[1:]): return {'cle': (region, departement, commune), 'lignes': [], 'total': None, 'erreur': 'entête de tableau illisible'}
    xb, xr, xe = entete[1][0], entete[2][0], entete[3][0]
    ybas = max(e[3] for e in entete if e) + 6
    corps = [b for b in r if b[1] > ybas and not re.search(r'Polling|Count|Station|Village/Quartier|STRUCTURE', b[4])]
    pied = next((b for b in corps if re.search(r'Total', b[4])), None)
    yfin = pied[1] - 4 if pied else 10**6
    corps = [b for b in corps if b[1] < yfin and not re.search(r'^Page\b', b[4])]
    # Ancres : effectifs dans la dernière colonne.
    ancres = sorted([b for b in corps if b[0] >= xe - 25 and chiffre(b[4]) is not None], key=lambda b: b[1])
    lignes = []
    for i, a in enumerate(ancres):
        haut, bas = a[1] - 6, (ancres[i + 1][1] - 6 if i + 1 < len(ancres) else yfin)
        dans = [b for b in corps if haut <= (b[1] + b[3]) / 2 < bas and b is not a]
        pos, nom, ress = None, [], []
        for b in sorted(dans, key=lambda b: (b[1], b[0])):
            t = b[4]
            if b[0] < xb - 4:
                m = re.match(r'^\s*(\d{1,4})\s*\|?\s*(.*)$', t)
                if m: pos = pos or int(m[1]); t = m[2]
                if not t: continue
                b = [xb, b[1], b[2], b[3], t]
            if b[0] < xr - 8: nom.append(espacer(b, d['tesseract']) if b[4] == t else t)
            elif b[0] < xe - 25: ress.append(decouper(espacer(b, d['tesseract'])))
        lignes.append({'pos': pos, 'nom': decouper(re.sub(r'\s+', ' ', ' '.join(nom)).strip()), 'ressorts': ress, 'inscrits': chiffre(a[4])})
    # Numéro mal lu entre deux bons (le 9 est souvent lu « 6 ») : la ligne prend la seule valeur possible.
    for i in range(1, len(lignes) - 1):
        av, ap = lignes[i - 1]['pos'], lignes[i + 1]['pos']
        if av is not None and ap == av + 2 and lignes[i]['pos'] != av + 1: lignes[i]['pos'] = av + 1; lignes[i]['deduit'] = True
    # Numéros illisibles : une suite de lignes sans numéro entre deux numéros connus, ou avant le premier,
    # se numérote seule quand l'écart correspond exactement au nombre de lignes.
    connus = [i for i, l in enumerate(lignes) if l['pos'] is not None]
    for a, b in zip(connus, connus[1:]):
        if lignes[b]['pos'] - lignes[a]['pos'] == b - a:
            for k in range(a + 1, b): lignes[k]['pos'] = lignes[a]['pos'] + k - a; lignes[k]['deduit'] = True
    if connus and lignes[connus[0]]['pos'] - connus[0] >= 1:
        for k in range(connus[0]): lignes[k]['pos'] = lignes[connus[0]]['pos'] - connus[0] + k; lignes[k]['deduit'] = True
    if connus:
        for k in range(connus[-1] + 1, len(lignes)): lignes[k]['pos'] = lignes[connus[-1]]['pos'] + k - connus[-1]; lignes[k]['deduit'] = True
    # Une suite qui recule trahit une mauvaise lecture : on n'invente rien, la ligne reste sans numéro.
    for i in range(1, len(lignes)):
        if lignes[i]['pos'] is not None and lignes[i - 1]['pos'] is not None and lignes[i]['pos'] <= lignes[i - 1]['pos']: lignes[i]['pos'] = None
    total = None
    if pied:
        nombres = [chiffre(x) for x in re.findall(r':\s*([\d\s]{1,8}\d)', ' '.join(b[4] for b in r if b[1] >= pied[1] - 4))]
        if len(nombres) >= 2 and all(n is not None for n in nombres[:2]): total = tuple(nombres[:2])
    return {'cle': (region, departement, commune), 'lignes': lignes, 'total': total, 'fichier': d['fichier']}

def officielles():
    """Fonction qui rattache (région, département, commune) lus à la commune officielle, ou None."""
    from difflib import get_close_matches
    sys.path.insert(0, str(Path(__file__).parent))
    from extract_listes import norm
    racine = Path(__file__).resolve().parent.parent
    alias = json.load(open(Path(__file__).parent / 'alias_communes.json'))['communes']
    off = defaultdict(dict)
    for f in json.load(open(racine / 'raw/limites/cmr_admin3.geojson'))['features']:
        q = f['properties']; off[norm(q['adm1_name']).replace(' ', '')][norm(q['adm3_name'])] = (q['adm1_name'], q['adm2_name'], q['adm3_name'])
    def rattacher(region, departement, commune):
        reg = norm(region).replace(' ', ''); reg = reg if reg in off else (get_close_matches(reg, off, 1, 0.7) or [None])[0]
        if not reg: return None
        c, d, cand = norm(commune), norm(departement), off[reg]
        essais = [alias.get(f'{d}/{c}'), *(alias[k] for k in alias if k.endswith('/' + c)), c, re.sub(r'(?<=[A-Z])(III|II|IV|I|V)$', r' \1', c.replace(' ', '')).replace('1', ' I').strip()]
        for e in essais:
            if e and e in cand: return cand[e]
        sans_esp = {k.replace(' ', ''): k for k in cand}
        m = get_close_matches(c.replace(' ', ''), sans_esp, 1, 0.8)
        return cand[sans_esp[m[0]]] if m else None
    return rattacher

def main(dossier, sortie, rapport):
    rattacher = officielles()
    # Lexique : noms bien séparés du Centre, puis mots lus séparément par Tesseract sur toutes les pages.
    racine = Path(__file__).resolve().parent.parent
    for l in csv.DictReader(open(racine / 'out/bureaux_centre.csv')): apprendre(l['lieu'] + ' ' + l['ressorts'])
    for f in Path(dossier).glob('*.json'):
        for m in json.load(open(f))['tesseract']:
            if m[5] > 80: apprendre(m[4])
    for w in 'ECOLE PUBLIQUE PRIVEE CATHOLIQUE PROTESTANTE BILINGUE MATERNELLE GROUPE CASE COMMUNAUTAIRE CHEFFERIE HANGAR MARCHE PLACE FOYER CENTRE SANTE EGLISE MOSQUEE LYCEE COLLEGE MAIRIE DE DU DES LA LE LES ET AU CULTURAL COMMUNITY HALL SCHOOL PRIMARY GOVERNMENT GS GBPS GBHS PLATEAU QUARTIER VILLAGE'.split(): LEXIQUE[w] += 500
    # Un mot qui n'est que l'assemblage de deux mots plus fréquents est une erreur de lecture : on l'oublie.
    for w in [w for w in LEXIQUE if len(w) >= 6]:
        if any(LEXIQUE.get(w[:k], 0) > LEXIQUE[w] and LEXIQUE.get(w[k:], 0) > LEXIQUE[w] for k in range(3, len(w) - 2)): del LEXIQUE[w]
    communes = defaultdict(lambda: {'lignes': {}, 'total': None, 'fichiers': [], 'sans_pos': 0})
    for f in sorted(Path(dossier).glob('*.json')):
        p = page(json.load(open(f)))
        if not p: continue
        officiel = rattacher(*p['cle'])
        c = communes[officiel or tuple(sans(x) for x in p['cle'])]; c['nom'] = officiel or p['cle']; c['officiel'] = bool(officiel); c['fichiers'].append(p.get('fichier', f.name))
        if p.get('total'): c['total'] = p['total']
        for l in p['lignes']:
            if l['pos'] is None: c['sans_pos'] += 1; continue
            c['lignes'].setdefault(l['pos'], l)
    with open(sortie, 'w', newline='') as fs, open(rapport, 'w', newline='') as fr:
        ws, wr = csv.writer(fs), csv.writer(fr)
        ws.writerow(['region', 'departement', 'commune', 'position', 'lieu', 'bureau', 'ressorts', 'inscrits'])
        wr.writerow(['region', 'departement', 'commune', 'statut', 'bureaux_lus', 'bureaux_imprimes', 'inscrits_lus', 'inscrits_imprimes', 'positions_manquantes', 'pages'])
        bilan = defaultdict(int)
        for k, c in sorted(communes.items()):
            l = c['lignes']; n = max(l) if l else 0; somme = sum(x['inscrits'] or 0 for x in l.values())
            attendu = c['total'][0] if c['total'] else None
            manquants = [i for i in range(1, (attendu or n) + 1) if i not in l]
            ok = c['total'] and not manquants and len(l) == c['total'][0] and somme == c['total'][1] and not c['sans_pos']
            statut = ('complete' if ok else 'incomplete') if c['officiel'] else 'commune inconnue'
            bilan[statut] += 1
            wr.writerow([*c['nom'], statut, len(l), attendu or '', somme, c['total'][1] if c['total'] else '', ' '.join(map(str, manquants[:40])), len(c['fichiers'])])
            for p in sorted(l):
                x = l[p]; m = re.match(r'(.*?)\s*/\s*([A-Z]{1,2}\d?)$', x['nom'])
                ws.writerow([*c['nom'], p, *(m.groups() if m else (x['nom'], '')), ' | '.join(x['ressorts']), x['inscrits']])
        print(dict(bilan), sum(len(c['lignes']) for c in communes.values()), 'bureaux lus')

if __name__ == '__main__': main(*sys.argv[1:4])
