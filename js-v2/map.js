// Kortet til "sæt en nål". Bruges på mobil (vælg et sted) og storskærm (vis alles nåle).
//
//   createMap({ map, onPick, pins, value, color, skjul }) → { el, setPins(pins), value(), lock() }
//
// map:    'verden' eller 'danmark'
// onPick: kaldes med {lon, lat}, hver gang nålen flyttes. Udeladt = kortet er kun til visning,
//         og så zoomer det selv ind på nålene.
// pins:   [{lon, lat, color, label, big}]. color = CSS-farve eller spillernummer 0..7. big = facit.
// value, color: (valgfrit) nål, der allerede er sat, og dens farve.
// skjul:  (valgfrit) stednavne, der ikke må stå på kortet, fx ['Randers'], når Randers er svaret.
//         Navnene selv står i js/stednavne.js.
//
// el fylder forælderens bredde og har selv en passende højde. Sæt height i CSS for at bestemme den selv.
import { MAPS, project, unproject } from './mapdata.js';
import { STEDNAVNE } from './stednavne.js';

const NS = 'http://www.w3.org/2000/svg';
const MAX_ZOOM = { verden: 14, danmark: 7 };
const MAX_FIT = { verden: 3.2, danmark: 2 }; // største automatiske zoom ved visning
const TAP_SLOP = 10; // px fingeren må flytte sig, og det stadig er et tryk
const DOUBLE_TAP_MS = 300; // to tryk så tæt på hinanden zoomer ind
const PINCH_SPEED = 1.25; // 1 = kortet følger fingrene præcist, højere = hurtigere zoom

// Så langt skal man være zoomet ind, før navne med rang 1, 2, 3 og 4 vises.
// Tallet er kortets bredde målt i skriftstørrelser, så det passer til både mobil og storskærm.
const NAME_LEVELS = { verden: [0, 48, 85, 150], danmark: [0, 40, 60, 95] };

function svgEl(name, attrs = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text != null) node.textContent = text; // altid tekst, aldrig HTML
  return node;
}
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

// Nålen har spidsen i (0,0) og er 34 høj. Facit er større og har en stjerne.
function pinShape({ color, big }) {
  const g = svgEl('g');
  const drop = svgEl('path', { d: 'M0 0C-3-8-11-13-11-22A11 11 0 0 1 11-22C11-13 3-8 0 0Z', class: 'k-pin-drop' });
  drop.style.fill = typeof color === 'number' ? `var(--p${color})` : color || (big ? 'var(--lys)' : 'var(--gul)');
  g.append(drop, big
    ? svgEl('path', { d: 'M0-30l2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L0-17.6l-5 2.7 1.1-5.5L-8-24.2l5.6-.7Z', class: 'k-pin-dot' })
    : svgEl('circle', { cy: -22, r: 4, class: 'k-pin-dot' }));
  return g;
}

// --- Browserens egen zoom slås fra, så længe et kort, man kan trykke på, er på siden.
// Et knib kan begynde med den ene finger uden for kortet, så det skal gøres for hele siden.
// (iPhone er ligeglad med user-scalable=no, så derfor både CSS-klassen og de her lyttere.)
const activeMaps = new Set();
const stop = (event) => { if (event.cancelable) event.preventDefault(); };
const stopPinch = (event) => { if (event.touches.length > 1) stop(event); };
const stopCtrlWheel = (event) => { if (event.ctrlKey) stop(event); }; // knib på en pegeplade
const PAGE_GUARDS = [
  ['gesturestart', stop], ['gesturechange', stop], ['gestureend', stop], // findes kun i Safari
  ['touchmove', stopPinch], ['wheel', stopCtrlWheel],
];
function guardPage(el, on) {
  const before = activeMaps.size;
  if (on) activeMaps.add(el); else activeMaps.delete(el);
  if (Boolean(before) === Boolean(activeMaps.size)) return;
  document.documentElement.classList.toggle('k-map-open', on);
  for (const [type, handler] of PAGE_GUARDS) {
    if (on) document.addEventListener(type, handler, { passive: false });
    else document.removeEventListener(type, handler);
  }
}

