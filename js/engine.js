// Spillets motor: ren logik uden DOM og netværk. Se docs/SPEC.md.
// Al tilstand ligger i ét objekt (S), så spillet kan gemmes og genskabes.
import { penalty, masterChoices, LABEL, BOMB_TEXT, BLOCKED } from "./content.js";
import { READ_SECONDS, AWAY_MS, MAX_PLAYERS, WHEEL_EVERY } from "./indstillinger.js";
import { WHEELS, WINNER_AGAIN, STEAL_POINTS, TONE } from "./hjulfelter.js";

export const SPIN_MS = 4000; // så længe drejer hjulet på skærmene
const GRACE_MS = 400; // svar tages imod så længe efter fristen
const REJOIN_MS = 10000; // så længe venter vi på en mobil, der mistede forbindelsen
const BET_SECONDS = 20;
const MIN_BET = 100;
const AGAIN_MS = 2000; // pause fra "Drej igen" lander, til det nye hjul er klar
const KORT_SKALA = { verden: 3000, danmark: 150 }; // km

// ---------- Små hjælpere ----------
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isDrink = (v) => v === 1 || v === 2;
const validPid = (v) => typeof v === "string" && v.length > 0 && v.length <= 64 && v !== "master" && v !== "__proto__";
// Enheden "tid" er sekunder, der vises som minutter og sekunder: 224 → "3:44"
export const minSek = (n) => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;
const hasOptions = (q) => q.type === "lyn" || q.type === "vaeddemaal";

// Afstand i km mellem to punkter på jorden (haversine)
function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function newGame(ids, players = []) {
  return {
    v: 2, ids,
    phase: "lobby",
    qi: -1, // index på det aktuelle spørgsmål
    order: [], // vist-index -> oprindeligt index for options/items
    startedAt: null, endsAt: null, pausedAt: null,
    players,
    answers: {}, // pid -> { value, at }
    bets: {}, // pid -> indsats
    active: {}, // pid -> handicaps på dette spørgsmål
    results: null,
    boost: null, // pid, der får x1,25 på næste spørgsmål
    lastAtWheel: null, // pid, der lå sidst ved forrige hjul
    firstAtWheel: null, // pid, der lå først ved forrige hjul
    wheel: null,
    hits: [], // straffe, der er delt ud i denne fase
    hitNo: 0,
  };
}

function loadSaved(saved, ids) {
  try {
    const s = typeof saved === "string" ? JSON.parse(saved) : structuredClone(saved);
    if (s?.v === 2 && Array.isArray(s.players) && s.ids.join() === ids.join()) return s;
  } catch { /* ødelagt gem: start forfra */ }
  return null;
}

