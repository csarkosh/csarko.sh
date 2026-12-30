#!/usr/bin/env bash
#
# accounts/deploy.sh: build one copy of the account pages, deploy its service to Cloud Run and its
# site to Firebase Hosting, then check what is served.
#
# Usage:
#   accounts/deploy.sh <test|live>
#   accounts/deploy.sh sample [--dry-run]
#
# `sample` publishes the sample title, accounts/sample/ without paid/, as the path /account-sample of
# games.csarko.sh, after accounts/tools/files.mjs has checked its paid files against the test copy's storage
# and that copy. That site is shared by several games, so it is published with the engine's site tool, which
# replaces that one path (fronts/deploy.sh games says more). --dry-run reads the live site, prints what would
# change and writes nothing.
#
# `test` goes from the tree as it is. `live` goes only from a clean tree at origin/master, and once
# https://store.csarko.sh/ answers with the store's page.
# Exit status is non-zero if a check or a deploy fails, if a page is not served byte for byte on
# the site's default address, in each language to a browser that asks for it, if the service takes a call that no page of ours sent, if a cache may
# keep what the service answers, or if it does not slow down a caller. The custom domain is only
# reported on: its certificate takes a while after the first deploy.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
die() { echo "error: $*" >&2; exit 1; }

USAGE="run it as accounts/deploy.sh test, accounts/deploy.sh live, or accounts/deploy.sh sample [--dry-run]"

