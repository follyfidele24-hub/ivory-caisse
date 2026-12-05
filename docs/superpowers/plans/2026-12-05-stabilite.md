# Étape 1 Stabilité : plan d'implémentation

> **Pour les agents :** SOUS-SKILL REQUIS : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans. Étapes en cases à cocher (`- [ ]`).

**Objectif :** Avoir une branche de production propre, intégrer le correctif de la caisse hors ligne et fermer la faille des codes de sauvegarde faibles.

**Architecture :** Tout le travail se fait sur la branche `stabilite`, partie de `ivory-caisse-app`. Elle revient en prod par une PR. Le ménage du dépôt (branches, tag, `main`) se fait après la fusion. La génération et la validation des codes vivent dans un module pur, `src/lib/backupCode.ts`, testé avec Vitest. Settings.tsx ne fait que l'appeler.

**Stack :** React 19, Vite, TypeScript (cible ES2020), Firebase Firestore (chargé à la demande), Capacitor, Cloudflare Pages.

**Spec :** `docs/superpowers/specs/2026-12-05-stabilite-design.md`

## Contraintes globales
- Format du code : `IVC-XXXX-XXXX-XXXX`. Alphabet sans `0 O 1 I L` : `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (31 caractères, soit environ 59 bits). Tirage avec `crypto.getRandomValues`, jamais `Math.random`.
- Ne pas modifier les licences, les paiements ni les tarifs (`payments.ts`, `plans.ts`, `functions/`, `netlify/`).
- La caisse doit s'ouvrir hors ligne, en PWA comme dans l'APK.
- Aucune sauvegarde existante ne doit devenir irrécupérable.
- Les textes de l'interface sont en français et tutoient l'utilisateur, comme le reste de l'app.

## Points de vigilance
1. **Un ancien code tapé avec des majuscules ou des espaces** (« Awa-26 ») doit retrouver la sauvegarde. Garder la normalisation actuelle de `normCode` pour la lecture.
2. **Un code fort collé en minuscules ou avec des espaces** (« ivc-7kq2 m9xa p4td ») doit être reconnu. Tester `normalizeCode`.
3. **La migration échoue après la restauration** (réseau coupé entre l'écriture et la suppression). Les données restent restaurées en local, on ne supprime l'ancien document qu'après l'écriture réussie du nouveau, et on affiche le nouveau code seulement si l'écriture a réussi.
4. **Le commerçant tape un code fort inconnu** : afficher le message « Aucune sauvegarde trouvée », sans planter.
5. **Le code fort déjà généré doit rester affiché** après un redémarrage de l'app. On le conserve dans `localStorage` (`ivorycaisse_backup_code`), sinon le commerçant le perd au premier rechargement.

---

### Tâche 1 : Fusionner le correctif de la caisse hors ligne

**Fichiers :** `public/sw.js` (commit `9cb6d5e` de `fix/sw-response-ok`)

- [ ] **Étape 1 :** `git checkout -b stabilite origin/ivory-caisse-app && git cherry-pick -x 9cb6d5e`. Résultat attendu : aucun conflit (déjà testé).
- [ ] **Étape 2 :** `npm ci && npm run build`. Résultat attendu : la compilation réussit.
- [ ] **Étape 3 :** Vérifier dans le navigateur. Lancer `npx vite preview`, charger `/app/` une fois, puis servir un 503 sur la navigation. Avec Playwright, intercepter la route `**/app/` en 503. Recharger : la caisse s'affiche. Passer le contexte hors ligne et recharger : la caisse s'affiche encore. Dans le cache du service worker, l'index est toujours en 200.
- [ ] **Étape 4 :** Le commit vient du cherry-pick, ne rien ajouter.

Note : `4211a5c` (replaceAll) **n'est pas nécessaire**. La prod n'utilise plus `replaceAll` dans vite.config.ts. Rien à reprendre de `refonte-landing`.

### Tâche 2 : Module des codes de sauvegarde

**Fichiers :**
- Créer : `src/lib/backupCode.ts`
- Créer : `src/lib/backupCode.test.ts`
- Modifier : `package.json` (devDependency `vitest`, script `"test": "vitest run"`)

**Interfaces produites :**
- `generateBackupCode(): string`, au format `IVC-XXXX-XXXX-XXXX`
- `normalizeCode(input: string): string` : majuscules, sans espaces, remet les tirets au format fort si l'entrée a 15 caractères utiles commençant par `IVC`. Sinon, renvoie l'ancienne normalisation (`trim().toLowerCase().replace(/[^a-z0-9-]/g, "")`).
- `isStrongCode(code: string): boolean` : vrai seulement pour un code normalisé au format fort.

- [ ] **Étape 1 : Écrire les tests qui doivent échouer.**
```ts
test("format et alphabet", () => { for (let i = 0; i < 500; i++) expect(generateBackupCode()).toMatch(/^IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/); });
test("pas de doublon sur 10 000 tirages", () => { expect(new Set(Array.from({ length: 10000 }, generateBackupCode)).size).toBe(10000); });
test("code fort collé en minuscules avec espaces", () => { expect(normalizeCode(" ivc-7kq2 m9xa p4td ")).toBe("IVC-7KQ2-M9XA-P4TD"); expect(normalizeCode("ivc7kq2m9xap4td")).toBe("IVC-7KQ2-M9XA-P4TD"); });
test("ancien code inchangé", () => { expect(normalizeCode(" Awa-26 ")).toBe("awa-26"); });
test("isStrongCode", () => { expect(isStrongCode("IVC-7KQ2-M9XA-P4TD")).toBe(true); expect(isStrongCode("awa-26")).toBe(false); expect(isStrongCode("IVC-0OIL-M9XA-P4TD")).toBe(false); });
```
- [ ] **Étape 2 :** `npm i -D vitest && npm test`. Résultat attendu : ÉCHEC, module introuvable.
- [ ] **Étape 3 :** Implémenter les trois fonctions. Pour le tirage sans biais, rejeter les octets ≥ 248 (8 × 31) puis prendre l'octet modulo 31.
- [ ] **Étape 4 :** `npm test`. Résultat attendu : les 5 tests passent.
- [ ] **Étape 5 :** `git commit -m "sauvegarde : module de codes forts (IVC-XXXX-XXXX-XXXX)"`

### Tâche 3 : Brancher les codes forts dans Firebase et les Réglages

**Fichiers :** `src/lib/firebase.ts`, `src/components/Settings.tsx` (~l. 67, 137-166, 456-500), `firestore.rules` (à créer)

**Consomme :** les fonctions de la Tâche 2.
**Produit :**
- `backupToCloud(code: string, payload: CloudPayload): Promise<void>` refuse un code qui n'est pas fort (`throw new Error("Code de sauvegarde invalide")`).
- `restoreFromCloud(code: string)` accepte les deux formats.
- `deleteCloudBackup(code: string): Promise<void>`

- [ ] **Étape 1 : Firebase.** Dans `firebase.ts`, remplacer `normCode` par `normalizeCode`. Ajouter le contrôle `isStrongCode` dans `backupToCloud` et ajouter `deleteCloudBackup` (`deleteDoc`).
- [ ] **Étape 2 : Réglages, sauvegarde.** Le champ libre ne sert plus qu'à la restauration. Sous le texte d'intro, afficher le code fort mémorisé (`localStorage["ivorycaisse_backup_code"]`), ou rien s'il n'y en a pas encore. Au premier « Sauvegarder », appeler `generateBackupCode()`, mémoriser le code, puis l'afficher en grand avec deux boutons :
  - « Copier » via `navigator.clipboard.writeText`
  - « M'envoyer sur WhatsApp » vers `https://wa.me/?text=` + `encodeURIComponent("Mon code de sauvegarde Ivory Caisse : " + code)`

  Nouveau texte d'intro : « Sauvegarde en un geste. Garde ton code : il te rend tout sur un nouveau téléphone. »
