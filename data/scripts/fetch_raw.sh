#!/usr/bin/env bash
# Télécharge les sources géographiques ouvertes dans data/raw.
set -euo pipefail
cd "$(dirname "$0")/../raw"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://data.humdata.org/dataset/b13f08ef-92ee-4446-9b0a-e219f5c25415/resource/5de9b255-2314-46b5-848e-baa8ad921af6/download/cmr_admin_boundaries.geojson.zip" -o "$tmp/b.zip"
mkdir -p limites
unzip -qo "$tmp/b.zip" cmr_admin1.geojson cmr_admin2.geojson cmr_admin3.geojson -d limites
curl -fsSL https://download.geonames.org/export/dump/CM.zip -o "$tmp/cm.zip"
unzip -qo "$tmp/cm.zip" CM.txt -d "$tmp" && mv "$tmp/CM.txt" geonames_CM.txt
b="2.0,10.2,6.4,13.5" # emprise de la région du Centre
q="[out:json][timeout:170];(nwr[\"place\"]($b);nwr[\"amenity\"~\"^(school|college|university|kindergarten|place_of_worship|townhall|community_centre|hospital|clinic|doctors|health_post|marketplace|courthouse)\$\"]($b);nwr[\"building\"~\"^(school|church)\$\"][\"name\"]($b););out center tags;"
curl -fsS --retry 6 --retry-delay 25 --retry-all-errors -A generic-client --data-urlencode "data=$q" https://overpass-api.de/api/interpreter -o osm_centre.json
