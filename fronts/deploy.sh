#!/usr/bin/env bash
#
# fronts/deploy.sh: build the front page of films.csarko.sh or games.csarko.sh (fronts/build.mjs),
# publish it, then prove it is live.
#
# Usage:
#   fronts/deploy.sh films
#   fronts/deploy.sh games [--channel <name>] [--dry-run]
#
# films. has a Firebase Hosting site of its own, csarko-sh-films. games. is one site that several games
# share, so its front page goes there with the engine's site tool (tools/site), which replaces the site's
# root and /home/ and keeps every game. The tool is taken from the engine checkout in $ENGINE, by default
# $HOME/Projects/engine, at the commit below. --channel releases to a preview channel in place of live, and
# --dry-run reads the live site, prints what would change and writes nothing to it.
#
# The pages in other languages stand under l/ (games.: home/l/). films. names that folder in firebase.json;
# for games. fronts/languages.mjs puts it into the live site's config, once, after the pages are published.
#
# Exit status is non-zero if the build or a guard fails, the deploy fails, or, after a live deploy, a
# file is not served byte for byte, or, after a live deploy, a page does not come in the language asked for.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
die() { echo "error: $*" >&2; exit 1; }
usage() { die "usage: fronts/deploy.sh films | games [--channel <name>] [--dry-run]"; }

WHICH="${1:-}"
[[ $WHICH == films || $WHICH == games ]] || usage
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

if [[ $WHICH == films ]]; then
  command -v terraform >/dev/null || die "terraform is not installed"
  command -v npx >/dev/null || die "npx not found"
  [[ -d _infra/.terraform ]] || terraform -chdir=_infra init -input=false >/dev/null
  tf() { terraform -chdir=_infra output -raw "$1"; }
  PROJECT="$(tf gcp_project_id)"
  SITE="$(tf films_hosting_site_id)"
  DEFAULT_URL="$(tf films_hosting_default_url)"
  SITE_URL="$(tf films_site_url)"
  grep -q "\"site\": \"$SITE\"" firebase.json || die "firebase.json has no hosting entry for site \"$SITE\" (Terraform's films_hosting_site_id)"
  # Where the page's files stand, and where it sends its visits.
  UNDER=/
  BEACON=/v
else
  # The site of the games is another project's (Day Hike's Terraform), and public.
  PROJECT=fps-csarko
  SITE=fps-csarko
  DEFAULT_URL=https://fps-csarko.web.app
  SITE_URL=https://games.csarko.sh
  UNDER=/home/
  BEACON=https://csarko.sh/v
  ENGINE="${ENGINE:-$HOME/Projects/engine}"
  ENGINE_COMMIT=715a979f3aa348abf669d387647b8713abdcb59f
  command -v gcloud >/dev/null || die "gcloud not found (the site tool asks it for a token)"
  # Before anything is built: without that commit there is no tool to publish with.
  git -C "$ENGINE" cat-file -e "$ENGINE_COMMIT^{commit}" 2>/dev/null \
    || die "the engine checkout at $ENGINE has no commit $ENGINE_COMMIT (fetch it there, or point ENGINE at a checkout that has it)"
fi
echo "→ project  $PROJECT"
echo "→ site     $SITE"

OUT="fronts/public/$WHICH"
node fronts/build.mjs "$WHICH"

