from common import *
import random
G='#0b2c25';G2='#12392f';BX='#731628';MB='#15233f';CH='#e2c78e';GO='#c9a45c';IV='#f6efdf';INK='#14201c'
COL=[(BX,IV,CH),(IV,INK,GO),(MB,IV,CH),(CH,INK,'#7d5f26')]
B="'Bodoni'"
SUIT=['M0 40C-14 26-42 8-42-14C-42-32-28-40-17-40C-8-40-2-34 0-27C2-34 8-40 17-40C28-40 42-32 42-14C42 8 14 26 0 40Z',
 'M0-42C12-26 42-10 42 10C42 24 31 31 21 31C13 31 7 28 4 22C5 32 9 38 15 42H-15C-9 38-5 32-4 22C-7 28-13 31-21 31C-31 31-42 24-42 10C-42-10-12-26 0-42Z',
 'M0-44C9-28 20-12 32 0C20 12 9 28 0 44C-9 28-20 12-32 0C-20-12-9-28 0-44Z',
 'M0-42A19 19 0 0 1 14-10A19 19 0 1 1 5 17C6 30 9 37 15 42H-15C-9 37-6 30-5 17A19 19 0 1 1-14-10A19 19 0 0 1 0-42Z']
def suit(i,x,y,s,f,extra=''): return f'<path d="{SUIT[i]}" transform="translate({x} {y}) scale({s})" fill="{f}" {extra}/>'
def burst(cx,cy,r,n,op,seed=1,inner=.18,w=2,drop=.16):
    rnd=random.Random(seed);s=f'<g fill="none" stroke="{GO}" stroke-width="{w}" opacity="{op}" stroke-linecap="round">';d=''
    for i in range(n):
        a=2*math.pi*i/n;L=r*(1 if i%2==0 else .72)*(.94+.1*rnd.random())
        x0,y0=cx+math.cos(a)*r*inner,cy+math.sin(a)*r*inner
        x1,y1=cx+math.cos(a)*L,cy+math.sin(a)*L+r*drop
        mx,my=cx+math.cos(a)*L*.62,cy+math.sin(a)*L*.62
        s+=f'<path d="M{x0:.1f} {y0:.1f}Q{mx:.1f} {my:.1f} {x1:.1f} {y1:.1f}"/>'
        d+=f'<circle cx="{x1:.1f}" cy="{y1:.1f}" r="{w*(2.1 if i%2==0 else 1.4):.1f}"/>'
    return s+f'</g><g fill="{CH}" opacity="{min(1,op*1.3)}">{d}</g>'
def card(x,y,w,h,k=16):  # kort med indadbuede hjørner
    return f'M{x+k} {y}H{x+w-k}A{k} {k} 0 0 0 {x+w} {y+k}V{y+h-k}A{k} {k} 0 0 0 {x+w-k} {y+h}H{x+k}A{k} {k} 0 0 0 {x} {y+h-k}V{y+k}A{k} {k} 0 0 0 {x+k} {y}Z'
ROM=['XII','I','II','III','IIII','V','VI','VII','VIII','IX','X','XI']
def rim(cx,cy,r):
    t=r*.075;s=''
    # bøjle og krone
    s+=f'<circle cx="{cx}" cy="{cy-r*1.235}" r="{r*.105}" fill="none" stroke="{GO}" stroke-width="{r*.032}"/>'
    s+=f'<rect x="{cx-r*.06}" y="{cy-r*1.19}" width="{r*.12}" height="{r*.2}" fill="{GO}"/><rect x="{cx-r*.095}" y="{cy-r*1.175}" width="{r*.19}" height="{r*.085}" rx="{r*.02}" fill="{CH}"/>'
    for i in range(-3,4): s+=f'<line x1="{cx+i*r*.025}" y1="{cy-r*1.165}" x2="{cx+i*r*.025}" y2="{cy-r*1.1}" stroke="{GO}" stroke-width="{r*.008}"/>'
    s+=f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{GO}"/><circle cx="{cx}" cy="{cy}" r="{r*.975}" fill="{CH}"/><circle cx="{cx}" cy="{cy}" r="{r-t}" fill="{GO}"/>'
    return s
