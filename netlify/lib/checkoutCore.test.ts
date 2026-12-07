import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { initCheckout, rateLimited, verifyCheckout, PLAN_PRODUCT, type CheckoutEnv, type CheckoutRecord } from "./checkoutCore";
import type { LicFetch, LicKV, LicRecord } from "./licenseCore";

const DEVICE = "abcdef123456abcdef12";
const env: CheckoutEnv = { apiKey: "sk_test", apiBase: "https://api.chariow.test", fallbackEmail: "patron@gmail.com", origin: "https://ivory-caisse.pages.dev" };

// Les licences factices sont datées du 6/12/2026 : on fige l'horloge juste avant,
// sinon le filtre « licence créée après le paiement » les écarte dès le lendemain.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-06T10:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

function memKV<T>() {
  const m = new Map<string, T>();
  return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: T) => void m.set(k, v) };
}

/** Faux Chariow : enregistre les appels, répond selon un scénario. */
function fakeChariow(opts: { saleStatus?: string; licenses?: unknown[]; checkoutStatus?: number; pageSize?: number } = {}) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  let saleStatus = opts.saleStatus ?? "awaiting_payment";
  const fetchFn: LicFetch = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method, body });
    const ok = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data });
    if (url.endsWith("/v1/checkout")) {
      if (opts.checkoutStatus && opts.checkoutStatus >= 400) return ok({ message: "Invalid phone number." }, opts.checkoutStatus);
      return ok({ data: { step: "payment", purchase: { id: "SALE_1", customer: { id: "cus_1" }, created_at: "2026-12-06T10:00:00Z" }, payment: { checkout_url: "https://pay.chariow.test/x" } } });
    }
    if (url.includes("/v1/sales/SALE_1")) return ok({ data: { id: "SALE_1", status: saleStatus, customer: { id: "cus_1" }, completed_at: "2026-12-06T10:01:00Z" } });
    if (url.includes("/v1/licenses?")) {
      const all = (opts.licenses ?? []) as unknown[];
      const size = opts.pageSize ?? 50;
      const cur = Number(new URL(url).searchParams.get("cursor") ?? "0");
      const next = cur + size < all.length ? String(cur + size) : null;
      return ok({ data: all.slice(cur, cur + size), pagination: { next_cursor: next } });
    }
    if (url.match(/\/v1\/licenses\/[^/]+$/)) return ok({ data: { status: "pending_activation", product: { id: PLAN_PRODUCT.pro }, is_active: false, is_expired: false, expires_at: null } });
    if (url.endsWith("/activate")) return ok({ data: { status: "active", product: { id: PLAN_PRODUCT.pro }, is_active: true, expires_at: "2027-01-06T10:01:00Z", activations: { remaining: 1 } } });
    return ok({}, 404);
  };
  return { calls, fetchFn, setSale: (s: string) => (saleStatus = s) };
}

const lic = (key: string, customer = "cus_1", created = "2026-12-06T10:01:30Z", product = PLAN_PRODUCT.pro) => ({
  status: "pending_activation", customer: { id: customer }, product: { id: product }, license: { key }, created_at: created,
});

