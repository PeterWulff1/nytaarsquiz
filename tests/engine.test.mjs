// Kør med: npm test (eller node --test) i projektets mappe
import test from "node:test";
import assert from "node:assert/strict";
import { minSek, createEngine, SPIN_MS } from "../js/engine.js";
import { PROEVE as QUESTIONS } from "../js/proevespoergsmaal.js";
import { QUESTIONS as RIGTIGE } from "../js/questions.js";
import { penalty, LABEL, BOMB_TEXT, BLOCKED, masterChoices } from "../js/content.js";
import { WHEELS, WINNER_AGAIN, TONE } from "../js/hjulfelter.js";

// Fast tilfældighed, så testene altid giver det samme
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function game({ questions = QUESTIONS, players = 5, seed = 1, saved = null, clock = { t: 1_000_000 }, readMs = 0 } = {}) {
  const e = createEngine({ wheelEvery: 5, questions, now: () => clock.t, rng: seeded(seed), saved, readMs });
  const g = {
    e, clock,
    do: (type, rest = {}) => e.dispatch({ type, ...rest }),
    next: () => e.dispatch({ type: "next" }),
    wait: (ms) => { clock.t += ms; return e.tick(); },
    screen: () => e.viewFor("screen"),
    phone: (pid) => e.viewFor("phone", pid),
    master: () => e.viewFor("master"),
    p: (pid) => e.viewFor("screen").players.find((p) => p.pid === pid),
    res: (pid) => e.viewFor("screen").reveal.results[pid],
    // Svar rigtigt eller forkert ud fra det viste
    answer(pid, right = true) {
      const v = g.screen().question;
      return g.do("answer", { pid, q: v.q, value: valueFor(questions[v.q], v, right) });
    },
    entry: (pid) => g.screen().wheel.entries.find((x) => x.pid === pid),
  };
  if (!saved) for (let i = 1; i <= players; i++) g.do("join", { pid: "p" + i, name: "Spiller " + i, drink: 1 });
  return g;
}

function valueFor(q, view, right) {
  if (q.options) return view.options.findIndex((o) => (o === q.options[q.correct]) === right);
  if (q.items) {
    const order = q.items.map((i) => view.items.indexOf(i.label));
    return right ? order : [...order.slice(1), order[0]];
  }
  if (q.type === "taet") return right ? q.answer : q.answer - q.min > q.max - q.answer ? q.min : q.max;
  return right ? { ...q.answer } : { lon: q.answer.lon > 0 ? -170 : 170, lat: 0 };
}

const lyn = (id, x = {}) => ({ id, type: "lyn", category: "K", text: "T", seconds: 20, options: ["a", "b", "c", "d"], correct: 0, bomb: false, ...x });
const vaedde = (id) => ({ ...lyn(id), type: "vaeddemaal", seconds: 30 });
const taet = (id) => ({ id, type: "taet", category: "K", text: "T", seconds: 30, min: 0, max: 400, step: 1, unit: "m", answer: 200 });
const tids = (id) => ({ id, type: "tidslinje", category: "K", text: "T", seconds: 40,
  items: ["w", "x", "y", "z"].map((label, i) => ({ label, when: String(1900 + i) })) });
const kort = (id, map = "verden") => ({ id, type: "kort", category: "K", text: "T", seconds: 40, map, answer: { lon: 10, lat: 0 }, label: "Sted" });
// Efterfulgt af et ekstra spørgsmål, så testspørgsmålet ikke er det sidste (dobbelt)
const one = (q, players = 3) => game({ questions: [q, lyn("slut")], players });
const lynList = (n) => Array.from({ length: n }, (_, i) => lyn("l" + i));

// Spil frem til hjulet. order = pid'er fra bedst til dårligst
function toWheel(g, order) {
  while (g.screen().phase !== "wheel") {
    const { phase } = g.screen();
    if (phase === "question") order.forEach((pid, i) => { g.answer(pid, i < order.length - 1); g.clock.t += 500; });
    if (g.screen().phase !== "wheel") g.next();
  }
}

// ---------- Indhold ----------
for (const [navn, QS, antal] of [["prøve", QUESTIONS, [8, 5, 5, 4, 4]], ["rigtige", RIGTIGE, [9, 5, 4, 4, 4]]]) test(`${navn} spørgsmål følger kontrakten`, () => {
  const count = (t) => QS.filter((q) => q.type === t).length;
  assert.equal(QS.length, 26);
  assert.deepEqual(["lyn", "tidslinje", "taet", "kort", "vaeddemaal"].map(count), antal);
  assert.equal(new Set(QS.map((q) => q.id)).size, 26);
  assert.equal(QS[25].type, "tidslinje");
  assert.equal(QS.filter((q) => q.bomb).length, 3);
  const seconds = { lyn: 20, vaeddemaal: 30, tidslinje: 40, taet: 30, kort: 40 };
  QS.forEach((q, i) => {
    assert.ok(q.text && q.category);
    assert.equal(q.seconds, seconds[q.type]);
    if (q.bomb) assert.equal(q.type, "lyn");
    if (i) assert.notEqual(q.type, QS[i - 1].type);
    if (q.options) assert.ok(new Set(q.options).size === 4 && q.options[q.correct]);
    if (q.items) assert.ok(q.items.length === 4 || q.items.length === 5);
    if (q.type === "taet") assert.ok(q.answer >= q.min && q.answer <= q.max && (q.answer - q.min) % q.step === 0);
    if (q.type === "kort") assert.ok(["verden", "danmark"].includes(q.map) && q.label);
    if (q.map === "danmark") assert.ok(q.answer.lon > 8 && q.answer.lon < 15.3 && q.answer.lat > 54.5 && q.answer.lat < 57.8);
  });
});

test("hjulet kommer efter hvert 3. spørgsmål, 8 gange i alt", () => {
  const e = createEngine({ questions: RIGTIGE, readMs: 0 });
  e.dispatch({ type: "join", pid: "p1", name: "Anna", drink: 1 });
  const efter = [];
  let sidst = "";
  for (let i = 0; i < 400 && e.viewFor("screen").phase !== "final"; i++) {
    const v = e.viewFor("screen");
    if (v.phase === "wheel" && sidst !== "wheel") { efter.push(v.qNo); assert.equal(v.wheel.round, efter.length); }
    sidst = v.phase;
    e.dispatch({ type: "next" });
  }
  assert.deepEqual(efter, [3, 6, 9, 12, 15, 18, 21, 24]);
});

