// Straffehjulenes felter. Ret frit i tallene her: det er procent, og hvert hjul skal give 100.
// 1 = bedst placeret siden sidste hjul, 5 = dårligst.
export const WHEELS = {
  1: { give: 24, sip: 18, shield: 16, masterDrinks: 13, skaal: 11, steal: 11, shot: 5, giveShot: 2 },
  2: { sip: 24, give: 22, shield: 14, masterDrinks: 12, skaal: 11, steal: 10, shot: 6, giveShot: 1 },
  3: { sip: 26, give: 18, shield: 12, masterDrinks: 11, skaal: 11, again: 11, shot: 8, bong: 3 },
  4: { sip: 28, double: 14, shield: 11, shot: 11, skaal: 11, again: 11, masterDrinks: 10, bong: 4 },
  5: { sip: 30, shot: 15, masterDecides: 15, again: 12, skaal: 11, masterDrinks: 7, shield: 5, bong: 5 },
};

// Når den samme er nummer 1 to hjul i træk: "1.-pladsen er for god og skal pilles lidt ned"
export const WINNER_AGAIN = { sip: 32, shot: 18, give: 15, skaal: 10, masterDrinks: 8, steal: 8, shield: 7, giveShot: 2 };

export const STEAL_POINTS = 200;

// good = grøn, neutral = gul, bad = koral. Shot, ølbong og fællesskål har deres egne farver (css/components.css)
export const TONE = {
  give: "good", giveShot: "good", shield: "good", masterDrinks: "good", steal: "good",
  double: "neutral", again: "neutral", masterDecides: "neutral", skaal: "neutral",
  sip: "bad", shot: "bad", bong: "bad",
};
