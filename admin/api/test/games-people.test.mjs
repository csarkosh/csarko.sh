import { test } from "node:test";
import assert from "node:assert/strict";
import { GAMES, gameOf, gamesOf, systemOf, minutesOf, visitKind, headline, ownersOf, peopleOf, kpisOf } from "../src/games-people.mjs";

// Made-up places, cards and ids throughout.
const RTX = "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)";
const M2 = "Apple M2 Pro";
const home = { city: "Larkmouth", region: "Westshire", country: "GB", la: 52, lo: -2 };
const away = { city: "Vessby", region: "Norrmark", country: "SE", la: 60, lo: 15 };

let n = 0;
const visit = (o = {}) => ({
  sid: `sid-${(n += 1)}`, vid: "browser-a", game: "dayhike", first_at: "2026-12-20T10:00:00Z", last_at: "2026-12-20T10:05:00Z",
  owner: false, os: "win32-x64", browser: "Chrome", gpu: RTX, mobile: false, ...home,
  pressed: false, started: false, finished: false, deaths: 0, beats: 0, fps: null, far: null, dur_ms: null, ready_ms: null,
  errors: 0, away: false, why: null, light: null, checkpoint: null, phases: null, acts: null, ...o,
});

test("the games, in order, and a game nobody listed", () => {
  assert.deepEqual(GAMES.map((g) => g.id), ["dayhike", "portashford", "ascentfromdarkness", "downbelow", "redhunt"]);
  assert.deepEqual(GAMES.map((g) => g.short), ["Day Hike", "Port Ashford", "Ascent", "Down Below", "The Red Hunt"]);
  assert.deepEqual(GAMES.map((g) => g.ending), [true, false, true, true, false], "the live Red Hunt sends no finish");
  assert.deepEqual(GAMES.map((g) => g.page), ["/game-dayhike/", "/game-portashford/", null, null, null]);
  assert.deepEqual(gameOf("salt-marsh"), { id: "salt-marsh", name: "Salt Marsh", short: "Salt Marsh", ending: true, page: null });
  assert.deepEqual(gamesOf([{ game: "salt-marsh" }, { game: "dayhike" }, { game: "salt-marsh" }]).map((g) => g.id), [...GAMES.map((g) => g.id), "salt-marsh"]);
});

test("the system and graphics a browser told", () => {
  assert.deepEqual(systemOf({ os: "win32-x64", mobile: false, gpu: RTX }), { os: "Windows", graphics: "RTX 3060" });
  assert.equal(systemOf({ gpu: "NVIDIA GeForce GTX 1070" }).graphics, "GTX 1070");
  assert.equal(systemOf({ gpu: "NVIDIA GeForce MX450" }).graphics, "GeForce MX450");
  assert.deepEqual(systemOf({ os: "darwin-arm64", mobile: false, gpu: M2 }), { os: "Mac", graphics: "Apple M2 Pro" });
  assert.deepEqual(systemOf({ os: "linux-x64", mobile: false, gpu: "AMD Radeon Graphics" }), { os: "Linux", graphics: "Radeon" });
  assert.deepEqual(systemOf({ os: "other", mobile: true, gpu: "Apple GPU" }), { os: "iPhone or iPad", graphics: "Apple GPU" });
  assert.deepEqual(systemOf({ os: "darwin-arm64", mobile: true, gpu: "Apple GPU" }), { os: "iPhone or iPad", graphics: "Apple GPU" }, "an iPhone's browser reports darwin");
  assert.deepEqual(systemOf({ os: "other", mobile: true, gpu: "ARM, Mali-G710" }), { os: "Android phone", graphics: "Mali-G710" });
  assert.deepEqual(systemOf({ os: null, mobile: true, gpu: null }), { os: "Android phone", graphics: null });
  assert.deepEqual(systemOf({ os: "other", mobile: false, gpu: null }), { os: "Linux", graphics: null });
  assert.deepEqual(systemOf({ os: null, mobile: null, gpu: null }), { os: null, graphics: null });
});

