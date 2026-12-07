/**
 * Accès Firebase partagé (chargé à la demande : aucun octet Firebase sans boutique connectée ni sauvegarde cloud).
 * Firestore garde un cache persistant : les ventes faites hors ligne partent seules au retour du réseau.
 */
import type { FirebaseApp } from "firebase/app";
import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const cloudReady = Boolean(cfg.apiKey && cfg.projectId && cfg.appId);

let appP: Promise<FirebaseApp> | null = null;
let dbP: Promise<Firestore> | null = null;
let authP: Promise<Auth> | null = null;

function app(): Promise<FirebaseApp> {
  if (!cloudReady) return Promise.reject(new Error("Firebase non configuré (clés manquantes)"));
  appP ??= import("firebase/app").then(({ initializeApp, getApps }) => (getApps().length ? getApps()[0] : initializeApp(cfg)));
  return appP;
}

export function firestore(): Promise<Firestore> {
  dbP ??= (async () => {
    const a = await app();
    /* Au redémarrage, la session (Google du patron, anonyme du vendeur) est restaurée de façon asynchrone :
       sans cette attente, les premières lectures partent sans identité et sont refusées par les règles. */
    await auth();
    const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache, connectFirestoreEmulator } =
      await import("firebase/firestore");
    let db: Firestore;
    try {
      db = initializeFirestore(a, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        ignoreUndefinedProperties: true,
      });
    } catch {
      // Navigateur sans IndexedDB (mode privé strict) : cache en mémoire
      db = initializeFirestore(a, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
    }
    // Tests locaux uniquement : VITE_FIRESTORE_EMULATOR=127.0.0.1:8080 (jamais défini en prod).
    const emu = import.meta.env.VITE_FIRESTORE_EMULATOR as string | undefined;
    if (emu) {
      const [host, port] = emu.split(":");
      connectFirestoreEmulator(db, host, Number(port));
    }
    return db;
  })();
  return dbP;
}

export function auth(): Promise<Auth> {
  authP ??= (async () => {
    const a = await app();
    const { getAuth, connectAuthEmulator } = await import("firebase/auth");
    const au = getAuth(a);
    // Tests locaux uniquement : VITE_AUTH_EMULATOR=http://127.0.0.1:9099
    const emu = import.meta.env.VITE_AUTH_EMULATOR as string | undefined;
    if (emu) connectAuthEmulator(au, emu, { disableWarnings: true });
    await au.authStateReady();
    return au;
  })();
  return authP;
}
