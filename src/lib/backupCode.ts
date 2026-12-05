/**
 * Codes de sauvegarde cloud.
 * Le code fort est tiré au hasard par l'app (IVC-XXXX-XXXX-XXXX, ~59 bits) : impossible à deviner.
 * Les anciens codes choisis à la main restent lisibles pour la restauration, puis migrent.
 */

/** Sans 0, O, 1, I, L : rien à confondre en recopiant le code. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const STRONG = /^IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

function randomChars(n: number): string {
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
