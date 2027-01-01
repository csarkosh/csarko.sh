#!/usr/bin/env bash
#
# fronts/deploy.sh: build what one of the front sites holds (fronts/build.mjs), publish it, then prove it is
# live: the front page of games and films on store.csarko.sh, or what films.csarko.sh and games.csarko.sh
# still hold, which is where their old front pages' addresses lead to the store.
#
# Usage:
#   fronts/deploy.sh store
#   fronts/deploy.sh films
#   fronts/deploy.sh games [--channel <name>] [--dry-run]
#
# The store and films. have a Firebase Hosting site of their own, csarko-sh-store and csarko-sh-films, and
# their redirects stand in firebase.json. games. is one site that several games share, so its files go there
# with the engine's site tool (tools/site), which replaces the site's root and /home/, keeps every game, and
# publishes the redirects of fronts/site.rules.json. The tool is taken from the engine checkout in $ENGINE, by
# default $HOME/Projects/engine, at the commit below. --channel releases to a preview channel in place of live,
# and --dry-run reads the live site, prints what would change and writes nothing to it.
#
# films. and games. are published live only once https://store.csarko.sh/ answers with the store's page: their
# redirects are kept by browsers, and may not lead to nothing. So the store goes out first.
#
# Exit status is non-zero if the build or a guard fails, the store does not answer, the deploy fails, or, after
# a live deploy, a file is not served byte for byte, a page does not come in the language asked for, or an old
# address is not moved to the store for good.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
die() { echo "error: $*" >&2; exit 1; }
usage() { die "usage: fronts/deploy.sh store | films | games [--channel <name>] [--dry-run]"; }
# The address the old front pages' redirects name (firebase.json, fronts/site.rules.json).
STORE=https://store.csarko.sh

WHICH="${1:-}"
[[ $WHICH == store || $WHICH == films || $WHICH == games ]] || usage
shift
CHANNEL=""
DRY_RUN=""
while [[ $# -gt 0 ]]; do
  [[ $WHICH == games ]] || usage
  case "$1" in
    --channel) [[ -n ${2:-} && $2 != -* ]] || usage; CHANNEL="$2"; shift 2 ;;
    --dry-run) DRY_RUN=yes; shift ;;
    *) usage ;;
  esac
done
# Hosting's live channel is called "live", and the tool and this script would take it for a preview.
[[ $CHANNEL != live ]] || die "--channel live is the live site: leave --channel out to publish it"
[[ -z ${WORDS_MISSING:-} ]] || die "WORDS_MISSING is set: unset it, or pages with untranslated words would be published"
command -v node >/dev/null || die "node not found"

if [[ $WHICH == games ]]; then
  # The site of the games is another project's (Day Hike's Terraform), and public.
  PROJECT=fps-csarko
  SITE=fps-csarko
  DEFAULT_URL=https://fps-csarko.web.app
  SITE_URL=https://games.csarko.sh
  ENGINE="${ENGINE:-$HOME/Projects/engine}"
  ENGINE_COMMIT=715a979f3aa348abf669d387647b8713abdcb59f
  command -v gcloud >/dev/null || die "gcloud not found (the site tool asks it for a token)"
  # Before anything is built: without that commit there is no tool to publish with.
  git -C "$ENGINE" cat-file -e "$ENGINE_COMMIT^{commit}" 2>/dev/null \
    || die "the engine checkout at $ENGINE has no commit $ENGINE_COMMIT (fetch it there, or point ENGINE at a checkout that has it)"
else
  command -v terraform >/dev/null || die "terraform is not installed"
  command -v npx >/dev/null || die "npx not found"
  [[ -d _infra/.terraform ]] || terraform -chdir=_infra init -input=false >/dev/null
  tf() { terraform -chdir=_infra output -raw "$1"; }
  PROJECT="$(tf gcp_project_id)"
  SITE="$(tf "${WHICH}_hosting_site_id")"
  DEFAULT_URL="$(tf "${WHICH}_hosting_default_url")"
  SITE_URL="$(tf "${WHICH}_site_url")"
  grep -q "\"site\": \"$SITE\"" firebase.json || die "firebase.json has no hosting entry for site \"$SITE\" (Terraform's ${WHICH}_hosting_site_id)"
fi
echo "→ project  $PROJECT"
echo "→ site     $SITE"

