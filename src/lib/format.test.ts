import { expect, test } from "vitest";
import { uid } from "./format";

test("identifiants assez longs et aléatoires pour plusieurs téléphones", () => {
  const ids = Array.from({ length: 20000 }, uid);
  expect(new Set(ids).size).toBe(20000);
  for (const id of ids.slice(0, 50)) expect(id).toMatch(/^[a-z0-9]{12}$/);
});
