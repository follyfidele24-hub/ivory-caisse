/** Lien entre ce téléphone et une boutique connectée (la file d'envoi, elle, est enregistrée avec l'état de caisse). */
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

const KEY = "ivorycaisse_shop";

export function loadLink(): ShopLink | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ShopLink) : null;
  } catch {
    return null;
  }
}

export function saveLink(l: ShopLink | null): void {
  try {
    if (!l) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* stockage bloqué : le lien sera redemandé */
  }
}
