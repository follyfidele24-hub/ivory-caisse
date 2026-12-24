import { describe, expect, test } from "vitest";
import { DEFAULT_RULES, type Debt, type Product, type Txn } from "../store";
import { applyRemote, applyStock, compactOutbox, diffState, itemKey, stockTotals, type Item, type SyncSlice } from "./engine";

const base = (): SyncSlice => ({
  txns: [], products: [], debts: [], journal: [], closures: [], staff: [], rules: DEFAULT_RULES, sellers: [],
});
const sale = (id: string, amount: number, ts = 1000): Txn => ({ id, type: "sale", amount, category: "Vente", note: "", ts });
const product = (id: string, stock: number, price = 5000): Product => ({ id, name: "Chemise", price, cost: 3000, stock, alert: 1, ts: 1 });
const debt = (id: string): Debt => ({ id, name: "Kouassi", phone: "0700000000", dir: "credit", entries: [], payments: [], created: 1 });

/**
 * Simule Firestore (dernière écriture reçue = valeur actuelle du document) et des téléphones.
 * Chaque téléphone : état local + file d'envoi ; le serveur renvoie l'état actuel des documents changés.
 */
function world() {
  const server = new Map<string, Item>();
  let seq = 0;
  function phone(start: SyncSlice) {
    let state = start;
    let outbox: Item[] = [];
    let orphans: Item[] = [];
    const known = new Map<string, Item>(); // documents vus (cache Firestore)
    const refresh = (changed: Item[]) => {
      for (const i of changed) known.set(itemKey(i), i);
      const pending = new Set(outbox.map(itemKey));
      const r = applyRemote(state, changed.filter((i) => i.kind !== "stock"), pending, orphans);
      orphans = r.orphans;
      const pendingStock = outbox.filter((i) => i.kind === "stock" && !known.has(itemKey(i)));
      state = { ...r.state, products: applyStock(r.state.products, stockTotals(known.values()), pendingStock) };
    };
    return {
      get state() { return state; },
      get outbox() { return outbox; },
      local(fn: (s: SyncSlice) => SyncSlice, now = 100) {
        const next = fn(state);
        outbox = [...outbox, ...diffState(state, next, now, "u", `seed${seq++}`)];
        state = next;
      },
      /** Envoi au serveur (retour du réseau) */
      flush() {
        for (const i of outbox) server.set(itemKey(i), i);
        outbox = [];
      },
      /** Réception de l'état actuel des documents (instantané Firestore) */
      receive(keys?: string[]) {
        const changed = [...server.entries()].filter(([k]) => !keys || keys.includes(k)).map(([, v]) => v);
        refresh(changed);
      },
    };
  }
  return { server, phone };
}