def ticks(cx,cy,r):
    s=''
    for i in range(60):
        big=i%5==0;p=pol(cx,cy,r*.975,i*6);q=pol(cx,cy,r*(.905 if big else .94),i*6)
        s+=f'<line x1="{p[0]:.1f}" y1="{p[1]:.1f}" x2="{q[0]:.1f}" y2="{q[1]:.1f}" stroke="{INK}" stroke-width="{r*(.022 if big else .008):.2f}"/>'
    return s
def watch(cx,cy,R,frac,num,fs,roman=True,mode='run'):
    r=R*.905;s=rim(cx,cy,R)+f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{IV}"/>';ang=360*(1-frac)
    if frac: s+=f'<path d="{sector(cx,cy,r*.895,ang,359.99)}" fill="{CH}"/>'
    s+=ticks(cx,cy,r)+f'<circle cx="{cx}" cy="{cy}" r="{r*.895}" fill="none" stroke="{INK}" stroke-width="{r*.008}"/>'
    if roman:
        for i,n in enumerate(ROM):
            x,y=pol(cx,cy,r*.735,i*30)
            s+=f'<text transform="translate({x:.1f} {y:.1f}) rotate({i*30 if i not in(4,5,6,7,8) else i*30+180})" y="{r*.075:.1f}" text-anchor="middle" font-family={B} font-weight="800" font-size="{r*.17:.0f}" fill="{INK}">{n}</text>'
    # breguetviser
    s+=f'<g transform="rotate({ang} {cx} {cy})" fill="{BX}"><path d="M{cx-r*.016} {cy}L{cx-r*.016} {cy-r*.62}H{cx+r*.016}L{cx+r*.016} {cy}Z"/><circle cx="{cx}" cy="{cy-r*.67}" r="{r*.052}" fill="none" stroke="{BX}" stroke-width="{r*.026}"/><path d="M{cx-r*.024} {cy-r*.715}L{cx} {cy-r*.93}L{cx+r*.024} {cy-r*.715}Z"/></g>'
    # guillocheret midte
    m=r*.43;s+=f'<circle cx="{cx}" cy="{cy}" r="{m}" fill="{G}" stroke="{GO}" stroke-width="{r*.02}"/>'
    s+=f'<g fill="none" stroke="{GO}" stroke-width="{max(.6,r*.0035):.2f}" opacity=".4">'+''.join(f'<ellipse cx="{cx}" cy="{cy}" rx="{m*.93:.1f}" ry="{m*.5:.1f}" transform="rotate({k*10} {cx} {cy})"/>' for k in range(18))+'</g>'
    s+=f'<circle cx="{cx}" cy="{cy}" r="{m*.68}" fill="{G}"/>'
    s+=f'<text x="{cx}" y="{cy+fs*.35:.1f}" text-anchor="middle" font-family={B} font-weight="700" font-size="{fs}" fill="{IV}">{num}</text>'
    return s
GL='#101a1c';IR='#4f8f7d'
def tring(cx,cy,R):  # irgrøn kobberkant, guldliste og takker som på rådhustårnet
    s=f'<circle cx="{cx}" cy="{cy}" r="{R}" fill="{IR}"/><circle cx="{cx}" cy="{cy}" r="{R*.985}" fill="none" stroke="#2f6557" stroke-width="{R*.012}"/><circle cx="{cx}" cy="{cy}" r="{R*.945}" fill="{GO}"/><circle cx="{cx}" cy="{cy}" r="{R*.925}" fill="{GL}"/>'
    for i in range(72):
        x,y=pol(cx,cy,R*.918,i*5);s+=f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{R*.034:.1f}" fill="{CH if i%2 else GO}"/>'
    return s+f'<circle cx="{cx}" cy="{cy}" r="{R*.945}" fill="none" stroke="{GO}" stroke-width="{R*.03}"/>'
