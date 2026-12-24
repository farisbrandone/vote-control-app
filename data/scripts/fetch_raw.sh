#!/usr/bin/env bash
# Télécharge les sources géographiques ouvertes dans data/raw.
set -euo pipefail
cd "$(dirname "$0")/../raw"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# Limites : déjà présentes, ou à télécharger (si le lien a changé, chercher « cod-ab-cmr » sur data.humdata.org).
if [ ! -f limites/cmr_admin3.geojson ]; then
curl -fsSL "https://data.humdata.org/dataset/b13f08ef-92ee-4446-9b0a-e219f5c25415/resource/5de9b255-2314-46b5-848e-baa8ad921af6/download/cmr_admin_boundaries.geojson.zip" -o "$tmp/b.zip"
mkdir -p limites
unzip -qo "$tmp/b.zip" cmr_admin1.geojson cmr_admin2.geojson cmr_admin3.geojson -d limites
fi
curl -fsSL https://download.geonames.org/export/dump/CM.zip -o "$tmp/cm.zip"
unzip -qo "$tmp/cm.zip" CM.txt -d "$tmp" && mv "$tmp/CM.txt" geonames_CM.txt
# Lieux OpenStreetMap du pays, par tuiles pour ménager le serveur public.
q() { echo "[out:json][timeout:170];(nwr[\"place\"]($1);nwr[\"amenity\"~\"^(school|college|university|kindergarten|place_of_worship|townhall|community_centre|hospital|clinic|doctors|health_post|marketplace|courthouse)\$\"]($1);nwr[\"building\"~\"^(school|church)\$\"][\"name\"]($1););out center tags;"; }
n=0
for b in 1.6,8.3,4.5,12.3 1.6,12.3,4.5,16.3 4.5,8.3,7.5,12.3 4.5,12.3,7.5,16.3 7.5,8.3,10.5,16.3 10.5,12.3,13.2,16.3; do
  n=$((n+1)); [ -s "$tmp/t$n.json" ] && continue
  curl -fsS --retry 8 --retry-delay 30 --retry-all-errors -A generic-client --data-urlencode "data=$(q $b)" https://overpass-api.de/api/interpreter -o "$tmp/t$n.json"
  sleep 10
done
python3 -c "import json,sys; e={}; [e.update({(x['type'],x['id']):x for x in json.load(open(f))['elements']}) for f in sys.argv[1:]]; json.dump({'elements':list(e.values())},open('osm_cameroun.json','w'))" "$tmp"/t*.json
