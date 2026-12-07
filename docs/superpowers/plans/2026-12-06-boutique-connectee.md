# Boutique connectée : plan d'implémentation

> **Pour les agents :** SOUS-SKILL REQUIS : superpowers:executing-plans. Étapes en cases à cocher.

**Objectif :** Plusieurs téléphones partagent une même caisse via Firestore, avec le hors-ligne, et le propriétaire suit et pilote tout à distance.

**Architecture :** Le magasin local est inchangé. Un moteur pur (`src/lib/sync/engine.ts`) traduit les changements locaux en opérations et fusionne les éléments distants. Un adaptateur (`src/lib/sync/firestore.ts`) écrit et écoute `shops/{id}/items`. Un hook (`useShopSync`) branche les deux dans `StoreProvider`.

**Stack :** Firebase 12 (Auth Google et anonyme, Firestore avec `persistentLocalCache`), Vitest, `@firebase/rules-unit-testing`, `qrcode`.

**Spec :** `docs/superpowers/specs/2026-12-06-boutique-connectee-design.md`

## Contraintes globales
- Sans boutique connectée, aucun comportement ne change et Firebase n'est pas chargé.
- Les PIN ne quittent jamais l'appareil, et le champ `pin` n'est jamais écrit dans Firestore.
- Identifiant de document : `${kind}~${id}`, avec `/` remplacé par `_`.
- Code d'invitation : 8 caractères pris dans l'alphabet sans ambiguïté de `backupCode.ts`, valable 48 h, à usage unique.
- Lien d'invitation : `https://ivory-caisse.pages.dev/?rejoindre=CODE`.

## Points de vigilance
1. Écho de ses propres écritures : il ne doit jamais appliquer deux fois une variation de stock ni un mouvement de crédit.
2. Un changement local et un changement distant arrivent en même temps : aucun des deux ne doit être perdu.
3. Après un redémarrage, le listener renvoie tout le cache : rien ne doit être réappliqué.
4. Une vente faite hors ligne doit arriver une seule fois chez le patron.
5. Un vendeur suspendu ne doit plus pouvoir écrire (côté serveur) et doit voir l'écran de blocage.

---

### Tâche 1 : Moteur (`src/lib/sync/engine.ts` + `engine.test.ts`)
**Produit :**
- `type Item = { kind: Kind; id: string; v: unknown; u: number; by?: string; del?: boolean }`
- `type SyncMeta = { versions: Record<string, number>; applied: string[] }`
- `diffState(prev: SyncSlice, next: SyncSlice, now: number, by: string): Item[]`
- `applyRemote(state: SyncSlice, items: Item[], meta: SyncMeta): { state: SyncSlice; meta: SyncMeta }`
- `markLocal(meta: SyncMeta, items: Item[]): SyncMeta`, qui enregistre les versions et les ids de ses propres écritures
- `SyncSlice` = `Pick<Persisted, "txns"|"products"|"debts"|"journal"|"closures"|"staff"|"rules"|"sellers">`

**Tests** (écrits d'abord, à voir échouer) :
- vente ajoutée → un `txn` ; vente supprimée → `txn` avec `del` ; vente modifiée → `txn` avec la nouvelle valeur ;
- produit créé avec un stock de 5 → `product` sans `stock` + `stock {d: 5}` ; vente de 2 → `stock {d: -2}` ;
- fusion : deux appareils vendent chacun le dernier article → -1 des deux côtés ;
- écho de sa propre variation de stock → non réappliqué ; même élément reçu deux fois → appliqué une fois ;
- un `txn` distant plus ancien que la version locale est ignoré ; un plus récent remplace ;
- `debt` : nouveau paiement → `dmove` ; fusion par union, sans doublon ;
- `journal` et `closure` : ajout seul, union triée par date décroissante ;
- `staff` : `pin` jamais émis ; à la fusion, le `pin` local est conservé ;
- `rules` modifiées → `rules` ;
- après une fusion, `diffState(snapshotFusionné, étatFusionné)` ne réémet rien.

### Tâche 2 : Règles (`firestore.rules` + `tests/rules.test.ts`, à lancer avec l'émulateur)
**Tests :**
- propriétaire : lit, écrit tous les types ;
- vendeur actif : écrit `txn`, `stock`, `debt`, `dmove`, `journal`, `closure` ; refusé sur `product`, `staff`, `rules` ;
- modification ou suppression d'un `stock` ou d'un `journal` → refusée ;
- vendeur suspendu (`staff~Nom` inactif) → lecture et écriture refusées ;
- inconnu connecté → refusé ;
- rejoindre avec une invitation valide → accepté ; avec une invitation expirée, utilisée ou à un autre nom → refusé ;
- `backups/` inchangé.

Le script `npm run test:rules` lance `firebase emulators:exec`.

### Tâche 3 : Adaptateur et comptes (`src/lib/sync/firestore.ts`, `src/lib/sync/shop.ts`)
**Produit :**
- `connectOwner(): Promise<{ shopId; uid }>` : popup Google, création ou reprise de la boutique, téléversement de l'état local.
- `createInvite(shopId, name): Promise<{ code; link; expires }>`
- `joinShop(code, name?): Promise<{ shopId; uid; name }>` : connexion anonyme, création du membre et consommation de l'invitation dans un seul lot d'écritures.
- `startItemsSync(shopId, onItems, onStatus): () => void` (onSnapshot `includeMetadataChanges`, avec `hasPendingWrites`)
- `writeItems(shopId, items): void` (sans attendre le serveur : file hors ligne)
- `useShopSync()` dans `store.tsx` : diff à chaque changement d'état, fusion des arrivées, persistance de `ivorycaisse_sync`.

**Vérification :** parcours à deux navigateurs (Tâche 5).

### Tâche 4 : Écrans
- **Réglages** : carte « Boutique connectée ».
  - Pas connecté : bouton Google, verrouillé en gratuit.
  - Connecté : nom de la boutique, état de synchro, « Inviter un vendeur » (prénom, QR, code, lien WhatsApp), appareils.
- **Onboarding** : « Rejoindre la boutique de mon patron » (code, ou `?rejoindre=` dans l'URL), puis PIN, puis caisse en mode vendeur.
- **Badge de synchro** dans l'en-tête de la caisse : en ligne, hors ligne, « 3 en attente ».
- **Écran « Accès suspendu par le patron »** sur le téléphone vendeur.

### Tâche 5 : Vérification de bout en bout, relecture et PR
Les 5 scénarios du spec contre les émulateurs Auth et Firestore, puis une relecture indépendante, puis une PR vers `ivory-caisse-app`, empilée sur `stabilite`.
