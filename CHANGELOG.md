# Ivory Caisse — Journal des changements

## 2.14.1 — corrections de la relecture de sécurité

- Une vendeuse suspendue, réinvitée ou qui oublie son PIN ne perd plus ses ventes hors ligne : elles attendent sur son téléphone et partent dès que l'accès revient (même prénom).
- Une limite de demandes ou une panne du serveur ne retire plus jamais le Premium d'un client à jour.
- Un second essai de paiement n'oublie plus le premier.
- Règles de la base : un vendeur n'écrit que des lignes à son nom ; il ne peut ni remplacer la vente d'un autre, ni réécrire un montant, ni supprimer un crédit client.
- Les codes d'invitation en attente ne sont plus visibles des autres vendeurs.
- Première mise en ligne interrompue : l'historique du téléphone est envoyé, plus jamais effacé. Sauvegarde proposée avant de relier un téléphone.
- Deux onglets ouverts ne s'écrasent plus.
- Paiement : 8 essais par heure et par téléphone, sans consommer le quota d'écritures.
- APK Android 2.14.1 (versionCode 2141), signé avec la même clé que la 2.10.1 : il s'installe par-dessus sans perdre les ventes.
- Ordre de mise en ligne : publier `firestore.rules` AVANT l'app (les nouvelles invitations sont refusées par les anciennes règles).

## 2.14.0 — boutique connectée en ligne

- Boutique connectée et sauvegarde en ligne activées (Firebase, Europe).
- Politique de confidentialité mise à jour : ce qui part en ligne, où, et comment le faire supprimer.
- FAQ : le Premium s'active tout seul après le paiement.

## 2.13.2 — sécurité

- PIN : après 5 erreurs, le clavier se met en pause (30 s, puis 1, 5 et 15 min). Recharger la page n'y change rien. La tentative est notée au journal.
- Le fichier de sauvegarde ne contient plus le PIN, le code de secours ni la clé de licence. Les anciens fichiers se restaurent toujours ; un fichier abîmé est refusé avec un message clair.
- Compteur : du code ne peut plus être glissé par le numéro de version ; essais du code administrateur limités ; code configurable par la variable STATS_ADMIN_HASH.
- Serveur : demandes limitées par adresse, une seule écriture de statistiques par jour et par téléphone (le quota gratuit sert aussi aux paiements).
- Politique de sécurité du contenu (CSP) complète et HTTPS imposé.
- Le navigateur est prié de ne pas effacer les ventes quand le téléphone manque de place.
- Dépendances mises à jour.

## 2.13.1 — Déménagement vers ivory-caisse.pages.dev

