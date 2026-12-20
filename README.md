# wcards

Cartes de fidélité sur le téléphone, sauvegardées dans votre propre Google Drive. Site statique, sans serveur. La référence est [SPEC.md](SPEC.md).

**État : lot 0**, prototype servant à choisir la méthode de connexion à Google sur iPhone.

## Développer

Prérequis : Node 24, et ffmpeg pour `e2e`.

```bash
npm ci
npm run dev       # http://localhost:5173
npm run dev:lan   # HTTPS auto-signé sur le réseau local, port 8443 : caméra d'un téléphone
npm test          # tests unitaires, Drive imité
npm run e2e       # parcours dans Chromium, Google et Drive imités
                  # (première fois : npx playwright install chromium-headless-shell)
npm run build     # site dans dist/
```

Pour utiliser le vrai Google en local, copier `.env.example` en `.env.local` et y mettre l'identifiant client. Google refuse les adresses IP : la connexion ne peut pas fonctionner avec `dev:lan`.

Mise en service : SPEC §11.

## Essais sur iPhone

Sur `https://cartes.owulveryck.info`. « Copier le diagnostic » donne un résumé sans contenu de carte.

| # | Essai | Attendu |
|---|---|---|
| 1 | Safari : Partager → Sur l'écran d'accueil, puis ouvrir l'icône | Diagnostic : « application installée » |
| 2 | Scanner et enregistrer une carte | « 1 changement à envoyer vers Drive » |
| 3 | **Se connecter (fenêtre)** | Retour dans l'application, « Synchronisé avec Drive » |
| 4 | Fermer et rouvrir l'application | Carte présente, connexion à refaire pour synchroniser |
| 5 | **Se connecter (redirection)** | Même résultat qu'à l'essai 3 |
| 6 | Ouvrir Drive | `MesCartes/<enseigne>/` avec `carte.json` et `code.png` |
| 7 | Effacer le cache du téléphone, se reconnecter | Carte restaurée |
| 8 | Répéter 3 et 5 le lendemain | Toujours fiable |
| 9 | Présenter un code à une vraie douchette | Code lu |
| 10 | Copier à la main un dossier de carte dans Drive, synchroniser | Copie invisible, comme prévu (SPEC §4.1) |

Pendant ces essais, l'application OAuth peut rester en mode *Testing*, avec votre compte parmi les testeurs.
