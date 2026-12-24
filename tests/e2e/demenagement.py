"""Déménagement Netlify → Cloudflare, dans un vrai navigateur.
Les deux adresses de production sont servies depuis dist/ par interception réseau :
le test exerce les vraies origines, le vrai window.open et le vrai postMessage.
Usage : python3 tests/e2e/demenagement.py dist
"""
import sys, json, mimetypes, pathlib, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

DIST = pathlib.Path(sys.argv[1]).resolve()
OLD, NEW = "https://ivory-caisse.netlify.app", "https://ivory-caisse.pages.dev"
HOSTS = {"ivory-caisse.netlify.app", "ivory-caisse.pages.dev"}

STATE = {
    "launched": True,
    "profile": {"name": "Awa", "shop": "SWAG DE PANAM", "plan": "free", "created": 1, "pin": None, "currency": "XOF", "theme": "sunset", "trialStart": 1},
    "txns": [{"id": "t1", "kind": "in", "amount": 15000, "label": "Chemise", "at": 1, "method": "cash"}],
    "debts": [], "products": [], "sellers": [], "staff": [], "journal": [], "closures": [], "rules": {},
}

def serve(route):
    u = urlparse(route.request.url)
    if u.hostname not in HOSTS:
        return route.abort()
    f = DIST / u.path.lstrip("/")
    if not f.is_file():
        f = DIST / "index.html"
    route.fulfill(status=200, body=f.read_bytes(), content_type=mimetypes.guess_type(str(f))[0] or "text/html")

checks = {}
def check(name, ok):
    checks[name] = bool(ok)

def seed(pg, origin, items):
    pg.goto(origin + "/")
    pg.evaluate("items => { localStorage.clear(); for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v); }", items)

with sync_playwright() as p:
    b = p.chromium.launch()

    # 1. Transfert réussi
    ctx = b.new_context(service_workers="block"); ctx.route("**/*", serve)
    old = ctx.new_page()
    seed(old, OLD, {"ivorycaisse_v4": json.dumps(STATE), "ivorycaisse_device": "dev-123", "ivorycaisse_shop": "{\"x\":1}", "ivorycaisse_backup_code": "IVC-AAAA-BBBB-CCCC"})
    old.goto(OLD + "/"); old.wait_for_selector("[data-testid=old-host-banner]")
    check("bannière_sur_ancienne_adresse", True)
    # Liaison boutique : on retire pour tester le bouton de transfert
    old.evaluate("localStorage.removeItem('ivorycaisse_shop')"); old.reload(); old.wait_for_selector("[data-testid=move-go]")
    with ctx.expect_page() as popup_info:
        old.click("[data-testid=move-go]")
    new = popup_info.value
    new.wait_for_url(NEW + "/", timeout=15000)
    new.wait_for_load_state("domcontentloaded"); time.sleep(1)
    got = new.evaluate("({ v4: localStorage.getItem('ivorycaisse_v4'), dev: localStorage.getItem('ivorycaisse_device'), code: localStorage.getItem('ivorycaisse_backup_code'), shop: localStorage.getItem('ivorycaisse_shop') })")
    check("ventes_transférées", json.loads(got["v4"] or "{}").get("txns", [{}])[0].get("amount") == 15000)
    check("profil_transféré", json.loads(got["v4"] or "{}").get("profile", {}).get("shop") == "SWAG DE PANAM")
    check("identifiant_appareil_transféré", got["dev"] == "dev-123")
    check("code_sauvegarde_transféré", got["code"] == "IVC-AAAA-BBBB-CCCC")
    old.wait_for_function("document.querySelector('[data-testid=old-host-banner]').innerText.includes(\"C'est fait\")", timeout=10000)
    check("ancienne_adresse_confirme", True)
    check("caisse_affiche_la_boutique", "SWAG DE PANAM" in new.inner_text("body") or "Awa" in new.inner_text("body"))
    ctx.close()

    # 2. La nouvelle adresse a déjà de vraies ventes : refus, rien d'écrasé
    ctx = b.new_context(service_workers="block"); ctx.route("**/*", serve)
    mine = dict(STATE, txns=[{"id": "n1", "kind": "in", "amount": 777, "label": "Déjà là", "at": 2, "method": "cash"}])
    newpg = ctx.new_page(); seed(newpg, NEW, {"ivorycaisse_v4": json.dumps(mine)}); newpg.close()
    old = ctx.new_page(); seed(old, OLD, {"ivorycaisse_v4": json.dumps(STATE)})
    old.goto(OLD + "/"); old.wait_for_selector("[data-testid=move-go]")
    with ctx.expect_page() as popup_info:
        old.click("[data-testid=move-go]")
    new = popup_info.value
    new.wait_for_selector("[data-testid=move-screen]")
    new.wait_for_function("document.body.innerText.includes(\"rien écrasé\")", timeout=10000)
    kept = new.evaluate("JSON.parse(localStorage.getItem('ivorycaisse_v4')).txns[0].amount")
    check("refus_si_deja_des_ventes", kept == 777)
    old.wait_for_function("document.querySelector('[data-testid=old-host-banner]').innerText.includes('rien n')", timeout=10000)
    check("ancienne_adresse_signale_le_refus", True)
    ctx.close()

    # 3. Lien ouvert directement (sans l'ancienne app) : la caisse s'ouvre normalement
    ctx = b.new_context(service_workers="block"); ctx.route("**/*", serve)
    pg = ctx.new_page(); pg.goto(NEW + "/?demenagement=1"); time.sleep(1.5)
    check("sans_ancienne_app_pas_d_ecran_bloquant", pg.query_selector("[data-testid=move-screen]") is None)
    check("pas_de_bannière_sur_nouvelle_adresse", pg.query_selector("[data-testid=old-host-banner]") is None)
    ctx.close()
    b.close()

print(" ".join(f"{k}={v}" for k, v in checks.items()))
sys.exit(0 if all(checks.values()) and len(checks) == 11 else 1)