# Without -L: the page has to be there itself.
if [[ $WHICH != store && -z $CHANNEL && -z $DRY_RUN ]]; then
  answer="$(curl -sS --compressed -m 20 -H 'Cache-Control: no-cache' -w '\n%{http_code}' "$STORE/")" \
    || die "$STORE/ does not answer: publish the store first (fronts/deploy.sh store)"
  [[ ${answer##*$'\n'} == 200 && $answer == *"<link rel=\"canonical\" href=\"$STORE/\""* ]] \
    || die "$STORE/ does not answer 200 with the store's page: publish the store first (fronts/deploy.sh store)"
  echo "✓ $STORE/ answers with the store's page"
fi

OUT="fronts/public/$WHICH"
node fronts/build.mjs "$WHICH"

# The site's own guards: no email address or phone number, no em-dash, no script but JSON data, the store's
# modules, front.js and the landscapes', and its two visit scripts.
PAGES=()
while IFS= read -r page; do PAGES+=("$page"); done < <(find "$OUT" -name '*.html' | sort)
[[ ${#PAGES[@]} -gt 0 ]] || die "the build produced no $WHICH pages"
# Without its English copy under l/, a browser that asks for English first would be given another language.
if [[ $WHICH != games ]]; then
  for code in en de es fr ja ko ru zh; do
    wanted=("l/$code/404.html")
    [[ $WHICH != store ]] || wanted+=("l/$code/index.html")
    for page in "${wanted[@]}"; do [[ -f $OUT/$page ]] || die "the build did not write $OUT/$page"; done
  done
fi
if grep -nEio 'mailto:[^"]*|[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}' "${PAGES[@]}" | grep -v '@font-face\|@media\|@2x'; then
  die "a $WHICH page contains an email address; refusing to deploy"
fi
if grep -nE '\+?1?[ .-]?\(?[0-9]{3}\)?[ .-][0-9]{3}[ .-][0-9]{4}' "${PAGES[@]}"; then
  die "a $WHICH page contains a phone number; refusing to deploy"
fi
if grep -n $'\xe2\x80\x94' "${PAGES[@]}"; then die "a $WHICH page contains an em-dash; refusing to deploy"; fi
# stray.html is left out of the last one: its one script, the forwarding (stray.mjs), is written into it.
SCRIPTED=()
for page in "${PAGES[@]}"; do [[ $page == "$OUT/stray.html" ]] || SCRIPTED+=("$page"); done
ALLOWED='<script type="application/(ld\+)?json"[^>]*>$'
if [[ $WHICH == store ]]; then
  ALLOWED+='|<script type="module" src="/front\.js">$'
  ALLOWED+='|<script type="module"( fetchpriority="low")? src="/assets/scene-(harbor|drivein)\.[0-9a-f]{8}\.js">$'
  ALLOWED+='|<script defer src="/assets/(visits|vitals)\.[0-9a-f]{8}\.js"( data-visits="/v")?>$'
fi
if grep -noE '<script\b[^>]*>?' "${SCRIPTED[@]}" | grep -vE "$ALLOWED"; then
  die "a $WHICH page carries a script it may not: only JSON data and, on the store, front.js, the landscapes' and the two visit scripts; refusing to deploy"
fi
if [[ $WHICH == games && $(grep -oE '<script\b[^>]*>?' "$OUT/stray.html") != '<script>' ]]; then
  die "stray.html carries a script other than its one inline one; refusing to deploy"
fi
echo

if [[ $WHICH == games ]]; then
  TOOL=fronts/.site-tool
  rm -rf "$TOOL"
  # The site's top-level files, in a folder of their own: the tool takes no folder among them.
  mkdir -p "$TOOL/root"
  git -C "$ENGINE" archive "$ENGINE_COMMIT" tools/site | tar -x -C "$TOOL"
  for file in "$OUT"/*; do
    [[ -d $file ]] || cp "$file" "$TOOL/root/"
  done
  ARGS=(--project "$PROJECT" --site "$SITE" --path /home --dir "$OUT/home" --root-dir "$TOOL/root" --rules fronts/site.rules.json)
  [[ -z $CHANNEL ]] || ARGS+=(--channel "$CHANNEL")
  [[ -z $DRY_RUN ]] || ARGS+=(--dry-run)
  node "$TOOL/tools/site/deploy.mjs" "${ARGS[@]}"
  # A dry run changed nothing and a channel is not the live site: there is nothing live to prove.
  [[ -z $CHANNEL && -z $DRY_RUN ]] || exit 0
else
  npx -y firebase-tools deploy --only "hosting:$SITE" --project "$PROJECT" --non-interactive
fi

fetch() { curl -sS --compressed -m 20 -H 'Cache-Control: no-cache' "$@"; }
# Each proof is tried for half a minute, while the release spreads.
prove() { # prove <what it shows> <command ...>
  local what="$1"
  shift
  for _ in 1 2 3 4 5 6; do
    if "$@"; then echo "✓ $what"; return 0; fi
    sleep 5
  done
  echo "✗ not $what (yet)"
  return 1
}
same() { [[ "$(shasum -a 256)" == "$1" ]]; }
serves_local() { # serves_local <url> <local file> [Accept-Language]
  fetch -fL ${3:+-H} ${3:+"Accept-Language: $3"} "$1" | same "$(shasum -a 256 <"$2")"
}
# An address nobody has: the 404 page's own words, with its status.
missing_local() { # missing_local <url> <local file> [Accept-Language]
  fetch -w '%{http_code}' ${3:+-H} ${3:+"Accept-Language: $3"} "$1" | same "$({ cat "$2"; printf 404; } | shasum -a 256)"
}
moved() { # moved <url> <to>: the status and the address it names, as they are sent
  [[ "$(fetch -o /dev/null -w '%{http_code} %header{location}' "$1")" == "301 $2" ]]
}
answers() { [[ "$(fetch -o /dev/null -w '%{http_code}' "$1")" == 200 ]]; }

# Each language is served where it is asked for, as a browser in China asks for Chinese, and English where it is
# asked for first, though German follows.
SPOKEN=()
for code in en de es fr ja ko ru zh; do
  case $code in
    en) SPOKEN+=("en|en-US,en;q=0.9,de;q=0.8") ;;
    zh) SPOKEN+=("zh|zh-CN,zh;q=0.9,en;q=0.8") ;;
    *) SPOKEN+=("$code|$code") ;;
  esac
done

verify_store() {
  local url="$1" file rel entry
  for file in "$OUT/index.html" "$OUT/front.js" "$OUT/assets/scene-"*.js "$OUT/assets/day-"*.js "$OUT/dance/"*.js "$OUT/robots.txt" "$OUT/sitemap.xml"; do
    rel="/${file#"$OUT"/}"
    [[ $rel != /index.html ]] || rel=/
    prove "$url$rel serves $file" serves_local "$url$rel" "$file" || return 1
  done
  for entry in "${SPOKEN[@]}"; do
    file="$OUT/l/${entry%%|*}/index.html"
    prove "$url/ serves $file for ${entry#*|}" serves_local "$url/" "$file" "${entry#*|}" || return 1
  done
}

verify_films() {
  local url="$1" to="$STORE/#films" path entry file
  for path in / /index.html /l/de/index.html; do
    prove "$url$path answers 301 to $to" moved "$url$path" "$to" || { echo "✗ $url$path is not 301 to $to"; return 1; }
  done
  prove "$url/robots.txt serves $OUT/robots.txt" serves_local "$url/robots.txt" "$OUT/robots.txt" || return 1
  prove "$url/no-such-page answers 404 with $OUT/404.html" missing_local "$url/no-such-page" "$OUT/404.html" || return 1
  for entry in "${SPOKEN[@]}"; do
    file="$OUT/l/${entry%%|*}/404.html"
    prove "$url/no-such-page answers 404 with $file for ${entry#*|}" missing_local "$url/no-such-page" "$file" "${entry#*|}" || return 1
  done
}

verify_games() {
  local url="$1" to="$STORE/#games" path
  for path in / /index.html /home /home/ /home/l/de/index.html; do
    prove "$url$path answers 301 to $to" moved "$url$path" "$to" || { echo "✗ $url$path is not 301 to $to"; return 1; }
  done
  prove "$url/robots.txt serves $OUT/robots.txt" serves_local "$url/robots.txt" "$OUT/robots.txt" || return 1
  prove "$url/no-such-page serves $OUT/stray.html" serves_local "$url/no-such-page" "$OUT/stray.html" || return 1
  # The new rules are for the whole site, so a game is asked for too.
  prove "$url/dayhike/ answers 200" answers "$url/dayhike/" || return 1
}

echo
"verify_$WHICH" "$DEFAULT_URL" || die "the deploy did not land on $DEFAULT_URL"
if [[ $WHICH == store ]]; then
  # The store's domain is the newest: on its first deploy it may not be up yet.
  verify_store "$SITE_URL" || echo "  (the custom domain may still be propagating or its certificate may still be issuing; check \`terraform -chdir=_infra output store_custom_domain_state\`)"
else
  "verify_$WHICH" "$SITE_URL" || die "the deploy did not land on $SITE_URL"
fi
