// Forbindelsen mellem storskærm og mobiler (WebRTC via PeerJS).
// Storskærmen er "vært". PeerJS' gratis server bruges kun til at finde hinanden.
// vendor/peerjs.min.js skal være indlæst på siden før dette modul.

const PREFIX = "nytaarsquiz26-";

// Til test kan man sætte window.QUIZ_PEER = {host, port, path} før modulet køres.
function peerOptions() {
  return { debug: 0, ...(window.QUIZ_PEER || {}) };
}

// ---------- Storskærm ----------
// onAction(action, isMaster): en handling fra en mobil. onStatus: 'klar' | 'afbrudt' | 'kode-optaget' | 'fejl'
export function hostGame({ code, key, onAction, onStatus = () => {} }) {
  const clients = new Map(); // pid -> { conn, master }
  let peer;
  let closed = false;

  function open(attempt = 0) {
    peer = new window.Peer(PREFIX + code, peerOptions());
    peer.on("open", () => onStatus("klar"));
    peer.on("connection", accept);
    peer.on("disconnected", () => {
      if (closed) return;
      onStatus("afbrudt");
      setTimeout(() => !closed && !peer.destroyed && peer.disconnected && peer.reconnect(), 2000);
    });
    peer.on("error", (e) => {
      if (e.type === "unavailable-id") {
        // Efter genindlæsning kan den gamle kode hænge lidt. Prøv igen, før vi giver op.
        peer.destroy();
        if (attempt < 12) setTimeout(() => !closed && open(attempt + 1), 2500);
        onStatus(attempt < 12 ? "afbrudt" : "kode-optaget");
      } else if (e.type !== "peer-unavailable") {
        onStatus("fejl");
      }
    });
  }

  function accept(conn) {
    let pid = null;
    let master = false;
    let lastSeen = Date.now();
    const alive = setInterval(() => {
      if (Date.now() - lastSeen > 12000) conn.close(), drop();
    }, 3000);

    function drop() {
      clearInterval(alive);
      if (pid && clients.get(pid)?.conn === conn) {
        clients.delete(pid);
        if (!master) onAction({ type: "connected", pid, connected: false }, false);
      }
    }

    conn.on("data", (msg) => {
      lastSeen = Date.now();
      if (!msg || typeof msg !== "object") return;
      if (msg.hello) {
        pid = String(msg.hello.pid).slice(0, 40);
        master = !!msg.hello.key && msg.hello.key === key;
        const old = clients.get(pid);
        clients.set(pid, { conn, master });
        if (old && old.conn !== conn) old.conn.close();
        if (!master) onAction({ type: "connected", pid, connected: true }, false);
        onAction({ type: "hello", pid }, master); // får storskærmen til at sende et view
        return;
      }
      if (msg.ping) return void conn.send({ pong: 1 });
      if (msg.action && pid && typeof msg.action.type === "string") {
        // En spiller kan kun handle på egne vegne. Quizmasteren må pege på andre.
        const action = master ? { ...msg.action } : { ...msg.action, pid };
        onAction(action, master);
      }
    });
    conn.on("close", drop);
    conn.on("error", drop);
  }

  open();
  return {
    // viewFor(role, pid) kommer fra motoren
    broadcast(viewFor) {
      for (const [pid, c] of clients) {
        if (c.conn.open) c.conn.send({ view: viewFor(c.master ? "master" : "phone", pid) });
      }
    },
    close() {
      closed = true;
      peer.destroy();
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

// Flytter værtens tider over på mobilens eget ur
function localTimes(view) {
  const offset = Date.now() - view.now;
  const fix = (t) => (t == null ? t : t + offset);
  view.now = Date.now();
  view.endsAt = fix(view.endsAt);
  if (view.me) view.me.endsAt = fix(view.me.endsAt);
  view.hits?.forEach((x) => (x.at = fix(x.at)));
  view.wheel?.entries.forEach((e) => (e.spunAt = fix(e.spunAt)));
  return view;
}

export function connect({ code, key = null, pid = myPid(), onView, onStatus = () => {} }) {
  let peer = null;
  let conn = null;
  let closed = false;
  let timer = null;
  let lastSeen = 0;

  function retry(ms = 1500) {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(start, ms);
  }

  function start() {
    if (closed) return;
    clearTimeout(timer);
    onStatus("forbinder");
    peer?.destroy();
    const mine = (peer = new window.Peer(peerOptions()));
    lastSeen = Date.now();
    mine.on("open", () => {
      if (mine !== peer) return;
      conn = mine.connect(PREFIX + code, { reliable: true, serialization: "json" });
      const c = conn;
      c.on("open", () => {
        lastSeen = Date.now();
        c.send({ hello: { pid, key } });
        onStatus("forbundet");
      });
      c.on("data", (msg) => {
        lastSeen = Date.now();
        if (msg.view) onView(localTimes(msg.view));
      });
      c.on("close", () => {
        if (c !== conn || closed) return;
        onStatus("afbrudt");
        retry();
      });
    });
    mine.on("error", (e) => {
      if (mine !== peer || closed) return;
      onStatus(e.type === "peer-unavailable" ? "findes-ikke" : "afbrudt");
      retry(3000);
    });
  }

  // Livstegn: opdager hurtigt, hvis mobilen har sovet
  const beat = setInterval(() => {
    if (closed) return;
    if (conn?.open) conn.send({ ping: 1 });
    if (Date.now() - lastSeen > 12000) {
      onStatus("afbrudt");
      start();
    }
  }, 3000);
  const wake = () => {
    if (document.visibilityState === "visible" && !conn?.open && Date.now() - lastSeen > 3000) start();
  };
  document.addEventListener("visibilitychange", wake);

  start();
  return {
    send(action) {
      if (!conn?.open) return false;
      conn.send({ action });
      return true;
    },
    close() {
      closed = true;
      clearInterval(beat);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      peer?.destroy();
    },
  };
}
