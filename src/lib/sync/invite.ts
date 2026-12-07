/** Invitations des vendeurs : code court, lien à scanner avec l'appareil photo, validité 48 h. */
import { randomChars } from "../backupCode";

export const INVITE_HOURS = 48;
const BASE = "https://ivory-caisse.pages.dev/";

export const inviteCode = (): string => randomChars(8);
export const normalizeInvite = (input: string): string => input.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const inviteLink = (code: string): string => `${BASE}?rejoindre=${code}`;

export function inviteFromUrl(href: string): string | null {
  try {
    const c = new URL(href).searchParams.get("rejoindre");
    return c ? normalizeInvite(c) : null;
  } catch {
    return null;
  }
}

/** Le prénom sert d'identifiant dans Firestore : pas de « / » ni de « ~ ». */
export const validStaffName = (name: string): boolean => name.trim().length >= 2 && !/[/~]/.test(name);
