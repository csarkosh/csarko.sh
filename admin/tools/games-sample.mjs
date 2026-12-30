#!/usr/bin/env node
// The Games page's sample (`?preview`): made-up page loads run through the real people and
// index-card code, on a fixed clock with nothing random. Every place and id is invented. Writes
// admin/public/sample/games/people.json and the `games` entry of sample/kpis.json; a test holds
// the committed files to it.
//
//   node admin/tools/games-sample.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createGamesQueries } from "../api/src/games-queries.mjs";
import { createMemoryStore } from "../api/src/store.mjs";

const NOW = Date.parse("2026-12-30T13:05:00Z");
const DAY = 86_400_000;
export const PEOPLE_FILE = fileURLToPath(new URL("../public/sample/games/people.json", import.meta.url));
export const KPIS_FILE = fileURLToPath(new URL("../public/sample/kpis.json", import.meta.url));

// Systems: [os, gpu, mobile, the user agent's handset].
const S = {
  rtx3060: ["win32-x64", "NVIDIA GeForce RTX 3060", false],
  rtx4070: ["win32-x64", "NVIDIA GeForce RTX 4070 Ti", false],
  gtx: ["win32-x64", "NVIDIA GeForce GTX 1660", false],
  amd: ["win32-x64", "AMD Radeon RX 6700 XT", false],
  iris: ["win32-x64", "Intel Iris Xe Graphics", false],
  m1: ["darwin-arm64", "Apple M1", false],
  m2: ["darwin-arm64", "Apple M2 Pro", false],
  m3: ["darwin-arm64", "Apple M3 Max", false],
  linux: ["linux-x64", "AMD Radeon RX 7800 XT", false],
  iphone: ["darwin-arm64", "Apple GPU", true, "iPhone"],
  ipad: ["darwin-arm64", "Apple GPU", true, "iPad"],
  adreno: ["other", "Qualcomm Adreno 740", true],
  mali: ["other", "ARM Mali-G715", true],
  tesla: ["linux-x64", "NVIDIA Tesla T4", false],
  untold: [null, null, null],
};

// Places, all invented: [city, region, country, latitude, longitude].
const P = {
  quill: ["Quillbrook", "Westshire", "GB", 52, -2],
  larkmouth: ["Larkmouth", "Eastmarch", "GB", 54, -1],
  vessby: ["Vessby", "Norrmark", "SE", 60, 15],
  brennfeld: ["Brennfeld", "Nordtal", "DE", 51, 10],
  lumiere: ["Lumiere-sur-Aube", "Val Clair", "FR", 47, 3],
  soto: ["Soto del Faro", "La Ribera", "ES", 40, -4],
  hoshizaki: ["Hoshizaki", "Minami", "JP", 36, 138],
  haneul: ["Haneul", "Dong", "KR", 37, 128],
  claro: ["Porto Claro", "Serra Alta", "BR", -20, -45],
  maple: ["Maple Narrows", "Lakehead", "CA", 49, -85],
  kurra: ["Kurrawong Flats", "Outer Plains", "AU", -31, 147],
  nirmal: ["Nirmalpur", "Madhya Kshetra", "IN", 23, 79],
  wierz: ["Wierzbin", "Zachod", "PL", 52, 19],
  molen: ["Molenhaven", "Waterland", "NL", 52, 5],
  cenote: ["San Cenote", "El Valle", "MX", 21, -101],
  fern: ["Fernhollow", "Midland Vale", "US", 39, -96],
  none: [null, null, null, null, null],
};

// What a page load did.
const looked = {};
const gaveUp = { pressed: true };
const turned = (why) => ({ away: true, why });
const played = (minutes, fps, more = {}) => ({ pressed: true, started: true, beats: Math.round(minutes * 2), fps, dur_ms: Math.round(minutes * 60_000) + 20_000, ready_ms: 4000 + Math.round(minutes * 700), ...more });

/** One browser in one game: its loads as [days ago, what it did]. An id is of one game only. */
const person = (id, game, system, place, loads, owner = false) => loads.map(([ago, did], i) => {
  const [os, gpu, mobile, handset = null] = S[system];
  const [city, region, country, la, lo] = P[place];
  const start = NOW - Math.round(ago * DAY);
  return {
    sid: `${id}-${game}-${i}`, vid: id, game,
    first_at: new Date(start).toISOString(), last_at: new Date(start + (did.dur_ms ?? 20_000)).toISOString(),
    owner, os, gpu, mobile, handset, browser: null, city, region, country, la, lo,
    pressed: false, started: false, finished: false, deaths: 0, beats: 0, fps: null, far: null, dur_ms: null, ready_ms: null,
    errors: 0, away: false, why: null, light: null, checkpoint: null, phases: null, acts: null, ...did,
  };
});

