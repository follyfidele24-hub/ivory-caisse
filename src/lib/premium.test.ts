import { describe, expect, test } from "vitest";
import { TRIAL_DAYS, trialInfo, type Debt, type Profile, type Txn } from "./store";
import { GRACE_DAYS, laterUntil, renewalInfo, renewable, shopSyncAllowed, shopUntilFor, trialRecap } from "./premium";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-06T12:00:00Z");
const prof = (p: Partial<Profile>): Profile => ({ name: "Fidèle", shop: "SWAG", plan: "free", created: NOW - 20 * DAY, pin: null, ...p }) as Profile;

describe("essai", () => {
  test("14 jours d'essai", () => {
    expect(TRIAL_DAYS).toBe(14);
    const t = trialInfo(prof({ trialStart: NOW - 10 * DAY }), NOW);
    expect(t.active).toBe(true);
    expect(t.daysLeft).toBe(4);
  });

  test("bilan de l'essai : ce que le commerçant a construit", () => {
    const start = NOW - 14 * DAY;
    const txns: Txn[] = [
      { id: "a", type: "sale", amount: 15000, category: "Vente", note: "", ts: start + DAY },
      { id: "b", type: "sale", amount: 5000, category: "Vente", note: "", ts: start + 2 * DAY },
      { id: "c", type: "expense", amount: 3000, category: "Achat", note: "", ts: start + 2 * DAY },
      { id: "d", type: "sale", amount: 9999, category: "Vente", note: "", ts: start - DAY },
    ];
    const debts: Debt[] = [
      { id: "x", name: "Kouassi", phone: "", dir: "credit", created: start, entries: [{ id: "1", amount: 20000, note: "", ts: start }], payments: [{ id: "2", amount: 5000, note: "", ts: start }] },
      { id: "y", name: "Ama", phone: "", dir: "credit", created: start, entries: [{ id: "3", amount: 4000, note: "", ts: start }], payments: [{ id: "4", amount: 4000, note: "", ts: start }] },
    ];
    expect(trialRecap({ txns, debts, staffCount: 2 }, start)).toEqual({ sales: 2, salesTotal: 20000, clientsOwing: 1, owed: 15000, staff: 2 });
  });
});

describe("rappel avant la fin d'un abonnement payé", () => {
  test("à 3 jours de la fin : rappel", () => {
    expect(renewalInfo(prof({ plan: "pro", premiumUntil: NOW + 2.5 * DAY }), NOW)).toEqual({ show: true, daysLeft: 3, until: NOW + 2.5 * DAY });
  });
  test("à 10 jours : pas de rappel ; à vie ou gratuit : jamais", () => {
    expect(renewalInfo(prof({ plan: "pro", premiumUntil: NOW + 10 * DAY }), NOW).show).toBe(false);
    expect(renewalInfo(prof({ plan: "life", premiumUntil: null }), NOW).show).toBe(false);
    expect(renewalInfo(prof({ plan: "free" }), NOW).show).toBe(false);
  });
});

describe("renouveler la même formule", () => {
  test("possible dans les 3 derniers jours, ou après la fin", () => {
    expect(renewable(prof({ plan: "pro", premiumUntil: NOW + 2 * DAY }), NOW)).toBe(true);
    expect(renewable(prof({ plan: "pro", premiumUntil: NOW + 20 * DAY }), NOW)).toBe(false);
    expect(renewable(prof({ plan: "life", premiumUntil: null }), NOW)).toBe(false);
  });
});

describe("Premium de la boutique connectée", () => {
  test("date de fin partagée par le patron", () => {
    expect(shopUntilFor(prof({ plan: "pro", premiumUntil: NOW + 5 * DAY }), NOW)).toBe(NOW + 5 * DAY);
    expect(shopUntilFor(prof({ plan: "life", premiumUntil: null }), NOW)).toBeNull();
    expect(shopUntilFor(prof({ plan: "free", trialStart: NOW - DAY }), NOW)).toBe(NOW - DAY + TRIAL_DAYS * DAY);
    expect(shopUntilFor(prof({ plan: "free", trialStart: NOW - 30 * DAY }), NOW)).toBe(NOW - 30 * DAY + TRIAL_DAYS * DAY);
    expect(shopUntilFor(prof({ plan: "free" }), NOW)).toBe(0);
  });
  test("abonnement payé terminé hier : la date de fin est gardée, la grâce de 3 jours s'applique", () => {
    const p = prof({ plan: "free", trialStart: NOW - 60 * DAY, premiumEndedAt: NOW - DAY });
    expect(shopUntilFor(p, NOW)).toBe(NOW - DAY);
    expect(shopSyncAllowed(shopUntilFor(p, NOW), NOW)).toBe(true);
  });
  test("deux appareils du patron : seule une date plus favorable remplace la date publiée (pas de ping-pong)", () => {
    expect(laterUntil(NOW + 5 * DAY, NOW + 2 * DAY)).toBe(true);
    expect(laterUntil(NOW + 2 * DAY, NOW + 5 * DAY)).toBe(false);
    expect(laterUntil(null, NOW + 5 * DAY)).toBe(true);
    expect(laterUntil(NOW + 5 * DAY, null)).toBe(false);
    expect(laterUntil(0, undefined)).toBe(true);
    expect(laterUntil(NOW, NOW)).toBe(false);
  });
  test("synchro active jusqu'à 3 jours après la fin, puis en pause", () => {
    expect(GRACE_DAYS).toBe(3);
    expect(shopSyncAllowed(null, NOW)).toBe(true); // à vie
    expect(shopSyncAllowed(undefined, NOW)).toBe(true); // boutique d'avant cette version
    expect(shopSyncAllowed(NOW - 2 * DAY, NOW)).toBe(true);
    expect(shopSyncAllowed(NOW - 4 * DAY, NOW)).toBe(false);
    expect(shopSyncAllowed(0, NOW)).toBe(false);
  });
});
