/**
 * The Games page: people.js, what it counts and says (no DOM), against made-up people, and the
 * page's place on the site (apps.json, the retired pages' redirects, its sample and pictures).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  GAMES, PEOPLE_SHOWN, PICTURES, byDay, countries, deeper, detailWords, devices, family, gameOf, gameRows, graphicsFamilies, howItRan,
  leftOut, leftOutWords, machineWords, median, minutesWords, ofGame, ofWhom, perGameWords, placeWords, points, remarked, rowWords, runs,
  sentence, tally, visitWords, visitsWords, whyWords,
} from "../public/games/people.js";

const root = new URL("../../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");
const sample = JSON.parse(read("admin/public/sample/games/people.json"));

const person = (over = {}) => ({
  id: "made-up-1", game: "dayhike", own: null, place: { city: "Quillbrook", region: "ENG", country: "GB", la: 52.1, lo: -1.2 },
  os: "Windows", graphics: "NVIDIA GeForce RTX 3060", kind: "played", finished: false, headline: "Walked the trail", why: null,
  minutes: 4, deaths: 0, errors: 0, fps: 60, first: "2026-12-29T10:00:00Z", last: "2026-12-30T10:00:00Z", count: 1, days: 1, visits: [], ...over,
});
const looked = (over) => person({ kind: "looked", minutes: 0, fps: null, ...over });
const stopped = (over) => person({ kind: "stopped", why: "no-webgpu", minutes: 0, fps: null, ...over });
const words = (people, over = {}) => sentence(people, { who: "players", game: "", days: 30, ...over })
  .map((p) => (typeof p === "string" ? p : p.b)).join("");

test("whose sessions and which game leave their people", () => {
  const people = [person({ id: "a" }), person({ id: "b", own: "like" }), person({ id: "c", own: "owner", game: "redhunt" })];
  assert.deepEqual(ofWhom(people, "players").map((p) => p.id), ["a"]);
  assert.deepEqual(ofWhom(people, "you").map((p) => p.id), ["b", "c"]);
  assert.deepEqual(ofGame(people, "redhunt").map((p) => p.id), ["c"]);
  assert.equal(ofGame(people, "").length, 3);
});

test("the note counts the lines left out on a guess or a mark, not the owner's own flag, and names no browsers", () => {
  const people = [
    person({ id: "a", own: "like" }), person({ id: "a2", own: "like", game: "redhunt" }), person({ id: "b", own: "test" }),
    person({ id: "c", own: "marked" }), person({ id: "d", own: "owner" }), person({ id: "e" }),
  ];
  assert.equal(leftOut(people, ""), 4);
  assert.equal(leftOut(people, "redhunt"), 1);
  assert.equal(leftOutWords(12), "12 more look like you or tests, so they are not counted.");
  assert.equal(leftOutWords(1), "1 more looks like you or a test, so it is not counted.");
});

test("a browser counts once in each game, said only when more than one game is shown", () => {
  const two = [person({ id: "a" }), person({ id: "b", game: "redhunt" })];
  assert.equal(perGameWords(two, "players"), "Someone who plays two games counts once in each.");
  assert.equal(perGameWords(ofGame(two, "redhunt"), "players"), null);
  assert.equal(perGameWords([person(), person({ id: "b" })], "players"), null);
  assert.equal(perGameWords(two, "you"), "A browser used in two games counts once in each.");
  assert.equal(perGameWords(ofGame(two, "redhunt"), "you"), null);
  assert.equal(perGameWords([], "players"), null);
});

test("a mark moves its person at once", () => {
  const people = [person({ id: "a" }), person({ id: "b" })];
  assert.deepEqual(remarked(people, "a", "me").map((p) => p.own), ["marked", null]);
  assert.deepEqual(remarked(remarked(people, "a", "me"), "a", "not").map((p) => p.own), [null, null]);
  assert.equal(remarked([person({ id: "a", own: "owner" })], "a", "me")[0].own, "owner");
});

test("the sentence says who came, what was played, who could not start and who finished", () => {
  const people = [person({ id: "a", minutes: 2, finished: true }), person({ id: "b", minutes: 6 }), person({ id: "c", minutes: 9 }), stopped({ id: "d" }), looked({ id: "e" })];
  assert.equal(words(people),
    "5 people came in the last 30 days. 3 played: half of them 6 min or more. 1 couldn't start: their browser offers no WebGPU graphics. 1 finished.");
  assert.equal(words([looked()], { days: 1, game: "dayhike" }), "1 person came to Day Hike in the last day. Nobody played.");
  assert.equal(words([person({ minutes: 0.4 })], { days: 7 }), "1 person came in the last 7 days. 1 played, for under 1 min. Nobody finished.");
  assert.equal(words([], { game: "redhunt" }), "Nobody came to The Red Hunt in the last 30 days.");
});

test("another reason than missing WebGPU says so, and a game with no ending has no finishers to miss", () => {
  assert.match(words([stopped({ id: "a" }), stopped({ id: "b", why: "software" })]), /2 couldn't start: their browser or graphics card can't run it\./);
  assert.doesNotMatch(words([person({ game: "portashford" })], { game: "portashford" }), /finished/);
});

test("under You the sentence speaks to the reader and counts sessions and games, not browsers", () => {
  const stop = (why) => ({ kind: "stopped", why });
  const mine = [
    person({ id: "a", own: "owner", minutes: 50, count: 3 }), person({ id: "b", own: "owner", game: "redhunt", minutes: 20, count: 2 }),
    person({ id: "c", own: "test", minutes: 2 }), looked({ id: "d", own: "like", game: "downbelow" }),
    stopped({ id: "e", own: "owner", count: 2, visits: [stop("no-webgpu"), stop("no-webgpu")] }),
  ];
  assert.equal(words(mine, { who: "you" }),
    "You opened 3 games 9 times in the last 30 days. You played for 72 min in all. 2 times it couldn't start: your browser offers no WebGPU graphics.");
  assert.equal(words([person({ own: "owner", minutes: 22, finished: true })], { who: "you", game: "dayhike" }),
    "You opened Day Hike once in the last 30 days. You played for 22 min. You finished it.");
  const done = [person({ id: "a", finished: true }), person({ id: "b", finished: true }), person({ id: "c", game: "downbelow", finished: true })];
  assert.match(words(done, { who: "you" }), / You finished 2 games\.$/, "a game finished on two computers is one game");
  assert.equal(words([looked({ own: "owner" })], { who: "you" }), "You opened 1 game once in the last 30 days. Nothing was played.");
  assert.equal(words([], { who: "you" }), "Nothing of yours in the last 30 days.");
  assert.doesNotMatch(words(mine, { who: "you" }), /browsers|came from/);
});

test("an answer that was cut says it is of the newest", () => {
  assert.equal(words([person()], { of: 3000 }), "Of the newest 3,000: 1 person came in the last 30 days. 1 played, for 4 min. Nobody finished.");
  assert.match(words([], { of: 3000, game: "redhunt" }), /^Of the newest 3,000: nobody came to The Red Hunt/);
  assert.match(words([person({ own: "owner" })], { of: 3000, who: "you" }), /^Of the newest 3,000: you opened 1 game once/);
});

test("a row a game, the most people first, with the medians of those who played", () => {
  const rows = gameRows([
    person({ id: "a", game: "redhunt", minutes: 2, fps: 40 }), person({ id: "b", game: "redhunt", minutes: 8, fps: 20 }),
    person({ id: "c", game: "redhunt", minutes: 5, fps: null, finished: true }), looked({ id: "d", game: "redhunt" }), stopped({ id: "e" }),
  ], GAMES);
  assert.equal(rows.length, GAMES.length);
  assert.deepEqual(rows.slice(0, 2).map((r) => r.id), ["redhunt", "dayhike"]);
  assert.deepEqual({ came: rows[0].came, played: rows[0].played, looked: rows[0].looked, finished: rows[0].finished, minutes: rows[0].minutes, fps: rows[0].fps },
    { came: 4, played: 3, looked: 1, finished: 1, minutes: 5, fps: 40 });
  assert.equal(rows[1].stopped, 1);
  assert.equal(rows[1].minutes, null);
  assert.equal(rowWords(rows[0]), "4 came, 3 played");
  assert.equal(rowWords(rows[1]), "1 came, 0 played, 1 couldn't start");
  assert.equal(rowWords({ came: 11, played: 7, stopped: 2 }), "11 came, 7 played, 2 couldn't start");
  assert.equal(rowWords({ came: 0, played: 0, stopped: 0 }), "Nobody yet");
});

test("a reason the page does not know, or one an object has anyway, is put in plain words", () => {
  for (const why of ["constructor", "toString", "__proto__", "new-reason", null]) assert.equal(whyWords(why), "it couldn't run", String(why));
  assert.equal(whyWords("short"), "graphics card falls short");
});

test("minutes, medians and how it ran in words", () => {
  assert.equal(minutesWords(null), "");
  assert.equal(minutesWords(0.2), "under 1 min");
  assert.equal(minutesWords(11.6), "12 min");
  assert.equal(median([null, 3, 1, 2]), 2);
  assert.equal(median([]), null);
  assert.deepEqual([60, 50, 49, 30, 29].map((n) => runs(n).word), ["Smooth", "Smooth", "Uneven", "Uneven", "Choppy"]);
  assert.equal(runs(null), null);
});

test("countries, devices, graphics and frame rates are counted, the tail summed as Others", () => {
  assert.deepEqual(tally(["a", "b", "b", "c", "d", "e", "f", "g"], 3), [["b", 2], ["a", 1], ["c", 1], ["Others", 4]]);
  const people = [person(), person({ place: null, os: null, graphics: null }), person({ os: "Mac", graphics: "Apple M2", fps: 24 })];
  assert.deepEqual(countries(people), [["United Kingdom", 2], ["Unknown", 1]]);
  assert.deepEqual(devices(people), [["Mac", 1], ["Windows", 1]]);
  assert.deepEqual(graphicsFamilies(people), [["Apple", 1], ["NVIDIA RTX", 1]]);
  assert.deepEqual(howItRan(people), [["Smooth", 2], ["Choppy", 1]]);
  assert.deepEqual(["GTX 1060", "Radeon RX 6600", "Mali-G78", "Intel Iris Xe"].map(family), ["NVIDIA, older", "AMD", "Phone chip", "Other"]);
  const every = ["Apple M1", "RTX 3060", "GTX 1060", "Radeon RX 6600", "Mali-G78", "Intel Iris Xe"].map((graphics) => person({ graphics }));
  assert.deepEqual(graphicsFamilies(every).map(([name]) => name).sort(), ["AMD", "Apple", "NVIDIA RTX", "NVIDIA, older", "Other", "Phone chip"], "no Others beside Other");
});

test("places are words and dots, one dot a spot", () => {
  assert.equal(placeWords(null), "Place unknown");
  assert.equal(placeWords({ city: null, country: "JP" }), "Japan");
  const dots = points([person(), person({ id: "b" }), person({ place: null }), person({ place: { city: "Elsewhere", country: "FR", la: 45, lo: 3 } })]);
  assert.deepEqual(dots.map((d) => [d.name, d.n]), [["Quillbrook, United Kingdom", 2], ["Elsewhere, France", 1]]);
});

test("people stand under the day they were last seen, in the reader's zone", () => {
  const people = [person({ id: "a", last: "2026-12-30T02:00:00Z" }), person({ id: "b", last: "2026-12-29T20:00:00Z" })];
  assert.deepEqual(byDay(people, "America/New_York").map((d) => [d.label, d.people.length]), [["Tuesday, December 29", 2]]);
  assert.deepEqual(byDay(people, "UTC").map((d) => d.label), ["Wednesday, December 30", "Tuesday, December 29"]);
});

test("a person's line and visits in words", () => {
  assert.equal(visitsWords({ count: 1, days: 1 }), "1 visit");
  assert.equal(visitsWords({ count: 3, days: 2 }), "3 visits on 2 days");
  assert.deepEqual(machineWords(person({ os: null, graphics: null })), ["System not told", "left before it was read"]);
  assert.deepEqual(machineWords(person({ graphics: null })), ["Windows", "graphics not told"]);
  assert.equal(detailWords(person({ minutes: 7, deaths: 2, errors: 1 })), "7 min of play, died twice, met an error");
  assert.equal(detailWords(stopped()), "no WebGPU graphics");
  assert.equal(detailWords(looked()), "");
  assert.equal(visitWords({ kind: "stopped", why: "software", fps: null }), "turned away: graphics in software only");
  assert.equal(visitWords({ kind: "played", pressed: true, loaded: 3, minutes: 5, fps: 58, deaths: 1, errors: 0, finished: true }),
    "pressed Play, loaded in 3 s, played 5 min, 58 pictures a second, died 1×, finished it");
  const unpressed = { kind: "played", pressed: false, loaded: null, minutes: 0, fps: null, deaths: 0, errors: 0, finished: true };
  assert.equal(visitWords(unpressed), "played, finished it");
  assert.equal(visitWords({ ...unpressed, minutes: 3, finished: false }), "played 3 min");
});

test("a game with a page of its own has a link to it; an unlisted one gets a name from its id", () => {
  assert.deepEqual(deeper(gameOf("dayhike")), { href: "/game-dayhike/", text: "Open Day Hike's trail map and sessions" });
  assert.deepEqual(deeper(gameOf("portashford")), { href: "/game-portashford/", text: "Open Port Ashford's sessions" });
  assert.equal(deeper(gameOf("redhunt")), null);
  assert.equal(gameOf("night-shift").name, "Night Shift");
});

test("the sample answer reads through", () => {
  const players = ofWhom(sample.people, "players");
  const rows = gameRows(players, sample.games);
  assert.equal(rows.reduce((n, r) => n + r.came, 0), players.length);
  assert.ok(players.length > PEOPLE_SHOWN);
  assert.ok(ofWhom(sample.people, "you").length > 0);
  for (const p of sample.people) for (const v of p.visits) assert.ok(visitWords(v));
});

test("the page is listed, the games' own pages are one link deeper and the retired ones redirect", () => {
  const apps = JSON.parse(read("admin/public/apps.json"));
  const games = apps.find((a) => a.slug === "games");
  assert.equal(games.page, "/games/");
  assert.ok(games.api.endsWith("/games") && games.saved);
  for (const slug of ["game-dayhike", "game-portashford"]) assert.equal(apps.find((a) => a.slug === slug).listed, false);
  const admin = JSON.parse(read("firebase.json")).hosting.find((h) => h.site === "csarko-sh-admin");
  for (const id of ["ascentfromdarkness", "downbelow"]) {
    assert.ok(!apps.some((a) => a.slug === `game-${id}`));
    assert.ok(!existsSync(new URL(`admin/public/game-${id}/index.html`, root)));
    for (const source of [`/game-${id}`, `/game-${id}/`, `/game-${id}/**`]) {
      assert.deepEqual(admin.redirects.find((r) => r.source === source), { source, destination: `/games/?game=${id}`, type: 301 });
    }
  }
});

test("each known game has a small picture, and the page's styles hold to the tokens", () => {
  for (const id of PICTURES) {
    const file = readFileSync(new URL(`admin/public/games/pictures/${id}.webp`, root));
    assert.ok(file.length < 8000, id);
  }
  const css = read("admin/public/games/games.css").replace(/\/\*.*?\*\//gs, "");
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(|uppercase|radial-gradient/i);
  assert.doesNotMatch(css, /font-size:\s*[\d.]+px/);
  assert.match(css, /\.gm-gr b, #game button \{[^}]*overflow-wrap: anywhere/, "a long unknown name wraps");
});

test('every count on the page is written with its thousands', async () => {
  const { sentence, visitsWords, detailWords, visitWords, rowFinished, spotWords, mapLabel } = await import('../public/games/people.js');
  const person = (o) => ({ game: 'dayhike', kind: 'played', finished: true, minutes: 1, count: 1, days: 1, deaths: 0, errors: 0, visits: [], ...o });
  const many = [...Array.from({ length: 1200 }, () => person()), ...Array.from({ length: 1100 }, () => person({ kind: 'stopped', finished: false, why: 'short' }))];
  const text = sentence(many, { who: 'players', game: '', days: 30 }).map((p) => (typeof p === 'string' ? p : p.b)).join('');
  for (const words of ['2,300 people came', '1,200 played', "1,100 couldn't start", '1,200 finished']) assert.ok(text.includes(words), `${words} in ${text}`);
  assert.equal(visitsWords({ count: 1200, days: 1100 }), '1,200 visits on 1,100 days');
  assert.equal(detailWords(person({ deaths: 1200 })), '1 min of play, died 1,200 times');
  assert.equal(visitWords({ kind: 'played', pressed: true, minutes: 0, fps: null, deaths: 1200, errors: 1100 }), 'pressed Play, died 1,200×, met 1,100 errors');
  assert.equal(rowFinished({ ending: true, played: 1300, finished: 1200 }), '1,200');
  assert.equal(rowFinished({ ending: false, played: 3, finished: 0 }), 'no ending');
  assert.equal(rowFinished({ ending: true, played: 0, finished: 0 }), '');
  assert.equal(spotWords('you', 1200), '1,200 of yours');
  assert.equal(spotWords('players', 1200), '1,200 people');
  const { family } = await import('../public/games/people.js');
  assert.deepEqual(['Adreno X1-85', 'Adreno 740', 'Quadro P3200', 'NVIDIA T1000', 'Apple GPU'].map(family), ['Other', 'Phone chip', 'NVIDIA, older', 'NVIDIA, older', 'Apple']);
  assert.equal(mapLabel(1), 'A map of the world with 1 city marked');
  assert.equal(mapLabel(1200), 'A map of the world with 1,200 cities marked');
});

test('AGENTS.md points at no spec that git does not hold', async () => {
  const { readFileSync } = await import('node:fs');
  assert.ok(!readFileSync(new URL('../../AGENTS.md', import.meta.url), 'utf8').includes('2026-12-30-games-page'));
});
