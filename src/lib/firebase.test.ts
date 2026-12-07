import { describe, expect, test } from "vitest";
import { backupToCloud, restoreWithMigration, type CloudPayload } from "./firebase";

const payload: CloudPayload = { txns: [], debts: [], exportedAt: "2026-12-05T00:00:00Z" };

function fakeStore(initial: Record<string, CloudPayload>, failWrite: boolean | "hang" = false) {
  const docs = { ...initial };
  return {
    docs,
    deps: {
      restore: async (c: string) => docs[c] ?? null,
      backup: async (c: string, p: CloudPayload) => {
        if (failWrite === "hang") return new Promise<void>(() => {});
        if (failWrite) throw new Error("réseau");
        docs[c] = p;
      },
      generate: () => "IVC-7KQ2-M9XA-P4TD",
    },
  };
}

describe("sauvegarde cloud", () => {
  test("refuse d'écrire sous un code faible", async () => {
    await expect(backupToCloud("awa-26", payload)).rejects.toThrow("Code de sauvegarde invalide");
  });

  test("ancien code : restaure, migre vers un code fort, garde l'ancien document", async () => {
    const s = fakeStore({ "awa-26": payload });
    const r = await restoreWithMigration(" Awa-26 ", s.deps);
    expect(r.data).toEqual(payload);
    expect(r.newCode).toBe("IVC-7KQ2-M9XA-P4TD");
    expect(Object.keys(s.docs).sort()).toEqual(["IVC-7KQ2-M9XA-P4TD", "awa-26"]);
  });

  test("migration en échec : données rendues, ancien document gardé, pas de nouveau code", async () => {
    const s = fakeStore({ "awa-26": payload }, true);
    const r = await restoreWithMigration("awa-26", s.deps);
    expect(r.data).toEqual(payload);
    expect(r.newCode).toBeNull();
    expect(Object.keys(s.docs)).toEqual(["awa-26"]);
  });

  test("réseau coupé pendant la migration : les données reviennent quand même", async () => {
    const s = fakeStore({ "awa-26": payload }, "hang");
    const r = await restoreWithMigration("awa-26", s.deps, 50);
    expect(r.data).toEqual(payload);
    expect(r.newCode).toBeNull();
  });

  test("code fort : restaure sans migrer", async () => {
    const s = fakeStore({ "IVC-7KQ2-M9XA-P4TD": payload });
    const r = await restoreWithMigration("ivc-7kq2-m9xa-p4td", s.deps);
    expect(r.data).toEqual(payload);
    expect(r.newCode).toBeNull();
  });

  test("code inconnu : aucune donnée, pas d'erreur", async () => {
    const s = fakeStore({});
    const r = await restoreWithMigration("IVC-AAAA-BBBB-CCCC", s.deps);
    expect(r.data).toBeNull();
    expect(r.newCode).toBeNull();
  });
});
