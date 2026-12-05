# Étape 1 : Stabilité. Design court

Date : 5 décembre 2026 · Statut : en attente de validation par Fidèle

## Pourquoi
Avant de construire la boutique connectée, on remet le socle à plat : une seule branche de prod propre, les correctifs de caisse en ligne, et la faille de la sauvegarde cloud fermée.

## Objectifs
1. **Fusionner `fix/sw-response-ok` dans `ivory-caisse-app`.** Une réponse d'erreur du serveur ne doit plus jamais remplacer la caisse hors ligne.
2. **Récupérer la correction de build `4211a5c`** (replaceAll → compatible avec la cible TS). On résout le conflit à la main dans vite.config.ts.
3. **Supprimer les branches mortes** : `perf/precache-minus`, `feat/tarifs-v2`, `tarifs-v2`, `essai/cloudflare`.
4. **Archiver `refonte-landing`** sous un tag `archive/refonte-landing`, puis supprimer la branche. Elle repose sur une autre structure (landing statique et app sous /app/) et n'est pas fusionnable.
5. **Libérer `main`** : Ivory Studio part sur une branche `ivory-studio`. `ivory-caisse-app` devient la branche par défaut du dépôt.
6. **Sauvegarde cloud, option A (choisie par Fidèle)** :
   - L'app génère le code au format `IVC-XXXX-XXXX-XXXX`, en aléatoire cryptographique, sans caractères ambigus (0/O, 1/I). Le commerçant ne saisit plus de code libre pour sauvegarder.
   - Le code s'affiche avec deux boutons, « Copier » et « M'envoyer sur WhatsApp ».
   - La restauration accepte encore les anciens codes, pour que personne ne perde sa sauvegarde. Après une restauration avec un ancien code, l'app génère un code fort, re-sauvegarde dessus et supprime l'ancien document.
   - Règles Firestore : `get` autorisé, `list` interdit, écriture limitée au document `backups/{code}` avec un payload de taille bornée.
7. **Mettre DEPLOYMENT.md à jour** : Cloudflare Pages au lieu de Netlify, et les produits Chariow actuels (`prd_n6f5a29v`, `prd_31tyoh2f`).
8. **Version 2.11.1 et CHANGELOG.** Version provisoire, à confirmer avec le dernier numéro publié par Fidèle.

## Hors périmètre
Boutique connectée, refonte du Premium, chantier vitesse. Ce sont les étapes 2 à 4.

## Anti-objectifs
- Casser l'ouverture de la caisse hors ligne, en PWA comme dans l'APK.
- Faire perdre une sauvegarde existante à un commerçant.
- Toucher aux licences et aux paiements.

## Approches considérées (sauvegarde)
- **A. Code fort généré (retenue)** : la protection continue jusqu'à l'étape 2. Le code est plus long à noter.
- **B. Couper la sauvegarde** : zéro risque, mais un téléphone perdu fait perdre toutes les données pendant plusieurs semaines.

## Limites connues
- Tant qu'un ancien code faible n'a pas été migré, sa sauvegarde reste devinable. La vraie solution, avec des comptes authentifiés, arrive à l'étape 2.
- Les règles Firestore se publient dans la console Firebase. C'est Fidèle qui le fait : Claude fournit le fichier `firestore.rules` et la marche à suivre.

## À vérifier par Fidèle
- La branche de production configurée dans Cloudflare Pages. Si c'est `main`, il faut la basculer sur `ivory-caisse-app` **avant** de déplacer Ivory Studio.
- Les clés Firebase sont-elles présentes dans Cloudflare ? Si elles n'y sont pas, la sauvegarde est inactive aujourd'hui et le point 6 se teste en local.

## Vérification
- `npm run build` passe sans erreur.
- Panne 503 simulée : la caisse s'ouvre en ligne et en mode avion.
- Sauvegarde : générer un code, l'enregistrer, restaurer sur un navigateur vierge. Un ancien code se restaure puis migre.
- Une liste des documents `backups` est refusée par Firestore.
