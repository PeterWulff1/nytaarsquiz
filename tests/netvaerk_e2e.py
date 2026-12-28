import subprocess,time,json,random,sys
from playwright.sync_api import sync_playwright
R='/home/claude/nytaarsquiz'
srv=[subprocess.Popen(['python3','-m','http.server','8103','-d',R],stdout=-3,stderr=-3),
     subprocess.Popen(['node','/home/claude/t/node_modules/peer/dist/bin/peerjs.js','--host','127.0.0.1','--port','9000','--path','/q'],stdout=-3,stderr=-3)]
time.sleep(2)
errs=[]
INIT="window.QUIZ_PEER={host:'127.0.0.1',port:9000,path:'/q',secure:false,config:{iceServers:[]}};"
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--disable-features=WebRtcHideLocalIpsWithMdns','--allow-loopback-in-peer-connection'])
    def ctx(w,h,t):
        c=b.new_context(viewport={'width':w,'height':h},has_touch=t);c.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        c.add_init_script(INIT);pg=c.new_page()
        pg.on('pageerror',lambda e:errs.append(str(e)));return pg
    s=ctx(1280,720,False);s.goto('http://localhost:8103/skaerm.html')
    s.wait_for_function("localStorage.getItem('quiz-vaert')",timeout=10000)
    st=lambda:json.loads(s.evaluate("localStorage.getItem('quiz-vaert')"))
    g=st();print('kode',g['code']);U='http://localhost:8103/'
    m=ctx(390,844,True);m.goto(U+f"master.html?kode={g['code']}&key={g['key']}")
    ph=[]
    for i,n in enumerate(['Anna','Bo','Carla','Ditte','<b>Emil</b>']):
        q=ctx(390,844,True);q.goto(U+f"index.html?kode={g['code']}")
        q.locator('.felt').nth(1).locator('input').fill(n)
        q.locator('.join .valg-kort').nth(i%2).click();q.get_by_role('button',name='Vær med').click();ph.append(q)
    time.sleep(3);s.screenshot(path='lobby.png');print('master:',m.locator('body').inner_text()[:200])
    dead=False;log=[]
    for step in range(200):
        eng=json.loads(st()['state']) if isinstance(st()['state'],str) else st()['state']
        phase=eng.get('phase');qi=eng.get('q',eng.get('qi',eng.get('index')))
        log.append((phase,qi))
        if phase=='final':break
        for i,q in enumerate(ph):
            try:
                if phase=='question':
                    if q.locator('.svar').count(): 
                        a=q.locator('.svar').nth(random.randrange(4))
                        if a.is_enabled():a.click(timeout=1500)
                    elif q.get_by_role('button',name='Lås svar').count():
                        k=q.locator('svg').last
                        if q.locator('.type-kort').count():q.locator('.type-kort svg').first.click(timeout=1500)
                        q.get_by_role('button',name='Lås svar').click(timeout=1500)
                elif phase=='bet': q.locator('.fod .knap').click(timeout=1500)
                elif phase=='wheel':
                    x=q.get_by_role('button',name='Drej hjulet')
                    if x.is_visible():x.click(timeout=1500)
            except Exception as e: log.append(('klik',phase,i,str(e).split('\n')[0][:90]))
        if phase=='wheel':
            time.sleep(7)
            for q in ph:
                x=q.get_by_role('button',name='Drej hjulet')
                if x.is_visible() and x.is_enabled(): x.click(timeout=1500);time.sleep(4.5)
            if step<30:s.screenshot(path='hjul.png');ph[0].screenshot(path='hjul-mobil.png')
            for q in ph:
                if q.locator('.skjold button').count() and q.locator('.skjold button').first.is_visible():q.locator('.skjold button').first.click(timeout=1500);print('skjold brugt')
                if q.locator('.ofre button').count():q.locator('.ofre button').first.click(timeout=1500)
        if len(log)>14 and not dead:   # genindlæs mobil og storskærm midt i spillet
            dead=True;ph[1].reload();s.reload();time.sleep(1)
            s.get_by_role('button',name='Fortsæt spillet').click();time.sleep(16)
            s.screenshot(path='efter.png');print('genforbundet:',s.locator('body').inner_text()[:150])
        m.locator('footer .knap').last.click(timeout=3000);time.sleep(.6)
    s.screenshot(path='final.png');ph[0].screenshot(path='final-mobil.png');m.screenshot(path='master.png')
    print(log[-1],len(log),[x for x in log if x[0]=='klik'][:10]);print('fejl',errs[:10])
    print(ph[4].locator('body').inner_text()[:300])
finally:
  for x in srv:x.kill()
