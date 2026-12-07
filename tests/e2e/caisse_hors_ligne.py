import sys, time, subprocess, os, signal
from playwright.sync_api import sync_playwright
DIST=sys.argv[1]; URL="http://localhost:4173/"
def start(cmd): 
    p=subprocess.Popen(cmd, cwd=DIST, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid); time.sleep(1.5); return p
def stop(p): os.killpg(p.pid, signal.SIGTERM); p.wait(); time.sleep(0.5)
def caisse_ok(pg):
    return pg.evaluate("!!document.querySelector('#root') && document.querySelector('#root').children.length>0 && !document.body.innerText.includes('usage_exceeded')")
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(); pg=ctx.new_page()
    srv=start(["python3","-m","http.server","4173","--bind","localhost"])
    pg.goto(URL); pg.wait_for_function("navigator.serviceWorker.controller!==null || (location.reload(), false)", timeout=20000, polling=2000)
    pg.reload(); pg.wait_for_load_state("networkidle"); time.sleep(1)
    stop(srv); srv=start(["python3","/tmp/down503.py"])
    pg.reload(); time.sleep(2); online=caisse_ok(pg)
    stop(srv)
    ctx.set_offline(True); pg.reload(); time.sleep(2); offline=caisse_ok(pg)
    st=pg.evaluate("caches.keys().then(ks=>Promise.all(ks.map(k=>caches.open(k).then(c=>c.match('./index.html')).then(r=>r?r.status:null))))")
    print(f"panne_en_ligne_caisse={online} mode_avion_caisse={offline} index_cache_status={st}")
    b.close()
sys.exit(0 if online and offline else 1)
