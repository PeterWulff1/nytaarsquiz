// Forbindelsen mellem storskærm og mobiler (WebRTC via PeerJS).
// Storskærmen er "vært". PeerJS' gratis server bruges KUN til at finde hinanden. Når en mobil først er på,
// går alt direkte mellem mobil og pc. Derfor må et udfald hos PeerJS aldrig lukke en forbindelse, der virker.
// vendor/peerjs.min.js skal være indlæst på siden før dette modul.

import { reserveVaert, reserveMobil } from "./reserve.js";

const PREFIX = "nytaarsquiz26-";
const BEAT_MS = 3000;    // så tit sender mobilen et livstegn
const SILENT_MS = 15000; // så længe må der være stille, før forbindelsen regnes for død
const CONNECT_MS = 12000; // så længe må et forsøg på at forbinde tage
const RESERVE_MS = 2500;  // er mobilen ikke på efter så lang tid, prøves reservevejen også (reserve.js)
const PROBE_MS = 2500;   // så hurtigt skal værten svare, når mobilen vågner

// Til test kan man sætte window.QUIZ_PEER = {host, port, path} før modulet køres.
const peerOptions = () => ({ debug: 0, ...(window.QUIZ_PEER || {}) });

const PART = 5000; // tegn pr. bid. PeerJS smider beskeder over 16 KB væk uden at sige noget, så store views deles

function sendTo(conn, msg) {
  try {
    if (!conn?.open) return false;
    const text = JSON.stringify(msg);
    if (text.length <= PART) conn.send(msg);
    else for (let i = 0; i < text.length; i += PART) conn.send({ part: text.slice(i, i + PART), first: i === 0, last: i + PART >= text.length });
    return true;
  } catch { return false; } // forbindelsen er ved at lukke
}

// Samler bidderne igen. Kanalen holder rækkefølgen, så de kan bare lægges i forlængelse af hinanden
function joiner(onMessage) {
  let text = "";
  return (msg) => {
    if (typeof msg?.part !== "string") return onMessage(msg);
    text = (msg.first ? "" : text) + msg.part;
    if (msg.last) { const whole = text; text = ""; onMessage(JSON.parse(whole)); }
  };
}