test("minutes are beats of 30 seconds, stretched by at most a minute to the length of a match", () => {
  assert.equal(minutesOf({ beats: 4, started: false, dur_ms: 600_000 }), 2);
  assert.equal(minutesOf({ beats: 4, started: true, dur_ms: 150_000 }), 2.5);
  assert.equal(minutesOf({ beats: 4, started: true, dur_ms: 600_000 }), 3);
  assert.equal(minutesOf({ beats: 4, started: true, dur_ms: 60_000 }), 2);
  assert.equal(minutesOf({ beats: 0, started: true, dur_ms: 20_000 }), 0.3);
  assert.equal(minutesOf({ beats: 0, started: true, dur_ms: null }), 0);
});

test("a visit played, was stopped or only looked", () => {
  assert.equal(visitKind(visit({ started: true })), "played");
  assert.equal(visitKind(visit({ beats: 1 })), "played");
  assert.equal(visitKind(visit({ away: true })), "stopped");
  assert.equal(visitKind(visit({ away: true, started: true })), "played");
  assert.equal(visitKind(visit({ pressed: true })), "looked");
});

test("a load with a finish, a death or a checkpoint played, with no match start or beats in its log", () => {
  for (const sign of [{ finished: true }, { deaths: 1 }, { checkpoint: 0 }, { checkpoint: 2 }, { light: 1 }]) {
    assert.equal(visitKind(visit(sign)), "played", JSON.stringify(sign));
    assert.equal(visitKind(visit({ ...sign, away: true })), "played");
  }
  const [p] = peopleOf([visit({ game: "redhunt", pressed: true, finished: true })], {});
  assert.deepEqual([p.kind, p.finished, p.headline], ["played", true, "Finished it"], "an old finish still reads as one");
});

test("one person is one browser in one game: sums, newest values and the newest visits", () => {
  const people = peopleOf([
    visit({ first_at: "2026-12-18T23:30:00Z", last_at: "2026-12-18T23:40:00Z", started: true, beats: 6, fps: 58.4, deaths: 2, errors: 1, ready_ms: 8400, dur_ms: 200_000 }),
    visit({ first_at: "2026-12-19T00:30:00Z", last_at: "2026-12-19T00:31:00Z", beats: 1, fps: 12, deaths: 1, ...away, city: "Vessby (Old Town)" }),
    visit({ first_at: "2026-12-20T10:00:00Z", last_at: "2026-12-20T10:00:20Z", pressed: true, os: null, gpu: null, mobile: null, city: null, region: null, country: null, la: null, lo: null }),
    visit({ game: "redhunt", first_at: "2026-12-17T10:00:00Z", last_at: "2026-12-17T10:00:00Z" }),
    visit({ vid: null, sid: "lonely-load", first_at: "2026-12-16T10:00:00Z", last_at: "2026-12-16T10:00:00Z" }),
  ], { tz: "UTC" });
  assert.deepEqual(people.map((p) => [p.game, p.id]), [["dayhike", "browser-a"], ["redhunt", "browser-a"], ["dayhike", "lonely-load"]], "newest first, a load with no vid is its own person");
  const [p] = people;
  assert.deepEqual(
    { own: p.own, place: p.place, os: p.os, graphics: p.graphics, kind: p.kind, finished: p.finished, why: p.why, minutes: p.minutes, deaths: p.deaths, errors: p.errors, fps: p.fps, first: p.first, last: p.last, count: p.count, days: p.days },
    { own: null, place: { city: "Vessby", region: "Norrmark", country: "SE", la: 60, lo: 15 }, os: "Windows", graphics: "RTX 3060", kind: "played", finished: false, why: null, minutes: 3.8, deaths: 3, errors: 1, fps: 58, first: "2026-12-18T23:30:00Z", last: "2026-12-20T10:00:20Z", count: 3, days: 3 },
  );
  assert.deepEqual(p.visits.map((v) => v.at), ["2026-12-20T10:00:00Z", "2026-12-19T00:30:00Z", "2026-12-18T23:30:00Z"]);
  assert.deepEqual(p.visits[2], { at: "2026-12-18T23:30:00Z", kind: "played", pressed: false, why: null, loaded: 8, minutes: 3.3, fps: 58, deaths: 2, errors: 1, finished: false });
  assert.equal(p.visits[1].fps, null, "one beat is not enough to time");
  const [inNewYork] = peopleOf([visit({ first_at: "2026-12-18T23:30:00Z" }), visit({ first_at: "2026-12-19T00:30:00Z" })], { tz: "America/New_York" });
  assert.equal(inNewYork.days, 1, "days are cut in the reader's zone");
});

