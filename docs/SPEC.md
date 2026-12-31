# Nytårsquiz 2026: fælles teknisk beskrivelse (kontrakten)

Alle spillertekster er på dansk. Kode: ES-moduler, ingen build, ingen frameworks, ingen CDN til scripts
(biblioteker i `vendor/`). Hostes statisk på GitHub Pages i en undermappe, så alle stier er relative.
Kommentarer og fil-navne enkle: ejeren er IT-studerende og skal kunne rette koden selv.

## Roller og sider
- `index.html` + `js/phone.js`: spillernes mobil. `?kode=1234` udfylder koden.
- `master.html` + `js/master.js`: quizmasterens mobil (fjernbetjening). `?kode=1234&key=abcd`.
- `skaerm.html` + `js/screen.js`: storskærmen på pc/projektor (1280x720 og op, 16:9). Ejer spillets tilstand.
5 spillere (2-8 skal virke). Quizmasteren er ikke spiller.

## Filer og ejere
| Fil | Ejer |
|---|---|
| `js/engine.js`, `tests/engine.test.mjs` | motor |
| `js/questions.js`, `js/content.js` | motor (placeholders og straftekster) |
| `skaerm.html`, `js/screen.js`, `js/scene.js`, `css/screen.css` | storskærm |
| `index.html`, `js/phone.js`, `master.html`, `js/master.js`, `css/phone.css` | mobiler |
| `js/wheel.js`, `js/inputs.js`, `js/map.js`, `js/mapdata.js`, `css/components.css`, `tests/components.html` | komponenter |
| `js/net.js`, `css/base.css`, README | integration (hovedagenten) |
Ret kun dine egne filer. Mangler kontrakten noget, så vælg det enkleste og nævn det i din rapport.

## Motor (`js/engine.js`): ren logik, ingen DOM, intet netværk
```js
export function createEngine({ questions, now = Date.now, rng = Math.random, saved = null })
// => { dispatch(action), tick(), viewFor(role, pid), serialize() }   role: 'screen' | 'phone' | 'master'
```
`dispatch` ignorerer ugyldige handlinger uden at kaste og returnerer true, hvis noget ændrede sig.
`tick()` kaldes ca. 5 gange i sekundet, afslutter udløbne faser og returnerer true ved ændring.
`serialize()` giver JSON; `createEngine({saved})` fortsætter spillet (genindlæst pc), sat på pause hvis en fase løb.

### Handlinger
```
{type:'join', pid, name, drink}            // drink: 1 hygge, 2 fest. Samme pid = genforbind, bevar point
{type:'connected', pid, connected:bool}
{type:'drink', pid, drink}                 // kan ændres når som helst
{type:'answer', pid, q, value}             // q = spørgsmålets index. Første svar gælder
{type:'bet', pid, q, amount}
{type:'spin', pid, round}
{type:'target', pid, round, target}        // target = en anden spillers pid eller 'master'
{type:'decide', round, pid, choice}        // fra master, choice = id fra content.masterChoices
{type:'kick', pid}
{type:'next'} {type:'pause'} {type:'resume'} {type:'adjust', pid, delta}   // master
{type:'reset'}                             // nyt spil, behold spillere
```
### Faser
`lobby` → for hvert spørgsmål: (`bet` kun ved væddemål) → `question` → `reveal` → efter hvert `WHEEL_EVERY`. spørgsmål (indstillinger.js, nu 3): `wheel` → … → `final`.
- `next`: lobby→første (mindst 1 spiller); bet/question: luk nu; reveal→videre; wheel: udfør det manglende tilfældigt
  (spin og ofre; decide→tilfældigt valg), og hvis alt er færdigt →næste; final: intet.
- question/bet lukker selv, når alle forbundne spillere har svaret (en afbrudt mobil får 10 s til at vende tilbage), eller tiden er gået. Uden indsats = mindsteindsats.
- Svar tager motoren imod indtil 400 ms efter fristen.

