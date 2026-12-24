/**
 * Paiement Premium intégré via l'API Checkout de Chariow (Wave, Orange Money, MTN, Moov).
 *
 * Parcours : l'app demande un paiement → le serveur crée la vente Chariow → le commerçant paie →
 * l'app revient et demande la vérification → le serveur lit la vente, retrouve la licence générée
 * pour ce client et l'active sur l'appareil. Aucune clé à copier depuis un e-mail.
 *
 * Sécurité :
 *  - la clé API Chariow reste sur le serveur ;
 *  - le produit (donc le prix) vient de PLAN_PRODUCT, jamais du téléphone ;
 *  - une transaction n'active Premium que sur l'appareil qui l'a lancée ;
 *  - la date de fin vient de la licence Chariow (via licenseCore.activate).
 *
 * Module sans dépendance d'hébergeur : stockage et réseau injectés (testable).
 */
import { activate, isDevice, type LicEnv, type LicFetch, type LicKV, type LicPlan } from "./licenseCore";

export type CheckoutPlan = Exclude<LicPlan, "life">;

/** Formule → produit Chariow (grille du 2 décembre 2026) */
export const PLAN_PRODUCT: Record<CheckoutPlan, string> = {
  pro: "prd_n6f5a29v", // Essentiel 5 000 F / mois
  year: "prd_31tyoh2f", // Essentiel annuel 50 000 F / an
};

export interface CheckoutEnv {
  apiKey?: string;
  apiBase: string;
  /** Adresse du propriétaire de la boutique : utilisée (avec « + ») quand le commerçant n'a pas d'e-mail */
  fallbackEmail?: string;
  /** Adresse publique de l'app (retour après paiement) */
  origin: string;
}

export interface CheckoutRecord {
  tx: string;
  plan: CheckoutPlan;
  device: string;
  saleId: string;
  customerId: string;
  created: number;
  status: "pending" | "paid" | "refused";
  key?: string;
  until?: number | null;
}

/** Stockage clé → valeur (transactions, licences déjà attribuées, compteurs de demandes). */
export interface CheckoutKV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

type Res<T> = { status: 200; body: T } | { status: number; body: { ok: false; error: string; code: string } };
const fail = (status: number, code: string, error: string) => ({ status, body: { ok: false as const, code, error } });

export const checkoutEnabled = (env: CheckoutEnv) => Boolean(env.apiKey);

const headers = (env: CheckoutEnv) => ({
  Authorization: `Bearer ${env.apiKey}`,
  Accept: "application/json",
  "Content-Type": "application/json",
  "User-Agent": "IvoryCaisse/2.13 (+https://ivory-caisse.pages.dev)",
});

/** Numéro ivoirien : 10 chiffres (07…, 05…, 01…), avec ou sans +225. */
export function normPhoneCI(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let d = input.replace(/\D/g, "");
  if (d.startsWith("00225")) d = d.slice(5);
  else if (d.startsWith("225") && d.length === 13) d = d.slice(3);
  return /^0[157]\d{8}$/.test(d) ? d : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

function splitName(name: unknown): { first: string; last: string } {
  const parts = (typeof name === "string" ? name : "").trim().split(/\s+/).filter(Boolean);
  const first = (parts[0] ?? "Client").slice(0, 50);
  const last = (parts.slice(1).join(" ") || "Client").slice(0, 50);
  return { first, last };
}

/** Une adresse par paiement : chaque paiement a son propre client Chariow, donc une seule licence possible. */
function fallbackEmail(env: CheckoutEnv, tx: string): string | null {
  const f = env.fallbackEmail?.trim().toLowerCase();
  if (!f || !EMAIL_RE.test(f)) return null;
  const [user, domain] = f.split("@");
  return `${user}+${tx}@${domain}`;
}

/** Limite simple par fenêtre d'une heure (compteur en KV, approximatif mais suffisant contre les abus). */
export async function rateLimited(kv: CheckoutKV, id: string, max: number, now = Date.now()): Promise<boolean> {
  const k = `rl:${id}:${Math.floor(now / 3600_000)}`;
  const n = Number((await kv.get(k)) ?? 0) + 1;
  if (n > max) return true; // pas d'écriture : un abus ne doit pas vider le quota de stockage
  await kv.set(k, n);
  return false;
}

const newTx = () => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  let s = "";
  for (const x of b) s += "abcdefghijkmnpqrstuvwxyz23456789"[x % 32];
  return `ic${s}`;
};

