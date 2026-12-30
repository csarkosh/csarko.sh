import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dataStringsOf, isKept, segmentsOf, textIn, translatePage, wordsOf } from '../translate.mjs';

const de = (html, words, keep) => translatePage(html, 'de', { words, keep });
const same = (html, words, out, keys = Object.keys(words)) => {
  assert.deepEqual(segmentsOf(html), keys);
  assert.equal(de(html, words), out);
};

test('one block, one segment, and every other byte as it was', () => {
  same('<!doctype html>\n<main>\n  <h1 data-x=1 class=\'a\'>Sign in</h1>\n  <!-- note <p>no</p> -->\n</main>\n',
    { 'Sign in': 'Anmelden' },
    '<!doctype html>\n<main>\n  <h1 data-x=1 class=\'a\'>Anmelden</h1>\n  <!-- note <p>no</p> -->\n</main>\n');
});

test('white space over line ends is one space in the key, and stays around it', () => {
  same('<p>\n  The free parts\n\t never ask\r\n for one.\n</p>', { 'The free parts never ask for one.': 'Frei.' }, '<p>\n  Frei.\n</p>');
});

test('nested inline elements are numbered in document order and keep their tags', () => {
  same('<p>Read <a href="/t?a=1&amp;b=2" class="x">the <b>whole</b> list</a>, <i>please</i>.</p>',
    { 'Read <1>the <2>whole</2> list</1>, <3>please</3>.': '<3>Bitte</3>: <1>die <2>ganze</2> Liste</1> lesen.' },
    '<p><i>Bitte</i>: <a href="/t?a=1&amp;b=2" class="x">die <b>ganze</b> Liste</a> lesen.</p>');
});

test('an empty element and a line break are places, which may be moved', () => {
  same('<p>Back to <span data-title></span></p>', { 'Back to <1/>': '<1/> wieder' }, '<p><span data-title></span> wieder</p>');
  same('<p>One<br />two <span id="n"></span> more</p>', { 'One<1/>two <2/> more': 'Zwei <2/><1/>eins' },
    '<p>Zwei <span id="n"></span><br />eins</p>');
});

test('an element around all of a segment is not part of it, however deep', () => {
  same('<div>\n <a class="btn" href="/s"> <span><b>Sign in</b></span> </a>\n</div>', { 'Sign in': 'Los' },
    '<div>\n <a class="btn" href="/s"> <span><b>Los</b></span> </a>\n</div>');
});

test('decorations that touch the words are left out, and stay where they are', () => {
  same('<button><span class="logo"></span>Continue</button>', { Continue: 'Weiter' }, '<button><span class="logo"></span>Weiter</button>');
  same('<p><svg><title>no</title><path d="M0"/></svg>Contains horror.<br></p>', { 'Contains horror.': 'Horror.' },
    '<p><svg><title>no</title><path d="M0"/></svg>Horror.<br></p>');
  same('<dd><span id="email"></span><span hidden>an address\nnot checked</span></dd>', { 'an address not checked': 'ungeprüft' },
    '<dd><span id="email"></span><span hidden>ungeprüft</span></dd>');
});

test('a drawing inside a sentence is one piece of it', () => {
  same('<a>Play in your <span class="last">browser <svg viewBox="0 0 1 1"><path/></svg></span></a>',
    { 'Play in your <1>browser <2/></1>': 'Im <1>Browser <2/></1> spielen' },
    '<a>Im <span class="last">Browser <svg viewBox="0 0 1 1"><path/></svg></span> spielen</a>');
});

test('blocks, controls and inline elements with blocks in them part the text', () => {
  assert.deepEqual(segmentsOf('<div>Before <p>inside</p> after <input> last <a><div>card</div> more</a></div>'),
    ['Before', 'inside', 'after', 'last', 'card', 'more']);
  assert.deepEqual(segmentsOf('<label><input type="checkbox" /> Keep me signed in</label>'), ['Keep me signed in']);
});

test('segments without a letter are skipped', () => {
  same('<p>2</p><p> · </p><p><span id="a"></span></p><p>$2.99</p><p>12 <b>3</b></p><img alt="—">', {},
    '<p>2</p><p> · </p><p><span id="a"></span></p><p>$2.99</p><p>12 <b>3</b></p><img alt="—">', []);
});

test('entities are plain characters in keys, and text is escaped where it needs it', () => {
  const html = '<p>Fish &amp; chips&nbsp;&lt;now&gt; &#x263A; &#39;ok&#39;</p>';
  assert.deepEqual(segmentsOf(html), ["Fish & chips\u00a0<now> ☺ 'ok'"]);
  assert.equal(de(html, { "Fish & chips\u00a0<now> ☺ 'ok'": 'Fisch > "Chips"' }), '<p>Fisch &gt; "Chips"</p>');
  assert.throws(() => segmentsOf('<p>&bogus;</p>'), /unknown entity/);
});

