// Spillerens mobil. Tegner ud fra det "view", som storskærmen sender (se docs/SPEC.md).
// Hver fase har en scene: en funktion, der bygger siden én gang og giver { el, update(view), tick() }.
// Scenen bygges kun om, når fasen eller spørgsmålet skifter. Ellers opdateres tal og tekster på stedet.

import { connect, myPid } from "./net.js";
import { createWheel } from "./wheel.js";
import { timelineInput, sliderInput } from "./inputs.js";
import { createMap } from "./map.js";
import { BLOCKED, WINNER_LINE } from "./content.js";

const SPIN_MS = 4000;    // så længe drejer hjulet
const GUARD_MS = 350;    // tryk lige efter at noget har flyttet sig, tæller ikke

export const DRINKS = [
  { id: 1, name: "Hygge", text: "Kun tårer, aldrig shots eller ølbong" },
  { id: 2, name: "Fest", text: "Flere tårer, shots og en sjælden ølbong" },
];
const levelName = (id) => DRINKS.find((d) => d.id === id)?.name ?? "Niveau";

// ---------- Små hjælpere (bruges også af master.js) ----------

// h("p", { class: "stor" }, "tekst", andetElement). Tekst sættes altid som tekst, aldrig som HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
export const num = (n) => Math.round(n).toLocaleString("da-DK");
export const signed = (n) => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + num(Math.abs(n));
export const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export const colorOf = (p) => `var(--p${p?.color ?? 7})`;

export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
};

// Holder mobilen vågen, så længe siden er fremme
export function keepAwake() {
  const ask = () => document.visibilityState === "visible" && navigator.wakeLock?.request("screen").catch(() => {});
  document.addEventListener("visibilitychange", ask);
  document.addEventListener("click", ask, { once: true });
  ask();
}

// Tidslinjen øverst. Følger spillerens egen frist (kortere ved halv tid).
export function makeTimer() {
  const fill = h("div", { class: "tid-fyld" });
  const secs = h("span", { class: "tid-tal" });
  const el = h("div", { class: "tid", role: "timer" }, h("div", { class: "tid-bar" }, fill), secs);
  let end = null, length = 1;
  function tick() {
    if (end == null) return;
    const left = Math.max(0, end - Date.now());
    fill.style.transform = `scaleX(${Math.min(1, left / length)})`;
    setText(secs, String(Math.ceil(left / 1000)));
    el.classList.toggle("snart", left < 5000);
  }
  return {
    el, tick,
    get end() { return end; },
    get length() { return length; },
    update(view) {
      end = view.me?.endsAt ?? view.endsAt;
      if (end != null) length = Math.max(1, view.duration - (view.endsAt - end));
      tick();
      if (view.paused) end = null; // tiden står stille
    },
  };
}

// ---------- Demo uden net: 5 spillere, hvor robotter svarer tilfældigt ----------
export async function startDemo({ role, pid = null, onView }) {
  const [{ createEngine }, { QUESTIONS }] = await Promise.all([import("./engine.js"), import("./questions.js")]);
  const { masterChoices } = await import("./content.js");
  const engine = createEngine({ questions: QUESTIONS });
  const pids = [1, 2, 3, 4, 5].map((n) => "demo" + n);
  pids.forEach((p, i) => {
    engine.dispatch({ type: "join", pid: p, name: "Spiller " + (i + 1), drink: 1 + (i % 2) });
    engine.dispatch({ type: "connected", pid: p, connected: true });
  });
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function botAct(p) {
    const v = engine.viewFor("phone", p);
    const q = v.question;
    if (!v.me || v.paused) return;
    if (v.phase === "bet" && v.me.bet == null) engine.dispatch({ type: "bet", pid: p, q: q.q, amount: pick([v.me.betMin, v.me.betMax]) });
    if (v.phase === "question" && v.me.answer == null) {
      const value = {
        lyn: () => Math.floor(Math.random() * 4),
        vaeddemaal: () => Math.floor(Math.random() * 4),
        tidslinje: () => q.items.map((_, i) => i).sort(() => Math.random() - 0.5),
        taet: () => q.min + q.step * Math.round((Math.random() * (q.max - q.min)) / q.step),
        kort: () => (q.map === "danmark" ? { lon: 8 + Math.random() * 5, lat: 55 + Math.random() * 2 } : { lon: Math.random() * 300 - 150, lat: Math.random() * 100 - 40 }),
      }[q.type]();
      engine.dispatch({ type: "answer", pid: p, q: q.q, value });
    }
    if (v.phase === "wheel") {
      const mine = v.wheel.entries.find((e) => e.pid === p);
      if (mine && mine.index == null) engine.dispatch({ type: "spin", pid: p, round: v.wheel.round });
      else if (["give", "giveShot", "steal"].includes(mine?.result?.kind) && mine.result.status === "pending" && Date.now() > mine.spunAt + SPIN_MS)
        engine.dispatch({ type: "target", pid: p, round: v.wheel.round, target: pick(pids.filter((x) => x !== p)) });
    }
  }
  const bots = pids.filter((p) => p !== pid);
  const show = () => onView(structuredClone(engine.viewFor(role, pid)));
  const send = (action) => {
    const changed = engine.dispatch(role === "phone" ? { ...action, pid } : action);
    if (changed) show();
    return true;
  };

  const steps = Number(new URLSearchParams(location.search).get("fase")) || 0;
  for (let i = 0; i < steps; i++) {
    // Én lader være med at svare (på skift), ellers lukker fasen selv, og vi springer for langt
    pids.filter((_, n) => n !== i % 5).forEach(botAct);
    engine.dispatch({ type: "next" });
  }

  const timer = setInterval(() => {
    let changed = engine.tick();
    if (Math.random() < 0.25) { botAct(pick(bots)); changed = true; }
    // På spillerens mobil er der ingen quizmaster til at bestemme, så det gør demoen selv
    const m = role === "phone" && engine.viewFor("master", null);
    if (m?.phase === "wheel" && m.master.pending.length && Math.random() < 0.05)
      engine.dispatch({ type: "decide", round: m.wheel.round, pid: m.master.pending[0].pid, choice: pick(masterChoices).id });
    if (changed) show();
  }, 200);
  const next = () => { if (engine.dispatch({ type: "next" })) show(); };
  window.quizDemo = { engine, next, show, stop: () => clearInterval(timer) }; // til test i konsollen
  setTimeout(show);
  return { send, next, close: () => clearInterval(timer) };
}

