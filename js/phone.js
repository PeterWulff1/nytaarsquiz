// Spillerens mobil. Tegner ud fra det "view", som storskærmen sender (se docs/SPEC.md).
// Hver fase har en scene: en funktion, der bygger siden én gang og giver { el, update(view), tick() }.
// Scenen bygges kun om, når fasen eller spørgsmålet skifter. Ellers opdateres tal og tekster på stedet.

import { connect, myPid } from "./net.js";
import { createWheel } from "./wheel.js";
import { timelineInput, sliderInput } from "./inputs.js";
import { createMap } from "./map.js";
import { createUr } from "./ur.js";
import { createVentespil, sekunder } from "./ventespil.js";
import { READ_SECONDS } from "./indstillinger.js";
import { BLOCKED, WINNER_LINE } from "./content.js";

const SPIN_MS = 4000;    // så længe drejer hjulet
const GUARD_MS = 350;    // tryk lige efter at noget har flyttet sig eller åbnet, tæller ikke
const NET_MS = 3000;     // så længe skal forbindelsen have været væk, før vi siger det
const LATE_MS = 400;     // så længe efter fristen tager storskærmen stadig imod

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

// Holder mobilen vågen, så længe siden er fremme. Låsen ryger, når man skifter app, så vi beder om den igen
export function keepAwake() {
  let lock = null, asking = false;
  async function ask() {
    if (document.visibilityState !== "visible" || asking || (lock && !lock.released)) return;
    asking = true;
    try { lock = await navigator.wakeLock?.request("screen"); } catch { /* fx strømsparetilstand */ }
    asking = false;
  }
  document.addEventListener("visibilitychange", ask);
  document.addEventListener("click", ask);
  ask();
}

// Siden skal føles som en app: ingen zoom af siden og ingen menu, når man holder fingeren nede.
// Resten (markering af tekst, træk for at genindlæse) klares i phone.css
export function steadyPage() {
  for (const type of ["gesturestart", "gesturechange"]) // iPhone
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  document.addEventListener("contextmenu", (e) => { if (!e.target.closest?.("input")) e.preventDefault(); });
}

// Besked om tabt forbindelse. Kommer først efter 3 sekunder i træk uden forbindelse, så den ikke blinker
export function makeNetBar() {
  const el = h("p", { class: "net", role: "status", hidden: true });
  let badSince = null, lastTick = Date.now();
  return {
    el,
    status(s) {
      if (s === "forbundet") { badSince = null; el.hidden = true; return; }
      badSince ??= Date.now();
      setText(el, s === "findes-ikke" ? "Storskærmen svarer ikke. Vi prøver igen." : "Forbindelsen røg. Vi prøver igen.");
    },
    showNow() { badSince = 0; setText(el, "Forbindelsen røg. Vi prøver igen."); el.hidden = false; },
    reset() { badSince = null; el.hidden = true; },
    tick() {
      const now = Date.now();
      // Mobilen har sovet: giv den tid til at finde tilbage i fred
      if (now - lastTick > 1500 && badSince != null) { badSince = now; el.hidden = true; }
      lastTick = now;
      if (badSince != null && now - badSince >= NET_MS) el.hidden = false;
    },
  };
}

// Vises, når spillet er åbnet i en anden fane på samme mobil. Der forbindes først igen, når man trykker
export function movedScreen(onBack) {
  return h("section", { class: "flyttet", role: "alert" },
    h("h1", { class: "h1" }, "Spillet er åbent i en anden fane"),
    h("p", {}, "Fortsæt i den anden fane, eller hent spillet herover."),
    h("button", { class: "knap", type: "button", onclick: onBack }, "Spil videre her"));
}

// ----- Bevægelse og fornemmelse -----
export const roligt = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Et kort ryk i mobilen (findes ikke på iPhone). Browseren tillader det først, når man har rørt siden
function ryst(moenster) {
  if (navigator.vibrate && navigator.userActivation?.hasBeenActive !== false && !roligt()) navigator.vibrate(moenster);
}
// Tæller et tal op til n. Giver en funktion, der stopper
function taelOp(el, fra, til, tekst, ms = 1000) {
  if (roligt() || fra === til) { setText(el, tekst(til)); return () => {}; }
  const start = performance.now();
  let ramme = 0;
  (function trin() {
    const t = Math.min(1, (performance.now() - start) / ms);
    setText(el, tekst(fra + (til - fra) * (1 - (1 - t) ** 3)));
    ramme = t < 1 ? requestAnimationFrame(trin) : 0;
  })();
  return () => cancelAnimationFrame(ramme);
}

// Graveret fyrværkeri i guld. n = antal stråler, frø = hvilken udgave
export function fyrvaerkeri(n = 22, froe = 2, tyk = 1) { // tyk = stregernes tykkelse
  const tilfaeldig = () => ((froe = (froe * 16807) % 2147483647) / 2147483647);
  let streger = "", prikker = "";
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n, l = 80 * (i % 2 ? 0.72 : 1) * (0.94 + 0.1 * tilfaeldig());
    const p = (d, ned = 0) => `${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d + ned).toFixed(1)}`;
    streger += `<path d="M${p(14.4)}Q${p(l * 0.62)} ${p(l, 12.8)}"/>`;
    const [x, y] = p(l, 12.8).split(" ");
    prikker += `<circle cx="${x}" cy="${y}" r="${tyk * (i % 2 ? 3.1 : 4.6)}"/>`;
  }
  return `<svg class="fyrvaerkeri" viewBox="-94 -84 188 188" aria-hidden="true"><g fill="none" stroke="var(--guld)" stroke-width="${2.2 * tyk}" stroke-linecap="round" opacity=".8">${streger}</g><g fill="var(--gul)">${prikker}</g></svg>`;
}

