#!/usr/bin/env bash
# Envoie le code, construit les images sur le serveur et met en service. Usage, depuis votre ordinateur : deploy/deployer.sh root@ADRESSE
set -euo pipefail
hote=${1:?Usage : deploy/deployer.sh root@ADRESSE}; cd "$(dirname "$0")/.."
[ -f data/raw/limites/cmr_admin3.geojson ] || { echo "Limites manquantes : lancez data/scripts/fetch_raw.sh"; exit 1; }
rsync -az --delete --info=stats1 --exclude node_modules --exclude .next --exclude dist --exclude .git --exclude '*.pdf' --exclude data/photos \
  --exclude data/raw/osm_centre.json --exclude data/raw/geonames_CM.txt --exclude deploy/.env --exclude deploy/sauvegardes ./ "$hote:/opt/vote/"
ssh -t "$hote" 'set -e; cd /opt/vote; [ -f deploy/.env ] || deploy/configurer.sh
  dc="docker compose -f deploy/compose.yml --env-file deploy/.env"; $dc build; $dc up -d --wait --remove-orphans; $dc ps; docker image prune -f >/dev/null'
echo "Déploiement terminé."
