// Al lyd i spillet, lavet direkte i browseren med Web Audio (ingen lydfiler). Spilles kun på storskærmen.
// Temaet er en gammel herskabelig nytårsaften: krystalglas, champagne, urværk, rådhusklokker og fyrværkeri.
//
//   const lyd = createLyd();   lyd.start() ved første klik eller tast (browseren kræver det)
//   lyd.til = false            slår lyden fra. lyd.stop() afbryder alt, der spiller nu.
//
// Hver lyd er en metode: tilslut, tik, tak, aaben, svar, tidslut, facit, champagne, haeld, kort, bombe, hjul, land,
// skaal, raket, finale, midnat. Styrken er 0..1. Skru samlet op eller ned med VOLUMEN.
const VOLUMEN = 0.8;
// Lydenes indbyrdes styrke. Skru på én lyd her (1 = som den er)
const STYRKE = { tilslut: 2, tik: 4, tak: 9, svar: 3, champagne: 2, haeld: 3, kort: 4, hjul: 1.8, land: 2 };

export function createLyd(Kontekst = globalThis.AudioContext || globalThis.webkitAudioContext) {
  let ctx = null, ud = null, stoej = null, til = true, sidsteHjul = -9, gange = 1;

  function start() {
    if (!Kontekst) return;
    try {
      if (!ctx) opret(new Kontekst());
      if (ctx.state === "suspended") ctx.resume();
    } catch { /* ingen lyd på denne pc */ }
  }
  function opret(c) {
    ctx = c;
    // En kompressor til sidst, så mange lyde oven i hinanden ikke skratter
    const loft = ctx.createDynamicsCompressor();
    loft.threshold.value = -14; loft.ratio.value = 6; loft.attack.value = 0.002; loft.release.value = 0.2;
    loft.connect(ctx.destination);
    lavUdgang(loft);
    const n = ctx.sampleRate * 2;
    stoej = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = stoej.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    ud.til = loft;
  }
  function lavUdgang(maal) {
    ud = ctx.createGain();
    ud.gain.value = VOLUMEN;
    ud.connect(maal);
    ud.til = maal;
  }
  const klar = () => til && ctx && ctx.state !== "suspended" && ctx.state !== "closed";

  // ---------- Byggeklodser ----------
  // Lydstyrke, der slår an på "anslag" sekunder og dør ud over "laengde"
  function styrke(t, top, anslag, laengde, til2 = ud) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(top * gange, t + anslag);
    g.gain.exponentialRampToValueAtTime(0.0001, t + anslag + laengde);
    g.connect(til2);
    return g;
  }
  function tone(hz, t, laengde, top, { form = "sine", anslag = 0.004, slut = null } = {}) {
    const o = ctx.createOscillator();
    o.type = form;
    o.frequency.setValueAtTime(hz, t);
    if (slut) o.frequency.exponentialRampToValueAtTime(slut, t + anslag + laengde);
    o.connect(styrke(t, top, anslag, laengde));
    o.start(t); o.stop(t + anslag + laengde + 0.05);
  }
  function sus(t, laengde, top, { type = "bandpass", hz = 1000, q = 1, slut = null, anslag = 0.002 } = {}) {
    const s = ctx.createBufferSource();
    s.buffer = stoej; s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(hz, t);
    if (slut) f.frequency.exponentialRampToValueAtTime(slut, t + anslag + laengde);
    s.connect(f).connect(styrke(t, top, anslag, laengde));
    s.start(t, Math.random()); s.stop(t + anslag + laengde + 0.05);
  }
  // Rådhusklokke: en klokkes overtoner er skæve, og de dybe klinger længst
  function klokke(hz, t, top = 0.3, laengde = 3) {
    [[0.5, 0.5, 1], [1, 1, 0.8], [1.19, 0.5, 0.6], [1.5, 0.3, 0.45], [2, 0.45, 0.4], [2.74, 0.2, 0.25], [4.07, 0.12, 0.12]]
      .forEach(([o, s, l]) => tone(hz * o, t, laengde * l, top * s * 0.5));
    sus(t, 0.03, top * 0.25, { hz: hz * 5, q: 0.7 });
  }
  // Krystalglas, der klinker
  function klink(t, top = 0.2, hz = 2100) {
    [[1, 1, 1.1], [1.52, 0.5, 0.7], [2.32, 0.45, 0.5], [3.61, 0.25, 0.25]]
      .forEach(([o, s, l]) => tone(hz * o, t, l, top * s * 0.5, { anslag: 0.001 }));
    sus(t, 0.012, top * 0.5, { type: "highpass", hz: 6000 });
  }
  function brag(t, top = 0.6) {
    tone(95, t, 0.7, top, { slut: 32, anslag: 0.003 });
    sus(t, 0.9, top * 0.8, { type: "lowpass", hz: 1400, slut: 120 });
    for (let i = 0; i < 16; i++) sus(t + 0.25 + Math.random() * 0.9, 0.03, top * 0.14 * Math.random(), { type: "highpass", hz: 3500 + Math.random() * 3000 });
  }
  function prop(t, top = 0.6) {
    tone(420, t, 0.07, top, { slut: 130, anslag: 0.001 });
    sus(t, 0.05, top * 0.7, { hz: 1100, q: 0.8 });
  }
  const brus = (t, laengde, top = 0.09) => sus(t, laengde, top, { type: "highpass", hz: 5200, anslag: 0.08 });
  function hvisl(t, top = 0.09) {
    tone(620, t, 0.75, top, { slut: 2300, anslag: 0.12 });
    sus(t, 0.75, top * 0.6, { hz: 1800, slut: 5000, q: 2, anslag: 0.15 });
  }

  // ---------- Lydene ----------
  const lyde = {
    tilslut(t) { klink(t, 0.3, 1900 + Math.random() * 700); },                     // en gæst er kommet
    tik(t, sidste) {                                                                // lommeursagtigt tik, tydeligere de sidste 5 sekunder
      sus(t, 0.018, sidste ? 0.55 : 0.4, { hz: 2600, q: 3 });
      tone(sidste ? 1250 : 900, t, 0.035, sidste ? 0.3 : 0.2, { anslag: 0.001 });
    },
    tak(t) { sus(t, 0.014, 0.12, { hz: 1700, q: 3 }); },                            // svagt tik i baggrunden
    aaben(t) { klokke(660, t, 0.4, 1.4); klokke(990, t + 0.13, 0.35, 1.6); },       // nu må I svare
    svar(t) { klink(t, 0.13, 2900); },                                              // et svar er låst
    tidslut(t) { klokke(196, t, 0.6, 2.2); },
    facit(t) { prop(t, 0.6); brus(t + 0.03, 1.3); [523, 659, 784].forEach((hz, i) => klokke(hz, t + 0.12 + i * 0.1, 0.22, 1.6)); },
    champagne(t) { prop(t); brus(t + 0.03, 1.8, 0.12); },
    haeld(t, laengde = 1.6) {                                                       // glassene fyldes: tonen stiger, som når man skænker
      sus(t, laengde, 0.2, { hz: 420, slut: 1500, q: 5, anslag: 0.12 });
      for (let x = 0.1; x < laengde; x += 0.045 + Math.random() * 0.05) tone(500 + (x / laengde) * 700 + Math.random() * 300, t + x, 0.04, 0.045, { slut: 1500 });
      brus(t + laengde * 0.7, 0.9, 0.06);
    },
    kort(t) { sus(t, 0.09, 0.28, { hz: 2400, slut: 900, q: 0.8, anslag: 0.02 }); }, // et kort vendes
    bombe(t) { brag(t, 0.9); },
    hjul(t) {                                                                       // roulettekuglen klikker og bliver langsommere
      for (let i = 0; i < 30; i++) {
        const x = 3.9 * (i / 30) ** 2.1;
        sus(t + x, 0.02, 0.3, { hz: 3200 - i * 40, q: 4 });
        tone(1500 - i * 14, t + x, 0.03, 0.09, { anslag: 0.001 });
      }
      sus(t, 3.8, 0.05, { hz: 700, slut: 260, q: 1.5, anslag: 0.2 });
    },
    land(t, tone_) { tone_ === "bad" ? klokke(165, t, 0.5, 1.6) : klink(t, 0.35, tone_ === "good" ? 2000 : 1500); },
    skaal(t) { for (let i = 0; i < 9; i++) klink(t + i * 0.07 + Math.random() * 0.05, 0.3, 1500 + Math.random() * 1400); },
    raket(t) { hvisl(t); brag(t + 0.85, 0.5); },
    finale(t) {                                                                     // egen lille klokkefanfare, prop og fyrværkeri
      [392, 523, 659, 784, 659, 784, 1047].forEach((hz, i) => klokke(hz, t + i * 0.24, 0.32, i === 6 ? 4 : 2));
      prop(t + 1.75, 0.6); brus(t + 1.78, 2);
      [2.0, 3.0, 3.9].forEach((x) => { hvisl(t + x, 0.07); brag(t + x + 0.85, 0.45); });
    },
    midnat(t, slag = 12) { for (let i = 0; i < slag; i++) klokke(147, t + i * 1.5, 0.6, 3.5); },
  };

  const api = {
    start,
    get til() { return til; },
    set til(v) { til = v; if (!v) api.stop(); },
    stop() {
      if (!ctx) return;
      const gammel = ud;
      gammel.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => gammel.disconnect(), 300);
      lavUdgang(gammel.til);
    },
    brug: opret, // til test med OfflineAudioContext
  };
  for (const [navn, f] of Object.entries(lyde)) {
    // om: sekunder til lyden skal komme. Fx lyd.skaal({ om: 1 })
    api[navn] = (arg, { om = 0 } = {}) => {
      if (!klar()) return;
      const t = ctx.currentTime + 0.01 + om;
      if (navn === "hjul") { if (ctx.currentTime - sidsteHjul < 1.2) return; sidsteHjul = ctx.currentTime; } // drejer flere samtidig, er én lyd nok
      gange = STYRKE[navn] ?? 1;
      f(t, arg);
    };
  }
  return api;
}
