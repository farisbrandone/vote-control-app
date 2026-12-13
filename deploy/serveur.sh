#!/usr/bin/env bash
# Prépare un serveur neuf Ubuntu 24.04 ou Debian 12. À lancer une fois, en root.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "À lancer en root."; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update && apt-get -y upgrade
apt-get -y install ca-certificates curl rsync ufw fail2ban unattended-upgrades
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh
timedatectl set-timezone Africa/Douala
dpkg-reconfigure -f noninteractive unattended-upgrades
ufw allow OpenSSH; ufw allow 80/tcp; ufw allow 443; ufw --force enable
systemctl enable --now fail2ban docker
# Mémoire d'échange : évite un arrêt brutal pendant la construction des images.
if ! swapon --show | grep -q .; then fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
# Connexion par mot de passe coupée seulement si une clé est déjà installée, pour ne pas s'enfermer dehors.
if [ -s /root/.ssh/authorized_keys ]; then
  printf 'PasswordAuthentication no\n' > /etc/ssh/sshd_config.d/00-cles.conf; sshd -t && systemctl reload ssh
else echo "ATTENTION : aucune clé SSH installée, la connexion par mot de passe reste ouverte."; fi
mkdir -p /opt/vote
echo "Serveur prêt."
