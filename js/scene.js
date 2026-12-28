// Baggrunden på storskærmen: nattehimmel, skyline, Rådhusuret og fyrværkeri.
// Alt måles i "enheder", hvor skærmen er 1280 x 720 (1 enhed = 1/16 rem), med nederste højre hjørne som fast punkt.

const FARVER = ["#ff7d6b", "#8fe3c8", "#ffe08a", "#fdf6e6"];

const TEGNING = `
<svg class="skyline" viewBox="0 0 1280 720">
  <path fill="#0a2029" d="M-1600 720V600H-1500V570H-1410V620H-1300V590H-1210L-1180 555L-1150 590V615H-1010V575H-920V620H-800V595H-700V560H-620V615H-500V585H-410L-380 550L-350 585V620H-240V600H-130V575H-60V610H70V580H130V620H190V560L215 535L240 560V610H330V585H410V625H500V590H560L590 555L620 590V620H700V600H790V570H850V615H930V600H1140V570H1200V610H1280V585H1400V720Z"/>
</svg>
<svg class="taarn" viewBox="0 0 1280 720">
  <path d="M940 720V470H1130V720Z" fill="#7d3b33"/>
  <path d="M985 470V190H1085V470Z" fill="#8f463b"/><path d="M1060 470V190H1085V470Z" fill="#6d3029"/>
  <path d="M975 190L1035 60L1095 190Z" fill="#3f7f74"/><path d="M1035 60L1095 190H1055Z" fill="#2f6259"/>
  <path d="M1035 60V24" stroke="#ffe08a" stroke-width="4"/><circle cx="1035" cy="24" r="6" fill="#ffe08a"/>
  <path d="M1005 360H1020V400H1005ZM1050 360H1065V400H1050ZM965 500H985V540H965ZM1085 500H1105V540H1085Z" fill="#ffe08a"/>
  <circle cx="1035" cy="262" r="66" fill="#2b1512"/>
  <circle class="ur-ring" cx="1035" cy="262" r="60.5" pathLength="100" fill="none" stroke="#ffe08a" stroke-width="7"
    stroke-dasharray="100" transform="rotate(-90 1035 262)"/>
  <circle cx="1035" cy="262" r="55" fill="#fdf6e6"/>
  <path d="M1035 213V221M1035 303V311M986 262H994M1076 262H1084" stroke="#2b1512" stroke-width="4"/>
  <g class="viser lille"><path d="M1035 262V234" stroke="#2b1512" stroke-width="7" stroke-linecap="round"/></g>
  <g class="viser stor"><path d="M1035 262V219" stroke="#2b1512" stroke-width="5" stroke-linecap="round"/></g>
  <circle cx="1035" cy="262" r="6" fill="#ff7d6b"/>
</svg>`;

