# The admin API contract

What `admin/public/` (the shell and the csarko.sh dashboard) reads, and what each app's
API serves. The shell's index needs only `/admin/kpis` from every app; the csarko.sh page
needs the ten queries and one manual route from `csarko-admin` (`admin/api/`). The fixed
sample under `admin/public/sample/` mirrors the examples here one for one, so
`?preview` renders exactly these shapes.

Conventions, for every route:

- **Auth.** Google sign-in through Firebase Auth on project `csarko-sh`. Every request
  carries `Authorization: Bearer <Firebase ID token>` (`/auth.js` adds a fresh one); the
  API verifies the token's issuer `https://securetoken.google.com/csarko-sh`, audience
  `csarko-sh` and `email_verified`, then the email against its `ADMIN_EMAILS` allowlist,
  and answers 401 otherwise. The shell then shows its gate again with
  "<email> is not on the list." See "Auth: what `/auth.js` exports" below.
- **Times** are ISO 8601 UTC strings (`2026-10-12T13:05:00Z`). A `day` is `YYYY-MM-DD`.
  `visits.from`/`to` are UTC hour stamps because the ranges are hourly.
- **Numbers are numbers**, never strings. A value the source does not have is `null`,
  never 0 (0 is a measurement).
- **Not configured.** A part whose credential is missing is `null`, and the answer carries
  `notConfigured: { "<part>": "<ENV NAME>" }` naming the secret to add. The page renders
  "Not configured (ENV NAME)" in `--faint` for that part and nothing else changes. Which
  parts can be null is listed per query below.
- **Errors.** A part that is configured but failed is `null` with
  `errors: { "<part>": "<message>" }` when the rest of the answer is worth showing; the
  page shows each as the card's error line. A single-source query that fails answers a
  500 `{ "error": "..." }`, which the page shows as the card's error line too.
- **Pageviews are not available.** lib-visits counts a visit as one browser on one day (a stateless daily hash), so every `pageviews`
  field (`visits.current.pageviews`, `visits.previous.pageviews`, `perDay[].pageviews`,
  `pages.rows[].pageviews`) is always `null` and the page never shows one. The fields stay
  in the shape so a future collector that has them does not change it. The pre-cutover
  history is merged in by day, path and name for ranges that reach back before
  `VISITS_HISTORY_UNTIL`.
- **Units differ across the cutover.** Rows before 2026-10-15T15:00Z are GoatCounter's
  per-page-per-session counts (a browser once per page per session), the rows after it are
  lib-visits' visits (one browser on one UTC day). A range that spans the cutover adds the
  two, and the page should say so where it matters.
