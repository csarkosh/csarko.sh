import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(`../public/${rel}`, import.meta.url), "utf8");
const css = read("theme.css");
// The admin's own rules: what follows the blocks copied from the home page.
const own = css.slice(css.indexOf("/* /generated:fonts */")).replace(/\/\*.*?\*\//gs, "");

test("the stylesheet has no glow and no capital labels, and sizes its text in rem", () => {
  assert.doesNotMatch(own, /uppercase|radial-gradient|accent-glow/);
  assert.doesNotMatch(own, /font-size:\s*[\d.]+px/);
});

test("the monospace face is for code, addresses and figures, not for labels", () => {
  const mono = [...own.matchAll(/([^{}]+)\{[^}]*var\(--mono\)/g)].map((m) => m[1].trim());
  assert.ok(mono.includes("td.num, .bars .n, .list .n, .mbar .n"), "columns of figures");
  for (const label of ["th", ".tile .label", ".range .label", ".field label", ".eyebrow", ".crumbs ol", ".wordmark", ".badge, .tags li"]) {
    assert.ok(!mono.includes(label), label);
  }
});

test("each page's theme-color is the page's background in both themes", () => {
  const [dark, light] = [...css.matchAll(/--bg:\s*(#[0-9a-f]{6})/g)].map((m) => m[1]);
  for (const page of ["index.html", "csarko.sh/index.html", "film/index.html", "ide-arkos/index.html", "finance/index.html", "game-ascentfromdarkness/index.html", "game-downbelow/index.html"]) {
    const html = read(page);
    assert.ok(html.includes(`content="${dark}" media="(prefers-color-scheme: dark)"`), `${page}: dark`);
    assert.ok(html.includes(`content="${light}" media="(prefers-color-scheme: light)"`), `${page}: light`);
  }
});
