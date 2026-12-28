// Kortet til "sæt en nål". Bruges på mobil (vælg et sted) og storskærm (vis alles nåle).
//
//   createMap({ map, onPick, pins, value, color }) → { el, setPins(pins), value(), lock() }
//
// map:    'verden' eller 'danmark'
// onPick: kaldes med {lon, lat}, hver gang nålen flyttes. Udeladt = kortet er kun til visning,
//         og så zoomer det selv ind på nålene.
// pins:   [{lon, lat, color, label, big}]. color = CSS-farve eller spillernummer 0..7. big = facit.
// value, color: (valgfrit) nål, der allerede er sat, og dens farve.
//
// el fylder forælderens bredde og har selv en passende højde. Sæt height i CSS for at bestemme den selv.
import { MAPS, project, unproject } from './mapdata.js';

const NS = 'http://www.w3.org/2000/svg';
const MAX_ZOOM = { verden: 14, danmark: 7 };
const MAX_FIT = { verden: 3.2, danmark: 2 }; // største automatiske zoom ved visning
const TAP_SLOP = 10; // px fingeren må flytte sig, og det stadig er et tryk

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

export function createMap({ map = 'verden', onPick, pins = [], value: startValue = null, color } = {}) {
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
  const pinLayer = svgEl('g');
  svg.append(world, pinLayer);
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
  function drawSoon() { queued ||= requestAnimationFrame(draw); }

  function draw() {
    cancelAnimationFrame(queued);
    queued = 0;
    if (!w) return;
    if (interactive) limit(); // ved visning har fitPins sørget for det
    const zoomed = scale > base * 1.01;
    world.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale})`);
    world.style.setProperty('--k-px', 1 / scale); // 1 skærmpixel i kortets enhed, til stregtykkelse
    el.classList.toggle('k-zoomed', zoomed);
    if (controls) {
      controls.plus.disabled = scale >= base * MAX_ZOOM[map] * 0.999;
      controls.minus.disabled = !zoomed;
      if (zoomed) controls.hint.textContent = '';
    }
    drawPins();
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
        scale = clamp((grip.scale * now.d) / grip.d, base, base * MAX_ZOOM[map]);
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
      if (tap && fingers.size === 0) pick(toLonLat(tap.x, tap.y));
      tap = null;
    });
    svg.addEventListener('pointercancel', (event) => { fingers.delete(event.pointerId); tap = null; });
    // Uden zoom må én finger rulle siden (touch-action i CSS), men to fingre er altid kortets
    for (const type of ['touchstart', 'touchmove']) {
      svg.addEventListener(type, (event) => { if (event.touches.length > 1) event.preventDefault(); }, { passive: false });
    }
    svg.addEventListener('wheel', (event) => {
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.002), ...at(event));
    }, { passive: false });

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

// Tekstbredde uden at røre siden
let context;
function textWidth(text, font) {
  context ||= document.createElement('canvas').getContext('2d');
  context.font = `700 ${font}px Outfit, system-ui, sans-serif`;
  return context.measureText(text).width;
}
