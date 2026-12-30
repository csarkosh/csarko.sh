/**
 * translate.mjs: puts a finished English page into another language, gettext-like. The page is cut into
 * segments, each looked up in words/<code>.json as { "English segment": "translation" }. Everything that
 * is not translated is copied byte for byte. README.md has the rules.
 */

import { readFileSync } from 'node:fs';
import { decode, parse } from './html.mjs';
import { LANGUAGES } from './languages.mjs';

const INLINE = new Set(['a', 'b', 'i', 'em', 'strong', 'span', 'br', 'small']);
// Stand in a sentence as one piece that is never looked into.
const PIECES = new Set(['svg', 'img', 'wbr']);
// With translate="no", one of these is a piece too: a name, a number or a date inside a sentence.
const KEPT = new Set([...INLINE, 'time', 'code', 'abbr']);
const ATTRIBUTES = ['alt', 'aria-label', 'title', 'placeholder'];
const METAS = new Set(['description', 'og:title', 'og:description', 'og:image:alt', 'twitter:title', 'twitter:description', 'twitter:image:alt']);
// Names that are the same in every language, beside the titles the caller keeps.
const ALWAYS_KEPT = ['Google', 'Stripe', 'csarko.sh'];
const ADDRESS = /[^\s<>]+@[^\s<>]+\.[a-z]{2,}|(?:https?:\/\/)?(?:[\w-]+\.)+(?:sh|com|org|net|io)\b(?:\/[^\s<>]*)?/gi;

const SPACE = /[ \t\n\r\f]+/g;
const collapse = (text) => text.replace(SPACE, ' ').replace(/^ | $/g, '');
const hasLetter = (text) => /\p{L}/u.test(text);

