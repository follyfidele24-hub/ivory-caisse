import { describe, expect, test } from "vitest";
import { DEFAULT_RULES, type Debt, type Product, type Txn } from "../store";
import { applyRemote, diffState, emptyMeta, markLocal, type Item, type SyncSlice } from "./engine";

const base = (): SyncSlice => ({
  txns: [], products: [], debts: [], journal: [], closures: [], staff: [], rules: DEFAULT_RULES, sellers: [],
});
const sale = (id: string, amount: number, ts = 1000): Txn => ({ id, type: "sale", amount, category: "Vente", note: "", ts });
const product = (id: string, stock: number, price = 5000): Product => ({ id, name: "Chemise", price, cost: 3000, stock, alert: 1, ts: 1 });
const debt = (id: string): Debt => ({ id, name: "Kouassi", phone: "0700000000", dir: "credit", entries: [], payments: [], created: 1 });

/** Simule un appareil : état, instantané déjà synchronisé, métadonnées. */
function device(start: SyncSlice) {
  let state = start;
  let snap = start;
  let meta = emptyMeta();
  return {
    get state() { return state; },
    /** Changement local : renvoie les éléments à envoyer. */
    local(fn: (s: SyncSlice) => SyncSlice, now: number): Item[] {
      state = fn(state);
      const items = diffState(snap, state, now, "uid-x");
      meta = markLocal(meta, items);
      snap = state;
      return items;
    },
    /** Réception d'éléments distants (le listener renvoie aussi nos propres écritures). */
    receive(items: Item[]) {
      const a = applyRemote(state, items, meta);
      const b = applyRemote(snap, items, meta);
      state = a.state;
      snap = b.state;
      meta = a.meta;
    },
    pending(): Item[] { return diffState(snap, state, 9e15, "uid-x"); },
  };
}

describe("diffState : changements locaux → éléments", () => {
  test("vente ajoutée", () => {
    const items = diffState(base(), { ...base(), txns: [sale("t1", 15000)] }, 50, "u1");
    expect(items).toEqual([{ kind: "txn", id: "t1", v: sale("t1", 15000), u: 50, by: "u1" }]);
  });

  test("vente supprimée → marque de suppression", () => {
    const s = { ...base(), txns: [sale("t1", 15000)] };
    const items = diffState(s, base(), 60, "u1");
    expect(items).toEqual([{ kind: "txn", id: "t1", v: null, u: 60, by: "u1", del: true }]);
  });

  test("vente modifiée", () => {
    const s = { ...base(), txns: [sale("t1", 15000)] };
    const items = diffState(s, { ...base(), txns: [{ ...sale("t1", 15000), review: "ok" }] }, 70, "u1");
    expect(items).toHaveLength(1);
    expect((items[0].v as Txn).review).toBe("ok");
  });

  test("produit créé : fiche sans stock + variation du stock initial", () => {
    const items = diffState(base(), { ...base(), products: [product("p1", 5)] }, 10, "u1");
    const fiche = items.find((i) => i.kind === "product")!;
    expect(fiche.v).not.toHaveProperty("stock");
    const mv = items.filter((i) => i.kind === "stock");
    expect(mv).toHaveLength(1);
    expect(mv[0].v).toEqual({ pid: "p1", d: 5 });
  });

  test("vente de 2 : seule la variation part, pas la fiche", () => {
    const a = { ...base(), products: [product("p1", 5)] };
    const items = diffState(a, { ...base(), products: [product("p1", 3)] }, 20, "u1");
    expect(items.map((i) => i.kind)).toEqual(["stock"]);
    expect(items[0].v).toEqual({ pid: "p1", d: -2 });
  });

  test("les identifiants de variation sont uniques et longs", () => {
    const a = { ...base(), products: [product("p1", 5)] };
    const ids = new Set(Array.from({ length: 200 }, () => diffState(a, { ...base(), products: [product("p1", 4)] }, 1, "u")[0].id));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id.length).toBeGreaterThanOrEqual(16);
  });

  test("accès vendeur : le PIN ne part jamais", () => {
    const items = diffState(base(), { ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] }, 1, "u");
    expect(items).toHaveLength(1);
    expect(items[0].v).not.toHaveProperty("pin");
    expect(JSON.stringify(items)).not.toContain("4821");
  });

  test("changer seulement le PIN d'un vendeur n'envoie rien", () => {
    const a = { ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] };
    expect(diffState(a, { ...base(), staff: [{ name: "Awa", pin: "9374", active: true, created: 1 }] }, 1, "u")).toEqual([]);
  });

  test("règles modifiées", () => {
    const items = diffState(base(), { ...base(), rules: { ...DEFAULT_RULES, expenseCap: 20000 } }, 1, "u");
    expect(items.map((i) => i.kind)).toEqual(["rules"]);
  });

  test("crédit : nouveau paiement → mouvement à ajout seul", () => {
    const d0 = debt("d1");
    const d1 = { ...d0, payments: [{ id: "m1", amount: 2000, note: "", ts: 5 }] };
    const items = diffState({ ...base(), debts: [d0] }, { ...base(), debts: [d1] }, 9, "u");
    expect(items.map((i) => i.kind)).toEqual(["dmove"]);
    expect(items[0].v).toEqual({ debtId: "d1", list: "payments", move: { id: "m1", amount: 2000, note: "", ts: 5 } });
  });

  test("journal et clôtures : seules les nouvelles lignes partent", () => {
    const j = { id: "j1", ts: 1, who: "Awa", staff: true, action: "sale" as const, text: "x" };
    const items = diffState(base(), { ...base(), journal: [j] }, 1, "u");
    expect(items).toEqual([{ kind: "journal", id: "j1", v: j, u: 1, by: "u" }]);
  });

  test("rien n'a changé → rien ne part", () => {
    const s = { ...base(), txns: [sale("t1", 1)], products: [product("p1", 3)] };
    expect(diffState(s, { ...s, txns: [...s.txns], products: [...s.products] }, 1, "u")).toEqual([]);
  });
});