### Point
Tidsbonus t = resterende tid / varighed ved svar (0..1).
- lyn: rigtigt 800 + 200·t. tidslinje: andel rigtige pladser a: 800a + 200·a·t.
- taet: c = max(0, 1 − |svar−facit| / (0,25·(max−min))): 800c + 200·c·t. Allertættest +100 (delt ved lige).
- kort: afstand d km (haversine), c = max(0, 1 − d/skala), skala 3000 (verden) / 150 (danmark): som taet.
- vaeddemaal: rigtigt +indsats +100·t, forkert −indsats (total aldrig under 0). Mindst 100, højst max(200, 50 % af total),
  rundet ned til hele 10. Man kan altid satse op til 200, også med færre point.
- Spørgsmål 26 (sidste): dobbelt gevinst. Den, der lå sidst ved seneste hjul, får ×1,25 på gevinsten på NÆSTE spørgsmål.
Alle point rundes til heltal. `roundPoints` = point siden sidste hjul (kan være negativ); nulstilles når hjulfasen forlades.
Total består hele spillet.

### Hjul
Rangér efter roundPoints, så total, så tilfældigt. Rang fordeles jævnt på trin 1 (bedst) til 5 (dårligst):
tier = 1 + round((rang−1)·4/(antal−1)); én spiller = 3. Trøstehjul: sidst også ved forrige hjul → trin 4 i stedet for 5.
Hvert hjul har 8 felter af forskellig størrelse. Procenterne står i `js/hjulfelter.js`, teksterne i `js/content.js`.
- sip, shot, bong: straf til én selv. give, giveShot, steal: spilleren vælger offer (`target`); steal tager op til 200 point og kan ikke
  ramme quizmasteren. masterDrinks: quizmasteren får 1 tår. skaal: alle, også quizmasteren, tager en tår. masterDecides: `decide`.
- shield: gemmes (højst ét). `{type:'shield', pid, id}` blokerer én synlig straf i `view.hits`, indtil quizmasteren går videre.
- double: næste spørgsmål skal være mindst halvt rigtigt (share ≥ 0,5), ellers dobbelt tår.
- again: 2 s efter landing får spilleren et nyt hjul ét trin dårligere (trin 5: samme trin), uden feltet again (`respin:true`).
- Samme nummer 1 som ved forrige hjul: `streak:true`, og hjulet er WINNER_AGAIN. Storskærmen siger det højt.
Resultatet trækkes af motoren ved spin. Alle drejer samtidig. En drejning varer 4 s på skærmene (SPIN_MS=4000);
klienter skjuler resultatet til `spunAt+SPIN_MS`. Straffens tekst følger modtagerens niveau: 1 Hygge (kun tårer), 2 Fest.
`view.hits` = [{id, pid ('master' muligt), from (pid, 'master', 'bomb', 'skaal'), kind, at, text, blocked}], vises først fra `at`.

### Bombe (kun lyn-spørgsmål, `bomb:true`, 3 stk.)
Skjult indtil reveal. Hver spiller med forkert/manglende svar får tilfældigt én: `sip`, `halfTime`, `blur`, `swap`.
Handicap gælder spillerens næste egnede spørgsmål: halfTime = halv tid (alle typer); blur = svarmulighederne er slørede i 5 s;
swap = svarene bytter plads hvert 2. s indtil svar (blur/swap kun lyn og vaeddemaal, ellers gemmes de).

## Spørgsmål (`js/questions.js`)
`export const QUESTIONS = [...]` 26 stk.: 8 lyn, 5 tidslinje, 5 taet, 4 kort, 4 vaeddemaal, blandede typer, bomber på 3 lyn
(ikke nr. 26), nr. 26 er tidslinje. Placeholders mærkes `placeholder:true` og skal være sande, tidløse fakta (ikke om 2026).
```js
{ id, type:'lyn',        category, text, seconds:20, options:['..',..4], correct:0, bomb:false }
{ id, type:'vaeddemaal', category, text, seconds:30, options, correct }        // bet-fasen viser KUN category, 20 s
{ id, type:'tidslinje',  category, text, seconds:40, items:[{label, when}] }   // 4-5 i RIGTIG rækkefølge, when = '1969'
{ id, type:'taet',       category, text, seconds:30, min, max, step, unit, answer }
{ id, type:'kort',       category, text, seconds:40, map:'verden'|'danmark', answer:{lon,lat}, label }
```
Motoren blander options/items. Værdier i `answer`: lyn/vaeddemaal = index i de VISTE options; tidslinje = liste af vist-index
i spillerens rækkefølge; taet = tal; kort = {lon,lat}.