// ---------- Spillersiden ----------

// Svarmulighedernes faste symboler: raket, stjerne, klokke, glas
const SYMBOLS = [
  '<path d="M12 1c4 3 5 7 5 11l3 4v4l-5-2H9l-5 2v-4l3-4c0-4 1-8 5-11z"/><path d="M10 19h4l-2 5z"/>',
  '<path d="M12 1l3.2 7.2 7.8.8-5.9 5.2 1.7 7.8L12 18l-6.8 4 1.7-7.8L1 9l7.8-.8z"/>',
  '<path d="M12 2a2 2 0 0 1 2 2c3.500 1 5 4 5 8v4l2 3H3l2-3v-4c0-4 1.500-7 5-8a2 2 0 0 1 2-2z"/><circle cx="12" cy="21" r="2"/>',
  '<path d="M7 1h10l-1 11a4 4 0 0 1-3 3.500V20h4v3H7v-3h4v-4.500A4 4 0 0 1 8 12z"/>',
];
function symbol(i) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = SYMBOLS[i % 4];
  return svg;
}

const params = new URLSearchParams(typeof location === "undefined" ? "" : location.search);
const demo = params.has("demo");
const pid = demo ? "demo1" : myPid();

let link = null;          // forbindelsen
let view = null;          // seneste view
let scene = null;         // den scene, der vises nu
let sceneKey = "";
let status = "";          // seneste status fra net.js
let me = store.get("quiz-mig") || {};   // { name, code, drink, joined }
let joinSentAt = 0;
let wish = null;          // en handling, som sendes igen, til storskærmen har taget imod den

const ui = {};            // faste dele af siden

const myPlayer = (v) => v.players.find((p) => p.pid === pid);
const nameOf = (v, id) => (id === "master" ? "Quizmasteren" : v.players.find((p) => p.pid === id)?.name ?? "En spiller");

// Sender og bliver ved, til done(view) er sand, eller valid(view) er falsk (f.eks. ny fase)
function sendSure(action, valid, done) {
  wish = { action, valid, done, last: Date.now() };
  link?.send(action);
}
function checkWish() {
  if (!wish || !view) return;
  if (!wish.valid(view) || wish.done(view)) wish = null;
  else if (!view.paused && Date.now() - wish.last > 1500) {
    wish.last = Date.now();
    link?.send(wish.action);
  }
}

// ----- Ramme: topbjælke, scene, besked om forbindelse, valg af niveau -----
function buildFrame(root) {
  ui.dot = h("span", { class: "prik" });
  ui.name = h("strong", { class: "top-navn" });
  ui.score = h("span", { class: "top-point" });
  ui.level = h("button", { class: "top-niveau", type: "button", onclick: openLevel });
  ui.top = h("header", { class: "top", hidden: true }, ui.dot, h("div", { class: "top-hvem" }, ui.name, ui.score), ui.level);
  ui.shield = h("section", { class: "skjold", hidden: true });
  ui.main = h("main", { class: "scene" });
  ui.pause = h("div", { class: "pause", role: "status", hidden: true },
    h("p", { class: "h1" }, "Pause"), h("p", {}, "Quizmasteren sætter spillet i gang igen om lidt."));
  ui.net = h("p", { class: "net", role: "status", hidden: true });
  ui.dialog = h("dialog", { class: "niveau", "aria-labelledby": "niveau-titel" });
  ui.dialog.addEventListener("click", (e) => e.target === ui.dialog && ui.dialog.close());
  root.replaceChildren(ui.top, ui.shield, h("div", { class: "midte" }, ui.main, ui.pause), ui.net, ui.dialog);
}

function openLevel() {
  const choose = (d) => {
    me.drink = d;
    store.set("quiz-mig", me);
    link?.send({ type: "drink", drink: d }); // er forbindelsen væk, følger niveauet med næste 'join'
    setText(ui.level, levelName(d));
    ui.dialog.close();
  };
  ui.dialog.replaceChildren(
    h("h2", { id: "niveau-titel" }, "Dit niveau"),
    h("p", {}, "Du kan skifte lige så tit, du vil."),
    h("div", { class: "valg" }, DRINKS.map((d) =>
      h("button", { type: "button", class: "valg-kort", "aria-pressed": String(d.id === me.drink), onclick: () => choose(d.id) },
        h("strong", {}, d.name), h("span", {}, d.text)))),
    h("button", { type: "button", class: "knap stille", onclick: () => ui.dialog.close() }, "Luk"),
  );
  ui.dialog.showModal();
}

