import type { Item } from "./engine";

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
const STASH = "ivorycaisse_unsent";

interface Stash {
  shopId: string;
  member: string;
  items: Item[];
}
function stashes(): Stash[] {
  try {
    const x = JSON.parse(localStorage.getItem(STASH) ?? "[]") as Stash[];
    return Array.isArray(x) ? x.filter((s) => s && typeof s.shopId === "string" && Array.isArray(s.items)) : [];
  } catch {
    return [];
  }
}

/** Un vendeur quitte la boutique avec des ventes pas encore envoyées : on les met de côté au lieu de les effacer. */
export function stashUnsent(shopId: string, member: string, items: Item[]): void {
  if (!items.length) return;
  const all = stashes();
  const old = all.find((s) => s.shopId === shopId && s.member === member);
  const rest = all.filter((s) => s !== old);
  localStorage.setItem(STASH, JSON.stringify([...rest, { shopId, member, items: [...(old?.items ?? []), ...items] }]));
}
/** Le même prénom revient dans la même boutique : ses ventes mises de côté, à renvoyer avec sa nouvelle identité. */
export function unsentFor(shopId: string, member: string, uid: string): Item[] {
  return (stashes().find((s) => s.shopId === shopId && s.member === member)?.items ?? []).map((i) => ({ ...i, by: uid }));
}
export function clearUnsent(shopId: string, member: string): void {
  try {
    localStorage.setItem(STASH, JSON.stringify(stashes().filter((s) => s.shopId !== shopId || s.member !== member)));
  } catch {
    /* gardé : un renvoi en double est sans effet (mêmes identifiants) */
  }
}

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
