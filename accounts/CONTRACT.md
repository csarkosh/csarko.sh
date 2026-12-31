# Accounts and sales: what a game or film has to do

One account serves the games on games.csarko.sh and the films on films.csarko.sh. store.csarko.sh is the front page of
both, and has the mark in its bar. This is what a title does to use the account.
The real script, `script/account.js`, is served by each copy of the account site as `/v1/account.js`, and has every
call below. A title can be built against the stand-in, `script/standin.js`, which has the same calls and answers: what
runs against one runs against the other. The stand-in's mark is a plain circle that cannot be pressed, so try the mark
and its menu with the test copy's script: with nobody signed in that works on any page, while being signed in, signing
out, buying and paid files take a page on games.csarko.sh or films.csarko.sh.

`accounts/sample/index.html` is a whole title with a free part and a paid one, written from this page: copy it.

Every title loads one small script. This is the whole agreement, and it can be handed to the people or
sessions building each title, together with a stand-in script that only fakes the answers.

**Every title:**

```js
// ACCOUNT_JS is a build setting: "https://accounts.csarko.sh/v1/account.js", the test copy's, or the stand-in.
// It loads beside the page. If it never arrives, the title works as before.
const acct = import(/* @vite-ignore */ ACCOUNT_JS).catch(() => null)
acct.then(a => a?.mark("noisefloor", slot))   // slot: an empty 44 by 44 px box on the title screen
```

**A title with a paid part**, before it loads the first paid chapter:

```js
const a = await Promise.race([acct, new Promise(r => setTimeout(r, 8000, null))])
const pass = a ? await a.open("noisefloor") : { state: "down" }
// When pass.state is "owned", show Carry on. Until pass.started is true, no paid file can be had before that press:
carryOn.onclick = async () => { if (await pass.start() === "owned") playPaidPart() }
```

| Call | What it does |
|---|---|
| `a.mark(title, slot)` | Draws the mark, which has a menu of its own. If the person's activity record is on, it also notes that the title was opened and how long it was on screen |
| `a.open(title)` | Answers within 8 seconds and never throws. `pass.state` is `owned`, `not-owned`, `signed-out` or `down`. `{ fresh: true }` asks again, for **Check again**; a purchase that was read in the last 30 seconds answers as it was read. `pass.started` says whether somebody has gone into the paid part with this purchase before, on any device |
| `pass.start()` | The person goes into the paid part now. Call it on that press and at no other time. Answers with a state like `open`'s, within 8 seconds, and never throws: `"owned"` once the paid files can be had, and at once if they could already. On a pass that `open` did not give as `owned` it asks nothing and answers `"not-owned"`. Anything else is shown as after `open` |
| `pass.fetch(name, { progress })` | Fetches a paid file, and gives a `Response` whose body has come in full. `progress(bytes)` runs while it comes, with the total so far, and from 0 again on the second try. A file that is refused or does not arrive is tried once more, after a new ticket. When it fails, the error's `status` is 0, whether nothing came, the file was refused or the name is not there: the browser does not let a page see which, but its console says it. Before the start, and for a pass that is not `owned`, it fails at once with 0 |
| `pass.url(name)` | The address of a paid file, for a video. `null` before the start |
| `a.price(title)` | `"$2.99"`, or `"US$2.99"` outside the US, without asking a server. `""` for a title that has no price |
| `a.buy(title, { chapter, host, changed })` | Starts buying. Call it directly inside the click, after saving |
| `a.signIn(title, { chapter, host, changed })` | The same, for "Already bought it?" |
| `a.note(title, chapter)` | Says a chapter was reached, or `"finished"` at the end. Does nothing unless the person's record is on |

- A press on the mark opens its menu at the mark and does nothing else. With nobody signed in it says "You're not
  signed in." and has **Sign in**; with somebody it says "You're signed in." and has **View profile** and **Sign out**.
  Sign in and View profile open a window over the page, with the account site's pages in it. Where the window cannot
  be shown they open those pages in a new tab, and the line says so. Sign out ends the session of this browser alone, and
  the mark turns to its outline; where the account pages have to ask about an email address first, it ends nothing and
  the menu says so. The title does nothing for any of it, and is not told. The menu lies over the whole
  page and closes itself, also when its slot is hidden, made inert, moved or taken out, when the page scrolls, when the
  window changes size and when the sign-in changes.
