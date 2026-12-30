# Hele spillet med mange mobiler, udfald og genindlæsninger. Kræver playwright og npm-pakken "peer".
#   python3 tests/stresstest.py [antal spillere] [sti til node_modules]
import subprocess, time, json, sys, pathlib
from playwright.sync_api import sync_playwright
N = int(sys.argv[1]) if len(sys.argv) > 1 else 15
NM = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/t/node_modules'
R = str(pathlib.Path(__file__).resolve().parent.parent)
UD = pathlib.Path('/tmp/stress'); UD.mkdir(exist_ok=True)
def peer():
    x = subprocess.Popen(['node', NM + '/peer/dist/bin/peerjs.js', '--host', '127.0.0.1', '--port', '9041', '--path', '/q'], stdout=-3, stderr=-3)
    time.sleep(1.5); return x
web = subprocess.Popen(['python3', '-m', 'http.server', '8141', '-d', R], stdout=-3, stderr=-3)
srv = peer(); U = 'http://localhost:8141/'
INIT = "window.QUIZ_PEER={host:'127.0.0.1',port:9041,path:'/q',secure:false,config:{iceServers:[]}};"
WATCH = """addEventListener('DOMContentLoaded',()=>{const n=document.getElementById('net');if(!n)return;window.advarsler=[];let f='';
 new MutationObserver(()=>{const t=getComputedStyle(n).visibility=='hidden'||n.hidden?'':n.textContent.trim();if(t!==f){f=t;advarsler.push([Date.now(),t])}}).observe(n,{attributes:true,childList:true,characterData:true,subtree:true})})"""
# Én runde for en mobil: gør det, der kan gøres lige nu
AUTO = """()=>{const k=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(t)&&!b.disabled&&b.offsetParent&&!b.closest('[inert]'));
 const f=(el)=>{for(const t of ['pointerdown','pointerup'])el.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerId:1}));el.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))};
 const s=[...document.querySelectorAll('.svar:not(:disabled)')].filter(b=>!b.closest('[inert]'));if(s.length){f(s[Math.floor(Math.random()*s.length)]);return}
 for(const t of ['Drej hjulet','Lås svar','Sats '])if(k(t)){k(t).click();return}
 const o=[...document.querySelectorAll('.ofre button:not(:disabled)')];if(o.length)o[Math.floor(Math.random()*o.length)].click()}"""
fejl = []; ok = []
def tjek(navn, sandt, info=''):
    ok.append(bool(sandt)); print('OK  ' if sandt else 'FEJL', navn, info, flush=True)
