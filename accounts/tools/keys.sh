#!/usr/bin/env bash
#
# accounts/tools/keys.sh: the owner types or pastes a copy's sign-in keys, and they go into its
# secret. A value is never shown, never an argument, never another program's setting and never
# in a file.
#
# Usage:
#   accounts/tools/keys.sh <test|live>
#
# The secret is one JSON document, {"google":{"id","secret"},"apple":{"id"}}. Only the values
# typed here change; anything else in it stays. Enter keeps what is stored.

# First, so that `bash -x` cannot print a value and `bash -a` cannot hand one to a program. A name
# that came in with the environment would be handed on too, so each one is dropped.
{ set +x; } 2>/dev/null
set +a
set -euo pipefail
unset stored document google_id google_secret apple_id

die() { echo "error: $*" >&2; exit 1; }

[[ $# -eq 1 && ( $1 == test || $1 == live ) ]] || die "run it as accounts/tools/keys.sh test, or accounts/tools/keys.sh live"
copy="$1"
[[ -t 0 ]] || die "run this in a terminal and type the keys there: they are never read from a pipe or a file"
for tool in terraform gcloud node; do command -v "$tool" >/dev/null || die "install $tool first, then run this again"; done

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# Echo is off from here to the end, so that what is pasted before its question is asked is not
# shown either.
terminal="$(stty -g)"
# Lines that were typed or pasted ahead and never read are dropped before the echo comes back, or
# the owner's shell would show them, run them and keep them in its history. With `min 0 time 1`
# `cat` ends after a tenth of a second of nothing. Fd 3 is the terminal also where the script ends
# inside something that reads other input. A second Ctrl+C must not leave the terminal half given
# back, and nothing in here may change the exit code.
give_back() {
  trap '' HUP INT TERM
  { stty -icanon min 0 time 1 && cat >/dev/null; } <&3 2>/dev/null || true
  stty "$terminal" <&3 || true
}
exec 3<&0
trap give_back EXIT
trap 'exit 130' HUP INT TERM
stty -echo

echo "Reading what is stored for the $copy copy..."
[[ -d accounts/_infra/.terraform ]] || terraform -chdir=accounts/_infra init -input=false </dev/null >/dev/null \
  || die "sign in with gcloud auth application-default login and run this again: Terraform could not start"
tf() {
  local value
  value="$(terraform -chdir=accounts/_infra output -raw "$1" </dev/null 2>/dev/null)" && [[ -n $value ]] \
    || die "apply accounts/_infra first; \`terraform -chdir=accounts/_infra output $1\` says what is wrong"
  printf '%s' "$value"
}
project="$(tf project_id)"
region="$(tf region)"
service="$(tf "service_$copy")"
secret="$(tf "keys_$copy")"

# Reads what is stored, and then what was typed, from a pipe, each ended by a zero byte. `flags`
# says which of the three values are stored, never what they are. `merge` writes the new document.
# Ends with 65 when what is stored is neither the document nor unset.
KEYS_JS='
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
  const [stored, ...typed] = Buffer.concat(chunks).toString("utf8").split("\0");
  const fields = [["google", "id"], ["google", "secret"], ["apple", "id"]];
  const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  let keys = null;
  try {
    keys = ["", "unset"].includes(stored.trim()) ? {} : JSON.parse(stored);
  } catch {
    // Nothing of the error is shown: it quotes the text.
  }
  if (!isObject(keys) || fields.some(([provider]) => keys[provider] !== undefined && !isObject(keys[provider]))) {
    process.exitCode = 65;
  } else if (process.argv[1] === "flags") {
    process.stdout.write(fields.map(([provider, field]) => (keys[provider]?.[field] ? "yes" : "no")).join(" "));
  } else {
    fields.forEach(([provider, field], i) => {
      if (typed[i]) keys[provider] = { ...keys[provider], [field]: typed[i] };
    });
    process.stdout.write(JSON.stringify(keys));
  }
});
'

stored="$(gcloud secrets versions access latest --secret="$secret" --project="$project" --no-log-http </dev/null)" \
  || die "sign in with gcloud auth login and run this again: what $secret holds could not be read"
status=0
flags="$(printf '%s\0' "$stored" | node -e "$KEYS_JS" flags)" || status=$?
[[ $status != 65 ]] \
  || die "what $secret holds is neither the keys' document nor the word unset. Nothing was changed. Emptying it drops every key it holds, also those that this script does not ask for. If that is what you want, run \`printf unset | gcloud secrets versions add $secret --data-file=- --project=$project\` and then this again."
