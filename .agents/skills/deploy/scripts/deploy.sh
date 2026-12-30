#!/usr/bin/env bash
#
# deploy.sh — publish public/ to Firebase Hosting and prove it is live.
#
# Every identifier (project, site, URLs) is read from Terraform outputs rather
# than written down here, so a deploy can never target a stale project.
#
# Usage:
#   deploy.sh              deploy to the live site, then verify both URLs
#   deploy.sh --preview    deploy to a temporary preview channel (expires in 7d)
#
# /games and /film lead to https://store.csarko.sh/ for good (firebase.json) and browsers keep a 301, so
# the site is published live only once the store answers with its page.
#
# Exit status is non-zero if a guard fails (privacy, config, site quality, the store), the deploy
# fails, the site's own web.app URL does not serve the exact home page, research index and
# newest doc that were just deployed, the site's /v does not take a test beacon,
# or the live checks fail afterwards.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT"

die() { echo "error: $*" >&2; exit 1; }

MODE="live"
case "${1:-}" in
  "") ;;
  --preview) MODE="preview" ;;
  *) die "unknown argument: $1 (expected --preview or nothing)" ;;
esac

command -v terraform >/dev/null || die "terraform is not installed"
command -v npx >/dev/null || die "npx not found — install Node 20 or later"
[[ -f public/index.html ]] || die "public/index.html is missing"

# Privacy guard. Cyrus does not want his email address or phone number on the
# public site (spam). Links go to LinkedIn, GitHub and YouTube instead.
# Docs, games, films and apps are scanned too, in their Markdown source and as built pages.
shopt -s nullglob
SCAN=(public/*.html public/research/*.html public/projects/*.html
      docs/published/*.md docs/games/*.md docs/films/*.md docs/apps/*.md)
shopt -u nullglob
if grep -nEio 'mailto:[^"]*|[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}' "${SCAN[@]}"; then
  die "the site or a doc contains an email address — refusing to deploy"
fi
if grep -nEo '\+1[ .-]?[0-9]{3}[ .-]?[0-9]{3}[ .-]?[0-9]{4}|\(?[0-9]{3}\)?[ .-][0-9]{3}-[0-9]{4}' "${SCAN[@]}"; then
  die "the site or a doc contains what looks like a phone number — refusing to deploy"
fi

# Quality gate: SEO, performance budgets, accessibility, security headers, the
# 404 page and phone layout. See .agents/skills/site-quality/SKILL.md.
.agents/skills/site-quality/scripts/check.py || die "site checks failed — fix them (see the site-quality skill) before deploying"
echo

[[ -d _infra/.terraform ]] || terraform -chdir=_infra init -input=false >/dev/null
tf() { terraform -chdir=_infra output -raw "$1"; }
PROJECT="$(tf gcp_project_id)"
SITE="$(tf hosting_site_id)"
DEFAULT_URL="$(tf hosting_default_url)"
SITE_URL="$(tf site_url)"

# firebase.json lists two sites (the public site and admin.csarko.sh); every
# command below names this one, so an admin deploy and a site deploy can never
# touch each other's files.
grep -q "\"site\": \"$SITE\"" firebase.json || die "firebase.json has no hosting entry for site \"$SITE\" (Terraform's hosting_site_id)"
grep -q "\"default\": \"$PROJECT\"" .firebaserc || die ".firebaserc default is not \"$PROJECT\" (Terraform's gcp_project_id)"

echo "→ project  $PROJECT"
echo "→ site     $SITE"

if [[ "$MODE" == "preview" ]]; then
  # --no-authorized-domains: by default the CLI adds the channel's address to Firebase Auth's
  # authorized domains, which Terraform owns (module.gcp_auth), so every preview left a domain
  # the next plan wanted to remove. The public site has no sign-in, so the address needs none.
  npx -y firebase-tools hosting:channel:deploy preview --only "$SITE" --expires 7d --project "$PROJECT" --non-interactive --no-authorized-domains
  echo
  echo "✓ preview channel deployed (the URL is printed above; it expires in 7 days)"
  exit 0
fi

# Without -L: the page has to be there itself.
STORE=https://store.csarko.sh
answer="$(curl -sS --compressed -m 20 -H 'Cache-Control: no-cache' -w '\n%{http_code}' "$STORE/")" \
  || die "$STORE/ does not answer: publish the store first (fronts/deploy.sh store)"
[[ ${answer##*$'\n'} == 200 && $answer == *"<link rel=\"canonical\" href=\"$STORE/\""* ]] \
  || die "$STORE/ does not answer 200 with the store's page: publish the store first (fronts/deploy.sh store)"
echo "✓ $STORE/ answers with the store's page"

npx -y firebase-tools deploy --only "hosting:$SITE" --project "$PROJECT" --non-interactive

# Pages to prove live: the home page, /projects, the research index and the newest doc, each against its local file.
NEWEST="$(.agents/skills/site-quality/scripts/check.py --newest-doc)"
VERIFY=("/|public/index.html")
[[ -f public/projects/index.html ]] && VERIFY+=("/projects|public/projects/index.html")
[[ -f public/research/index.html ]] && VERIFY+=("/research|public/research/index.html")
[[ -n "$NEWEST" ]] && VERIFY+=("/${NEWEST%.html}|public/$NEWEST")

serves_local() { # serves_local <base url> <path> <local file>
  local got want
  want="$(shasum -a 256 "$3" | cut -d' ' -f1)"
  got="$(curl -fsSL --compressed -m 20 -H 'Cache-Control: no-cache' "$1$2" | shasum -a 256 | cut -d' ' -f1)" || return 1
  [[ "$got" == "$want" ]]
}

verify() { # verify <base url>: every page in VERIFY serves its local file
  local url="$1" entry path file i
  for entry in "${VERIFY[@]}"; do
    path="${entry%%|*}"; file="${entry#*|}"
    for i in 1 2 3 4 5 6; do
      if serves_local "$url" "$path" "$file"; then echo "✓ $url$path serves $file"; continue 2; fi
      sleep 5
    done
    echo "✗ $url$path does not serve $file (yet)"
    return 1
  done
}

echo
verify "$DEFAULT_URL" || die "the deploy did not land on $DEFAULT_URL"
verify "$SITE_URL" || echo "  (the custom domain may still be propagating or its certificate may still be issuing — check \`terraform -chdir=_infra output hosting_custom_domain_state\`)"

# The beacon route: a test event through the Hosting rewrite to csarko-visits
# must be taken, within three tries (a cold start or a lagging custom domain).
# Live queries exclude /deploy-check. Skipped when analytics is off.
if grep -q '"provider": *"visits"' .agents/skills/site-quality/site.json; then
  for i in 1 2 3; do
    code="$(curl -s -m 20 -o /dev/null -w '%{http_code}' -H "Origin: $SITE_URL" -H 'Content-Type: text/plain' -d '{"v":1,"n":"view","id":"deploy-check","p":"/deploy-check"}' "$SITE_URL/v")" || code=000
    [[ "$code" == "204" ]] && break
    sleep 5
  done
  [[ "$code" == "204" ]] && echo "✓ $SITE_URL/v takes a beacon (204)" || die "$SITE_URL/v answered $code: is the rewrite deployed and csarko-visits up?"
fi

echo
.agents/skills/site-quality/scripts/check.py --live "$SITE_URL" || die "the deploy landed, but live checks failed — see above"