// ---------- Storskærm ----------
// onAction(action, isMaster): en handling fra en mobil.
// onStatus: 'klar' | 'afbrudt' | 'kode-optaget' | 'fejl'. Handler kun om, hvorvidt NYE mobiler kan finde spillet.
export function hostGame({ code, key, onAction, onStatus = () => {} }) {
  const clients = new Map(); // "spiller:<pid>" eller "master:<pid>" -> { conn, pid, master, tab }
  let peer = null;
  let closed = false;
  let taken = 0; // gange i træk, koden var optaget
  let retryAt = 0;

  function open() {
    const mine = (peer = new window.Peer(PREFIX + code, peerOptions()));
    mine.on("open", () => { taken = 0; onStatus("klar"); });
    mine.on("connection", accept);
    mine.on("disconnected", () => mine === peer && !closed && onStatus("afbrudt"));
    mine.on("error", (e) => {
      if (mine !== peer || closed || e.type === "peer-unavailable") return;
      if (e.type === "unavailable-id") {
        // Efter genindlæsning kan den gamle kode hænge lidt hos PeerJS. Prøv igen, før vi giver op.
        mine.destroy();
        taken++;
        retryAt = Date.now() + 2500;
        onStatus(taken < 30 ? "afbrudt" : "kode-optaget");
      } else onStatus(e.type === "network" ? "afbrudt" : "fejl");
    });
  }

  // Ét sted holder øje med PeerJS og forbinder igen. Mobilerne på spillet mærker det ikke.
  const watch = setInterval(() => {
    if (Date.now() < retryAt || taken >= 30) return;
    if (peer.destroyed) open();
    else if (peer.disconnected) {
      retryAt = Date.now() + 4000;
      try { peer.reconnect(); } catch { /* prøver igen om lidt */ }
    }
  }, 1000);

  function accept(conn) {
    let me = null;
    let id = "";
    let lastSeen = Date.now();
    const alive = setInterval(() => {
      if (Date.now() - lastSeen > SILENT_MS) { drop(); conn.close(); }
    }, 2000);

    function drop() {
      clearInterval(alive);
      if (!me || clients.get(id) !== me) return; // en nyere forbindelse har taget over
      clients.delete(id);
      if (!me.master && !closed) onAction({ type: "connected", pid: me.pid, connected: false }, false);
    }

    conn.on("data", (msg) => {
      lastSeen = Date.now();
      if (!msg || typeof msg !== "object") return;
      if (msg.hello) {
        const pid = String(msg.hello.pid).slice(0, 40);
        const master = !!msg.hello.key && msg.hello.key === key;
        id = (master ? "master:" : "spiller:") + pid;
        const old = clients.get(id);
        me = { conn, pid, master, tab: String(msg.hello.tab ?? "") };
        clients.set(id, me);
        if (old && old.conn !== conn) {
          // Samme fane, der er vendt tilbage: luk bare den gamle.
          // En anden fane på samme mobil: bed den stoppe, ellers smider de to hinanden af i en uendelighed.
          if (old.tab !== me.tab) sendTo(old.conn, { moved: 1 });
          setTimeout(() => old.conn.close(), 500);
        }
        if (!master) onAction({ type: "connected", pid, connected: true }, false);
        onAction({ type: "hello", pid }, master); // får storskærmen til at sende et view
        return;
      }
      if (msg.ping) return void sendTo(conn, { pong: 1 });
      if (msg.action && me && clients.get(id) === me && typeof msg.action.type === "string") {
        // En spiller kan kun handle på egne vegne. Quizmasteren må pege på andre.
        onAction(me.master ? { ...msg.action } : { ...msg.action, pid: me.pid }, me.master);
      }
    });
    conn.on("close", drop);
    conn.on("error", drop);
  }

  // Giv koden fri med det samme, når siden genindlæses, så værten hurtigt kan få den igen
  const leave = () => peer?.destroy();
  addEventListener("pagehide", leave);

  open();
  const reserve = reserveVaert(code, accept);
  return {
    // viewFor(role, pid) kommer fra motoren
    broadcast(viewFor) {
      for (const c of clients.values()) sendTo(c.conn, { view: viewFor(c.master ? "master" : "phone", c.pid) });
    },
    close() {
      closed = true;
      clearInterval(watch);
      removeEventListener("pagehide", leave);
      peer.destroy();
      reserve.close();
    },
  };
}

// ---------- Mobil ----------
export function myPid() {
  let pid = null;
  try { pid = localStorage.getItem("quiz-pid"); } catch {}
  if (!pid) {
    pid = "p" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try { localStorage.setItem("quiz-pid", pid); } catch {}
  }
  return pid;
}
const TAB = Math.random().toString(36).slice(2, 10); // nyt for hver fane og hver genindlæsning

// Flytter værtens tider over på mobilens eget ur
function localTimes(view) {
  const offset = Date.now() - view.now;
  const fix = (t) => (t == null ? t : t + offset);
  view.now = Date.now();
  view.opensAt = fix(view.opensAt);
  view.endsAt = fix(view.endsAt);
  if (view.me) view.me.endsAt = fix(view.me.endsAt);
  view.hits?.forEach((x) => (x.at = fix(x.at)));
  view.wheel?.entries.forEach((e) => (e.spunAt = fix(e.spunAt)));
  return view;
}