test("et kortspørgsmål kan have flere rigtige steder, og tid vises som min:sek", () => {
  const g = game({ questions: RIGTIGE }); const s = JSON.parse(JSON.stringify(RIGTIGE[4]));
  assert.ok(s.ogsaa.length === 1 && g);
  assert.equal(minSek(224), "3:44"); assert.equal(minSek(5), "0:05");
});

test("hjulene har 8 felter og giver 100 procent", () => {
  for (const w of [...Object.values(WHEELS), WINNER_AGAIN]) {
    assert.equal(Object.keys(w).length, 8);
    assert.equal(Object.values(w).reduce((a, b) => a + b), 100);
    for (const kind of Object.keys(w)) assert.ok(TONE[kind] && LABEL(kind, 1) && LABEL(kind, 2), kind);
  }
});

test("Hygge giver aldrig shots eller ølbong", () => {
  for (const kind of ["sip", "bigSip", "double", "shot", "giveShot", "bong"]) {
    assert.match(penalty(kind, 1), /tår/);
    assert.doesNotMatch(penalty(kind, 1) + LABEL(kind, 1), /shot|bong/i);
  }
  assert.equal(penalty("shot", 2), "Tag en shot");
  assert.equal(penalty("bong", 2), "Tag en ølbong");
  for (const kind of ["sip", "giveShot"]) assert.ok(penalty(kind, "master"));
});

test("et helt spil med 26 spørgsmål og 5 spillere", () => {
  const g = game({ seed: 7 });
  const rng = seeded(99);
  const seen = [];
  assert.equal(g.screen().phase, "lobby");
  assert.equal(g.screen().qNo, 0);
  assert.equal(g.screen().nextWheelIn, 5);
  g.next();
  for (let i = 0; i < 26; i++) {
    const type = QUESTIONS[i].type;
    let v = g.screen();
    assert.equal(v.qNo, i + 1);
    assert.equal(v.final, i === 25);
    if (type === "vaeddemaal") {
      assert.equal(v.phase, "bet");
      assert.equal(v.duration, 20000);
      assert.equal(v.question.text, null);
      assert.equal(v.question.options, null);
      for (const p of v.players) assert.ok(g.do("bet", { pid: p.pid, q: i, amount: 150 }));
      seen.push("bet");
      v = g.screen();
    }
    assert.equal(v.phase, "question");
    assert.equal(v.endsAt - v.now, QUESTIONS[i].seconds * 1000);
    seen.push("question");
    if (i % 3 === 2) {
      g.answer("p1");
      g.wait(QUESTIONS[i].seconds * 1000 + 401); // tiden løber ud
    } else {
      for (const p of v.players) { g.clock.t += 700; assert.ok(g.answer(p.pid, rng() < 0.6)); }
    }
    v = g.screen();
    assert.equal(v.phase, "reveal");
    assert.equal(v.endsAt, null);
    assert.equal(Object.keys(v.reveal.results).length, 5);
    seen.push("reveal");
    g.next();
    if ([5, 10, 15, 20, 25].includes(i + 1)) {
      v = g.screen();
      assert.equal(v.phase, "wheel");
      assert.equal(v.wheel.round, (i + 1) / 5);
      assert.equal(v.nextWheelIn, i + 1 < 25 ? 5 : null);
      for (const p of v.players) assert.ok(g.do("spin", { pid: p.pid, round: v.wheel.round }));
      assert.equal(g.wait(SPIN_MS), true);
      // "Drej igen" giver et nyt hjul efter lidt tid
      g.wait(2000);
      for (const x of g.screen().wheel.entries) if (x.index === null) assert.ok(g.do("spin", { pid: x.pid, round: v.wheel.round }));
      g.wait(SPIN_MS);
      for (const x of g.screen().wheel.entries) {
        if (x.result.status === "done") continue;
        if (x.result.kind === "steal") assert.ok(g.do("target", { pid: x.pid, round: v.wheel.round, target: x.pid === "p1" ? "p2" : "p1" }));
        else if (x.result.kind.startsWith("give")) assert.ok(g.do("target", { pid: x.pid, round: v.wheel.round, target: "master" }));
        else {
          assert.ok(g.master().master.pending.some((m) => m.pid === x.pid));
          assert.ok(g.do("decide", { pid: x.pid, round: v.wheel.round, choice: "task" }));
        }
      }
      assert.equal(g.screen().wheel.done, true);
      seen.push("wheel");
      g.next();
      assert.ok(g.screen().players.every((p) => p.roundPoints === 0));
    }
  }
  const v = g.screen();
  assert.equal(v.phase, "final");
  assert.equal(seen.filter((s) => s === "wheel").length, 5);
  assert.equal(seen.filter((s) => s === "bet").length, 4);
  assert.ok(v.players.some((p) => p.total > 0));
  assert.equal(Math.min(...v.players.map((p) => p.rank)), 1);
  assert.equal(g.next(), false);
  g.do("reset");
  assert.equal(g.screen().phase, "lobby");
  assert.ok(g.screen().players.length === 5 && g.screen().players.every((p) => p.total === 0));
});

test("next alene kan drive hele spillet, også med rigtige tilfældige tal", () => {
  for (let seed = 0; seed < 25; seed++) {
    const g = game({ seed });
    let n = 0;
    while (g.next()) assert.ok(++n < 200);
    assert.equal(g.screen().phase, "final");
  }
});

test("lobby kræver en spiller", () => {
  const g = game({ players: 0 });
  assert.equal(g.next(), false);
  assert.equal(g.master().master.canNext, false);
});

test("nextWheelIn tæller ned", () => {
  const g = game({ questions: lynList(7), players: 1 });
  g.next();
  assert.equal(g.screen().nextWheelIn, 5);
  g.next();
  assert.equal(g.screen().nextWheelIn, 4);
  for (let i = 0; i < 8; i++) g.next();
  assert.equal(g.screen().qNo, 5);
  assert.equal(g.screen().nextWheelIn, 0);
});

// ---------- Point ----------
test("lyn: 800 + 200·t", () => {
  const g = one(lyn("a"));
  g.next();
  g.answer("p1");
  g.clock.t += 10000;
  g.answer("p2");
  g.answer("p3", false);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).points), [1000, 900, 0]);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).share), [1, 1, 0]);
  assert.equal(g.p("p2").total, 900);
  assert.equal(g.p("p2").roundPoints, 900);
  assert.equal(g.p("p2").rank, 2);
});

