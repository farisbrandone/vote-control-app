#!/usr/bin/env bash
# Crée deploy/.env avec des mots de passe aléatoires. À lancer une fois, sur le serveur.
set -euo pipefail
cd "$(dirname "$0")"
[ -e .env ] && { echo "deploy/.env existe déjà : rien n'a été modifié."; exit 0; }
domaine=${1:-}; [ -n "$domaine" ] || read -rp "Nom de domaine (ex. : vote.exemple.cm) : " domaine
[[ $domaine =~ ^[a-zA-Z0-9.-]+$ ]] || { echo "Nom de domaine invalide."; exit 1; }
umask 077
alea() { head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 30; }
printf 'DOMAINE=%s\nDB_PASSWORD=%s\nAPP_DB_PASSWORD=%s\n# Minutes entre deux sauvegardes. Mettre 10 le jour du vote.\nSAUVEGARDE_MIN=60\n' "$domaine" "$(alea)" "$(alea)" > .env
mkdir -p sauvegardes
echo "deploy/.env créé. Gardez-en une copie hors du serveur."