`js/content.js`: `penalty(kind, drink, rng)`, `masterChoices`, `BOMB_TEXT`, `LABEL(kind, drink)` og faste sætninger.

## View (det alle skærme tegner ud fra, sendes ved hver ændring)
```js
{ phase, paused, now, endsAt, duration,        // now = værtens ur ved afsendelse. endsAt null uden frist. ms
  code, qNo, qTotal, nextWheelIn,              // qNo 1-baseret, 0 i lobby. nextWheelIn = spørgsmål til hjul, null hvis ingen flere
  final: bool,                                 // sidste spørgsmål (dobbelt)
  players: [{ pid, name, color, connected, total, rank, roundPoints, answered, drink }],  // color 0..7, sorteret efter tilslutning
  question: null | { q, type, category, text, options?, items?:[label], min?,max?,step?,unit?, map? },  // text/options null i bet
  reveal: null | { correct,                    // lyn/vaeddemaal: vist index. tidslinje: rækkefølge af vist-index. taet: tal. kort: {lon,lat}
     label?, whens?,                           // whens: when pr. vist-index
     bomb: bool,
     results: { [pid]: { value, ok, share, points, bet, distance, bombHit, bombText } } },   // share 0..1, value null = intet svar,
                                               // bombHit null|'sip'|'halfTime'|'blur'|'swap'; distance km (kort) eller afvigelse (taet)
  wheel: null | { round, done, entries: [{ pid, tier, comfort, slices:[{kind,label,tone,share}], streak, respin,
     index, spunAt,                            // null til der er drejet
     result: null | { kind, status:'pending'|'done', target, text } }] },   // rækkefølge: bedst først
  me: null | { pid, name, drink, answer, bet, betMin, betMax, handicaps:['blur'..aktive nu], endsAt, boost:bool }, // kun phone
  master: null | { canNext, nextLabel, pending:[{pid,name}], choices:[{id,label}], correctText } }                // kun master
```
Før reveal må facit ikke stå i phone- eller screen-view. `me.endsAt` er kortere ved halfTime.

## Netværk (`js/net.js`, hovedagenten skriver den)
```js
// storskærm: hostGame({ code, key, onAction(action, isMaster), onMessage, onStatus }) => { broadcast(viewFor) }
// klient:
connect({ code, key, pid, onView(view), onStatus('forbinder'|'forbundet'|'afbrudt'|'findes-ikke') }) => { send(action), close() }
```
pid sættes af net.js på alle handlinger. Klienten regner uret om: `offset = view.now - Date.now()`; net.js retter
`now/endsAt/me.endsAt/spunAt` til klientens eget ur, så UI bare kan bruge Date.now().
Til test uden net: hver side har `?demo` (se nedenfor).

## Demo
`skaerm.html?demo`, `index.html?demo`, `master.html?demo` kører uden net: siden importerer engine+questions, opretter 5 falske
spillere ("Spiller 1".."Spiller 5"), der svarer tilfældigt, og viser sin rolle. `&fase=N` springer N gange `next` frem.

## Komponenter (rene funktioner/elementer, bruges af både storskærm og mobil)
```js
wheel.js:  wheelSVG(slices, {size, labels}) → SVGElement;  createWheel(slices,{size,labels}) → { el, spinTo(index, spunAt), set(index) }
inputs.js: timelineInput({items, onChange}) → { el, value(), lock() }       // træk + op/ned-knapper, touch, tastatur
           sliderInput({min,max,step,unit,onChange}) → { el, value(), lock() }   // stor værdi, − og + knapper
map.js:    createMap({map, onPick, pins}) → { el, setPins([{lon,lat,color,label,big}]), value(), lock() }  // onPick udeladt = kun visning
           // pinch/zoom og panorering på mobil, én nål, tryk for at flytte
```
`spinTo(index, spunAt)` animerer, så den stopper ved spunAt+4000 uanset hvornår den kaldes; pil øverst.