test("tidslinje: andel rigtige pladser", () => {
  const g = one(tids("a"));
  g.next();
  const v = g.screen().question;
  const right = valueFor(tids("a"), v, true);
  g.clock.t += 20000; // t = 0,5
  g.do("answer", { pid: "p1", q: 0, value: right });
  g.do("answer", { pid: "p2", q: 0, value: [right[1], right[0], right[2], right[3]] });
  g.answer("p3", false);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).points), [900, 450, 0]);
  assert.equal(g.res("p1").ok, true);
  assert.equal(g.res("p2").ok, false);
  assert.equal(g.res("p2").share, 0.5);
  assert.deepEqual(g.screen().reveal.correct, right);
  assert.deepEqual(right.map((i) => g.screen().reveal.whens[i]), ["1900", "1901", "1902", "1903"]);
});

test("tidslinjen vises aldrig i rigtig rækkefølge fra start", () => {
  for (let seed = 0; seed < 200; seed++) {
    const g = game({ questions: [tids("a")], players: 1, seed });
    g.next();
    assert.notDeepEqual(g.screen().question.items, ["w", "x", "y", "z"]);
  }
});

test("taet: nærhed, bonus til nærmeste, delt ved lige", () => {
  const g = one(taet("a"));
  g.next();
  g.clock.t += 15000; // t = 0,5
  g.do("answer", { pid: "p1", q: 0, value: 200 });
  g.do("answer", { pid: "p2", q: 0, value: 250 }); // c = 0,5
  g.do("answer", { pid: "p3", q: 0, value: 400 });
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).points), [1000, 450, 0]);
  assert.equal(g.res("p2").distance, 50);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).ok), [true, false, false]);

  const h = one(taet("a"));
  h.next();
  h.clock.t += 15000;
  h.do("answer", { pid: "p1", q: 0, value: 190 });
  h.do("answer", { pid: "p2", q: 0, value: 210 }); // 0,9·900 + 50
  h.do("answer", { pid: "p3", q: 0, value: 0 });
  assert.deepEqual(["p1", "p2", "p3"].map((p) => h.res(p).points), [860, 860, 0]);
});

test("kort: afstand i km med skala efter kortet", () => {
  for (const [map, scale] of [["verden", 3000], ["danmark", 150]]) {
    const g = one(kort("a", map));
    g.next();
    const deg = scale / 2 / ((Math.PI * 6371) / 180);
    g.do("answer", { pid: "p1", q: 0, value: { lon: 10, lat: 0 } });
    g.do("answer", { pid: "p2", q: 0, value: { lon: 10 + deg, lat: 0 } });
    g.do("answer", { pid: "p3", q: 0, value: { lon: -170, lat: 0 } });
    assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).points), [1000, 500, 0]);
    assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).ok), [true, false, false]);
    assert.ok(Math.abs(g.res("p2").distance - scale / 2) < 0.2);
    assert.equal(g.screen().reveal.label, "Sted");
  }
});

test("væddemål: gevinst, tab og total aldrig under 0", () => {
  const g = one(vaedde("a"));
  g.do("adjust", { pid: "p1", delta: 1000 });
  g.do("adjust", { pid: "p2", delta: 1000 });
  g.next();
  g.do("bet", { pid: "p1", q: 0, amount: 500 });
  g.do("bet", { pid: "p2", q: 0, amount: 300 });
  g.do("bet", { pid: "p3", q: 0, amount: 200 });
  assert.equal(g.screen().phase, "question");
  g.clock.t += 15000;
  g.answer("p1");
  g.answer("p2", false);
  g.answer("p3", false);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).points), [550, -300, 0]);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.res(p).bet), [500, 300, 200]);
  assert.deepEqual(["p1", "p2", "p3"].map((p) => g.p(p).total), [1550, 700, 0]);
});

test("grænser for indsats", () => {
  const g = one(vaedde("a"), 4);
  g.do("adjust", { pid: "p1", delta: 1234 });
  g.next();
  assert.equal(g.phone("p1").me.betMin, 100);
  assert.equal(g.phone("p1").me.betMax, 610);
  assert.equal(g.phone("p2").me.betMax, 200);
  for (const amount of ["200", NaN, null, undefined, Infinity]) assert.equal(g.do("bet", { pid: "p1", q: 0, amount }), false);
  g.do("bet", { pid: "p1", q: 0, amount: 99999 });
  g.do("bet", { pid: "p2", q: 0, amount: -50 });
  g.do("bet", { pid: "p3", q: 0, amount: 157 });
  assert.equal(g.do("bet", { pid: "p1", q: 0, amount: 100 }), false);
  assert.deepEqual(["p1", "p2", "p3", "p4"].map((p) => g.phone(p).me.bet), [610, 100, 150, null]);
  g.wait(20401);
  assert.equal(g.screen().phase, "question");
  assert.equal(g.phone("p4").me.bet, 100); // mindsteindsats uden valg
});

test("sidste spørgsmål giver dobbelt gevinst, men ikke dobbelt tab", () => {
  const g = game({ questions: [vaedde("a")], players: 2 });
  g.do("adjust", { pid: "p2", delta: 1000 });
  g.next();
  g.next();
  assert.equal(g.screen().final, true);
  g.answer("p1");
  g.answer("p2", false);
  assert.equal(g.res("p1").points, 400);
  assert.equal(g.res("p2").points, -100);
});

test("den sidste ved hjulet får x1,25 på kun ét spørgsmål", () => {
  const g = game({ questions: lynList(8), players: 3 });
  toWheel(g, ["p1", "p2", "p3"]);
  g.next(); g.next();
  assert.equal(g.phone("p3").me.boost, true);
  assert.equal(g.phone("p1").me.boost, false);
  g.answer("p1"); g.answer("p2"); g.answer("p3");
  assert.equal(g.res("p1").points, 1000);
  assert.equal(g.res("p3").points, 1250);
  g.next();
  assert.equal(g.phone("p3").me.boost, false);
  g.answer("p3");
  g.next();
  assert.equal(g.res("p3").points, 1000);
});

