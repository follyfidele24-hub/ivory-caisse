# Ivory Caisse — Guide de mise en ligne

Application 100 % hors-ligne pour commerçants ivoiriens. Aucune clé n'est
obligatoire : sans configuration, l'app fonctionne en mode local + démo.

Tests : `npm test` (Vitest).

---

## 1. Construire l'application

```bash
npm install
npm run build
```

Le résultat est dans le dossier **`dist/`** (index.html + dossier `assets/` découpé pour un démarrage rapide
+ le manifest PWA + le service worker + l'icône).

---

## 2. Mettre en ligne : Cloudflare Pages

Production : **https://ivory-caisse.pages.dev**. Netlify gratuit a coupé le site une fois ses
crédits épuisés ; l'hébergement est passé sur Cloudflare Pages.

- Dépôt GitHub relié : `follyfidele24-hub/ivory-caisse`, **branche de production `ivory-caisse-app`**
  (Cloudflare → ton projet → Settings → Builds). Chaque push sur cette branche redéploie.
- Commande de build : `npm run build` · dossier publié : `dist`.
- Les API (licence, statistiques, paiement) sont des **Pages Functions** dans `functions/`.
  Elles stockent leurs données dans le namespace KV lié sous le nom **`IVORY_KV`**
  (Settings → Functions → KV namespace bindings).
- `public/_redirects` et `public/_headers` remplacent l'ancien `netlify.toml`.
- L'APK appelle `https://ivory-caisse.pages.dev` (voir `src/lib/payments.ts`).

**Nom de domaine pro (optionnel)** : achète `ivorycaisse.ci` (~15 000 F/an sur nic.ci) ou un `.com`
et connecte-le dans Cloudflare → ton projet → *Custom domains*.

---

## 3. Installer sur le téléphone (PWA)

Une fois l'URL en ligne :

- **Android (Chrome)** : ouvre l'URL → menu ⋮ → **"Installer l'application"**
  ou **"Ajouter à l'écran d'accueil"** → l'icône Ivory Caisse apparaît
  comme une vraie app, plein écran, sans barre d'adresse.
- **iPhone (Safari)** : bouton **Partager** → **"Sur l'écran d'accueil"**.

Le service worker met l'app en cache : elle s'ouvre ensuite même sans réseau.

---

## 3 bis. Licences Premium via Chariow (mode actuel)

1. Chariow → Paramètres → Développeur → Clés API → **Créer une clé API** (droits licences : lecture + écriture).
2. Cloudflare → ton projet → Settings → Variables and Secrets → secret **`CHARIOW_API_KEY`** = la clé.
3. Redéploie (Deployments → Retry deployment). Vérifie `https://ivory-caisse.pages.dev/api/license/status` → `{"enabled":true}`.

Produits en vente (`src/lib/plans.ts`) : **`prd_n6f5a29v`** (Essentiel, 5 000 F/mois) et
**`prd_31tyoh2f`** (Essentiel annuel, 50 000 F/an). Les anciens produits (Mensuel 2 000 F, Annuel 15 000 F,
À vie) restent reconnus dans `netlify/lib/licenseCore.ts` pour que leurs licences continuent de marcher.

## 4. Paiement Mobile Money intégré (Checkout Chariow)

L'app lance le paiement, le commerçant paie en Wave / Orange Money / MTN / Moov sur la page Chariow, puis le serveur
retrouve la licence générée et l'active sur son téléphone. Plus de clé à copier.

1. Chariow → Paramètres → Développeur → ta clé API : droits **checkout.write**, **sales.read**, **licenses.read**,
   **licenses.write** (sinon le paiement répond 403).
2. Cloudflare → Variables and Secrets :
   - `CHARIOW_API_KEY` (déjà en place) ;
   - `CHECKOUT_FALLBACK_EMAIL` = ton adresse Gmail (ex. `ton.nom@gmail.com`). Quand le commerçant ne donne pas d'e-mail,
     le reçu Chariow part à `ton.nom+<référence du paiement>@gmail.com` : tu le reçois, et chaque paiement a son propre client
     Chariow, donc une seule licence possible (activation sans erreur).
3. Redéploie, puis vérifie `https://ivory-caisse.pages.dev/api/pay/status` → `{"enabled":true}`.
4. Test réel : paie 5 000 F avec ton propre numéro, reviens dans l'app : « Bienvenue dans Premium ! » doit s'afficher
   seul en moins d'une minute.

Routes : `GET /api/pay/status`, `POST /api/pay/init`, `POST /api/pay/verify` (`functions/api/pay`, logique testée dans
`netlify/lib/checkoutCore.ts`). Une transaction n'active que le téléphone qui l'a lancée.

---

## 5. Sauvegarde cloud Firebase

Le commerçant sauvegarde en un geste : **l'app génère son code** (`IVC-XXXX-XXXX-XXXX`, environ 59 bits
de hasard, impossible à deviner), le garde sur le téléphone et le propose en copie ou par WhatsApp.
Sur un nouveau téléphone, il tape ce code et tout revient. Les anciens codes choisis à la main
se restaurent toujours ; à la restauration, l'app recopie les données sous un code fort et l'affiche.
Une caisse vide ne peut pas écraser une sauvegarde, et « Tout réinitialiser » oublie le code du téléphone.

