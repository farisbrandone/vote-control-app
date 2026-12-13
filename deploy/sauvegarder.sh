#!/usr/bin/env bash
# Boucle de sauvegarde de la base : fichier écrit, relu, puis seulement publié sous son nom final.
set -uo pipefail
umask 077
cd /sauvegardes
while true; do
  f="vote-$(date -u +%Y%m%d-%H%M%S).dump"
  if pg_dump -Fc -Z6 -f ".$f" && pg_restore -l ".$f" >/dev/null; then
    mv ".$f" "$f"; echo "sauvegarde $f $(du -h "$f" | cut -f1)"
    # Toutes les sauvegardes de 48 h, puis une par jour pendant 60 jours.
    find . -maxdepth 1 -name 'vote-*.dump' -mtime +60 -delete
    find . -maxdepth 1 -name 'vote-*.dump' -mmin +2880 -printf '%f\n' | sort | awk '{j=substr($0,6,8); if (j==p) print; p=j}' | xargs -r rm --
  else
    echo "ECHEC de la sauvegarde $f" >&2; rm -f ".$f"
  fi
  sleep $((INTERVALLE_MIN * 60))
done