- **The slot is on the title screen, never on the pause menu.** Play has no way to the account: somebody who wants
  it leaves for the title screen. The one other place is the offer's **Already bought it? Sign in**.
- The window is closed by its X, by Esc, by a phone's Back and by a press beside it, and the focus goes back to where
  it was. While it is open the title hears no press and no key, and its page does not scroll; the script lets go of
  the mouse if the title holds it. A listener in the capture phase on `window` or `document` still hears both. The
  window stands on the page itself, not in the slot. It takes nothing from the title and needs nothing of it.
- A press on the mark is not passed on to the title's listeners for `click`, `pointerdown`, `mousedown`, `touchstart`
  and `touchend`, nor for `keydown` and `keypress` of Enter and Space. `pointerup`, `mouseup` and `keyup` are passed
  on, and a listener in the capture phase on `window` or `document` hears every press. A press with a pointer leaves
  the title's focus where it was; opened by the keyboard, the menu takes it and gives it back.
- While the menu is open, a press anywhere else only closes it, and the title does not hear that press or any other on
  the menu's layer. That holds while the menu fades away, for 150 ms however it was closed, so a quick double press
  beside it does not reach the title; under reduced motion there is no fade, and its second press does. What is typed
  on the menu, and Tab, the arrows and Esc wherever the keyboard is, are the menu's: the title does not hear their
  `keydown`, `keypress` or `keyup`. A listener in the capture phase on `window` or `document` still hears every one, so
  a title that acts on such a listener leaves out the events whose `composedPath()` goes through the slot, and Esc
  while the menu is open. Other keys typed on the title's own element still reach it.
- A title may make the slot larger or smaller with CSS `zoom`, on the slot or around it: the menu takes the same size
  and stays at the circle. A `transform` on the slot changes the size of the circle and not of the menu.
- The mark takes the text colour of its slot. On the slot, `--acct-ink` gives it a colour of its own, and
  `--acct-ground` a disc behind it, for a busy picture. The menu is dark. A title with a light screen may give it
  other colours on the slot: `--acct-menu-ground`, `--acct-menu-edge`, `--acct-menu-ink`, `--acct-menu-muted` for its
  line of text, `--acct-menu-lit` for the first button and the one under the pointer, and `--acct-menu-shadow`. Text
  keeps a contrast of 4.5:1 at least. Hide the slot with `display`, `visibility` or `inert`, not with
  `opacity` alone: a mark that had the keyboard would keep it, and the title would not hear Space and Enter. In a frame,
  and in an app built on Electron, the script draws and notes nothing.
- The mark is one `<button>` in an open shadow root, with its menu beside it. **A controller works the menu and the
  window.** Once there is one, the element that `mark` put in the slot takes focus, for its button, and a `click()` on
  it opens the menu. It is no extra stop for the Tab key. A title whose own menus are steered by a controller
  includes that element with what it can focus (it has `tabindex="0"`) and presses it with `focus()` and `click()`,
  as it does a button of its own. While the menu or the window is open, the script reads the controller itself:
  D-pad or left stick moves, Cross or A presses, Circle, B or Options closes.
- **A title hears nothing of the controller while the menu or the window is open**, and until every button that was
  down at closing has been let go: `navigator.getGamepads()` gives the same controllers with their axes at 0 and no
  button down, so a title that reads them each frame needs nothing of its own. A title that steers by events only,
  `gamepadconnected` and the like, is not affected.
- A press of a controller does not count as the visitor's own in every browser, so no new tab opens from it. Where one
  is needed, the window says that it takes a click, a tap or a key.
- `buy` and `signIn` answer `"tab"` when a new tab opened, `"here"` when this page is about to leave, and
  `"blocked"` when the browser did not count the press as a click, which can happen with a controller, and there
  is no window to open (below). The
  title shows its "Paused" screen for `"tab"`, and "Click, tap or press Enter to continue" for `"blocked"`.