export const VISITS = [
  // The owner, the browsers that look like the owner's, a test machine and a marked one.
  ...person("own-desk-01", "dayhike", "m3", "quill", [[0.1, played(22, 90, { far: 0.8, phases: "scene,chase" })], [3.2, played(9, 88, { far: 0.3 })], [19, played(14, 91, { far: 0.55 })]], true),
  ...person("own-hunt-01", "redhunt", "m3", "quill", [[1.4, played(6, 76)]], true),
  ...person("own-below-01", "downbelow", "m3", "quill", [[5.1, played(11, 72, { acts: "entrance,winch,pump", phases: "descent", far: 0.34 })]], true),
  ...person("like-mac-01", "portashford", "m3", "quill", [[0.6, played(3, 80)]]),
  ...person("like-early-01", "downbelow", "untold", "quill", [[2.2, gaveUp]]),
  ...person("test-rack-01", "dayhike", "tesla", "fern", [[4.3, played(1.5, 24, { far: 0.01 })], [11.3, looked]]),
  ...person("marked-phone-01", "portashford", "iphone", "larkmouth", [[1.9, played(5, 41)]]),
  // A neighbour with the owner's kind of machine, said to be somebody else.
  ...person("neighbour-01", "ascentfromdarkness", "m3", "quill", [[6.4, played(8, 66, { light: 3, deaths: 2 })]]),

  // Day Hike.
  ...person("pl-7f3a91", "dayhike", "rtx4070", "vessby", [[0.2, played(31, 118, { finished: true, far: 1, phases: "scene,chase", deaths: 3 })], [2.3, played(18, 112, { far: 0.7, phases: "scene", deaths: 1 })], [8.5, played(7, 109, { far: 0.24 })]]),
  ...person("pl-b20c44", "dayhike", "rtx3060", "brennfeld", [[0.4, played(12, 61, { far: 0.41 })]]),
  ...person("pl-05de17", "dayhike", "m1", "lumiere", [[0.9, played(16, 34, { far: 0.66, deaths: 1, errors: 1 })], [0.95, gaveUp]]),
  ...person("pl-c9a2f0", "dayhike", "adreno", "claro", [[1.6, turned("no-adapter")]]),
  ...person("pl-31bb8d", "dayhike", "untold", "hoshizaki", [[2.7, looked]]),
  ...person("pl-8e4471", "dayhike", "gtx", "maple", [[3.6, played(24, 47, { phases: "scene,chase", far: 0.9, deaths: 4 })], [9.8, played(10, 45, { far: 0.3 })]]),
  ...person("pl-d0f653", "dayhike", "iphone", "kurra", [[4.8, gaveUp]]),
  ...person("pl-6a17ce", "dayhike", "linux", "wierz", [[7.4, played(19, 58, { phases: "scene", far: 0.85 })]]),
  ...person("pl-f4302b", "dayhike", "iris", "nirmal", [[10.2, played(2, 19, { far: 0.01, errors: 2 })]]),
  ...person("pl-1199ab", "dayhike", "m2", "molen", [[16.5, played(27, 60, { finished: true, far: 1, phases: "scene,chase", deaths: 2 })]]),
  ...person("pl-70c5d8", "dayhike", "mali", "cenote", [[23, turned("no-webgpu")]]),

  // Port Ashford.
  ...person("pl-2b9d06", "portashford", "rtx4070", "fern", [[0.3, played(17, 96)], [5.6, played(6, 93)]]),
  ...person("pl-aa08e5", "portashford", "m2", "soto", [[2.1, played(9, 57)]]),
  ...person("pl-4c71f9", "portashford", "iphone", "haneul", [[3.1, played(4, 29, { errors: 1 })]]),
  ...person("pl-e352a7", "portashford", "amd", "claro", [[8.9, played(13, 71)]]),
  ...person("pl-93f01c", "portashford", "untold", "none", [[12.4, looked]]),
  ...person("pl-58ad3e", "portashford", "adreno", "nirmal", [[17.2, turned("short")]]),
  ...person("pl-0c6b72", "portashford", "rtx3060", "brennfeld", [[24.6, played(8, 63)]]),

  // The Ascent from Darkness.
  ...person("pl-b7e119", "ascentfromdarkness", "amd", "hoshizaki", [[0.8, played(11, 84, { finished: true, light: 7, deaths: 5 })], [6.1, played(6, 82, { light: 4, deaths: 3 })]]),
  ...person("pl-3d85c0", "ascentfromdarkness", "m1", "maple", [[4.1, played(4, 44, { light: 2, deaths: 1 })]]),
  ...person("pl-c41a68", "ascentfromdarkness", "gtx", "soto", [[13.7, gaveUp]]),
  ...person("pl-995e2f", "ascentfromdarkness", "mali", "haneul", [[20.3, turned("software")]]),

  // There's Something Down Below.
  ...person("pl-12f7b4", "downbelow", "rtx3060", "molen", [[1.2, played(15, 67, { phases: "descent,ride", acts: "entrance,winch,pump,power", far: 1, finished: true, deaths: 2 })]]),
  ...person("pl-ef20d9", "downbelow", "m2", "larkmouth", [[5.9, played(7, 55, { phases: "descent", acts: "entrance,winch", far: 0.22 })]]),
  ...person("pl-6078ba", "downbelow", "iris", "wierz", [[9.1, played(3, 26, { phases: "descent", acts: "entrance", far: 0.03 })]]),
  ...person("pl-a4c935", "downbelow", "untold", "lumiere", [[15.8, looked]]),
  ...person("pl-7be601", "downbelow", "adreno", "cenote", [[27.4, turned("no-adapter")]]),

  // The Red Hunt: its build sends no death, checkpoint or finish.
  ...person("pl-d9134f", "redhunt", "rtx4070", "vessby", [[1.1, played(21, 120)], [7.7, played(9, 117)]]),
  ...person("pl-25ac87", "redhunt", "linux", "kurra", [[10.9, played(5, 52)]]),
  ...person("pl-86b0e3", "redhunt", "iphone", "fern", [[14.6, gaveUp]]),
  ...person("pl-f1c25a", "redhunt", "gtx", "claro", [[22.1, played(26, 49)]]),

  // Before the page's longest range: for the index card's twelve weeks.
  ...person("pl-old-0001", "dayhike", "rtx3060", "brennfeld", [[36, played(9, 60)], [44, played(12, 61)]]),
  ...person("pl-old-0002", "dayhike", "m1", "vessby", [[39, played(5, 40)], [52, looked]]),
  ...person("pl-old-0003", "portashford", "amd", "maple", [[47, played(14, 70)], [58, played(7, 66)], [61, gaveUp]]),
  ...person("pl-old-0004", "dayhike", "gtx", "soto", [[66, played(3, 33)], [73, turned("no-adapter")]]),
];

