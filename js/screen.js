// Storskærmen: ejer spillet (motoren), er vært for mobilerne og tegner det, alle ser på projektoren.
//   Opstart: nederst i filen.   Faserne: objektet FASER (én funktion pr. fase).   Udseende: css/screen.css
//   Uret: js/ur.js.   Lyde: js/lyd.js.   Champagneglas: js/champagne.js.   Fyrværkeri: js/scene.js
import { createEngine, minSek } from "./engine.js";
import { QUESTIONS as RIGTIGE } from "./questions.js";
import { PROEVE } from "./proevespoergsmaal.js";
import { READ_SECONDS } from "./indstillinger.js";
import { masterChoices, WINNER_LINE } from "./content.js";
import { hostGame } from "./net.js";
import { createWheel, SPIN_MS } from "./wheel.js";
import { createMap } from "./map.js";
import { createUr, urKant } from "./ur.js";
import { createLyd } from "./lyd.js";
import { createStilling, floejte } from "./champagne.js";
import { createScene } from "./scene.js";
import { createVaertspanel } from "./vaertspanel.js";

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const params = new URLSearchParams(location.search);
const QUESTIONS = params.has("proeve") ? PROEVE : RIGTIGE; // skaerm.html?proeve afslører ikke de rigtige spørgsmål
const demo = params.has("demo");
const GEM = "quiz-vaert"; // navnet i localStorage: det gemte spil
const LYD_GEM = "quiz-lyd"; // navnet i localStorage: "fra", hvis lyden er slået fra
const FANE = "quiz-fane"; // navnet i sessionStorage: koden på det spil, denne fane kører
const MANGE = 8; // er der flere spillere end det, tegnes der tættere
const BOMBE_EFTER = 3500; // ms fra facit til bomben springer
const STILLING_EFTER = { lyn: 6500, vaeddemaal: 6500, tidslinje: 9000, taet: 8000, kort: 8000 }; // ms fra facit til champagneglassene
const rolig = matchMedia("(prefers-reduced-motion: reduce)").matches;

let engine = null;
let host = null;
let code = "";
let key = "";
let view = null; // det seneste view fra motoren
let fase = null; // det, der er på skærmen nu: { key, trin, ur, timere, update, tick, ramme, slut }
let genindlaest = false; // siden er lige genindlæst midt i et spil
let masterSet = false; // har quizmasterens mobil været forbundet?
let tidenLoeb = false; // sluttede spørgsmålet, fordi tiden gik?
const scene = createScene($("scene"));

// ---------- Små hjælpere ----------
// h("p", {class: "x"}, "tekst", element): tekst bliver altid til tekst, aldrig HTML
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
// Sætter ind på skærmen og springer det over, der er slået fra (false)
const tilfoej = (...dele) => stage.append(...dele.filter(Boolean));
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const tal = (n) => Math.round(n).toLocaleString("da-DK");
const plus = (n) => (n < 0 ? "−" + tal(-n) : n > 0 ? "+" + tal(n) : "0");
const vaerdi = (n, unit) => (unit === "tid" ? minSek(n) : unit ? `${n.toLocaleString("da-DK")} ${unit}` : String(n)); // årstal uden punktum
const km = (n) => (n < 10 ? n.toLocaleString("da-DK", { maximumFractionDigits: 1 }) : tal(n)) + " km";
const antal = (n, en, flere) => `${n} ${n === 1 ? en : flere}`;
const spiller = (v, pid) => v.players.find((p) => p.pid === pid);
const placering = (v) => [...v.players].sort((a, b) => a.rank - b.rank);

// Korte navne til de små kort. To spillere må helst ikke få det samme
function initialer(name, tegn = 2) {
  const ord = name.trim().split(/\s+/);
  const sidst = ord[ord.length - 1];
  const kort = ord.length < 2 ? [...ord[0]].slice(0, tegn).join("")
    : [...ord[0]].slice(0, tegn - 1).join("") + (/^\d{1,2}$/.test(sidst) ? sidst : [...sidst][0]);
  return kort.toLocaleUpperCase("da");
}
function kortNavn(p) {
  const kort = initialer(p.name);
  const ens = (view?.players ?? []).some((o) => o.pid !== p.pid && initialer(o.name) === kort);
  return ens ? initialer(p.name, 3) : kort;
}

function ikon(path, klasse = "ikon", boks = "0 0 24 24") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", boks);
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", klasse);
  s.innerHTML = path; // kun faste tegninger herfra
  return s;
}
// Svarkortenes kulører, de samme som på mobilen: hjerter, spar, ruder, klør
const KULOER = [
  "M0 40C-14 26-42 8-42-14C-42-32-28-40-17-40C-8-40-2-34 0-27C2-34 8-40 17-40C28-40 42-32 42-14C42 8 14 26 0 40Z",
  "M0-42C12-26 42-10 42 10C42 24 31 31 21 31C13 31 7 28 4 22C5 32 9 38 15 42H-15C-9 38-5 32-4 22C-7 28-13 31-21 31C-31 31-42 24-42 10C-42-10-12-26 0-42Z",
  "M0-44C9-28 20-12 32 0C20 12 9 28 0 44C-9 28-20 12-32 0C-20-12-9-28 0-44Z",
  "M0-42A19 19 0 0 1 14-10A19 19 0 1 1 5 17C6 30 9 37 15 42H-15C-9 37-6 30-5 17A19 19 0 1 1-14-10A19 19 0 0 1 0-42Z",
];
const kuloer = (i) => ikon(`<path d="${KULOER[i % 4]}"/>`, "kuloer", "-45 -45 90 90");
const FLUEBEN = '<path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>';
const LYD_TIL = '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
const LYD_FRA = '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
const PANEL = '<path d="M3 7h9M18 7h3M3 17h3M12 17h9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="15" cy="7" r="3"/><circle cx="9" cy="17" r="3"/>';
const FULD = '<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
const SPYD = '<path d="M0-50L9-8L3-5V50H-3V-5L-9-8Z"/>';

function qrKode(tekst) {
  const qr = window.qrcode(0, "M");
  qr.addData(tekst);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  return ikon(`<path d="${d}"/>`, "qr", `0 0 ${n + 6} ${n + 6}`);
}

// ---------- Kort med indadbuede hjørner ----------
// Fladen ligger bagest i kortet. Farverne er --f (flade), --o (yderkant) og --l (den indre streg)
const bund = () => h("span", { class: "bund", "aria-hidden": "true" }, h("i"));
const kort = (tag, klasse, ...ind) => h(tag, { class: "kort " + klasse }, bund(), ...ind);
// Et lille bordkort med et navn
const bordkort = (p, extra) => h("span", { class: "bordkort", title: p.name }, h("b", {}, p.name), extra != null && h("i", {}, extra));
const lillekort = (p) => h("span", { class: "bordkort kun-kort", title: p.name }, h("b", {}, kortNavn(p)));
const navn = (p, v) => (v.players.length > MANGE ? lillekort(p) : bordkort(p));

// Tekst, der gøres mindre, til den kan være i sin boks (CSS bestemmer boksen). Tal i rem
const pas = (tag, klasse, tekst, stoerst, mindst) =>
  h(tag, { class: "pas " + klasse, "data-stoerst": stoerst, "data-mindst": mindst }, h("span", {}, tekst));

