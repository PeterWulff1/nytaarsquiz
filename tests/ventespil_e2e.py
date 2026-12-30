# Alle mobiler spiller "Ram midnat", og quizzen starter midt i det.
#   python3 tests/ventespil_e2e.py [antal] [sti til node_modules]
import subprocess, time, json, sys, pathlib
from playwright.sync_api import sync_playwright
N = int(sys.argv[1]) if len(sys.argv) > 1 else 15
NM = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/t/node_modules'
R = str(pathlib.Path(__file__).resolve().parent.parent)
UD = pathlib.Path('/tmp/stress'); UD.mkdir(exist_ok=True)
web = subprocess.Popen(['python3', '-m', 'http.server', '8142', '-d', R], stdout=-3, stderr=-3)
srv = subprocess.Popen(['node', NM + '/peer/dist/bin/peerjs.js', '--host', '127.0.0.1', '--port', '9042', '--path', '/q'], stdout=-3, stderr=-3)
time.sleep(1.5); U = 'http://localhost:8142/'
INIT = """window.QUIZ_PEER={host:'127.0.0.1',port:9042,path:'/q',secure:false,config:{iceServers:[]}};
const r=window.requestAnimationFrame;window.rafs=0;window.requestAnimationFrame=f=>{window.rafs++;return r(f)};"""
fejl = []; ok = []
def tjek(navn, sandt, info=''):
    ok.append(bool(sandt)); print('OK  ' if sandt else 'FEJL', navn, info, flush=True)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'])
    def side(url, w, h, touch=True):
        c = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch); c.add_init_script(INIT)
        x = c.new_page(); x.on('pageerror', lambda e: fejl.append(str(e))); x.goto(U + url); return x
    s = side('skaerm.html?proeve', 1280, 720, False); s.wait_for_function("localStorage.getItem('quiz-vaert')")
    def gem(): return json.loads(s.evaluate("localStorage.getItem('quiz-vaert')"))
    def st():
        x = gem()['state']; return json.loads(x) if isinstance(x, str) else x
    g = gem(); ph = []
    for i in range(N):
        q = side(f"index.html?kode={g['code']}", 390, 844); q.locator('#navn').fill(f'Spiller {i+1}')
        q.locator('.join .valg-kort').first.click(); q.get_by_role('button', name='Vær med').click(); ph.append(q)
    for q in ph: q.get_by_role('button', name='Ram midnat').wait_for(timeout=40000)
    # 6 runder: start og stop på skift
    for r in range(12):
        for q in ph:
            q.evaluate("""()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.closest('.ventespil,.vente')).pop()||[...document.querySelectorAll('button')].find(b=>/midnat|stop|igen/i.test(b.textContent)&&b.offsetParent);
              if(b)for(const t of ['pointerdown','pointerup','click'])b.dispatchEvent(new (t=='click'?MouseEvent:PointerEvent)(t,{bubbles:true,pointerId:1,detail:1}))}""")
        time.sleep(.9)
    time.sleep(1); x = st(); tal = [y.get('midnat') for y in x['players']]
    tjek('resultater er nået frem', sum(t is not None for t in tal) >= N * .6, tal)
    s.screenshot(path=UD/'vente-skaerm.png'); ph[0].screenshot(path=UD/'vente-mobil.png')
    tjek('ingen point for ventespillet', all(not y.get('points') and not y.get('total') for y in x['players']))
    # Genindlæs tre midt i spillet, og start så quizzen, mens resten spiller
    for q in ph[:3]: q.reload()
    time.sleep(3)
    for q in ph: q.evaluate("()=>{const b=[...document.querySelectorAll('button')].find(b=>/midnat|igen/i.test(b.textContent)&&b.offsetParent);b&&b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1}))}")
    t0 = time.time(); s.keyboard.press('Space')
    for q in ph: q.locator('.svar').first.wait_for(timeout=5000)
    tjek('alle ser spørgsmål 1', True, f'{time.time()-t0:.1f} s'); tjek('ingen har svaret ved et uheld', not st()['answers'] if 'answers' in st() else True)
    ph[4].screenshot(path=UD/'vente-start.png')
    tjek('ventespillet er væk', all(q.get_by_text('Ram midnat').count() == 0 for q in ph))
    x = st(); tjek('alle er forbundet', sum(y['connected'] for y in x['players']) == N)
    time.sleep(5)
    for q in ph: q.locator('.svar:not(:disabled)').first.click(timeout=5000)
    s.wait_for_function("(()=>{const x=JSON.parse(localStorage.getItem('quiz-vaert')).state;return (typeof x=='string'?JSON.parse(x):x).phase=='reveal'})()", timeout=8000)
    tjek('alle svar kom med, og facit vises', True); time.sleep(12)
    a = [q.evaluate('rafs') for q in ph]; time.sleep(1); c = [q.evaluate('rafs') for q in ph]
    tjek('ingen skjult animation kører videre på mobilerne', all(y - z <= 2 for y, z in zip(c, a)), [y - z for y, z in zip(c, a)])
    tjek('ingen fejl i browserne', not fejl, fejl[:3])
finally:
    web.terminate(); srv.terminate()
print(sum(ok), 'af', len(ok), 'bestået'); sys.exit(0 if all(ok) and len(ok) > 7 else 1)