test('attributes, meta texts and the title; language and locale', () => {
  const html = `<html lang="en"><head><title>Sign in</title><meta name="description" content="Short films.">
<meta property="og:title" content="Sign in" /><meta property="og:locale" content="en_US" />
<meta property="og:site_name" content="Cyrus" /><meta name="twitter:image:alt" content='A portrait'></head>
<body data-a="x > y" title="Hello"><img alt="A portrait" aria-label="Short films." src="a.png"><input placeholder="Hello" value="Hello"></body></html>`;
  assert.deepEqual(segmentsOf(html), ['Sign in', 'Short films.', 'A portrait', 'Hello']);
  const words = { 'Sign in': 'Anmelden', 'Short films.': 'Kurze "Filme".', 'A portrait': "Ein Porträt's", Hello: 'Hallo' };
  assert.equal(translatePage(html, 'zh', { words }), `<html lang="zh-Hans"><head><title>Anmelden</title><meta name="description" content="Kurze &quot;Filme&quot;.">
<meta property="og:title" content="Anmelden" /><meta property="og:locale" content="zh_CN" />
<meta property="og:site_name" content="Cyrus" /><meta name="twitter:image:alt" content='Ein Porträt&#39;s'></head>
<body data-a="x > y" title="Hallo"><img alt="Ein Porträt's" aria-label="Kurze &quot;Filme&quot;." src="a.png"><input placeholder="Hallo" value="Hello"></body></html>`);
});

test('an attribute of an element inside a translated sentence', () => {
  same('<p>See <a title="Our list" href="/">this</a> now</p>',
    { 'See <1>this</1> now': 'Jetzt <1>dies</1> sehen', 'Our list': 'Liste' },
    '<p>Jetzt <a title="Liste" href="/">dies</a> sehen</p>', ['See <1>this</1> now', 'Our list']);
});

test('JSON-LD strings that equal an entry, and nothing else in it', () => {
  const html = '<p>Films</p><script type="application/ld+json">{"@type":"Films", "Films": [ "Films" ],\n "name":"Short films.","url":"https://a/b"}</script>';
  assert.equal(de(html, { Films: 'Filme', 'Short films.': 'Kurz "so"', '@type': 'x' }),
    '<p>Filme</p><script type="application/ld+json">{"@type":"Films", "Films": [ "Filme" ],\n "name":"Kurz \\"so\\"","url":"https://a/b"}</script>');
  assert.deepEqual(dataStringsOf(html), ['Films', 'Short films.', 'https://a/b']);
});

test('a closing script tag cannot be written into JSON-LD', () => {
  const html = '<p>A &lt;/script&gt;</p><script type="application/ld+json">["A <\\/script>"]</script>';
  assert.throws(() => de(html, { 'A </script>': 'B </script>' }), /holds < or &/);
  assert.match(translatePage(html, 'de', { words: { 'A </script>': 'B' } }), /\["B"\]/);
});

test('inside a template', () => {
  same('<template><li><b>Owned</b> since <span data-when></span></li></template>',
    { '<1>Owned</1> since <2/>': 'Seit <2/> <1>deins</1>' },
    '<template><li>Seit <span data-when></span> <b>deins</b></li></template>');
});

test('scripts, styles, drawings, translate="no" and the country list are left alone', () => {
  const html = `<style>p::after { content: "<p>Hi</p>" }</style><script>const a = '<p title="no">Hi</p>';</script>
<svg aria-label="Logo"><text>Hi</text></svg><div translate="no" title="Name"><p>Hi</p></div>
<select><option value="">Choose a country</option><option value="AF">Afghanistan</option><option value="week">A week</option></select>
<textarea placeholder="Note">Hi there</textarea><noscript><p>Needs JavaScript.</p></noscript>`;
  const words = { 'Choose a country': 'Land', 'A week': 'Woche', Note: 'Notiz', 'Needs JavaScript.': 'JavaScript.' };
  assert.deepEqual(segmentsOf(html), Object.keys(words));
  assert.equal(de(html, words), html.replace('Choose a country', 'Land').replace('A week', 'Woche').replace('"Note"', '"Notiz"')
    .replace('Needs JavaScript.', 'JavaScript.'));
});

test('a translate="no" element in a sentence is one piece of it', () => {
  same('<p><span translate="no">Noise Floor</span> is <b translate="no">here</b>.</p>', { '<1/> is <2/>.': '<2/>: <1/>.' },
    '<p><b translate="no">here</b>: <span translate="no">Noise Floor</span>.</p>');
});

test('a date or a number that is kept stays inside its sentence', () => {
  same('<p><span>About <span translate="no">3</span> min</span>&nbsp;· <span>Released <time datetime="2026-01-02" translate="no">2 Jan</time></span></p>',
    { '<1>About <2/> min</1>\u00a0· <3>Released <4/></3>': '<3>Seit <4/></3> · <1><2/> Min.</1>' },
    '<p><span>Seit <time datetime="2026-01-02" translate="no">2 Jan</time></span> · <span><span translate="no">3</span> Min.</span></p>');
});

