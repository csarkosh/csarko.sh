---
name: site-quality
description: >-
  Keep csarko.sh fast, findable, accessible, and locked down — and rebuild its
  generated assets deterministically. Covers SEO (tags, JSON-LD, preview card,
  favicons, robots/sitemap, Search Console), performance (responsive AVIF/WebP
  portrait, self-hosted hashed fonts, byte budgets, no third-party requests),
  accessibility (skip link, contrast, alt text), security headers (CSP and
  friends, Mozilla Observatory A+), the custom 404 page, and phone layout. Use
  whenever the user asks about SEO, Google, speed, Lighthouse, Core Web Vitals,
  security headers, accessibility, link previews, favicons, the 404 page, the
  mobile menu, analytics, or adding any script or third-party service; and when
  they ask how the site is doing, route visitor/traffic questions to the admin dashboard
  (admin.csarko.sh, lib-visits) and Google search/indexing questions to Search
  Console (see AGENTS.md "Where to look") — and
  apply its checklist on EVERY change to public/, even when the user didn't
  mention quality. The preview and deploy skills run its checks automatically.
---

# Site quality for csarko.sh

Targets: **Lighthouse SEO / Accessibility / Best Practices 100 and Performance
≥ 95, Mozilla Observatory A+, no layout breakage from 320px to 1440px.** They
apply to the home page and to every generated page: `/projects`, `/research` and each doc.

## Scripts

```bash
S=.agents/skills/site-quality/scripts
$S/check.py                    # static: SEO, performance budgets, a11y, headers, 404, layout, motion (~10s)
$S/check.py --live             # + deployed site: live headers, caching, 404, redirects, third-party JS
$S/check.py --lighthouse       # + Lighthouse on the home page, /film and the newest doc, once per theme (SEO/A11y/Best Practices 100, Performance ≥ 95)
$S/check.py --observatory      # + Mozilla HTTP Observatory (must be A+)
$S/check.py --pages DIR        # only another folder's pages, script errors too; --except FILE (again for another), --no-404, --lighthouse URL
$S/generate-assets.sh          # rebuild EVERYTHING generated (see below) — deterministic
node $S/build_docs.mjs         # just the pages built from Markdown: docs/published/*.md → public/research/, docs/games/*.md → public/games/ and docs/films/*.md → public/film/, plus the sitemap and the home sections (generate-assets.sh runs it)
```

Unit tests: `node --test .agents/skills/site-quality/tests/*.test.mjs` and
`python3 -m unittest discover -s .agents/skills/site-quality/tests`.

`preview.sh` runs `check.py` every time. `deploy.sh` refuses to publish if it
fails, then runs `--live`. After anything that could move scores (images,
fonts, CSS, scripts, headers), also run `--lighthouse --observatory` once live,
and report the numbers.

## Generated assets — never hand-edit

`generate-assets.sh` runs `build_assets.py`, then renders the icons and card.
Same inputs, same outputs (two builds produce identical hashes).