// Tiden, vist som rådhusuret. Følger spillerens egen frist (kortere ved halv tid).
// I læsetiden bliver uret trukket op: viseren løber baglæns til XII, og tallet er sekunder, til der åbnes.
export function makeTimer() {
  const ur = createUr({ romertal: false });
  const el = h("div", { class: "tid", role: "timer" }, ur.el);
  let end = null, length = 1, opens = null, until = 0, frame = 0;
  function draw() {
    const now = Date.now();
    if (opens != null && now < opens) return ur.vis(1 - (opens - now) / (READ_SECONDS * 1000), Math.ceil((opens - now) / 1000));
    const left = Math.min(length, Math.max(0, end - now));
    ur.vis(left / length, Math.ceil(left / 1000));
    el.classList.toggle("snart", left < 5000);
  }
  // Mellem to tick (hvert 100. ms) glider viseren. Holder tick op, holder den også
  let skip = false;
  function glide() {
    frame = 0;
    if (end == null || Date.now() > until) return;
    if ((skip = !skip)) draw();
    frame = requestAnimationFrame(glide);
  }
  function tick() {
    if (end == null) return;
    draw();
    until = Date.now() + 150;
    if (!frame && !roligt()) frame = requestAnimationFrame(glide);
  }
  return {
    el, tick,
    get end() { return end; },
    get length() { return length; },
    update(view) {
      end = view.me?.endsAt ?? view.endsAt;
      opens = view.opensAt;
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
    if (engine.viewFor("screen", null).opensAt != null) engine.dispatch({ type: "next" }); // spring læsetiden over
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

// Svarkortenes faste symboler: hjerter, spar, ruder, klør
const SUITS = [
  "M0 40C-14 26-42 8-42-14C-42-32-28-40-17-40C-8-40-2-34 0-27C2-34 8-40 17-40C28-40 42-32 42-14C42 8 14 26 0 40Z",
  "M0-42C12-26 42-10 42 10C42 24 31 31 21 31C13 31 7 28 4 22C5 32 9 38 15 42H-15C-9 38-5 32-4 22C-7 28-13 31-21 31C-31 31-42 24-42 10C-42-10-12-26 0-42Z",
  "M0-44C9-28 20-12 32 0C20 12 9 28 0 44C-9 28-20 12-32 0C-20-12-9-28 0-44Z",
  "M0-42A19 19 0 0 1 14-10A19 19 0 1 1 5 17C6 30 9 37 15 42H-15C-9 37-6 30-5 17A19 19 0 1 1-14-10A19 19 0 0 1 0-42Z",
];
function svg(markup) { // kun vores egne tegninger, aldrig tekst fra spillere
  const t = document.createElement("template");
  t.innerHTML = markup;
  return t.content.firstElementChild;
}
const symbol = (i) => svg(`<svg class="kuloer" viewBox="-44 -44 88 88" aria-hidden="true"><path d="${SUITS[i % 4]}"/></svg>`);
// Et kort med indadbuede hjørner
const kortform = (x, y, w, h, k = 12) =>
  `M${x + k} ${y}H${x + w - k}A${k} ${k} 0 0 0 ${x + w} ${y + k}V${y + h - k}A${k} ${k} 0 0 0 ${x + w - k} ${y + h}H${x + k}A${k} ${k} 0 0 0 ${x} ${y + h - k}V${y + k}A${k} ${k} 0 0 0 ${x + k} ${y}Z`;

// Champagneglasset ved ens point. fyld(0..1) hælder op
let glasNr = 0;
function champagneglas() {
  const id = "glas" + ++glasNr, TOP = 6, BUND = 284;
  const halv = (y) => {
    const t = (y - TOP) / (BUND - TOP), bue = (x) => 38 + 9 * Math.sin(x * Math.PI * 0.9);
    return t < 0.62 ? bue(t) : bue(0.62) * Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.38) ** 2));
  };
  const skaal = (ind) => {
    const ys = Array.from({ length: 41 }, (_, i) => TOP + ((BUND - ind - TOP) * i) / 40);
    const side = (s) => ys.map((y) => `${(s * Math.max(0, halv(y) - ind)).toFixed(1)} ${y.toFixed(1)}`);
    return "M" + [...side(-1), ...side(1).reverse()].join("L");
  };
  const bobler = [[-18, 0], [9, 30], [-6, 62], [20, 84], [-14, 110], [4, 140], [16, 48], [-22, 78]]
    .map(([x, y], i) => `<circle cx="${x}" cy="${y + 24}" r="${2 + (i % 3) * 0.7}"/>`).join("");
  const el = svg(`<svg class="glas" viewBox="-54 0 108 412" aria-hidden="true">
    <clipPath id="${id}"><path d="${skaal(5)}Z"/></clipPath>
    <path d="${skaal(0)}Z" fill="var(--lys)" opacity=".13"/>
    <g clip-path="url(#${id})"><g class="glas-vin"><rect x="-54" width="108" height="300" fill="var(--gul)"/><ellipse rx="44" ry="5" fill="var(--lys)"/><g class="glas-bobler" fill="var(--lys)">${bobler}</g></g></g>
    <g fill="none" stroke="var(--lys)" stroke-width="3"><path d="${skaal(0)}"/><ellipse cy="${TOP}" rx="38" ry="5"/></g>
    <path d="M-4 282C-2 312-2 370-5 388C-14 400-46 402-46 408H46C46 402 14 400 5 388C2 370 2 312 4 282Z" fill="#d9d3c3"/></svg>`);
  const vin = el.querySelector(".glas-vin");
  const stil = (a) => { vin.style.transform = `translateY(${(BUND - 8 - (BUND - TOP - 34) * Math.max(0, Math.min(1, a))).toFixed(1)}px)`; };
  stil(0);
  return { el, fyld: stil };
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

// Et svar, man er i gang med, gemmes, så det også er der, hvis mobilen genindlæser siden
const DRAFT = "quiz-kladde";
const drafts = {
  save(key, value) { store.set(DRAFT, { key: me.code + key, value, at: Date.now() }); },
  load(key) {
    const d = demo ? null : store.get(DRAFT);
    return d && d.key === me.code + key && Date.now() - d.at < 120000 ? d.value : null;
  },
  clear() { if (!demo && store.get(DRAFT)) store.set(DRAFT, null); },
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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
  ui.where = h("p", { class: "top-nr" });
  ui.score = h("p", { class: "top-point" });
  ui.dot = h("span", { class: "prik" });
  ui.name = h("strong", { class: "top-navn" });
  ui.levelText = h("span", { class: "top-valgt" });
  ui.level = h("button", { class: "top-niveau", type: "button", onclick: openLevel }, h("span", { class: "top-hvem" }, ui.dot, ui.name), ui.levelText);
  ui.net = makeNetBar();
  ui.top = h("header", { class: "top", hidden: true }, h("div", { class: "top-hvor" }, ui.where, ui.score),
    h("p", { class: "vend" }, "Der er mere plads, hvis du vender mobilen på højkant."), ui.level, ui.net.el);
  ui.shield = h("section", { class: "skjold", hidden: true });
  ui.main = h("main", { class: "scene" });
  ui.pause = h("div", { class: "pause", role: "status", hidden: true },
    svg(fyrvaerkeri(22, 5)), h("p", { class: "h1" }, "Pause"), h("p", {}, "Quizmasteren sætter spillet i gang igen om lidt."));
  ui.dialog = h("dialog", { class: "niveau", "aria-labelledby": "niveau-titel" });
  ui.dialog.addEventListener("click", (e) => e.target === ui.dialog && ui.dialog.close());
  root.replaceChildren(ui.top, ui.shield, h("div", { class: "midte" }, ui.main, ui.pause), ui.dialog);
}

function openLevel() {
  const choose = (d) => {
    me.drink = d;
    store.set("quiz-mig", me);
    link?.send({ type: "drink", drink: d }); // er forbindelsen væk, følger niveauet med næste 'join'
    setText(ui.levelText, levelName(d));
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
  scene?.stop?.(); // sluk for det, den gamle scene havde i gang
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
    h("header", { class: "forside" }, svg(fyrvaerkeri(24, 2)), svg(fyrvaerkeri(20, 7)),
      h("h1", {}, h("span", { class: "skraa" }, "Nytårsquiz"), " 2026")),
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
    joinTries = 0;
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
  ui.top.hidden = true; ui.shield.hidden = true; ui.pause.hidden = true; ui.net.reset();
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
  const best = h("p", { class: "vs-bedst" });
  let shown = "", sentAt = 0;
  const sendScore = (ms) => { sentAt = Date.now(); link?.send({ type: "midnat", ms }); };
  const game = createVentespil({ pynt: fyrvaerkeri(44, 3, 0.5), onScore: (ms) => { sendScore(ms); ryst(Math.abs(ms) <= 100 ? [30, 50, 60] : 15); if (view) paintBest(view); } });

  function paintBest(v) {
    const mine = game.bedst();
    const top = v.players.filter((p) => p.midnat != null && p.pid !== pid).sort((a, b) => Math.abs(a.midnat) - Math.abs(b.midnat))[0];
    const lead = mine != null && (!top || Math.abs(mine) <= Math.abs(top.midnat));
    setText(best, lead ? `Du er tættest på midnat: ${sekunder(mine)}`
      : [top && `Bedst: ${top.name}, ${sekunder(top.midnat)}`, mine != null && `dig: ${sekunder(mine)}`].filter(Boolean).join(". ").replace(". dig", ". Dig") || "Ingen har ramt midnat endnu");
  }
  return {
    el: h("div", { class: "lobby" }, h("div", { class: "lobby-top" }, title, h("p", {}, "Quizmasteren starter spillet om lidt.")), game.el, best, list),
    cls: "rul",
    stop: game.stop,
    update(v) {
      setText(title, "Du er med, " + v.me.name);
      // Nåede det bedste forsøg ikke frem, sendes det igen
      const known = myPlayer(v)?.midnat, mine = game.bedst(known);
      if (mine != null && (known == null || Math.abs(mine) < Math.abs(known)) && Date.now() - sentAt > 2000) sendScore(mine);
      paintBest(v);
      const now = JSON.stringify(v.players.map((p) => [p.name, p.color, p.away]));
      if (now === shown) return;
      shown = now;
      list.replaceChildren(...v.players.map((p) =>
        h("li", { class: p.away ? "vaek" : "" }, h("span", { class: "prik", style: `background:${colorOf(p)}` }), p.name)));
    },
  };
}

// ----- Fælles top for væddemål og spørgsmål: teksten og uret -----
const TYPES = { vaeddemaal: "Væddemål", tidslinje: "Tidslinje", taet: "Tættest på", kort: "Find stedet" };
// Finder den største overskrift, hvor det hele kan være på skærmen uden at rulle. fits kan stille flere krav
function fitTitle(el, title, fits = () => true, min = 20) {
  const page = ui.main;
  title.style.overflowWrap = "normal"; // et langt ord skal gøre skriften mindre, ikke knækkes over
  for (let size = Math.min(37, page.clientWidth * 0.095); size >= min; size -= 1.5) {
    title.style.fontSize = size + "px";
    if (page.scrollHeight <= page.clientHeight + 1 && title.scrollWidth <= title.clientWidth + 1 && fits()) return true;
  }
  title.style.overflowWrap = "";
  return false;
}
// Kalder fit, når siden kommer frem, skifter størrelse, eller skriften er hentet
function onSize(fit) {
  const watch = new ResizeObserver(() => fit());
  watch.observe(ui.main);
  let on = true;
  document.fonts?.ready.then(() => on && fit());
  return () => { on = false; watch.disconnect(); };
}
const waitingText = (v) => {
  const here = v.players.filter((p) => !p.away || p.answered);
  const n = here.filter((p) => p.answered).length;
  return `${n} af ${here.length} er klar.`;
};

// Lukker af for tryk i læsetiden og lige efter, der er åbnet. En finger, der allerede var nede, tæller heller ikke,
// og trykker man løs, skal man holde en kort pause (dog højst 1 sekund). onFree kaldes, når der er fri bane.
function makeGate(el, onFree) {
  let openedAt = null, freeAt = Infinity, timer = null, forget = null;
  let early = false; // begyndte det tryk, der er i gang, for tidligt?
  const stop = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const isFree = () => Date.now() >= freeAt;
  function plan(at) {
    freeAt = at;
    clearTimeout(timer);
    timer = setTimeout(() => isFree() ? onFree() : plan(freeAt), Math.max(0, at - Date.now()));
  }
  el.addEventListener("pointerdown", (e) => {
    clearTimeout(forget);
    early = !isFree();
    if (!early) return;
    stop(e);
    if (openedAt != null) plan(Math.min(openedAt + 1000, Math.max(freeAt, Date.now() + GUARD_MS)));
  }, true);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Tab") return;
    clearTimeout(forget);
    early = !isFree() || (e.repeat && early);
    if (early) stop(e);
  }, true);
  el.addEventListener("click", (e) => { if (early || !isFree()) stop(e); }, true);
  // 'click' kommer lige efter, at fingeren slipper. Derefter er trykket glemt
  for (const type of ["pointerup", "pointercancel", "keyup"])
    el.addEventListener(type, () => { clearTimeout(forget); forget = setTimeout(() => { early = false; }, 100); }, true);
  return {
    isFree,
    open() { openedAt = Date.now(); plan(openedAt + GUARD_MS); },
    close() { openedAt = null; freeAt = Infinity; clearTimeout(timer); },
  };
}