# The site's own guards: no email address or phone number, no em-dash, no script but JSON data, the
# modules front.js and the landscape's, and the two visit scripts.
PAGES=()
while IFS= read -r page; do PAGES+=("$page"); done < <(find "$OUT" -name '*.html' | sort)
[[ ${#PAGES[@]} -gt 0 ]] || die "the build produced no $WHICH pages"
# Without its English copy under l/, a browser that asks for English first would be given another language.
for code in en de es fr ja ko ru zh; do
  if [[ $WHICH == films ]]; then wanted=("l/$code/index.html" "l/$code/404.html")
  else wanted=("home/l/$code/index.html" "home/l/$code/home/index.html"); fi
  for page in "${wanted[@]}"; do [[ -f $OUT/$page ]] || die "the build did not write $OUT/$page"; done
done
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
ALLOWED+="|<script type=\"module\" src=\"${UNDER}front\.js\">\$"
ALLOWED+="|<script type=\"module\" src=\"${UNDER}assets/scene-(harbor|drivein)\.[0-9a-f]{8}\.js\">\$"
ALLOWED+="|<script defer src=\"${UNDER}assets/(visits|vitals)\.[0-9a-f]{8}\.js\"( data-visits=\"$BEACON\")?>\$"
if grep -noE '<script\b[^>]*>?' "${SCRIPTED[@]}" | grep -vE "$ALLOWED"; then
  die "a $WHICH page carries a script other than a JSON type (application/json, application/ld+json), src=\"${UNDER}front.js\", the landscape's or the two visit scripts; refusing to deploy"
fi
if [[ $WHICH == games && $(grep -oE '<script\b[^>]*>?' "$OUT/stray.html") != '<script>' ]]; then
  die "stray.html carries a script other than its one inline one; refusing to deploy"
fi
echo

if [[ $WHICH == films ]]; then
  npx -y firebase-tools deploy --only "hosting:$SITE" --project "$PROJECT" --non-interactive
else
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
  # The site tool keeps the config's i18n and cannot set it. A dry run and a channel only print what would change.
  LANG_ARGS=(--project "$PROJECT" --site "$SITE")
  [[ -z $CHANNEL && -z $DRY_RUN ]] || LANG_ARGS+=(--dry-run)
  node fronts/languages.mjs "${LANG_ARGS[@]}"
  # A dry run changed nothing and a channel is not the live site: there is nothing live to prove.
  [[ -z $CHANNEL && -z $DRY_RUN ]] || exit 0
fi

serves_local() { # serves_local <base url> <path> <local file> [Accept-Language]
  local got want
  want="$(shasum -a 256 "$3" | cut -d' ' -f1)"
  got="$(curl -fsSL --compressed -m 20 -H 'Cache-Control: no-cache' ${4:+-H} ${4:+"Accept-Language: $4"} "$1$2" | shasum -a 256 | cut -d' ' -f1)" || return 1
  [[ "$got" == "$want" ]]
}
PROVE=("$OUT/index.html" "$OUT${UNDER}front.js" "$OUT${UNDER}assets/scene-"*.js "$OUT${UNDER}dance/"*.js)
PROVE+=("$OUT/robots.txt")
[[ $WHICH == games ]] || PROVE+=("$OUT/sitemap.xml")
# Each language is served where it is asked for, as a browser in China asks for Chinese, and English where it is
# asked for first, though German follows.
SPOKEN=()
[[ $WHICH == films ]] || SPOKEN+=("/home/|home/index.html|")
for code in en de es fr ja ko ru zh; do
  case $code in
    en) language='en-US,en;q=0.9,de;q=0.8' ;;
    zh) language='zh-CN,zh;q=0.9,en;q=0.8' ;;
    *) language=$code ;;
  esac
  if [[ $WHICH == films ]]; then SPOKEN+=("/|l/$code/index.html|$language")
  else SPOKEN+=("/|home/l/$code/index.html|$language" "/home/|home/l/$code/home/index.html|$language"); fi
done
verify() {
  local url="$1" file rel path
  for file in "${PROVE[@]}"; do
    rel="${file#"$OUT"/}"
    case "$rel" in
      index.html) path="/" ;;
      *) path="/$rel" ;;
    esac
    for _ in 1 2 3 4 5 6; do
      if serves_local "$url" "$path" "$file"; then echo "✓ $url$path serves $file"; continue 2; fi
      sleep 5
    done
    echo "✗ $url$path does not serve $file (yet)"
    return 1
  done
  local entry language
  for entry in "${SPOKEN[@]}"; do
    IFS='|' read -r path file language <<<"$entry"
    for _ in 1 2 3 4 5 6; do
      if serves_local "$url" "$path" "$OUT/$file" "$language"; then echo "✓ $url$path serves $OUT/$file ${language:+for $language}"; continue 2; fi
      sleep 5
    done
    echo "✗ $url$path does not serve $OUT/$file ${language:+for $language} (yet)"
    return 1
  done
  # The new config is for the whole site, so a game is asked for too.
  [[ $WHICH == games ]] || return 0
  [[ "$(curl -sS -o /dev/null -m 20 -w '%{http_code}' "$url/dayhike/")" == 200 ]] || { echo "✗ $url/dayhike/ does not answer 200"; return 1; }
  echo "✓ $url/dayhike/ answers"
}

echo
verify "$DEFAULT_URL" || die "the deploy did not land on $DEFAULT_URL"
if [[ $WHICH == films ]]; then
  verify "$SITE_URL" || echo "  (the custom domain may still be propagating or its certificate may still be issuing; check \`terraform -chdir=_infra output films_custom_domain_state\`)"
else
  verify "$SITE_URL" || die "the deploy did not land on $SITE_URL"
fi
