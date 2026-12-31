// Straffehjulet. Bruges både på mobil (stort, med tekst) og storskærm (små, evt. uden tekst).
//
//   wheelSVG(slices, {size, labels})   → SVGElement (kun selve skiven)
//   createWheel(slices, {size, labels}) → { el, spinTo(index, spunAt), set(index) }
//
// slices: [{kind, label, tone, share}]. tone: 'good' | 'neutral' | 'bad'. share = feltets andel (uden share er alle lige store).
// size:   tal (px) eller en CSS-længde, fx '22vw'.
// labels: true = tekst (og ikon på de helt små felter), false = kun ikoner.

export const SPIN_MS = 4000;
const TURNS = 6; // hele omgange før hjulet lander
const EASING = 'cubic-bezier(.16,.62,.22,1)';
const NS = 'http://www.w3.org/2000/svg';
const RADIUS = 145; // felternes yderkant. Udenom ligger den mørke kant med guldnitter
const STUDS = 24;   // nitter i kanten, som pilen klikker imod

function svgEl(name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text != null) node.textContent = text; // altid tekst, aldrig HTML
  return node;
}

const cssSize = (size) => (typeof size === 'number' ? `${size}px` : size);

// Ikoner i en 24x24-boks. Tekst i stedet for et tegn, hvor det er tydeligst.
const ICONS = {
  sip: 'M4 3h11v4h3a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-3v4H4zM15 10v4h3v-4z',
  shot: 'M5 3h14l-2.500 18h-9zM8 6l.7 6h6.600l.7-6z',
  bong: 'M2 2h20l-8 10v6a4 4 0 0 1-8 0h2.500a1.500 1.500 0 0 0 3 0v-6z',
  give: 'M2 9h11V3l9 9-9 9v-6H2z',
  giveShot: 'M5 3h14l-2.500 18h-9zM8 6l.7 6h6.600l.7-6z',
  shield: 'M12 1l9 3.500v6.500c0 6-3.800 10-9 12-5.200-2-9-6-9-12V4.500z',
  steal: 'M1 8c4-2.500 7.500-1.500 11 .5C15.500 6.500 19 5.500 23 8c0 6-2.500 9-6 9-2.300 0-3.800-1-5-3-1.200 2-2.700 3-5 3-3.500 0-6-3-6-9zM5 11.500c2 1.500 3.500 1.500 5 0-1.500-1.700-3.500-1.700-5 0zM14 11.500c1.500 1.500 3 1.500 5 0-1.500-1.700-3.500-1.700-5 0z',
  skaal: 'M1 2h9l-1 7a3.500 3.500 0 0 1-2.500 3v7H9v3H2v-3h2v-7a3.500 3.500 0 0 1-2-3zM14 2h9l-1 7a3.500 3.500 0 0 1-2 3v7h2v3h-7v-3h2.500v-7A3.500 3.500 0 0 1 15 9z',
  again: 'M12 4V0l7 5.500-7 5.500V7a6 6 0 1 0 6 6h3a9 9 0 1 1-9-9z',
  masterDrinks: 'M2 6l5 4 5-7 5 7 5-4-2 14H4z',
};
const SIGNS = { double: 'x2', masterDecides: '?' };

// Et ikon, der er s stort og har midten i (0, y)
function iconEl(kind, y, s) {
  if (SIGNS[kind]) {
    return svgEl('text', { y: y + s * 0.36, 'text-anchor': 'middle', 'font-size': s, class: 'k-slice-text' }, SIGNS[kind]);
  }
  return svgEl('path', {
    d: ICONS[kind] || '', class: 'k-slice-icon', 'fill-rule': 'evenodd',
    transform: `translate(${-s / 2} ${y - s / 2}) scale(${s / 24})`,
  });
}