// ---------- Hjul ----------
test("trin fordeles jævnt med 1, 2, 5 og 8 spillere", () => {
  const expected = { 1: [3], 2: [1, 5], 5: [1, 2, 3, 4, 5], 8: [1, 2, 2, 3, 3, 4, 4, 5] };
  for (const [n, tiers] of Object.entries(expected)) {
    const g = game({ questions: lynList(6), players: +n });
    const order = g.screen().players.map((p) => p.pid).reverse();
    toWheel(g, order);
    const entries = g.screen().wheel.entries;
    if (+n > 1) assert.deepEqual(entries.map((e) => e.pid), order);
    assert.deepEqual(entries.map((e) => e.tier), tiers.map((t) => t), `${n} spillere`);
  }
});

test("felter: rigtige andele, tekst og farve", () => {
  const g = game({ questions: lynList(6) });
  toWheel(g, ["p1", "p2", "p3", "p4", "p5"]);
  for (const { tier, slices } of g.screen().wheel.entries) {
    assert.deepEqual(Object.fromEntries(slices.map((x) => [x.kind, x.share])), WHEELS[tier]);
    for (const x of slices) assert.deepEqual([x.tone, x.label], [TONE[x.kind], LABEL(x.kind, 1)]);
  }
});

test("felterne rammes lige så ofte, som de fylder", () => {
  const hits = {};
  const n = 4000;
  for (let seed = 0; seed < n; seed++) {
    const g = game({ questions: lynList(6), players: 1, seed });
    toWheel(g, ["p1"]);
    g.do("spin", { pid: "p1", round: 1 });
    const { kind } = g.entry("p1").result;
    hits[kind] = (hits[kind] || 0) + 1;
  }
  for (const [kind, share] of Object.entries(WHEELS[3])) assert.ok(Math.abs((hits[kind] / n) * 100 - share) < 2.5, `${kind} ${hits[kind]}`);
});

test("samme førsteplads to hjul i træk giver det hårde vinderhjul", () => {
  const g = game({ questions: lynList(16) });
  const shares = (pid) => Object.fromEntries(g.entry(pid).slices.map((x) => [x.kind, x.share]));
  toWheel(g, ["p1", "p2", "p3", "p4", "p5"]);
  assert.equal(g.entry("p1").streak, false);
  g.next(); g.next();
  toWheel(g, ["p1", "p2", "p3", "p4", "p5"]);
  assert.equal(g.entry("p1").streak, true);
  assert.deepEqual(shares("p1"), WINNER_AGAIN);
  g.next(); g.next();
  toWheel(g, ["p2", "p1", "p3", "p4", "p5"]);
  assert.ok(g.screen().wheel.entries.every((e) => !e.streak));
  assert.deepEqual(shares("p2"), WHEELS[1]);
});

test("trøstehjul, når den samme er sidst igen", () => {
  const g = game({ questions: lynList(16) });
  const order = ["p1", "p2", "p3", "p4", "p5"];
  toWheel(g, order);
  assert.equal(g.entry("p5").tier, 5);
  assert.equal(g.entry("p5").comfort, false);
  g.next(); g.next();
  toWheel(g, order);
  assert.equal(g.entry("p5").tier, 4);
  assert.equal(g.entry("p5").comfort, true);
  g.next(); g.next();
  toWheel(g, ["p1", "p2", "p3", "p5", "p4"]);
  assert.equal(g.entry("p4").tier, 5);
  assert.equal(g.entry("p4").comfort, false);
});

// Find et spil, hvor p1's drejning rammer den ønskede slags. place = p1's placering (0, 1 eller 2 af 3)
function spinUntil(kind, { setup = () => {}, place = 1 } = {}) {
  for (let seed = 0; seed < 3000; seed++) {
    const g = game({ questions: lynList(11), players: 3, seed });
    setup(g);
    const order = ["p2", "p3"];
    order.splice(place, 0, "p1");
    toWheel(g, order);
    g.do("spin", { pid: "p1", round: 1 });
    if (g.entry("p1").result.kind === kind) return g;
  }
  throw new Error("fandt ikke " + kind);
}
const hitsOn = (g, pid) => g.screen().hits.filter((h) => h.pid === pid);

test("drejning: én gang, passer til feltet, og tick melder, når hjulet stopper", () => {
  const g = game({ questions: lynList(6), players: 2 });
  toWheel(g, ["p1", "p2"]);
  assert.equal(g.entry("p1").index, null);
  assert.equal(g.entry("p1").result, null);
  assert.equal(g.do("spin", { pid: "p1", round: 2 }), false);
  assert.equal(g.do("spin", { pid: "x", round: 1 }), false);
  assert.equal(g.do("spin", { pid: "p1", round: 1 }), true);
  assert.equal(g.do("spin", { pid: "p1", round: 1 }), false);
  const e = g.entry("p1");
  assert.equal(e.slices[e.index].kind, e.result.kind);
  assert.equal(e.spunAt, g.clock.t);
  assert.equal(g.p("p1").answered, true);
  assert.equal(g.p("p2").answered, false);
  assert.equal(g.wait(SPIN_MS - 1), false);
  assert.equal(g.wait(1), true);
  assert.equal(g.wait(1), false);
});

test("give: vælg offer, teksten følger modtageren", () => {
  const g = spinUntil("give", { setup: (g) => g.do("drink", { pid: "p2", drink: 2 }) });
  assert.equal(g.entry("p1").result.status, "pending");
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "p1" }), false);
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "findes-ikke" }), false);
  assert.equal(g.do("target", { pid: "p1", round: 9, target: "p2" }), false);
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "p2" }), true);
  assert.deepEqual(g.entry("p1").result, { kind: "give", status: "done", target: "p2", text: "Tag 2 tårer" });
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "master" }), false);
  g.do("drink", { pid: "p2", drink: 1 }); // offeret skifter niveau: straffen skifter med
  assert.equal(g.entry("p1").result.text, "Tag 1 tår");
});

test("giv shot: en shot på Fest, tårer på Hygge", () => {
  const g = spinUntil("giveShot", { place: 0, setup: (g) => g.do("drink", { pid: "p2", drink: 2 }) });
  g.do("target", { pid: "p1", round: 1, target: "p2" });
  assert.equal(g.entry("p1").result.text, "Tag en shot");
  g.do("drink", { pid: "p2", drink: 1 });
  assert.equal(g.entry("p1").result.text, "Tag 3 tårer");
});

