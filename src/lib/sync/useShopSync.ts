/**
 * Relie le magasin local à la boutique connectée.
 *
 * - Envoi : chaque mise à jour locale passe par `localUpdate`, qui calcule les éléments à envoyer DANS la
 *   même mise à jour d'état et les ajoute à une file d'envoi (`sync.outbox`) enregistrée avec l'état.
 *   Un téléphone coupé à n'importe quel moment retrouve donc, au redémarrage, tout ce qui restait à envoyer.
 *   Un élément ne quitte la file qu'une fois confirmé par le serveur.
 * - Réception : chaque instantané Firestore applique la valeur actuelle des documents changés ;
 *   le stock est recalculé comme la somme de toutes les variations connues.
 * Sans boutique connectée, rien ne se passe et Firebase n'est pas chargé.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { applyRemote, applyStock, compactOutbox, diffState, itemKey, stockTotals, type Item, type SyncSlice } from "./engine";
import { loadLink, saveLink, type ShopLink } from "./link";
import { listenItems, watchShop, writeItem, type SyncStatus } from "./shop";
import { shopSyncAllowed } from "../premium";

export interface SyncState {
  outbox: Item[];
  orphans: Item[];
}

export interface SyncHost extends SyncSlice {
  sync?: SyncState;
}

const pick = (s: SyncSlice): SyncSlice => ({
  txns: s.txns, products: s.products, debts: s.debts, journal: s.journal, closures: s.closures,
  staff: s.staff, rules: s.rules, sellers: s.sellers,
});

export const EMPTY_SLICE: SyncSlice = {
  txns: [], products: [], debts: [], journal: [], closures: [], staff: [], sellers: [],
  rules: { expenseCap: 5000, cancelMin: 2, cancelPerDay: 3 },
};

/** Lignes de journal envoyées à la mise en ligne : l'historique complet resterait sur le téléphone du patron. */
const JOURNAL_UPLOAD = 500;
const RETRY_MS = 30_000;

const seed = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(10));
  let s = "";
  for (const x of b) s += "abcdefghijkmnpqrstuvwxyz23456789"[x % 32];
  return s;
};
const sendKey = (i: Item) => `${itemKey(i)}|${i.u}|${i.del ? 1 : 0}`;

/**
 * @param ownerAllowed sur le téléphone du patron : son Premium autorise-t-il la synchro ?
 *        (sur un téléphone vendeur, c'est la date publiée sur la fiche boutique qui décide)
 */