// ---------- Bevægelser ----------
// Alt går gennem her, så "reduceret bevægelse" slår det hele fra. Intet indhold venter på en bevægelse
const bevaeg = (el, billeder, valg) => (rolig ? null : el.animate(billeder, { easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards", ...valg }));
const ind = (el, om = 0, y = "1rem") => bevaeg(el, [{ opacity: 0, transform: `translateY(${y})` }, { opacity: 1, transform: "none" }], { duration: 380, delay: om });
const lander = (el, om = 0) => bevaeg(el, [
  { opacity: 0, transform: "translateY(-1.400rem) rotate(-5deg)" }, { opacity: 1, transform: "translateY(.120rem) rotate(1deg)", offset: 0.75 }, { opacity: 1, transform: "none" },
], { duration: 360, delay: om });
// Vender et kort. skift() bytter udseendet, når kortet står på højkant
function vend(el, skift, om = 0) {
  if (rolig || document.hidden) return skift();
  const foerst = el.animate([{ transform: "perspective(60rem) rotateX(0)" }, { transform: "perspective(60rem) rotateX(90deg)" }], { duration: 130, delay: om, easing: "ease-in", fill: "forwards" });
  foerst.onfinish = () => {
    skift();
    foerst.cancel();
    el.animate([{ transform: "perspective(60rem) rotateX(-90deg)" }, { transform: "perspective(60rem) rotateX(0)" }], { duration: 200, easing: "ease-out" });
  };
}

// ---------- Lyd ----------
const lyd = createLyd();
try { if (localStorage.getItem(LYD_GEM) === "fra") lyd.til = false; } catch { /* slået fra */ }
let lydLaast = !navigator.userActivation?.hasBeenActive; // browseren spiller først lyd efter et klik eller en tast
for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => { lyd.start(); lydLaast = false; }, true);

// ---------- Fælles byggeklodser ----------
function topLinje(v, midt) {
  const facit = v.phase === "reveal";
  const n = v.nextWheelIn == null ? null : v.nextWheelIn - (facit ? 0 : 1); // spørgsmål EFTER dette
  const hjul = v.final ? "Dobbelt gevinst"
    : n == null ? null
    : n === 0 ? (facit ? "Straffehjulet er næste" : "Straffehjul efter dette")
    : n === 1 ? "Straffehjul efter næste"
    : `Straffehjul om ${n} spørgsmål`;
  return h("header", { class: "top" }, h("span", {}, v.final ? "Sidste spørgsmål" : `Spørgsmål ${v.qNo} af ${v.qTotal}`), midt ?? h("span"), h("span", {}, hjul));
}

// Er der stadig læsetid? Går efter vores eget ur, så der åbnes til tiden, også hvis motorens besked er lidt sen
const urNu = (v) => (v.paused ? v.now : Date.now()); // under pause står uret stille
const laeser = (v) => v.opensAt != null && urNu(v) < v.opensAt;
// Resterende ms
const rest = (v) => (v.endsAt == null ? 0 : Math.max(0, v.endsAt - urNu(v)));

// Uret i dets krans af nat, så kortene bagved får en rund udskæring
function klokke(klasse) {
  const ur = createUr();
  const boks = h("div", { class: "urboks " + klasse }, ur.el);
  return { boks, ur };
}
// Stiller uret efter spillet: først læsetiden, så svartiden
function stilUr(ur, v = view) {
  if (laeser(v)) {
    const r = v.opensAt - urNu(v);
    ur.vis(r / (READ_SECONDS * 1000), Math.ceil(r / 1000));
  } else ur.vis(v.duration ? rest(v) / v.duration : 0, Math.ceil(rest(v) / 1000));
}

// "4 af 6 har svaret" og bordkortene for dem, der er færdige
function hvemHar(ord) {
  const midt = h("span", { class: "midt" });
  const raekke = h("p", { class: "faerdige" });
  const vist = new Map(); // pid -> bordkort
  let foerste = true;
  return {
    midt, raekke,
    update(v) {
      const med = v.players.filter((p) => !p.away || p.answered);
      const klar = med.filter((p) => p.answered);
      this.tekst = `${klar.length} af ${med.length} har ${ord}`;
      let nye = 0;
      for (const p of klar) {
        if (vist.has(p.pid)) continue;
        const el = navn(p, v);
        vist.set(p.pid, el);
        raekke.append(el);
        if (!foerste) { lander(el); nye++; }
      }
      for (const [pid, el] of vist) if (!klar.some((p) => p.pid === pid)) { el.remove(); vist.delete(pid); }
      if (nye) lyd.svar();
      foerste = false;
    },
    tick() {
      const laes = laeser(view);
      setText(midt, laes ? "Læs spørgsmålet" : this.tekst ?? "");
    },
  };
}

// Navn, resultat og gevinst i linjer med guldstreger, som ved kortet
function tabel(raekker, vis) {
  return h("ol", { class: "tabel" + (raekker.length > MANGE ? " mange" : ""), style: `--antal:${raekker.length}` }, raekker.map((x, i) => {
    const li = h("li", {}, h("b", {}, x.p.name), h("span", {}, vis(x)), h("strong", {}, plus(x.points)));
    if (!fase.igen) ind(li, 500 + i * 70, ".6rem");
    return li;
  }));
}

// Skalaen til "tættest på": giver et sted i procent
const paaSkala = (q, n) => ((n - q.min) / (q.max - q.min)) * 100;
const streger = (n) => Array.from({ length: n + 1 }, (_, i) => h("i", { class: i % 5 ? "" : "lang", style: `left:${(i / n) * 100}%` }));

// ---------- Kortet i urets ramme ----------
// Danmark er rundt som uret. Er der et navn, der ikke kan være i cirklen, og verdenskortet, er rammen firkantet
function kortRamme(q, pins) {
  const rund = q.map === "danmark";
  const kortet = createMap({ map: q.map, skjul: pins ? [] : q.skjul, pins });
  const boks = h("div", { class: "kortramme " + (rund ? "rund" : "firkant") },
    ikon(urKant(), "kant", "-100 -100 200 200"), h("span", { class: "perler", "aria-hidden": "true" }), h("div", { class: "udsnit" }, kortet.el));
  if (!rund) return boks;
  const udsnit = boks.querySelector(".udsnit");
  function tjek() {
    if (!boks.isConnected || boks.classList.contains("firkant")) return;
    const c = udsnit.getBoundingClientRect();
    const r = c.width / 2 - 2;
    const ude = (el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]
        .some(([x, y]) => Math.hypot(x - c.left - r, y - c.top - r) > r);
    };
    udsnit.querySelectorAll(".k-name").forEach((el) => el.classList.toggle("ude", ude(el))); // et stednavn må ikke skæres over
    if ([...udsnit.querySelectorAll(".k-pin-label")].some(ude)) boks.classList.replace("rund", "firkant");
  }
  // Kortet tegner sig selv, når det får en størrelse, og igen, når skriften er hentet
  const snart = () => requestAnimationFrame(() => requestAnimationFrame(tjek));
  new ResizeObserver(snart).observe(udsnit);
  document.fonts?.ready.then(() => setTimeout(snart, 60));
  return boks;
}

// ---------- Fyrværkeriets pladser. Skærmen er 1280 x 720, og de må aldrig røre tekst ----------
const HIMMEL = {
  lobby: [{ x: 428, y: 168, r: 44, n: 20 }, { x: 428, y: 464, r: 40, n: 20 }, { x: 1256, y: 640, r: 76, n: 22 }, { x: 4, y: 130, r: 34, n: 18 }],
  lyn: [{ x: 22, y: 206, r: 84 }, { x: 1258, y: 206, r: 84 }, { x: 640, y: 447, r: 226, n: 48, styrke: 0.6, fast: true, inde: 0.3, fald: 0.03 }],
  side: [{ x: 22, y: 170, r: 74 }, { x: 1258, y: 190, r: 80 }, { x: 1030, y: 441, r: 226, n: 48, styrke: 0.6, fast: true, inde: 0.3, fald: 0.03 }],
  rundt: [{ x: 48, y: 70, r: 74 }, { x: 704, y: 118, r: 46, n: 20 }, { x: 690, y: 636, r: 56, n: 20 }],
  kortfacit: [{ x: 48, y: 70, r: 74 }, { x: 704, y: 118, r: 46, n: 20 }, { x: 690, y: 636, r: 56, n: 20 }],
  facit: [{ x: 20, y: 160, r: 54 }, { x: 1260, y: 160, r: 54 }],
  bombe: [{ x: 640, y: 372, r: 560, n: 60, styrke: 0.9, fast: true, inde: 0.3, fald: 0.05, voks: 900 }],
  stilling: [{ x: 600, y: 84, r: 52, n: 20 }, { x: 246, y: 320, r: 72, n: 22, styrke: 0.6 }, { x: 838, y: 300, r: 80, styrke: 0.6 }, { x: 1244, y: 330, r: 88, styrke: 0.6 }],
  bet: [{ x: 660, y: 150, r: 64 }, { x: 1010, y: 340, r: 250, n: 48, styrke: 0.6, fast: true, inde: 0.3, fald: 0.03 }, { x: 690, y: 480, r: 54, n: 20 }],
  hjul: [],
  final: [{ x: 1050, y: 316, r: 250, n: 48, styrke: 0.7, fast: true, inde: 0.3, fald: 0.03 }, { x: 838, y: 96, r: 48 }, { x: 1222, y: 66, r: 58, n: 20 }, { x: 838, y: 512, r: 50, n: 20 }, { x: 1250, y: 510, r: 62 }],
  finalMange: [{ x: 1128, y: 102, r: 118, n: 36, inde: 0.3, fast: true }, { x: 880, y: 90, r: 58 }],
};

// ---------- Faserne ----------
// Hver funktion bygger fasens indhold på stage og kan give { update(v), tick(), ramme(), slut() } tilbage.
// tick kaldes 10 gange i sekundet, ramme ved hvert skærmbillede, slut når fasen forlades.
const FASER = {
  lobby(v) {
    scene.vis(HIMMEL.lobby, { tempo: "fest" });
    const { side, spillerLink, masterLink } = links();
    const adresse = side.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const lokal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const { ur, boks } = klokke("lobby-ur");
    const liste = h("ul", { class: "gaester" });
    const status = h("p", { class: "hvem" });
    const start = h("button", { class: "knap", type: "button", onclick: naeste }, "Start spillet");
    const master = h("aside", { class: "master" }, qrKode(masterLink),
      h("div", {}, h("p", {}, "Kun til quizmasteren"),
        h("button", { class: "lille", type: "button", onclick: () => (masterSet = true, master.hidden = true) }, "Skjul")));
    const midnat = h("section", { class: "midnat", hidden: true }, h("h2", {}, "Ram midnat"), h("ol"));
    const lydHint = h("p", { class: "lydhint" }, "Klik på skærmen for lyd");
    const qr = kort("div", "qrkort", qrKode(spillerLink));
    tilfoej(
      h("h1", { class: "titel" }, "Nytårsquiz 2026"), boks, qr,
      h("div", { class: "deltag" },
        h("p", {}, "Scan med mobilen, eller gå til"),
        pas("p", "adresse", adresse.replace("/", "/\u200b"), 2.25, 1.5),
        h("div", { class: "kodelinje" }, h("p", {}, "Kode"), h("p", { class: "kode" }, code))),
      h("div", { class: "lobby-side" }, midnat, master),
      h("div", { class: "klar" }, status, start), liste,
      lokal ? h("p", { class: "advarsel" }, "Siden kører lokalt på pc'en, så mobiler kan ikke nå den. Brug adressen på GitHub Pages") : lydHint);
    ind(qr, 100); ind(boks, 0);
    let sidst = "", sidstMidnat = "";
    return {
      update(v) {
        master.hidden = masterSet;
        start.hidden = !v.players.length;
        const vaek = v.players.filter((p) => p.away).length;
        setText(status, !v.players.length ? "Venter på den første gæst"
          : `${antal(v.players.length, "gæst", "gæster")} er med` + (vaek ? `, ${vaek} er væk lige nu` : ""));
        const nu = JSON.stringify(v.players.map((p) => [p.pid, p.name, p.away]));
        if (sidst !== nu) {
          const kendte = new Set([...liste.children].map((li) => li.dataset.pid));
          liste.className = "gaester" + (v.players.length > MANGE ? " mange" : "");
          let nye = 0;
          liste.replaceChildren(...v.players.map((p) => {
            const li = h("li", { "data-pid": p.pid, class: "kort gaestekort" + (p.away ? " vaek" : "") }, bund(), h("b", {}, p.name), p.away && h("i", {}, "væk"));
            if (sidst && !kendte.has(p.pid)) { lander(li, nye * 60); nye++; }
            return li;
          }));
          if (nye) lyd.tilslut();
          sidst = nu;
        }
        // Ventespillet på mobilerne: de tre, der har ramt tættest på XII
        const bedste = v.players.filter((p) => p.midnat != null).sort((a, b) => Math.abs(a.midnat) - Math.abs(b.midnat)).slice(0, 3);
        const m = JSON.stringify(bedste.map((p) => [p.name, p.midnat]));
        if (m === sidstMidnat) return;
        sidstMidnat = m;
        midnat.hidden = !bedste.length;
        midnat.lastChild.replaceChildren(...bedste.map((p) => h("li", {}, h("b", {}, p.name),
          h("span", {}, `${(Math.abs(p.midnat) / 1000).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s fra midnat`))));
      },
      tick() { lydHint.hidden = !lydLaast || !lyd.til; },
      // Viseren løber en omgang i minuttet, og hvert minut er et lille nytår
      ramme() {
        const s = (Date.now() / 1000) % 60;
        ur.vis(1 - s / 60, "XII");
      },
    };
  },

  bet(v) {
    scene.vis(HIMMEL.bet);
    const { ur, boks } = klokke("bet-ur");
    const har = hvemHar("satset");
    tilfoej(topLinje(v, har.midt),
      h("p", { class: "skraa vaeddemaal" }, "Væddemål"),
      h("p", { class: "bet-kat" }, "Kategorien er"), pas("h1", "kategori", v.question.category, 6, 3),
      h("p", { class: "bet-hjaelp" }, "Sats på mobilen, før I ser spørgsmålet"), boks, har.raekke);
    return {
      update: (v) => har.update(v),
      tick: () => har.tick(),
      ramme: () => stilUr(ur),
      klokke: boks,
    };
  },

  question(v) {
    const q = v.question;
    const danmark = q.type === "kort" && q.map === "danmark";
    const har = hvemHar("svaret");
    const midtfor = Boolean(q.options) || q.type === "taet";
    scene.vis(midtfor ? HIMMEL.lyn : danmark ? HIMMEL.rundt : HIMMEL.side);
    const { ur, boks } = klokke(midtfor ? "midtfor" : danmark ? "ved-kort" : "ved-siden");
    tilfoej(topLinje(v, har.midt), pas("h1", "spoergsmaal", q.text, 3.25, 1.75));
    let kortene = [];
    if (q.options) {
      const braet = svarBraet(q);
      tilfoej(braet);
      kortene = [...braet.children];
    }
    if (q.type === "tidslinje") {
      const liste = h("ul", { class: "begivenheder", style: `--antal:${q.items.length}` }, q.items.map((label) => kort("li", "elfenben", pas("p", "", label, 2, 1.5))));
      tilfoej(liste);
      kortene = [...liste.children];
    }
    if (q.type === "taet") {
      const ende = (klasse, ord, n) => kort("div", `elfenben ende ${klasse}`, h("p", {}, ord), pas("p", "ende-tal", q.unit === "tid" ? minSek(n) : tal(n) === String(n) || q.unit ? n.toLocaleString("da-DK") : String(n), 4, 2.25), q.unit && h("p", {}, q.unit === "tid" ? "min:sek" : q.unit));
      kortene = [ende("fra", "Mindst", q.min), ende("til", "Højst", q.max)];
      tilfoej(h("div", { class: "maalestok", "aria-hidden": "true" }, streger(60)), ...kortene);
    }
    if (q.type === "kort") {
      const ramme = kortRamme(q);
      tilfoej(ramme);
      kortene = [ramme];
    }
    tilfoej(boks, har.raekke);

    let laaste = null; // var der låst sidst, vi kiggede?
    return {
      klokke: boks,
      update: (v) => har.update(v),
      ramme: () => stilUr(ur),
      tick() {
        const laes = laeser(view);
        har.tick();
        if (laes === laaste) return;
        stage.classList.toggle("laeser", laes);
        if (laaste === null) {
          kortene.forEach((k) => k.classList.toggle("laast", laes));
          // Kortene deles ud fra uret
          if (laes) kortene.forEach((k, i) => bevaeg(k, [{ opacity: 0, transform: q.options ? `translate(${i % 2 ? -8 : 8}rem, ${i < 2 ? 3 : -3}rem) scale(.92)` : "translateY(1.500rem)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: i * 70 }));
        } else { // skiftet fra læsetid til svartid skal kunne ses og høres
          kortene.forEach((k, i) => (k.classList.contains("kortramme") ? k.classList.remove("laast") : vend(k, () => k.classList.remove("laast"), i * Math.min(80, 250 / kortene.length))));
          bevaeg(boks, [{ transform: "scale(1)" }, { transform: "scale(1.050)" }, { transform: "scale(1)" }], { duration: 420 });
          lyd.aaben();
        }
        laaste = laes;
      },
    };
  },

  reveal(v) {
    const q = v.question;
    const r = v.reveal;
    const mange = v.players.length > MANGE;
    const frisk = !fase.igen;
    if (frisk) {
      const om = tidenLoeb ? 0.35 : 0;
      if (tidenLoeb) lyd.tidslut();
      lyd.kort(null, { om: om + 0.1 });
      lyd.facit(null, { om: om + 0.3 });
    }
    const svar = v.players.map((p) => ({ p, ...r.results[p.pid] })).filter((x) => x.value != null);
    const efterAfstand = [...svar].sort((a, b) => a.distance - b.distance);
    const uden = v.players.map((p) => ({ p, ...r.results[p.pid] })).filter((x) => x.value == null && r.results[x.p.pid]);
    const danmark = q.type === "kort" && q.map === "danmark";
    const hoved = topLinje(v);
    const titel = pas("h1", "spoergsmaal", q.text, danmark ? 2.5 : 3.25, danmark ? 1.5 : 1.75);
    const boks = h("div", { class: `facit facit-${q.type}` });
    let facitTekst = "";

    if (q.options) {
      facitTekst = q.options[r.correct];
      scene.vis(HIMMEL.lyn);
      const braet = svarBraet(q);
      const { ur, boks: urBoks } = klokke("midtfor faerdig");
      ur.vis(0, "0");
      [...braet.children].forEach((k, i) => {
        const hvem = svar.filter((x) => x.value === i);
        if (hvem.length) {
          k.append(h("p", { class: "hvem-svarede" }, hvem.map((x) => {
            const el = mange ? lillekort(x.p) : bordkort(x.p, x.bet != null ? tal(x.bet) : null);
            el.dataset.kort = kortNavn(x.p);
            return el;
          })));
        }
        k.classList.add("med-navne");
        if (frisk) k.querySelectorAll(":scope > .kuloer, :scope > .svartekst").forEach((el) => bevaeg(el, [{ transform: "translateY(2.500rem)" }, { transform: "none" }], { duration: 400 }));
        if (i === r.correct) {
          k.classList.add("rigtig");
          k.append(ikon(FLUEBEN, "flueben"));
          if (frisk) {
            bevaeg(k, [{ transform: "none" }, { transform: "translateY(-.500rem) scale(1.030)", offset: 0.45 }, { transform: "scale(1.012)" }], { duration: 650, delay: 300 });
            bevaeg(k.querySelector(".flueben"), [{ opacity: 0, transform: "scale(.300)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: 420 });
          }
        } else if (frisk) vend(k, () => k.classList.add("laast"), 60 + i * 50);
        else k.classList.add("laast");
        if (frisk) k.querySelectorAll(".bordkort").forEach((el, j) => lander(el, (i === r.correct ? 550 : 380) + j * 80));
      });
      boks.append(braet, urBoks);
      if (frisk) bevaeg(urBoks, [{ transform: "scale(1)" }, { transform: "scale(var(--lille))" }], { duration: 450 });
    }

    if (q.type === "tidslinje") {
      scene.vis(HIMMEL.facit);
      facitTekst = "";
      boks.append(h("ol", { class: "raekkefoelge", style: `--aar:${Math.max(...r.whens.map((w) => w.length)) > 6 ? 17 : 7}rem` }, r.correct.map((vist, plads) => {
        // Dem, der havde den på rigtig plads (samme tidspunkt tæller også). Mange spillere: kun antallet
        const ramte = svar.filter((x) => r.whens[x.value[plads]] === r.whens[vist]);
        const li = kort("li", "elfenben", pas("strong", "hvornaar", r.whens[vist], r.whens[vist].length > 18 ? 1.5 : r.whens[vist].length > 6 ? 1.75 : 2.25, 1.5), pas("p", "hvad", q.items[vist], 2, 1.5),
          h("p", { class: "hvem-svarede" }, mange ? h("b", { class: "ramte" }, `${ramte.length} af ${v.players.length}`)
            : ramte.map((x) => { const el = bordkort(x.p); el.dataset.kort = kortNavn(x.p); return el; })));
        if (frisk) {
          bevaeg(li, [{ opacity: 0, transform: "translateX(-2rem)" }, { opacity: 1, transform: "none" }], { duration: 350, delay: 100 + plads * 90 });
          li.querySelectorAll(".bordkort").forEach((el, j) => lander(el, 650 + plads * 90 + j * 60));
        }
        return li;
      })));
    }

    if (q.type === "taet") {
      facitTekst = vaerdi(r.correct, q.unit);
      scene.vis(HIMMEL.facit);
      const linje = h("div", { class: "lineal" }, streger(50), svar.map((x) => {
        const el = h("span", { class: "maerke", style: `left:${paaSkala(q, x.value)}%`, "data-pct": paaSkala(q, x.value) }, navn(x.p, v));
        return el;
      }), h("span", { class: "facit-spyd", style: `left:${paaSkala(q, r.correct)}%` }, ikon(SPYD, "spyd", "-10 -50 20 100")));
      boks.append(pas("p", "svaret", facitTekst, 8.5, 3), linje,
        h("p", { class: "ender" }, h("span", {}, vaerdi(q.min, q.unit)), h("span", {}, vaerdi(q.max, q.unit))),
        tabel([...efterAfstand, ...uden], (x) => (x.value == null ? "intet svar" : q.unit && q.unit.length <= 3 ? vaerdi(x.value, q.unit) : q.unit ? tal(x.value) : String(x.value))));
      if (frisk) {
        bevaeg(linje.querySelector(".facit-spyd"), [{ opacity: 0, transform: "translate(-50%, 2.500rem)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 450, delay: 250 });
        linje.querySelectorAll(".maerke").forEach((el, i) => bevaeg(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, delay: 400 + i * 80 }));
      }
    }

    if (q.type === "kort") {
      facitTekst = r.label;
      scene.vis(danmark ? HIMMEL.kortfacit : HIMMEL.facit);
      const ramme = kortRamme(q, [
        ...svar.map((x) => ({ ...x.value, color: "var(--k0)", label: mange ? kortNavn(x.p) : x.p.name })),
        { ...r.correct, label: r.label, big: true },
      ]);
      const navnet = pas("p", "skraa stednavn", r.label, 6.5, 3);
      boks.append(ramme, navnet, tabel([...efterAfstand, ...uden], (x) => (x.value == null ? "intet svar" : km(x.distance))));
      if (frisk) ind(navnet, 200);
    }

    const dobbelt = v.players.filter((p) => r.results[p.pid]?.double);
    const ekstra = dobbelt.length > 0 && h("p", { class: "dobbelt" },
      `Dobbelt eller fri: ${dobbelt.map((p) => `${p.name} ${r.results[p.pid].double === "free" ? "slipper" : "drikker dobbelt"}`).join(", ")}`);
    if (danmark) stage.classList.add("danmark");
    tilfoej(hoved, titel, boks, ekstra);

    // Hvad gæsten selv svarede. Står under glasset, når stillingen vises.
    // Rækkefølge: gæstens egen rækkefølge med numrene fra den rigtige. 1 2 3 4 5 = alt rigtigt
    function gaestensSvar(p) {
      const x = view.reveal.results[p.pid];
      if (!x || x.value == null) return h("p", { class: "glas-svar tekst intet" }, "Intet svar");
      if (q.type === "tidslinje") {
        return h("div", { class: "glas-svar brikker" }, x.value.map((valgt, i) => {
          const ok = r.whens[valgt] === r.whens[r.correct[i]];
          return h("i", { class: ok ? "ok" : "" }, String(ok ? i + 1 : r.correct.indexOf(valgt) + 1));
        }));
      }
      const tekst = q.type === "taet" ? (q.unit && q.unit.length <= 3 ? vaerdi(x.value, q.unit) : q.unit ? tal(x.value) : String(x.value))
        : q.type === "kort" ? km(x.distance) + " væk" : q.options[x.value];
      return h("p", { class: "glas-svar tekst" + (x.ok ? "" : " forkert") }, x.ok && ikon(FLUEBEN, ""), tekst);
    }

    // Facit står først alene. Så springer bomben, og til sidst kommer champagneglassene frem
    let glas = null, vist = "facit";
    function bomben() {
      const ramte = view.players.filter((p) => view.reveal.results[p.pid]?.bombHit);
      const foerste = !fase.sprunget; // tegnes facit igen, fordi en spiller kom til eller gik, sprang den allerede
      fase.sprunget = true;
      vist = "bombe";
      if (foerste) {
        lyd.bombe();
        stage.classList.add("ryst");
      }
      scene.vis(HIMMEL.bombe);
      const slags = [...new Set(ramte.map((p) => view.reveal.results[p.pid].bombText))]; // teksten står kun én gang
      const boksen = kort("section", "bombe",
        h("h2", {}, ramte.length ? "Det var et bombespørgsmål" : "Bomben ramte ingen"),
        ramte.length
          ? h("ul", { class: slags.length > 2 || ramte.length > MANGE ? "to" : "" }, slags.map((s) => h("li", {}, h("p", {}, s),
            h("div", { class: "hvem-svarede" }, ramte.filter((p) => view.reveal.results[p.pid].bombText === s).map((p) => { const el = navn(p, view); el.dataset.kort = kortNavn(p); return el; })))))
          : h("p", { class: "stor" }, "Alle svarede rigtigt og slipper"));
      titel.remove();
      stage.querySelector(".bombe")?.remove();
      if (ekstra) ekstra.remove();
      boks.replaceWith(boksen);
      if (!boksen.isConnected) tilfoej(boksen);
      if (foerste) bevaeg(boksen, [{ opacity: 0, transform: "scale(.500)" }, { opacity: 1, transform: "scale(1.030)", offset: 0.6 }, { opacity: 1, transform: "none" }], { duration: 450 });
      tilpas();
    }
    function stillingen(med = true) { // med: hæld op og spil lyd
      vist = "stilling";
      fase.stod = true;
      stage.classList.remove("ryst");
      stage.className = "fase-reveal stillingen" + (mange ? " mange" : " med-svar" + (q.type === "tidslinje" ? " med-liste" : "") + (view.players.length > 6 ? " trangt" : ""));
      const foer = (p) => Math.max(0, p.total - (view.reveal.results[p.pid]?.points ?? 0));
      const gamle = [...view.players].sort((a, b) => foer(b) - foer(a) || a.rank - b.rank);
      const nye = placering(view);
      const max = Math.max(1, ...view.players.map((p) => p.total));
      const n = view.players.length;
      glas = createStilling({ h, bredde: 75, max: Math.max(max, ...view.players.map(foer)), kol: n > MANGE ? Math.ceil(n / 2) : n,
        gaester: (med ? gamle : nye).map((p) => ({ pid: p.pid, navn: p.name, fra: med ? foer(p) : p.total, til: p.total, svar: mange ? null : gaestensSvar(p) })) });
      const foerer = nye.filter((p) => p.rank === 1 && p.total > 0).map((p) => p.pid);
      const nyFoerer = foerer.length === 1 && foer(gamle[0]) > 0 && gamle[0].pid !== foerer[0];
      const besked = h("p", { class: "ny-foerer", hidden: true }, nyFoerer ? `${nye[0].name} tager føringen` : "");
      stage.replaceChildren(h("div", { class: "stilling-top" }, h("p", {}, `Spørgsmål ${view.qNo} af ${view.qTotal}`),
        facitTekst && pas("p", "stilling-facit", `Svaret: ${facitTekst}`, 1.75, 1.5),
        !mange && q.type === "tidslinje" && h("ol", { class: "nummerliste" }, r.correct.map((x, i) => h("li", {}, h("b", {}, String(i + 1)), q.items[x]))), besked),
      h("h1", { class: "skraa stilling-titel" }, "Stillingen"), glas.el);
      scene.vis(mange ? HIMMEL.stilling.slice(0, 1) : q.type === "tidslinje" ? HIMMEL.stilling.slice(1) : HIMMEL.stilling); // ikke bag listen
      const gevinster = () => glas.glas.forEach((g) => {
        const x = view.reveal.results[g.pid];
        if (x) glas.visGevinst(g, plus(x.points), x.points < 0 ? "minus" : x.points ? "" : "nul");
      });
      gevinster();
      const paaPlads = () => { glas.ordn(placering(view).map((p) => p.pid)); glas.foerer(foerer); besked.hidden = !nyFoerer; };
      if (med) {
        glas.foerer(gamle.length && foer(gamle[0]) > 0 ? [gamle[0].pid] : []);
        lyd.haeld(1.6);
        efter(350, () => glas?.haeld({ varighed: 1600 }));
        efter(2150, () => { if (!glas) return; paaPlads(); fase.haeldt = true; if (nyFoerer) lyd.land("good"); });
      } else { fase.haeldt = true; paaPlads(); }
      tilpas();
    }
    const stillingVed = (r.bomb ? BOMBE_EFTER + 6500 : 0) || STILLING_EFTER[q.type];
    if (r.bomb && !fase.stod) efter(BOMBE_EFTER - fase.ur, bomben);
    if (fase.stod) stillingen(false);
    else efter(stillingVed - fase.ur, () => vist !== "stilling" && stillingen());

    let bombeNu = JSON.stringify(Object.values(r.results).map((x) => x.bombText));
    return {
      update(v) {
        if (vist === "bombe") { // et skjold ændrer teksten
          const nu = JSON.stringify(Object.values(v.reveal.results).map((x) => x.bombText));
          if (nu !== bombeNu) { bombeNu = nu; stage.querySelector(".kort.bombe")?.remove(); bomben(); }
        }
        if (glas && glas.saet(v.players.map((p) => ({ pid: p.pid, til: p.total })), Math.max(1, ...v.players.map((p) => p.total), ...glas.glas.map((g) => g.fra))) && fase.haeldt) {
          glas.haeld({ varighed: 600 });
          glas.ordn(placering(v).map((p) => p.pid));
          glas.foerer(v.players.filter((p) => p.rank === 1 && p.total > 0).map((p) => p.pid));
        }
      },
      slut: () => glas?.stop(),
      // Tasten S og knappen i værtspanelet: spring til stillingen, eller se facit igen
      kanSkifte: () => (vist === "stilling" ? "Vis facit igen" : "Vis stillingen"),
      skift() {
        fase.timere = [];
        if (r.bomb && !fase.sprunget) { efter(6500, () => vist !== "stilling" && stillingen()); return bomben(); }
        if (vist !== "stilling") return stillingen(!fase.stod);
        glas.stop();
        glas = null;
        vist = "facit";
        stage.className = `fase-reveal type-${q.type}${danmark ? " danmark" : ""}`;
        stage.replaceChildren(...[hoved, titel, boks, ekstra].filter(Boolean));
        scene.vis(q.options ? HIMMEL.lyn : danmark ? HIMMEL.kortfacit : HIMMEL.facit);
        tilpas();
      },
    };
  },

  wheel(v) {
    scene.vis(HIMMEL.hjul);
    const nedad = v.wheel.entries.some((e) => e.streak);
    const titel = h("h1");
    const under = h("p", { class: "under" + (nedad ? " gul" : "") });
    const master = kort("p", "master-drikker elfenben");
    const masterTekst = h("span");
    master.append(masterTekst);
    master.hidden = true;
    const n = v.wheel.entries.length;
    const nytHjul = (e) => createWheel(e.slices, { size: "var(--hjul)", labels: false });
    const felter = v.wheel.entries.map((e, i) => {
      const p = spiller(v, e.pid);
      const hjul = nytHjul(e);
      const tekst = h("div", { class: "resultat" });
      const skjold = h("span", { class: "har-skjold", hidden: true }, n > MANGE ? "Skjold" : "Har skjold");
      const el = h("li", {}, hjul.el, h("div", { class: "ved-hjul" }, h("h2", {}, h("span", {}, `${i + 1}.`), h("b", {}, p.name)), skjold, tekst));
      if (!fase.igen) ind(el, i * 60);
      return { pid: e.pid, skjold, respin: e.respin, hjul, tekst, el, vist: null, lyd: e.spunAt };
    });
    tilfoej(h("header", { class: "hjul-top" }, h("div", {}, titel, under), master),
      h("ul", { class: "hjulene" + (n > MANGE ? " mange" : ""), "data-antal": n, style: `--kol:${n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : n <= 9 ? (n === 9 ? 3 : 4) : 4};--raekker:${n <= 3 ? 1 : n <= 8 ? 2 : Math.ceil(n / 4)}` }, felter.map((f) => f.el)),
      h("p", { class: "naeste" }, `Næste spørgsmål: ${v.qNo + 1} af ${v.qTotal}`));

    function vis() {
      const nu = Date.now();
      let mangler = 0;
      for (const f of felter) {
        const e = view.wheel?.entries.find((x) => x.pid === f.pid);
        if (!e) return;
        const landet = e.spunAt != null && nu >= e.spunAt + SPIN_MS;
        if (!landet) mangler++;
        f.skjold.hidden = !spiller(view, f.pid)?.shield;
        const noegle = landet ? JSON.stringify(e.result) : e.spunAt ? "drejer" : "venter";
        if (noegle === f.vist) continue;
        const lige = landet && f.vist === "drejer"; // landede den, mens vi kiggede?
        const valgt = landet && f.vist?.startsWith("{"); // et offer eller en opgave er valgt
        f.vist = noegle;
        f.el.classList.toggle("landet", landet);
        f.tekst.replaceChildren(...(landet ? resultat(e) : [h("p", { class: "svag" }, e.spunAt ? "Drejer" : "Ikke drejet endnu")]));
        if (lige) lyd.land(e.slices[e.index].tone);
        if (valgt && e.result.kind === "steal") lyd.land("bad");
        if (lige || valgt) lander(f.tekst);
      }
      const w = view.wheel;
      setText(titel, w.done && !mangler ? "Straffehjulet har talt" : mangler ? "Drej hjulet på mobilen" : "Straffehjulet");
      setText(under, nedad ? WINNER_LINE : mangler || w.done ? "Jo bedre du har klaret dig, jo bedre er dit hjul" : "Der mangler stadig et valg");
      const ramt = view.hits.filter((x) => x.pid === "master" && nu >= x.at);
      const shots = ramt.filter((x) => x.kind === "giveShot").length;
      const taarer = ramt.length - shots;
      master.hidden = !ramt.length;
      setText(masterTekst, "Quizmasteren: " + [taarer && antal(taarer, "tår", "tårer"), shots && antal(shots, "shot", "shots")].filter(Boolean).join(" og "));
      raab(nu);
    }

    // Store øjeblikke fylder hele skærmen, ét ad gangen
    function raab(nu) {
      if (view.paused || raabBoks) return;
      // Gamle straffe råbes ikke, men tiden på pause tæller ikke med
      const x = view.hits.find((x) => nu >= x.at && nu < x.at + 15000 + fase.pauset && !raabt.has(x.id) && !x.blocked && stort(x));
      if (!x) return;
      // En fællesskål er én straf til hver, men skal kun råbes én gang
      view.hits.forEach((y) => (y.id === x.id || (x.from === "skaal" && y.from === "skaal" && y.at === x.at)) && raabt.add(y.id));
      const hvem = x.pid === "master" ? "quizmasteren" : spiller(view, x.pid)?.name;
      const skaal = x.from === "skaal";
      const [venstre, hoejre] = [floejte(0.72), floejte(0.72)];
      const kortet = kort("div", "raabkort elfenben", venstre,
        h("div", {}, h("p", { class: "skraa" }, skaal ? "Fællesskål!" : x.kind === "bong" ? "Ølbong!" : "Shot!"),
          h("p", {}, skaal ? "Alle hæver glasset" : `Til ${hvem}`)), hoejre);
      raabBoks = h("div", { class: "raab" }, kortet);
      document.body.append(raabBoks); // uden for stage, så den ligger over alt andet
      ind(kortet, 0, "2.500rem");
      // Glassene klinker mod hinanden to gange
      for (const [el, vej] of [[venstre, 1], [hoejre, -1]]) {
        bevaeg(el, [0, 14, 4, 14, 8].map((g, i) => ({ transform: `rotate(${g * vej}deg)`, offset: [0, 0.3, 0.5, 0.7, 1][i] })), { duration: 1100, delay: 200, fill: "both", easing: "ease-in-out" });
      }
      efter(2500, fjernRaab);
      if (skaal) lyd.skaal(null, { om: 0.45 });
      else { lyd.bombe(); lyd.skaal(null, { om: 0.5 }); }
    }
    const stort = (x) => x.from === "skaal"
      || (["shot", "giveShot", "bong"].includes(x.kind) && (x.pid === "master" || spiller(view, x.pid)?.drink === 2));

    function resultat(e) {
      const { kind, status, target, text } = e.result;
      const tone = e.slices[e.index].tone;
      const skriv = (lille, stor) => {
        const linjer = [h("p", { class: "straf " + tone }, stor)];
        if (lille) linjer.unshift(h("p", {}, lille));
        return linjer;
      };
      const hvem = target === "master" ? "quizmasteren" : spiller(view, target)?.name;
      if (kind === "give" || kind === "giveShot") return status === "done" ? skriv(`Til ${hvem}`, text) : skriv(kind === "give" ? "Giver tårer" : "Giver en shot", "Vælger et offer");
      if (kind === "steal") return status === "done" ? skriv(hvem && `Fra ${hvem}`, text) : skriv("Tyveri", "Vælger et offer");
      const kort = n > MANGE; // kun plads til det vigtigste
      if (kind === "again") return kort ? skriv(null, "Drej igen") : skriv("Drej igen", "Får et dårligere hjul");
      if (kind === "skaal") return skriv("Fællesskål", text);
      if (kind === "double") return kort ? skriv(null, "Dobbelt eller fri") : skriv("Dobbelt eller fri", "Afgøres på næste spørgsmål");
      if (kind === "masterDecides") return status === "done" ? skriv(!kort && "Master valgte", text) : skriv(null, "Master vælger");
      if (kind === "masterDrinks") return skriv(null, "Master drikker");
      return skriv(null, text);
    }

    return {
      update(v) {
        for (const f of felter) {
          const e = v.wheel.entries.find((x) => x.pid === f.pid);
          if (!e) continue;
          if (e.respin !== f.respin) { // "Drej igen": skift til det nye hjul
            f.respin = e.respin;
            const nyt = nytHjul(e);
            f.hjul.el.replaceWith(nyt.el);
            f.hjul = nyt;
          }
          if (e.index == null) continue;
          f.hjul.spinTo(e.index, e.spunAt);
          if (f.lyd !== e.spunAt) { f.lyd = e.spunAt; lyd.hjul(); }
        }
        vis();
      },
      tick: vis,
    };
  },

  // Glassene fyldes fra sidstepladsen og op. Så slår uret XII, vinderen nævnes, og fyrværkeriet går i gang
  final(v) {
    const alle = placering(v);
    const vindere = alle.filter((p) => p.rank === 1);
    const n = alle.length;
    const mange = n > MANGE;
    const bred = n > 6; // så er der ikke plads til det store ur
    if (mange) stage.classList.add("mange");
    if (bred) stage.classList.add("bred");
    const max = Math.max(1, ...alle.map((p) => p.total));
    const glas = createStilling({ h, bredde: bred ? 75 : 49.5, max, kol: mange ? Math.ceil(n / 2) : n,
      gaester: alle.map((p) => ({ pid: p.pid, navn: p.name, fra: fase.igen ? p.total : 0, til: p.total })) });
    const { ur, boks } = klokke("final-ur");
    const optakt = h("p", { class: "optakt" }, "Glassene fyldes");
    const titel = pas("h1", "skraa vinder", !n ? "Spillet er slut" : `${opregn(vindere.map((p) => p.name))} vinder`, 8, 3.5);
    const nytaar = h("p", { class: "skraa godt-nytaar", hidden: true }, "Godt nytår");
    titel.hidden = true;
    tilfoej(optakt, titel, glas.el, boks, nytaar);
    let begyndt = 0, slut = 0; // performance.now()
    const vind = (frisk) => {
      optakt.hidden = true;
      titel.hidden = nytaar.hidden = false;
      glas.foerer(vindere.map((p) => p.pid));
      ur.vis(1, "XII"); // hele glasset lyser
      scene.vis(bred ? HIMMEL.finalMange : HIMMEL.final, { tempo: "fest" });
      tilpas();
      if (!frisk) return;
      lyd.finale();
      bevaeg(titel, [{ opacity: 0, transform: "scale(.900)" }, { opacity: 1, transform: "none" }], { duration: 700 });
      ind(nytaar, 900);
      bevaeg(boks, [{ transform: "none" }, { transform: "scale(1.060)" }, { transform: "none" }], { duration: 700 });
    };
    if (fase.igen || rolig || !n) { glas.slut(); vind(!fase.igen); return { slut: glas.stop }; }
    scene.vis([]);
    const skridt = mange ? 420 : 850, varighed = 1400;
    const forsink = (i) => 500 + (n - 1 - i) * skridt + (i === 0 && n > 1 ? 700 : 0); // vinderens glas lader vente på sig
    const ialt = forsink(0) + varighed + 250;
    begyndt = performance.now();
    glas.haeld({ varighed, forsink, start: (i) => { if (!mange || i % 2 === 0) lyd.haeld(1.1); } });
    efter(ialt, () => { slut = 1; vind(true); });
    return {
      ramme() { if (!slut) ur.vis(0.25 * Math.max(0, 1 - (performance.now() - begyndt) / ialt), ""); },
      slut: glas.stop,
    };
  },
};

// De fire svarkort. Hjerter og ruder til venstre, spar og klør til højre
function svarBraet(q) {
  return h("ul", { class: "braet" }, q.options.map((tekst, i) =>
    kort("li", `svarkort s${i % 4} ${i % 2 ? "hoejre" : "venstre"}${tekst.length > 22 ? " lang" : ""}`, kuloer(i), pas("p", "svartekst", tekst, 3.25, 1.5))));
}

// ---------- Tegning ----------
// Skærmen bygges kun om, når nøglen skifter. Ellers opdateres de små dele.
function noegle(v) {
  const pids = v.players.map((p) => p.pid).join();
  if (v.phase === "reveal" || v.phase === "wheel") return `${v.phase} ${v.qNo} ${pids}`;
  if (v.phase === "final") return "final " + v.players.map((p) => p.pid + p.total).join();
  return `${v.phase} ${v.qNo}`;
}

// Gør noget senere i denne fase. Står stille under pause og bliver glemt, når fasen skifter
function efter(ms, goer) {
  fase.timere.push({ ved: fase.ur + Math.max(0, ms), goer });
}
let raabBoks = null; // "Shot!" hen over hele skærmen
const raabt = new Set(); // id på de straffe, der er råbt
function fjernRaab() {
  raabBoks?.remove();
  raabBoks = null;
}

function tegn() {
  const foer = view;
  view = { ...engine.viewFor("screen"), code };
  if (view.phase === "lobby") raabt.clear(); // nyt spil: straffene tælles forfra
  const k = noegle(view);
  if (fase?.key !== k) {
    // Samme trin igen betyder, at en spiller kom til eller gik: tegn om uden lyd og bevægelse
    const trin = `${view.phase} ${view.qNo}`;
    const igen = fase?.trin === trin;
    tidenLoeb = !igen && foer?.phase === "question" && view.phase === "reveal" && foer.qNo === view.qNo
      && rest(foer) < 250 && !foer.players.every((p) => p.answered || p.away);
    fase?.slut?.();
    stage.replaceChildren();
    stage.className = "fase-" + view.phase + (view.question ? " type-" + view.question.type : "");
    stage.getAnimations().forEach((a) => a.cancel());
    fjernRaab();
    if (!igen) lyd.stop();
    fase = { key: k, trin, igen, ur: igen ? fase.ur : 0, pauset: igen ? fase.pauset : 0, sprunget: igen && fase.sprunget, stod: igen && fase.stod, timere: [] };
    Object.assign(fase, FASER[view.phase](view));
    fase.update?.(view);
    fase.ramme?.();
    tilpas();
  } else fase.update?.(view);
  visPause();
  visPanel();
  tik();
}

// Gør teksten i hver .pas-boks så stor, som der er plads til. CSS bestemmer boksens størrelse
function tilpas() {
  if (!fase) return;
  for (const el of stage.querySelectorAll(".pas")) {
    const inde = el.firstElementChild;
    const [stoerst, mindst] = [Number(el.dataset.stoerst), Number(el.dataset.mindst)];
    el.classList.remove("bryd");
    let s = stoerst;
    for (; ; s = Math.max(mindst, s * 0.95)) {
      el.style.fontSize = s.toFixed(3) + "rem";
      if (!el.clientWidth || (inde.offsetHeight <= el.clientHeight + 1 && inde.scrollWidth <= el.clientWidth + 1)) break;
      if (s <= mindst) { el.classList.add("bryd"); break; } // sidste udvej: del lange ord
    }
  }
  // De fire svar skal ligne hinanden: intet svar er meget større end det mindste
  const svar = [...stage.querySelectorAll(".svartekst")];
  const loft = 1.4 * Math.min(...svar.map((el) => parseFloat(el.style.fontSize)));
  for (const el of svar) if (parseFloat(el.style.fontSize) > loft) el.style.fontSize = loft.toFixed(3) + "rem";
  // Er der ikke plads til alle navne på et kort, bruges de korte
  for (const el of stage.querySelectorAll(".hvem-svarede")) {
    if (el.scrollHeight <= el.clientHeight + 2) continue;
    el.querySelectorAll(".bordkort[data-kort]").forEach((b) => { b.className = "bordkort kun-kort"; b.replaceChildren(h("b", {}, b.dataset.kort)); });
  }
  stablMaerker();
}
// Navnene over målestokken må ikke dække hinanden: de lægges i lag og holdes inden for kanten
function stablMaerker() {
  const linje = stage.querySelector(".lineal");
  if (!linje?.clientWidth) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const bredde = linje.clientWidth;
  const lag = [];
  for (const el of [...linje.querySelectorAll(".maerke")].sort((a, b) => a.dataset.pct - b.dataset.pct)) {
    const k = el.firstElementChild;
    const w = k.offsetWidth, x = (el.dataset.pct / 100) * bredde;
    const v = Math.max(0, Math.min(bredde - w, x - w / 2));
    let i = lag.findIndex((slut) => slut + rem * 0.4 <= v);
    if (i < 0) i = lag.length < 6 ? lag.length : lag.indexOf(Math.min(...lag));
    const start = Math.max(v, lag[i] != null && lag[i] + rem * 0.4 > v && lag.length >= 6 ? Math.min(bredde - w, lag[i] + rem * 0.3) : v);
    lag[i] = start + w;
    el.style.setProperty("--lag", i);
    el.style.setProperty("--dx", `${start - x}px`);
  }
}
addEventListener("resize", tilpas);
document.fonts?.ready.then(tilpas);
document.fonts?.addEventListener?.("loadingdone", tilpas);

let sidsteSek = null;
let sidsteTik = Date.now();
function tik() {
  const gaaet = Math.max(0, Date.now() - sidsteTik);
  sidsteTik += gaaet;
  visNet();
  if (!view || !fase) return;
  fase[view.paused ? "pauset" : "ur"] += gaaet;
  const klar = fase.timere.filter((t) => t.ved <= fase.ur);
  fase.timere = fase.timere.filter((t) => t.ved > fase.ur);
  klar.forEach((t) => t.goer());
  fase.tick?.();
  if (rolig || document.hidden) fase.ramme?.();
  const s = Math.ceil(rest(view) / 1000);
  if (s !== sidsteSek && view.duration && !laeser(view) && !view.paused && s > 0) {
    if (s <= 5) {
      lyd.tik(s === 1);
      if (fase.klokke) bevaeg(fase.klokke, [{ transform: "scale(1)" }, { transform: "scale(1.030)", offset: 0.25 }, { transform: "scale(1)" }], { duration: 420 });
    } else if (view.phase === "question" && s * 1000 < view.duration) lyd.tak();
  }
  sidsteSek = s;
}
// Uret følger skærmens egne billeder, så viseren glider
function ramme() {
  if (!view?.paused) fase?.ramme?.();
  requestAnimationFrame(ramme);
}
if (!rolig) requestAnimationFrame(ramme);

// ---------- Pause ----------
const fortsaet = () => { if (engine?.dispatch({ type: "resume" })) aendret(); };
const pauseLinje = h("p");
function visPause() {
  const o = $("overlay");
  if (!view.paused) genindlaest = false;
  else if (genindlaest) {
    const paa = view.players.filter((p) => p.connected).length;
    setText(pauseLinje, paa === view.players.length ? "Alle spillere er på igen" : `${paa} af ${view.players.length} spillere er på igen`);
  } else setText(pauseLinje, "Uret står stille");
  if (o.hidden === !view.paused) return;
  o.hidden = !view.paused;
  if (!view.paused) return o.replaceChildren();
  lyd.stop();
  const { ur, boks } = klokke("pause-ur");
  if (view.duration) stilUr(ur);
  else ur.vis(1, "");
  o.replaceChildren(boks, h("div", {},
    h("h1", { class: "skraa" }, genindlaest ? "Spillet er gemt" : "Pause"),
    h("p", {}, `Spørgsmål ${view.qNo} af ${view.qTotal}`), pauseLinje,
    h("button", { class: "knap", type: "button", onclick: fortsaet }, "Fortsæt"),
    h("p", { class: "svag" }, "Eller tryk på mellemrum")));
}

// ---------- Forbindelsen: én rolig linje nederst, og kun når det betyder noget ----------
const NET_VENT_MS = 20000; // så længe skal nye mobiler være afskåret, før det nævnes
const TILBAGE_MS = 3000; // så længe skal en spiller være tilbage, før navnet fjernes, så linjen ikke blinker
let netSiden = null; // hvornår opslaget af nye mobiler holdt op med at virke
let kodeOptaget = false;
const sidstVaek = new Map(); // pid -> hvornår spilleren sidst var væk

function netStatus(status) {
  // Koden bruges af en anden. Er ingen kommet med endnu, tager vi bare en ny
  if (status === "kode-optaget" && view?.phase === "lobby" && !view.players.length) return nytSpil();
  kodeOptaget = status === "kode-optaget";
  netSiden = status === "klar" ? null : netSiden ?? Date.now();
  visNet();
}
function opregn(navne) {
  const vis = navne.length > 4 ? [...navne.slice(0, 3), `${navne.length - 3} andre`] : navne;
  return vis.length < 2 ? vis.join() : `${vis.slice(0, -1).join(", ")} og ${vis[vis.length - 1]}`;
}
function netTekst() {
  if (!view) return "";
  if (kodeOptaget) return "Koden er optaget. Luk andre faner med spillet, og genindlæs siden";
  const nu = Date.now();
  if (netSiden && nu - netSiden > NET_VENT_MS) {
    return view.players.some((p) => p.connected)
      ? "Nye mobiler kan ikke finde spillet lige nu. I kan spille videre"
      : "Mobilerne kan ikke finde spillet. Tjek, at pc'en er på internettet";
  }
  if (view.phase === "lobby" || view.phase === "final") return ""; // lobbyen viser det selv i listen
  const vaek = view.players.filter((p) => {
    if (p.away) sidstVaek.set(p.pid, nu);
    return nu - (sidstVaek.get(p.pid) ?? 0) < TILBAGE_MS;
  });
  return vaek.length ? `Væk lige nu: ${opregn(vaek.map((p) => p.name))}. Spillet fortsætter` : "";
}
function visNet() {
  const tekst = netTekst();
  setText($("net"), tekst);
  document.body.classList.toggle("har-net", Boolean(tekst));
}

// ---------- Spillets gang ----------
const FRA_SPILLER = new Set(["join", "connected", "drink", "answer", "bet", "spin", "target", "shield", "midnat"]);
const FRA_MASTER = new Set(["next", "pause", "resume", "adjust", "kick", "decide", "reset", "skip"]);

function handling(action, isMaster) {
  if (action.type === "hello") {
    if (isMaster) masterSet = true; // quizmasteren er på, så hans QR-kode kan skjules
    return aendret(false);
  }
  if ((isMaster ? FRA_MASTER : FRA_SPILLER).has(action.type) && engine.dispatch(action)) aendret();
}

// Kaldes efter hver ændring: send til mobilerne, gem og tegn.
// Tegningen er sidst, så en fejl på skærmen aldrig stopper mobilerne eller det gemte spil
function aendret(skalGemmes = true) {
  host?.broadcast((rolle, pid) => ({ ...engine.viewFor(rolle, pid), code }));
  if (skalGemmes) gem();
  tegn();
}
function gem() {
  if (demo || !engine) return;
  try { localStorage.setItem(GEM, JSON.stringify({ code, key, state: engine.serialize() })); } catch { /* fuldt eller slået fra */ }
}
// Gem lige før siden forsvinder, så resttiden passer efter en genindlæsning
addEventListener("pagehide", gem);

function links() {
  const side = new URL(".", location.href).href;
  return { side, spillerLink: `${side}index.html?kode=${code}`, masterLink: `${side}master.html?kode=${code}&key=${key}` };
}

function naeste() {
  if (engine?.dispatch({ type: "next" })) aendret();
}

function begynd(nyCode, nyKey, saved, efterGenindlaesning = false) {
  code = nyCode;
  key = nyKey;
  masterSet = false;
  engine = createEngine({ questions: QUESTIONS, saved });
  fase?.slut?.();
  fase = view = null;
  genindlaest = efterGenindlaesning;
  netSiden = null;
  kodeOptaget = false;
  raabt.clear();
  sidstVaek.clear();
  engine.viewFor("screen").hits.forEach((x) => x.at <= Date.now() && raabt.add(x.id)); // råbt før genindlæsningen
  // Mærk fanen, så en genindlæsning fortsætter af sig selv
  if (!demo) try { sessionStorage.setItem(FANE, code); } catch { /* så spørger vi bare */ }
  host?.close();
  host = null;
  if (!demo) {
    try { host = hostGame({ code, key, onAction: handling, onStatus: netStatus }); }
    catch { netStatus("fejl"); }
  }
  aendret();
}

function nytSpil() {
  const tilfaeldig = crypto.getRandomValues(new Uint32Array(3));
  begynd(String(1000 + (tilfaeldig[0] % 9000)), [...tilfaeldig.slice(1)].map((n) => n.toString(36)).join(""), null);
}

// ---------- Gemt spil og flere faner ----------
function visBesked(titel, tekst, ...knapper) {
  const { ur, boks } = klokke("besked-ur");
  ur.vis(1, "XII");
  stage.className = "besked";
  stage.replaceChildren(boks, h("div", {}, h("h1", {}, titel), h("p", {}, tekst), h("div", {}, knapper)));
  scene.vis([{ x: 330, y: 360, r: 250, n: 48, styrke: 0.6, fast: true, inde: 0.3, fald: 0.03 }]);
}
const stopKnap = (tekst, klik, klasse = "knap") => h("button", { class: klasse, type: "button", onclick: klik }, tekst);

function laesGemt() {
  try {
    const g = JSON.parse(localStorage.getItem(GEM));
    if (!g?.code || !g.key || !g.state) return null;
    return { ...g, v: createEngine({ questions: QUESTIONS, saved: g.state }).viewFor("screen") };
  } catch { return null; }
}

// Samme fane genindlæst: fortsæt af sig selv. Ny fane: spørg, om det gemte spil skal fortsætte
function aabnSpil() {
  const g = laesGemt();
  let fane = null;
  try { fane = sessionStorage.getItem(FANE); } catch { /* slået fra */ }
  if (g && fane === g.code) return begynd(g.code, g.key, g.state, true);
  if (!g || (g.v.phase === "lobby" && !g.v.players.length)) return nytSpil();
  visBesked("Der er et spil i gang",
    `${g.v.phase === "lobby" ? "Ikke startet endnu" : `Spørgsmål ${g.v.qNo} af ${g.v.qTotal}`}, ${antal(g.v.players.length, "spiller", "spillere")}`,
    stopKnap("Fortsæt spillet", () => begynd(g.code, g.key, g.state)),
    stopKnap("Nyt spil", nytSpil, "knap stille"));
}

// Kun én fane må være vært, ellers slås de om koden. Browseren holder styr på det med en "lås",
// som bliver givet fri af sig selv, når fanen lukkes eller genindlæses.
let venter = null; // vores plads i køen til låsen
function tagLaas(tagOver = false) {
  if (!navigator.locks) return aabnSpil(); // meget gammel browser: ingen beskyttelse
  venter?.abort();
  const denne = (venter = new AbortController());
  // En genindlæsning får låsen med det samme. Er den stadig optaget om lidt, er der en anden fane
  const besked = setTimeout(() => visBesked("Spillet er åbent i en anden fane",
    "Brug den anden fane. Lukker du den, fortsætter spillet her.",
    stopKnap("Flyt spillet hertil", flytHertil)), tagOver ? 5000 : 1200);
  navigator.locks.request(GEM, tagOver ? { steal: true } : { signal: denne.signal }, () => {
    clearTimeout(besked);
    aabnSpil();
    return new Promise(() => {}); // hold låsen, så længe fanen lever
  }).catch(() => {
    clearTimeout(besked);
    if (denne.signal.aborted) return; // vi trak os selv
    stopSpil();
    tagLaas(); // stil os i kø, hvis den anden fane bliver lukket
  });
}
function flytHertil() {
  // Valget er truffet, så spørg ikke igen: lad som om fanen hele tiden har kørt spillet
  try { sessionStorage.setItem(FANE, JSON.parse(localStorage.getItem(GEM)).code); } catch { /* så spørger vi */ }
  tagLaas(true);
}
// En anden fane har overtaget: slip mobilerne, og rør ikke det gemte spil mere
function stopSpil() {
  host?.close();
  panel.luk();
  fjernRaab();
  lyd.stop();
  fase?.slut?.();
  host = engine = view = fase = null;
  $("overlay").hidden = true;
  visNet();
  visBesked("Spillet er flyttet til en anden fane", "Du kan lukke denne fane.");
}

// ---------- Værtspanelet (js/vaertspanel.js) ----------
const panel = createVaertspanel({
  h,
  handling: (action) => { if (engine?.dispatch(action)) aendret(); },
  skiftVisning: () => { fase?.skift?.(); visPanel(); },
  koder: () => ({ kode: code, spiller: qrKode(links().spillerLink), master: qrKode(links().masterLink) }),
});
document.body.append(panel.el);
// Facit (correctText) må ikke komme med her: alle kan se skærmen
function visPanel() {
  const { canPause, canNext, nextLabel, canSkip } = engine.viewFor("master").master;
  panel.opdater({ fase: fase.trin, spillere: view.players, paused: view.paused, canPause, canNext, nextLabel, canSkip, visning: fase.kanSkifte?.() });
}
const skiftPanel = () => engine && panel.skift();

// ---------- Knapper og tastatur ----------
const fuldSkaerm = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
const lydKnap = h("button", { type: "button", onclick: skiftLyd });
const fuldKnap = h("button", { type: "button", onclick: fuldSkaerm }, ikon(FULD), "Fuld skærm");
function skiftLyd() {
  lyd.til = !lyd.til;
  try { localStorage.setItem(LYD_GEM, lyd.til ? "til" : "fra"); } catch { /* slået fra */ }
  visLyd();
}
function visLyd() {
  lydKnap.replaceChildren(ikon(lyd.til ? LYD_TIL : LYD_FRA), lyd.til ? "Lyd til" : "Lyd fra");
  lydKnap.setAttribute("aria-pressed", lyd.til);
  lydKnap.classList.toggle("fra", !lyd.til);
}
visLyd();
$("tools").append(h("button", { type: "button", "data-vaertspanel": true, onclick: skiftPanel }, ikon(PANEL), "Værtspanel"), lydKnap, fuldKnap);
// En klikket knap må ikke beholde fokus, for så ville mellemrum trykke på den igen
$("tools").addEventListener("click", (e) => e.detail > 0 && document.activeElement?.blur());
document.addEventListener("fullscreenchange", () => (fuldKnap.hidden = !!document.fullscreenElement));

addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === "f") fuldSkaerm();
  else if (k === "m") skiftLyd();
  else if (!engine) return;
  else if (k === "h") skiftPanel();
  else if (k === "s") { fase?.skift?.(); visPanel(); }
  else if (k === "escape" && panel.aaben()) panel.luk();
  else if (k === "arrowright" || (k === " " && e.target.tagName !== "BUTTON")) view.paused ? fortsaet() : naeste();
  else if (k === "p") { if (engine.dispatch({ type: view.paused ? "resume" : "pause" })) aendret(); }
  else return;
  e.preventDefault();
});

// Knapperne og musen gemmer sig under spillet, når musen ligger stille
let musTimer = 0;
function mus() {
  document.body.classList.remove("rolig-mus");
  clearTimeout(musTimer);
  musTimer = setTimeout(() => document.body.classList.add("rolig-mus"), 3000);
}
addEventListener("pointermove", mus);
mus();

// Hold skærmen tændt
async function vaagen() {
  try { if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen"); } catch { /* ikke vigtigt */ }
}
document.addEventListener("visibilitychange", vaagen);
vaagen();

// ---------- Demo uden net ----------
// ?demo&fase=N springer N faser frem. &spillere=1..16 vælger antal. &stille: de falske spillere rører ikke noget.
function startDemo() {
  const n = Math.max(1, Math.min(16, Number(params.get("spillere")) || 5));
  const pids = Array.from({ length: n }, (_, i) => "demo" + (i + 1));
  const en = (liste) => liste[Math.floor(Math.random() * liste.length)];
  begynd("1234", "demo", null);
  const DEMONAVNE = ["Anna", "Bo", "Carla", "Ditte", "Emil", "Freja", "Gustav", "Henriette", "Ida", "Jens Peter", "Karoline", "Lars", "Marie-Louise", "Niels", "Olivia", "Philip"];
  pids.forEach((pid, i) => engine.dispatch({ type: "join", pid, name: DEMONAVNE[i], drink: 1 + (i % 2) }));

  function robot(pid) {
    const v = engine.viewFor("phone", pid);
    const q = v.question;
    if (v.phase === "bet" && v.me.bet == null) return engine.dispatch({ type: "bet", pid, q: q.q, amount: v.me.betMin + Math.random() * (v.me.betMax - v.me.betMin) });
    if (v.phase === "question" && v.me.answer == null) {
      const value = q.options ? Math.floor(Math.random() * q.options.length)
        : q.items ? q.items.map((_, i) => i).sort(() => Math.random() - 0.5)
        : q.type === "taet" ? q.min + q.step * Math.round((Math.random() * (q.max - q.min)) / q.step)
        : q.map === "danmark" ? { lon: 8.3 + Math.random() * 4, lat: 55 + Math.random() * 2.4 }
        : { lon: -120 + Math.random() * 270, lat: -35 + Math.random() * 90 };
      return engine.dispatch({ type: "answer", pid, q: q.q, value });
    }
    if (v.phase !== "wheel") return false;
    const e = v.wheel.entries.find((x) => x.pid === pid);
    if (!e.spunAt) return engine.dispatch({ type: "spin", pid, round: v.wheel.round });
    if (e.result.status !== "pending" || Date.now() < e.spunAt + SPIN_MS + 1200) return false;
    if (["give", "giveShot", "steal"].includes(e.result.kind)) return engine.dispatch({ type: "target", pid, round: v.wheel.round, target: en(pids.filter((x) => x !== pid)) });
    if (e.result.kind !== "masterDecides") return false;
    return engine.dispatch({ type: "decide", pid, round: v.wheel.round, choice: en(masterChoices).id });
  }

  if (!params.has("stille")) pids.slice(0, 4).forEach((pid) => engine.dispatch({ type: "midnat", pid, ms: Math.random() * 900 - 450 }));
  for (let i = 0; i < (Number(params.get("fase")) || 0); i++) {
    const nu = () => engine.viewFor("screen");
    const foer = noegle(nu());
    for (let forsoeg = 0; forsoeg < 3 && noegle(nu()) === foer; forsoeg++) {
      // Svarer alle, lukker spørgsmålet selv. Ellers: åbn for svar, eller gå videre
      if (["bet", "question"].includes(nu().phase) && nu().opensAt == null) pids.forEach(robot);
      if (noegle(nu()) === foer) engine.dispatch({ type: "next" });
    }
  }
  aendret();
  setInterval(() => { if (!params.has("stille") && Math.random() < 0.12 && !view.paused && robot(en(pids))) aendret(); }, 100);
  window.quizDemo = { engine, tegn: aendret }; // til test i konsollen
}

// ---------- Opstart ----------
setInterval(() => { if (engine?.tick()) aendret(); }, 200);
setInterval(tik, 100);
if (demo) startDemo();
else tagLaas();
