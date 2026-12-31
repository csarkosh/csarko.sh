---
name: deploy
description: >-
  Publish the csarko.sh portfolio site (public/) to Firebase Hosting and verify
  it is live, or push it to a temporary preview channel first. Use whenever the
  user wants to deploy, publish, ship, push live, release, or "update the
  website" after changing public/index.html or its assets — and for "give me a
  preview link I can share". Do not use for local-only viewing (that's the
  preview skill) or for DNS/hosting infrastructure changes (those go through
  Terraform in _infra/).
---

# Deploy csarko.sh

The site is static files in `public/`, served by **Firebase Hosting** (site
`csarko-sh` in GCP project `csarko-sh`) on the apex domain `csarko.sh`. There
is no CI: a deploy is one script, run by hand. If a file in `docs/published/`,
`docs/games/`, `docs/apps/` or `docs/films/` changed, run `generate-assets.sh` and commit first; the checks
refuse a stale `public/`.

```bash
.agents/skills/deploy/scripts/deploy.sh             # live
.agents/skills/deploy/scripts/deploy.sh --preview   # temporary preview channel, 7 days
```

## What the script does

1. **Guards** — refuses to deploy if `public/`, `docs/published/`, `docs/games/`,
   `docs/apps/` or `docs/films/` contains an email address or a phone number (Cyrus's standing rule: no contact details
   on the public page),
   if the **site checks** fail (`.agents/skills/site-quality/scripts/check.py`:
   SEO, performance budgets, accessibility, security headers, 404, layout), or if
   `firebase.json` / `.firebaserc` disagree with Terraform about the site or
   project. A live deploy also refuses while https://store.csarko.sh/ does not answer
   with the store's page: `/projects`, `/apps`, `/games` and `/film` lead there with a
   301, which browsers keep. A preview does not ask.
2. **Reads every identifier from Terraform outputs** (`_infra`), never from
   memory.
3. Runs `npx firebase-tools deploy --only hosting`.
4. **Verifies** by fetching `/`, `/research` and the newest doc from the
   `web.app` URL and from `https://csarko.sh`, comparing SHA-256 against the
   local files.
   The web.app check must pass; the custom-domain check is reported but only
   warns, since CDN propagation can lag a few seconds.
   Then it posts a test beacon (`p: /deploy-check`) to the site's `/v`, up to three
   tries, and refuses anything but `204`: the Hosting rewrite to `csarko-visits` is live and the
   collector takes events. Skipped when `site.json`'s analytics provider is not
   `visits`; live queries exclude the path.
5. **Checks the live site** (`check.py --live`): security headers match
   `firebase.json`, hashed assets are cached immutably, the custom 404 is served,
   robots/sitemap/og-image/favicons, `/research` and every doc (200, same
   CSP, clean-URL redirects), the 301s from the old `/docs` URLs, from `/projects` and `/apps` to
   https://store.csarko.sh/ and from `/games` and `/film` to its sections (the store must answer 200 itself;
   a warning names games., films. or apps. if its root does not lead there too), the stable pictures under
   `/projects/`, every sitemap URL, http→https, the www redirect,
   and the size of any third-party JavaScript.

## Before deploying

- Run the **preview** skill and look at the screenshots (desktop and mobile).
  A deploy is public the moment it finishes.
- Walk the **site-quality** checklist for what changed. The script catches
  broken tags, budgets and headers, not stale wording.
- After a visual, performance, script or header change, run
  `.agents/skills/site-quality/scripts/check.py --lighthouse --observatory` once
  it's live: SEO/Accessibility/Best Practices 100, Performance ≥ 95, Observatory A+.
- Report the verification lines to the user as-is. Don't say "deployed" unless
  the `✓` lines printed.

## Auth

`firebase-tools` isn't logged in on this machine; it uses Google Application
Default Credentials (`gcloud auth application-default login`). If the deploy
fails with an auth error, ask the user to run that (suggest `! gcloud auth
application-default login`) rather than `firebase login`.

## Rollback

Firebase keeps every release. To roll back, list and restore one:

```bash
npx -y firebase-tools hosting:releases:list --project csarko-sh
npx -y firebase-tools hosting:clone csarko-sh:<version-or-channel> csarko-sh:live --project csarko-sh
```

Or revert the commit and redeploy.

A version of games.csarko.sh from before the store takes its redirects away. One from before
2026-12-27 forwards its root to `https://csarko.sh/games`, which ends at the store and goes in no
circle. `fronts/deploy.sh games` puts them back.

donate.csarko.sh deploys with `donate/deploy.sh` the way apps.csarko.sh does with `apps/deploy.sh`, after the build has the month's prices.

## The store, and the old front pages

https://store.csarko.sh, the one front page of games and films, deploys with `fronts/deploy.sh store`,
whenever a game's or a film's card changed. `fronts/deploy.sh films` and `fronts/deploy.sh games`
publish what films.csarko.sh and games.csarko.sh still hold, the redirects of their old front pages
among it: run one when its redirects, its 404 or stray page or its `robots.txt` changed, or a deploy of
a game took games.' redirects away. Both refuse to publish while the store does not answer, and so do
`apps/deploy.sh` and a live `deploy.sh` of csarko.sh.

**The store's first publishing goes in this order**, since browsers keep a 301 and none may lead to
nothing:

0. Merge the branch into master and push it, then publish every step below from a clean checkout at
   origin/master. `accounts/deploy.sh live` refuses anything else, and it would stop at step 4 with the
   store already public and no sign-in window on it.
1. `terraform -chdir=_infra plan`, then `apply`: the store's site, domain and DNS name, and its origin
   for the visits collector.
2. `accounts/deploy.sh test`, the test copy of the account service.
3. `fronts/deploy.sh store`, and wait until https://store.csarko.sh/ answers. Until the next step its
   bar knows nobody, and signing in opens a tab of its own.
4. `accounts/deploy.sh live`, right after: it lets the store's pages ask it who is signed in and show
   its window, and its own first page and `/signin` lead to the store, so it refuses to publish before
   the store answers.
5. csarko.sh, whose `/projects`, `/apps`, `/games` and `/film` lead there (`deploy.sh`; its live check
   warns of apps., films. and games. until the next three steps).
6. `apps/deploy.sh`, right after: until then apps.csarko.sh/ goes through csarko.sh/projects, two
   steps.
7. `fronts/deploy.sh films`.
8. `fronts/deploy.sh games`.
9. `donate/deploy.sh`, for its "Back to the store" links. It does not ask whether the store answers, so
   never before step 3.
10. The dashboard: `gcloud run deploy csarko-admin --source admin/api --region us-west1 --project
   csarko-sh` (old visits to the addresses that moved are no 404s), then `admin/deploy.sh` (the Games
   card leads to the store).
