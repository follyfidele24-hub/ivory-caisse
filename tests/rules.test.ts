/**
 * Règles Firestore de la boutique connectée. À lancer avec l'émulateur : npm run test:rules
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, getDocs, collection, setDoc, updateDoc, writeBatch } from "firebase/firestore";

let env: RulesTestEnvironment;
const S = "shop1";
const HOUR = 3600_000;

const item = (kind: string, id: string, v: unknown, by: string, extra: Record<string, unknown> = {}) => ({ kind, id, v, u: Date.now(), by, ...extra });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-ivory-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
afterAll(async () => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "shops", S), { name: "SWAG DE PANAM", currency: "XOF", ownerUid: "owner", created: 1 });
    await setDoc(doc(db, `shops/${S}/members/owner`), { role: "owner", name: "Fidèle", joined: 1 });
    await setDoc(doc(db, `shops/${S}/members/awa`), { role: "staff", name: "Awa", invite: "OLD", joined: 1 });
    await setDoc(doc(db, `shops/${S}/items/staff~Awa`), item("staff", "Awa", { name: "Awa", active: true, created: 1, invite: "OLD" }, "owner"));
    await setDoc(doc(db, `shops/${S}/members/moussa`), { role: "staff", name: "Moussa", invite: "OLD2", joined: 1 });
    await setDoc(doc(db, `shops/${S}/items/staff~Moussa`), item("staff", "Moussa", { name: "Moussa", active: false, created: 1, invite: "OLD2" }, "owner"));
    await setDoc(doc(db, `shops/${S}/items/stock~mv-1`), item("stock", "mv-1", { pid: "p1", d: 5 }, "owner"));
    await setDoc(doc(db, `shops/${S}/items/txn~t-patron`), item("txn", "t-patron", { a: 1 }, "owner"));
    await setDoc(doc(db, "invites/K7P2M9XA"), { shopId: S, name: "Fatou", expires: Date.now() + 48 * HOUR, used: false });
    await setDoc(doc(db, "invites/EXPIRE22"), { shopId: S, name: "Fatou", expires: Date.now() - HOUR, used: false });
    await setDoc(doc(db, "invites/USED3333"), { shopId: S, name: "Fatou", expires: Date.now() + HOUR, used: true, usedBy: "x" });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
/** Compte Google (les vendeurs, eux, sont anonymes) */
const google = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "google.com" } } as never).firestore();
/** Contenus tels que l'app d'un vendeur les écrit */
const sale = (id: string, over = {}) => ({ id, type: "sale", amount: 500, category: "Vente", note: "Pain", ts: 1, by: "Awa", seller: "Awa", ...over });
const line = (id: string, over = {}) => ({ id, ts: 1, who: "Awa", staff: true, action: "sale", text: "Vente", ...over });
const client = (id: string, over = {}) => ({ id, name: "Koffi", phone: "0700000000", dir: "credit", created: 1, ...over });
const move = (debtId: string, id: string, over = {}) => ({ debtId, list: "entries", move: { id, amount: 1000, note: "", ts: 1, by: "Awa", ...over } });
const put = (uid: string, kind: string, id: string, v: unknown, extra = {}) => setDoc(doc(as(uid), `shops/${S}/items/${kind}~${id}`), item(kind, id, v, uid, extra));

describe("propriétaire", () => {
  test("lit et écrit tous les types", async () => {
    const db = as("owner");
    await assertSucceeds(getDocs(collection(db, `shops/${S}/items`)));
    for (const k of ["txn", "product", "debt", "staff", "rules", "stock", "dmove", "journal", "closure"])
      await assertSucceeds(setDoc(doc(db, `shops/${S}/items/${k}~x1`), item(k, "x1", { a: 1 }, "owner")));
  });
  test("vérifie si sa boutique existe avant de la créer (document absent)", async () => {
    await assertSucceeds(getDoc(doc(as("newowner"), "shops/s-newowner")));
  });
  test("crée sa boutique et sa fiche membre dans le même lot", async () => {
    const db = google("newowner");
    const b = writeBatch(db);
    b.set(doc(db, "shops/s-newowner"), { name: "Boutique", currency: "XOF", ownerUid: "newowner", created: 1 });
    b.set(doc(db, "shops/s-newowner/members/newowner"), { role: "owner", name: "Kouassi", joined: 1 });
    await assertSucceeds(b.commit());
  });
  test("ne peut pas créer une boutique sous un identifiant qui n'est pas le sien", async () => {
    await assertFails(setDoc(doc(google("newowner"), "shops/s-quelquun"), { name: "X", currency: "XOF", ownerUid: "newowner", created: 1 }));
  });
  test("ne lit pas la boutique absente d'un autre", async () => {
    await assertFails(getDoc(doc(as("intrus"), "shops/s-newowner")));
  });
  test("ne peut pas créer une boutique au nom d'un autre", async () => {
    await assertFails(setDoc(doc(google("intrus"), "shops/shop3"), { name: "X", currency: "XOF", ownerUid: "owner", created: 1 }));
  });
  test("crée une invitation pour sa boutique", async () => {
    await assertSucceeds(setDoc(doc(as("owner"), "invites/NEWCODE1"), { shopId: S, name: "Ali", expires: Date.now() + HOUR, used: false }));
  });
});