function show(key, build) {
  if (key === sceneKey) return;
  sceneKey = key;
  scene = build();
  ui.main.replaceChildren(scene.el);
  ui.main.className = "scene " + (scene.cls || "");
  ui.main.scrollTop = 0;
}

// ----- Kom med -----
function joinScene(message = "") {
  const code = h("input", { id: "kode", inputmode: "numeric", autocomplete: "off", maxlength: 8, enterkeyhint: "next", required: true });
  const name = h("input", { id: "navn", autocomplete: "given-name", autocapitalize: "words", spellcheck: "false", maxlength: 14, enterkeyhint: "done", required: true });
  code.value = params.get("kode") || me.code || "";
  name.value = me.name || "";
  const error = h("p", { class: "fejl", role: "alert" }, message);
  const submit = h("button", { class: "knap", type: "submit" }, "Vær med");
  const radios = DRINKS.map((d) => h("input", { type: "radio", name: "drink", value: d.id }));
  const form = h("form", { class: "join", novalidate: true },
    h("h1", { class: "h1" }, "Nytårsquiz 2026"),
    h("div", { class: "felter" },
      h("label", { class: "felt kode" }, "Kode", code),
      h("label", { class: "felt" }, "Dit navn", name)),
    h("fieldset", {}, h("legend", {}, "Vælg dit niveau"),
      DRINKS.map((d, i) => h("label", { class: "valg-kort" }, radios[i], h("strong", {}, d.name), h("span", {}, d.text))),
      h("p", { class: "note" }, "Du kan altid skifte undervejs.")),
    h("div", { class: "fod" }, error, submit));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const drink = Number(radios.find((r) => r.checked)?.value ?? 0);
    const c = code.value.trim(), n = name.value.trim().slice(0, 14);
    if (!c) return setText(error, "Skriv koden fra storskærmen."), code.focus();
    if (!n) return setText(error, "Skriv dit navn."), name.focus();
    if (!drink) return setText(error, "Vælg Hygge eller Fest.");
    document.activeElement?.blur();
    me = { name: n, code: c, drink, joined: false };
    store.set("quiz-mig", me);
    setText(error, "");
    submit.disabled = true;
    setText(submit, "Forbinder …");
    start();
  });
  return {
    el: form, cls: "rul",
    fail(text) { setText(error, text); submit.disabled = false; setText(submit, "Vær med"); },
  };
}
function showJoin(message = "") {
  link?.close();
  link = null; view = null; wish = null;
  ui.top.hidden = true; ui.shield.hidden = true; ui.pause.hidden = true; ui.net.hidden = true;
  if (ui.dialog.open) ui.dialog.close();
  if (sceneKey === "join") return scene.fail(message);
  show("join", () => joinScene(message));
}

// Vises, når siden er genindlæst, og vi selv finder tilbage til spillet
function waitScene() {
  const text = h("p", { class: "h2", role: "status" }, "Finder spillet …");
  const change = h("button", { class: "knap stille", type: "button", onclick: () => showJoin() }, "Skift kode eller navn");
  return { el: h("div", { class: "centrer" }, h("h1", { class: "h1" }, "Hej igen, " + me.name), text, change), status: (t) => setText(text, t) };
}

// ----- Lobby -----
function lobbyScene() {
  const title = h("h1", { class: "h1" });
  const list = h("ul", { class: "spillere" });
  let shown = "";
  return {
    el: h("div", { class: "centrer" }, title, h("p", {}, "Spillet begynder, når quizmasteren starter det på sin mobil."), list),
    cls: "rul",
    update(v) {
      setText(title, "Du er med, " + v.me.name);
      const now = JSON.stringify(v.players.map((p) => [p.name, p.color, p.connected]));
      if (now === shown) return;
      shown = now;
      list.replaceChildren(...v.players.map((p) =>
        h("li", { class: p.connected ? "" : "vaek" }, h("span", { class: "prik", style: `background:${colorOf(p)}` }), p.name)));
    },
  };
}

// ----- Fælles top for væddemål og spørgsmål -----
const TYPES = { lyn: "", vaeddemaal: "Væddemål", tidslinje: "Tidslinje", taet: "Tættest på", kort: "Find stedet" };
function questionHead(v) {
  const q = v.question;
  const timer = makeTimer();
  const el = h("div", { class: "hoved" },
    h("p", { class: "nr" }, `Spørgsmål ${v.qNo} af ${v.qTotal}`, TYPES[q.type] && h("span", {}, TYPES[q.type])), timer.el);
  return { el, timer };
}
const waitingText = (v) => {
  const here = v.players.filter((p) => p.connected);
  const n = here.filter((p) => p.answered).length;
  return `${n} af ${here.length} er klar.`;
};

