/** Règles de l'offre Premium : bilan d'essai, rappel de renouvellement, abonnement partagé par la boutique. */
import { TRIAL_DAYS, debtBalance, trialInfo, type Debt, type Profile, type Txn } from "./store";

const DAY = 86_400_000;
/** Jours pendant lesquels la boutique connectée continue de se synchroniser après la fin de l'abonnement */
export const GRACE_DAYS = 3;
/** Le rappel de renouvellement apparaît à partir de ce nombre de jours avant la fin */
export const RENEW_NOTICE_DAYS = 3;

export interface TrialRecap {
  sales: number;
  salesTotal: number;
  clientsOwing: number;
  owed: number;
  staff: number;
}

/** Ce que le commerçant a construit depuis le début de son essai : rendu concret à la fin de l'essai. */
export function trialRecap(d: { txns: Txn[]; debts: Debt[]; staffCount: number }, since: number): TrialRecap {
  let sales = 0;
  let salesTotal = 0;
  for (const t of d.txns) {
    if (t.type === "sale" && t.ts >= since) {
      sales++;
      salesTotal += t.amount;
    }
  }
  const owing = d.debts.filter((x) => x.dir !== "debt" && debtBalance(x) > 0);
  return { sales, salesTotal, clientsOwing: owing.length, owed: owing.reduce((s, x) => s + debtBalance(x), 0), staff: d.staffCount };
}

/** Abonnement payé sans renouvellement automatique : rappel quelques jours avant la fin. */
export function renewalInfo(p: Profile | null, now = Date.now()): { show: boolean; daysLeft: number; until: number } {
  const until = p?.premiumUntil;
  if (!p || p.plan === "free" || typeof until !== "number") return { show: false, daysLeft: 0, until: 0 };
  const daysLeft = Math.max(0, Math.ceil((until - now) / DAY));
  return { show: until > now && daysLeft <= RENEW_NOTICE_DAYS, daysLeft, until };
}

/**
 * Date de fin du Premium que le patron partage à sa boutique connectée.
 * null = sans fin (à vie) · 0 = jamais eu de Premium. Une fin passée est gardée telle quelle :
 * les 3 jours de grâce partent de cette date (essai terminé, ou abonnement payé terminé).
 */
export function shopUntilFor(p: Profile | null, now = Date.now()): number | null {
  if (!p) return 0;
  if (p.plan !== "free") return typeof p.premiumUntil === "number" ? p.premiumUntil : null;
  const t = trialInfo(p, now);
  const trialEnd = p.trialStart && p.trialStart > 1 ? t.until : 0;
  return Math.max(trialEnd, p.premiumEndedAt ?? 0);
}

/**
 * Plusieurs appareils du patron (téléphone, PC) peuvent avoir chacun leur formule : on ne remplace la date
 * publiée que par une date plus favorable. Pas d'aller-retour sans fin entre deux appareils.
 */
export function laterUntil(mine: number | null, published: number | null | undefined): boolean {
  if (published === undefined) return true;
  if (published === null) return false;
  if (mine === null) return true;
  return mine > published;
}

/** On peut reprendre la même formule dans les derniers jours, ou une fois terminée. */
export function renewable(p: Profile | null, now = Date.now()): boolean {
  if (!p || p.plan === "free") return true;
  if (typeof p.premiumUntil !== "number") return false;
  return p.premiumUntil - now <= RENEW_NOTICE_DAYS * DAY;
}

/** La boutique se synchronise tant que l'abonnement court, plus quelques jours de grâce. */
export function shopSyncAllowed(until: number | null | undefined, now = Date.now()): boolean {
  if (until === null || until === undefined) return true;
  return until + GRACE_DAYS * DAY > now;
}

export { TRIAL_DAYS };