describe("vendeur actif", () => {
  test("écrit ventes, stock, crédits, journal, clôtures", async () => {
    await assertSucceeds(put("awa", "txn", "a1", sale("a1")));
    await assertSucceeds(put("awa", "txn", "a3", sale("a3", { type: "expense", review: "pending" })));
    await assertSucceeds(put("awa", "stock", "a1", { pid: "p1", d: -1 }));
    await assertSucceeds(put("awa", "debt", "a1", client("a1")));
    await assertSucceeds(put("awa", "dmove", "a1~entries~m1", move("a1", "m1")));
    await assertSucceeds(put("awa", "journal", "a1", line("a1")));
    await assertSucceeds(put("awa", "closure", "a1", line("a1", { expected: 500 })));
  });
  test("refusé sur produits, équipe, règles", async () => {
    const db = as("awa");
    for (const k of ["product", "staff", "rules"])
      await assertFails(setDoc(doc(db, `shops/${S}/items/${k}~a1`), item(k, "a1", { a: 1 }, "awa")));
  });
  test("ne peut pas se réactiver lui-même", async () => {
    await assertFails(setDoc(doc(as("moussa"), `shops/${S}/items/staff~Moussa`), item("staff", "Moussa", { name: "Moussa", active: true, created: 1 }, "moussa")));
  });
  test("ne peut pas signer au nom d'un autre", async () => {
    await assertFails(setDoc(doc(as("awa"), `shops/${S}/items/txn~a2`), item("txn", "a2", sale("a2"), "owner")));
  });
  test("identifiant de document incohérent refusé", async () => {
    await assertFails(setDoc(doc(as("awa"), `shops/${S}/items/txn~zzz`), item("txn", "a2", sale("a2"), "awa")));
  });
  test("variation de stock : ni modifiable ni supprimable", async () => {
    const db = as("owner");
    await assertFails(updateDoc(doc(db, `shops/${S}/items/stock~mv-1`), { v: { pid: "p1", d: 500 } }));
    await assertFails(deleteDoc(doc(db, `shops/${S}/items/stock~mv-1`)));
  });
  test("annuler sa vente : la marque de suppression passe", async () => {
    const db = as("awa");
    await assertSucceeds(setDoc(doc(db, `shops/${S}/items/txn~t9`), item("txn", "t9", sale("t9"), "awa")));
    await assertSucceeds(setDoc(doc(db, `shops/${S}/items/txn~t9`), item("txn", "t9", null, "awa", { del: true })));
  });
  test("lit le nom de la boutique, pas la liste des membres", async () => {
    const db = as("awa");
    await assertSucceeds(getDoc(doc(db, "shops", S)));
    await assertFails(getDocs(collection(db, `shops/${S}/members`)));
  });
});

