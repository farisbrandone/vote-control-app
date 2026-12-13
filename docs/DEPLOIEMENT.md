# Mettre Vote Control en ligne

Comptez une heure, dont l'essentiel en attente. Les commandes se lancent depuis le dossier du projet.

## 1. Avant de commencer

| Élément | Choix conseillé |
|---|---|
| Serveur (VPS) | 4 cœurs, 8 Go de mémoire, 160 Go de disque **NVMe ou SSD**, Ubuntu 24.04 |
| Deuxième machine | Petit serveur **chez un autre hébergeur**, pour les copies |
| Nom de domaine | Un sous-domaine suffit, par exemple `vote.exemple.cm` |
| Accès | Une clé SSH ajoutée à la création du serveur |

**Le disque est le critère le plus important.** Sur un disque mécanique, l'essai plafonnait à quelques PV par seconde ;
avec un stockage rapide, il a tenu 60 PV et 60 photos par seconde. Comptez 300 Ko par photo : le Centre, deux scrutins
et cinq photos par PV représentent environ 20 Go **par parti**. Avec plusieurs partis, prévoyez plus de disque.

Avant de choisir le pays d'hébergement, faites valider le point « données personnelles » par un avocat (loi 2024/017).

## 2. Nom de domaine

Créez un enregistrement **A** vers l'adresse du serveur, et **AAAA** s'il a une adresse IPv6. Attendez que
`ping vote.exemple.cm` réponde avec la bonne adresse : sans cela, le certificat HTTPS ne peut pas être créé.

## 3. Préparer le serveur (une seule fois)

```bash
scp deploy/serveur.sh root@ADRESSE:/root/
ssh root@ADRESSE bash /root/serveur.sh
```

Le script installe Docker, un pare-feu (ports 22, 80 et 443), les mises à jour de sécurité et un blocage des attaques par mot de passe.

## 4. Déployer

```bash
deploy/deployer.sh root@ADRESSE
```

Au premier passage, il demande le nom de domaine et crée les mots de passe dans `/opt/vote/deploy/.env`.
**Gardez une copie de ce fichier hors du serveur.** Relancez la même commande à chaque mise à jour.

Créez ensuite votre compte d'administrateur :

```bash
ssh -t root@ADRESSE
cd /opt/vote
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm migration node db/scripts/admin.mjs "+2376XXXXXXXX" "Votre nom"
```

## 5. Vérifier

- `https://DOMAINE/api/sante` affiche `{"ok":true}`.
- Sur un vrai téléphone : connexion, onglet Saisie, « Prêt hors ligne », puis mode avion et un envoi d'essai.
- Un service de surveillance externe (UptimeRobot, par exemple) interroge `/api/sante` chaque minute.

## 6. Sauvegardes

La base est sauvegardée chaque heure dans `deploy/sauvegardes/`, **sur le même disque**. Les photos n'y sont pas.
La copie vers la deuxième machine est donc indispensable. Depuis celle-ci, en tâche planifiée :

```cron
0 * * * * /chemin/deploy/copie-distante.sh root@ADRESSE /chemin/copies || echo "copie en échec"
```

Les copies contiennent l'appartenance politique de personnes : chiffrez le disque de cette machine et limitez-en l'accès.

Restaurer : `deploy/restaurer.sh deploy/sauvegardes/vote-AAAAMMJJ-HHMMSS.dump`. L'ancienne base est mise de côté, jamais effacée.
Les photos se recopient dans le volume `vote-prod_photos`.

## 7. Test de charge

**Seulement avant l'arrivée des vrais comptes** : il crée un parti fictif et 6 413 utilisateurs.

```bash
# Sur le serveur, dans /opt/vote
docker compose -f deploy/compose.yml --env-file deploy/.env exec -T db \
  psql -v ON_ERROR_STOP=1 -v secret=UN_MOT_AU_HASARD -U vote -d vote < deploy/charge/preparer.sql
# Depuis une autre machine avec une bonne connexion
node deploy/charge/simuler.mjs https://DOMAINE UN_MOT_AU_HASARD 60 60 40
```

Visez 60 par seconde, sans erreur et avec 95 % des envois sous 1 seconde.
Restaurez ensuite une sauvegarde faite avant le test, pour repartir d'une base propre.

## 8. Calendrier

| Quand | Action |
|---|---|
| J-30 | Serveur en ligne, test de charge, essai d'une restauration |
| J-21 | Scrutin d'essai avec de vrais contrôleurs |
| J-8 | Liste ELECAM définitive importée, listes en lice à jour |
| J-2 | **Plus aucune modification du code** |
| Jour J, matin | `SAUVEGARDE_MIN=10` dans `.env`, puis `docker compose … up -d sauvegarde` ; vérifier la copie distante et l'espace disque |
| Jour J, 18 h | Une personne surveille : `docker stats`, `docker compose … logs -f api` |

## En cas de problème

| Symptôme | Que faire |
|---|---|
| Site inaccessible | `docker compose -f deploy/compose.yml --env-file deploy/.env ps` : relancer ce qui n'est pas « healthy » avec `up -d` |
| Erreur de certificat | Vérifier le nom de domaine, puis `logs proxy` |
| Disque plein | `df -h` ; supprimer d'abord les vieilles sauvegardes **déjà copiées** ailleurs |
| Serveur perdu | Nouveau serveur, étapes 3 et 4 avec l'ancien `.env`, restauration, puis changement du nom de domaine |

Pendant une panne, les contrôleurs continuent : leurs saisies restent sur le téléphone et partent au retour du service.

## Reste à faire

Le fond de la carte publique vient d'un service gratuit (OpenFreeMap). S'il tombe, la carte des bureaux perd son décor, mais ni la saisie
ni les résultats en direct n'en dépendent.
