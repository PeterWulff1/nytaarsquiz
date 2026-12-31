// Baggrunden på storskærmen: fyrværkeri tegnet som graverede guldstreger på den flaskegrønne nat.
// Alt måles i "enheder", hvor scenen er 1280 x 720 (1 enhed = 1/16 rem) og ligger midt på skærmen.
//
//   const scene = createScene(root)
//   scene.vis([{ x, y, r, n, styrke, fast, bag }], { tempo })
//        Hver plads har sit eget fyrværkeri, der vokser ud, står lidt og falmer. Pladserne vælges, så de aldrig
//        rører tekst. n = antal streger. styrke = 0..1. fast = falmer ikke igen. tempo = "rolig" eller "fest".
//   scene.salut()  sender alle pladser op på ny lige nu

const GULD = "#c9a45c";
const CHAMPAGNE = "#e2c78e";
const TEMPO = {
  rolig: { voks: 2200, staa: [7000, 12000], falm: 2600, pause: [900, 3000] },
  fest: { voks: 1100, staa: [900, 2200], falm: 1500, pause: [200, 900] },
};
const mellem = (a, b) => a + Math.random() * (b - a);

export function createScene(root) {
  const canvas = document.createElement("canvas");
  root.replaceChildren(canvas);
  const g = canvas.getContext("2d");
  const rolig = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let tempo = TEMPO.rolig;
  let skud = []; // ét pr. plads
  let billede = 0; // requestAnimationFrame
  let enhed = 1, ox = 0, oy = 0;

  function nyt(plads, start) {
    const n = plads.n ?? 24;
    const drej = plads.fast ? 0 : mellem(0, Math.PI / n);
    return {
      plads, start, n,
      staa: mellem(...tempo.staa), pause: mellem(...tempo.pause), voks: plads.voks ?? tempo.voks,
      // Hver anden streg er kort, og ingen er helt ens, som tegnet i hånden
      straaler: Array.from({ length: n }, (_, i) => {
        const a = (2 * Math.PI * i) / n + drej;
        return { c: Math.cos(a), s: Math.sin(a), l: (i % 2 ? 0.72 : 1) * mellem(0.94, 1), stor: i % 2 === 0 };
      }),
    };
  }

  // u: hvor langt stregerne er nået ud (0..1). a: hvor tydeligt det er (0..1)
  function tegnSkud({ plads: p, straaler }, u, a) {
    const inde = p.r * (p.inde ?? 0.18);
    const fald = p.r * (p.fald ?? 0.16) * u * u;
    const w = p.r > 130 ? 2.4 : p.r > 60 ? 2 : 1.7;
    g.lineWidth = w;
    g.globalAlpha = a * (p.styrke ?? 0.75);
    g.strokeStyle = GULD;
    g.beginPath();
    for (const { c, s, l } of straaler) {
      const L = inde + (p.r * l - inde) * u;
      g.moveTo(p.x + c * inde, p.y + s * inde);
      g.quadraticCurveTo(p.x + c * L * 0.62, p.y + s * L * 0.62, p.x + c * L, p.y + s * L + fald);
    }
    g.stroke();
    g.globalAlpha = Math.min(1, a * (p.styrke ?? 0.75) * 1.3);
    g.fillStyle = CHAMPAGNE;
    g.beginPath();
    for (const { c, s, l, stor } of straaler) {
      const L = inde + (p.r * l - inde) * u;
      const x = p.x + c * L, y = p.y + s * L + fald, r = w * (stor ? 2.1 : 1.4);
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, 7);
    }
    g.fill();
  }

  let ventetid = 0; // setTimeout, når intet bevæger sig
  function tegn() {
    billede = 0;
    clearTimeout(ventetid);
    const nu = performance.now();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(enhed, 0, 0, enhed, ox, oy);
    g.lineCap = "round";
    let naeste = Infinity; // hvornår der sker noget igen
    skud = skud.map((s) => {
      if (rolig) { tegnSkud(s, 1, 1); return s; }
      const t = nu - s.start;
      const falm = s.voks + s.staa;
      if (t < 0) naeste = Math.min(naeste, -t);
      else if (t < s.voks) { tegnSkud(s, 1 - (1 - t / s.voks) ** 3, Math.min(1, t / 250)); naeste = 0; }
      else if (s.plads.fast || t < falm) { tegnSkud(s, 1, 1); if (!s.plads.fast) naeste = Math.min(naeste, falm - t); }
      else if (t < falm + tempo.falm) { tegnSkud(s, 1, 1 - (t - falm) / tempo.falm); naeste = 0; }
      else { naeste = Math.min(naeste, s.pause); return nyt(s.plads, nu + s.pause); }
      return s;
    });
    if (naeste <= 16) billede = requestAnimationFrame(tegn);
    else if (naeste < Infinity) ventetid = setTimeout(startTegn, naeste);
  }
  function startTegn() { billede ||= requestAnimationFrame(tegn); }

  function maal() {
    const skala = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * skala;
    canvas.height = innerHeight * skala;
    enhed = Math.min(innerWidth / 1280, innerHeight / 720);
    ox = ((innerWidth - 1280 * enhed) / 2) * skala;
    oy = ((innerHeight - 720 * enhed) / 2) * skala;
    enhed *= skala;
    startTegn();
  }
  addEventListener("resize", maal);
  maal();

  return {
    vis(pladser, { tempo: navn = "rolig" } = {}) {
      tempo = TEMPO[navn];
      const nu = performance.now();
      const gamle = skud;
      // En plads, der også var der før, fortsætter uforstyrret
      skud = pladser.map((p, i) => {
        const g2 = gamle.find((s) => s.plads.x === p.x && s.plads.y === p.y && s.plads.r === p.r && nu - s.start < s.voks + s.staa);
        return g2 ? { ...g2, plads: p } : nyt(p, nu + (p.om ?? i * (navn === "fest" ? 160 : 350)));
      });
      startTegn();
    },
    salut() {
      const nu = performance.now();
      skud = skud.map((s, i) => nyt(s.plads, nu + i * 130));
      startTegn();
    },
  };
}