describe("vendeur malhonnête", () => {
  test("une vente ne peut pas en remplacer une autre", async () => {
    await assertFails(put("awa", "txn", "faux", sale("t-patron", { amount: 1 })));
    await assertFails(put("awa", "journal", "j1", line("j2")));
    await assertFails(put("awa", "dmove", "d1~entries~m1", move("d1", "m2")));
  });
  test("pas de ligne au nom du patron ou d'une collègue", async () => {
    await assertFails(put("awa", "txn", "b1", sale("b1", { by: "Fatou" })));
    await assertFails(put("awa", "journal", "b1", line("b1", { who: "Patron" })));
    await assertFails(put("awa", "journal", "b2", line("b2", { staff: false })));
    await assertFails(put("awa", "closure", "b1", line("b1", { who: "Patron" })));
    await assertFails(put("awa", "dmove", "d1~entries~m1", move("d1", "m1", { by: "Patron" })));
  });
  test("ne valide pas sa propre dépense, pas de montant négatif", async () => {
    await assertFails(put("awa", "txn", "c1", sale("c1", { type: "expense", review: "ok" })));
    await assertFails(put("awa", "txn", "c2", sale("c2", { amount: -500 })));
  });
  test("ne réécrit pas le montant de sa vente", async () => {
    await assertSucceeds(put("awa", "txn", "c3", sale("c3")));
    await assertFails(put("awa", "txn", "c3", sale("c3", { amount: 1 })));
  });
  test("crédit client : ni suppression ni changement, seulement la relance", async () => {
    await assertSucceeds(put("owner", "debt", "k1", client("k1")));
    await assertFails(put("awa", "debt", "k1", null, { del: true }));
    await assertFails(put("awa", "debt", "k1", client("k1", { phone: "0101010101" })));
    await assertSucceeds(put("awa", "debt", "k1", client("k1", { remindedAt: 5 })));
  });
  test("une vente avec une date fausse passe (téléphone mal réglé)", async () => {
    await assertSucceeds(put("awa", "txn", "c4", sale("c4", { ts: 0 })));
  });
});

describe("abonnement partagé par la boutique", () => {
  test("le patron publie la date de fin de son Premium", async () => {
    await assertSucceeds(updateDoc(doc(as("owner"), "shops", S), { premiumUntil: Date.now() + 86400000 }));
    await assertSucceeds(updateDoc(doc(as("owner"), "shops", S), { premiumUntil: null }));
  });
  test("un vendeur ne peut pas la changer, mais la lit", async () => {
    await assertFails(updateDoc(doc(as("awa"), "shops", S), { premiumUntil: null }));
    await assertSucceeds(getDoc(doc(as("awa"), "shops", S)));
  });
  test("à la création aussi, la date de fin doit être un nombre ou null", async () => {
    await assertFails(setDoc(doc(google("neuf"), "shops/s-neuf"), { name: "X", currency: "XOF", ownerUid: "neuf", created: 1, premiumUntil: "toujours" }));
    await assertSucceeds(setDoc(doc(google("neuf2"), "shops/s-neuf2"), { name: "X", currency: "XOF", ownerUid: "neuf2", created: 1, premiumUntil: null }));
  });
  test("pas de champ inconnu dans la fiche boutique", async () => {
    await assertFails(updateDoc(doc(as("owner"), "shops", S), { pirate: 1 }));
  });
});

describe("révocation et ventes des autres", () => {
  test("réinviter le même prénom révoque l'ancien téléphone", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `shops/${S}/items/staff~Awa`), item("staff", "Awa", { name: "Awa", active: true, created: 1, invite: "NEWCODE" }, "owner"));
    });
    const db = as("awa");
    await assertFails(getDocs(collection(db, `shops/${S}/items`)));
    await assertFails(setDoc(doc(db, `shops/${S}/items/txn~x9`), item("txn", "x9", sale("x9"), "awa")));
  });
  test("accès retiré (marque de suppression) : téléphone coupé", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `shops/${S}/items/staff~Awa`), item("staff", "Awa", null, "owner", { del: true }));
    });
    await assertFails(getDocs(collection(as("awa"), `shops/${S}/items`)));
  });
  test("un vendeur ne peut ni annuler ni modifier la vente d'un autre", async () => {
    const db = as("awa");
    await assertFails(setDoc(doc(db, `shops/${S}/items/txn~t-patron`), item("txn", "t-patron", null, "awa", { del: true })));
    await assertFails(setDoc(doc(db, `shops/${S}/items/txn~t-patron`), item("txn", "t-patron", { a: 2 }, "awa")));
  });
  test("le patron peut valider ou annuler la vente d'un vendeur", async () => {
    await assertSucceeds(setDoc(doc(as("awa"), `shops/${S}/items/txn~t-awa`), item("txn", "t-awa", sale("t-awa"), "awa")));
    await assertSucceeds(setDoc(doc(as("owner"), `shops/${S}/items/txn~t-awa`), item("txn", "t-awa", { a: 1, review: "ok" }, "owner")));
  });
});