// ----- Væddemål: vælg indsats -----
function betScene(v) {
  const q = v.question.q;
  const { el: head, timer } = questionHead(v);
  const { betMin: min, betMax: max } = v.me;
  const total = myPlayer(v)?.total ?? 0;
  const clamp = (n) => Math.min(max, Math.max(min, Math.floor(n / 10) * 10));
  let amount = min, touched = false, sent = false;

  // Er to valg lige store (f.eks. halvdelen og højst), vises de som ét
  const choices = [];
  for (const [label, value] of [["Mindst", min], ["En fjerdedel", clamp(total / 4)], ["Halvdelen", clamp(total / 2)], ["Højst", max]]) {
    const same = choices.find((c) => c.value === value);
    if (!same) choices.push({ label, value });
    else if (label === "Højst" && total / 2 >= max) same.label = "Halvdelen, højst";
    else if (label === "Højst") same.label = "Højst";
  }
  const big = h("output", { class: "stort-tal" });
  const range = h("input", { type: "range", min, max, step: 10, "aria-label": "Indsats" });
  const less = h("button", { type: "button", class: "rund", "aria-label": "10 point mindre", onclick: () => set(amount - 10) }, "\u2212");
  const more = h("button", { type: "button", class: "rund", "aria-label": "10 point mere", onclick: () => set(amount + 10) }, "+");
  const chips = choices.map((c) => h("button", { type: "button", class: "chip", onclick: () => set(c.value) }, h("strong", {}, num(c.value)), h("span", {}, c.label)));
  const lock = h("button", { type: "button", class: "knap", onclick: () => send() });
  const info = h("p", { class: "vent", role: "status" });
  const controls = h("div", { class: "indsats" }, big, h("div", { class: "finjuster" }, less, range, more), h("div", { class: "chips" }, chips));
  range.addEventListener("input", () => set(Number(range.value)));

  function paint() {
    setText(big, num(amount) + " point");
    if (Number(range.value) !== amount) range.value = amount;
    range.style.setProperty("--fyld", `${max > min ? ((amount - min) / (max - min)) * 100 : 100}%`);
    less.disabled = amount <= min; more.disabled = amount >= max;
    chips.forEach((c, i) => c.setAttribute("aria-pressed", String(choices[i].value === amount)));
    setText(lock, `Sats ${num(amount)} point`);
  }
  function set(n) { if (sent) return; amount = clamp(n); touched = true; paint(); }
  function done(value) {
    sent = true;
    controls.inert = true;
    lock.hidden = true;
    amount = value; paint();
    controls.classList.add("laast");
  }
  function send() {
    if (sent) return;
    done(amount);
    setText(info, "Din indsats er låst.");
    sendSure({ type: "bet", q, amount }, (w) => w.phase === "bet" && w.question.q === q, (w) => w.me?.bet != null);
  }
  paint();
  return {
    el: h("div", { class: "spm" }, head,
      h("div", { class: "spm-tekst" },
        h("p", { class: "svag" }, "Næste spørgsmål handler om"),
        h("h1", { class: "h1" }, v.question.category),
        h("p", {}, v.final ? "Hvor meget tør du satse? Gevinsten er dobbelt." : "Hvor meget tør du satse?")),
      controls, h("div", { class: "fod" }, info, lock)),
    update(w) {
      timer.update(w);
      if (!sent && w.me.bet != null) done(w.me.bet);
      if (sent) setText(info, "Din indsats er låst. " + waitingText(w));
    },
    tick() {
      timer.tick();
      if (sent || timer.end == null) return;
      const left = timer.end - Date.now();
      if (touched && left < 120) send();
      else if (left < 0) { controls.inert = true; lock.hidden = true; setText(info, `Tiden er gået. Du satser ${num(min)} point.`); }
    },
  };
}

// ----- Spørgsmål -----
const HANDICAP = {
  blur: "Bombestraf: slørede svar i 5 sekunder.",
  swap: "Bombestraf: svarene bytter plads.",
  halfTime: "Bombestraf: du har kun halv tid.",
};

