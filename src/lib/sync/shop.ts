/**
 * Opérations réseau de la boutique connectée : compte Google du patron, création de la boutique,
 * invitations, arrivée d'un vendeur, écoute et écriture des éléments.
 */
import { auth, firestore } from "./fb";
import { itemKey, type Item } from "./engine";
import { INVITE_HOURS, inviteCode, inviteLink, normalizeInvite, validStaffName } from "./invite";

export const shopIdFor = (uid: string) => `s-${uid}`;

export interface OwnerConnect {
  shopId: string;
  uid: string;
  shopName: string;
  /** false : la boutique existait déjà (2e appareil du patron) */
  created: boolean;
}

/** Charge la connexion à l'avance : sur réseau lent, la fenêtre Google s'ouvre trop tard après le clic et le téléphone la bloque. */
export async function preloadOwnerLogin(): Promise<void> {
  await Promise.all([auth(), import("firebase/auth")]);
}

/** Connexion Google du patron, puis création (ou reprise) de sa boutique. */
export async function connectOwner(shopName: string, currency: string, ownerName: string): Promise<OwnerConnect> {
  const au = await auth();
  const { GoogleAuthProvider, signInWithPopup, signOut } = await import("firebase/auth");
  if (au.currentUser?.isAnonymous) await signOut(au);
  let user = au.currentUser;
  if (!user) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    user = (await signInWithPopup(au, provider)).user;
  }
  const db = await firestore();
  const { doc, getDoc, writeBatch } = await import("firebase/firestore");
  const shopId = shopIdFor(user.uid);
  const ref = doc(db, "shops", shopId);
  const snap = await getDoc(ref);
  if (snap.exists()) return { shopId, uid: user.uid, shopName: String(snap.data().name ?? shopName), created: false };
  const b = writeBatch(db);
  b.set(ref, { name: shopName, currency, ownerUid: user.uid, created: Date.now() });
  b.set(doc(db, `shops/${shopId}/members/${user.uid}`), { role: "owner", name: ownerName, joined: Date.now() });
  await b.commit();
  return { shopId, uid: user.uid, shopName, created: true };
}

/** La boutique en ligne ne contient encore rien (première mise en ligne interrompue). Demande toujours le serveur. */
export async function shopIsEmpty(shopId: string): Promise<boolean> {
  const db = await firestore();
  const { collection, getDocsFromServer, limit, query } = await import("firebase/firestore");
  return (await getDocsFromServer(query(collection(db, `shops/${shopId}/items`), limit(1)))).empty;
}

/** Après un refus : ce que le serveur a pour cet élément (null = rien). Lève une erreur si le serveur ne nous laisse pas lire (suspendu, hors ligne). */
export async function serverItem(shopId: string, i: Item): Promise<Item | null> {
  const db = await firestore();
  const { doc, getDocFromServer } = await import("firebase/firestore");
  const d = await getDocFromServer(doc(db, `shops/${shopId}/items/${itemKey(i)}`));
  return d.exists() ? (d.data() as Item) : null;
}

export interface Invite {
  code: string;
  /** Marque d'accès écrite sur la fiche du vendeur : visible de l'équipe, elle ne permet pas de rejoindre */
  grant: string;
  link: string;
  expires: number;
}

export async function createInvite(shopId: string, name: string): Promise<Invite> {
  if (!validStaffName(name)) throw new Error("Prénom invalide (2 lettres minimum, sans / ni ~)");
  const db = await firestore();
  const { doc, setDoc } = await import("firebase/firestore");
  const code = inviteCode();
  const grant = inviteCode() + inviteCode();
  const expires = Date.now() + INVITE_HOURS * 3600_000;
  await setDoc(doc(db, "invites", code), { shopId, name: name.trim(), expires, used: false, grant });
  return { code, grant, link: inviteLink(code), expires };
}

export interface JoinResult {
  shopId: string;
  uid: string;
  name: string;
  invite: string;
  shopName: string;
  currency: string;
}

