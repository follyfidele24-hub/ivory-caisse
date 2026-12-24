import { describe, expect, test } from "vitest";
import { buildBackup, readBackup } from "./backup";
import type { Profile } from "./store";

const profile = { name: "Awa", shop: "Chez Awa", plan: "pro", created: 1, pin: "4821", recovery: "ABCD-EFGH", licenseKey: "KEY-12345", lastPaymentTx: "ictx" } as Profile;
const file = (o: unknown) => new File([JSON.stringify(o)], "s.json");
const base = { txns: [{ id: "t", type: "sale", amount: 100, category: "Vente", note: "", ts: 1 }], debts: [], products: [], sellers: [] };

describe("fichier de sauvegarde", () => {
  test("aucun secret dans le fichier envoyé sur WhatsApp", () => {
    const s = JSON.stringify(buildBackup({ profile, ...base } as never));
    for (const secret of ["4821", "ABCD-EFGH", "KEY-12345", "ictx"]) expect(s).not.toContain(secret);
    expect(s).toContain("Chez Awa");
  });
  test("sauvegarde saine : relue à l'identique, ancien format sans articles accepté", async () => {
    expect((await readBackup(file(base))).txns).toEqual(base.txns);
    expect((await readBackup(file({ txns: base.txns, debts: [] }))).products).toEqual([]);
  });
  test("ancien fichier incomplet : complété, jamais refusé", async () => {
    const r = await readBackup(file({ ...base, debts: [{ id: "d", name: "Awa", entries: [{ id: "e", amount: 500, ts: 1 }] }], products: [{ id: "p", name: "Riz", price: 4500 }] }));
    expect(r.debts[0]).toMatchObject({ phone: "", payments: [], created: 0 });
    expect(r.products[0]).toMatchObject({ cost: 0, stock: 0, alert: 0 });
  });
  test("crédit ou article abîmé : refusé avec un message clair au lieu de casser la caisse", async () => {
    await expect(readBackup(file({ ...base, debts: [{ id: "d", name: "X", entries: [{ id: "e", amount: "mille", ts: 1 }] }] }))).rejects.toThrow(/crédits/);
    await expect(readBackup(file({ ...base, products: [{ id: "p" }] }))).rejects.toThrow(/articles/);
  });
});