function questionScene(v) {
  const q = v.question;
  const { el: head, timer } = questionHead(v);
  timer.update(v);
  const info = h("p", { class: "vent", role: "status" });
  const lock = h("button", { type: "button", class: "knap", onclick: () => send(control.value()) }, "Lås svar");
  const notes = [
    ...v.me.handicaps.map((k) => h("p", { class: "straf-note" }, HANDICAP[k])),
    v.final && h("p", { class: "god-note" }, "Sidste spørgsmål: dobbelt gevinst."),
    v.me.double && h("p", { class: "straf-note" }, "Dobbelt eller fri: svar rigtigt, eller drik dobbelt."),
    v.me.boost && h("p", { class: "god-note" }, "Medvind: 25 % ekstra på gevinsten."),
  ];
  const before = v.me.answer; // allerede svaret, f.eks. før siden blev genindlæst
  let touched = false, sent = false, over = false;
  const touch = () => { touched = true; };

  function send(value) {
    if (sent || over || value == null) return;
    sent = true;
    control.lock(value);
    lock.hidden = true;
    setText(info, "Dit svar er låst.");
    sendSure({ type: "answer", q: q.q, value }, (w) => w.phase === "question" && w.question.q === q.q, (w) => w.me?.answer != null);
  }

  const control = {
    lyn: () => optionInput(q, v.me, timer, send),
    vaeddemaal: () => optionInput(q, v.me, timer, send),
    tidslinje: () => timelineInput({ items: before ? before.map((i) => q.items[i]) : q.items, onChange: touch }),
    taet: () => sliderInput({ min: q.min, max: q.max, step: q.step, unit: q.unit, value: before, onChange: touch }),
    kort: () => createMap({ map: q.map, value: before, color: myPlayer(v)?.color, onPick: () => { touch(); lock.disabled = false; setText(info, ""); } }),
  }[q.type]();
  const oneTap = q.type === "lyn" || q.type === "vaeddemaal";
  if (oneTap) lock.hidden = true;
  if (q.type === "kort") { lock.disabled = true; setText(info, "Tryk på kortet for at sætte din nål."); }
  if (v.me.bet != null && q.type === "vaeddemaal") setText(info, `Du har satset ${num(v.me.bet)} point.`);

  return {
    el: h("div", { class: "spm type-" + q.type }, head, notes,
      h("div", { class: "spm-tekst" }, h("h1", { class: q.text.length > 70 ? "h2" : "h1" }, q.text)),
      h("div", { class: "svar-plads" }, control.el), h("div", { class: "fod" }, info, lock)),
    update(w) {
      timer.update(w);
      if (!sent && w.me.answer != null) {
        sent = true;
        lock.hidden = true;
        control.lock(w.me.answer);
      }
      if (sent) setText(info, "Dit svar er låst. " + waitingText(w));
    },
    tick() {
      timer.tick();
      if (sent || over || timer.end == null) return;
      control.tick?.();
      const left = timer.end - Date.now();
      if (!oneTap && touched && left < 120) send(control.value());
      else if (left < 0) {
        over = true;
        control.el.inert = true;
        control.el.classList.add("laast");
        lock.hidden = true;
        setText(info, "Tiden er gået.");
      }
    },
  };
}

// Fire svarknapper. Hver knap hører fast til ét svar. Når svarene bytter plads, flyttes hele knappen,
// så det, man ser under fingeren, altid er det, der bliver sendt.
function optionInput(q, player, timer, onAnswer) {
  let movedAt = Date.now();
  let holding = null;      // knappen, som fingeren er på lige nu
  let locked = false;
  const swap = player.handicaps.includes("swap");
  const blur = player.handicaps.includes("blur");
  const buttons = q.options.map((text, i) => {
    const b = h("button", { type: "button", class: "svar svar" + i, style: `order:${i}` }, symbol(i), h("span", {}, text));
    b.addEventListener("pointerdown", () => { holding = Date.now() - movedAt < GUARD_MS ? "for-tidligt" : b; });
    b.addEventListener("click", (e) => {
      const viaTouch = e.detail > 0; // 0 = tastatur
      const ok = viaTouch ? holding === b : Date.now() - movedAt >= GUARD_MS;
      holding = null;
      if (ok && !locked) onAnswer(i);
    });
    return b;
  });
  const el = h("div", { class: "svarene" }, buttons);
  const release = () => setTimeout(() => { holding = null; }, 50); // efter 'click'
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("pointerleave", release);

  let step = 0;
  let order = q.options.map((_, i) => i);
  return {
    el,
    value: () => null,
    lock(i) {
      locked = true;
      el.classList.add("laast");
      el.classList.remove("sloer");
      buttons.forEach((b, n) => { b.disabled = true; b.classList.toggle("valgt", n === i); });
    },
    tick() {
      const gone = Date.now() - (timer.end - timer.length);
      el.classList.toggle("sloer", blur && !locked && gone < 5000);
      const now = Math.floor(gone / 2000);
      if (!swap || locked || holding || now <= step) return; // aldrig bytte, mens en finger er nede
      step = now;
      const old = order.join();
      do order = order.map((o) => [Math.random(), o]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); while (order.join() === old);
      buttons.forEach((b, i) => { b.style.order = order[i]; });
      movedAt = Date.now();
      el.classList.remove("byttet"); void el.offsetWidth; el.classList.add("byttet");
    },
  };
}