## Udseende (godkendt af ejeren): se `docs/design/oversigt.png` øverste række og de tre `.dc.html`
Rådhusuret (uret tæller ned i stedet for fast klokkeslæt), fyrværkeri, natlig skyline. Kun mørkt tema. Skrift Outfit 500/700/800
(Google Fonts, fallback system-ui). `css/base.css` har farverne:
`--nat:#0c2430 --himmel:#17505a --by:#174650 --lys:#fdf6e6 --moerk:#10212a --koral:#ff9484 --mint:#8fe3c8 --gul:#ffe08a --rod:#7d3b33`
Svarmuligheder i rækkefølge: koral, gul, mint, lys, med mørk tekst, og et fast symbol pr. farve (raket, stjerne, klokke, glas; inline SVG)
på både mobil og storskærm. Spillerfarver (color 0..7) = `--p0..--p7` i base.css.
Ingen emojis, ingen VERSALER-overskrifter, ingen reklameslogans. Tekst på storskærm mindst 24 px ved 1280 bredde, skalerer med skærmen.
Mobil: 360 px bred og op, knapper mindst 48 px, inputs 16 px+. `prefers-reduced-motion` respekteres. Indhold fra spillere (navne) er
tekst, aldrig HTML. Mobiler må ikke bygge DOM om, mens man trækker eller skriver: opdatér kun ved fase-/spørgsmålsskift.

## Tilføjet i Fase 1 (gælder over det, der står ovenfor)
- `js/indstillinger.js`: READ_SECONDS (læsetid), AWAY_MS, MAX_PLAYERS (16). Farver `--p0..--p15`.
- **Læsetid**: `phase` er 'question', men `view.opensAt` er et tidspunkt (ellers null). Spørgsmål og svar kan ses, men motoren afviser
  svar indtil da. `endsAt - duration === opensAt`. `next` i læsetiden åbner straks. Klienter skal selv låse op ved `Date.now() >= opensAt`
  (view kommer også ca. samtidig). Under pause står `opensAt` stille relativt til `now`.
- **away**: `players[].away` er sand, når en mobil har været væk i 8 s. Vis ALDRIG advarsler ud fra `connected`, kun `away`.
- **Handlinger**: `{type:'skip'}` dropper runden uden point og går videre (bet, question, reveal, wheel). `pause`/`resume` virker i alle faser
  undtagen lobby og final. `kick` som før. `view.master` har `canPause` og `canSkip`.
- **net.js**: host-status handler kun om, hvorvidt NYE mobiler kan finde spillet. Klient-status 'flyttet' = spillet er åbnet i en anden
  fane; forbindelsen er stoppet og prøver ikke igen. Vis en knap "Spil videre her", som kalder connect igen.

## Udseende fra 30. december: "Rådhusuret ved midnat" (erstatter det gamle afsnit Udseende)
Godkendt billede: `docs/design/raadhusuret-ved-midnat.png`, men uret lyser MIDNATSBLÅT, og hjerterkortet er BLOMME (ikke bordeaux):
grøn og rød sammen ligner jul. Brug kun farverne i `css/base.css`. Skrift: Bodoni (alt) og klassen `.skraa` (få store ord).
- `js/ur.js`: uret, fælles for storskærm og mobil. Det er timeren ved alle spørgsmål. `urKant()` er rammen om kortet på storskærmen.
- `js/lyd.js`: alle lyde. Kun storskærmen spiller lyd.
- Svarkortene: hjerter, spar, ruder, klør i den rækkefølge, `--k0..3`, `--t0..3`, `--s0..3`, `--l0..3`. Indadbuede hjørner og tynd indre streg.
- Motoren har `{type:'midnat', ms}` i lobbyen (ventespillet "Ram midnat"); `players[].midnat` er bedste forsøg i ms eller null.
- Spørgsmål: `ogsaa: [{lon, lat}]` på kort = andre rigtige steder. `unit: "tid"` på taet = sekunder, vist som min:sek. `skaerm.html?proeve` bruger prøvespørgsmålene.
- Stillingen viser hver gæsts eget svar under glasset (op til 8 spillere). Ved rækkefølge er det fem brikker i gæstens egen orden med numrene fra den rigtige; mørk brik = rigtig plads.
- "Ram midnat": viseren forsvinder mellem VI og VIII. Start, fart og sted er nye hver runde.
- Reservevej (js/reserve.js): åbner den direkte forbindelse ikke inden 2,5 s, prøves en offentlig MQTT-server samtidig. Den første, der åbner, bruges.
