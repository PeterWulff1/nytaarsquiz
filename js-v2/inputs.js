// Svarfelter til mobilen: tidslinje (sortér) og skyder (gæt et tal).
//
//   timelineInput({items, order, onChange})                  → { el, value(), lock() }
//   sliderInput({min, max, step, unit, value, onChange})   → { el, value(), lock() }

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === 'button') node.type = 'button';
  if (text != null) node.textContent = text; // altid tekst, aldrig HTML
  return node;
}

function icon(path) {
  const span = h('span', 'k-icon');
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  return span;
}
const ICON = {
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14', grip: 'M5 9h14M5 15h14',
};

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- Tidslinje

const HOLD_MS = 180;     // så længe skal fingeren hvile på teksten, før rækken løsner sig
const EDGE = 70;         // px fra skærmkanten, hvor siden begynder at rulle under et træk

// items: ['tekst', ...] i den viste rækkefølge. value() = liste af vist-index i spillerens rækkefølge.
// order: (valgfrit) en rækkefølge, som spilleren allerede har lavet, i samme form som value().
export function timelineInput({ items, order, onChange = () => {} }) {
  const el = h('div', 'k-timeline');
  const list = h('ol', 'k-tl-list');
  const status = h('p', 'k-sr');
  status.setAttribute('aria-live', 'polite');
  el.append(h('p', 'k-tl-end', 'Tidligst'), list, h('p', 'k-tl-end', 'Senest'), status);

  let locked = false;
  let drag = null;

  // rows er spillerens rækkefølge; hver række husker sit oprindelige index
  let rows = items.map((label, index) => {
    const row = h('li', 'k-tl-row');
    const grip = h('button', 'k-tl-grip');
    grip.setAttribute('aria-label', `Flyt ${label}. Brug piletasterne op og ned`);
    const number = h('span', 'k-tl-number');
    grip.append(icon(ICON.grip), number);
    const text = h('span', 'k-tl-label', label);
    const up = h('button', 'k-tl-move');
    up.append(icon(ICON.up));
    up.setAttribute('aria-label', `Flyt ${label} op`);
    const down = h('button', 'k-tl-move');
    down.append(icon(ICON.down));
    down.setAttribute('aria-label', `Flyt ${label} ned`);
    row.append(grip, text, up, down);

    const item = { index, label, row, grip, number, up, down };
    up.addEventListener('click', () => step(item, -1, up));
    down.addEventListener('click', () => step(item, 1, down));
    grip.addEventListener('keydown', (event) => {
      const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!by) return;
      event.preventDefault();
      step(item, by, grip);
    });
    row.addEventListener('pointerdown', (event) => press(event, item));
    return item;
  });
  if (order?.length === rows.length) rows = order.map((index) => rows[index]);
  list.append(...rows.map((r) => r.row));
  renumber();

  const value = () => rows.map((r) => r.index);

  function renumber() {
    rows.forEach((r, i) => {
      r.number.textContent = i + 1;
      // aria-disabled i stedet for disabled, så knappen ikke mister fokus
      r.up.setAttribute('aria-disabled', locked || i === 0);
      r.down.setAttribute('aria-disabled', locked || i === rows.length - 1);
    });
  }

  function commit(next, moved) {
    if (next.every((r, i) => r === rows[i])) return;
    rows = next;
    // Flyt kun DOM-elementer, der står forkert
    rows.forEach((r, i) => { if (list.children[i] !== r.row) list.insertBefore(r.row, list.children[i] || null); });
    renumber();
    status.textContent = `${moved.label} er nu nummer ${rows.indexOf(moved) + 1} af ${rows.length}`;
    onChange(value());
  }

  // Lad rækkerne glide fra deres gamle plads til den nye
  function glide(before) {
    if (reducedMotion()) return;
    rows.forEach((r) => {
      const dy = before.get(r) - r.row.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) r.row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
    });
  }
  const tops = () => new Map(rows.map((r) => [r, r.row.getBoundingClientRect().top]));

  function moved(item, to) {
    const next = rows.filter((r) => r !== item);
    next.splice(to, 0, item);
    return next;
  }

  function step(item, by, focusOn) {
    const to = rows.indexOf(item) + by;
    if (locked || drag || to < 0 || to >= rows.length) return;
    const before = tops();
    commit(moved(item, to), item);
    glide(before);
    focusOn.focus({ preventScroll: true });
  }

  // --- Træk. Håndtaget (og mus overalt) trækker med det samme. En finger på teksten skal hvile kort,
  // så man stadig kan rulle siden ved at stryge hen over listen.
  function press(event, item) {
    if (locked || drag || event.button !== 0 || event.target.closest('.k-tl-move')) return;
    const now = event.pointerType === 'mouse' || Boolean(event.target.closest('.k-tl-grip'));
    drag = { item, id: event.pointerId, startX: event.clientX, startY: event.clientY, y: event.clientY, active: false };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancel);
    if (now) lift();
    else drag.timer = setTimeout(lift, HOLD_MS);
  }

  function lift() {
    const box = list.getBoundingClientRect();
    const slots = rows.map((r) => {
      const b = r.row.getBoundingClientRect();
      return { top: b.top - box.top, height: b.height };
    });
    const from = rows.indexOf(drag.item);
    Object.assign(drag, {
      active: true, from, to: from, slots,
      gap: slots[1].top - slots[0].top - slots[0].height,
      grab: drag.startY - box.top - slots[from].top,
      frame: requestAnimationFrame(autoScroll),
    });
    drag.item.row.classList.add('k-dragging');
    list.classList.add('k-sorting');
    if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(12);
    place();
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag.y = event.clientY;
    if (drag.active) place();
    else if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) cancel(event); // brugeren ruller
  }

  // Flytter kun med transform under trækket; DOM'en ændres først, når man slipper
  function place() {
    const { slots, from, gap, item } = drag;
    const last = slots[slots.length - 1];
    const size = slots[from].height;
    const wanted = drag.y - list.getBoundingClientRect().top - drag.grab;
    const top = Math.max(-10, Math.min(last.top + last.height - size + 10, wanted));
    item.row.style.transform = `translateY(${top - slots[from].top}px)`;

    // Ny plads: tæl de andre rækker, hvis midte er passeret af den kant, der er på vej
    let to = from;
    rows.forEach((r, i) => {
      const middle = slots[i].top + slots[i].height / 2;
      if (i < from && top < middle) to = Math.min(to, i);
      if (i > from && top + size > middle) to = Math.max(to, i);
    });
    drag.to = to;
    rows.forEach((r, i) => {
      if (r === item) return;
      const shift = i > from && i <= to ? -(size + gap) : i < from && i >= to ? size + gap : 0;
      r.row.style.transform = shift ? `translateY(${shift}px)` : '';
    });
    moved(item, to).forEach((r, i) => { r.number.textContent = i + 1; });
  }

  function autoScroll() {
    if (!drag?.active) return;
    const speed = drag.y < EDGE ? drag.y - EDGE : Math.max(0, drag.y - (innerHeight - EDGE));
    if (speed) {
      scroller().scrollTop += speed / 6;
      place();
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function scroller() {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    }
    return document.scrollingElement;
  }

  function finish(keep) {
    const d = drag;
    if (!d) return;
    clearTimeout(d.timer);
    cancelAnimationFrame(d.frame);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', drop);
    window.removeEventListener('pointercancel', cancel);
    drag = null;
    if (!d.active) return;
    const before = tops();
    list.classList.remove('k-sorting');
    d.item.row.classList.remove('k-dragging');
    rows.forEach((r) => { r.row.style.transform = ''; });
    if (keep) commit(moved(d.item, d.to), d.item);
    renumber();
    glide(before);
  }
  function drop(event) { if (drag && event.pointerId === drag.id) finish(true); }
  function cancel(event) { if (drag && event.pointerId === drag.id) finish(false); }

  // Når en række er løftet, må siden ikke rulle med fingeren
  list.addEventListener('touchmove', (event) => { if (drag?.active) event.preventDefault(); }, { passive: false });
  list.addEventListener('contextmenu', (event) => event.preventDefault());

  return {
    el,
    value,
    lock() {
      finish(true); // løber tiden ud midt i et træk, gælder den plads, man var nået til
      locked = true;
      el.classList.add('k-locked');
      rows.forEach((r) => { r.grip.disabled = true; });
      renumber();
    },
  };
}

