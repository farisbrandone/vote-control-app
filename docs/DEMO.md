# Parcourir la démonstration

Une soirée électorale fictive dans la région du Centre : municipales et législatives, 4 450 contrôleurs pour le parti Alpha, environ
12 000 PV déjà reçus, et d'autres qui arrivent toutes les quelques secondes pendant près de deux heures. Les voix sont tirées au hasard. La base est séparée de la vraie.

```bash
npm run demo          # puis ouvrir http://127.0.0.1:3200
npm run demo:creer    # repartir de zéro (démonstration arrêtée)
```

Utilisez bien `127.0.0.1` et non `localhost` : vos connexions à l'appli réelle restent ainsi séparées.
Pour garder plusieurs rôles ouverts, prenez une fenêtre privée ou un autre navigateur par rôle.

**Mot de passe de tous les comptes : `demo2027`**

| Rôle | Téléphone |
|---|---|
| Administratrice du parti Alpha | 699 000 001 |
| Superviseur Alpha, Yaoundé (Mfoundi) | 699 000 002 |
| Superviseure Alpha, Lekié | 699 000 003 |
| Contrôleuse Alpha, Awa (un seul bureau) | 699 000 004 |
| Administrateur du parti Bêta | 699 000 011 |
| Plateforme | 699 000 000 |

## Le parcours (30 minutes)

1. **Le parti suit la soirée** (699 000 001). *En direct* : regardez les chiffres bouger, puis descendez Centre › Mfoundi › une commune.
   Essayez « Score d'une liste » et « PV validés seulement ».
2. **Une contrôleuse saisit** (699 000 004, fenêtre réduite à la taille d'un téléphone). *Municipales* : son PV a été rejeté, elle le reprend.
   *Législatives* : elle saisit un nouveau PV. La photo à joindre est `data/photos-demo/a-saisir/pv-legislatives-awa.jpg`.
3. **Un superviseur vérifie** (699 000 002). *PV reçus › Vérifier les PV* : environ un PV sur quatre contient une erreur de recopie. Trouvez-la.
4. **Le parti prépare un recours** (699 000 001). *Recours › Lekié-Est › Télécharger le PDF*.
5. **Le public consulte** (sans compte) : `/resultats`, source *Municipales › Comparer*, puis un bureau aux chiffres différents.
6. **Un citoyen témoigne** (sans compte) : `/temoin`, créez un compte, cherchez « lycee » dans Yaoundé 6e.
7. **La plateforme arbitre** (699 000 000) : activez le parti Gamma, puis *Municipales › Modérer les saisies citoyennes*.

## Ce qu'il faut se demander à chaque écran

- Est-ce que je comprends quoi faire sans explication ?
- Quel chiffre ai-je cherché sans le trouver ?
- Qu'est-ce que je n'ai jamais regardé ?
