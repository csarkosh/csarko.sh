/**
 * The Games page: people.js, what it counts and says (no DOM), against made-up people, and the
 * page's place on the site (apps.json, the retired pages' redirects, its sample and pictures).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  GAMES, PEOPLE_SHOWN, PICTURES, byDay, countries, deeper, detailWords, devices, family, gameOf, gameRows, graphicsFamilies, howItRan,
  leftOut, machineWords, median, minutesWords, ofGame, ofWhom, placeWords, points, remarked, runs, sentence, tally, visitWords, visitsWords,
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

test("the note counts browsers left out on a guess or a mark, not the owner's own flag", () => {
  const people = [
    person({ id: "a", own: "like" }), person({ id: "a", own: "like", game: "redhunt" }), person({ id: "b", own: "test" }),
    person({ id: "c", own: "marked" }), person({ id: "d", own: "owner" }), person({ id: "e" }),
  ];
  assert.equal(leftOut(people, ""), 3);
  assert.equal(leftOut(people, "redhunt"), 1);
});

test("a mark moves every line of its browser at once", () => {
  const people = [person({ id: "a" }), person({ id: "a", game: "redhunt" }), person({ id: "b" })];
  assert.deepEqual(remarked(people, "a", "me").map((p) => p.own), ["marked", "marked", null]);
  assert.deepEqual(remarked(remarked(people, "a", "me"), "a", "not").map((p) => p.own), [null, null, null]);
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

test("under You the sentence speaks to the reader and counts browsers", () => {
  const mine = [
    person({ id: "a", own: "owner", minutes: 50 }), person({ id: "a", own: "owner", game: "redhunt", minutes: 20 }),
    person({ id: "b", own: "test", minutes: 2 }), looked({ id: "c", own: "like" }),
  ];
  assert.equal(words(mine, { who: "you" }), "You came from 3 browsers in the last 30 days. 2 of them played, 72 min in all.");
  assert.equal(words([person({ own: "owner", minutes: 22, finished: true })], { who: "you", game: "dayhike" }),
    "You came from 1 browser to Day Hike in the last 30 days. You played for 22 min. You finished it.");
  assert.equal(words([], { who: "you" }), "Nothing of yours in the last 30 days.");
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
});