test("a person keeps the newest 20 visits and counts them all", () => {
  const [p] = peopleOf(Array.from({ length: 25 }, (_, i) => visit({ first_at: `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z` })), {});
  assert.equal(p.count, 25);
  assert.equal(p.visits.length, 20);
  assert.equal(p.visits[0].at, "2026-12-25T10:00:00Z");
  assert.equal(p.place.city, "Larkmouth");
});

test("turned away: the reason; and a person with no place", () => {
  const [p] = peopleOf([visit({ away: true, why: "no-webgpu", city: null, region: null, country: null, la: null, lo: null })], {});
  assert.deepEqual([p.kind, p.why, p.place, p.headline, p.visits[0].why], ["stopped", "no-webgpu", null, "Couldn't start", "no-webgpu"]);
});

test("headlines", () => {
  const of = (o) => headline({ game: "dayhike", kind: "played", finished: false, pressed: false, phases: [], acts: [], far: null, light: null, checkpoint: null, ...o });
  assert.equal(of({ kind: "stopped" }), "Couldn't start");
  assert.equal(of({ kind: "looked" }), "Looked at the title and left");
  assert.equal(of({ kind: "looked", pressed: true }), "Pressed Play, left while loading");
  assert.equal(of({ finished: true, phases: ["chase"] }), "Finished it");
  assert.equal(of({ phases: ["scene", "chase"] }), "Reached the chase");
  assert.equal(of({ phases: ["scene"] }), "Reached the summit");
  assert.equal(of({ far: 0.414 }), "Climbed 41% of the way");
  assert.equal(of({ far: 0.02 }), "Stayed near the start");
  assert.equal(of({ game: "ascentfromdarkness", light: 3 }), "Reached light 3");
  assert.equal(of({ game: "ascentfromdarkness" }), "Stayed on the dock");
  assert.equal(of({ game: "ascentfromdarkness", far: 0 }), "Stayed on the dock");
  assert.equal(of({ game: "ascentfromdarkness", far: 0.05 }), "Stayed on the dock");
  assert.equal(of({ game: "ascentfromdarkness", far: 0.2 }), "Left the dock");
  const down = (o) => of({ game: "downbelow", phases: ["descent"], acts: ["entrance"], ...o });
  for (const phase of ["ride", "return", "turn", "grab"]) assert.equal(down({ phases: ["descent", phase] }), "Reached the finale");
  assert.equal(down({ far: 0 }), "Stayed at the entrance", "every run starts in the phase called descent");
  assert.equal(down({ far: 0.1 }), "Stayed at the entrance");
  assert.equal(down({ far: 0.11 }), "Went down the shaft");
  assert.equal(down({ phases: ["descent", "stealth"] }), "Went down the shaft");
  assert.equal(down({ acts: ["entrance", "winch"] }), "Freed the winch");
  assert.equal(down({ acts: ["entrance", "winch", "pump"] }), "Drained the water");
  assert.equal(down({ acts: ["entrance", "winch", "pump", "power"] }), "Got the lift working");
  for (const phase of ["lift", "fetch"]) assert.equal(down({ phases: ["descent", phase] }), "Got the lift working");
  assert.equal(of({ game: "redhunt", checkpoint: 2 }), "Reached checkpoint 2");
  assert.equal(of({ game: "redhunt" }), "Walked the woods");
  assert.equal(of({ game: "portashford" }), "Drove and walked around");
  assert.equal(of({ game: "salt-marsh" }), "Played");
});