describe("diffState : changements locaux → éléments", () => {
  test("vente ajoutée, modifiée, supprimée", () => {
    expect(diffState(base(), { ...base(), txns: [sale("t1", 15000)] }, 50, "u1", "s")).toEqual([
      { kind: "txn", id: "t1", v: sale("t1", 15000), u: 50, by: "u1" },
    ]);
    const s = { ...base(), txns: [sale("t1", 15000)] };
    expect(diffState(s, base(), 60, "u1", "s")).toEqual([{ kind: "txn", id: "t1", v: null, u: 60, by: "u1", del: true }]);
    const m = diffState(s, { ...base(), txns: [{ ...sale("t1", 15000), review: "ok" }] }, 70, "u1", "s");
    expect((m[0].v as Txn).review).toBe("ok");
  });

  test("produit créé : fiche sans stock + variation du stock initial", () => {
    const items = diffState(base(), { ...base(), products: [product("p1", 5)] }, 10, "u1", "s");
    expect(items.find((i) => i.kind === "product")!.v).not.toHaveProperty("stock");
    expect(items.filter((i) => i.kind === "stock").map((i) => i.v)).toEqual([{ pid: "p1", d: 5 }]);
  });

  test("vente de 2 : seule la variation part", () => {
    const items = diffState({ ...base(), products: [product("p1", 5)] }, { ...base(), products: [product("p1", 3)] }, 20, "u1", "s");
    expect(items.map((i) => [i.kind, i.v])).toEqual([["stock", { pid: "p1", d: -2 }]]);
  });

  test("identifiants de variation déterministes (même graine = mêmes éléments, sûr en StrictMode)", () => {
    const a = { ...base(), products: [product("p1", 5)] };
    const b = { ...base(), products: [product("p1", 4)] };
    expect(diffState(a, b, 1, "u", "abcdefgh")).toEqual(diffState(a, b, 1, "u", "abcdefgh"));
    expect(diffState(a, b, 1, "u", "abcdefgh")[0].id).not.toBe(diffState(a, b, 1, "u", "zzzzzzzz")[0].id);
  });

  test("accès vendeur : le PIN ne part jamais, changer seulement le PIN n'envoie rien", () => {
    const items = diffState(base(), { ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] }, 1, "u", "s");
    expect(JSON.stringify(items)).not.toContain("4821");
    const a = { ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] };
    expect(diffState(a, { ...base(), staff: [{ name: "Awa", pin: "9374", active: true, created: 1 }] }, 1, "u", "s")).toEqual([]);
  });

  test("crédit : nouveau paiement → mouvement à ajout seul", () => {
    const d1 = { ...debt("d1"), payments: [{ id: "m1", amount: 2000, note: "", ts: 5 }] };
    const items = diffState({ ...base(), debts: [debt("d1")] }, { ...base(), debts: [d1] }, 9, "u", "s");
    expect(items.map((i) => [i.kind, i.id])).toEqual([["dmove", "d1~payments~m1"]]);
  });

  test("règles, journal, clôtures", () => {
    const j = { id: "j1", ts: 1, who: "Awa", staff: true, action: "sale" as const, text: "x" };
    const items = diffState(base(), { ...base(), journal: [j], rules: { ...DEFAULT_RULES, expenseCap: 1 } }, 1, "u", "s");
    expect(items.map((i) => i.kind).sort()).toEqual(["journal", "rules"]);
  });

  test("rien n'a changé → rien ne part", () => {
    const s = { ...base(), txns: [sale("t1", 1)], products: [product("p1", 3)] };
    expect(diffState(s, { ...s, txns: [...s.txns], products: [...s.products] }, 1, "u", "s")).toEqual([]);
  });
});

