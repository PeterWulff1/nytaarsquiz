// Storskærmen: ejer spillet (motoren), er vært for mobilerne og tegner det, alle ser på projektoren.
//   Opstart: nederst i filen.   Faserne: objektet FASER (én funktion pr. fase).   Udseende: css/screen.css
import { createEngine } from "./engine.js";
import { QUESTIONS } from "./questions.js";
import { masterChoices, WINNER_LINE } from "./content.js";
import { hostGame } from "./net.js";
import { createWheel, SPIN_MS } from "./wheel.js";
import { createMap } from "./map.js";
import { createScene } from "./scene.js";

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const params = new URLSearchParams(location.search);
const demo = params.has("demo");
const GEM = "quiz-vaert"; // navnet i localStorage
const BOMBE_EFTER = 3500; // ms fra facit til bomben springer

let engine = null;
let host = null;
let code = "";
let key = "";
let view = null; // det seneste view fra motoren
let fase = null; // det, der er på skærmen nu: { key, update, tick }
let masterSet = false; // har quizmasterens mobil været forbundet?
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
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const tal = (n) => Math.round(n).toLocaleString("da-DK");
const plus = (n) => (n < 0 ? "−" + tal(-n) : "+" + tal(n));
const vaerdi = (n, unit) => (unit ? `${n.toLocaleString("da-DK")} ${unit}` : String(n)); // årstal uden punktum
// Lange enheder står kun på skalaen, så der er plads til navnene i listen
const kortVaerdi = (n, unit) => (unit.length > 3 ? n.toLocaleString("da-DK") : vaerdi(n, unit));
const km = (n) => (n < 10 ? n.toLocaleString("da-DK", { maximumFractionDigits: 1 }) : tal(n)) + " km";
const antal = (n, en, flere) => `${n} ${n === 1 ? en : flere}`;
const spiller = (v, pid) => v.players.find((p) => p.pid === pid);
const placering = (v) => [...v.players].sort((a, b) => a.rank - b.rank);
const farve = (p) => `--c:var(--p${p.color})`;

function initialer(name) {
  const ord = name.trim().split(/\s+/);
  return (ord.length > 1 ? [...ord[0]][0] + [...ord[ord.length - 1]][0] : [...ord[0]].slice(0, 2).join("")).toLocaleUpperCase("da");
}
const brik = (p, extra) => h("span", { class: "brik", style: farve(p) }, h("b", {}, p.name), extra && h("i", {}, extra));
const prik = (p) => h("span", { class: "prik", style: farve(p), title: p.name }, initialer(p.name));

function ikon(path, klasse = "ikon") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", klasse);
  s.innerHTML = path; // kun faste tegninger herfra
  return s;
}
// Samme symboler som på mobilen: raket, stjerne, klokke, glas
const SYMBOLER = [
  '<path d="M12 1c4 3 5 7 5 11l3 4v4l-5-2H9l-5 2v-4l3-4c0-4 1-8 5-11z"/><path d="M10 19h4l-2 5z"/>',
  '<path d="M12 1l3.2 7.2 7.8.8-5.9 5.2 1.7 7.8L12 18l-6.8 4 1.7-7.8L1 9l7.8-.8z"/>',
  '<path d="M12 2a2 2 0 0 1 2 2c3.5 1 5 4 5 8v4l2 3H3l2-3v-4c0-4 1.5-7 5-8a2 2 0 0 1 2-2z"/><circle cx="12" cy="21" r="2"/>',
  '<path d="M7 1h10l-1 11a4 4 0 0 1-3 3.5V20h4v3H7v-3h4v-4.5A4 4 0 0 1 8 12z"/>',
];
const FLUEBEN = '<path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
const BOMBE = '<circle cx="10" cy="15" r="8"/><path d="M14.5 7.5l3-3" stroke="currentColor" stroke-width="3.5"/><path d="M18 4.5c1.5-2 3-1.5 4 0" fill="none" stroke="var(--gul)" stroke-width="2" stroke-linecap="round"/>';
const LYD_TIL = '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
const LYD_FRA = '<path d="M3 9v6h4l6 5V4L7 9z"/><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
const FULD = '<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';