export function createScene(root) {
  root.innerHTML = `<canvas></canvas>${TEGNING}`;
  const canvas = root.querySelector("canvas");
  const g = canvas.getContext("2d");
  const ring = root.querySelector(".ur-ring");
  const lille = root.querySelector(".lille");
  const stor = root.querySelector(".stor");
  const rolig = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Uret ----------
  // rest: hvor stor en del af tiden der er tilbage (1 = lige startet, 0 = klokken er tolv)
  function setClock(rest) {
    const r = Math.max(0, Math.min(1, rest ?? 0));
    stor.style.transform = `rotate(${-360 * r}deg)`;
    lille.style.transform = `rotate(${-30 * r}deg)`;
    ring.style.strokeDashoffset = 100 - 100 * r;
    ring.style.opacity = r > 0 ? 1 : 0;
    ring.style.stroke = r < 0.25 ? "#ff9484" : "#ffe08a";
  }

  // ---------- Fyrværkeri ----------
  // styrke: rolig (få, kun ved tårnet), staerk (flere ved tårnet), finale (hele himlen)
  const STYRKER = {
    rolig: { hvert: 2600, felter: [[900, 965, 90, 330], [1130, 1245, 90, 380]], str: [0.5, 1] },
    staerk: { hvert: 650, felter: [[905, 975, 70, 400], [1110, 1245, 90, 420]], str: [0.6, 1.25] },
    finale: { hvert: 380, felter: [[60, 1240, 50, 330]], str: [0.6, 1.5] },
    ingen: { hvert: Infinity, felter: [], str: [1, 1] },
  };
  let styrke = STYRKER.rolig;
  let skud = [];
  let naeste = 0;
  let sidst = 0;
  let enhed = 1;

  const mellem = (a, b) => a + Math.random() * (b - a);

  function skyd() {
    const f = styrke.felter[Math.floor(Math.random() * styrke.felter.length)];
    if (!f || skud.length > 14) return;
    skud.push({
      x: mellem(f[0], f[1]), y: mellem(f[2], f[3]), str: mellem(...styrke.str),
      farve: FARVER[Math.floor(Math.random() * FARVER.length)],
      drej: mellem(0, 0.8), start: performance.now(), liv: mellem(1500, 2300),
    });
  }

  function resize() {
    enhed = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    if (rolig) stille();
  }

  // Ét skud i designets stil: 8 streger og 16 prikkede stråler, der vokser ud og falmer
  function tegn(s, t) {
    const ud = 1 - Math.pow(1 - t, 3);
    const inde = ud * 88 * Math.max(0.25, t);
    const yde = 22 + ud * 66;
    g.save();
    g.translate(innerWidth - (1280 - s.x) * enhed, innerHeight - (720 - s.y - t * t * 14) * enhed);
    g.rotate(s.drej);
    g.scale(s.str * enhed, s.str * enhed);
    g.globalAlpha = Math.min(1, (1 - t) * 1.8);
    g.strokeStyle = s.farve;
    g.lineCap = "round";
    g.lineWidth = 4;
    g.setLineDash([]);
    g.beginPath();
    for (let i = 0; i < 8; i++) straale((i * Math.PI) / 4, inde, yde);
    g.stroke();
    g.lineWidth = 3;
    g.setLineDash([2, 12]);
    g.beginPath();
    for (let i = 0; i < 16; i++) straale(((i + 0.5) * Math.PI) / 8, inde, yde + 7);
    g.stroke();
    g.restore();
  }
  function straale(v, a, b) {
    g.moveTo(Math.cos(v) * a, Math.sin(v) * a);
    g.lineTo(Math.cos(v) * b, Math.sin(v) * b);
  }

  // Uden bevægelse: tre stille skud som i designet
  function stille() {
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (styrke === STYRKER.ingen) return;
    [[930, 130, 0.8, 0], [1195, 190, 1.1, 1], [925, 330, 0.5, 2]].forEach(([x, y, str, f]) =>
      tegn({ x, y, str, farve: FARVER[f], drej: 0 }, 0.38));
  }

  // Cirka 30 billeder i sekundet er rigeligt og skåner pc'en
  function loop(nu) {
    requestAnimationFrame(loop);
    if (nu - sidst < 30) return;
    sidst = nu;
    if (nu > naeste) {
      skyd();
      naeste = nu + styrke.hvert * mellem(0.6, 1.4);
    }
    if (!skud.length) return;
    g.clearRect(0, 0, canvas.width, canvas.height);
    skud = skud.filter((s) => nu - s.start < s.liv);
    for (const s of skud) tegn(s, Math.max(0, (nu - s.start) / s.liv));
  }

  addEventListener("resize", resize);
  resize();
  setClock(0);
  if (!rolig) requestAnimationFrame(loop);

  return {
    setClock,
    // taarn: om Rådhustårnet er fremme. fyr: navnet på en styrke
    setMode({ taarn = true, fyr = "rolig" }) {
      root.classList.toggle("uden-taarn", !taarn);
      root.classList.toggle("aften", fyr === "ingen"); // hjulrunden: ensfarvet himmel og lys skyline
      const ny = STYRKER[fyr] || STYRKER.rolig;
      if (ny !== styrke) naeste = 0;
      styrke = ny;
      if (rolig) stille();
    },
    salut(antal) {
      if (rolig) return;
      for (let i = 0; i < antal; i++) setTimeout(skyd, i * 130);
    },
  };
}
