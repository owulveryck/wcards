# Spécification technique : wcards, PWA de cartes de fidélité (iOS-first)

> Version 2.0, 2026-12-20. Abandonne Cloud Run et Firestore au profit d'un site statique et du Google Drive de chacun. `SPEC.v0.md` est la demande d'origine.
> **DOIT** = exigence vérifiée à la recette. **DEVRAIT** = souhaitable, écart à justifier.

## 1. Objectif et périmètre

Application web installable pour scanner, retrouver et présenter en caisse ses cartes de fidélité. Ouverte à toute personne disposant d'un compte Google, ou sans compte si elle renonce à la sauvegarde.

**Critère de succès** : sans réseau ni connexion, présenter la bonne carte en moins de 5 secondes et 2 tapotements.

**Principes**
1. Le téléphone suffit au quotidien. Google ne sert qu'à sauvegarder, restaurer et changer d'appareil.
2. Les données appartiennent à l'utilisateur et restent exploitables **si l'application disparaît**.
3. Aucun serveur, aucun secret, aucun coût d'infrastructure.

- **Cible** : iPhone, application installée, iOS 18.4 ou plus récent. iOS 17 en mode dégradé (pas de Wake Lock).
- **Langue** : français.

**Hors périmètre** : partage synchronisé entre personnes, gestion des modifications simultanées, cartes de paiement, pièces d'identité, Apple Wallet, notifications.

## 2. Décisions

| # | Décision | Raison |
|---|---|---|
| D1 | **Site statique sur GitHub Pages**, à `cartes.owulveryck.info` | Gratuit, rien à exploiter |
| D2 | **Sous-domaine dédié** | Sous `*.github.io`, toutes les pages d'un compte partagent stockage et droits ; un sous-domaine isole l'application |
| D3 | **Stockage dans le Drive de l'utilisateur**, droit `drive.file` | Droit classé non sensible par Google : pas de vérification obligatoire, pas d'accès aux autres fichiers |
| D4 | **Un dossier par carte**, avec JSON et image | Lisible et présentable sans l'application |
| D5 | **Partage par copie** (QR ou texte) | Ni droits ni synchronisation entre personnes |
| D6 | **TypeScript et Vite**, sans framework tant que l'interface reste simple | Peu de dépendances à surveiller |
| D7 | **`zxing-wasm`** pour lire, **`bwip-js`** pour dessiner | `BarcodeDetector` est désactivé par défaut sur iOS |

## 3. Quand Google est-il nécessaire ?

| Situation | Connexion |
|---|---|
| Ouvrir, chercher, présenter, ajouter, modifier | Non |
| Envoyer les changements vers Drive | Oui |
| Récupérer les cartes d'un autre appareil | Oui |
| Cache effacé, nouveau téléphone | Oui, une fois |

Une carte non envoyée serait perdue si le cache était effacé. L'interface DOIT donc afficher le nombre de changements en attente et proposer l'envoi juste après un ajout.

## 4. Données

### 4.1 Dans Drive

```
MesCartes/
└── Boulangerie/
    ├── carte.json
    └── code.png      # absent pour un numéro seul
```

```json
{
  "app": "wcards",
  "schema": 1,
  "card": {
    "id": "6f1c…", "name": "Boulangerie", "format": "EAN_13", "payload": "4006381333931",
    "createdAt": "2026-12-20T18:00:00.000Z", "updatedAt": "2026-12-20T18:00:00.000Z"
  }
}
```

- Chaque fichier et dossier porte des `appProperties` (`wcards` : `root`, `card`, `json` ou `png` ; `cardId`). L'application retrouve ses fichiers par elles, jamais par leur nom : renommer ou déplacer un dossier ne casse rien.
- `carte.json` est écrit **en dernier** : sa présence signifie que la carte est complète. Tout envoi est rejouable sans créer de doublon.
- Supprimer une carte met son dossier à la corbeille de Drive, d'où il reste récupérable.
- Le JSON est modifiable à la main : il est entièrement validé à la lecture. Un fichier illisible est signalé, **jamais écrasé ni traité comme une suppression**.

