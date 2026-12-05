import { describe, expect, test } from "vitest";
import { generateBackupCode, isStrongCode, normalizeCode } from "./backupCode";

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
