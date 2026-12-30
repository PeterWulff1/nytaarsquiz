// Stednavne til kortene, så man kan finde rundt. Bruges af js/map.js.
//
// Hver linje: [navn, længdegrad (øst), breddegrad (nord), rang]
// rang 1 vises altid, hvis der er plads. 2, 3 og 4 kommer frem, når man zoomer ind.
// Støder to navne sammen, vinder den laveste rang, og ved samme rang den, der står først.
//
// Skriv ikke små steder på, som er svaret på et spørgsmål. Er svaret en by på listen,
// kan navnet skjules på kortet: createMap({ map: 'danmark', skjul: ['Randers'] })
//
// lande = lande, egne = landsdele og øer, have = farvande, byer = byer (får en prik)
export const STEDNAVNE = {
  verden: {
    lande: [
      ['USA', -99, 39.5, 1], ['Canada', -106, 58, 1], ['Brasilien', -52, -10, 1], ['Rusland', 98, 62, 1],
      ['Kina', 103, 35.5, 1], ['Australien', 134, -25, 1], ['Indien', 78.5, 22.5, 1], ['Grønland', -41, 73, 1],
      ['Danmark', 9.3, 56.1, 1], ['Argentina', -65.5, -36, 1], ['Algeriet', 2.6, 28.3, 1], ['Sydafrika', 23, -31, 1],

      ['Mexico', -102.5, 24, 2], ['Japan', 138, 36.6, 2], ['Indonesien', 114, -1, 2], ['Egypten', 29.5, 26.7, 2],
      ['Saudi-Arabien', 44.5, 24, 2], ['Kasakhstan', 67, 48.3, 2], ['Mongoliet', 103.5, 46.8, 2], ['Iran', 54, 32.5, 2],
      ['Tyrkiet', 35, 39.1, 2], ['Frankrig', 2.5, 46.7, 2], ['Spanien', -3.8, 40, 2], ['Island', -18.6, 65, 2],
      ['Norge', 9, 61.3, 2], ['Sverige', 15.5, 62.8, 2], ['Finland', 26.3, 63.2, 2], ['Storbritannien', -1.8, 53, 2],
      ['Tyskland', 10.3, 51, 2], ['Peru', -75, -9.5, 2], ['Colombia', -73, 4, 2], ['Nigeria', 8, 9.5, 2],
      ['DR Congo', 23.5, -2.8, 2], ['New Zealand', 171.5, -43.5, 2], ['Madagaskar', 46.7, -19.5, 2],

      ['Italien', 12.6, 42.9, 3], ['Polen', 19.3, 52.1, 3], ['Ukraine', 31.5, 49, 3], ['Grækenland', 22, 39.5, 3],
      ['Portugal', -8.1, 39.6, 3], ['Irland', -8, 53.2, 3], ['Rumænien', 25, 45.9, 3], ['Marokko', -6.3, 32, 3],
      ['Libyen', 17.5, 27, 3], ['Sudan', 30, 15.5, 3], ['Etiopien', 39.5, 8.6, 3], ['Kenya', 37.9, 0.6, 3],
      ['Tanzania', 34.8, -6.3, 3], ['Angola', 17.5, -12.3, 3], ['Namibia', 17, -22, 3], ['Mali', -2.5, 18, 3],
      ['Irak', 43.5, 33, 3], ['Afghanistan', 66, 33.8, 3], ['Pakistan', 68.8, 29, 3], ['Thailand', 101, 15.6, 3],
      ['Vietnam', 108, 14, 3], ['Filippinerne', 122.5, 12.5, 3], ['Sydkorea', 127.9, 36.4, 3], ['Papua Ny Guinea', 144, -6.4, 3],
      ['Chile', -70.8, -28, 3], ['Bolivia', -64.7, -16.8, 3], ['Venezuela', -66, 7, 3], ['Cuba', -78.8, 21.8, 3],

      ['Østrig', 14.3, 47.5, 4], ['Schweiz', 8.2, 46.8, 4], ['Holland', 5.6, 52.3, 4], ['Belgien', 4.6, 50.6, 4],
      ['Tjekkiet', 15.4, 49.8, 4], ['Ungarn', 19.3, 47.1, 4], ['Bulgarien', 25.2, 42.7, 4], ['Belarus', 28, 53.5, 4],
      ['Uruguay', -56, -32.8, 4], ['Paraguay', -58.5, -23.2, 4], ['Ecuador', -78.4, -1.4, 4], ['Guatemala', -90.4, 15.6, 4],
      ['Ghana', -1.2, 7.8, 4], ['Senegal', -14.7, 14.6, 4], ['Zambia', 26.5, -14.5, 4], ['Botswana', 23.8, -22.2, 4],
      ['Mozambique', 38, -14.8, 4], ['Somalia', 46, 5, 4], ['Yemen', 47.5, 15.8, 4], ['Oman', 56.8, 20.8, 4],
      ['Usbekistan', 63, 41.8, 4], ['Nepal', 83.6, 28.4, 4], ['Myanmar', 96, 21.5, 4], ['Malaysia', 102.3, 4.3, 4],
    ],
    byer: [
      ['København', 12.57, 55.68, 2], ['New York', -74.0, 40.71, 2], ['Tokyo', 139.69, 35.69, 2], ['Sydney', 151.21, -33.87, 2],
      ['London', -0.13, 51.51, 2], ['Moskva', 37.62, 55.75, 2], ['Beijing', 116.4, 39.9, 2], ['Rio de Janeiro', -43.2, -22.91, 2],
      ['Los Angeles', -118.24, 34.05, 2], ['Cairo', 31.24, 30.04, 2], ['Cape Town', 18.42, -33.92, 2], ['Delhi', 77.21, 28.61, 2],

      ['Paris', 2.35, 48.86, 3], ['Berlin', 13.4, 52.52, 3], ['Madrid', -3.7, 40.42, 3], ['Rom', 12.5, 41.9, 3],
      ['Stockholm', 18.07, 59.33, 3], ['Istanbul', 28.98, 41.01, 3], ['Mexico City', -99.13, 19.43, 3], ['Buenos Aires', -58.38, -34.6, 3],
      ['Shanghai', 121.47, 31.23, 3], ['Mumbai', 72.88, 19.08, 3], ['Bangkok', 100.5, 13.76, 3], ['Singapore', 103.82, 1.35, 3],
      ['Jakarta', 106.85, -6.21, 3], ['Dubai', 55.27, 25.2, 3], ['Lagos', 3.38, 6.52, 3], ['Nairobi', 36.82, -1.29, 3],
      ['Chicago', -87.63, 41.88, 3], ['Miami', -80.19, 25.76, 3], ['Toronto', -79.38, 43.65, 3], ['Vancouver', -123.12, 49.28, 3],
      ['Lima', -77.04, -12.05, 3], ['Bogotá', -74.07, 4.71, 3], ['Santiago', -70.67, -33.45, 3], ['Perth', 115.86, -31.95, 3],
      ['Auckland', 174.76, -36.85, 3], ['Reykjavik', -21.94, 64.15, 3], ['Nuuk', -51.72, 64.18, 3],

      ['Oslo', 10.75, 59.91, 4], ['Helsinki', 24.94, 60.17, 4], ['Warszawa', 21.01, 52.23, 4], ['Wien', 16.37, 48.21, 4],
      ['Athen', 23.73, 37.98, 4], ['Lissabon', -9.14, 38.72, 4], ['Dublin', -6.26, 53.35, 4], ['Kyiv', 30.52, 50.45, 4],
      ['Teheran', 51.39, 35.69, 4], ['Seoul', 126.98, 37.57, 4], ['Hongkong', 114.17, 22.32, 4], ['Manila', 120.98, 14.6, 4],
      ['Melbourne', 144.96, -37.81, 4], ['Johannesburg', 28.05, -26.2, 4], ['Casablanca', -7.59, 33.57, 4],
      ['San Francisco', -122.42, 37.77, 4], ['Houston', -95.37, 29.76, 4],
    ],
  },

  danmark: {
    lande: [['Sverige', 13.85, 56.25, 1], ['Tyskland', 9.6, 54.6, 1]],
    egne: [
      ['Jylland', 9.0, 56.28, 1], ['Sjælland', 11.75, 55.53, 1], ['Fyn', 10.4, 55.2, 1], ['Bornholm', 14.8, 55.13, 1],
      ['Lolland', 11.35, 54.76, 2], ['Falster', 11.97, 54.86, 3], ['Læsø', 11.0, 57.27, 3], ['Samsø', 10.6, 55.86, 3],
      ['Langeland', 10.83, 54.99, 4], ['Als', 9.92, 54.98, 4], ['Møn', 12.35, 54.99, 4], ['Mors', 8.75, 56.83, 4],
    ],
    have: [['Vesterhavet', 7.95, 55.95, 2], ['Kattegat', 11.4, 56.6, 1], ['Østersøen', 13.4, 54.9, 1], ['Skagerrak', 8.9, 57.75, 2]],
    byer: [
      ['København', 12.57, 55.68, 1], ['Aarhus', 10.2, 56.16, 1], ['Esbjerg', 8.45, 55.47, 1], ['Odense', 10.39, 55.4, 1], ['Aalborg', 9.92, 57.05, 1],

      ['Kolding', 9.47, 55.49, 2], ['Randers', 10.04, 56.46, 2], ['Herning', 8.97, 56.14, 2], ['Rønne', 14.7, 55.1, 2],
      ['Skagen', 10.58, 57.72, 2], ['Næstved', 11.76, 55.23, 2], ['Viborg', 9.4, 56.45, 2], ['Thisted', 8.69, 56.96, 2],
      ['Sønderborg', 9.79, 54.91, 2], ['Helsingør', 12.61, 56.04, 2],

      ['Vejle', 9.54, 55.71, 3], ['Horsens', 9.85, 55.86, 3], ['Roskilde', 12.08, 55.64, 3], ['Silkeborg', 9.55, 56.17, 3],
      ['Holstebro', 8.62, 56.36, 3], ['Frederikshavn', 10.54, 57.44, 3], ['Svendborg', 10.61, 55.06, 3], ['Nykøbing F', 11.87, 54.77, 3],
      ['Hillerød', 12.31, 55.93, 3], ['Ribe', 8.76, 55.33, 3], ['Skive', 9.03, 56.57, 3], ['Grenaa', 10.88, 56.41, 3],
      ['Kalundborg', 11.09, 55.68, 3], ['Hjørring', 9.98, 57.46, 3],

      ['Fredericia', 9.75, 55.57, 4], ['Slagelse', 11.35, 55.4, 4], ['Holbæk', 11.71, 55.72, 4], ['Ringkøbing', 8.24, 56.09, 4],
      ['Aabenraa', 9.42, 55.04, 4], ['Haderslev', 9.49, 55.25, 4], ['Tønder', 8.86, 54.94, 4], ['Hobro', 9.79, 56.64, 4],
      ['Nakskov', 11.14, 54.83, 4], ['Malmø', 13.0, 55.6, 4], ['Gøteborg', 11.97, 57.71, 4], ['Flensborg', 9.44, 54.79, 4],
      ['Kiel', 10.13, 54.32, 4],
    ],
  },
};