test("a person's headline reads every visit of theirs", () => {
  const [p] = peopleOf([
    visit({ game: "downbelow", started: true, phases: "descent,stealth" }),
    visit({ game: "downbelow", started: true, acts: "entrance,winch,pump" }),
  ], {});
  assert.equal(p.headline, "Drained the water");
  const [q] = peopleOf([visit({ game: "redhunt", started: true, checkpoint: 1 }), visit({ game: "redhunt", started: true, checkpoint: 3 })], {});
  assert.equal(q.headline, "Reached checkpoint 3");
});

test("who is You: a mark, the owner flag, a data-centre card, or the same place and system as your own", () => {
  const rows = [
    visit({ vid: "own-browser", owner: true }),
    visit({ vid: "own-browser", game: "redhunt" }),
    visit({ vid: "own-says-not", owner: true, ...away }),
    visit({ vid: "marked-mine", ...away, os: "darwin-arm64", gpu: M2 }),
    visit({ vid: "data-centre", gpu: "NVIDIA Tesla T4" }),
    visit({ vid: "basic-render", gpu: "Microsoft Basic Render Driver", city: "Elsewhere" }),
    visit({ vid: "same-both" }),
    visit({ vid: "told-nothing", os: null, gpu: null, mobile: null }),
    visit({ vid: "other-system", os: "darwin-arm64", gpu: M2 }),
    visit({ vid: "other-city", city: "Harrowgate Cross" }),
    visit({ vid: "no-region", region: null }),
    visit({ vid: "like-the-marked", ...away, os: "darwin-arm64", gpu: M2 }),
    visit({ vid: "like-the-not", ...away }),
    visit({ vid: "not-me" }),
  ];
  const marks = { "own-says-not": "not", "marked-mine": "me", "not-me": "not" };
  const own = Object.fromEntries(peopleOf(rows, { marks }).map((p) => [`${p.game}/${p.id}`, p.own]));
  assert.deepEqual(own, {
    "dayhike/own-browser": "owner",
    "redhunt/own-browser": "owner",
    "dayhike/own-says-not": null,
    "dayhike/marked-mine": "marked",
    "dayhike/data-centre": "test",
    "dayhike/basic-render": null,
    "dayhike/same-both": "like",
    "dayhike/told-nothing": "like",
    "dayhike/other-system": null,
    "dayhike/other-city": null,
    "dayhike/no-region": null,
    "dayhike/like-the-marked": "like",
    "dayhike/like-the-not": null,
    "dayhike/not-me": null,
  });
});

test("a 'like' browser never makes another one 'like'; owners can be decided over more visits than are shown", () => {
  const owner = visit({ vid: "own-browser", owner: true });
  const same = visit({ vid: "same-both" });
  const chain = visit({ vid: "told-nothing", os: null, gpu: null, mobile: null });
  assert.equal(ownersOf([same, chain]).get("dayhike\nsame-both"), null);
  assert.equal(ownersOf([same, chain]).get("dayhike\ntold-nothing"), null);
  const owners = ownersOf([owner, same], {});
  assert.deepEqual(peopleOf([same], { owners }).map((p) => p.own), ["like"]);
});

test("a mark names one id; the same place and system in another game follows by the like rule", () => {
  const own = ownersOf([visit({ vid: "hike-id" }), visit({ vid: "hunt-id", game: "redhunt" }), visit({ vid: "far-id", game: "redhunt", ...away })], { "hike-id": "me" });
  assert.deepEqual([own.get("dayhike\nhike-id"), own.get("redhunt\nhunt-id"), own.get("redhunt\nfar-id")], ["marked", "like", null]);
});

test("a mark cannot be read off an object's prototype", () => {
  const [p] = peopleOf([visit({ vid: "constructor" })], { marks: {} });
  assert.equal(p.own, null);
});

