import json, sys, time, re, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
URL = "http://localhost:4174/"
EMU = "http://127.0.0.1:8085/v1/projects/demo-ivory/databases/(default)/documents/backups"
now = int(time.time() * 1000)
def state(txns):
    return {"launched": True, "profile": {"name": "Fidèle", "shop": "SWAG DE PANAM", "plan": "pro", "premiumUntil": now + 30*86400000, "created": now, "lastBackup": now}, "txns": txns, "debts": [], "products": [], "sellers": [], "staff": [], "journal": [], "closures": []}
SALE = {"id": "t1", "type": "sale", "amount": 15000, "category": "Vente", "note": "Jean slim", "ts": now}
OLD = {"id": "t9", "type": "sale", "amount": 4200, "category": "Vente", "note": "Ancienne vente", "ts": now}
ok = True
def check(label, cond):
    global ok; ok = ok and cond; print(("OK  " if cond else "ÉCHEC ") + label)
def seed_weak():
    body = json.dumps({"fields": {"txns": {"arrayValue": {"values": [{"mapValue": {"fields": {k: ({"integerValue": str(v)} if isinstance(v, int) else {"stringValue": v}) for k, v in OLD.items()}}}]}}, "debts": {"arrayValue": {}}, "exportedAt": {"stringValue": "2026-11-01"}}}).encode()
    # l'ancien code existe d'avant les règles : on l'écrit en contournant les règles (en-tête admin de l'émulateur)
    req = urllib.request.Request(EMU + "/test-26", data=body, method="PATCH", headers={"Content-Type": "application/json", "Authorization": "Bearer owner"})
    urllib.request.urlopen(req)
def exists(code):
    try: urllib.request.urlopen(urllib.request.Request(EMU + "/" + code, headers={"Authorization": "Bearer owner"})); return True
    except Exception: return False
def open_settings(pg, st):
    pg.goto(URL); pg.evaluate("s => { localStorage.clear(); localStorage.setItem('ivorycaisse_v4', JSON.stringify(s)); }", st)
    pg.reload(); pg.get_by_label("Ouvrir les réglages").click()
    pg.get_by_text("Sauvegarde cloud").scroll_into_view_if_needed()
def toast(pg, text):
    try: pg.get_by_text(text).first.wait_for(timeout=8000); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. Sauvegarde : un code fort apparaît
    c1 = b.new_context(service_workers="block"); pg = c1.new_page()
    open_settings(pg, state([SALE]))
    check("aucun code avant la 1re sauvegarde", pg.get_by_test_id("backup-code").count() == 0)
    pg.get_by_role("button", name="Sauvegarder").first.click()
    pg.get_by_test_id("backup-code").wait_for(timeout=10000)
    code = pg.get_by_test_id("backup-code").inner_text().strip()
    check(f"code fort affiché ({code})", bool(re.fullmatch(r"IVC-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}", code)))
    check("document créé dans Firestore", exists(code))
    wa = pg.get_by_role("link", name="M'envoyer le code sur WhatsApp").get_attribute("href")
    check("lien WhatsApp contient le code", code in urllib.parse.unquote(wa))
    # 2. Redémarrage : le même code reste affiché
    pg.reload(); pg.get_by_label("Ouvrir les réglages").click(); pg.get_by_test_id("backup-code").wait_for(timeout=8000)
    check("même code après redémarrage", pg.get_by_test_id("backup-code").inner_text().strip() == code)
    # 3. Nouveau téléphone : restauration par code fort, collé en minuscules
    c2 = b.new_context(service_workers="block"); pg2 = c2.new_page()
    open_settings(pg2, state([]))
    pg2.get_by_label("Code de sauvegarde à restaurer").fill(" " + code.lower().replace("-", " ") + " ")
    pg2.get_by_role("button", name="Restaurer", exact=True).click()
    check("restauration code fort", toast(pg2, "Données restaurées — bienvenue à nouveau"))
    check("vente restaurée dans le téléphone", "Jean slim" in pg2.evaluate("localStorage.getItem('ivorycaisse_v4')"))
    # 4. Ancien code faible : restaure puis migre
    seed_weak()
    c3 = b.new_context(service_workers="block"); pg3 = c3.new_page()
    open_settings(pg3, state([]))
    pg3.get_by_label("Code de sauvegarde à restaurer").fill("Test-26")
    pg3.get_by_role("button", name="Restaurer", exact=True).click()
    check("ancien code restauré et migré", toast(pg3, "Ton code a changé, note le nouveau"))
    new = pg3.get_by_test_id("backup-code").inner_text().strip()
    check(f"nouveau code fort affiché ({new})", new.startswith("IVC-") and exists(new))
    check("ancien document conservé (jamais supprimé)", exists("test-26"))
    check("ancienne vente restaurée", "Ancienne vente" in pg3.evaluate("localStorage.getItem('ivorycaisse_v4')"))
    # 4b. Caisse vide : Sauvegarder n'écrase rien
    c4 = b.new_context(service_workers="block"); pg4 = c4.new_page()
    open_settings(pg4, state([]))
    pg4.evaluate("c => localStorage.setItem('ivorycaisse_backup_code', c)", code); pg4.reload(); pg4.get_by_label("Ouvrir les réglages").click()
    pg4.get_by_role("button", name="Sauvegarder").first.click()
    check("caisse vide : refus clair", toast(pg4, "Ta caisse est vide : rien à sauvegarder"))
    req = urllib.request.Request(EMU + "/" + code, headers={"Authorization": "Bearer owner"})
    check("sauvegarde cloud intacte", "Jean slim" in urllib.request.urlopen(req).read().decode())
    # 5. Code inconnu
    pg3.get_by_label("Code de sauvegarde à restaurer").fill("IVC-AAAA-BBBB-CCCC")
    pg3.get_by_role("button", name="Restaurer", exact=True).click()
    check("code inconnu : message clair", toast(pg3, "Aucune sauvegarde trouvée pour ce code"))
    pg3.screenshot(path="/tmp/reglages_sauvegarde.png", full_page=False)
    b.close()
sys.exit(0 if ok else 1)