_n=0
def tower(cx,cy,R,frac,num,fs,roman=True):
    global _n;_n+=1;ang=360*(1-frac);s=tring(cx,cy,R);r=R*.885
    s+=f'<defs><clipPath id="u{_n}"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath></defs><g clip-path="url(#u{_n})">'
    if frac: s+=f'<path d="{sector(cx,cy,r,ang,359.99)}" fill="{BX}"/>'
    st=R*.105;s+=f'<g stroke="#000" stroke-opacity=".42" stroke-width="{max(.8,R*.008):.1f}">'
    for k in range(-9,10): s+=f'<line x1="{cx+k*st:.1f}" y1="{cy-R}" x2="{cx+k*st:.1f}" y2="{cy+R}"/><line x1="{cx-R}" y1="{cy+k*st:.1f}" x2="{cx+R}" y2="{cy+k*st:.1f}"/>'
    s+='</g></g>'
    a,b=R*.845,R*.50
    s+=f'<circle cx="{cx}" cy="{cy}" r="{a}" fill="none" stroke="{CH}" stroke-width="{R*.032}"/><circle cx="{cx}" cy="{cy}" r="{b}" fill="none" stroke="{CH}" stroke-width="{R*.02}"/>'
    m=(a+b)/2
    for i in range(12):
        if roman:
            x,y=pol(cx,cy,m,i*30);f=R*.165
            s+=f'<text transform="translate({x:.1f} {y:.1f}) rotate({i*30}) scale(1 1.95)" y="{f*.345:.1f}" text-anchor="middle" font-family={B} font-weight="800" font-size="{f:.1f}" fill="{CH}" stroke="{CH}" stroke-width="{R*.006:.2f}">{ROM[i]}</text>'
        else:
            s+=f'<rect x="{cx-R*.022}" y="{cy-a}" width="{R*.044}" height="{a-b}" fill="{CH}" transform="rotate({i*30} {cx} {cy})"/>'
        h=a-b  # spyd med rude mellem tallene
        s+=f'<g transform="rotate({i*30+15} {cx} {cy})" fill="{GO}"><rect x="{cx-R*.006}" y="{cy-a}" width="{R*.012}" height="{h}"/><path d="M{cx} {cy-m-R*.085}L{cx+R*.026} {cy-m}L{cx} {cy-m+R*.085}L{cx-R*.026} {cy-m}Z"/></g>'
    # viser
    s+=f'<g transform="rotate({ang} {cx} {cy})" fill="{IV}" stroke="{GL}" stroke-width="{R*.01}"><path d="M{cx-R*.03} {cy}L{cx-R*.022} {cy-R*.60}L{cx-R*.055} {cy-R*.66}L{cx} {cy-R*.90}L{cx+R*.055} {cy-R*.66}L{cx+R*.022} {cy-R*.60}L{cx+R*.03} {cy}Z"/></g>'
    # solen
    s+=f'<g fill="{CH}">'
    for i in range(32):
        l=R*(.46 if i%2==0 else .40);w=R*.036
        s+=f'<path d="M{cx-w} {cy-R*.30}Q{cx-w*.2} {cy-l*.85} {cx+(w*.35 if i%2 else 0)} {cy-l}Q{cx+w*.5} {cy-l*.8} {cx+w} {cy-R*.30}Z" transform="rotate({i*11.25} {cx} {cy})" fill="{CH if i%2==0 else GO}"/>'
    s+=f'</g><circle cx="{cx}" cy="{cy}" r="{R*.325}" fill="{G}" stroke="{CH}" stroke-width="{R*.018}"/>'
    return s+f'<text x="{cx}" y="{cy+fs*.35:.1f}" text-anchor="middle" font-family={B} font-weight="700" font-size="{fs}" fill="{IV}">{num}</text>'
