// "Ram midnat": ventespillet i lobbyen. Viseren går mod XII, men forsvinder undervejs, og man skal selv tælle resten.
// Start, fart og stedet, hvor den forsvinder, er nye i hver runde, så man ikke kan lære rytmen.
//
//   createVentespil({ onScore }) → { el, stop(), bedst(ms) }
//     onScore(ms): kaldes, når spilleren slår sit eget bedste forsøg. ms er negativ, hvis der blev trykket for tidligt.
//     stop(): afbryder runden. Bagefter kører der intet: ingen rAF, ingen timere, ingen lyttere på siden.
//     bedst(ms): fortæller spillet om et bedste forsøg, som storskærmen allerede kender. Giver det bedste tilbage.
import { createUr } from "./ur.js";

const SKJULT_MS = [1300, 2600]; // så længe går viseren i blinde før XII (mindst, højst)
const SYNLIG_MS = [900, 1500];  // så længe kan man se den først
const SKJULT_FRA = [170, 235];  // grader på uret, hvor den forsvinder (180 = VI, 360 = XII)
const FOR_SENT_MS = 1500;  // så længe efter XII venter vi på et tryk
const PAUSE_MS = 450;      // et dobbelttryk på stop må ikke starte næste runde
const RAMT_MS = 75;       // så tæt på giver fyrværkeri

export const sekunder = (ms) => (Math.abs(ms) / 1000).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " s";
const resultat = (ms) => (Math.abs(ms) < 5 ? "Præcis midnat" : `${sekunder(ms)} for ${ms < 0 ? "tidligt" : "sent"}`);

export function createVentespil({ onScore = () => {}, pynt = "" } = {}) {
  const lav = (tag, klasse, tekst = "") => Object.assign(document.createElement(tag), { className: klasse, textContent: tekst });
  const el = lav("section", "ventespil");
  const flade = lav("div", "vs-ur");
  const ur = createUr({ romertal: true });
  const viser = ur.el.querySelector(".ur-viser");
  const fyrvaerkeri = lav("div", "vs-pynt");
  fyrvaerkeri.innerHTML = pynt; // vores egen SVG, aldrig tekst fra spillere
  flade.append(fyrvaerkeri, ur.el);
  const svar = lav("p", "vs-svar", "Stop viseren præcis på XII. Den forsvinder undervejs");
  svar.setAttribute("role", "status");
  const knap = lav("button", "knap", "Ram midnat");
  knap.type = "button";
  el.append(flade, svar, knap);
  ur.vis(1, "");

  let start = 0, laengde = 0, fra = 0, vaekVed = 0, ramme = 0, sluttede = -1e9, bedste = null;
  const mellem = ([a, b]) => a + Math.random() * (b - a);

  // Viseren må gerne gå forbi XII. Det kan ur.vis() ikke vise, så den sidste bid sættes her
  function tegn(tid) {
    const gaaet = fra + (1 - fra) * ((tid - start) / laengde); // 1 = XII
    ur.vis(1 - gaaet, "");
    if (gaaet > 1) viser.setAttribute("transform", `rotate(${(gaaet * 360).toFixed(2)})`);
    return gaaet;
  }
  function billede() {
    ramme = requestAnimationFrame(billede);
    const nu = performance.now();
    if (tegn(nu) > vaekVed) el.classList.add("vs-skjult");
    if (nu - start - laengde > FOR_SENT_MS) { afbryd(); slut("Midnat er gået. Prøv igen"); }
  }
  function begynd(nu) {
    vaekVed = mellem(SKJULT_FRA) / 360;
    const skjult = mellem(SKJULT_MS), fart = (1 - vaekVed) / skjult; // omgange pr. ms
    const synlig = Math.min(mellem(SYNLIG_MS), (vaekVed - 0.02) / fart);
    fra = vaekVed - fart * synlig;
    laengde = synlig + skjult;
    start = nu;
    el.classList.remove("vs-ramt");
    el.classList.add("vs-koerer");
    svar.textContent = "Tæl selv resten";
    knap.textContent = "Stop";
    document.addEventListener("visibilitychange", vaek);
    ramme = requestAnimationFrame(billede);
  }
  // Slukker for alt, der kører
  function afbryd() {
    cancelAnimationFrame(ramme);
    ramme = 0;
    document.removeEventListener("visibilitychange", vaek);
    el.classList.remove("vs-koerer", "vs-skjult");
  }
  function slut(tekst) {
    sluttede = performance.now();
    svar.textContent = tekst;
    knap.textContent = "Prøv igen";
  }
  function stop() {
    if (!ramme) return;
    afbryd();
    ur.vis(1, "");
    svar.textContent = "Stop viseren præcis på XII. Den forsvinder undervejs";
    knap.textContent = "Ram midnat";
  }
  const vaek = () => { if (document.visibilityState === "hidden") stop(); };

  function tryk(event) {
    // Browserens eget tidspunkt for trykket er mere præcist end tidspunktet, hvor vi får det at vide
    let nu = performance.now();
    if (event.timeStamp > 0 && nu - event.timeStamp >= 0 && nu - event.timeStamp < 250) nu = event.timeStamp;
    if (!ramme) { if (nu - sluttede > PAUSE_MS) begynd(performance.now()); return; }
    if (nu - start < 300) return;
    const ms = Math.round(nu - start - laengde);
    afbryd();
    tegn(nu);
    slut(resultat(ms));
    if (Math.abs(ms) <= RAMT_MS) el.classList.add("vs-ramt");
    if (bedste == null || Math.abs(ms) < Math.abs(bedste)) { bedste = ms; onScore(ms); }
  }
  const ned = (event) => { if (event.button === 0) { event.preventDefault(); tryk(event); } };
  flade.addEventListener("pointerdown", ned);
  knap.addEventListener("pointerdown", ned);
  knap.addEventListener("click", (event) => { if (event.detail === 0) tryk(event); }); // tastatur

  return {
    el, stop,
    bedst(ms) {
      if (ms != null && (bedste == null || Math.abs(ms) < Math.abs(bedste))) bedste = ms;
      return bedste;
    },
  };
}
