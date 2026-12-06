/**
 * Moteur de synchronisation de la boutique connectée. Fonctions pures, sans réseau.
 *
 * - diffState(avant, après) : traduit un changement local en éléments à envoyer.
 * - applyRemote(état, éléments, méta) : fusionne ce qui arrive des autres appareils.
 *
 * Deux familles d'éléments :
 * - « la plus récente gagne » (txn, product, debt, staff, rules) : départagés par `u` (horodatage) ;
 * - « ajout seul » (stock, dmove, journal, closure) : appliqués une seule fois, jamais modifiés.
 * Le stock n'est jamais envoyé comme un nombre : seulement des variations. Deux ventes simultanées
 * du dernier article donnent donc -1 sur tous les appareils, sans perte.
 */
import type { Closure, Debt, DebtMove, JournalEntry, Product, Rules, StaffAccess, Txn } from "../store";

export type Kind = "txn" | "product" | "stock" | "debt" | "dmove" | "journal" | "closure" | "staff" | "rules";

export interface Item {
  kind: Kind;
  id: string;
  v: unknown;
  /** Horodatage de l'écriture (ms) */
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

export interface SyncMeta {
  /** Dernière version connue des éléments « la plus récente gagne » */
  versions: Record<string, number>;
  /** Éléments « ajout seul » déjà appliqués */
  applied: string[];
  /** Variations de stock ou mouvements de crédit arrivés avant leur fiche */
  orphans: Item[];
}

const LWW: Kind[] = ["txn", "product", "debt", "staff", "rules"];
const APPEND: Kind[] = ["stock", "dmove", "journal", "closure"];
export const JOURNAL_CAP = 5000;

export const emptyMeta = (): SyncMeta => ({ versions: {}, applied: [], orphans: [] });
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

const ALPHA = "abcdefghijkmnpqrstuvwxyz23456789";
function rid(n = 16): string {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (const x of b) s += ALPHA[x % ALPHA.length];
  return s;
}

const byIdMap = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
const desc = <T extends { ts: number }>(xs: T[]) => [...xs].sort((a, b) => b.ts - a.ts);

/* ---------- local → éléments ---------- */

export function diffState(prev: SyncSlice, next: SyncSlice, now: number, by: string): Item[] {
  const out: Item[] = [];
  const put = (kind: Kind, id: string, v: unknown) => out.push({ kind, id, v, u: now, by });
  const del = (kind: Kind, id: string) => out.push({ kind, id, v: null, u: now, by, del: true });

  // Ventes et dépenses
  if (prev.txns !== next.txns) {
    const p = byIdMap(prev.txns);
    for (const t of next.txns) if (!p.has(t.id) || !same(p.get(t.id), t)) put("txn", t.id, t);
    const n = byIdMap(next.txns);
    for (const t of prev.txns) if (!n.has(t.id)) del("txn", t.id);
  }

  // Produits : la fiche sans le stock, le stock en variations
  if (prev.products !== next.products) {
    const p = byIdMap(prev.products);
    for (const cur of next.products) {
      const old = p.get(cur.id);
      if (!old || !same(omit(old, "stock"), omit(cur, "stock"))) put("product", cur.id, omit(cur, "stock"));
      const d = cur.stock - (old?.stock ?? 0);
      if (d !== 0) put("stock", `mv-${rid()}`, { pid: cur.id, d });
    }
    const n = byIdMap(next.products);
    for (const old of prev.products) if (!n.has(old.id)) del("product", old.id);
  }

  // Crédits : la fiche sans les mouvements, chaque mouvement à part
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
    const n = byIdMap(next.debts);
    for (const old of prev.debts) if (!n.has(old.id)) del("debt", old.id);
  }

  // Journal et clôtures : seules les nouvelles lignes
  if (prev.journal !== next.journal) {
    const known = new Set(prev.journal.map((j) => j.id));
    for (const j of next.journal) if (!known.has(j.id)) put("journal", j.id, j);
  }
  if (prev.closures !== next.closures) {
    const known = new Set(prev.closures.map((c) => c.id));
    for (const c of next.closures) if (!known.has(c.id)) put("closure", c.id, c);
  }

  // Équipe : jamais le PIN
  if (prev.staff !== next.staff) {
    const p = new Map(prev.staff.map((s) => [s.name, s]));
    for (const cur of next.staff) {
      const old = p.get(cur.name);
      if (!old || !same(omit(old, "pin"), omit(cur, "pin"))) put("staff", cur.name, omit(cur, "pin"));
    }
    const n = new Set(next.staff.map((s) => s.name));
    for (const old of prev.staff) if (!n.has(old.name)) del("staff", old.name);
  }

  if (!same(prev.rules, next.rules)) put("rules", "rules", next.rules);

  return out;
}

/** Enregistre ses propres écritures pour ne pas les réappliquer quand elles reviennent en écho. */
export function markLocal(meta: SyncMeta, items: Item[]): SyncMeta {
  if (!items.length) return meta;
  const versions = { ...meta.versions };
  const applied = new Set(meta.applied);
  for (const i of items) {
    if (APPEND.includes(i.kind)) applied.add(itemKey(i));
    else versions[itemKey(i)] = Math.max(versions[itemKey(i)] ?? 0, i.u);
  }
  return { ...meta, versions, applied: [...applied] };
}

