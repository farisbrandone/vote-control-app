# Vote Control

Collecte et visualisation des résultats électoraux au Cameroun. Cette première étape contient le référentiel
(découpage administratif, bureaux de vote), la carte interactive et les comptes des partis et de leurs contrôleurs.

## Démarrer

Prérequis : Docker, Node 22 ou plus, `pdftotext` (poppler-utils), Python 3.10 ou plus.

```bash
npm install
data/scripts/fetch_raw.sh   # limites, OpenStreetMap, GeoNames → data/raw
npm run db:up
npm run db:import
npm run admin:create -- "+2376XXXXXXXX" "Votre nom"   # affiche un mot de passe provisoire
npm run dev:api             # http://localhost:4100
npm run dev:web             # http://localhost:3100 (autre terminal)
```

La mise en ligne est décrite dans [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

Pour voir l'appli remplie de données fictives : `npm run demo`, puis [docs/DEMO.md](docs/DEMO.md).

## Comptes

1. Un parti demande son compte sur `/inscription`.
2. L'administrateur de la plateforme le vérifie puis l'active sur `/plateforme`.
3. Le parti invite son équipe sur `/espace`, une personne à la fois ou par CSV, et transmet les liens.

| Rôle | Droits |
|---|---|
| Administrateur | tout le parti |
| Superviseur | contrôleurs et couverture de sa commune, son département ou sa région |
| Contrôleur | son bureau, ou les bureaux de sa circonscription |

Le cloisonnement entre partis est appliqué par PostgreSQL (`db/migrations/002_comptes.sql`). L'API se connecte
avec le rôle `vote_app`, jamais avec le propriétaire de la base.

## Saisie des résultats

Le contrôleur photographie le PV, recopie les chiffres, les vérifie et les envoie. Une correction crée une nouvelle
version avec un motif ; l'API n'a pas le droit de modifier ni d'effacer une saisie. Les incohérences
(`packages/commun/controles.js`) sont signalées mais jamais bloquées, car un PV peut contenir une erreur.

### Hors ligne

Le site s'installe comme une appli (PWA). `public/sw.js` garde les pages, `public/file-envoi.js` garde les envois et
leurs photos dans IndexedDB jusqu'à confirmation du serveur. Il faut ouvrir une fois l'onglet Saisie avec du réseau :
il affiche alors « Prêt hors ligne ». Exige HTTPS (ou `localhost`) et un site compilé (`build` puis `start`, pas `dev`).
Après un changement de `sw.js` incompatible, augmenter le numéro de `CACHE`.

- Scrutins, dates d'ouverture et scrutins d'essai : `data/scrutins.json`, puis `npm run db:import`.
- Listes municipales : `data/scripts/extract_listes.py RESOLUTION.pdf data/out/listes_municipales.csv` (858 listes).
- Listes législatives : `data/out/listes_legislatives.csv`, relevées à la main sur la résolution scannée, **Centre seulement**.
- Une liste retirée des fichiers disparaît des formulaires après import ; les voix déjà saisies sont gardées.

## Vérification des PV

Une seconde personne (administrateur ou superviseur) compare chaque saisie à sa photo sur `/verification`. On ne vérifie pas sa
propre saisie, ni un PV sans photo ; un rejet est motivé, sort des totaux et revient au contrôleur. La vue `saisie_courante` donne
la dernière version de chaque bureau et sa décision : **toute nouvelle statistique doit partir d'elle**.

## Incidents et dossier de recours

Les contrôleurs signalent des faits sur `/incident`, hors ligne aussi. L'onglet Recours produit, par circonscription, un PDF
(`apps/api/src/recours.pdf.ts`) : délais, synthèse, incidence possible, faits, incohérences, résultats et photos avec leur empreinte
SHA-256. Les délais cités viennent des articles 132 à 134, 168 et 194 de la version 2012 du code : **à faire vérifier par un avocat**.

## Page publique et saisie citoyenne

Fermées par défaut. Trois accords successifs : la plateforme ouvre un scrutin (`/plateforme`), chaque parti choisit de publier
ses totaux (`/espace`, En direct, Publication), et la saisie citoyenne (`/temoin`) ne vaut que pour les communes pilotes désignées.
Un bureau citoyen compte quand 4 personnes concordent, dont une avec photo, et qu'aucune autre version n'atteint la moitié de ces voix
(vue `bureau_citoyen`). La plateforme peut écarter une saisie ou un témoin (`/plateforme/moderation`), avec un motif conservé ; le nombre de saisies écartées est public.

`/resultats` compare les sources sur les bureaux qu'elles ont en commun, et `/resultats/bureau` montre les chiffres de chacune.
Les réponses publiques sont calculées au plus toutes les 30 s (`apps/api/src/memoire.ts`). Limite connue : les numéros de téléphone ne sont pas vérifiés par SMS, une personne peut donc créer plusieurs comptes.

## Totaux en direct

`GET /parti/totaux/:scrutin` cumule la dernière version de chaque bureau, par territoire. `GET /parti/flux` (SSE) prévient
les écrans qu'il y a du nouveau, via `LISTEN/NOTIFY`, sans transmettre de résultat. Le proxy ne doit pas mettre ce flux en tampon.

Les sièges (`packages/commun/sieges.js`) suivent les articles 152 et 172 du code électoral. Deux limites : les égalités se
départagent à l'âge des candidats, que l'appli ne connaît pas (sièges laissés « non attribués »), et le quotient
de la proportionnelle n'est pas précisé par le code (quotient simple retenu).

## Variables de production

`NODE_ENV=production`, `DATABASE_URL` (rôle `vote_app`), `OWNER_DATABASE_URL` et `APP_DB_PASSWORD` (pour `db:import`),
`DB_PASSWORD` (Docker), `PHOTOS_DIR` (photos des PV, à sauvegarder avec la base), `API_URL` (lue à la compilation du site). Le site doit être servi en HTTPS, derrière un proxy
qui remplace l'en-tête `X-Forwarded-For` : la limite de tentatives de connexion en dépend.

## Tests

`npm run build -w @vote/api && npm test` : crée puis utilise la base jetable `vote_test`.

## Ajouter une région

```bash
python3 data/scripts/extract_bv.py LISTE.pdf data/out/bureaux_REGION.csv
pip install -r data/scripts/requirements.txt
python3 data/scripts/geocode_bv.py data/out/bureaux_REGION.csv data/out/bureaux_REGION_geo.csv
npm run db:import
```

L'extraction compare chaque commune aux totaux imprimés par ELECAM et échoue au moindre écart.
Avant de géocoder une autre région, élargir l'emprise `b` dans `fetch_raw.sh`.

## Précision des positions

| Valeur | Sens |
|---|---|
| `terrain` | relevée sur place, jamais écrasée par un réimport |
| `lieu` | établissement de même type et de même nom trouvé dans la commune |
| `localite` | village ou quartier trouvé dans la commune |
| `commune` | **aucune position connue** : point d'affichage dans la commune, à confirmer |

## Sources

- Bureaux : liste ELECAM du Centre, imprimée le 01/10/2025 (présidentielle). À actualiser pour le 7 février 2027.
- Limites : OCHA COD-AB, CC BY-IGO. Lieux : © contributeurs OpenStreetMap (ODbL), GeoNames (CC BY 4.0).
