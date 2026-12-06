"""Boutique connectée et abonnement : à l'expiration (+3 jours), la synchro se met en pause sans rien perdre,
puis tout repart au renouvellement. Mêmes prérequis que boutique_connectee.py (émulateurs + build sur 4175)."""
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:4175/"
now = int(time.time() * 1000)
DAY = 86400000
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("OK  " if cond else "ÉCHEC ") + label, flush=True)
def wait_until(fn, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.4)
    return False
def ls(pg): return json.loads(pg.evaluate("localStorage.getItem('ivorycaisse_v4')") or "{}")
def set_profile(pg, **kv):
    pg.evaluate("kv => { const s = JSON.parse(localStorage.getItem('ivorycaisse_v4')); Object.assign(s.profile, kv); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", kv)
    pg.reload()
owner_state = {"launched": True, "profile": {"name": "Fidèle", "shop": "SWAG DE PANAM", "plan": "pro", "premiumUntil": now + 30*DAY, "created": now, "lastBackup": now, "currency": "XOF"},
    "txns": [], "debts": [], "products": [{"id": "p-jean", "name": "Jean slim", "price": 20000, "cost": 12000, "stock": 10, "alert": 2, "ts": 1}],
    "sellers": [], "staff": [], "journal": [], "closures": []}
def sell(pg, article):
    pg.get_by_label("Nouveau mouvement").click()
    pg.get_by_role("radio", name=article).click()
    pg.get_by_role("button", name="Encaisser").click()
    time.sleep(0.6)
with sync_playwright() as p:
    b = p.chromium.launch()
    oc = b.new_context(viewport={"width": 390, "height": 844}); op = oc.new_page()
    op.goto(URL); op.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", owner_state); op.reload()
    op.get_by_label("Ouvrir les réglages").click()
    op.get_by_role("button", name="Connecter ma boutique avec Google").click()
    with op.expect_popup() as pop:
        op.get_by_role("button", name="Continuer").click()
    g = pop.value; g.wait_for_load_state()
    g.get_by_text("Add new account").click()
    g.locator("#email-input").fill("patron@swag.ci"); g.locator("#display-name-input").fill("Fidèle")
    g.get_by_text("Sign in with Google.com").click()
    check("boutique en ligne", wait_until(lambda: "à jour" in op.get_by_test_id("sync-status").inner_text()))
    op.get_by_role("button", name="Inviter un vendeur").click()
    op.get_by_label("Prénom du vendeur").fill("Awa")
    op.get_by_role("button", name="Créer l'invitation").click()
    op.get_by_test_id("invite-code").wait_for(timeout=10000)
    code = op.get_by_test_id("invite-code").inner_text().replace("-", "").strip()
    op.keyboard.press("Escape")
    sc = b.new_context(viewport={"width": 390, "height": 844}); sp = sc.new_page()
    sp.goto(URL + "?rejoindre=" + code)
    sp.get_by_role("button", name="Rejoindre").click()
    sp.get_by_text("Bienvenue, Awa").wait_for(timeout=15000)
    for _ in range(2):
        for d in "4821": sp.get_by_role("button", name=d, exact=True).click()
        time.sleep(0.5)
    check("Awa reçoit la boutique", wait_until(lambda: any(x["name"] == "Jean slim" for x in ls(sp).get("products", []))))

    # 1. Le Premium du patron est fini depuis 5 jours : pause partout.
    #    Le temps qui passe est simulé : la date publiée sur la fiche boutique est dans le passé,
    #    et l'app du patron est repassée en gratuit en gardant cette date de fin.
    ended = now - 5*DAY
    shop_id = json.loads(op.evaluate("localStorage.getItem('ivorycaisse_shop')"))["shopId"]
    req = urllib.request.Request(f"http://127.0.0.1:8080/v1/projects/demo-ivory/databases/(default)/documents/shops/{shop_id}?updateMask.fieldPaths=premiumUntil",
        data=json.dumps({"fields": {"premiumUntil": {"integerValue": str(ended)}}}).encode(), method="PATCH",
        headers={"Content-Type": "application/json", "Authorization": "Bearer owner"})
    urllib.request.urlopen(req)
    set_profile(op, plan="free", premiumUntil=None, premiumEndedAt=ended, trialStart=now - 40*DAY, trialEndSeen=True)
    check("patron : boutique en pause", wait_until(lambda: "pause" in op.get_by_test_id("sync-badge").inner_text().lower(), 20))
    check("Awa : synchro en pause, message clair", wait_until(lambda: "ventes restent ici" in sp.get_by_test_id("sync-badge").inner_text(), 20))
    sp.screenshot(path="/tmp/abo_awa_pause.png")

    # 2. Awa vend quand même : la vente reste sur son téléphone
    sell(sp, "Jean slim")
    check("Awa a encaissé pendant la pause", wait_until(lambda: len([t for t in ls(sp)["txns"] if t["type"] == "sale"]) == 1))
    time.sleep(5)
    check("pendant la pause, rien n'arrive chez le patron", len([t for t in ls(op)["txns"] if t["type"] == "sale"]) == 0)
    check("la vente d'Awa attend dans sa file", len((ls(sp).get("sync") or {}).get("outbox", [])) > 0)
    op.get_by_label("Ouvrir les réglages").click()
    check("carte du patron : explication et bouton Renouveler", wait_until(lambda: op.get_by_test_id("shop-paused").count() > 0))
    op.screenshot(path="/tmp/abo_patron_pause.png", full_page=True)

    # 3. Le patron renouvelle : tout repart, la vente d'Awa arrive une seule fois
    set_profile(op, plan="pro", premiumUntil=now + 31*DAY)
    check("renouvelé : la vente d'Awa arrive chez le patron", wait_until(lambda: len([t for t in ls(op)["txns"] if t["type"] == "sale" and t.get("by") == "Awa"]) == 1, 40))
    check("renouvelé : stock à jour chez le patron", wait_until(lambda: next(x["stock"] for x in ls(op)["products"] if x["name"] == "Jean slim") == 9, 20))
    check("renouvelé : la file d'Awa est vide", wait_until(lambda: len((ls(sp).get("sync") or {}).get("outbox", [])) == 0, 40))

    # 4. Le téléphone d'Awa redémarre : son PIN ouvre la caisse, la synchro reprend seule
    sp.reload()
    for d in "4821": sp.get_by_role("button", name=d, exact=True).click()
    check("après redémarrage, le PIN d'Awa ouvre sa caisse", wait_until(lambda: sp.get_by_test_id("sync-badge").count() > 0, 15))
    sell(sp, "Jean slim")
    check("après redémarrage, sa nouvelle vente arrive chez le patron", wait_until(lambda: len([t for t in ls(op)["txns"] if t["type"] == "sale" and t.get("by") == "Awa"]) == 2, 30))
    b.close()
sys.exit(0 if ok else 1)