### Clés (fichier `.env.production` du dépôt)

Ces 4 valeurs sont publiques par nature (livrées à chaque visiteur) : les règles Firestore et les domaines
autorisés protègent les données. L'ancienne adresse Netlify les vide dans `netlify.toml`.

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=ivory-caisse.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=ivory-caisse
VITE_FIREBASE_APP_ID=...
```

Sans ces quatre clés, la carte « Sauvegarde cloud » est masquée dans les Réglages.
Ne définis **jamais** `VITE_FIRESTORE_EMULATOR` en production : il sert aux tests locaux.

### Publier les règles Firestore (obligatoire)

1. Console Firebase → ton projet → **Firestore Database → Règles**.
2. Remplace tout par le contenu du fichier **`firestore.rules`** du dépôt.
3. **Publier**.

Ces règles autorisent la lecture d'une sauvegarde par son code exact, interdisent de lister
la collection, n'acceptent l'écriture que sous un code fort avec les champs attendus, et
**interdisent toute suppression** (personne ne peut effacer la sauvegarde d'un autre).

**Limites connues :** sans compte, le code est le seul secret. Les documents des anciens codes faibles
restent en place (ils ne sont plus mis à jour) et restent lisibles par qui devinerait le code. Deux téléphones
qui restaurent le même code partagent un seul emplacement : la dernière sauvegarde gagne. La vraie protection (comptes propriétaire et employés)
arrive avec la boutique connectée.

### Tester en local avec l'émulateur

```bash
npx firebase-tools emulators:start --only firestore --project demo-ivory   # charge firestore.rules
VITE_FIREBASE_API_KEY=demo VITE_FIREBASE_AUTH_DOMAIN=demo-ivory.firebaseapp.com \
VITE_FIREBASE_PROJECT_ID=demo-ivory VITE_FIREBASE_APP_ID=1:1:web:1 \
VITE_FIRESTORE_EMULATOR=127.0.0.1:8080 npm run dev
```

---

## 5 bis. Boutique connectée (plusieurs téléphones)

À faire une seule fois dans la console Firebase (même projet que la sauvegarde cloud) :

1. **Firestore Database** : créée (mode production, région `eur3` ou la plus proche).
2. **Authentication → Sign-in method** : activer **Google** et **Anonyme**.
   (Anonyme sert aux vendeurs : ils n'ont pas de compte, leur téléphone est rattaché par l'invitation.)
3. **Authentication → Settings → Authorized domains** : ajouter `ivory-caisse.pages.dev` (et ton domaine si tu en as un).
4. **Firestore → Règles** : publier `firestore.rules` (il contient aussi les règles de la sauvegarde par code).
5. Les quatre clés `VITE_FIREBASE_*` dans Cloudflare (section 5), puis redéployer.

Fonctionnement :
- Le patron (Premium) : Réglages → « Boutique connectée » → **Connecter ma boutique avec Google**.
  La boutique s'appelle `shops/s-<uid du patron>` ; ses données locales partent dans le cloud.
  Un 2e appareil du patron (PC, tablette) récupère la boutique au lieu de la recréer.
- Inviter : « Inviter un vendeur » → prénom → QR code / lien / code. Le vendeur ouvre le lien
  (`https://ivory-caisse.pages.dev/?rejoindre=CODE`), choisit son PIN, et vend.
