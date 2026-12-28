// Laver js/mapdata.js ud fra Natural Earth (offentligt eje, via npm-pakken world-atlas).
// Køres kun, hvis kortet skal ændres:
//   npm install world-atlas topojson-client      (i en vilkårlig mappe)
//   node tests/make-mapdata.mjs /sti/til/node_modules
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const modules = resolve(process.argv[2] || 'node_modules');
const require = createRequire(modules + '/');
const { merge, mesh } = require(modules + '/topojson-client');
const load = (name) => JSON.parse(readFileSync(`${modules}/world-atlas/countries-${name}.json`, 'utf8'));

// De to projektions-funktioner kopieres ordret over i mapdata.js, så kort og nåle altid regner ens.
// miller = hele verden, mercator = Danmark. Enhed: kortets egne koordinater, (0,0) øverst til venstre.
function project(proj, lon, lat) {
  const rad = Math.PI / 180;
  const c = proj.type === 'miller' ? 0.8 : 1;
  const turn = ((((lon - proj.west) % 360) + 360) % 360); // grader øst for kortets venstre kant
  const east = turn > proj.wrapAt ? turn - 360 : turn;
  const north = Math.log(Math.tan(Math.PI / 4 + (c * lat * rad) / 2)) / c;
  return [east * rad * proj.k, (proj.top - north) * proj.k];
}
function unproject(proj, x, y) {
  const rad = Math.PI / 180;
  const c = proj.type === 'miller' ? 0.8 : 1;
  const lon = proj.west + x / proj.k / rad;
  const lat = ((Math.atan(Math.exp((proj.top - y / proj.k) * c)) - Math.PI / 4) * 2) / c / rad;
  return [((((lon + 180) % 360) + 360) % 360) - 180, lat];
}

function makeProj(type, k, { west, east, south, north }) {
  const proj = { type, west, wrapAt: 360 - (360 - (east - west)) / 2, k, top: 0 };
  proj.top = -project(proj, west, north)[1] / k;
  const [, height] = project(proj, west, south);
  return { proj, width: Math.round((east - west) * (Math.PI / 180) * k), height: Math.round(height) };
}

