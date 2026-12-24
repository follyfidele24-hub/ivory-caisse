import { checkoutEnabled, initCheckout, rateLimited, verifyCheckout, type CheckoutEnv, type CheckoutKV } from "../../../netlify/lib/checkoutCore.ts";
import type { LicKV, LicRecord } from "../../../netlify/lib/licenseCore.ts";
import { CORS, json, type Ctx } from "../../_lib.ts";
import { tooMany } from "../../_limit.ts";

/**
 * Paiement Premium intégré (Checkout Chariow) — Cloudflare Pages Functions :
 *   GET  /api/pay/status · POST /api/pay/init · POST /api/pay/verify
 * Secrets : CHARIOW_API_KEY (droits checkout.write, sales.read, licenses.read/write),
 *           CHECKOUT_FALLBACK_EMAIL (adresse du vendeur pour les clients sans e-mail).
 * Stockage : KV « IVORY_KV », préfixes pay/ (transactions) et lic/ (licences).
 */
export const onRequest = async ({ request, env }: Ctx) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const route = new URL(request.url).pathname.replace(/^\/api\/pay\/?/, "");
  const E: CheckoutEnv = {
    apiKey: env.CHARIOW_API_KEY || undefined,
    apiBase: env.CHARIOW_API_BASE || "https://api.chariow.com",
    fallbackEmail: env.CHECKOUT_FALLBACK_EMAIL || undefined,
    origin: env.PUBLIC_ORIGIN || "https://ivory-caisse.pages.dev",
  };
  const kv: CheckoutKV = {
    get: async (k) => (await env.IVORY_KV.get(`pay/${k}`, "json")) ?? null,
    set: async (k, v) => env.IVORY_KV.put(`pay/${k}`, JSON.stringify(v)),
  };
  const licKv: LicKV = {
    get: async (k) => ((await env.IVORY_KV.get(`lic/${k}`, "json")) as LicRecord | null) ?? null,
    set: async (k, v) => env.IVORY_KV.put(`lic/${k}`, JSON.stringify(v)),
  };
  try {
    if (route === "status" && request.method === "GET") return json(200, { enabled: checkoutEnabled(E) });
    if ((route === "init" || route === "verify") && request.method === "POST") {
      const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      if (route === "init") {
        // Chaque demande crée une vente Chariow : 8 par heure et par téléphone, 30 par adresse IP
        // (au marché, beaucoup de clients d'un même opérateur sortent par la même adresse).
        const ip = request.headers.get("CF-Connecting-IP") ?? "inconnue";
        if ((await tooMany("pay", request, 30)) || (await rateLimited(kv, `ip:${ip}`, 30)) || (await rateLimited(kv, `dev:${String(b.device ?? "")}`, 8)))
          return json(429, { ok: false, code: "busy", error: "Trop de tentatives de paiement. Réessaie dans une heure ou écris-nous sur WhatsApp." });
      }
      else if (await tooMany("verify", request, 600)) return json(429, { ok: false, code: "busy", error: "Trop de vérifications. Réessaie dans une heure." });
      const r = route === "init" ? await initCheckout(E, kv, fetch, b) : await verifyCheckout(E, kv, licKv, fetch, b);
      return json(r.status, r.body);
    }
    return json(404, { ok: false, error: "Route inconnue" });
  } catch (e) {
    console.error("pay error", e);
    return json(500, { ok: false, error: "Erreur serveur paiement", code: "server" });
  }
};