/* ---------- éléments distants → état ---------- */

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

export function applyRemote(state: SyncSlice, items: Item[], meta: SyncMeta): { state: SyncSlice; meta: SyncMeta } {
  let s = state;
  const versions = { ...meta.versions };
  const applied = new Set(meta.applied);
  let orphans = [...meta.orphans];

  const fresh = (i: Item) => {
    const k = itemKey(i);
    if (!isNum(i.u) || (versions[k] ?? -1) >= i.u) return false;
    versions[k] = i.u;
    return true;
  };

  // 1. Fiches « la plus récente gagne » d'abord, pour que les variations trouvent leur produit
  for (const i of items) {
    if (!LWW.includes(i.kind) || typeof i.id !== "string") continue;
    if (!i.del && !isObj(i.v)) continue;
    if (!fresh(i)) continue;
    switch (i.kind) {
      case "txn": {
        const rest = s.txns.filter((t) => t.id !== i.id);
        s = { ...s, txns: i.del ? rest : desc([...rest, i.v as Txn]) };
        break;
      }
      case "product": {
        const old = s.products.find((p) => p.id === i.id);
        if (i.del) s = { ...s, products: s.products.filter((p) => p.id !== i.id) };
        else {
          const p = { ...(i.v as Omit<Product, "stock">), stock: old?.stock ?? 0 } as Product;
          s = { ...s, products: old ? s.products.map((x) => (x.id === i.id ? p : x)) : [...s.products, p] };
        }
        break;
      }
      case "debt": {
        const old = s.debts.find((d) => d.id === i.id);
        if (i.del) s = { ...s, debts: s.debts.filter((d) => d.id !== i.id) };
        else {
          const d = { ...(i.v as Omit<Debt, "entries" | "payments">), entries: old?.entries ?? [], payments: old?.payments ?? [] } as Debt;
          s = { ...s, debts: old ? s.debts.map((x) => (x.id === i.id ? d : x)) : [...s.debts, d] };
        }
        break;
      }
      case "staff": {
        const old = s.staff.find((x) => x.name === i.id);
        if (i.del) s = { ...s, staff: s.staff.filter((x) => x.name !== i.id) };
        else {
          const v = i.v as Omit<StaffAccess, "pin">;
          const st: StaffAccess = { ...v, pin: old?.pin ?? "" };
          s = {
            ...s,
            staff: old ? s.staff.map((x) => (x.name === i.id ? st : x)) : [...s.staff, st],
            sellers: s.sellers.includes(v.name) ? s.sellers : [...s.sellers, v.name],
          };
        }
        break;
      }
      case "rules":
        if (!i.del) s = { ...s, rules: { ...s.rules, ...(i.v as Rules) } };
        break;
    }
  }

  // 2. Éléments « ajout seul » (y compris les orphelins en attente de leur fiche)
  const queue = [...orphans, ...items.filter((i) => APPEND.includes(i.kind))];
  orphans = [];
  const seenNow = new Set<string>();
  let journalAdd: JournalEntry[] = [];
  let closureAdd: Closure[] = [];
  for (const i of queue) {
    const k = itemKey(i);
    if (applied.has(k) || seenNow.has(k) || !isObj(i.v)) continue;
    const v = i.v;
    switch (i.kind) {
      case "stock": {
        if (typeof v.pid !== "string" || !isNum(v.d)) continue;
        if (!s.products.some((p) => p.id === v.pid)) { orphans.push(i); continue; }
        s = { ...s, products: s.products.map((p) => (p.id === v.pid ? { ...p, stock: p.stock + (v.d as number) } : p)) };
        break;
      }
      case "dmove": {
        const list = v.list;
        const m = v.move as DebtMove;
        if (typeof v.debtId !== "string" || (list !== "entries" && list !== "payments") || !isObj(m) || typeof m.id !== "string") continue;
        if (!s.debts.some((d) => d.id === v.debtId)) { orphans.push(i); continue; }
        s = {
          ...s,
          debts: s.debts.map((d) =>
            d.id !== v.debtId || d[list].some((x) => x.id === m.id) ? d : { ...d, [list]: [...d[list], m].sort((a, b) => a.ts - b.ts) },
          ),
        };
        break;
      }
      case "journal":
        if (typeof v.id !== "string" || !isNum(v.ts)) continue;
        journalAdd.push(v as unknown as JournalEntry);
        break;
      case "closure":
        if (typeof v.id !== "string" || !isNum(v.ts)) continue;
        closureAdd.push(v as unknown as Closure);
        break;
    }
    seenNow.add(k);
    applied.add(k);
  }
  if (journalAdd.length) {
    const known = new Set(s.journal.map((j) => j.id));
    journalAdd = journalAdd.filter((j) => !known.has(j.id));
    s = { ...s, journal: desc([...s.journal, ...journalAdd]).slice(0, JOURNAL_CAP) };
  }
  if (closureAdd.length) {
    const known = new Set(s.closures.map((c) => c.id));
    closureAdd = closureAdd.filter((c) => !known.has(c.id));
    s = { ...s, closures: desc([...s.closures, ...closureAdd]) };
  }

  return { state: s, meta: { versions, applied: [...applied], orphans } };
}
