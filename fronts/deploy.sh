#!/usr/bin/env bash
#
# fronts/deploy.sh: build the front page of films.csarko.sh (fronts/build.mjs) and publish it to
# the Firebase Hosting site csarko-sh-films, then prove it is live.
#
# Usage:
#   fronts/deploy.sh films
#
# Exit status is non-zero if the build or a guard fails, the deploy fails, or a file is not served
# byte for byte on the default URL.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
die() { echo "error: $*" >&2; exit 1; }

[[ $# -eq 1 && $1 == films ]] || die "usage: fronts/deploy.sh films"
command -v terraform >/dev/null || die "terraform is not installed"
command -v npx >/dev/null || die "npx not found"
command -v node >/dev/null || die "node not found"

[[ -d _infra/.terraform ]] || terraform -chdir=_infra init -input=false >/dev/null
tf() { terraform -chdir=_infra output -raw "$1"; }
PROJECT="$(tf gcp_project_id)"
SITE="$(tf films_hosting_site_id)"
DEFAULT_URL="$(tf films_hosting_default_url)"
SITE_URL="$(tf films_site_url)"

grep -q "\"site\": \"$SITE\"" firebase.json || die "firebase.json has no hosting entry for site \"$SITE\" (Terraform's films_hosting_site_id)"
echo "→ project  $PROJECT"
echo "→ site     $SITE"

node fronts/build.mjs films

# The site's own guards: no email address or phone number, no em-dash, no script but JSON data, the
# module front.js and the two visit scripts.
PAGES=()
while IFS= read -r page; do PAGES+=("$page"); done < <(find fronts/public/films -name '*.html' | sort)
[[ ${#PAGES[@]} -gt 0 ]] || die "the build produced no films pages"
if grep -nEio 'mailto:[^"]*|[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}' "${PAGES[@]}" | grep -v '@font-face\|@media\|@2x'; then
  die "a films page contains an email address; refusing to deploy"
fi
if grep -nE '\+?1?[ .-]?\(?[0-9]{3}\)?[ .-][0-9]{3}[ .-][0-9]{4}' "${PAGES[@]}"; then
  die "a films page contains a phone number; refusing to deploy"
fi
if grep -n $'\xe2\x80\x94' "${PAGES[@]}"; then die "a films page contains an em-dash; refusing to deploy"; fi
if grep -noE '<script\b[^>]*>?' "${PAGES[@]}" | grep -vE '<script type="application/(ld\+)?json"[^>]*>$|<script type="module" src="/front\.js">$|<script defer src="/assets/(visits|vitals)\.[0-9a-f]{8}\.js"( data-visits="/v")?>$'; then
  die "a films page carries a script other than a JSON type (application/json, application/ld+json), src=\"/front.js\" or the two visit scripts; refusing to deploy"
fi
echo

npx -y firebase-tools deploy --only "hosting:$SITE" --project "$PROJECT" --non-interactive

serves_local() { # serves_local <base url> <path> <local file>
  local got want
  want="$(shasum -a 256 "$3" | cut -d' ' -f1)"
  got="$(curl -fsSL --compressed -m 20 -H 'Cache-Control: no-cache' "$1$2" | shasum -a 256 | cut -d' ' -f1)" || return 1
  [[ "$got" == "$want" ]]
}
verify() {
  local url="$1" file rel path i
  for file in fronts/public/films/index.html fronts/public/films/front.js; do
    rel="${file#fronts/public/films/}"
    case "$rel" in
      index.html) path="/" ;;
      *) path="/$rel" ;;
    esac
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
verify "$SITE_URL" || echo "  (the custom domain may still be propagating or its certificate may still be issuing; check \`terraform -chdir=_infra output films_custom_domain_state\`)"
