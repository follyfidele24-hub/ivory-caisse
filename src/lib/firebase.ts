import type { Debt, Product, Txn } from "./store";
import { generateBackupCode, isStrongCode, normalizeCode } from "./backupCode";

/**
 * Sauvegarde cloud via Firebase Firestore.
 * Le code de sauvegarde est généré par l'app (IVC-XXXX-XXXX-XXXX) : s'il perd son téléphone,
 * le commerçant réinstalle l'app, entre son code, et tout revient.
 * Les anciens codes choisis à la main se restaurent encore, puis migrent vers un code fort.
 *
 * Activation : copier les clés du projet Firebase dans .env (voir DEPLOYMENT.md).
 */

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const cloudReady = Boolean(cfg.apiKey && cfg.projectId && cfg.appId);

export interface CloudPayload {
  txns: Txn[];
  debts: Debt[];
  products?: Product[];
  sellers?: string[];
  shop?: string;
  exportedAt: string;
}

async function getDb() {
  if (!cloudReady) throw new Error("Firebase non configuré (clés manquantes dans .env)");
  const { initializeApp, getApps } = await import("firebase/app");
  const { getFirestore } = await import("firebase/firestore");
  const fresh = !getApps().length;
  const app = fresh ? initializeApp(cfg) : getApps()[0];
  const db = getFirestore(app);
  // Tests locaux uniquement : VITE_FIRESTORE_EMULATOR=127.0.0.1:8085 (jamais défini en prod).
  const emu = import.meta.env.VITE_FIRESTORE_EMULATOR as string | undefined;
  if (fresh && emu) {
    const { connectFirestoreEmulator } = await import("firebase/firestore");
    const [host, port] = emu.split(":");
    connectFirestoreEmulator(db, host, Number(port));
  }
  return db;
}

export async function backupToCloud(code: string, payload: CloudPayload): Promise<void> {
  const c = normalizeCode(code);
  if (!isStrongCode(c)) throw new Error("Code de sauvegarde invalide");
  const db = await getDb();
  const { doc, setDoc } = await import("firebase/firestore");
  await setDoc(doc(db, "backups", c), payload);
}

export async function restoreFromCloud(code: string): Promise<CloudPayload | null> {
  const c = normalizeCode(code);
  if (c.length < 4) throw new Error("Code trop court");
  const db = await getDb();
  const { doc, getDoc } = await import("firebase/firestore");
  const snap = await getDoc(doc(db, "backups", c));
  if (!snap.exists()) return null;
  return snap.data() as CloudPayload;
}

export async function deleteCloudBackup(code: string): Promise<void> {
  const db = await getDb();
  const { doc, deleteDoc } = await import("firebase/firestore");
  await deleteDoc(doc(db, "backups", normalizeCode(code)));
}

export interface RestoreResult {
  data: CloudPayload | null;
  /** Nouveau code fort si un ancien code a été migré avec succès, sinon null. */
  newCode: string | null;
}

interface RestoreDeps {
  restore: (code: string) => Promise<CloudPayload | null>;
  backup: (code: string, payload: CloudPayload) => Promise<void>;
  remove: (code: string) => Promise<void>;
  generate: () => string;
}

const realDeps: RestoreDeps = { restore: restoreFromCloud, backup: backupToCloud, remove: deleteCloudBackup, generate: generateBackupCode };

/**
 * Restaure, puis migre un ancien code faible vers un code fort.
 * L'ancien document n'est supprimé qu'après l'écriture réussie du nouveau :
 * une coupure réseau en cours de route ne fait jamais perdre la sauvegarde.
 */
export async function restoreWithMigration(code: string, deps: RestoreDeps = realDeps): Promise<RestoreResult> {
  const c = normalizeCode(code);
  const data = await deps.restore(c);
  if (!data || isStrongCode(c)) return { data, newCode: null };
  const fresh = deps.generate();
  try {
    await deps.backup(fresh, data);
  } catch {
    return { data, newCode: null };
  }
  try {
    await deps.remove(c);
  } catch {
    /* l'ancien document reste : sans conséquence, le nouveau code est valide */
  }
  return { data, newCode: fresh };
}
