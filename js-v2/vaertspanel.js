// Værtspanelet: et lille panel i højre side af storskærmen, så spillet kan reddes uden quizmasterens mobil.
// Alle kan se skærmen, så her må facit ALDRIG stå. Panelet får derfor kun det at vide, det skal bruge.
//
//   createVaertspanel({ h, handling, koder, skiftVisning }) → { el, aaben(), skift(), luk(), opdater(info) }
//
// h:        byggeklodsen fra screen.js
// handling: kaldes med en handling til motoren, fx { type: "pause" }
// koder:    giver spilkoden og de to QR-koder som elementer: { kode, spiller, master }
// skiftVisning: skifter mellem facit og stillingen
// info:     { fase, spillere: [{ pid, name, color, connected, away }], paused, canPause, canNext, nextLabel, canSkip,
//            visning: teksten på knappen "Vis stillingen", eller tom, når den ikke kan bruges }

const FORTRYD_MS = 4000; // så længe venter "Er du sikker?"
const DOBBELTKLIK_MS = 400; // to hurtige klik er et uheld, ikke et ja

export function createVaertspanel({ h, handling, koder, skiftVisning }) {
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const knap = (tekst, klik, klasse = "") => h("button", { type: "button", class: klasse, onclick: klik }, tekst);

  let info = null;
  let bevaegtNu = 0; // hvornår "næste" sidst fik ny tekst
  let sikker = null; // den knap, der lige nu spørger "Er du sikker?"

  // En knap, der først virker ved andet klik. Kun én kan spørge ad gangen
  function sikkerKnap(tekst, spoerg, goer, klasse = "") {
    const el = knap(tekst, () => {
      if (sikker?.el === el) {
        if (Date.now() - sikker.fra < DOBBELTKLIK_MS) return;
        fortryd();
        goer();
        return;
      }
      fortryd();
      el.textContent = spoerg;
      el.classList.add("spoerg-igen");
      sikker = { el, tekst, fra: Date.now(), timer: setTimeout(fortryd, FORTRYD_MS) };
    }, klasse);
    return el;
  }
  function fortryd() {
    if (!sikker) return;
    clearTimeout(sikker.timer);
    sikker.el.textContent = sikker.tekst;
    sikker.el.classList.remove("spoerg-igen");
    sikker = null;
  }

  // ---------- Indhold ----------
  const pause = knap("Pause", () => handling({ type: info.paused ? "resume" : "pause" }));
  const naeste = knap("", () => {
    // Er fasen lige skiftet af sig selv, var klikket ment til den gamle knap
    if (Date.now() - bevaegtNu > 500) handling({ type: "next" });
  }, "vigtig");
  const visning = knap("", () => skiftVisning());
  const spring = sikkerKnap("Spring runden over", "Ingen point. Tryk igen", () => handling({ type: "skip" }));
  const nyt = sikkerKnap("Start nyt spil", "Alle point slettes. Tryk igen", () => handling({ type: "reset" }));

  const kodeBoks = h("div", { class: "vp-koder", hidden: true });
  const kodeKnap = knap("Vis QR-koder", () => visKoder(kodeBoks.hidden));
  function visKoder(vis) {
    if (vis) {
      const { kode, spiller, master } = koder();
      kodeBoks.replaceChildren(
        h("figure", {}, spiller, h("figcaption", {}, `Kode ${kode}`)),
        h("figure", {}, master, h("figcaption", {}, "Quizmaster")));
    }
    kodeBoks.hidden = !vis;
    kodeKnap.setAttribute("aria-expanded", vis);
    setText(kodeKnap, vis ? "Skjul QR-koder" : "Vis QR-koder");
  }
  visKoder(false);

  const antal = h("h3");
  const liste = h("ul", { class: "vp-spillere", tabindex: "-1" });
  const raekker = new Map(); // pid -> { el, navn, status }

  const el = h("aside", { id: "vaertspanel", role: "dialog", "aria-label": "Værtspanel", hidden: true },
    h("header", {}, h("h2", {}, "Værtspanel"), knap("Luk", () => luk())),
    h("div", { class: "vp-knapper" }, naeste, pause, visning, spring),
    kodeKnap, kodeBoks, antal, liste, nyt);

  // Et museklik må ikke efterlade fokus på knappen: så ville mellemrum trykke på den igen
  el.addEventListener("click", (e) => { if (e.detail > 0) document.activeElement?.blur(); });
  document.addEventListener("pointerdown", (e) => {
    if (!el.hidden && !el.contains(e.target) && !e.target.closest?.("[data-vaertspanel]")) luk();
  });

  function visSpillere(spillere) {
    setText(antal, spillere.length ? `Spillere (${spillere.length})` : "Ingen spillere endnu");
    for (const [pid, r] of raekker) {
      if (spillere.some((p) => p.pid === pid)) continue;
      if (sikker && r.el.contains(sikker.el)) fortryd();
      r.el.remove();
      raekker.delete(pid);
    }
    // Rækkerne bliver stående og får kun ny tekst, så de ikke flytter sig under musen
    for (const p of spillere) {
      let r = raekker.get(p.pid);
      if (!r) {
        r = { navn: h("b"), status: h("span") };
        r.fjern = sikkerKnap("Fjern", "Tryk igen", () => handling({ type: "kick", pid: p.pid }));
        r.el = h("li", {}, h("div", {}, r.navn, r.status), r.fjern);
        raekker.set(p.pid, r);
        liste.append(r.el);
      }
      setText(r.navn, p.name);
      setText(r.status, p.connected ? "Forbundet" : p.away ? "Væk" : "Væk siden kort tid");
      r.el.classList.toggle("vaek", !p.connected);
    }
  }

  function opdater(nyInfo) {
    // Et "Er du sikker?" fra forrige fase gælder ikke den nye. Spillerknapperne kan godt blive stående
    if (info && info.fase !== nyInfo.fase && (sikker?.el === spring || sikker?.el === nyt)) fortryd();
    info = nyInfo;
    if (el.hidden) return;
    if (naeste.textContent !== info.nextLabel) {
      naeste.textContent = info.nextLabel;
      bevaegtNu = Date.now();
    }
    naeste.hidden = !info.nextLabel;
    naeste.disabled = !info.canNext;
    pause.hidden = !info.canPause;
    setText(pause, info.paused ? "Fortsæt" : "Pause");
    visning.hidden = !info.visning;
    setText(visning, info.visning ?? "");
    spring.hidden = !info.canSkip;
    visSpillere(info.spillere);
  }

  function aabn() {
    if (!info) return;
    el.hidden = false;
    document.body.classList.add("panel-aaben");
    opdater(info);
    bevaegtNu = 0;
    el.querySelector("header button").focus({ preventScroll: true });
  }
  function luk() {
    if (el.hidden) return;
    fortryd();
    visKoder(false);
    if (el.contains(document.activeElement)) document.activeElement.blur();
    el.hidden = true;
    document.body.classList.remove("panel-aaben");
  }

  return { el, opdater, luk, aaben: () => !el.hidden, skift: () => (el.hidden ? aabn() : luk()) };
}
