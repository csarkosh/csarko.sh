import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gamesSample, peopleText, withGamesKpis, PEOPLE_FILE, KPIS_FILE } from "../../tools/games-sample.mjs";
import { GAMES } from "../src/games-people.mjs";

test("the committed sample is what the tool makes", async () => {
  const { people, kpis } = await gamesSample();
  assert.equal(readFileSync(PEOPLE_FILE, "utf8"), peopleText(people));
  const text = readFileSync(KPIS_FILE, "utf8");
  assert.equal(text, withGamesKpis(text, kpis));
  assert.deepEqual(Object.keys(JSON.parse(text)), ["csarko.sh", "film", "games", "ide-arkos", "finance"]);
});

test("the sample shows everything the page draws", async () => {
  const { people, kpis } = await gamesSample();
  const list = people.people;
  const seen = (f) => new Set(list.map(f));
  assert.ok(people.total >= 38 && people.total <= 48, `${people.total} people`);
  assert.equal(seen((p) => p.id).size, list.length, "a visitor id belongs to one game");
  assert.ok(list.every((p) => p.game !== "redhunt" || (!p.finished && p.headline !== "Finished it")), "The Red Hunt's build sends no finish");
  assert.deepEqual([...seen((p) => p.game)].sort(), GAMES.map((g) => g.id).sort());
  assert.deepEqual([...seen((p) => p.kind)].sort(), ["looked", "played", "stopped"]);
  assert.deepEqual([...seen((p) => String(p.own))].sort(), ["like", "marked", "null", "owner", "test"]);
  assert.ok(list.some((p) => p.finished) && list.some((p) => p.count > 1 && p.days > 1) && list.some((p) => p.errors > 0));
  assert.ok(seen((p) => p.place?.country).size >= 13, "a dozen countries and the unknown");
  assert.ok(seen((p) => p.os).has("iPhone") && seen((p) => p.os).has("Android phone"));
  assert.ok(kpis.kpis.every((k) => k.trend.length === 12 && k.value !== null));
});
