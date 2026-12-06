/** Lien entre ce téléphone et une boutique connectée, gardé à part des données de caisse. */
import { emptyMeta, type SyncMeta } from "./engine";

export interface ShopLink {
  shopId: string;
  uid: string;
  role: "owner" | "staff";
  /** Prénom du vendeur sur ce téléphone (rôle staff) */
  member?: string;
  shopName: string;
  /** PIN choisi par le vendeur sur ce téléphone : ne quitte jamais l'appareil */
  pin?: string;
}

export interface LinkState {
  link: ShopLink | null;
  meta: SyncMeta;
}

const KEY = "ivorycaisse_sync";

export function loadLink(): LinkState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<LinkState>;
      return { link: p.link ?? null, meta: { ...emptyMeta(), ...(p.meta ?? {}) } };
    }
  } catch {
    /* rien */
  }
  return { link: null, meta: emptyMeta() };
}

export function saveLink(s: LinkState): void {
  try {
    if (!s.link) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage plein ou bloqué : la synchro repartira du cache Firestore */
  }
}
