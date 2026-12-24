import { beforeEach, describe, expect, test } from "vitest";
import { FREE_TRIES, guarded, pinWait, waitLeft } from "./pinGuard";

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  };
});
const T = 1_800_000_000_000;

describe("frein sur les PIN", () => {
  test("5 erreurs : pause, et même le bon PIN est refusé pendant la pause", () => {
    let locks = 0;
    for (let i = 0; i < FREE_TRIES; i++) expect(guarded("patron", () => false, () => locks++, T)).toBe(false);
    expect(locks).toBe(1);
    expect(pinWait("patron", T)).toBe(30);
    expect(guarded("patron", () => true, undefined, T + 1000)).toBe(false);
    expect(guarded("patron", () => true, undefined, T + 31_000)).toBe(true);
    expect(pinWait("patron", T + 31_000)).toBe(0);
  });
  test("les pauses s'allongent jusqu'à 15 min", () => {
    let now = T;
    const waits: number[] = [];
    for (let i = 0; i < 10; i++) {
      guarded("patron", () => false, undefined, now);
      const w = pinWait("patron", now);
      if (w) waits.push(w);
      now += w * 1000 + 1;
    }
    expect(waits).toEqual([30, 60, 300, 900, 900, 900]);
  });
  test("un bon PIN remet le compteur à zéro ; chaque personne a le sien", () => {
    for (let i = 0; i < 4; i++) guarded("patron", () => false, undefined, T);
    expect(guarded("patron", () => true, undefined, T)).toBe(true);
    for (let i = 0; i < 4; i++) guarded("patron", () => false, undefined, T);
    expect(pinWait("patron", T)).toBe(0);
    for (let i = 0; i < 5; i++) guarded("vendeur:Awa", () => false, undefined, T);
    expect(pinWait("patron", T)).toBe(0);
  });
  test("horloge reculée : jamais plus que la pause maximale ; stockage abîmé : pas de plantage", () => {
    expect(waitLeft({ fails: 5, until: T + 1e12 }, T)).toBe(900);
    mem.set("ivorycaisse_pin_guard", "{abîmé");
    expect(guarded("patron", () => true, undefined, T)).toBe(true);
  });
});
