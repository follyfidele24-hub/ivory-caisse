import { CORS, json, type Ctx } from "../../_lib.ts";
import { overLimit, tooMany } from "../../_limit.ts";

/**
 * Statistiques anonymes (Cloudflare) — mêmes routes que la version Netlify :
 *   POST /api/stats/ping · GET /api/stats/summary (en-tête x-admin-key)
 * Stockage : KV « IVORY_KV », préfixe stats/dev/.
 */

/* Empreinte de secours. Préférer la variable secrète STATS_ADMIN_HASH : une empreinte visible dans un
   dépôt public permet d'essayer des codes hors ligne, sans limite. */
const ADMIN_HASH = "3e184d04f913cb5e88aa644fd0eaadf60c293e8ef46576af197eb57d91d17ac6";

type Trial = "none" | "active" | "ended";
type Plan = "free" | "pro" | "shop" | "year" | "life";
interface Device {
  first: number;
  last: number;
  v: string;
  plan: Plan;
  trial: Trial;
  native: boolean;
  /** jours (AAAA-MM-JJ) où l'app a été ouverte, 60 derniers au plus */
  days: string[];
  /** a déjà eu un essai terminé ou en cours */
  hadTrial: boolean;
}

const ID_RE = /^[a-f0-9-]{36}$/;
const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const PLANS: Plan[] = ["free", "pro", "shop", "year", "life"];
const TRIALS: Trial[] = ["none", "active", "ended"];
const DAY = 86_400_000;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const onRequest = async ({ request: req, env }: Ctx) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const store = env.IVORY_KV;

  if (url.pathname.endsWith("/ping") && req.method === "POST") {
    if (await tooMany("ping", req, 120)) return new Response(null, { status: 204, headers: CORS });
    let b: Record<string, unknown>;
    try {
      b = await req.json();
    } catch {
      return json(422, { ok: false });
    }
    const id = String(b.id ?? "");
    const plan = String(b.plan ?? "") as Plan;
    const trial = String(b.trial ?? "") as Trial;
    if (!ID_RE.test(id) || !PLANS.includes(plan) || !TRIALS.includes(trial)) return json(422, { ok: false });
    const v = VERSION_RE.test(String(b.v)) ? String(b.v) : "";
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const key = `dev/${id}`;
    const old = ((await store.get(`stats/${key}`, "json")) as Device | null) ?? null;
    /* Une écriture par jour et par téléphone suffit : le quota KV gratuit sert aussi aux paiements */
    if (old && old.days.includes(today) && old.v === v && old.plan === plan && old.trial === trial) return new Response(null, { status: 204, headers: CORS });
    const days = old ? (old.days.includes(today) ? old.days : [...old.days, today].slice(-60)) : [today];
    const rec: Device = {
      first: old?.first ?? now,
      last: now,
      v,
      plan,
      trial,
      native: Boolean(b.native),
      days,
      hadTrial: Boolean(old?.hadTrial) || trial !== "none",
    };
    await store.put(`stats/${key}`, JSON.stringify(rec));
    return new Response(null, { status: 204, headers: CORS });
  }

  if (url.pathname.endsWith("/summary") && req.method === "GET") {
    if (await overLimit("admin", req, 10)) return json(429, { ok: false, error: "Trop d'essais. Réessaie dans une heure." });
    const given = req.headers.get("x-admin-key") ?? "";
    if (!given || (await sha256(given.trim().toUpperCase())) !== (env.STATS_ADMIN_HASH || ADMIN_HASH)) {
      await tooMany("admin", req, 10);
      return json(401, { ok: false, error: "Code administrateur incorrect" });
    }
    const names: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.list({ prefix: "stats/dev/", cursor });
      names.push(...page.keys.map((x) => x.name));
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    /* Les identifiants de test (00000000-…) ne sont jamais comptés */
    const keys = names.filter((k) => !k.startsWith("stats/dev/00000000-"));
    const recs = (await Promise.all(keys.map((k) => store.get(k, "json")))).filter(Boolean) as Device[];
    const now = Date.now();
    const paid = (d: Device) => d.plan !== "free";
    const s = {
      ok: true,
      at: now,
      installs: recs.length,
      new7: recs.filter((d) => now - d.first < 7 * DAY).length,
      active1: recs.filter((d) => now - d.last < DAY).length,
      active7: recs.filter((d) => now - d.last < 7 * DAY).length,
      active30: recs.filter((d) => now - d.last < 30 * DAY).length,
      android: recs.filter((d) => d.native).length,
      trialActive: recs.filter((d) => d.trial === "active" && now - d.last < 8 * DAY).length,
      trialEndedFree: recs.filter((d) => d.trial === "ended" && !paid(d)).length,
      premium: recs.filter(paid).length,
      byPlan: Object.fromEntries(PLANS.map((p) => [p, recs.filter((d) => d.plan === p).length])),
      /* parmi ceux qui sont arrivés au bout de l'essai, combien paient */
      conversion: (() => {
        const done = recs.filter((d) => d.hadTrial && (d.trial === "ended" || paid(d)));
        return done.length ? Math.round((done.filter(paid).length / done.length) * 1000) / 10 : null;
      })(),
      /* rétention : ouvert au moins 3 jours différents */
      engaged: recs.filter((d) => d.days.length >= 3).length,
      versions: recs.reduce<Record<string, number>>((m, d) => ((m[d.v || "?"] = (m[d.v || "?"] ?? 0) + 1), m), {}),
      /* installations par jour, 14 derniers jours */
      daily: Array.from({ length: 14 }, (_, i) => {
        const day = new Date(now - (13 - i) * DAY).toISOString().slice(0, 10);
        return { day, installs: recs.filter((d) => new Date(d.first).toISOString().slice(0, 10) === day).length, active: recs.filter((d) => d.days.includes(day)).length };
      }),
    };
    return json(200, s);
  }

  return json(404, { ok: false, error: "Route inconnue" });
};

