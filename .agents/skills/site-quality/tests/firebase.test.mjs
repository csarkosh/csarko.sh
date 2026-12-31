import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fb = JSON.parse(readFileSync(new URL("../../../../firebase.json", import.meta.url), "utf8"));
const site = fb.hosting.find((h) => h.public === "public");

test("the site rewrites /v to the visits collector and nothing else", () => {
  assert.deepEqual(site.rewrites, [{ source: "/v", run: { serviceId: "csarko-visits", region: "us-west1" } }]);
});

test("the research redirects and clean URLs are untouched", () => {
  assert.equal(site.cleanUrls, true);
  assert.ok(site.redirects.some((r) => r.source === "/docs/:slug*" && r.destination === "/research/:slug" && r.type === 301));
});

test("no public file would shadow the beacon path", () => {
  for (const name of ["v", "v.html", "v/index.html"]) {
    assert.throws(() => readFileSync(new URL(`../../../../public/${name}`, import.meta.url)), `public/${name} exists`);
  }
});

test("the apps site rewrites /v to the visits collector beside Arkos's report routes, so a visit there joins the site's", () => {
  const apps = fb.hosting.find((h) => h.site === "csarko-sh-apps");
  assert.deepEqual(apps.rewrites.find((r) => r.source === "/v"), { source: "/v", run: { serviceId: "csarko-visits", region: "us-west1" } });
  assert.ok(apps.rewrites.some((r) => r.source === "/a") && apps.rewrites.some((r) => r.source === "/a/check"), "the report routes stay");
  const csp = apps.headers.find((h) => h.source === "**").headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.ok(csp.includes("script-src 'self';") && csp.includes("connect-src 'self';"), "the beacon is same-origin: nothing new in the CSP");
});

test("every old list page leads to the store in one step: games and films to their sections", () => {
  for (const [source, destination] of [
    ["/projects", "https://store.csarko.sh/"],
    ["/apps", "https://store.csarko.sh/"],
    ["/games", "https://store.csarko.sh/#games"],
    ["/games/:file*", "https://store.csarko.sh/#games"],
    ["/film", "https://store.csarko.sh/#films"],
  ]) {
    assert.deepEqual(site.redirects.find((r) => r.source === source), { source, destination, type: 301 });
  }
  const apps = fb.hosting.find((h) => h.site === "csarko-sh-apps");
  assert.deepEqual(apps.redirects, [{ source: "/", destination: "https://store.csarko.sh/", type: 301 }]);
  // The list page is gone, so nothing may lead there: that would be a second step, or nowhere.
  for (const r of fb.hosting.flatMap((h) => h.redirects ?? [])) {
    assert.doesNotMatch(r.destination, /^(?:https:\/\/csarko\.sh)?\/projects\/?(?:[?#]|$)/, JSON.stringify(r));
  }
});

test("the stable pictures under /projects/ keep answering: share cards and READMEs use them", () => {
  for (const r of site.redirects) {
    const source = r.source ?? "";
    assert.ok(source === "/projects" || !source.startsWith("/projects"), JSON.stringify(r));
  }
});

// The old React site's /contact still shows in Google (position 2.6, Search Console 2026-11-12)
// and was the one retired path that answered 404; the home page's Contact section replaced it.
test("the old /contact page lands on the home page's Contact section", () => {
  assert.ok(site.redirects.some((r) => r.source === "/contact" && r.destination === "/#contact" && r.type === 301));
});

test("every other /apps address leads to the store; only the old pictures keep their files", () => {
  const i = (pred) => site.redirects.findIndex(pred);
  const pictures = i((r) => r.regex === "^/apps/(?P<file>[^/]+\\.(?:jpg|jpeg|png|webp|avif))$" && r.destination === "/projects/:file");
  const rest = i((r) => r.source === "/apps/**" && r.destination === "https://store.csarko.sh/" && r.type === 301);
  assert.ok(pictures >= 0, "the old pictures still redirect to their files");
  assert.ok(rest > pictures, "the catch-all comes after the pictures (the first match wins)");
});

test("the donate site: its own entry, a CSP that reaches only the prices bucket, the beacon rewrite and no redirect", () => {
  const donate = fb.hosting.find((h) => h.site === "csarko-sh-donate");
  assert.equal(donate.public, "donate/public");
  assert.equal(donate.cleanUrls, true);
  assert.equal(donate.trailingSlash, false);
  assert.deepEqual(donate.rewrites, [{ source: "/v", run: { serviceId: "csarko-visits", region: "us-west1" } }]);
  assert.equal(donate.redirects, undefined);
  const csp = donate.headers.find((h) => h.source === "**").headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.ok(csp.includes("connect-src 'self' https://storage.googleapis.com;"));
  assert.ok(csp.includes("script-src 'self';"));
  assert.ok(csp.includes("form-action 'none'"));
  assert.ok(!csp.includes("stripe"), "Stripe is a navigation, not a request from the page");
});

test("the films site: its old page leads to the store's films, and nothing else there is redirected", () => {
  const films = fb.hosting.find((h) => h.site === "csarko-sh-films");
  assert.deepEqual(films.redirects, ["/", "/index.html", "/l/**"].map((source) => ({ source, destination: "https://store.csarko.sh/#films", type: 301 })));
});

test("the store site is films' but for its folder, its name, the redirects and the account's window", () => {
  const films = fb.hosting.find((h) => h.site === "csarko-sh-films");
  const store = fb.hosting.find((h) => h.site === "csarko-sh-store");
  assert.ok(store, "firebase.json has an entry for csarko-sh-store");
  const { redirects, ...plain } = structuredClone(films);
  const policy = plain.headers.find((h) => h.source === "**").headers.find((h) => h.key === "Content-Security-Policy");
  policy.value = policy.value.replace("base-uri", "frame-src https://accounts.csarko.sh; base-uri");
  assert.deepEqual(store, { ...plain, site: "csarko-sh-store", public: "fronts/public/store" });
});

test("the films site: its own entry, a CSP that reaches only the accounts host and the beacon rewrite", () => {
  const films = fb.hosting.find((h) => h.site === "csarko-sh-films");
  assert.ok(films, "firebase.json has an entry for csarko-sh-films");
  assert.equal(films.public, "fronts/public/films");
  assert.equal(films.cleanUrls, true);
  assert.equal(films.trailingSlash, false);
  assert.deepEqual(films.rewrites, [{ source: "/v", run: { serviceId: "csarko-visits", region: "us-west1" } }]);
  // The pages in other languages stand under /l/, and Hosting picks one by Accept-Language.
  assert.deepEqual(films.i18n, { root: "/l" });
  const csp = films.headers.find((h) => h.source === "**").headers.find((h) => h.key === "Content-Security-Policy").value;
  // Each with its semicolon, so that no further origin can stand after the two.
  for (const directive of [
    "script-src 'self' https://accounts.csarko.sh;",
    "connect-src 'self' https://accounts.csarko.sh;",
    "form-action 'none';",
    "base-uri 'none';",
    "frame-ancestors 'none';",
  ]) assert.ok(csp.includes(directive), directive);
});
