// Stillingen som champagneglas på et dækket bord. Bruges efter hvert facit og i finalen.
//
//   createStilling({ h, gaester, max, kol, bredde }) → { el, glas, haeld({ varighed, forsink, start }), ordn, saet, slut, stop }
//     gaester: [{ pid, navn, fra, til, svar }]. fra/til = point før og nu. svar = element under point (valgfrit)
//     max:     point i et fyldt glas. kol: glas pr. række. bredde: rækkens bredde i rem
//     haeld:   hælder op fra "fra" til "til", mens tallene løber. forsink(i) = ms, før glas nr. i begynder
//     ordn(pids): glassene bytter plads
//   floejte() → et løst glas som SVG, fx til at skåle med
const NS = "http://www.w3.org/2000/svg";
const TOP = 196, BUND = 474; // glassets mål i tegningen
const rolig = matchMedia("(prefers-reduced-motion: reduce)").matches;
let antal = 0;

// Glassets halve bredde i højden y
function halv(y) {
  const t = Math.max(0, Math.min(1, (y - TOP) / (BUND - TOP)));
  const krop = (x) => 38 + 9 * Math.sin(x * Math.PI * 0.9);
  return t < 0.62 ? krop(t) : krop(0.62) * Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.38) ** 2));
}
function skaal(ind) {
  const v = [], h = [];
  for (let i = 0; i <= 40; i++) {
    const y = TOP + ((BUND - ind - TOP) * i) / 40;
    const b = Math.max(0, halv(y) - ind);
    v.push(`${(-b).toFixed(1)} ${y.toFixed(1)}`);
    h.unshift(`${b.toFixed(1)} ${y.toFixed(1)}`);
  }
  return "M" + [...v, ...h].join("L");
}
const YDRE = skaal(0), INDRE = skaal(5) + "Z";
const FOD = `M-4 ${BUND - 2}C-2 ${BUND + 30} -2 560 -5 578C-14 590 -46 592 -46 598H46C46 592 14 590 5 578C2 560 2 ${BUND + 30} 4 ${BUND - 2}Z`;

export function floejte(niveau = 0) {
  const id = "glas-" + ++antal;
  const el = document.createElementNS(NS, "svg");
  el.setAttribute("viewBox", "-50 186 100 414");
  el.setAttribute("class", "floejte");
  el.setAttribute("aria-hidden", "true");
  const bobler = Array.from({ length: 11 }, () => `<circle class="boble" cx="${((Math.random() - 0.5) * 50).toFixed(1)}" cy="${(BUND - 12 - Math.random() * 60).toFixed(1)}" r="${(1.7 + Math.random() * 2).toFixed(1)}" style="--om:-${(Math.random() * 6).toFixed(1)}s;--tid:${(4 + Math.random() * 3).toFixed(1)}s"/>`).join("");
  el.innerHTML = `<clipPath id="${id}"><path d="${INDRE}"/></clipPath><clipPath id="${id}v"><rect x="-50" width="100" height="320"/></clipPath>
    <path d="${YDRE}Z" fill="var(--lys)" opacity=".13"/>
    <g clip-path="url(#${id})"><rect class="vaeske" x="-50" y="0" width="100" height="320" fill="var(--gul)"/>
      <g class="bobler" clip-path="url(#${id}v)"><g class="bobler-ind" fill="var(--lys)">${bobler}</g></g></g>
    <ellipse class="flade" ry="5" fill="var(--lys)"/>
    <path d="${YDRE}" fill="none" stroke="var(--lys)" stroke-width="3"/>
    <ellipse cy="${TOP}" rx="${halv(TOP)}" ry="6" fill="none" stroke="var(--lys)" stroke-width="2.500"/>
    <path d="${FOD}" fill="#d9d3c3" stroke="var(--guld)"/>`;
  const vaeske = el.querySelector(".vaeske"), flade = el.querySelector(".flade");
  const bobleKlip = el.querySelector(`#${id}v rect`);
  el.fyld = (n) => {
    const a = Math.max(0, Math.min(1, n));
    const y = BUND - 8 - (BUND - TOP - 34) * a * 0.97;
    vaeske.setAttribute("transform", `translate(0 ${y.toFixed(1)})`);
    bobleKlip.setAttribute("y", (y + 8).toFixed(1));
    flade.setAttribute("cy", y.toFixed(1));
    flade.setAttribute("rx", Math.max(0, halv(y) - 5).toFixed(1));
    vaeske.style.display = flade.style.display = a > 0.004 ? "" : "none";
  };
  el.fyld(niveau);
  return el;
}

