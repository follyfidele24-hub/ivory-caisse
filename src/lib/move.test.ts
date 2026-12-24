import { describe, expect, test } from "vitest";
import { MOVE_VERSION, NEW_ORIGIN, OLD_ORIGIN, isOldHost, pickForMove, readMove, targetAccepts } from "./move";

const sale = { id: "t1", kind: "in", amount: 1000 };

describe("ancienne adresse", () => {
  test("Netlify est l'ancienne adresse, Cloudflare la nouvelle", () => {
    expect(isOldHost("ivory-caisse.netlify.app")).toBe(true);
    expect(isOldHost("ivory-caisse-app--ivory-caisse.netlify.app")).toBe(true);
    expect(isOldHost("ivory-caisse.pages.dev")).toBe(false);
    expect(isOldHost("localhost")).toBe(false);
  });
  test("les deux adresses sont fixes", () => {
    expect(OLD_ORIGIN).toBe("https://ivory-caisse.netlify.app");
    expect(NEW_ORIGIN).toBe("https://ivory-caisse.pages.dev");
  });
});

describe("ce qui déménage", () => {
  test("toutes les clés de la caisse partent, sauf la liaison boutique et les compteurs de visite", () => {
    const all = {
      ivorycaisse_v4: "{}",
      ivorycaisse_device: "abc",
      ivorycaisse_backup_code: "IVC-AAAA-BBBB-CCCC",
      ivorycaisse_pay_pending: "[]",
      ivorycaisse_actor: "Awa",
      ivorycaisse_shop: "{\"shopId\":\"s-1\"}",
      ivorycaisse_fresh_join: "1",
      ivorycaisse_sid: "x",
      ivorycaisse_sping: "y",
      autre_appli: "z",
    };
    expect(Object.keys(pickForMove(all)).sort()).toEqual(
      ["ivorycaisse_actor", "ivorycaisse_backup_code", "ivorycaisse_device", "ivorycaisse_pay_pending", "ivorycaisse_v4"],
    );
  });
});

describe("message reçu par la nouvelle adresse", () => {
  const good = { type: "ivc-move", v: MOVE_VERSION, data: { ivorycaisse_v4: "{}" } };
  test("accepté seulement s'il vient de l'ancienne adresse", () => {
    expect(readMove(good, OLD_ORIGIN)).toEqual({ ivorycaisse_v4: "{}" });
    expect(readMove(good, "https://pirate.example")).toBeNull();
  });
  test("refusé si la forme est mauvaise ou si une clé étrangère s'y glisse", () => {
    expect(readMove({ ...good, type: "autre" }, OLD_ORIGIN)).toBeNull();
    expect(readMove({ ...good, v: 99 }, OLD_ORIGIN)).toBeNull();
    expect(readMove({ ...good, data: { ivorycaisse_v4: 3 } }, OLD_ORIGIN)).toBeNull();
    expect(readMove({ ...good, data: { cle_etrangere: "x" } }, OLD_ORIGIN)).toBeNull();
    expect(readMove({ ...good, data: { ivorycaisse_shop: "{}" } }, OLD_ORIGIN)).toBeNull();
    expect(readMove(null, OLD_ORIGIN)).toBeNull();
  });
  test("refusé sans données de caisse", () => {
    expect(readMove({ ...good, data: {} }, OLD_ORIGIN)).toBeNull();
  });
});

describe("la nouvelle adresse n'écrase jamais une vraie caisse", () => {
  test("vide ou jamais ouverte : accepte", () => {
    expect(targetAccepts(null)).toBe(true);
    expect(targetAccepts(JSON.stringify({ txns: [], debts: [], products: [] }))).toBe(true);
  });
  test("données d'exemple seulement : accepte", () => {
    expect(targetAccepts(JSON.stringify({ profile: { demo: true }, txns: [sale], debts: [], products: [] }))).toBe(true);
  });
  test("données d'exemple mais une vraie vente saisie : refuse", () => {
    expect(targetAccepts(JSON.stringify({ profile: { demo: true }, txns: [sale], debts: [], products: [], journal: [{ action: "sale" }] }))).toBe(false);
  });
  test("déjà des ventes, crédits ou articles réels : refuse", () => {
    expect(targetAccepts(JSON.stringify({ profile: { demo: false }, txns: [sale], debts: [], products: [] }))).toBe(false);
    expect(targetAccepts(JSON.stringify({ txns: [], debts: [{ id: "d" }], products: [] }))).toBe(false);
    expect(targetAccepts(JSON.stringify({ txns: [], debts: [], products: [{ id: "p" }] }))).toBe(false);
  });
  test("illisible : refuse, par prudence", () => {
    expect(targetAccepts("{pas du json")).toBe(false);
  });
});
