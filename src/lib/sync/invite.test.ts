import { expect, test } from "vitest";
import { inviteCode, inviteFromUrl, inviteLink, normalizeInvite, validStaffName } from "./invite";

test("code d'invitation : 8 caractères sans ambiguïté", () => {
  for (let i = 0; i < 300; i++) expect(inviteCode()).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
});

test("lien d'invitation et lecture depuis l'URL", () => {
  const link = inviteLink("K7P2M9XA");
  expect(link).toBe("https://ivory-caisse.pages.dev/?rejoindre=K7P2M9XA");
  expect(inviteFromUrl(link)).toBe("K7P2M9XA");
  expect(inviteFromUrl("https://ivory-caisse.pages.dev/?rejoindre=k7p2-m9xa")).toBe("K7P2M9XA");
  expect(inviteFromUrl("https://ivory-caisse.pages.dev/")).toBeNull();
});

test("code tapé à la main : majuscules, sans espaces ni tirets", () => {
  expect(normalizeInvite(" k7p2 m9xa ")).toBe("K7P2M9XA");
  expect(normalizeInvite("k7p2-m9xa")).toBe("K7P2M9XA");
});

test("prénom de vendeur utilisable comme identifiant", () => {
  expect(validStaffName("Awa")).toBe(true);
  expect(validStaffName("Awa/2")).toBe(false);
  expect(validStaffName("a~b")).toBe(false);
  expect(validStaffName(" ")).toBe(false);
});