const MARKS = { "marked-phone-01": "me", "neighbour-01": "not" };

/** `{ people, kpis }` as the API would answer them for this sample at NOW. */
export async function gamesSample() {
  const store = createMemoryStore();
  for (const [id, mark] of Object.entries(MARKS)) await store.setGameMark(id, mark, new Date(NOW).toISOString());
  const queries = createGamesQueries({ games: { configured: true, visits: async () => VISITS }, store, now: () => NOW });
  return { people: await queries.people(30, "UTC"), kpis: await queries.kpis() };
}

export const peopleText = (people) => `${JSON.stringify(people, null, 1)}\n`;

/** A value on one line, spaced as kpis.json writes its KPIs. */
const inline = (v) => {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`;
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }`;
};

/**
 * kpis.json's `text` with `card` as its `games` entry, after the films'; the four entries of the
 * games' own pages go. Every other entry keeps its text as it was.
 */
export function withGamesKpis(text, card) {
  const entries = [...text.matchAll(/^ {2}"([^"]+)": \{\n[\s\S]*?\n {2}\}(?=,?\n)/gm)]
    .map(([block, name]) => ({ name, block }))
    .filter(({ name }) => name !== "games" && !name.startsWith("game-"));
  const block = [
    '  "games": {',
    `    "app": ${inline(card.app)},`,
    `    "at": ${inline(card.at)},`,
    '    "kpis": [',
    card.kpis.map((k) => `      ${inline(k)}`).join(",\n"),
    "    ],",
    `    "health": ${inline(card.health)}`,
    "  }",
  ].join("\n");
  const after = entries.findIndex((e) => e.name === "film");
  entries.splice(after < 0 ? entries.length : after + 1, 0, { name: "games", block });
  return `{\n${entries.map((e) => e.block).join(",\n")}\n}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { people, kpis } = await gamesSample();
  writeFileSync(PEOPLE_FILE, peopleText(people));
  writeFileSync(KPIS_FILE, withGamesKpis(readFileSync(KPIS_FILE, "utf8"), kpis));
  console.log(`${people.total} people -> ${PEOPLE_FILE}`);
}
