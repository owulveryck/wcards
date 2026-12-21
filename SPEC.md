# Spécification technique : wcards, PWA de cartes de fidélité (iOS-first)

> Version 3.4, 2026-12-20. Abandonne Google Drive : tout reste sur le téléphone, la sauvegarde est un fichier exporté et importé. `SPEC.v0.md` est la demande d'origine.
> **DOIT** = exigence vérifiée à la recette. **DEVRAIT** = souhaitable, écart à justifier.

## 1. Objectif et périmètre

Application web installable pour scanner, retrouver et présenter en caisse ses cartes de fidélité. Ouverte à tous, sans compte.

**Critère de succès** : sans réseau ni connexion, présenter la bonne carte en moins de 5 secondes et 2 tapotements.

**Principes**
1. Tout fonctionne sur le téléphone, sans compte ni connexion.
2. Les données appartiennent à l'utilisateur et restent exploitables **si l'application disparaît**.
3. Aucun serveur, aucun secret, aucun coût d'infrastructure.

- **Cible** : iPhone, application installée, iOS 18.4 ou plus récent. iOS 17 en mode dégradé (pas de Wake Lock).
- **Langue** : français.

**Hors périmètre** : synchronisation entre appareils, partage synchronisé entre personnes, gestion des modifications simultanées, cartes de paiement, pièces d'identité, ajout au Wallet d'Apple, notifications.

## 2. Décisions

| # | Décision | Raison |
|---|---|---|
| D1 | **Site statique sur GitHub Pages**, à `https://cartes.owulveryck.info/` | Gratuit, rien à exploiter |
| D2 | **Sous-domaine dédié** | Sous `owulveryck.github.io`, toutes les pages du compte partagent l'accès aux cartes enregistrées ; un sous-domaine isole l'application |
| D3 | **Stockage local, sauvegarde par fichier** | Ni compte, ni projet Google, ni identifiant à gérer. Contrepartie : la sauvegarde dépend de l'utilisateur |
| D4 | **Un seul fichier JSON** pour toutes les cartes | Lisible sans l'application, et suffisant pour recréer les codes |
| D5 | **Partage par copie** (QR ou texte) | Ni droits ni synchronisation entre personnes |
| D6 | **TypeScript et Vite**, sans framework tant que l'interface reste simple | Peu de dépendances à surveiller |
| D8 | **Présentation en pile**, inspirée du Wallet d'Apple | Familière sur iPhone, beaucoup de cartes visibles d'un coup |
| D7 | **`zxing-wasm`** pour lire, **`bwip-js`** pour dessiner | `BarcodeDetector` est désactivé par défaut sur iOS |

## 3. Sauvegarde

