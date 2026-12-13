#!/usr/bin/env bash
# Copie les sauvegardes et les photos hors du serveur. À lancer depuis une AUTRE machine (cron, toutes les heures).
# La copie est tirée depuis l'extérieur : un pirate sur le serveur ne peut pas effacer vos copies.
# Usage : deploy/copie-distante.sh root@ADRESSE /chemin/local
set -euo pipefail
hote=${1:?}; ici=${2:?}; umask 077; mkdir -p "$ici"
rsync -a --ignore-existing "$hote:/opt/vote/deploy/sauvegardes/" "$ici/base/"
rsync -a --ignore-existing "$hote:$(ssh "$hote" docker volume inspect -f '{{.Mountpoint}}' vote-prod_photos)/" "$ici/photos/"
dernier=$(ls -1 "$ici/base" | grep '^vote-' | tail -1)
[ -n "$(find "$ici/base/$dernier" -mmin -180)" ] || { echo "ALERTE : dernière sauvegarde trop ancienne ($dernier)" >&2; exit 1; }
echo "Copie à jour : $dernier"
