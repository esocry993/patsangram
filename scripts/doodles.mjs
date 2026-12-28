// Lays the little drawings of the wallpaper out: node scripts/doodles.mjs
// All of them are drawn for this program. The tile has no seams, whatever crosses an edge
// comes back on the other side.
import { writeFileSync } from "node:fs";

const SIDE = 560;
const drawings = {
  cat: "M10 30V10l8 7h12l8-7v20a14 14 0 0 1-28 0ZM18 25v1M30 25v1M21 32q3 3 6 0M4 27l7 1M44 27l-7 1",
  planet:
    "M24 12a12 12 0 1 1 0 24 12 12 0 0 1 0-24ZM13 29c-6 5-8 8-6 9 3 2 14-4 23-13S44 10 41 8c-2-1-6 1-11 5",
  cup: "M9 18h24v14a9 9 0 0 1-9 9h-6a9 9 0 0 1-9-9ZM33 21h4a5 5 0 0 1 0 11h-4M16 12q-3-4 0-8M24 12q-3-4 0-8",
  leaf: "M8 40C4 18 18 6 40 6c2 22-10 36-32 34ZM8 40C14 28 22 20 32 14M17 27v-9M22 22h10",
  note: "M16 36V12l22-5v23M16 18l22-5M16 36a6 5 0 1 1-12 0 6 5 0 0 1 12 0ZM38 30a6 5 0 1 1-12 0 6 5 0 0 1 12 0Z",
  star: "m24 6 5.500 11.500 12.500 1.600-9.200 8.600 2.400 12.400L24 34l-11.200 6.100 2.400-12.400L6 19.100l12.500-1.600Z",
  heart: "M24 41C8 30 5 21 8 14c3-7 12-7 16 1 4-8 13-8 16-1 3 7 0 16-16 27Z",
  mail: "M6 12h36v24H6ZM6 13l18 14 18-14",
  moon: "M30 8a17 17 0 1 0 12 25A15 15 0 0 1 30 8ZM12 24a2.500 2.500 0 1 0 5 0 2.500 2.500 0 0 0-5 0ZM22 33v.1",
  rocket:
    "M24 4c8 6 10 16 8 28H16C14 20 16 10 24 4ZM16 22l-7 8v8l8-5M32 22l7 8v8l-8-5M24 14a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7ZM20 37l4 7 4-7",
  umbrella:
    "M24 8a18 18 0 0 1 18 17c-3-3-7-3-9 0-2-3-6-4-9-1-3-3-7-2-9 1-2-3-6-3-9 0A18 18 0 0 1 24 8ZM24 5v3M24 24v15a4 4 0 0 0 8 0",
  cactus:
    "M19 42V14a5 5 0 0 1 10 0v28M19 30h-5a5 5 0 0 1-5-5v-4M29 26h4a5 5 0 0 0 5-5v-3M13 42h22M24 16v2M24 24v2M24 32v2",
  fish: "M6 24c8-12 22-12 30 0-8 12-22 12-30 0ZM36 24l8-8v16ZM14 22v1M24 16q5 8 0 16",
  balloon:
    "M24 5a13 14 0 0 1 4 27.500l2 3.500H18l2-3.500A14 14 0 0 1 24 5ZM24 36q-5 4 0 8M29 11q5 3 5 8",
  headphones:
    "M8 30v-6a16 16 0 0 1 32 0v6M8 28h5v12H9a3 3 0 0 1-3-3v-6ZM40 28h-5v12h4a3 3 0 0 0 3-3v-6Z",
  camera:
    "M6 15h9l4-5h10l4 5h9v23H6ZM24 19a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15ZM37 20v.1",
  cone: "M14 22l10 22 10-22M12 22a5 5 0 0 1 2-8 10 10 0 0 1 20 0 5 5 0 0 1 2 8ZM18 30l9 7M30 30l-9 7",
  mushroom:
    "M6 24C6 13 14 7 24 7s18 6 18 17c-6 3-30 3-36 0ZM18 26c1 6 0 10-2 14h16c-2-4-3-8-2-14M14 16a2.500 2.500 0 1 0 5 0 2.500 2.500 0 0 0-5 0ZM27 14a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM36 20v.1",
  bolt: "M27 4 10 27h11l-3 17 18-24H25Z",
  crown: "M6 38V15l10 9 8-15 8 15 10-9v23ZM6 32h36",
  sock: "M16 5h15v19l8 8a6 6 0 0 1-8 9L16 29ZM16 11h15M29 31l5-6",
  gamepad:
    "M14 14h20c7 0 11 8 11 17 0 6-6 7-9 3l-4-5H16l-4 5c-3 4-9 3-9-3 0-9 4-17 11-17ZM14 19v7M10.500 22.500h7M33 20v.1M37 24v.1",
  cloud: "M14 36a9 9 0 0 1 0-18 12 12 0 0 1 23-1 9.500 9.500 0 0 1-1 19Z",
  sun: "M24 15a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM24 4v5M24 39v5M4 24h5M39 24h5M10 10l3.500 3.500M34.500 34.500 38 38M38 10l-3.500 3.500M13.500 34.500 10 38",
  donut:
    "M24 6a18 18 0 1 1 0 36 18 18 0 0 1 0-36ZM24 18a6 6 0 1 1 0 12 6 6 0 0 1 0-12ZM14 14l3 2M33 12l-1 3M37 23l-3-1M34 34l-2-3M14 33l3-1M24 38v-3",
  pizza:
    "M6 12c12-6 24-6 36 0L24 44ZM9 17c10-5 20-5 30 0M17 24a2.500 2.500 0 1 0 5 0 2.500 2.500 0 0 0-5 0ZM29 23v.1M23 33a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z",
  ghost:
    "M10 42V21a14 14 0 0 1 28 0v21l-5-4-4 4-5-4-5 4-4-4ZM19 20v2M29 20v2M21 28q3 3 6 0",
  bulb: "M17 34c0-5-7-8-7-16a14 14 0 0 1 28 0c0 8-7 11-7 16ZM18 39h12M21 44h6M20 20l4 4 4-4M24 24v9",
  flower:
    "M24 18a6 6 0 1 1 0 12 6 6 0 0 1 0-12ZM18.500 20.500a7 7 0 1 1 11 0M30 21.500a7 7 0 1 1-1.500 7.500M28 30a7 7 0 1 1-8 0M19.500 29a7 7 0 1 1-1.500-7.500",
  whale:
    "M5 26c0-8 8-14 18-14s16 7 16 14c0 8-7 12-17 12C12 38 5 34 5 26ZM39 24c4 0 5-4 4-9M39 24c-3-3-3-6-1-9M14 24v1M20 8q-3-5-6-3M20 8q2-5 6-4M8 30q8 5 18 2",
  dice: "M8 16 24 8l16 8v17l-16 8-16-8ZM8 16l16 8 16-8M24 24v17M24 15v.1M15 26v.1M18 32v.1M31 31v.1",
  book: "M24 12C18 7 10 7 5 9v27c5-2 13-2 19 3 6-5 14-5 19-3V9c-5-2-13-2-19 3ZM24 12v27",
  acorn:
    "M10 18c0-6 6-9 14-9s14 3 14 9ZM12 18c0 12 6 18 12 22 6-4 12-10 12-22M24 9V4",
  tree: "M24 5 12 20h6L9 32h11v11h8V32h11L30 20h6Z",
  cherry:
    "M9 35a7 7 0 1 0 14 0 7 7 0 0 0-14 0ZM27 33a7 7 0 1 0 14 0 7 7 0 0 0-14 0ZM16 28C18 16 26 8 36 6M34 26c0-8 1-14 2-20M36 6c-8-3-14 0-16 5 7 3 13 0 16-5Z",
  bell: "M10 34c4-4 3-10 4-16a10 10 0 0 1 20 0c1 6 0 12 4 16ZM20 38a4 4 0 0 0 8 0M24 8V4",
};
// Between them there are only dots, rings and crosses.
const small = [
  "M24 16a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z",
  "M24 13v22M13 24h22",
  "M24 20a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z",
];