export function createMap({ map = 'verden', onPick, pins = [], value: startValue = null, color, skjul = [] } = {}) {
  const data = MAPS[map];
  const { proj, width: W, height: H, box } = data;
  const interactive = typeof onPick === 'function';

  const el = document.createElement('div');
  el.className = `k-map k-map-${map}${interactive ? ' k-map-pick' : ''}`;
  const frame = document.createElement('div');
  frame.className = 'k-map-frame';
  if (!interactive) frame.style.aspectRatio = `${W} / ${H}`;

  const svg = svgEl('svg', { class: 'k-map-svg', role: interactive ? 'application' : 'img' });
  svg.setAttribute('aria-label', interactive
    ? 'Kort. Tryk for at sætte din nål. Piletaster flytter nålen, plus og minus zoomer'
    : 'Kort med nåle');
  const world = svgEl('g');
  world.append(svgEl('path', { d: data.land, class: data.focus ? 'k-land k-land-far' : 'k-land' }));
  if (data.focus) world.append(svgEl('path', { d: data.focus, class: 'k-land' }));
  world.append(svgEl('path', { d: data.borders, class: 'k-border' }));
  const nameLayer = svgEl('g', { 'aria-hidden': 'true' });
  const pinLayer = svgEl('g');
  svg.append(world, nameLayer, pinLayer); // nålene ligger øverst
  frame.append(svg);
  el.append(frame);

  // Skærm = kort * scale + (tx, ty)
  let w = 0; let h = 0; let base = 1; let scale = 1; let tx = 0; let ty = 0;
  let picked = startValue ? { lon: startValue.lon, lat: startValue.lat } : null;
  let shown = pins;
  let locked = false;

  const toScreen = ({ lon, lat }) => {
    const [x, y] = project(proj, lon, lat);
    return [x * scale + tx, y * scale + ty];
  };
  const toLonLat = (sx, sy) => {
    const x = clamp((sx - tx) / scale, Math.max(box[0], 0), Math.min(box[2], W));
    const y = clamp((sy - ty) / scale, Math.max(box[1], 0), Math.min(box[3], H));
    const [lon, lat] = unproject(proj, x, y);
    return { lon: Number(lon.toFixed(4)), lat: Number(lat.toFixed(4)) };
  };

  // Hold kortet inden for rammen; er det mindre end rammen, centreres det
  function limit() {
    scale = clamp(scale, base, base * MAX_ZOOM[map]);
    tx = W * scale <= w ? (w - W * scale) / 2 : clamp(tx, w - W * scale, 0);
    ty = H * scale <= h ? (h - H * scale) / 2 : clamp(ty, h - H * scale, 0);
  }

  function zoomAt(factor, sx, sy) {
    const before = scale;
    scale = clamp(scale * factor, base, base * MAX_ZOOM[map]);
    tx = sx - ((sx - tx) * scale) / before;
    ty = sy - ((sy - ty) * scale) / before;
    draw();
  }

  let queued = 0;
  let drawnScale = 0;
  function drawSoon() { queued ||= requestAnimationFrame(draw); }

  function draw() {
    cancelAnimationFrame(queued);
    queued = 0;
    if (!w) return;
    if (interactive) limit(); // ved visning har fitPins sørget for det
    const zoomed = scale > base * 1.01;
    world.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale})`);
    if (scale !== drawnScale) world.style.setProperty('--k-px', 1 / scale); // 1 skærmpixel i kortets enhed, til stregtykkelse
    drawnScale = scale;
    el.classList.toggle('k-zoomed', zoomed);
    if (controls) {
      controls.plus.disabled = scale >= base * MAX_ZOOM[map] * 0.999;
      controls.minus.disabled = !zoomed;
      if (zoomed) controls.hint.textContent = '';
    }
    const taken = drawPins();
    // Når man bare flytter kortet, skubbes hele laget. Navnene vælges kun igen ved zoom eller en ny nål
    nameLayer.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)})`);
    if (namesFor.scale !== scale || namesFor.w !== w || namesFor.picked !== picked || namesFor.shown !== shown) {
      namesFor = { scale, w, picked, shown };
      placeNames(taken);
    }
  }

  // --- Stednavne
  let namesFor = {}; // det, navnene sidst blev valgt ud fra
  let nameFont = 0;
  const names = makeNames(STEDNAVNE[map], skjul);
  nameLayer.append(...names.map((n) => n.g));
  // Bredderne er forkerte, indtil skriften er hentet, så mål igen bagefter
  document.fonts?.ready.then(() => {
    for (const n of names) n.em = 0;
    namesFor = {};
    drawSoon();
  });

  // Vis de vigtigste navne, der er plads til. Koordinaterne er uden tx og ty (dem har laget selv).
  function placeNames(pinBoxes) {
    const font = interactive ? clamp(w * 0.034, 12, 16) : clamp(w * 0.029, 12, 42);
    const detail = (W * scale) / font;
    const pad = font * (interactive ? 0.3 : 0.7); // luft om hvert navn, mest på storskærmen
    const taken = pinBoxes.map(([x0, y0, x1, y1]) => [x0 - tx, y0 - ty, x1 - tx, y1 - ty]);
    const pinNames = shown.map((p) => p?.label);
    if (font !== nameFont) nameLayer.setAttribute('font-size', font.toFixed(1));
    nameFont = font;
    for (const n of names) {
      n.em ||= textWidth(n.name, 100, n.dot ? 500 : 700) / 100 + (n.dot ? 0 : n.name.length * 0.04); // 0.04 = letter-spacing i CSS
      const place = detail >= NAME_LEVELS[map][n.rank - 1] && !pinNames.includes(n.name)
        ? findNamePlace(n, font, pad, taken) : null;
      if (Boolean(place) !== n.visible) {
        n.visible = Boolean(place);
        n.g.style.display = place ? '' : 'none';
      }
      if (!place) continue;
      taken.push(place.box);
      n.g.setAttribute('transform', `translate(${place.x.toFixed(1)} ${place.y.toFixed(1)})`);
      const side = `${place.dx.toFixed(1)} ${(place.dy + font * 0.35).toFixed(1)}`;
      if (side === n.side) continue; // teksten står stadig samme sted ved sin prik: spar arbejdet
      n.side = side;
      n.text.setAttribute('transform', `translate(${side})`);
      n.dot?.setAttribute('r', (font * 0.18).toFixed(1));
    }
  }

  // Et land står midt på sit punkt. En by prøver til højre, venstre, over og under prikken.
  function findNamePlace(n, font, pad, taken) {
    const [mx, my] = project(proj, n.lon, n.lat);
    const [x, y] = [mx * scale, my * scale];
    const half = (n.em * font) / 2;
    const r = n.dot ? font * 0.2 : 0;
    const spots = n.dot
      ? [[half + font * 0.45, 0], [-half - font * 0.45, 0], [0, -font * 0.8], [0, font * 0.8]]
      : [[0, 0]];
    for (const [dx, dy] of spots) {
      const box = [Math.min(x - r, x + dx - half), Math.min(y - r, y + dy - font * 0.5),
        Math.max(x + r, x + dx + half), Math.max(y + r, y + dy + font * 0.5)];
      const hit = taken.some((t) => box[0] - pad < t[2] && box[2] + pad > t[0] && box[1] - pad / 2 < t[3] && box[3] + pad / 2 > t[1]);
      // Kortet på storskærmen står stille, så dér må et navn ikke blive skåret over af kanten
      const cut = !interactive && (box[0] + tx < 6 || box[2] + tx > w - 6 || box[1] + ty < 6 || box[3] + ty > h - 6);
      if (!hit && !cut) return { x, y, dx, dy, box };
    }
    return null;
  }

  const pinSize = () => clamp(Math.min(w, h * 1.4) / 420, 1, 2.6);

  function drawPins() {
    const size = pinSize();
    const font = clamp(w * 0.035, 15, 46);
    const all = shown.filter((p) => p && Number.isFinite(p.lon) && Number.isFinite(p.lat)).map((p) => ({ ...p }));
    if (picked) all.push({ ...picked, color, mine: true });
    // Tegn nordfra og ned, så nåle foran dækker dem bagved; facit øverst
    const spots = all.map((p) => {
      const [x, y] = toScreen(p);
      return { ...p, x, y, size: size * (p.big ? 1.35 : 1) };
    }).sort((a, b) => Boolean(a.big) - Boolean(b.big) || a.y - b.y);

    const taken = spots.map((s) => [s.x - 11 * s.size, s.y - 33 * s.size, s.x + 11 * s.size, s.y]);
    const leaders = []; const drops = []; const texts = [];
    for (const s of spots) {
      const g = pinShape(s);
      g.setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) scale(${s.size.toFixed(2)})`);
      if (s.mine) g.classList.add('k-pin-mine');
      drops.push(g);
    }
    // Navne: facit vælger plads først, resten finder den nærmeste ledige plads rundt om nålen
    for (const s of [...spots].reverse()) {
      if (!s.label) continue;
      const text = svgEl('text', { class: `k-pin-label${s.big ? ' k-pin-label-big' : ''}`, 'font-size': font.toFixed(1), 'text-anchor': 'middle' }, s.label);
      const tw = textWidth(s.label, font);
      const place = findPlace(s, tw, font, taken);
      taken.push(place.box);
      text.setAttribute('x', place.x.toFixed(1));
      text.setAttribute('y', (place.y + font * 0.35).toFixed(1));
      texts.push(text);
      if (place.far) leaders.push(svgEl('line', { x1: s.x, y1: s.y - 22 * s.size, x2: place.x, y2: place.y, class: 'k-pin-leader' }));
    }
    pinLayer.replaceChildren(...leaders, ...drops, ...texts);
    return taken; // her må der ikke stå stednavne
  }

  function findPlace(s, tw, font, taken) {
    const cy = s.y - 20 * s.size; // midt i nålens hoved
    const gap = 14 * s.size;
    let best = null;
    for (let ring = 0; ring < 7; ring++) {
      const out = ring * font * 0.9;
      const right = s.x + gap + out + tw / 2; const left = s.x - gap - out - tw / 2;
      const spots = [
        [right, cy], [left, cy], [s.x, s.y + font * 0.75 + out], [s.x, cy - 16 * s.size - font * 0.6 - out],
        [right, cy + font * 0.6 + out], [left, cy + font * 0.6 + out], [right, cy - font * 0.6 - out], [left, cy - font * 0.6 - out],
      ];
      for (const [wish, y] of spots) {
        const x = clamp(wish, tw / 2 + 8, Math.max(tw / 2 + 8, w - tw / 2 - 8)); // hold navnet inden for kanten
        const b = [x - tw / 2 - 3, y - font * 0.55, x + tw / 2 + 3, y + font * 0.55];
        const outside = Math.max(0, 4 - b[0]) + Math.max(0, 4 - b[1]) + Math.max(0, b[2] - w + 4) + Math.max(0, b[3] - h + 4);
        const overlap = taken.reduce((sum, t) => sum
          + Math.max(0, Math.min(b[2], t[2]) - Math.max(b[0], t[0])) * Math.max(0, Math.min(b[3], t[3]) - Math.max(b[1], t[1])), 0);
        const cost = outside * 100 + overlap;
        if (!best || cost < best.cost) best = { x, y, box: b, far: ring > 0, cost };
        if (cost === 0) return best;
      }
    }
    return best;
  }

  // Kun visning: zoom ind på nålene, men behold nok kort til at man kan se, hvor det er
  function fitPins() {
    scale = base; tx = 0; ty = 0;
    limit();
    const points = shown.filter((p) => p && Number.isFinite(p.lon)).map((p) => project(proj, p.lon, p.lat));
    if (!points.length) return;
    const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    scale = clamp(Math.min((w * 0.62) / (x1 - x0 || 1), (h * 0.55) / (y1 - y0 || 1)), base, base * MAX_FIT[map]);
    tx = w / 2 - ((x0 + x1) / 2) * scale;
    ty = h * 0.55 - ((y0 + y1) / 2) * scale;
    limit();
    // Skub kortet lidt ned, hvis den nordligste nåls hoved ellers ryger ud over kanten
    ty += Math.max(0, 48 * pinSize() + 4 - (y0 * scale + ty));
  }

  function resize() {
    const nw = frame.clientWidth; const nh = frame.clientHeight;
    // Kaldes også, når kortet kommer på siden, og når det fjernes igen (så er bredden 0)
    if (interactive) guardPage(el, nw > 0);
    if (!nw || !nh || (nw === w && nh === h)) return;
    const center = w ? [(w / 2 - tx) / scale, (h / 2 - ty) / scale, scale / base] : null;
    w = nw; h = nh;
    base = Math.min(w / W, h / H);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (!interactive) fitPins();
    else if (center) {
      scale = base * center[2];
      tx = w / 2 - center[0] * scale; ty = h / 2 - center[1] * scale;
    } else scale = base;
    draw();
  }

  const controls = interactive ? addControls() : null;
  new ResizeObserver(resize).observe(frame);

  function pick(place) {
    if (locked) return;
    picked = place;
    draw();
    onPick({ ...picked });
  }

  function addControls() {
    const button = (label, path) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'k-round';
      b.setAttribute('aria-label', label);
      b.innerHTML = `<span class="k-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></span>`;
      return b;
    };
    const plus = button('Zoom ind', 'M5 12h14M12 5v14');
    const minus = button('Zoom ud', 'M5 12h14');
    const hint = document.createElement('p');
    hint.className = 'k-map-hint';
    hint.textContent = 'Zoom ind for at ramme mere præcist';
    // Knapperne ligger under kortet, ikke ovenpå: ellers dækker de fx Bornholm
    const bar = document.createElement('div');
    bar.className = 'k-map-bar';
    bar.append(hint, minus, plus);
    el.append(bar);

    // Knapperne zoomer om nålen, hvis den kan ses, ellers om midten
    const zoom = (factor) => {
      let at = [w / 2, h / 2];
      if (picked) {
        const [x, y] = toScreen(picked);
        if (x >= 0 && x <= w && y >= 0 && y <= h) at = [x, y];
      }
      zoomAt(factor, ...at);
    };
    plus.addEventListener('click', () => zoom(1.8));
    minus.addEventListener('click', () => zoom(1 / 1.8));

    // --- Fingre og mus
    const fingers = new Map();
    let grip = null; // knib: { x, y } = kortpunktet mellem fingrene, d = afstand og scale ved start
    let tap = null; // muligt tryk: { x, y }, null hvis bevægelsen er blevet til noget andet
    let lastTap = null; // forrige tryk: { x, y, time }, til dobbelttryk
    const at = (event) => {
      const r = svg.getBoundingClientRect();
      return [event.clientX - r.left, event.clientY - r.top];
    };
    const pinch = () => {
      const [a, b] = [...fingers.values()];
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) };
    };
    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || fingers.size >= 2) return;
      const p = at(event);
      fingers.set(event.pointerId, p);
      svg.setPointerCapture(event.pointerId);
      tap = fingers.size === 1 ? { x: p[0], y: p[1] } : null;
      if (fingers.size === 2) {
        const now = pinch();
        grip = { x: (now.x - tx) / scale, y: (now.y - ty) / scale, d: now.d, scale };
      }
    });
    svg.addEventListener('pointermove', (event) => {
      const old = fingers.get(event.pointerId);
      if (!old) return;
      const p = at(event);
      if (fingers.size === 2) {
        fingers.set(event.pointerId, p);
        const now = pinch();
        scale = clamp(grip.scale * (now.d / grip.d) ** PINCH_SPEED, base, base * MAX_ZOOM[map]);
        // Det samme sted på kortet bliver mellem fingrene
        tx = now.x - grip.x * scale;
        ty = now.y - grip.y * scale;
        limit();
        drawSoon();
        return;
      }
      if (tap && Math.hypot(p[0] - tap.x, p[1] - tap.y) < TAP_SLOP) return;
      tap = null;
      fingers.set(event.pointerId, p);
      tx += p[0] - old[0];
      ty += p[1] - old[1];
      limit();
      drawSoon();
    });
    svg.addEventListener('pointerup', (event) => {
      if (!fingers.delete(event.pointerId)) return;
      // Løftes den ene finger efter et knib, er tap null: den anden flytter kortet videre og sætter ingen nål
      if (tap && fingers.size === 0) tapped(tap);
      tap = null;
    });
    svg.addEventListener('pointercancel', (event) => { fingers.delete(event.pointerId); tap = null; });

    // Første tryk sætter nålen med det samme. Et hurtigt tryk mere samme sted zoomer ind.
    function tapped({ x, y }) {
      const time = performance.now();
      const double = lastTap && time - lastTap.time < DOUBLE_TAP_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
      if (double && scale < base * MAX_ZOOM[map] * 0.999) {
        lastTap = null;
        zoomAt(2, x, y);
      } else {
        lastTap = { x, y, time };
        pick(toLonLat(x, y));
      }
    }

    // Kortet bruger pointer-events ovenfor. Her siges nej til det, browseren selv ville gøre med fingrene
    for (const type of ['touchstart', 'touchmove', 'touchend']) svg.addEventListener(type, stop, { passive: false });
    // Knib med den ene finger uden for kortet er heller ikke et tryk
    svg.addEventListener('touchmove', (event) => { if (event.touches.length > 1) tap = null; }, { passive: true });

    // Hjul og pegeplade. deltaMode: 0 = pixels, 1 = linjer, 2 = sider. Et knib på en pegeplade
    // kommer som ctrl+hjul med meget små tal, så de ganges op.
    svg.addEventListener('wheel', (event) => {
      event.preventDefault();
      const pixels = event.deltaY * [1, 33, 300][event.deltaMode] * (event.ctrlKey ? 8 : 1);
      zoomAt(Math.exp(-clamp(pixels, -150, 150) * 0.002), ...at(event));
    }, { passive: false });

    // Safari på Mac sender i stedet sine egne gesture-events. På iPhone klarer fingrene ovenfor det.
    let gestureScale = 1;
    svg.addEventListener('gesturestart', () => { gestureScale = 1; });
    svg.addEventListener('gesturechange', (event) => {
      if (fingers.size === 0) zoomAt(event.scale / gestureScale, ...at(event));
      gestureScale = event.scale;
    });

    // --- Tastatur
    svg.setAttribute('tabindex', 0);
    svg.addEventListener('keydown', (event) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (event.key === '+') zoom(1.8);
      else if (event.key === '-') zoom(1 / 1.8);
      else if (by && !locked) {
        const [x, y] = picked ? toScreen(picked) : [w / 2, h / 2];
        const far = event.shiftKey ? 30 : 6;
        const [nx, ny] = [x + by[0] * far, y + by[1] * far];
        // Panorér, så nålen bliver i billedet
        tx += clamp(nx, 20, w - 20) - nx;
        ty += clamp(ny, 40, h - 20) - ny;
        pick(unshift(nx, ny));
      } else return;
      event.preventDefault();
    });
    const unshift = (nx, ny) => toLonLat(clamp(nx, 20, w - 20), clamp(ny, 40, h - 20));
    return { plus, minus, hint };
  }

  return {
    el,
    setPins(next = []) {
      shown = next;
      if (!w) return; // tegnes, når kortet er kommet på siden
      if (!interactive) fitPins();
      draw();
    },
    value: () => (picked ? { ...picked } : null),
    // Efter lock kan man stadig zoome og kigge, men ikke flytte nålen
    lock() {
      locked = true;
      el.classList.add('k-locked');
      if (controls) controls.hint.textContent = '';
    },
  };
}

// Laver ét <g> pr. stednavn én gang. Bagefter flyttes, vises og skjules de bare.
function makeNames(lists, hidden) {
  const names = [];
  for (const [kind, list] of Object.entries(lists)) {
    for (const [name, lon, lat, rank] of list) {
      if (hidden.includes(name)) continue;
      const g = svgEl('g', { class: `k-name k-name-${kind}` });
      g.style.display = 'none';
      const dot = kind === 'byer' ? svgEl('circle', { class: 'k-name-dot' }) : null;
      const text = svgEl('text', { 'text-anchor': 'middle' }, name);
      if (dot) g.append(dot);
      g.append(text);
      names.push({ name, lon, lat, rank, g, text, dot, em: 0, visible: false }); // em = bredde ved skriftstørrelse 1
    }
  }
  return names.sort((a, b) => a.rank - b.rank); // vigtigst først, så de får plads først
}

// Tekstbredde uden at røre siden
let context;
function textWidth(text, font, weight = 700) {
  context ||= document.createElement('canvas').getContext('2d');
  context.font = `${weight} ${font}px Bodoni, Didot, Georgia, serif`;
  return context.measureText(text).width;
}