- `signIn` answers `"panel"` where it opened its window over the title. The title leaves its offer standing and shows
  no "Paused" screen of its own. The window is for signing in alone and never shows the account: somebody who does not
  own the title is told so, and may use another account or go back to the offer, where buying works as before.
  `changed` runs as for a tab, and once when the window is closed with nothing changed. The window closes by itself
  once the title turns out to be owned. Where it cannot be shown, `signIn` answers as `buy` does: call `open`
  first, as above, so that the window has come by the time of the press. `mark` alone does not bring it.
- Where `open` answers `not-owned` or `signed-out`, the title shows its offer. A press on "Click, tap or press Enter
  to continue" calls `buy`, or `signIn`, again.
- `changed(pass)` runs when the sign-in or the purchase changes. If `pass.state` is `owned`, the title shows
  **Carry on**, and that click calls `pass.start()` and starts the chapter. Otherwise its offer stays.
- The script notices a purchase from the counter in the readable cookie and by asking the service, never
  through the window it opened. It watches the cookie for an hour after `buy` or `signIn`, and asks the service
  each time the page is come back to. `changed` runs once for each change, and no more after it has said `owned`.
- `changed` with `not-owned` does not mean that somebody has given up: they may have signed in on the way to the
  counter. A title keeps its waiting screen, and **Check again** asks with `{ fresh: true }`.
- `buy` answers the same when the shop is closed; the page it opens says "Buying is off for the moment." and leads
  back, and the title's offer stays.
- **`host` is left alone.** The window stands over the whole page, so a title may leave `host` out. Paying is on the
  account pages, in a tab.

**Rules**

1. Save the place, then check the pass, then start, then load. This covers Resume and addresses that jump to a
   chapter. **In 19 countries `pass.start()` ends the time in which a buyer can change their mind,** so it belongs
   to the press with which the person goes into the paid part: Carry on, Resume, Play on a long film, or walking on
   from the last free chapter as an owner. It never runs because a page has opened, a purchase was noticed or
   something is loaded ahead. An address that leads into the paid part (**Skip to the full part** on the profile, or
   the way back after paying in the same tab) shows an owner **Carry on**, and that press starts it. Nothing of the
   paid part is loaded ahead until `pass.started` is true; from then on it may be.
2. Paid files go in a folder of their own per release (`r7/…`), uploaded to the private storage. They are
   never in a public repository and never in the public build. A release check fails if one is.
3. Do not retry a paid file. `pass.fetch` has already tried twice.
4. Pause, mute and let go of the mouse before calling `buy` or `signIn`.
5. A film always has `crossorigin="anonymous"`, and no paid address is ever asked for once with it and once without.
   A film that meets an error asks for a new address, once, with `a.open(title, { fresh: true })` and `pass.url`, and
   returns to the same second.
6. No "Buy me tokens" on a title with a paid part.
7. With the stand-in script, `localStorage["cs.fake"]` set to `owned`, `not-owned`, `signed-out` or `down`
   gives that answer, so a title can be built and tested before any of this exists.
8. A title's own deploy script runs `node accounts/tools/files.mjs check <title>/<release> <folder> --copy <test|live>
   --public <built folder>` on the build that it is about to publish, and stops when that fails.
9. A test build loads the test copy's script and uses save names of its own.
10. A title whose pages send a `Content-Security-Policy` lets in the accounts' address for scripts (`script-src`) and for
   requests (`connect-src`). Its `Referrer-Policy` is not `no-referrer` or `same-origin`: some browsers would then not
   say where a note comes from, and it would not be stored. A title with a paid part also lets in the files' host, that of
   the addresses `pass.url` gives, for requests, pictures and media: `connect-src`, `img-src` and
   `media-src`. For the window it lets in the accounts' address for frames (`frame-src`): without that the account
   pages open in a new tab.

Story text for the paid chapters may stay readable in the public code. The worlds, sound and video are what is
locked.

**The build setting** `ACCOUNT_JS` is one of three addresses:

- `https://accounts.csarko.sh/v1/account.js`
- `https://accounts-test.csarko.sh/v1/account.js`
- the stand-in's own address

## What the title itself shows

