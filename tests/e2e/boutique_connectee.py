import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:4175/"
now = int(time.time() * 1000)
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("OK  " if cond else "ÉCHEC ") + label, flush=True)
def wait_until(fn, timeout=15):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.4)
    return False
def ls(pg): return json.loads(pg.evaluate("localStorage.getItem('ivorycaisse_v4')") or "{}")
def stock(pg, name): return next((p["stock"] for p in ls(pg).get("products", []) if p["name"] == name), None)
owner_state = {"launched": True, "profile": {"name": "Fidèle Folly", "shop": "SWAG DE PANAM", "plan": "pro", "premiumUntil": now + 30*86400000, "created": now, "lastBackup": now, "currency": "XOF"},
    "txns": [{"id": "t-avant", "type": "sale", "amount": 20000, "category": "Vente", "note": "Vente d'avant", "ts": now - 3600000}],
    "debts": [], "products": [
        {"id": "p-chemise", "name": "Chemise lin", "price": 15000, "cost": 9000, "stock": 1, "alert": 1, "ts": 1},
        {"id": "p-jean", "name": "Jean slim", "price": 20000, "cost": 12000, "stock": 10, "alert": 2, "ts": 1}],
    "sellers": [], "staff": [], "journal": [], "closures": []}

def sell(pg, article):
    pg.get_by_label("Nouveau mouvement").click()
    pg.get_by_role("radio", name=article).click()
    pg.get_by_role("button", name="Encaisser").click()
    time.sleep(0.6)

