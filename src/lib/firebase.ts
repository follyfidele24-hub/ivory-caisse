import type { Debt, Product, Txn } from "./store";
import { generateBackupCode, isStrongCode, normalizeCode } from "./backupCode";

/**
 * Sauvegarde cloud via Firebase Firestore.
 * Le code de sauvegarde est généré par l'app (IVC-XXXX-XXXX-XXXX) : s'il perd son téléphone,
 * le commerçant réinstalle l'app, entre son code, et tout revient.
 * Les anciens codes choisis à la main se restaurent encore, puis sont recopiés sous un code fort.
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
  // Tests locaux uniquement : VITE_FIRESTORE_EMULATOR=127.0.0.1:8080 (jamais défini en prod).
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

export interface RestoreResult {
  data: CloudPayload | null;
  /** Nouveau code fort si un ancien code a été migré avec succès, sinon null. */
  newCode: string | null;
}

interface RestoreDeps {
  restore: (code: string) => Promise<CloudPayload | null>;
  backup: (code: string, payload: CloudPayload) => Promise<void>;
  generate: () => string;
}

const realDeps: RestoreDeps = { restore: restoreFromCloud, backup: backupToCloud, generate: generateBackupCode };

/** Hors ligne, Firestore n'échoue pas : il attend. Au-delà, on abandonne la migration, pas la restauration. */
export const MIGRATION_TIMEOUT_MS = 8000;

/**
 * Restaure, puis copie une sauvegarde d'ancien code faible sous un code fort.
 * L'ancien document n'est jamais supprimé (les règles l'interdisent) : aucune sauvegarde ne peut être perdue.
 * Si la copie échoue ou traîne (réseau coupé), les données sont rendues quand même, sans nouveau code.
 */
export async function restoreWithMigration(
  code: string,
  deps: RestoreDeps = realDeps,
  timeoutMs: number = MIGRATION_TIMEOUT_MS,
): Promise<RestoreResult> {
  const c = normalizeCode(code);
  const data = await deps.restore(c);
  if (!data || isStrongCode(c)) return { data, newCode: null };
  const fresh = deps.generate();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      deps.backup(fresh, data),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("délai dépassé")), timeoutMs);
      }),
    ]);
  } catch {
    return { data, newCode: null };
  } finally {
    clearTimeout(timer);
  }
  return { data, newCode: fresh };
}