const blid = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const tal = (n) => Math.round(n).toLocaleString("da-DK");

export function createStilling({ h, gaester, max, kol = gaester.length, bredde = 75 }) {
  const raekker = Math.ceil(gaester.length / kol);
  const el = h("div", { class: "floejter" + (raekker > 1 ? " to" : ""), style: `--kol:${kol}` });
  for (let i = 0; i < raekker; i++) el.append(h("div", { class: "bord", style: `--r:${i}` }));
  let top = max;
  const glas = gaester.map((x) => {
    const svg = floejte();
    const g = {
      ...x, svg, nu: x.fra,
      navnEl: h("b", { style: `font-size:${Math.max(1.5, Math.min(kol > 8 || gaester.length > 8 ? 1.5 : 2, (bredde / kol - 0.6) / (x.navn.length * 0.56))).toFixed(2)}rem` }, x.navn), talEl: h("span", { class: "point" }, tal(x.fra)), gevinstEl: h("em", { class: "gevinst" }),
    };
    g.el = h("div", { class: "gaest" }, svg, g.gevinstEl, h("p", {}, g.navnEl, g.talEl), x.svar);
    return g;
  });
  el.append(...glas.map((g) => g.el));

  function vis(g, n) {
    g.nu = n;
    g.svg.fyld(top > 0 ? n / top : 0);
    const t = tal(n);
    if (g.talEl.textContent !== t) g.talEl.textContent = t;
  }
  function ordn(pids) {
    glas.forEach((g) => {
      const i = pids.indexOf(g.pid);
      if (raekker > 1 && g.plads != null && g.plads !== i && !rolig) g.el.animate([{ opacity: 0 }, { opacity: 1 }], 600);
      g.plads = i;
      g.el.style.setProperty("--k", i % kol);
      g.el.style.setProperty("--r", Math.floor(i / kol));
    });
  }
  ordn(gaester.map((x) => x.pid));
  glas.forEach((g) => vis(g, g.fra));

  let billede = 0;
  function stop() { cancelAnimationFrame(billede); billede = 0; }
  // forsink(i) = ms før glas nr. i begynder
  function haeld({ varighed = 1500, forsink = () => 0, start = null } = {}) {
    stop();
    if (rolig) return glas.forEach((g) => vis(g, g.til));
    const t0 = performance.now();
    const fra = glas.map((g) => g.nu);
    const begyndt = new Set();
    (function trin() {
      const t = performance.now() - t0;
      let igang = false;
      glas.forEach((g, i) => {
        const u = Math.max(0, Math.min(1, (t - forsink(i)) / varighed));
        if (u > 0 && !begyndt.has(i)) { begyndt.add(i); start?.(i); }
        if (u > 0) vis(g, fra[i] + (g.til - fra[i]) * blid(u));
        if (u < 1) igang = true;
      });
      billede = igang ? requestAnimationFrame(trin) : 0;
    })();
  }
  return {
    el, glas, haeld, ordn, stop,
    visGevinst(g, tekst, klasse = "") { g.gevinstEl.textContent = tekst; g.gevinstEl.className = "gevinst vis " + klasse; },
    foerer(pids) { glas.forEach((g) => g.el.classList.toggle("foerer", pids.includes(g.pid))); },
    slut() { stop(); glas.forEach((g) => vis(g, g.til)); },
    // Point rettet af quizmasteren: hæld det sidste til eller fra
    saet(nye, nyTop) {
      let aendret = nyTop !== top;
      top = nyTop;
      for (const g of glas) {
        const n = nye.find((x) => x.pid === g.pid);
        if (n && n.til !== g.til) { g.til = n.til; aendret = true; }
      }
      return aendret;
    },
  };
}