with sync_playwright() as p:
    b = p.chromium.launch()
    oc = b.new_context(viewport={"width": 390, "height": 844})
    op = oc.new_page()
    op.goto(URL); op.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", owner_state); op.reload()

    # A. Le patron met sa boutique en ligne avec Google
    op.get_by_label("Ouvrir les réglages").click()
    op.get_by_role("button", name="Connecter ma boutique avec Google").click()
    with op.expect_popup() as pop:
        op.get_by_role("button", name="Continuer").click()
    g = pop.value; g.wait_for_load_state()
    g.get_by_text("Add new account").click()
    g.locator("#email-input").fill("fidele@swag.ci")
    g.locator("#display-name-input").fill("Fidèle Folly")
    g.get_by_text("Sign in with Google.com").click()
    check("boutique en ligne côté patron", wait_until(lambda: "en ligne" in op.get_by_test_id("sync-status").inner_text().lower() or "tout est à jour" in op.get_by_test_id("sync-status").inner_text()))
    op.screenshot(path="/tmp/s1_patron_connecte.png")

    # B. Invitation d'Awa
    op.get_by_role("button", name="Inviter un vendeur").click()
    op.get_by_label("Prénom du vendeur").fill("Awa")
    op.get_by_role("button", name="Créer l'invitation").click()
    op.get_by_test_id("invite-code").wait_for(timeout=10000)
    code = op.get_by_test_id("invite-code").inner_text().replace("-", "").strip()
    check(f"code d'invitation affiché ({code})", len(code) == 8)
    op.screenshot(path="/tmp/s2_invitation.png")
    op.keyboard.press("Escape")

    # C. Awa rejoint depuis son téléphone (lien scanné)
    sc = b.new_context(viewport={"width": 390, "height": 844})
    sp = sc.new_page()
    sp.goto(URL + "?rejoindre=" + code)
    sp.get_by_role("button", name="Rejoindre").click()
    sp.get_by_text("Bienvenue, Awa").wait_for(timeout=15000)
    for _ in range(2):
        for d in "4821": sp.get_by_role("button", name=d, exact=True).click()
        time.sleep(0.5)
    check("Awa est dans la caisse", wait_until(lambda: sp.get_by_test_id("sync-badge").count() > 0))
    check("articles du patron reçus chez Awa", wait_until(lambda: stock(sp, "Jean slim") == 10 and stock(sp, "Chemise lin") == 1))
    check("vente d'avant visible chez Awa", wait_until(lambda: any(t["id"] == "t-avant" for t in ls(sp).get("txns", []))))
    sp.screenshot(path="/tmp/s3_awa_caisse.png")

    # D. Awa vend un jean : le patron le voit en direct
    sell(sp, "Jean slim")
    check("le patron voit la vente d'Awa (signée Awa)", wait_until(lambda: any(t.get("by") == "Awa" for t in ls(op)["txns"])))
    check("stock du jean à 9 chez le patron", wait_until(lambda: stock(op, "Jean slim") == 9))
    check("journal du patron : vente d'Awa", wait_until(lambda: any(j["who"] == "Awa" and j["action"] == "sale" for j in ls(op)["journal"])))

    # E. Hors ligne : Awa et le patron vendent la dernière chemise en même temps
    sc.set_offline(True); oc.set_offline(True); time.sleep(1)
    sell(sp, "Chemise lin")
    op.get_by_role("button", name="Caisse").first.click(); time.sleep(0.8)
    sell(op, "Chemise lin")
    check("hors ligne : Awa a encaissé quand même", stock(sp, "Chemise lin") == 0)
    sp.screenshot(path="/tmp/s4_awa_hors_ligne.png")
    sc.set_offline(False); oc.set_offline(False)
    ok1 = wait_until(lambda: stock(op, "Chemise lin") == -1, 25)
    check("retour du réseau : stock à -1 chez le patron", ok1)
    check("retour du réseau : stock à -1 chez Awa", wait_until(lambda: stock(sp, "Chemise lin") == -1, 25))
    sales = lambda pg: [t for t in ls(pg)["txns"] if t["type"] == "sale"]
    check("aucune vente perdue ni dupliquée (4 ventes des deux côtés)", wait_until(lambda: len(sales(op)) == 4 and len(sales(sp)) == 4, 20))

    # E2. Le patron change le prix du jean depuis le stock : Awa voit le nouveau prix
    op.get_by_role("button", name="Stock").first.click()
    op.get_by_label("Modifier Jean slim").click()
    op.get_by_label("Prix de vente (F)").fill("25000") if op.get_by_label("Prix de vente (F)").count() else op.get_by_label("Prix de vente", exact=False).first.fill("25000")
    op.get_by_role("button", name="Enregistrer").first.click()
    price = lambda pg: next((x["price"] for x in ls(pg)["products"] if x["name"] == "Jean slim"), None)
    check("prix changé par le patron reçu chez Awa", wait_until(lambda: price(sp) == 25000))
    check("le stock d'Awa n'a pas bougé avec le prix", stock(sp, "Jean slim") == 9)

    # F. Awa vend hors ligne, le patron la suspend avant qu'elle retrouve le réseau
    queue = lambda pg: len((ls(pg).get("sync") or {}).get("outbox", []))
    owner_jeans = lambda: len([t for t in ls(op)["txns"] if "Jean slim" in t.get("note", "")])
    before = owner_jeans()
    sc.set_offline(True); time.sleep(0.5)
    sell(sp, "Jean slim")
    op.get_by_role("button", name="Caisse").first.click(); time.sleep(0.6)
    op.get_by_label("Ouvrir les réglages").click()
    op.get_by_label("Suspendre Awa").click()
    time.sleep(1.5); sc.set_offline(False)
    check("téléphone d'Awa bloqué", wait_until(lambda: sp.get_by_test_id("suspended").count() > 0, 20))
    sp.screenshot(path="/tmp/s5_awa_suspendue.png")
    time.sleep(3)
    check("suspendue : sa vente hors ligne reste sur son téléphone", queue(sp) > 0 and owner_jeans() == before)
    # G. Le patron réactive Awa : son téléphone reprend tout seul (nouvel essai toutes les 30 s)
    op.get_by_label("Réactiver Awa").click()
    check("Awa réactivée : son téléphone reprend", wait_until(lambda: sp.get_by_test_id("suspended").count() == 0 and sp.get_by_test_id("sync-badge").count() > 0, 75))

    check("réactivée : sa vente arrive chez le patron", wait_until(lambda: owner_jeans() == before + 1 and queue(sp) == 0, 75))
    check("stock du jean à 8 partout", wait_until(lambda: stock(op, "Jean slim") == 8 and stock(sp, "Jean slim") == 8))

    # H. Réinviter le même prénom révoque l'ancien téléphone ; le nouveau téléphone entre
    sc.set_offline(True); time.sleep(0.5)
    sell(sp, "Jean slim")
    op.get_by_role("button", name="Inviter un vendeur").click()
    op.get_by_label("Prénom du vendeur").fill("Awa")
    op.get_by_role("button", name="Créer l'invitation").click()
    op.get_by_test_id("invite-code").wait_for(timeout=10000)
    code2 = op.get_by_test_id("invite-code").inner_text().replace("-", "").strip()
    sc.set_offline(False)
    op.keyboard.press("Escape")
    check("ancien téléphone d'Awa coupé par la nouvelle invitation, sa vente hors ligne gardée", wait_until(lambda: sp.get_by_test_id("suspended").count() > 0, 75) and queue(sp) > 0)
    nc = b.new_context(viewport={"width": 390, "height": 844}); np_ = nc.new_page()
    np_.goto(URL + "?rejoindre=" + code2)
    np_.get_by_role("button", name="Rejoindre").click()
    np_.get_by_text("Bienvenue, Awa").wait_for(timeout=15000)
    for _ in range(2):
        for d in "5937": np_.get_by_role("button", name=d, exact=True).click()
        time.sleep(0.5)
    check("nouveau téléphone d'Awa reçoit la boutique", wait_until(lambda: stock(np_, "Jean slim") == 8, 20))
    xc = b.new_context(); xp = xc.new_page()
    xp.goto(URL + "?rejoindre=" + code2)
    xp.get_by_role("button", name="Rejoindre").click()
    check("code déjà utilisé refusé avec un message clair", wait_until(lambda: xp.get_by_text("Ce code a déjà servi").count() > 0, 15))

    # I. L'ancien téléphone quitte la boutique puis revient avec un nouveau code (identité neuve)
    sp.once("dialog", lambda d: d.accept())
    sp.get_by_role("button", name="Quitter la boutique sur ce téléphone").click()
    sp.wait_for_timeout(800)
    op.get_by_role("button", name="Inviter un vendeur").click()
    op.get_by_label("Prénom du vendeur").fill("Awa")
    op.get_by_role("button", name="Créer l'invitation").click()
    op.get_by_test_id("invite-code").wait_for(timeout=10000)
    code3 = op.get_by_test_id("invite-code").inner_text().replace("-", "").strip()
    op.keyboard.press("Escape")
    sp.goto(URL + "?rejoindre=" + code3)
    sp.get_by_role("button", name="Rejoindre").click()
    check("téléphone qui a quitté peut rejoindre à nouveau", wait_until(lambda: sp.get_by_text("Bienvenue, Awa").count() > 0, 15))

    for _ in range(2):
        for d in "7294": sp.get_by_role("button", name=d, exact=True).click()
        time.sleep(0.5)
    check("revenue avec le même prénom : la vente mise de côté arrive chez le patron", wait_until(lambda: owner_jeans() == before + 2 and queue(sp) == 0, 30))
    check("stock du jean à 7 partout", wait_until(lambda: stock(op, "Jean slim") == 7 and stock(sp, "Jean slim") == 7))
    check("aucune ligne refusée en silence", not any((ls(x).get("sync") or {}).get("rejected") for x in (op, sp)))

    # J. Deux onglets ouverts chez le patron : aucun n'écrase l'autre
    op2 = oc.new_page(); op2.goto(URL); op2.get_by_label("Nouveau mouvement").wait_for(timeout=10000)
    n0 = len(ls(op)["txns"])
    op.goto(URL); op.get_by_label("Nouveau mouvement").wait_for(timeout=10000)
    sell(op, "Jean slim"); sell(op2, "Jean slim"); time.sleep(1)
    check("deux onglets : les deux ventes sont gardées", wait_until(lambda: len(ls(op)["txns"]) == n0 + 2))
    op2.close()

    # K. Première mise en ligne coupée : la boutique existe mais elle est vide. Rien n'est effacé.
    A = {"Authorization": "Bearer owner"}
    shop = op.evaluate("JSON.parse(localStorage.getItem('ivorycaisse_shop')).shopId")
    op.close(); sp.close(); np_.close()
    api = "http://127.0.0.1:8080/v1/projects/demo-ivory/databases/(default)/documents"
    while True:
        docs = json.load(urllib.request.urlopen(urllib.request.Request(f"{api}/shops/{shop}/items?pageSize=300", headers=A))).get("documents", [])
        if not docs: break
        for d in docs:
            urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8080/v1/" + urllib.request.quote(d["name"]), method="DELETE", headers=A))
    kc = b.new_context(viewport={"width": 390, "height": 844}); kp = kc.new_page()
    kp.goto(URL); kp.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", owner_state); kp.reload()
    kp.get_by_label("Ouvrir les réglages").click()
    kp.get_by_role("button", name="Connecter ma boutique avec Google").click()
    check("sauvegarde proposée avant de relier", kp.get_by_role("button", name="Sauvegarder d'abord ce téléphone").count() == 1)
    with kp.expect_popup() as pop:
        kp.get_by_role("button", name="Continuer").click()
    g = pop.value; g.wait_for_load_state(); g.get_by_text("fidele@swag.ci").click()
    check("mise en ligne interrompue : l'historique est gardé et envoyé", wait_until(lambda: kp.evaluate("!!localStorage.getItem('ivorycaisse_shop')") and queue(kp) == 0 and any(t["id"] == "t-avant" for t in ls(kp)["txns"]) and stock(kp, "Jean slim") == 10, 25))

    # écriture directe refusée par le serveur
    denied = kp.evaluate("""async () => {
      try {
        const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-ivory/databases/(default)/documents/shops', {method:'GET'});
        return r.status;
      } catch (e) { return 'err'; }
    }""")
    check(f"lecture anonyme de la liste des boutiques refusée ({denied})", denied in (403, 401))
    b.close()
sys.exit(0 if ok else 1)
