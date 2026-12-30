// Quizmasterens fjernbetjening. Åbnes med koden og nøglen fra storskærmen: master.html?kode=1234&key=abcd

import { connect, myPid } from "./net.js";
import { h, num, signed, setText, colorOf, store, keepAwake, steadyPage, makeTimer, makeNetBar, movedScreen, startDemo } from "./phone.js";

const SPIN_MS = 4000;
const params = new URLSearchParams(location.search);
const demo = params.has("demo");

let link = null, view = null, lastView = 0;
let access = { code: params.get("kode") || "", key: params.get("key") || "" };
if (!access.code || !access.key) access = store.get("quiz-master") || access;

const ui = {};
const nameOf = (v, id) => v.players.find((p) => p.pid === id)?.name ?? "En spiller";
const send = (action) => { if (link?.send(action) === false && view) ui.net.showNow(); }; // trykket nåede ikke frem
// Læser spillerne stadig? Så er der ikke åbnet for svar endnu
const reading = (v) => v.opensAt != null && (v.paused || Date.now() < v.opensAt);

// ---------- Ramme (bygges én gang) ----------
function buildFrame(root) {
  ui.where = h("p", { class: "nr" });
  ui.title = h("h1", { class: "h2" });
  ui.timer = makeTimer();
  ui.answer = h("div", { class: "facit-kort", hidden: true });
  ui.decide = h("section", { class: "afgoer", hidden: true });
  ui.mine = h("section", { class: "min-straf", role: "status", hidden: true });
  ui.shields = h("p", { class: "god-note", hidden: true });
  ui.count = h("h2", { class: "h3" });
  ui.players = h("ul", { class: "styr" });
  ui.pause = h("button", { type: "button", class: "knap stille", onclick: () => send({ type: view?.paused ? "resume" : "pause" }) }, "Pause");
  ui.next = h("button", { type: "button", class: "knap", onclick: next }, "Næste");
  ui.skip = h("button", { type: "button", class: "knap stille", onclick: () =>
    ask("Spring runden over?", "Den giver ingen point, og spillet går videre med det samme.", "Spring over", { type: "skip" }, roundOf(view)) }, "Spring runden over");
  ui.net = makeNetBar();
  ui.confirm = h("dialog", { class: "niveau" });
  ui.main = h("main", { class: "scene rul master" },
    h("div", { class: "spm-tekst" }, h("div", { class: "ord" }, ui.where, ui.title), ui.timer.el), ui.mine, ui.decide, ui.shields, ui.answer,
    h("section", {}, ui.count, ui.players), ui.skip,
    h("button", { type: "button", class: "knap fare", onclick: () =>
      ask("Start et nyt spil?", "Alle point bliver nulstillet. Spillerne bliver i spillet.", "Start nyt spil", { type: "reset" }) }, "Nyt spil"));
  root.replaceChildren(ui.main, h("footer", { class: "bund" }, ui.net.el, ui.pause, ui.next), ui.confirm);
}

// Ét tryk skal kun give ét skridt. Når knappen har fået en ny betydning (fx fra "Åbn for svar nu" til
// "Luk og vis svar"), tæller tryk først igen efter et øjeblik, uanset om det var os eller uret, der skiftede den.
const NEXT_GUARD = 1200;
let nextAt = 0, labelAt = 0;
function next() {
  const now = Date.now();
  if (!view || now - nextAt < 900 || now - labelAt < NEXT_GUARD) return;
  // Åbner eller lukker spørgsmålet sig selv lige om lidt, kunne trykket nå frem for sent og ramme næste skridt
  const soon = view.opensAt ?? view.endsAt;
  if (!view.paused && soon != null && soon - now < 400) return;
  nextAt = now;
  send({ type: "next", step: view?.master?.step });
}

// round: spørgsmålet lukkes af sig selv, hvis spillet er gået videre imens
const roundOf = (v) => v && [v.phase, v.qNo, v.wheel?.round].join();
let askRound = null;
function ask(title, text, yes, action, round = null) {
  askRound = round;
  ui.confirm.replaceChildren(
    h("h2", {}, title), h("p", {}, text),
    h("button", { type: "button", class: "knap fare fyldt", onclick: () => { ui.confirm.close(); send(action); } }, yes),
    h("button", { type: "button", class: "knap stille", onclick: () => ui.confirm.close() }, "Fortryd"));
  ui.confirm.showModal();
}

// Bygger kun et område om, når dets indhold faktisk er ændret (ellers kan en knap forsvinde under fingeren)
const made = new Map();
function rebuild(el, data, build) {
  const key = JSON.stringify(data);
  if (made.get(el) === key) return;
  made.set(el, key);
  el.replaceChildren(...build().flat().filter(Boolean));
}

// ---------- Tegn ----------
const PHASE = {
  lobby: () => "Venter på spillere",
  bet: (v) => `Væddemål: ${v.question.category}`,
  question: (v) => v.question.text,
  reveal: (v) => v.question.text ?? "Facit",
  wheel: () => "Straffehjulet",
  final: () => "Quizzen er slut",
};