/* ---------------- Lancer le paiement ---------------- */

export async function initCheckout(
  env: CheckoutEnv,
  kv: CheckoutKV,
  fetchFn: LicFetch,
  input: { plan?: unknown; device?: unknown; name?: unknown; phone?: unknown; email?: unknown },
): Promise<Res<{ ok: true; tx: string; url: string }>> {
  if (!checkoutEnabled(env)) return fail(503, "disabled", "Le paiement en ligne n'est pas encore ouvert");
  const plan = input.plan as CheckoutPlan;
  if (typeof plan !== "string" || !Object.prototype.hasOwnProperty.call(PLAN_PRODUCT, plan)) return fail(400, "plan", "Formule inconnue");
  if (!isDevice(input.device)) return fail(400, "device", "Appareil non reconnu");
  const phone = normPhoneCI(input.phone);
  if (!phone) return fail(400, "phone", "Numéro de téléphone invalide : 10 chiffres, par exemple 07 59 26 09 53");
  const tx = newTx();
  let email: string | null;
  if (typeof input.email === "string" && input.email.trim()) {
    email = input.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return fail(400, "email", "Adresse e-mail invalide (tu peux laisser vide)");
  } else {
    email = fallbackEmail(env, tx);
    if (!email) return fail(400, "email", "Indique ton adresse e-mail pour recevoir ton reçu");
  }
  const { first, last } = splitName(input.name);

  const res = await fetchFn(`${env.apiBase}/v1/checkout`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({
      product_id: PLAN_PRODUCT[plan],
      email,
      first_name: first,
      last_name: last,
      phone: { number: phone, country_code: "CI" },
      redirect_url: `${env.origin}/?paiement=retour&tx=${tx}`,
      custom_metadata: { tx, device: input.device, plan },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    message?: string;
    data?: { step?: string; purchase?: { id?: string; customer?: { id?: string } }; payment?: { checkout_url?: string | null } };
  };
  if (!res.ok) {
    const msg = String(body.message ?? "").toLowerCase();
    if (msg.includes("phone")) return fail(400, "phone", "Ce numéro n'est pas accepté par le service de paiement. Vérifie-le.");
    if (res.status === 429) return fail(429, "busy", "Trop de demandes en même temps. Réessaie dans une minute.");
    return fail(502, "upstream", "Le service de paiement ne répond pas. Réessaie dans un instant.");
  }
  const d = body.data;
  const url = d?.payment?.checkout_url;
  const saleId = d?.purchase?.id;
  const customerId = d?.purchase?.customer?.id;
  if (d?.step !== "payment" || !url || !saleId || !customerId) return fail(502, "upstream", "Paiement impossible à ouvrir. Réessaie.");

  await kv.set(tx, { tx, plan, device: input.device, saleId, customerId, created: Date.now(), status: "pending" });
  return { status: 200, body: { ok: true, tx, url } };
}

/* ---------------- Vérifier puis activer ---------------- */

type VerifyBody =
  | { status: "pending" }
  | { status: "refused" }
  | { status: "paid"; plan: LicPlan; until: number | null; key: string };

interface ChariowLicenseListItem {
  status?: string;
  customer?: { id?: string };
  product?: { id?: string };
  license?: { key?: string };
  created_at?: string;
}

export async function verifyCheckout(
  env: CheckoutEnv,
  kv: CheckoutKV,
  licKv: LicKV,
  fetchFn: LicFetch,
  input: { tx?: unknown; device?: unknown },
): Promise<Res<VerifyBody>> {
  if (!checkoutEnabled(env)) return fail(503, "disabled", "Vérification indisponible");
  if (typeof input.tx !== "string" || !/^[a-z0-9]{6,40}$/.test(input.tx)) return fail(404, "tx", "Paiement introuvable");
  const rec = (await kv.get(input.tx)) as CheckoutRecord | null;
  if (!rec) return fail(404, "tx", "Paiement introuvable");
  if (rec.device !== input.device) return fail(403, "device", "Ce paiement a été lancé depuis un autre téléphone");
  if (rec.status === "paid" && rec.key) return { status: 200, body: { status: "paid", plan: rec.plan, until: rec.until ?? null, key: rec.key } };
  // Un refus n'est jamais définitif : Chariow peut rouvrir une vente abandonnée si le paiement est confirmé tard

  // 1. La vente est-elle payée ?
  const s = await fetchFn(`${env.apiBase}/v1/sales/${encodeURIComponent(rec.saleId)}`, { method: "GET", headers: headers(env) });
  if (!s.ok) return fail(502, "upstream", "Le service de paiement ne répond pas. On réessaiera.");
  const sale = ((await s.json().catch(() => ({}))) as { data?: { status?: string } }).data ?? {};
  const st = sale.status ?? "";
  if (st === "failed" || st === "abandoned") return { status: 200, body: { status: "refused" } };
  if (st !== "completed" && st !== "settled") return { status: 200, body: { status: "pending" } };

  // 2. Retrouver la licence générée pour ce client et ce produit, après le lancement du paiement.
  //    Liste triée de la plus récente à la plus ancienne : on suit les pages jusqu'à dépasser la date du paiement.
  const product = PLAN_PRODUCT[rec.plan];
  const since = rec.created - 5 * 60_000;
  const candidates: ChariowLicenseListItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page++) {
    const q = `product_id=${product}&per_page=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const l = await fetchFn(`${env.apiBase}/v1/licenses?${q}`, { method: "GET", headers: headers(env) });
    if (!l.ok) return fail(502, "upstream", "Le service de paiement ne répond pas. On réessaiera.");
    const b = (await l.json().catch(() => ({}))) as { data?: ChariowLicenseListItem[]; pagination?: { next_cursor?: string | null } };
    const items = b.data ?? [];
    candidates.push(...items);
    const oldest = items.length ? Date.parse(items[items.length - 1].created_at ?? "") : NaN;
    cursor = b.pagination?.next_cursor ?? null;
    if (!cursor || (Number.isFinite(oldest) && oldest < since)) break;
  }
  const mine = candidates
    .filter((x) => x.customer?.id === rec.customerId && x.product?.id === product && x.license?.key)
    .filter((x) => !x.created_at || Date.parse(x.created_at) >= since)
    .sort((a, b) => Date.parse(a.created_at ?? "0") - Date.parse(b.created_at ?? "0"));
  // Même client, plusieurs paiements : chaque licence n'est attribuée qu'à un seul paiement
  let key: string | undefined;
  for (const x of mine) {
    const k = x.license!.key!;
    const owner = await kv.get(`claim:${k}`);
    if (!owner || owner === rec.tx) {
      key = k;
      break;
    }
  }
  if (!key) return { status: 200, body: { status: "pending" } }; // licence pas encore générée
  await kv.set(`claim:${key}`, rec.tx);

  // 3. Activer sur cet appareil (même logique que « J'ai une clé »)
  const licEnv: LicEnv = { apiKey: env.apiKey, apiBase: env.apiBase };
  const a = await activate(licEnv, licKv, fetchFn, { key, device: rec.device });
  if (a.status !== 200 || !a.body.ok) return fail(a.status, "activation", "Paiement reçu, activation en cours. Réessaie dans un instant.");
  await kv.set(rec.tx, { ...rec, status: "paid", key, until: a.body.until });
  return { status: 200, body: { status: "paid", plan: a.body.plan, until: a.body.until, key } };
}
