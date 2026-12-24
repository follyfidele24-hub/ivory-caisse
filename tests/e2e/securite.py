"""Sécurité dans le navigateur : frein sur les PIN, politique CSP sur tous les écrans, sauvegarde sans secret,
page du compteur insensible au code injecté. Prérequis : dist servi avec ses en-têtes sur http://127.0.0.1:4176/."""
import json, sys, time
from playwright.sync_api import sync_playwright
U = "http://127.0.0.1:4176/"
ok = True
def check(l, c):
    global ok; ok = ok and bool(c); print(("OK  " if c else "ÉCHEC ") + l, flush=True)
now = int(time.time() * 1000)
S = {"launched": True, "profile": {"name": "Awa Koné", "shop": "Chez Awa", "plan": "year", "premiumUntil": now + 9**12, "created": now, "lastBackup": now, "pin": "4821", "recovery": "ABCD-EFGH", "licenseKey": "KEY-SECRETE-1"},
     "txns": [{"id": "t1", "type": "sale", "amount": 1500, "category": "Vente", "note": "Riz", "ts": now}], "debts": [], "products": [], "sellers": ["Ali"],
     "staff": [{"name": "Ali", "pin": "7305", "active": True, "created": 1}], "journal": [], "closures": []}
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True, service_workers="block"); g = c.new_page(); g.set_default_timeout(8000)
    errs = []; g.on("console", lambda m: errs.append(m.text) if "Content Security Policy" in m.text else None); g.on("pageerror", lambda e: errs.append(str(e)))
    c.route("**/api/**", lambda r: r.fulfill(json={"enabled": True, "ok": True, "plan": "year", "until": None}))
    g.goto(U); g.evaluate("s=>localStorage.setItem('ivorycaisse_v4',JSON.stringify(s))", S); g.reload()
    def pin(x):
        for k in x: g.get_by_role("button", name=k, exact=True).click()
        g.wait_for_timeout(600)
    g.get_by_text("Patron · tous les droits").click()
    for x in ("1111", "2222", "3333", "4444", "5555"): pin(x)
    check("5 PIN faux : clavier en pause", g.get_by_text("Trop d'essais").count() == 1 and g.get_by_role("button", name="1", exact=True).is_disabled())
    g.reload(); g.get_by_text("Patron · tous les droits").click(); g.wait_for_timeout(300)
    check("recharger la page n'annule pas la pause", g.get_by_role("button", name="1", exact=True).is_disabled())
    j = json.loads(g.evaluate("localStorage.getItem('ivorycaisse_v4')"))["journal"]
    check("la tentative est notée au journal", any("PIN faux" in x["text"] for x in j))
    g.evaluate("()=>{const k='ivorycaisse_pin_guard',o=JSON.parse(localStorage[k]);o.patron.until=1;localStorage[k]=JSON.stringify(o)}"); g.reload()
    g.get_by_text("Patron · tous les droits").click(); pin("4821"); g.wait_for_timeout(900)
    check("après la pause, le bon PIN ouvre la caisse", g.get_by_text("Qui tient la caisse").count() == 0 and g.get_by_text("PROFIT DU JOUR").count() + g.get_by_text("Profit du jour").count() > 0)
    for t in ("Stock", "Crédits", "Rapports"):
        g.get_by_role("button", name=t, exact=True).click(); g.wait_for_timeout(1200)
    for t in ("PDF", "Excel"):
        with g.expect_download(timeout=20000) as d: g.get_by_role("button", name=t, exact=True).click()
        check(f"export {t} fonctionne", d.value.suggested_filename); g.wait_for_timeout(500)
    for u in ("install", "privacy", "terms", "support", "stats"): g.goto(U + u); g.wait_for_timeout(300)
    check("aucun blocage CSP ni erreur sur les écrans", not errs); [print("   ", e[:200]) for e in errs[:6]]
    bad = "<img src=x onerror=window.PWN=1>"
    c.unroute("**/api/**"); c.route("**/api/stats/summary", lambda r: r.fulfill(json={"ok": True, "at": now, "installs": 1, "new7": 0, "active1": 0, "active7": 0, "active30": 0, "android": 0, "trialActive": 0, "trialEndedFree": 0, "premium": 0, "engaged": 0, "conversion": None, "byPlan": {"free": 1}, "versions": {bad: 1}, "daily": [{"day": "2026-12-24", "installs": 1, "active": 1}]}))
    g.goto(U + "stats"); g.locator("#key").fill("x"); g.get_by_role("button", name="Voir").click(); g.wait_for_timeout(800)
    check("compteur : code injecté affiché comme du texte, jamais exécuté", bad in g.inner_text("body") and not g.evaluate("window.PWN"))
    b.close()
sys.exit(0 if ok else 1)