function render(v) {
  view = v;
  lastView = Date.now();
  const m = v.master;
  if (!m) return showAccess("Nøglen passer ikke. Scan quizmasterens kode på storskærmen igen.");
  ui.main.inert = false;

  setText(ui.where, v.qNo ? `Spørgsmål ${v.qNo} af ${v.qTotal}` : `Kode ${v.code ?? access.code}`);
  setText(ui.title, PHASE[v.phase](v));
  ui.timer.update(v);
  ui.timer.el.hidden = v.endsAt == null;

  const showAnswer = m.correctText && (v.phase === "question" || v.phase === "reveal");
  ui.answer.hidden = !showAnswer;
  if (showAnswer) rebuild(ui.answer, [m.correctText, v.phase], () => [
    h("p", { class: "svag" }, v.phase === "question" ? "Rigtigt svar (kun dig, der ser det)" : "Rigtigt svar"), h("p", { class: "h3" }, m.correctText)]);

  // "Quizmasteren bestemmer": vent til hjulet er landet på skærmen
  const landed = (id) => { const e = v.wheel?.entries.find((x) => x.pid === id); return !e || Date.now() >= e.spunAt + SPIN_MS; };
  const pending = m.pending.filter((p) => landed(p.pid));
  ui.decide.hidden = !pending.length;
  rebuild(ui.decide, [pending, m.choices, v.wheel?.round], () => pending.map((p) =>
    h("div", { class: "dom-kort" }, h("h2", { class: "h3" }, `Hvad skal ${p.name} have?`),
      h("div", { class: "domme" }, m.choices.map((c) => h("button", { type: "button", onclick: (e) => {
        e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => (b.disabled = true));
        e.currentTarget.classList.add("valgt");
        send({ type: "decide", round: v.wheel.round, pid: p.pid, choice: c.id });
        setTimeout(() => made.delete(ui.decide), 2000); // tegnes igen, hvis valget ikke nåede frem
      } }, c.label))))));

  // Giv folk tid til at bruge deres skjold
  ui.shields.hidden = !m.canShield.length;
  setText(ui.shields, `Kan stadig bruge et skjold: ${m.canShield.join(", ")}`);

  // Straffe til quizmasteren selv
  const mine = v.hits.filter((x) => x.pid === "master" && Date.now() >= x.at);
  const from = (x) => (x.from === "skaal" ? "Fællesskål" : x.from === "master" ? "Dit eget valg" : nameOf(v, x.from));
  ui.mine.hidden = !mine.length;
  rebuild(ui.mine, mine.map((x) => [x.id, x.text]), () => [
    h("h2", { class: "h3" }, mine.length > 1 ? `Du har fået ${mine.length} straffe` : "Du har fået en straf"),
    mine.map((x) => h("p", {}, h("strong", {}, from(x) + ": "), x.text))]);

  // Spillerne
  const here = v.players.filter((p) => !p.away || p.answered).length;
  const doing = { bet: "har satset", question: "har svaret" }[v.phase];
  const spun = v.wheel?.entries.filter((e) => e.index != null) ?? [];
  if (!paintReading()) setText(ui.count, v.phase === "wheel" ? `${spun.length} af ${v.wheel.entries.length} har drejet`
    : doing ? `${v.players.filter((p) => p.answered).length} af ${here} ${doing}` : `${v.players.length} ${v.players.length === 1 ? "spiller" : "spillere"}`);
  rebuild(ui.players, v.players.map((p) => [p.pid, p.name, p.color]), () => v.players.map(playerRow));
  if (!v.players.length) rebuild(ui.players, "tom", () => [h("li", { class: "svag" }, "Ingen er kommet med endnu.")]);
  for (const p of v.players) {
    const row = ui.players.querySelector(`[data-pid="${CSS.escape(p.pid)}"]`);
    if (!row) continue;
    setText(row.querySelector(".pt"), `${num(p.total)} point`);
    const e = v.wheel?.entries.find((x) => x.pid === p.pid);
    const ready = v.phase === "wheel" ? e?.index != null : p.answered;
    let state = "";
    if (p.away) state = "Væk";
    else if (reading(v)) state = "Læser";
    else if (doing) state = ready ? "Klar" : "Mangler";
    else if (v.phase === "wheel" && e) state = !ready ? "Mangler at dreje" : !landed(p.pid) ? "Drejer" : e.result?.status === "pending" ? ({ masterDecides: "Venter på dig", again: "Får et nyt hjul" }[e.result.kind] ?? "Vælger offer") : "Færdig";
    else if (v.phase === "reveal") state = v.reveal.results[p.pid]?.points ? signed(v.reveal.results[p.pid].points) : "";
    const s = row.querySelector(".tilstand");
    setText(s, state);
    s.classList.toggle("klar", state === "Klar" || state === "Færdig");
    s.classList.toggle("mangler", state === "Væk");
  }

  const label = m.nextLabel || "Næste";
  if (ui.next.textContent !== label) {
    setText(ui.next, label);
    labelAt = Date.now();
    ui.next.animate?.([{ opacity: 0.5 }, { opacity: 1 }], { duration: NEXT_GUARD, easing: "ease-in" }); // toner op, til den virker igen
  }
  ui.next.disabled = !m.canNext;
  setText(ui.pause, v.paused ? "Fortsæt" : "Pause");
  ui.pause.classList.toggle("paa", v.paused);
  ui.pause.disabled = !m.canPause;
  ui.skip.hidden = !m.canSkip;
  if (askRound && askRound !== roundOf(v)) { askRound = null; ui.confirm.close(); }
}

