import type { Plan } from "./store";
import { cloudReady } from "./cloudFlag";

export interface PlanDef {
  id: Plan;
  name: string;
  price: string;
  /** Montant numérique en FCFA (utilisé pour le paiement réel) */
  amount: number;
  per: string;
  tag?: string;
  highlight?: boolean;
  features: string[];
  /** Page d'achat de la licence sur la boutique Chariow Ivory Gestion */
  chariowUrl?: string;
}

export const CHARIOW_STORE = "https://nunovjiz.mychariow.shop";

/* Grille finale : 2 produits Chariow (créés le 2 décembre 2026). Identifiants aussi présents
   ET dans netlify/lib/licenseCore.ts (PRODUCTS), sinon les clés achetées seront refusées.
   Tant qu'un identifiant est vide, le bouton affiche « Contacte Ivory Gestion sur WhatsApp » (comportement existant). */
export const CHARIOW_V3 = {
  pro: "prd_n6f5a29v", // Essentiel 5 000 F / mois
  year: "prd_31tyoh2f", // Essentiel annuel 50 000 F / an
};
const chariow = (id: string) => (id ? `${CHARIOW_STORE}/${id}` : undefined);

/* Uniquement ce que l'app fait vraiment : chaque ligne correspond à un verrou dans le code
   (Debts FREE_LIMIT, History "Tout", Reports "Mois", exports). Le cloud n'apparaît que s'il est branché. */
const PREMIUM_FEATURES = [
  ...(cloudReady ? ["Boutique connectée : chaque vendeur sur son téléphone, tu suis tout à distance"] : []),
  "Clients crédit illimités",
  "Liste « à relancer » + WhatsApp en 1 geste",
  "Marge par article et top 5",
  "Reçu à ton nom (ville, numéro, message)",
  "Vendeurs illimités, chacun son PIN",
  "Journal complet de l'équipe (sans limite)",
  "Historique complet",
  "Rapports du mois",
  "Export PDF & Excel",
  ...(cloudReady ? ["Sauvegarde cloud"] : []),
];

/* Annuel (et À vie, plus vendue) : vérifiés dans Reports (plan "year" | "life") */
const LONG_EXTRAS = ["Dossier 12 mois pour un prêt (microfinance, banque)"];

export const PLANS: PlanDef[] = [
  {
    id: "free",
    name: "Découverte",
    price: "0 F",
    amount: 0,
    per: "pour toujours",
    features: ["14 jours de Premium offerts au départ", "Ventes, dépenses & stock illimités", "5 clients crédit", "1 vendeur avec son PIN + journal 7 jours", "Rapports jour et semaine", "Historique 30 jours", "100% hors-ligne"],
  },
  {
    id: "pro",
    name: "Essentiel",
    price: "5 000 F",
    amount: 5000,
    per: "/ mois",
    tag: "Recommandé",
    highlight: true,
    features: PREMIUM_FEATURES,
    chariowUrl: chariow(CHARIOW_V3.pro),
  },
  {
    id: "year",
    name: "Essentiel annuel",
    price: "50 000 F",
    amount: 50000,
    per: "/ an",
    tag: "2 mois offerts",
    features: ["Tout l'Essentiel", ...LONG_EXTRAS, "2 mois offerts"],
    chariowUrl: chariow(CHARIOW_V3.year),
  },
  /* « À vie » retiré du catalogue. Les licences vendues restent valables :
     ne pas retirer "life" du type Plan, de Reports ni de la vérification de licence. */
];

/** Moyens de paiement mobile money affichés — logos 16:9 dans public/payments/ */
export const PAYMENTS: { name: string; color: string; short: string; logo: string }[] = [
  { name: "Wave", color: "#1dc4f2", short: "W", logo: "./payments/wave.webp" },
  { name: "Orange Money", color: "#ff7900", short: "OM", logo: "./payments/orange-money.webp" },
  { name: "MTN MoMo", color: "#ffcc00", short: "MM", logo: "./payments/mtn-momo.webp" },
  { name: "Moov Money", color: "#0066b3", short: "Mv", logo: "./payments/moov-money.webp" },
];