- **Bannière sur l'ancienne adresse** (ivory-caisse.netlify.app, encore 31 % des visites, paiement coupé) : « Passer à la nouvelle adresse ». Un geste : la nouvelle adresse s'ouvre et reçoit toutes les données du téléphone (ventes, crédits, stock, profil, PIN, essai, licence Premium, code de sauvegarde), puis lance la caisse.
- Transfert direct entre les deux fenêtres (postMessage), sans serveur. La nouvelle adresse n'accepte que l'ancienne comme expéditeur et n'écrase jamais une caisse qui a déjà des ventes, crédits ou articles réels.
- Boutique connectée : la liaison ne déménage pas (la session est propre à l'adresse) ; la bannière invite à reconnecter.
- Correction des tests de paiement : horloge figée, plus de date en dur qui casse le lendemain.
- Tests : 80 unitaires (dont 10 sur le déménagement), parcours navigateur sur les deux vraies adresses (11).

## 2.13.0 — Premium : payer en 2 gestes, essai 14 jours, pause sans perte

- **Paiement Mobile Money dans l'app** (Wave, Orange Money, MTN, Moov) via Chariow. Premium s'active tout seul après le paiement : plus de clé à copier depuis un e-mail. Numéro prérempli depuis le reçu, e-mail facultatif, bouton « J'ai payé : vérifier maintenant ». « J'ai une clé » et WhatsApp restent en secours.
- **Essai de 14 jours** (au lieu de 7). À la fin : ce que le commerçant a construit (ventes, montant à récupérer, vendeurs).
- **Rappel 3 jours avant la fin** d'un abonnement payé (pas de renouvellement automatique).
- **Boutique connectée** : l'abonnement du patron vaut pour toute l'équipe. 3 jours après la fin, la synchro se met en pause ; les vendeurs encaissent toujours, tout reste en file et repart au renouvellement.
- Correction : au redémarrage, la boutique connectée attend la session restaurée avant de lire (sinon refus et attente de 30 s).
- Fiabilité du paiement (après relecture indépendante) : licence retrouvée même au-delà de la 1re page, une licence par paiement (même client qui paie deux fois), vente « abandonnée » revérifiée (confirmation tardive), paiement en attente jamais oublié (carte « Vérifier / WhatsApp » avec référence), retour dans un autre navigateur expliqué au lieu de « non abouti », 8 demandes de paiement par heure au plus par adresse et par téléphone.
- Renouveler la même formule dans les 3 derniers jours ; grâce de 3 jours aussi après un abonnement payé ; plusieurs appareils du patron ne se contredisent plus ; file d'envoi compactée pendant une pause ; alerte si la mémoire du téléphone est pleine.
- Tests : 70 unitaires (dont 17 sur le paiement serveur), 34 règles, parcours navigateur : paiement (9), abonnement de la boutique (13), boutique connectée (21).

## 2.12.0 — boutique connectée

- **Toute l'équipe sur une seule caisse, chacun sur son téléphone.** Le patron met sa boutique en ligne avec son compte Google (Premium), puis invite chaque vendeur par QR code, lien WhatsApp ou code à 8 caractères (48 h, une seule fois).
- Le vendeur scanne, choisit son PIN (il reste sur son téléphone) et vend. Ses ventes, dépenses, crédits, mouvements de stock, clôtures et lignes de journal arrivent chez le patron en direct.
- **Hors ligne, on encaisse quand même.** Chaque vente et ce qu'il reste à envoyer sont enregistrés ensemble sur le téléphone ; un élément ne quitte la file qu'une fois confirmé par le serveur.
- **Une vente n'est jamais bloquée par le stock en boutique connectée** : deux ventes simultanées du dernier article donnent -1 partout, et le patron le voit.
- **À distance, le patron** suspend ou réactive un vendeur (son téléphone est bloqué puis reprend tout seul), valide une dépense, change un prix ou les règles. Réinviter un prénom coupe l'ancien téléphone.
- Sur le téléphone d'un vendeur, aucun PIN n'ouvre les droits du patron ; un vendeur ne peut ni modifier ni annuler la vente d'un autre (contrôlé par le serveur).
- Effacer ou restaurer des données est bloqué tant que la boutique est partagée.
- Tests : `npm test` (43), `npm run test:rules` (30), parcours navigateur à deux téléphones (21 vérifications, `tests/e2e`).

## 2.11.1 — stabilité

- La caisse ne casse plus quand le serveur répond en erreur : on garde la dernière version saine, en ligne comme en mode avion.
- Sauvegarde cloud : l'app génère un code fort (IVC-XXXX-XXXX-XXXX) à copier ou à s'envoyer sur WhatsApp. Fini les codes devinables.
- Les anciens codes se restaurent toujours ; l'app recopie les données sous un code fort. Une restauration aboutit même si le réseau coupe pendant la copie.
- Une caisse vide ne peut plus écraser une sauvegarde ; « Tout réinitialiser » oublie le code du téléphone.
- Règles Firestore livrées dans `firestore.rules` (lecture par code exact, liste et suppression interdites).
- Guide de déploiement à jour pour Cloudflare Pages et la grille Chariow actuelle. Tests automatiques : `npm test`.

## Grille finale à 3 cartes

- Découverte 0 F, Essentiel 5 000 F/mois, Essentiel annuel 50 000 F/an (2 mois offerts). « À vie » n'est plus vendu, les licences à vie restent valables.
- Tant que les produits Chariow de la grille finale n'existent pas, le bouton de paiement ouvre une commande WhatsApp pré-remplie.

## Hébergement Cloudflare Pages

- Nouvelle adresse : ivory-caisse.pages.dev. Netlify gratuit a coupé le site une fois ses 300 crédits épuisés.
- Fonctions licence, statistiques et paiement portées en Cloudflare Pages Functions (dossier functions/, stockage KV « IVORY_KV »).
- _redirects et _headers remplacent netlify.toml ; l'APK appelle la nouvelle adresse.

## 2.10.0 — compteur anonyme, essai de 7 jours

- Essai Premium ramené à 7 jours (carte « Garder » à 3 jours de la fin).
- Statistiques anonymes : un identifiant aléatoire par téléphone, la version, l'offre et l'état de l'essai.
  Aucun nom, numéro ni montant. Interrupteur dans Réglages → Données. Politique de confidentialité mise à jour.
- Compteur réservé à Ivory Gestion : /compteur (code administrateur, seule son empreinte est dans le code).

## 2.9.0 — essai Premium et stock bas

- Essai Premium de 14 jours offert à chaque boutique (y compris celles créées avant), une seule fois.
  Compte à rebours sur l'accueil, carte « Garder » à 3 jours de la fin, carte « essai terminé » ensuite.
  Les données restent intactes à la fin ; les fonctions Premium se reverrouillent.
- Fin d'essai ou d'abonnement : seul le premier vendeur créé garde son accès en gratuit, les autres passent « en pause ».
- Stock bas affiché sur l'accueil du patron (touche pour ouvrir le Stock).
- Corrections de textes : bannière Premium (plus de « sauvegarde cloud »), FAQ sauvegarde (l'équipe n'est pas restaurée).

## 2.8.0 — patron et vendeurs

- Rôles : le patron a son PIN et tous les droits ; chaque vendeur a son propre PIN, créé et retiré par le patron.
- Le vendeur encaisse (articles du stock ou montant libre), voit les quantités, note des crédits clients.
  Il ne voit ni marges, ni prix d'achat, ni valeur du stock, ni rapports, ni réglages.
  Il ne peut pas modifier un mouvement, un produit ou le stock, ni supprimer une fiche client.
- Annulation par le vendeur : seulement sa propre saisie, dans les 2 minutes, 3 fois par jour. Au-delà : PIN du patron.
- Dépense du vendeur : seule jusqu'à 5 000 F (marquée « à vérifier »), au-delà le patron valide avec son PIN.
- Règles réglables par le patron (plafond, délai, nombre d'annulations).
- Journal de tout : qui, quand, quoi (ventes, annulations, dépenses, stock, prix, équipe, tentatives refusées, mauvais PIN).
- Clôture de caisse du vendeur : attendu, espèces + Mobile Money comptés, écart justifié, envoi au patron par WhatsApp.
- Carte « Contrôle de l'équipe » sur l'accueil du patron ; écran Journal / Clôtures / À vérifier.
- PIN trop simples refusés (1234, 0000, 1212…). Verrouillage auto : 5 min (patron), 30 min (vendeur).
- PIN patron oublié : récupération avec la clé de licence ou le code de secours. Plus de « réinitialiser l'app »
  depuis l'écran verrouillé quand une équipe existe (un vendeur ne peut plus tout effacer).
- Gratuit : 1 vendeur et 7 jours de journal. Premium : vendeurs illimités, journal complet.

## 2.7.0 — application Android

- L'app native (APK) appelle le serveur en ligne pour les licences et paiements ; le serveur accepte ces appels (CORS).
- Dans l'app native, la page d'accueil marketing est sautée : on arrive directement sur l'inscription.
- Icône Android adaptative et écran de lancement au nouveau logo, fond clair ; barre système claire.
- L'APK se construit tout seul sur GitHub à chaque mise à jour de la branche ivory-caisse-app.

## 2.6.1 — suite de l'audit

- Landing : vraies captures de l'app (Caisse, Rapports) ; titre des prix corrigé (« Premium dès 2 000 F par mois ») ;
  boutons des offres explicites (Commencer gratuitement, Passer Premium, Prendre l'Annuel, Payer une seule fois) ;
  nouvelles fonctions dans la liste (relances, marge par article, dossier pour un prêt, reçu à ton nom) ;
  FAQ : fin de licence, clé qui ne marche pas, limite d'équipe.
- Carte « Profit du jour » et bilan du soir : orange foncé lisible (texte blanc).

## 2.6.0 — des offres qui rapportent

### Premium (mensuel)
- **À relancer aujourd'hui** (Crédits) : les clients qui doivent encore et dont la fiche dort depuis 7 jours,
  triés par montant, relance WhatsApp pré-remplie en un geste ; un client relancé sort de la liste 3 jours.
  En gratuit : aperçu du montant qui dort, noms cachés.
- **Ce qui rapporte vraiment** (Rapports) : marge par article sur la période et top 5. Le prix d'achat est
  désormais enregistré au moment de la vente pour une marge exacte.
- **Reçu à ton nom** (Réglages → Mon reçu) : ville, téléphone, message de remerciement, sans la mention
  Ivory Caisse, sur les reçus PDF, image et WhatsApp. Le reçu gratuit n'affiche plus « Abidjan » par défaut.
- **Équipe illimitée** ; le gratuit passe à 1 vendeuse (les équipes existantes sont conservées).

### Annuel et À vie
- **Dossier pour un prêt** : PDF 12 mois (synthèse, ventes par mois, détail mensuel, crédits clients,
  dettes, valeur du stock) avec mention « chiffres non audités ».
- Annuel : prise en main de 30 min par WhatsApp (service assuré par Ivory Gestion).

## 2.5.1 — corrections du check-up

### Promesses tenues
- « Sauvegarde cloud » retirée des offres, de la FAQ, des réglages et des mentions légales tant que Firebase
  n'est pas branché (elle réapparaît seule quand les clés VITE_FIREBASE_* sont fournies). Le message technique
  « colle tes clés Firebase dans .env » n'est plus jamais montré aux clients.
- « Rappels SMS clients » retiré : la fonction n'existait pas.
- Les avantages Premium correspondent maintenant à de vrais verrous : historique complet (gratuit : 30 jours),
  rapports du mois (gratuit : jour et semaine), clients crédit illimités (gratuit : 5), export PDF et Excel.
- FAQ vol de téléphone : renvoie vers la sauvegarde fichier, qui existe pour tous.
- Mentions légales : paiements traités par Chariow (et plus CinetPay), licences sans renouvellement automatique.

### Lisibilité
- Boutons pleins : orange foncé calculé pour chaque thème (contraste ≥ 4,6:1 avec le texte blanc, contre 2,6:1).
- Vert et rouge du mode clair foncés ; montant « 0 F » lisible ; descriptions texte des graphiques.
- Audit d'accessibilité automatique (axe, WCAG AA) : 0 erreur sur l'accueil, la caisse, le stock, les crédits,
  les rapports et la saisie.

### Sécurité
- Mise à jour des bibliothèques : DOMPurify (via l'export PDF) et Capacitor, failles critiques corrigées.
- Le site ne peut plus être affiché dans le cadre d'un autre site (X-Frame-Options, frame-ancestors).
- Page 404 aux couleurs de l'app.

## 2.5.0

- Mode clair par défaut partout (app, page d'accueil, pages statiques, barre du navigateur, écran de lancement).
  Le sombre reste disponible dans Réglages ; ceux qui l'avaient choisi le gardent.
- Nouveau fond « papier de cahier » #f6f7fa et texte encre bleu nuit #141a33 (fini le crème).
- Nouveau logo « le cahier » : le « i » d'Ivory dont le point est une pièce, avec les lignes du cahier.
  Icônes de l'app, favicon et image de partage refaits.

## 2.4.1

### Landing revue selon les principes des galeries designeer.xyz (voir DESIGN.md)
- Fonctions présentées comme les lignes d'un cahier de caisse, au lieu d'une grille de cartes à icônes.
- Retirés : badge en pilule, sur-titres en capitales, bandeau défilant, halos lumineux, mot coloré dans les titres,
  fondu répété sur chaque section. Le hero reste le seul moment animé.
- Offre mise en avant : « Recommandé » au lieu de « Populaire » (pas encore de ventes pour le prouver).
- Profils de commerce présentés comme des usages, sans avatars façon témoignage.
- CTA final aligné sur le hero : « Créer ma caisse ».
- Image de partage (og.png 1200×630) et balises Open Graph / Twitter ; méta-description réécrite.
- E-mail de contact : ivorygestion@gmail.com ; page support statique complétée (WhatsApp, téléphones, siège) ;
  nouveau logo sur les pages statiques.
- DESIGN.md : direction, palette avec rôles, règles et grille de revue pour les prochaines évolutions.

## 2.4.0

### Stock fiable
- « + Vente » propose d'abord **Article du stock** : on choisit l'article et la quantité, le montant se calcule,
  le stock baisse. Impossible de vendre un article en rupture ou plus que la quantité restante.
- **Montant libre** reste possible, clairement marqué « hors stock » (service, article non suivi).
- Dépense « Marchandises » : option **Ajouter au stock** (article + quantité). Le stock monte et le prix d'achat
  suit le dernier réassort, pour une marge juste. Supprimer cet achat retire les quantités.
- Recherche d'article dans la caisse dès 7 produits.
- Garde-fou côté données : un panier sans article disponible n'enregistre rien.

### Correctifs
- Clavier qui se fermait après chaque lettre dans les formulaires (fenêtres du bas) : corrigé.

### Marque et contacts
- Nouveau logo vectoriel (auvent de boutique + pièce en francs), net à toutes les tailles, aux couleurs du thème ;
  icônes de l'app régénérées, favicon SVG.
- Ivory Gestion (éditeur) a sa pastille neutre, distincte du produit.
- Contacts : WhatsApp +225 07 59 26 09 53, téléphones +225 07 59 26 09 53 et +225 01 42 04 34 07,
  siège Cocody, Abidjan. Lien WhatsApp direct depuis l'écran d'activation de clé.

## 2.3.0

### Premium par licence Chariow (sans compte marchand CinetPay)
- 3 licences en vente sur la boutique Ivory Gestion : Mensuel 2 000 F (31 j), Annuel 15 000 F (366 j), À vie 25 000 F.
- « Payer » ouvre la page Chariow de la formule ; l'app passe à l'étape « Active ta clé ».
- Nouvelle fonction serveur `/api/license/*` : vérifie la clé auprès de Chariow, n'accepte que les 3 produits
  Ivory Caisse, active 2 téléphones maximum, sans consommer de place quand on réinstalle sur le même téléphone.
- Date de fin fournie par Chariow ; clés stockées hachées côté serveur.
- Revérification automatique une fois par jour : licence annulée/remboursée/expirée → retour au gratuit.
- CinetPay reste prioritaire s'il est configuré un jour (CINETPAY_APIKEY / CINETPAY_SITE_ID).
- Correctif : les refus métier ne répondent plus en 404/403 (Netlify les interceptait), mais en 422/409.

## 2.2.1

- Logos officiels Wave, Orange Money, MTN MoMo et Moov Money (écran Premium, tarifs, pied de page), vignettes 16:9 WebP (~20 Ko au total, disponibles hors-ligne).

## 2.2.0

### Paiement Premium sécurisé (CinetPay)
- Nouvelle fonction serveur Netlify `/api/pay/*` : la clé CinetPay ne quitte plus le serveur
  (avant : intégrée dans le code de l'app, lisible par tous).
- Prix imposés par le serveur ; paiement validé seulement si CinetPay confirme ACCEPTED,
  avec le bon montant en XOF.
- Un paiement n'active Premium que sur le téléphone qui l'a lancé (avant : un même numéro
  de transaction pouvait débloquer n'importe quel téléphone).
- Notification CinetPay re-vérifiée auprès de l'API ; retour automatique dans l'app.
- Paiement en attente revérifié à la réouverture.
- Expiration des abonnements : mensuel 31 j, annuel 366 j, À vie sans fin ; date affichée.
- Service worker : les routes `/api/` ne sont jamais mises en cache.

## 2.1.1

- Icônes PWA refaites : 728 Ko → 42 Ko, vraie 192 px, icône adaptative Android, icône Apple.
- Fichier `_headers` publié avec le site (Netlify Drop) : type correct du manifest, cache des fichiers.
- Service worker : `_headers` / `_redirects` exclus du pré-cache.

## 2.1.0

### Vitesse
- Démarrage en 3G : 4,8 s → 1,8 s ; 688 Ko → 157 Ko au premier chargement.
- Écrans, graphiques, PDF, Excel et Firebase chargés à la demande (build découpé, plus de fichier unique).
- Polices embarquées dans l'app (plus de Google Fonts) : rendu identique hors-ligne.
- Service worker : tous les fichiers de l'app pré-cachés à l'installation (sauf Firebase).

### Caisse
- Panier multi-produits depuis le Stock : plusieurs articles, un seul encaissement, stock déduit.
- Bouton « Annuler » 5 s après chaque saisie (et après une vente panier : stock remis).
- Modifier un mouvement : montant, note, catégorie, vendeur, date et heure.
- Suppression en deux temps ; une vente issue du stock remet les articles en rayon.
- Ticket de caisse en image PNG, partageable directement sur WhatsApp.
- Reçus PDF / texte / image : détail des articles et date complète avec l'année.
- Recherche dans le stock.

### Données
- Rappel de sauvegarde après 7 jours sans sauvegarde (fichier partageable sur WhatsApp).
- Restauration d'une sauvegarde fichier, avec vérification et confirmation.
- Bandeau « données d'exemple » après l'inscription, avec effacement en un geste.
- Confirmation obligatoire avant de vider les données (avant : une seule touche).

### Affichage et accessibilité
- Mode clair (plein soleil), sombre ou automatique ; contrastes texte ≥ 4,5:1.
- Graphiques adaptés au thème actif.
- Focus clavier visible ; tiroirs fermables par Échap ou bouton ✕ ; saisie du montant au clavier.
- Respect du réglage « réduire les animations ».
- Textes de moins de 10 px supprimés ; séparateur de milliers corrigé avec les polices embarquées.
- Bouton « Vendre » imbriqué dans un bouton corrigé ; devise réelle partout (plus de « F » en dur).

### Honnêteté
- Landing : faux chiffres (« 28 400 commerçants », « 4,9/5 ») et faux témoignages retirés.