// ---------------------------------------------------------------- Skyder

export function sliderInput({ min, max, step = 1, unit = '', value: start, onChange = () => {} }) {
  const decimals = Math.max(...[min, step].map((n) => (String(n).split('.')[1] || '').length));
  // Tusindtalspunktum først fra 10.000, så årstal ikke bliver til "1.969"
  const tid = unit === 'tid'; // sekunder, der vises som 3:44
  if (tid) unit = 'min:sek';
  const format = (n) => tid ? `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` : n.toLocaleString('da-DK', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: Math.abs(n) >= 10000,
  });
  const steps = Math.floor((max - min) / step + 1e-9);
  const toValue = (n) => Number((min + n * step).toFixed(decimals));
  const toStep = (v) => Math.max(0, Math.min(steps, Math.round((v - min) / step)));

  let current = toStep(start ?? (min + max) / 2); // antal trin fra min; hele tal giver ingen afrundingsfejl
  let locked = false;

  const el = h('div', 'k-slider');
  const output = h('output', 'k-sl-value');
  const number = h('span', 'k-sl-number');
  output.append(number);
  if (unit) output.append(h('span', 'k-sl-unit', unit));

  const range = h('input', 'k-sl-range');
  Object.assign(range, { type: 'range', min: 0, max: steps, step: 1, value: current });
  range.setAttribute('aria-label', 'Dit gæt');

  const minus = h('button', 'k-round');
  minus.append(icon(ICON.minus));
  minus.setAttribute('aria-label', 'Lavere');
  const plus = h('button', 'k-round');
  plus.append(icon(ICON.plus));
  plus.setAttribute('aria-label', 'Højere');

  const row = h('div', 'k-sl-row');
  row.append(minus, range, plus);
  const ends = h('div', 'k-sl-ends');
  ends.append(h('span', '', format(toValue(0))), h('span', '', format(toValue(steps))));
  el.append(output, row, ends);

  function show() {
    const text = format(toValue(current));
    number.textContent = text;
    range.value = current;
    range.style.setProperty('--k-fill', `${steps ? (current / steps) * 100 : 0}%`);
    range.setAttribute('aria-valuetext', `${text} ${unit}`.trim());
  }

  function set(next) {
    next = Math.max(0, Math.min(steps, next));
    if (locked || next === current) return;
    current = next;
    show();
    onChange(toValue(current));
  }

  range.addEventListener('input', () => set(Number(range.value)));

  // Tryk = ét trin. Hold nede = gentag, og hurtigere jo længere man holder
  const stops = [];
  function repeatable(button, sign) {
    let timer = 0;
    let count = 0;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const again = () => {
      if (button.closest('[inert]')) return stop(); // låst, mens fingeren var nede (fx pause)
      count += 1;
      const jump = count > 45 ? Math.max(25, Math.round(steps / 100)) : count > 20 ? 5 : 1;
      set(current + sign * jump);
      timer = setTimeout(again, 70);
    };
    button.addEventListener('pointerdown', (event) => {
      if (locked || event.button !== 0) return;
      stop();
      count = 0;
      timer = setTimeout(again, 400);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, stop);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    button.addEventListener('click', () => { if (count === 0) set(current + sign); count = 0; });
    stops.push(stop);
  }
  repeatable(minus, -1);
  repeatable(plus, 1);
  show();

  return {
    el,
    value: () => toValue(current),
    lock() {
      locked = true;
      stops.forEach((stop) => stop());
      el.classList.add('k-locked');
      range.disabled = minus.disabled = plus.disabled = true;
    },
  };
}