describe("applyRemote : fusion entre appareils", () => {
  test("deux vendeuses vendent la dernière chemise hors ligne → -1 partout", () => {
    const start = { ...base(), products: [product("p1", 1)] };
    const awa = device(start);
    const fatou = device(start);
    const a = awa.local((s) => ({ ...s, products: [product("p1", 0)] }), 100);
    const f = fatou.local((s) => ({ ...s, products: [product("p1", 0)] }), 101);
    const all = [...a, ...f];
    awa.receive(all);
    fatou.receive(all);
    expect(awa.state.products[0].stock).toBe(-1);
    expect(fatou.state.products[0].stock).toBe(-1);
  });

  test("écho de ses propres écritures : rien n'est appliqué deux fois", () => {
    const d = device({ ...base(), products: [product("p1", 5)] });
    const out = d.local((s) => ({ ...s, products: [product("p1", 3)] }), 10);
    d.receive(out);
    d.receive(out);
    expect(d.state.products[0].stock).toBe(3);
    expect(d.pending()).toEqual([]);
  });

  test("redémarrage : le cache renvoie tout, rien n'est réappliqué", () => {
    const other: Item[] = [{ kind: "stock", id: "mv-aaaaaaaaaaaaaaaa", v: { pid: "p1", d: -1 }, u: 5 }];
    const d = device({ ...base(), products: [product("p1", 5)] });
    d.receive(other);
    d.receive(other);
    expect(d.state.products[0].stock).toBe(4);
  });

  test("changement local et distant en même temps : aucun n'est perdu", () => {
    const d = device({ ...base(), products: [product("p1", 10)] });
    // vente locale pas encore envoyée
    const st = d.state;
    const local = { ...st, products: [product("p1", 9)] };
    // arrivée distante avant le diff
    const remote: Item[] = [{ kind: "stock", id: "mv-bbbbbbbbbbbbbbbb", v: { pid: "p1", d: -2 }, u: 3 }];
    // l'appareil applique la fusion sur l'état qui contient déjà le changement local
    const merged = applyRemote(local, remote, emptyMeta());
    expect(merged.state.products[0].stock).toBe(7);
    // et le diff contre l'instantané fusionné ne réémet que la vente locale
    const snap = applyRemote(st, remote, emptyMeta()).state;
    const out = diffState(snap, merged.state, 4, "u");
    expect(out.map((i) => [i.kind, (i.v as { d: number }).d])).toEqual([["stock", -1]]);
  });

  test("vente distante plus récente remplace, plus ancienne est ignorée", () => {
    const d = device({ ...base() });
    d.local((s) => ({ ...s, txns: [sale("t1", 1000)] }), 100);
    d.receive([{ kind: "txn", id: "t1", v: sale("t1", 5), u: 50 }]);
    expect(d.state.txns[0].amount).toBe(1000);
    d.receive([{ kind: "txn", id: "t1", v: { ...sale("t1", 1000), review: "ok" }, u: 200 }]);
    expect(d.state.txns[0].review).toBe("ok");
  });

  test("vente supprimée à distance disparaît", () => {
    const d = device({ ...base(), txns: [sale("t1", 1000)] });
    d.receive([{ kind: "txn", id: "t1", v: null, u: 10, del: true }]);
    expect(d.state.txns).toEqual([]);
  });

  test("nouvelle vente distante insérée, triée du plus récent au plus ancien", () => {
    const d = device({ ...base(), txns: [sale("t1", 1, 100)] });
    d.receive([{ kind: "txn", id: "t2", v: sale("t2", 2, 300), u: 1 }, { kind: "txn", id: "t0", v: sale("t0", 0, 50), u: 1 }]);
    expect(d.state.txns.map((t) => t.id)).toEqual(["t2", "t1", "t0"]);
  });

  test("produit distant : la fiche arrive avec le stock des variations", () => {
    const d = device(base());
    d.receive([
      { kind: "product", id: "p1", v: { id: "p1", name: "Chemise", price: 5000, cost: 3000, alert: 1, ts: 1 }, u: 1 },
      { kind: "stock", id: "mv-cccccccccccccccc", v: { pid: "p1", d: 8 }, u: 1 },
    ]);
    expect(d.state.products).toEqual([product("p1", 8)]);
  });

  test("prix changé par le patron : le stock local est conservé", () => {
    const d = device({ ...base(), products: [product("p1", 4)] });
    d.receive([{ kind: "product", id: "p1", v: { id: "p1", name: "Chemise", price: 7000, cost: 3000, alert: 1, ts: 1 }, u: 99 }]);
    expect(d.state.products[0]).toMatchObject({ price: 7000, stock: 4 });
    expect(d.pending()).toEqual([]);
  });

  test("crédit : mouvements fusionnés par union, sans doublon", () => {
    const d = device({ ...base(), debts: [debt("d1")] });
    const mv = { id: "m1", amount: 2000, note: "", ts: 5 };
    const it: Item = { kind: "dmove", id: "d1~payments~m1", v: { debtId: "d1", list: "payments", move: mv }, u: 1 };
    d.receive([it, it]);
    expect(d.state.debts[0].payments).toEqual([mv]);
  });

  test("mouvement de crédit arrivé avant la fiche : gardé puis rattaché", () => {
    const d = device(base());
    const mv = { id: "m1", amount: 2000, note: "", ts: 5 };
    d.receive([{ kind: "dmove", id: "d1~entries~m1", v: { debtId: "d1", list: "entries", move: mv }, u: 1 }]);
    d.receive([{ kind: "debt", id: "d1", v: { id: "d1", name: "Kouassi", phone: "0700000000", dir: "credit", created: 1 }, u: 1 }]);
    expect(d.state.debts[0].entries).toEqual([mv]);
  });

  test("accès vendeur distant : le PIN local est gardé, l'état actif suit le patron", () => {
    const d = device({ ...base(), staff: [{ name: "Awa", pin: "4821", active: true, created: 1 }] });
    d.receive([{ kind: "staff", id: "Awa", v: { name: "Awa", active: false, created: 1 }, u: 99 }]);
    expect(d.state.staff[0]).toEqual({ name: "Awa", pin: "4821", active: false, created: 1 });
    expect(d.pending()).toEqual([]);
  });

  test("nouveau vendeur distant : ajouté sans PIN, et dans la liste des vendeurs", () => {
    const d = device(base());
    d.receive([{ kind: "staff", id: "Awa", v: { name: "Awa", active: true, created: 1 }, u: 1 }]);
    expect(d.state.staff).toEqual([{ name: "Awa", pin: "", active: true, created: 1 }]);
    expect(d.state.sellers).toEqual(["Awa"]);
  });

  test("journal distant : union triée, sans doublon", () => {
    const d = device(base());
    const j = (id: string, ts: number) => ({ id, ts, who: "Awa", staff: true, action: "sale" as const, text: id });
    d.receive([{ kind: "journal", id: "a", v: j("a", 1), u: 1 }, { kind: "journal", id: "b", v: j("b", 3), u: 1 }]);
    d.receive([{ kind: "journal", id: "a", v: j("a", 1), u: 1 }]);
    expect(d.state.journal.map((x) => x.id)).toEqual(["b", "a"]);
  });

  test("règles distantes plus récentes appliquées", () => {
    const d = device(base());
    d.receive([{ kind: "rules", id: "rules", v: { ...DEFAULT_RULES, cancelPerDay: 1 }, u: 9 }]);
    expect(d.state.rules.cancelPerDay).toBe(1);
  });

  test("élément inconnu ou mal formé : ignoré sans planter", () => {
    const d = device(base());
    d.receive([{ kind: "bizarre" as never, id: "x", v: 1, u: 1 }, { kind: "stock", id: "mv-dddddddddddddddd", v: { pid: 3 } as never, u: 1 }]);
    expect(d.state).toEqual(base());
  });
});
