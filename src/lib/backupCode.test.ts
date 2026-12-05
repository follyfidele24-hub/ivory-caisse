import { describe, expect, test } from "vitest";
import { generateBackupCode, isStrongCode, normalizeCode, rememberBackupCode, savedBackupCode } from "./backupCode";

const STRONG = /^IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;

describe("codes de sauvegarde", () => {
  test("format et alphabet sans caractères ambigus", () => {
    for (let i = 0; i < 500; i++) expect(generateBackupCode()).toMatch(STRONG);
  });

  test("pas de doublon sur 10 000 tirages", () => {
    expect(new Set(Array.from({ length: 10000 }, generateBackupCode)).size).toBe(10000);
  });

  test("code fort collé en minuscules, avec espaces ou sans tirets", () => {
    expect(normalizeCode(" ivc-7kq2 m9xa p4td ")).toBe("IVC-7KQ2-M9XA-P4TD");
    expect(normalizeCode("ivc7kq2m9xap4td")).toBe("IVC-7KQ2-M9XA-P4TD");
  });

  test("ancien code normalisé comme avant", () => {
    expect(normalizeCode(" Awa-26 ")).toBe("awa-26");
  });

  test("isStrongCode", () => {
    expect(isStrongCode("IVC-7KQ2-M9XA-P4TD")).toBe(true);
    expect(isStrongCode("awa-26")).toBe(false);
    expect(isStrongCode("IVC-0OIL-M9XA-P4TD")).toBe(false);
  });
});

describe("code mémorisé sur le téléphone", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };

  test("le code fort survit à un redémarrage", () => {
    const s = mem();
    rememberBackupCode("IVC-7KQ2-M9XA-P4TD", s);
    expect(savedBackupCode(s)).toBe("IVC-7KQ2-M9XA-P4TD");
  });

  test("une valeur abîmée n'est pas reprise", () => {
    const s = mem();
    s.setItem("ivorycaisse_backup_code", "awa-26");
    expect(savedBackupCode(s)).toBeNull();
  });

  test("stockage indisponible : pas de plantage", () => {
    const broken = { getItem: () => { throw new Error("bloqué"); }, setItem: () => { throw new Error("bloqué"); }, removeItem: () => {} };
    expect(() => rememberBackupCode("IVC-7KQ2-M9XA-P4TD", broken)).not.toThrow();
    expect(savedBackupCode(broken)).toBeNull();
  });
});