| Output | Source | Notes |
|---|---|---|
| `public/research/<slug>.html`, `public/research/index.html` | `docs/published/<YYYY-MM-DD>-<slug>.md` via `build_docs.mjs` (logic in `docs_lib.mjs`, `marked` vendored in `scripts/vendor/`) | Doc pages copy `index.html`'s theme token blocks and get fonts and analytics from `build_assets.py`, with root-relative paths. `check.py` rebuilds into a temp dir and fails if `public/` is stale. |
| `public/games/index.html` | `docs/games/<slug>.md` via the same `build_docs.mjs` run | The `/games` list, one entry per file: kicker from `status`, the H1 as the name, the body as the copy, `tags` as pills, and `play` as the card's "Play in your browser" link, styled like the old home page Projects card (`repo` is not linked from the card; it only feeds the JSON-LD `url` when there is no `play`). No per-game pages yet. Same theme, fonts, analytics and staleness rules as a doc page. |
| `public/film/index.html` | `docs/films/<slug>.md` via the same `build_docs.mjs` run | The `/film` list, one card per file: the poster, a kicker of `Short film · <runtime>`, the H1 as the title, the body as the copy, `tags` as pills, an optional `warning` line, and `watch` as the card's "Watch on YouTube" link. Each film is a `VideoObject` in the page's `CollectionPage`. The home page carries no film of its own: the nav's `Film` link is how you get here. |
| `public/assets/film-<slug>-{200,240,400,480}.<hash>.{avif,webp,jpg}`, `public/film/<slug>.jpg` | `assets/films/<slug>.jpg`, one poster per film, portrait (3:4) | `build_docs.mjs` writes a `<!-- generated:film-poster:<slug> -->` marker holding a plain `<img>` with the `alt` from the front matter; `build_assets.py` swaps in the hashed `<picture>` and reads that `alt` back out, so the Markdown stays the one source of truth. The stable `film/<slug>.jpg` is what the `VideoObject` cites. A film with no source image keeps the plain `<img>`. |
| `public/research/feed.xml` | `docs/published/` via `build_docs.mjs` | The Atom feed of every doc, newest first; doc pages and `/research` link it as `rel="alternate"`. |
| `public/assets/fig-<slug>-<name>-<w>.<hash>.{avif,webp,jpg}`, `fig-<slug>-<name>.<hash>.svg`, `public/research/figures/<slug>-<name>.{jpg,svg}` | `assets/research/<slug>/<name>.{png,svg}`, a doc's figures *(2026-10-23)* | `build_docs.mjs` reads each file's size and writes a `<!-- generated:figure:<slug>/<name> -->` marker holding a plain `<img>` with the Markdown's alt; `build_assets.py` swaps in the hashed `<picture>` (an SVG as one `<img>`). The stable JPEG, cut to 1200x630 from the middle, is the doc's share card when its first figure is a PNG. See the `publish-doc` skill's "Figures". |
| `public/assets/reading.<hash>.js` | `assets/reading.js` | A doc page's own script, written into its `generated:analytics` block after the lib-visits tags: the contents rail's current section, and the `section` event, whose last section ends where the page's What next section begins *(2026-11-13)*. Whole-line comments stripped before hashing, so its source can explain itself. Tests: `tests/reading.test.mjs`. |
| `public/assets/filters.<hash>.js` | `assets/filters.js` | `/projects`' and `/research`'s own script *(2026-10-29)*, in the same block: a link's `?filter=a,b` (the chips' values) checks those chips on load, and each chip change writes the checked ones back into the address bar, keeping other parameters such as `?ref=`. **It also makes the list glide** (Material 3 motion, 2026-10-29): leaving cards fade out where they were, staying cards move to their new places, arriving ones fade in and rise, and the list's height eases, all on the `--md-*` tokens, so under reduced motion the filter is instant; a link's filter applies with no motion at all. The chips still filter through CSS alone; without the script a filter link just opens unfiltered and a click is instant. All (the form's reset) is done by hand, so its glide starts in the click's own task. 4,997 B served (2026-10-30), which takes the list pages to 8,989 B of the 10,000 B script budget. |
| `public/sitemap.xml` | `docs/published/`, `docs/games/` and `docs/films/` via `build_docs.mjs` | `/`, `/film`, `/games`, `/research` (no `lastmod` on any of the four), then each doc with its own. Each section's URL appears only while it has content. |
| `public/assets/portrait-{240,360,480,720}.<hash>.{avif,webp,jpg}` | `assets/portrait-source.jpg` | Responsive LCP image. Desktop 2x loads a ~15 KB AVIF instead of a 100 KB JPEG. |
| `public/assets/<font>.<hash>.woff2` | `assets/fonts/*.woff2` | Alegreya Sans 500, 700 and 900, and JetBrains Mono variable, latin subset. License: `public/licenses/fonts-OFL.txt`. |
| `public/assets/scene-city.<hash>.js`, `public/logo.svg` | `look/` (`node look/build.mjs city`), `assets/favicon.svg` | The landscape behind the header of the home page and of `/projects`, written into their `generated:scene` block as a module script. The other sites' builds take their own place the same way. The logo is the icon with its two colours changed over. |
| `public/portrait.jpg` | same | Stable URL for JSON-LD `Person.image`. |
| `public/assets/visits.<hash>.js`, `public/assets/vitals.<hash>.js` | `assets/vendor/visits.min.js`, `assets/vendor/vitals.min.js` (unmodified, provenance line stripped before hashing) | The lib-visits client, only while `site.json` has a `provider`. Both go on every page; see "Analytics (in place)". |
| `<!-- generated:head -->`, `/* generated:fonts */`, `<!-- generated:portrait -->` blocks in `public/*.html` | the above | `index.html` gets relative paths (the file:// preview works); `404.html` gets root-relative paths (it's served at any depth). |
| `favicon.{ico,svg}`, `favicon-96x96.png`, `apple-touch-icon.png` | `assets/favicon.svg` | Real files, so Google Search shows them. |
| `og-image.jpg` (1200×630) | `assets/og-image.html` | Link-preview card. |

**Everything in `public/assets/` is named by its content hash** and cached for a
year (`immutable`). That's only safe because names change when bytes change —
`check.py` verifies every name against its content. To change the photo, replace
`assets/portrait-source.jpg` and re-run the generator; never overwrite a hashed
file in place.

## What each check protects

**SEO** — title/description lengths; canonical `https://csarko.sh/` (Firebase also
serves `csarko-sh.web.app`); `og:url` and JSON-LD `url` match it; Open Graph +
Twitter tags with a real 1200×630 image; JSON-LD `Person` with `sameAs`
(LinkedIn, GitHub, YouTube); favicon files; one `<h1>`, no skipped heading
levels; robots.txt allows all and names the sitemap. Every page's canonical must
match its clean URL (`research/x.html` → `https://csarko.sh/research/x`); docs need
`og:type` `article`, `TechArticle` JSON-LD whose author is `#person`, and a
`BreadcrumbList`; `/research`, `/games` and `/film` need `CollectionPage`. The sitemap must list exactly
the indexable pages, and root-relative links must resolve without a redirect (no
trailing `/`, no `.html`).

**Performance** — HTML ≤ 50 KB (the research index ≤ 80 KB, since it lists every doc; a doc page ≤ 225 KB); fonts ≤ 100 KB with `font-display: swap`, each
with a metric-matched `"<Family> Fallback"` face (`size-adjust` etc. against
Arial / Courier New, values in `build_assets.py` `FALLBACKS`) listed right after
it in the font stack — without them the font swap re-wrapped the hero and
measured **CLS 0.125**; Lighthouse CLS must stay ≤ 0.05; the
portrait is a `<picture>` with AVIF + WebP, `srcset`/`sizes`/`width`/`height`,
`fetchpriority="high"`, never lazy; 480w AVIF ≤ 25 KB and no variant > 90 KB;
**no animation on the hero's words or portrait** (it once delayed LCP by ~0.7s; the
landscape behind them, `look/`, may fade in and move); **no third-party
resources** except origins in `THIRD_PARTY` in `check.py`; scripts must be
`async`/`defer`; JavaScript ≤ 10 KB (third-party measured with `--live`), and beside it one
landscape at most, `scene-*`, ≤ 9,000 B compressed (`BUDGET_SCENE`; AGENTS.md, `look/`). Doc
pages get a 225 KB HTML budget.

**Motion** — `motion_checks()` serves `public/` on a free localhost port with serve.py's routing and
drives the pages in headless Chrome, once as is and once with `--force-prefers-reduced-motion`: a
chip click on `/projects` and `/research` glides and settles with no ghost, inline height or running
animation left, even after a second click mid-glide or All; `?filter=` opens filtered with nothing
animating; under reduced motion a click is final at once; after a resize the glide starts from the
cards' new places; and a doc's word definition fades in and out. Each case is a JavaScript object
literal (`public_motion_pages()`), so the admin's cases can run through the same function with their
own root. With `--pages` each page is also served with a listener ahead of its own scripts
(`NOTE_ERRORS`), and an uncaught error or an unhandled rejection, or a script file of its own host that
is not there, fails that page with its message. These are taken down until half a second after the page's
load, so what goes wrong later is not seen. What is only written to the console does not count.

**Accessibility** — the first element in `<body>` is the skip link, and its
target has `tabindex="-1"`; alt on every image; in-page links resolve; new-tab
links have `rel="noopener"`. Contrast is enforced by Lighthouse = 100:
`--faint` is the dimmest text that clears 4.5:1 — don't darken it. What stands on a
landscape is `--text`: no check sees the picture behind a word, so look at it.

**Theme** — the page follows the system color scheme: dark tokens on `:root`,
light overrides in `@media (prefers-color-scheme: light), print { :root { … } }`, with
`<meta name="color-scheme" content="dark light">` and a `theme-color` meta per
scheme. Lighthouse sees one theme per run, and headless Chrome otherwise
inherits the machine's setting, so `--lighthouse` audits both
(`--blink-settings=preferredColorScheme=0|1`). The static check covers both on
every run: no color literal outside the two token blocks, the light block
overrides every color token, and `--text`/`--muted`/`--faint`/`--accent` clear
4.5:1 on `--bg`/`--surface`/`--surface-2` (and `--on-accent` on the accent) in
each theme. The values are in AGENTS.md, "Theme tokens".

**Security** (`firebase.json`, source `**`) — `Content-Security-Policy` with
`default-src 'none'`, `frame-ancestors 'none'`, `base-uri 'none'`,
`form-action 'none'`, `connect-src 'self'` (Lighthouse's robots.txt audit fetches
from inside the page; blocking it dropped SEO to 92), no `'unsafe-eval'`, no
`'unsafe-inline'` in `script-src`;
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: strict-origin-when-cross-origin`, a restrictive
`Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`. HSTS comes from
Firebase. An inline `<script>` needs its SHA-256 in `script-src` (the check
prints the exact hash); JSON-LD data blocks are exempt. `style-src` keeps
`'unsafe-inline'` for the inline `<style>`, which Observatory doesn't penalize.

**404** — `public/404.html` exists, is `noindex`, has no canonical, links home,
and uses only root-relative paths.

**Layout** — at 320, 360, 390, 768 and 1440px: every nav link visible on one
line, ≥ 8px from the logo, no horizontal scroll, no button off-screen, skip
link hidden until focused. At ≤ 360px the nav gap tightens to 11px. The same
checks run on `/film`, `/games`, `/research` and the newest doc.

**One bar, one width, every page** — `.wrap` is `max-width: 1120px` in both
`public/index.html` and `DOCS_CSS` in `docs_lib.mjs`; change them together or
the nav jumps width between the home page and a generated page. The bar is 68px high: the logo,
then heading links, which jump inside the current page and which only the home page has
(`Work · Education · Contact`), and at the far right the page links (`Projects · Research`, from
`PAGE_LINKS` in `docs_lib.mjs`), the one you are on lit with `aria-current="page"`. On the home page
and `/projects` it lies clear over the landscape and scrolls away with it; on the research pages it
stays at the top. Nothing links home by name: the logo does that on every page. The front pages'
and the account pages' bar is `BAR_CSS`, the same height and the same lit link. Heading links are
`li.heading-link` whose anchor carries `data-collapsible="true"`: at ≤ 640px they hide, leaving
the page links alone. That attribute is also what lets the layout check accept a
hidden link (every link without it must stay visible at every width), so a new
nav link needs it only if it is a heading link. Long text is bounded by its own measure, not by the
shell: `78ch` on role and doc-list copy, `72ch` on a doc's `main`.

**One trail, two places** — every generated page (and only those) carries a
breadcrumb under the nav: `Home › Research › <title>` on a doc, `Home › Research`
on `/research`, `Home › Games` on `/games`, `Home › Film` on `/film`. The visible trail and the page's
`BreadcrumbList` JSON-LD come from one array per page in `docs_lib.mjs`, since
Google may render the trail under a search result; `check.py` fails the build if
the two disagree, if a crumb link doesn't resolve in `public/`, if the last crumb
links back to the page you're on, or if the home page grows a trail. Renaming a
section means renaming it in `PAGE_LINKS`/`DOCS_NAV` and nowhere else.

## Analytics (in place)

[lib-visits](https://github.com/csarkosh/lib-visits) (tag `v0.1.0`), configured only
in `site.json` (`analytics.provider` is `visits`, `endpoint` is `/v`). The generator
writes the two `<script>` tags into every page (a doc page also gets `reading.js`, below, and `/projects` and `/research` get `filters.js`), the hashed self-hosted
`visits.min.js` and `vitals.min.js`, and the CSP (`script-src 'self'`,
`connect-src 'self'`: no third-party origin); `check.py` derives its allowlist from
the same file and verifies all three agree. The scripts are vendored unmodified under
`assets/vendor/`, each with a provenance line (tag, licence, sha256) that
`strip_comments` drops before hashing. `AGENTS.md` -> "Analytics: how lib-visits is
wired in" has the vendoring command, the same-origin `/v` rewrite and where the rows
go (BigQuery `csarko_visits`, plus `csarko_history` for the GoatCounter years).

**Events** *(added 2026-10-12 for the admin dashboard; spec
`docs/superpowers/specs/2026-10-12-admin-dashboard-design.md`, Part 1.2)*.
Every name is a stable identifier that outlives a change of label or URL; never
rename one without a reason the dashboard can absorb. Click events are
`data-visits-event` attributes, which `visits.min.js` binds on load:

| Event | On |
|---|---|
| `out-linkedin`, `out-github`, `out-youtube` (`out-substack` until 2026-11-05) | the home page's hero chips, its Contact buttons, and the Filming tile's `@csarkosh` link (`public/index.html`) |
| `nav-film`, `nav-games`, `nav-research` | the page links of every nav: the home page's by hand, the generated pages' from `PAGE_LINKS` in `docs_lib.mjs`; the link to the page you are on carries none, since a reload is not a navigation |
| `nav-home` | the nav's logo on every generated page *(2026-11-13)*, on the same rule: the home page's own, which only jumps to its top, carries none |
| `play-<slug>` | a game card's "Play in your browser" (`gameList`) |
| `watch-<slug>` | a film card's "Watch on YouTube" (`filmCard`) |
| `read-<slug>` | derived, not sent: a doc page whose reader's last leave reached the end (`leave.re`) |
| `toc`, `toc-rail` | a doc's "In this doc" list and its contents rail *(2026-10-23, as are the rows below)* |
| `doc-<slug>` | a link in a doc's text to another doc (`renderMarkdown`) |
| `series-<slug>`, `next-<slug>`, `end-<slug>` | a part of a doc's series (the Previous and Next links in the line under its title and in What next, and any part among What next's questions: the next part, which leads them, or one the doc names in `related:`), a next question in What next from outside the series (Keep reading's cards until 2026-11-13), and the next question after its author box |
| `lead-<project>`, `close-<project>`, `after-<project>` | the link to a doc's project, its game, app or film *(2026-11-13, as are the two rows below)*: in the product line of its opening, in What next's closing paragraph, and after the author box. They took the place of a doc's Play button, so on a doc page there is no `play-<game>` any more; the dashboard's Events card sums the three in its "Doc to its project" tile and bar, beside "Went to play" (the `/projects` card) |
| `term` | a term's definition tapped open on a doc page (`renderMarkdown`) |
| `crumb-home`, `author-home` | on a doc page, the trail's Home link and the author box's two links to the home page |
| `section` | sent by `reading.js`, not a click: a section that sat across the middle of a visible screen for 5 s, `d: { n, of }`, n 0 for the opening; the last one stops counting once What next (or, on a page without one, the read-end mark) reaches the middle of the screen; the dashboard lists it as `section-<n>` |

`read-<slug>` needs no script of ours any more (`engage.js` is gone):
`docs_lib.mjs` still marks one element per doc `data-read-end`, the Sources
heading when the doc has one and otherwise the "Written by" box, and lib-visits
reports whether a leave reached it. `check.py` (`analytics_checks`) fails a page
without both tags, a tag that is not `defer`, a hash that is not the vendored
file's, and any `<script src>` that is not one of the two.

## Adding a script or third-party service

This is the change most likely to regress everything above. In order:

1. Prefer a first-party script file, loaded with `defer`: ours under
   `assets/` (whole-line `//` comments are stripped at build, so write them
   freely), a vendor's under `assets/vendor/` unmodified with a provenance
   comment. `build_assets.py` hashes it into `public/assets/` with
   `write_hashed` and writes the tag into the `generated:analytics` block
   (the vendored `visits.min.js` is the pattern).
   Never a hand-written tag in `public/`. If the vendor's host is required,
   load it `async`/`defer`, never render-blocking.
