#!/usr/bin/env python3
"""Extrait les bureaux de vote d'une liste ELECAM (PDF texte) vers CSV.

Usage : extract_bv.py LISTE.pdf sortie.csv
Le nombre de bureaux et d'électeurs de chaque commune est comparé aux totaux
imprimés dans le PDF ; tout écart est affiché et le code retour vaut 1.
"""
import csv, re, subprocess, sys

HEAD = re.compile(r"REGION:\s+(.+?)\s{2,}DEPARTEMENT:\s+(.+?)\s+COMMUNE:\s*(.+?)\s*$")
TOTAL = re.compile(r"Polling stations\s*:\s*([\d\s  ]+?)\s{2,}Total.*voters\s*:\s*([\d\s  ]+)")
ROW = re.compile(r"^\s{0,12}(\d{1,4})\s+(\S.*?)\s{2,}(\S.*?)\s{2,}([\d   ]+?)\s*$")
SKIP = re.compile(r"^\s*(REGION:|Pos\.|Polling Station|Page \d+/\d+)")
num = lambda s: int(re.sub(r"\D", "", s))

def parse(text):
    rows, totals, problems = [], {}, []
    key = cur = None
    for line in text.replace("\f", "\n").split("\n"):
        if not line.strip():
            continue
        if m := HEAD.search(line):
            if key != m.groups():
                key, cur = m.groups(), None
            continue
        if m := TOTAL.search(line):
            totals[key] = (num(m[1]), num(m[2])); cur = None; key_done = key
            continue
        if SKIP.match(line) or key is None or key in totals:
            continue
        if m := ROW.match(line):
            cur = dict(key=key, pos=int(m[1]), nom=m[2], ressorts=[m[3]], inscrits=num(m[4]), col=m.start(3))
            rows.append(cur)
        elif cur:
            # Suite de ligne : à gauche = fin du nom du bureau, à droite = autre ressort.
            for part in re.finditer(r"\S+(?: \S+)*", line):
                if part.start() < cur["col"] - 8:
                    cur["nom"] += " " + part[0]
                else:
                    cur["ressorts"].append(part[0])
        else:
            problems.append((key, line.strip()))
    return rows, totals, problems

def main(pdf, out):
    text = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True, check=True).stdout
    rows, totals, problems = parse(text)
    bad = 0
    for k in sorted({r["key"] for r in rows} | set(totals)):
        rs = [r for r in rows if r["key"] == k]
        got = (len(rs), sum(r["inscrits"] for r in rs))
        seq = [r["pos"] for r in rs] == list(range(1, len(rs) + 1))
        if got != totals.get(k) or not seq:
            bad += 1
            print("ECART", k, "extrait", got, "imprimé", totals.get(k), "" if seq else "numérotation discontinue")
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["region", "departement", "commune", "position", "lieu", "bureau", "ressorts", "inscrits"])
        for r in rows:
            m = re.match(r"(.*?)\s*/\s*([A-Z]{1,2}\d?)$", r["nom"])
            lieu, bureau = m.groups() if m else (r["nom"], "")
            w.writerow([*r["key"], r["pos"], lieu, bureau, " | ".join(r["ressorts"]), r["inscrits"]])
    print(f"{len(rows)} bureaux, {sum(r['inscrits'] for r in rows)} inscrits, {len(totals)} communes, {bad} écart(s), {len(problems)} ligne(s) orpheline(s)")
    for p in problems[:10]: print("ORPHELINE", p)
    return 1 if bad or problems else 0

if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:3]))