**Limite importante** : `drive.file` ne montre que les fichiers créés par l'application ou ouverts explicitement avec elle. Une carte copiée à la main dans `MesCartes` est à considérer comme invisible. Le partage passe par l'application (§8.4).

### 4.2 Champs d'une carte

| Champ | Règles |
|---|---|
| `id` | UUID créé sur le téléphone |
| `name` | 1 à 80 caractères |
| `format` | `QR_CODE`, `AZTEC`, `DATA_MATRIX`, `PDF_417`, `EAN_13`, `EAN_8`, `UPC_A`, `CODE_128`, `CODE_39`, `CODE_93`, `ITF`, `CODABAR`, `MANUAL_NUMBER` |
| `payload` | Contenu exact, 4 096 caractères au plus. Jamais nettoyé ni converti en nombre |
| `createdAt`, `updatedAt` | ISO 8601, UTC |

Champs facultatifs ajoutés au lot 2, sans changer `schema` : `payloadEncoding` (`base64` pour un contenu binaire), `isGS1`, `customerNumber`, `note`, `color`, `locations` (10 lieux au plus, arrondis à environ 10 m). Un champ inconnu DOIT être conservé à la réécriture.

### 4.3 Sur le téléphone

IndexedDB : les cartes et leur état (`pending` : `save` ou `delete`), puis usage, dernière position et réglages. Demander `navigator.storage.persist()` après la première carte.

## 5. Connexion à Google

Aucun secret : l'identifiant client est public, et Google ne répond qu'aux adresses déclarées. Chaque utilisateur obtient un jeton pour son seul Drive.

- Le jeton reste **en mémoire**, jamais dans le stockage, l'URL ou les journaux. Il dure environ une heure, sans renouvellement automatique.
- `state` aléatoire à usage unique, valable 10 minutes.
- Vérifier que `drive.file` figure dans les droits accordés : l'utilisateur peut décocher la case.
- Expiration : message et bouton de reconnexion. **Jamais** de redirection automatique ni de perte locale.

### Méthode à choisir au lot 0

| | Fenêtre de Google (GIS) | Redirection |
|---|---|---|
| Position de Google | Recommandée pour un site sans serveur | « Déconseillée », maintenue pour compatibilité |
| Risque sur iPhone | Fenêtre bloquée ou sans retour dans l'application installée | Retour hors de l'application |
| Script tiers | Oui, chargé seulement à la connexion | Non |

Le prototype propose les deux. **Règle de choix** : la fenêtre si elle fonctionne de façon fiable dans l'application installée ; sinon la redirection. Retirer ensuite l'autre méthode et les autorisations CSP correspondantes. Si les deux échouent : petit service Cloud Run sans base, qui détient le secret et échange le code d'autorisation.

## 6. Synchronisation

Déclenchée après une connexion, après un changement si le jeton est encore valide, ou par le bouton.

1. Lire les `carte.json` de Drive.
2. Comparer. En cas de différence, la date `updatedAt` la plus récente l'emporte.
3. Envoyer les ajouts et modifications, mettre les suppressions à la corbeille.
4. Remplacer l'état local en une seule transaction. Un changement fait pendant la synchronisation reste en attente.

**Protection contre le mauvais compte** : si Drive ne contient aucune carte alors que le téléphone en a de déjà sauvegardées, ne rien supprimer localement et prévenir. Au lot 1, mémoriser aussi l'identifiant du compte et demander confirmation s'il change.

## 7. Sécurité

| Risque | Mesure |
|---|---|
| Script d'un autre site de même origine | Sous-domaine réservé à l'application (D2) |
| Publication malveillante | Double authentification GitHub, branche `main` protégée, aucun autre contributeur, dépendances verrouillées, actions figées par empreinte, `npm ci --ignore-scripts` |
| Injection de code | CSP stricte dans la page, aucun contenu utilisateur inséré en HTML |
| Vol du jeton | En mémoire, une heure, limité aux fichiers de l'application |
| Détournement du sous-domaine | Domaine vérifié chez GitHub, enregistrement TXT conservé ; supprimer le CNAME si le site ferme |
| Affichage dans un autre site | GitHub Pages ne permet pas `frame-ancestors` : l'application refuse de démarrer dans un cadre |
| Téléphone déverrouillé | Accepté : les cartes sont lisibles sur l'appareil |