describe("lancer le paiement", () => {
  test("crée la vente Chariow du bon produit, avec retour vers l'app", async () => {
    const kv = memKV<CheckoutRecord>();
    const c = fakeChariow();
    const r = await initCheckout(env, kv, c.fetchFn, { plan: "pro", device: DEVICE, name: "Awa Koné", phone: "07 59 26 09 53" });
    expect(r.status).toBe(200);
    if (r.status !== 200) return;
    expect(r.body.url).toBe("https://pay.chariow.test/x");
    const sent = c.calls[0].body as Record<string, any>;
    expect(sent.product_id).toBe(PLAN_PRODUCT.pro);
    expect(sent.phone).toEqual({ number: "0759260953", country_code: "CI" });
    expect(sent.first_name).toBe("Awa");
    expect(sent.last_name).toBe("Koné");
    expect(sent.redirect_url).toBe(`https://ivory-caisse.pages.dev/?paiement=retour&tx=${r.body.tx}`);
    expect(sent.custom_metadata).toEqual({ tx: r.body.tx, device: DEVICE, plan: "pro" });
    expect(kv.m.get(r.body.tx)).toMatchObject({ saleId: "SALE_1", customerId: "cus_1", device: DEVICE, plan: "pro", status: "pending" });
  });

  test("sans e-mail : adresse de secours propre à CE paiement (un client Chariow par paiement)", async () => {
    const c = fakeChariow();
    const r = await initCheckout(env, memKV(), c.fetchFn, { plan: "year", device: DEVICE, name: "Bernard", phone: "+225 0102030405" });
    const sent = c.calls[0].body as Record<string, any>;
    if (r.status !== 200) throw new Error("init");
    expect(sent.email).toBe(`patron+${r.body.tx}@gmail.com`);
    expect(sent.phone.number).toBe("0102030405");
    expect(sent.last_name).toBe("Client");
    expect(sent.product_id).toBe(PLAN_PRODUCT.year);
  });

  test("avec e-mail du commerçant : utilisé tel quel", async () => {
    const c = fakeChariow();
    await initCheckout(env, memKV(), c.fetchFn, { plan: "pro", device: DEVICE, name: "Awa", phone: "0759260953", email: " Awa@Mail.ci " });
    expect((c.calls[0].body as Record<string, any>).email).toBe("awa@mail.ci");
  });

  test("entrées invalides refusées sans appeler Chariow", async () => {
    const c = fakeChariow();
    for (const bad of [
      { plan: "life", device: DEVICE, name: "A", phone: "0759260953" },
      { plan: "toString", device: DEVICE, name: "A", phone: "0759260953" },
      { plan: "pro", device: "x", name: "A", phone: "0759260953" },
      { plan: "pro", device: DEVICE, name: "A", phone: "123" },
      { plan: "pro", device: DEVICE, name: "A", phone: "0759260953", email: "pas-un-mail" },
    ]) {
      const r = await initCheckout(env, memKV(), c.fetchFn, bad);
      expect(r.status).toBe(400);
    }
    expect(c.calls).toHaveLength(0);
  });

  test("Chariow refuse (numéro invalide) : message clair", async () => {
    const r = await initCheckout(env, memKV(), fakeChariow({ checkoutStatus: 400 }).fetchFn, { plan: "pro", device: DEVICE, name: "A", phone: "0759260953" });
    expect(r.status).toBe(400);
    if (r.status === 400) expect(r.body.error).toMatch(/numéro/i);
  });

  test("paiement désactivé sans clé API", async () => {
    const r = await initCheckout({ ...env, apiKey: undefined }, memKV(), fakeChariow().fetchFn, { plan: "pro", device: DEVICE, name: "A", phone: "0759260953" });
    expect(r.status).toBe(503);
  });
});