- Suspendre : Réglages → Équipe → bouton pause. Le téléphone du vendeur affiche « Accès suspendu » ; ses envois
  en attente partent s'il est réactivé (le téléphone réessaie toutes les 30 s).
- Réinviter un prénom crée un nouveau code et coupe le téléphone invité avec l'ancien (téléphone perdu, vendeur parti).
- PIN oublié par un vendeur : il quitte la boutique depuis l'écran de verrouillage, le patron lui envoie un nouveau code.

**Limites connues :**
- Coût et poids : chaque téléphone écoute toute la boutique (ventes + variations de stock + journal). Pour une petite
  boutique c'est négligeable ; au-delà de quelques dizaines de milliers de mouvements, il faudra archiver par mois.
- Le Premium est vérifié dans l'app, pas encore par le serveur ; la date de fin partagée à la boutique (`premiumUntil`) est écrite par l'app du patron.
- Abonnement de la boutique : 3 jours après la fin, la synchro se met en pause sur tous les téléphones (rien n'est perdu, tout repart au renouvellement).
  La date publiée ne recule jamais (pour que deux appareils du patron ne se contredisent pas) : un remboursement ou une
  licence annulée ne raccourcit pas la boutique avant la date initiale. La pause dépend aussi de l'heure de chaque téléphone.
- Paiement : la page Chariow s'ouvre hors de l'APK ; après paiement, le commerçant revient dans l'app (vérification
  automatique au retour, carte « Paiement en attente » sinon).
- Dans l'APK Android, la fenêtre Google ne s'ouvre pas. Le patron se connecte depuis le navigateur
(téléphone ou PC) ; les vendeurs peuvent rejoindre depuis l'APK comme depuis le navigateur.

Tests : `npm run test:rules` (règles, émulateur) et `tests/e2e/boutique_connectee.py` (deux téléphones, voir `tests/e2e/README.md`).

---

## 6. Publier sur Google Play (~25 $ une seule fois)

1. Mets l'app en ligne (étape 2) et ouvre https://www.pwabuilder.com
2. Entre ton URL → PWABuilder génère un package **Android (.aab)**
3. Crée un compte développeur sur https://play.google.com/console
   (25 $, paiement unique)
4. Crée l'application, téléverse le `.aab`, remplis la fiche
   (captures d'écran, description FR, catégorie *Finance*)
5. Politique de confidentialité requise : tu peux héberger une page simple
   sur ton site (déjà en ligne : `/privacy.html`)

Délai de validation : généralement 2 à 5 jours.

## 7. Publier sur l'App Store iOS (99 $/an + Mac requis)

1. `npx cap add ios` avec Capacitor (ou PWABuilder → package iOS)
2. Ouvre le projet dans **Xcode** sur Mac, configure la signature
3. Compte Apple Developer (99 $/an) → App Store Connect → soumission

À faire en phase 2 : la majorité des commerçants ciblés sont sur Android.

---

## 8. Check-list de lancement

- [ ] `npm run build` passe sans erreur
- [ ] Déployé sur Cloudflare Pages depuis la branche `ivory-caisse-app`
- [ ] Installation PWA testée sur un vrai téléphone Android
- [ ] Ouverture hors-ligne vérifiée (mode avion)
- [ ] `CHARIOW_API_KEY` en place, `/api/license/status` → `{"enabled":true}`
- [ ] Firebase configuré, `firestore.rules` publiées, sauvegarde/restauration testée avec un code fort
- [ ] Compte WhatsApp Business "Ivory Caisse" créé pour le support

Bon lancement !
