import { activate, licEnabled, recheck, type LicEnv, type LicKV, type LicRecord } from "../../../netlify/lib/licenseCore.ts";
import { CORS, json, type Ctx } from "../../_lib.ts";
import { tooMany } from "../../_limit.ts";

/**
 * Licences Chariow (Cloudflare) — mêmes routes que la version Netlify :
 *   GET  /api/license/status · POST /api/license/activate · POST /api/license/recheck
 * Variable secrète : CHARIOW_API_KEY. Stockage : KV « IVORY_KV », préfixe lic/.
 */
export const onRequest = async ({ request, env }: Ctx) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const route = new URL(request.url).pathname.replace(/^\/api\/license\/?/, "");
  const E: LicEnv = { apiKey: env.CHARIOW_API_KEY || undefined, apiBase: env.CHARIOW_API_BASE || "https://api.chariow.com" };
  const kv: LicKV = {
    get: async (k) => ((await env.IVORY_KV.get(`lic/${k}`, "json")) as LicRecord | null) ?? null,
    set: async (k, v) => env.IVORY_KV.put(`lic/${k}`, JSON.stringify(v)),
  };
  try {
    if (route === "status" && request.method === "GET") return json(200, { enabled: licEnabled(E) });
    if ((route === "activate" || route === "recheck") && request.method === "POST") {
      if (await tooMany("licence", request, 60)) return json(429, { ok: false, code: "busy", error: "Trop de tentatives. Réessaie dans une heure ou écris-nous sur WhatsApp." });
      const b = (await request.json().catch(() => ({}))) as { key?: unknown; device?: unknown };
      const r = route === "activate" ? await activate(E, kv, fetch, b) : await recheck(E, kv, fetch, b);
      return json(r.status, r.body);
    }
    return json(404, { ok: false, error: "Route inconnue" });
  } catch (e) {
    console.error("license error", e);
    return json(500, { ok: false, error: "Erreur serveur licence", code: "server" });
  }
};
