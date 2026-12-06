# Boutique connectée : design (temps 1, avec les premiers leviers du temps 2)

Date : 6 décembre 2026 · Fidèle a validé l'intention et l'approche (Firebase), puis a délégué toutes les décisions restantes (« ne me pose plus de questions »). Les décisions marquées **[Claude]** sont les miennes.

## Pourquoi
Le propriétaire (ex. SWAG DE PANAM) veut que chaque employé vende sur son propre téléphone, dans une caisse commune, et suivre et piloter tout à distance, même en voyage. C'est la fonction qui doit faire vendre le Premium.

## Objectifs
1. **Propriétaire** : il se connecte avec Google et crée sa boutique en ligne. Ses données locales existantes partent dans le cloud.
2. **Employés** : ils rejoignent la boutique avec un code d'invitation (lien ou QR scanné avec l'appareil photo), puis choisissent leur PIN. Pas de compte personnel (connexion anonyme Firebase).
3. **Synchronisation** des ventes, dépenses, crédits, mouvements de stock, journal, clôtures, équipe et règles entre tous les appareils, en direct quand il y a du réseau.
4. **Hors ligne** : on encaisse sans réseau, et tout part au retour du réseau (cache persistant Firestore).
5. **Stock** : une vente n'est jamais bloquée. Le stock peut devenir négatif ; la caisse l'affiche en rouge et le signale.
6. **Leviers à distance dès maintenant** (ils découlent du modèle) :
   - suspendre un vendeur (son téléphone est bloqué, et les règles serveur refusent ses écritures) ;
   - valider une dépense en attente ;
   - changer un prix ou un produit ;
   - changer les règles.
7. **État de synchro visible** : en ligne, hors ligne, nombre d'envois en attente.

## Hors périmètre (étapes suivantes)
- Notifications push vers le téléphone du propriétaire. En attendant, les alertes apparaissent dans l'app, en direct.
- Connexion Apple. Elle attend le compte développeur Apple.
- Plusieurs boutiques par propriétaire. Le modèle `shops/{id}` le permet déjà, l'écran n'en gère qu'une.
- Connexion Google du propriétaire **dans l'APK Android** : les fenêtres Google ne s'ouvrent pas dans l'APK. Le propriétaire se connecte depuis le navigateur (PWA, PC). Les employés peuvent rejoindre depuis l'APK. Il faudra un module natif plus tard. **[Claude]**
- La refonte de l'offre Premium (étape 3).

## Anti-objectifs
- Perdre ou dupliquer une vente à cause du réseau.
- Bloquer un vendeur devant un client à cause du réseau.
- Qu'un vendeur suspendu, ou une personne hors de la boutique, lise ou écrive les données de la boutique.
- Casser l'usage actuel sur un seul téléphone. Sans connexion, l'app marche exactement comme avant.

## Approches (choix validé par Fidèle)
- **Firebase (retenue)** : le hors-ligne et le temps réel sont fournis, ainsi que la connexion Google et les règles par boutique. Contreparties : dépendance à Google et coût en lectures à grande échelle.
- **Supabase** : écarté. Le hors-ligne serait à coder nous-mêmes, et le plan gratuit met la base en pause.
- **Tout chez Cloudflare** : écarté. Il faudrait tout coder.

## Conception [Claude]

### Garder le magasin local tel quel, et ajouter une couche de synchronisation
L'interface continue de lire l'état local (`Persisted`). On ajoute un moteur pur, avec deux fonctions :
- `diffState(avant, après)` transforme un changement local en opérations ;
- `applyRemote(état, éléments distants)` fusionne ce qui arrive des autres appareils.

L'impact sur les 10 000 lignes existantes est minimal.

### Données Firestore
```
shops/{shopId}                 { name, currency, ownerUid, created }
shops/{shopId}/members/{uid}   { role: "owner"|"staff", name, invite?, joined }
invites/{code}                 { shopId, name, expires, used, usedBy }   (au premier niveau : le vendeur n'a que le code)
shops/{shopId}/items/{kind~id} { kind, id, v, u, by, del? }
```

Types d'éléments (`kind`) :

| kind | Contenu | Règle de fusion |
|---|---|---|
| `txn` | vente ou dépense | la plus récente gagne (`u`) ; suppression = `del` |
| `product` | fiche produit **sans le stock** | la plus récente gagne |
| `stock` | `{ pid, d }`, variation de stock | ajout seul, appliqué une fois |
| `debt` | fiche crédit sans les mouvements | la plus récente gagne ; suppression = `del` |
| `dmove` | `{ debtId, list, move }` | ajout seul, union par id |
| `journal` | une ligne du journal | ajout seul |
| `closure` | une clôture | ajout seul |
| `staff` | accès vendeur **sans le PIN** | la plus récente gagne ; suppression = `del` |
| `rules` | règles du patron | la plus récente gagne |

Le stock d'un appareil vaut sa valeur locale plus les variations distantes pas encore appliquées. Deux ventes simultanées du dernier article donnent donc -1 partout.

### Métadonnées locales (`ivorycaisse_sync`)
`{ shopId, role, member, versions: {clé: u}, applied: [ids des éléments à ajout seul] }`. Elles sont gardées hors de `Persisted`, pour qu'une sauvegarde ou une restauration ne les mélange pas.

### Rôles sur l'appareil
- **Téléphone vendeur** : `role = "staff"`. Il est toujours en mode vendeur à son propre nom, sans PIN patron ni accès aux Réglages. Si son accès est suspendu, un écran « Accès suspendu par le patron » s'affiche.
- **Les PIN ne circulent pas.** Chaque vendeur choisit le sien sur son téléphone, et le PIN patron reste sur l'appareil du patron.

### Règles de sécurité
- Seuls les membres actifs lisent et écrivent les éléments. Un vendeur est actif si sa fiche `staff` est active.
- `product`, `staff` et `rules` ne sont écrits que par le propriétaire.
- Les éléments à ajout seul (`stock`, `dmove`, `journal`, `closure`) ne peuvent être ni modifiés ni supprimés.
- Pour rejoindre, il faut une invitation valide (non expirée, non utilisée, au même nom). L'invitation est consommée dans la même écriture.
- Les sauvegardes `backups/` gardent leurs règles de l'étape 1.

### Premium
Connecter une boutique est réservé au Premium du propriétaire (essai compris). Rejoindre est gratuit pour les employés.

## Vérification
- Tests unitaires du moteur, couvrant chaque type d'élément, les suppressions, les doublons et le stock concurrent.
- Tests des règles contre l'émulateur : propriétaire, vendeur, vendeur suspendu, inconnu, invitation expirée ou déjà utilisée.
- Parcours à deux navigateurs contre les émulateurs Auth et Firestore :
  1. le vendeur vend, le patron la voit ;
  2. le vendeur hors ligne vend puis revient, la vente arrive ;
  3. deux ventes du dernier article donnent un stock de -1 ;
  4. le patron suspend le vendeur, le vendeur est bloqué ;
  5. le patron change un prix, le vendeur le voit.

## Révision après relecture indépendante [Claude]
- Plus de comparaison d'horloges : la valeur d'un document est celle que Firestore tient pour actuelle ; le stock est la
  somme de toutes les variations connues (recalculée, donc jamais appliquée deux fois).
- Les éléments à envoyer sont calculés dans la même mise à jour d'état que le changement local et enregistrés avec lui
  (file `sync.outbox`), retirés seulement après confirmation du serveur.
- L'accès vendeur porte le code d'invitation : réinviter un prénom révoque l'ancien téléphone. Rejoindre crée toujours
  une identité neuve. Pas de PIN patron sur un téléphone vendeur.