// Nedtælling til, at der åbnes for svar
function paintReading() {
  if (!reading(view)) return false;
  setText(ui.count, `Spillerne læser. Åbner om ${Math.max(1, Math.ceil((view.opensAt - Date.now()) / 1000))}`);
  return true;
}

function playerRow(p) {
  const adjust = (delta) => h("button", { type: "button", class: "juster", "aria-label": `${delta > 0 ? "Giv" : "Fjern"} 100 point, ${p.name}`,
    onclick: () => send({ type: "adjust", pid: p.pid, delta }) }, signed(delta));
  return h("li", { "data-pid": p.pid },
    h("span", { class: "prik", style: `background:${colorOf(p)}` }),
    h("div", { class: "hvem" }, h("strong", {}, p.name), h("span", { class: "linje" }, h("span", { class: "pt" }), h("span", { class: "tilstand" }))),
    adjust(-100), adjust(100),
    h("button", { type: "button", class: "juster fjern", "aria-label": `Fjern ${p.name} fra spillet`, onclick: () =>
      ask(`Fjern ${p.name}?`, "Spilleren mister sine point.", "Fjern spiller", { type: "kick", pid: p.pid }) }, "\u00d7"));
}

// ---------- Adgang ----------
function showAccess(message = "") {
  link?.close();
  link = null; view = null;
  const code = h("input", { inputmode: "numeric", autocomplete: "off", required: true });
  const key = h("input", { autocomplete: "off", autocapitalize: "none", spellcheck: "false", required: true });
  code.value = access.code;
  const form = h("form", { class: "join", onsubmit: (e) => {
    e.preventDefault();
    access = { code: code.value.trim(), key: key.value.trim() };
    if (access.code && access.key) begin();
  } },
    h("h1", { class: "h1" }, "Quizmaster"),
    h("p", {}, "Scan quizmasterens QR-kode på storskærmen. Du kan også skrive koden og nøglen her."),
    h("label", { class: "felt" }, "Kode", code), h("label", { class: "felt" }, "Nøgle", key),
    h("div", { class: "fod" }, h("p", { class: "fejl", role: "alert" }, message), h("button", { class: "knap", type: "submit" }, "Forbind")));
  document.getElementById("app").replaceChildren(h("main", { class: "scene rul" }, form));
}

let moved = null; // beskeden om, at spillet er åbent i en anden fane
function onStatus(s) {
  if (s === "flyttet") return showMoved();
  if (view) return ui.net.status(s);
  // Vi har ikke været med endnu, så her er der plads til at sige det i overskriften
  if (s !== "forbundet") setText(ui.title, s === "findes-ikke" ? `Vi kan ikke finde spil ${access.code}. Er storskærmen åben? Vi prøver igen.`
    : s === "afbrudt" ? "Ingen forbindelse. Vi prøver igen." : ui.title.textContent);
}
function showMoved() {
  link?.close();
  link = null;
  if (ui.confirm.open) ui.confirm.close();
  ui.net.reset();
  const app = document.getElementById("app");
  moved = movedScreen(() => {
    moved.remove();
    moved = null;
    app.inert = false;
    begin();
  });
  app.inert = true;
  document.body.append(moved);
}

function begin() {
  store.set("quiz-master", access);
  made.clear();
  view = null;
  buildFrame(document.getElementById("app"));
  ui.main.inert = true;
  setText(ui.title, "Forbinder til storskærmen");
  ui.next.disabled = ui.pause.disabled = true;
  link?.close();
  // Eget id, så samme mobil også kan have været med som spiller
  const mine = connect({ code: access.code, key: access.key, pid: "qm-" + myPid(),
    onView: (v) => link === mine && render(v),
    onStatus: (s) => queueMicrotask(() => link === mine && onStatus(s)) });
  link = mine;
}

keepAwake();
steadyPage();
// Tiden og hjulets landing følger uret, også når der ikke kommer noget nyt
setInterval(() => {
  ui.net?.tick();
  if (!view || moved) return;
  ui.timer.tick();
  if (!view.paused) paintReading();
  if (view.phase === "wheel" && Date.now() - lastView > 400) render(view);
}, 100);

if (demo) {
  store.set = () => {};
  buildFrame(document.getElementById("app"));
  link = await startDemo({ role: "master", onView: render });
} else if (access.code && access.key) begin();
else showAccess();