- [ ] **Étape 3 : Réglages, restauration.** Le placeholder du champ devient « Ton code de sauvegarde ». Le bouton Restaurer est actif dès 4 caractères. Après une restauration réussie avec un code **faible** :
  1. générer un code fort ;
  2. `backupToCloud(nouveau, payload restauré)` ;
  3. si l'écriture réussit, `deleteCloudBackup(ancien)`, mémoriser le nouveau code et l'afficher avec le toast « Ton code a changé, note le nouveau » ;
  4. si l'écriture échoue, garder les données restaurées et afficher « Données restaurées. Sauvegarde-les à nouveau pour obtenir ton code » (point de vigilance 3).
- [ ] **Étape 4 : Règles.** Créer `firestore.rules` :
```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    match /backups/{code} {
      allow get: if true;
      allow list: if false;
      allow create, update: if code.matches('^IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$') && request.resource.data.keys().hasOnly(['txns','debts','products','sellers','shop','exportedAt']);
      allow delete: if true;
    }
  }
}
```
  `allow delete: if true` est assumé : sans compte, on ne peut pas prouver qui supprime. Celui qui connaît un code peut déjà le lire. À durcir à l'étape 2.
- [ ] **Étape 5 : Vérification.** `npx tsc --noEmit && npm run build && npm test`. Avec des clés Firebase de test dans `.env`, faire le parcours dans le navigateur :
  1. sauvegarder : le code fort s'affiche ;
  2. recharger : le même code s'affiche (point de vigilance 5) ;
  3. restaurer sur un profil vierge : OK ;
  4. restaurer un ancien code « test-26 » : il migre vers un code fort et l'ancien document disparaît ;
  5. taper un code fort inconnu : le toast « Aucune sauvegarde trouvée » s'affiche.

  Sans clés, ne vérifier que la compilation et les tests, puis le signaler.
