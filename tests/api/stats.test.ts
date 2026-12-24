import { beforeEach, describe, expect, test } from "vitest";
import { onRequest } from "../../functions/api/stats/[[path]].ts";

let kv: Map<string, string>;
let writes: number;
const env = () => ({
  IVORY_KV: {
    get: async (k: string) => JSON.parse(kv.get(k) ?? "null"),
    put: async (k: string, v: string) => void (writes++, kv.set(k, v)),
    list: async () => ({ keys: [...kv.keys()].map((name) => ({ name })), list_complete: true }),
  },
  STATS_ADMIN_HASH: "a".repeat(64),
});
beforeEach(() => {
  kv = new Map();
  writes = 0;
  const m = new Map<string, string>();
  (globalThis as Record<string, unknown>).caches = {
    default: {
      match: async (r: Request) => (m.has(r.url) ? new Response(m.get(r.url)) : undefined),
      put: async (r: Request, s: Response) => void m.set(r.url, await s.text()),
    },
  };
});
let ip = "";
let n = 0;
beforeEach(() => void (ip = `10.0.0.${++n}`));
const ping = (over = {}) =>
  onRequest({
    request: new Request("https://x.dev/api/stats/ping", { method: "POST", headers: { "CF-Connecting-IP": ip }, body: JSON.stringify({ id: "1f0e8a3c-0000-4000-8000-000000000001", v: "2.13.2", plan: "free", trial: "none", ...over }) }),
    env: env(),
  });
const summary = () => onRequest({ request: new Request("https://x.dev/api/stats/summary", { headers: { "x-admin-key": "FAUX", "CF-Connecting-IP": ip } }), env: env() });

describe("compteur", () => {
  test("du code glissé dans le numéro de version n'est jamais enregistré", async () => {
    await ping({ v: "<script>/*" });
    expect([...kv.values()].join()).not.toContain("<");
  });
  test("plusieurs signaux le même jour : une seule écriture", async () => {
    await ping();
    await ping();
    await ping();
    expect(writes).toBe(1);
    await ping({ plan: "pro" });
    expect(writes).toBe(2);
  });
  test("code administrateur : bloqué après 10 erreurs", async () => {
    for (let i = 0; i < 10; i++) expect((await summary()).status).toBe(401);
    expect((await summary()).status).toBe(429);
  });
  test("inondation depuis une adresse : 30 écritures au plus par heure", async () => {
    for (let i = 0; i < 200; i++) await ping({ id: `1f0e8a3c-0000-4000-8000-${String(i).padStart(12, "0")}` });
    expect(writes).toBe(30);
  });
});
