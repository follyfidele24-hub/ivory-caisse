/**
 * Codes de sauvegarde cloud.
 * Le code fort est tiré au hasard par l'app (IVC-XXXX-XXXX-XXXX, ~59 bits) : impossible à deviner.
 * Les anciens codes choisis à la main restent lisibles pour la restauration, puis migrent.
 */

/** Sans 0, O, 1, I, L : rien à confondre en recopiant le code. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const STRONG = /^IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

export function randomChars(n: number): string {
  // Rejet des octets >= 248 (8 × 31) : chaque caractère est équiprobable.
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < n) {
    const bytes = crypto.getRandomValues(new Uint8Array(n * 2));
    for (const b of bytes) {
      if (b < limit && out.length < n) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export function generateBackupCode(): string {
  const c = randomChars(12);
  return `IVC-${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}

export function normalizeCode(input: string): string {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compact.length === 15 && compact.startsWith("IVC")) {
    return `IVC-${compact.slice(3, 7)}-${compact.slice(7, 11)}-${compact.slice(11, 15)}`;
  }
  return input.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
}

export function isStrongCode(code: string): boolean {
  return STRONG.test(code);
}

type KV = Pick<Storage, "getItem" | "setItem">;
const SAVED_KEY = "ivorycaisse_backup_code";
const defaultStore = (): KV | null => (typeof localStorage === "undefined" ? null : localStorage);

/** Garde le code sur le téléphone pour le réafficher après un redémarrage. */
export function rememberBackupCode(code: string, store: KV | null = defaultStore()): void {
  try {
    store?.setItem(SAVED_KEY, code);
  } catch {
    /* stockage bloqué : le code reste affiché pour cette session */
  }
}

export function savedBackupCode(store: KV | null = defaultStore()): string | null {
  try {
    const v = store?.getItem(SAVED_KEY) ?? null;
    return v && isStrongCode(v) ? v : null;
  } catch {
    return null;
  }
}

/** « Tout réinitialiser » : le code ne doit pas suivre le téléphone chez un autre utilisateur. */
export function forgetBackupCode(store: Pick<Storage, "removeItem"> | null = defaultStore() as Storage | null): void {
  try {
    store?.removeItem(SAVED_KEY);
  } catch {
    /* rien à faire */
  }
}

/** Une caisse vide ne doit jamais écraser la seule copie cloud (après « Repartir à zéro », par exemple). */
export function isEmptyBackup(p: { txns: unknown[]; debts: unknown[]; products?: unknown[] }): boolean {
  return p.txns.length === 0 && p.debts.length === 0 && (p.products?.length ?? 0) === 0;
}