- [ ] **Étape 6 :** `git commit -m "sauvegarde cloud : codes forts générés, migration des anciens codes, règles Firestore"`

### Tâche 4 : Documentation et version

**Fichiers :** `DEPLOYMENT.md`, `CHANGELOG.md`, `package.json`, `src/lib/stats.ts:8`

- [ ] **Étape 1 :** DEPLOYMENT.md :
  - l'hébergement devient Cloudflare Pages (`ivory-caisse.pages.dev`, secret `CHARIOW_API_KEY` dans Cloudflare, stockage KV `IVORY_KV`) ;
  - remplacer les produits Chariow par `prd_n6f5a29v` (Essentiel) et `prd_31tyoh2f` (annuel) ;
  - ajouter une section « Publier les règles Firestore » : console Firebase → Firestore → Règles → coller `firestore.rules` → Publier.
- [ ] **Étape 2 :** `APP_VERSION` et `package.json` passent en `2.11.1`. Ajouter une entrée CHANGELOG « 2.11.1 : stabilité » : la caisse ne casse plus sur une erreur serveur, les codes de sauvegarde sont forts, les anciens codes migrent.
- [ ] **Étape 3 :** `npm run build`, puis `git commit -m "2.11.1 : docs Cloudflare, journal"` et `git push -u origin stabilite`. Ouvrir une PR vers `ivory-caisse-app`.

### Tâche 5 : Ménage du dépôt (après fusion de la PR et accord de Fidèle)

Bloquée tant que Fidèle n'a pas confirmé que la branche de production de Cloudflare Pages n'est **pas** `main`.

- [ ] **Étape 1 :** Archiver : `git tag archive/refonte-landing origin/refonte-landing && git push origin archive/refonte-landing`.
- [ ] **Étape 2 :** Déplacer Ivory Studio : `git push origin origin/main:refs/heads/ivory-studio`. Puis `gh repo edit --default-branch ivory-caisse-app`.
- [ ] **Étape 3 :** Supprimer les branches : `git push origin --delete perf/precache-minus feat/tarifs-v2 tarifs-v2 essai/cloudflare refonte-landing fix/sw-response-ok stabilite`. Supprimer `main` seulement après une vérification de Fidèle.
- [ ] **Étape 4 :** Vérifier : `git ls-remote --heads origin` liste `ivory-caisse-app` et `ivory-studio` (et `main` s'il est gardé). `https://ivory-caisse.pages.dev/app/` répond en 200.
