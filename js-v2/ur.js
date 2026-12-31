// Rådhusuret: spillets fælles ur. Tegnet efter uret på Københavns Rådhustårn:
// mørkt glas med sprosser, lange romertal i guld mellem to ringe, spyd mellem tallene, en sol i midten,
// takket guldkant og irgrøn kobber yderst.
//
//   createUr({ romertal: true }) → { el, vis(andel, tekst), taend(farve) }
//     andel: hvor meget tid der er tilbage, 1..0. Den tændte del af glasset slukker, mens viseren går mod XII.
//     tekst: står i midten, fx sekunder. Udelades den, ændres teksten ikke.
//   urKant() → SVG-tekst med kun kobber- og guldkanten (viewBox -100 -100 200 200), fx til en ramme om kortet.
//
// Farverne kommer fra css/base.css. Størrelsen bestemmes af CSS: el er et kvadratisk <svg class="ur">.
const NS = "http://www.w3.org/2000/svg";
const ROMERTAL = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
let antal = 0; // så hvert urs clipPath får sit eget navn

const punkt = (r, grader) => {
  const a = ((grader - 90) * Math.PI) / 180;
  return [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)];
};
const gentag = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");

export function urKant() {
  return `<circle r="100" fill="var(--ir)"/><circle r="98.500" fill="none" stroke="var(--ir-moerk)" stroke-width="1.200"/>
    <circle r="94.500" fill="var(--guld)"/><circle r="92.500" fill="var(--glas)"/>
    ${gentag(72, (i) => { const [x, y] = punkt(91.8, i * 5); return `<circle cx="${x}" cy="${y}" r="3.400" fill="var(${i % 2 ? "--gul" : "--guld"})"/>`; })}
    <circle r="94.500" fill="none" stroke="var(--guld)" stroke-width="3"/>`;
}

export function createUr({ romertal = true } = {}) {
  const id = "ur-glas-" + ++antal;
  const el = document.createElementNS(NS, "svg");
  el.setAttribute("viewBox", "-100 -100 200 200");
  el.setAttribute("class", "ur");
  el.setAttribute("aria-hidden", "true");
  const YDRE = 84.5, INDRE = 50, MIDT = (YDRE + INDRE) / 2;
  el.innerHTML = `${urKant()}
    <clipPath id="${id}"><circle r="88.500"/></clipPath>
    <g clip-path="url(#${id})">
      <path class="ur-lys" fill="var(--ur-lys, var(--blaa))"/>
      <g stroke="#000" stroke-opacity=".42" stroke-width=".9">${gentag(19, (i) => { const k = (i - 9) * 10.5; return `<path d="M${k}-100V100M-100 ${k}H100"/>`; })}</g>
    </g>
    <g fill="none" stroke="var(--gul)"><circle r="${YDRE}" stroke-width="3.200"/><circle r="${INDRE}" stroke-width="2"/></g>
    ${gentag(12, (i) => `<g transform="rotate(${i * 30})">${romertal
      ? `<text class="ur-tal" transform="translate(0 ${-MIDT}) scale(1 1.950)" y="5.700" text-anchor="middle">${ROMERTAL[i]}</text>`
      : `<path d="M-2.200 ${-YDRE}h4.400v${YDRE - INDRE}h-4.400z" fill="var(--gul)"/>`}</g>
      <g transform="rotate(${i * 30 + 15})" fill="var(--guld)"><path d="M-.6 ${-YDRE}h1.200v${YDRE - INDRE}h-1.200z"/><path d="M0 ${-MIDT - 8.500}L2.600 ${-MIDT}L0 ${-MIDT + 8.500}L-2.600 ${-MIDT}Z"/></g>`)}
    <g class="ur-viser"><path d="M-3 0L-2.200-60L-5.500-66L0-90L5.500-66L2.200-60L3 0Z" fill="var(--lys)" stroke="var(--glas)"/></g>
    <g class="ur-sol">${gentag(32, (i) => { const l = i % 2 ? 40 : 46; return `<path transform="rotate(${i * 11.25})" fill="var(${i % 2 ? "--guld" : "--gul"})" d="M-3.600-30Q-.7 ${-l * 0.85} ${i % 2 ? 1.3 : 0} ${-l}Q1.800 ${-l * 0.8} 3.600-30Z"/>`; })}</g>
    <circle r="32.500" fill="var(--nat)" stroke="var(--gul)" stroke-width="1.800"/>
    <text class="ur-midte" text-anchor="middle" y="14"></text>`;
  const lys = el.querySelector(".ur-lys");
  const viser = el.querySelector(".ur-viser");
  const midte = el.querySelector(".ur-midte");
  let foer = null;

  return {
    el,
    vis(andel, tekst) {
      const a = Math.max(0, Math.min(1, andel));
      if (a !== foer) {
        foer = a;
        const grader = 360 * (1 - a);
        viser.setAttribute("transform", `rotate(${grader.toFixed(2)})`);
        const [x, y] = punkt(89, grader);
        lys.setAttribute("d", a <= 0 ? "" : a >= 0.9999 ? "M0-89A89 89 0 1 1-.01-89Z" : `M0 0L${x} ${y}A89 89 0 ${a > 0.5 ? 1 : 0} 1 0-89Z`);
      }
      if (tekst != null && midte.textContent !== String(tekst)) {
        midte.textContent = tekst;
        midte.classList.toggle("lang", String(tekst).length > 2);
      }
    },
  };
}
