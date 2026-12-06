/**
 * Relie le magasin local à la boutique connectée :
 * - chaque changement local est traduit en éléments et écrit (file hors ligne Firestore) ;
 * - chaque arrivée distante est fusionnée dans l'état local.
 * Sans boutique connectée, ce crochet ne fait rien et ne charge pas Firebase.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { applyRemote, diffState, markLocal, type Item, type SyncSlice } from "./engine";
import { loadLink, saveLink, type LinkState, type ShopLink } from "./link";
import { listenItems, writeItems, type SyncStatus } from "./shop";

export interface SyncSliceHost extends SyncSlice {
  [k: string]: unknown;
}

const pick = (s: SyncSlice): SyncSlice => ({
  txns: s.txns, products: s.products, debts: s.debts, journal: s.journal, closures: s.closures,
  staff: s.staff, rules: s.rules, sellers: s.sellers,
});

export const EMPTY_SLICE: SyncSlice = {
  txns: [], products: [], debts: [], journal: [], closures: [], staff: [], sellers: [],
  rules: { expenseCap: 5000, cancelMin: 2, cancelPerDay: 3 },
};

/** Sur le téléphone d'un vendeur, son PIN reste local : on le remet sur sa fiche après chaque fusion. */
function keepOwnPin<S extends SyncSlice>(s: S, link: ShopLink | null): S {
  if (link?.role !== "staff" || !link.member || !link.pin) return s;
  const me = s.staff.find((x) => x.name === link.member);
  if (!me || me.pin === link.pin) return s;
  return { ...s, staff: s.staff.map((x) => (x.name === link.member ? { ...x, pin: link.pin! } : x)) };
}

export function useShopSync<S extends SyncSlice>(state: S, setState: Dispatch<SetStateAction<S>>) {
  const [ls, setLs] = useState<LinkState>(loadLink);
  const [status, setStatus] = useState<SyncStatus>({ online: false, pending: 0 });
  const metaRef = useRef(ls.meta);
  const snapRef = useRef<SyncSlice>(pick(state));
  const linkRef = useRef<ShopLink | null>(ls.link);
  linkRef.current = ls.link;

  const persistMeta = () => saveLink({ link: linkRef.current, meta: metaRef.current });

  // Écoute de la boutique
  useEffect(() => {
    const link = ls.link;
    if (!link) return;
    let stop: (() => void) | null = null;
    let alive = true;
    listenItems(
      link.shopId,
      (items: Item[]) => {
        if (!alive) return;
        const m0 = metaRef.current;
        const snap = applyRemote(snapRef.current, items, m0);
        snapRef.current = keepOwnPin(snap.state, linkRef.current);
        metaRef.current = snap.meta;
        persistMeta();
        setState((s) => keepOwnPin({ ...s, ...applyRemote(pick(s), items, m0).state }, linkRef.current));
      },
      (st) => alive && setStatus(st),
    )
      .then((fn) => {
        if (alive) stop = fn;
        else fn();
      })
      .catch((e: Error) => alive && setStatus({ online: false, pending: 0, error: e.message }));
    return () => {
      alive = false;
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ls.link?.shopId, ls.link?.uid]);

  // Envoi des changements locaux
  useEffect(() => {
    const link = linkRef.current;
    const next = pick(state);
    if (!link) {
      snapRef.current = next;
      return;
    }
    const items = diffState(snapRef.current, next, Date.now(), link.uid);
    snapRef.current = next;
    if (!items.length) return;
    metaRef.current = markLocal(metaRef.current, items);
    persistMeta();
    void writeItems(link.shopId, items, (e) => setStatus((s) => ({ ...s, error: e.message })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  /**
   * Rattache ce téléphone à une boutique.
   * - "upload" : l'état local actuel part dans le cloud (1er appareil du patron) ;
   * - un état de départ : l'appelant vient de mettre l'état local à cette valeur, rien n'est envoyé,
   *   tout arrive de la boutique (vendeur, ou 2e appareil du patron).
   */
  const attach = (link: ShopLink, start: "upload" | SyncSlice) => {
    const upload = start === "upload";
    metaRef.current = { versions: {}, applied: [], orphans: [] };
    snapRef.current = upload ? EMPTY_SLICE : pick(start);
    linkRef.current = link;
    saveLink({ link, meta: metaRef.current });
    setLs({ link, meta: metaRef.current });
    if (upload) setState((s) => ({ ...s })); // déclenche l'envoi de tout l'état
  };

  const detach = () => {
    linkRef.current = null;
    metaRef.current = { versions: {}, applied: [], orphans: [] };
    saveLink({ link: null, meta: metaRef.current });
    setLs({ link: null, meta: metaRef.current });
    setStatus({ online: false, pending: 0 });
  };

  return { link: ls.link, status, attach, detach };
}
