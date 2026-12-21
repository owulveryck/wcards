# wcards

**Application : <https://cartes.owulveryck.info/>**

Cartes de fidélité sur le téléphone, même sans réseau. Site statique, sans serveur ni compte ; la sauvegarde est un fichier que l'on exporte et importe. La référence est [SPEC.md](SPEC.md).

**État : lot 3.** Utilisable hors ligne : scan, présentation, recherche, logos, partage, tri par proximité, sauvegarde. Reste à essayer sur un iPhone.

## Développer

Prérequis : Node 24, et ffmpeg pour `e2e`.

```bash
npm ci
npm run dev       # http://localhost:5173
npm run dev:lan   # HTTPS auto-signé sur le réseau local, port 8443 : caméra d'un téléphone
npm test          # tests unitaires
npm run e2e       # parcours dans Chromium
                  # (première fois : npx playwright install chromium-headless-shell)
npm run icons     # redessine les icônes de public/
npm run build     # site et service worker dans dist/ (pas de mode hors ligne en développement)
```

Mise en service : SPEC §11.

## Essais sur iPhone

Sur `https://cartes.owulveryck.info/`. « Copier le diagnostic », dans les réglages, donne un résumé sans contenu de carte.

| # | Essai | Attendu |
|---|---|---|
| 1 | Safari : Partager → Sur l'écran d'accueil, puis ouvrir l'icône | Diagnostic : « application installée » |
| 2 | Scanner et enregistrer une carte, fermer puis rouvrir | Carte présente, « 1 carte non sauvegardée » |
| 3 | Réglages : sauvegarder, choisir « Enregistrer dans Fichiers » | Fichier `wcards-….wcards` présent dans Fichiers ; le toucher ne l'ouvre dans aucune autre application |
| 4 | Autres options : effacer les cartes de ce téléphone, puis « Restaurer depuis un fichier » | Cartes restaurées, logos compris |
| 5 | Saisir le nom d'une grande enseigne, toucher le logo proposé. Puis ajouter un logo depuis les photos, et depuis une adresse web | Logo affiché, ou message si le site interdit la copie |
| 6 | Présenter un code à une vraie douchette | Code lu |
| 7 | Mode avion, fermer puis rouvrir l'application, présenter une carte | Tout fonctionne |
| 8 | Partager une carte, la scanner depuis un second téléphone, puis l'envoyer par message et la coller | Carte reçue avec note, couleur et lieux, à vérifier puis enregistrer |
| 9 | En magasin, présenter une carte, « Enregistrer ce lieu », l'ajouter et le nommer, puis rouvrir l'application sur place | Sa carte s'affiche seule, les autres pliées en bas ; les toucher ramène à la pile |