describe("vendeur suspendu et inconnus", () => {
  test("vendeur suspendu : ni lecture ni écriture", async () => {
    const db = as("moussa");
    await assertFails(getDocs(collection(db, `shops/${S}/items`)));
    await assertFails(setDoc(doc(db, `shops/${S}/items/txn~m1`), item("txn", "m1", sale("m1", { by: "Moussa" }), "moussa")));
  });
  test("inconnu connecté : refusé", async () => {
    const db = as("intrus");
    await assertFails(getDocs(collection(db, `shops/${S}/items`)));
    await assertFails(getDoc(doc(db, "shops", S)));
    await assertFails(setDoc(doc(db, `shops/${S}/items/txn~i1`), item("txn", "i1", { a: 1 }, "intrus")));
  });
  test("non connecté : refusé", async () => {
    await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(), `shops/${S}/items`)));
  });
  test("on ne liste pas les invitations", async () => {
    await assertFails(getDocs(collection(as("intrus"), "invites")));
  });
});

describe("rejoindre une boutique", () => {
  const join = (uid: string, code: string, name = "Fatou") => {
    const db = as(uid);
    const b = writeBatch(db);
    b.set(doc(db, `shops/${S}/members/${uid}`), { role: "staff", name, invite: code, joined: Date.now() });
    b.update(doc(db, `invites/${code}`), { used: true, usedBy: uid });
    return b.commit();
  };
  test("invitation valide : accepté, et l'invitation est consommée", async () => {
    await assertSucceeds(getDoc(doc(as("fatou"), "invites/K7P2M9XA")));
    await assertSucceeds(join("fatou", "K7P2M9XA"));
    await assertFails(join("autre", "K7P2M9XA"));
  });
  test("invitation expirée : refusé", async () => {
    await assertFails(join("fatou", "EXPIRE22"));
  });
  test("invitation déjà utilisée : refusé", async () => {
    await assertFails(join("fatou", "USED3333"));
  });
  test("autre prénom que l'invitation : refusé", async () => {
    await assertFails(join("fatou", "K7P2M9XA", "Patron"));
  });
  test("se déclarer propriétaire avec une invitation : refusé", async () => {
    const db = as("fatou");
    const b = writeBatch(db);
    b.set(doc(db, `shops/${S}/members/fatou`), { role: "owner", name: "Fatou", invite: "K7P2M9XA", joined: 1 });
    b.update(doc(db, "invites/K7P2M9XA"), { used: true, usedBy: "fatou" });
    await assertFails(b.commit());
  });
  test("consommer une invitation sans devenir membre : refusé", async () => {
    await assertFails(updateDoc(doc(as("fatou"), "invites/K7P2M9XA"), { used: true, usedBy: "fatou" }));
  });
});

describe("marque d'accès séparée du code d'invitation", () => {
  const joinWith = (invite: string) => {
    const db = as("ali");
    const b = writeBatch(db);
    b.set(doc(db, `shops/${S}/members/ali`), { role: "staff", name: "Ali", invite, code: "GRANT234", joined: 1 });
    b.update(doc(db, "invites/GRANT234"), { used: true, usedBy: "ali" });
    return b.commit();
  };
  beforeEach(async () => {
    await assertSucceeds(setDoc(doc(as("owner"), "invites/GRANT234"), { shopId: S, name: "Ali", expires: Date.now() + HOUR, used: false, grant: "MARQUE" }));
    await assertSucceeds(put("owner", "staff", "Ali", { name: "Ali", active: true, created: 1, invite: "MARQUE" }));
  });
  test("le bon code donne accès", async () => {
    await assertSucceeds(joinWith("MARQUE"));
    await assertSucceeds(getDocs(collection(as("ali"), `shops/${S}/items`)));
  });
  test("une marque inventée est refusée", async () => {
    await assertFails(joinWith("AUTRE"));
  });
  test("la marque vue par une collègue ne permet pas de rejoindre", async () => {
    const db = as("voleuse");
    const b = writeBatch(db);
    b.set(doc(db, `shops/${S}/members/voleuse`), { role: "staff", name: "Ali", invite: "MARQUE", code: "MARQUE", joined: 1 });
    await assertFails(b.commit());
  });
  test("un compte anonyme ne peut pas créer de boutique", async () => {
    await assertFails(setDoc(doc(as("anonyme"), "shops/s-anonyme"), { name: "X", currency: "XOF", ownerUid: "anonyme", created: 1 }));
  });
});

describe("sauvegardes (étape 1) inchangées", () => {
  test("écriture code fort OK, faible refusée, liste refusée", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertSucceeds(setDoc(doc(db, "backups/IVC-7KQ2-M9XA-P4TD"), { txns: [], debts: [], exportedAt: "x" }));
    await assertFails(setDoc(doc(db, "backups/awa-26"), { txns: [], debts: [], exportedAt: "x" }));
    await assertFails(getDocs(collection(db, "backups")));
  });
});