/** Whether a segment is made only of names and addresses, and so needs no entry. */
export function isKept(key, keep = []) {
  let rest = key.replace(/<\/?\d+\/?>/g, ' ').replace(ADDRESS, ' ');
  // The longest first, so that a title is not broken by a shorter one inside it.
  for (const name of [...ALWAYS_KEPT, ...keep].sort((a, b) => b.length - a.length)) {
    const exact = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (exact) rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${exact}(?![\\p{L}\\p{N}])`, 'gu'), ' ');
  }
  return !hasLetter(rest);
}

const no = (el) => el.attrs.get('translate')?.value === 'no';
const isPiece = (el) => PIECES.has(el.name) || (KEPT.has(el.name) && no(el));
const isInline = (node) => node.type === 'text' || (node.type === 'element'
  && (isPiece(node) || (INLINE.has(node.name) && node.children.every(isInline))));

// Written <n/> in a key: a piece, or an element with nothing but space in it.
const isEmpty = (el, html) => isPiece(el) || el.children.every((child) => child.type === 'text' && !collapse(html.slice(child.start, child.end)));

/** A run without what stands at its edges and is no part of the sentence. */
function narrow(run, html) {
  let items = run;
  const blank = (node) => node.type === 'text' && !collapse(html.slice(node.start, node.end));
  // An empty element with a space between it and the words is a place in the sentence; one that touches
  // them is a decoration (an icon, a logo), and so is a line break.
  const loose = (node, neighbour, space) => node.type === 'element' && (PIECES.has(node.name) || (!no(node) && isEmpty(node, html)))
    && (node.name === 'br' || !neighbour || neighbour.type !== 'text' || !space.test(html.slice(neighbour.start, neighbour.end)));
  for (;;) {
    for (let before = -1; before !== items.length;) {
      before = items.length;
      if (items.length && (blank(items[0]) || loose(items[0], items[1], /^[ \t\n\r\f]/))) items = items.slice(1);
      if (items.length && (blank(items.at(-1)) || loose(items.at(-1), items.at(-2), /[ \t\n\r\f]$/))) items = items.slice(0, -1);
    }
    // An element around the whole segment is not part of it.
    const only = items.length === 1 && items[0].type === 'element' && !isPiece(items[0]) ? items[0] : null;
    if (!only) return items;
    items = only.children;
  }
}

/** The key of a run, its numbered elements, and the span of the source that a translation replaces. */
function segment(items, html) {
  const elements = [];
  let words = '';
  const write = (node, parent) => {
    if (node.type === 'text') {
      const text = decode(html.slice(node.start, node.end));
      words += text;
      return text;
    }
    const number = elements.length + 1;
    const empty = isEmpty(node, html);
    elements.push({ node, parent, empty });
    if (empty) return `<${number}/>`;
    return `<${number}>${node.children.map((child) => write(child, number)).join('')}</${number}>`;
  };
  const key = collapse(items.map((node) => write(node, 0)).join(''));
  if (!hasLetter(words)) return null;
  const first = items[0];
  const last = items.at(-1);
  const start = first.type === 'text' ? first.start + /^[ \t\n\r\f]*/.exec(html.slice(first.start, first.end))[0].length : first.start;
  const end = last.type === 'text' ? last.end - /[ \t\n\r\f]*$/.exec(html.slice(last.start, last.end))[0].length : last.end;
  return { key, elements, start, end };
}

const isData = (el) => el.name === 'script' && el.attrs.get('type')?.value.toLowerCase() === 'application/ld+json';
// The country list is written by the builds in the page's language.
const isCountry = (el) => el.name === 'option' && /^[A-Z]{2}$/.test(el.attrs.get('value')?.value ?? '');

/** What in a page can be translated, in the order it stands in. */
function scan(html) {
  const found = [];
  const data = [];
  const attribute = (attr) => {
    const key = attr && collapse(attr.value);
    if (key && hasLetter(key)) found.push({ type: 'attribute', key, attr });
  };
  const visit = (el, inSentence) => {
    if (no(el) || el.name === 'svg' || el.name === 'style') return;
    if (el.name === 'script') {
      if (isData(el)) data.push(el);
      return;
    }
    for (const name of ATTRIBUTES) attribute(el.attrs.get(name));
    if (el.name === 'meta' && METAS.has(el.attrs.get('name')?.value ?? el.attrs.get('property')?.value)) attribute(el.attrs.get('content'));
    if (el.name === 'textarea' || isCountry(el)) return;
    let run = [];
    const end = () => {
      const items = narrow(run, html);
      const made = items.length ? segment(items, html) : null;
      if (made) found.push({ type: 'segment', ...made });
      run.forEach((node) => node.type === 'element' && visit(node, true));
      run = [];
    };
    for (const child of el.children) {
      // Inside a sentence the run above already holds everything.
      if (inSentence) {
        if (child.type === 'element') visit(child, true);
      } else if (isInline(child)) {
        run.push(child);
      } else {
        end();
        if (child.type === 'element') visit(child, false);
      }
    }
    end();
  };
  visit(parse(html), false);
  return { found, data };
}

/** The keys of a page's sentences and attributes, each once, in the order they stand in. */
export function segmentsOf(html) {
  return [...new Set(scan(html).found.map(({ key }) => key))];
}

// The strings of a JSON-LD block, but for names of properties and for what an "@..." property says.
// Every string is matched, or the quotes would be paired wrongly; a match with a group is not a value.
const STRING = /("@(?:\\.|[^"\\])*"\s*:\s*"(?:\\.|[^"\\])*")|"(?:\\.|[^"\\])*"(\s*:)?/g;

/** The string values in a page's JSON-LD. */
export function dataStringsOf(html) {
  return scan(html).data.flatMap((el) => [...html.slice(el.openEnd, el.closeStart).matchAll(STRING)]
    .filter(([, typed, name]) => !typed && !name).map(([text]) => collapse(JSON.parse(text))));
}

function languageOf(code) {
  const language = LANGUAGES.find((one) => one.code === code);
  if (!language) throw new Error(`words: no language "${code}"`);
  return language;
}

const files = new Map();
/** words/<code>.json. */
export function wordsOf(code) {
  languageOf(code);
  if (code === 'en') return {};
  if (!files.has(code)) files.set(code, JSON.parse(readFileSync(new URL(`${code}.json`, import.meta.url), 'utf8')));
  return files.get(code);
}

const MARKER = /<(\/?)([1-9]\d*)(\/?)>/g;

/**
 * A translation as a tree of texts and element numbers, or the reason it is refused. `elements` are the
 * key's: each must appear once, in its own form and inside the same element as in the English.
 */
function read(translation, elements) {
  if (typeof translation !== 'string') return { problem: 'is not a string' };
  if (translation.includes('\u2014')) return { problem: 'holds an em-dash' };
  const root = [];
  const open = [{ number: 0, children: root }];
  const used = new Set();
  const parts = translation.split(MARKER);
  for (let i = 0; i < parts.length; i += 4) {
    if (/[<&]/.test(parts[i])) return { problem: 'holds < or & beyond its numbered elements' };
    if (parts[i]) open.at(-1).children.push(parts[i]);
    if (i + 1 === parts.length) break;
    const [closing, digits, empty] = parts.slice(i + 1, i + 4);
    const number = Number(digits);
    if (closing) {
      if (empty || open.length === 1 || open.pop().number !== number) return { problem: `closes <${number}> out of turn` };
      continue;
    }
    const element = elements[number - 1];
    if (!element || used.has(number) || element.empty !== Boolean(empty) || element.parent !== open.at(-1).number) {
      return { problem: `has <${number}${empty}> where the English has none like it` };
    }
    used.add(number);
    const node = { number, children: [] };
    open.at(-1).children.push(node);
    if (!empty) open.push(node);
  }
  if (open.length !== 1) return { problem: `leaves <${open.at(-1).number}> open` };
  if (used.size !== elements.length) return { problem: 'does not use every numbered element of the English' };
  return { tree: root };
}

const escapeText = (text) => text.replace(/>/g, '&gt;');
const escapeValue = (text, quote) => escapeText(text).replace(quote === "'" ? /'/g : /"/g, quote === "'" ? '&#39;' : '&quot;');

const marking = () => process.env.WORDS_MISSING === 'mark';

function failure(code, missing, invalid) {
  const lines = [
    ...(missing.size ? [`words/${code}.json is missing ${missing.size}:`, ...[...missing].map((key) => `  ${JSON.stringify(key)}`)] : []),
    ...(invalid.size ? [`words/${code}.json has ${invalid.size} refused:`, ...[...invalid].map(([key, why]) => `  ${JSON.stringify(key)} ${why}`)] : []),
  ];
  return Object.assign(new Error(lines.join('\n')), { missing: [...missing], invalid: [...invalid.keys()] });
}

/** A lookup that remembers what failed. It gives the translation's tree, 'mark', or nothing to do. */
function finder(code, words, keep) {
  const missing = new Set();
  const invalid = new Map();
  const find = (key, elements = []) => {
    if (Object.hasOwn(words, key) && words[key] !== '') {
      const { tree, problem } = read(words[key], elements);
      if (problem) invalid.set(key, problem);
      return tree ?? null;
    }
    if (isKept(key, keep)) return null;
    if (marking()) return 'mark';
    missing.add(key);
    return null;
  };
  const done = () => {
    if (missing.size || invalid.size) throw failure(code, missing, invalid);
  };
  return { find, done };
}

/** The few words of a script, as plain text: whoever puts them somewhere escapes them for that place. */
export function textIn(code, english, { keep = [], words = wordsOf(code) } = {}) {
  if (languageOf(code).code === 'en') return english;
  const { find, done } = finder(code, words, keep);
  const found = find(collapse(english));
  done();
  if (found === 'mark') return `[${code}] ${english}`;
  return found ? found.join('') : english;
}

/** The page in the language of `code`. Throws one error that names every missing and refused entry. */
export function translatePage(html, code, { keep = [], words = wordsOf(code) } = {}) {
  const language = languageOf(code);
  if (code === 'en') return html;
  const { find, done } = finder(code, words, keep);
  const { found, data } = scan(html);
  const edits = [];
  const sentences = [];

  for (const item of found) {
    if (item.type === 'segment') {
      sentences.push(item);
      continue;
    }
    const tree = find(item.key);
    const { start, end, quote } = item.attr;
    if (tree === 'mark') edits.push({ start, end: start, text: `[${code}] ` });
    else if (tree) {
      const value = escapeValue(tree.join(''), quote);
      edits.push({ start, end, text: quote ? value : `"${value}"` });
    }
  }

  // The language of the document and of its share card.
  const elements = [];
  const collect = (el) => el.children.forEach((child) => {
    if (child.type === 'element') {
      elements.push(child);
      collect(child);
    }
  });
  collect(parse(html));
  for (const el of elements) {
    if (el.name === 'html') {
      const lang = el.attrs.get('lang');
      if (lang) edits.push({ start: lang.start, end: lang.end, text: language.html });
      else edits.push({ start: el.start + 5, end: el.start + 5, text: ` lang="${language.html}"` });
    }
    if (el.name === 'meta' && el.attrs.get('property')?.value === 'og:locale') {
      const { start, end } = el.attrs.get('content');
      edits.push({ start, end, text: language.og });
    }
  }

  const known = new Set(found.map(({ key }) => key));
  for (const el of data) {
    const block = html.slice(el.openEnd, el.closeStart);
    for (const match of block.matchAll(STRING)) {
      if (match[1] || match[2]) continue;
      const key = collapse(JSON.parse(match[0]));
      // Only what is a sentence somewhere: a JSON-LD string of its own needs no entry.
      if (!known.has(key) && !(Object.hasOwn(words, key) && words[key] !== '')) continue;
      const tree = find(key);
      if (!tree) continue;
      const value = tree === 'mark' ? `[${code}] ${JSON.parse(match[0])}` : tree.join('');
      const start = el.openEnd + match.index;
      edits.push({ start, end: start + match[0].length, text: JSON.stringify(value).replace(/</g, '\\u003c') });
    }
  }

  edits.sort((a, b) => a.start - b.start);
  // A stretch of the source with the edits inside it made.
  const slice = (from, to) => {
    let out = '';
    let at = from;
    for (const { start, end, text } of edits) {
      if (start < from || end > to) continue;
      out += html.slice(at, start) + text;
      at = end;
    }
    return out + html.slice(at, to);
  };

  const rendered = [];
  for (const { key, elements: numbered, start, end } of sentences) {
    const tree = find(key, numbered);
    if (!tree) continue;
    const write = (node) => {
      if (typeof node === 'string') return escapeText(node);
      const { node: el, empty } = numbered[node.number - 1];
      if (empty) return slice(el.start, el.end);
      return slice(el.start, el.openEnd) + node.children.map(write).join('') + slice(el.closeStart, el.end);
    };
    rendered.push({ start, end, text: tree === 'mark' ? `[${code}] ${slice(start, end)}` : tree.map(write).join('') });
  }
  done();

  // A sentence has taken the edits inside it with it.
  const outside = edits.filter((edit) => !rendered.some(({ start, end }) => edit.start >= start && edit.end <= end));
  let out = '';
  let at = 0;
  for (const { start, end, text } of [...outside, ...rendered].sort((a, b) => a.start - b.start)) {
    out += html.slice(at, start) + text;
    at = end;
  }
  return out + html.slice(at);
}
