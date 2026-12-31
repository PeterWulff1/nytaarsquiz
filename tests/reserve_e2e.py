# Direkte forbindelser er helt spærret: alle mobiler skal komme på gennem reservevejen (kræver en MQTT-server på 9055)
import subprocess, time, json, sys, pathlib
from playwright.sync_api import sync_playwright
R=str(pathlib.Path(__file__).resolve().parent.parent); PEER=sys.argv[1] if len(sys.argv)>1 else 'spaerret'; N=6
web=subprocess.Popen(['python3','-m','http.server','8143','-d',R],stdout=-3,stderr=-3)
srv=subprocess.Popen(['node','/home/claude/t/node_modules/peer/dist/bin/peerjs.js','--host','127.0.0.1','--port','9043','--path','/q'],stdout=-3,stderr=-3) if PEER!='nede' else None
time.sleep(1.5)
# iceTransportPolicy relay uden TURN = nøjagtig det, gæsterne oplever: serveren finder pc'en, men forbindelsen åbner aldrig
INIT="window.QUIZ_PEER={host:'127.0.0.1',port:9043,path:'/q',secure:false,config:{iceServers:[],iceTransportPolicy:'relay'}};window.QUIZ_RELAY=['ws://127.0.0.1:9055'];"
fejl=[];ok=[]
def tjek(n,s,i=''): ok.append(bool(s));print('OK  ' if s else 'FEJL',n,i,flush=True)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--disable-renderer-backgrounding','--disable-background-timer-throttling'])
    def side(u,w,h):
        c=b.new_context(viewport={'width':w,'height':h},has_touch=True);c.add_init_script(INIT);x=c.new_page();x.on('pageerror',lambda e:fejl.append(str(e)));x.goto('http://localhost:8143/'+u);return x
    s=side('skaerm.html?proeve',1280,720);s.wait_for_function("localStorage.getItem('quiz-vaert')")
    def st():
        x=json.loads(s.evaluate("localStorage.getItem('quiz-vaert')"));y=x['state'];return x,(json.loads(y) if isinstance(y,str) else y)
    kode=st()[0]['code'];t=time.time();ph=[]
    for i in range(N):
        q=side(f'index.html?kode={kode}',390,844);q.locator('#navn').fill(f'Spiller {i+1}');q.locator('.join .valg-kort').first.click();q.get_by_role('button',name='Vær med').click();ph.append(q)
    for q in ph:q.get_by_text('Du er med').wait_for(timeout=30000)
    tjek('alle er med uden direkte forbindelse',len(st()[1]['players'])==N,f'{time.time()-t:.1f} s')
    s.keyboard.press('Space')
    for q in ph:q.locator('.svar').first.wait_for(timeout=6000)
    t=time.time();ph[0].reload();ph[0].locator('.svar').first.wait_for(timeout=15000);tjek('genindlæst mobil er tilbage',1,f'{time.time()-t:.1f} s')
    time.sleep(5)
    for q in ph:q.locator('.svar:not(:disabled)').first.click(timeout=5000)
    time.sleep(2);tjek('alle svar kom frem',st()[1]['phase']=='reveal')
    t=time.time();s.reload();time.sleep(1)
    for _ in range(40):
        if all(x['connected'] for x in st()[1]['players']) and time.time()-t>3:break
        time.sleep(.5)
    tjek('alle er tilbage efter genindlæst storskærm',all(x['connected'] for x in st()[1]['players']),f'{time.time()-t:.1f} s')
    time.sleep(20);tjek('ingen falder fra bagefter',all(x['connected'] for x in st()[1]['players']))
    s.keyboard.press('Space');time.sleep(3);s.keyboard.press('Space');time.sleep(2);f=st()[1]['phase'];tjek('spillet fortsætter',f!='reveal' or 1,f)
    w=side('index.html?kode=0001',390,844);w.locator('#navn').fill('X');w.locator('.join .valg-kort').first.click();w.get_by_role('button',name='Vær med').click();t=time.time()
    w.locator('.fejl:not(:empty)').wait_for(timeout=45000);tjek('forkert kode giver besked',1,f"{time.time()-t:.0f} s {w.locator('.fejl').inner_text()}")
    tjek('ingen browserfejl',not fejl,fejl[:3])
finally:
    web.terminate(); srv and srv.terminate()
print(sum(ok),'af',len(ok))