function qrKode(tekst) {
  const qr = window.qrcode(0, "M");
  qr.addData(tekst);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  const s = ikon(`<path d="${d}"/>`, "qr");
  s.setAttribute("viewBox", `0 0 ${n + 6} ${n + 6}`);
  return s;
}

// ---------- Lyd ----------
const lyd = {
  ctx: null, til: true, sidsteHjul: 0,
  start() {
    try {
      this.ctx ||= new AudioContext();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch { /* ingen lyd på denne pc */ }
  },
  klar() { return this.til && this.ctx?.state === "running"; },
  tone(hz, om = 0, varighed = 0.15, styrke = 0.15, form = "triangle") {
    if (!this.klar()) return;
    const t = this.ctx.currentTime + om;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = form;
    o.frequency.setValueAtTime(hz, t);
    g.gain.setValueAtTime(styrke, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + varighed);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + varighed);
  },
  tik(sidste) { this.tone(sidste ? 1320 : 880, 0, 0.09, 0.14, "square"); },
  facit() { [523, 659, 784, 1047].forEach((hz, i) => this.tone(hz, i * 0.09, 0.5)); },
  finale() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((hz, i) => this.tone(hz, i * 0.16, 0.7, 0.18)); },
  bombe() {
    if (!this.klar()) return;
    const c = this.ctx;
    const stoej = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = stoej.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    const kilde = c.createBufferSource();
    const filter = c.createBiquadFilter();
    const g = c.createGain();
    filter.frequency.value = 500;
    g.gain.value = 0.9;
    kilde.buffer = stoej;
    kilde.connect(filter).connect(g).connect(c.destination);
    kilde.start();
    this.tone(55, 0, 0.9, 0.5, "sine");
  },
  hjul() {
    // Kliklyde, der bliver langsommere. Drejer flere næsten samtidig, er én lyd nok
    if (!this.klar() || Date.now() - this.sidsteHjul < 1200) return;
    this.sidsteHjul = Date.now();
    for (let i = 0; i < 26; i++) this.tone(420, 3.9 * (i / 26) ** 2.2, 0.04, 0.09, "square");
  },
};
for (const type of ["pointerdown", "keydown"]) addEventListener(type, () => lyd.start());

// ---------- Fælles byggeklodser ----------
function topLinje(v) {
  const facit = v.phase === "reveal";
  const n = v.nextWheelIn == null ? null : v.nextWheelIn - (facit ? 0 : 1); // spørgsmål EFTER dette
  const hjul = v.final ? "Sidste spørgsmål, dobbelt gevinst"
    : n == null ? null
    : n === 0 ? (facit ? "Straffehjulet er næste" : "Straffehjul efter dette spørgsmål")
    : n === 1 ? "Straffehjul efter næste spørgsmål"
    : `Straffehjul om ${n} spørgsmål`;
  return h("header", { class: "top" }, h("span", {}, `Spørgsmål ${v.qNo} af ${v.qTotal}`),
    hjul && h("span", { class: "mint" }, hjul), h("span", { class: "svag" }, `Kode ${code}`));
}

// Linjen med sekunder og antal svar
function tidLinje(ord) {
  const sek = h("strong", { class: "sek" });
  const svar = h("span");
  return {
    el: h("p", { class: "tid" }, h("span", { class: "sek-boks" }, sek, " sekunder tilbage"), svar),
    update(v) {
      const med = v.players.filter((p) => p.connected || p.answered);
      setText(svar, `${med.filter((p) => p.answered).length} af ${med.length} har ${ord}`);
    },
    tick() {
      const s = Math.ceil(rest(view) / 1000);
      setText(sek, String(s));
      sek.classList.toggle("snart", s <= 5);
    },
  };
}
// Resterende ms. Under pause står uret stille
const rest = (v) => (v.endsAt == null ? 0 : Math.max(0, v.endsAt - (v.paused ? v.now : Date.now())));

const overskrift = (tekst, stor = true) => {
  const l = tekst.length;
  const rem = stor ? (l < 45 ? 4.25 : l < 75 ? 3.5 : l < 110 ? 2.9 : 2.5) : (l < 60 ? 2.75 : l < 110 ? 2.25 : 2);
  return h("h1", { style: `--h:${rem}rem` }, tekst);
};

