# Nytårsquiz 2026

En quiz til nytårsaften: spørgsmål på projektoren, svar på mobilen og straffehjul undervejs.

## Læg den på nettet med GitHub Pages

1. Opret et nyt offentligt repository på GitHub, fx `nytaarsquiz`.
2. Læg alle filer fra denne mappe i det (indholdet, ikke selve mappen).
3. Gå til Settings → Pages. Vælg "Deploy from a branch", branch `main` og mappen `/ (root)`. Gem.
4. Efter et par minutter ligger spillet på `https://DITNAVN.github.io/nytaarsquiz/`.

## Spil

1. Åbn `https://DITNAVN.github.io/nytaarsquiz/skaerm.html` på pc'en med projektoren.
2. Scan den lille QR-kode på skærmen med din egen mobil. Den er quizmasterens fjernbetjening.
3. Spillerne scanner den store QR-kode og skriver navn.
4. Tryk "Næste" på din mobil. Mellemrum på pc'en virker som reserve.

Pc og mobiler skal være på nettet. Lad pc'ens fane være åben og synlig hele spillet, for den styrer det hele.

## Prøv det alene

Tilføj `?demo` til en side, fx `skaerm.html?demo`. Så spiller fem falske spillere med.
Lokalt kræver det en lille webserver: `python3 -m http.server` i mappen, og så `http://localhost:8000/skaerm.html?demo`.

## Hvor retter jeg hvad?

| Du vil ændre | Fil |
|---|---|
| Reservevej, når direkte forbindelse er spærret | `js/reserve.js` |
| De rigtige spørgsmål | `js/questions.js` |
| Prøvespørgsmål (åbn `skaerm.html?proeve`) | `js/proevespoergsmaal.js` |
| Hvor tit straffehjulet kommer, læsetid | `js/indstillinger.js` |
| Hjulenes felter og procenter | `js/hjulfelter.js` |
| Straffe og tekster på hjulet | `js/content.js` |
| Regler og point | `js/engine.js` |
| Farver og skrift | `css/base.css` |
| Storskærmen | `js/screen.js`, `css/screen.css` |
| Mobilerne | `js/phone.js`, `js/master.js`, `css/phone.css` |

Hele aftalen om, hvordan delene taler sammen, står i `docs/SPEC.md`.
Spørgsmål og svar ligger åbent i koden, så en nysgerrig spiller kan i teorien finde dem på GitHub.

## Test

`npm test` (kræver Node.js, ingen installation af pakker)