test("masterDecides og masterDrinks", () => {
  const g = spinUntil("masterDecides", { place: 2 });
  assert.deepEqual(g.master().master.pending, []); // hjulet drejer stadig
  g.wait(SPIN_MS);
  assert.deepEqual(g.master().master.pending, [{ pid: "p1", name: "Spiller 1" }]);
  assert.equal(g.do("decide", { pid: "p1", round: 1, choice: "vrøvl" }), false);
  assert.equal(g.do("decide", { pid: "p1", round: 1, choice: "bigSip" }), true);
  assert.deepEqual([g.entry("p1").result.text, g.entry("p1").result.status], ["Tag 2 tårer", "done"]);
  const h = spinUntil("masterDrinks");
  assert.equal(h.entry("p1").result.status, "done");
  assert.equal(hitsOn(h, "master").length, 1);
});

test("fællesskål rammer alle, også quizmasteren", () => {
  const g = spinUntil("skaal");
  for (const pid of ["p1", "p2", "p3", "master"]) assert.equal(hitsOn(g, pid).length, 1);
});

test("tyveri: op til 200 point, kun fra spillere", () => {
  const g = spinUntil("steal", { place: 0 });
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "master" }), false);
  const [a, b] = [g.p("p1").total, g.p("p2").total];
  assert.equal(g.do("target", { pid: "p1", round: 1, target: "p2" }), true);
  assert.deepEqual([g.p("p1").total, g.p("p2").total], [a + 200, b - 200]);
  const h = spinUntil("steal", { place: 0 });
  h.do("adjust", { pid: "p2", delta: 50 - h.p("p2").total });
  h.do("target", { pid: "p1", round: 1, target: "p2" });
  assert.equal(h.p("p2").total, 0);
  assert.equal(h.entry("p1").result.text, "Stjæler 50 point");
});

test("drej igen: et dårligere hjul uden feltet, og kun én gang", () => {
  for (const [place, tier] of [[1, 4], [2, 5]]) {
    const g = spinUntil("again", { place });
    assert.equal(g.do("spin", { pid: "p1", round: 1 }), false);
    g.wait(SPIN_MS + 1000);
    assert.equal(g.entry("p1").respin, false);
    g.wait(1000);
    const e = g.entry("p1");
    assert.deepEqual([e.respin, e.index, e.tier], [true, null, tier]);
    assert.ok(e.slices.length === 7 && e.slices.every((x) => x.kind !== "again"));
    assert.ok(Math.abs(e.slices.reduce((sum, x) => sum + x.share, 0) - 100) < 1e-9);
    assert.equal(g.screen().wheel.done, false);
    assert.equal(g.do("spin", { pid: "p1", round: 1 }), true);
  }
});

test("skjold: gemmes, afslører ikke hjulet og blokerer én straf", () => {
  const g = spinUntil("shield");
  assert.equal(g.phone("p1").me.shield, false); // hjulet drejer stadig
  g.wait(SPIN_MS);
  assert.equal(g.phone("p1").me.shield, true);
  while (!hitsOn(g, "p1").length) { g.next(); if (g.screen().phase === "question") g.answer("p1", false); if (g.screen().phase === "final") return; }
  const [hit] = hitsOn(g, "p1");
  assert.equal(g.do("shield", { pid: "p2", id: hit.id }), false);
  g.wait(SPIN_MS);
  assert.ok(g.master().master.canShield.includes("Spiller 1"));
  assert.equal(g.do("shield", { pid: "p1", id: hit.id }), true);
  assert.equal(hitsOn(g, "p1")[0].blocked, true);
  assert.equal(g.phone("p1").me.shield, false);
  assert.equal(g.do("shield", { pid: "p1", id: hit.id }), false);
});

test("skjold mod en modtaget straf vises hos giveren", () => {
  const g = spinUntil("give");
  const S = JSON.parse(g.e.serialize());
  S.players.find((p) => p.pid === "p2").shield = true;
  const h = game({ questions: lynList(11), saved: S, clock: g.clock });
  h.do("target", { pid: "p1", round: 1, target: "p2" });
  h.wait(SPIN_MS);
  assert.equal(h.do("shield", { pid: "p2", id: hitsOn(h, "p2")[0].id }), true);
  assert.equal(h.entry("p1").result.text, BLOCKED);
});

test("dobbelt eller fri afgøres på næste spørgsmål", () => {
  for (const right of [true, false]) {
    const old = spinUntil("sip");
    const S = JSON.parse(old.e.serialize());
    S.players.find((p) => p.pid === "p1").double = true;
    const g = game({ questions: lynList(11), saved: S, clock: old.clock });
    ["p1", "p2", "p3"].forEach((pid) => g.do("connected", { pid, connected: true }));
    while (g.screen().phase === "wheel") g.next();
    assert.equal(g.phone("p1").me.double, true);
    ["p1", "p2", "p3"].forEach((pid) => g.answer(pid, pid !== "p1" || right));
    assert.equal(g.res("p1").double, right ? "free" : "hit");
    assert.equal(g.res("p1").doubleText, right ? null : "Tag 2 tårer");
    g.next();
    assert.equal(g.phone("p1").me.double, false);
  }
});

test("next i hjulet gør resten færdig og går først derefter videre", () => {
  const g = game({ questions: lynList(6) });
  toWheel(g, ["p1", "p2", "p3", "p4", "p5"]);
  g.do("spin", { pid: "p1", round: 1 });
  g.next();
  const v = g.screen();
  assert.equal(v.phase, "wheel");
  assert.equal(v.wheel.done, true);
  assert.ok(v.wheel.entries.every((e) => e.result.status === "done" && e.result.text && e.result.target !== e.pid));
  g.next();
  assert.equal(g.screen().phase, "question");
});

// ---------- Bombe ----------
// Spil bombespørgsmålet, til p1 får det ønskede handicap
function bombUntil(kind, rest) {
  for (let seed = 0; seed < 200; seed++) {
    const g = game({ questions: [lyn("b", { bomb: true }), ...rest], players: 2, seed });
    g.next();
    assert.equal("bomb" in g.screen().question, false);
    g.answer("p2");
    g.next();
    assert.equal(g.screen().reveal.bomb, true);
    assert.equal(g.res("p2").bombHit, null);
    if (g.res("p1").bombHit === kind) return g;
  }
  throw new Error("fandt ikke " + kind);
}