test("the index card: players only, this week against last, twelve weeks of trend", () => {
  const player = (o) => peopleOf([visit(o)], {})[0];
  const played = (vid, beats, o = {}) => player({ vid, started: true, beats, ...o });
  const weeks = Array.from({ length: 12 }, () => []);
  weeks[10] = [played("p1", 4), player({ vid: "s1", away: true })];
  weeks[11] = [played("p2", 4), played("p3", 20), played("p4", 40, { errors: 1 }), player({ vid: "s2", away: true }), player({ vid: "l1" }), { ...played("mine", 200), own: "owner" }];
  const card = kpisOf(weeks, { at: "t" });
  assert.equal(card.app, "games");
  assert.equal(card.at, "t");
  assert.deepEqual(card.kpis.map(({ trend, ...k }) => k), [
    { key: "people", label: "People, 7 days", value: 5, prev: 2, unit: "" },
    { key: "played", label: "Played, 7 days", value: 3, prev: 1, unit: "" },
    { key: "minutes", label: "Typical play, 7 days", value: 10, prev: 2, unit: "min" },
    { key: "stopped", label: "Couldn't start, 7 days", value: 1, prev: 1, unit: "", good: "down" },
  ]);
  assert.deepEqual(card.kpis[0].trend, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 5]);
  assert.deepEqual(card.kpis[2].trend.slice(-3), [0, 2, 10]);
  assert.deepEqual(card.health, { status: "warning", note: "1 of 5 people couldn't start, and 1 of 3 who played met an error." });
});

test("the health dot", () => {
  const player = (o) => peopleOf([visit(o)], {})[0];
  const health = (list) => kpisOf([[], list], { at: "t" }).health;
  const fine = Array.from({ length: 5 }, (_, i) => player({ vid: `p${i}`, started: true, beats: 4 }));
  assert.deepEqual(health([]), { status: "good", note: "Nobody came this week." });
  assert.deepEqual(health(fine), { status: "good", note: "No trouble this week." });
  assert.deepEqual(health([...fine, player({ vid: "s", away: true })]), { status: "good", note: "No trouble this week." }, "one in six is under a fifth");
  assert.deepEqual(health([...fine.slice(0, 4), player({ vid: "s", away: true })]), { status: "warning", note: "1 of 5 people couldn't start." });
  assert.deepEqual(health([...fine, player({ vid: "e", started: true, errors: 2 })]), { status: "warning", note: "1 of 6 who played met an error." });
  assert.deepEqual(health([...fine, player({ vid: "e", pressed: true, errors: 2 })]), { status: "good", note: "No trouble this week." }, "an error on a visit with no play");
});

// The engine's own fixture strings (its test/game/gpuFixtures.ts and gpuClass.test.ts).
const angle = (vendor, card) => `ANGLE (${vendor}, ${card} Direct3D11 vs_5_0 ps_5_0, D3D11)`;