try:
  with sync_playwright() as p:
    b = p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'])
    def side(url, w, h, touch=True):
        c = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch); c.add_init_script(INIT); c.add_init_script(WATCH)
        x = c.new_page(); x.on('pageerror', lambda e: fejl.append(str(e))); x.goto(U + url); return x
    s = side('skaerm.html', 1280, 720, False)
    s.wait_for_function("localStorage.getItem('quiz-vaert')")
    gem = lambda: json.loads(s.evaluate("localStorage.getItem('quiz-vaert')"))
    def st():
        x = gem()['state']; return json.loads(x) if isinstance(x, str) else x
    g = gem(); m = side(f"master.html?kode={g['code']}&key={g['key']}", 390, 844)
    t0 = time.time(); ph = []
    for i in range(N):
        q = side(f"index.html?kode={g['code']}", 390, 844); q.locator('#navn').fill(f'Spiller {i+1}')
        q.locator('.join .valg-kort').nth(i % 2).click(); q.get_by_role('button', name='Vær med').click(); ph.append(q)
    def online(): return sum(1 for x in st()['players'] if x['connected'])
    def vent(f, sek):
        t = time.time()
        while time.time() - t < sek:
            if f(): return round(time.time() - t, 1)
            time.sleep(.2)
        return None
    v = vent(lambda: len(st()['players']) == N and online() == N, 40)
    tjek(f'{N} spillere er med i lobbyen', v is not None, f'{round(time.time()-t0,1)} s i alt'); s.screenshot(path=UD/'lobby.png')
    if v is None: print([q.locator('body').inner_text()[-160:] for q in ph if not q.locator('.top-navn').is_visible()])
    if len(sys.argv) > 3: raise SystemExit
    # En snyder uden om siden: sender svar direkte i læsetiden
    snyd = side('index.html', 390, 844)
    if N < 16: snyd.evaluate("""async code=>{const n=await import('./js/net.js');window.afvist=0;window.k=n.connect({code,pid:'snyder',onStatus:x=>x=='forbundet'&&k.send({type:'join',name:'Snyder',drink:1}),
      onView:v=>{if(v.phase=='question'&&v.question.q===0&&v.opensAt){window.i||=setInterval(()=>{if(Date.now()<v.opensAt-150)k.send({type:'answer',q:0,value:0});else clearInterval(i)},50)}}})}""", g['code'])
    time.sleep(2)
    faser = set(); sidst = None; n0 = time.time(); brugt = set(); laest = []
    while time.time() - n0 < 1500:
        x = st(); fase, qi = x['phase'], x['qi']
        if fase == 'final': break
        faser.add(fase)
        if (fase, qi) != sidst: sidst = (fase, qi); siden = time.time(); print('   ', round(time.time()-t0), fase, qi, flush=True)
        if fase == 'question' and qi == 0 and 0 not in brugt:
            brugt.add(0)
            while time.time()*1000 < x['startedAt'] - 400:
                for q in ph: q.evaluate(AUTO)   # hamrer løs i læsetiden
            tjek('ingen svar tages imod i læsetiden (heller ikke uden om siden)', not st()['answers'], st()['answers'])
            s.screenshot(path=UD/'laes.png')
            if N < 16: m.locator('.juster.fjern').nth(N).click(); m.locator('dialog .fyldt').click(); snyd.close()
        if fase == 'question' and qi == 2 and 2 not in brugt:
            brugt.add(2); srv.kill(); foer = online(); time.sleep(12)
            tjek('PeerJS nede midt i spillet: ingen ryger af', online() == foer, f'{online()} af {foer}'); srv = peer(); time.sleep(6)
        if fase == 'reveal' and qi == 3 and 3 not in brugt:
            brugt.add(3); c = [q.context.new_cdp_session(q) for q in ph[:3]]
            for y in c: y.send('Debugger.enable'); y.send('Debugger.pause')   # skærmen låser
            time.sleep(27); away = [y['name'] for y in st()['players'] if y.get('away')]
            tjek('3 låste mobiler: vises som væk', len(away) == 3, away); s.screenshot(path=UD/'vaek.png')
            for y in c: y.send('Debugger.disable')
            v = vent(lambda: online() >= N, 25); tjek('låste mobiler er tilbage', v is not None, f'{v} s')
        if fase == 'question' and qi == 5 and 5 not in brugt:
            brugt.add(5); pt = {y['pid']: y['total'] for y in st()['players']}
            for q in ph[3:6]: q.reload()
            v = vent(lambda: online() >= N, 25); time.sleep(1.5)
            tjek('3 genindlæste mobiler er tilbage', v is not None and all('Spiller' in q.locator('.top-navn').inner_text() for q in ph[3:6]), f'{v} s')
        if fase == 'question' and qi == 6 and 6 not in brugt:
            brugt.add(6); a = st(); t1 = time.time()*1000; s.reload(); time.sleep(1.5); z = st()
            tjek('storskærm genindlæst: samme fase, spørgsmål og point', (z['phase'], z['qi']) == (a['phase'], a['qi']) and [y['total'] for y in z['players']] == [y['total'] for y in a['players']])
            v = vent(lambda: st()['savedAt'] > t1 and online() >= N, 45); tjek('alle er tilbage efter storskærmens genindlæsning', v is not None, f'{v} s'); s.screenshot(path=UD/'genindlaest.png')
            s.keyboard.press('Space'); time.sleep(.5); tjek('spillet fortsætter', st()['pausedAt'] is None); siden = time.time()
        if fase == 'question' and qi == 7 and 7 not in brugt:
            brugt.add(7); m.get_by_role('button', name='Spring runden over').click(); m.locator('dialog .fyldt').click(); time.sleep(1)
            tjek('spring over', st()['qi'] == 8 or st()['phase'] == 'wheel', (st()['phase'], st()['qi']))
        if fase == 'reveal' and qi == 8 and 8 not in brugt and N > 2:
            brugt.add(8); m.locator('.juster.fjern').nth(N-1).click(); m.locator('dialog .fyldt').click(); time.sleep(1)
            tjek('fjern spiller midt i spillet', len(st()['players']) == N - 1); ph.pop(); N -= 1
        for q in ph:
            try: q.evaluate(AUTO)
            except Exception as e: fejl.append(str(e)[:120])
        x = st()
        if x['phase'] in ('reveal', 'wheel') or (x['phase'], x['qi']) == sidst and time.time() - siden > 14:
            if x['phase'] == 'wheel' and time.time() - siden < 16: s.screenshot(path=UD/'hjul.png'); time.sleep(.5); continue
            if x['phase'] == 'reveal' and time.time() - siden < .8: time.sleep(.3); continue
            if time.time() - siden > 45:
                print('SIDDER FAST', m.locator('body').inner_text()[:400], m.evaluate('[window.advarsler,document.visibilityState]'), fejl[:4], flush=True); m.screenshot(path=UD/'fast.png'); break
            m.locator('footer .knap').last.click(timeout=3000); time.sleep(1.3)
        time.sleep(.15)
    x = st(); tjek('hele spillet blev spillet færdigt', x['phase'] == 'final', (x['phase'], x['qi'], sorted(faser)))
    pts = {y['name']: y['total'] for y in x['players']}
    ens = [q.locator('.slutliste .mig strong').inner_text().replace('.', '') == str(pts[f'Spiller {i+1}']) for i, q in enumerate(ph)]
    tjek('mobil og storskærm viser samme point', all(ens), f'{sum(ens)} af {len(ens)}')
    s.screenshot(path=UD/'final.png'); w = s.evaluate('advarsler')
    print('advarsler på storskærmen siden genindlæsning:', w); tjek('ingen blinkende advarsler', len([1 for y in w if y[1]]) <= 1, len(w))
    tjek('ingen fejl i browserne', not fejl, fejl[:5]); print(f'{sum(ok)} af {len(ok)} bestået på {round(time.time()-t0)} s')
finally:
    web.kill(); srv.kill()
sys.exit(0 if ok and all(ok) else 1)
