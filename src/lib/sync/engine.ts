/**
 * Moteur de synchronisation de la boutique connectée. Fonctions pures, sans réseau.
 *
 * - diffState(avant, après) : traduit un changement local en éléments à envoyer (calculé DANS la mise à
 *   jour d'état, avec une graine fournie de l'extérieur : déterministe, sûr en StrictMode).
 * - applyRemote(état, documents) : applique la valeur ACTUELLE des documents Firestore reçus.
 *   Pas de comparaison d'horloges entre téléphones : l'ordre est celui du serveur. Tout est idempotent,
 *   donc un redémarrage (le cache renvoie tout) ne réapplique rien en double.
 * - Le stock n'est jamais envoyé comme un nombre : seulement des variations. Le stock d'un produit est
 *   la somme de toutes ses variations connues (stockTotals) plus celles pas encore envoyées.
 *   Deux ventes simultanées du dernier article donnent donc -1 sur tous les appareils.
 */
import type { Closure, Debt, DebtMove, JournalEntry, Product, Rules, StaffAccess, Txn } from "../store";

export type Kind = "txn" | "product" | "stock" | "debt" | "dmove" | "journal" | "closure" | "staff" | "rules";

export interface Item {
  kind: Kind;
  id: string;
  v: unknown;
  /** Horodatage de l'écriture (ms, horloge du téléphone : informatif) */
  u: number;
  /** uid Firebase de l'auteur */
  by?: string;
  del?: boolean;
}

export interface SyncSlice {
  txns: Txn[];
  products: Product[];
  debts: Debt[];
  journal: JournalEntry[];
  closures: Closure[];
  staff: StaffAccess[];
  rules: Rules;
  sellers: string[];
}

export const JOURNAL_CAP = 5000;
export const itemKey = (i: Pick<Item, "kind" | "id">): string => `${i.kind}~${i.id}`;

/* ---------- utilitaires ---------- */