2. Add the vendor's origins to `THIRD_PARTY` in `check.py` (`script-src`, plus
   `connect-src` for where it sends beacons) **and** to the same CSP directives
   in `firebase.json`. No inline `<script>` unless its hash is in `script-src`.
3. Teach `check.py` about it: `analytics_checks` fails any `<script src>` it
   does not know, so a new script needs its own hash check and page rule
   there, next to the lib-visits scripts'.
4. Stay within `BUDGET_SCRIPTS` (10,000 B). The lib-visits scripts already
   and `reading.js` take about 5,225 B of it on a doc page, so anything new displaces something or
   comes with a deliberate budget change, agreed with Cyrus. A script that a page fetches only once
   somebody asks for it (the dancer in the front pages' logo) is measured apart, compressed, in
   `SCRIPTS_ASKED_FOR`; the check opens each page and fails if it comes by itself.
5. Run `check.py`, deploy, then `check.py --live --lighthouse --observatory`.
   Performance must stay ≥ 95 and Observatory A+.
6. Update README.md and AGENTS.md wherever they say the page has no JavaScript.

## Checklist for any change to public/

1. Name, headline, title or tagline changed? Update `<title>`, description,
   `og:*`, `twitter:*`, JSON-LD `jobTitle`/`description`, and
   `assets/og-image.html`; run `generate-assets.sh`.
2. Photo, fonts or theme colors changed? Replace the source in `assets/` and run
   `generate-assets.sh`; look at `og-image.jpg` and the preview screenshots.
3. Profile links changed? Update JSON-LD `sameAs`.
4. New image? `alt`, `width`, `height`; above the fold, never lazy or animated.
5. New section? Sequential headings, one h1. New nav item? Decide whether it is
   a heading link (in-page jump: `li.heading-link` plus
   `data-collapsible="true"`, beside the logo) or a page link (at the right),
   add it to both navs (`public/index.html` and `PAGE_LINKS` in `docs_lib.mjs`)
   if it belongs site-wide, and re-run the layout check.
6. New color? Make it a token with a value in both the dark and light blocks;
   text ≥ 4.5:1 on its surface in both. Check both themes' screenshots.
7. Anything new that appears, disappears, opens or moves? Give it Material 3 motion with the
   shared `--md-easing-*` / `--md-duration-*` tokens and a reduced-motion path (AGENTS.md, "Motion
   follows Google's Material 3 motion guidance"); never a bare `ease` or a hand-picked duration.
8. Never add `noindex` to index.html, `Disallow: /`, or remove the canonical.
9. New or changed doc? Use the `publish-doc` skill. A game is a file in
   `docs/games/`; a film is a file in `docs/films/` plus its poster at
   `assets/films/<slug>.jpg`. Either way, edit the Markdown and re-run the
   generator; never edit `public/research/`, `public/games/` or `public/film/` by hand.

Content rules in `AGENTS.md` still win (no email/phone, no metrics in Experience).

## Google Search Console

**Use it for:** search queries, impressions, clicks, average position, indexing
and coverage, sitemap status, removals, and structured-data reports. For visitor
counts and referrers use the admin dashboard (lib-visits) instead. `AGENTS.md` → "Where to look" has
the URLs, the routing table, and the property's current state (pending items
with dates).

Domain property `csarko.sh`, verified 2026-09-11 by a `google-site-verification`
TXT value in `txt_records` in `_infra/main.tf` — **never remove it**. The sitemap
`https://csarko.sh/sitemap.xml` is submitted. After meaningful content changes,
use URL Inspection → Request indexing.

## Outside this repo

Links to https://csarko.sh from his GitHub profile, LinkedIn (Contact info →
Website) and Substack help name searches. Suggest them; don't change those
accounts without asking.