Le dépôt et le site sont publics. Ils ne contiennent ni carte ni secret. Aucun traceur, police ou script tiers en dehors de la connexion.

## 8. Fonctionnalités

### 8.1 Ajouter

- **Caméra** : démarrée par un geste, caméra arrière, décodage dans un Web Worker à environ 8 images/s, accepté après 2 lectures identiques. Arrêt en arrière-plan. Ne pas changer d'URL pendant le scan : iOS peut révoquer l'autorisation.
- **Photo** : analysée sur l'appareil. Plusieurs codes trouvés : l'utilisateur choisit.
- **Saisie** : format au choix, ou numéro seul.
- **Contrôle** : avant d'enregistrer, générer le code, le relire et comparer. Écart : avertir. Doublon : avertir sans bloquer.
- Un format non pris en charge est signalé, jamais converti en silence.

### 8.2 Présenter en caisse

- Plein écran, fond `#FFFFFF`, barres `#000000`, même en thème sombre. Numéro en clair dessous.
- Largeur de module **entière en pixels physiques**, 2 px CSS au moins. Un code 1D trop long est pivoté de 90° ; s'il reste trop dense, prévenir.
- Wake Lock, redemandé au retour au premier plan.
- Aucune API web ne règle la luminosité d'un iPhone : simple rappel, aucun faux réglage.

| Format | Zone calme minimale, en modules |
|---|---|
| EAN-13 | 11 à gauche, 7 à droite |
| EAN-8 | 7 de chaque côté |
| UPC-A | 9 de chaque côté |
| Code 128, 39, 93, ITF, Codabar | 10 de chaque côté |
| QR (correction `M`) | 4 autour |
| PDF417, DataMatrix, Aztec | 2 autour |

### 8.3 Accueil

- Affiché depuis IndexedDB, sans attendre le réseau. Recherche insensible à la casse et aux accents.
- Tri : cartes utilisées à moins de 1 km, puis usage récent et fréquent, puis alphabétique. Les lieux s'apprennent par un bouton « Mémoriser ce magasin ». Autorisation demandée après un geste seulement.
- Initiales sur fond coloré. Pas de logos récupérés : un site statique ne peut pas lire les icônes d'autres sites sans passer par un tiers.

### 8.4 Partager une carte

Le destinataire reçoit une **copie indépendante**, enregistrée dans son propre Drive.

- **Côte à côte** : l'application affiche un QR de partage ; l'autre personne le scanne avec la sienne. Sans réseau ni connexion.
- **À distance** : partage iOS d'un texte, que le destinataire colle dans « Importer ».
- Format : `wcards:1:` suivi du JSON en base64url, sans `id`, dates ni lieux. Validé comme un `carte.json`, puis **confirmé par l'utilisateur** avant enregistrement.
- Ne pas utiliser de lien : sur iPhone il s'ouvrirait dans Safari, dont le stockage est séparé de l'application installée.

### 8.5 Fonctionnement hors ligne

- Service worker : page, scripts, WASM et icônes précachés. Aucune requête vers Google n'est mise en cache.
- Nouvelle version : bandeau « Recharger », jamais de rechargement automatique.
- Dans Safari, inviter à installer l'application **avant** d'ajouter des cartes : le stockage de Safari peut être purgé après 7 jours sans visite.

## 9. Exigences non fonctionnelles

Liste visible en moins de 1 s hors ligne avec 200 cartes ; code affiché en moins de 200 ms ; encodeurs et scanner chargés séparément ; cibles de 44 px, contraste AA, VoiceOver sur les parcours principaux.

## 10. Lots et critères d'acceptation

**Lot 0, prototype sur iPhone** (protocole dans `README.md`)
- [x] Scan et affichage d'un code depuis un téléphone.
- [ ] Au moins une méthode de connexion fonctionne dans l'application **installée**.
- [ ] Une carte est envoyée vers Drive, puis restaurée après effacement du cache.
- [ ] Un code affiché est lu par une vraie douchette.