export function createEngine({ questions, now = Date.now, rng = Math.random, saved = null, readMs = READ_SECONDS * 1000, wheelEvery = WHEEL_EVERY }) {
  const ids = questions.map((q) => q.id);
  const restored = saved ? loadSaved(saved, ids) : null;
  let S = restored || newGame(ids);

  if (restored) {
    // Alle skal forbinde igen, og et løbende ur står stille, til quizmasteren fortsætter
    S.players.forEach((p) => Object.assign(p, { connected: false, leftAt: now(), away: false }));
    if (S.endsAt !== null && S.pausedAt === null) S.pausedAt = S.savedAt;
  }

  const rand = (n) => Math.min(n - 1, Math.floor(rng() * n));
  const pick = (list) => list[rand(list.length)];
  const shuffle = (list) => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const player = (pid) => S.players.find((p) => p.pid === pid);
  const question = () => questions[S.qi];
  const isLast = () => S.qi === questions.length - 1;
  const wheelAfter = (qi) => (qi + 1) % wheelEvery === 0 && qi < questions.length - 1;
  const timed = () => S.phase === "bet" || S.phase === "question";

  // ---------- Tid ----------
  // Under pause skubbes alle frister fremad, så den resterende tid står stille
  const pauseShift = () => (S.pausedAt === null ? 0 : now() - S.pausedAt);
  const handicaps = (pid) => (has(S.active, pid) ? S.active[pid] : []);

  function durationFor(pid) {
    const full = S.endsAt - S.startedAt;
    return S.phase === "question" && handicaps(pid).includes("halfTime") ? full / 2 : full;
  }
  const deadlineFor = (pid) => S.startedAt + durationFor(pid);

  // wait: læsetid, før uret går i gang, og svar tages imod
  function startTimer(seconds, wait = 0) {
    S.startedAt = now() + wait;
    S.endsAt = S.startedAt + seconds * 1000;
    S.pausedAt = null;
    S.opened = wait === 0;
  }
  // Læses spørgsmålet stadig? Så er der låst for svar
  const reading = () => S.phase === "question" && (S.pausedAt ?? now()) < S.startedAt;
  function stopTimer() {
    S.startedAt = S.endsAt = S.pausedAt = null;
  }

  // ---------- Faseskift ----------
  const step = () => [S.phase, S.qi, reading()].join();

  // Videre fra et spørgsmål: hjul, næste spørgsmål eller vinderen
  function advance() {
    S.boost = null;
    S.pausedAt = null;
    if (wheelAfter(S.qi)) startWheel();
    else if (isLast()) {
      S.phase = "final";
      S.results = null;
      S.hits = [];
    } else nextQuestion();
  }

  function nextQuestion() {
    S.pausedAt = null;
    if (S.phase === "wheel") {
      S.players.forEach((p) => (p.roundPoints = 0));
      S.wheel = null;
    }
    S.results = null;
    S.hits = [];
    S.answers = {};
    S.bets = {};
    S.active = {};
    S.qi++;
    const q = question();
    S.order = shuffle((q.options || q.items || []).map((_, i) => i));
    // En tidslinje må ikke starte i den rigtige rækkefølge
    if (q.items && S.order.every((v, i) => v === i)) S.order.push(S.order.shift());
    if (q.type === "vaeddemaal") {
      S.phase = "bet";
      startTimer(BET_SECONDS);
    } else startQuestion();
  }

  function startQuestion() {
    const q = question();
    for (const p of S.players) {
      if (S.phase === "bet" && !has(S.bets, p.pid)) S.bets[p.pid] = MIN_BET;
      // Brug de handicaps, der passer til spørgsmålet, og gem resten
      const fits = (h) => h === "halfTime" || hasOptions(q);
      S.active[p.pid] = [...new Set(p.handicaps.filter(fits))];
      p.handicaps = p.handicaps.filter((h) => !fits(h));
    }
    S.phase = "question";
    startTimer(q.seconds, readMs);
  }

  function closeTimed() {
    if (S.phase === "bet") startQuestion();
    else reveal();
  }

  function isFinished(p) {
    if (S.phase === "bet") return has(S.bets, p.pid);
    return has(S.answers, p.pid) || now() > deadlineFor(p.pid) + GRACE_MS;
  }

  // Lukker fasen, når tiden er gået, eller alle forbundne er færdige
  function closeIfDone() {
    if (!timed() || S.pausedAt !== null) return false;
    // En mobil, der lige er røget af, får lidt tid til at komme tilbage, før vi lukker uden den
    const online = S.players.filter((p) => p.connected || now() - (p.leftAt ?? -Infinity) < REJOIN_MS);
    const allDone = !reading() && online.length > 0 && online.every(isFinished);
    if (!allDone && now() <= S.endsAt + GRACE_MS) return false;
    closeTimed();
    return true;
  }

  // ---------- Facit og point ----------
  // Facit udtrykt i de viste index
  function shownCorrect(q) {
    if (hasOptions(q)) return S.order.indexOf(q.correct);
    if (q.type === "tidslinje") return q.items.map((_, i) => S.order.indexOf(i));
    return q.answer;
  }

  // Hvor rigtigt er svaret? share 0..1, distance kun for taet (afvigelse) og kort (km)
  function judge(q, value) {
    if (value === null) return { share: 0, ok: false, distance: null };
    if (hasOptions(q)) {
      const ok = S.order[value] === q.correct;
      return { share: ok ? 1 : 0, ok, distance: null };
    }
    if (q.type === "tidslinje") {
      // Sammenlign tidspunkter, så to begivenheder fra samme år kan bytte plads
      const right = value.filter((shown, i) => q.items[S.order[shown]].when === q.items[i].when).length;
      return { share: right / q.items.length, ok: right === q.items.length, distance: null };
    }
    const distance = q.type === "taet" ? Math.abs(value - q.answer) : Math.min(...[q.answer, ...(q.ogsaa || [])].map((sted) => distanceKm(value, sted))); // ogsaa = andre rigtige steder
    const scale = q.type === "taet" ? 0.25 * (q.max - q.min) : KORT_SKALA[q.map];
    const share = Math.max(0, 1 - distance / scale);
    // "Rigtigt" er helt præcist for taet og meget tæt på for kort (7,5 km i Danmark, 150 km i verden)
    return { share, ok: q.type === "taet" ? distance === 0 : share >= 0.95, distance };
  }

  function addPoints(p, delta) {
    const applied = Math.max(-p.total, Math.round(delta)) || 0; // totalen kommer aldrig under 0 (|| 0 fjerner -0)
    p.total += applied;
    p.roundPoints += applied;
    return applied;
  }

  function reveal() {
    const q = question();
    const rows = S.players.map((p) => {
      const a = has(S.answers, p.pid) ? S.answers[p.pid] : null;
      const left = a ? clamp((deadlineFor(p.pid) - a.at) / durationFor(p.pid), 0, 1) : 0;
      return { p, left, value: a ? a.value : null, ...judge(q, a ? a.value : null) };
    });

    // De tættestes 100 bonuspoint deles, hvis flere er lige tætte
    const answered = rows.filter((r) => r.value !== null);
    const best = Math.min(...answered.map((r) => r.distance));
    const closest = q.type === "taet" ? answered.filter((r) => r.distance === best) : [];

    S.results = {};
    for (const r of rows) {
      const { p, share, left } = r;
      const bet = q.type === "vaeddemaal" ? (has(S.bets, p.pid) ? S.bets[p.pid] : MIN_BET) : null;
      let gain;
      if (bet !== null) gain = r.ok ? bet + 100 * left : -bet;
      else gain = 800 * share + 200 * share * left;
      if (closest.includes(r)) gain += 100 / closest.length;
      if (gain > 0) gain *= (isLast() ? 2 : 1) * (S.boost === p.pid ? 1.25 : 1);
      S.results[p.pid] = {
        value: r.value, ok: r.ok, share,
        points: addPoints(p, gain), bet,
        distance: r.distance === null ? null : Math.round(r.distance * 10) / 10,
        bombHit: null, bombId: null, double: null, doubleId: null,
      };
      if (q.type === "lyn" && q.bomb && !r.ok) dropBomb(p, S.results[p.pid]);
      if (p.double) {
        // "Dobbelt eller fri": mindst halvt rigtigt er godt nok
        p.double = false;
        const free = share >= 0.5;
        S.results[p.pid].double = free ? "free" : "hit";
        if (!free) S.results[p.pid].doubleId = punish(p.pid, "double", p.pid).id;
      }
    }
    S.phase = "reveal";
    stopTimer();
  }

  function dropBomb(p, result) {
    // Vælg kun et handicap, der stadig kan nå at blive brugt
    const rest = questions.slice(S.qi + 1);
    const kinds = ["sip"];
    if (rest.length) kinds.push("halfTime");
    if (rest.some(hasOptions)) kinds.push("blur", "swap");
    const kind = pick(kinds);
    if (kind !== "sip") p.handicaps.push(kind);
    result.bombHit = kind;
    result.bombId = punish(p.pid, kind, "bomb").id;
  }

  // ---------- Straffe og skjold ----------
  const levelOf = (pid) => (pid === "master" ? "master" : player(pid).drink);

  // Alle straffe går gennem her, så et skjold kan bruges mod dem alle. at = hvornår den må vises
  function punish(pid, kind, from, at = now()) {
    const hit = { id: ++S.hitNo, pid, from, kind, at, text: penalty(kind, levelOf(pid), rng), blocked: false };
    S.hits.push(hit);
    return hit;
  }
  const hitText = (id) => {
    const hit = S.hits.find((h) => h.id === id);
    return !hit ? null : hit.blocked ? BLOCKED : hit.text;
  };

  // ---------- Hjul ----------
  // Blander felterne. Af 40 forsøg vælges det, hvor færrest naboer har samme farve.
  function buildSlices(table) {
    const list = Object.entries(table).map(([kind, share]) => ({ kind, share }));
    let best = null;
    for (let i = 0; i < 40; i++) {
      const slices = shuffle(list);
      const clash = slices.filter((x, n) => TONE[x.kind] === TONE[slices[(n + 1) % slices.length].kind]).length;
      if (!best || clash < best.clash) best = { slices, clash };
    }
    return best.slices;
  }

  // Trækker et felt. Et felt på 5 % rammes i 5 % af drejningerne.
  function drawSlice(slices) {
    let left = rng() * slices.reduce((sum, x) => sum + x.share, 0);
    const i = slices.findIndex((x) => (left -= x.share) < 0);
    return i < 0 ? slices.length - 1 : i;
  }

  function startWheel() {
    const ranked = shuffle(S.players).sort((a, b) => b.roundPoints - a.roundPoints || b.total - a.total);
    const n = ranked.length;
    const first = n > 1 ? ranked[0].pid : null;
    const last = n > 1 ? ranked[n - 1].pid : null;
    const entries = ranked.map((p, i) => {
      // Trøstehjul: ingen får det dårligste hjul to gange i træk
      const comfort = p.pid === last && last === S.lastAtWheel;
      // Den samme på førstepladsen igen: hjulet bliver hårdere
      const streak = p.pid === first && first === S.firstAtWheel;
      const tier = n === 1 ? 3 : comfort ? 4 : 1 + Math.round((i * 4) / (n - 1));
      return {
        pid: p.pid, tier, comfort, streak, respin: false,
        slices: buildSlices(streak ? WINNER_AGAIN : WHEELS[tier]),
        index: null, spunAt: null, result: null, landed: false,
      };
    });
    S.firstAtWheel = first;
    S.lastAtWheel = last;
    S.boost = last;
    S.hits = [];
    S.wheel = { round: (S.qi + 1) / wheelEvery, entries };
    S.phase = "wheel";
    S.results = null;
  }

  const others = (pid) => S.players.map((p) => p.pid).filter((id) => id !== pid);
  const finish = (entry, text, hits = []) => Object.assign(entry.result, { status: "done", text, hits: hits.map((h) => h.id) });
  const landsAt = (entry) => Math.max(now(), entry.spunAt + SPIN_MS);

  function spin(entry) {
    entry.index = drawSlice(entry.slices);
    entry.spunAt = now();
    const { kind } = entry.slices[entry.index];
    const { pid } = entry;
    const at = landsAt(entry);
    entry.result = { kind, status: "pending", target: null, text: "", hits: [] };
    switch (kind) {
      case "sip": case "shot": case "bong":
        return finish(entry, "", [punish(pid, kind, pid, at)]);
      case "masterDrinks":
        entry.result.target = "master";
        return finish(entry, "", [punish("master", "sip", pid, at)]);
      case "skaal":
        return finish(entry, "Alle skåler", ["master", ...S.players.map((p) => p.pid)].map((id) => punish(id, "sip", "skaal", at)));
      case "shield": {
        const p = player(pid);
        const had = p.shield;
        p.shield = true;
        return finish(entry, had ? "Du har allerede et skjold" : "Får et skjold");
      }
      case "double":
        player(pid).double = true;
        return finish(entry, "Svar rigtigt på næste spørgsmål, eller drik dobbelt");
      case "steal":
        if (!others(pid).length) return finish(entry, "Der er ingen at stjæle fra");
        entry.result.text = "Vælg, hvem du stjæler fra";
        return;
      case "again": entry.result.text = "Drej igen på et dårligere hjul"; return;
      case "masterDecides": entry.result.text = "Quizmasteren vælger straffen"; return;
      default: entry.result.text = "Vælg, hvem der skal have den"; // give og giveShot
    }
  }

  // "Drej igen": et hjul, der er ét trin dårligere, og uden feltet "Drej igen"
  function newWheel(entry) {
    const tier = Math.min(5, entry.tier + 1);
    const { again, ...rest } = WHEELS[tier];
    const share = 100 / (100 - (again || 0));
    const table = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v * share]));
    Object.assign(entry, { tier, respin: true, streak: false, slices: buildSlices(table), index: null, spunAt: null, result: null, landed: false });
  }

  function chooseTarget(entry, target) {
    const { kind } = entry.result;
    entry.result.target = target;
    if (kind === "steal") {
      const loot = Math.min(STEAL_POINTS, player(target).total);
      addPoints(player(target), -loot);
      addPoints(player(entry.pid), loot);
      return finish(entry, `Stjæler ${loot} point`);
    }
    finish(entry, "", [punish(target, kind === "give" ? "sip" : "giveShot", entry.pid, landsAt(entry))]);
  }

  function decide(entry, choice) {
    if (choice === "free") return finish(entry, "Går fri");
    const self = choice === "masterDrinks";
    if (self) entry.result.target = "master";
    finish(entry, "", [punish(self ? "master" : entry.pid, self ? "sip" : choice, "master", landsAt(entry))]);
  }

  const isPending = (e, ...kinds) => e.result?.status === "pending" && kinds.includes(e.result.kind);
  const wheelDone = () => S.wheel.entries.every((e) => e.result?.status === "done");

  // Quizmasteren går videre: gør resten færdig tilfældigt
  function finishWheel() {
    S.pausedAt = null;
    for (const e of S.wheel.entries) {
      if (e.index === null) spin(e);
      if (isPending(e, "again")) { newWheel(e); spin(e); }
      if (isPending(e, "steal")) chooseTarget(e, pick(others(e.pid)));
      if (isPending(e, "give", "giveShot")) chooseTarget(e, pick([...others(e.pid), "master"]));
      if (isPending(e, "masterDecides")) decide(e, pick(masterChoices).id);
    }
  }

  // ---------- Handlinger ----------
  // Returnerer spillerens svar i ren form, eller undefined hvis det er ugyldigt
  function cleanAnswer(q, value) {
    if (hasOptions(q)) {
      return Number.isInteger(value) && value >= 0 && value < q.options.length ? value : undefined;
    }
    if (q.type === "tidslinje") {
      const n = q.items.length;
      const ok = Array.isArray(value) && value.length === n && new Set(value).size === n
        && value.every((v) => Number.isInteger(v) && v >= 0 && v < n);
      return ok ? [...value] : undefined;
    }
    if (q.type === "taet") return isNum(value) && value >= q.min && value <= q.max ? value : undefined;
    const ok = value && isNum(value.lon) && isNum(value.lat) && Math.abs(value.lon) <= 180 && Math.abs(value.lat) <= 90;
    return ok ? { lon: value.lon, lat: value.lat } : undefined;
  }

  const betMax = (p) => Math.floor(Math.max(200, p.total * 0.5) / 10) * 10;

  const entryFor = (a) =>
    (S.phase === "wheel" && a.round === S.wheel.round && S.wheel.entries.find((e) => e.pid === a.pid)) || null;

  const actions = {
    join({ pid, name, drink }) {
      const clean = typeof name === "string" ? name.trim().slice(0, 20) : "";
      const old = player(pid);
      if (old) {
        old.connected = true;
        old.away = false;
        if (clean) old.name = clean;
        if (isDrink(drink)) setDrink(old, drink);
        return true;
      }
      if (!validPid(pid) || !clean || S.players.length >= MAX_PLAYERS) return false;
      const used = S.players.map((p) => p.color);
      const color = Array.from({ length: MAX_PLAYERS }, (_, c) => c).find((c) => !used.includes(c));
      S.players.push({
        pid, name: clean, color, connected: true, drink: isDrink(drink) ? drink : 1,
        total: 0, roundPoints: 0, handicaps: [], shield: false, double: false,
      });
      return true;
    },

    connected({ pid, connected }) {
      const p = player(pid);
      if (!p || typeof connected !== "boolean" || p.connected === connected) return false;
      p.connected = connected;
      p.away = false;
      if (!connected) p.leftAt = now();
      closeIfDone();
      return true;
    },

    drink({ pid, drink }) {
      const p = player(pid);
      if (!p || !isDrink(drink) || p.drink === drink) return false;
      setDrink(p, drink);
      return true;
    },

    answer({ pid, q, value }) {
      if (S.phase !== "question" || S.pausedAt !== null || q !== S.qi) return false;
      if (!player(pid) || has(S.answers, pid) || reading() || now() > deadlineFor(pid) + GRACE_MS) return false;
      const clean = cleanAnswer(question(), value);
      if (clean === undefined) return false;
      S.answers[pid] = { value: clean, at: now() };
      closeIfDone();
      return true;
    },

    bet({ pid, q, amount }) {
      const p = player(pid);
      if (S.phase !== "bet" || S.pausedAt !== null || q !== S.qi) return false;
      if (!p || has(S.bets, pid) || !isNum(amount) || now() > S.endsAt + GRACE_MS) return false;
      S.bets[pid] = clamp(Math.floor(amount / 10) * 10, MIN_BET, betMax(p));
      closeIfDone();
      return true;
    },

    spin(a) {
      const e = entryFor(a);
      if (!e || e.index !== null) return false;
      spin(e);
      return true;
    },

    target(a) {
      const e = entryFor(a);
      if (!e || !isPending(e, "give", "giveShot", "steal") || a.target === a.pid) return false;
      if (a.target === "master" ? e.result.kind === "steal" : !player(a.target)) return false;
      chooseTarget(e, a.target);
      return true;
    },

    // Brug sit skjold mod en straf, man kan se lige nu
    shield({ pid, id }) {
      const p = player(pid);
      const hit = S.hits.find((h) => h.id === id && h.pid === pid);
      if (!p?.shield || !hit || hit.blocked || now() < hit.at) return false;
      p.shield = false;
      hit.blocked = true;
      const i = has(BOMB_TEXT, hit.kind) ? p.handicaps.indexOf(hit.kind) : -1;
      if (i >= 0) p.handicaps.splice(i, 1);
      return true;
    },

    decide(a) {
      const e = entryFor(a);
      if (!e || !isPending(e, "masterDecides") || !masterChoices.some((c) => c.id === a.choice)) return false;
      decide(e, a.choice);
      return true;
    },

    kick({ pid }) {
      if (!player(pid)) return false;
      S.players = S.players.filter((p) => p.pid !== pid);
      for (const map of [S.answers, S.bets, S.active, S.results || {}]) delete map[pid];
      S.hits = S.hits.filter((h) => h.pid !== pid);
      if (S.boost === pid) S.boost = null;
      if (S.wheel) {
        S.wheel.entries = S.wheel.entries.filter((e) => e.pid !== pid);
        // Den, der havde valgt spilleren som offer, må vælge igen
        for (const { result } of S.wheel.entries) {
          if (result?.target === pid && result.kind !== "steal") {
            Object.assign(result, { status: "pending", target: null, hits: [], text: "Vælg en anden" });
          }
        }
      }
      closeIfDone();
      return true;
    },

    // Ventespillet i lobbyen, "Ram midnat": ms fra XII. Det bedste forsøg gemmes. Tæller ikke med i quizzen
    midnat({ pid, ms }) {
      const p = player(pid);
      if (S.phase !== "lobby" || !p || !isNum(ms) || Math.abs(ms) > 6000) return false;
      if (p.midnat != null && Math.abs(ms) >= Math.abs(p.midnat)) return false;
      p.midnat = Math.round(ms);
      return true;
    },

    // step: hvad afsenderen så, da der blev trykket. Er spillet nået videre, tæller trykket ikke
    next({ step: seen }) {
      if (seen != null && seen !== step()) return false;
      if (S.phase === "lobby") {
        if (!S.players.length || !questions.length) return false;
        nextQuestion();
      } else if (reading()) {
        // Første tryk i læsetiden åbner for svar med det samme
        const left = S.startedAt - (S.pausedAt ?? now());
        S.startedAt -= left;
        S.endsAt -= left;
        S.opened = true;
      } else if (timed()) {
        closeTimed();
      } else if (S.phase === "reveal") {
        advance();
      } else if (S.phase === "wheel") {
        if (wheelDone()) nextQuestion();
        else finishWheel();
      } else return false;
      return true;
    },

    // Redning: drop runden uden point og gå videre. Bombestraffe gemmes til næste gang
    skip() {
      if (S.phase === "wheel") nextQuestion();
      else if (S.phase === "reveal") advance();
      else if (timed()) {
        for (const p of S.players) p.handicaps.push(...handicaps(p.pid));
        const { boost } = S;
        stopTimer();
        advance();
        if (S.phase !== "wheel") S.boost = boost;
      } else return false;
      return true;
    },

    pause() {
      if (S.phase === "lobby" || S.phase === "final" || S.pausedAt !== null) return false;
      S.pausedAt = now();
      return true;
    },

    resume() {
      if (S.pausedAt === null) return false;
      const shift = pauseShift();
      if (timed()) {
        S.startedAt += shift;
        S.endsAt += shift;
      }
      for (const a of Object.values(S.answers)) a.at += shift;
      S.pausedAt = null;
      closeIfDone();
      return true;
    },

    adjust({ pid, delta }) {
      const p = player(pid);
      return !!p && isNum(delta) && addPoints(p, delta) !== 0;
    },

    reset() {
      S = newGame(ids, S.players.map((p) => ({ ...p, total: 0, roundPoints: 0, handicaps: [], shield: false, double: false })));
      return true;
    },
  };

  function setDrink(p, drink) {
    if (p.drink === drink) return;
    p.drink = drink;
    // Straffe, der allerede er delt ud til spilleren, skal passe til det nye valg
    for (const h of S.hits) if (h.pid === p.pid && h.kind !== "task") h.text = penalty(h.kind, drink, rng);
  }

  function dispatch(action) {
    if (!action || typeof action !== "object" || !has(actions, action.type)) return false;
    if (S.pausedAt !== null && ["spin", "target", "decide", "shield"].includes(action.type)) return false; // alt står stille
    return actions[action.type](action);
  }

  function tick() {
    let changed = false;
    // Korte udfald vises ikke: først efter AWAY_MS regnes en mobil for væk
    for (const p of S.players) {
      if (!p.connected && !p.away && now() - (p.leftAt ?? 0) >= AWAY_MS) p.away = changed = true;
    }
    if (closeIfDone()) return true;
    if (S.phase === "question" && !S.opened && !reading()) S.opened = changed = true; // læsetiden er slut
    if (S.pausedAt !== null) return changed;
    // Et hjul er lige stoppet: skærmene skal have besked
    S.wheel?.entries.forEach((e) => {
      if (e.spunAt !== null && !e.landed && now() >= e.spunAt + SPIN_MS) e.landed = changed = true;
      if (isPending(e, "again") && now() >= e.spunAt + SPIN_MS + AGAIN_MS) { newWheel(e); changed = true; }
    });
    return changed;
  }

  // ---------- View ----------
  function viewQuestion() {
    if (!timed() && S.phase !== "reveal") return null;
    const q = question();
    const view = { q: S.qi, type: q.type, category: q.category, text: null };
    if (S.phase === "bet") return { ...view, options: null }; // kun kategorien er kendt
    view.text = q.text;
    if (q.options) view.options = S.order.map((i) => q.options[i]);
    if (q.items) view.items = S.order.map((i) => q.items[i].label);
    if (q.type === "taet") Object.assign(view, { min: q.min, max: q.max, step: q.step, unit: q.unit });
    if (q.type === "kort") {
      view.map = q.map;
      // Bynavne, der ville afsløre et svar. Listen er fælles for alle kortspørgsmål, så den ikke selv afslører noget
      view.skjul = questions.flatMap((x) => (x.map === q.map && x.skjul) || []).sort();
    }
    return view;
  }

  function viewReveal() {
    if (S.phase !== "reveal") return null;
    const q = question();
    const view = { correct: shownCorrect(q), bomb: q.type === "lyn" && !!q.bomb, results: {} };
    for (const [pid, { bombId, doubleId, ...r }] of Object.entries(S.results)) {
      view.results[pid] = { ...r, bombText: hitText(bombId), doubleText: hitText(doubleId) };
    }
    if (q.type === "kort") view.label = q.label;
    if (q.items) view.whens = S.order.map((i) => q.items[i].when);
    return view;
  }

  // Felternes tekst fylder meget, så en mobil får kun sine egne
  function viewWheel(role, me) {
    if (S.phase !== "wheel") return null;
    return {
      round: S.wheel.round,
      done: wheelDone(),
      entries: S.wheel.entries.map(({ pid, tier, comfort, streak, respin, slices, index, spunAt, result }) => ({
        pid, tier, comfort, streak, respin, index, spunAt,
        slices: role === "phone" && pid !== me ? [] : slices.map(({ kind, share }) => ({ kind, share, label: LABEL(kind, player(pid).drink), tone: TONE[kind] })),
        result: result && {
          kind: result.kind, status: result.status, target: result.target,
          text: result.text || hitText(result.hits[0]) || "",
        },
      })),
    };
  }

  // Et skjold må ikke afsløre, hvor hjulet lander
  const hasShield = (p) => p.shield && !S.wheel?.entries.some((e) =>
    e.pid === p.pid && e.result?.kind === "shield" && e.result.text !== "Du har allerede et skjold" && now() < e.spunAt + SPIN_MS);

  function viewMe(pid) {
    const p = player(pid);
    if (!p) return null;
    return {
      pid, name: p.name, drink: p.drink,
      answer: has(S.answers, pid) ? S.answers[pid].value : null,
      bet: has(S.bets, pid) ? S.bets[pid] : null,
      betMin: MIN_BET, betMax: betMax(p),
      handicaps: S.phase === "question" ? handicaps(pid) : [],
      endsAt: timed() ? deadlineFor(pid) + pauseShift() : null,
      shield: hasShield(p),
      double: !!p.double && S.phase !== "wheel",
      boost: S.boost === pid && (timed() || S.phase === "reveal"),
    };
  }

  function correctText() {
    if (S.phase !== "question" && S.phase !== "reveal") return null;
    const q = question();
    if (hasOptions(q)) return q.options[q.correct];
    if (q.type === "tidslinje") return q.items.map((i) => `${i.label} (${i.when})`).join(", ");
    if (q.type === "taet") return q.unit === "tid" ? minSek(q.answer) : `${q.answer} ${q.unit || ""}`.trim();
    return q.label;
  }

  function nextLabel() {
    switch (S.phase) {
      case "lobby": return "Start spillet";
      case "bet": return "Luk for indsatser";
      case "question": return reading() ? "Åbn for svar nu" : "Luk og vis svar";
      case "reveal": return wheelAfter(S.qi) ? "Til straffehjulet" : isLast() ? "Vis vinderen" : "Næste spørgsmål";
      case "wheel": return wheelDone() ? "Næste spørgsmål" : "Gør hjulet færdigt";
      default: return "";
    }
  }

  function viewMaster() {
    // Først når hjulet er stoppet, skal quizmasteren vælge
    const waiting = S.phase === "wheel"
      ? S.wheel.entries.filter((e) => isPending(e, "masterDecides") && now() >= e.spunAt + SPIN_MS) : [];
    return {
      canNext: S.phase === "lobby" ? S.players.length > 0 : S.phase !== "final",
      step: step(),
      nextLabel: nextLabel(),
      canPause: S.phase !== "lobby" && S.phase !== "final",
      canSkip: timed() || S.phase === "reveal" || S.phase === "wheel",
      pending: waiting.map((e) => ({ pid: e.pid, name: player(e.pid).name })),
      choices: masterChoices,
      // Dem, der stadig kan nå at bruge deres skjold, før der trykkes videre
      canShield: S.players.filter((p) => hasShield(p) && S.hits.some((h) => h.pid === p.pid && !h.blocked && now() >= h.at)).map((p) => p.name),
      correctText: correctText(),
    };
  }

  // Antal spørgsmål, der mangler før næste hjul (det igangværende tæller med)
  function nextWheelIn() {
    const played = S.qi + (timed() ? 0 : 1);
    for (let qi = S.phase === "wheel" ? S.qi + 1 : Math.max(S.qi, 0); qi < questions.length; qi++) {
      if (wheelAfter(qi)) return qi + 1 - played;
    }
    return null;
  }

  function hasAnswered(pid) {
    if (S.phase === "bet") return has(S.bets, pid);
    if (S.phase === "question" || S.phase === "reveal") return has(S.answers, pid);
    if (S.phase === "wheel") return S.wheel.entries.some((e) => e.pid === pid && e.index !== null);
    return false;
  }

  function viewFor(role, pid) {
    // structuredClone, så ingen skærm kan komme til at ændre motorens tilstand
    return structuredClone({
      phase: S.phase,
      paused: S.pausedAt !== null,
      opensAt: reading() ? S.startedAt + pauseShift() : null, // sat, mens der er læsetid
      now: now(),
      endsAt: timed() ? S.endsAt + pauseShift() : null,
      duration: timed() ? S.endsAt - S.startedAt : null,
      code: null, // storskærmen sætter selv spilkoden på
      qNo: S.qi + 1,
      qTotal: questions.length,
      nextWheelIn: nextWheelIn(),
      final: S.qi >= 0 && isLast(),
      players: S.players.map((p) => ({
        pid: p.pid, name: p.name, color: p.color, connected: p.connected, away: !!p.away, total: p.total,
        rank: 1 + S.players.filter((o) => o.total > p.total).length,
        roundPoints: p.roundPoints, answered: hasAnswered(p.pid), drink: p.drink, shield: hasShield(p), midnat: p.midnat ?? null,
      })),
      hits: S.hits,
      question: viewQuestion(),
      reveal: viewReveal(),
      wheel: viewWheel(role, pid),
      me: role === "phone" ? viewMe(pid) : null,
      master: role === "master" ? viewMaster() : null,
    });
  }

  // JSON-tekst, klar til localStorage. createEngine tager imod både tekst og objekt.
  const serialize = () => JSON.stringify({ ...S, savedAt: now() });

  return { dispatch, tick, viewFor, serialize };
}