test("bombe: halv tid gælder næste spørgsmål og kun det", () => {
  const g = bombUntil("halfTime", [taet("t"), lyn("u"), lyn("v")]);
  g.next();
  const v = g.phone("p1");
  assert.deepEqual(v.me.handicaps, ["halfTime"]);
  assert.equal(v.me.endsAt - v.now, 15000);
  assert.equal(v.endsAt - v.now, 30000);
  assert.equal(g.phone("p2").me.endsAt, v.endsAt);
  g.clock.t += 7500; // halvdelen af p1's egen tid
  g.do("answer", { pid: "p1", q: 1, value: 200 });
  g.next();
  assert.equal(g.res("p1").points, 1000); // 800 + 100 + 100 for nærmest
  g.next();
  assert.deepEqual(g.phone("p1").me.handicaps, []);
});

test("halv tid: svar efter egen frist afvises, og der ventes ikke på spilleren", () => {
  const g = bombUntil("halfTime", [lyn("t"), lyn("u")]);
  g.next();
  g.clock.t += 10401;
  assert.equal(g.answer("p1"), false);
  g.answer("p2");
  assert.equal(g.screen().phase, "reveal");
});

test("bombe: blur og swap gemmes til et spørgsmål med svarmuligheder", () => {
  for (const kind of ["blur", "swap"]) {
    const g = bombUntil(kind, [taet("t"), kort("k"), tids("i"), vaedde("v"), lyn("u")]);
    for (let i = 0; i < 3; i++) {
      g.next();
      assert.deepEqual(g.phone("p1").me.handicaps, []);
      g.next();
    }
    g.next();
    assert.equal(g.screen().phase, "bet");
    assert.deepEqual(g.phone("p1").me.handicaps, []);
    g.next();
    assert.deepEqual(g.phone("p1").me.handicaps, [kind]);
    assert.deepEqual(g.phone("p2").me.handicaps, []);
    g.next(); g.next();
    assert.deepEqual(g.phone("p1").me.handicaps, []);
  }
});

test("bomben rammer aldrig med et handicap, der ikke kan bruges", () => {
  for (let seed = 0; seed < 60; seed++) {
    const g = game({ questions: [lyn("b", { bomb: true }), taet("t")], players: 4, seed });
    g.next(); g.next();
    for (const r of Object.values(g.screen().reveal.results)) assert.ok(["sip", "halfTime"].includes(r.bombHit));
  }
});

// ---------- Facit må ikke lække ----------
test("facit findes ikke i phone- og screen-view før reveal", () => {
  const g = game({ seed: 3 });
  g.next();
  const allowed = ["q", "type", "category", "text", "options", "items", "min", "max", "step", "unit", "map", "skjul"];
  while (g.screen().phase !== "final") {
    const { phase, qNo } = g.screen();
    if (phase === "bet" || phase === "question") {
      const q = QUESTIONS[qNo - 1];
      if (phase === "question") g.answer("p1");
      for (const v of [g.screen(), g.phone("p1"), g.phone("p2")]) {
        assert.equal(v.reveal, null);
        assert.equal(v.master, null);
        assert.ok(Object.keys(v.question).every((k) => allowed.includes(k)));
        assert.ok(!v.question.items || v.question.items.every((i) => typeof i === "string"));
        const { me, ...rest } = v;
        const text = JSON.stringify(rest);
        assert.doesNotMatch(text, /"(correct|answer|when|whens|bomb|label|correctText)"/);
        if (phase === "bet") assert.ok(!text.includes(JSON.stringify(q.text)));
        if (me?.pid === "p2") assert.equal(me.answer, null);
      }
      assert.equal(g.screen().me, null);
      if (phase === "question") assert.ok(g.master().master.correctText);
      else assert.equal(g.master().master.correctText, null);
    }
    g.next();
  }
});

test("svarmulighederne blandes, og correct passer til det viste", () => {
  const places = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const g = game({ questions: [lyn("a")], players: 1, seed });
    g.next(); g.next();
    const v = g.screen();
    assert.equal(v.question.options[v.reveal.correct], "a");
    places.add(v.reveal.correct);
  }
  assert.equal(places.size, 4);
});

// ---------- Sene, dobbelte og ugyldige handlinger ----------
test("frist: 400 ms ekstra, og kun første svar tæller", () => {
  const g = one(lyn("a"));
  g.next();
  assert.equal(g.answer("p1"), true);
  assert.equal(g.answer("p1", false), false);
  assert.equal(g.wait(20400), false);
  assert.equal(g.answer("p2"), true);
  g.clock.t += 1;
  assert.equal(g.answer("p3"), false);
  assert.equal(g.e.tick(), true);
  assert.equal(g.screen().phase, "reveal");
  assert.equal(g.res("p2").points, 800);
  assert.equal(g.res("p3").value, null);
  assert.equal(g.answer("p3"), false);
});

test("ugyldige handlinger ignoreres uden at kaste", () => {
  const junk = [undefined, null, 5, "next", {}, [], { type: "vrøvl" }, { type: "toString" }, { type: "__proto__" }, { type: "constructor" },
    { type: "join" }, { type: "join", pid: "master", name: "x" }, { type: "join", pid: "__proto__", name: "x" },
    { type: "join", pid: "ny", name: "   " }, { type: "join", pid: "ny", name: { a: 1 } }, { type: "join", pid: 7, name: "x" },
    { type: "connected", pid: "p1" }, { type: "connected", pid: "x", connected: true }, { type: "drink", pid: "p1", drink: 3 },
    { type: "drink", pid: "x", drink: 1 }, { type: "answer" }, { type: "bet" }, { type: "spin" }, { type: "target" }, { type: "decide" },
    { type: "kick" }, { type: "resume" }, { type: "adjust", pid: "p1", delta: "5" }, { type: "adjust", pid: "p1", delta: NaN },
    { type: "adjust", pid: "p1", delta: -50 }];
  const g = game({ questions: [vaedde("a"), ...lynList(5)] });
  const steps = [0, ...Array(12).fill(1)];
  for (const step of steps) {
    if (step) g.next();
    const before = JSON.stringify(g.screen());
    for (const a of junk) assert.equal(g.e.dispatch(a), false, JSON.stringify(a));
    assert.equal(JSON.stringify(g.screen()), before);
  }
  assert.equal(g.screen().phase, "wheel");
});

