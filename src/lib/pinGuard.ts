/**
 * Frein contre les essais de PIN en série (un PIN à 4 chiffres n'a que 10 000 combinaisons).
 * 5 erreurs : pause de 30 s, puis 1, 5 et 15 min. Le compteur est enregistré sur le téléphone :
 * recharger la page ne le remet pas à zéro. Un bon PIN l'efface.
 */
export const FREE_TRIES = 5;
export const WAITS_S = [30, 60, 300, 900];
const KEY = "ivorycaisse_pin_guard";

export interface Guard {
  fails: number;
  until: number;
}
type Guards = Record<string, Guard>;

export function nextGuard(g: Guard | undefined, now: number): Guard {
  const fails = (g?.fails ?? 0) + 1;
  if (fails < FREE_TRIES) return { fails, until: 0 };
  const wait = WAITS_S[Math.min(fails - FREE_TRIES, WAITS_S.length - 1)];
  return { fails, until: now + wait * 1000 };
}

/** Secondes d'attente restantes. Une horloge reculée ne bloque jamais plus longtemps que la pause maximale. */
export function waitLeft(g: Guard | undefined, now: number): number {
  if (!g || g.until <= now) return 0;
  return Math.min(Math.ceil((g.until - now) / 1000), WAITS_S[WAITS_S.length - 1]);
}

function read(): Guards {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Guards) : {};
  } catch {
    return {};
  }
}
function write(g: Guards) {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch {
    /* mémoire pleine : le PIN reste demandé */
  }
}

export const OWNER_GUARD = "patron";
export const RECOVER_GUARD = "secours";
export const staffGuard = (name: string) => `vendeur:${name}`;

export const pinWait = (id: string, now = Date.now()) => waitLeft(read()[id], now);

/** Vérifie un code sous protection. onLock est appelé quand une pause démarre. */
export function guarded(id: string, check: () => boolean, onLock?: () => void, now = Date.now()): boolean {
  const all = read();
  if (waitLeft(all[id], now) > 0) return false;
  if (check()) {
    if (all[id]) {
      delete all[id];
      write(all);
    }
    return true;
  }
  all[id] = nextGuard(all[id], now);
  write(all);
  if (all[id].until > now) onLock?.();
  return false;
}

export const waitLabel = (s: number) => (s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`);