describe("fusion entre téléphones", () => {
  test("deux vendeuses vendent la dernière chemise hors ligne → -1 partout, ventes gardées", () => {
    const w = world();
    const owner = w.phone(base());
    owner.local((s) => ({ ...s, products: [product("p1", 1)] }));
    owner.flush();
    const awa = w.phone(base());
    const fatou = w.phone(base());
    awa.receive(); fatou.receive();
    expect(awa.state.products[0].stock).toBe(1);
    awa.local((s) => ({ ...s, products: [product("p1", 0)], txns: [sale("ta", 5000)] }));
    fatou.local((s) => ({ ...s, products: [product("p1", 0)], txns: [sale("tf", 5000)] }));
    awa.flush(); fatou.flush();
    for (const p of [owner, awa, fatou]) p.receive();
    for (const p of [owner, awa, fatou]) {
      expect(p.state.products[0].stock).toBe(-1);
      expect(p.state.txns.map((t) => t.id).sort()).toEqual(["ta", "tf"]);
    }
  });

  test("redémarrage : tout le cache revient, rien n'est appliqué deux fois", () => {
    const w = world();
    const owner = w.phone(base());
    owner.local((s) => ({ ...s, products: [product("p1", 5)] }));
    owner.local((s) => ({ ...s, products: [product("p1", 3)] }));
    owner.flush();
    owner.receive(); owner.receive(); owner.receive();
    expect(owner.state.products[0].stock).toBe(3);
  });

  test("instantanés qui arrivent l'un après l'autre : aucune donnée renvoyée à l'envers", () => {
    const w = world();
    const owner = w.phone(base());
    owner.local((s) => ({ ...s, debts: [debt("d1")] }));
    owner.local((s) => ({ ...s, debts: [{ ...debt("d1"), entries: [{ id: "m1", amount: 7000, note: "", ts: 2 }] }] }));
    owner.flush();
    const awa = w.phone(base());
    awa.receive([...w.server.keys()].slice(0, 1));
    awa.receive();
    expect(awa.outbox).toEqual([]);
    expect(awa.state.debts[0].entries.map((e) => e.amount)).toEqual([7000]);
  });

  test("vente pas encore envoyée : une ancienne valeur du serveur ne l'écrase pas", () => {
    const w = world();
    const owner = w.phone(base());
    owner.local((s) => ({ ...s, txns: [sale("t1", 1000)] }));
    owner.flush();
    owner.receive();
    owner.local((s) => ({ ...s, txns: [{ ...sale("t1", 1000), review: "ok" }] }));
    owner.receive(); // le serveur n'a pas encore la validation
    expect(owner.state.txns[0].review).toBe("ok");
  });

  test("vente supprimée à distance disparaît ; nouvelles ventes triées du plus récent au plus ancien", () => {
    const r = applyRemote({ ...base(), txns: [sale("t1", 1, 100)] }, [
      { kind: "txn", id: "t2", v: sale("t2", 2, 300), u: 1 },
      { kind: "txn", id: "t0", v: sale("t0", 0, 50), u: 1 },
    ], new Set(), []);
    expect(r.state.txns.map((t) => t.id)).toEqual(["t2", "t1", "t0"]);
    expect(applyRemote(r.state, [{ kind: "txn", id: "t1", v: null, u: 2, del: true }], new Set(), []).state.txns.map((t) => t.id)).toEqual(["t2", "t0"]);
  });

  test("prix changé par le patron : le stock local reste celui des variations", () => {
    const w = world();
    const owner = w.phone(base());
    owner.local((s) => ({ ...s, products: [product("p1", 4)] }));
    owner.flush();
    const awa = w.phone(base());
    awa.receive();
    owner.local((s) => ({ ...s, products: [product("p1", 4, 7000)] }));
    owner.flush();
    awa.receive();
    expect(awa.state.products[0]).toMatchObject({ price: 7000, stock: 4 });
  });

  test("crédit : mouvement arrivé avant la fiche, gardé puis rattaché ; jamais en double", () => {
    const mv = { id: "m1", amount: 2000, note: "", ts: 5 };
    const dm: Item = { kind: "dmove", id: "d1~entries~m1", v: { debtId: "d1", list: "entries", move: mv }, u: 1 };
    let r = applyRemote(base(), [dm], new Set(), []);
    expect(r.orphans).toHaveLength(1);
    r = applyRemote(r.state, [{ kind: "debt", id: "d1", v: { id: "d1", name: "K", phone: "", dir: "credit", created: 1 }, u: 1 }, dm], new Set(), r.orphans);
    expect(r.state.debts[0].entries).toEqual([mv]);
    expect(r.orphans).toEqual([]);
  });

  test("fiche crédit recréée après suppression : les mouvements reçus ne sont pas perdus", () => {
    const mv = { id: "m1", amount: 2000, note: "", ts: 5 };
    const s = { ...base(), debts: [{ ...debt("d1"), entries: [mv] }] };
    const r = applyRemote(s, [
      { kind: "debt", id: "d1", v: null, u: 2, del: true },
      { kind: "debt", id: "d1", v: { id: "d1", name: "K", phone: "", dir: "credit", created: 1 }, u: 3 },
      { kind: "dmove", id: "d1~entries~m1", v: { debtId: "d1", list: "entries", move: mv }, u: 1 },
    ], new Set(), []);
    expect(r.state.debts[0].entries).toEqual([mv]);
  });

  test("accès vendeur distant : PIN local gardé, liste des vendeurs complétée", () => {
    const r = applyRemote({ ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] }, [
      { kind: "staff", id: "Awa", v: { name: "Awa", active: false, created: 1 }, u: 9 },
      { kind: "staff", id: "Ali", v: { name: "Ali", active: true, created: 2 }, u: 9 },
    ], new Set(), []);
    expect(r.state.staff).toEqual([{ name: "Awa", pin: "4821", active: false, created: 1 }, { name: "Ali", pin: "", active: true, created: 2 }]);
    expect(r.state.sellers).toEqual(["Awa", "Ali"]);
  });

  test("journal : union sans doublon, triée ; règles appliquées", () => {
    const j = (id: string, ts: number) => ({ id, ts, who: "Awa", staff: true, action: "sale" as const, text: id });
    const r = applyRemote(base(), [
      { kind: "journal", id: "a", v: j("a", 1), u: 1 }, { kind: "journal", id: "b", v: j("b", 3), u: 1 }, { kind: "journal", id: "a", v: j("a", 1), u: 1 },
      { kind: "rules", id: "rules", v: { ...DEFAULT_RULES, cancelPerDay: 1 }, u: 9 },
    ], new Set(), []);
    expect(r.state.journal.map((x) => x.id)).toEqual(["b", "a"]);
    expect(r.state.rules.cancelPerDay).toBe(1);
  });

  test("élément inconnu ou mal formé : ignoré sans planter", () => {
    const r = applyRemote(base(), [{ kind: "bizarre" as never, id: "x", v: 1, u: 1 }, { kind: "txn", id: "t", v: 3, u: 1 }], new Set(), []);
    expect(r.state).toEqual(base());
  });

  test("totaux de stock : somme des variations, variations malformées ignorées", () => {
    const t = stockTotals([
      { kind: "stock", id: "a", v: { pid: "p1", d: 5 }, u: 1 },
      { kind: "stock", id: "b", v: { pid: "p1", d: -2 }, u: 1 },
      { kind: "stock", id: "c", v: { pid: 3 } as never, u: 1 },
      { kind: "txn", id: "x", v: {}, u: 1 },
    ]);
    expect([...t.entries()]).toEqual([["p1", 3]]);
  });

  test("5 000 ventes reçues d'un coup : rapide", () => {
    const items: Item[] = Array.from({ length: 5000 }, (_, i) => ({ kind: "txn", id: `t${i}`, v: sale(`t${i}`, i, i), u: 1 }));
    const t0 = performance.now();
    const r = applyRemote(base(), items, new Set(), []);
    expect(r.state.txns).toHaveLength(5000);
    expect(performance.now() - t0).toBeLessThan(150);
  });
});

