# Ivory Caisse

App de caisse hors ligne pour petits commerçants ivoiriens, éditée par Ivory Gestion.
React 19 + Vite + TypeScript, PWA et APK (Capacitor 7). Serveur : Cloudflare Pages Functions + KV.

## Règles
- Répondre en français, simplement : le propriétaire débute en développement.
- `ivory-caisse-app` est la branche de PRODUCTION : tout ce qui y arrive part en ligne. Travailler sur une autre branche, ouvrir une PR, ne fusionner qu'après un « oui » explicite.
- Ne jamais perdre une vente. Une vente n'est jamais bloquée, même hors ligne ou stock à zéro en boutique connectée.
- Ne jamais afficher une fonction qui n'est pas active (voir `src/lib/cloudFlag.ts`).
- Firebase : plan gratuit Spark, Firestore en europe-west. Pas de carte ni de plan Blaze sans demander.
- Aucun secret dans le dépôt ni dans une variable `VITE_` (elles sont publiques). `.env.production` ne contient que la configuration Firebase, publique par nature. Les secrets vivent dans Cloudflare.

## Où regarder
- `src/lib/store.tsx` : données et droits patron / vendeur · `src/lib/sync/` : boutique connectée
- `src/lib/pinGuard.ts` : frein sur les PIN · `src/lib/backup.ts` : sauvegarde fichier
- `functions/api/` : paiement, licences, compteur · `netlify/lib/` : logique serveur partagée et testée
- `firestore.rules` : droits d'accès en ligne · `public/_headers` : CSP (à compléter si un nouveau service externe est ajouté)

## Vérifier avant de dire « c'est fini »
```
npx tsc --noEmit && npm test && npm run build
npm run test:rules          # si firestore.rules change
```
Parcours navigateur : `tests/e2e/README.md`. Mettre à jour CHANGELOG.md et la version (package.json + src/lib/stats.ts).

## Limites connues
- Le Premium est vérifié sur le téléphone : une personne technique peut le contourner.
- Un PIN protège des curieux, pas de quelqu'un qui extrait la mémoire du téléphone.
- `xlsx` (npm) a des alertes connues à la LECTURE de fichiers ; l'app ne fait qu'en écrire. Ne pas lui faire lire de fichier.