/** Un vendeur rejoint la boutique : connexion anonyme, fiche membre et invitation consommée en un seul lot. */
export async function joinShop(rawCode: string): Promise<JoinResult> {
  const code = normalizeInvite(rawCode);
  if (code.length !== 8) throw new Error("Le code d'invitation a 8 caractères");
  const au = await auth();
  const { signInAnonymously, signOut } = await import("firebase/auth");
  // Toujours une identité neuve : un téléphone qui a quitté la boutique (PIN oublié, suspension) peut revenir
  if (au.currentUser) await signOut(au);
  const user = (await signInAnonymously(au)).user;
  const db = await firestore();
  const { doc, getDoc, getDocFromServer, writeBatch } = await import("firebase/firestore");
  let inv;
  try {
    inv = await getDocFromServer(doc(db, "invites", code));
  } catch {
    throw new Error("Pas de connexion : il faut du réseau pour rejoindre la boutique");
  }
  if (!inv.exists()) throw new Error("Code inconnu : vérifie-le avec ton patron");
  const d = inv.data() as { shopId: string; name: string; expires: number; used: boolean; usedBy?: string; grant?: string };
  if (d.used) throw new Error("Ce code a déjà servi : demande un nouveau code à ton patron");
  if (d.expires < Date.now()) throw new Error("Ce code a expiré : demande un nouveau code à ton patron");
  const grant = d.grant ?? code;
  const b = writeBatch(db);
  b.set(doc(db, `shops/${d.shopId}/members/${user.uid}`), { role: "staff", name: d.name, invite: grant, code, joined: Date.now() });
  b.update(doc(db, "invites", code), { used: true, usedBy: user.uid });
  await b.commit();
  const shop = await getDoc(doc(db, "shops", d.shopId));
  const s = shop.data() as { name?: string; currency?: string } | undefined;
  return { shopId: d.shopId, uid: user.uid, name: d.name, invite: grant, shopName: s?.name ?? "Boutique", currency: s?.currency ?? "XOF" };
}

export interface SyncStatus {
  online: boolean;
  /** Écritures de ce téléphone pas encore confirmées par le serveur */
  pending: number;
  error?: string;
  /** Le serveur refuse l'accès (vendeur suspendu ou retiré) */
  denied?: boolean;
  /** Abonnement de la boutique terminé (plus de 3 jours) : synchro en pause, rien n'est perdu */
  paused?: boolean;
  /** Lignes refusées par la boutique, gardées sur ce téléphone */
  rejected?: number;
}

/** Écoute les éléments de la boutique. Renvoie la fonction d'arrêt. */
export async function listenItems(
  shopId: string,
  onItems: (changed: Item[], removedKeys: string[]) => void,
  onStatus: (s: SyncStatus) => void,
): Promise<() => void> {
  const db = await firestore();
  const { collection, onSnapshot } = await import("firebase/firestore");
  return onSnapshot(
    collection(db, `shops/${shopId}/items`),
    { includeMetadataChanges: true },
    (snap) => {
      const changes = snap.docChanges();
      if (changes.length) {
        onItems(
          changes.filter((c) => c.type !== "removed").map((c) => c.doc.data() as Item),
          changes.filter((c) => c.type === "removed").map((c) => c.doc.id),
        );
      }
      onStatus({ online: !snap.metadata.fromCache, pending: 0 });
    },
    (err) => {
      const denied = (err as { code?: string }).code === "permission-denied";
      onStatus({ online: false, pending: 0, denied, error: denied ? "Accès refusé par la boutique" : err.message });
    },
  );
}

/**
 * Écrit un élément. La promesse se résout quand le serveur l'a confirmé (hors ligne : plus tard,
 * Firestore garde l'écriture en attente dans son cache persistant).
 */
export async function writeItem(shopId: string, i: Item): Promise<void> {
  if (/[/]/.test(i.id)) return; // identifiant inutilisable dans un chemin Firestore : ignoré
  const db = await firestore();
  const { doc, setDoc } = await import("firebase/firestore");
  const data: Record<string, unknown> = { kind: i.kind, id: i.id, v: i.v, u: i.u, by: i.by };
  if (i.del) data.del = true;
  await setDoc(doc(db, `shops/${shopId}/items/${itemKey(i)}`), data);
}

/** Le patron voit les téléphones rattachés à sa boutique. */
export async function listMembers(shopId: string): Promise<{ uid: string; role: string; name: string; joined: number }[]> {
  const db = await firestore();
  const { collection, getDocs } = await import("firebase/firestore");
  const snap = await getDocs(collection(db, `shops/${shopId}/members`));
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as { role: string; name: string; joined: number }) }));
}

export async function signOutDevice(): Promise<void> {
  const au = await auth();
  const { signOut } = await import("firebase/auth");
  await signOut(au);
}

/** Le patron publie la date de fin de son Premium sur la fiche boutique (null = sans fin, 0 = pas de Premium). */
export async function publishShopPremium(shopId: string, premiumUntil: number | null): Promise<void> {
  const db = await firestore();
  const { doc, updateDoc } = await import("firebase/firestore");
  await updateDoc(doc(db, "shops", shopId), { premiumUntil });
}

/** Les téléphones (patron et vendeurs) suivent la fiche boutique : nom et fin du Premium. */
export async function watchShop(
  shopId: string,
  onShop: (s: { name?: string; premiumUntil?: number | null }) => void,
): Promise<() => void> {
  const db = await firestore();
  const { doc, onSnapshot } = await import("firebase/firestore");
  return onSnapshot(
    doc(db, "shops", shopId),
    (snap) => {
      if (snap.exists()) onShop(snap.data() as { name?: string; premiumUntil?: number | null });
    },
    () => undefined,
  );
}