// ----- Facit -----
function revealScene(v) {
  const q = v.question, r = v.reveal;
  const mine = r.results[pid];
  const player = myPlayer(v);
  const unit = q.unit ? " " + q.unit : "";
  const none = !mine || mine.value == null;
  const partial = q.type === "tidslinje" || q.type === "taet" || q.type === "kort";

  let title = "Forkert";
  if (none) title = "Intet svar";
  else if (q.type === "tidslinje" && !mine.ok) title = `${Math.round(mine.share * q.items.length)} af ${q.items.length} på plads`;
  else if (mine.ok) title = "Rigtigt";
  else if (partial && mine.share >= 0.75) title = "Tæt på";
  else if (partial && mine.share > 0) title = "Delvist rigtigt";
  else if (partial) title = "Ikke tæt nok på";
  const good = !none && (mine.ok || mine.share > 0);

  const facit = h("div", { class: "facit" });
  if (q.type === "tidslinje") {
    const placed = none ? [] : mine.value;
    facit.append(h("p", { class: "svag" }, "Rigtig rækkefølge"), h("ol", { class: "raekke" }, r.correct.map((item, place) =>
      h("li", { class: placed[place] === item ? "ok" : "" }, h("strong", {}, r.whens?.[item] ?? ""), h("span", {}, q.items[item])))));
  } else {
    const answer = q.type === "taet" ? num2(r.correct) + unit : q.type === "kort" ? r.label : q.options[r.correct];
    facit.append(h("p", { class: "svag" }, "Det rigtige svar"), h("p", { class: "h2" }, answer));
    if (!none && q.type === "taet") facit.append(h("p", {}, mine.distance === 0 ? "Du ramte plet." : `Du svarede ${num2(mine.value)}${unit}.`));
    if (!none && q.type === "kort") facit.append(h("p", {}, `Din nål var ${mine.distance < 10 ? num2(Math.round(mine.distance * 10) / 10) : num(mine.distance)} km væk.`));
    if (!none && !partial && !mine.ok) facit.append(h("p", {}, `Du svarede ${q.options[mine.value]}.`));
  }

  let bomb = null;
  const bombLine = h("p");
  if (r.bomb) {
    const hit = mine?.bombHit;
    bomb = h("div", { class: "bombe" + (hit ? " ramt" : "") }, h("p", { class: "h2" }, "Der var en bombe i spørgsmålet"), bombLine);
  }
  const doubleLine = mine?.double && h("div", { class: "bombe" + (mine.double === "hit" ? " ramt" : "") }, h("p", { class: "h2" }, "Dobbelt eller fri"), h("p"));
  const total = h("strong", {}), rank = h("strong", {});
  return {
    el: h("div", { class: "spm" },
      h("p", { class: "nr" }, `Spørgsmål ${v.qNo} af ${v.qTotal}`),
      h("div", { class: "dom " + (good ? "god" : "daarlig") },
        h("h1", {}, title),
        h("p", { class: "stort-tal" }, (mine?.points ? signed(mine.points) : "0") + " point"),
        mine?.bet != null && h("p", {}, `Du satsede ${num(mine.bet)} point.`)),
      bomb, doubleLine, facit,
      h("div", { class: "fod stilling" }, h("p", {}, "I alt ", total), h("p", {}, "Placering ", rank))),
    cls: "rul",
    update(w) {
      const p = myPlayer(w) ?? player;
      setText(total, num(p.total) + " point");
      setText(rank, `${p.rank} af ${w.players.length}`);
      if (doubleLine) setText(doubleLine.lastChild, w.reveal?.results[pid]?.doubleText ?? "Du svarede godt nok og slipper.");
      if (bomb) setText(bombLine, w.reveal?.results[pid]?.bombText ?? "Du slap fri, fordi du svarede rigtigt.");
    },
  };
}
const num2 = (n) => Number(n).toLocaleString("da-DK", { maximumFractionDigits: 2, useGrouping: Math.abs(n) >= 10000 });