test("ugyldige svar for hver type afvises", () => {
  const cases = [
    [lyn("a"), [-1, 4, 1.5, "0", null, undefined, [0]]],
    [tids("a"), [[0, 1, 2], [0, 0, 1, 2], [0, 1, 2, 4], "0123", null, { length: 4 }, [0, 1, 2, "3"]]],
    [taet("a"), [-1, 401, NaN, Infinity, "200", null]],
    [kort("a"), [null, {}, { lon: 1 }, { lon: 181, lat: 0 }, { lon: 0, lat: 91 }, { lon: "1", lat: "2" }, NaN]],
  ];
  for (const [q, values] of cases) {
    const g = one(q);
    g.next();
    for (const value of values) assert.equal(g.do("answer", { pid: "p1", q: 0, value }), false, `${q.type} ${JSON.stringify(value)}`);
    assert.equal(g.do("answer", { pid: "p1", q: 1, value: valueFor(q, g.screen().question, true) }), false);
    assert.equal(g.do("answer", { pid: "ukendt", q: 0, value: 0 }), false);
    assert.equal(g.answer("p1"), true);
  }
});

test("et view kan ikke bruges til at ændre motoren", () => {
  const g = game();
  g.screen().players[0].total = 9999;
  assert.equal(g.p("p1").total, 0);
});

// ---------- Pause ----------
test("pause bevarer den resterende tid, også for tidsbonus", () => {
  const g = one(lyn("a"));
  g.next();
  g.clock.t += 5000;
  g.answer("p1");
  assert.equal(g.do("pause"), true);
  assert.equal(g.do("pause"), false);
  assert.equal(g.wait(600000), false);
  let v = g.screen();
  assert.equal(v.paused, true);
  assert.equal(v.endsAt - v.now, 15000);
  assert.equal(g.phone("p2").me.endsAt, v.endsAt);
  assert.equal(g.answer("p2"), false);
  assert.equal(g.do("resume"), true);
  assert.equal(g.do("resume"), false);
  v = g.screen();
  assert.equal(v.endsAt - v.now, 15000);
  assert.equal(v.duration, 20000);
  g.clock.t += 5000;
  g.answer("p2");
  g.next();
  assert.equal(g.res("p1").points, 950);
  assert.equal(g.res("p2").points, 900);
  assert.equal(g.do("pause"), true);
});

test("next under pause lukker spørgsmålet, og pausen er væk", () => {
  const g = one(vaedde("a"));
  g.next();
  g.do("pause");
  g.next();
  assert.equal(g.screen().phase, "question");
  assert.equal(g.screen().paused, false);
});

// ---------- Forbindelse og spillere ----------
test("genforbindelse bevarer point og farve", () => {
  const g = one(lyn("a"));
  g.next();
  g.answer("p1");
  g.do("connected", { pid: "p1", connected: false });
  assert.equal(g.p("p1").connected, false);
  g.next();
  assert.equal(g.do("join", { pid: "p1", name: "Nyt navn", drink: 2 }), true);
  const p = g.p("p1");
  assert.deepEqual([p.total, p.color, p.name, p.drink, p.connected], [1000, 0, "Nyt navn", 2, true]);
  assert.equal(g.screen().players.length, 3);
});

test("spørgsmålet lukker, når alle forbundne har svaret", () => {
  const g = one(lyn("a"));
  g.next();
  g.answer("p1"); g.answer("p2");
  assert.equal(g.screen().phase, "question");
  g.do("connected", { pid: "p3", connected: false });
  assert.equal(g.screen().phase, "question"); // mobilen får 10 sekunder til at komme tilbage
  g.wait(11000);
  assert.equal(g.screen().phase, "reveal");
});

test("er alle afbrudt, venter spørgsmålet på uret", () => {
  const g = one(lyn("a"));
  g.next();
  for (const pid of ["p1", "p2", "p3"]) g.do("connected", { pid, connected: false });
  assert.equal(g.wait(1000), false);
  assert.equal(g.wait(20000), true);
  assert.equal(g.screen().phase, "reveal");
});

test("højst 16 spillere, unikke farver, og en ny kan komme med midt i", () => {
  const g = game({ players: 17 });
  assert.equal(g.screen().players.length, 16);
  g.do("kick", { pid: "p3" });
  g.next();
  assert.ok(g.do("join", { pid: "ny", name: "Ny", drink: 2 }));
  assert.equal(g.p("ny").color, 2);
  assert.equal(new Set(g.screen().players.map((p) => p.color)).size, 16);
  assert.equal(g.answer("ny"), true);
});

test("fjern en spiller midt i et spørgsmål", () => {
  const g = one(lyn("a"));
  g.next();
  g.answer("p1"); g.answer("p2");
  assert.ok(g.do("kick", { pid: "p3" }));
  assert.equal(g.screen().phase, "reveal");
  assert.deepEqual(Object.keys(g.screen().reveal.results), ["p1", "p2"]);
  assert.equal(g.phone("p3").me, null);
  g.do("kick", { pid: "p2" });
  assert.deepEqual(Object.keys(g.screen().reveal.results), ["p1"]);
});

test("fjern en spiller midt i hjulet", () => {
  const g = spinUntil("give");
  g.do("target", { pid: "p1", round: 1, target: "p2" });
  g.do("kick", { pid: "p2" });
  assert.equal(g.entry("p2"), undefined);
  assert.equal(g.entry("p1").result.status, "pending");
  assert.equal(g.entry("p1").result.target, null);
  assert.ok(g.do("target", { pid: "p1", round: 1, target: "p3" }));
  g.do("kick", { pid: "p3" });
  g.do("target", { pid: "p1", round: 1, target: "master" });
  assert.equal(g.screen().wheel.done, true);
  g.next();
  assert.equal(g.screen().phase, "question");
  for (const role of ["screen", "master"]) assert.ok(g.e.viewFor(role));
});

