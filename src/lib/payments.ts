/**
 * Paiement Premium côté app (Checkout Chariow : Wave, Orange Money, MTN, Moov).
 * La clé Chariow reste sur le serveur (/api/pay/*) : l'app demande un paiement, ouvre la page
 * sécurisée, puis fait vérifier le résultat par le serveur, qui active la licence sur ce téléphone.
 * Aucune clé à copier depuis un e-mail.
 */
import type { Plan } from "./store";
import { Capacitor } from "@capacitor/core";

/* Dans l'app Android/iPhone, la page est servie en local : les appels vont au serveur en ligne. */
const API = Capacitor.isNativePlatform() ? "https://ivory-caisse.pages.dev" : "";

const DEVICE_KEY = "ivorycaisse_device";
const PENDING_KEY = "ivorycaisse_pay_pending";

export type PaidPlan = Exclude<Plan, "free">;

/** Identifiant de cet appareil : un paiement n'active Premium que là où il a été lancé. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[a-z0-9]{12,40}$/i.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)))
        .map((b) => b.toString(36).padStart(2, "0"))
        .join("")
        .slice(0, 24);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return "nostorage000000";
  }
}

export interface Pending {
  tx: string;
  plan: PaidPlan;
  ts: number;
}

/** Paiement lancé depuis ce téléphone : jamais oublié tout seul (un paiement validé doit finir par s'activer). */
export const getPending = (): Pending | null => {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null") as Pending | null;
    return p && typeof p.tx === "string" ? p : null;
  } catch {
    return null;
  }
};

const HISTORY_KEY = "ivorycaisse_pay_history";
/** Paiements déclarés « non aboutis » : revérifiés en silence pendant 7 jours (une confirmation peut arriver tard). */
export function payHistory(): Pending[] {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as Pending[];
    return Array.isArray(h) ? h.filter((x) => x && typeof x.tx === "string" && Date.now() - x.ts < 7 * 86400000).slice(0, 5) : [];
  } catch {
    return [];
  }
}
export function rememberRefused(p: Pending): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify([p, ...payHistory().filter((x) => x.tx !== p.tx)].slice(0, 5)));
  } catch {
    /* ignore */
  }
}
export function forgetHistory(tx: string): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(payHistory().filter((x) => x.tx !== tx)));
  } catch {
    /* ignore */
  }
}

export const clearPending = () => {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
};

/** Le paiement en ligne est-il disponible ? (serveur joignable + clés configurées) */
export async function paymentsEnabled(): Promise<boolean> {
  try {
    const r = await fetch(API + "/api/pay/status", { cache: "no-store" });
    if (!r.ok) return false;
    return Boolean(((await r.json()) as { enabled?: boolean }).enabled);
  } catch {
    return false;
  }
}

/** Crée le paiement côté serveur puis ouvre la page de paiement sécurisée. */
export async function startPayment(plan: PaidPlan, name: string, phone: string, email?: string): Promise<void> {
  const r = await fetch(API + "/api/pay/init", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan, device: deviceId(), name, phone, email: email?.trim() || undefined }),
  });
  const b = (await r.json().catch(() => ({}))) as { tx?: string; url?: string; error?: string };
  if (!r.ok || !b.tx || !b.url) throw new Error(b.error ?? "Paiement indisponible pour le moment");
  const before = getPending();
  if (before && before.tx !== b.tx) rememberRefused(before);
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ tx: b.tx, plan, ts: Date.now() } satisfies Pending));
  } catch {
    /* ignore */
  }
  window.location.href = b.url;
}

export type VerifyResult =
  | { status: "paid"; plan: PaidPlan; until: number | null; key?: string }
  | { status: "pending" }
  | { status: "refused" }
  /** Paiement lancé depuis un autre navigateur ou l'application : à activer là-bas */
  | { status: "elsewhere" }
  | { status: "error"; message: string };

export async function verifyPayment(tx: string): Promise<VerifyResult> {
  try {
    const r = await fetch(API + "/api/pay/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tx, device: deviceId() }),
    });
    const b = (await r.json().catch(() => ({}))) as {
      status?: string;
      plan?: PaidPlan;
      until?: number | null;
      key?: string;
      error?: string;
    };
    if (r.status === 403) return { status: "elsewhere" };
    if (r.status === 404) return { status: "error", message: "Paiement introuvable pour le moment. On revérifie à la prochaine ouverture." };
    if (!r.ok) return { status: "error", message: b.error ?? "Vérification impossible" };
    if (b.status === "paid" && b.plan) return { status: "paid", plan: b.plan, until: b.until ?? null, key: b.key };
    if (b.status === "refused") return { status: "refused" };
    return { status: "pending" };
  } catch {
    return { status: "error", message: "Pas de connexion. On revérifiera à la prochaine ouverture." };
  }
}

/* ================= Licences Chariow (clé reçue par e-mail) ================= */

export async function licensesEnabled(): Promise<boolean> {
  try {
    const r = await fetch(API + "/api/license/status", { cache: "no-store" });
    if (!r.ok) return false;
    return Boolean(((await r.json()) as { enabled?: boolean }).enabled);
  } catch {
    return false;
  }
}

/** Seuls ces refus retirent le Premium. Tout le reste (limite atteinte, panne, téléphone mal enregistré) le laisse courir jusqu'à sa date de fin. */
const REVOKING = ["revoked", "expired", "unknown", "product"];
export const revokesPremium = (r: { ok: boolean; code?: string; network?: boolean }): boolean =>
  !r.ok && !r.network && REVOKING.includes(r.code ?? "");

export type LicenseResult =
  | { ok: true; plan: PaidPlan; until: number | null; devicesLeft?: number }
  | { ok: false; code: string; error: string; network?: boolean };

async function licenseCall(route: "activate" | "recheck", key: string): Promise<LicenseResult> {
  try {
    const r = await fetch(`${API}/api/license/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, device: deviceId() }),
    });
    const b = (await r.json().catch(() => ({}))) as {
      ok?: boolean;
      plan?: PaidPlan;
      until?: number | null;
      devicesLeft?: number;
      code?: string;
      error?: string;
    };
    if (r.ok && b.ok && b.plan) return { ok: true, plan: b.plan, until: b.until ?? null, devicesLeft: b.devicesLeft };
    return {
      ok: false,
      code: b.code ?? String(r.status),
      error: b.error ?? "Activation impossible pour le moment",
      network: r.status >= 500 || r.status === 429,
    };
  } catch {
    return { ok: false, code: "network", error: "Pas de connexion. Active tes données et réessaie.", network: true };
  }
}

export const activateLicense = (key: string) => licenseCall("activate", key);
export const recheckLicense = (key: string) => licenseCall("recheck", key);
