#!/usr/bin/env python3
"""Lit chaque image de liste de bureaux avec deux moteurs et garde le résultat brut en JSON.

Usage : ocr_pages.py DOSSIER_IMAGES DOSSIER_SORTIE [travailleurs]
- RapidOCR : lit très bien les nombres et la structure, mais colle les mots.
- Tesseract (conteneur Docker « vote-ocr ») : sépare les mots, mais saute des nombres.
Les images identiques (même contenu) ne sont lues qu'une fois. Relançable : les pages déjà lues sont sautées.
"""
import hashlib, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ECHELLE = 2.5

def tesseract(chemin):
    r = subprocess.run(['docker', 'run', '--rm', '-v', f'{chemin.parent}:/in:ro', 'vote-ocr', 'sh', '-c',
        f"magick '/in/{chemin.name}' -resize {int(ECHELLE*100)}% -colorspace gray /tmp/a.png && tesseract /tmp/a.png - -l fra+eng --psm 6 tsv 2>/dev/null"],
        capture_output=True, text=True, check=True)
    mots = []
    for l in r.stdout.splitlines()[1:]:
        c = l.split('\t')
        if len(c) == 12 and c[11].strip() and float(c[10]) > 0:
            x, y, w, h = (int(v) / ECHELLE for v in c[6:10])
            mots.append([round(x), round(y), round(x + w), round(y + h), c[11], float(c[10])])
    return mots

def main(entree, sortie, travailleurs=3):
    from rapidocr_onnxruntime import RapidOCR
    entree, sortie = Path(entree), Path(sortie); sortie.mkdir(parents=True, exist_ok=True)
    vus, taches = {}, []
    for f in sorted(entree.rglob('*.jpg')):
        h = hashlib.sha256(f.read_bytes()).hexdigest()[:16]
        if h in vus: continue
        vus[h] = f
        if not (sortie / f'{h}.json').exists(): taches.append((h, f))
    print(f'{len(vus)} pages distinctes, {len(taches)} à lire', flush=True)
    ocr = RapidOCR()
    def faire(t):
        h, f = t
        rapide = [[round(min(p[0] for p in b)), round(min(p[1] for p in b)), round(max(p[0] for p in b)), round(max(p[1] for p in b)), txt, round(conf, 3)] for b, txt, conf in (ocr(str(f))[0] or [])]
        d = {'fichier': str(f.relative_to(entree)), 'rapide': rapide, 'tesseract': tesseract(f)}
        (sortie / f'{h}.json').write_text(json.dumps(d, ensure_ascii=False))
        return h
    with ThreadPoolExecutor(int(travailleurs)) as p:
        for i, _ in enumerate(p.map(faire, taches), 1):
            if i % 20 == 0: print(f'{i}/{len(taches)}', flush=True)
    print('fini', flush=True)

if __name__ == '__main__': main(*sys.argv[1:])