test("graphics names, from the engine's fixture strings", () => {
  const of = (gpu) => systemOf({ gpu }).graphics;
  for (const [gpu, name] of [
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)", "Apple M3 Max"],
    ["Apple GPU", "Apple GPU"],
    ["Apple M1, or similar", "Apple M1"],
    [angle("NVIDIA", "NVIDIA GeForce RTX 3060 (0x00002503)"), "RTX 3060"],
    [angle("NVIDIA", "NVIDIA GeForce GTX 1060 6GB (0x00001C03)"), "GTX 1060"],
    [angle("NVIDIA", "NVIDIA GeForce GT 730 (0x00001287)"), "GeForce GT 730"],
    [angle("NVIDIA", "NVIDIA GeForce GTX 980 Ti (0x000017C8)"), "GTX 980 Ti"],
    [angle("NVIDIA", "NVIDIA GeForce GTX 1660 SUPER (0x000021C4)"), "GTX 1660 SUPER"],
    [angle("NVIDIA", "NVIDIA GeForce RTX 4070 Ti SUPER (0x00002705)"), "RTX 4070 Ti SUPER"],
    [angle("NVIDIA", "NVIDIA GeForce MX450 (0x00001F97)"), "GeForce MX450"],
    [angle("NVIDIA", "NVIDIA Quadro P3200 (0x00001BBB)"), "Quadro P3200"],
    [angle("NVIDIA", "NVIDIA T1000 8GB (0x00001FF0)"), "NVIDIA T1000"],
    [angle("AMD", "AMD Radeon RX 6700 XT (0x000073DF)"), "Radeon RX 6700 XT"],
    [angle("AMD", "AMD Radeon RX 7900 XTX (0x0000744C)"), "Radeon RX 7900 XTX"],
    [angle("AMD", "Radeon RX 580 Series (0x000067DF)"), "Radeon RX 580"],
    [angle("AMD", "Radeon (TM) RX 470 Graphics (0x000067DF)"), "Radeon RX 470"],
    [angle("AMD", "Radeon RX(TM) RX 460 Graphics"), "Radeon RX 460"],
    [angle("AMD", "AMD Radeon 780M Graphics (0x000015BF)"), "Radeon 780M"],
    [angle("AMD", "AMD Radeon(TM) Graphics (0x00001681)"), "Radeon"],
    [angle("AMD", "AMD Radeon(TM) Vega 8 Graphics (0x000015D8)"), "Radeon Vega 8"],
    [angle("AMD", "AMD Radeon PRO W6800 (0x000073A3)"), "Radeon PRO W6800"],
    ["ANGLE (AMD, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)", "Radeon Pro 5500M"],
    [angle("AMD", "ATI Radeon HD 5850"), "Radeon HD 5850"],
    [angle("Intel", "Intel(R) UHD Graphics 620 (0x00005917)"), "UHD Graphics 620"],
    [angle("Intel", "Intel(R) HD Graphics 400"), "Intel HD Graphics 400"],
    [angle("Intel", "Intel(R) Iris(R) Xe Graphics (0x00009A49)"), "Iris Xe"],
    ["ANGLE (Intel, ANGLE Metal Renderer: Intel(R) Iris(TM) Plus Graphics 655, Unspecified Version)", "Iris Plus Graphics 655"],
    [angle("Intel", "Intel(R) Arc(TM) Graphics (0x00007D55)"), "Intel Arc"],
    [angle("Intel", "Intel(R) Arc(TM) A770 Graphics (0x000056A0)"), "Intel Arc A770"],
    [angle("Intel", "Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0)"), "Intel Arc 140V"],
    ["ANGLE (Intel, Mesa Intel(R) Arc(tm) Graphics (MTL), OpenGL 4.6)", "Intel Arc"],
    [angle("Qualcomm", "Qualcomm(R) Adreno(TM) X1-85 GPU"), "Adreno X1-85"],
    // As Android names it, not one of the engine's.
    ["Adreno (TM) 740", "Adreno 740"],
    ["llvmpipe (LLVM 15.0.7, 256 bits)", null],
  ]) assert.equal(of(gpu), name, gpu);
});

test("a phone with no graphics read is still a phone; iPhone or iPad only where they cannot be told apart", () => {
  const os = (o) => systemOf({ gpu: null, ...o }).os;
  assert.equal(os({ os: "darwin-arm64", mobile: true }), "iPhone or iPad");
  assert.equal(os({ os: "other", mobile: true, gpu: "Apple GPU" }), "iPhone or iPad");
  assert.equal(os({ os: "darwin-arm64", mobile: true, handset: "iPhone" }), "iPhone");
  assert.equal(os({ os: "darwin-arm64", mobile: true, handset: "iPad" }), "iPad");
  assert.equal(os({ os: "linux-arm64", mobile: true, handset: "Android" }), "Android phone");
  assert.equal(os({ os: "linux-arm64", mobile: true }), "Android phone");
  assert.equal(os({ os: "darwin-arm64", mobile: false }), "Mac");
  assert.equal(os({ os: "win32-x64", mobile: true }), "Windows");
  const [p] = peopleOf([visit({ os: "darwin-arm64", gpu: null, mobile: true, handset: "iPhone" })], {});
  assert.deepEqual([p.os, p.graphics], ["iPhone", null]);
});

test("the health note's counts are written as the page writes numbers", () => {
  const people = Array.from({ length: 1200 }, () => ({ own: null, kind: "stopped", minutes: 0, visits: [] }));
  assert.equal(kpisOf([[], people], { at: "t" }).health.note, "1,200 of 1,200 people couldn't start.");
});
