"""Parcours d'achat Premium dans le navigateur, serveur de paiement simulé (la logique serveur est testée dans
netlify/lib/checkoutCore.test.ts). Prérequis : `npm run build` servi sur http://127.0.0.1:4176/."""
import json, sys, time
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:4176/"
now = int(time.time() * 1000)
ok = True
def check(label, cond):
    global ok; ok = ok and bool(cond); print(("OK  " if cond else "ÉCHEC ") + label, flush=True)
state = {"launched": True, "profile": {"name": "Awa Koné", "shop": "Chez Awa", "plan": "free", "created": now - 40*86400000, "trialStart": now - 30*86400000, "trialEndSeen": True, "lastBackup": now, "receipt": {"phone": "07 59 26 09 53"}},
         "txns": [], "debts": [], "products": [], "sellers": [], "staff": [], "journal": [], "closures": []}
seen = {}
def api(route):
    r = route.request
    path = r.url.split("/api/pay/")[1].split("?")[0]
    if path == "status": return route.fulfill(json={"enabled": True})
    body = json.loads(r.post_data or "{}")
    seen[path] = body
    if path == "init": return route.fulfill(json={"ok": True, "tx": "ictest123456", "url": URL + "?paiement=retour&tx=ictest123456"})
    if path == "verify":
        seen["verify_count"] = seen.get("verify_count", 0) + 1
        if seen["verify_count"] < 2: return route.fulfill(json={"status": "pending"})
        return route.fulfill(json={"status": "paid", "plan": "pro", "until": now + 31*86400000, "key": "ABCD-1234-EFGH"})
    route.fulfill(status=404, json={})
with sync_playwright() as p:
    b = p.chromium.launch(); c = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block"); pg = c.new_page()
    c.route("**/api/pay/**", api)
    c.route("**/api/license/**", lambda r: r.fulfill(json={"enabled": True} if r.request.url.endswith("status") else {"ok": True, "plan": "pro", "until": now + 31*86400000}))
    c.route("**/api/stats/**", lambda r: r.fulfill(json={}))
    pg.goto(URL); pg.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", state); pg.reload()
    pg.get_by_role("button", name="Passe à l'Essentiel").first.click()
    pg.get_by_text("Essentiel", exact=True).first.click()
    phone = pg.get_by_label("Ton numéro Mobile Money")
    check("numéro prérempli depuis le reçu", phone.input_value() == "07 59 26 09 53")
    pg.screenshot(path="/tmp/pay1.png")
    phone.fill("12")
    check("bouton payer bloqué si numéro incomplet", pg.get_by_role("button", name="Payer 5 000 F").is_disabled())
    phone.fill("0759260953")
    pg.get_by_role("button", name="Payer 5 000 F").click()
    pg.wait_for_url("**/*", timeout=10000)
    check("demande envoyée au serveur avec formule, appareil et numéro", seen.get("init", {}).get("plan") == "pro" and seen["init"].get("phone") == "0759260953" and len(seen["init"].get("device", "")) >= 12)
    def stored():
        try: return pg.evaluate("localStorage.getItem('ivorycaisse_v4')") or ""
        except Exception: return ""
    end = time.time() + 25
    while time.time() < end and "ABCD-1234-EFGH" not in stored(): time.sleep(0.5)
    prof = json.loads(stored() or "{}").get("profile", {})
    check("retour de paiement : Premium actif sans clé à copier", prof["plan"] == "pro" and prof.get("licenseKey") == "ABCD-1234-EFGH")
    check("écran « Bienvenue dans Premium » affiché", pg.get_by_role("heading", name="Bienvenue dans Premium !").count() > 0)
    pg.screenshot(path="/tmp/pay2.png")

    # Retour de paiement ouvert dans un autre navigateur (APK → navigateur) : jamais « aucun montant validé »
    c2 = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block"); p2 = c2.new_page()
    c2.route("**/api/pay/**", lambda r: r.fulfill(json={"enabled": True}) if r.request.url.endswith("status") else r.fulfill(status=403, json={"ok": False, "code": "device"}))
    c2.route("**/api/stats/**", lambda r: r.fulfill(json={}))
    p2.goto(URL); p2.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", state)
    p2.goto(URL + "?paiement=retour&tx=ictest123456")
    def seen_text(page, text, timeout=10):
        end = time.time() + timeout
        while time.time() < end:
            if page.get_by_text(text).count() > 0: return True
            time.sleep(0.3)
        return False
    check("autre navigateur : message « ouvre l'application », pas « non abouti »", seen_text(p2, "ouvre-la pour l'activer"))
    check("autre navigateur : jamais « aucun montant n'a été validé »", p2.get_by_text("aucun montant").count() == 0)

    # Paiement resté en attente : carte persistante avec Vérifier et WhatsApp
    c3 = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block"); p3 = c3.new_page()
    c3.route("**/api/pay/**", lambda r: r.fulfill(json={"enabled": True}) if r.request.url.endswith("status") else r.fulfill(json={"status": "pending"}))
    c3.route("**/api/stats/**", lambda r: r.fulfill(json={}))
    p3.goto(URL); p3.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); localStorage.setItem('ivorycaisse_pay_pending', JSON.stringify({tx: 'icattente0001', plan: 'pro', ts: Date.now() - 3*24*3600*1000})); }", state)
    p3.reload()
    p3.get_by_test_id("pending-payment").wait_for(timeout=10000)
    check("paiement en attente depuis 3 jours : toujours suivi, carte affichée", p3.get_by_test_id("pending-payment").count() > 0)
    check("carte : référence et lien WhatsApp", "icattente0001" in p3.get_by_test_id("pending-payment").inner_text() and p3.get_by_role("link", name="WhatsApp").count() > 0)
    p3.screenshot(path="/tmp/pay3.png")
    b.close()
sys.exit(0 if ok else 1)