def board(x,y,w,h,gap,cx,cy,bite,k,pad,lock=False,bg=G):
    W=(w-gap)/2;H=(h-gap)/2;s=''
    for i in range(4):
        X=x+(i%2)*(W+gap);Y=y+(i//2)*(H+gap);f,t,l=COL[i]
        s+=f'<path d="{card(X,Y,W,H,k)}" fill="{G2 if lock else f}" '+(f'stroke="{GO}" stroke-width="1.5"' if lock else '')+'/>'
        s+=f'<path d="{card(X+pad,Y+pad,W-2*pad,H-2*pad,k)}" fill="none" stroke="{GO if lock else l}" stroke-width="{1 if lock else 2}" opacity="{.6 if lock else 1}"/>'
    return s+f'<circle cx="{cx}" cy="{cy}" r="{bite}" fill="{bg}"/>'
def T(x,y,s,fs,side='left',w=600,c=IV,ex=''): return f'<div class="t" style="{side}:{x}px;top:{y}px;font-size:{fs}px;font-weight:{w};color:{c};{ex}">{s}</div>'
# ---- a: spørgsmål
cx,cy,R=640,474,202
a=f'<svg width="1280" height="720"><rect width="1280" height="720" fill="{G}"/>'
a+=burst(24,222,92,24,.75,2)+burst(1256,222,92,24,.75,5)+burst(640,482,268,48,.6,8,.3,2,.04)
a+=board(40,262,1200,424,14,cx,cy,213,18,9)+tower(cx,cy,R,.7,14,82)
for i,o in enumerate(OPT):
    X=104 if i%2==0 else 1176;Y=(262 if i<2 else 481)+102
    a+=suit(i,X,Y,.86,[CH,BX,CH,INK][i])
a+='</svg>'
for i,o in enumerate(OPT): a+=T(158,(262 if i<2 else 481)+(79 if i==2 else 72),o,[52,52,37,52][i],'left' if i%2==0 else 'right',700,COL[i][1])
a+=T(40,30,'Spørgsmål 7 af 26',28)+T(40,30,'Straffehjul om 3 spørgsmål',28,'right')+'<div class="t" style="left:0;width:1280px;text-align:center;top:30px;font-size:28px;font-weight:600">4 af 6 har svaret</div>'
a+=f'<div class="q" style="left:40px;width:1200px;top:82px;font-size:49px">Hvilket password brugte hackeren angiveligt<br>til at få fat i 8,8 millioner CPR-numre?</div>'
# ---- c: kort
cx,cy,R=356,364,322;r=R;s=.092;ox,oy=cx-2900*s,cy-2420*s
kx,ky=proj(*KB);kx=ox+kx*s;ky=oy+ky*s
c=f'<svg width="1280" height="720"><rect width="1280" height="720" fill="{G}"/>'+burst(48,70,80,22,.8,3)+burst(690,130,50,20,.8,4)+burst(676,640,62,20,.7,9)
c+=f'<defs><clipPath id="k"><circle cx="{cx}" cy="{cy}" r="{r*.88}"/></clipPath></defs>'+tring(cx,cy,R)
c+=f'<circle cx="{cx}" cy="{cy}" r="{r*.88}" fill="{MB}" stroke="{CH}" stroke-width="8"/><g clip-path="url(#k)"><g transform="translate({ox} {oy}) scale({s})"><path d="{DK["land"]}" fill="#34466b"/><path d="{FOC}" fill="{CH}"/></g></g>'
E_=pol(cx,cy,r*.9,62);dx,dy=E_[0]-kx,E_[1]-ky;L=math.hypot(dx,dy);rot=math.degrees(math.atan2(dx,-dy))
c+=f'<g transform="translate({kx:.1f} {ky:.1f}) rotate({rot:.1f})" fill="{BX}" stroke="{IV}" stroke-width="1.5"><path d="M0 -3L-9 -40H-4V{-L}H4V-40H9Z"/></g>'
pos={'Anna':(14,-6,'start'),'Bo':(0,28,'middle'),'Carla':(0,28,'middle'),'Ditte':(0,-28,'middle'),'Emil':(8,30,'end'),'Freja':(0,-28,'middle')}
for d,n,p,(px,py) in results():
    X,Y=ox+px*s,oy+py*s;q=pos[n]
    c+=f'<circle cx="{X:.1f}" cy="{Y:.1f}" r="7" fill="{BX}" stroke="{IV}" stroke-width="3"/>'+tag(X+q[0],Y+q[1],n,q[2],IV,INK,24,.58,.33)
for i in range(7): c+=f'<line x1="764" x2="1240" y1="{318+i*58}" y2="{318+i*58}" stroke="{GO}" stroke-width="{2 if i in(0,6) else 1}" opacity="{1 if i in(0,6) else .5}"/>'
c+='</svg>'+T(764,34,'Spørgsmål 9 af 26',28)+f'<div class="q" style="left:764px;width:476px;top:80px;font-size:33px;text-align:left;line-height:1.12;font-weight:600">Hvor var epicentret<br>for jordskælvet i maj?</div>'
c+=f'<div class="t sc" style="left:758px;top:186px;font-size:104px;color:{CH}">Køge Bugt</div>'
for i,(d,n,p,_) in enumerate(results()):
    y=329+i*58;f=CH if i==0 else IV
    c+=T(764,y,n,36,w=700,c=f)+T(170,y+3,f'{d} km',30,'right',500,f)+T(40,y,pt_(p),36,'right',700,f)
# ---- d: stillingen
P=[('Ditte',5240),('Anna',4815),('Freja',4390),('Bo',3760),('Emil',3205),('Carla',2470)]
d=f'<svg width="1280" height="720"><rect width="1280" height="720" fill="{G}"/>'+burst(146,170,175,34,.95,1,.2,2.8)+burst(560,96,105,24,.55,6)+burst(1232,300,120,26,.4,7)
d+=f'<rect y="586" width="1280" height="134" fill="{IV}"/><rect y="586" width="1280" height="5" fill="{GO}"/><rect y="596" width="1280" height="1.5" fill="{GO}"/>'
top,bot=196,474
def half(y):  # fløjtens halve bredde
    t=(y-top)/(bot-top);return 38+9*math.sin(t*math.pi*.9) if t<.62 else (38+9*math.sin(.62*math.pi*.9))*math.sqrt(max(0,1-((t-.62)/.38)**2))
def bowl(X,y0,ins):
    ys=[y0+(bot-ins-y0)*i/40 for i in range(41)]
    l=[(X-max(0,half(y)-ins),y) for y in ys];rr=[(X+max(0,half(y)-ins),y) for y in reversed(ys)]
    return 'M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in l+rr)
for i,(n,p) in enumerate(P):
    X=146+i*197.6;lv=bot-8-(bot-top-34)*p/5240*.97;rnd=random.Random(i+3)
    d+=f'<path d="{bowl(X,top,0)}Z" fill="{IV}" opacity=".13"/><path d="{bowl(X,lv,5)}Z" fill="{CH}"/><ellipse cx="{X}" cy="{lv}" rx="{half(lv)-5:.1f}" ry="5" fill="{IV}"/>'
    for k in range(12):
        y=lv+16+rnd.random()*(bot-lv-60);d+=f'<circle cx="{X+(rnd.random()-.5)*50:.1f}" cy="{y:.1f}" r="{1.8+rnd.random()*2:.1f}" fill="{IV}"/>'
    d+=f'<path d="{bowl(X,top,0)}" fill="none" stroke="{IV}" stroke-width="3"/><ellipse cx="{X}" cy="{top}" rx="{half(top):.1f}" ry="6" fill="none" stroke="{IV}" stroke-width="2.5"/>'
    d+=f'<path d="M{X-4} {bot-2}C{X-2} {bot+30} {X-2} 560 {X-5} 578C{X-14} 590 {X-46} 592 {X-46} 598H{X+46}C{X+46} 592 {X+14} 590 {X+5} 578C{X+2} 560 {X+2} {bot+30} {X+4} {bot-2}Z" fill="{"#d9d3c3"}" stroke="{GO}" stroke-width="1"/>'
d+='</svg>'+f'<div class="t sc" style="right:44px;top:24px;font-size:116px;color:{CH}">Stillingen</div>'
for i,(n,p) in enumerate(P):
    X=146+i*197.6
    d+=f'<div class="t" style="left:{X-95}px;width:190px;text-align:center;top:616px;font-size:33px;font-weight:700;color:{BX if i==0 else INK}">{n}</div><div class="t" style="left:{X-95}px;width:190px;text-align:center;top:659px;font-size:33px;font-weight:600;color:{BX if i==0 else INK}">{p:,}</div>'.replace(',','.')if False else f'<div class="t" style="left:{X-95}px;width:190px;text-align:center;top:616px;font-size:33px;font-weight:700;color:{BX if i==0 else INK}">{n}</div><div class="t" style="left:{X-95}px;width:190px;text-align:center;top:659px;font-size:33px;font-weight:600;color:{BX if i==0 else INK}">{f"{p:,}".replace(",",".")}</div>'
# ---- b: mobil
bx,by,bw,bh=12,392,366,432;cx,cy=195,614
b=f'<svg width="390" height="844"><rect width="390" height="844" fill="{G}"/>'+burst(338,290,44,22,.8,2,w=1.2)
b+=board(bx,by,bw,bh,8,cx,cy,90,12,6,True)+tower(cx,cy,84,.75,3,36,False)
for i in range(4): b+=suit(i,48 if i%2==0 else 342,by+44 if i<2 else by+bh-88,.44,CH)
b+='</svg>'+T(20,32,'Spørgsmål 7 af 26',18)+T(20,32,'Anna',18,'right')+f'<div class="q" style="left:20px;width:350px;top:68px;font-size:37px;text-align:left">{Q}</div>'+T(20,350,'Læs først. Du kan svare om 3 sekunder',19.5,c=CH)
for i,o in enumerate(OPT): b+=T(28,by+76 if i<2 else by+bh-56,o,21,'left' if i%2==0 else 'right',700)
def ff(n,f,w): return f"@font-face{{font-family:'{n}';font-weight:{w};src:url(data:font/woff2;base64,{base64.b64encode(open(ROOT+'fonts/'+f,'rb').read()).decode()}) format('woff2')}}\n"
css=f".scr,.ph{{background:{G};color:{IV};font-family:{B}}}.scr,.ph,svg{{font-optical-sizing:none;font-variation-settings:'opsz' 11}}.scr,.ph{{-webkit-text-stroke:.022em currentColor;paint-order:stroke}}.sc{{-webkit-text-stroke:.008em currentColor}}.q{{font-weight:700;line-height:1.08;text-align:center}}.pn{{font-size:24px;font-weight:700;font-family:{B}}}.sc{{font-family:'Pinyon';font-weight:400}}"
page(5,'Rådhusuret ved midnat',ff('Bodoni','bodoni.woff2','400 900')+ff('Pinyon','pinyon-script-latin-400-normal.woff2',400),css,a,b,c+f'</div><div class="scr" id="d">{d}',[('Flaskegrøn',G),('Bordeaux',BX),('Midnatsblå',MB),('Champagne',CH),('Guld',GO),('Elfenben',IV),('Irgrøn',IR)],f'<p style="font:400 84px/1 Pinyon">Pinyon Script</p><p style="font:700 50px/1.1 Bodoni">Bodoni Moda</p>',"'Bodoni'")
