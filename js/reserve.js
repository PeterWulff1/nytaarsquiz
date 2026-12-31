// Reservevejen: når en mobil ikke kan få direkte forbindelse til pc'en, går beskederne gennem en offentlig
// MQTT-server i stedet. Det virker også på mobildata og gæstewifi.
// Begge ender får et objekt, der ligner en PeerJS-forbindelse: { open, send, close, on("open" | "data" | "close") }.

const SERVERE = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"];
const servere = () => window.QUIZ_RELAY || SERVERE; // til test
const emne = (code) => "nytaarsquiz26-wulff/" + code + "/";
const nytId = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 6);

let bibliotek = null;
const hent = () => (bibliotek ??= import("../vendor/mqtt.esm.js").then((m) => m.default ?? m).catch((e) => { bibliotek = null; throw e; }));
const tilslut = (mqtt, url) => mqtt.connect(url, { clientId: "nq26-" + nytId(), clean: true, keepalive: 20, reconnectPeriod: 3000, connectTimeout: 8000, queueQoSZero: false });

function lavForbindelse(udgiv, efterLuk) {
  const lyttere = { open: [], data: [], close: [] };
  const sig = (navn, x) => lyttere[navn].forEach((f) => f(x));
  let lukket = false;
  const c = {
    open: false,
    on(navn, f) { lyttere[navn]?.push(f); },
    send(m) { if (!lukket) udgiv({ m }); },
    close(sigTil = true) {
      if (lukket) return;
      lukket = true;
      c.open = false;
      if (sigTil) udgiv({ close: 1 });
      efterLuk();
      sig("close");
    },
    aabn() { if (!c.open && !lukket) { c.open = true; sig("open"); } },
    modtag(m) { if (!lukket) sig("data", m); },
  };
  return c;
}

// Storskærmen lytter på alle serverne på én gang. onConn(conn) kaldes for hver mobil, der kommer den vej.
export function reserveVaert(code, onConn) {
  const klienter = [];
  let lukket = false;
  hent().then((mqtt) => {
    if (lukket) return;
    for (const url of servere()) {
      const net = tilslut(mqtt, url), gaester = new Map();
      klienter.push(net);
      net.on("connect", () => net.subscribe(emne(code) + "vaert"));
      net.on("error", () => {}); // biblioteket prøver selv igen
      net.on("message", (_, data) => {
        let x; try { x = JSON.parse(data.toString()); } catch { return; }
        if (typeof x?.c !== "string" || !/^[a-z0-9]{6,20}$/.test(x.c)) return;
        const udgiv = (svar) => net.connected && net.publish(emne(code) + "gaest/" + x.c, JSON.stringify(svar));
        let conn = gaester.get(x.c);
        if (x.open) {
          if (!conn) {
            if (gaester.size >= 40) return;
            conn = lavForbindelse(udgiv, () => gaester.delete(x.c));
            gaester.set(x.c, conn);
            onConn(conn);
            conn.aabn();
          }
          udgiv({ open: 1 });
        } else if (!conn) { if (!x.close) udgiv({ close: 1 }); } // pc'en er genindlæst: mobilen skal begynde forfra
        else if (x.close) conn.close(false);
        else if (x.m !== undefined) conn.modtag(x.m);
      });
    }
  }).catch(() => {});
  return { close() { lukket = true; klienter.forEach((k) => k.end(true)); } };
}

// Mobilen prøver alle serverne og bruger den, der svarer først.
export function reserveMobil(code, onConn) {
  const id = nytId(), forsoeg = [];
  let lukket = false, valgt = null;
  hent().then((mqtt) => {
    if (lukket) return;
    for (const url of servere()) {
      const net = tilslut(mqtt, url);
      const udgiv = (x) => net.connected && net.publish(emne(code) + "vaert", JSON.stringify({ c: id, ...x }));
      const conn = lavForbindelse(udgiv, () => { clearInterval(banker); setTimeout(() => net.end(), 300); });
      const banker = setInterval(() => !conn.open && udgiv({ open: 1 }), 1500);
      forsoeg.push(conn);
      net.on("connect", () => net.subscribe(emne(code) + "gaest/" + id, () => !conn.open && udgiv({ open: 1 })));
      net.on("error", () => {});
      net.on("message", (_, data) => {
        let x; try { x = JSON.parse(data.toString()); } catch { return; }
        if (x.open) {
          if (valgt && valgt !== conn) return conn.close();
          if (valgt || lukket) return;
          valgt = conn;
          forsoeg.forEach((f) => f !== conn && f.close());
          onConn(conn); // først nu kan modtageren nå at lytte med
          conn.aabn();
        } else if (x.close) conn.close(false);
        else if (x.m !== undefined && conn === valgt) conn.modtag(x.m);
      });
    }
  }).catch(() => {});
  return { close() { lukket = true; forsoeg.forEach((f) => f.close()); } };
}