[[ $status == 0 ]] || die "run this again: what $secret holds could not be checked. Nothing was changed."
read -r has_google_id has_google_secret has_apple_id <<<"$flags"

question() { # question <name of the value> <yes or no: is one stored>
  local state="none stored yet, Enter leaves it out"
  [[ $2 == yes ]] && state="one is stored, Enter keeps it"
  printf '%s (%s): ' "$1" "$state"
}
STOPPED="run this again when you have the keys: nothing was changed"

question "Google client ID" "$has_google_id"
read -rs google_id || die "$STOPPED"
echo
[[ -z $google_id || ( $google_id == ?*.apps.googleusercontent.com && $google_id != *[[:space:]]* ) ]] \
  || die "type the Google client ID again: it ends in .apps.googleusercontent.com and has no spaces. Nothing was changed."

question "Google client secret" "$has_google_secret"
read -rs google_secret || die "$STOPPED"
echo
[[ -z $google_secret || ( $google_secret == GOCSPX-?* && $google_secret != *[[:space:]]* ) ]] \
  || die "type the Google client secret again: it starts with GOCSPX- and has no spaces. Nothing was changed."

apple_wanted="sh.csarko.accounts"
[[ $copy == live ]] || apple_wanted="sh.csarko.accounts.test"
question "Apple service ID" "$has_apple_id"
read -rs apple_id || die "$STOPPED"
echo
[[ -z $apple_id || $apple_id == "$apple_wanted" ]] \
  || die "type the Apple service ID again: for the $copy copy it is exactly $apple_wanted. Nothing was changed."

if [[ -z $google_id$google_secret$apple_id ]]; then
  echo "Nothing was typed, so nothing was changed."
else
  document="$(printf '%s\0' "$stored" "$google_id" "$google_secret" "$apple_id" | node -e "$KEYS_JS" merge)" \
    || die "run this again: the new keys were not stored"
  version="$(printf '%s' "$document" | gcloud secrets versions add "$secret" --project="$project" --data-file=- \
    --format='value(name.basename())' --no-log-http)" \
    || die "run this again once gcloud works: the new keys were not stored"
  [[ $version =~ ^[0-9]+$ ]] \
    || die "look at \`gcloud secrets versions list $secret --project=$project\`: gcloud did not say which version it added, so the service was not told and no older version was destroyed"

  # A new label makes a new revision, which reads the newest version as it starts.
  update=(gcloud run services update "$service" "--region=$region" "--project=$project" "--update-labels=keys=v$version" --quiet)
  "${update[@]}" </dev/null \
    || die "run this to have the service read them: ${update[*]}
The new keys are stored as version $version of $secret, and the older version was kept. The service may not read them until that command works. The next run of keys.sh that stores keys destroys the older version."

  versions="$(gcloud secrets versions list "$secret" --project="$project" --format='value(name.basename(),state)' </dev/null)" \
    || die "destroy the older versions of $secret by hand: they could not be listed. The new keys are in use."
  while read -r number state; do
    [[ -n $number && $number != "$version" ]] || continue
    # This format prints the API's own word, in capitals; gcloud's table shows it in small letters.
    case $state in DESTROYED|destroyed) continue ;; esac
    gcloud secrets versions destroy "$number" --secret="$secret" --project="$project" --quiet </dev/null \
      || die "run \`gcloud secrets versions destroy $number --secret=$secret --project=$project\`: that older version is still there. The new keys are in use."
  done <<<"$versions"
  echo "Stored as version $version, and $service now reads it."
fi

# A value is there when it was stored before or has just been typed.
there() { [[ $1 == yes || -n $2 ]]; }
missing=""
there "$has_google_id" "$google_id" || missing="the client ID is missing"
if ! there "$has_google_secret" "$google_secret"; then
  if [[ -n $missing ]]; then missing="the client ID and the client secret are missing"
  else missing="the client secret is missing"; fi
fi
if [[ -n $missing ]]; then google="$missing, so the button stays off"; else google="ready"; fi
if there "$has_apple_id" "$apple_id"; then apple="ready"; else apple="the service ID is missing, so the button stays off"; fi
echo "Google: $google. Apple: $apple."
