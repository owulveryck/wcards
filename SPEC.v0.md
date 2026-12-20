# Spécification technique — PWA de gestion de cartes de fidélité (Famille, iOS-first)

## 1. Objectif & contexte
Concevoir et implémenter une **Progressive Web App (PWA)** privée, optimisée pour **iPhone (Safari / mode standalone)**, pour scanner, stocker, retrouver et afficher des cartes de fidélité (QR codes, codes-barres, numéros clients) pour un cercle familial.

- **Région cible** : `europe-west9` (Paris) pour Cloud Run et le stockage associé.
- **Projet GCP** : pas encore créé ; fournir les commandes `gcloud` d’initialisation, activation d’APIs, IAM, budget et déploiement.
- **Authentification** : comptes Google avec liste d’utilisateurs autorisés (allowlist), sans inscription publique.

## 2. Contraintes clés, sécurité & coût quasi nul
- **Budget prioritaire (~0 €/mois)** : éviter tout coût fixe inutile (notamment un External Application Load Balancer GCP exigé par l’IAP classique).
- **Architecture périmétrique au choix (le LLM doit justifier et implémenter la plus économique)** :
  1. **Option A (100 % GCP sans LB)** : Cloud Run (`europe-west9`, `min-instances=0`, `--no-allow-unauthenticated` ou IAP direct si disponible sur le service) + vérification stricte de jeton ID Google côté serveur + allowlist d’emails (`ALLOWED_EMAILS` / config).
  2. **Option B (Zero Trust edge)** : proxy/DNS avec SSO Google & allowlist (ex. Cloudflare Access) devant Cloud Run (`europe-west9`), rejetant toute requête non authentifiée.
- **Contrôle d’accès serveur** : `shared` (visible par la famille autorisée) par défaut ; `private` (visible uniquement par `ownerEmail`).
- **Garde-fous financiers** : alertes de budget GCP (`0,01 €`, `1 €`, `5 €`), timeouts courts, concurrence maîtrisée.
- **Frontend minimaliste** : **Vite + TypeScript** (Vanilla TS ou Preact), bundle léger, manifest PWA (`display: standalone`), Service Worker minimal (pas d’exécution en arrière-plan, pas de push/polling, pas de `Periodic Background Sync`).
- **Offline-first & démarrage instantané** : lecture immédiate depuis `IndexedDB` + `Cache API` ; synchronisation déclenchée au premier plan (`visibilitychange` / `focus` / bouton manuel).
- **Fidélité au format d’origine** : conserver le format exact (`EAN-13`, `CODE-128`, `QR`, etc.) pour éviter les rejets par les douchettes en caisse.

## 3. Fonctionnalités attendues

### 3.1 Capture & décodage
- Entrées : **caméra en direct**, **import photo** (galerie iOS), **saisie manuelle** (numéro client / code brut).
- Décodage côté client (ex. ZXing / `BarcodeDetector` avec fallback) pour extraire `payload` et `format` (`QR_CODE`, `EAN_13`, `EAN_8`, `CODE_128`, `CODE_39`, `UPC_A`, `PDF_417`, `AZTEC`, `DATA_MATRIX`, `MANUAL_NUMBER`).

### 3.2 Rendu caisse professionnel & lisibilité
- **Rendu vectoriel / haute résolution** :
  - 1D (`EAN-13`, `EAN-8`, `CODE-128`, `CODE-39`, `UPC-A`) : SVG/Canvas net avec **quiet zones** obligatoires et ratio de barres respecté.
  - 2D (`QR`, `Aztec`, `PDF-417`, `DataMatrix`) : génération nette avec correction d’erreur adaptée (`M` ou `Q`) et marge périphérique.
  - Numéro client en clair sous le code (police monospace tabulaire).
- **Mode caisse plein écran** :
  - Masquage de la navigation interne, fond **blanc pur (`#FFFFFF`)** sous le code même en thème sombre, contraste maximal (`#000000`).
  - Wake Lock (`navigator.wakeLock`) si supporté, avec fallback propre.
- **Luminosité (contrainte iOS stricte)** :
  - **Aucune API web standard** ne permet de modifier la luminosité système d’un iPhone dans Safari/PWA. Ne pas inventer `navigator.brightness` ni de faux contrôle matériel.
  - Afficher un bandeau discret/non bloquant invitant à monter la luminosité + bouton « Agrandir / Contraste max » (et « Boost visuel » = zone blanche + contraste). Mentionner un wrapper natif uniquement comme piste hors-PWA.

### 3.3 Métadonnées & logos
- Champs : `id`, `merchantName`, `format`, `payload`, `customerNumber?`, `visibility` (`shared` | `private`), `ownerEmail`, `locations?`, `updatedAt`.
- **Logos** : recherche auto via endpoint Cloud Run (avec cache + fallback initiales).

### 3.4 Accueil, recherche & géolocalisation
- Affichage immédiat du cache local + bandeau de recherche instantané.
- **Tri par proximité** : géolocalisation si autorisée ; persister la dernière position (`lat`, `lng`, `timestamp`) en local dès le premier succès pour trier dès l’ouverture suivante.

## 4. Points d’attention iOS / Auth
- Gestion propre de l’expiration de session/token en mode `standalone` (éviter les boucles de redirection silencieuses ; proposer un bouton explicite de reconnexion Google).
- Stockage GCP léger (ex. Firestore dans le free tier ou stockage minimal piloté par le service account Cloud Run).

## 5. Livrables attendus du LLM
1. Commandes `gcloud` pour créer le projet GCP, activer les APIs, configurer les alertes budget, IAM et déployer Cloud Run en `europe-west9`.
2. Arborescence du repo (frontend Vite/TS léger + service Cloud Run).
3. Auth Google + allowlist + contrôle d’accès serveur (`shared` / `private`).
4. Flux de scan (caméra + photo + manuel), `IndexedDB` + sync foreground, tri géo avec cache de position, et mode caisse plein écran.
5. Checklist des limitations connues iOS Safari / PWA.

