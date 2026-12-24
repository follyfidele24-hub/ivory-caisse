# Tests de bout en bout (navigateur)

Scripts Python + Playwright (`pip install playwright && python -m playwright install chromium`).

| Script | Ce qu'il vérifie | Prérequis |
|---|---|---|
| `caisse_hors_ligne.py <dossier dist>` | La caisse s'ouvre même si le serveur répond 503, et en mode avion | `npm run build` |
| `sauvegarde_cloud.py` | Sauvegarde par code fort, restauration, migration des anciens codes, caisse vide refusée | build émulateur servi sur le port 4174, émulateur Firestore sur 8085 |
| `boutique_connectee.py` | Patron + vendeurs : invitation, vente en direct, hors ligne, stock à -1 sans perte, prix à distance, suspension, réactivation, réinvitation qui révoque, code déjà utilisé, rejoindre après avoir quitté , vente hors ligne gardée malgré une suspension ou un PIN oublié, deux onglets, mise en ligne interrompue (31 vérifications) | build émulateur servi sur 4175, émulateurs Auth (9099) et Firestore (8080) |

Build branché sur les émulateurs :

```bash
npx -y firebase-tools@13 emulators:start --only firestore,auth --project demo-ivory
VITE_FIREBASE_API_KEY=demo-key VITE_FIREBASE_AUTH_DOMAIN=demo-ivory.firebaseapp.com \
VITE_FIREBASE_PROJECT_ID=demo-ivory VITE_FIREBASE_APP_ID=1:1:web:1 \
VITE_FIRESTORE_EMULATOR=127.0.0.1:8080 VITE_AUTH_EMULATOR=http://127.0.0.1:9099 \
npx vite build --outDir /tmp/dist-shop && (cd /tmp/dist-shop && python3 -m http.server 4175 --bind 127.0.0.1) &
./tests/e2e/vider_emulateurs.sh && python3 tests/e2e/boutique_connectee.py
```

| Script | Ce qu'il vérifie | Prérequis |
|---|---|---|
| `paiement_premium.py` | Achat Premium : numéro prérempli, validation, retour de paiement, Premium actif sans clé à copier (serveur simulé) | `npm run build` servi sur 4176 |
| `abonnement_boutique.py` | Abonnement de la boutique : pause chez le patron et la vendeuse, ventes gardées en file, reprise au renouvellement, redémarrage d'un téléphone vendeur | comme `boutique_connectee.py` |

| `securite.py` | Frein sur les PIN, CSP sur tous les écrans, exports, compteur insensible au code injecté | `dist` servi sur 4176 avec les en-têtes de `public/_headers` |
