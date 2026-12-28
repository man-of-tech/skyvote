# SkyVote

Application de démonstration de Skycloud. La salle vote depuis son téléphone, les résultats bougent en direct sur l'écran.

| Adresse | Pour qui |
|---|---|
| `/` | le public, sur téléphone |
| `/ecran` | le vidéoprojecteur : résultats, QR code, version, instance qui répond |
| `/regie` | le présentateur : charge, erreur volontaire, export S3, remise à zéro |
| `/sante` | Skycloud, avant chaque mise en ligne |

L'application démarre sans aucune base. Chaque brique ajoutée dans Skycloud s'allume au déploiement suivant :
`DATABASE_URL` (votes gardés dans PostgreSQL), `REDIS_URL` (pages vues partagées), `S3_*` (exports CSV),
`CODE_REGIE` (variable secrète à créer soi-même : sans elle, la régie refuse tout).

- `skyvision.json` règle le démarrage, le chemin de santé et une tâche planifiée toutes les 5 minutes.
- `worker/` est une tâche de fond avec un disque persistant : second service, type Worker, dossier `worker`.

## Branches de la démo

- `main` : version en ligne, bordeaux.
- `couleur` : version v2, orange. Ouvrir une pull request vers `main` pour montrer la prévisualisation, puis fusionner.
- `panne` : la vérification de santé répond 500. À déployer en prévisualisation : Skycloud refuse de la mettre en ligne.

## Mettre sur GitHub

Créez un dépôt vide `skyvote` sur votre compte GitHub, puis, depuis ce dossier :

```sh
git remote add origin https://github.com/VOTRE-COMPTE/skyvote.git
git push -u origin main couleur panne
```

## Essayer sur son poste

```sh
npm ci
CODE_REGIE=essai npm start     # http://localhost:3000/ecran
```