// ----- Straffehjul -----
function wheelScene(v) {
  const round = v.wheel.round;
  const find = (w) => w.wheel.entries.find((e) => e.pid === pid);
  const mine = find(v);
  const size = Math.round(Math.min(340, innerWidth - 48, Math.max(200, innerHeight - 350)));
  let labels = "", wheel = null;
  const place = mine ? v.wheel.entries.indexOf(mine) + 1 : 0;
  const title = h("h1", { class: "h1" }, "Tid til straffehjulet");
  const sub = h("p", {}, !mine ? "Du er med fra næste hjul." : `Du er nummer ${place} af ${v.wheel.entries.length} siden sidste hjul`,
    mine?.comfort && h("br"), mine?.comfort && "Trøstehjul: lidt mildere, fordi du også lå sidst før.",
    mine?.streak && h("br"), mine?.streak && `${WINNER_LINE}.`);
  const holder = h("div", { class: "hjul-plads", style: `--hjul:${size}px` });
  const result = h("div", { class: "resultat", role: "status" });
  const gifts = h("div", { class: "gaver", role: "status" });
  const info = h("p", { class: "vent" });
  const spin = h("button", { type: "button", class: "knap", hidden: !mine }, "Drej hjulet");
  let started = false, asked = false, respin = false, shown = "", giftsShown = "", last = v, chosen = null;

  spin.addEventListener("click", () => {
    if (asked) return;
    asked = true;
    spin.disabled = true;
    setText(spin, "Hjulet drejer");
    sendSure({ type: "spin", round }, (w) => w.phase === "wheel" && w.wheel.round === round, (w) => find(w)?.index != null || find(w)?.respin !== respin);
  });

  function give(target) {
    if (chosen) return;
    chosen = target;
    result.querySelectorAll("button").forEach((b) => { b.disabled = true; b.classList.toggle("valgt", b.dataset.pid === target); });
    sendSure({ type: "target", round, target }, (w) => w.phase === "wheel" && w.wheel.round === round, (w) => find(w)?.result?.status === "done");
  }

  function paint() {
    const w = last;
    const now = Date.now();
    const e = find(w);
    // "Drej igen": et nyt og dårligere hjul er klar
    if (e?.respin && !respin) {
      respin = true;
      started = asked = false;
      labels = shown = "";
      result.replaceChildren();
      holder.classList.remove("landet");
      setText(title, "Drej igen");
      setText(sub, "Denne gang er hjulet lidt dårligere.");
      title.hidden = sub.hidden = spin.hidden = spin.disabled = false;
      setText(spin, "Drej hjulet");
    }
    const spinning = e?.index != null && now < e.spunAt + SPIN_MS;
    // Felternes tekst følger niveauet, så hjulet skiftes, hvis niveauet ændres (men aldrig mens det drejer)
    const text = JSON.stringify(e?.slices);
    if (e && text !== labels && !(started && spinning)) {
      labels = text;
      wheel = createWheel(e.slices, { size, labels: true });
      holder.replaceChildren(wheel.el);
      if (started) wheel.set(e.index);
    }
    if (e?.index != null && !started) {
      started = asked = true;
      spin.disabled = true;
      setText(spin, "Hjulet drejer");
      if (now > e.spunAt + SPIN_MS) wheel.set(e.index);
      else wheel.spinTo(e.index, e.spunAt);
    }
    const landed = e?.index != null && now >= e.spunAt + SPIN_MS;
    const res = landed ? e.result : null;
    const key = res ? [res.kind, res.status, res.target, res.text, res.status === "pending" && w.players.map((p) => p.pid)].join() : "";
    if (res && key !== shown) {
      shown = key;
      spin.hidden = true;
      holder.classList.add("landet");
      title.hidden = sub.hidden = true;
      chosen = null;
      result.replaceChildren(...resultParts(w, e, res));
    }
    // Straffe, som andre har givet mig, og fællesskål
    const got = w.hits.filter((x) => x.pid === pid && x.from !== pid && x.from !== "master" && now >= x.at);
    const gk = got.map((x) => x.id + x.text + x.blocked).join();
    if (gk !== giftsShown) {
      giftsShown = gk;
      gifts.replaceChildren(...got.map((x) => h("div", { class: "gave" },
        h("p", { class: "svag" }, x.from === "skaal" ? "Fællesskål" : `${nameOf(w, x.from)} giver dig`), h("p", { class: "h2" }, x.blocked ? BLOCKED : x.text))));
      gifts.scrollIntoView?.({ block: "nearest" });
    }
    const spun = w.wheel.entries.filter((x) => x.index != null).length;
    setText(info, w.wheel.done ? "Alle er færdige. Quizmasteren går videre om lidt." : landed || !mine ? `${spun} af ${w.wheel.entries.length} har drejet.` : "");
  }

  function resultParts(w, e, res) {
    const tone = e.slices[e.index].tone;
    const head = (small, big) => [h("p", { class: "svag" }, small), h("h1", { class: "h1 tone-" + tone }, big)];
    const pending = res.status === "pending";
    if (pending && ["give", "giveShot", "steal"].includes(res.kind)) {
      const steal = res.kind === "steal";
      return [
        ...head(steal ? "Du må stjæle op til 200 point" : res.kind === "giveShot" ? "Du må give en shot" : "Du må give tårer", steal ? "Hvem stjæler du fra?" : "Hvem skal have dem?"),
        h("div", { class: "ofre" }, w.players.filter((p) => p.pid !== pid).map((p) =>
          h("button", { type: "button", "data-pid": p.pid, onclick: () => give(p.pid) }, h("span", { class: "prik", style: `background:${colorOf(p)}` }), p.name)),
        !steal && h("button", { type: "button", "data-pid": "master", onclick: () => give("master") }, h("span", { class: "prik", style: "background:var(--lys)" }), "Quizmasteren")),
      ];
    }
    switch (res.kind) {
      case "give": case "giveShot": return head(`Du gav ${nameOf(w, res.target)}`, res.text);
      case "steal": return head(res.target ? `Fra ${nameOf(w, res.target)}` : "Tyveri", res.text);
      case "masterDrinks": return head("Du går fri", "Quizmasteren drikker");
      case "masterDecides": return pending ? head("Quizmasteren bestemmer", "Vent på din dom") : head("Quizmasteren har valgt", res.text);
      case "again": return head("Drej igen", "Du får et dårligere hjul om lidt");
      case "shield": return [...head("Skjold", res.text.replace("Får", "Du får")), h("p", {}, "Gem det, og brug det mod en straf, når du har lyst.")];
      case "double": return head("Dobbelt eller fri", res.text);
      case "skaal": return head("Fællesskål", res.text);
      default: return head("Din straf", res.text);
    }
  }

  return {
    el: h("div", { class: "hjulside" }, h("div", { class: "hjul-top" }, title, sub), holder, result, gifts, h("div", { class: "fod" }, info, spin)),
    cls: "rul",
    update(w) { last = w; paint(); },
    tick() { if (!last.paused) paint(); },
  };
}

// ----- Slut -----
function finalScene() {
  const title = h("h1", { class: "h1 kaempe" }), points = h("p", { class: "stort-tal" }), list = h("ol", { class: "slutliste" });
  return {
    el: h("div", { class: "centrer" }, h("p", { class: "svag" }, "Quizzen er slut"), title, points, list, h("p", { class: "h2" }, "Godt nytår")),
    cls: "rul",
    update(v) {
      const p = myPlayer(v);
      setText(title, p.rank === 1 ? "Du vandt" : `Du blev nummer ${p.rank}`);
      setText(points, num(p.total) + " point");
      list.replaceChildren(...[...v.players].sort((a, b) => a.rank - b.rank).map((x) =>
        h("li", { class: x.pid === pid ? "mig" : "" }, h("span", {}, x.rank + "."), h("span", { class: "prik", style: `background:${colorOf(x)}` }),
          h("span", { class: "navn" }, x.name), h("strong", {}, num(x.total)))));
    },
  };
}