// ----- Væddemål: vælg indsats -----
function betScene(v) {
  const q = v.question.q;
  const timer = makeTimer();
  const { betMin: min, betMax: max } = v.me;
  const total = myPlayer(v)?.total ?? 0;
  const clamp = (n) => Math.min(max, Math.max(min, Math.floor(n / 10) * 10));
  const draft = drafts.load("bet" + q);
  let amount = draft ?? min, touched = draft != null, sent = false, confirmed = false, over = false;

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
  const info = h("p", { class: "vent", role: "status", hidden: true });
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
  function set(n) { if (sent) return; amount = clamp(n); touched = true; drafts.save("bet" + q, amount); paint(); }
  function done(value) {
    sent = true;
    controls.inert = true;
    say("Din indsats er låst.");
    amount = value; paint();
    controls.classList.add("laast");
  }
  // Nederst er der enten en knap eller en besked. De fylder det samme, så intet flytter sig
  function say(text) { setText(info, text); info.hidden = !text; lock.hidden = !!text; }
  function send() {
    if (sent || over) return;
    done(amount);
    ryst(15);
    sendSure({ type: "bet", q, amount }, (w) => w.phase === "bet" && w.question.q === q, (w) => w.me?.bet != null);
  }
  paint();
  const title = h("h1", { class: "h1" }, v.question.category);
  const el = h("div", { class: "spm type-bet" },
    h("div", { class: "spm-tekst" }, h("div", { class: "ord" },
      h("p", { class: "slags" }, "Væddemål. Næste emne er"), title), timer.el),
    h("p", {}, v.final ? "Hvor meget tør du satse? Gevinsten er dobbelt." : "Hvor meget tør du satse?"),
    controls, h("div", { class: "fod" }, info, lock));
  const stop = onSize(() => fitTitle(el, title));
  makeGate(el, () => {}).open();
  return {
    el, stop,
    update(w) {
      timer.update(w);
      if (w.me.bet != null && !sent) done(w.me.bet);
      if (w.me.bet == null && confirmed) return "igen"; // et nyt spil er begyndt, mens mobilen var væk
      confirmed = w.me.bet != null;
      if (confirmed) say("Din indsats er låst. " + waitingText(w));
    },
    tick() {
      timer.tick();
      if (sent || timer.end == null) return;
      const left = timer.end - Date.now();
      if (touched && left < 120 && left > -LATE_MS) return send();
      if (over === left < 0) return;
      over = left < 0; // kan blive falsk igen, hvis spillet var på pause, mens mobilen var væk
      controls.inert = over;
      say(over ? `Tiden er gået. Du satser ${num(min)} point.` : "");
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
  const timer = makeTimer();
  timer.update(v);
  const oneTap = q.type === "lyn" || q.type === "vaeddemaal";
  const info = h("p", { class: "vent", role: "status" });
  const lock = h("button", { type: "button", class: "knap", hidden: true, onclick: () => send(control.value()) }, "Lås svar");
  const notes = [
    ...v.me.handicaps.map((k) => h("p", { class: "straf-note" }, HANDICAP[k])),
    v.final && h("p", { class: "god-note" }, "Sidste spørgsmål: dobbelt gevinst."),
    v.me.double && h("p", { class: "straf-note" }, "Dobbelt eller fri: svar rigtigt, eller drik dobbelt."),
    v.me.boost && h("p", { class: "god-note" }, "Medvind: 25 % ekstra på gevinsten."),
  ];
  const draftKey = questionKey(q);
  const before = v.me.answer;                                    // allerede svaret, f.eks. før siden blev genindlæst
  const draft = before == null && !oneTap ? drafts.load(draftKey) : null; // i gang med et svar
  const start = before ?? draft;

  let answer = null;       // det, der er låst
  let sentAt = 0;
  let confirmed = false;   // har storskærmen taget imod svaret?
  let touched = draft != null;
  let over = false, paused = false;
  let opensAt = v.opensAt, opened = false;

  function touch() {
    touched = true;
    drafts.save(draftKey, control.value());
    paint();
  }
  function lockIn(value) {
    answer = value;
    sentAt = Date.now();
    control.lock(value);
  }
  function send(value) {
    if (answer != null || over || !opened || value == null) return;
    lockIn(value);
    ryst(15);
    paint();
    sendSure({ type: "answer", q: q.q, value }, (w) => w.phase === "question" && w.question.q === q.q, (w) => w.me?.answer != null);
  }

  const control = {
    lyn: () => optionInput(q, v.me, timer, send),
    vaeddemaal: () => optionInput(q, v.me, timer, send),
    tidslinje: () => timelineInput({ items: q.items, order: start, onChange: touch }),
    taet: () => sliderInput({ min: q.min, max: q.max, step: q.step, unit: q.unit, value: start, onChange: touch }),
    kort: () => createMap({ map: q.map, skjul: q.skjul, value: start, color: myPlayer(v)?.color, onPick: touch }),
  }[q.type]();

  const place = h("div", { class: "svar-plads" }, control.el);
  const title = h("h1", { class: "h1" }, q.text);
  const text = h("div", { class: "spm-tekst" }, h("div", { class: "ord" }, TYPES[q.type] && h("p", { class: "slags" }, TYPES[q.type]), title), !oneTap && timer.el);
  const el = h("div", { class: "spm type-" + q.type }, notes, text,
    oneTap ? [h("div", { class: "luft" }, svg(fyrvaerkeri(22, 2))), info, place] : [place, h("div", { class: "fod" }, info, lock)]);
  // Svarkort: uret sidder midt mellem kortene. Er teksterne for lange til det, bliver kortene til en liste med uret oppe ved spørgsmålet
  const stop = onSize(() => {
    if (!oneTap) return void fitTitle(el, title);
    control.layout(false);
    if (fitTitle(el, title, control.fits, 24)) return;
    control.layout(true);
    text.append(timer.el);
    fitTitle(el, title);
  });
  const gate = makeGate(el, () => paint());

  // Nederst er der enten en knap eller en besked. De fylder det samme, så intet flytter sig
  function message() {
    if (answer != null) {
      if (confirmed) return "Dit svar er låst. " + waitingText(view);
      return Date.now() - sentAt > 2500 ? "Dit svar er valgt. Venter på forbindelsen." : "Dit svar er låst.";
    }
    if (!opened) {
      const s = Math.max(1, Math.ceil((opensAt - Date.now()) / 1000));
      return `Læs først. Du kan svare om ${s} ${s === 1 ? "sekund" : "sekunder"}`;
    }
    if (over) return "Tiden er gået.";
    if (q.type === "vaeddemaal") return `Tryk på dit svar. Indsats: ${num(v.me.bet ?? 0)} point`;
    if (oneTap) return "Tryk på dit svar.";
    if (q.type === "kort" && !control.value()) return "Tryk på kortet for at sætte din nål.";
    return "";
  }
  function paint() {
    const text = message();
    setText(info, text);
    info.hidden = !text;
    lock.hidden = !!text;
    el.classList.toggle("laeser", !opened && answer == null);
    // inert = hverken tryk, træk eller tastatur
    place.inert = lock.inert = answer == null && (!gate.isFree() || over);
    if (answer == null) control.el.classList.toggle("laast", over);
  }

  function setOpen(open) {
    if (open === opened) return;
    opened = open;
    if (!open) return gate.close();
    gate.open();
    if (answer == null && v.opensAt != null) { control.turn?.(); ryst(25); }
  }
  if (before != null) { lockIn(before); confirmed = true; }

  let alarm = null;
  function tick() {
    if (paused || !el.isConnected) return;
    timer.tick();
    if (!opened && Date.now() >= opensAt) setOpen(true); // vi venter ikke på besked fra storskærmen
    if (answer == null && timer.end != null) {
      control.tick?.();
      const left = timer.end - Date.now();
      if (!oneTap && touched && opened && !over && left < 120 && left > -LATE_MS) send(control.value());
      else over = left < 0; // kan blive falsk igen, hvis spillet var på pause, mens mobilen var væk
    }
    paint();
  }

  return {
    el, tick,
    stop() { stop(); clearTimeout(alarm); },
    update(w) {
      const got = w.me.answer;
      // Storskærmen har et andet svar end det, vi viser (en anden fane eller et nyt spil): tegn forfra
      if (got != null ? !same(got, answer) : confirmed) return "igen";
      confirmed = got != null;
      timer.update(w);
      paused = w.paused;
      if (w.opensAt == null) setOpen(true);
      else if (!opened || w.opensAt - Date.now() > 300) { // et par ms forskel må ikke låse igen
        opensAt = w.opensAt;
        setOpen(false);
        clearTimeout(alarm);
        if (!paused) alarm = setTimeout(tick, Math.max(0, opensAt - Date.now()) + 1);
      }
      paint();
    },
  };
}
// Samme spørgsmål med samme rækkefølge af svarene = samme scene
const questionKey = (q) => "question" + q.q + JSON.stringify(q.options ?? q.items ?? q.text);

// Fire svarkort med uret i midten. Hver knap hører fast til ét svar. Når svarene bytter plads, flyttes hele knappen,
// så det, man ser under fingeren, altid er det, der bliver sendt.
function optionInput(q, player, timer, onAnswer) {
  let movedAt = 0;         // hvornår svarene sidst byttede plads
  let holding = null;      // knappen, som fingeren er på lige nu
  let locked = false;
  const swap = player.handicaps.includes("swap");
  const blur = player.handicaps.includes("blur");
  const buttons = q.options.map((text, i) => {
    const b = h("button", { type: "button", class: "svar svar" + i, "data-plads": i, style: `order:${i}` },
      h("span", { class: "flade" }, svg('<svg class="kant" aria-hidden="true"><path class="kant-ydre"/><path class="kant-indre"/></svg>'), symbol(i), h("span", { class: "tekst" }, text)));
    b.addEventListener("pointerdown", () => { holding = Date.now() - movedAt < GUARD_MS ? "for-tidligt" : b; });
    b.addEventListener("click", (e) => {
      const viaTouch = e.detail > 0; // 0 = tastatur
      const ok = viaTouch ? holding === b : Date.now() - movedAt >= GUARD_MS;
      holding = null;
      if (ok && !locked) onAnswer(i);
    });
    return b;
  });
  // Slørede svar er også slørede i læsetiden: de 5 sekunder tæller fra, der åbnes
  const el = h("div", { class: "svarene" + (blur && player.answer == null ? " sloer" : "") }, buttons);
  // Midten af uret tager imod tryk uden at gøre noget: dér kan man ikke se, hvilket kort man rammer
  const middle = h("div", { class: "midt-ur" }, h("i"));
  const face = (b) => b.firstChild;
  function drawEdges() {
    for (const b of buttons) {
      const w = b.clientWidth, t = b.clientHeight;
      if (!w) return;
      const [outer, inner] = b.querySelectorAll(".kant path");
      outer.setAttribute("d", kortform(0.75, 0.75, w - 1.5, t - 1.5));
      inner.setAttribute("d", kortform(6.5, 6.5, w - 13, t - 13));
    }
  }
  new ResizeObserver(drawEdges).observe(el); // forsvinder sammen med el
  const release = () => setTimeout(() => { holding = null; }, 50); // efter 'click'
  el.addEventListener("pointerup", release);
  el.addEventListener("pointercancel", release);
  el.addEventListener("pointerleave", release);

  let step = 0;
  let order = q.options.map((_, i) => i);
  return {
    el,
    value: () => null,
    layout(list) {
      el.classList.toggle("liste", list);
      if (list) return middle.remove();
      middle.append(timer.el);
      el.append(middle);
    },
    // Kan alle tekster stå på deres kort uden at komme ind under uret? Der måles på kortet øverst til venstre,
    // som har mindst plads; de andre er spejlvendt. Så passer det også, når kortene bytter plads
    fits() {
      const size = Math.min(172, el.clientWidth * 0.46, el.clientHeight * 0.44);
      el.style.setProperty("--ur", size + "px");
      const range = document.createRange();
      let good = false;
      buttons.forEach((b) => { b.dataset.plads = 0; });
      for (const font of [28, 25, 22, 20, 18, 17]) {
        el.style.setProperty("--skrift", font + "px");
        good = buttons.every((b) => {
          const card = b.getBoundingClientRect(), cx = card.right + 4, cy = card.bottom + 4;
          range.selectNodeContents(b.querySelector(".tekst"));
          return [...range.getClientRects()].every((t) => t.right <= card.right - 16 && t.bottom <= card.bottom - 14
            && Math.hypot(cx - t.right, cy - Math.min(cy, t.bottom)) >= size / 2 + 10);
        });
        if (good) break;
      }
      buttons.forEach((b, i) => { b.dataset.plads = order[i]; });
      return good;
    },
    // Der er åbnet: kortene vendes ét for ét. Kun forsiden bevæger sig, selve knappen kan trykkes hele tiden
    turn() {
      if (roligt()) return;
      buttons.forEach((b, i) => face(b).animate([
        { transform: "perspective(700px) rotateY(0)", easing: "ease-in" }, { transform: "perspective(700px) rotateY(90deg)", offset: 0.5 },
        { transform: "perspective(700px) rotateY(-90deg)", offset: 0.5, easing: "ease-out" }, { transform: "perspective(700px) rotateY(0)" }],
      { duration: 220, delay: order[i] * 45 }));
    },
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
      const before = buttons.map((b) => b.getBoundingClientRect());
      buttons.forEach((b, i) => { b.style.order = b.dataset.plads = order[i]; });
      movedAt = Date.now();
      if (roligt()) return;
      buttons.forEach((b, i) => { // hele kortet glider hen på sin nye plads, inden der igen kan trykkes
        const to = b.getBoundingClientRect();
        face(b).animate([{ transform: `translate(${before[i].left - to.left}px, ${before[i].top - to.top}px)` }, { transform: "none" }], { duration: 300, easing: "ease-in-out" });
      });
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

  const facit = h("div", { class: "facit" + (q.type === "tidslinje" ? "" : " kort-facit") });
  if (q.type === "tidslinje") {
    const placed = none ? [] : mine.value;
    facit.append(h("p", { class: "svag" }, "Rigtig rækkefølge"), h("ol", { class: "raekke" }, r.correct.map((item, place) =>
      h("li", { class: placed[place] === item ? "ok" : "" }, h("strong", {}, r.whens?.[item] ?? ""), h("span", {}, q.items[item], !none && placed[place] !== item && h("small", {}, `Du satte den som nr. ${placed.indexOf(item) + 1}`)),
        svg(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${placed[place] === item ? "M4 13l5 5L20 6" : "M6 6l12 12M18 6L6 18"}"/></svg>`)))));
  } else {
    const answer = q.type === "taet" ? (q.unit === "tid" ? minSek(r.correct) : num2(r.correct) + unit) : q.type === "kort" ? r.label : q.options[r.correct];
    facit.append(h("p", { class: "svag" }, "Det rigtige svar"),
      partial ? h("p", { class: q.type === "kort" && answer.length < 26 ? "skraa sted" : "facit-tal" }, answer) // stedet står med skråskrift som på storskærmen
        : h("p", { class: "facit-svar svar" + r.correct }, symbol(r.correct), h("span", {}, answer)));
    if (!none && q.type === "taet") facit.append(h("p", {}, mine.distance === 0 ? "Du ramte plet." : `Du svarede ${q.unit === "tid" ? minSek(mine.value) : num2(mine.value) + unit}.`));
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
  const total = h("strong", {}), rank = h("strong", {}), won = h("p", { class: "stort-tal" });
  const points = mine?.points ?? 0;
  const glass = champagneglas();
  let shownTotal = null, stopTotal = null;
  const stopWon = taelOp(won, 0, points, (n) => (Math.round(n) ? signed(n) : "0") + " point", 800);
  const pour = setTimeout(() => { filled = true; fill(view); }, 80); // glasset skal være på siden, før det kan fyldes
  let filled = false;
  function fill(w) {
    const p = filled && w && myPlayer(w);
    if (p) glass.fyld(p.total / Math.max(1, ...w.players.map((x) => x.total)));
  }
  return {
    stop() { stopWon(); stopTotal?.(); clearTimeout(pour); },
    el: h("div", { class: "spm facitside" },
      h("div", { class: "dom " + (good ? "god" : "daarlig") },
        h("h1", {}, title),
        won,
        mine?.bet != null && h("p", {}, `Du satsede ${num(mine.bet)} point.`)),
      facit, bomb, doubleLine,
      h("div", { class: "stilling" }, glass.el, h("dl", {}, h("dt", {}, "I alt"), h("dd", {}, total), h("dt", {}, "Placering"), h("dd", {}, rank)))),
    cls: "rul",
    update(w) {
      const p = myPlayer(w) ?? player;
      if (p.total !== shownTotal) {
        stopTotal?.();
        stopTotal = taelOp(total, shownTotal ?? Math.max(0, p.total - points), p.total, (n) => num(n) + " point", 1200);
        shownTotal = p.total;
      }
      fill(w);
      setText(rank, `${p.rank} af ${w.players.length}`);
      if (doubleLine) setText(doubleLine.lastChild, w.reveal?.results[pid]?.doubleText ?? "Du svarede godt nok og slipper.");
      if (bomb) setText(bombLine, w.reveal?.results[pid]?.bombText ?? "Du slap fri, fordi du svarede rigtigt.");
    },
  };
}
const minSek = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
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
      else if (!roligt()) wheel.el.animate([{ opacity: 0, transform: "scale(.92)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "ease-out" });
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
      if (!shown && now - e.spunAt < SPIN_MS + 1000) ryst([25, 40, 60]); // hjulet er lige landet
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
  const glass = champagneglas();
  let level = 0, shown = "", stopCount = null;
  const pour = setTimeout(() => { glass.fyld(level); level = null; }, 200);
  return {
    el: h("div", { class: "slutside" },
      h("div", { class: "slut-top" }, svg(fyrvaerkeri(24, 4)), glass.el, h("div", {}, h("p", { class: "slags" }, "Quizzen er slut"), title, points)),
      list, h("p", { class: "skraa godt" }, "Godt nytår")),
    cls: "rul",
    stop() { clearTimeout(pour); stopCount?.(); },
    update(v) {
      const now = JSON.stringify(v.players.map((x) => [x.pid, x.name, x.total, x.rank]));
      if (now === shown) return;
      const first = !shown;
      shown = now;
      const p = myPlayer(v);
      const full = p.total / Math.max(1, ...v.players.map((x) => x.total));
      if (level == null) glass.fyld(full); else level = full;
      setText(title, p.rank === 1 ? "Du vandt" : `Du blev nummer ${p.rank}`);
      stopCount?.();
      stopCount = taelOp(points, first ? 0 : p.total, p.total, (n) => num(n) + " point", 1400);
      list.replaceChildren(...[...v.players].sort((a, b) => a.rank - b.rank).map((x) =>
        h("li", { class: x.pid === pid ? "mig" : "" }, h("span", { class: "plads" }, x.rank + "."), h("span", { class: "prik", style: `background:${colorOf(x)}` }),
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
  // Der er netop åbnet for svar: sendte vi et svar en anelse for tidligt, så send det igen med det samme
  if (wish && view?.opensAt != null && v.opensAt == null) wish.last = 0;
  view = v;
  if (v.phase !== "question" && v.phase !== "bet") drafts.clear();
  if (!me.joined) { me.joined = true; store.set("quiz-mig", me); }
  const p = myPlayer(v);
  ui.top.hidden = false;
  ui.dot.style.background = colorOf(p);
  setText(ui.name, v.me.name);
  setText(ui.where, { lobby: v.code || me.code ? `Spil ${v.code || me.code}` : "Nytårsquiz 2026", wheel: "Straffehjulet", final: "Nytårsquiz 2026" }[v.phase] ?? `Spørgsmål ${v.qNo} af ${v.qTotal}`);
  setText(ui.score, v.phase === "lobby" ? "" : `${num(p.total)} point, nr. ${p.rank}`);
  setText(ui.levelText, levelName(demo ? v.me.drink : me.drink));
  ui.level.setAttribute("aria-label", `${v.me.name}. Niveau: ${ui.levelText.textContent}. Tryk for at skifte`);
  if (demo) me.drink = v.me.drink;

  const q = v.question?.q;
  const [key, build] = {
    lobby: ["lobby", lobbyScene],
    bet: ["bet" + q, () => betScene(v)],
    question: [v.question && questionKey(v.question), () => questionScene(v)],
    reveal: ["reveal" + q, () => revealScene(v)],
    wheel: ["wheel" + v.wheel?.round, () => wheelScene(v)],
    final: ["final", finalScene],
  }[v.phase];
  show(key, build);
  ui.pause.hidden = !v.paused;
  ui.main.inert = v.paused;
  if (scene.update(v) === "igen") { sceneKey = ""; show(key, build); scene.update(v); }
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
let moved = null; // beskeden om, at spillet er åbent i en anden fane
let joinTries = 0;
function onStatus(s) {
  status = s;
  if (s === "flyttet") return showMoved();
  if (s === "forbundet") {
    joinSentAt = Date.now();
    link.send({ type: "join", name: me.name, drink: me.drink });
    if (wish) wish.last = 0; // et svar, der ikke nåede frem, sendes igen nu
    setTimeout(() => { if (!view && link && status === "forbundet" && lastRaw && !lastRaw.me) render(lastRaw); }, 3200);
  }
  if (sceneKey === "join") {
    // Et enkelt forsøg kan glippe, især på mobilnet. net.js prøver selv igen, så meld først fejl efter nogle gange
    if (s === "findes-ikke" || s === "afbrudt") {
      if (++joinTries < (s === "findes-ikke" ? 2 : 4)) return;
    }
    if (s === "findes-ikke") showJoin("Vi fandt ikke noget spil med den kode. Tjek koden på storskærmen.");
    if (s === "afbrudt") scene.fail("Vi kan ikke få forbindelse. Tjek, at mobilen er på nettet, og prøv igen."), link?.close(), (link = null);
    return;
  }
  if (sceneKey === "vent" && s !== "forbundet" && s !== "forbinder")
    scene.status(s === "findes-ikke" ? "Vi kan ikke finde spillet lige nu. Er storskærmen åben? Vi prøver igen." : "Ingen forbindelse. Vi prøver igen.");
  if (view) ui.net.status(s);
}
function showMoved() {
  link?.close();
  link = null;
  if (sceneKey === "lobby") scene.stop(); // ventespillet kan startes igen bagefter
  if (ui.dialog.open) ui.dialog.close();
  ui.net.reset();
  const app = document.getElementById("app");
  moved = movedScreen(() => {
    moved.remove();
    moved = null;
    app.inert = false;
    start();
  });
  app.inert = true;
  document.body.append(moved);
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
  steadyPage();
  setInterval(() => { ui.net.tick(); if (view && !moved) { scene?.tick?.(); if (view.me) paintShield(); checkWish(); } }, 100);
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