let seed = 20261227;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const placed = [];
const free = (x, y, r, gap) =>
  placed.every((p) => {
    const dx = Math.min(Math.abs(x - p.x), SIDE - Math.abs(x - p.x));
    const dy = Math.min(Math.abs(y - p.y), SIDE - Math.abs(y - p.y));
    return Math.hypot(dx, dy) >= r + p.r + gap;
  });
function put(d, scale, r, gap, tries) {
  for (let i = 0; i < tries; i++) {
    const [x, y] = [random() * SIDE, random() * SIDE];
    if (!free(x, y, r, gap)) continue;
    placed.push({ d, x, y, r, scale, turn: Math.round(random() * 70 - 35) });
    return true;
  }
}
const names = Object.keys(drawings);
const order = [...names, ...names, ...names]
  .map((n) => [random(), n])
  .sort((a, b) => a[0] - b[0]);
for (const size of [1.35, 1.1, 0.86])
  for (const [, n] of order.splice(0, names.length))
    put(drawings[n], size, 21 * size, 5, 900);
for (let i = 0; i < 90; i++) put(small[i % small.length], 0.2, 5, 5, 60);

const n = (v) => Number(v.toFixed(1));
const parts = placed.flatMap(({ d, x, y, r, scale, turn }) =>
  [-SIDE, 0, SIDE].flatMap((dx) =>
    [-SIDE, 0, SIDE]
      .filter(
        (dy) =>
          x + dx > -r - 6 &&
          x + dx < SIDE + r + 6 &&
          y + dy > -r - 6 &&
          y + dy < SIDE + r + 6,
      )
      .map(
        (dy) =>
          `<path transform="translate(${n(x + dx)} ${n(y + dy)}) rotate(${turn}) scale(${scale}) translate(-24 -24)" stroke-width="${n(1.5 / scale)}" d="${d}"/>`,
      ),
  ),
);
writeFileSync(
  new URL("../src/assets/doodles.svg", import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 ${SIDE} ${SIDE}" fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${parts.join("")}</svg>\n`,
);
console.log(placed.length, "drawings");