export function useShopSync<S extends SyncHost>(state: S, setState: Dispatch<SetStateAction<S>>, ownerAllowed = true) {
  const [link, setLink] = useState<ShopLink | null>(() => loadLink());
  const [status, setStatus] = useState<SyncStatus>({ online: false, pending: 0 });
  const linkRef = useRef(link);
  linkRef.current = link;
  const stockDocs = useRef(new Map<string, Item>());
  const inflight = useRef(new Set<string>());
  const deniedRef = useRef(false);
  const [retryTick, setRetryTick] = useState(0);
  /** Date de fin du Premium publiée par le patron sur la fiche boutique (undefined = pas publiée) */
  const [shopUntil, setShopUntil] = useState<number | null | undefined>(undefined);
  /** La fiche boutique a été lue au moins une fois */
  const [shopRead, setShopRead] = useState(false);
  const allowed = link?.role === "staff" ? shopSyncAllowed(shopUntil) : ownerAllowed;

  // Fiche boutique (fin du Premium), suivie même quand la synchro est en pause, pour reprendre seule
  useEffect(() => {
    if (!link) return;
    let stop: (() => void) | null = null;
    let alive = true;
    setShopRead(false);
    watchShop(link.shopId, (s) => {
      if (!alive) return;
      setShopUntil(s.premiumUntil);
      setShopRead(true);
    })
      .then((fn) => (alive ? (stop = fn) : fn()))
      .catch(() => undefined);
    return () => {
      alive = false;
      stop?.();
    };
  }, [link?.shopId, link?.uid]);

  /** Mise à jour locale : l'état et ses éléments à envoyer sont enregistrés ensemble. */
  const localUpdate = (fn: SetStateAction<S>) => {
    const l = linkRef.current;
    if (!l) return setState(fn);
    const now = Date.now();
    const sd = seed();
    setState((s) => {
      const n = typeof fn === "function" ? (fn as (x: S) => S)(s) : fn;
      if (n === s) return n;
      const items = diffState(pick(s), pick(n), now, l.uid, sd);
      if (!items.length) return n;
      const cur = n.sync ?? { outbox: [], orphans: [] };
      return { ...n, sync: { ...cur, outbox: compactOutbox([...cur.outbox, ...items]) } };
    });
  };

  // Réception (en pause si l'abonnement de la boutique est terminé depuis plus de 3 jours)
  useEffect(() => {
    if (!link || !allowed) return;
    let stop: (() => void) | null = null;
    let alive = true;
    stockDocs.current = new Map();
    listenItems(
      link.shopId,
      (changed, removed) => {
        if (!alive) return;
        for (const k of removed) stockDocs.current.delete(k);
        const other: Item[] = [];
        for (const i of changed) {
          if (i.kind === "stock") stockDocs.current.set(itemKey(i), i);
          else other.push(i);
        }
        const totals = stockTotals(stockDocs.current.values());
        const knownStock = new Set(stockDocs.current.keys());
        setState((s) => {
          const outbox = s.sync?.outbox ?? [];
          const pending = new Set(outbox.filter((i) => i.kind !== "stock").map(itemKey));
          const r = applyRemote(pick(s), other, pending, s.sync?.orphans ?? []);
          const pendingStock = outbox.filter((i) => i.kind === "stock" && !knownStock.has(itemKey(i)));
          const products = applyStock(r.state.products, totals, pendingStock);
          return { ...s, ...r.state, products, sync: { outbox, orphans: r.orphans } };
        });
      },
      (st) => {
        if (!alive) return;
        deniedRef.current = Boolean(st.denied);
        setStatus(st);
        // Vendeur suspendu (ou réseau en erreur) : on réessaie, pour reprendre dès la réactivation
        if (st.denied || st.error) window.setTimeout(() => alive && setRetryTick((t) => t + 1), RETRY_MS);
      },
    )
      .then((fn) => {
        if (alive) stop = fn;
        else fn();
      })
      .catch((e: Error) => {
        if (!alive) return;
        setStatus({ online: false, pending: 0, error: e.message });
        window.setTimeout(() => alive && setRetryTick((t) => t + 1), RETRY_MS);
      });
    return () => {
      alive = false;
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.shopId, link?.uid, retryTick, allowed]);

  // Envoi de la file
  const outbox = state.sync?.outbox;
  useEffect(() => {
    const l = link;
    if (!l || !allowed || !outbox?.length) return;
    for (const item of outbox) {
      const k = sendKey(item);
      if (inflight.current.has(k)) continue;
      inflight.current.add(k);
      writeItem(l.shopId, item)
        .then(() => {
          inflight.current.delete(k);
          setState((s) => (s.sync ? { ...s, sync: { ...s.sync, outbox: s.sync.outbox.filter((x) => sendKey(x) !== k) } } : s));
        })
        .catch((e: { code?: string; message?: string }) => {
          inflight.current.delete(k);
          const denied = e.code === "permission-denied";
          if (denied && !deniedRef.current) {
            // Refus définitif (déjà enregistré, ou action interdite) : on retire l'élément
            setState((s) => (s.sync ? { ...s, sync: { ...s.sync, outbox: s.sync.outbox.filter((x) => sendKey(x) !== k) } } : s));
          } else {
            // Vendeur suspendu ou erreur passagère : l'élément reste, nouvel essai plus tard
            window.setTimeout(() => setRetryTick((t) => t + 1), RETRY_MS);
          }
        });
    }
    setStatus((s) => ({ ...s, pending: outbox.length }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox, link, retryTick, allowed]);

  /**
   * Rattache ce téléphone à une boutique.
   * - "upload" : l'état local part dans le cloud (1er appareil du patron) ;
   * - "replace" : l'appelant vient de remettre l'état à zéro ; tout arrive de la boutique.
   */
  const attach = (l: ShopLink, mode: "upload" | "replace") => {
    linkRef.current = l;
    saveLink(l);
    setLink(l);
    if (mode === "upload") {
      const now = Date.now();
      const sd = seed();
      setState((s) => {
        const keepJournal = { ...pick(s), journal: s.journal.slice(0, JOURNAL_UPLOAD) };
        const items = diffState(EMPTY_SLICE, keepJournal, now, l.uid, sd);
        return { ...s, sync: { outbox: items, orphans: [] } };
      });
    } else {
      setState((s) => ({ ...s, sync: { outbox: [], orphans: [] } }));
    }
  };

  const detach = () => {
    linkRef.current = null;
    saveLink(null);
    setLink(null);
    inflight.current.clear();
    setStatus({ online: false, pending: 0 });
    setState((s) => ({ ...s, sync: undefined }));
  };

  return {
    link,
    status: { ...status, pending: outbox?.length ?? 0, paused: Boolean(link) && !allowed, ...(link && !allowed ? { online: false } : {}) },
    shopUntil,
    shopRead,
    localUpdate,
    attach,
    detach,
  };
}