// ---------- Gem og genskab ----------
test("gem og genskab i hver fase", () => {
  const g = game({ seed: 11 });
  const phases = new Set();
  const same = (v) => JSON.stringify({
    ...v, now: 0, endsAt: 0, paused: 0, players: v.players.map((p) => ({ ...p, connected: 0, shield: 0 })), // skjold vises først, når hjulet er stoppet
  });
  for (let n = 0; ; n++) {
    if (n % 2 && g.screen().phase === "question") { g.clock.t += 3000; g.answer("p1"); }
    if (g.screen().phase === "wheel" && !g.screen().wheel.done) g.do("spin", { pid: "p2", round: g.screen().wheel.round });
    const before = g.screen();
    phases.add(before.phase);
    for (const saved of [g.e.serialize(), JSON.parse(g.e.serialize())]) {
      const h = game({ saved, clock: { t: g.clock.t + 3_600_000 } }); // en time senere
      const after = h.screen();
      const running = before.phase === "bet" || before.phase === "question";
      assert.equal(same(after), same(before));
      assert.equal(after.paused, running);
      assert.ok(after.players.every((p) => !p.connected));
      if (running) {
        assert.equal(after.endsAt - after.now, before.endsAt - before.now);
        assert.equal(h.e.tick(), false);
        assert.ok(h.do("resume"));
        assert.equal(h.screen().phase, before.phase);
      }
      while (h.next());
      assert.equal(h.screen().phase, "final");
    }
    if (!g.next()) break;
  }
  assert.deepEqual([...phases].sort(), ["bet", "final", "lobby", "question", "reveal", "wheel"]);
});

test("genskab under pause, og ødelagt gem starter forfra", () => {
  const g = one(lyn("a"));
  g.next();
  g.clock.t += 5000;
  g.do("pause");
  g.clock.t += 5000;
  const h = game({ questions: [lyn("a"), lyn("slut")], saved: g.e.serialize(), clock: { t: g.clock.t + 1000 } });
  h.do("resume");
  assert.equal(h.screen().endsAt - h.screen().now, 15000);
  for (const saved of ["{øv", "null", {}, { v: 1 }, 5]) {
    assert.equal(game({ saved }).screen().phase, "lobby");
    assert.equal(game({ saved }).screen().players.length, 0);
  }
  // Et gem fra andre spørgsmål bruges ikke
  assert.equal(game({ saved: g.e.serialize() }).screen().phase, "lobby");
});

// ---------- Læsetid, redning og korte udfald ----------
const reading = (questions, players = 3) => game({ questions, players, readMs: 4000 });

test("læsetid: ingen kan svare, før der åbnes, og svartiden er fuld bagefter", () => {
  const g = reading([lyn("a"), lyn("b")]);
  g.next();
  const v = g.screen();
  assert.equal(v.opensAt, g.clock.t + 4000);
  assert.equal(v.endsAt - v.opensAt, v.duration);
  g.wait(3900);
  assert.equal(g.answer("p1"), false);
  assert.equal(g.wait(100), true, "skærmene får besked, når der åbnes");
  assert.equal(g.screen().opensAt, null);
  assert.equal(g.answer("p1"), true);
  g.answer("p2"); g.answer("p3");
  assert.equal(g.screen().phase, "reveal");
  assert.equal(g.res("p1").points, 1000);
});

test("læsetid: pause fryser den, og næste åbner med det samme", () => {
  const g = reading([lyn("a"), lyn("b")]);
  g.next(); g.wait(1000);
  g.do("pause"); g.wait(60000);
  assert.equal(g.screen().opensAt - g.clock.t, 3000);
  assert.equal(g.answer("p1"), false);
  g.do("resume"); g.wait(2900);
  assert.equal(g.answer("p1"), false);
  assert.equal(g.next(), true);
  assert.equal(g.screen().phase, "question");
  assert.equal(g.screen().opensAt, null);
  assert.equal(g.answer("p1"), true);
});

test("læsetid overlever, at storskærmen genindlæses", () => {
  const g = reading([lyn("a"), lyn("b")]);
  g.next(); g.wait(1000);
  const h = game({ questions: [lyn("a"), lyn("b")], saved: g.e.serialize(), clock: { t: g.clock.t + 30000 }, readMs: 4000 });
  assert.equal(h.screen().paused, true);
  assert.equal(h.screen().opensAt - h.clock.t, 3000);
  h.do("connected", { pid: "p1", connected: true });
  assert.equal(h.answer("p1"), false);
});

test("spring over: ingen point, og spillet går videre fra alle faser", () => {
  const g = game();
  assert.equal(g.do("skip"), false);
  g.next();
  let guard = 0;
  while (g.screen().phase !== "final" && guard++ < 200) assert.equal(g.do("skip"), true);
  assert.equal(g.screen().phase, "final");
  assert.ok(g.screen().players.every((p) => p.total === 0));
  assert.equal(g.do("skip"), false);
});

test("spring over midt i en pause sætter spillet i gang igen", () => {
  const g = one(lyn("a"));
  g.next(); g.do("pause"); g.do("skip");
  assert.equal(g.screen().paused, false);
});

test("korte udfald vises ikke, lange gør", () => {
  const g = game();
  g.do("connected", { pid: "p1", connected: false });
  g.wait(5000);
  assert.equal(g.p("p1").away, false);
  g.do("connected", { pid: "p1", connected: true });
  g.wait(9000);
  assert.equal(g.p("p1").away, false);
  g.do("connected", { pid: "p1", connected: false });
  assert.equal(g.wait(8000), true);
  assert.equal(g.p("p1").away, true);
  g.do("connected", { pid: "p1", connected: true });
  assert.equal(g.p("p1").away, false);
});

test("et tryk på næste tæller ikke, hvis spillet selv er nået videre", () => {
  const g = one(lyn("a"), 3);
  g.next();
  const { step } = g.master().master;
  for (const p of ["p1", "p2", "p3"]) g.answer(p);
  assert.equal(g.screen().phase, "reveal");
  assert.equal(g.do("next", { step }), false);
  assert.equal(g.do("next", { step: g.master().master.step }), true);
});

test("ram midnat: bedste forsøg gemmes, kun i lobbyen, og giver ingen point", () => {
  const g = game();
  assert.equal(g.do("midnat", { pid: "p1", ms: -240 }), true);
  assert.equal(g.do("midnat", { pid: "p1", ms: 300 }), false);
  assert.equal(g.do("midnat", { pid: "p1", ms: 35 }), true);
  assert.equal(g.do("midnat", { pid: "p1", ms: "x" }), false);
  assert.equal(g.p("p1").midnat, 35);
  g.next();
  assert.equal(g.do("midnat", { pid: "p1", ms: 1 }), false);
  assert.equal(g.p("p1").total, 0);
});