- « Sauvegarder mes cartes » crée `wcards-AAAA-MM-JJ.wcards` (du JSON ; une extension propre évite que l'iPhone ne l'ouvre d'office dans une autre application), remis par la feuille de partage d'iOS (Fichiers, Drive, message…), ou téléchargé si elle est absente.
- Les réglages mettent la sauvegarde en avant, avec la date de la dernière. « Restaurer depuis un fichier » et « Effacer les cartes de ce téléphone » sont repliés sous « Autres options », le diagnostic sous « Diagnostic ».
- « Restaurer depuis un fichier » accepte tout fichier (les anciens `.json` compris) et **complète** les cartes présentes. Même `id` : la date `updatedAt` la plus récente l'emporte. Même nom et même code : la carte déjà présente est gardée. Rien n'est jamais supprimé par un import, et importer deux fois est sans effet.
- Une carte abîmée est ignorée et comptée ; les autres sont importées. L'écriture se fait en une seule transaction.
- Une carte non sauvegardée est perdue avec le téléphone. L'accueil DOIT donc afficher le nombre de cartes ajoutées ou modifiées depuis la dernière sauvegarde.
- L'application ne sait pas si l'utilisateur a vraiment gardé le fichier. Il contient les numéros en clair : le dire.

## 4. Données

### 4.1 Fichier de sauvegarde

```json
{
  "app": "wcards",
  "schema": 1,
  "exportedAt": "2026-12-20T18:05:00.000Z",
  "cards": [{
    "id": "6f1c…", "name": "Boulangerie", "format": "EAN_13", "payload": "4006381333931",
    "createdAt": "2026-12-20T18:00:00.000Z", "updatedAt": "2026-12-20T18:00:00.000Z"
  }]
}
```

Modifiable à la main : il est entièrement validé à la lecture.

### 4.2 Champs d'une carte

| Champ | Règles |
|---|---|
| `id` | UUID créé sur le téléphone |
| `name` | 1 à 80 caractères |
| `format` | `QR_CODE`, `AZTEC`, `DATA_MATRIX`, `PDF_417`, `EAN_13`, `EAN_8`, `UPC_A`, `CODE_128`, `CODE_39`, `CODE_93`, `ITF`, `CODABAR`, `MANUAL_NUMBER` |
| `payload` | Contenu exact, 4 096 caractères au plus. Jamais nettoyé ni converti en nombre |
| `payloadEncoding` | Facultatif. `base64` quand les octets du code ne sont pas de l'UTF-8 valide |
| `isGS1` | Facultatif. `true` pour un code GS1 : FNC1 initial, champs séparés par U+001D |
| `customerNumber` | Facultatif, 64 caractères. Numéro à dicter s'il diffère du contenu |
| `note` | Facultatif, 500 caractères |
| `color` | Facultatif, `#rrggbb`, fond de la carte. Absente : couleur automatique tirée du nom |
| `accent` | Facultatif, `#rrggbb`. Seconde couleur de l'enseigne, en liseré en haut de la carte. Ignoré sans `color` |
| `logoOn` | Facultatif. `none` : logo posé sans pastille (son fond est celui de la carte) ; `mono` : logo redessiné en blanc ou noir selon le fond. Absent : pastille blanche. Ignoré sans `color` |
| `locations` | Facultatif. 30 lieux au plus (une enseigne nombreuse ; au-delà le QR de partage ne suffit plus, l'envoi en message si), `{lat, lng, name}` : position arrondie à environ 10 m, nom facultatif de 60 caractères |
| `logo` | Facultatif. Image `data:` PNG, JPEG ou WebP, ou adresse `https:`. Une image `data:` n'est pas partagée |
| `logoSource` | Facultatif. Adresse `https:` d'origine d'un logo copié, transmise au partage |
| `createdAt`, `updatedAt` | ISO 8601, UTC |

Un champ inconnu est conservé à la réécriture. Les octets lus par le décodeur font foi, pas le texte qu'il propose.

### 4.3 Sur le téléphone

IndexedDB : les cartes, leur usage, la date de la dernière sauvegarde et la dernière position, qui n'est jamais exportée. Demander `navigator.storage.persist()` après la première carte.

## 7. Sécurité

| Risque | Mesure |
|---|---|
| Script d'un autre site de même origine | Sous-domaine réservé à l'application (D2) |
| Détournement du sous-domaine | Domaine déclaré dans GitHub avant le DNS. Vérifier `owulveryck.info` dans les réglages Pages du compte ; supprimer le `CNAME` si le site ferme |
| Publication malveillante | Double authentification GitHub, branche `main` protégée, aucun autre contributeur, dépendances verrouillées, actions figées par empreinte, `npm ci --ignore-scripts` |
| Injection de code | CSP stricte dans la page, aucun contenu utilisateur inséré en HTML |
| Logo piégé | Image redessinée en pixels avant stockage : ni script SVG, ni métadonnées. La CSP autorise les images et lectures `https:`, jamais les scripts |
| Affichage dans un autre site | GitHub Pages ne permet pas `frame-ancestors` : l'application refuse de démarrer dans un cadre |
| Téléphone déverrouillé | Accepté : les cartes sont lisibles sur l'appareil |

Le dépôt et le site sont publics. Ils ne contiennent ni carte ni secret. Aucun traceur, police ou script tiers. Seuls les logos provoquent des requêtes vers d'autres sites : recherche par nom, puis affichage des images non copiables.

## 8. Fonctionnalités

### 8.1 Ajouter

- **Caméra** : démarrée par un geste, caméra arrière, décodage dans un Web Worker à environ 8 images/s, accepté après 2 lectures identiques. Arrêt en arrière-plan. Ne pas changer d'URL pendant le scan : iOS peut révoquer l'autorisation.
- **Photo** : analysée sur l'appareil. Plusieurs codes trouvés : l'utilisateur choisit.
- **Saisie** : format au choix, ou numéro seul. Contenu et type du code sont repliés en bas du formulaire (« Code : … » les résume) : le scan les remplit d'ordinaire. Boutons à icône.
- **Contrôle** : avant d'enregistrer, générer le code, le relire et comparer. Écart : avertir, et n'enregistrer que si l'utilisateur insiste. Doublon : demander confirmation.
- Un contenu qu'un champ de saisie altérerait (binaire, GS1, retours à la ligne) est gardé à part et non modifiable ; on peut le remplacer.
- Un format non pris en charge est signalé, jamais converti en silence.

### 8.2 Présenter en caisse

- La carte touchée s'élève de la pile : couleur et logo en tête, puis un panneau `#FFFFFF` portant les barres `#000000` et le numéro en clair, même en thème sombre. Animation omise si l'utilisateur réduit les mouvements. Les autres cartes suivent en pile sous la carte ouverte : leur haut dépasse en bas de l'écran, faire défiler les déroule, en toucher une l'affiche. Boutons à icône : ✕ pour fermer, partage, crayon pour modifier.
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
- Tri : usage récent et fréquent, puis alphabétique. Chaque présentation compte pour 1 et perd la moitié de son poids en 30 jours. L'ordre ne change jamais pendant que l'écran est affiché.
- Avec une position connue, les cartes ayant un lieu passent en tête, de la plus proche à la plus éloignée, puis viennent les autres. Mention « À proximité » à moins de 1 km, distance au-delà. À l'ouverture de l'application ou au retour dans celle-ci, si l'utilisateur a déjà accepté une fois d'être localisé (choix mémorisé, oublié s'il refuse ensuite) et qu'un lieu est à moins de 300 m (1 km l'ouvrirait chez soi, entouré de commerces), la carte du magasin le plus proche s'affiche d'elle-même (à égalité, à 25 m près, l'une au hasard). Si l'on passe ensuite à une autre carte, celle-ci propose « Ajouter le lieu actuel à cette carte » : un lieu de la carte à moins de 50 m est déplacé ici (nom gardé), sinon un lieu est ajouté, code compris ; jamais si l'écran a été touché entre-temps ni par-dessus une autre fenêtre. Présenter une carte sans lieu connu autour propose « Enregistrer ce lieu », sans jamais masquer le code.
- La fenêtre des lieux, ouverte depuis la caisse ou la modification, liste, ajoute la position actuelle, nomme et supprime. Une position imprécise à plus de 500 m est refusée, un lieu à moins de 300 m d'un autre est ignoré : c'est le même grand magasin.
- L'autorisation n'est demandée qu'après un geste. À l'ouverture, la position n'est relue que si l'autorisation est déjà accordée. Une position de plus de 10 minutes est ignorée. Le nouvel ordre n'est pas appliqué si l'écran a été touché entre-temps.
- Cartes empilées : l'en-tête de chacune (logo à gauche, nom à droite) dépasse, la dernière est entière. « + » et réglages en haut à droite.

**Logo** : proposé d'après le nom, image choisie sur l'appareil, ou adresse web `https`.
- **Recherche** : pendant la saisie du nom si la carte n'a pas de logo, ou par le bouton « Rafraîchir logo et couleurs ». Wikidata fournit le logo (P154), copié depuis Wikimedia Commons ; à défaut le site officiel (P856), dont on affiche l'icône, prise sur le site puis chez DuckDuckGo. Commons est aussi fouillé directement (fichiers dont le titre porte le nom et le mot logo), en une requête : des logos y sont sans fiche Wikidata. Quatre propositions au plus, avec une description pour les homonymes ; **jamais appliquées sans un toucher**. Un échec automatique est silencieux.
- **Couleurs de l'enseigne** : tirées des pixels du logo, sur le téléphone, hors ligne pour un logo copié. Les sites des marques ne livrent pas leurs couleurs à l'application (CORS) et Wikidata ne les a presque jamais. Fond opaque non blanc du logo → fond de la carte, logo sans pastille, son fond effacé à l'affichage (bordure et nuances comprises, pour qu'aucun cadre ne se voie) ; logo au trait d'une seule couleur → carte de cette couleur, logo `mono` ; sinon couleur dominante en fond, suivante en liseré (jamais un gris ni le bord adouci des lettres), pastille blanche si une couleur du logo ressort mal. Proposées après le choix d'un logo et par « Rafraîchir », avec un aperçu ; **jamais appliquées sans un toucher**. Choisir soi-même une couleur retire le liseré et la pose du logo. Un logo dont le site interdit la lecture (icône DuckDuckGo) ne donne pas de couleurs : l'application le dit.
- L'image est réduite à 256 px de côté et copiée dans la carte : elle fonctionne hors ligne et suit la sauvegarde.
- Beaucoup de sites interdisent cette copie (CORS). L'adresse est alors gardée et l'image n'apparaît qu'avec du réseau ; l'application le dit et propose d'importer l'image. Copier l'image par un relais tiers est exclu.

### 8.4 Partager une carte

Le destinataire reçoit une **copie indépendante**, enregistrée sur son téléphone.

- **Côte à côte** : l'application affiche un QR de partage ; l'autre personne le scanne avec la sienne. Sans réseau ni connexion.
- **À distance** : partage iOS d'un texte, que le destinataire colle dans le champ « Enseigne » d'une nouvelle carte (pas de lecture du presse-papiers : iOS la refuse).
- Format : `wcards:2:` suivi, en base64url, d'un octet (0 : JSON brut, 1 : deflate-raw) et du JSON compact : clés d'une lettre, format par son rang, style `rrggbb[rrggbb][~none|~mono]`, adresses de logos Wikimedia et DuckDuckGo abrégées, lieux en écarts de dix-millièmes de degré. Environ deux fois plus court que `wcards:1:` (JSON en base64url), toujours lu. Décompression arrêtée à 16 Ko. Sans `id` ni dates. Note et lieux inclus par défaut, avec une case pour les retirer. L'adresse web du logo est incluse et le destinataire télécharge l'image ; un logo venu du téléphone n'a pas d'adresse et n'est pas transmis. Entièrement validé, puis **confirmé par l'utilisateur** avant enregistrement.
- Ne pas utiliser de lien : sur iPhone il s'ouvrirait dans Safari, dont le stockage est séparé de l'application installée.

### 8.5 Fonctionnement hors ligne

- Service worker : page, scripts, WASM et icônes précachés. Les requêtes vers d'autres sites ne passent pas par lui.
- Nouvelle version : bandeau « Recharger », jamais de rechargement automatique.
- Dans Safari, inviter à installer l'application **avant** d'ajouter des cartes : le stockage de Safari peut être purgé après 7 jours sans visite.

## 9. Exigences non fonctionnelles

Liste visible en moins de 1 s hors ligne avec 200 cartes ; code affiché en moins de 200 ms ; encodeurs et scanner chargés séparément ; cibles de 44 px, contraste AA, VoiceOver sur les parcours principaux.

## 10. Lots et critères d'acceptation

**Lot 0, prototype sur iPhone** (protocole dans `README.md`)
- [x] Scan et affichage d'un code depuis un téléphone.
- [ ] Dans l'application **installée**, une sauvegarde est enregistrée dans Fichiers, puis restaurée après effacement.
- [ ] Un code affiché est lu par une vraie douchette.

**Lot 1, usage quotidien** : service worker, accueil et recherche, modification, sauvegarde par fichier.
- [x] Tout fonctionne en mode avion, sauvegarde comprise (vérifié dans Chromium, à confirmer sur iPhone).
- [x] Un import ne supprime ni n'écrase une carte plus récente.

**Lot 2, qualité des codes et partage** : contrôle avant enregistrement, contenus binaires et GS1, partage par QR et texte.
- [x] Aller-retour génération puis lecture réussi pour chaque format, y compris binaire et GS1.
- [x] Un QR de partage invalide ou piégé est refusé sans effet.

**Lot 3, confort** : pile de cartes, logos, proximité, couleurs, aide à l'installation.
- [x] Un logo copié s'affiche hors ligne et survit à une restauration.
- [x] Localisation refusée : l'application reste pleinement utilisable.
- [ ] Tri par proximité vérifié dans un vrai magasin.

**Lot 4, ouverture au public** : accessibilité, essais avec des personnes extérieures.

Tests : Vitest et Playwright. Ils **ne remplacent pas** un iPhone pour la caméra, l'installation et la feuille de partage.

## 11. Mise en service

Pousser sur `main` : `.github/workflows/pages.yml` teste, construit et publie. Réglage unique : Settings → Pages → Source : *GitHub Actions*. Domaine : `cartes.owulveryck.info` déclaré dans Settings → Pages, et `CNAME` `cartes` → `owulveryck.github.io` dans Route 53. Protéger le compte GitHub par la double authentification.

Changer d'adresse ensuite oblige chacun à sauvegarder, réinstaller, puis importer son fichier.

## 12. Limitations connues

- [ ] Luminosité non réglable depuis le web.
- [ ] Autorisation caméra parfois redemandée à chaque lancement.
- [ ] Stockage séparé entre Safari et l'application installée.
- [ ] Pas de sauvegarde automatique : un site ne peut pas écrire seul un fichier sur iPhone.
- [ ] Certains logos pris sur le web ne peuvent pas être copiés.
- [ ] Certaines douchettes laser lisent mal les écrans : dicter le numéro.

## 13. Références

[Stockage WebKit](https://webkit.org/blog/14403/updates-to-storage-policy/) · [Wake Lock](https://bugs.webkit.org/show_bug.cgi?id=254545) · [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) · [bwip-js](https://github.com/metafloor/bwip-js)