// ----- Tegn et nyt view -----
function render(v) {
  if (!v.me) {
    // Lige efter 'join' kan der nå at komme et view uden os
    if (Date.now() - joinSentAt < 3000) return;
    const wasIn = me.joined;
    me.joined = false;
    store.set("quiz-mig", me);
    return showJoin(wasIn ? "Du er ikke med i spillet længere. Du kan melde dig til igen." : "Du kunne ikke komme med. Spillet er måske fuldt.");
  }
  view = v;
  if (!me.joined) { me.joined = true; store.set("quiz-mig", me); }
  const p = myPlayer(v);
  ui.top.hidden = false;
  ui.dot.style.background = colorOf(p);
  setText(ui.name, v.me.name);
  setText(ui.score, v.phase === "lobby" ? "" : `${num(p.total)} point, nr. ${p.rank}`);
  setText(ui.level, levelName(demo ? v.me.drink : me.drink));
  ui.level.setAttribute("aria-label", `Niveau: ${ui.level.textContent}. Tryk for at skifte`);
  if (demo) me.drink = v.me.drink;

  const q = v.question?.q;
  const [key, build] = {
    lobby: ["lobby", lobbyScene],
    bet: ["bet" + q, () => betScene(v)],
    question: ["question" + q, () => questionScene(v)],
    reveal: ["reveal" + q, () => revealScene(v)],
    wheel: ["wheel" + v.wheel?.round, () => wheelScene(v)],
    final: ["final", finalScene],
  }[v.phase];
  show(key, build);
  ui.pause.hidden = !v.paused;
  ui.main.inert = v.paused;
  scene.update(v);
  paintShield();
  checkWish();
}

// Skjoldet: vises, når man har et, og kan bruges, når man er ramt
let shieldKey = "";
function paintShield() {
  const v = view;
  ui.shield.hidden = !v.me.shield;
  if (!v.me.shield) return void (shieldKey = "");
  const hits = v.hits.filter((x) => x.pid === pid && !x.blocked && Date.now() >= x.at);
  const key = "s" + hits.map((x) => x.id + x.text).join();
  if (key === shieldKey) return;
  shieldKey = key;
  ui.shield.replaceChildren(h("strong", {}, hits.length ? "Brug dit skjold mod" : "Du har et skjold"),
    ...hits.map((x) => h("button", { type: "button", onclick: (e) => {
      e.currentTarget.disabled = true;
      link?.send({ type: "shield", id: x.id });
      setTimeout(() => (shieldKey = ""), 2000); // tegnes igen, hvis det ikke nåede frem
    } }, x.text)));
}

// ----- Forbindelse -----
let netTimer = null;
function onStatus(s) {
  status = s;
  if (s === "forbundet") {
    joinSentAt = Date.now();
    link.send({ type: "join", name: me.name, drink: me.drink });
    setTimeout(() => { if (!view && link && status === "forbundet" && lastRaw && !lastRaw.me) render(lastRaw); }, 3200);
  }
  if (sceneKey === "join") {
    if (s === "findes-ikke") showJoin("Vi fandt ikke noget spil med den kode. Tjek koden på storskærmen.");
    if (s === "afbrudt") scene.fail("Vi kan ikke få forbindelse. Tjek, at mobilen er på nettet, og prøv igen."), link?.close(), (link = null);
    return;
  }
  if (sceneKey === "vent" && s !== "forbundet" && s !== "forbinder")
    scene.status(s === "findes-ikke" ? "Vi kan ikke finde spillet lige nu. Er storskærmen åben? Vi prøver igen." : "Ingen forbindelse. Vi prøver igen.");
  clearTimeout(netTimer);
  if (s === "forbundet") ui.net.hidden = true;
  else if (view) netTimer = setTimeout(() => {
    setText(ui.net, status === "findes-ikke" ? "Storskærmen svarer ikke. Vi prøver igen." : "Forbindelsen røg. Vi prøver igen.");
    ui.net.hidden = false;
  }, 1200);
}
let lastRaw = null;
function start() {
  link?.close();
  lastRaw = null;
  // onStatus kan blive kaldt, før connect() er færdig, så link sættes først bagefter
  const mine = connect({ code: me.code, pid, onView: (v) => { if (link === mine) { lastRaw = v; render(v); } }, onStatus: (s) => queueMicrotask(() => link === mine && onStatus(s)) });
  link = mine;
}

async function boot() {
  buildFrame(document.getElementById("app"));
  keepAwake();
  setInterval(() => { if (view) { scene?.tick?.(); if (view.me) paintShield(); checkWish(); } }, 100);
  if (demo) {
    me = { name: "Spiller 1", drink: 1 };
    store.set = () => {}; // demoen skal ikke overskrive det rigtige navn
    link = await startDemo({ role: "phone", pid, onView: render });
    if (!params.has("ren")) document.body.append(h("button", { class: "demo-naeste", type: "button", onclick: link.next }, "Demo: næste"));
    return;
  }
  const code = params.get("kode");
  if (me.joined && me.name && me.code && [1, 2].includes(me.drink) && (!code || code === me.code)) {
    show("vent", waitScene);
    start();
  } else showJoin();
}
if (document.body.dataset.side === "spiller") boot();
