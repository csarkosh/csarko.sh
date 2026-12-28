#!/usr/bin/env bash
#
# accounts/tools/keys.sh: the owner types or pastes a copy's keys for signing in with Google and
# for Stripe, or has the files' key made, and they go into its secret. A secret value is never
# shown, never an argument, never another program's setting and never in a file.
#
# Usage:
#   accounts/tools/keys.sh <test|live>              asks for Google's two values and Stripe's two
#   accounts/tools/keys.sh files <test|live>        asks nothing: makes the files' key where none is
#                                                   stored, and writes its public half for Terraform
#   accounts/tools/keys.sh files <test|live> new    makes another pair in place of the stored one
#
# The secret is one JSON document, {"google":{"id","secret"},"stripe":{"key","hook"},"files":{"key"}}.
# Only what is asked for changes; anything else in it stays. Enter keeps what is stored.

# First, so that `bash -x` cannot print a value and `bash -a` cannot hand one to a program. A name
# that came in with the environment would be handed on too, so each one is dropped.
{ set +x; } 2>/dev/null
set +a
set -euo pipefail
unset stored document google_id google_secret stripe_key stripe_hook

die() { echo "error: $*" >&2; exit 1; }

form=typed
new=no
if [[ ${1-} == files ]]; then
  form=files
  shift
  if [[ $# -eq 2 && $2 == new ]]; then
    new=yes
    set -- "$1"
  fi
fi
[[ $# -eq 1 && ( $1 == test || $1 == live ) ]] \
  || die "run it as accounts/tools/keys.sh test or accounts/tools/keys.sh live to type the keys, or as accounts/tools/keys.sh files test or accounts/tools/keys.sh files live (with new at the end for another pair) for the files' key"
copy="$1"
[[ -t 0 ]] || die "run this in a terminal: keys are typed there and never read from a pipe or a file"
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
# What is still left to do once a version has been added, for a run that is interrupted there. A
# closed window takes no more text, and that may not change the exit code.
unfinished=""
interrupted() {
  [[ -z $unfinished ]] || printf '\n%s\n' "$unfinished" >&2 || true
  exit 130
}
exec 3<&0
trap give_back EXIT
trap interrupted HUP INT TERM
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
# says which values are stored, never what they are. `merge` writes the document with the typed
# values in it, `pair` the document with a new private key for the files, and `public` the public
# half of the private key in the document.
# Ends with 65 when what is stored is neither the document nor unset, and with 66 when the files'
# private key cannot be read.
KEYS_JS='
const { createPrivateKey, createPublicKey, generateKeyPairSync } = require("node:crypto");
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
  const [stored, ...typed] = Buffer.concat(chunks).toString("utf8").split("\0");
  const fields = [["google", "id"], ["google", "secret"], ["stripe", "key"], ["stripe", "hook"], ["files", "key"]];
  const mode = process.argv[1];
  const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  let keys = null;
  try {
    keys = ["", "unset"].includes(stored.trim()) ? {} : JSON.parse(stored);
  } catch {
    // Nothing of the error is shown: it quotes the text.
  }
  if (!isObject(keys) || fields.some(([provider]) => keys[provider] !== undefined && !isObject(keys[provider]))) {
    process.exitCode = 65;
  } else if (mode === "flags") {
    process.stdout.write(fields.map(([provider, field]) => (keys[provider]?.[field] ? "yes" : "no")).join(" "));
  } else if (mode === "public") {
    try {
      const half = createPublicKey(createPrivateKey(keys.files.key));
      process.stdout.write(half.export({ type: "spki", format: "pem" }));
    } catch {
      process.exitCode = 66;
    }
  } else {
    if (mode === "pair") {
      const { privateKey } = generateKeyPairSync("rsa", {
        modulusLength: 2048,
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
        publicKeyEncoding: { type: "spki", format: "pem" },
      });
      keys.files = { ...keys.files, key: privateKey };
    } else {
      // What was typed comes in the order of `fields`.
      typed.forEach((value, i) => {
        if (value) keys[fields[i][0]] = { ...keys[fields[i][0]], [fields[i][1]]: value };
      });
    }
    process.stdout.write(JSON.stringify(keys));
  }
});
'

newest() { # the number of the version that was stored last
  gcloud secrets versions describe latest --secret="$secret" --project="$project" \
    --format='value(name.basename())' --no-log-http </dev/null
}

# The number is asked for first and the document is read by that number, so that the two agree.
UNREAD="sign in with gcloud auth login and run this again: what $secret holds could not be read"
read_version="$(newest)" && [[ $read_version =~ ^[0-9]+$ ]] || die "$UNREAD"
stored="$(gcloud secrets versions access "$read_version" --secret="$secret" --project="$project" --no-log-http </dev/null)" \
  || die "$UNREAD. If gcloud says above that version $read_version is disabled, run \`gcloud secrets versions enable $read_version --secret=$secret --project=$project\` first."
status=0
flags="$(printf '%s\0' "$stored" | node -e "$KEYS_JS" flags)" || status=$?
[[ $status != 65 ]] \
  || die "what $secret holds is neither the keys' document nor the word unset. Nothing was changed. Emptying it drops every key it holds, also those that this script does not ask for. If that is what you want, run \`printf unset | gcloud secrets versions add $secret --data-file=- --project=$project\` and then this again."
[[ $status == 0 ]] || die "run this again: what $secret holds could not be checked. Nothing was changed."
read -r has_google_id has_google_secret has_stripe_key has_stripe_hook has_files_key <<<"$flags"

# Stores $document as a new version, has the service read it and destroys the older versions.
# $afterwards is what is still left to do where a later step fails.
# $again is what makes and stores the same keys once more.
afterwards=""
again="accounts/tools/keys.sh $copy and type the keys again"
store() {
  # A second window may have stored keys since this run read them, while a question waited here.
  # Adding to what was read would then leave out what that run stored.
  local now number kept=""
  now="$(newest)" || die "run this again once gcloud works: the new keys were not stored"
  [[ $now == "$read_version" ]] \
    || die "run this again: keys were stored for the $copy copy while this was running, so nothing was changed"

  # gcloud can fail, or be interrupted, after the version was made.
  unfinished="look at \`gcloud secrets versions list $secret --project=$project\`: the new keys may be stored or not. No older version was destroyed. Once gcloud works, run $again."
  version="$(printf '%s' "$document" | gcloud secrets versions add "$secret" --project="$project" --data-file=- \
    --format='value(name.basename())' --no-log-http)" \
    || die "$unfinished"
  [[ $version =~ ^[0-9]+$ ]] \
    || die "look at \`gcloud secrets versions list $secret --project=$project\`: gcloud did not say which version it added, so the service was not told and no older version was destroyed. Run $again."

  # A number between the one that was read and the new one came from another run while this one was
  # storing: nothing here has seen what it holds. Counted and not listed, since a list can lag behind.
  # Every message from here on says so, or the next run would destroy it without a word.
  for (( number = read_version + 1; number < version; number++ )); do kept="$kept $number"; done
  [[ -z $kept ]] || afterwards="
Another run stored keys at the same moment, so version$kept of $secret, which this run did not read, was not destroyed. Run accounts/tools/keys.sh $copy and accounts/tools/keys.sh files $copy again, one after the other (the second with \`new\` at its end if the other window was making another pair), and type again what was typed in the other window.$afterwards"

  # A new label makes a new revision, which reads the newest version as it starts.
  update=(gcloud run services update "$service" "--region=$region" "--project=$project" "--update-labels=keys=v$version" --quiet)
  unfinished="run this to have the service read them: ${update[*]}
The new keys are stored as version $version of $secret, and the older version was kept. The service may not read them until that command works. The next run of keys.sh that stores keys destroys the older version.$afterwards"
  "${update[@]}" </dev/null || die "$unfinished"
  unfinished="destroy the older versions of $secret by hand, up to version $read_version: this run ended before it had destroyed them. The new keys are in use.$afterwards"

  versions="$(gcloud secrets versions list "$secret" --project="$project" --format='value(name.basename(),state)' </dev/null)" \
    || die "destroy the older versions of $secret by hand, up to version $read_version: they could not be listed. The new keys are in use.$afterwards"
  while read -r number state; do
    [[ -n $number && $number != "$version" ]] || continue
    # In capitals or in small letters, depending on gcloud's version.
    case $state in DESTROYED|destroyed) continue ;; esac
    # One that is newer than what was read is named below.
    (( number <= read_version )) || continue
    gcloud secrets versions destroy "$number" --secret="$secret" --project="$project" --quiet </dev/null \
      || die "run \`gcloud secrets versions destroy $number --secret=$secret --project=$project\`: that older version is still there. The new keys are in use.$afterwards"
  done <<<"$versions"
  unfinished="${afterwards:+The new keys are in use.$afterwards}"
  echo "Stored as version $version, and $service now reads it."
  [[ -z $kept ]] || die "read this first: two runs met. The new keys are in use.$afterwards"
}

# The private half goes from node into a variable and from there into pipes, and nowhere else.
files_key() {
  local file="accounts/_infra/files-$copy.pub.pem"
  local apply="Paid files open again only once accounts/_infra is applied with the new public half."
  local make=no
  [[ $new == no && $has_files_key == yes ]] || make=yes

  if [[ $make == yes ]]; then
    document="$(printf '%s\0' "$stored" | node -e "$KEYS_JS" pair)" \
      || die "run this again: a key pair could not be made. Nothing was changed."
  else
    document="$stored"
  fi
  status=0
  public="$(printf '%s\0' "$document" | node -e "$KEYS_JS" public)" || status=$?
  [[ $status != 66 ]] \
    || die "what $secret holds as the files' key is not a private key that can be read. Run accounts/tools/keys.sh files $copy new to make another pair. Nothing was changed."
  [[ $status == 0 ]] || die "run this again: the public half could not be worked out. Nothing was changed."

  if [[ $make == yes ]]; then
    afterwards="
Then run accounts/tools/keys.sh files $copy, which writes the public half of the stored key."
    [[ $new == no ]] || afterwards="$afterwards $apply"
    # With `new` in both forms: without it a key that did get stored is kept, and the service not told.
    again="accounts/tools/keys.sh files $copy new"
    store
    [[ $new == no ]] || echo "$apply"
  else
    echo "A key for the paid files is stored already: it is kept, and nothing was stored."
  fi

  printf '%s\n' "$public" 2>/dev/null >"$file" \
    || die "see why $file could not be written, then run accounts/tools/keys.sh files $copy again: it keeps the stored key and writes its public half"
  echo "Commit $file."
}

if [[ $form == files ]]; then
  files_key
  exit 0
fi

question() { # question <name of the value> <yes or no: is one stored>
  local state="none stored yet, Enter leaves it out"
  [[ $2 == yes ]] && state="one is stored, Enter keeps it"
  printf '%s (%s): ' "$1" "$state"
}
STOPPED="run this again when you have the keys: nothing was changed"

question "Google client ID" "$has_google_id"
read -rs google_id || die "$STOPPED"
echo
[[ -z $google_id || ( $google_id == ?*.apps.googleusercontent.com && $google_id != *.apps.googleusercontent.com?* && $google_id != *[[:space:]]* ) ]] \
  || die "type the Google client ID again: it ends in .apps.googleusercontent.com, is there only once and has no spaces. Nothing was changed."

question "Google client secret" "$has_google_secret"
read -rs google_secret || die "$STOPPED"
echo
[[ -z $google_secret || ( $google_secret == GOCSPX-?* && $google_secret != ?*GOCSPX-* && $google_secret != *[[:space:]]* ) ]] \
  || die "type the Google client secret again: it starts with GOCSPX-, is there only once and has no spaces. Nothing was changed."

# The test copy takes only a test key, and the live one only a live key.
prefix="rk_${copy}_"
question "Stripe restricted key" "$has_stripe_key"
read -rs stripe_key || die "$STOPPED"
echo
[[ -z $stripe_key || ( $stripe_key == "$prefix"?* && $stripe_key != ?*"$prefix"* && $stripe_key != *[[:space:]]* ) ]] \
  || die "type the Stripe restricted key again: for the $copy copy it starts with $prefix, is there only once and has no spaces. Nothing was changed."

question "Stripe message secret" "$has_stripe_hook"
read -rs stripe_hook || die "$STOPPED"
echo
[[ -z $stripe_hook || ( $stripe_hook == whsec_?* && $stripe_hook != ?*whsec_* && $stripe_hook != *[[:space:]]* ) ]] \
  || die "type the Stripe message secret again: it starts with whsec_, is there only once and has no spaces. Nothing was changed."

if [[ -z $google_id$google_secret$stripe_key$stripe_hook ]]; then
  echo "Nothing was typed, so nothing was changed."
else
  # In the order of the fields in KEYS_JS.
  document="$(printf '%s\0' "$stored" "$google_id" "$google_secret" "$stripe_key" "$stripe_hook" | node -e "$KEYS_JS" merge)" \
    || die "run this again: the new keys were not stored"
  store
fi

# A value is there when it was stored before or has just been typed.
there() { [[ $1 == yes || -n $2 ]]; }
# state_of <who> <first> <stored> <typed> <second> <stored> <typed> <what a missing one means>
state_of() {
  local missing=""
  there "$3" "$4" || missing="$2 is missing"
  if ! there "$6" "$7"; then
    if [[ -n $missing ]]; then missing="$2 and $5 are missing"
    else missing="$5 is missing"; fi
  fi
  if [[ -n $missing ]]; then echo "$1: $missing, $8."; else echo "$1: ready."; fi
}
state_of Google "the client ID" "$has_google_id" "$google_id" \
  "the client secret" "$has_google_secret" "$google_secret" "so the button stays off"
state_of Stripe "the restricted key" "$has_stripe_key" "$stripe_key" \
  "the message secret" "$has_stripe_hook" "$stripe_hook" "so nothing can be sold"