**Lot 1, usage quotidien** : service worker, accueil et recherche, modification, choix de la méthode de connexion, contrôle du compte.
- [ ] Tout fonctionne en mode avion, sauf la synchronisation.
- [ ] Aucune carte perdue si la synchronisation est interrompue à n'importe quelle étape.

**Lot 2, qualité des codes et partage** : contrôle avant enregistrement, contenus binaires et GS1, partage par QR et texte.
- [ ] Aller-retour génération puis lecture réussi pour chaque format.
- [ ] Un QR de partage invalide ou piégé est refusé sans effet.

**Lot 3, confort** : proximité, couleurs, aide à l'installation.

**Lot 4, ouverture au public** : accessibilité, publication OAuth, essais avec des personnes extérieures.

Tests : Vitest avec un Drive imité, et Playwright. Ils **ne remplacent pas** un iPhone pour la caméra, l'installation et Google.

## 11. Mise en service

À faire par le propriétaire.

1. **GitHub** : créer un dépôt public, puis Settings → Pages → Source : *GitHub Actions*. Déclarer `cartes.owulveryck.info` comme domaine **avant** de modifier le DNS.
2. **DNS** : `cartes` en `CNAME` vers `<compte>.github.io`, sans nom de dépôt.
3. **Domaine** : le vérifier dans les réglages du compte GitHub (Pages → *Add a domain*, enregistrement TXT à conserver), puis cocher *Enforce HTTPS*. Le DNS et le certificat peuvent prendre jusqu'à 24 h.
4. **Google Cloud** : créer un projet sans facturation, activer *Google Drive API*, puis dans Google Auth Platform :
   - audience *Externe* ;
   - droit `https://www.googleapis.com/auth/drive.file` ;
   - page d'accueil `https://cartes.owulveryck.info/`, confidentialité `https://cartes.owulveryck.info/confidentialite.html` ;
   - client « Application Web », origine JavaScript `https://cartes.owulveryck.info` et URI de redirection `https://cartes.owulveryck.info/` (barre finale comprise). Ajouter `http://localhost:5173` et `http://localhost:5173/` pour le développement, de préférence dans un client séparé.
5. **Identifiant client** : le déclarer dans GitHub, Settings → Secrets and variables → Actions → *Variables*, sous `GOOGLE_CLIENT_ID`. Le « code secret » fourni par Google ne sert pas : ne le copier nulle part.
6. **Publier** : pousser sur `main`.

**Ouverture au public** : passer l'audience en *Production*. Aucune vérification n'est obligatoire avec ce seul droit. La vérification de marque, plus légère, est nécessaire pour afficher le nom et le logo de l'application sur l'écran de Google.

**Ne jamais changer** de projet Google Cloud ensuite : les cartes existantes risqueraient de devenir invisibles pour l'application. Changer d'adresse oblige à réinstaller et à restaurer depuis Drive.

## 12. Limitations connues

- [ ] Luminosité non réglable depuis le web.
- [ ] Autorisation caméra parfois redemandée à chaque lancement.
- [ ] Stockage séparé entre Safari et l'application installée.
- [ ] Synchronisation seulement application ouverte et connectée.
- [ ] Une carte copiée à la main dans Drive n'apparaît pas.
- [ ] Certaines douchettes laser lisent mal les écrans : dicter le numéro.

## 13. Références

[Droits Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Envoi de fichiers](https://developers.google.com/workspace/drive/api/guides/manage-uploads) · [appProperties](https://developers.google.com/workspace/drive/api/guides/properties) · [Fenêtre Google](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [Redirection](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow) · [Vérification OAuth](https://support.google.com/cloud/answer/13464321) · [Domaine GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) · [Vérification du domaine](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages) · [Stockage WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/) · [Wake Lock](https://bugs.webkit.org/show_bug.cgi?id=254545) · [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) · [bwip-js](https://github.com/metafloor/bwip-js)
