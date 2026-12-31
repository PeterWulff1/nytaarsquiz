// Straffe, opgaver og felttekster. Ret frit i teksterne her.
// Niveau: 1 = Hygge (kun tårer), 2 = Fest (tårer, shots og ølbong), "master" = quizmasteren

const pick = (list, rng) => list[Math.floor(rng() * list.length) % list.length];

// "En sjov opgave", som quizmasteren kan vælge
const TASKS = [
  "Dans i 10 sekunder",
  "Syng omkvædet af en sang, de andre vælger",
  "Hold en nytårstale som statsministeren i 30 sekunder",
  "Tal kun på rim indtil næste spørgsmål",
  "Vis dit bedste dansetrin, som alle andre skal efterligne",
  "Genskab droppet i Opus kun med munden",
  "Sælg din ene sko til sidemanden på 20 sekunder",
  "Fortæl om dit pinligste øjeblik i år",
  "Spil butleren fra 90-års fødselsdagen, og server næste runde",
];

// Hvad straffen er på hvert niveau
const DRINKS = {
  sip: { 1: "Tag 1 tår", 2: "Tag 2 tårer", master: "Tag 1 tår" },
  bigSip: { 1: "Tag 2 tårer", 2: "Tag 3 tårer" },
  double: { 1: "Tag 2 tårer", 2: "Tag 4 tårer" },
  shot: { 1: "Tag 2 tårer", 2: "Tag en shot", master: "Tag en shot" },
  giveShot: { 1: "Tag 3 tårer", 2: "Tag en shot", master: "Tag en shot" },
  bong: { 1: "Tag 3 tårer", 2: "Tag en ølbong" },
};

// Vises til den, der blev ramt af en bombe (bomben kan også give en tår)
export const BOMB_TEXT = {
  halfTime: "Du får kun halv tid på dit næste spørgsmål",
  blur: "Dine svar er slørede i starten af et kommende spørgsmål",
  swap: "Dine svar bytter plads i et kommende spørgsmål",
};

// Straffens fulde tekst. drink er niveauet hos den, der skal udføre straffen.
export function penalty(kind, drink = 1, rng = Math.random) {
  if (kind === "task") return pick(TASKS, rng);
  return DRINKS[kind]?.[drink] ?? BOMB_TEXT[kind] ?? "";
}

export const BLOCKED = "Blokeret med et skjold";
export const WINNER_LINE = "1.-pladsen er for god og skal pilles lidt ned";

// Det quizmasteren kan vælge imellem
export const masterChoices = [
  { id: "sip", label: "En tår" },
  { id: "bigSip", label: "En stor tår" },
  { id: "shot", label: "En shot (Hygge: 2 tårer)" },
  { id: "task", label: "En sjov opgave" },
  { id: "free", label: "Lad spilleren gå fri" },
  { id: "masterDrinks", label: "Jeg tager den selv" },
];

// Teksten på hjulets felter. 1 = Hygge, når den er anderledes
const LABELS = {
  give: "Giv tårer", giveShot: "Giv shot", shield: "Skjold", steal: "Tyveri", skaal: "Fællesskål",
  masterDrinks: "Master drikker", masterDecides: "Master vælger", double: "Dobbelt eller fri", again: "Drej igen",
  sip: "Tår", shot: "Shot", bong: "Ølbong",
};
const LABELS_HYGGE = { giveShot: "Giv 3 tårer", shot: "2 tårer", bong: "3 tårer" };

export function LABEL(kind, drink = 1) {
  return (drink === 1 && LABELS_HYGGE[kind]) || LABELS[kind] || "";
}