# The sample title. The engine commit with the site tool is the one that fronts/deploy.sh takes.
sample() {
  local engine="${ENGINE:-$HOME/Projects/engine}" commit=715a979f3aa348abf669d387647b8713abdcb59f
  local out=accounts/public/sample tool=accounts/public/site-tool file release tool_of
  for tool_of in node git gcloud; do command -v "$tool_of" >/dev/null || die "install $tool_of first, then run this again"; done
  git -C "$engine" cat-file -e "$commit^{commit}" 2>/dev/null \
    || die "the engine checkout at $engine has no commit $commit (fetch it there, or point ENGINE at a checkout that has it)"

  rm -rf "$out" "$tool"
  mkdir -p "$out" "$tool"
  while IFS= read -r file; do
    mkdir -p "$out/$(dirname "$file")"
    cp "accounts/sample/$file" "$out/$file"
  done < <(cd accounts/sample && find . -type f ! -path './paid/*' ! -name '.*')

  # A title's own deploy script runs this on what it is about to publish (accounts/CONTRACT.md).
  for release in accounts/sample/paid/r*/; do
    release="$(basename "$release")"
    node accounts/tools/files.mjs check "sample/$release" "accounts/sample/paid/$release" --copy test --public "$out" \
      || die "put right what the check says above and run this again (a release is uploaded with: node accounts/tools/files.mjs upload sample accounts/sample/paid/$release --copy test): nothing was published"
  done

  git -C "$engine" archive "$commit" tools/site | tar -x -C "$tool"
  # One path of the site, and no root files: every other game stays as it is.
  node "$tool/tools/site/deploy.mjs" --project fps-csarko --site fps-csarko --path /account-sample --dir "$out" "$@" \
    || die "read what the site tool said above and run this again: nothing was published"
}
if [[ ${1:-} == sample ]]; then
  [[ $# -eq 1 || ( $# -eq 2 && $2 == --dry-run ) ]] || die "$USAGE"
  shift
  sample "$@"
  exit 0
fi

[[ $# -eq 1 && ( $1 == test || $1 == live ) ]] || die "$USAGE"
COPY="$1"
# What the build marks as missing a translation is for looking at, and not for anybody's page.
[[ -z ${WORDS_MISSING:-} ]] || die "unset WORDS_MISSING and run this again: a deploy takes every sentence translated"
PAUSE="${ACCOUNTS_DEPLOY_PAUSE:-5}" # seconds between two tries; only the tests change it
for tool in terraform gcloud npx node git curl; do command -v "$tool" >/dev/null || die "install $tool first, then run this again"; done

CHANGES="$(git status --porcelain --untracked-files=normal)" || die "run this in the repository: git could not say what is changed"
if [[ $COPY == live ]]; then
  [[ -z $CHANGES ]] || die "commit or remove what \`git status\` shows: live is deployed only from a clean tree"
  git fetch --quiet origin master || die "run this again once origin can be reached: master could not be fetched"
  AT="$(git rev-parse HEAD)" || die "check out origin/master and run this again: git could not say which commit this is"
  MASTER="$(git rev-parse origin/master)" || die "run \`git fetch origin master\`: git does not know origin/master"
  [[ $AT == "$MASTER" ]] || die "check out origin/master and run this again: live is deployed from that commit and no other"
fi
SHORT="$(git rev-parse --short HEAD)" || die "run this in the repository: git could not say which commit this is"
if [[ -z $CHANGES ]]; then echo "→ from     commit $SHORT, with nothing uncommitted"
else echo "→ from     commit $SHORT, with changes that are not committed"; fi

node accounts/build.mjs "$COPY" || die "fix what the build says above: the pages could not be built"

# The guards, over the built pages: no email address but the support one, no phone number, no
# em-dash, and no script but JSON data and modules of this site.
PUBLIC="accounts/public/$COPY"
PAGES=()
while IFS= read -r page; do PAGES+=("$page"); done < <(find "$PUBLIC" -name '*.html' | sort)
[[ ${#PAGES[@]} -gt 0 ]] || die "look at accounts/build.mjs: it built no page"
if grep -HnEio "mailto:[^\"'<> ]*|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}" "${PAGES[@]}" \
  | grep -viE ':(mailto:)?support@csarko\.sh$|@2x\.(png|jpe?g|webp|avif|svg)$'; then
  die "take out the email address above: a page may name support@csarko.sh and no other"
fi
if grep -HnE '\+?1?[ .-]?\(?[0-9]{3}\)?[ .-][0-9]{3}[ .-][0-9]{4}' "${PAGES[@]}"; then
  die "take out the phone number above: no page may have one"
fi
if grep -Hn $'\xe2\x80\x94' "${PAGES[@]}"; then die "write the lines above without an em-dash: no page may have one"; fi
if [[ $COPY == live ]] && grep -Hno 'data-draft>[^<]*' "${PAGES[@]}"; then
  die "put the day of its approval into each text above, in accounts/legal/, and the terms' day into TERMS_VERSION too: live shows no draft"
fi
if grep -HnoiE '<script\b[^>]*>?' "${PAGES[@]}" \
  | grep -viE '^[^:]+:[0-9]+:<script (type="application/(ld\+)?json"[^>]*|type="module" src="/[^"/\\][^"]*")>$'; then
  die "make each script above <script type=\"module\" src=\"/…\"> or JSON data: a page may carry no other"
fi

[[ -d accounts/_infra/.terraform ]] || terraform -chdir=accounts/_infra init -input=false >/dev/null \
  || die "sign in with gcloud auth application-default login and run this again: Terraform could not start"
tf() {
  local value
  value="$(terraform -chdir=accounts/_infra output -raw "$1" 2>/dev/null)" && [[ -n $value ]] \
    || die "apply accounts/_infra first; \`terraform -chdir=accounts/_infra output $1\` says what is wrong"
  printf '%s' "$value"
}
PROJECT="$(tf project_id)"
REGION="$(tf region)"
SERVICE="$(tf "service_$COPY")"
SITE="$(tf "site_$COPY")"
BUILD_ACCOUNT="$(tf build_account)"
SERVICE_URL="$(tf "service_url_$COPY")"
DEFAULT_URL="$(tf "default_url_$COPY")"
SITE_URL="$(tf "url_$COPY")"

grep -q "\"site\": \"$SITE\"" accounts/firebase.json \
  || die "give accounts/firebase.json a hosting entry for \"$SITE\", the site Terraform made"
echo "→ project  $PROJECT"
echo "→ service  $SERVICE"
echo "→ site     $SITE"
echo

# The live copy's / and /signin lead to the store page (pages/client/start.js), so it has to be there first.
if [[ $COPY == live ]]; then
  STORE=https://store.csarko.sh
  # Without -L: the page has to be there itself.
  answer="$(curl -sS --compressed -m 20 -H 'Cache-Control: no-cache' -w '\n%{http_code}' "$STORE/")" \
    || die "publish the store first (fronts/deploy.sh store) and run this again: $STORE/ does not answer"
  [[ ${answer##*$'\n'} == 200 && $answer == *"<link rel=\"canonical\" href=\"$STORE/\""* ]] \
    || die "publish the store first (fronts/deploy.sh store) and run this again: $STORE/ does not answer 200 with the store's page"
  echo "✓ $STORE/ answers with the store's page"
fi

gcloud run deploy "$SERVICE" --source accounts --region "$REGION" --project "$PROJECT" \
  --build-service-account "projects/$PROJECT/serviceAccounts/$BUILD_ACCOUNT" --quiet \
  || die "read what gcloud said above and run this again: the service was not deployed, and the site is as it was"

for try in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if curl -fsS -m 20 -o /dev/null "$SERVICE_URL/health"; then break; fi
  [[ $try -lt 12 ]] || die "read the service's log (gcloud run services logs read $SERVICE --region $REGION --project $PROJECT): $SERVICE_URL/health does not answer, and the site is as it was"
  sleep "$PAUSE"
done
echo "✓ $SERVICE answers /health"

npx -y firebase-tools deploy --config accounts/firebase.json --only "hosting:$SITE" --project "$PROJECT" --non-interactive \
  || die "read what firebase said above and run this again: the service is new, the site is as it was"

FILES=()
while IFS= read -r file; do FILES+=("$file"); done < <(find "$PUBLIC" -type f ! -path '*/.*' | sort)

serves_local() { # serves_local <base url> <path> <local file> [Accept-Language]
  local got want
  want="$(shasum -a 256 "$3" | cut -d' ' -f1)"
  # With nothing after the colon, curl sends no such header.
  got="$(curl -fsSL --compressed -m 20 -H 'Cache-Control: no-cache' -H "Accept-Language: ${4:-}" "$1$2" \
    | shasum -a 256 | cut -d' ' -f1)" || return 1
  [[ "$got" == "$want" ]]
}
landed() { # landed <base url> <path> <local file> [Accept-Language]
  local try
  for try in 1 2 3 4 5 6; do
    if serves_local "$@"; then echo "✓ $1$2 serves $3"; return 0; fi
    [[ $try -eq 6 ]] || sleep "$PAUSE"
  done
  echo "✗ $1$2 does not serve $3 (yet)"
  return 1
}
verify() { # verify <base url>
  local file path language
  for file in "${FILES[@]}"; do
    path="/${file#"$PUBLIC"/}"
    language=''
    # A file of a language is served on the ordinary address, to a browser that asks for the language.
    if [[ $path == /l/*/* ]]; then
      language="${path#/l/}"
      language="${language%%/*}"
      path="${path#"/l/$language"}"
    fi
    case "$path" in
      */index.html) path="${path%/index.html}"; path="${path:-/}" ;;
      *.html) path="${path%.html}" ;;
    esac
    landed "$1" "$path" "$file" "$language" || return 1
  done
}

echo
verify "$DEFAULT_URL" || die "run this again, or look at the site's releases in the Firebase console: the deploy did not land on $DEFAULT_URL"
verify "$SITE_URL" || echo "  (the custom domain may still be spreading, or its certificate still being issued; see \`terraform -chdir=accounts/_infra output custom_domain_state_$COPY\`)"

# German to a browser that asks for German first, and English to one that asks for English first, or for nothing.
for page in '/signin signin/index.html' '/v1/account.js v1/account.js'; do
  read -r path file <<<"$page"
  landed "$DEFAULT_URL" "$path" "$PUBLIC/l/de/$file" de \
    && landed "$DEFAULT_URL" "$path" "$PUBLIC/$file" 'en-US,en;q=0.9,de;q=0.8' \
    && landed "$DEFAULT_URL" "$path" "$PUBLIC/$file" \
    || die "look at i18n in accounts/firebase.json: $DEFAULT_URL$path does not answer by the browser's language"
done

# A browser names the page a call comes from; a call that names none must be turned away.
CODE="$(curl -s -m 20 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$DEFAULT_URL/api/start")" || true
[[ $CODE == 403 ]] \
  || die "find out why before anyone uses this copy: POST $DEFAULT_URL/api/start without an Origin answered $CODE, not 403"
echo "✓ $DEFAULT_URL/api/start turns away a call without an Origin"

# Hosting puts the headers of firebase.json over the service's own on every answer that is no error,
# so the service's no-store counts only if it comes out at the other end.
for try in 1 2 3 4 5 6; do
  CACHE="$(curl -s -m 20 -o /dev/null -w '%{http_code} %header{cache-control}' "$DEFAULT_URL/auth/google")" || true
  if [[ $CACHE == '303 no-store' ]]; then break; fi
  [[ $try -lt 6 ]] \
    || die "look at the headers for /auth/** in accounts/firebase.json: $DEFAULT_URL/auth/google answered \"$CACHE\", not \"303 no-store\", so a cache may keep it"
  sleep "$PAUSE"
done
echo "✓ $DEFAULT_URL/auth/google may not be kept by any cache"

# The service can count one caller's sign-ins only if it knows every address Hosting calls from: a call
# from another one gets through. An empty call counts like any other and is not stored. Each running
# service lets ten a minute through for one caller; one runs for test, and up to two for live, so a gap in
# the list shows best on test. All over IPv4, or one caller could count as two.
if [[ $COPY == live ]]; then MOST=20; else MOST=10; fi
LET=0
SECONDS=0
for try in {1..30}; do
  CODE="$(curl -s4 -m 20 -o /dev/null -w '%{http_code}' -H "Origin: $SITE_URL" -H 'Content-Type: text/plain' -d '{}' "$DEFAULT_URL/api/start")" || true
  case "$CODE" in
    400) LET=$((LET + 1)) ;;
    429) ;;
    *) die "run this again, or read the service's log: call $try to $DEFAULT_URL/api/start answered $CODE, not 400 or 429" ;;
  esac
done
[[ $LET -gt 0 ]] \
  || die "find out why before anyone uses this copy: $DEFAULT_URL/api/start refused all 30 calls, the first one too"
[[ $LET -le $MOST ]] \
  || die "run this again, and if it says the same compare HOSTING in accounts/src/http.mjs with the list it comes from: $DEFAULT_URL/api/start let $LET of 30 calls through in $SECONDS s, and $MOST a minute is the most"
echo "✓ $DEFAULT_URL/api/start let $LET of 30 calls through in $SECONDS s, and no more; from this network the next sign-in can start in a minute"
