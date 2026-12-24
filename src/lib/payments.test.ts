import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { getPending, payHistory, recheckLicense, revokesPremium, startPayment } from "./payments";

const realFetch = globalThis.fetch;
const answer = (status: number, body: unknown) => void (globalThis.fetch = (async () => new Response(JSON.stringify(body), { status })) as typeof fetch);

beforeEach(() => {
  const m = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  g.window = { location: { href: "", assign: () => undefined } };
});
afterEach(() => void (globalThis.fetch = realFetch));

describe("contrôle quotidien du Premium", () => {
  test("limite atteinte ou panne : le client garde son Premium", async () => {
    for (const status of [429, 500, 503]) {
      answer(status, { ok: false, code: "busy", error: "x" });
      expect(revokesPremium(await recheckLicense("CLE"))).toBe(false);
    }
  });
  test("licence révoquée ou expirée : Premium retiré", async () => {
    for (const code of ["revoked", "expired", "unknown", "product"]) {
      answer(400, { ok: false, code, error: "x" });
      expect(revokesPremium(await recheckLicense("CLE"))).toBe(true);
    }
  });
});

describe("deux essais de paiement", () => {
  test("le premier reste vérifiable s'il aboutit plus tard", async () => {
    answer(200, { ok: true, tx: "tx-1", url: "https://x.dev/1" });
    await startPayment("pro", "Koffi", "0700000000");
    answer(200, { ok: true, tx: "tx-2", url: "https://x.dev/2" });
    await startPayment("pro", "Koffi", "0700000000");
    expect(getPending()?.tx).toBe("tx-2");
    expect(payHistory().map((p) => p.tx)).toContain("tx-1");
  });
});