test('hidden elements are translated', () => {
  same('<p hidden data-say="x">Copied.</p>', { 'Copied.': 'Kopiert.' }, '<p hidden data-say="x">Kopiert.</p>');
});

test('the key of a repeated sentence is listed once and translated everywhere', () => {
  same('<p>Yes</p><p>Yes</p>', { Yes: 'Ja' }, '<p>Ja</p><p>Ja</p>');
});

test('English goes through as it is, and needs no file', () => {
  const html = '<html lang="en"><p>Anything</p></html>';
  assert.equal(translatePage(html, 'en'), html);
  assert.equal(textIn('en', 'Anything'), 'Anything');
});

test('every language has its file', () => {
  for (const code of ['de', 'es', 'fr', 'ja', 'ko', 'ru', 'zh']) assert.equal(typeof wordsOf(code), 'object');
  assert.throws(() => translatePage('<p>x</p>', 'it'), /no language/);
});

test('one error lists every missing segment', () => {
  assert.throws(() => de('<p>One</p><img alt="Two"><p>Three <b>x</b></p>', { One: '' }), (error) => {
    assert.deepEqual(error.missing.sort(), ['One', 'Three <1>x</1>', 'Two']);
    for (const key of error.missing) assert.ok(error.message.includes(JSON.stringify(key)));
    return true;
  });
});

test('names and addresses need no entry, and an entry still wins', () => {
  const html = '<p>Day Hike</p><p>Google</p><a>support@csarko.sh</a><p>games.csarko.sh</p><p>Stripe · csarko.sh</p>';
  assert.equal(de(html, {}, ['Day Hike']), html);
  assert.equal(de('<p>Day Hike</p>', { 'Day Hike': 'Wandertag' }, ['Day Hike']), '<p>Wandertag</p>');
  assert.equal(isKept('<1>Day Hike</1> <2/>', ['Day Hike']), true);
  assert.equal(isKept('Day Hikes', ['Day Hike']), false);
  assert.equal(isKept('Day Hike is free', ['Day Hike']), false);
  assert.equal(isKept('Dead Storage', ['Dead', 'Dead Storage']), true);
});

test('a translation is refused unless its elements are those of the English', () => {
  const html = '<p>A <a>b <i>c</i></a><br>d</p>';
  const key = 'A <1>b <2>c</2></1><3/>d';
  assert.deepEqual(segmentsOf(html), [key]);
  for (const bad of [
    'x', '<1><2>c</2></1>', '<1><2>c</2></1><3/><3/>', '<1><2>c</2></1><3/><4/>', '<1/><2>c</2><3/>', '<1><2>c</2></1><3></3>',
    '<1><2>c</1></2><3/>', '<1><2>c</2><3/>', '<1>c</1><2>c</2><3/>', '<1><2>c</2></1><3/></1>',
    '<1><2>c</2></1><3/> —', '<1><2>c</2></1><3/> &amp;', '<1><2>c</2></1><3/> a<b', '<1><2>c</2></1><3/> A & B', 7,
  ]) {
    assert.throws(() => de(html, { [key]: bad }), (error) => error.invalid[0] === key, String(bad));
    process.env.WORDS_MISSING = 'mark';
    assert.throws(() => de(html, { [key]: bad }), /refused/, String(bad));
    delete process.env.WORDS_MISSING;
  }
  assert.equal(de(html, { [key]: '<3/><1><2>C</2> B</1>' }), '<p><br><a><i>C</i> B</a></p>');
});

test('WORDS_MISSING=mark writes the English with the language before it', () => {
  process.env.WORDS_MISSING = 'mark';
  try {
    const html = '<html lang="en"><p>Read <a href="/">this</a> &amp; that</p><img alt="Me"><script type="application/ld+json">{"d":"Me"}</script></html>';
    assert.equal(de(html, {}), '<html lang="de"><p>[de] Read <a href="/">this</a> &amp; that</p><img alt="[de] Me"><script type="application/ld+json">{"d":"[de] Me"}</script></html>');
    assert.equal(textIn('de', 'Sign out', { words: {} }), '[de] Sign out');
  } finally {
    delete process.env.WORDS_MISSING;
  }
});

test('textIn gives the plain words of a script', () => {
  assert.equal(textIn('de', 'Sign out', { words: { 'Sign out': 'Abmelden' } }), 'Abmelden');
  assert.equal(textIn('de', 'Google', { words: {} }), 'Google');
  assert.throws(() => textIn('de', 'Sign out', { words: {} }), /missing 1/);
  assert.throws(() => textIn('de', 'Sign out', { words: { 'Sign out': 'a — b' } }), /em-dash/);
});

test('HTML that is not well formed stops the build', () => {
  for (const html of ['<div><p>x</div>', '<p>x', '<script>x', '<!-- x']) assert.throws(() => segmentsOf(html), /html:/, html);
  assert.deepEqual(segmentsOf('<p>1 < 2 is true</p>'), ['1 < 2 is true']);
});
