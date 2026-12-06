# Premium : essai, blocage, paiement (design)

Date : 6 décembre 2026 · Fidèle a délégué toutes les décisions. Elles sont toutes de Claude, avec la raison de chacune.

## Constat (données réelles, Chariow, du 1er novembre au 6 décembre 2026)
- 0 vente Premium. 19 visites sur la boutique Chariow. Les 3 paiements commencés puis abandonnés viennent de Fidèle et de sa famille (tests).
- Le parcours d'achat demande 7 gestes avant de débloquer : choisir la formule, quitter l'app, payer sur Chariow, ouvrir l'e-mail, copier la clé, revenir, coller la clé. Pour un commerçant sans habitude de l'e-mail, c'est le point de rupture principal.
- Les fiches Chariow citent encore l'adresse Netlify et la clé par e-mail.
- Avec ce trafic, l'optimisation de l'app ne suffit pas : il faut aussi faire venir des commerçants (hors de ce chantier).

## Objectifs
1. **Payer sans quitter le parcours et sans clé à copier.** L'app lance le paiement Chariow (Wave, Orange Money, MTN, Moov) via l'API, puis le serveur retrouve la licence de la vente et l'active seul sur le téléphone. La clé reste gardée pour les vérifications.
2. **Essai de 14 jours au lieu de 7.** Les moments où le commerçant voit la valeur (crédits qui s'accumulent, bilan du mois, équipe installée) prennent plus d'une semaine. L'essai garde le rappel des 3 derniers jours.
3. **Fin d'essai qui montre ce que le commerçant a construit** : ventes enregistrées, crédits suivis, montant à relancer, vendeurs. Ce qu'il perd est concret ; ses données restent intactes.
4. **Rappel avant la fin d'un abonnement payé** (pas de renouvellement automatique) : bandeau à 3 jours de la fin, avec bouton « Renouveler ».
5. **Boutique connectée : blocage sans perte.** Le Premium du patron est partagé à la boutique. À l'expiration, après 3 jours de grâce, la synchronisation se met en pause sur tous les téléphones :
   - les vendeurs continuent d'encaisser ;
   - tout reste en file ;
   - tout repart au renouvellement.

   Le patron voit pourquoi, et le bouton pour renouveler.

## Non-objectifs
- Changer les prix (aucune donnée pour décider ; la grille reste 5 000 F/mois, 50 000 F/an).
- Renouvellement automatique (impossible avec le mobile money sans mandat).
- Vérification du Premium par le serveur Firebase (limite documentée : le patron écrit lui-même la date de fin dans la fiche boutique).

## Anti-objectifs
- Bloquer une vente, ou perdre une donnée, à cause de l'abonnement.
- Encaisser sans activer (paiement réussi, Premium absent) : le paiement reste en attente et se revérifie à chaque ouverture, avec un recours WhatsApp.

## Approches de paiement considérées
- **Checkout API Chariow + activation automatique (retenue)** : même prestataire, mêmes moyens de paiement, aucune clé à copier, réutilise la vérification des licences existante.
- **Lien Chariow + clé par e-mail (actuel)** : 7 gestes, dépend de l'e-mail. Gardé en secours (« J'ai une clé »).
- **CinetPay en direct** : Fidèle trouve leurs conditions lourdes ; écarté.

## Conception
- Serveur (`netlify/lib/checkoutCore.ts`, testé, branché sur `functions/api/pay`) :
  - `init` : la formule donne le produit Chariow ; on envoie le nom, le téléphone (CI) et l'e-mail s'il est fourni. Sinon, on utilise `CHECKOUT_FALLBACK_EMAIL` avec un « + » propre à l'appareil, pour que chaque téléphone ait son propre client Chariow et ses reçus. Les métadonnées portent `tx`, l'appareil et la formule. Le retour se fait vers `https://ivory-caisse.pages.dev/?paiement=retour&tx=…`.
  - `verify` : on lit la vente Chariow. Si elle est payée, on cherche la licence du même client et du même produit, créée après la vente, puis on l'active sur cet appareil avec le code de licence existant. On renvoie `{ plan, until, key }`.
  - Une transaction n'active que l'appareil qui l'a lancée, et une transaction déjà payée renvoie le même résultat (idempotent).
- App :
  - téléphone demandé (prérempli depuis le reçu), e-mail facultatif ;
  - bouton « J'ai payé, vérifier » ;
  - clé gardée pour les revérifications ;
  - « J'ai une clé » et WhatsApp restent disponibles.
- Boutique connectée :
  - la fiche `shops/{id}` porte `premiumUntil`, écrit par le patron à la mise en ligne et à chaque changement de formule ;
  - les vendeurs l'écoutent ;
  - la synchro est en pause si la date est dépassée de plus de 3 jours.

## À faire par Fidèle
- Donner à la clé API Chariow les droits `checkout.write`, `sales.read` et `licenses.read`/`licenses.write`.
- Ajouter le secret `CHECKOUT_FALLBACK_EMAIL` dans Cloudflare.
- Corriger les fiches Chariow (adresse, activation automatique). Claude fournit les textes.
