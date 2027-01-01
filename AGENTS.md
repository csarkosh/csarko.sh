# csarko.sh — working context

Cyrus Sarkosh's portfolio site, live at **https://csarko.sh**. A home page (who
he is, where he's worked, the games he builds, his skills, and how to reach him),
his games and short films at **https://store.csarko.sh** (the site's `Store` link; until 2026-12-30
they were on **https://csarko.sh/projects** with the apps, which now have only their own pages on
**https://apps.csarko.sh** and are listed nowhere) and research docs at
**https://csarko.sh/research** (served at `/docs` until 2026-09-17; those URLs
now 301 there). No framework and no CI; the one build step,
`generate-assets.sh`, also turns `docs/published/*.md`, `docs/games/*.md`,
`docs/films/*.md` and `docs/apps/*.md` into pages.

## Layout

| Path | What |
|---|---|
| `public/index.html` | **The home page.** One file: inline CSS, inline SVG icons, JSON-LD. The only JavaScript is the two self-hosted lib-visits scripts and the scene behind its header (`look/`). Its nav bar and 1120px `.wrap` must stay in step with the generated pages' copy in `docs_lib.mjs` (see `site-quality`, "One bar, one width, every page"). |
| `look/` | **The landscapes behind the headers, and what the seasons bring to them** *(Cyrus, 2026-12-29)*: New York for the home page and donate., a harbor town and a drive-in for the store's games and films, a cabin for accounts.' `/signin`; at last light in the dark theme, in the morning in the light one. `seasons.js` works out from the visitor's own date what the day brings (blossom, leaves, snow, fireworks, lights, bats, a hat on the logo), with no list of dates to keep, feasts that follow the moon included; Friday the 13th wins over every other day, then a release (three days from the `released` of a film or game in `docs/`, its name on the marquee), then the special days *(Cyrus, 2026-12-31: many more of them, but no Kwanzaa)*, then the full moon, and **on days of remembrance (MLK Day, Memorial Day, Juneteenth, September 11, Veterans Day) nothing moves and nothing is worn**. `node look/build.mjs <place>` prints a place's one script (10,000 B compressed at most, `BUDGET_SCENE`); the builds hash it. A day that draws something of its own has a file in `look/days/`, which the place's script fetches on that day only (`assets/day-<name>.<hash>.js`, one hash for all of them, 3,000 B compressed each at most, `BUDGET_DAY`; `node look/build.mjs days` prints them): adding a day is a line in `seasons.js`, a file there and a greeting in `greetings.js`. It gets its tools from `kit.js`, and if it cannot be fetched within two seconds the season stands alone until it arrives. **Every special day hangs out a cloth banner that says what it is** ("Happy Valentine's Day!"; *Cyrus, 2027-01-01*): `banner.js` paints it into the still picture as a part of the landscape, small, in the picture's own light and away from the words, since it must never compete with them (*Cyrus, 2027-01-01*): a billboard over New York's roofs, a cloth along the harbor's pier, a sign under the drive-in's screen, a cloth between the trees at the cabin. Where no room is clear of the words, or the letters would be too small to read, it paints none. Where a day's own things stand there, its line in `greetings.js` names the place, and the banner takes that place's other room; `greetings.js` also has its colours and its words in the page's languages, and the builds make a file of each (`assets/day-hi-<name>.<hash>.js`). A day of remembrance has its name and no wish; an ordinary day of a season has none. A page needs `<div class="scene" data-scene aria-hidden="true">` in the header it stands behind, with `data-calm` on that header's words, which the drawing keeps clear of; `data-scene="still"` never moves (donate.), and `data-date="2027-10-31"` shows another day, to look at one. Without the script, or if it fails, the sky's plain colours stay. Under Reduce Motion the picture stands still. admin., the research pages and apps. have none. Soft and quiet: an effect that pulls the eye off the words is wrong. Tests: `node --test "look/test/*.test.mjs"`. |
| `public/me.jpg` | Portrait (640px wide JPEG, from `~/Pictures/Cyrus/me_1.png`). |
| `public/assets/` | **Generated, content-hashed, cached for a year:** responsive portraits (AVIF/WebP/JPEG) and self-hosted fonts. |
| `public/og-image.jpg`, `portrait.jpg`, `favicon.*`, `apple-touch-icon.png` | **Generated** too. Everything generated comes from `.agents/skills/site-quality/assets/` via `generate-assets.sh` — never hand-edit, including the `generated:` blocks inside the HTML. |
| `public/404.html` | Custom not-found page (noindex, root-relative paths). |
| `public/licenses/fonts-OFL.txt` | Font licenses. |
| `public/robots.txt` | Crawl rules. |
| `docs/published/<YYYY-MM-DD>-<slug>.md` | **Published docs, source of truth.** Markdown with front matter, one file per doc, named for its `published:` date (the build fails if the two disagree). The URL is the slug alone: `/research/<slug>`, no date. The repo is public, so committing a file here publishes it; use the `publish-doc` skill. |
| `docs/films/<slug>.md` | **The films, source of truth.** One file per short film, named for the slug alone (a date prefix is refused; `released:` in the front matter is the date). Front matter also carries `watch` (the YouTube URL), `runtime`, `alt` (the poster's alt text), `tags`, `focus`, the fraction of the poster's height the phone crop centres on, 0 to 1, 0.5 when absent, `model` (the film's main AI model, written as its tag reads, `Video model: Veo 3.1` or `Image model: <name>` for a film animated from stills; the card shows it as its first, lit tag; *Cyrus, 2026-10-29*; only the one model may be named, per film-generation's AGENTS.md, "What the public may know") and an optional `order` (its place on the store; there is no `warning` field, every film card carries the same notice). Its poster is committed at `.agents/skills/site-quality/assets/films/<slug>.jpg`. A film that is not out yet says `status: coming-soon` in place of `watch`, with the day it comes out as `released`: its card wears a "Coming soon" banner and links nowhere, and the admin's film list leaves it out. On the day, swap the status for the `watch` URL, run `node admin/tools/films-json.mjs` and deploy the store and admin. The repo is public, so committing a file here publishes it. **How a film was made stays private** (Cyrus, 2026-10-29): a film page, its tags and anything else public may say the film is AI-generated and name the one video model that made most of its shots (Veo 3.1 for The Last Trail), or, for a film animated from stills with no video model, its one main image model (Qwen-Image-Edit for "Who is standing in my hallway?", Cyrus 2026-10-29), and nothing more: no other model or tool, no prompts, pipeline, scripts, costs, takes or behind-the-scenes frames. The film-generation repo's AGENTS.md ("What the public may know") has the full rule; when unsure, leave it out and ask. |
| `docs/apps/<slug>.md` | **The apps, source of truth** *(added 2026-10-15)*. One file per app, named for the slug alone. Front matter: `description`, `page` (the app's page, `https://apps.csarko.sh/<slug>` for one hosted there), `platforms` (what it runs on, for the JSON-LD), `blurb` (below, "Docs"), and optional `license`, `repo`, `sections` (the README's `## ` headings the app's page keeps, comma-separated in the README's words, when the whole README is not the page; none of the apps sets it now, since Arkos IDE's README moved its guide and contributor sections into `docs/`, Cyrus 2026-10-16), `alt`, and `recording` with `recording-under` and `recording-alt` *(Cyrus, 2026-10-31: "I want it to be an actual recording")*: an `.mp4` in the app's repository (its poster the same name as `.jpg`; Arkos IDE's was `docs/images/multitasker-themes.mp4`, the multi tasker's window through four built-in themes as a seamless loop, until Cyrus had it taken off the page on 2026-11-01 once the page opened with `hero-video`; no app sets it now), which `apps/build.mjs` copies beside the page and `apps/product.mjs` plays, muted and looping with no script, right under the README's `## ` heading `recording-under` names ("Who it's for"); the apps site's CSP allows `media-src 'self'` for it. `promo` with `promo-link` (an https:// URL or a `#heading`) is the one white card under the app page's bar, words and a Learn more link, no icon *(Cyrus, 2026-10-31: Arkos IDE's leads with its Claude Code sessions surviving updates, restarts and frozen windows rather than with Rust; 2026-11-01: and goes on to the themes and their effects, the rendered markdown editor and the other panes)*. `hero-video` with `hero-video-alt` is the page's opening clip, an `.mp4` in the app's repository with its `.jpg` poster, played once full bleed behind the title over a scrim and held on its last frame, which is also the share card; Arkos IDE's is `docs/images/hero.mp4` (ide-arkos' `scripts/shoot/cinema.py`, from the multi tasker story's `hero` recording). `swap` *(Cyrus, 2026-11-03: the blogger's picture swapped between the two watercolor themes)* is a README picture the page lets the visitor change: `path label | path label` (two to four, the README's picture first, each a .png or .jpg in the app's repository), and several pictures may each swap, their groups joined by " ; "; `apps/build.mjs` copies the alternates and `apps/product.mjs` stacks the pictures over a pill of chips, one per label, that crossfade to their picture with no script (a radio per picture holds the choice); each alternate's alt is the picture's with the first label replaced by its own. Arkos IDE's swaps the three personas shot in two themes *(Cyrus, 2026-11-14: "The theme showcase should be the personas")*: the multi tasker (Tokyo Rain, Material Navy), the blogger (Watercolor Peach, Watercolor Lavender) and the indie game dev (Timo Purple, Solar Arabia). `layouts` *(Cyrus, 2026-11-14: "emphasize the 2 layout options and all the cool themes")* names the app's ways of looking, `label suffix | label` (two or three; the first is the one the page opens on; exactly one has no suffix, and its pictures are the README's): every picture the page shows but the hero has a twin per layout, its file name with the suffix before the extension (`multitasker-dark.png`, `multitasker-dark-inbox.png`), which `apps/build.mjs` copies (a missing twin fails the build), and the floating bar carries a switch between the name and the pill, a label per layout for a radio that leads the body, that crossfades every picture on the page to its twin with no script ("~" carries the radio down the page; not `:has()`, which Cyrus's WebKit preview viewer never followed, 2026-11-14); a twin that is not the README's says, for its alt, the README alt's first clause and "in the <label> layout". `layouts-show` (a picture, its twins the other layouts') with `layouts-copy` (a line per layout, joined by " | ") and an optional `layouts-lede` is a band of the layouts side by side under the headline "Two layouts.", and `themes` (`path name | path name`, two to twelve) with an optional `themes-lede` is a band of every theme's picture, each following the switch, under "Ten themes."; both bands lead the README's. Arkos IDE set Inbox (`-inbox`) and Grid until the app dropped the Grid in 0.8.35; since 2026-11-16 it sets no `layouts` (Cyrus: "It's only Inbox layout now"), and its README and swaps name the `-inbox` shots directly (ide-arkos' shoot takes each persona's Inbox shot as `<shot>-inbox`); it sets no `themes`, since its personas are its theme showcase (Cyrus, 2026-11-14). A sibling `docs/apps/<slug>.install.md` is the page's own `## Install` section for a README that has none (Arkos IDE's Homebrew cask), placed ahead of the first kept section with the release's download buttons under it. **`alt` and the pictures**: the source is `.agents/skills/site-quality/assets/apps/<slug>.png`, plus `<slug>-dark.png` for the dark theme if there is one; `build_assets.py` cuts the stable `public/projects/<slug>.jpg` from the light one (share cards and READMEs use it) and donate. takes both for the app's door, with `alt` as their words. lib-visits' are its README hero (`journey-{light,dark}.png`, from lib-visits' `scripts/readme-image.sh`); Arkos IDE's is its composed dark hero without the persona captions, `hero-card-dark.png` (ide-arkos' `scripts/shoot.sh`, which takes only dark stills, Cyrus 2026-10-17); MacStats' is its `docs/previews/menubar.png`. Until 2026-12-30 the front matter also had `status`, `tags`, `released`, `link` and `order`, for the apps' cards on `/projects`; no page lists the apps now, and the build refuses those keys. The repo is public, so committing a file here publishes it. |
| `apps/` | **`https://apps.csarko.sh`** *(added 2026-10-15)*: each app's own page, `apps.csarko.sh/<slug>`, a third Firebase Hosting site `csarko-sh-apps`; its `/` 301s to `https://store.csarko.sh/` (until 2026-12-30 to `csarko.sh/projects`; no page lists the apps, *Cyrus 2026-12-30: "I want to down-play the apps and focus more on the films and games"*), so `apps/deploy.sh` publishes nothing before the store answers. `apps/build.mjs` makes each page from the app's README on GitHub (default branch) and its **latest release**, whose assets become the download buttons. **An app's page is its own, in the Google Store's look, not the portfolio's** *(Cyrus, 2026-10-31: "a totally separate experience so the user doesn't get the impression that they're on my portfolio site anymore", after store.google.com's Pixel pages; it was the site's head, tokens and fonts from 2026-10-15; spec `docs/superpowers/specs/2026-10-31-apps-store-look-design.md`)*: `apps/store.mjs` is its shell, light only on cream with white and tinted bands, Google Sans Flex and Google Sans Code self-hosted from `apps/fonts/` (OFL, served at `/licenses/fonts-OFL.txt`), pill buttons and 28px cards, and nothing of the site's but its motion tokens (no Alegreya Sans, `--accent`, nav, trail or logo); `apps/product.mjs` lays the README out as the store lays out a product: the title, tagline and hero, a floating white bar with the app's name and a black Install or Download pill and nothing else (Cyrus, 2026-11-01), Buy me tokens as one quiet right-aligned line under it (only once `DONATE_LIVE`), the licence, version and GitHub in the footer, the promo card, an opening band (chips, cards), a band per section that shows something under a centred headline ending in a period (the paragraphs before a picture a feature row beside it), and the sections of plain words folded into a closing "The details." band; its footer credits Cyrus once, and each page gets an `og.jpg` share card from its hero. `standaloneShell` stays for donate.csarko.sh. `apps/public/` is its git-ignored output. The README's HTML (a `<h1>` title, `<p align>` paragraphs, a `<picture>` hero, a `<picture>` on its own inside a section as a figure, a table of picture-and-text panels) is drawn by the page itself; HTML it does not know fails the build. An app without download assets (MacStats builds on your Mac) gets its release named under its `## Install` section instead of buttons. `node apps/build.mjs --local <slug>=<checkout>` builds from a local README, to look before pushing. **Run `apps/deploy.sh` after an app's README changes or it releases**: the buttons name the release that was latest at build time. The only scripts on this host are the site's two hashed lib-visits files, copied from `public/assets` by the build and placed last in the body *(2026-11-01; none before, since the collector took `https://csarko.sh` alone)*: the beacon goes to this host's `/v`, a Hosting rewrite to the same collector, so a visit here is the visit that began on csarko.sh (see "Analytics"); `apps/deploy.sh` refuses any other script but one: **the loops' player, `apps/loops.js`** *(Cyrus, 2026-11-15, choosing one small script over the no-script rule so a loop pauses once it leaves the screen)*, hashed by the build as `assets/loops.<hash>.js` and loaded only on a page with a loop. **A picture's loop** *(Cyrus, 2026-11-15: the animated themes should play "as a smooth video loop so prospective users can be enticed by the themes", seamless from end to start and paused when no longer in view, and so for any animated theme to come)*: a README, swap, layout or theme picture with an `.mp4` of the same name beside it in the app's repository (ide-arkos' shoot writes one for every shot in a theme whose effect moves: Tokyo Rain, Matrix, Timo Purple, Arabia Solar) gets it laid over its window (`loopedHtml` in `apps/product.mjs`; `apps/build.mjs` finds the window as the picture's fully opaque box and its corners' radius, so the picture keeps its own shadow), with no `src` and no `autoplay`: the player loads a loop the first time it is wanted, plays it only while it is on screen and is the picture its swap and the layout switch show, fades it in over the still once it plays, and pauses it the moment either stops being true; under Reduce Motion, or without the script, the still is all there is. A loop file found is a loop played: there is no front matter for it. Every `.mp4` on the host is cached a day by the CDN like the pictures (`firebase.json`), since only a cached file answers a byte-range request with 206, which Safari needs to play a video; under the site-wide `no-cache` every request missed and came back whole with a 200 *(2026-11-15)*. Every link a visitor can take is named: the bar's pill `get-<slug>`, a release button `download-<slug>`, the promo card `promo-<slug>`, Buy me tokens `tokens-<slug>`, the footer's version `release-<slug>` and GitHub `source-<slug>`. Tests: `node --test apps/test/*.test.mjs` (`store.test.mjs` holds every text colour at 4.5:1 on every band). |
| `donate/` | **`https://donate.csarko.sh`, Buy Me Tokens** *(designed and approved 2026-10-30; spec: `docs/superpowers/specs/2026-10-30-donate-site-design.md`)*: the tip page, a fourth Firebase Hosting site `csarko-sh-donate` with no server of its own. One door per shipped project (`/arkos`, `/macstats`, `/visits`, `/last-trail`, `/hallway`, `/dayhike`, and `/` for the whole body of work: seven doors), each the project's own picture and words over the same bill: three tiers, each a share of the last 30 days' cloud spend, repriced weekly, plus your own number, paid through a hosted Stripe checkout. The doors' copy is `admin/api/src/donate/doors.mjs` and the icon `donate/icon.mjs` (also served as `donate.csarko.sh/icon.svg` for READMEs); the prices come from the admin API's weekly `donate` step, which publishes them to the public bucket `csarko-sh-donate-prices`. `node donate/build.mjs` builds `donate/public/` (git-ignored) from those prices (`--prices donate/test/fixtures/prices.json` to look before they exist); `donate/deploy.sh` builds and publishes it, and refuses to ship without the prices; **the repricing needs no redeploy** *(Cyrus, 2026-11-01: "I will not remember to do it every N days")*: the pages read the live prices on every visit, and the weekly step's sweep never retires the period the live pages bake in as their fallback (it reads it from the front page, `admin/api/src/donate/baked.mjs`, and retires nothing on a day it cannot), so the baked links stay live however old they are. A redeploy only refreshes that fallback and the prices a visitor without scripts sees; run `donate/deploy.sh` when a door's copy or picture changes. The apps.csarko.sh bar line renders because `DONATE_LIVE` in `doors.mjs` has been `true` since the launch on 2026-10-31; setting it `false` hides it again. The pages carry the site's two lib-visits scripts too *(2026-11-01)*, their beacon through this host's `/v` rewrite, and name their clicks: a tier row `tier-<key>`, the Stripe button `pay-<door>` (its link is the outbound click), the thanks page sends `tipped` with the door once it loads (the tip made, in the same visit), and its link back `back`. Tests: `node --test donate/test/*.test.mjs`. The repo is public, so the door copy is public. |
| `docs/games/<slug>.md` | **The games, source of truth.** Markdown with front matter, one file per game, named for the slug alone: a game is not a dated log entry, so a date prefix is refused (`released:` in the front matter is the date). A game also names `account`, its title's id in `accounts/titles.mjs` (add the title there first), or the store does not build. Optional `released` (the date its card on the store shows, as `datePublished` in the JSON-LD too) and `playtime`, the minutes a first play takes, a whole number (`20`) or a range (`5-10`, the first smaller), shown on that card and as `timeRequired`, the longer end; anything else stops the build. Optional `genres`, one to six, the tags of that card (`tags`, which the build still requires, showed on `/projects` until 2026-12-30). Optional `order` (its place on the store) and `alt` (its card's preview, from `.agents/skills/site-quality/assets/apps/<slug>.png` like an app's; Day Hike's are the game's cover, `day-hike.png` and `day-hike-portrait.png`, copied from game-dayhike's `branding/cover/landscape.png` and `portrait.png`, which its `npm run previews -- cover` makes, Cyrus 2026-10-31). The repo is public, so committing a file here publishes it. |
| `public/research/`, `public/projects/`, `public/sitemap.xml` | **Generated** from `docs/published/`, `docs/games/`, `docs/films/` and `docs/apps/` by `build_docs.mjs` (run by `generate-assets.sh`). `public/projects/<slug>.jpg` is each film's stable poster and the stable copy of each game's and app's picture, written by `build_assets.py`; share cards and READMEs use those addresses, so they stay though the page `/projects` went on 2026-12-30. `fronts/pictures.json`, generated and committed too, holds the finished `<picture>` of each of the store's cards, which `fronts/build.mjs` reads. |
| `docs/superpowers/` | Internal design specs (`specs/`) and implementation plans (`plans/`), the subagent runs' briefs, reports and review diffs (`sdd/<date>-<topic>/`) and the visual brainstorm sessions' screens (`brainstorm/<session>/content/`; their servers' runtime state is ignored) *(the last two moved here from the git-ignored `.superpowers/` on 2026-11-01)*. **Never published** on the site (unlike its siblings `docs/published/`, `docs/games/`, `docs/films/` and `docs/apps/`, which are), though the repo is public. |
| `docs/substack/posts.json` | The log of csarko.log posts made with the `substack-post` skill: date, Substack URL, title and the doc slugs each covered. Not a page: the build reads only the three content folders. |
| `firebase.json`, `.firebaserc` | Firebase Hosting config: publish `public/`, cache headers, and the 301 redirects from the old `/docs` URLs to `/research`, from `/projects` and `/apps` to `https://store.csarko.sh/` (*Cyrus 2026-12-30*), from `/games` to `https://store.csarko.sh/#games` and from `/film` to `https://store.csarko.sh/#films` (the films site's redirects stand in this file too, beside the store's own entry; all the old addresses of the two hosts are in the `fronts/` row), and the pictures under `/apps/` and `/film/` to `/projects/` (keep them: old links and search results still use them); every other address under `/apps/` goes to the store too, the pictures matched first by a `regex` rule. The apps.csarko.sh root goes there as well. Only the page `/projects` redirects, never a picture under it. |
| `admin/` | **The private dashboard, `https://admin.csarko.sh`** *(designed and approved 2026-10-12; spec: `docs/superpowers/specs/2026-10-12-admin-dashboard-design.md`)*. `admin/public/` is the shell (the index of tracked apps, `/csarko.sh/` the site's own dashboard, `/film/` the films' *(Cyrus, 2026-11-16: their own top-level card on the index, after csarko.sh's, served by `csarko-admin` under `/film`: the YouTube channel and each film's YouTube Analytics, both off the csarko.sh page)*, `/games/` every game on one page *(added 2026-12-30, Cyrus: "I want all my games analytics pages merged into a single \"Games\" analytics page": who played, for how long, on what and from where, the owner's and test sessions counted apart under You; served by `csarko-admin` under `/games`. Day Hike's and Port Ashford's own pages stay, unlisted, one link deeper; The Ascent from Darkness's and Down Below's are retired and 301 to it)*, `/ide-arkos/` Arkos IDE's *(added 2026-10-17, spec `docs/superpowers/specs/2026-10-17-arkos-admin-dashboard-design.md`: the Macs from its daily update check, and the user journey from its opt-in usage reports, which is the point of the page, Cyrus: "so we can see how it's being used and optimize it"; served by `csarko-admin` under `/arkos`; Cyrus dogfoods Arkos, so his own Macs (`ch = dogfood` from `~/.config/arkos/dogfood`, or rows the collector marks `s.own` from his addresses) are counted apart, and the page's Whose row shows Users, You or Both (the default since 2026-10-19))*, `theme.css`, `auth.js`, `charts.js`), a second Firebase Hosting site `csarko-sh-admin`; `admin/api/` is the Cloud Run service `csarko-admin` that reads the visits data in BigQuery, Search Console, YouTube, GitHub and the daily Firestore snapshots (with each film's YouTube Analytics for the Film page's Films card, made once a day by the snapshot with the channel owner's consent, the secret `youtube-oauth` that `admin/tools/youtube-consent.mjs` writes; the film list is `admin/api/src/films.json`, rewritten from `docs/films` by `admin/tools/films-json.mjs`; *2026-11-01*), and serves the Billing page (`/finance/`, reached from the account menu, spec `docs/superpowers/specs/2026-10-29-finance-admin-page-design.md`: AWS Cost Explorer through a federated role, the GCP billing export in BigQuery, GitHub's usage, Modal through `admin/finance-modal/` (a Python Cloud Run job, `csarko-finance-modal`, since Modal has no REST billing endpoint) and fal's credit balance, plus the film ledgers that `film-generation`'s `tools/cinema/ledger-sync.sh` copies to the private bucket `csarko-sh-film-ledgers`, and Claude Code as its own category: the claude.ai subscription entered on the page as the spend, and the local transcripts' tokens priced at API list rates as the plan's value, written into the day's snapshot by `tools/claude-usage-sync.py`, run on the Mac after a day's sessions (no transcript text leaves it); there is no spend goal, Cyrus 2026-10-30), and runs the `donate` step that sets the weekly tip prices (spec `docs/superpowers/specs/2026-10-30-donate-site-design.md`; see `donate/` below); `admin/public/game-dayhike/` is **pulled at deploy** from the game's repo (git-ignored). See "Admin pages" below for the standing rule. |
| `accounts/` | **One account for the games and films of csarko.sh, on the store and on games. and films., and later their paid parts** *(begun 2026-12-24)*: the service (`src/`, Node on Cloud Run, scales to zero) and its pages. The test copy is `https://accounts-test.csarko.sh`, which lets in only the accounts on its list; the live one, `https://accounts.csarko.sh`, is open to everyone since 2026-12-27. **Signing in and the account open in a window** *(Cyrus, 2026-12-30)*, over the store page (`#signin`, `#account`) and over a title's screen: `accounts/script/window.js`, drawn by `v1/account.js`, with the slim pages under `/w/` in its frame, the only ones that may be framed, and only by the store, games. and films. The whole `/` and `/signin` lead to the store's window, so the live copy is published only while the store answers. In a game it opens from the title screen, never from a pause screen; a paid title's offer opens it to sign in, never for the profile. A game controller works the store page, the mark's menu and the window (`accounts/script/pad.js`, fetched once there is a controller). What a game or film does to use it is in `accounts/CONTRACT.md`. `node accounts/dev.mjs` runs all of it on this Mac with made-up people, `accounts/deploy.sh <test|live>` publishes a copy (live only from `master`), and the tests are `node --test --test-concurrency=1 "accounts/test/*.test.mjs"`; the ones in a browser are `node --test "accounts/test/browser/*.test.mjs"` and need Google Chrome. **Buying** *(built 2026-12-29)*: a title's price, and which copy sells it, stand in `accounts/titles.mjs`; every paid title costs $2.99, tax included *(Cyrus, 2026-12-28)*. Stripe Managed Payments takes the money, with Google or with an email address typed to pay; no copy sells a title that is not in its `onSale`, and a title taken off sale moves to `offSale`, never out of both, so that its owners keep it. No page sets one country apart from another on refunds, and none makes refunds prominent *(Cyrus, 2026-12-27)*. `accounts/tools/give.mjs <copy> <account number> games` gives titles to an account without a payment *(Cyrus, 2026-12-30, for his own)*; the profile lists each like a purchase, with its day where the price would stand *(Cyrus, 2026-12-31)*. **A game that is free as a whole (`gratis` in `titles.mjs`) is no purchase and is never listed there** *(Cyrus, 2027-01-01)*. A game that is not out is given as `id="Name"`, stays off the public list, and reads "Not out yet.". The files of a paid part never lie on a public site: `accounts/tools/files.mjs` puts them into the private bucket `csarko-accounts-files`, CloudFront hands them out against a ticket, and `files.mjs check` looks through a public build before it is published. **Its pages are translated** (`words/`) and stand under `l/<code>/`, `v1/account.js` included; a changed sentence needs its translations or the build stops, `l/en/` must exist (Hosting looks at the ordinary files last, so a browser asking for English, then German, would get German), and the legal pages are English. `accounts/sample/` is a small title to copy from. Codes and the mail that confirms a refund go out from `code.csarko.sh` (Amazon SES, us-east-2, apart from `mail/`). The cloud is `accounts/_infra`, project `csarko-accounts`, applied from `master` only. **One budget is made by hand, outside Terraform**, which has no field for it: it is in the Google Cloud console under Billing, Budgets & alerts. |
| `fronts/` | **The store, `https://store.csarko.sh`**: the one front page of games and films, a section each (`#games`, `#films`) with its own landscape (`look/`) under a bar that stays and marks the section on screen. It took the place of the front pages of games.csarko.sh and films.csarko.sh. Its cards come from `docs/games` and `docs/films`. **A card is laid out as Steam's are** *(Cyrus, 2026-12-30)*: the tall picture at the left, then the description, the tags (a game's `genres`, a film's `tags`), the release date and a game's play time ("~15 min") or a film's exact length, and a darker foot with the link and the price. A game's cover carries its title, so its heading is for screen readers only; a film's poster has none, so its title and the horror notice lead the words. The facts are `factLines` in `page.mjs`: the date is written in the page's `lang`, and numbers carry `translate="no"`. The store has a Hosting site of its own, `csarko-sh-store`; so has films. (`csarko-sh-films`); games. is a site shared with the games, so its files are published with the engine's site tool, and the root of that site belongs to this repository. `node fronts/build.mjs <store\|films\|games>` builds, `fronts/deploy.sh store\|films\|games [--channel <name>] [--dry-run]` publishes (the two options are for games), and the tests are `node --test "fronts/test/*.test.mjs"`. Run `fronts/deploy.sh store` after a card's words, order, picture or price change. **The store is in every language of `words/`**, cards and 404 page and all, but not the titles of games and films: the build writes `l/<code>/`, and a changed sentence, a card's words too, needs its translations or the build stops (`WORDS_MISSING=mark` for development only; the deploy refuses it). `l/en/` must exist, or a browser asking for English, then German, would get German. The legal pages it links are English. **The logo in its bar leads nowhere** *(Cyrus, 2026-12-27)*: pressed, a stick figure comes out of it, does one of twelve dances and goes back in (`fronts/dance/`, plain modules that `front.js` fetches once somebody points at the logo; `moves.js` has the choreography, `fronts/test/dance.test.mjs` measures it). **The old front pages' addresses lead to the store for good** (301): films.' `/`, `/index.html` and `/l/**` (`firebase.json`) to `#films`, with a 404 page that leads there for every other address, in every language; games.' `/`, `/index.html`, `/home` and all below it (`fronts/site.rules.json`, published by the site tool) to `#games`, with a page that leads there for every unknown address (`fronts/stray.mjs`; `/party/` and `/game/` go to Day Hike) and every game's own path untouched. An old address's query arrives behind the fragment, and `fronts/sections.js` puts it right before the visit is counted. games.' root and `/home/` keep a small page that leads on all the same, for the case that a game's deploy from an old tree takes the redirect away; a tree older than 2026-12-27 also puts its forward from the root to `https://csarko.sh/games` back, which ends at the store and goes in no circle, and `fronts/deploy.sh games` puts the redirect back. Neither `films` nor `games`, nor csarko.sh's own deploy or `apps/deploy.sh` (their old addresses lead there too), publishes live before the store answers, since browsers keep a 301. |
| `words/` | **The pages in other languages** *(2026-12-30)*: en, de, es, fr, ja, ko, ru and zh (Simplified). `translate.mjs` cuts a finished English page into segments and looks each up in `words/<code>.json`; `README.md` has the rules and `missing.mjs` lists what a page lacks. Hosting serves them at the same address by `Accept-Language`. Tests: `node --test "words/test/*.test.mjs"`. |
| `_infra/` | Terraform for the hosting, DNS, the store, the films site, the apps site, the admin site and API, the donate site and its public prices bucket `csarko-sh-donate-prices`, and mail. Same shape as `~/Projects/game-dayhike/_infra` (project `fps-csarko`). |
| `mail/` | **Every address at csarko.sh** *(designed and approved 2026-10-30; spec: `docs/superpowers/specs/2026-10-30-email-aliases-design.md`)*: SES receives in us-east-2, `mail/lambda/` (Python, the handler `inbound.handler`) forwards each message to Cyrus with the alias in `From:` and a reverse alias in `Reply-To:`, or sends his reply out as the alias; aliases are created by their first message and can be blocked. Infrastructure: `_infra/modules/aws-mail`. Reading and sending from the command line is the `mail` skill in `csarkosh/skills-general`. Tests: `python3 -m unittest discover -s mail/test -v`. The owner's address is only in the git-ignored `_infra/terraform.tfvars` (`mail_owner_address`). |
| `.agents/skills/` | Agent skills: `preview`, `deploy`, `site-quality`, `publish-doc` and `substack-post`. `.claude/skills` is a symlink to it so Claude Code discovers them. |
| `.claude/settings.json` | Imports the shared skill plugins from [`csarkosh/skills-general`](https://github.com/csarkosh/skills-general): `general:doc-preview` (open a markdown doc as a styled page in Chrome; not this repo's `preview`, which previews the site) and `general:search-console` (Google Search Console reports: indexing, sitemap, search performance) and `general-claude:doc-artifact` (publish a doc as a claude.ai Artifact). Change those skills in `skills-general`, not here. On a machine that has never installed them, run `claude plugin install general@csarkosh` and `claude plugin install general-claude@csarkosh`. Codex has no per-repository import: run `codex plugin marketplace add csarkosh/skills-general` and `codex plugin add general@csarkosh` once per machine. |
| `README.md` | Human-facing overview. `LICENSE` is MIT and predates this version of the site. |

## Workflows

- **See a change:** `.agents/skills/preview/scripts/preview.sh` (opens the home page
  from disk; use `--serve` for `/research` and its links) or `--shots` for
  desktop + mobile screenshots of the home page and the newest doc, in
  both the dark and light themes, in `/tmp/csarko-sh-preview/`. After any visual
  edit, look at the screenshots in both themes before calling it done.
- **Publish a doc:** the `publish-doc` skill.
- **Write a Substack post:** the `substack-post` skill outlines a short csarko.log
  post on 1 to 4 published docs, Cyrus writes every sentence, and the skill reviews
  it and suggests spots for humour. Claude never writes the post itself: a Claude
  draft in his voice scored 100% AI on Substack's check
  (`/research/voice-profile-vs-pangram`). His voice profile is
  `~/.config/csarko-sh/voice.md`: outside the repo, never committed.
- **Ship a change:** `.agents/skills/deploy/scripts/deploy.sh`. It verifies the
  deployed home page, `/research` and newest doc byte-for-byte on both
  the web.app URL and csarko.sh. `--preview` gives a 7-day shareable channel
  instead.
- **Change infrastructure:** `terraform -chdir=_infra plan`, then `apply`. Never
  hand-edit the resources Terraform owns.

**Every change is also a quality change.** The standing targets are Lighthouse
100/100/100 with Performance ≥ 95, Mozilla Observatory A+, and a layout that
holds from 320px to 1440px. Preview runs `site-quality`'s checks, deploy refuses
to publish if they fail, and that skill's checklist covers what the script
can't. Adding any script or third-party service (analytics included) has its
own procedure there. Read each skill's `SKILL.md` before using it.

## Where to look: measuring the site

Three sources, each for a different question. **Pick by the question, not by habit.**

| Question | Source | Where |
|---|---|---|
| Who's visiting? How many visits, which pages, where from (referrers), countries, devices, browsers? Which broken links do people hit (404 paths)? | **The admin dashboard**, with BigQuery behind it *(moved from GoatCounter, 2026-10-15)* | https://admin.csarko.sh/csarko.sh/ |
| How does the site do in **Google Search**? Queries people search, impressions, clicks, CTR, average position; whether pages are **indexed**; sitemap status; URL removals; structured-data and page-experience reports | **Google Search Console** | the `general:search-console` skill (`gsc.py index \| sitemap \| perf`) for indexing, sitemap and performance; the rest at https://search.google.com/search-console?resource_id=sc-domain%3Acsarko.sh (Domain property `csarko.sh`) |
| Is the site fast, accessible, SEO-correct and locked down right now? (lab measurements, not visitors) | **`site-quality` checks** | `.agents/skills/site-quality/scripts/check.py --live --lighthouse --observatory` |

- **"Traffic", "visitors", "views", "where are people coming from"** → the admin dashboard.
  **"Google", "ranking", "search results", "indexed", "impressions", "why doesn't my site show up"** → Search Console.
  A referrer of `google.com` in the dashboard tells you a visit came from search;
  *which query* it came from is only in Search Console.
- **Search Console is connected to agents.** The shared
  `general:search-console` skill (in
  [`csarkosh/skills-general`](https://github.com/csarkosh/skills-general), so
  change it there, not here) reads indexing, sitemap and performance data
  through the API with a read-only service account key at
  `~/.config/csarko-sh/gsc-sa.json` (override with `$GSC_SA_KEY`): **outside the
  repo, never committed**. The service account is
  `gsc-reader@csarko-sh.iam.gserviceaccount.com`, a Full user on the property. If
  the key or the grant is missing, `gsc.py` prints the setup steps. Anything
  the API doesn't expose (the aggregate Page Indexing report, Links, Manual
  actions, Removals, Crawl stats, and the "Request indexing" button) is still
  Cyrus opening the dashboard.
- **Visit data is readable by agents too** *(2026-10-15)*: BigQuery answers from the
  command line, `bq query --project_id=csarko-sh` over `csarko_visits._AllLogs` (the
  collector's rows) and `csarko_history.goatcounter_history` (the old hourly counts).
  The SQL the dashboard runs is in `admin/api/queries/`; start from it rather than
  guessing column names. The six visits queries splice the shared bot rule in as `{{bot}}`
  *(2026-11-13)*, so render a file before running it by hand (`renderSql` in
  `admin/api/src/collectors/visits.mjs`; the full command is in `admin/api/README.md`). It needs Cyrus's `gcloud` login; **never commit a key.**
- **Expect small numbers and lag.** It's a personal site. Search Console's
  reports run 2–3 days behind and show nothing for queries with very low volume.
  Its Core Web Vitals report needs real-user traffic volume the site may never
  reach; use the `site-quality` Lighthouse run for performance instead.

**Search Console state as of 2026-09-23** (check these before re-doing any of
them; `general:search-console`'s `gsc.py sitemap` and `gsc.py index` answer the first
three from the command line):
- Domain property verified through the apex TXT `google-site-verification=…` in
  `_infra/main.tf`. Removing that value un-verifies the property.
- Sitemap `https://csarko.sh/sitemap.xml` is **fetched**: last downloaded
  2026-09-22 UTC (the API reports UTC, so it reads a day ahead of an evening
  Eastern session), 0 errors, 0 warnings, and the copy Google holds lists all 16
  live URLs, so it needs no resubmit. `gsc.py sitemap --resubmit` asks for
  a refetch (the only write the skill makes, and the only way to hurry one);
  Google still refetches on its own schedule, usually within a day or two.
- **Indexed:** `/`, `/film`, `/games`, `/research`,
  `/research/stylized-shader-looks` and `/research/babylon-material-plugin-traps`.
  Not yet: the other ten `/research/<slug>` docs. Of those, six still have their
  old `/docs/<slug>` URL indexed, so they stay findable through the redirect
  while Google moves them over. `/research/browser-coop-netcode` and
  `/research/ai-short-film-generation` were crawled and passed over ("Crawled,
  currently not indexed"): that is Google's call, not a fault on the page.
- **Request indexing clicked, 2026-09-23, on all ten unindexed docs.** Don't
  click them again: a second click on the same URL buys nothing. Check back with
  `gsc.py index` in a few days, and spend future clicks on new docs only.
- **Docs moved to `/research`, 2026-09-17.** `/docs` and every `/docs/<slug>`
  301 to `/research` and `/research/<slug>` (`firebase.json` `redirects`), and
  the sitemap lists only the new URLs. Google transfers the old URLs' indexing
  to the new ones as it recrawls the redirects; expect both to show in reports
  for a few weeks.
- A Domain property covers **every host** under `csarko.sh`, so search reports
  still carry rows for the retired subdomains and the old React site's
  `/contact` and `/projects`.
- Temporary removals submitted for the retired subdomains `readme-viewer`,
  `babylonjs-fps-demo`, `shooter`, `fps`, `webgl` (all `*.csarko.sh`, "remove
  all URLs with this prefix"). They lapse around 2027-03. They shouldn't need
  renewing, since those hosts no longer resolve.
- After a meaningful content change or a new doc, use URL Inspection → Request
  indexing for the changed URLs (`https://csarko.sh/`, `https://csarko.sh/research`,
  `https://csarko.sh/research/<slug>`).

## Content rules (Cyrus's standing preferences)

- **No email address or phone number anywhere on the page.** He doesn't want
  spam. Contact goes through LinkedIn (the primary button), GitHub and
  YouTube (*the YouTube chip was added with the `/film` page, 2026-09-17*).
  **No Substack link anywhere on the site** *(Cyrus, 2026-11-05: it has no posts,
  and visitors were clicking out to an empty blog)*: not a hero chip, a Contact
  button, the JSON-LD `sameAs`, nor the docs' "New research as it lands" line.
  Bring it back only once csarko.log has posts and he asks.
  `deploy.sh` enforces this and refuses to publish otherwise. The one exception
  *(Cyrus, 2026-12-24)*: `support@csarko.sh` on the account and legal pages
  (`accounts/`).
- **Dark and light themes, chosen by the visitor's system setting, no toggle**
  *(Cyrus, 2026-09-14; it was dark-only before)*. Dark is the default. The light
  theme is the same shore in the morning. See "Theme tokens".
- **Facts come from his résumé.** The canonical source is
  `~/Documents/Resume/resume_build.docx`; decisions and confirmed numbers are in
  `~/Documents/Resume/AGENTS.md`. Don't introduce a number or claim that isn't
  there. In particular: GEM is not profitable; titles are "Senior Software
  Engineer" (he was the *de facto* lead — say "engineering lead" in prose, never
  "Tech Lead" as a title); Voice AI was sunset, so never imply it's still running.
- **Frame him as a lead**, not a supporting engineer.
- **Pitch: an engineering lead on distributed systems and AI products** *(Cyrus,
  2026-10-08, to match his résumé and interview targets: senior or Staff IC with
  engineering-lead scope, NYC; see `~/Documents/InterviewPrep/AGENTS.md`)*. The
  title stays "Senior Software Engineer" (eyebrow, `<title>`, JSON-LD
  `jobTitle`); the prose opens "Engineering lead with 9+ years…", as the résumé's
  summary does. The hero names the production LLM pipelines with evals and the AI
  agents adopted team-wide, and puts generative AI for film and games "on the
  side". The search description, share card, `og`/`twitter` descriptions, JSON-LD
  `description` and the doc pages' "Written by" bio all lead with distributed
  systems and AI products. **None of them names DoorDash** *(Cyrus, 2026-10-08:
  he doesn't want his name tied so tightly to DoorDash; visitors see it in the
  Experience list and on LinkedIn)*. Before 2026-10-08 the hero and metadata said
  he was "the founding engineer and lead on several zero-to-one products at
  DoorDash", then briefly that he was exploring generative AI for film production
  and game development; the film-and-games clause is the side note now, not the
  pitch.
- **The Experience section stays high-level** *(Cyrus, 2026-09-11)*: for each role, a
  short description of the product and his general role on it, plus tech tags.
  **No metrics, customer names, or accomplishment bullets** (ARR, merchant counts,
  call volumes, ~20x, McDonald's, Unilever…). Those details live in the résumé only.
  GEM's and Voice AI's lines name the work a Staff loop asks about (the LLM
  pipeline and its evals, the AI agents, AI order-taking) without numbers
  *(2026-10-08)*. He did not lead Voice AI's pivot to AI: he led AI order-taking
  from prototype to first production traffic and on to peak scale *(2026-10-26)*.
  Say "prototype", never "demoware". GEM is **Guest Experience Management** *(Cyrus, 2026-10-26; DoorDash's
  public product page uses the same name)*, never "Guest Reputation Management". **No "Founding engineer"** in GEM's or Voice AI's line *(2026-10-26,
  from a review of ~170 recruiter messages: it drew seed-stage founding pitches, while the target is
  Staff-level IC roles at large companies)*: they open "Engineering lead for …" and name the scope
  (technical direction, team growth, design reviews, on-call and SLOs), still without numbers.
- **The hero tiles are a "Now" snapshot**, deliberately about him rather than
  DoorDash metrics: **Leading / Working / Building / Filming** *(2026-10-08:
  "Leading" added first: "Zero-to-one AI products, hands-on from the first
  prototype to launch, 100x scale, and beyond" (his wording; the "100x" is
  GEM's growth from prototype in merchants, review volume, AI replies and traffic,
  confirmed 2026-10-09 and on the résumé). Keep it hands-on: a version listing design
  docs, design reviews and SLOs read as if he did no development work; the "Based in" tile was dropped since the eyebrow already says
  New York)*. An earlier "What I care about" version was tried and replaced. The
  Filming tile was **Writing** (csarko.log on Substack) until 2026-09-20, when Cyrus
  asked for it to highlight his YouTube channel instead: it links `@csarkosh` to
  https://www.youtube.com/@csarkosh. The Substack chips came off on 2026-11-05.
- **No em-dashes in page copy**; commas, colons, semicolons.
- **Motion follows Google's Material 3 motion guidance** *(Cyrus, 2026-10-29; standing rule for
  the public site and every admin page, Day Hike's included)*: nothing that appears, disappears,
  opens, moves or changes size does so in one frame. Use the shared motion tokens only (the
  `--md-easing-*` and `--md-duration-*` properties on `:root` in `public/index.html`, which the
  generated pages and the admin's `theme.css` copy), never a bare `ease` or a hand-picked time: things
  arriving decelerate, things leaving accelerate and take less time than their entrance, anything that
  stays on screen moves on the standard curve; 150 to 200 ms for small changes, 300 to 400 ms for
  anything that crosses space. A folded section opens as an accordion; a filtered list glides; a
  swapped view cross-fades or fades through; something dragged follows the pointer directly. Under
  `prefers-reduced-motion: reduce` every duration is zero and nothing waits on an animation. Motion
  never adds a layout shift the change would not have had: a card's height changes only by easing.
  Design: `docs/superpowers/specs/2026-10-29-motion-design.md`.
- **The home page's sections** *(Cyrus, 2026-10-08)*: `01 / Experience` (`#work`),
  `02 / Education` (`#education`, the University of Washington card, "Where I
  studied") and `03 / Contact`; the nav's heading links are `Work · Education ·
  Contact`. **The Notes section was dropped too** *(Cyrus, 2026-10-09)*: the
  research docs are reached through the nav's `Research` link, and the home page
  no longer lists any (its `generated:docs` block and `homeSection()` are gone).
  **The Projects and Skills sections were dropped** on 2026-10-08 at his request: Projects (Day Hike, `game-dayhike`,
  `electron-gamepatch` and the `csarko.sh` card) is covered by the store and the
  hero's Building tile, and Skills by the Experience section's tech tags. Don't
  bring any of the three back unasked. If a card about the code ever returns: `game-dayhike`
  is **GPL-3.0** *(licence added 2026-10-13 at Cyrus's request; it had none before, and was
  a "Public repo" rather than "Open source" until then)*, and **the asset pipeline is being
  commercialized**: it is not in that repo and is never described as open source or as part
  of it. The public list of the games is **the store**
  (nav: `Store`), built from `docs/games/*.md` with the films, one file per game.
- **The blog is "csarko.log"** at `https://csarko.substack.com/`. It has no
  published posts yet; Cyrus will publish once Day Hike is ready to publicize.
  Posts that introduce the research docs go through the `substack-post` skill
  *(added 2026-09-23)* and are logged in `docs/substack/posts.json`.
- **Docs** *(added 2026-09-15)*: research notes and specs at `/research`
  (*moved from `/docs`, 2026-09-17; the old URLs 301 to the new ones*; the nav
  calls the page `Research`; the page's own H1 is "Research & notes" and its eyebrow
  "Research"; its lead and search description say the docs are deep research Cyrus did with
  Claude for his projects, shared for anyone working on the same problems *(Cyrus, 2026-10-26;
  `INDEX_LEAD` and `INDEX_DESCRIPTION` in `docs_lib.mjs`)*, *renamed from "Research & docs" / "Docs", 2026-09-16; the eyebrow
  was briefly "Notes"*. Only the URL moved: the sources stay in `docs/published/`
  and the code still calls them docs; the home page has no section for them
  since 2026-10-09), copied
  into `docs/published/` as `<YYYY-MM-DD>-<slug>.md` (the published copy is the
  source of truth; the URL is the slug, without the date). The page copy rules
  apply (no email, phone or em-dashes): the build rejects em-dashes in
  `docs/published/`, `docs/games/`, `docs/apps/` and `docs/films/` alike, and `deploy.sh` rejects email
  addresses and phone numbers (its scan covers `public/*.html`, `public/research/*.html`,
  `docs/published/*.md`, `docs/games/*.md`, `docs/films/*.md`
  and `docs/apps/*.md`). Docs
  from private repositories such as `magicpixel.ai` need Cyrus's OK per doc, and
  never describe the commercial asset pipeline. Launched with
  `stylized-shader-looks`, from `game-dayhike`. **A doc page is built for the skim, and to send
  its reader on to the project it was written for** *(2026-10-23; rebuilt for Cyrus, 2026-11-13,
  after a four-week review of real visits: median engaged time on a doc 21.5 s, 91% of visits
  never opened a second page, the boxed Keep reading block got 1 click and Read next 0 in 172
  page loads, and no doc linked its app or its film; research
  `docs/superpowers/specs/2026-11-13-doc-reading-and-funnel-research.md`)*: its description under
  the title; for a doc in a series one line, "Part 2 of 3 in <name>" with short Previous and Next
  links (both directions from the top of the page, Cyrus 2026-11-12; it never wraps, so on a
  phone the links drop their arrows and a long name still gives way to an ellipsis); the opening
  as Question, Short answer and What that leaves open (the build stops on a label that is nearly
  one of the three, since the page finds them by their spelling);
  then **the product line**, one plain paragraph with one link to the doc's `project:` (a game's
  play address "Play it in your browser, no install", an app's page "See what it does", a film
  "Watch it on YouTube"; `project: none` gets no line; the link is words alone, with no arrow
  mark even to YouTube, and its last three words stay together), after the last of those labelled
  paragraphs and never before the Short answer, in the doc's own `project-line:` or a sentence
  built from the project's title and `blurb:`; key numbers; an "In this doc" list only where the
  contents rail is not showing (below 1060px), with no box and no rule above section 1; claim
  headings, figures (`assets/research/<slug>/`), tap-to-open term definitions; a **What next**
  section right under the last section and before Sources, in the text column with no box, card
  or pill: the doc's `closing:` with the project's link, up to three next docs each worded as the
  question it answers (`asks:`, the next part of its series first, then `related:`, which names
  up to three; the list never holds more than three, so a doc with a next part shows two of
  them), its place in its series with Previous and Next by title, and the feed; one line after the author box
  (the project's link, the next question, All research); and an Atom feed at
  `/research/feed.xml`. A link to one of the site's own hosts (csarko.sh, games, apps, donate, films, store)
  opens in the same tab, so Back returns to the doc; links to other sites keep their new tab.
  A sentence reached by a text-fragment link wears the accent tint (`::target-text`), and a
  heading reached by a link clears the sticky nav. The header carries the doc's pills, on the first screen *(Cyrus, 2026-11-15: the product line alone did not make the
  link out to his apps, films and game prominent enough; it should look like The Well's Watch pill)*: one accent pill
  under the title, the Watch pill (`watch:`) on a doc about another video (The Well keeps its own alone), else the
  project's, in the words of the doc's `pill:`, required with a project and written for the doc, not the project
  (*Cyrus, 2026-11-15: "The hyperlink text need to contain something relevant to the article"*: always "See the <what
  the doc explains> in <the project>", Cyrus the same day: "I like the 'See the ... in Day Hike →' phrasing. Make
  them like that", so "See the night mist in Day Hike", "See the voice in The Last Trail"; at most
  60 characters, plain, no end mark, the arrow joined to its last word; and **one line at 320px** (Cyrus, the same
  day: "The pill link only looks good for single line text. Multi line looks ugly"), which `check.py`'s pill check
  measures in Chrome on every doc: about 30 characters, so "See the night mist in Day Hike" and not more), sent as
  `top-<project slug>`; the product line, What next and
  the line after the author box keep their plain links. **A doc about a small creator's work links their work,
  never his** *(Cyrus, 2026-11-15: "For articles about other author's work, it should always link to their work
  and not mine: The Well, Evillica"; and the same day, a creator "small enough to be small business" gets the
  link to support them, while one large enough that his traffic does nothing (Remedy's Alan Wake, OpenAI's Codex)
  does not, and the doc links his project instead)*: its `watch:` is that film, or the creator's channel (`youtube.com/@<name>`)
  for a doc about several of their videos (Evillica's), so it carries their pill and no `pill:`; The Well, the
  Evillica doc and the XCVmind short taken apart in reverse-engineering-an-ai-horror-short do. A doc that reviews
  a wide range of authors' works (the Horror craft series) links his project's pill. `project-line`, `closing` and `asks` are plain text, printed as written (the build refuses
  Markdown in them), and the first two date their present as the body does. `project` stays
  optional in the build until every doc carries it; making it required is
  one flag, `FIELDS.project` in `docs_lib.mjs`. The `publish-doc` skill's "Write for the skim"
  and "The project a doc belongs to" have the rules. **A doc dates its present** *(Cyrus, 2026-10-23)*: never a
  bare "today", "now" or "currently", always "as of <published date>", so its wording never goes
  stale as the game moves on (publish-doc, "Date the present"; the build refuses it from
  2026-10-24). **Every doc carries `categories:`**
  *(Cyrus, 2026-10-13)*: one to three of the fixed set in `docs_lib.mjs`
  (`CATEGORIES`: Distributed systems, AI, Rendering, Worlds and terrain, Game design,
  Film, Tooling), which are the filter chips above the list on `/research` (**single select**
  since 2026-10-29, Cyrus: radios, "All" a reset button; the list filters
  through CSS `:has()`) and the tags on each card. **No Start here row** *(Cyrus, 2026-10-29;
  it led the page from 2026-10-18)*: every doc is in the one list, and the build refuses a
  `featured:` field. **A filter is a link** *(Cyrus, 2026-10-29)*: `/research?filter=ai`
  (the chips' values, the category slugs; a link naming several opens on the first) opens with that chip checked, and checking a chip
  writes it into the address bar; that is `assets/filters.js`, the research index's one script, so
  without it the chips still filter and a link just opens unfiltered. The build refuses a doc without them or with a
  name outside the set; the `publish-doc` skill says which to give a doc.
- **The store is the list** *(Cyrus, 2026-12-30: "I also want the \"Projects\" link replaced with a
  \"Store\" link. The old \"Projects\" link should redirect to the new \"Store\" page. The link order
  should be: \"Research\", \"Store\".")*: the nav is `Research`, then `Store` (`PAGE_LINKS` in
  `docs_lib.mjs` and `public/index.html`), the Store link to https://store.csarko.sh/ in the same tab,
  counted `nav-store`. From 2026-10-26 the games, apps and short films were on one page,
  `csarko.sh/projects`, and before that on `/apps`, `/film` and `/games`; all of those 301 to the
  store (`firebase.json`; `check.py --live` checks it), and the stable pictures under them keep
  answering. **The apps are listed nowhere** *(Cyrus, 2026-12-30: "Leave them out. I want to
  down-play the apps and focus more on the films and games because I find those to be the best
  quality right now.")*: no Apps section, link or list; their own pages on apps.csarko.sh and the
  research docs' links to them stay. Games and films stay in `docs/games/` and `docs/films/`; a
  slug is unique across those two and `docs/apps/` (it is a card's `#anchor` and a picture's
  `/projects/<slug>.jpg`), and `order:` (1 first, *most proud first*) is unique among the games and
  among the films; a title without one follows, released newest first. **Each card's copy says how
  AI built it or is part of it** *(Cyrus, 2026-10-26)*: claims come from the project's own repo
  (its commits are co-authored by Claude, its README), and a card may link the research doc behind
  it. The front matter `description` stays a plain statement of what the project is: an app's is its
  apps.csarko.sh page's lead and title too. A card has one link stretched over it, "Play in your
  browser" (`play-<slug>`) or "Watch on YouTube" (`watch-<slug>`). **A film card carries the horror
  notice under its title**, "Contains horror imagery that some viewers may find disturbing."
  (`FILM_NOTICE`, bold, `--warning` yellow, with an icon), since the card is a link one tap away.
  **A film has no `warning:` field**; the key is rejected outright. **The home page carries no
  projects section** (dropped 2026-10-08; don't bring it back unasked): the nav's `Store` link is the
  way in. The films live on his YouTube channel **https://www.youtube.com/@csarkosh**, which the home
  page links from the hero chips, the Contact chips and the JSON-LD `sameAs`. **Pictures are
  self-hosted**: a poster's source frame is under the site-quality skill's `assets/films/`, a game's
  cover under `assets/apps/`, and `build_assets.py` emits the hashed AVIF/WebP/JPEG set, so the
  store makes no third-party request.
- **Buy me tokens** *(Cyrus, 2026-10-30; spec `docs/superpowers/specs/2026-10-30-donate-site-design.md`)*:
  each project with a shipped door on donate.csarko.sh carries one quiet line to it, the icon and
  the words "Buy me tokens", once per page: (never on a card that lists projects, Cyrus 2026-10-31: the line reads as asking there), as the one quiet line right under its apps.csarko.sh page's floating bar, set to the right (it was in the bar between GitHub and the version until 2026-11-01, when Cyrus had the bar cut to the name and the Install pill, the licence, version and GitHub going to the footer), and in its
  repository's README as exactly this line, the last before the licence section, with the
  project's own door in place of `/arkos`:

  ```markdown
  [<img src="https://donate.csarko.sh/icon.svg" alt="" height="16"> Buy me tokens](https://donate.csarko.sh/arkos)
  ```

  An apps page drops that line from the README it renders (`prepareReadme` in `apps/product.mjs`),
  so the bar's is the page's one. Nothing that reads as asking: no banner, modal, toast, nag,
  animation, counter or second mention, and a placement that would convert better by being louder
  is still wrong.
- **Breadcrumbs** *(added 2026-09-15)*: every generated page carries a trail
  under the nav (`Home › Research › <title>` on a doc, `Home › Research` on
  `/research`); the home page, `404.html`
  and the standalone app pages on apps.csarko.sh carry none.
  A doc page's eyebrow is therefore the date alone, not `Research · <date>`. The
  trail and the page's `BreadcrumbList` JSON-LD are one array in `docs_lib.mjs`
  and `check.py` fails the build if they drift apart; see `site-quality`,
  "One trail, two places".

## Admin pages (standing rule, Cyrus 2026-10-12)

**Everything under `admin/` is a csarko.sh page: styled like https://csarko.sh and
held to the same requirements, except SEO and search indexing.** When you touch
anything related to the admin pages in this repo:

- **Same look.** The site's theme tokens (both blocks, copied at build time from
  `public/index.html` by `admin/build.mjs`, never retyped), Alegreya Sans and JetBrains Mono
  self-hosted from the same hashed font files, the 1120px `.wrap` and the nav bar
  shape, dark and light by system setting with no toggle. A new colour is a token in
  both blocks, 4.5:1 on its surface in both themes; a chart's series colours (the
  `admin:palette` block pair in `theme.css`, `--cat-1` to `--cat-10`, `--prov-1` to `--prov-6` and
  `--proj-1` to `--proj-5` (Commercial is the fifth, 2026-10-30), the Billing page's categories, providers and projects; `--cat-10` and `--prov-6` are one orchid, Claude Code's own tone in the categories and the providers alike, so it reads as its own series rather than folding into Other, *Cyrus 2026-10-29*; `--income`, the Donations chart's lone series, is the accent, since the twelve spend tones fill the hue wheel and income is the site's own, *2026-10-30*) are marks that text never wears, so they clear
  3:1 on their theme's surface and the colour-blind separation the dataviz validator checks,
  not 4.5:1 *(Cyrus, 2026-10-29)*; `check.py --admin` holds both. No em-dashes, no email address or
  phone number.
- **One chrome, every page** *(Cyrus, 2026-10-13)*. The nav holds the wordmark and, at
  the right, the account: a round profile button whose menu is the signed-in name and
  email, then **Billing** (the cloud-spend page, `/finance/`, which is the account's own
  page and not an app, so it is `listed: false` in `apps.json` and the index shows no card
  for it) and Sign out, every line on the same left edge and no Live or Sample badge
  *(Cyrus, 2026-10-29; the badge was there from 2026-10-13)* (`auth.js`, `accountMenu`; the
  shell renders it, every page calls it). It carries no app links: the trail under the nav, `Admin › <app>` in the
  research page's style (`.crumbs`), is the way back to the index, which carries none. An
  app's page (Day Hike's, built in its own repo) wears the same markup, nav, trail and page
  head included, with a `generated:head` block that `admin/build.mjs` fills after
  `admin/deploy.sh` has pulled the bundle. The old aside under the page head is gone.
- **Never blank** *(Cyrus, 2026-10-13)*. Every card is on the page at once as a skeleton
  the shape of what it waits for, fills on its own as its queries answer, and shows its own
  error line in place; no page waits for its slowest card, and no error replaces the whole page.
- **Never jumps** *(Cyrus, 2026-10-29)*. The skeleton is Material's
  (mui.com/material-ui/react-skeleton): each part the shape of the content it stands for (text
  lines, pills, stat tiles, labelled bars, table rows, a chart, list entries, folds) in a tint of
  `--text`, pulsing, still under reduced motion (`charts.js` `skeleton()`, each card's
  `skeleton:` spec sized to what it really holds; `theme.css` `.skel`). A card also remembers the
  height it last had in each view (page, query, width to 40 px) in localStorage
  (`admin:hold:…`): `hold()` keeps a waiting card at exactly that height and `settle()` lets
  it go and remembers it, so a view seen before loads with nothing moving, and a range change
  holds a card at its height instead of collapsing it (every host page, the Billing page's nine
  cards included). A chart keeps its own height from its first
  draw. Where a card's height does change (a view never seen, a range or a chip whose content is
  another size), it eases there, and what it remembers is the height it ends at, measured before
  the ease and never during one (`settle()` skips readings while anything in the card eases its
  height); a card not yet drawn takes its height at once. Day Hike's page does the same in its own
  repo (`client/src/admin/hold.ts`, the same keys, the host's `.skel` classes), so a change to
  those classes is a change to its page.
- **Motion is `motion.js`** *(2026-10-29; the rule is "Motion follows Google's Material 3 motion
  guidance" above)*: the shared module every host page uses (`admin/README.md` has its API).
  Every fold (`charts.js` `folded()`) is an accordion: a `<details>` still, so the keyboard,
  screen readers and find-in-page work as before; a click while it moves is taken once it settles,
  so a fold ends as the last click asked, and a fold opened by the browser or a script just opens.
  A card's content fades in over its skeleton; a range or Whose change fades it to the skeleton
  first. Every host page does this: the index, csarko.sh's, Games', Arkos IDE's and Billing's (`/finance/`,
  whose range row, its subscription Save and its many folds move the same way; it has no chip
  rows, and its charts' tooltips are `charts.js`'s own). A chip-filtered list (csarko.sh's journeys, Arkos's sessions: `charts.js`
  `filteredList()`) glides, each entry matched by its own fields, and a chip that swaps a drawing
  (Arkos's paths) cross-fades. The account menu grows from the button's corner and is inert while
  it fades out; tooltips fade and lift in and glide between marks; the sign-in gate and the page
  swap with a fade through. `check.py --admin` drives all of it in headless Chrome on `?preview`,
  under reduced motion too (the Billing page's folds, range change and menu included), and checks
  that a warm reload moves no card on the index, csarko.sh's, Games', Arkos IDE's or Billing's page.
- **What Day Hike's page takes from the host** *(2026-10-30)*. It loads `/theme.css` and ships on
  its own schedule, so whichever of the two deploys first, the other's live bundle must still work.
  It depends on: the `--md-easing-*` and `--md-duration-*` tokens (its `motion.ts` reads them off
  `:root`), the `.skel` classes (`.skel`, `.skel-tiles`, `.skel-tile`, `.skel-list`, `.skel-trow`,
  `.skeleton`), `.tooltip` (its look and `display: none` only: its live bundle shows one with an
  inline `display: block`, its new one with its own `.tooltip.on` rules in `admin.css`), the
  `.tiles`/`.tile` grid, `.card`, `.status`, `.sr-only` and the shared nav and trail. So the host's
  tooltip fade is scoped to its own tooltips (`.tooltip.fades`, set by `charts.js` `tooltip()`), and
  a change to any of these classes is a change to Day Hike's page: `check.py --admin` checks that a
  bare `.tooltip` shown with `display: block` is visible.
- **Same bar.** Lighthouse 100 on Accessibility and Best Practices, Performance ≥ 95,
  a layout that holds from 320px to 1440px, a strict CSP and the same security
  headers. No third-party script, with one documented exception: Google's sign-in
  (`https://apis.google.com` in `script-src`, Identity Toolkit and Secure Token in
  `connect-src`, `frame-src 'self'` for the auth iframe); the Firebase Auth SDK itself
  is bundled and self-hosted (`admin/public/vendor/`). The only other cross-origin
  requests are to the app APIs listed in `admin/public/apps.json`, and Firestore
  (`https://firestore.googleapis.com`, an app's `views` or `saved`; *2026-11-11*): the Billing
  page's views, rewritten hourly, and the csarko.sh, Games and Arkos IDE dashboards' saved answers, each
  the last live answer to the same request, which a card draws at once and then cross-fades to the
  live one if it differs (*Cyrus: "instant, then live"*). Both are read with the reader's ID token
  under rules that let the allowlist read those two collections only; `admin/CONTRACT.md`, "Saved
  answers" and Finance's "The views".
- **Not a target.** Indexing: the pages carry `noindex, nofollow`, `admin/public/robots.txt`
  disallows everything, there is no sitemap entry, JSON-LD, Open Graph card or canonical,
  and the Lighthouse SEO score is ignored. `check.py --admin` runs the checks that
  apply; `admin/deploy.sh` refuses to publish if they fail.
- **Access** is Google sign-in through Firebase Auth on project `csarko-sh`, served from
  `admin.csarko.sh` itself, with an email allowlist (`admin_emails` in the git-ignored
  `_infra/terraform.tfvars`, the `ADMIN_EMAILS` env on every app API). Every app API
  verifies the ID token (issuer `https://securetoken.google.com/csarko-sh`, audience
  `csarko-sh`, `email_verified`) and the allowlist; no list, no admin routes. The sign-in
  is the one documented exception to "no third-party request": the popup flow talks to
  Google's Identity Toolkit, and the CSP allows exactly that. An app is tracked by one
  entry in `apps.json` and two routes on its API, `GET /admin/kpis` and
  `GET /admin/query/<name>?days=N` (the contract is `admin/CONTRACT.md`); the page sends every request its reader's zone as `tz`, and every day and clock on it is that zone's *(2026-10-22)*, except where the data's own day cannot be re-cut (Arkos's once-a-day checks, Search Console's Pacific dates), which the cards label. GitHub metrics
  cover **every public, non-fork repository of the account** (`GITHUB_OWNER`, found by
  listing it, which can only name public ones; *all of them rather than a fixed list,
  Cyrus 2026-10-13*), never a private one.
- **The slow sources run once a day, never on a request** *(2026-10-13, after the index
  card took 29 to 60 s)*: a Search Console URL inspection is 5 to 7 s a URL and a
  PageSpeed run longer, so the daily snapshot inspects the sitemap and runs Lighthouse
  and stores both; `health` and `search` read the snapshot and inspect live only before
  the first one exists. They read the newest snapshot *that holds* the part, never just the
  newest document *(2026-11-11)*: Modal's job opens each day's document ten minutes before the
  snapshot fills it, and on a day the snapshot failed that document held Modal's part alone, so
  Health and Search inspected 33 URLs live, 27 to 54 s a load (2026-10-30 to 11-01). Every other collector answers in under a second and is cached
  five minutes. Day Hike's BigQuery queries cost about a second each of fixed job
  overhead, in parallel.
- **No cookies anywhere**: Firebase Auth keeps its session in IndexedDB. Admin sets none, but since
  2026-12-27 it is sent `cs_account`, the signed-in mark's cookie, by a browser that is signed in at
  accounts.csarko.sh, as every csarko.sh site is; nothing in admin reads it.
  Screenshots in both themes (`admin/preview.sh --shots`) are looked at before a visual
  change is called done.

## Analytics: how lib-visits is wired in

*(2026-10-15, after GoatCounter's outage that day; this is the end state, and the
cutover deploy is the step that makes it live. GoatCounter, set up 2026-09-11, was
dropped because its host went down and took the numbers with it.)*

- **[lib-visits](https://github.com/csarkosh/lib-visits)** (public, GPL-3.0-only; the client is
  tag `v0.5.0` since 2026-11-01, `v0.2.0` from 2026-10-15; the collector is `v0.7.0` since 2026-11-21, `visits/deploy.sh`) is Cyrus's own analytics: two small scripts and a collector. The collector writes each visit's city (`s.cc`, `s.rg`, `s.ct`, `s.la`, `s.lo`, DB-IP City Lite, v0.6.0) and network (`s.an`, `s.ao`, `s.nk`: the AS number, its owner and `cloud`, `vpn`, `relay` or `tor`, DB-IP ASN Lite and the Tor exit list, v0.7.0), never the address; and Chromium's connection hints (`s.ect`, `s.rtt`, `s.dl`, `s.sd`), which every page asks for with `Accept-CH: ECT, RTT, Downlink, Save-Data` in `firebase.json` (csarko.sh, apps and donate; *2026-11-21*). No cookies,
  so no consent banner. The only storage is the visitor's own `#visits-off` opt-out. That is the counter
  alone: since 2026-12-27 signing in at accounts.csarko.sh sets two cookies, and one of them, `cs_account`,
  can be read on every csarko.sh site and opens nothing (`accounts/src/cookies.mjs`).
- **Configured in one place:** `.agents/skills/site-quality/site.json`
  (`analytics.provider` is `visits`, `endpoint` is `/v`). `generate-assets.sh` derives the
  two `<script>` tags on every page, the CSP (`script-src 'self'`, `connect-src 'self'`,
  `img-src 'self'`: no third-party origin at all) and `check.py`'s allowlist from it.
  Don't edit any of those by hand. Set `provider` to `null` and both scripts and every
  event go away together.
- **The scripts are vendored unmodified** at
  `.agents/skills/site-quality/assets/vendor/visits.min.js` (3,053 B) and `vitals.min.js`
  (995 B), each with a provenance line (tag, licence, sha256) that `strip_comments` drops
  before hashing, so the served, content-hashed file is byte-identical to the tag's.
  The vendoring command:

  ```bash
  LIB=~/Projects/lib-visits; git -C "$LIB" checkout -q v0.5.0
  for f in visits vitals; do
    { printf '// lib-visits v0.5.0 (GPL-3.0-only), client/dist/%s.min.js, sha256 %s\n' "$f" "$(shasum -a 256 "$LIB/client/dist/$f.min.js" | cut -c1-64)"; cat "$LIB/client/dist/$f.min.js"; } > .agents/skills/site-quality/assets/vendor/$f.min.js
  done
  git -C "$LIB" checkout -q main
  ```

  To bump the client, repeat this with the new tag, run `generate-assets.sh`, and commit
  the vendored files, the hashed assets and the pages together; `check.py` refuses a page
  whose hash is not the vendored file's.
- **The beacon is same-origin.** `firebase.json` rewrites `/v` to the Cloud Run service
  `csarko-visits` (`us-west1`), so there is no CORS, no preflight and no new origin in the
  CSP. `.agents/skills/site-quality/tests/firebase.test.mjs` pins the rewrite and fails if a
  file in `public/` would shadow `/v`. The service is Terraform's
  (`_infra/modules/gcp-visits`); the image is built from the lib-visits tag by
  `visits/deploy.sh`.
- **One visit across every host** *(Cyrus, 2026-11-01: "so we can follow the full user
  journey")*: apps.csarko.sh, donate.csarko.sh and store.csarko.sh carry the same two scripts (their
  builds copy the hashed files from `public/assets`), each host rewrites its own `/v` to the collector,
  and the collector's `--origin` list (`origins` in `_infra/main.tf`) names them. lib-visits
  keys a visit on the day, the address and the browser, never the host, so a person who clicks
  an app's link in a research doc, reads its page, tips on
  donate.csarko.sh and comes back from Stripe to `/thanks` is one visit in the dashboard: the
  Journeys card shows a step on another host with its host (`apps.csarko.sh/ide-arkos`), the
  Pages card names such a page the same way and checks it against that host's own sitemap, and
  the Events card has the new kinds (`get`, `download`, `promo`, `tokens`, `release`, `source`;
  `tier`, `pay`, `tipped`, `back`; `admin/CONTRACT.md`). A referrer from csarko.sh onto a
  subdomain counts as `external` with host `csarko.sh`, which `referrers.mjs` groups as `own`.
  **The game too** *(Cyrus, 2026-11-01: "Include my game too so I can track what pages they went
  on")*: games.csarko.sh is in the collector's `--origin` list (`games_domain_name`), and Day
  Hike's page (its own repo, `client/index.html`, the client vendored by `tools/vendor-visits.mjs`)
  posts straight to `https://csarko.sh/v` with its origin, since its Firebase site is another
  project's and can have no rewrite of its own; each screen of the game is a route it reports with
  lib-visits' `visits.page()` (v0.5.0), so a journey shows `games.csarko.sh/dayhike/`, then
  `/dayhike/party/<id>`, `/dayhike/game/<token>`, each tagged `in app`. Cyrus's addresses are the
  collector's ignore list, so his own plays never enter a journey; the game's own telemetry marks
  them `owner` and its admin card shows the errors they meet.
  **A journey is a visitor, not a day** *(Cyrus, 2026-11-01: "make sure returning visitors are
  included in the same journey")*: the collector runs with lib-visits' `--visitor` (`visitor = true`
  in `_infra/main.tf`), writing `s.vid`, a hash of the address and browser keyed on its secret
  alone, which holds across days; `journeys.sql` groups by it, orders the journeys by their last
  activity, and the card marks each step the visitor came back to after 30 minutes or more away
  (`back`, a "Came back · 2 d 4 h later" node, a "came back N times" chip). The Visitors card's
  counts stay daily visits. The trade: the collector's log now links one browser's days for as
  long as its address holds; lib-visits' README and spec say so, and it is off by default there.
- **Where the rows go:** the collector logs one row an event to the log bucket
  `csarko-visits`, with Log Analytics on, linked as the BigQuery dataset `csarko_visits`
  (query `csarko_visits._AllLogs`). GoatCounter's history was backfilled to
  `csarko_history.goatcounter_history`; the admin dashboard reads both, joined at the
  cutover instant.
- `localhost` and `file://` previews are never counted. The 404 page counts too (the
  path shows the broken link). **Cyrus's own visits are never counted either** *(2026-10-15)*:
  his home addresses are the collector's `--ignore-ips`, set as `visits_ignore_ips` in the
  git-ignored `_infra/terraform.tfvars` (the repo is public; beyond that file they reach only the Cloud Run revision's args and the Terraform state, both private to the project, and the list is sensitive, so a plan shows the service's args redacted),
  and the collector answers their beacons without writing them (an app's reports and checks from
  them are written, marked `s.own`, since lib-visits v0.4.0: Cyrus's own Arkos use, kept apart). When his address changes,
  update the list there and `terraform apply`. Lighthouse runs (`check.py --lighthouse`) name
  themselves in their user agent, so the collector flags them as bots. So is a browser whose
  client hints name it `HeadlessChrome` under a phone's User-Agent *(lib-visits v0.4.1,
  2026-10-22; the dashboard's queries drop that brand too, for the rows before it)*. **Readers**
  *(2026-10-22)*: the Visitors card counts, beside visits, the visits that engaged 5 s or more on
  a page, saw 2+ pages or clicked; the rest are glances, mostly crawlers the bot flag misses
  (one sends a `google.com` referrer from Linux at 1920px with no engagement), labelled and
  hidden by default in Journeys. The rule is in `admin/api/queries/visits.sql` and `admin/CONTRACT.md`. **Crawlers and assistants** *(2026-11-13, after the metrics review: the flag alone let through 178 crawler page loads in four weeks, 357 dashboard visits against 184 real ones)*: beyond the collector's flag and the Headless brand, the dashboard's queries drop a page load whose view reports an impossible device (a viewport larger than headless Chrome's 800x600 screen, a square screen, a viewport that is the whole screen at pixel ratio 1, a phone-width viewport at pixel ratio 1 or on a desktop OS with a phone-sized screen), the Chrome on Linux fleet that arrives from google.com in a 1919x992 or larger window and never sends a leave, and every page load of a visit that opened Day Hike's tooling lobby. The one rule is `admin/api/queries/_bot.sql`; `admin/CONTRACT.md` (Bots, crawlers and checks) lists what it leaves in (27 of the 178, mostly glances) and the few ways it can drop a real reader. Every reached-the-end figure, `read-<slug>` included, is `leave.re` on a page load whose scroll depth reached 50 or more (a crawler that renders the whole page sets `re` without scrolling). A visit with no external referrer and an assistant's tag (`utm_source=chatgpt.com`) is reported under that host in the ai group, not as direct and not in campaigns, and its journey carries `source.assistant`. The Visits tile's sparkline reads stored `visits7` snapshots, and those written before this rule run 1.5 to 1.8 times the live count.
- **Every row's `timestamp` is the event's time** *(v0.2.0)*: the client sends its clock (`ts`)
  and the collector writes `time`, which Cloud Logging takes as the entry's timestamp, so
  beacons arriving together after a cold start keep their order. Rows before 2026-10-15
  evening carry their arrival time instead. A named outbound link sends both its event name
  and its url, so a journey can end on the click.
- **Events** *(unchanged from 2026-10-12, when they were added for the admin dashboard)*:
  clicks out to LinkedIn, GitHub and YouTube count as `out-linkedin`,
  `out-github`, `out-youtube` (`out-substack` too until 2026-11-05, when the Substack links came off; hero chips, Contact buttons and the Filming
  tile's link in `index.html`); the nav's page links count `nav-research` and
  `nav-store` in both navs (never on the page you are on; `nav-projects` from 2026-10-26 to 2026-12-30,
  and `nav-apps`, `nav-film` and `nav-games` before), and the logo counts
  `nav-home` on every generated page *(2026-11-13; the home page's own only jumps to its top, so
  it carries none)*; a game card's "Play in your
  browser" counts `play-<slug>`, a film card's "Watch on YouTube" `watch-<slug>`,
  (`docs_lib.mjs`; `app-<slug>`, the cards' `source-<slug>` and `/projects`' `filter-<kind>` chips ended with that page on 2026-12-30); on `/research`, a category chip
  `filter-<category>` (`filter-all` for All; a click that clears a chip counts too) *(2026-10-18,
  to see what the index's visitors do before they leave)*. All are `data-visits-event` attributes. `read-<slug>` needs no script of
  ours any more: it is derived from lib-visits' `leave.re` (the reader reached the end of a
  doc). **Event names are stable identifiers, not copy:** renaming a button or a URL must
  not rename its series. **On a doc page** *(2026-10-23, after the reading research: real visitors
  spent a median of 16 s on a doc and most flicked to the end; the names below are as of
  2026-11-13, when Cyrus had the page rebuilt)*: the contents count `toc` and
  `toc-rail`, a link in the text to another doc `doc-<slug>`, a part of the doc's series `series-<slug>` (the previous and the next part in the line under the title, *2026-11-12*, and again in What next, where the next part also leads the questions and a part named in `related:` counts the same), a next question in What
  next from outside the series `next-<slug>` (the name Keep reading's cards had), the next question after the author box `end-<slug>`, the link to the doc's project
  `top-<project slug>` for its pill under the title (2026-11-15), `lead-<project slug>` in the opening, `close-<project slug>` in What next and `after-<project slug>` after the author box (four names so the places can be compared; the Events card's "Doc to its project" sums all four; they took the place of the doc page's Play button, so `play-<game>` now comes from the store's card alone, and the dashboard's Events card sums the three as its own tile and bar, "Doc to its project"), the header's watch pill `watch-<doc slug>` (a doc's `watch:` video, *2026-11-12*), a term's definition tapped open `term`, the trail's Home link `crumb-home` and the author box's two links to the home page `author-home`, and the site's own `reading.js` (the one script of ours, doc pages only) sends
  `section` (`d.n`, n 0 for the opening) once a section has sat across the middle of a visible
  screen for 5 s, which a flick never does; the dashboard's Events card lists it as `section-<n>`. The last section stops counting once What next reaches the middle of the screen *(2026-11-13: 30 of 145 reads had logged only the links, the source list and the author box under it)*. A
  doc page now carries about 6,184 B of the 10,000 B script budget. **The store page tells more** *(Cyrus, 2026-12-30, after his TV's browser recoloured it: "The analytics on the page should give you all the info you need")*: `display` (`d.dark`: who recolours the page) comes from `display.js` (site-quality's `assets/`), which every page of csarko.sh loads too since 2026-12-31 and which sends `seen` for the home page's sections; `fronts/seen.js` sends `controller` once one is used and `seen` (`d.at`: a section on screen for 5 s, a card focused for 2); the Journeys card shows them. Campaign tags on links Cyrus posts (`?ref=substack`, `?ref=linkedin`) are
  recorded as the page's query; the site does nothing for them.

## Theme tokens

Defined as CSS custom properties at the top of `index.html`: the dark values on
`:root`, the light overrides in `@media (prefers-color-scheme: light), print` (a page
printed from the dark theme comes out dark on white). The look is "Shoreline"
*(Cyrus, 2026-12-29, who chose it over the slate and mint of before: "too basic", "obvious
it was generated")*: the colours of the landscapes in `look/`, dusk and early morning.
**The dark ones no longer match his Substack theme**, which he changes himself; tell him
whenever a dark token changes. Docs pages copy both token blocks out of `index.html` at
build time, so after changing a token run `generate-assets.sh` (`check.py` fails until you
do).

| Token | Dark (default) | Light |
|---|---|---|
| `--accent` | `#f5aa94` | `#96372f` |
| `--accent-hover` / `--on-accent` | `#ffc4b3` / `#2b100a` | `#7a2a23` / `#ffffff` |
| `--bg` | `#16231f` | `#dbe5dc` |
| `--surface` / `--surface-2` | `#20302b` / `#2a3c36` | `#ecf2ea` / `#d0dcd2` |
| `--text` / `--muted` / `--faint` | `#f6eee5` / `#bcc6ba` / `#a3b0a5` | `#12302a` / `#3a524b` / `#46605a` |
| `--prose` | `#ddddd1` | `#234039` |
| `--warning` | `#f0c870` | `#6f4700` |
| `--sky-1` / `--sky-2` / `--sky-3` | `#22343c` / `#56646f` / `#dba59a` | `#c0d4dc` / `#dae3e4` / `#f7ddd0` |

The light block says `color-scheme: only light` *(2026-12-30)*: Chrome's automatic dark mode otherwise recolours the
light theme's words and cards and leaves the landscape as it is, cream words on a pale sky. The extension Dark Reader does the same whatever the page's `color-scheme` says, and was
what Cyrus saw on his TV: `<meta name="darkreader-lock" />` on every page of csarko.sh and in `standaloneShell` asks it not to (Cyrus, 2026-12-31: the portfolio too). On
the store and `/research`, what the keyboard or a controller is on wears its ring around the whole card, in `--text`, to be
seen from across a room; every other focus ring is 3px of `--text`.

The logo stays teal (`#7dd3c0`) with black letters in both themes *(Cyrus, 2026-12-27)*, and
so do the dancer who comes out of it and the tab icon. **Every color on the page is a
token** (borders, the nav's glass, shadows too), so a new color needs a
value in both blocks; `check.py` fails on a hardcoded color, a token the light
block misses, or text under 4.5:1 in either theme. `404.html` carries a subset
of the same tokens. `--bg` stays written as `#rrggbb`: the scenes read it.

`--prose` *(2026-10-23)* is a doc's body text, its description under the title and its
contents list: brighter than `--muted`, which read as grey at article length.

`--faint` is the dimmest text that clears WCAG 4.5:1 on every surface in its
theme. Text that stands on a landscape is `--text`, never dimmer. Fonts: Alegreya Sans
(500, 700 and 900; `size-adjust: 114%`, so that a size reads as large as it did in
Inter) for all text, JetBrains Mono for code and the admin's figures, **self-hosted**
from `public/assets/` — not Google Fonts, whose stylesheet
blocked the first paint. The og-image and favicons stay dark in both themes; if a
dark token changes, regenerate them
(`.agents/skills/site-quality/scripts/generate-assets.sh`).

## Infrastructure

- **Hosting:** Firebase Hosting site `csarko-sh` in GCP project **`csarko-sh`**
  (billing: Main Billing). Default URL `https://csarko-sh.web.app`.
- **DNS:** Route53 zone `csarko.sh` (`Z905ENUNE0H3I`, AWS account `705624689046`).
  **The zone is not Terraform-managed, and neither is most of what's in it.**
  This repo's state owns these record sets: the apex **A**
  (`199.36.158.100`), the apex **TXT** (`hosting-site=csarko-sh` plus the Google
  Search Console `google-site-verification=…` token — never remove it), and the
  **`www` CNAME** → `csarko-sh.web.app`, which Firebase serves as a 301 to
  `https://csarko.sh` (`redirect_domain_names` in `_infra/variables.tf`). It also owns the
  **`admin`, `apps`, `donate`, `films` and `store` CNAMEs**, each to its own Firebase Hosting site's web.app host
  (`cname_records` in `_infra/main.tf`; `donate` added 2026-10-30, for donate.csarko.sh). Everything
  else there belongs to someone else: the **mail records are `_infra/modules/aws-mail`'s**
  (DKIM, `bounce.csarko.sh`, `_dmarc` and the apex MX, never edited by hand), the
  records of `accounts` and `accounts-test` and those under `code.csarko.sh` are `accounts/_infra`'s, and
  `games`/`game` belong to `~/Projects/game-dayhike/_infra`.
  As of 2026-09-11 that is the whole zone — every older project subdomain was
  taken down (see History).
- **Mail is Amazon SES's** (see `mail/` above): the apex MX has pointed at SES since
  2026-10-30, and the Google Workspace subscription was cancelled on 2026-12-25, when the apex
  SPF dropped Google, DMARC moved to `p=quarantine` and the trial `test.csarko.sh` MX was
  removed. That state is `mail_manage_apex_mx = true`, `mail_cutover_complete = true` and
  `mail_trial_subdomain = ""` in the git-ignored `_infra/terraform.tfvars`; a plan without
  them would undo it. A free Cloud Identity plan stays at Google and keeps the group
  `support@csarko.sh`, only so Google's sign-in screens can show that address (mail to it goes
  through SES): leave everything at Google alone.
- **Apex TXT is one record set.** If another apex TXT value is ever needed (SPF,
  a verification token), add it to the `txt_records` list in `_infra/main.tf`
  rather than creating a second record set. The SPF value is there already, from
  `module.aws_mail.apex_spf_value`.
- **State:** GCS bucket `gs://csarko-sh-tfstate`, prefix `csarko-sh`, versioned.
  Created by hand with the project; not managed by Terraform (see the comment in
  `_infra/main.tf`).
- **`hosting_required_dns_updates` goes empty once the domain is healthy.** That's
  success, not breakage. `hosting_custom_domain_state` should read
  `HOST_ACTIVE` / `OWNERSHIP_ACTIVE` / `CERT_ACTIVE`.
- **Stale state lock after an interrupted apply:** the GCS backend's lock ID for
  `terraform force-unlock` is the lock object's *generation number*
  (`gcloud storage objects describe gs://csarko-sh-tfstate/csarko-sh/default.tflock
  --format='value(generation)'`), not the UUID in the error. Confirm no
  `terraform` process is running first, and `terraform import` anything the
  interrupted run created but didn't record.
- **Targeted applies don't write root outputs.** If `deploy.sh` says an output is
  missing after a `-target` apply, run `terraform -chdir=_infra apply -refresh-only`.

## History

- **2020 – 2026-09-10:** a React app deployed by GitHub Actions to AWS (S3 bucket
  `csarko.sh` behind CloudFront, ACM certificate, Terraform state in the S3 bucket
  `sh.csarko.terraform` under `portfolio-site.csarko.sh/`).
- **2026-09-11:** replaced with this static page on Firebase Hosting. All old
  files were deleted except `LICENSE`; the README was rewritten.
  - **Cutover** was a single Route53 UPSERT of the apex A record (CloudFront alias
    → `199.36.158.100`) at ~02:00 ET, after the certificate had been pre-issued
    through a temporary `_acme-challenge.csarko.sh` TXT record (hand-made, not in
    Terraform) so HTTPS worked from the first request. Verified: all public
    resolvers, byte-identical `index.html`, valid Google Trust Services cert.
  - **Deleted, with Cyrus's approval:** CloudFront distribution `E2CFFDQ06WHKKO`,
    S3 bucket `csarko.sh`, and the state object
    `s3://sh.csarko.terraform/portfolio-site.csarko.sh/terraform.tfstate` (that
    bucket is versioned, so prior versions remain recoverable).
  - **Old project subdomains taken down the same day, at Cyrus's request:**
    `fps`, `webgl`, `babylonjs-fps-demo`, `readme-viewer` and `shooter`. Deleted:
    their DNS records, CloudFront distributions `E33WBFXY6RAK4C`,
    `E3KV21DE1QR0RU`, `E6PTH8ZUPZHU0`, their S3 buckets, readme-viewer's backend
    (API Gateway `lyqvmoqvd6` + custom domain, Lambdas `readme-viewer` and
    `cache-gh-data`, the weekly EventBridge rule, two IAM roles, the
    `readme-viewer.csarko.sh-lambdas2` and `csarko.sh-lambdas` code buckets), the
    wildcard `*.csarko.sh` ACM certificate and its validation CNAME, an expired
    2021 certificate, the 2019 `csarko-website` and `inject-headers` Lambdas and
    their log groups, the `html5-multiplayer-shooter-ec2-sg` security group, and
    the `shooter`, `webgl` and `webrtc` state objects.
  - **Kept until 2026-10-29:** `s3://sh.csarko.terraform/csarko.sh/terraform.tfstate`. It
    was stale (most of what it listed was gone) but it also claimed the **Route53 zone and
    the apex MX records**, so Terraform was never to be run against it. **On 2026-10-29 the
    bucket and every version in it were deleted** in the cloud-cost cleanup (Terraform 0.12
    state from 2020, serial 139, with the retired `shooter`, `webgl` and `webrtc` states):
    nothing can be run against it now, and the zone and the MX records were untouched and
    checked afterwards. There is no longer any AWS CloudFront, ACM, API Gateway or
    Lambda for csarko.sh; the zone itself is the only csarko.sh resource left on
    AWS.