describe("vérifier et activer", () => {
  async function started(c = fakeChariow()) {
    const kv = memKV<CheckoutRecord>();
    const lkv = memKV<LicRecord>() as unknown as LicKV & { m: Map<string, LicRecord> };
    const r = await initCheckout(env, kv, c.fetchFn, { plan: "pro", device: DEVICE, name: "Awa", phone: "0759260953" });
    if (r.status !== 200) throw new Error("init");
    return { kv, lkv, tx: r.body.tx, c };
  }

  test("vente pas encore payée : en attente", async () => {
    const s = await started();
    const r = await verifyCheckout(env, s.kv, s.lkv, s.c.fetchFn, { tx: s.tx, device: DEVICE });
    expect(r.body).toEqual({ status: "pending" });
  });

  test("vente abandonnée ou échouée : refusée", async () => {
    const s = await started(fakeChariow({ saleStatus: "failed" }));
    expect((await verifyCheckout(env, s.kv, s.lkv, s.c.fetchFn, { tx: s.tx, device: DEVICE })).body).toEqual({ status: "refused" });
  });

  test("payée : la licence du même client est trouvée et activée, sans clé à copier", async () => {
    const c = fakeChariow({ saleStatus: "completed", licenses: [lic("OTHER-KEY-1", "cus_2"), lic("ABCD-1234-EFGH"), lic("OLD-KEY-0001", "cus_1", "2026-11-01T00:00:00Z")] });
    const s = await started(c);
    const r = await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE });
    expect(r.body).toEqual({ status: "paid", plan: "pro", until: Date.parse("2027-01-06T10:01:00Z"), key: "ABCD-1234-EFGH" });
    expect(c.calls.some((x) => x.url.endsWith("/licenses/ABCD-1234-EFGH/activate"))).toBe(true);
  });

  test("payée mais licence pas encore générée : en attente (on réessaie)", async () => {
    const s = await started(fakeChariow({ saleStatus: "settled", licenses: [] }));
    expect((await verifyCheckout(env, s.kv, s.lkv, s.c.fetchFn, { tx: s.tx, device: DEVICE })).body).toEqual({ status: "pending" });
  });

  test("déjà payée : même résultat sans rappeler Chariow (idempotent)", async () => {
    const c = fakeChariow({ saleStatus: "completed", licenses: [lic("ABCD-1234-EFGH")] });
    const s = await started(c);
    const a = await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE });
    const n = c.calls.length;
    const b = await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE });
    expect(b).toEqual(a);
    expect(c.calls.length).toBe(n);
  });

  test("licence au-delà de la 1re page : trouvée en suivant les pages", async () => {
    const many = [
      ...Array.from({ length: 7 }, (_, i) => lic(`NEWER-${i}-XXXXX`, `cus_x${i}`, "2026-12-06T10:05:00Z")),
      lic("MINE-1234-ABCD", "cus_1", "2026-12-06T10:01:30Z"),
      lic("OLD-0000-0000", "cus_9", "2026-11-01T00:00:00Z"),
    ];
    const c = fakeChariow({ saleStatus: "completed", licenses: many, pageSize: 3 });
    const s = await started(c);
    const r = await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE });
    expect(r.body).toMatchObject({ status: "paid", key: "MINE-1234-ABCD" });
  });

  test("même client, deux paiements : chacun reçoit sa propre licence", async () => {
    const c = fakeChariow({ saleStatus: "completed", licenses: [lic("SECOND-KEY-0002", "cus_1", "2026-12-06T10:03:00Z"), lic("FIRST-KEY-00001", "cus_1", "2026-12-06T10:01:30Z")] });
    const kv = memKV<CheckoutRecord>();
    const lkv = memKV<LicRecord>() as unknown as LicKV;
    const a = await initCheckout(env, kv, c.fetchFn, { plan: "pro", device: DEVICE, name: "Awa", phone: "0759260953", email: "awa@mail.ci" });
    const b = await initCheckout(env, kv, c.fetchFn, { plan: "pro", device: DEVICE, name: "Awa", phone: "0759260953", email: "awa@mail.ci" });
    if (a.status !== 200 || b.status !== 200) throw new Error("init");
    const ra = await verifyCheckout(env, kv, lkv, c.fetchFn, { tx: a.body.tx, device: DEVICE });
    const rb = await verifyCheckout(env, kv, lkv, c.fetchFn, { tx: b.body.tx, device: DEVICE });
    const keys = [ra.body, rb.body].map((x) => (x as { key: string }).key).sort();
    expect(keys).toEqual(["FIRST-KEY-00001", "SECOND-KEY-0002"]);
  });

  test("vente marquée abandonnée puis payée plus tard : on revérifie, pas de refus définitif", async () => {
    const c = fakeChariow({ saleStatus: "abandoned", licenses: [lic("ABCD-1234-EFGH")] });
    const s = await started(c);
    expect((await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE })).body).toEqual({ status: "refused" });
    c.setSale("completed");
    expect((await verifyCheckout(env, s.kv, s.lkv, c.fetchFn, { tx: s.tx, device: DEVICE })).body).toMatchObject({ status: "paid" });
  });

  test("un autre appareil ne peut pas récupérer le paiement", async () => {
    const s = await started(fakeChariow({ saleStatus: "completed", licenses: [lic("ABCD-1234-EFGH")] }));
    const r = await verifyCheckout(env, s.kv, s.lkv, s.c.fetchFn, { tx: s.tx, device: "zzzzzz999999zzzzzz99" });
    expect(r.status).toBe(403);
  });

  test("transaction inconnue : 404", async () => {
    const s = await started();
    expect((await verifyCheckout(env, s.kv, s.lkv, s.c.fetchFn, { tx: "inconnu", device: DEVICE })).status).toBe(404);
  });
});

describe("limite de demandes de paiement", () => {
  test("au-delà de 8 demandes par heure pour une même adresse : refus", async () => {
    const kv = memKV<number>();
    const now = Date.parse("2026-12-06T10:00:00Z");
    for (let i = 0; i < 8; i++) expect(await rateLimited(kv, "ip:1.2.3.4", 8, now)).toBe(false);
    expect(await rateLimited(kv, "ip:1.2.3.4", 8, now)).toBe(true);
    expect(await rateLimited(kv, "ip:5.6.7.8", 8, now)).toBe(false);
    expect(await rateLimited(kv, "ip:1.2.3.4", 8, now + 3600_000)).toBe(false);
  });
});