- **Bots, crawlers and checks are out of every live number.** The deploy and depth checks
  never count, and neither does a page load (one `id`) that is a bot's or a crawler's. The
  test is one SQL fragment, `admin/api/queries/_bot.sql`, which the collector splices into all
  six visits queries (`{{bot}}`; `renderSql` in `collectors/visits.mjs`), so `visits`, `pages`,
  `referrers`, `events`, `journeys` and `audience` agree. A page load is out when any of these
  holds, and a visit whose page loads are all out is out with them:
  - **the flag**: any of its beacons carries the collector's bot flag (Lighthouse's view says
    bot=false, its leave and vitals true) or names a browser brand starting `Headless` (the
    client hints' HeadlessChrome, under a User-Agent that claims a real browser, which the
    collector's own check misses);
  - **an impossible device** *(2026-11-13)*, read from its view: a viewport larger than its
    screen at pixel ratio 1, on the 800x600 screen a headless Chrome has by default (only that
    screen: a reader on a scaled display who zooms out, 125% scaling at 80% zoom, reports
    pixel ratio 1 and a viewport wider than the screen too, and every catch was 800x600); a
    square screen; a viewport that is the whole screen at pixel ratio 1 (no browser frame, no
    OS bar); a phone-width viewport (480 px or less) at pixel ratio 1, or on a named desktop OS
    (Windows, macOS, Linux, ChromeOS) whose screen is phone-width too. Firefox is spared the
    square-screen and whole-screen rules, since its resist-fingerprinting mode (Tor Browser,
    Mullvad Browser, LibreWolf) reports the window as the screen;
  - **the Linux fleet** *(2026-11-13)*: Chrome on Linux, a 1920x1080 screen at pixel ratio 1,
    a viewport of 1919x992 or more (Chrome's own bars and nothing else, so no desktop panel;
    every one of its page loads was 1920x993 or 1919x992, and the people's maximised windows
    on such a screen were 990 high at most), the light theme, arriving from google.com, and no
    leave from the page load. It loads one page and is killed, 45 times in four weeks, and it
    was a third of what the page called search. A person on that exact desktop is counted from
    their first leave on (the first time the tab is hidden or closed), so one still reading is
    missing until then;
  - **a cloud network** *(2026-11-21, C1)*: any of its rows says lib-visits v0.7.0's `s.nk` is
    `cloud` (AWS, Google Cloud, DigitalOcean, Hetzner and the like; never an ISP or an office). A
    VPN (`vpn`) or iCloud Private Relay (`relay`) is a person and stays in;
  - **the game's tooling** *(2026-11-13)*: its visit (the daily hash) opened Day Hike's tooling
    lobby, `/dayhike/game/0f1c2a3b-4d5e-4f60-8a9b-0c1d2e3f4a5b`, the fixed game id the game's
    capture and frame-budget tools open from the cloud; every page load of that visit. If the
    game's tools change that id, change it in `_bot.sql`.

  Measured on the four weeks to 2026-11-13: of 458 page loads the flag alone let through, a
  hand review called 178 crawlers, 277 people and 3 unclear; the test drops 151 of the 178 (135
  crawler visits and the 6 tooling visits) and none of the people or the unclear. **Left in on
  purpose**, because no rule on one page load tells them from a person: a Windows Chrome fleet
  in zh-CN on Shanghai time with a different window each time (11 page loads), a Windows fleet
  whose viewport is always exactly 1366x768 (5; a real reader's window was exactly 1280x720), the
  Linux fleet's page loads that did send a leave or came with no referrer (4), a Linux probe of
  the game's lobby (3), and 4 single views with a UTC clock or a full-screen viewport at a
  higher pixel ratio (a UTC clock alone is not a bot: a reader with one engaged for 3 minutes).
  All but one of those 27 are glances, so they count as visits and not as readers (the one
  stayed 5 seconds on the game's lobby), and Journeys still marks the UTC ones `suspect`.
  **It can drop a real reader**, so a live number misses a person in these known cases (none
  of the 277 people in the four weeks was one):
  - a browser other than Firefox in true full screen (F11, a kiosk) on a pixel-ratio-1 display:
    its viewport is the whole screen. The one full-screen reader in the rows was on a
    pixel-ratio-2 Mac and counted;
  - a window 480 px wide or less at pixel ratio 1: a browser's side panel, or DevTools'
    responsive mode on such a display. A narrow window at a higher pixel ratio (a split view
    on a laptop, a half screen zoomed to 200%) counts, and so does a phone whose OS the
    collector cannot name;
  - a phone emulated in DevTools on a desktop (a desktop OS with a phone's screen);
  - a person on the Linux fleet's exact desktop (Chrome with no desktop panel on 1920x1080,
    the light theme, from Google) until their page load's first leave, and for good if that
    leave is lost or falls after the range.
- `cache-control: no-store` on every answer; the API caches upstream calls for five
  minutes itself.
- **Saved answers** *(2026-11-11, Cyrus: "instant, then live")*: every `kpis` and `query`
  answer of csarko.sh (`/admin/…`), Arkos IDE (`/arkos/admin/…`) and Games (`/games/admin/…`) that carries no `errors` is
  also written to Firestore as `adminViews/<id>`, `{ at, body }` (the answer as JSON text, at
  most 900 KB). The id is the request: the app's slug, the route under its prefix and the
  parameters `days`, `range`, `tz`, `who` that were sent, sorted, URI-encoded
  (`csarko.sh/admin/query/visits?days=7&tz=America/New_York`; `admin/api/src/saved.mjs`, and
  `admin/public/saved-id.js` for the browser). A page reads that document with the reader's ID
  token (apps.json `saved`; the rules let the allowlist `get` it), draws it at once marked
  "saved N ago", and cross-fades to the live answer when it differs (`admin/public/instant.js`).
  Billing has its own hourly views instead (Finance, "The views"). Day Hike's API is the game's.
- CORS allows `https://admin.csarko.sh` and `http://localhost:8788` (the preview) with
  the `authorization` header.

## `GET <api>/admin/kpis` (every app)

The index card. Three or four KPIs, each against the previous period with a 12-week
trend, and the health dot.

```json
{
  "app": "csarko.sh",
  "at": "2026-10-12T13:05:00Z",
  "kpis": [
    { "key": "visits", "label": "Visits, 7 days", "value": 212, "prev": 180, "unit": "", "trend": [96, 104, 121, 118, 133, 150, 142, 161, 174, 169, 180, 212] },
    { "key": "search", "label": "Search clicks, 28 days", "value": 118, "prev": 96, "unit": "", "trend": [41, 48, 52, 60, 66, 71, 79, 84, 90, 96, 103, 118] },
    { "key": "impressions", "label": "Impressions, 28 days", "value": 3804, "prev": 3110, "unit": "", "trend": [1210, 1340, 1480, 1620, 1790, 1950, 2160, 2410, 2680, 2900, 3110, 3804] },
    { "key": "outbound", "label": "Outbound clicks, 7 days", "value": 34, "prev": 27, "unit": "", "trend": [11, 14, 12, 17, 19, 18, 22, 24, 21, 26, 27, 34] }
  ],
  "health": { "status": "warning", "note": "10 of 16 pages not yet indexed" }
}
```

- `kpis[].value` and `prev` may be `null` (not configured): the tile shows a dash and
  "Not configured (ENV)" from `notConfigured[key]` (`impressions` falls back to the
  `search` entry). `trend` is always 12 numbers; a week with no snapshot is 0.
- **The visits trend spans the crawler rule** *(2026-11-13)*. `value` and `prev` are counted
  live, with the bot test as it is now; `trend` reads each week's stored snapshot (`visits7`),
  and a snapshot written before the crawler rule was deployed counted the crawlers the flag
  missed. For the same seven days those points read 1.5 to 1.8 times the live count (the week
  to 2026-10-29: 88 stored, 59 by the rule; to 2026-11-05: 106 and 64; to 2026-11-12: 92 and
  52), so the tile's value sits well under its sparkline until twelve weeks of new snapshots
  have replaced them. That step is the rule, not a fall in traffic. The stored points are not
  rewritten by a deploy; to line them up, re-run the rendered `visits.sql` for each snapshot
  date since 2026-10-15 and write its count back as `visits7` (a Firestore write, Cyrus's call).
- `search` and `impressions` cover the 28 days ending on Google's last finished day, as
  the `search` query's range does, not today.
- `unit` is `""` or a short suffix (`"%"`, `"ms"`); the page appends it to the value.
- `health.status` is `good`, `warning` or `critical`; `note` is one sentence.
- Optional `good: "down"` on a KPI marks one where a fall is the good direction.
- The Day Hike API serves the same shape: sessions, matches started, clean sessions %
  and lobbies open now (spec 1.5).

## `GET <api>/admin/query/<name>?days=1|7|30|90&tz=<zone>` (csarko.sh)

`days` defaults to 7; any other value is a 400. `tz` is the reader's IANA zone, which the page
takes from its browser and sends on every request (and on `/admin/kpis`, for the apps whose
card has days in it); absent it is `UTC`, and a name that is not a zone is a 400. Only `visits`
cuts days, so only it reads `tz`; every other answer is instants, which the page shows on the
reader's clock *(2026-10-22: the owner reads the page away from New York)*. Query names are exactly these ten.
The sample files are `admin/public/sample/csarko.sh/<name>.json`, each for `days=7`
(the preview tiles that week for the other ranges).

### `visits`

```json
{
  "days": 7, "from": "2026-10-05T01:00:00Z", "to": "2026-10-12T01:00:00Z", "dayLabel": "utc",
  "current": { "visits": 212, "readers": 87, "readersSince": null, "pageviews": null, "perDay": [ { "day": "2026-10-05", "visits": 24, "readers": 10, "pageviews": null } ] },
  "previous": { "visits": 180, "readers": 73, "readersSince": null, "pageviews": null, "perDay": [ { "day": "2026-09-28", "visits": 20, "readers": 8, "pageviews": null } ] }
}
```

`readers` are the visits that did something a person does: 5 or more engaged seconds on one
page load, views of 2 or more paths, or a click (`visits.sql`). The rest, a single page gone in
under 5 seconds or with no leave at all, are real bounces and the crawlers the bot test leaves
in (see "Bots, crawlers and checks" above). GoatCounter's history kept no engaged time, so readers come from lib-visits'
rows only: a range that reaches before the cutover carries `readersSince` (the cutover instant,
`VISITS_HISTORY_UNTIL`) and counts readers from then, and a day wholly before it has
`"readers": null`. `readersSince` is `null` otherwise.

`perDay` has one entry per day, oldest first, the same length in both ranges. The days are the
reader's (`tz`), and `dayLabel` names the zone they were cut in: the `tz` as sent, or `"utc"`
for UTC. The collector's daily visit hash rolls at UTC midnight, so in any other zone a browser
on the site across that moment is two visits on one day; the card says when that is. The
GoatCounter history is hourly, so it is re-cut exactly in a whole-hour zone. With `days=1` the
answer also carries `"label": "last 24 hours"`, since the range is the last 24 hours, not a
calendar day; the other ranges carry no `label`. `current` and `previous` are `null` with
`notConfigured.visits = "VISITS_DATASET"`.

### `pages`

```json
{ "rows": [ { "path": "/research/stylized-shader-looks", "title": "Stylized shader looks", "visitors": 31, "previous": 24, "pageviews": null, "landed": 27, "onward": 6, "inSitemap": true, "engagedMedian": 48, "depthMedian": 71, "lcp": 1084, "reached": 0.62 } ] }
```

Events are excluded. `visitors` is the distinct visits with a view of the path; `previous` the
same over the range before (0 for a path not seen then; a path seen only then is left out).
`landed` is the visits whose first view in the range was the path, and `onward` the visits that
saw it and whose last view was another path *(2026-11-21)*. `depthMedian` is the median over
visits of each one's deepest scroll on the path (0 to 100) and `lcp` the 75th percentile of its
page loads' LCP in ms, each `null` with no leave or vitals beacon. Before the cutover only
`visitors` and `previous` come from GoatCounter's history; the rest are lib-visits' alone.
**Filters** *(2026-11-21)*: `country=US,GB` (ISO codes), `from=search,ai` (the `referrers`
groups) and `net=7922,15169` (AS numbers), each optional and multi-select, keep the visits whose
first placed country is one of `country`, whose arrival (the first view's referrer, an
assistant's tag as the assistant) is in one of `from`'s groups, and whose first network is one of
`net`; a bad value is a 400. A filtered answer is lib-visits' rows alone (the
history knows neither), and it is never saved as the card's first draw.
`inSitemap: false` marks a path that is not in `sitemap.xml` (a 404 candidate). csarko.sh's `/projects`, `/apps`, `/games` and `/film` were pages and now lead to the store: once out of the sitemap they are `null`, not judged, so the visits they had are no 404s *(2026-12-30)*. A page on another of the site's hosts is named with it, `apps.csarko.sh/ide-arkos` (since 2026-11-01), and checked against that host's own sitemap.
`engagedMedian` is the median, in seconds, over visits of each visit's longest engaged time
on the path, among page loads that sent a leave (a load's time is the most its leaves
reported, capped at 1800 s), `null` when no load did. `reached` (0 to 1) is the share of all
the path's views whose load reached the end of the page (a view with no leave did not), and
only on `/research/<slug>` pages, the ones with a read-end marker; `null` for every other
path. **Reached the end** *(2026-11-13)*, here, in `events`' `read-<slug>` and in a journey
step's `read`, is the leave beacon's read-end flag (`re`) on a page load whose scroll depth
reached 50 or more: the flag alone is set by anything that renders the whole page at once,
without scrolling, and in the four weeks to 2026-11-13 it sat on 18 page loads that never got
past a depth of 15 (17 of them crawlers the bot test now drops), while every page load that
did scroll to the end was at 72 or more. `inSitemap: null` on every row means the sitemap could not be read
(`notConfigured.sitemap`). `rows` is `null` with `notConfigured.visits`.

### `places`

```json
{ "rows": [ { "city": "Shoreline", "region": "Washington", "country": "US", "lat": 47.8, "lon": -122.3, "visitors": 3 } ], "unplaced": 21 }
```

Where the visitors are, one row a city *(2026-11-21)*: the collector (lib-visits v0.6.0) looks each
address up in its bundled DB-IP City Lite database and writes the city, region, country and the
city's coordinates to a tenth of a degree, never the address. A visit counts once, at the first
place it was seen in. `city` (and `region`) is `null` where the database knew the country alone.
`unplaced` is the visits with no place at all: every one before 2026-11-21. `rows` is `null` with
`notConfigured.visits`.

### `referrers`

```json
{
  "groups": [ { "group": "search", "visitors": 61 }, { "group": "ai", "visitors": 3 }, { "group": "social", "visitors": 44 }, { "group": "newsletter", "visitors": 21 }, { "group": "code", "visitors": 14 }, { "group": "video", "visitors": 9 }, { "group": "direct", "visitors": 58 }, { "group": "own", "visitors": 2 }, { "group": "spam", "visitors": 1 }, { "group": "other", "visitors": 5 } ],
  "rows": [ { "referrer": "google.com", "group": "search", "visitors": 54 } ],
  "campaigns": [ { "campaign": "substack-rock-on-steep-terrain", "visitors": 12 } ],
  "paths": [ { "from": "/", "to": "/research", "visitors": 18 } ]
}
```

`groups` always lists all ten, in this order and zero included: `search`, `ai` (assistants
such as chatgpt.com, perplexity.ai, claude.ai, gemini.google.com), `social`, `newsletter`,
`code`, `video`, `direct`, `own` (the site's own hosts: `*.csarko.sh` and the Firebase preview
channels, so a visit that began on one of our pages rather than an outside one, as when the
daily visit hash rolled at UTC midnight mid-visit), `spam` (known referrer spam, never a
visitor) and `other`. Each visit counts once, by its first view's referrer; `campaigns` are
the first view's too. `paths` are the site's own edges, the previous page to this one, every
view counted. All four are `null` with `notConfigured.visits`.

**An assistant's tag is its referrer** *(2026-11-13)*. A link inside a ChatGPT answer arrives
with no referrer and with `utm_source=chatgpt.com`, so a visit whose first view has no external
referrer and whose campaign (`?ref=`, else `utm_source`) is an assistant's host is reported in
`rows` under that host, `chatgpt.com`, and so in the `ai` group, not as `(direct)`. It shows
once: an assistant's tag is never listed in `campaigns`, which keep the tags of the site's own
links. A visit with a real external referrer stays under that referrer whatever its tag.
`referrers.mjs` holds the list of assistants (`assistantOf`), NotebookLM among them
(`notebooklm.google.com`, whose links arrive from `notebook.google.com`). In the four weeks to
2026-11-13 the `ai` group read 3 where 50 visits came from assistants: ChatGPT 46, Gemini 3,
NotebookLM 1. A journey says the same: its `source` keeps the view's own `kind` and
`campaign` and adds `assistant`, the host, so such a visit reads
`{ "kind": "direct", "campaign": "chatgpt.com", "assistant": "chatgpt.com" }` and the Journeys
card names it "ChatGPT", by a tagged link, where the Referrers card counts it.

### `events`

```json
{ "rows": [ { "name": "out-linkedin", "kind": "out", "visitors": 14, "clicks": 17 }, { "name": "link-github.com", "kind": "out", "visitors": 1, "clicks": 1 } ], "outboundVisitors": 19, "outboundRate": 0.16 }
```

`visitors` is the distinct visits that fired the event, `clicks` how many times it fired
(for `read-<slug>`, the page loads that reached the end, as `pages` defines it: the read-end
flag and a scroll depth of 50 or more; the history's one count stands for both). `kind` is the name's prefix: `out`, `play`, `watch`, `read`, `nav`, `start` (a card in /research's Start here row), `filter` (a category chip there), `app` (an app card's link to its page, on `/projects` until 2026-12-30; old rows keep it), and since 2026-11-01, when apps.csarko.sh and donate.csarko.sh began sending beacons too, on an app's page `get` (the bar's Install or Download pill), `download` (a release button), `promo`, `tokens`, `release` and `source` (each `-<slug>`), and on the donate pages `tier` (a tier picked, `tier-<key>`), `pay` (the Stripe button, `pay-<door>`), `tipped` (the thanks page after Stripe, with `door` in its data: the tip made) and `back`; and on a doc page *(2026-10-23)* `toc` (its contents, `toc` inline and `toc-rail` in the rail), `doc` (a link in its text to another doc, `doc-<slug>`), `next` (a next question in its What next section, Keep reading until 2026-11-13, `next-<slug>`), `series` (a part of its series, `series-<slug>`: the series line under the title, and in What next, a part named in the doc's `related:` included), `end` (the next question after the author box, `end-<slug>`) and `section` (`section-<n>`, a section that sat across the middle of a visible screen for 5 s, n 0 for the opening, the last one ending where What next begins since 2026-11-13; from the site's `reading.js`, so `clicks` counts page loads), and since 2026-11-13 `lead`, `close` and `after` (the link to the doc's project, its game, app or film: in the opening, in What next and after the author box, each `-<project slug>`; since 2026-11-15 also `top`, its pill under the title), `term` (a term's definition tapped open), `crumb` (`crumb-home`, the trail's Home link) and `author` (`author-home`, the author box's links to the home page). A doc sends no `play-<game>` since that day, so the Events card's "Went to play" and "Went to watch" count the store's cards (and a doc's Watch pill), and its "Doc to its project" tile and bar sum the visitors of `top`, `lead`, `close` and `after`; `nav-home` (the nav's wordmark on any page but the home page) is kind `nav`; else `other`;
`link-<host>` (a click on a link to another host that the page did not name, the host
without `www.`) is kind `out`. `outboundVisitors` is the distinct visitors who clicked any `out-*` or `link-*` event; `outboundRate` is the distinct visitors who clicked any
**Only clicks to Cyrus's own destinations are counted** *(2026-11-21)*: a click with no url, any `*.csarko.sh` host, his LinkedIn, GitHub (his repositories too), YouTube channel and Substack, and a video of one of his films (`films.json`). A click to anyone else's (The Well on YouTube from its doc's Watch pill, a source a doc cites) is in no row and no rate here; it still ends its journey (`journeys`' `exit`).
`out-*` or `link-*` over the home page's visitors, so it never passes 1; `null` when nobody
reached the home page in the range. `rows` is `null` with `notConfigured.visits`.

### `journeys`

Each journey carries `place`, `{ city, region, country }`, the city its visitor was last placed in, or `null` before 2026-11-21 *(2026-11-21)*; `network`, `{ asn, org, kind }`, the network it was last on (`kind` is `cloud`, `vpn`, `relay`, `tor` or `null` for an ISP or a company); and `connection`, `{ ect, rtt, downlink, saveData }`, Chromium's last connection hints, each `null` before lib-visits v0.7.0 (2026-11-21) and `connection` `null` for Safari and Firefox, which send none.

The 50 most recent visits in the range (fewer once stitched), newest first, each as its
journey. From lib-visits' rows only (GoatCounter's history holds no visit's sequence), so
nothing before the cutover. A page's leave, vitals and clicks belong to the view with the same
page-load id, whatever visit they name themselves.

```
{ started, source: { kind: 'direct'|'external'|'internal', host?, path?, campaign?, assistant? },
  device: { browser, version, os, viewport: [w, h], tz, theme, touch, lang },
  steps: [{ path, host?, title, at, left, secs, depth, read, nav, lcp, cls, inp, back }],
  exit: { kind: 'click', event, url, host } | { kind: 'left' },
  engaged, stitched, returns, suspect, reader }
```

- `source` is the first view's referrer: `host` with `external`, `path` (the site's own page it
  came from) with `internal`, `campaign` when the view carried one. `assistant` *(2026-11-13)*
  is there when the view had no external referrer and its campaign is an assistant's host
  (`referrers`, "An assistant's tag is its referrer"): that host without `www.`, `chatgpt.com`,
  which is where the visit came from. `kind` stays `direct` (or `internal`), since the browser
  sent no referrer.
- `device` is the first view's: `browser` and `version` (a string) and `os` as the collector
  names them, `viewport` as `[width, height]` in CSS pixels (each `null` when unknown), `tz`
  the IANA zone, `theme` `dark` or `light`, `touch` a boolean, `lang` the browser's language.
  From 2026-12-30 also `screen` `[width, height]` and `dpr` (the pixel ratio), and two that only the store page tells
  (`fronts/seen.js`): `darkened`, who recolours the page, `no`, `browser` (Chrome's automatic dark theme), `extension`
  (Dark Reader) or `contrast` (the system's high contrast), `null` where not told, and `controller`, whether a game
  controller was used. `audience`'s themes name a light page that was recoloured `light, darkened by the browser`.
- A step's `seen` lists the store page's sections that were on screen for 5 seconds and the cards that the keyboard or
  a controller stayed on for 2, in order (`[]` elsewhere). Its `lcp` is `null` when a controller was used: that scrolls
  without the input that ends the browser's reading.
- `steps` are the views in order; one visit runs across csarko.sh, apps.csarko.sh and
  donate.csarko.sh (the collector keys it on the visitor, not the host, since 2026-11-01), and a
  step on one of the other two carries its `host` (absent on csarko.sh's own pages). `at` is seconds from the first view; `left` is when the
  visitor left that page, in the same seconds: the next step's `at`, else the exit click's
  time, else `at + secs` when the page sent a leave, else `null`. `secs` and `depth` (0 to
  100) come from the page's leave beacon (`null` when none arrived). `read` is whether the
  reader reached the end (the read-end flag and a depth of 50 or more, as in `pages`), only on
  `/research/<slug>` pages (the ones with a read-end marker) and `null` elsewhere. `nav` is the navigation type (`navigate`, `reload`, `back_forward`, or
  `spa` for a screen a single-page app such as Day Hike reported with lib-visits' `visits.page()`)
  or `null`. `back` is `true` on a step the visitor reached 30 minutes or more after the page
  before was last seen (its `at` plus its engaged seconds): they came back, later that day or
  another day. `lcp`, `cls`, `inp` come from the page's vitals beacon, `null` when none or when the
  metric was not measured (INP needs an interaction). A page loaded again within two seconds,
  or reloaded, is the same step with the larger `secs` and `depth`.
- `exit` is the last outbound click (`event` the link's event name or `null`, `url`, `host`
  without `www.`) when it came on or after the last view, else `{ "kind": "left" }`.
- `engaged` sums the steps' known `secs`, `null` with none. `returns` counts the steps marked
  `back`.
- **A journey is a visitor, not a day** *(since 2026-11-01)*: the collector runs with lib-visits'
  `--visitor`, so every row carries `s.vid`, a hash of the address and the browser keyed on the
  collector's secret alone, which holds from one day to the next; the rows are grouped by it (the
  daily visit hash stands in for it on rows from before, and a page-load id on rows with neither).
  The 50 journeys are the visitors most recently seen in the range, newest last activity first,
  each with its latest 40 page views in time order; the cards' Visitors counts stay daily.
- `stitched` counts the later visits joined onto this one: the daily visit hash rolls at UTC
  midnight, so a visit under way then arrives as two, and the second (from one of our own
  pages, the one the first ended on, on the same device, within 30 minutes of when the first
  left it) is appended to the first with its `at`/`left` moved by the real gap; the first
  then carries the second's exit and the sum of both engaged times. 0 for most.
- `suspect` is `true` for a visit that looks like automation: a UTC clock, no leave and no
  vitals from any page.
- `reader` is the `visits` reader rule for this journey: a step with 5 or more `secs`, 2 or
  more paths, or a click exit (a journey keeps only its last click). `false` is a glance, which
  the page labels and hides by default.

```json
{ "rows": [ { "started": "2026-10-15T14:05:12Z", "source": { "kind": "external", "host": "google.com" }, "device": { "browser": "Chrome", "version": "155", "os": "macOS", "viewport": [1544, 1256], "tz": "America/New_York", "theme": "dark", "touch": false, "lang": "en-US" }, "steps": [ { "path": "/", "title": "Cyrus Sarkosh", "at": 0, "left": 41, "secs": 41, "depth": 70, "read": null, "nav": "navigate", "lcp": 216, "cls": 0, "inp": null } ], "exit": { "kind": "click", "event": "out-github", "url": "https://github.com/csarkosh", "host": "github.com" }, "engaged": 41, "stitched": 0, "suspect": false, "reader": true } ] }
```

A visit's steps are capped at 40. Stitching only sees the visits returned (the range's 50
newest), so a visit whose first half falls before the range, or past the 50, shows as an
unstitched journey from "This site". `suspect` is a UTC clock with no engaged second on any
page, the mark of a headless browser.

### `audience`

```json
{ "countries": [ { "name": "US", "visitors": 121 } ], "sizes": [], "browsers": [], "systems": [], "languages": [], "themes": [], "viewports": [], "touch": [], "timezones": [], "networks": [ { "name": "Comcast Cable Communications, LLC", "asn": 7922, "visitors": 38 } ], "netkinds": [ { "name": "isp", "visitors": 160 } ], "connections": [ { "name": "4g", "visitors": 101 } ], "rtts": [ { "name": "under 100 ms", "visitors": 64 } ] }
```

Thirteen lists of `{ name, visitors }`, most visited first. *(2026-11-21, lib-visits v0.7.0)* `networks` is the network owner by name with its AS number as `asn`; `netkinds` is `isp` (an ISP or a company), `cloud`, `vpn`, `relay` or `tor`; `connections` is Chromium's effective connection type (`4g`, `3g`, `2g`, `slow-2g`) and `rtts` its round trip, bucketed as `under 100 ms`, `100 to 299 ms`, `300 to 999 ms` and `1 s and up`, both from Chromium browsers only. `themes` is the visitor's colour scheme, `viewports` is bucketed as `under 400`, `400 to 799`, `800 to 1199` and `1200 and up`, `touch` is `touch` or `pointer`, and `timezones` are IANA names. Each is `null` with
`notConfigured.visits`.

### `search`

```json
{
  "lag": "Search Console runs 2 to 3 days behind",
  "from": "2026-10-03",
  "to": "2026-10-09",
  "perDay": [ { "day": "2026-10-03", "clicks": 3, "impressions": 112, "ctr": 0.027, "position": 19.2 } ],
  "totals": { "clicks": 31, "impressions": 949, "ctr": 0.033, "position": 18.4 },
  "previous": { "clicks": 24, "impressions": 812 },
  "queries": [ { "query": "babylon material plugin", "clicks": 6, "impressions": 41, "ctr": 0.146, "position": 4.2 } ],
  "pages": [ { "page": "https://csarko.sh/", "clicks": 9, "impressions": 210 } ],
  "indexed": { "indexed": 6, "total": 16, "missing": [ "https://csarko.sh/research/ai-short-film-generation" ] },
  "sitemap": { "lastDownloaded": "2026-10-10T07:12:00Z", "errors": 0, "warnings": 0 }
}
```

The range is `days` whole Search Console days (Google's dates, in Pacific Time whatever the
page's `tz`) ending on `to`, the last day Google has finished
counting (the day before Search Console's first incomplete day, usually two or three days
back), not today; `previous` is the equal range before `from`. So `days=1` is that one
finished day. `ctr` is a ratio in [0, 1]. `position` is `null` on a day, or in `totals`, with no
impressions. Everything but `lag` is `null` with `notConfigured.search = "GSC_SA_KEY"`;
`indexed` alone can be `null` with `notConfigured.indexed` or `.sitemap`, and `sitemap`
with `notConfigured.sitemapState`. `sitemap.lastDownloaded` is `null` until Google has
fetched the feed.

### `reach`

```json
{
  "github": [ { "repo": "csarkosh/game-dayhike", "stars": 12, "forks": 1, "watchers": 12, "traffic": { "views": 184, "uniques": 61, "clones": 7, "referrers": [ { "referrer": "csarko.sh", "count": 44, "uniques": 19 } ] } } ],
  "hn": { "mentions": 1, "items": [ { "title": "Rock on steep terrain: shape it, cover it, or skin it", "url": "https://news.ycombinator.com/item?id=45000001", "points": 6, "at": "2026-10-09T15:42:00Z", "kind": "story" } ] },
  "substack": { "series": [ { "at": "2026-10-05T10:00:00Z", "value": 47 } ] }
}
```

- The YouTube channel is the Film page's `channel` (2026-11-16), no longer a part of `reach`.
- `github` lists every public, non-fork repository of the account (`GITHUB_OWNER`,
  found by listing it, so a private one can never appear); it is `null` with
  `notConfigured.github = "GITHUB_OWNER"`. Stars come without a token;
  `traffic` is `null` on every repo with `notConfigured.githubTraffic = "GITHUB_TOKEN"`
  while the stars are still present. Traffic is GitHub's last 14 days.
- `hn` needs no credential; `items[].kind` is `story` or `comment`.
- `substack.series` is the hand-entered subscriber count, oldest first, `[]` until the
  first entry; never `null`.

### `health`

```json
{
  "up": true, "status": 200, "ttfbMs": 212, "certDaysLeft": 61,
  "lighthousePerformance": 99, "lighthouseAt": "2026-10-12T10:00:00Z",
  "lastDeployAt": "2026-10-11T22:14:00Z",
  "notFound": [ { "path": "/docs/old-slug", "visitors": 4 } ],
  "sitemapFetchedAt": "2026-10-10T07:12:00Z",
  "indexed": { "indexed": 6, "total": 16 },
  "overall": { "status": "warning", "note": "10 of 16 pages not yet indexed" }
}
```

`days` is ignored: 404s are the last 7 days. `status`, `ttfbMs` and `certDaysLeft` are
`null` when the check could not run (`up` is then `false` or `null`).
`lighthousePerformance`/`lighthouseAt` are `null` with `notConfigured.lighthouse =
"PSI_KEY"` or before the first snapshot; `lastDeployAt` with `notConfigured.hosting`;
`notFound` with `notConfigured.visits` or `.sitemap`; `indexed` with
`notConfigured.indexed`; `sitemapFetchedAt` with `notConfigured.sitemapState`.
`overall` is always present (an unknown check does not degrade the status; the note
says what is unknown).

## `POST <api>/admin/manual/substack` (csarko.sh)

Body `{ "value": 47 }` (a non-negative integer). Answer `{ "ok": true, "at": "2026-10-12T13:05:00Z" }`.
Appends `{ at, value }` to the `substack` series that `reach` returns; the page then
reloads the Reach card. `substack` is the only key.

## Film: `GET <api>/film/admin/kpis` and `/film/admin/query/<name>?days=1|7|30|90&tz=<zone>`

*(Cyrus, 2026-11-16: the films' metrics on their own top-level page and index card, `/film/`,
after csarko.sh's, rather than as a card on the site's page.)* The csarko-admin service serves the
Film page under the prefix `/film`, so `apps.json` names `<service>/film` as its `api` and the
shell's two routes hold. Same auth, CORS, rate limit and saved answers as csarko.sh's (`film/...`
ids); csarko.sh's own source answers, and the snapshot's `films` and `youtube` parts feed it. There
is no snapshot or manual route under the prefix, and `/admin/query/films` is gone from csarko.sh's.

### `kpis`

```json
{
  "app": "film", "at": "2026-11-16T13:05:00Z",
  "kpis": [
    { "key": "views", "label": "Film views, 7 days", "value": 1383, "prev": 1044, "unit": "", "trend": [ 120, 180, "…12" ] },
    { "key": "engaged", "label": "Engaged views, 7 days", "value": 857, "prev": 640, "unit": "", "trend": [ "…12" ] },
    { "key": "watch", "label": "Watch time, 7 days", "value": 955, "prev": 700, "unit": "min", "trend": [ "…12" ] },
    { "key": "subscribers", "label": "Subscribers", "value": 41, "prev": 38, "unit": "", "trend": [ "…12" ] }
  ],
  "health": { "status": "good", "note": "YouTube Analytics through 2026-11-13" }
}
```

- The first three are every film's (`films.json`, not the other uploads) totals over the `films`
  query's 7 days against the 7 before, watch time in whole minutes; each trend is twelve weekly sums
  of the films' daily rows, the last week ending on YouTube's last finished day. Without the consent
  they are `null` with `notConfigured.<key> = "YOUTUBE_OAUTH"`, and `health` is a warning.
- `subscribers` is the channel now (`YOUTUBE_KEY`, else `null` with `notConfigured.subscribers`),
  `prev` the snapshot a week back, the trend the snapshots' `youtube.subscribers` a week apart.
- `health` is a warning naming the failure while the films part is the last good one.

### `channel`

```json
{ "youtube": { "subscribers": 41, "views": 2184, "videos": 2, "videosList": [ { "id": "C1XsDuJE4MQ", "title": "The Last Trail", "views": 1890, "likes": 52 } ], "prev": { "subscribers": 38, "views": 2051 } } }
```

- `youtube` is `null` with `notConfigured.youtube = "YOUTUBE_KEY"`; `youtube.prev` is the snapshot a
  week back, `null` until there is one. `days` is accepted and ignored: the channel is as it is now.

### `films`

*(2026-11-01, YouTube Analytics; plan `docs/superpowers/plans/2026-11-01-youtube-analytics.md`.)*

```json
{
  "days": 7, "from": "2026-11-02", "to": "2026-11-08",
  "at": "2026-11-10T06:04:00Z",
  "lag": "YouTube Analytics runs 2 to 3 days behind",
  "films": [ {
    "slug": "the-last-trail", "title": "The Last Trail", "videoId": "C1XsDuJE4MQ", "published": "2026-10-29", "runtime": "0:56",
    "totals": { "views": 1312, "engagedViews": 813, "estimatedMinutesWatched": 940, "averageViewDuration": 43, "averageViewPercentage": 76.8, "subscribersGained": 9, "likes": 61, "shares": 7, "comments": 4 },
    "prev": { "views": 980, "engagedViews": 608, "estimatedMinutesWatched": 670, "averageViewDuration": 41, "averageViewPercentage": 73.5, "subscribersGained": 6, "likes": 44, "shares": 5, "comments": 3 },
    "daily": [ { "day": "2026-11-02", "views": 310, "engagedViews": 192, "estimatedMinutesWatched": 222, "averageViewDuration": 43, "averageViewPercentage": 75.6, "subscribersGained": 3, "likes": 14, "shares": 2, "comments": 1 } ],
    "retention": [ { "ratio": 0.01, "watch": 0.965, "relative": 0.678 } ],
    "sources": [ { "source": "SHORTS", "views": 1004, "engaged": 562, "minutes": 721 }, { "source": "EXT_URL", "views": 141, "engaged": 121, "minutes": 104 } ],
    "external": [ { "url": "https://www.reddit.com/r/horror/comments/1okq2xa/the_last_trail_a_56_second_horror_short/", "views": 74, "engaged": 64, "minutes": 56 } ],
    "countries": [ { "country": "ID", "views": 286, "engaged": 92, "minutes": 140 }, { "country": "US", "views": 152, "engaged": 98, "minutes": 118 } ],
    "devices": [ { "device": "MOBILE", "views": 1102, "engaged": 639, "minutes": 770 }, { "device": "DESKTOP", "views": 109, "engaged": 92, "minutes": 92 } ],
    "demographics": [ { "age": "age18-24", "gender": "male", "percent": 28.6 }, { "age": "age25-34", "gender": "female", "percent": 9.8 } ]
  } ],
  "others": [ { "videoId": "pQ7sTrAiLr0", "title": "The Last Trail, a ten second teaser", "totals": { "views": 38 }, "prev": { "views": 52 } } ]
}
```

The channel owner's numbers per film, from the YouTube Analytics API with the owner's consent.
**Read from the daily snapshot** (its `films` part), so a page load makes no YouTube call; the
query makes the reports itself only before the first snapshot holds the part (at most once an
hour). `at` is when the numbers were made: the snapshot's time, or now for a live answer.

- `days` is 7, 30 or 90. There is no day view (the data runs behind), so `days=1` answers 7 and
  says so in `days`. The range is `days` whole YouTube days (Pacific Time's, whatever the page's
  `tz`) ending on `to`, three days before the snapshot's day (YouTube is complete about three days
  back; the API had not filled a day 38 hours after it ended); `prev` is the equal range before `from`.
- `films` is the list in `admin/api/src/films.json` (from `docs/films/*.md`, newest first).
  `totals` and `prev` carry the API's metric names: `estimatedMinutesWatched` in minutes,
  `averageViewDuration` in seconds, `averageViewPercentage` a percentage of the runtime (a Short
  that loops passes 100). A film with no views in the range has every metric 0. `engagedViews`
  *(2026-11-03)* is the views that played past a Short's first seconds (Studio's "Engaged views",
  the Shorts view count before YouTube's 2025 change); `views` counts every start and replay, so
  `views - engagedViews` is the swipes and the loops. A snapshot made before 2026-11-03 has no
  `engagedViews` anywhere, and the page shows a dash rather than 0.
- `daily` is the range's days, every day present (a day without views is zeros).
- `retention` is 100 points over the film's life, not the range: `ratio` the elapsed share of the
  runtime (0.01 to 1, a hundredth each), `watch` the API's `audienceWatchRatio` (the share of views
  still watching; past 1 where people rewatched that moment) and `relative` its
  `relativeRetentionPerformance` (0 to 1 against videos of a similar length, 0.5 the median, or
  `null`). `runtime` (m:ss, from the film's page) lets the page label the steps in seconds.
- `sources` is views, engaged views (`engaged`) and watch time (`minutes`) by YouTube's `insightTrafficSourceType` (`SHORTS`,
  `YT_SEARCH`, `EXT_URL`, `RELATED_VIDEO`, `SUBSCRIBER`...), most views first. `external` is
  External's detail (`insightTrafficSourceDetail`), the same three numbers, at most 25 entries, most views first: each a
  full URL or a bare host, as YouTube reports it; a Reddit post appears by its URL, and the page
  groups every reddit.com host as one site.
- `countries` and `devices` *(2026-11-12)* are the same three numbers by viewer country (`country`,
  ISO 3166-1 alpha-2) and by device (`device`, the API's `deviceType`: `MOBILE`, `DESKTOP`,
  `TABLET`, `TV`...), most views first. `engaged / views` per row is how much of that group stayed
  past the first seconds, which is where groups differ. `demographics` is the signed-in viewers'
  shares by `age` (`age13-17` ... `age65-`) and `gender` (`female`, `male`, `user_specified`), in
  percent, youngest first: the API's demographics report has `viewerPercentage` and nothing else, so
  no group's views or watch time; an empty list where YouTube withholds it for too few viewers.
- `retention`, `sources`, `external`, `countries`, `devices` and `demographics` are `null` on a film
  whose report failed, with the film's own `errors: { <that report>: "<message>" }`; the rest of the
  film stands. A snapshot made before 2026-11-12 has no `countries`, `devices` or `demographics`
  (`null`), and the page says the next daily snapshot reads them.
- `others` is every other upload on the channel, never dropped: each with `totals` and `prev`
  (the same metrics as a film's) and its `title` from the Data API, or `null` without
  `YOUTUBE_KEY`. Most views over 90 days first.
- Everything but `days` and `lag` is `null` with `notConfigured.films = "YOUTUBE_OAUTH"`. A
  snapshot whose films step failed keeps the last good numbers: the answer is that part, its own
  `at`, and `errors.films` with the failure (`"YouTube consent expired or was revoked: run
  admin/tools/youtube-consent.mjs"` when the refresh token is refused). With no good part to keep,
  `films` is `null` with `errors.films`.

## Arkos IDE: `GET <api>/arkos/admin/kpis` and `/arkos/admin/query/<name>?days=1|7|30|90&who=users|me|all`

The csarko-admin service serves Arkos under the prefix `/arkos`, so `apps.json` names
`<service>/arkos` as its `api` and the shell's two routes hold. Same auth, CORS, rate limit,
cache and conventions as the csarko.sh routes. Every query reads `csarko_visits._AllLogs`
rows with `json_payload.app = 'arkos'`, of three kinds told apart by `json_payload.k`:
`check` (one per Mac per day, no consent), `session` (opt-in usage reports) and `crash`.
Design: `docs/superpowers/specs/2026-10-17-arkos-admin-dashboard-design.md`. Ranges:
`installs` and `kpis` count whole UTC days ending today (the `rd` count needs whole days), so
`installs?days=1` is today so far against yesterday; `journey`, `sessions` and `crashes` use
the csarko.sh rolling window (the last `days`×24 hours ending at the next hour), so their
`days=1` is the last 24 hours. A KPI's sessions and the journey's can therefore differ by a
partial day. Every query answers `null` parts with `notConfigured.visits = "VISITS_DATASET"`
when the dataset is not set. Sample files: `admin/public/sample/ide-arkos/<name>.json`
(`days=7`), and `sample/kpis.json` under `"ide-arkos"`.

**Whose rows** *(Cyrus, 2026-10-17: he dogfoods Arkos, and his use is kept apart from users')*:
every query takes `who`, `users` (the default: everyone but Cyrus), `me` (his own Macs) or `all`,
and echoes it as `who`; anything else is `400` `"who must be users, me or all"`. A row is his
when its `ch` is `dogfood` (a release on a Mac holding `~/.config/arkos/dogfood`) or the
collector marked it `s.own` (sent from one of its `--ignore-ips` addresses, lib-visits v0.4.0).
`kpis`, the index card, counts users only. The Arkos page opens on `all` *(Cyrus, 2026-10-19)*;
`?who=users` or `?who=me` opens it on one. The sample files ignore `who`.

### `kpis`

The index card, the shape of every app's: `app: "ide-arkos"`, four KPIs, each `value`,
`prev` (the 7 days before) and a 12-week `trend` computed from the rows (not snapshots):

| key | label | value |
|---|---|---|
| `active` | Active Macs, 7 days | distinct Macs that checked in, counted by `rd` (below) |
| `new` | New installs, 7 days | checks with `rd = -1` |
| `sessions` | Sessions, 7 days | session reports received |
| `crashfree` | Crash-free sessions, 7 days | `unit: "%"`, sessions whose `end` is not `lost`, of all, 0 to 100 with one decimal; `null` with no sessions |

`health`: `critical` when a crash report arrived in the last 24 hours for the newest
version seen (the highest version among the last 7 days' Arkos rows), `warning` when
crash-free sessions are under 98% over 7 days, else `good`; the note says which (`"No
crashes in 7 days"`, `"2 crashes on 0.5.1 in the last 24 hours"`, `"Crash-free sessions 97.9%
over 7 days, under 98%"`). `value` is the 7 days ending today and `prev` the 7 before; a week
with no sessions is 0 in the `crashfree` trend while `value` stays `null`.

**Distinct Macs from `rd`.** A Mac sends at most one check a day through the collector,
and `rd` is the days since its previous check (`-1` the first time). In a window of UTC
days `0..n-1`, a check on day `i` is that Mac's first in the window exactly when
`rd = -1` or `rd > i`; counting those rows counts distinct Macs, no id stored.

### `installs` (no consent)

```json
{
  "days": 7, "from": "2026-10-11", "to": "2026-10-17",
  "current": { "active": 41, "new": 6, "back": 3, "checks": 180,
    "perDay": [ { "day": "2026-10-11", "active": 26, "new": 1, "back": 0 } ] },
  "previous": { "active": 37, "new": 4, "back": 2, "checks": 160,
    "perDay": [ { "day": "2026-10-04", "active": 24, "new": 0, "back": 1 } ] },
  "rhythm": [ { "name": "new", "checks": 6 }, { "name": "1", "checks": 140 }, { "name": "2-6", "checks": 28 }, { "name": "7+", "checks": 6 } ],
  "versions": [ { "name": "0.5.1", "macs": 33 }, { "name": "0.5.0", "macs": 8 } ],
  "macos": [ { "name": "15", "macs": 30 }, { "name": "14", "macs": 11 } ],
  "arch": [ { "name": "arm64", "macs": 39 }, { "name": "x86_64", "macs": 2 } ]
}
```

`active` is distinct Macs over the range (the `rd` count); `perDay[].active` is that day's
checks (one per Mac). `new` is `rd = -1`, `back` is `rd >= 7` (back after a week or more).
`perDay` has one entry per UTC day, zeros included, oldest first, the same length in both
ranges. `rhythm` buckets the range's checks by `rd`: how often Macs come back.
`versions`, `macos` and `arch` count each distinct Mac once, by its first check in the range,
largest first.

### `journey` (opt-in session reports: the journey map)

The aggregate over the range's session reports, capped at the 5,000 newest (`capped: true`
when the cap was hit). Each report's `ev` becomes **steps** (the step table in the design
spec, section 3): a label, a `group` and an optional detail. Restored tabs in the launch's
first 5 seconds fold into the launch; consecutive identical steps collapse.

```json
{
  "days": 7, "sessions": 120, "firstSessions": 18, "previous": { "sessions": 98 }, "capped": false,
  "paths": {
    "columns": [
      [ { "id": "0:Launched", "label": "Launched", "group": "launch", "sessions": 120 } ],
      [ { "id": "1:Terminal tab", "label": "Terminal tab", "group": "tab", "sessions": 70 },
        { "id": "1:Claude resumed", "label": "Claude resumed", "group": "agent", "sessions": 22 },
        { "id": "1:Other", "label": "Other", "group": "other", "sessions": 20 },
        { "id": "1:Ended", "label": "Ended", "group": "end", "sessions": 8, "ends": { "quit": 6, "lost": 1, "unknown": 1 } } ]
    ],
    "links": [ { "from": "0:Launched", "to": "1:Terminal tab", "sessions": 70 } ],
    "first": { "columns": [], "links": [] }
  },
  "milestones": [
    { "key": "launch", "label": "Launched", "sessions": 120, "first": 18, "medianSecs": 0, "firstMedianSecs": 0 },
    { "key": "tab", "label": "Opened a tab", "sessions": 110, "first": 15, "medianSecs": 4, "firstMedianSecs": 21 },
    { "key": "agent", "label": "Started an agent", "sessions": 96, "first": 11, "medianSecs": 9, "firstMedianSecs": 64 },
    { "key": "waiting", "label": "An agent asked for input", "sessions": 80, "first": 8, "medianSecs": 140, "firstMedianSecs": 210 },
    { "key": "file", "label": "Opened a file", "sessions": 52, "first": 6, "medianSecs": 300, "firstMedianSecs": 420 },
    { "key": "panes", "label": "Worked in two panes", "sessions": 40, "first": 3, "medianSecs": 260, "firstMedianSecs": 600 },
    { "key": "browser", "label": "Used the browser pane", "sessions": 12, "first": 1, "medianSecs": 900, "firstMedianSecs": null }
  ],
  "next": [
    { "label": "Terminal tab", "group": "tab", "sessions": 104, "to": [ { "label": "Claude started", "group": "agent", "sessions": 61 }, { "label": "Ended", "group": "end", "sessions": 9 } ] }
  ],
  "features": {
    "opened": [ { "name": "terminal", "how": "key", "sessions": 60, "count": 140 } ],
    "palette": [ { "name": "split", "sessions": 31, "count": 58 } ],
    "md": [ { "name": "mermaid", "sessions": 12, "count": 12 } ],
    "views": [ { "name": "markdown", "mode": "rendered", "sessions": 40, "count": 96 } ],
    "settings": [ { "name": "theme.dark", "sessions": 4, "count": 5 } ],
    "help": [ { "name": "keybindings", "sessions": 6, "count": 7 } ],
    "agents": [ { "name": "claude", "how": "resume", "sessions": 70, "count": 160 } ]
  },
  "focus": [ { "name": "terminal", "secs": 310000, "sessions": 118 } ],
  "lengths": [ { "name": "<1m", "sessions": 8 }, { "name": "1-10m", "sessions": 20 }, { "name": "10-60m", "sessions": 41 }, { "name": "1-4h", "sessions": 39 }, { "name": "4h+", "sessions": 12 } ],
  "ends": { "quit": 100, "lost": 3, "unknown": 17 },
  "errorEvents": [ { "name": "session_lost", "sessions": 2, "count": 3 } ],
  "notices": [ { "name": "update_ready", "sessions": 30, "count": 30 } ],
  "dropped": 0, "rejected": 1,
  "rhythm": [ { "name": "first", "sessions": 18 }, { "name": "same day", "sessions": 60 }, { "name": "1", "sessions": 25 }, { "name": "2-6", "sessions": 12 }, { "name": "7+", "sessions": 5 } ],
  "cohorts": [ { "week": "2026-09-24", "weeks": [ 12, 9, 7 ] } ]
}
```

- Steps: a report with no launch (a window that reconnected, or usage reports turned on mid-run)
  starts with a `Continued` step (group `launch`), so column 0 can hold `Launched` and
  `Continued`; the `launch` milestone counts real launches only. `view` events in the launch's
  first 5 seconds (restored tabs showing their files) are dropped with the restores. Ids read
  with spaces: `Palette: new terminal`, `Error: session lost`.
- `errorEvents` is the `error` events by kind (named so to keep clear of the `errors` map of
  failed parts).
- `paths`: the first `PATH_DEPTH = 5` steps after the launch, so six columns (column 0 is
  the launch). Other and Ended are left out of a column where they have no sessions; Ended's
  `ends` always has all three keys. Each column keeps its 6 most common labels plus `Other` and `Ended` (a session
  with fewer steps ends there, `ends` counting its `end`); a session that ended is in no later
  column. `links` join consecutive columns by node `id` (`<column>:<label>`). `first` is the
  same over first sessions (`rd = -1`) alone.
- `milestones` in this order: the sessions (and first sessions) reaching each at any time,
  and the median seconds from the start to the first time (`null` when none did). `panes` is a
  `palette` `split`, or a second `pane_open` that is not a restore while the first is open.
- `next`: the 8 most common labels (by sessions that had them), each with its 5 most common
  next steps (the label after it in the same session, `Ended` at the end), counting sessions.
- `features`: sessions that used each and how many times, largest first. `opened` is
  `pane_open` by `kind` and `how` (restores left out); `agents` is `agent_launch`.
- `focus`: the reports' `focus` summed per surface; `sessions` is how many had any.
- `rhythm`: by the session's `rd` (days since the previous session from that copy; `0` is
  "same day"). `cohorts`: by `iw` (the install week: days since 1970 rounded down to a
  multiple of 7, so each starts on a Thursday, shown as that date) and weeks since it (the
  report's day, bucketed the same way, minus `iw`, over 7), the 8 newest install weeks oldest
  first, each zero-filled to the week under way; a week that ended before the range began was
  not measured and is `null`, sessions each,
  newest 8 cohorts.
- `null` parts and `notConfigured.visits` when the dataset is not set.

### `sessions` (the newest session reports in full)

```json
{ "rows": [ {
  "received": "2026-10-17T14:05:12Z", "ver": "0.5.1", "osv": 15, "arch": "arm64",
  "len": 5400, "end": "quit", "rd": 1, "iw": "2026-10-08",
  "focus": { "terminal": 3100, "viewer": 900 },
  "steps": [ { "t": 0, "label": "Launched", "group": "launch", "detail": "normal, 3 tabs restored" },
             { "t": 12, "label": "Claude resumed", "group": "agent", "detail": null } ],
  "dropped": 0, "rejected": 0
} ] }
```

The 50 newest in the range, newest first. `received` is the row's time (the report is sent
after the run ends, so the run started about `len` seconds before). `steps` as in `journey`,
consecutive duplicates kept with a count in `detail` (`"x3"`).

### `crashes`

```json
{
  "total": 4, "previous": 2, "sessions": 120, "lost": 3,
  "byVersion": [ { "ver": "0.5.1", "crashes": 2, "sessions": 80, "lost": 1 } ],
  "groups": [ { "key": "other:b5bb9d80", "pk": "other", "mh": "b5bb9d8014a0…", "file": "/src/crates/arkos/src/md_view.rs", "line": 812,
    "versions": ["0.5.1"], "count": 2, "first": "2026-10-15T10:00:00Z", "last": "2026-10-17T09:12:00Z", "up": { "<10m": 2 },
    "frames": [ [0, 1843200] ], "image": ["arkos", "6c3f0e2a…", 48234496], "commit": "4f2a9c1" } ]
}
```

`groups` by `pk` (and `mh` for `other`), largest first, with the newest report's frames,
image and commit so the offsets can be symbolicated (`atos`). `lost` is session reports
whose `end` is `lost` (crashes not reported, force quits included). `byVersion` joins
crash reports and sessions by `ver`.

## Games: `GET <api>/games/admin/kpis`, `/games/admin/query/people?days=1|7|30|90&tz=<zone>` and `POST /games/admin/manual/mark`

Every game on one page (2026-12-30), served by `csarko-admin` under `/games` with the same
sign-in, CORS and rate limit as every route. It reads the games' own telemetry, a log of
another project (`GAMES_LOG` = `<project>.<dataset>`, read-only), through one query,
`admin/api/queries/games-visits.sql`: a row a page load over the last 98 days, one job cached
five minutes. Both GETs are saved answers, and a mark deletes them all; an answer whose read a
mark crossed, in the same instance, is not saved.

- **A page load is out** when any of its rows: has `build` `verify`, or `verify`, `preview` or
  `wd` true; has `tester` true and no row has `owner` true; names a SwiftShader GPU; has a
  robot's user agent (headlesschrome, bot, crawler, spider, webindex, lighthouse; the phone
  maker Cubot's name does not count as `bot`); is a `cmd` row (a stills shoot); or has a
  referrer on `localhost` or `127.0.0.1`.
- **Its game** is the first segment of the first path it sent; with no path at all but a `page`
  row, `dayhike` (rows before 2026-12-09 carried none); with neither, it is out.
- **A person** is one browser in one game: the visitor id, or the page load's own id when it
  has none, and that is the person's `id`. Each game gives a browser its own visitor id, so an
  `id` belongs to one game: a computer that played two games is two people, and nothing in the
  log joins them.
- **Kind:** `played` (a match started, some minutes of play, a finish, a death or a
  checkpoint), else `stopped` (turned away: the browser or graphics card could not run it),
  else `looked`.
- **Minutes** are the 30-second beats, raised for a started match to its length, by at most one
  minute. A beat whose `fps` is 0 (nothing drawn: the tab is hidden) counts neither as play time
  nor in the median of pictures a second.
- **A finish**, by game: Day Hike sends `result` `won`, the Ascent a `win` event, Down Below
  `outcome` `escaped`. Port Ashford has no ending. The live build of The Red Hunt sends no
  finish, checkpoint or death, so it has `ending: false`; its earlier prototype sent `victory`
  and `checkpoint`, and such a row still reads "Finished it" or "Reached checkpoint N".
- **A headline** says how far: Down Below's `phase` `descent` is sent as every run starts, so
  "Went down the shaft" takes `p` over 0.1 (or `stealth`), and The Ascent's "Left the dock" `p`
  over 0.05.

### Who counts as you

`own` is `null` for a player, else why the page puts the person under You. The first that holds:

1. marked "not" (`Not me`): `null`, whatever else says;
2. `owner`: the `id` has a page load the game marked as the owner's;
3. `marked`: marked "me" (`That's me`);
4. `test`: a data-centre graphics card (Tesla, GRID or vGPU);
5. `like`: it shares its place (country, region and city, all known) with an `owner` or `marked`
   person, and either its browser told no system or their system and graphics are the same. A
   `like` person never makes another one `like`.

A mark names one `id`, so one browser in one game. The same computer in another game follows
only through `like`, when its place and system match.

It is decided over all 98 days, whatever range is asked for. Marks are one Firestore document,
`gamesMarks/browsers` (at most 5,000, the oldest dropped past that), which no browser reads.

### `GET <api>/games/admin/kpis`

The index card (the shape above), players only, the last 7 days against the 7 before, each
with a trend of twelve 7-day windows ending now:

| key | label | |
|---|---|---|
| `people` | People, 7 days | |
| `played` | Played, 7 days | |
| `minutes` | Typical play, 7 days | the median of those who played, whole minutes, `unit` `"min"`, 0 when nobody did |
| `stopped` | Couldn't start, 7 days | `good: "down"` |

`health` is `warning` when a fifth or more of the week's people couldn't start, or a visit with
play met an error, and `note` says which. Without `GAMES_LOG` the values are `null` with
`notConfigured`; a failed read is `errors.games`.

### `GET <api>/games/admin/query/people?days=1|7|30|90&tz=<zone>`

The people of the page loads of the last `days` times 24 hours, newest first, at most 3,000
(`total` is the real number, `capped` true when cut). `games` lists the five in the page's
order, then any other the rows name; `page` is a game's own deeper page.

```json
{
  "app": "games",
  "at": "2026-12-30T13:05:00.000Z",
  "days": 30,
  "games": [ { "id": "dayhike", "name": "Day Hike", "short": "Day Hike", "ending": true, "page": "/game-dayhike/" } ],
  "people": [
    {
      "id": "pl-05de17", "game": "dayhike", "own": null,
      "place": { "city": "Lumiere-sur-Aube", "region": "Val Clair", "country": "FR", "la": 47, "lo": 3 },
      "os": "Mac", "graphics": "Apple M1",
      "kind": "played", "finished": false, "headline": "Climbed 66% of the way", "why": null,
      "minutes": 16, "deaths": 1, "errors": 1, "fps": 34,
      "first": "2026-12-29T14:17:00.000Z", "last": "2026-12-29T15:45:20.000Z", "count": 2, "days": 1,
      "visits": [ { "at": "2026-12-29T15:29:00.000Z", "kind": "played", "pressed": true, "why": null, "loaded": 15, "minutes": 16, "fps": 34, "deaths": 1, "errors": 1, "finished": false } ]
    }
  ],
  "total": 1,
  "capped": false
}
```

- `place` is the newest known, or `null`; `os` (`Windows`, `Mac`, `Linux`, `iPhone`, `iPad`,
  `iPhone or iPad`, `Android phone`) and `graphics` the newest the browser told, or `null`. A
  phone or tablet is told by its user agent, so mostly also when it left before its graphics were read (an iPad that asks for the
  desktop site then reads as a Mac);
  `iPhone or iPad` is an Apple one whose user agent did not say which.
- `headline` is how far they got, in words. `why` is the reason a `stopped` person was turned
  away (`no-webgpu`, `no-adapter`, `software`, `short`).
- `minutes`, `deaths` and `errors` are sums; `fps` is from the newest visit with two beats or
  more. `count` is all their page loads, `days` the dates of them in `tz`, and `visits` the
  newest 20; `loaded` is seconds to ready.
- Without `GAMES_LOG`: `people` and `total` are `null`, with
  `notConfigured: { "games": "GAMES_LOG" }`. Marks that could not be read: the people still
  come, with `errors: { "marks": "..." }`.

### `POST <api>/games/admin/manual/mark`

`{ "value": { "id": "<person id>", "mark": "me" | "not" | null } }`, `null` taking the mark
away. `id` is 4 to 64 of `A-Za-z0-9_-`; anything else is 400. Answers
`{ "ok": true, "id", "mark", "at" }`. It then deletes every saved answer of this page (all
ranges and zones, and the index card), which hold the old marks; a failed delete is logged
and the mark stands.

## Finance: `GET <api>/finance/admin/kpis`, `/finance/admin/query/<name>?range=month|last|90|13m` and `POST /finance/admin/manual/<key>`

The cloud spend page (`docs/superpowers/specs/2026-10-29-finance-admin-page-design.md`), served
by `csarko-admin` under the prefix `/finance`, as Arkos's is under `/arkos`. Six sources: AWS
Cost Explorer (read once a day by the snapshot job, never on a request: each call costs $0.01),
the GCP billing export in BigQuery (`csarko-sh.billing`, read live; Google backfilled it to
2026-08-01), GitHub's usage endpoint (from the snapshot), **Modal** (the workspace billing
report, per app per day, written into the snapshot by a daily Cloud Run job, since Modal has no
REST billing endpoint), **fal** (its prepaid credit balance read once a day from
`/account/billing`, so a day's spend is the balance's fall and a rise is a credit purchase;
fal's per-model report is enterprise-only), and **Claude Code** (Cyrus, 2026-10-30: "its own
category"). Claude Code runs on a claude.ai subscription, a flat monthly fee the code cannot read,
so the fee is entered on the page (`POST /finance/admin/manual/claude-subscription`) and **is the
spend**: one line a month, category `claudeCode`, project `other`, `where` "subscription", spread
evenly over the month's days in `daily` (`fee / daysInMonth`, so the stack and the tables agree);
a month uses the latest entry at or before its end, so a plan change applies from its month, and
the idle logic ignores it. Beside the fee, the **value**: `tools/claude-usage-sync.py`, run on the
Mac after a day's sessions, sums the local transcripts' tokens per day and per model, prices them
at the first-party API list price and writes `finance.claude` into the day's snapshot (no
transcript text leaves the Mac); that `usd` is what the same tokens would cost as API calls, the
plan's value, never a bill, and is shown as context (`listValue`). Beside the providers, the **film
ledgers**: every paid call the film pipeline makes is priced and written to `<film>/ledger.json`
(`~/Projects/film-generation`, on the external SSD), synced to the bucket `csarko-sh-film-ledgers`;
they attribute cost per film and per model, and carry no dates.

Every amount is US dollars net of credits, a number, rounded to cents; a day is the provider's
own UTC billing day, which the page says. `range` is `month` (the current calendar month),
`last` (the previous one), `90` (the current month and the two before) or `13m` (thirteen
months); `daily`, `idle` and `films` ignore it. A part whose source is missing is `null` with
`notConfigured: { "<part>": "<ENV NAME>" }` (`aws` → `AWS_COST_ROLE_ARN`, `gcp` → `BILLING_DATASET`,
`github` → `GITHUB_TOKEN`, `modal` → `MODAL_TOKEN_ID` (the job's secret; the API reports it from
the snapshot), `fal` → `FAL_ADMIN_KEY`, `claude` → `claude-subscription` (not an environment
variable: the manual series the fee is entered in; no entry means not configured), `ledgers` →
`FILM_LEDGERS_BUCKET`); one that failed is `null` with `errors` (for `claude`, a fee with no sync in
the latest snapshot is `errors.claude = "No usage sync yet: run tools/claude-usage-sync.py"`, with
the fee still counted). The `providers` keys, in this fixed order, are `aws`, `gcp`, `github`,
`modal`, `fal`, `claude` (labels AWS, Google Cloud, GitHub, Modal, fal, Claude Code). The
categories and their fixed order are `compute`, `serverless`, `hosting`, `loadBalancing`,
`storage`, `ai`, `dns`, `domains`, `claudeCode`, `ci`, `tax`, `other`
(`admin/api/src/finance/categories.mjs`; each is `idle`, `activity` or `fixed`): a Modal app is
`compute` (its `where` the app name), fal is `ai`, the Claude Code subscription is `claudeCode`
(label "Claude Code", `fixed`). **There is no spend goal** (Cyrus, 2026-10-30:
the films drive the cost on purpose); the idle run-rate is reported as a fact, not judged.

**The views** *(2026-11-11)*. `POST /finance/admin/refresh` (the admin token, or the scheduler's
OIDC token, as on `/admin/snapshot`; Cloud Scheduler `csarko-admin-finance-views` calls it at ten
past every hour) runs every query below for every range and writes one Firestore document a range,
`financeViews/<range>` (`month`, `last`, `90`, `13m`): `{ at: "<ISO time>", <query>: "<the
answer, as JSON text>" }`, the rangeless `idle`, `daily`, `films` and `sources` in all four, about
23 KB each. It answers `{ at, bytes: { <range>: n } }`. The page reads its range's document over
Firestore's REST API with the reader's ID token (`apps.json` `views`; the rules let the allowlist
`get` that collection and nothing else, `_infra/modules/gcp-admin-api`), and asks the route below
for any answer the document lacks, or for all of them when it is refused, missing or more than
75 minutes old. A query that throws during a refresh is left out of the views; a fee entered with
`POST /finance/admin/manual/claude-subscription` rewrites them before it answers. The refresh reads
Cost Explorer and fal from the snapshot like every query, so it calls neither.

Projects, the second axis (`projects` query): every line is also one of `films` (Vertex AI in
`fps-csarko`, Modal apps named `cinema-*`, every fal line), `dayhike` (everything else in
`fps-csarko`, every AWS line but the domains and the `csarko.sh` zone, Modal apps named
`dayhike-*`, GitHub lines on `game-dayhike`), `site` (project `csarko-sh`, the `csarko.sh` domain
and zone, GitHub lines on `csarko.sh`) or `other` (the Claude Code subscription, which serves
every project; `admin/api/src/finance/projects.mjs`).

### `kpis`

The index card: `monthToDate`, `idleRunRate` (`good: "down"`), `last30`, `forecast`; trends
from the daily snapshots; health `good` when every configured source answered in the latest
snapshot, `warning` when one failed or a day of the last 7 is over three times its trailing
median with no compute or AI line to explain it, `critical` when such a day is over $100.

### `summary`

```json
{
  "at": "2026-10-29T23:10:00Z", "month": "2026-10",
  "total": { "mtd": 244.13, "forecast": 260.4, "lastMonth": 136.9, "idleRunRate": 1.05 },
  "providers": [
    { "provider": "aws", "label": "AWS", "mtd": 31.63, "forecast": 33.1, "lastMonth": 88.93, "lastDay": "2026-10-29" },
    { "provider": "gcp", "label": "Google Cloud", "mtd": 108.93, "forecast": 118.1, "lastMonth": 19.62, "lastDay": "2026-10-28" },
    { "provider": "github", "label": "GitHub", "mtd": 0, "forecast": 0, "lastMonth": 0, "lastDay": "2026-10-29", "gross": 73.48 },
    { "provider": "modal", "label": "Modal", "mtd": 49.94, "forecast": 49.94, "lastMonth": 43.49, "lastDay": "2026-10-24", "gross": 79.94, "credits": 30 },
    { "provider": "fal", "label": "fal", "mtd": 53.63, "forecast": 55.2, "lastMonth": 0.72, "lastDay": "2026-10-29", "balance": 46.37 },
    { "provider": "claude", "label": "Claude Code", "mtd": 200, "forecast": 200, "lastMonth": 200, "lastDay": "2026-10-30", "listValue": 10450.68, "messages": 62534 }
  ]
}
```

With `range=last` the month is the previous one and `forecast` is `null`. A provider's `mtd`
is `null` when it is not configured; `total.*` sums what is there. `github.gross` is what the
month would cost on private repositories; `modal.gross` is the usage before the plan's
included credits (`credits`, $30 a month on Starter) and `mtd` is what is charged (each Modal
line, in every query, carries its share of the month's net, so the apps, days, categories and
projects add up to `mtd`; `activity.modalGpu` alone shows the usage); `fal.balance`
is the prepaid credit left, and a fal month's `mtd` is the balance's fall over the month (a
purchase is not spend). fal's `lastDay` is the day before the latest reading: the fall between
two readings is the earlier day's spend. `forecast` for Modal is its net to date, for fal its
run-rate over the days with a reading; like GitHub's, both count only beside AWS's or GCP's.
Claude Code's `mtd`, `forecast` and `lastMonth` are the month's subscription fee (the fee the
latest entry at or before each month's end names; `lastMonth` 0 for a month before the first
entry), its `forecast` counting beside a real one like GitHub's; `lastDay` is the sync's last
transcript day, `listValue` the month's usd summed over the sync's monthly rows and `messages`
the month's messages, all three `null` when no sync has been read.

### `categories`

```json
{
  "months": ["2026-08", "2026-09", "2026-10"],
  "categories": [
    { "key": "compute", "label": "Compute", "kind": "activity", "byMonth": [0, 7.7, 26.48] },
    { "key": "hosting", "label": "Hosting and bandwidth", "kind": "activity", "byMonth": [0.06, 0.93, 18.92] }
  ],
  "partial": ["2026-08", "2026-09"],
  "other": [ { "provider": "gcp", "line": "Some new SKU", "amount": 0.4 } ]
}
```

One entry a category, every category present, `byMonth` aligned with `months` (0 where nothing
billed, never null). `partial` lists the months in the range that have AWS and GitHub only (the
GCP export has no days before 2026-10-29). `other` is every unmapped line with its month's amount,
so the categories table gains a row.

### `idle`

```json
{
  "runRate": 1.05, "asOf": "2026-10-29",
  "lines": [
    { "provider": "aws", "line": "USE1-EBS:SnapshotUsage", "category": "storage", "where": "us-east-1", "perDay": 0.0097, "perMonth": 0.29, "stoppedOn": null },
    { "provider": "gcp", "line": "Cloud Load Balancer Forwarding Rule Minimum Global", "category": "loadBalancing", "where": "magicpixel-487014", "perDay": 0, "perMonth": 0, "stoppedOn": "2026-10-28" }
  ]
}
```

Every line whose category is `idle`, `perDay` its average over the last seven billed days and
`perMonth` that times 30, sorted by `perMonth` then by name; `runRate` their sum. A line that
billed in the seven days before those and not since is kept for seven days with `stoppedOn`,
the last day it billed. `where` is the AWS region or the GCP project id.

### `daily`

```json
{
  "days": [
    { "day": "2026-10-26", "aws": 0.57, "gcp": 26.15, "github": 0, "modal": 12.4, "fal": 3.1, "claude": 6.45, "total": 48.67, "median14": 1.1, "flagged": true,
      "top": { "provider": "gcp", "line": "Veo 3 Fast 720p Audio Video Generation", "amount": 24.4 } }
  ]
}
```

The last 60 days ending on the latest day any source has, every day present (0 where nothing
billed, `null` for a provider not configured). `median14` is the median of the 14 days before;
`flagged` when `total` is over three times it and over $1; `top` is the day's largest line.
`claude` is the subscription spread over the month's days (`fee / daysInMonth`, 200 / 31 above),
through today: the fee is paid for today, so with it configured the series ends today and the
last day may hold the fee alone until the other sources report.

### `activity`

```json
{
  "items": [
    { "key": "rigHours", "label": "Rig hours", "quantity": 40.3, "unit": "h", "cost": 21.24, "unitPrice": 0.526, "per": "an hour" },
    { "key": "egressGiB", "label": "Hosting egress", "quantity": 134.96, "unit": "GiB", "cost": 18.76, "unitPrice": 0.139, "per": "a GiB" },
    { "key": "cloudRunCpuHours", "label": "Cloud Run CPU", "quantity": 118.1, "unit": "h", "cost": 3.43, "unitPrice": 0.029, "per": "an hour, after the free tier" },
    { "key": "ciMinutes", "label": "CI minutes", "quantity": 9602, "unit": "min", "cost": 0, "gross": 73.48, "unitPrice": 0.006, "per": "a Linux minute if private" },
    { "key": "aiGenerations", "label": "AI generations", "quantity": 648, "unit": "", "cost": 64.8, "unitPrice": 0.1, "per": "a clip" },
    { "key": "modalGpu", "label": "Modal GPU", "quantity": null, "unit": "", "cost": 79.94, "unitPrice": null, "per": "" , "apps": [ { "app": "cinema-spike", "cost": 67.28 }, { "app": "dayhike-record", "cost": 6.64 } ] },
    { "key": "falGenerations", "label": "fal generations", "quantity": null, "unit": "", "cost": 53.63, "unitPrice": null, "per": "" },
    { "key": "claudeCode", "label": "Claude Code", "quantity": 62534, "unit": "messages", "cost": 200, "unitPrice": null, "per": "", "listValue": 10450.68 }
  ]
}
```

Eight items always, in this order, for the range (`modalGpu` carries its apps by cost,
largest first, since Modal's report has no quantities; fal's balance has none either); `quantity` and `cost` are `null` when the
source is not configured, `unitPrice` is `cost / quantity` (null when the quantity is 0).
`claudeCode` is the subscription over the range's months as `cost`, the transcripts' messages as
`quantity` and their list-price value as `listValue` (both `null` when no sync has been read;
`unitPrice` always `null`, since the fee does not buy messages).

### `sources`

```json
{
  "sources": [
    { "key": "aws", "label": "AWS Cost Explorer", "configured": true, "lastDay": "2026-10-29", "snapshotAt": "2026-10-30T10:00:00Z", "callsThisMonth": 4, "callCostUsd": 0.04, "note": "Two calls a day from the snapshot job, $0.01 each." },
    { "key": "gcp", "label": "Google Cloud billing export", "configured": true, "lastDay": "2026-10-28", "snapshotAt": null, "callsThisMonth": null, "callCostUsd": null, "note": "BigQuery, read live; rows from 2026-10-29 on." },
    { "key": "github", "label": "GitHub usage", "configured": true, "lastDay": "2026-10-29", "snapshotAt": "2026-10-30T10:00:00Z", "callsThisMonth": null, "callCostUsd": null, "note": "From the snapshot; public repositories bill $0." },
    { "key": "modal", "label": "Modal billing report", "configured": true, "lastDay": "2026-10-24", "snapshotAt": "2026-10-30T10:02:00Z", "callsThisMonth": null, "callCostUsd": null, "note": "The workspace report, per app per day, written by the daily job." },
    { "key": "fal", "label": "fal credit balance", "configured": true, "lastDay": "2026-10-29", "snapshotAt": "2026-10-30T10:00:00Z", "callsThisMonth": null, "callCostUsd": null, "note": "The balance once a day; a day's spend is its fall." },
    { "key": "claude", "label": "Claude Code transcripts", "configured": true, "lastDay": "2026-10-30", "snapshotAt": "2026-10-30T03:16:05Z", "callsThisMonth": null, "callCostUsd": null, "note": "Local transcripts, synced by tools/claude-usage-sync.py on the Mac; priced at API list rates as the plan's value." },
    { "key": "ledgers", "label": "Film ledgers", "configured": true, "lastDay": null, "snapshotAt": "2026-10-29T21:40:00Z", "callsThisMonth": null, "callCostUsd": null, "note": "8 ledgers in the bucket; the time is the newest file's." }
  ]
}
```

Eight rows, the `stripe` row last (see Income below). `claude` is configured when a fee has been entered (the sync alone does not configure
it); its `lastDay` is the sync's last transcript day and `snapshotAt` the sync's own time
(`finance.claude.at`), both `null` until a sync has been read.

### `projects`

```json
{
  "months": ["2026-08", "2026-09", "2026-10"],
  "projects": [
    { "key": "films", "label": "Films", "byMonth": [0, 90.1, 230.7] },
    { "key": "dayhike", "label": "Day Hike", "byMonth": [5.9, 12.4, 45.8] },
    { "key": "site", "label": "csarko.sh and admin", "byMonth": [0.1, 76.5, 1.2] },
    { "key": "other", "label": "Other", "byMonth": [16.4, 17.9, 16.5] }
  ],
  "partial": ["2026-08"]
}
```

The same months as `categories`, every project present, `byMonth` aligned (0 where nothing
billed), `partial` as in `categories`.

### `films`

```json
{
  "asOf": "2026-10-29T21:40:00Z",
  "films": [
    { "key": "last-trail", "label": "The Last Trail", "total": 146.75, "capUsd": 150,
      "byProvider": { "modal": 36.2, "fal": 28.1, "gcp": 82.45 },
      "byModel": [ { "model": "veo-3.1-fast-generate-001", "provider": "gcp", "usd": 82.45, "calls": 41, "seconds": 328 } ] }
  ]
}
```

One entry a ledger file in the bucket, largest total first; `label` from a fixed map of the
film slugs (`admin/api/src/finance/films.mjs`: `last-trail` is The Last Trail, `ranger-radio`
its earlier cut, `rowan-*` the pipeline spikes) and the slug itself otherwise; `capUsd` from
the ledger when it carries one, else the pipeline's default of 150. A ledger row's provider:
a note naming `vertex` or a model naming Veo is `gcp`, a model naming Seedance, Nano Banana
or ElevenLabs is `fal`, everything else ran on Modal. `null` with `notConfigured.ledgers` when
the bucket is not set; an empty bucket is `films: []`.

### `claude`

```json
{ "month": "2026-10", "subscriptionUsd": 200, "enteredAt": "2026-10-30T03:20:00Z",
  "listValue": 10450.68, "messages": 62534, "lastDay": "2026-10-30", "syncedAt": "2026-10-30T03:16:05Z", "files": 1149,
  "byModel": [ { "model": "claude-fable-5-1", "input": 671857, "cacheWrite": 144799003, "cacheRead": 10981299316, "output": 42893815, "messages": 27877, "usd": 6711.24 } ],
  "days": [ { "day": "2026-10-29", "usd": 412.5, "messages": 2100, "byModel": { "claude-fable-5-1": 300.1, "claude-opus-5-5": 112.4 } } ] }
```

Claude Code's own card. `month` is the range's last month (the previous one for `range=last`);
`subscriptionUsd` the fee that month uses (the latest entry at or before its end) and
`enteredAt` that entry's time, both `null` for a month before the first entry, with
`notConfigured.claude` when there is no entry at all. `byModel` is the sync's monthly rows for
the range's months summed by model, largest `usd` first, and `listValue` and `messages` are
their sums (so for `90` and `13m` they cover the range, where `summary`'s cover the month);
`lastDay`, `syncedAt` (`finance.claude.at`) and `files` (transcript files read) are the sync's
own. `days` is the last 60 days ending on `lastDay`, every day present (0 and `{}` where none),
each day's `byModel` the models by `usd`, largest first; it ignores `range`. The usage is shown
even before a fee is entered; without a sync in the latest snapshot, `listValue`, `messages`,
`lastDay`, `syncedAt`, `files`, `byModel` and `days` are `null` (with `errors.claude` when a fee
is entered). Reads the latest snapshot and the series only, never BigQuery.

### `POST /finance/admin/manual/claude-subscription`

Body `{ "value": <the plan's monthly fee in USD, a finite number, 0 or more> }`, the admin's
ID token (never the scheduler's). Appends `{ at, value }` to the series `manual/claude-subscription`
and answers the entry, `{ "key": "claude-subscription", "value": 200, "at": "2026-10-30T03:20:00Z" }`.
The entry applies from its month on (`summary`, `categories`, `projects`, `daily`, `activity`
and the KPIs change at once), so a plan change is entered in the month it takes effect and $0
records a cancellation. 400 for any other body, 404 for any other key (`substack` is the
csarko.sh page's, under `/admin/manual/`), 405 for a method other than POST.

### Income: `summary.income`, the `income` query and the `donations` KPI

Donations arrive through Stripe (Cyrus, 2026-10-30: "I also just setup a stripe account for
donations. I want this to be included as income into the dashboard"). The API reads Stripe with
a restricted key (`STRIPE_KEY`, read-only on balance transactions, charges and payouts), live
and cached five minutes: `GET /v1/balance_transactions` (a donation is a transaction of type
`charge` or `payment`, with `amount` gross, `fee` and `net` in the smallest currency unit; a
`refund` or `payment_refund` subtracts; nothing else counts as income), `GET /v1/payouts` and
`GET /v1/balance`. Amounts on the page are dollars net of refunds. **No donor identity ever
reaches the page**: no name, email, card, receipt or description, only amounts and days.
Not configured: `notConfigured.stripe = "STRIPE_KEY"`.

`summary` gains:

```json
"income": {
  "mtd": { "gross": 85, "fees": 2.77, "net": 82.23, "count": 4 },
  "lastMonth": { "gross": 0, "fees": 0, "net": 0, "count": 0 },
  "lastDay": "2026-10-30",
  "balance": { "available": 0, "pending": 82.23, "currency": "usd" }
},
"total": { "...": "as before", "net": 199.46 }
```

`total.net` is the month's spend less `income.mtd.net` (what the month cost after donations);
`null` with `income` when Stripe is not configured.

The index card's four KPIs become `monthToDate`, `idleRunRate` (`good: "down"`), `donations`
(the month's net, `good: "up"`, trend from the snapshots' `finance.kpi.donations`) and
`forecast`; `last30` leaves the card (it stays in the page's data).

### `income`

```json
{
  "month": "2026-10", "gross": 85, "fees": 2.77, "net": 82.23, "count": 4, "average": 21.25,
  "lastDay": "2026-10-30",
  "days": [ { "day": "2026-10-30", "gross": 25, "fees": 1.03, "net": 23.97, "count": 1 } ],
  "months": [ { "month": "2026-10", "gross": 85, "fees": 2.77, "net": 82.23, "count": 4 } ],
  "recent": [ { "day": "2026-10-30", "gross": 25, "net": 23.97, "currency": "usd" } ],
  "byDoor": [ { "door": "arkos", "label": "Arkos IDE", "gross": 60, "fees": 2.04, "net": 57.96, "count": 3 } ],
  "prices": { "period": { "from": "2026-09-24", "to": "2026-10-23", "repricedOn": "2026-10-24" }, "pool": 150, "at": "2026-10-24T10:00:00Z" },
  "payouts": [ { "day": "2026-11-02", "amount": 82.23, "status": "pending" } ],
  "balance": { "available": 0, "pending": 82.23, "currency": "usd" }
}
```

`days` the last 60 days ending today (the donations are live), every day present (0s where
none, a refund's day negative); `months` thirteen ending this month; `recent` the newest 20
donations (a refund is not one); `payouts` the last 60 days' (`day` the arrival date, `status`
Stripe's); `range` picks `month`/`gross`/`fees`/`net`/`count`/`average` as the other queries do,
and `days`, `months`, `recent`, `payouts`, `lastDay` and `balance` ignore it. `count` counts
donations: a refund moves `gross`, `fees` and `net`, never the count, and `average` is `gross /
count` (null at 0). In `summary`, `income.mtd` is the range's month and `income.lastMonth` the one
before it, so `range=last` reads the previous month's donations; `total.net` is `0` less the net
when no spend source is configured. `byDoor` splits the range's donations by the door a tip came in by, `door` the
charge's `metadata.door` (`"unknown"` for a charge without one, labelled "Unknown"; `"all"` is "The
whole body of work"; the others take the door's name), biggest `net` first, then by `door`; its
`gross`, `fees`, `net` and `count` sum to the range's totals. The door is the one field the API
takes from the charge (the balance transactions are listed with `expand[]=data.source`; the rest
of the charge, its billing details included, is dropped in memory). `prices` is the donate step's
last record from the latest snapshot (`finance.donate`, below): `period` the window the prices were
made from (`from` and `to`, the 30 days ending the day before) and the day they were made
(`repricedOn`), `pool` the dollars split among the doors and `at` when; `null` before the first run.
A Stripe read that fails is `errors.stripe` with `income`,
`total.net` and every `income` part (`byDoor` and `prices` too) `null`, a health `warning` like any source's; not configured,
the `donations` KPI is `null` with `notConfigured.donations = "STRIPE_KEY"` (so the tile shows it),
beside `notConfigured.stripe`. `sources` gains an eighth row, last, `stripe` ("Stripe donations",
`configured`, `lastDay` the newest donation's day, `snapshotAt` null since it is read live, note
"Read live from Stripe with a restricted key; amounts only, never who gave."). The daily snapshot
stores the day's net as `finance.kpi.donations` (the trend; `last30` stays in `finance.kpi` so its
history is unbroken) and a summary `finance.stripe = { at, mtdNet, count, lastDay }`, read live by
the job.

Tips by door (Cyrus, 2026-10-30; amended Oct 31 to a rolling 30-day bill repriced weekly): the
same job then runs the donate step, which every seven days makes new Stripe prices and payment
links from the last 30 days' spend and publishes the donate site's prices object. It runs with the
daily rows, the providers whose read failed that day and GCP's newest export day (a due turn waits
on either, up to three days for a failed provider), and stores what it did as
`finance.donate = { period, pool, at, doors }` (`doors` the door keys it made prices for). A run that does nothing (done
already, or held off) keeps the previous record, as `finance.claude` is kept. It needs
`STRIPE_WRITE_KEY` (a second, restricted key that can write products, prices and payment links)
and `DONATE_BUCKET`; without the key `notConfigured.donate = "STRIPE_WRITE_KEY"`, and a step that
throws is `errors.donate`, neither failing the snapshot.

## Auth: what `/auth.js` exports

The shell's `public/auth.js` is the one auth surface on the admin host; every app page
imports it as `/auth.js` (the Day Hike bundle included), so these names are a contract.

```js
export function requireSession(root, onReady)
// Renders the gate into `root` while nobody is signed in: the page's own children (its
// h1 included) are hidden behind it, as before; the gate is a heading, one sentence, a
// "Sign in with Google" button and a note line for errors such as "<email> is not on the
// list." Calls onReady({ email }) once someone is signed in, again after a re-sign-in, and
// re-renders the gate on sign-out or on the window event 'admin:unauthorized' (with a
// "Sign out" so another account can be tried). A build whose auth-config.json has no
// apiKey shows the gate with the button disabled and "This build has no sign-in. Add
// ?preview to the address to see the page with sample data."

export function user()
// { email, name } | null: the signed-in account; `name` is the Google account's display
// name, or null.

export async function fetchWithAuth(url, init)
// fetch() with `Authorization: Bearer <fresh ID token from getIdToken()>`, credentials
// 'omit', mode 'cors'. On 401 it dispatches 'admin:unauthorized' on window with
// { detail: { email, url } } and still returns the Response.

export async function signOut()
// Firebase signOut; the gate returns through the auth state change, and the nav's account
// menu is cleared.

export function accountMenu(host, { account, preview })
// The nav's account, rendered into `host` (the nav's `<div class="account" id="account">`
// that every page's chrome carries): a round button (aria-expanded, aria-controls), the
// account's initials on the accent when someone is signed in and a profile mark otherwise,
// that toggles a menu with the name, the email, then the Billing link (/finance/, with
// ?preview kept) and a Sign out button, every line on one left edge. A page calls it from
// onReady with the account, or once with { preview: true } under ?preview, where the menu
// says nobody is signed in and has no Sign out. Closes on Escape, on a click elsewhere, and
// on Sign out. An apps.json entry with `listed: false` (Billing) gets no card on the index.
```

Persistence is `browserLocalPersistence` (localStorage, no cookie); the provider is
`GoogleAuthProvider` with `prompt: select_account`. The config is read once from
`/auth-config.json` (`{ apiKey, authDomain: "admin.csarko.sh", projectId: "csarko-sh" }`),
and the SDK is the self-hosted bundle `/vendor/firebase-auth.<hash>.js`, imported only when
a page asks for a session (never under `?preview`).

For one release the old names stay as aliases, so a Day Hike bundle built against the
token gate still loads: `requireToken` is `requireSession`, `clearToken` is `signOut`, and
`token()` returns `null` (the ID token is fetched inside `fetchWithAuth`). `setToken` is
gone.

## Shapes the shell itself serves

`admin/public/apps.json`, one entry per tracked app (spec 2.3):

```json
[
  { "slug": "csarko.sh", "name": "csarko.sh", "home": "https://csarko.sh", "api": "https://csarko-admin-lwkslxdnnq-uw.a.run.app", "page": "/csarko.sh/" },
  { "slug": "games", "name": "Games", "home": "https://store.csarko.sh/#games", "api": "<csarko-admin>/games", "page": "/games/" },
  { "slug": "game-dayhike", "name": "Day Hike", "home": "https://games.csarko.sh/dayhike", "api": "https://fps-telemetry-5pogqa5sqq-uw.a.run.app", "page": "/game-dayhike/", "listed": false },
  { "slug": "game-portashford", "name": "Port Ashford", "home": "https://games.csarko.sh/portashford", "api": "https://fps-telemetry-5pogqa5sqq-uw.a.run.app/portashford", "page": "/game-portashford/", "listed": false }
]
```

Arkos IDE's entry is `{ "slug": "ide-arkos", "name": "Arkos IDE", "home": "https://apps.csarko.sh/ide-arkos", "api": "<csarko-admin>/arkos", "page": "/ide-arkos/" }`.

`page` is root-relative with a trailing slash (the admin site serves with
`trailingSlash: true` and clean URLs). `api` has no trailing slash. The sample index data
is `admin/public/sample/kpis.json`, keyed by `slug`.