// Hvert felts midte og bredde i grader. Felt 0 har midten øverst.
function layout(slices) {
  const share = (x) => x.share ?? 1;
  const total = slices.reduce((sum, x) => sum + share(x), 0);
  let start = -180 * share(slices[0]) / total;
  return slices.map((x) => {
    const width = 360 * share(x) / total;
    const mid = start + width / 2;
    start += width;
    return { mid, width };
  });
}

// Cirka-bredde i forhold til skriftstørrelsen (skriften er måske ikke hentet endnu, så vi måler ikke)
const textUnits = (line) => [...line].reduce((sum, c) => sum
  + (/[iljtfrI .,!1-]/.test(c) ? 0.36 : /[mwMWQGOæÆ]/.test(c) ? 0.84 : 0.6), 0);

export function wheelSVG(slices, { size = 340, labels = true } = {}) {
  const svg = svgEl('svg', { viewBox: '-160 -160 320 320', 'aria-hidden': 'true', class: 'k-wheel-svg' });
  svg.style.width = svg.style.height = cssSize(size);
  svg.append(svgEl('circle', { r: 157, class: 'k-wheel-rim' }));

  const places = layout(slices);
  slices.forEach((slice, i) => {
    const half = (places[i].width / 2) * (Math.PI / 180);
    const x = (RADIUS * Math.sin(half)).toFixed(2);
    const y = (-RADIUS * Math.cos(half)).toFixed(2);
    const g = svgEl('g', { transform: `rotate(${places[i].mid})`, 'data-index': i });
    g.append(svgEl('path', {
      d: `M0 0L-${x} ${y}A${RADIUS} ${RADIUS} 0 0 1 ${x} ${y}Z`,
      class: `k-slice k-slice-${slice.tone} k-kind-${slice.kind}`,
    }));
    const room = (r) => 2 * r * Math.sin(half); // feltets bredde ved radius r
    const label = String(slice.label ?? '').replace(/\s+/g, ' ');
    if (labels && (room(110) >= 24 || !ICONS[slice.kind])) {
      // Teksten løber fra midten ud mod kanten
      const fontSize = Math.min(18, 104 / Math.max(1, textUnits(label)), room(105) * 0.72);
      g.append(svgEl('text', {
        transform: 'rotate(-90)', x: 136, y: fontSize * 0.35, 'text-anchor': 'end', 'font-size': fontSize.toFixed(1), class: 'k-slice-text',
      }, label));
    } else {
      const s = Math.min(labels ? 20 : 44, room(112) * 0.8);
      g.append(iconEl(slice.kind, labels ? -122 : -108, s));
    }
    svg.append(g);
  });

  // Kanten: guldring om felterne og små nitter
  svg.append(svgEl('circle', { r: RADIUS, class: 'k-wheel-ring' }));
  for (let i = 0; i < STUDS; i++) {
    svg.append(svgEl('circle', { cy: -151, r: i % 2 ? 1.9 : 2.7, class: 'k-wheel-stud', transform: `rotate(${(i * 360) / STUDS})` }));
  }
  // Solen fra rådhusuret i midten
  for (let i = 0; i < 24; i++) {
    const l = i % 2 ? 23 : 28;
    svg.append(svgEl('path', { d: `M-3.200-15L0-${l}L3.200-15Z`, class: i % 2 ? 'k-wheel-ray k-wheel-ray-2' : 'k-wheel-ray', transform: `rotate(${i * 15})` }));
  }
  svg.append(svgEl('circle', { r: 17, class: 'k-wheel-hub' }));
  return svg;
}

// Hvor langt hjulet er nået (0..1) efter andelen t af tiden. Samme kurve som EASING
function eased(t) {
  const bez = (u, a, b) => 3 * u * (1 - u) ** 2 * a + 3 * u * u * (1 - u) * b + u ** 3;
  let low = 0; let high = 1;
  for (let i = 0; i < 20; i++) { const u = (low + high) / 2; if (bez(u, 0.16, 0.22) < t) low = u; else high = u; }
  return bez(low, 0.62, 1);
}
// Pilen vipper, hver gang en nitte går forbi, og falder til ro sammen med hjulet
function pointerFrames(from, to) {
  const gap = 360 / STUDS;
  return Array.from({ length: 201 }, (_, i) => {
    const angle = from + (to - from) * eased(i / 200);
    const passed = ((angle % gap) + gap) % gap / gap; // 0 = en nitte rammer pilen lige nu
    return { transform: `translateX(-50%) rotate(${i === 200 ? 0 : (-16 * Math.max(0, 1 - passed * 1.6)).toFixed(1)}deg)` };
  });
}