describe("file d'envoi compacte (boutique en pause)", () => {
  test("une fiche modifiée 3 fois ne garde que sa dernière version ; variations et journal tous gardés", () => {
    const out = compactOutbox([
      { kind: "txn", id: "t1", v: { a: 1 }, u: 1 },
      { kind: "stock", id: "mv-a", v: { pid: "p", d: -1 }, u: 1 },
      { kind: "txn", id: "t1", v: { a: 2 }, u: 2 },
      { kind: "journal", id: "j1", v: {}, u: 2 },
      { kind: "stock", id: "mv-b", v: { pid: "p", d: -1 }, u: 3 },
      { kind: "txn", id: "t1", v: null, u: 3, del: true },
    ]);
    expect(out.map((i) => `${i.kind}~${i.id}${i.del ? "!" : ""}`)).toEqual(["stock~mv-a", "journal~j1", "stock~mv-b", "txn~t1!"]);
  });
});

describe("contenu reçu malhonnête ou abîmé", () => {
  const it = (id: string, v: unknown): Item => ({ kind: "txn", id, v, u: 1, by: "x" });
  test("une ligne ne peut pas en remplacer une autre", () => {
    const s = { ...base(), txns: [sale("patron", 20000)] };
    expect(applyRemote(s, [it("faux", sale("patron", 1))], new Set(), []).state.txns).toEqual([sale("patron", 20000)]);
  });
  test("une vente sans libellé reste visible", () => {
    const { note: _n, category: _c, ...bare } = sale("t1", 500);
    expect(applyRemote(base(), [it("t1", bare)], new Set(), []).state.txns[0]).toMatchObject({ id: "t1", amount: 500, note: "" });
  });
});