function stable(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x) ?? "undefined";
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(",")}}`;
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const c = { ...o };
  for (const k of keys) delete c[k];
  return c;
}

const byIdMap = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
const desc = <T extends { ts: number }>(xs: T[]) => [...xs].sort((a, b) => b.ts - a.ts);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/* ---------- local → éléments ---------- */

/**
 * @param seed graine aléatoire tirée HORS de la mise à jour d'état : les identifiants des variations
 *             de stock en dépendent, donc deux exécutions de la même mise à jour donnent les mêmes éléments.
 */
export function diffState(prev: SyncSlice, next: SyncSlice, now: number, by: string, seed: string): Item[] {
  const out: Item[] = [];
  let n = 0;
  const put = (kind: Kind, id: string, v: unknown) => out.push({ kind, id, v, u: now, by });
  const del = (kind: Kind, id: string) => out.push({ kind, id, v: null, u: now, by, del: true });

  if (prev.txns !== next.txns) {
    const p = byIdMap(prev.txns);
    for (const t of next.txns) if (!p.has(t.id) || !same(p.get(t.id), t)) put("txn", t.id, t);
    const nx = byIdMap(next.txns);
    for (const t of prev.txns) if (!nx.has(t.id)) del("txn", t.id);
  }

  if (prev.products !== next.products) {
    const p = byIdMap(prev.products);
    for (const cur of next.products) {
      const old = p.get(cur.id);
      if (!old || !same(omit(old, "stock"), omit(cur, "stock"))) put("product", cur.id, omit(cur, "stock"));
      const d = cur.stock - (old?.stock ?? 0);
      if (d !== 0) put("stock", `mv-${seed}-${n++}`, { pid: cur.id, d });
    }
    const nx = byIdMap(next.products);
    for (const old of prev.products) if (!nx.has(old.id)) del("product", old.id);
  }

  if (prev.debts !== next.debts) {
    const p = byIdMap(prev.debts);
    for (const cur of next.debts) {
      const old = p.get(cur.id);
      if (!old || !same(omit(old, "entries", "payments"), omit(cur, "entries", "payments")))
        put("debt", cur.id, omit(cur, "entries", "payments"));
      for (const list of ["entries", "payments"] as const) {
        const known = new Set((old?.[list] ?? []).map((m) => m.id));
        for (const m of cur[list]) if (!known.has(m.id)) put("dmove", `${cur.id}~${list}~${m.id}`, { debtId: cur.id, list, move: m });
      }
    }
    const nx = byIdMap(next.debts);
    for (const old of prev.debts) if (!nx.has(old.id)) del("debt", old.id);
  }

  if (prev.journal !== next.journal) {
    const known = new Set(prev.journal.map((j) => j.id));
    for (const j of next.journal) if (!known.has(j.id)) put("journal", j.id, j);
  }
  if (prev.closures !== next.closures) {
    const known = new Set(prev.closures.map((c) => c.id));
    for (const c of next.closures) if (!known.has(c.id)) put("closure", c.id, c);
  }

  if (prev.staff !== next.staff) {
    const p = new Map(prev.staff.map((s) => [s.name, s]));
    for (const cur of next.staff) {
      const old = p.get(cur.name);
      if (!old || !same(omit(old, "pin"), omit(cur, "pin"))) put("staff", cur.name, omit(cur, "pin"));
    }
    const nx = new Set(next.staff.map((s) => s.name));
    for (const old of prev.staff) if (!nx.has(old.name)) del("staff", old.name);
  }

  if (!same(prev.rules, next.rules)) put("rules", "rules", next.rules);

  return out;
}

/* ---------- documents distants → état ---------- */

const isStr = (x: unknown): x is string => typeof x === "string";
/** Le contenu doit porter le même identifiant que le document (sinon une vente pourrait en remplacer une autre) et être lisible. */
export function validRemote(i: Item): boolean {
  if (i.del) return true;
  if (!isObj(i.v)) return false;
  const v = i.v;
  switch (i.kind) {
    case "txn":
      return v.id === i.id && (v.type === "sale" || v.type === "expense") && isNum(v.amount) && isNum(v.ts);
    case "product":
      return v.id === i.id && isStr(v.name) && isNum(v.price);
    case "debt":
      return v.id === i.id && isStr(v.name) && isNum(v.created);
    case "journal":
      return v.id === i.id && isNum(v.ts);
    case "closure":
      return v.id === i.id && isNum(v.ts);
    case "staff":
      return v.name === i.id;
    case "dmove": {
      const m = v.move;
      return isObj(m) && isNum(m.amount) && isNum(m.ts) && i.id === `${String(v.debtId)}~${String(v.list)}~${String(m.id)}`;
    }
    default:
      return true;
  }
}

/**
 * Applique la valeur actuelle des documents reçus.
 * @param pending clés des éléments de ce téléphone pas encore confirmés : sa propre valeur, plus récente, est gardée.
 * @param orphans mouvements de crédit arrivés avant leur fiche (gardés jusqu'à son arrivée)
 */
export function applyRemote(
  state: SyncSlice,
  items: Item[],
  pending: Set<string>,
  orphans: Item[],
): { state: SyncSlice; orphans: Item[] } {
  let txns: Map<string, Txn> | null = null;
  let products = state.products;
  let debts = state.debts;
  let staff = state.staff;
  let sellers = state.sellers;
  let rules = state.rules;
  const journalAdd: JournalEntry[] = [];
  const closureAdd: Closure[] = [];
  const moves: Item[] = [...orphans];

  for (const i of items) {
    if (!i || typeof i.id !== "string") continue;
    if (pending.has(itemKey(i))) continue;
    if (i.kind !== "stock" && !validRemote(i)) continue;
    switch (i.kind) {
      case "txn": {
        txns ??= byIdMap(state.txns);
        if (i.del) txns.delete(i.id);
        else {
          // Un libellé manquant ne fait pas disparaître une vente
          const t = i.v as Txn;
          txns.set(i.id, isStr(t.note) && isStr(t.category) ? t : { ...t, note: isStr(t.note) ? t.note : "", category: isStr(t.category) ? t.category : "Autre" });
        }
        break;
      }
      case "product": {
        const old = products.find((p) => p.id === i.id);
        if (i.del) products = products.filter((p) => p.id !== i.id);
        else {
          const p = { ...(i.v as Omit<Product, "stock">), stock: old?.stock ?? 0 } as Product;
          products = old ? products.map((x) => (x.id === i.id ? p : x)) : [...products, p];
        }
        break;
      }
      case "debt": {
        const old = debts.find((d) => d.id === i.id);
        if (i.del) debts = debts.filter((d) => d.id !== i.id);
        else {
          const d = { ...(i.v as Omit<Debt, "entries" | "payments">), entries: old?.entries ?? [], payments: old?.payments ?? [] } as Debt;
          debts = old ? debts.map((x) => (x.id === i.id ? d : x)) : [...debts, d];
        }
        break;
      }
      case "staff": {
        const old = staff.find((x) => x.name === i.id);
        if (i.del) staff = staff.filter((x) => x.name !== i.id);
        else {
          const v = i.v as Omit<StaffAccess, "pin">;
          const st: StaffAccess = { ...v, pin: old?.pin ?? "" };
          staff = old ? staff.map((x) => (x.name === i.id ? st : x)) : [...staff, st];
          if (!sellers.includes(v.name)) sellers = [...sellers, v.name];
        }
        break;
      }
      case "rules":
        if (!i.del) rules = { ...rules, ...(i.v as Rules) };
        break;
      case "dmove":
        moves.push(i);
        break;
      case "journal": {
        const v = i.v as Record<string, unknown>;
        if (typeof v.id === "string" && isNum(v.ts)) journalAdd.push({ ...(v as unknown as JournalEntry), text: isStr(v.text) ? v.text : "", who: isStr(v.who) ? v.who : "" });
        break;
      }
      case "closure": {
        const v = i.v as Record<string, unknown>;
        if (typeof v.id === "string" && isNum(v.ts)) closureAdd.push({ ...(v as unknown as Closure), who: isStr(v.who) ? v.who : "", note: isStr(v.note) ? v.note : "" });
        break;
      }
    }
  }

  // Mouvements de crédit : union par identifiant (idempotent), orphelins gardés jusqu'à leur fiche
  const left: Item[] = [];
  for (const i of moves) {
    const v = i.v as Record<string, unknown>;
    const m = v?.move as DebtMove;
    const list = v?.list;
    if (typeof v?.debtId !== "string" || (list !== "entries" && list !== "payments") || !isObj(m) || typeof m.id !== "string") continue;
    if (!debts.some((d) => d.id === v.debtId)) {
      if (!left.some((x) => itemKey(x) === itemKey(i))) left.push(i);
      continue;
    }
    debts = debts.map((d) =>
      d.id !== v.debtId || d[list].some((x) => x.id === m.id) ? d : { ...d, [list]: [...d[list], m].sort((a, b) => a.ts - b.ts) },
    );
  }

  let journal = state.journal;
  if (journalAdd.length) {
    const known = new Set(journal.map((j) => j.id));
    const add = journalAdd.filter((j) => !known.has(j.id) && known.add(j.id));
    if (add.length) journal = desc([...journal, ...add]).slice(0, JOURNAL_CAP);
  }
  let closures = state.closures;
  if (closureAdd.length) {
    const known = new Set(closures.map((c) => c.id));
    const add = closureAdd.filter((c) => !known.has(c.id) && known.add(c.id));
    if (add.length) closures = desc([...closures, ...add]);
  }

  return {
    state: { ...state, txns: txns ? desc([...txns.values()]) : state.txns, products, debts, staff, sellers, rules, journal, closures },
    orphans: left,
  };
}

/** Somme des variations de stock connues, par produit. */
export function stockTotals(items: Iterable<Item>): Map<string, number> {
  const t = new Map<string, number>();
  for (const i of items) {
    if (i.kind !== "stock" || !isObj(i.v)) continue;
    const { pid, d } = i.v as { pid: unknown; d: unknown };
    if (typeof pid !== "string" || !isNum(d)) continue;
    t.set(pid, (t.get(pid) ?? 0) + d);
  }
  return t;
}

/** Stock de chaque produit = variations connues + variations de ce téléphone pas encore dans le cache. */
export function applyStock(products: Product[], totals: Map<string, number>, pendingStock: Item[]): Product[] {
  const extra = stockTotals(pendingStock);
  let changed = false;
  const out = products.map((p) => {
    const s = (totals.get(p.id) ?? 0) + (extra.get(p.id) ?? 0);
    if (s === p.stock) return p;
    changed = true;
    return { ...p, stock: s };
  });
  return changed ? out : products;
}

const LWW_KINDS: Kind[] = ["txn", "product", "debt", "staff", "rules"];

/**
 * File d'envoi compacte : pour une fiche (vente, produit, crédit, accès, règles) seule la dernière version
 * compte ; les éléments « ajout seul » (variations de stock, mouvements, journal, clôtures) sont tous gardés.
 * Évite que la file grossisse pendant une pause de la boutique.
 */
export function compactOutbox(items: Item[]): Item[] {
  const last = new Map<string, number>();
  items.forEach((i, n) => {
    if (LWW_KINDS.includes(i.kind)) last.set(itemKey(i), n);
  });
  return items.filter((i, n) => !LWW_KINDS.includes(i.kind) || last.get(itemKey(i)) === n);
}