export function createWheel(slices, { size = 340, labels = true } = {}) {
  const places = layout(slices);
  const restAngle = (i) => (360 - places[i].mid) % 360;
  const name = (i) => String(slices[i].label ?? '').replace(/\s+/g, ' ');

  const el = document.createElement('div');
  el.className = 'k-wheel';
  el.style.setProperty('--k-size', cssSize(size));
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `Straffehjul med felterne ${slices.map((_, i) => name(i)).join(', ')}`);

  const disc = document.createElement('div');
  disc.className = 'k-wheel-disc';
  disc.append(wheelSVG(slices, { size: '100%', labels }));

  const pointer = svgEl('svg', { viewBox: '0 0 44 50', 'aria-hidden': 'true', class: 'k-wheel-pointer' });
  pointer.append(svgEl('path', { d: 'M22 47L8 15A15 15 0 1 1 36 15Z' }), svgEl('circle', { cx: 22, cy: 12, r: 5, class: 'k-wheel-pointer-dot' }));
  el.append(disc, pointer);

  let angle = 0;         // hvilevinkel i grader
  let animation = null;
  let ticking = null;    // pilens animation
  let timer = 0;
  let running = null;    // { index, spunAt, promise } for den seneste drejning

  const valid = (index) => Number.isInteger(index) && index >= 0 && index < slices.length;

  function stop() {
    clearTimeout(timer);
    if (animation) animation.cancel();
    ticking?.cancel();
    animation = ticking = null;
  }

  // Feltet under pilen fremhæves, når hjulet er landet
  function mark(index) {
    el.classList.toggle('k-landed', index != null);
    disc.querySelectorAll('[data-index]').forEach((g) => g.classList.toggle('k-hit', Number(g.dataset.index) === index));
  }

  function rest(index) {
    stop();
    angle = valid(index) ? restAngle(index) : 0;
    disc.style.transform = `rotate(${angle}deg)`;
    mark(valid(index) ? index : null);
    if (valid(index)) el.setAttribute('aria-label', `Hjulet er landet på ${name(index)}`);
  }

  return {
    el,

    // Viser hjulet stille med felt `index` under pilen (null = udgangsstilling)
    set(index) {
      running = null;
      rest(index);
    },

    // Drejer, så hjulet stopper på `index` ved spunAt + 4000, uanset hvornår den kaldes.
    // Kan trygt kaldes igen med samme værdier. Giver et promise, der er færdigt, når hjulet står stille.
    spinTo(index, spunAt = Date.now()) {
      if (!valid(index)) return Promise.resolve();
      if (running && running.index === index && Math.abs(running.spunAt - spunAt) < 30) return running.promise;

      const from = running ? running.from : angle;
      stop();
      const left = spunAt + SPIN_MS - Date.now();
      if (left <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        rest(index);
        running = { index, spunAt, from: angle, promise: Promise.resolve() };
        return running.promise;
      }

      const to = 360 * TURNS + restAngle(index);
      animation = disc.animate(
        [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
        { duration: SPIN_MS, easing: EASING, fill: 'both' },
      );
      ticking = pointer.animate(pointerFrames(from, to), { duration: SPIN_MS });
      animation.currentTime = ticking.currentTime = SPIN_MS - left; // spol frem, hvis vi kom for sent
      mark(null);
      const promise = new Promise((done) => {
        timer = setTimeout(() => { rest(index); done(); }, left);
      });
      running = { index, spunAt, from, promise };
      return promise;
    },
  };
}