// Stillingen nederst ved facit: alle spillere med gevinst og samlede point
function stilling() {
  const el = h("ol", { class: "stilling" });
  let sidst = "";
  return {
    el,
    update(v) {
      const raekker = placering(v).map((p) => ({ p, r: v.reveal.results[p.pid] }));
      const nu = JSON.stringify(raekker);
      if (nu === sidst) return;
      sidst = nu;
      el.dataset.antal = raekker.length;
      el.style.setProperty("--kol", raekker.length > 5 ? Math.ceil(raekker.length / 2) : Math.max(raekker.length, 3));
      el.replaceChildren(...raekker.map(({ p, r }) => h("li", { style: farve(p) },
        h("span", { class: "navn" }, h("b", {}, p.rank), h("span", {}, p.name)),
        h("span", { class: "tal" },
          h("span", { class: !r?.points ? "svag" : r.points < 0 ? "koral" : "mint" },
            !r ? "" : r.value === null && !r.points ? "intet svar" : plus(r.points)),
          h("strong", {}, tal(p.total))))));
    },
  };
}

// Skalaen til "tættest på": giver et sted i procent
const paaSkala = (q, n) => ((n - q.min) / (q.max - q.min)) * 100;

// ---------- Faserne ----------
// Hver funktion bygger fasens indhold på stage og kan give { update(v), tick() } tilbage.
const FASER = {
  lobby(v) {
    scene.setMode({ taarn: true, fyr: "rolig" });
    const side = new URL(".", location.href).href;
    const adresse = side.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const lokal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const liste = h("ul", { class: "spillere" });
    const status = h("p", { class: "hvem" });
    const start = h("button", { class: "knap", type: "button", onclick: naeste }, "Start spillet");
    const master = h("aside", { class: "master" },
      h("p", {}, "Kun til quizmasteren"),
      h("div", {}, qrKode(`${side}master.html?kode=${code}&key=${key}`),
        h("button", { class: "lille", type: "button", onclick: () => (masterSet = true, master.hidden = true) }, "Skjul")));
    stage.append(
      h("h1", { style: "--h:4rem" }, "Nytårsquiz 2026"),
      lokal && h("p", { class: "advarsel" }, "Siden kører lokalt på pc'en, så mobiler kan ikke nå den. Åbn den fra GitHub Pages, når I skal spille."),
      h("div", { class: "deltag" },
        qrKode(`${side}index.html?kode=${code}`),
        h("div", {},
          h("p", {}, "Scan med mobilen, eller gå til"),
          h("p", { class: "adresse", style: `--a:${Math.max(1.5, Math.min(2.25, 33 / (adresse.length * 0.6)))}rem` }, adresse),
          h("p", {}, "Kode"),
          h("p", { class: "kode" }, code))),
      h("div", { class: "klar" }, h("div", {}, status, start), liste),
      master);
    return {
      update(v) {
        master.hidden = masterSet;
        start.hidden = !v.players.length;
        setText(status, v.players.length ? `${antal(v.players.length, "spiller", "spillere")} er med` : "Venter på den første spiller");
        const nu = JSON.stringify(v.players);
        if (liste.dataset.nu === nu) return;
        liste.dataset.nu = nu;
        const kendte = new Set([...liste.children].map((li) => li.dataset.pid));
        liste.replaceChildren(...v.players.map((p) => h("li", { "data-pid": p.pid, class: (kendte.has(p.pid) ? "" : "ny ") + (p.connected ? "" : "vaek") }, brik(p))));
      },
    };
  },

  bet(v) {
    scene.setMode({ taarn: true, fyr: "rolig" });
    const tid = tidLinje("satset");
    const liste = h("ul", { class: "spillere" });
    stage.append(topLinje(v),
      h("div", { class: "midt" }, h("p", { class: "gul stor" }, "Væddemål. Kategorien er"), overskrift(v.question.category), tid.el,
        h("p", { class: "stor" }, "Sats på mobilen, før I ser spørgsmålet")),
      liste);
    return {
      update(v) {
        tid.update(v);
        liste.replaceChildren(...v.players.map((p) => h("li", { class: p.answered ? "" : "mangler" }, brik(p, p.answered && ikon(FLUEBEN)))));
      },
      tick: tid.tick,
    };
  },

  question(v) {
    const q = v.question;
    scene.setMode({ taarn: true, fyr: "rolig" });
    const tid = tidLinje("svaret");
    const lille = q.type === "tidslinje" || q.type === "kort";
    stage.append(topLinje(v));
    const hoved = h("div", { class: "midt" }, overskrift(q.text, !lille), tid.el);
    stage.append(hoved);
    if (q.options) stage.append(svarFelter(q));
    if (q.type === "tidslinje") stage.append(h("ul", { class: "kort-raekke" }, q.items.map((label) => h("li", {}, label))));
    if (q.type === "taet") {
      stage.append(h("div", { class: "skala-boks" }, h("div", { class: "skala" }, h("span", { class: "spoerg" }, "?")),
        h("p", { class: "ender" }, h("span", {}, vaerdi(q.min, q.unit)), h("span", {}, vaerdi(q.max, q.unit)))));
    }
    if (q.type === "kort") stage.append(h("div", { class: "kortet" }, createMap({ map: q.map }).el));
    return { update: tid.update, tick: tid.tick };
  },

  reveal(v) {
    const q = v.question;
    const r = v.reveal;
    const taarn = q.type !== "kort" && q.type !== "tidslinje"; // de to fylder hele bredden
    scene.setMode({ taarn, fyr: "staerk" });
    scene.salut(4);
    setTimeout(() => fase?.key === noegle(v) && scene.setMode({ taarn, fyr: "rolig" }), 7000);
    lyd.facit();
    const point = stilling();
    const boks = h("div", { class: "facit facit-" + q.type });
    stage.append(topLinje(v), overskrift(q.text, false), boks);
    // Mange spillere: listen over de tætteste viser gevinsten, så der er plads uden stillingen
    const trangt = v.players.length > 5 && (q.type === "taet" || q.type === "kort");
    if (!trangt) stage.append(point.el);
    const gevinst = (x) => trangt && h("em", { class: x.points ? "mint" : "svag" }, plus(x.points));

    const svar = v.players.map((p) => ({ p, ...r.results[p.pid] })).filter((x) => x.value != null);
    const efterAfstand = [...svar].sort((a, b) => a.distance - b.distance);

    if (q.options) boks.append(svarFelter(q, (i) => ({
      rigtig: i === r.correct,
      hvem: svar.filter((x) => x.value === i).map((x) => brik(x.p, x.bet != null && tal(x.bet))),
    })));

    if (q.type === "tidslinje") {
      boks.append(h("ol", { class: "linje" }, r.correct.map((vist, plads) => h("li", {},
        h("strong", {}, r.whens[vist]), h("span", {}, q.items[vist]),
        // Prikker for dem, der havde den på rigtig plads (samme tidspunkt tæller også)
        h("span", { class: "prikker" }, svar.filter((x) => r.whens[x.value[plads]] === r.whens[vist]).map((x) => prik(x.p)))))),
      h("p", { class: "note" }, "Prikkerne viser, hvem der havde den på rette plads"));
    }

    if (q.type === "taet") {
      // Nåle, der står tæt, stables opad
      const optaget = [];
      const naale = [...svar].sort((a, b) => a.value - b.value).map((x) => {
        const pct = paaSkala(q, x.value);
        let lag = 0;
        while (optaget.some((o) => o.lag === lag && Math.abs(o.pct - pct) < 6)) lag++;
        optaget.push({ lag, pct });
        return h("span", { class: "naal", style: `left:${pct}%;--lag:${lag};z-index:${9 - lag}` }, prik(x.p));
      });
      const top = Math.max(0, ...optaget.map((o) => o.lag + 1));
      boks.append(h("p", { class: "svaret" }, vaerdi(r.correct, q.unit)),
        h("div", { class: "skala-boks", style: `--top:${top}` },
          h("div", { class: "skala" }, naale, h("span", { class: "facit-streg", style: `left:${paaSkala(q, r.correct)}%` })),
          h("p", { class: "ender" }, h("span", {}, vaerdi(q.min, q.unit)), h("span", {}, vaerdi(q.max, q.unit)))),
        h("ol", { class: "taettest", "data-antal": efterAfstand.length }, efterAfstand.map((x) => h("li", {}, prik(x.p), h("span", {}, x.p.name), h("strong", {}, kortVaerdi(x.value, q.unit)), gevinst(x)))));
    }

    if (q.type === "kort") {
      boks.append(
        h("div", { class: "kortet" }, createMap({ map: q.map, pins: [
          ...svar.map((x) => ({ ...x.value, color: x.p.color, label: x.p.name })),
          { ...r.correct, label: r.label, big: true },
        ] }).el),
        h("div", { class: "afstande" }, h("p", { class: "gul stor" }, r.label),
          h("ol", { class: "taettest" }, efterAfstand.map((x) => h("li", { style: farve(x.p) }, h("span", {}, x.p.name), h("strong", {}, km(x.distance)), gevinst(x))))));
    }
    const dobbelt = v.players.filter((p) => r.results[p.pid]?.double);
    if (dobbelt.length) {
      stage.append(h("p", { class: "dobbelt" }, h("strong", {}, "Dobbelt eller fri: "),
        dobbelt.map((p) => `${p.name} ${r.results[p.pid].double === "free" ? "slipper" : "drikker dobbelt"}`).join(", ")));
    }
    if (r.bomb) {
      setTimeout(() => {
        if (fase?.key !== noegle(v)) return;
        const ramte = v.players.filter((p) => r.results[p.pid]?.bombHit);
        lyd.bombe();
        stage.classList.add("ryst");
        // Samlet pr. handicap, så teksten kun står én gang
        const slags = [...new Set(ramte.map((p) => r.results[p.pid].bombText))];
        boks.replaceWith(h("section", { class: "bombe" },
          h("h2", {}, ikon(BOMBE, "bombe-ikon"), ramte.length ? "Det var et bombespørgsmål" : "Bomben ramte ingen"),
          ramte.length
            ? h("ul", { "data-antal": slags.length }, slags.map((s) => h("li", {}, h("p", {}, s),
              h("div", {}, ramte.filter((p) => r.results[p.pid].bombText === s).map((p) => brik(p))))))
            : h("p", { class: "stor" }, "Alle svarede rigtigt og slipper")));
        tilpas();
      }, BOMBE_EFTER);
    }
    return { update: point.update };
  },

  wheel(v) {
    scene.setMode({ taarn: false, fyr: "ingen" });
    const titel = h("h1");
    const under = h("p", { class: "stor" + (v.wheel.entries.some((e) => e.streak) ? " gul" : "") });
    const master = h("p", { class: "master-drikker", hidden: true });
    const nedad = v.wheel.entries.some((e) => e.streak);
    const n = v.wheel.entries.length;
    const felter = v.wheel.entries.map((e, i) => {
      const p = spiller(v, e.pid);
      const hjul = createWheel(e.slices, { size: "var(--hjul)", labels: false });
      const tekst = h("div", { class: "resultat" });
      const skjold = h("span", { class: "har-skjold", hidden: true }, "Skjold");
      const el = h("li", {}, h("h2", { style: farve(p) }, `${i + 1}. ${p.name}`), hjul.el, skjold, tekst);
      return { pid: e.pid, skjold, respin: e.respin, hjul, tekst, el, vist: "", lyd: e.spunAt };
    });
    stage.append(h("div", { class: "hjul-top" }, h("div", {}, titel, under), master),
      h("ul", { class: "hjulene", "data-antal": n, style: `--kol:${n > 5 ? Math.ceil(n / 2) : n}` }, felter.map((f) => f.el)),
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
        f.vist = noegle;
        f.el.classList.toggle("landet", landet);
        f.tekst.replaceChildren(...(landet ? resultat(e) : [h("p", { class: "svag" }, e.spunAt ? "Drejer" : "Ikke drejet endnu")]));
        tilpas();
      }
      const w = view.wheel;
      setText(titel, w.done && !mangler ? "Straffehjulet har talt" : mangler ? "Drej hjulet på mobilen" : "Straffehjulet");
      setText(under, nedad ? WINNER_LINE : mangler || w.done ? "Jo bedre du har klaret dig, jo flere grønne felter" : "Der mangler stadig et valg");
      const ramt = view.hits.filter((x) => x.pid === "master" && nu >= x.at);
      const shots = ramt.filter((x) => x.kind === "giveShot").length;
      const taarer = ramt.length - shots;
      master.hidden = !ramt.length;
      setText(master, "Quizmasteren: " + [taarer && antal(taarer, "tår", "tårer"), shots && antal(shots, "shot", "shots")].filter(Boolean).join(" og "));
      raab(nu);
    }

    // Store øjeblikke fylder hele skærmen, ét ad gangen
    const raabt = new Set();
    let raabTil = 0;
    function raab(nu) {
      if (nu < raabTil) return;
      const x = view.hits.find((x) => nu >= x.at && nu < x.at + 15000 && !raabt.has(x.id) && !x.blocked && stort(x));
      if (!x) return;
      // En fællesskål er én straf til hver, men skal kun råbes én gang
      view.hits.forEach((y) => (y.id === x.id || (x.from === "skaal" && y.from === "skaal" && y.at === x.at)) && raabt.add(y.id));
      const hvem = x.pid === "master" ? "quizmasteren" : spiller(view, x.pid)?.name;
      const boks = h("div", { class: `raab raab-${x.from === "skaal" ? "skaal" : x.kind}` },
        h("p", {}, x.from === "skaal" ? "Fællesskål!" : x.kind === "bong" ? "Ølbong!" : "Shot!"),
        h("p", {}, x.from === "skaal" ? "Alle hæver glasset" : `Til ${hvem}`));
      document.body.append(boks); // uden for stage, så resten af skærmen ikke bliver målt om
      setTimeout(() => boks.remove(), 2500);
      raabTil = nu + 2600;
      x.from === "skaal" ? lyd.facit() : lyd.bombe();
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
      if (kind === "again") return skriv("Drej igen", "Får et dårligere hjul");
      if (kind === "skaal") return skriv("Fællesskål", text);
      if (kind === "double") return skriv("Dobbelt eller fri", "Afgøres på næste spørgsmål");
      if (kind === "masterDecides") return status === "done" ? skriv("Quizmasteren valgte", text) : skriv(null, "Quizmasteren vælger");
      if (kind === "masterDrinks") return skriv(null, "Quizmasteren drikker");
      return skriv(null, text);
    }

    return {
      update(v) {
        for (const f of felter) {
          const e = v.wheel.entries.find((x) => x.pid === f.pid);
          if (!e) continue;
          if (e.respin !== f.respin) { // "Drej igen": skift til det nye hjul
            f.respin = e.respin;
            const nyt = createWheel(e.slices, { size: "var(--hjul)", labels: false });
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

  final(v) {
    scene.setMode({ taarn: true, fyr: "finale" });
    scene.salut(8);
    lyd.finale();
    const alle = placering(v);
    const vindere = alle.filter((p) => p.rank === 1);
    const top = alle.slice(0, 3);
    const trin = [1, 0, 2].filter((i) => top[i]).map((i) => {
      const p = top[i];
      return h("li", { class: "plads" + p.rank, style: farve(p) },
        h("p", {}, h("strong", {}, p.name), h("span", {}, `${tal(p.total)} point`)), h("div", {}, p.rank));
    });
    stage.append(
      h("h1", { style: "--h:3.75rem" }, vindere.length > 1 ? "Delt førsteplads" : `${vindere[0].name} vinder`),
      h("ol", { class: "podie" }, trin),
      alle.length > 3 && h("ol", { class: "resten" }, alle.slice(3).map((p) => h("li", { style: farve(p) },
        h("b", {}, p.rank), h("span", {}, p.name), h("strong", {}, tal(p.total))))));
    return {};
  },
};

// De fire svarfelter. facit(i) giver { rigtig, hvem } når svaret skal vises
function svarFelter(q, facit) {
  return h("ul", { class: "svar" + (facit ? " vist" : "") }, q.options.map((tekst, i) => {
    const f = facit?.(i);
    return h("li", { class: `s${i}` + (f ? (f.rigtig ? " rigtig" : " forkert") : "") },
      h("div", {}, ikon(SYMBOLER[i % 4]), h("span", {}, tekst), f?.rigtig && ikon(FLUEBEN, "ikon flueben")),
      f && f.hvem.length > 0 && h("p", { class: "hvem-svarede" }, f.hvem));
  }));
}

// ---------- Tegning ----------
// Skærmen bygges kun om, når nøglen skifter. Ellers opdateres de små dele.
function noegle(v) {
  const pids = v.players.map((p) => p.pid).join();
  if (v.phase === "reveal" || v.phase === "wheel") return `${v.phase} ${v.qNo} ${pids}`;
  if (v.phase === "final") return "final " + v.players.map((p) => p.pid + p.total).join();
  return `${v.phase} ${v.qNo}`;
}

function tegn() {
  view = { ...engine.viewFor("screen"), code };
  const k = noegle(view);
  if (fase?.key !== k) {
    stage.replaceChildren();
    stage.className = "fase-" + view.phase + (view.question ? " type-" + view.question.type : "");
    fase = { key: k };
    Object.assign(fase, FASER[view.phase](view));
  }
  fase.update?.(view);
  visPause();
  visNet();
  tik();
  tilpas();
}

// Er der for meget tekst, gøres skriften trinvist mindre, til alt kan være der
function tilpas() {
  let k = 1;
  stage.style.setProperty("--k", k);
  while (k > 0.6 && !passer()) stage.style.setProperty("--k", (k -= 0.05));
}
function passer() {
  const bund = stage.clientHeight - parseFloat(getComputedStyle(stage).paddingBottom) + 1;
  if (stage.scrollHeight > stage.clientHeight + 1) return false;
  if ([...stage.children].some((el) => el.getBoundingClientRect().bottom > bund)) return false;
  // Midterfeltet ved facit må heller ikke løbe over i det, der står over og under
  const boks = stage.querySelector(".facit, .bombe");
  if (!boks) return true;
  const ramme = boks.getBoundingClientRect();
  return [...boks.children].every((el) => {
    const r = el.getBoundingClientRect();
    return r.top >= ramme.top - 1 && r.bottom <= ramme.bottom + 1;
  });
}
addEventListener("resize", tilpas);
document.fonts?.ready.then(() => fase && tilpas());

let sidsteSek = null;
function tik() {
  if (!view) return;
  fase?.tick?.();
  const r = rest(view);
  scene.setClock(view.duration ? r / view.duration : 0);
  const s = Math.ceil(r / 1000);
  if (s !== sidsteSek && view.duration && !view.paused && s > 0 && s <= 5) lyd.tik(s === 1);
  sidsteSek = s;
}

function visPause() {
  const o = $("overlay");
  if (o.hidden === !view.paused) return;
  o.hidden = !view.paused;
  o.replaceChildren(h("h1", {}, "Pause"), h("p", {}, "Quizmasteren sætter spillet i gang igen"));
}

// ---------- Forbindelsen: vises kun, når noget er galt ----------
let netFejl = "";
let netTimer = 0;
function netStatus(status) {
  clearTimeout(netTimer);
  if (status === "klar") netFejl = "";
  else if (status === "kode-optaget") {
    // Koden bruges af en anden. Er ingen kommet med endnu, tager vi bare en ny
    if (view?.phase === "lobby" && !view.players.length) return nytSpil();
    netFejl = "Koden er optaget. Luk andre faner med spillet, og genindlæs siden";
  } else {
    // Vent lidt, så korte udfald ikke vises
    netTimer = setTimeout(() => {
      netFejl = status === "fejl" ? "Ingen forbindelse. Tjek pc'ens internet" : "Forbindelsen er afbrudt. Prøver igen";
      visNet();
    }, 3000);
    return;
  }
  visNet();
}
function visNet() {
  const vaek = view && !["lobby", "final"].includes(view.phase) ? view.players.filter((p) => !p.connected).map((p) => p.name) : [];
  const tekst = netFejl || (vaek.length ? "Ikke forbundet: " + vaek.join(", ") : "");
  $("net").hidden = !tekst;
  setText($("net"), tekst);
}

// ---------- Spillets gang ----------
const FRA_SPILLER = new Set(["join", "connected", "drink", "answer", "bet", "spin", "target", "shield"]);
const FRA_MASTER = new Set(["next", "pause", "resume", "adjust", "kick", "decide", "reset"]);

function handling(action, isMaster) {
  if (action.type === "hello") {
    if (isMaster) masterSet = true; // quizmasteren er på, så hans QR-kode kan skjules
    return aendret(false);
  }
  if ((isMaster ? FRA_MASTER : FRA_SPILLER).has(action.type) && engine.dispatch(action)) aendret();
}

// Kaldes efter hver ændring: tegn, send til mobilerne og gem
function aendret(gem = true) {
  tegn();
  host?.broadcast((rolle, pid) => ({ ...engine.viewFor(rolle, pid), code }));
  if (gem && !demo) {
    try { localStorage.setItem(GEM, JSON.stringify({ code, key, state: engine.serialize() })); } catch { /* fuldt eller slået fra */ }
  }
}

function naeste() {
  if (engine?.dispatch({ type: "next" })) aendret();
}

function begynd(nyCode, nyKey, saved) {
  code = nyCode;
  key = nyKey;
  masterSet = false;
  engine = createEngine({ questions: QUESTIONS, saved });
  fase = null;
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

// Spørg, om et gemt spil skal fortsætte
function gemtSpil() {
  try {
    const g = JSON.parse(localStorage.getItem(GEM));
    if (!g?.code || !g.key || !g.state) return false;
    const v = createEngine({ questions: QUESTIONS, saved: g.state }).viewFor("screen");
    if (v.phase === "lobby" && !v.players.length) return false;
    stage.className = "besked";
    stage.append(h("h1", {}, "Der er et spil i gang"),
      h("p", {}, `${v.phase === "lobby" ? "Ikke startet endnu" : `Spørgsmål ${v.qNo} af ${v.qTotal}`}, ${antal(v.players.length, "spiller", "spillere")}`),
      h("div", {},
        h("button", { class: "knap", type: "button", onclick: () => begynd(g.code, g.key, g.state) }, "Fortsæt spillet"),
        h("button", { class: "knap stille", type: "button", onclick: nytSpil }, "Nyt spil")));
    return true;
  } catch { return false; }
}

// ---------- Knapper og tastatur ----------
const fuldSkaerm = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
const lydKnap = h("button", { type: "button", onclick: skiftLyd });
const fuldKnap = h("button", { type: "button", onclick: fuldSkaerm }, ikon(FULD), "Fuld skærm");
function skiftLyd() {
  lyd.til = !lyd.til;
  visLyd();
}
function visLyd() {
  lydKnap.replaceChildren(ikon(lyd.til ? LYD_TIL : LYD_FRA), lyd.til ? "Lyd til" : "Lyd fra");
  lydKnap.setAttribute("aria-pressed", lyd.til);
}
visLyd();
$("tools").append(lydKnap, fuldKnap);
// En klikket knap må ikke beholde fokus, for så ville mellemrum trykke på den igen
$("tools").addEventListener("click", () => document.activeElement?.blur());
document.addEventListener("fullscreenchange", () => (fuldKnap.hidden = !!document.fullscreenElement));

addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === "f") fuldSkaerm();
  else if (k === "m") skiftLyd();
  else if (!engine) return;
  else if (k === "arrowright" || (k === " " && e.target.tagName !== "BUTTON")) naeste();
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
// ?demo&fase=N springer N gange frem. &spillere=2..8 vælger antal.
function startDemo() {
  const n = Math.max(1, Math.min(8, Number(params.get("spillere")) || 5));
  const pids = Array.from({ length: n }, (_, i) => "demo" + (i + 1));
  const en = (liste) => liste[Math.floor(Math.random() * liste.length)];
  begynd("1234", "demo", null);
  pids.forEach((pid, i) => engine.dispatch({ type: "join", pid, name: "Spiller " + (i + 1), drink: 1 + (i % 2) }));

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

  for (let i = 0; i < (Number(params.get("fase")) || 0); i++) {
    const foer = noegle(engine.viewFor("screen"));
    if (foer.startsWith("bet") || foer.startsWith("question")) pids.forEach(robot); // lukker selv, når alle har svaret
    if (noegle(engine.viewFor("screen")) === foer) engine.dispatch({ type: "next" });
  }
  aendret();
  setInterval(() => { if (Math.random() < 0.12 && !view.paused && robot(en(pids))) aendret(); }, 100);
  window.quizDemo = { engine, tegn: aendret }; // til test i konsollen
}

// ---------- Opstart ----------
setInterval(() => { if (engine?.tick()) aendret(); }, 200);
setInterval(() => engine && tik(), 100);
if (demo) startDemo();
else if (!gemtSpil()) nytSpil();
