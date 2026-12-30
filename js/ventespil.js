// "Ram midnat": ventespillet i lobbyen. Viseren går mod XII, glasset slukker, og man trykker så tæt på midnat som muligt.
//
//   createVentespil({ onScore }) → { el, stop(), bedst(ms) }
//     onScore(ms): kaldes, når spilleren slår sit eget bedste forsøg. ms er negativ, hvis der blev trykket for tidligt.
//     stop(): afbryder runden. Bagefter kører der intet: ingen rAF, ingen timere, ingen lyttere på siden.
//     bedst(ms): fortæller spillet om et bedste forsøg, som storskærmen allerede kender. Giver det bedste tilbage.
import { createUr } from "./ur.js";

const FOERSTE_MS = 5000;   // første runde, fra start til XII
const HURTIGST_MS = 2200;  // hurtigere bliver det ikke
const FOR_SENT_MS = 1500;  // så længe efter XII venter vi på et tryk
const PAUSE_MS = 450;      // et dobbelttryk på stop må ikke starte næste runde
const RAMT_MS = 100;       // så tæt på giver fyrværkeri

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
  const svar = lav("p", "vs-svar", "Stop viseren præcis på XII");
  svar.setAttribute("role", "status");
  const knap = lav("button", "knap", "Ram midnat");
  knap.type = "button";
  el.append(flade, svar, knap);
  ur.vis(1, "");

  let runde = 0, start = 0, laengde = 0, ramme = 0, sluttede = -1e9, bedste = null;
  const skjult = () => runde >= 3 && runde % 2 === 1; // hver anden runde fra den tredje forsvinder viseren halvvejs

  // Viseren må gerne gå forbi XII. Det kan ur.vis() ikke vise, så den sidste bid sættes her
  function tegn(tid) {
    const gaaet = (tid - start) / laengde;
    ur.vis(1 - gaaet, "");
    if (gaaet > 1) viser.setAttribute("transform", `rotate(${(gaaet * 360).toFixed(2)})`);
    return gaaet;
  }
  function billede() {
    ramme = requestAnimationFrame(billede);
    const nu = performance.now();
    if (tegn(nu) > 0.5 && skjult()) el.classList.add("vs-skjult");
    if (nu - start - laengde > FOR_SENT_MS) { afbryd(); slut("Midnat er gået. Prøv igen"); }
  }
  function begynd(nu) {
    runde += 1;
    laengde = Math.max(HURTIGST_MS, FOERSTE_MS * 0.86 ** (runde - 1));
    start = nu;
    el.classList.remove("vs-ramt");
    el.classList.add("vs-koerer");
    svar.textContent = skjult() ? "Viseren forsvinder halvvejs" : runde > 1 ? "Lidt hurtigere nu" : "Vent på XII";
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
    runde = Math.max(0, runde - 1); // runden tæller ikke
    ur.vis(1, "");
    svar.textContent = "Stop viseren præcis på XII";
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