// Pak topologiens kurver ud, projicér dem og forenkl dem (Douglas-Peucker).
// Fordi det sker på de delte kurver, passer nabolande stadig sammen bagefter.
function prepare(topology, proj, tolerance) {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map((arc) => {
    let x = 0; let y = 0;
    const points = arc.map(([dx, dy]) => {
      x += dx; y += dy;
      const lon = x * scale[0] + translate[0];
      const lat = Math.max(-85, Math.min(85, y * scale[1] + translate[1]));
      // Uden ombrydning: ringe til venstre for kanten flyttes samlet bagefter
      const [, py] = project(proj, lon, lat);
      return [(lon - proj.west) * (Math.PI / 180) * proj.k, py];
    });
    return simplify(unwrap(points, 2 * Math.PI * proj.k), tolerance);
  });
  return { ...topology, arcs, transform: undefined };
}
// Hopper en linje fra 180° øst til 180° vest, fortsættes den i stedet ud over kanten
function unwrap(line, world) {
  let shift = 0;
  return line.map(([x, y], i) => {
    if (i) shift -= Math.round((x - line[i - 1][0]) / world) * world;
    return [x + shift, y];
  });
}
function simplify(points, tolerance) {
  const keep = new Set([0, points.length - 1]);
  const closed = Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 1e-9;
  const stack = [[0, points.length - 1, closed]];
  while (stack.length) {
    const [a, b, force] = stack.pop();
    let far = 0; let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distance(points[i], points[a], points[b]);
      if (d > far) { far = d; at = i; }
    }
    if (at > 0 && (far > tolerance || force)) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  // Små øer må ikke forsvinde: behold mindst en trekant
  if (closed && keep.size < 4 && points.length > 3) {
    keep.add(Math.floor(points.length / 3)); keep.add(Math.floor((points.length * 2) / 3));
  }
  return points.filter((_, i) => keep.has(i));
}
function distance([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax; const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// Klip en ring til et rektangel (Sutherland-Hodgman)
function clip(ring, [x0, y0, x1, y1]) {
  const sides = [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]];
  for (const [axis, limit, sign] of sides) {
    const input = ring; ring = [];
    input.forEach((p, i) => {
      const q = input[(i + input.length - 1) % input.length];
      const inP = (p[axis] - limit) * sign >= 0; const inQ = (q[axis] - limit) * sign >= 0;
      if (inP !== inQ) {
        const t = (limit - q[axis]) / (p[axis] - q[axis]);
        ring.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
      }
      if (inP) ring.push(p);
    });
    if (!ring.length) return ring;
  }
  return ring;
}

// Hele tal og relative koordinater fylder mindst
function toPath(lines, closed) {
  let out = '';
  for (const line of lines) {
    const pts = line.map(([x, y]) => [Math.round(x), Math.round(y)]).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    if (closed && pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
    if (pts.length < (closed ? 3 : 2)) continue;
    out += `M${pts[0][0]} ${pts[0][1]}l`;
    out += pts.slice(1).map((p, i) => `${p[0] - pts[i][0]} ${p[1] - pts[i][1]}`).join(' ').replace(/ -/g, '-');
    if (closed) out += 'z';
  }
  return out;
}

function build({ file, type, k, view, data, tolerance, highlight, skip = [] }) {
  const { proj, width, height } = makeProj(type, k, view);
  const topology = prepare(load(file), proj, tolerance);
  const all = topology.objects.countries.geometries.filter((g) => !skip.includes(g.id));
  const [bx0, by0] = [(data.west - proj.west) * (Math.PI / 180) * k, project(proj, view.west, data.north)[1]];
  const [bx1, by1] = [(data.east - proj.west) * (Math.PI / 180) * k, project(proj, view.west, data.south)[1]];
  const box = [bx0, by0, bx1, by1].map(Math.round);
  const world = 2 * Math.PI * k;
  // Det yderste af Sibirien og Aleuterne ligger vest for 180°: flyt dem over til højre side
  const wrap = (line) => {
    if (type !== 'miller') return line;
    line = unwrap(line, world);
    const middle = (Math.min(...line.map((p) => p[0])) + Math.max(...line.map((p) => p[0]))) / 2;
    const move = -Math.floor(middle / world) * world;
    return line.map(([x, y]) => [x + move, y]);
  };
  const land = (geometries) => toPath(
    merge(topology, geometries).coordinates.flat().map((ring) => clip(wrap(ring), box)).filter((r) => r.length), true);
  // Landegrænser: kun dem, der er helt eller delvist inde i billedet
  const borders = mesh(topology, topology.objects.countries, (a, b) => a !== b && !skip.includes(a.id) && !skip.includes(b.id))
    .coordinates.map(wrap).filter((l) => l.some(([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3]));
  return {
    proj, width, height, box,
    land: land(all.filter((g) => g.id !== highlight)),
    focus: highlight ? land(all.filter((g) => g.id === highlight)) : '',
    borders: toPath(borders, false),
  };
}

const MAPS = {
  verden: build({
    file: '50m', type: 'miller', k: 1600, tolerance: 1.6, skip: ['010'], // uden Antarktis
    view: { west: -169, east: 191, south: -57, north: 83.7 },
    data: { west: -169, east: 191, south: -57, north: 84 },
  }),
  danmark: build({
    file: '10m', type: 'mercator', k: 40000, tolerance: 1.2, highlight: '208',
    view: { west: 7.5, east: 15.5, south: 54.45, north: 58.2 },
    data: { west: 0, east: 23, south: 52, north: 60.5 },
  }),
};

const target = new URL('../js/mapdata.js', import.meta.url);
const js = `// Genereret af tests/make-mapdata.mjs. Ret ikke i hånden.
// Kortdata: Natural Earth (offentligt eje).

// lon/lat → kortets koordinater
export ${project}

// kortets koordinater → [lon, lat]
export ${unproject}

// width/height = udsnittet, der vises uden zoom. box = det område, der er tegnet land i [x0, y0, x1, y1].
export const MAPS = ${JSON.stringify(MAPS, null, 1)};
`;
writeFileSync(target, js);
for (const [name, m] of Object.entries(MAPS)) console.log(name, m.width, m.height, m.box, 'land', m.land.length, 'fokus', m.focus.length, 'grænser', m.borders.length);
console.log('I alt', Math.round(js.length / 1024), 'KB');
