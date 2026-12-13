#!/usr/bin/env bash
# Remplace la base par une sauvegarde. Usage, sur le serveur : deploy/restaurer.sh deploy/sauvegardes/vote-AAAAMMJJ-HHMMSS.dump
set -euo pipefail
fichier=$(realpath "${1:?Indiquez le fichier .dump}"); cd "$(dirname "$0")"
dc() { docker compose -f compose.yml --env-file "${ENV_FILE:-.env}" "$@"; }
dc exec -T db pg_restore -l < "$fichier" >/dev/null
if [ "${OUI:-}" != 1 ]; then
  read -rp "La base actuelle sera mise de côté et remplacée par $(basename "$fichier"). Taper OUI : " r; [ "$r" = OUI ] || exit 1
fi
dc stop api sauvegarde
ancienne="vote_avant_$(date -u +%Y%m%d_%H%M%S)"
sql() { dc exec -T db psql -v ON_ERROR_STOP=1 -U vote -d postgres -c "$1"; }
sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'vote'" >/dev/null
sql "ALTER DATABASE vote RENAME TO $ancienne"; sql "CREATE DATABASE vote"
# Le rôle vote_app appartient au serveur, pas à la base : il doit exister avant de rendre les droits.
sql "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vote_app') THEN CREATE ROLE vote_app LOGIN; END IF; END \$\$" >/dev/null
dc exec -T db pg_restore --exit-on-error -U vote -d vote < "$fichier"
dc run --rm migration
dc start api sauvegarde
echo "Restauration terminée. Ancienne base conservée sous le nom $ancienne."