// onStatus: 'forbinder' | 'forbundet' | 'afbrudt' | 'findes-ikke' | 'flyttet' (spillet er åbnet i en anden fane; stopper selv)
export function connect({ code, key = null, pid = myPid(), onView, onStatus = () => {} }) {
  let peer = null;
  let conn = null;
  let online = false; // er den direkte forbindelse til værten oppe?
  let closed = false;
  let timer = null;
  let lastSeen = 0;
  let startedAt = 0;
  let tries = 0;
  let forsoeg = 0;            // nummeret på det forsøg, der er i gang
  let reserve = null;         // reservevejen, når den er i brug
  let reserveTimer = null;
  let reserveFoerst = false;  // reservevejen virkede sidst, så prøv den med det samme næste gang

  // Vent lidt længere for hvert forsøg, og aldrig præcis lige længe, så alle ikke kommer på én gang
  function retry() {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(start, Math.min(1000 * 1.5 ** tries++, 5000) + Math.random() * 500);
  }

  function start() {
    if (closed) return;
    // En skjult fane eller en låst mobil venter, til den er fremme igen (se wake). Ellers kan den tage pladsen fra fanen i brug
    if (document.visibilityState !== "visible" && tries > 0) return void clearTimeout(timer);
    clearTimeout(timer);
    clearTimeout(reserveTimer);
    online = false;
    conn = null;
    startedAt = Date.now();
    const nu = ++forsoeg;
    let fejl = "afbrudt";
    onStatus("forbinder");
    peer?.destroy();
    reserve?.close();
    reserve = null;

    // Bruges af begge veje. Den første, der åbner, vinder, og den anden lukkes
    const brug = (c, vej) => {
      c.on("open", () => {
        if (nu !== forsoeg || closed || online) return void c.close();
        conn = c;
        online = true;
        tries = 0;
        clearTimeout(timer);
        clearTimeout(reserveTimer);
        lastSeen = Date.now();
        reserveFoerst = vej === "reserve";
        if (reserveFoerst) mine.destroy();
        else { reserve?.close(); reserve = null; }
        sendTo(c, { hello: { pid, key, tab: TAB } });
        onStatus("forbundet");
      });
      const saml = joiner((msg) => {
        if (msg.moved) { stop(); onStatus("flyttet"); return; }
        if (msg.view) onView(localTimes(msg.view));
      });
      c.on("data", (msg) => {
        if (c !== conn || closed) return;
        lastSeen = Date.now();
        saml(msg);
      });
      c.on("close", () => { if (c === conn && !closed && nu === forsoeg) lost(); });
    };
    const proevReserve = () => {
      if (nu !== forsoeg || closed || online || reserve) return;
      reserve = reserveMobil(code, (c) => brug(c, "reserve"));
    };

    const mine = (peer = new window.Peer(peerOptions()));
    mine.on("open", () => {
      if (mine !== peer || closed || online) return;
      brug(mine.connect(PREFIX + code, { reliable: true, serialization: "json" }), "direkte");
    });
    mine.on("error", (e) => {
      // Er vi på spillet, er det kun opslaget hos PeerJS, der fejler. Det er ligegyldigt: rør ikke forbindelsen.
      if (mine !== peer || closed || online) return;
      if (e.type === "peer-unavailable") fejl = "findes-ikke";
      proevReserve();
    });
    reserveTimer = setTimeout(proevReserve, reserveFoerst ? 0 : RESERVE_MS);
    timer = setTimeout(() => {
      if (nu !== forsoeg || closed || online) return;
      onStatus(fejl);
      retry();
    }, CONNECT_MS);
  }
  function lost() {
    online = false;
    onStatus("afbrudt");
    retry();
  }

  // Livstegn: opdager en død forbindelse, også når ingen siger det
  const beat = setInterval(() => {
    if (closed) return;
    if (!online) {
      if (document.visibilityState === "visible" && Date.now() - startedAt > CONNECT_MS + 8000) { onStatus("afbrudt"); start(); }
      return;
    }
    sendTo(conn, { ping: 1 });
    if (Date.now() - lastSeen > SILENT_MS) { onStatus("afbrudt"); start(); }
  }, BEAT_MS);

  // Mobilen er vågnet eller på nettet igen: spørg værten, og forbind forfra, hvis der ikke kommer svar
  let probe = null;
  function wake() {
    if (closed || document.visibilityState !== "visible") return;
    if (!online) return void (Date.now() - startedAt > 2000 && start());
    const asked = Date.now();
    sendTo(conn, { ping: 1 });
    clearTimeout(probe);
    probe = setTimeout(() => { if (!closed && lastSeen < asked) { onStatus("afbrudt"); start(); } }, PROBE_MS);
  }
  document.addEventListener("visibilitychange", wake);
  addEventListener("online", wake);
  addEventListener("pageshow", wake);

  function stop() {
    closed = true;
    clearInterval(beat);
    clearTimeout(timer);
    clearTimeout(probe);
    document.removeEventListener("visibilitychange", wake);
    removeEventListener("online", wake);
    removeEventListener("pageshow", wake);
    clearTimeout(reserveTimer);
    setTimeout(() => reserve?.close(), 50);
    peer?.destroy();
  }

  start();
  return { send: (action) => online && sendTo(conn, { action }), close: stop };
}
