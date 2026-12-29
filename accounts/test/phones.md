# The first tries on phones

What only a real phone can show, tried on the test copy with the page at `/try` (`accounts/try/`), which signs
in through the real pages. The page notes how each try ended in the service's log, with the phone and the browser
and without a name, a number or an address:

```bash
gcloud logging read 'resource.labels.service_name="accounts-test" jsonPayload.event=("try" OR "finish")' \
  --project csarko-accounts --freshness 1d --format 'value(timestamp, jsonPayload.event,
  jsonPayload.phone, jsonPayload.browser, jsonPayload.row, jsonPayload.result)'
```

The newest line comes first; the other order takes more than a minute. The notes are the page's own words, so a
sign-in counts only with the service's line `finish`, `done` from just before it.

| Row in the log | Results |
|---|---|
| `visit` | The page was opened, or looked at again: `signed-in`, `no-cookie` (the browser sent none), `session-over` (it sent one whose sign-in has ended, as after two days without "Keep me signed in"), `no-answer` |
| `cookies` | With each `visit` of somebody signed in, which of the two cookies are there: `both`, `session-only` |
| `ordinary`, `partitioned`, `nameless` | A second session cookie, set for the whole domain. Good: `cleared` by the service, `cleared-by-page`, `not-taken` by the browser. Bad: `took-over` (sent in place of the real one), `stuck` (still there, or nobody is signed in any more). `signed-out` (nobody was signed in before) and `no-answer` say nothing |
| `address` | `as-expected`: two addresses, Hosting's last, the origin right. Else `another-shape`. The second time also `changed` or `unchanged` |
| `country` | What the form would fill in: `us`, `other`, `empty` |
| `game` | The paused game after a sign-in in another tab: `there` or `over` |
| `leave` | Left for another app while it signed in, as the person says: `in` (was signed in), `again` (had to sign in once more) |

The page that was online first did its own signing in. Its results also have the rows `signin` and `close`, and
`leave` with `first`, `second`, `lost` and `tap`.

## Results

Android with Chrome 159 on 2026-12-25; the iPhone's turn is still to come. Two more sign-ins were begun that day and
never came back from Google; the log does not say on which device.

| Try | Good when | iPhone, Safari | Android, Chrome |
|---|---|---|---|
| Sign in with Google; again in a private window | Signed in both times, with the same account number | | In one window: signed in, all 4 that came back from Google, always the same account, about a second after Google's answer (the first time plus the form). In a second, private one: not yet |
| Look at Google's screen | It says csarko.sh and nothing personal | | Not reported yet |
| Two cookies in one answer; then a second session cookie, planted in three ways | Signed in, each time | | Both cookies there, 4 of 4. The service cleared the ordinary one and the one with `Partitioned`; the one without a name never reached it |
| Caller address, over Wi-Fi and over mobile data | The second from the right is the phone's own; `Origin` arrives | | Two addresses, Hosting's last, and the right origin, both times; the phone's was another one the second time |
| Start a live game, pause, sign in from a second tab, come back. Five times | Still there at least four times. Fewer: that kind of phone uses the same tab from the start | | "Still there" twice, the first time perhaps about the stand-in; three or four more to go |
| "Back to Noise Floor", after a real trip through Google | It closes. If not, the page's sentence is enough | | It closed |
| Leave for another app while the page is still signing in, come back after a minute. Five times, the first after the service has slept | Signed in, or one more tap on the Google button | | Not tried yet |
| Eight days after a sign-in with "Keep me signed in", in Safari, without a visit in between | Still signed in. After `no-cookie` the privacy page's cookie table says so; `session-over` is not Safari's doing | | For Safari only |

## What the script does until then

Nothing above says yet that a kind of phone has to use the same tab. So every browser is tried with a new tab, and
goes to the account page in the same tab only where no new one can open. The one place for a kind of phone that uses
the same tab from the start is `SAME_TAB` in `script/account.js`, a pattern over the browser's name for itself.
