# words/

The pages in other languages. English stays in the page templates; `translate.mjs` cuts each finished
English page into segments and looks them up in `<code>.json`, as `{ "English segment": "translation" }`.
Languages: en, de, es, fr, ja, ko, ru, zh (Simplified).

## Add a sentence

1. Write it in the page template, in English.
2. Build the pages, then ask what is missing:
   `node words/missing.mjs accounts/public/test/index.html` (`--lang de` for one language).
3. Paste each entry into every `<code>.json` and translate it.

`node words/missing.mjs --unused <every translated page>` lists entries to delete. The words that a script
gets through `textIn` stand in no page, so it lists them too: keep those.

While writing, `WORDS_MISSING=mark` shows `[de] English` instead of stopping the build. Never deploy so.

## Add a language

Add it to `LANGUAGES` in `languages.mjs`, add `<code>.json` with `{}`, and fill it. Check that the builds
and the Hosting configs write and serve it.

## Rules for translations

- No em-dash.
- Titles of games, apps and films, "Google", "Stripe", "csarko.sh" and addresses stay as they are.
- Plain characters, never entities, and no `<` or `&`: write "and".
- `<1>...</1>` and `<1/>` are elements of the English: a link, bold words, an icon, a place a script fills.
  Use each exactly once, in the same form and inside the same element. Their order may change.

## What is a segment

The longest run of text and inline elements (a, b, i, em, strong, span, br, small) in one block, with the
white space collapsed. An element around all of it is left out, and so is an empty one or an icon that
touches the words at an edge; with a space between, it is part of the sentence. Also `<title>`, the
descriptions, the share cards' texts, `alt`, `aria-label`, `title` and `placeholder`, and JSON-LD strings
equal to an entry. A `translate="no"` element in a sentence (a name, a number, a date) is a `<1/>`. Nothing inside `translate="no"`, `<svg>`, `<style>`, scripts or the country list.