Use these words as they are. The example is Noise Floor. Another title puts its own name, length and
chapter in their places, and takes the price from `a.price`.

### Buying, the first time

1. The last free chapter ends. The game saves that the next chapter is the place to resume, pauses, and shows
   its own offer: **"That was the free part. The rest of Noise Floor is about 20 minutes. Pay once."**
   Buttons: **Keep playing, $2.99**, **Already bought it? Sign in**, **Not now**. "Not now" goes to the title
   screen, and Resume brings the offer back.
2. **Keep playing** opens a new tab at `accounts.csarko.sh/buy/noisefloor`. The game says "Paused. Finish in
   the other tab, then come back here," with **Check again** and **Not now**.

Steps 3 to 7 happen on the account pages. The title shows nothing of its own for them.

8. The game has already noticed and shows **Carry on**. That click also brings back sound, fullscreen and the
   mouse, which browsers only allow on a click.

**On a phone** the steps are the same, but the phone may unload the game while the person pays. The game then
opens at the same place, sees that it is bought, and shows **Carry on**. If the new tab cannot open,
everything happens in the same tab and the buttons lead back to that chapter. Inside some apps' own
browsers, Instagram's for one, Google refuses to sign people in. Paying with an email address works there, and for
Google the page asks them to open it in Safari or Chrome.

**The way back to a chapter** is the title's own address with the chapter in its query, `?<name>=<chapter>`, the name
being the one the title hands back (`?part=two`). The account pages lead there, so the title opens it: the chapter
when it is free; for a paid one Carry on to an owner, and the offer to anybody else.

### When the state is `down`

- A paid chapter is opened, with Resume or by its address, or a paid file is wanted: "We can't check your purchase
  right now. Your place is saved."
- Someone wants to buy: "Buying is off for the moment." At the end of the free part the offer stands as ever, and its
  button says this when pressed.

`open` can only answer `down` for a browser that the service has seen. To a new visitor it answers `signed-out` without
asking, and if the service is down then, the buy page says that something is not working and offers to try again.

## Files

Paid files are asked for by release: `pass.fetch('r2/<name>')`, where `r2` is a build setting of the
title. `pass.fetch` gives back a `Response`. A pass whose state is not `owned`, or that is not started, opens
nothing: `fetch` fails at once without asking for anything, and `url` gives `null`.

- A file that came through `pass.fetch` stays on the device and is not loaded again on another day, until a file of
  another release comes or the title is no longer owned here. Where the browser keeps nothing, it is asked for each
  time.
- A film's address, from `pass.url`, changes from day to day, so a film is loaded again on another day.

## The stand-in

Copy `standin.js` into the title's own development files, and never ship it in a release. It sends
nothing anywhere.

| Setting in `localStorage` | What it does |
|---|---|
| `cs.fake` = `owned`, `not-owned`, `signed-out` or `down` | The state `open` answers. Without it, or with any other value: `not-owned` |
| `cs.fake.started` = `1` | The bought title is started already. `pass.start()` sets it, and a purchase takes it away |
| `cs.fake.us` = `0` | `price` gives the price outside the US, `"US$2.99"` |
| `cs.fake.buy` = `blocked` or `here` | `buy` and `signIn` give that answer, and `changed` does not run |

- Without `cs.fake.buy`, `buy` answers `"tab"` and `signIn` answers `"panel"`. No tab and no window opens. Two
  seconds later `cs.fake`
  is `owned` and `changed` runs with an owned pass, which is not started after `buy`.
- `pass.start()` on a pass that is not started answers with what `cs.fake` says at that moment. Set it to `down` or
  `not-owned` between `open` and `start` to see what the title shows then.
- It reads paid files from `paid/` beside the page: `pass.fetch('r2/<name>')` asks for
  `paid/r2/<name>`.
- Every title costs $2.99 in it.

## Your title's id

The calls above name a title by its id. A title that is not listed yet uses its folder name as its id,
and gets its entry in the list when it hands back its chapters.

## What to hand back

- The chapter list, in order.
- Which chapters are free.
- How an address opens a chapter.
- The folder of paid files, laid out as the title will ask for them.
