// docs_lib.mjs — the pure half of the docs build: docs/published/*.md in, page text out.
// build_docs.mjs does the file I/O. Nothing here reads the clock or the disk, so the same
// sources always produce the same bytes. Tests: ../tests/docs_lib.test.mjs (node --test).
import { Marked } from './vendor/marked.esm.mjs';
import { ICON_CSS } from '../../../../donate/icon.mjs';
import { SCENE_CSS } from '../../../../look/build.mjs';

export const SITE = 'https://csarko.sh';
// Where the docs are served: /research/<slug> and the /research index, built into public/research/.
// Their sources stay in docs/published/. They were served at /docs until 2026-09-17, and
// firebase.json's redirects 301 those old URLs here.
export const DOCS_DIR = 'research';

export class DocError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DocError';
  }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);

// ---------------------------------------------------------------- front matter

// key -> required?
// "series" names the run of docs it belongs to (two or more share the name, read in published
// order), and "related" the slugs its What next section offers, in that order; without it the
// build picks by shared category (2026-10-23, so no doc ends in a dead end). What next lists
// MAX_QUESTIONS docs at most and the next part of a series takes the first place, so a doc names
// up to three, and the third is not shown on a doc that has a next part.
// "watch" with "watch-title" is the video a doc is about, drawn as a pill in its header so the
// reader can open it from the first screen (Cyrus, 2026-11-12, for The Well: the whole doc is about
// that film and its only link was a source at the bottom), or the channel of the one creator whose
// videos it studies. A doc about a small creator's work always links their work, not his (Cyrus,
// 2026-11-15: "For articles about other author's work, it should always link to their work and not
// mine: The Well, Evillica"; a large company's, such as Remedy's or OpenAI's, gets his project's
// pill instead, since his traffic does nothing for them); so does a doc that reviews many authors'.
// "project" ties a doc to the game, app or film its research was done for (a slug in docs/games,
// docs/apps or docs/films, or "none"), so the page can send its reader on to it (Cyrus, 2026-11-13,
// after the metrics review: 91% of visits never opened a second page and no doc linked its app or
// film; design: docs/superpowers/specs/2026-11-13-doc-reading-and-funnel-research.md).
// "project-line" replaces the default sentence that introduces the project after the Short answer,
// "closing" is the doc's last paragraph (what the reader can now recognise in the project and
// where to see it), and "asks" is the question this doc answers in a reader's words, the link's
// text when another doc points here. The page appends the project's link to both sentences itself.
// "pill" is the words of the project's pill under the title, written for the doc (Cyrus, 2026-11-15:
// "The hyperlink text need to contain something relevant to the article", so "See the night mist in
// Day Hike" and not "Play Day Hike in your browser"). Required on a doc with a project, refused on a
// doc with "watch": a doc about another film keeps that film's pill alone (Cyrus, of The Well).
const FIELDS = { description: true, published: true, categories: true, updated: false, source: false, series: false, related: false, watch: false, 'watch-title': false, project: true, pill: false, 'project-line': false, closing: false, asks: false };
const MAX_PROJECT_LINE = 240;
const MAX_PILL = 60;
const MAX_CLOSING = 520;
const MAX_ASKS = 90;
const MAX_WATCH_TITLE = 60;
const MAX_QUESTIONS = 3;
const MAX_RELATED = MAX_QUESTIONS;
// The page prints these as written, so Markdown in one would show as its marks.
const PLAIN_FIELDS = ['project-line', 'closing', 'asks', 'pill'];
const MARKDOWN = /`|\*|\[[^\]]*\]\([^)]*\)|(?<!\w)_[^_\s](?:[^_]*[^_\s])?_(?!\w)/;
const SERIES_NAME = /^[A-Z][A-Za-z0-9' ]{2,39}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The categories a doc may carry (Cyrus, 2026-10-13), in the order the /research filter
// chips show them. One to three per doc, written in front matter as
// `categories: Rendering, Worlds and terrain`, spelled exactly as here; the build refuses
// anything else, so no doc is published uncategorised. Adding one here adds its chip.
export const CATEGORIES = ['Distributed systems', 'AI', 'Rendering', 'Worlds and terrain', 'Game design', 'Film', 'Tooling'];
const MAX_CATEGORIES = 3;
/** "worlds-and-terrain" from "Worlds and terrain": the token the chips and the cards share. */
export const categorySlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
// Docs published from this date cite their sources in IEEE style: numbered [n] markers in the
// text and a numbered "## Sources" list. Older docs build as they are until they are converted,
// and a converted one is held to the same rules (renderMarkdown checks any doc whose Sources
// section is a numbered list).
export const IEEE_SINCE = '2026-09-23';
// Docs published from this date say when their "now" was (Cyrus, 2026-10-23): a paragraph that
// says today, now, currently and the like must carry "as of <date>", so a doc never claims a state
// of the game, a tool or a market that has since moved on. Quotes, code and Sources are exempt.
export const DATED_SINCE = '2026-10-24';
const UNDATED = /\b(today|now|currently|nowadays|at the moment|at present|these days|so far|not yet|no longer)\b/i;

/** The paragraphs of a doc's prose before Sources that speak of the present without a date. */
export function undatedParagraphs(body) {
  const prose = body.split(/^##\s+(?:\d+\.\s+)?Sources\s*$/im)[0].replace(/^```[\s\S]*?^```/gm, '');
  return prose.split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith('#'))
    .filter((p) => {
      const plain = p.replace(/`[^`]*`/g, '').replace(/"[^"]*"/g, '').replace(/\]\([^)]*\)/g, ']');
      return UNDATED.test(plain) && !/\bas of\b/i.test(plain);
    });
}
// Games, apps and films share one list, /projects (Cyrus, 2026-10-26). "order" places a project
// in it, 1 first, across all three kinds; "alt" on a game describes its card's preview, which
// comes from the same place as an app's (assets/apps/<slug>.png). "account" on a game or a film is
// its title's id on the account site (accounts/titles.mjs), which says on the front pages of games.
// and films. what it costs. "genres" are a game's tags on the front page of games., where a player
// chooses what to play; its "tags" say on /projects what it is built with.
const GAME_FIELDS = { description: true, status: true, tags: true, genres: false, play: false, repo: false, released: false, playtime: false, order: false, alt: false, blurb: false, account: false };
// An app is software to download or use: "page" is its own page (on apps.csarko.sh), "platforms"
// what it runs on, "license" joins the status in the card's kicker when the app is open source,
// and "alt" describes its card's preview image (assets/apps/<slug>.png, and <slug>-dark.png for
// the dark theme if it has one), which the card shows only when alt is given. "link" names the
// card's link to the page ("Download and docs" unless it says otherwise, e.g. "Install and docs").
// "order" places it on /projects (1 first); "sections" names the README's H2 sections
// its page keeps, in the README's words, when the whole README is not the page.
// `recording` is a loop the app's page plays (an .mp4 in the app's repository, its poster the same
// name as .jpg), `recording-under` the README's `## ` heading it goes under, `recording-alt` what
// it shows (Cyrus, 2026-10-31: Arkos IDE's window through its themes, under "Who it's for").
const APP_FIELDS = { description: true, status: true, page: true, platforms: true, tags: true, license: false, repo: false, released: false, alt: false, link: false, order: false, sections: false, recording: false, 'recording-under': false, 'recording-alt': false, promo: false, 'promo-link': false, 'hero-video': false, 'hero-video-alt': false, swap: false, blurb: false, layouts: false, 'layouts-show': false, 'layouts-lede': false, 'layouts-copy': false, themes: false, 'themes-lede': false };
// A film is a video hosted on YouTube: the page carries its poster and links out, so every field
// here but "order" is needed to build the card and its VideoObject. "alt" describes the poster.
// There is no warning field: every film card carries the same notice (FILM_NOTICE).
const FILM_FIELDS = { description: true, watch: true, released: true, runtime: true, alt: true, tags: true, model: true, order: false, focus: false, blurb: false, account: false };
// A film's main AI model, shown as the first tag on its card (Cyrus, 2026-10-29), written the way
// the tag reads: "Video model: Veo 3.1", or "Image model: ..." for a film animated from stills with
// no video model. Only the one model may be named in public (film-generation's AGENTS.md, "What the
// public may know"): never a second model, a tool or the pipeline.
const FILM_MODEL = /^(Video|Image) model: (\S.{0,39})$/;

// Either shape YouTube serves a video at; the 11-character id is what the embed and poster need.
const WATCH_URL = /^https:\/\/(?:www\.)?youtube\.com\/(?:shorts\/|watch\?v=)([A-Za-z0-9_-]{11})$/;
// A doc's watch may also be a creator's channel, for a doc about several of one creator's videos
// (Evillica's three Shorts; Cyrus, 2026-11-15: a doc about another author's work links their work).
const CHANNEL_URL = /^https:\/\/(?:www\.)?youtube\.com\/@[A-Za-z0-9._-]{3,30}$/;
const RUNTIME = /^(\d{1,2}):([0-5]\d)$/;

// A game's status is also the kicker line above its title, so the two can never disagree.
const STATUSES = { playable: 'Playable now · No install', 'in-development': 'In development' };
const APP_STATUSES = { released: 'Released', 'in-development': 'In development' };

const isDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Every source file carries the same shape of block, so this reads it and the two functions
// below say what the values have to mean. `fields` decides which keys are allowed and required.
function parseBlock(text, file, fields) {
  const normalized = text.replace(/\r\n/g, '\n');
  const block = /^---\n([\s\S]*?)\n---\n/.exec(normalized);
  if (!block) throw new DocError(`${file}: must start with a --- front matter block`);
  const meta = {};
  for (const line of block[1].split('\n')) {
    if (!line.trim()) continue;
    const kv = /^([a-z]+(?:-[a-z]+)*):\s*(.*)$/.exec(line);
    if (!kv) throw new DocError(`${file}: front matter line is not "key: value": ${line}`);
    const [, key, value] = kv;
    if (!(key in fields)) throw new DocError(`${file}: unknown front matter key "${key}"`);
    if (key in meta) throw new DocError(`${file}: duplicate front matter key "${key}"`);
    meta[key] = value.trim();
  }
  for (const [key, required] of Object.entries(fields)) {
    if (required && !meta[key]) throw new DocError(`${file}: front matter needs "${key}"`);
  }
  const length = [...meta.description].length;
  if (length < 70 || length > 160) throw new DocError(`${file}: description is ${length} characters (70–160)`);
  // A project's blurb: the phrase that follows its name where a research doc introduces it
  // ("Day Hike, a co-op horror game that runs in your browser"), so lower case and no full stop.
  if (meta.blurb !== undefined) {
    const n = [...meta.blurb].length;
    if (n < 10 || n > 90 || /[.!?]$/.test(meta.blurb) || !/^[a-z0-9]/.test(meta.blurb)) throw new DocError(`${file}: blurb is a phrase of 10 to 90 characters that follows the project's name: lower case, no full stop (${n})`);
  }
  return { meta, body: normalized.slice(block[0].length) };
}

export function parseFrontMatter(text, file) {
  const { meta, body } = parseBlock(text, file, FIELDS);
  if (!isDate(meta.published)) throw new DocError(`${file}: published must be a real YYYY-MM-DD date`);
  if (meta.updated !== undefined) {
    if (!isDate(meta.updated)) throw new DocError(`${file}: updated must be a real YYYY-MM-DD date`);
    if (meta.updated < meta.published) throw new DocError(`${file}: updated is before published`);
  }
  if (meta.source !== undefined && !/^https:\/\/github\.com\/\S+$/.test(meta.source)) {
    throw new DocError(`${file}: source must be an https://github.com/ URL`);
  }
  const names = meta.categories.split(',').map((s) => s.trim()).filter(Boolean);
  for (const name of names) {
    if (!CATEGORIES.includes(name)) throw new DocError(`${file}: unknown category "${name}" (one of: ${CATEGORIES.join(', ')})`);
  }
  if (names.length === 0) throw new DocError(`${file}: categories needs at least one of: ${CATEGORIES.join(', ')}`);
  if (new Set(names).size !== names.length) throw new DocError(`${file}: a category is listed twice`);
  if (names.length > MAX_CATEGORIES) throw new DocError(`${file}: ${names.length} categories; at most ${MAX_CATEGORIES}`);
  meta.categories = CATEGORIES.filter((c) => names.includes(c));
  if (meta.series !== undefined && !SERIES_NAME.test(meta.series)) {
    throw new DocError(`${file}: series must be 3 to 40 letters, digits, spaces or apostrophes, starting with a capital`);
  }
  if (meta.related !== undefined) {
    const related = meta.related.split(',').map((s) => s.trim()).filter(Boolean);
    if (!related.length || related.length > MAX_RELATED) throw new DocError(`${file}: related names 1 to ${MAX_RELATED} doc slugs`);
    const bad = related.find((s) => !SLUG.test(s));
    if (bad) throw new DocError(`${file}: related "${bad}" is not a doc slug (the URL's last part, no date)`);
    if (new Set(related).size !== related.length) throw new DocError(`${file}: a related doc is listed twice`);
    meta.related = related;
  }
  if (meta.project !== undefined && meta.project !== 'none' && !SLUG.test(meta.project)) {
    throw new DocError(`${file}: project must be a game's, app's or film's slug, or none`);
  }
  const hasProject = meta.project !== undefined && meta.project !== 'none';
  if (meta.pill !== undefined) {
    if (!hasProject) throw new DocError(`${file}: pill without a project`);
    if (meta.watch !== undefined) throw new DocError(`${file}: pill with watch; a doc about another video keeps that video's pill alone`);
    const length = [...meta.pill].length;
    if (length < 10 || length > MAX_PILL) throw new DocError(`${file}: pill is ${length} characters (10 to ${MAX_PILL})`);
    if (/[.!?,:;]$/.test(meta.pill)) throw new DocError(`${file}: pill ends without punctuation (the page adds the arrow)`);
    // Cyrus, 2026-11-15: "I like the 'See the ... in Day Hike →' phrasing. Make them like that."
    if (!/^See the \S.* (?:in|on) \S/.test(meta.pill)) throw new DocError(`${file}: pill reads "See the <what this doc explains> in <the project>" ("See the night mist in Day Hike")`);
  } else if (hasProject && meta.watch === undefined) {
    throw new DocError(`${file}: a doc with a project needs "pill", the words of its link under the title, written for this doc ("See the night mist in Day Hike")`);
  }
  if (meta['project-line'] !== undefined) {
    if (meta.project === undefined || meta.project === 'none') throw new DocError(`${file}: project-line without a project`);
    const length = [...meta['project-line']].length;
    if (length < 20 || length > MAX_PROJECT_LINE) throw new DocError(`${file}: project-line is ${length} characters (20 to ${MAX_PROJECT_LINE})`);
    if (!/[.!?]$/.test(meta['project-line'])) throw new DocError(`${file}: project-line must be whole sentences, ending in a full stop (the page adds the link after it)`);
  }
  if (meta.closing !== undefined) {
    const length = [...meta.closing].length;
    if (length < 40 || length > MAX_CLOSING) throw new DocError(`${file}: closing is ${length} characters (40 to ${MAX_CLOSING})`);
    if (!/[.!?]$/.test(meta.closing)) throw new DocError(`${file}: closing must be whole sentences, ending in a full stop`);
  }
  if (meta.asks !== undefined) {
    const length = [...meta.asks].length;
    if (length < 15 || length > MAX_ASKS || !meta.asks.endsWith('?')) throw new DocError(`${file}: asks is one question of 15 to ${MAX_ASKS} characters ending in "?" (${length})`);
  }
  for (const key of PLAIN_FIELDS) {
    if (meta[key] !== undefined && MARKDOWN.test(meta[key])) throw new DocError(`${file}: ${key} is plain text, printed as written: no Markdown in it (backticks, *emphasis*, _emphasis_ or a [link](...))`);
  }
  if (meta['watch-title'] !== undefined && meta.watch === undefined) throw new DocError(`${file}: watch-title without "watch"`);
  if (meta.watch !== undefined) {
    if (!WATCH_URL.test(meta.watch) && !CHANNEL_URL.test(meta.watch)) throw new DocError(`${file}: watch must be a youtube.com/shorts/<id>, youtube.com/watch?v=<id> or youtube.com/@<channel> URL`);
    const title = meta['watch-title'];
    if (!title) throw new DocError(`${file}: watch needs "watch-title", the video's name for the button`);
    const length = [...title].length;
    if (length > MAX_WATCH_TITLE) throw new DocError(`${file}: watch-title is ${length} characters (1 to ${MAX_WATCH_TITLE})`);
    meta.watch = { url: meta.watch, title };
    delete meta['watch-title'];
  }
  return { meta, body };
}

export function parseGameFrontMatter(text, file) {
  const { meta, body } = parseBlock(text, file, GAME_FIELDS);
  if (!(meta.status in STATUSES)) {
    throw new DocError(`${file}: status must be ${Object.keys(STATUSES).join(' or ')}`);
  }
  if (meta.play !== undefined && !/^https:\/\/\S+$/.test(meta.play)) {
    throw new DocError(`${file}: play must be an https:// URL`);
  }
  if (meta.repo !== undefined && !/^https:\/\/github\.com\/\S+$/.test(meta.repo)) {
    throw new DocError(`${file}: repo must be an https://github.com/ URL`);
  }
  if (meta.released !== undefined && !isDate(meta.released)) {
    throw new DocError(`${file}: released must be a real YYYY-MM-DD date`);
  }
  const tags = meta.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
  if (!tags.length || tags.length > 5) throw new DocError(`${file}: tags must be 1 to 5 comma-separated names`);
  const genres = meta.genres?.split(',').map((genre) => genre.trim()).filter(Boolean);
  if (genres && (!genres.length || genres.length > 6)) throw new DocError(`${file}: genres must be 1 to 6 comma-separated names`);
  checkAccount(meta, file);
  return { meta: { ...meta, tags, genres, playtime: parsePlaytime(meta, file), order: parseOrder(meta, file) }, body };
}

// The minutes a first play takes, as [minutes] or [from, to].
function parsePlaytime(meta, file) {
  if (meta.playtime === undefined) return undefined;
  const found = /^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(meta.playtime);
  const minutes = found ? found.slice(1).filter(Boolean).map(Number) : [];
  if (!found || (minutes.length === 2 && minutes[0] >= minutes[1])) {
    throw new DocError(`${file}: playtime must be the minutes of a first play: a whole number ("20") or a range ("5-10", the first smaller)`);
  }
  return minutes;
}

// Whether there is such a title is for the build that asks the account site's list (fronts/build.mjs).
function checkAccount(meta, file) {
  if (meta.account !== undefined && !/^[a-z0-9]+$/.test(meta.account)) {
    throw new DocError(`${file}: account is a title id of accounts/titles.mjs, lower-case letters and digits ("dayhike")`);
  }
}

// A project's place on /projects: a whole number from 1, or undefined to follow the ordered ones.
function parseOrder(meta, file) {
  if (meta.order === undefined) return undefined;
  const order = Number(meta.order);
  if (!Number.isInteger(order) || order < 1) throw new DocError(`${file}: order must be a whole number from 1`);
  return order;
}

export function parseAppFrontMatter(text, file) {
  const { meta, body } = parseBlock(text, file, APP_FIELDS);
  if (!(meta.status in APP_STATUSES)) {
    throw new DocError(`${file}: status must be ${Object.keys(APP_STATUSES).join(' or ')}`);
  }
  if (!/^https:\/\/\S+$/.test(meta.page)) throw new DocError(`${file}: page must be an https:// URL`);
  if (meta.repo !== undefined && !/^https:\/\/github\.com\/\S+$/.test(meta.repo)) {
    throw new DocError(`${file}: repo must be an https://github.com/ URL`);
  }
  if (meta.released !== undefined && !isDate(meta.released)) {
    throw new DocError(`${file}: released must be a real YYYY-MM-DD date`);
  }
  const tags = meta.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
  if (!tags.length || tags.length > 5) throw new DocError(`${file}: tags must be 1 to 5 comma-separated names`);
  const order = parseOrder(meta, file);
  const sections = meta.sections === undefined ? undefined : meta.sections.split(',').map((s) => s.trim()).filter(Boolean);
  if (sections !== undefined && !sections.length) throw new DocError(`${file}: sections names at least one heading`);
  let recording;
  if (meta.recording !== undefined || meta['recording-under'] !== undefined || meta['recording-alt'] !== undefined) {
    if (!/^[\w./-]+\.mp4$/.test(meta.recording ?? '') || meta.recording.includes('..') || meta.recording.startsWith('/')) {
      throw new DocError(`${file}: recording must be the .mp4's path inside the repository`);
    }
    if (!meta['recording-under'] || !meta['recording-alt']) throw new DocError(`${file}: a recording needs recording-under (the README heading it goes under) and recording-alt (what it shows)`);
    recording = { file: meta.recording, under: meta['recording-under'], alt: meta['recording-alt'] };
  }
  // The store page's promo card (apps/product.mjs): one line and where its link goes, an https://
  // URL or a #heading on the page.
  let promo;
  if (meta.promo !== undefined || meta['promo-link'] !== undefined) {
    if (!meta.promo || !/^(https:\/\/\S+|#[\w-]+)$/.test(meta['promo-link'] ?? '')) {
      throw new DocError(`${file}: a promo needs its line and promo-link, an https:// URL or a #heading`);
    }
    promo = { text: meta.promo, link: meta['promo-link'] };
  }
  // The store page's opening clip (apps/product.mjs): an .mp4 in the app's repository with its
  // poster beside it as .jpg, played once full-bleed behind the title, and what it shows.
  let heroVideo;
  if (meta['hero-video'] !== undefined || meta['hero-video-alt'] !== undefined) {
    if (!/^[\w./-]+\.mp4$/.test(meta['hero-video'] ?? '') || meta['hero-video'].includes('..') || meta['hero-video'].startsWith('/')) {
      throw new DocError(`${file}: hero-video must be the .mp4's path inside the repository`);
    }
    if (!meta['hero-video-alt']) throw new DocError(`${file}: a hero-video needs hero-video-alt (what it shows)`);
    heroVideo = { file: meta['hero-video'], alt: meta['hero-video-alt'] };
  }
  // A picture the store page lets the visitor swap (apps/product.mjs): the README picture first,
  // then its alternates, each "path label" and joined by " | ", two to four in all.
  // Several pictures may each swap: their groups joined by " ; ".
  let swap;
  if (meta.swap !== undefined) {
    swap = meta.swap.split(';').map((g) => g.trim()).filter(Boolean).map((group) => {
      const entries = group.split('|').map((s) => s.trim()).filter(Boolean);
      if (entries.length < 2 || entries.length > 4) throw new DocError(`${file}: a swap needs two to four pictures, each "path label", joined by " | " (and each swap's group by " ; ")`);
      return entries.map((entry) => {
        const m = /^([\w./-]+\.(?:png|jpg))\s+(\S.*)$/.exec(entry);
        if (!m || m[1].includes('..') || m[1].startsWith('/')) throw new DocError(`${file}: each swap picture is a .png or .jpg inside the repository and its label: "${entry}"`);
        return { file: m[1], label: m[2].trim() };
      });
    });
  }
  // The store page's layouts (apps/product.mjs): the app's ways of looking, each "label suffix",
  // the first the one the page opens on; each of the page's pictures has a twin per layout, its
  // file name with the suffix before the extension, and the layout with no suffix is the
  // README's own pictures. A switch in the page's bar picks one.
  let layouts;
  if (meta.layouts !== undefined) {
    const entries = meta.layouts.split('|').map((s) => s.trim()).filter(Boolean);
    if (entries.length < 2 || entries.length > 3) throw new DocError(`${file}: layouts need two or three, each "label suffix" (the README's with no suffix), joined by " | "`);
    layouts = entries.map((entry) => {
      const m = /^(\S(?:.*?\S)?)(?:\s+(-[a-z0-9-]+))?$/.exec(entry);
      if (!m || /\s-\S/.test(m[1])) throw new DocError(`${file}: a layout is its label and an optional suffix, such as "Inbox -inbox": "${entry}"`);
      return { label: m[1], suffix: m[2] ?? '' };
    });
    if (layouts.filter((l) => !l.suffix).length !== 1) throw new DocError(`${file}: exactly one layout is the README's own, with no suffix`);
  }
  // The layouts side by side, in a band of their own: one picture (the README layout's, the
  // others its twins), a line under the band's headline, and a line for each layout.
  let layoutsShow;
  if (meta['layouts-show'] !== undefined || meta['layouts-copy'] !== undefined) {
    if (!layouts) throw new DocError(`${file}: layouts-show needs layouts`);
    const show = meta['layouts-show'] ?? '';
    if (!/^[\w./-]+\.(?:png|jpg)$/.test(show) || show.includes('..') || show.startsWith('/')) throw new DocError(`${file}: layouts-show must be a .png or .jpg inside the repository`);
    const copy = (meta['layouts-copy'] ?? '').split('|').map((s) => s.trim()).filter(Boolean);
    if (copy.length !== layouts.length) throw new DocError(`${file}: layouts-copy needs a line for each layout, joined by " | "`);
    layoutsShow = { file: show, lede: meta['layouts-lede'] ?? '', copy };
  }
  // The store page's theme gallery: each theme's picture and its name, two to twelve.
  let themes;
  if (meta.themes !== undefined) {
    const entries = meta.themes.split('|').map((s) => s.trim()).filter(Boolean);
    if (entries.length < 2 || entries.length > 12) throw new DocError(`${file}: themes need two to twelve pictures, each "path name", joined by " | "`);
    themes = {
      lede: meta['themes-lede'] ?? '',
      items: entries.map((entry) => {
        const m = /^([\w./-]+\.(?:png|jpg))\s+(\S.*)$/.exec(entry);
        if (!m || m[1].includes('..') || m[1].startsWith('/')) throw new DocError(`${file}: each theme is a .png or .jpg inside the repository and its name: "${entry}"`);
        return { file: m[1], name: m[2].trim() };
      }),
    };
  }
  return { meta: { ...meta, tags, order, sections, recording, promo, heroVideo, swap, layouts, layoutsShow, themes }, body };
}

export function parseFilmFrontMatter(text, file) {
  const { meta, body } = parseBlock(text, file, FILM_FIELDS);
  const watch = WATCH_URL.exec(meta.watch);
  if (!watch) {
    throw new DocError(`${file}: watch must be a youtube.com/shorts/<id> or youtube.com/watch?v=<id> URL`);
  }
  const runtime = RUNTIME.exec(meta.runtime);
  if (!runtime) throw new DocError(`${file}: runtime must be m:ss, the seconds zero-padded`);
  if (!isDate(meta.released)) throw new DocError(`${file}: released must be a real YYYY-MM-DD date`);
  const tags = meta.tags.split(',').map((tag) => tag.trim()).filter(Boolean);
  if (!tags.length || tags.length > 5) throw new DocError(`${file}: tags must be 1 to 5 comma-separated names`);
  if (!FILM_MODEL.test(meta.model)) throw new DocError(`${file}: model must read "Video model: <name>" or "Image model: <name>"`);
  checkAccount(meta, file);
  const [, minutes, seconds] = runtime;
  let focus;
  if (meta.focus !== undefined) {
    focus = /^\d+(\.\d+)?$|^\.\d+$/.test(meta.focus) ? Number(meta.focus) : NaN;
    if (!(focus >= 0 && focus <= 1)) throw new DocError(`${file}: focus must be a number from 0 to 1, the fraction of the poster's height the phone crop centres on`);
  }
  return {
    meta: {
      ...meta,
      tags,
      focus,
      order: parseOrder(meta, file),
      videoId: watch[1],
      // ISO 8601, which is the only duration schema.org reads.
      duration: `PT${Number(minutes) ? `${Number(minutes)}M` : ''}${Number(seconds)}S`,
    },
    body,
  };
}

// ---------------------------------------------------------------- small helpers

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const formatDate = (iso) => {
  const [year, month, day] = iso.split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
};

export const readingMinutes = (words) => Math.max(1, Math.round(words / 230));

// ---------------------------------------------------------------- markdown

const stripTags = (html) => html.replace(/<[^>]+>/g, '');
const DECODE = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
// Named entities: only the 5 marked ever emits itself. Numeric entities (&#169; / &#x2764;) can
// appear whenever an author types one, so those are decoded generally; other named entities
// (&hearts; etc.) are left as-is rather than growing a table of HTML5's ~2,000 names.
const decodeEntities = (text) => text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (whole, name) => {
  if (name in DECODE) return DECODE[name];
  if (/^#\d+$/.test(name)) return String.fromCodePoint(Number(name.slice(1)));
  if (/^#x[0-9a-f]+$/i.test(name)) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
  return whole;
});
const plainText = (html) => decodeEntities(stripTags(html));

// IEEE references: a numbered list under "## Sources" (or "## 8. Sources"). Each entry needs the
// "Accessed:" date and "Available: https://…" that IEEE's online-source format ends with.
const SOURCES_HEADING = /^(?:\d+\.\s+)?Sources$/i;
// Body text that must never gain citation links: code, headings, existing links, and the
// reference list itself (its [n] labels are not citations).
const NO_CITES = /(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>|<a\b[\s\S]*?<\/a>|<ol class="references">[\s\S]*?<\/ol>)/;

function findReferences(tokens, file, ieee, problems) {
  const start = tokens.findIndex((t) => t.type === 'heading' && t.depth === 2 && SOURCES_HEADING.test(t.text));
  if (start < 0) return null;
  let end = tokens.findIndex((t, i) => i > start && t.type === 'heading' && t.depth <= 2);
  if (end < 0) end = tokens.length;
  const list = tokens.slice(start + 1, end).find((t) => t.type === 'list' && t.ordered);
  if (!list) {
    if (ieee) problems.push(`${file}: "## Sources" must be a numbered list of IEEE references (see the publish-doc skill)`);
    return null;
  }
  list.items.forEach((item, i) => {
    const n = i + 1;
    if (!item.raw.trimStart().startsWith(`${n}.`)) problems.push(`${file}: reference ${n} is numbered "${item.raw.trim().split(/\s/)[0]}"; number them 1, 2, 3… in order`);
    if (!/\bAccessed: /.test(item.text)) problems.push(`${file}: reference [${n}] needs "Accessed: Mon. D, YYYY."`);
    if (!/\bAvailable: https:\/\/\S+/.test(item.text)) problems.push(`${file}: reference [${n}] needs "[Online]. Available: https://…"`);
  });
  return list;
}

// Link every bare [n] outside NO_CITES to its reference, and check IEEE's rules: every reference
// is cited, every citation has a reference, and references are numbered by first citation.
function linkCitations(html, count, file, problems) {
  const order = [];
  const out = html.split(NO_CITES).map((part, i) => (i % 2 ? part : part.replace(/\[(\d+)\]/g, (whole, digits) => {
    const n = Number(digits);
    if (n < 1 || n > count) {
      problems.push(`${file}: cites [${n}] but Sources has ${count} reference(s)`);
      return whole;
    }
    if (!order.includes(n)) order.push(n);
    return `<a class="cite" href="#ref-${n}">[${n}]</a>`;
  }))).join('');
  order.forEach((n, i) => {
    if (n !== i + 1) problems.push(`${file}: [${n}] is cited before [${i + 1}]; number references in order of first citation`);
  });
  for (let n = 1; n <= count; n += 1) {
    if (!order.includes(n)) problems.push(`${file}: reference [${n}] is never cited in the text`);
  }
  return out;
}

const countWords = (html) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).split(/\s+/).filter(Boolean).length;
// A doc's figure: ![alt](name.png "caption") alone in its paragraph, the file in the site-quality
// skill's assets/research/<slug>/. build_assets.py fills the marker with the hashed <picture>.
const FIGURE_FILE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.(png|svg)$/;
// The site's own hosts. A link to one opens in the same tab and wears no external mark, so Back
// returns the reader to their place in the doc (2026-11-13; half the assistant-referred readers
// are on phones, where a new tab loses Back). Links to other sites still open a new tab.
const OWN_HOST = /^https:\/\/(?:(?:www|apps|donate|games|films)\.)?csarko\.sh(?:[/?#]|$)/;
const DOC_LINK = new RegExp(`^/${DOCS_DIR}/([a-z0-9]+(?:-[a-z0-9]+)*)(?:#[\\w-]+)?$`);

// The first "# H1" is the title (removed from the body); every "## H2" becomes a section and a
// stop on the contents rail, and "## 1. Title" shows its number as a label ("01").
// `ieee` makes IEEE references mandatory for a doc with a Sources section (see IEEE_SINCE).
// `figures` is the doc's own figure files (name -> { width, height }); without it, as on the
// games, films and apps lists, an image is refused. `slug` is given for a research doc alone, and
// three things are a doc page's only (2026-11-13), so a project's card and an app's README render
// as before: a link to one of the site's own hosts opens in the same tab, a tapped term counts
// as "term", and "what-next" is kept for the page's closing section.
export function renderMarkdown(body, file, { ieee = false, slug = null, figures = null } = {}) {
  const marked = new Marked({ gfm: true });
  const tokens = marked.lexer(body);
  const h1s = tokens.filter((t) => t.type === 'heading' && t.depth === 1);
  if (h1s.length !== 1) throw new DocError(`${file}: needs exactly one "# " title (found ${h1s.length})`);
  tokens.splice(tokens.indexOf(h1s[0]), 1);

  const problems = [];
  const references = findReferences(tokens, file, ieee, problems);
  const rail = [];
  const isDoc = slug !== null;
  const usedIds = new Set(isDoc ? ['top', 'what-next'] : ['top']); // the skip link's target, and a doc's closing section; never reused
  // lib-visits derives a "read-<slug>" event when a leave reached the element marked data-read-end.
  // With a Sources section that is its heading: a reader who finished the prose has read the doc,
  // and a long reference list would otherwise hide them. Without one, docPage marks its author box.
  let hasSources = false;
  let lastDepth = 1;
  let insideHeading = false; // set while rendering a heading's inline content, so the link
  // renderer below can reject a link nested in any heading (H1 through H6) instead of letting
  // it through and producing a nested <a> on the doc page or in a title link elsewhere.
  const parseHeadingInline = (fn) => {
    insideHeading = true;
    try {
      return fn();
    } finally {
      insideHeading = false;
    }
  };
  let terms = 0;
  let firstFigure = null;
  // The first figure is often in the first screen, so only the later ones load lazily.
  const figure = ({ href, title, text }) => {
    if (!figures) {
      problems.push(`${file}: images aren't supported here (${href})`);
      return '';
    }
    const m = FIGURE_FILE.exec(href);
    const size = m && figures.get(href);
    if (!size) {
      problems.push(`${file}: figure "${href}" must be <name>.png or <name>.svg in .agents/skills/site-quality/assets/research/${slug}/`);
      return '';
    }
    if (!text.trim()) problems.push(`${file}: figure ${href} needs alt text, what it shows: ![alt](${href} "caption")`);
    if (!title?.trim()) problems.push(`${file}: figure ${href} needs a caption that says its point: ![alt](${href} "caption")`);
    const first = firstFigure === null;
    if (first) firstFigure = { name: m[1], ext: m[2], ...size };
    const key = `${slug}/${m[1]}`;
    return `<figure class="figure">
<!-- generated:figure:${key} -->
<img src="/${DOCS_DIR}/figures/${slug}-${m[1]}.${m[2] === 'png' ? 'jpg' : 'svg'}" width="${size.width}" height="${size.height}" alt="${escapeHtml(text)}"${first ? '' : ' loading="lazy"'} decoding="async" />
<!-- /generated:figure:${key} -->
<figcaption>${escapeHtml(title ?? '')}</figcaption>
</figure>
`;
  };

  marked.use({
    renderer: {
      heading({ tokens: inline, depth, text }) {
        if (depth > lastDepth + 1) problems.push(`${file}: heading level skips from h${lastDepth} to h${depth}`);
        lastDepth = depth;
        let html = parseHeadingInline(() => this.parser.parseInline(inline));
        let number = '';
        if (depth === 2) {
          const numbered = /^(\d+)\.\s+/.exec(html);
          if (numbered) {
            number = numbered[1].padStart(2, '0');
            html = html.slice(numbered[0].length);
          }
        }
        const base = plainText(html).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
        let id = base;
        for (let n = 1; usedIds.has(id); n += 1) id = `${base}-${n}`;
        usedIds.add(id);
        const heading = `<h${depth} id="${id}"><a class="anchor" href="#${id}">${html}</a></h${depth}>`;
        if (depth !== 2) return `${heading}\n`;
        rail.push({ id, number, text: plainText(html) });
        const isSources = SOURCES_HEADING.test(text) && !hasSources;
        if (isSources) hasSources = true;
        return `<div class="section-head"${isSources ? ' data-read-end' : ''}>${number ? `<p class="section-label">${number}</p>` : ''}${heading}</div>\n`;
      },
      html({ text }) {
        return escapeHtml(text);
      },
      list(token) {
        if (token !== references) return false;
        const items = token.items.map((item, i) => `<li id="ref-${i + 1}"><span class="ref-num">[${i + 1}]</span><div>${this.parser.parse(item.tokens)}</div></li>\n`);
        return `<ol class="references">\n${items.join('')}</ol>\n`;
      },
      // A paragraph that is one image and nothing else is a figure.
      paragraph({ tokens: inline }) {
        const parts = inline.filter((t) => !(t.type === 'text' && !t.text.trim()));
        if (parts.length !== 1 || parts[0].type !== 'image') return false;
        return figure(parts[0]);
      },
      image({ href }) {
        problems.push(figures
          ? `${file}: a figure must be a paragraph of its own (${href})`
          : `${file}: images aren't supported here (${href})`);
        return '';
      },
      link({ href, title, tokens: inline }) {
        const text = this.parser.parseInline(inline);
        if (insideHeading) {
          problems.push(`${file}: headings can't contain links (${href})`);
          return text;
        }
        // [term](#term "definition"): a word a reader may not know, defined in a popover on tap.
        // The definition is in the HTML, so it is public and searchable; no script is needed.
        if (href === '#term') {
          if (!title?.trim()) {
            problems.push(`${file}: a term needs its definition as the link's title: [${plainText(text)}](#term "definition")`);
            return text;
          }
          terms += 1;
          return `<button type="button" class="term" popovertarget="term-${terms}"${isDoc ? ' data-visits-event="term"' : ''}>${text}</button><span class="term-def" id="term-${terms}" popover role="note">${escapeHtml(title)}</span>`;
        }
        const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
        if (isDoc && OWN_HOST.test(href)) return `<a href="${escapeHtml(href)}"${titleAttr}>${text}</a>`;
        if (/^https?:\/\//.test(href)) {
          return `<a class="external" href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noopener">${text}</a>`;
        }
        // A link to another doc counts as doc-<slug>, so the dashboard sees which links are followed.
        const doc = DOC_LINK.exec(href);
        if (doc) return `<a href="${escapeHtml(href)}"${titleAttr} data-visits-event="doc-${doc[1]}">${text}</a>`;
        if (/^#[\w-]+$/.test(href) || /^\/(?!\/)/.test(href)) return `<a href="${escapeHtml(href)}"${titleAttr}>${text}</a>`;
        problems.push(`${file}: link "${href}" must be https://, #anchor or a root-relative /path`);
        return text;
      },
    },
  });

  const titleHtml = parseHeadingInline(() => marked.parseInline(h1s[0].text));
  let html = marked.parser(tokens)
    .replaceAll('<table>', '<div class="scroll" tabindex="0" role="region" aria-label="Table"><table>').replaceAll('</table>', '</table></div>')
    .replaceAll('<pre>', '<div class="scroll" tabindex="0" role="region" aria-label="Code"><pre>').replaceAll('</pre>', '</pre></div>');
  if (references) html = linkCitations(html, references.items.length, file, problems);
  if (problems.length) throw new DocError(problems.join('\n'));
  // Tags become spaces here (not in plainText) so "<p>01</p><h2>Title" counts as two words.
  const words = countWords(html);
  // The read time counts the prose a reader reads: not the Sources list, nor the definitions
  // that only open on a tap.
  const end = html.indexOf('<div class="section-head" data-read-end>');
  const readWords = countWords((end < 0 ? html : html.slice(0, end)).replace(/<span class="term-def"[^>]*>[\s\S]*?<\/span>/g, ' '));
  return { title: plainText(titleHtml), titleHtml, html, rail, words, readWords, firstFigure, references: references ? references.items.length : 0, hasSources };
}

// ---------------------------------------------------------------- one doc

// Published sources are named <YYYY-MM-DD>-<slug>.md, so the directory reads in date order.
// The date is redundant with the front matter's "published:" (loadDoc checks they agree) and the
// slug, not the file name, is the URL: /research/<slug>.
const DOC_FILE_NAME = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

export function parseDocFileName(name) {
  const m = DOC_FILE_NAME.exec(name);
  if (!m || !isDate(m[1])) {
    throw new DocError(`docs/published/${name}: file name must be <YYYY-MM-DD>-<slug>.md, the slug lowercase letters, digits and hyphens`);
  }
  return { date: m[1], slug: m[2] };
}

// A game is not an entry in a dated log the way a research note is, and "released" is a property
// that can change, so a game's file name is the slug alone.
const GAME_FILE_NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

export function parseGameFileName(name) {
  const m = GAME_FILE_NAME.exec(name);
  if (!m) {
    throw new DocError(`docs/games/${name}: file name must be <slug>.md, the slug lowercase letters, digits and hyphens`);
  }
  // A date reads as part of the slug here, since digits are legal in one. Say so, rather than
  // quietly build a game called "2026-09-16-day-hike" for someone who copied the docs convention.
  if (/^\d{4}-\d{2}-\d{2}-/.test(m[1])) {
    throw new DocError(`docs/games/${name}: a game file name carries no date; use "released:" in the front matter`);
  }
  return { slug: m[1] };
}

export function loadGame(name, text) {
  const file = `docs/games/${name}`;
  const { slug } = parseGameFileName(name);
  if (slug === 'index') throw new DocError(`${file}: "index" is reserved for the games index page`);
  if (text.includes('—')) throw new DocError(`${file}: contains an em-dash; use a comma, colon or semicolon`);
  const { meta, body } = parseGameFrontMatter(text, file);
  return { kind: 'game', slug, ...meta, kicker: STATUSES[meta.status], ...renderMarkdown(body, file) };
}

export function parseAppFileName(name) {
  const m = GAME_FILE_NAME.exec(name);
  if (!m) {
    throw new DocError(`docs/${APPS_DIR}/${name}: file name must be <slug>.md, the slug lowercase letters, digits and hyphens`);
  }
  if (/^\d{4}-\d{2}-\d{2}-/.test(m[1])) {
    throw new DocError(`docs/${APPS_DIR}/${name}: an app file name carries no date; use "released:" in the front matter`);
  }
  return { slug: m[1] };
}

export function loadApp(name, text) {
  const file = `docs/${APPS_DIR}/${name}`;
  const { slug } = parseAppFileName(name);
  if (slug === 'index') throw new DocError(`${file}: "index" is reserved for the apps index page`);
  if (text.includes('—')) throw new DocError(`${file}: contains an em-dash; use a comma, colon or semicolon`);
  const { meta, body } = parseAppFrontMatter(text, file);
  const kicker = `${APP_STATUSES[meta.status]}${meta.license ? ` · Open source, ${meta.license}` : ''}`;
  return { kind: 'app', slug, ...meta, kicker, ...renderMarkdown(body, file) };
}

export function parseFilmFileName(name) {
  const m = GAME_FILE_NAME.exec(name);
  if (!m) {
    throw new DocError(`docs/films/${name}: file name must be <slug>.md, the slug lowercase letters, digits and hyphens`);
  }
  if (/^\d{4}-\d{2}-\d{2}-/.test(m[1])) {
    throw new DocError(`docs/films/${name}: a film file name carries no date; use "released:" in the front matter`);
  }
  return { slug: m[1] };
}

export function loadFilm(name, text) {
  const file = `docs/films/${name}`;
  const { slug } = parseFilmFileName(name);
  if (slug === 'index') throw new DocError(`${file}: "index" is reserved for the film index page`);
  if (text.includes('—')) throw new DocError(`${file}: contains an em-dash; use a comma, colon or semicolon`);
  const { meta, body } = parseFilmFrontMatter(text, file);
  return {
    kind: 'film',
    slug,
    // The stable poster URL, written by build_assets.py from the source in the site-quality skill's
    // assets/films/. The hashed variants live in /assets; this one is what JSON-LD and sharing cite.
    poster: `/${PROJECTS_DIR}/${slug}.jpg`,
    kicker: `${FILM_KICKER} · ${meta.runtime}`,
    ...meta,
    ...renderMarkdown(body, file),
  };
}

// The opening's labels as the page finds them (withProjectLine): a top-level paragraph that starts
// with one of the three in bold, spelled exactly so. A near miss ("**Short Answer:**", the colon
// outside the bold, no bold at all, a label in a list item) would be passed over without a word
// and the product line would land in front of the answer, so the build names the first one it
// finds. A callout's lines are not the opening's own and may say what they like.
const OPENING_LABELS = ['Question', 'Short answer', 'What that leaves open'];
const LABEL_LIKE = new RegExp(`^(?:${OPENING_LABELS.join('|')})\\s*[:.]`, 'i');
function mislabelled(html) {
  const cut = html.indexOf('<div class="section-head"');
  const opening = (cut < 0 ? html : html.slice(0, cut)).replace(/<blockquote>[\s\S]*?<\/blockquote>/g, '');
  for (const m of opening.matchAll(/<(p|li)>(?:<p>)?((?:<(?:strong|em)>)*)([^<]*)/g)) {
    const [, tag, marks, text] = m;
    const top = m.index === 0 || opening[m.index - 1] === '\n';
    const lead = decodeEntities(text).trim();
    // "**Short answer** and then the text": the bold phrase is the whole label, with no colon.
    if (!LABEL_LIKE.test(lead) && !(marks && OPENING_LABELS.some((l) => l.toLowerCase() === lead.toLowerCase()))) continue;
    const exact = top && tag === 'p' && marks === '<strong>' && OPENING_LABELS.some((l) => text === `${l}:`) && opening.startsWith('</strong>', m.index + m[0].length);
    if (!exact) return plainText(opening.slice(m.index, m.index + 80)).slice(0, 40).trim();
  }
  return null;
}

// `figures` is the doc's figure files, name -> { width, height } (build_docs.mjs reads them).
export function loadDoc(name, text, figures = new Map()) {
  const file = `docs/published/${name}`;
  const { date, slug } = parseDocFileName(name);
  if (slug === 'index') throw new DocError(`${file}: "index" is reserved for the docs index page`);
  if (text.includes('—')) throw new DocError(`${file}: contains an em-dash; use a comma, colon or semicolon`);
  const { meta, body } = parseFrontMatter(text, file);
  if (meta.published !== date) {
    throw new DocError(`${file}: file name says ${date} but front matter says published: ${meta.published}`);
  }
  if (meta.published >= DATED_SINCE) {
    const undated = undatedParagraphs(body);
    if (undated.length) {
      throw new DocError(`${file}: ${undated.length} paragraph(s) speak of the present without a date; say "as of ${formatDate(meta.published)}" (see publish-doc, "Date the present"):\n${undated.map((p) => `  ${p.slice(0, 100).replace(/\s+/g, ' ')}…`).join('\n')}`);
    }
    // The product line and the closing are paragraphs of the page too.
    for (const key of ['project-line', 'closing']) {
      if (meta[key] && undatedParagraphs(meta[key]).length) throw new DocError(`${file}: ${key} speaks of the present without a date; say "as of ${formatDate(meta.published)}" (see publish-doc, "Date the present")`);
    }
  }
  const rendered = renderMarkdown(body, file, { ieee: meta.published >= IEEE_SINCE, slug, figures });
  const slip = mislabelled(rendered.html);
  if (slip) throw new DocError(`${file}: the opening has "${slip}", which the page does not read as a label; write each label as a paragraph of its own that starts **Question:**, **Short answer:** or **What that leaves open:** (that spelling, the colon inside the bold), or the product line lands before the answer`);
  return {
    slug,
    url: `${SITE}/${DOCS_DIR}/${slug}`,
    path: `/${DOCS_DIR}/${slug}`,
    ...meta,
    modified: meta.updated ?? meta.published,
    ...rendered,
  };
}

// ---------------------------------------------------------------- pages

const PERSON = `${SITE}/#person`;
const WEBSITE = `${SITE}/#website`;
// Google reads structured data per page and won't follow @id to the home page's full Person, so
// each doc embeds this minimal node (still carrying @id, so it links back to that fuller record).
const PERSON_NODE = { '@type': 'Person', '@id': PERSON, name: 'Cyrus Sarkosh', url: `${SITE}/` };
const OG_IMAGE = `${SITE}/og-image.jpg`;
const OG_IMAGE_ALT = 'Cyrus Sarkosh, Senior Software Engineer in New York, with his portrait';
const LINKEDIN = 'https://www.linkedin.com/in/csarkosh';
const INDEX_TITLE = 'Research & notes';
// The research index's search description (also the feed's subtitle) and its lead (Cyrus,
// 2026-10-26: the docs are deep research done with Claude for his projects, shared for anyone).
const INDEX_DESCRIPTION = 'Deep research by Cyrus Sarkosh, done with Claude for his games, apps and films, and published free for anyone working on the same problems.';
const INDEX_LEAD = 'Deep research I have done with Claude while building my projects, from rendering and netcode to horror craft and AI film, shared here so anyone working on the same problems can use it.';
// What the nav and the breadcrumb call /research. The page's own heading is INDEX_TITLE: a trail is
// read sideways, in one line, so it wants the shorter word.
const DOCS_NAV = 'Research';
// Games, apps and films share one page, /projects (Cyrus, 2026-10-26; they were /games, /apps and
// /film until then; firebase.json 301s /apps here). Their sources stay apart, in docs/games/,
// docs/apps/ and docs/films/, since each kind has its own fields. PROJECTS_TITLE names the page in
// the nav, the breadcrumb and the share card; PROJECTS_HEADING is the <title> and the h1.
export const PROJECTS_DIR = 'projects';
const PROJECTS_TITLE = 'Projects';
const PROJECTS_HEADING = 'Games, apps and films, built with AI';
const PROJECTS_DESCRIPTION = 'Projects by Cyrus Sarkosh, built with Claude Code: a co-op horror game for the browser, an IDE for AI agents, web analytics, two AI short films and a Mac app.';
const PROJECTS_LEAD = 'What I have built with AI, the work I am proudest of first. Nearly all of it was written with Claude Code, and each card says how AI shaped it.';
// Every film card carries this notice under its title: horror is the genre, so a visitor meets it
// before the poster, and the card is a link one tap away.
export const FILM_NOTICE = 'Contains horror imagery that some viewers may find disturbing.';
// The chips above /projects (Cyrus, 2026-10-29), in his order: [value, label, kind]. The value is
// the link's word too (/projects?filter=film,games, read by filters.js) and the old /apps page's redirect
// target (/apps -> /projects?filter=apps), so it is a stable identifier, like an event name.
export const PROJECT_KINDS = [['apps', 'Apps', 'app'], ['film', 'Film', 'film'], ['games', 'Games', 'game']];
const kindValue = (kind) => PROJECT_KINDS.find(([, , k]) => k === kind)[0];
// A film's kicker, with its runtime after it, so the card says what it is before you read the title.
const FILM_KICKER = 'Short film';
// The apps' sources are docs/apps/ (apps/build.mjs reads them too); each card links out to the
// app's own page on apps.csarko.sh (APPS_HOST), which carries the downloads and the documentation.
export const APPS_DIR = 'apps';
export const APPS_HOST = 'https://apps.csarko.sh';

export const sortDocs = (docs) =>
  [...docs].sort((a, b) => (a.published === b.published ? (a.slug < b.slug ? -1 : 1) : a.published < b.published ? 1 : -1));

// The order Cyrus gives (order: 1 first) leads; the rest follow, released newest first, then
// what is still being built; ties break on slug, so the order never depends on the directory read.
export const sortProjects = (projects) =>
  [...projects].sort((a, b) => {
    const oa = a.order ?? Infinity;
    const ob = b.order ?? Infinity;
    if (oa !== ob) return oa - ob;
    if (!a.released !== !b.released) return a.released ? -1 : 1;
    if (a.released !== b.released) return a.released < b.released ? 1 : -1;
    return a.slug < b.slug ? -1 : 1;
  });

// Doc pages reuse the home page's colors exactly: both token blocks are copied out of index.html.
export function themeBlocks(indexHtml) {
  const dark = /(?<![\w-]):root\s*\{[^}]*\}/.exec(indexHtml);
  const light = /@media\s*\(prefers-color-scheme:\s*light\),\s*print\s*\{\s*:root\s*\{[^}]*\}\s*\}/.exec(indexHtml);
  const reduced = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{[^}]*\}\s*\}/.exec(indexHtml);
  if (!dark || !light) throw new DocError('public/index.html: theme token blocks not found');
  if (!reduced) throw new DocError('public/index.html: reduced-motion token block not found');
  return `${dark[0]}\n    ${light[0]}\n    ${reduced[0]}`;
}

// The text face, and the two of its weights (text and h1) that a page asks for ahead of its CSS.
const TEXT_FAMILY = 'Alegreya Sans';
const PRELOADED = ['400 500', '800 900'];

/** The preload tags for the text face's files, read from the @font-face rules of a page. */
export function fontPreloads(fontsCss, { assets = '/assets/' } = {}) {
  const faces = [...fontsCss.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => ({
    family: /font-family:\s*"([^"]+)"/.exec(body)?.[1],
    weight: /font-weight:\s*([\d ]+);/.exec(body)?.[1],
    file: /url\("[^"]*?([^/"]+\.woff2)"\)/.exec(body)?.[1],
  }));
  return PRELOADED.map((weight) => {
    const face = faces.find((f) => f.family === TEXT_FAMILY && f.weight === weight && f.file);
    if (!face) throw new DocError(`no ${TEXT_FAMILY} ${weight} among the generated fonts`);
    return `<link rel="preload" href="${assets}${face.file}" as="font" type="font/woff2" crossorigin />`;
  });
}

/** The bar's logo: the site's icon with its two colours in each other's place, so dark letters on teal. */
export function logoSvg(favicon) {
  const colour = /#[0-9a-f]{6}\b/gi;
  const found = [...new Set(favicon.match(colour))];
  if (found.length !== 2) throw new DocError(`public/favicon.svg has ${found.length} colours, and the bar's logo is made of two`);
  return favicon.replace(colour, (one) => found.find((other) => other !== one));
}

/**
 * What a page of another host takes from public/index.html: `theme`, for a shell; `fontFiles`, the
 * hashed names in public/assets/ that the build copies; and `fill(html)`, which writes the fonts and
 * their preload into the two generated blocks that head() leaves empty.
 */
export function siteHead(indexHtml, { assets = '/assets/' } = {}) {
  const block = /\/\* generated:fonts \*\/\n([\s\S]*?)\n\s*\/\* \/generated:fonts \*\//.exec(indexHtml);
  if (!block) throw new DocError('public/index.html: generated:fonts block not found');
  const fontFiles = [...block[1].matchAll(/url\("assets\/([^"]+)"\)/g)].map((match) => match[1]);
  const fonts = block[1].replace(/url\("assets\//g, () => `url("${assets}`);
  const preloads = fontPreloads(block[1], { assets }).map((tag) => `  ${tag}`).join('\n');
  const slots = [
    [/\/\* generated:fonts \*\/\n\s*\/\* \/generated:fonts \*\//,
      `/* generated:fonts */\n${fonts}\n    /* /generated:fonts */`],
    [/<!-- generated:head -->\n\s*<!-- \/generated:head -->/,
      `<!-- generated:head -->\n${preloads}\n  <!-- /generated:head -->`],
  ];
  const fill = (html) => slots.reduce((out, [slot, text]) => {
    if (!slot.test(out)) throw new DocError('a page lacks its empty generated blocks');
    return out.replace(slot, () => text);
  }, html);
  return { theme: themeBlocks(indexHtml), fontFiles, fill };
}

const jsonLd = (data, indent = 2) => JSON.stringify({ '@context': 'https://schema.org', '@graph': data }, null, indent).replace(/</g, '\\u003c');

// A page's trail is one array of [name, absolute URL], newest crumb last, and it feeds both the
// visible breadcrumb and this BreadcrumbList. Google may render the trail under a search result,
// so the two must never say different things; check.py compares them on every built page.
const HOME_CRUMB = ['Home', `${SITE}/`];

const breadcrumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
});

// The trail, under the nav on every page but the home page. The last crumb is the page you are
// already on, so it is a <span> rather than a link back to itself. The separators are CSS, so they
// reach neither the accessibility tree nor a copied line of text.
// `local` is false on a page served from another host (apps.csarko.sh), whose crumbs must name
// csarko.sh in full. `homeEvent` names the Home crumb's click in the visits log (a doc page's is
// crumb-home, 2026-11-13: the review could not tell which link took a reader home).
function crumbs(trail, { local = true, homeEvent = '' } = {}) {
  const items = trail.map(([name, url], i) => {
    const text = escapeHtml(name);
    const href = local && url.startsWith(SITE) ? url.slice(SITE.length) || '/' : url;
    const inner = i === trail.length - 1
      ? `<span aria-current="page">${text}</span>`
      : `<a href="${href}"${i === 0 && homeEvent ? ` data-visits-event="${homeEvent}"` : ''}>${text}</a>`;
    return `        <li>${inner}</li>`;
  });
  return `  <nav class="crumbs" aria-label="Breadcrumb">
    <div class="wrap">
      <ol>
${items.join('\n')}
      </ol>
    </div>
  </nav>`;
}

// Share the GitHub path across all project cards to stay within the page size budget.
const GITHUB_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><use href="#github-mark"/></svg>';
const GITHUB_DEF = '<svg width="0" height="0" aria-hidden="true" hidden><defs><path id="github-mark" d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.82 1.19 3.08 0 4.41-2.69 5.38-5.26 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></defs></svg>';
// A content warning's mark. Decorative: the warning's own sentence says what it means.
export const WARNING_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/></svg>';
const EXTERNAL_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';

// A doc's text and its contents rail: every page has them but the project list, which is close to its HTML budget.
const PROSE_CSS = `    .shell { display: grid; grid-template-columns: minmax(0, 1fr); gap: 64px; padding-block: 72px 96px; }
    .rail { display: none; }
    /* The reading measure, not the shell, bounds the text: the rail and the article then start at
       the same left edge as the nav's logo, at every width. */
    .doc-page main { max-width: 72ch; }
    @media (min-width: 1060px) {
      .shell { grid-template-columns: 230px minmax(0, 1fr); }
      .shell.no-rail { grid-template-columns: minmax(0, 1fr); }
      .rail { display: block; position: sticky; top: 116px; align-self: start; max-height: calc(100vh - 148px); overflow-y: auto; }
    }
    .rail ol { list-style: none; margin: 16px 0 0; padding: 0 0 0 16px; border-left: 1px solid var(--border-strong); display: grid; gap: 4px; }
    .rail a { display: flex; gap: 10px; padding: 4px 0; color: var(--muted); font-size: .84375rem; line-height: 1.45; transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .rail a:hover { color: var(--text); }
    .rail .num { font-variant-numeric: lining-nums tabular-nums; font-size: .75rem; line-height: 1.6; color: var(--faint); flex: none; transition: color var(--md-duration-short3) var(--md-easing-standard); }

    .section-head { border-top: 1px solid var(--border); padding-top: 48px; margin-top: 56px; }
    .prose h2, .prose h3, .prose h4 { color: var(--text); text-wrap: balance; }
    .prose h2 { font-size: 1.75rem; line-height: 1.2; letter-spacing: -0.025em; font-weight: 800; margin: 0 0 24px; }
    .prose h3 { font-size: 1.2rem; letter-spacing: -0.015em; font-weight: 800; margin: 36px 0 12px; }
    .prose p, .prose li { color: var(--muted); text-wrap: pretty; overflow-wrap: anywhere; }
    .prose > p:first-child { margin-top: 0; }
    .prose strong { color: var(--text); font-weight: 600; }
    .prose ul, .prose ol { padding-left: 1.25em; }
    .prose li { margin: 12px 0; }
    .prose li::marker { color: var(--accent); }
    .prose a:not(.anchor), .author a, .tags a { color: var(--accent); text-decoration: underline; text-decoration-color: var(--accent-underline); text-underline-offset: 3px; transition: text-decoration-color var(--md-duration-short3) var(--md-easing-standard); }
    .prose a:not(.anchor):hover, .author a:hover, .tags a:hover { text-decoration-color: var(--accent); }
    a.external::after { content: "↗"; font-size: .72em; margin-left: 2px; vertical-align: .3em; display: inline-block; }
    .prose code { font-family: var(--mono); font-size: .86em; color: var(--text); background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; padding: .12em .4em; overflow-wrap: anywhere; }
    .scroll { overflow-x: auto; margin: 24px 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
    .scroll:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .prose pre { margin: 0; padding: 18px 20px; font-family: var(--mono); font-size: .84375rem; line-height: 1.6; }
    .prose pre code { background: none; border: 0; padding: 0; overflow-wrap: normal; }
    .prose table { border-collapse: collapse; width: 100%; font-size: .90625rem; font-variant-numeric: lining-nums tabular-nums; }
    .prose th { font-weight: 700; font-size: .71875rem; color: var(--faint); background: var(--surface-2); }
    .prose th, .prose td { text-align: left; padding: 12px 16px; border-bottom: 1px solid var(--border); vertical-align: top; color: var(--muted); }
    .prose tr:last-child td { border-bottom: 0; }
    .prose blockquote { margin: 28px 0; padding: 18px 22px; border: 1px solid var(--border); border-radius: var(--radius); background: linear-gradient(135deg, var(--accent-tint), transparent 55%), var(--surface); }
    .prose blockquote p { margin: 0; }
    .prose hr { border: 0; border-top: 1px solid var(--border); margin: 48px 0; }

    .author { margin-top: 72px; padding: 22px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
    .author p { margin: 0; color: var(--muted); }
    .author .author-name { color: var(--text); font-weight: 600; font-size: 1.05rem; margin-bottom: 4px; }
    .author .author-name a { color: var(--text); text-decoration: none; }
    .author .author-links { margin-top: 12px; font-size: .875rem; }

`;
const docsCss = (prose) => `
    *, *::before, *::after { box-sizing: border-box; }
    html { scroll-behavior: smooth; scroll-padding-top: 92px; -webkit-text-size-adjust: 100%; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans); font-size: 1rem; line-height: 1.7; font-variant-numeric: lining-nums; -webkit-font-smoothing: antialiased; }
    a { color: inherit; text-decoration: none; }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
    ::selection { background: var(--accent); color: var(--on-accent); }

    /* One width for the nav, content and footer on every page of the site (see public/index.html). */
    .wrap { max-width: 1120px; margin: 0 auto; padding-inline: 24px; }

    .nav { position: sticky; top: 0; z-index: 10; backdrop-filter: saturate(140%) blur(12px); -webkit-backdrop-filter: saturate(140%) blur(12px); background: var(--nav-bg); border-bottom: 1px solid var(--border); }
    .nav .wrap { display: flex; align-items: center; justify-content: space-between; height: 68px; }
    .skip-link { position: absolute; left: 16px; top: -60px; z-index: 100; padding: 8px 14px; border-radius: 8px; background: var(--accent); color: var(--on-accent); font-size: .875rem; font-weight: 600; }
    .skip-link:focus { top: 12px; }
    main:focus { outline: none; }
    .logo { display: flex; flex: none; border-radius: 9px; }
    .logo img { width: 34px; height: 34px; border-radius: 9px; }
    .nav ul { display: flex; align-items: center; gap: 6px; list-style: none; margin: 0; padding: 0; }
    .nav ul a { display: block; padding: 4px 12px; border-radius: 999px; color: var(--muted); font-size: .875rem; font-weight: 500; transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .nav ul a:hover { color: var(--text); }
    .nav ul a[aria-current="page"] { background: var(--text); color: var(--bg); }

    /* The trail sits under the nav and scrolls away with the page: only the nav is sticky, so
       scroll-padding-top above stays the nav's own height. Its .wrap is the site's, so the first
       crumb starts at the same left edge as the logo at every width. */
    .crumbs { border-bottom: 1px solid var(--border); }
    .crumbs ol { display: flex; align-items: center; list-style: none; margin: 0; padding: 11px 0; font-size: .78125rem; line-height: 1.5; }
    .crumbs li { display: flex; align-items: center; min-width: 0; flex: none; }
    .crumbs li + li::before { content: "›"; color: var(--faint); margin: 0 8px; flex: none; }
    .crumbs a { color: var(--muted); transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .crumbs a:hover { color: var(--text); }
    /* The page you are on is the one crumb long enough to overflow a phone, so it is the one that
       shrinks and truncates; the full title stays in the DOM for assistive tech and for search. */
    .crumbs li:last-child { flex: 0 1 auto; }
    .crumbs [aria-current] { min-width: 0; color: var(--faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .eyebrow { font-size: .9375rem; font-weight: 700; color: var(--accent); margin: 0 0 8px; }
    .section-label { font-size: .75rem; font-weight: 700; color: var(--faint); margin: 0 0 8px; }
    .doc-header { padding-bottom: 36px; }
    h1 { font-size: clamp(2.2rem, 5.5vw, 3.4rem); line-height: 1.02; letter-spacing: -0.02em; font-weight: 900; margin: 0 0 24px; text-wrap: balance; overflow-wrap: anywhere; }
    .lead { font-size: clamp(1.05rem, 2.2vw, 1.2rem); color: var(--muted); max-width: 60ch; margin: 0; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
    .tags li { font-size: .75rem; color: var(--muted); background: var(--surface-2); border: 1px solid var(--border); padding: 3px 9px; border-radius: 999px; line-height: 1.5; }

${prose}    .docs-index { padding-block: 72px 96px; }

    /* A .stretch link covers its whole card, so the card is the click target; anything
       else that has to stay clickable is lifted above that overlay. */
    .card {
      position: relative; display: flex; flex-direction: column;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 22px; transition: border-color var(--md-duration-short3) var(--md-easing-standard), transform var(--md-duration-short3) var(--md-easing-standard), background var(--md-duration-short3) var(--md-easing-standard);
    }
    .card:hover, .card:focus-within { border-color: var(--accent-border); transform: translateY(-2px); background: var(--surface-hover); }
    /* ::before, not ::after: an external link already uses ::after for its ↗ mark. */
    .card .stretch::before { content: ""; position: absolute; inset: 0; border-radius: var(--radius); }
    .card .tags, .card .project-desc a { position: relative; z-index: 1; }

    .doc-list, .project-list { display: grid; gap: 14px; list-style: none; margin: 0; padding: 0; }
    .doc-list .doc-title { margin: 0 0 4px; font-size: 1.2rem; line-height: 1.35; letter-spacing: -0.015em; font-weight: 800; }
    .doc-list .doc-title a { transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .doc-list li:hover .doc-title a, .doc-list .doc-title a:focus-visible { color: var(--accent); }
    .doc-meta { margin: 0 0 6px; font-variant-numeric: lining-nums tabular-nums; font-size: .75rem; color: var(--faint); }
    .doc-desc { margin: 0; color: var(--muted); max-width: 78ch; }
    .doc-list .tags { margin-top: 14px; }

    footer { border-top: 1px solid var(--border); padding-block: 28px 40px; color: var(--faint); font-size: .8125rem; }
    footer .wrap { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }

    @media (max-width: 640px) {
      .nav ul a { font-size: .84375rem; }
      .shell, .docs-index { padding-block: 48px 72px; }
      .section-head { padding-top: 40px; margin-top: 44px; }
    }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      .nav ul a, .crumbs a, .rail a, .rail .num, .prose a, .author a, .tags a, .doc-list .doc-title a, .card, .card-link svg, .card-source { transition: none; }
    }`;
const DOCS_CSS = docsCss(PROSE_CSS);

// Only the research index carries the filter's rules (it is the one page with the chips, and
// the longest doc page sits close to its HTML budget). Chips that are radios (single select, as on
// /projects), "All" a reset button, and no script: a doc shows while it carries the checked
// category; with nothing checked every doc shows and All is lit. One rule per category, built from CATEGORIES, so a
// new category gets its chip and its rule together.
// The chips' rules for one list: `list` is the filtered <ul>, `values` the chips' values, and a
// card shows while its data-<attr> carries any checked value. /projects uses the same rules with
// its kinds (Cyrus, 2026-10-29); a link's ?filter= checks the chips through filters.js, whose
// glide measures the cards against the list and lays the leaving ones' ghosts over it, so the list
// is positioned; its rows keep their own height while the glide holds the list taller than them.
const filterCss = (list, prefix, attr, values) => `
    .filters { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 24px; }
    ${list} { position: relative; align-content: start; }
    .chip { position: relative; display: inline-flex; align-items: center; gap: 6px; font-family: var(--sans); font-size: .78125rem; line-height: 1.5; padding: 5px 12px; border-radius: 999px; color: var(--muted); background: var(--surface-2); border: 1px solid var(--border); cursor: pointer; transition: border-color var(--md-duration-short3) var(--md-easing-standard), color var(--md-duration-short3) var(--md-easing-standard), background var(--md-duration-short3) var(--md-easing-standard); }
    .chip small { font-size: .6875rem; color: var(--muted); } /* --faint fails 4.5:1 on a lit chip's accent tint (4.35, Lighthouse) */
    .chip:hover { color: var(--text); border-color: var(--border-strong); }
    .chip input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    .chip:has(input:checked), .filters:not(:has(input:checked)) .chip.all { color: var(--text); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 500; }
    .chip:has(input:focus-visible), .chip.all:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .docs-index:has(.filters input:checked) ${list} > li { display: none; }
    ${values.map((v) => `.docs-index:has(#${prefix}-${v}:checked) ${list} > li[data-${attr}~="${v}"] { display: flex; }`).join('\n    ')}
    @media (prefers-reduced-motion: reduce) { .chip { transition: none; } }`;
const FILTER_CSS = filterCss('.all-docs', 'cat', 'categories', CATEGORIES.map(categorySlug));

// Only /projects carries the cards' rules (every page carries DOCS_CSS, and the longest doc sits
// close to its HTML budget). A card with a picture (a game's or an app's preview, a film's poster)
// lays it beside the text. On a phone the kicker and title come first, then the picture, then the
// rest, since a picture alone does not say which project it is (Cyrus, 2026-09-19): the body is
// display:contents there, so its parts can be ordered around the picture, and the markup order
// stays picture-then-text. A preview with a portrait version (build_assets.py marks its <picture>)
// shows that beside the text in a 240px frame, and the landscape one under the title on a phone.
// The city stands behind the head of the page, as a still picture, and the bar lies over it.
const SKY_CSS = `
    ${SCENE_CSS}
    .nav { position: relative; background: none; border: 0; backdrop-filter: none; -webkit-backdrop-filter: none; }
    .nav ul a { color: inherit; }
    .crumbs { position: relative; z-index: 1; border: 0; }
    .crumbs a, .crumbs [aria-current] { color: inherit; }
    .crumbs li + li::before { color: inherit; }
    .sky { position: relative; margin-top: -110px; padding: 150px 0 250px; }
    .sky .wrap { position: relative; z-index: 1; }
    .sky .eyebrow, .sky .lead { color: inherit; }
    .docs-index { padding-top: 12px; }
    .docs-index > svg { position: absolute; }
    @media (max-width: 759px) { .sky { padding-bottom: 320px; } } /* As far as the scene's narrow form goes. */
    @media (max-width: 640px) { .sky { padding-top: 130px; } }`;

export const PROJECTS_CSS = `
    .project-card { flex-direction: row; align-items: flex-start; gap: 24px; }
    .project-media { flex: none; width: 360px; max-width: 100%; border-radius: 12px; overflow: hidden; border: 1px solid var(--border); background: var(--surface-2); line-height: 0; }
    .project-media img { width: 100%; height: auto; display: block; }
    .project-media.film-poster { width: 240px; }
    @media (min-width: 641px) { .project-card:has(.portrait) .project-media { width: 240px; } }
    .project-body { display: flex; flex-direction: column; min-width: 0; }
    .project-kicker { margin: 0 0 6px; font-size: .8125rem; font-weight: 700; color: var(--accent); }
    .project-title { margin: 0 0 10px; font-size: 1.4rem; line-height: 1.3; letter-spacing: -0.02em; font-weight: 800; }
    .project-desc { max-width: 78ch; }
    .project-desc p { margin: 0 0 12px; }
    .project-desc p:last-child { margin-bottom: 0; }
    .project-list .tags { margin-top: 16px; }
    /* A film's main AI model leads its tags, in the accent like a lit chip, so it reads as the answer
       to "made with what?" rather than one more genre tag. */
    .tags li.tag-model { color: var(--text); background: var(--accent-soft); border-color: var(--accent-border); font-weight: 500; }
    /* A film's content warning, under its title: bold, in the --warning yellow, with an icon that
       inherits the color and a rule down the side so it reads as a notice. */
    .film-notice { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 14px; padding-left: 14px; border-left: 2px solid var(--warning); color: var(--warning); font-size: .875rem; font-weight: 600; line-height: 1.5; }
    .film-notice svg { width: 16px; height: 16px; flex: none; margin-top: 1px; }
    /* The home page's .card-link ("Play in your browser"), here as the card's own link. */
    .card-links { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 22px; margin-top: 18px; }
    .card-link { font-size: .875rem; font-weight: 500; color: var(--accent); display: inline-flex; align-items: center; gap: 6px; }
    .card-link svg { width: 14px; height: 14px; transition: transform var(--md-duration-short3) var(--md-easing-standard); }
    .card:hover .card-link svg { transform: translate(2px, -2px); }
    /* The repo link: a faint GitHub mark in the card's top right, lifted above the card's overlay;
       a 28px target round a 15px mark, centred on the kicker's line with the mark's edge on the content edge. The kicker and title keep clear of it. */
    .card-source { position: absolute; top: 18px; right: 15.5px; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; color: var(--faint); transition: color var(--md-duration-short3) var(--md-easing-standard); }
    .card-source:hover, .card-source:focus-visible { color: var(--accent); }
    .card-source svg { width: 15px; height: 15px; }
    .card-source ~ .project-body .project-kicker, .card-source ~ .project-body .project-title { padding-right: 32px; }
    @media (max-width: 640px) {
      .project-card { flex-direction: column; gap: 0; }
      .project-card .project-body { display: contents; }
      .project-card .project-kicker { order: 1; }
      .project-card .project-title { order: 2; margin-bottom: 14px; }
      .project-card .film-notice { order: 3; }
      .project-card .project-media { order: 4; width: 100%; margin-bottom: 18px; }
      .project-card .project-media.film-poster { aspect-ratio: 16 / 9; }
      .project-card .project-media.film-poster img { height: 100%; object-fit: cover; object-position: center var(--focus, 50%); }
      .project-card .project-desc { order: 5; }
      .project-card .tags { order: 6; }
      .project-card .card-links { order: 7; }
    }`.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^ +/gm, '');

// Only pages with IEEE references carry these rules, so adding them changed no other page.
const REFERENCES_CSS = `
    .prose .references { list-style: none; padding-left: 0; }
    .prose .references li { display: grid; grid-template-columns: 2.5em minmax(0, 1fr); gap: 0 8px; border-radius: 8px; }
    .prose .references li:target { background: var(--surface-2); }
    .prose .references .ref-num { font-variant-numeric: lining-nums tabular-nums; font-size: .8125rem; line-height: 1.9; color: var(--faint); }
    .prose .references li > div > p { margin: 0; }
    .prose a.cite { white-space: nowrap; }`;

// `ogImage` is a page's own share card ({ url, width, height, alt }); without one, the site's.
// The project list grows with each card. Keep its embedded styles within the
// HTML budget while retaining readable CSS in the generator.
function compactProjectCss(css) {
  return css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^[ \t]+|[ \t]*[{};][ \t]*|[:,][ \t]+/gm, (token) => {
    if (token.startsWith('/*')) return '';
    if (token.startsWith('"') || token.startsWith("'")) return token;
    return token.trim();
  }).replace(/\n{2,}/g, '\n');
}

function head({ title, ogTitle, description, canonical, ogType, ogImage = null, extraMeta = '', extraCss = '', graph, theme, compact = false, sky = false }) {
  const card = ogImage ?? { url: OG_IMAGE, width: 1200, height: 630, alt: OG_IMAGE_ALT };
  // For a page that grows with each card: /projects, and one that asks.
  const listed = canonical === `${SITE}/${PROJECTS_DIR}`;
  const small = compact || listed;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
${canonical === null ? '' : `  <link rel="canonical" href="${canonical}" />\n`}
  <meta property="og:type" content="${ogType}" />
  <meta property="og:site_name" content="Cyrus Sarkosh" />
  <meta property="og:locale" content="en_US" />
${canonical === null ? '' : `  <meta property="og:url" content="${canonical}" />\n`}  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:image" content="${card.url}" />
  <meta property="og:image:width" content="${card.width}" />
  <meta property="og:image:height" content="${card.height}" />
  <meta property="og:image:alt" content="${escapeHtml(card.alt)}" />
${extraMeta}  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${card.url}" />
  <meta name="twitter:image:alt" content="${escapeHtml(card.alt)}" />

  <meta name="color-scheme" content="dark light" />
  <meta name="theme-color" content="${sky ? '#22343c' : '#16231f'}" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="${sky ? '#c0d4dc' : '#dbe5dc'}" media="(prefers-color-scheme: light)" />
  <link rel="icon" href="/favicon.ico" sizes="48x48" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="icon" href="/favicon-96x96.png" type="image/png" sizes="96x96" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />

  <!-- generated:head -->
  <!-- /generated:head -->

${graph === null ? '' : `  <script type="application/ld+json">
${jsonLd(graph, small ? 0 : 2)}
  </script>\n`}  <style>
    /* Generated by build_docs.mjs from docs/published/. Fonts are filled in by build_assets.py. */
    /* generated:fonts */
    /* /generated:fonts */

    ${small ? compactProjectCss(theme + (listed ? docsCss('') : DOCS_CSS) + extraCss) : `${theme}
${DOCS_CSS}${extraCss}`}
  </style>
</head>`;
}

// The page links, in the order the whole site uses them (see public/index.html, which carries the
// same two after its heading links). `current` marks the page you are already on. There is no Home
// link: the logo to their left is it, on every page. The third value is the visits event
// (lib-visits' client, visits.min.js, binds every data-visits-event), a stable identifier that
// outlives a rename of the label or the URL; the home page's nav carries the same names. Until
// 2026-10-26 there were four: Apps, Film and Games (nav-apps, nav-film, nav-games) before Research.
// The logo counts nav-home on the same rule (2026-11-13): never on the page it points to, so
// the home page's own, which only jumps to its top, carries none.
const PAGE_LINKS = [[`/${PROJECTS_DIR}`, PROJECTS_TITLE, 'nav-projects'], [`/${DOCS_DIR}`, DOCS_NAV, 'nav-research']];

// The link to the page you are on reloads it, which is not a navigation, so it counts nothing.
// `origin` is empty on csarko.sh and the site's URL on a page served from another host.
const nav = (current, origin = '') => `  <a class="skip-link" href="#top">Skip to content</a>
  <nav class="nav" aria-label="Primary">
    <div class="wrap">
      <a class="logo" href="${origin}/" data-visits-event="nav-home"><img src="${origin}/logo.svg" alt="csarko.sh" width="34" height="34" /></a>
      <ul>
${PAGE_LINKS.map(([href, label, event]) =>
    `        <li><a href="${origin}${href}"${href === current ? ' aria-current="page"' : ` data-visits-event="${event}"`}>${label}</a></li>`).join('\n')}
      </ul>
    </div>
  </nav>`;

// Where build_assets.py puts the scene's script, on the pages that have a scene.
const SCENE_SLOT = '  <!-- generated:scene -->\n  <!-- /generated:scene -->\n';

const FOOTER = `  <footer>
    <div class="wrap">
      <span>© 2026 Cyrus Sarkosh</span>
      <span class="mono">csarko.sh</span>
    </div>
  </footer>
  <!-- generated:analytics -->
  <!-- /generated:analytics -->
</body>
</html>
`;

// The whole card is the click target, through the title link's ::after overlay rather than an
// <a> around everything: that keeps the link's accessible name the title alone, and leaves room
// for a second link inside a card.
// Each card names its categories (the same words as the chips) and carries them as tokens
// in data-categories, which the filter's CSS matches on.
// `event`, when a list passes one, names a card's click in the visits log as `<event>-<slug>`.
function docList(docs, level, pad, { cls = '', event } = {}) {
  const items = docs.map((d) => `${pad}  <li class="card" data-categories="${d.categories.map(categorySlug).join(' ')}">
${pad}    <h${level} class="doc-title"><a class="stretch" href="${d.path}"${event ? ` data-visits-event="${event}-${d.slug}"` : ''}>${d.titleHtml}</a></h${level}>
${pad}    <p class="doc-meta">${formatDate(d.published)} · ${readingMinutes(d.readWords)} min read</p>
${pad}    <p class="doc-desc">${escapeHtml(d.description)}</p>
${pad}    <ul class="tags" aria-label="Categories">${d.categories.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>
${pad}  </li>`);
  return `${pad}<ul class="doc-list${cls ? ` ${cls}` : ''}" role="list">\n${items.join('\n')}\n${pad}</ul>`;
}

/**
 * The category filters above the list (Cyrus, 2026-10-13): one chip a category and "All", a
 * reset button, lit while nothing is checked. Single select since 2026-10-29 (Cyrus), as on
 * /projects: radios sharing a name, so a category replaces the last. No script: the list is
 * filtered by the :has() rules in DOCS_CSS, and a checked chip shows every doc that carries its
 * category. Each chip says how many docs it would show.
 */
function filters(docs, pad) {
  const count = (c) => docs.filter((d) => d.categories.includes(c)).length;
  const chips = CATEGORIES.map((c) => `${pad}  <label class="chip"><input type="radio" name="category" value="${categorySlug(c)}" id="cat-${categorySlug(c)}" data-visits-event="filter-${categorySlug(c)}" />${escapeHtml(c)} <small>${count(c)}</small></label>`);
  return `${pad}<form class="filters" aria-label="Filter by category">
${pad}  <button type="reset" class="chip all" data-visits-event="filter-all">All <small>${docs.length}</small></button>
${chips.join('\n')}
${pad}</form>`;
}

const FEED_LINK = `  <link rel="alternate" type="application/atom+xml" title="Research by Cyrus Sarkosh" href="/${DOCS_DIR}/feed.xml" />\n`;
const ARROW = '<span aria-hidden="true">→</span>';

// A doc's own share card: its first figure (a PNG; build_assets.py writes a 1200x630 JPEG cut
// from its middle beside the page), else the site's card.
function ogImageOf(doc) {
  const f = doc.firstFigure;
  if (!f || f.ext !== 'png') return null;
  return { url: `${SITE}/${DOCS_DIR}/figures/${doc.slug}-${f.name}.jpg`, width: 1200, height: 630, alt: doc.title };
}

// The "In this doc" list under the opening, where there is no rail (below 1060px; DOC_CSS hides it
// beside the rail, which lists the same sections): a phone gets a map of the page before section
// 01. Sources is left out; the rail keeps it.
function inlineContents(doc) {
  const items = doc.rail.filter((s) => !SOURCES_HEADING.test(s.text));
  if (items.length < 3) return '';
  return `      <nav class="toc" aria-label="In this doc">
        <p class="section-label">In this doc</p>
        <ol>
${items.map((s) => `          <li><a href="#${s.id}" data-visits-event="toc">${s.number ? `<span class="num" aria-hidden="true">${s.number}</span>` : ''}<span>${escapeHtml(s.text)}</span></a></li>`).join('\n')}
        </ol>
      </nav>
`;
}

// The series line under the title, one line at every width (2026-11-13; it was three, about 110px
// above the Question on a phone): where this doc sits in its run, then short Previous and Next
// links, so both directions stay reachable from the top of the page (Cyrus, 2026-11-12). Each
// link's name carries its target's title; the titled links are in the closing section (whatNext).
function seriesLine(doc, links) {
  const s = links.series;
  if (!s) return '';
  const at = s.parts.indexOf(doc);
  const step = (word, d, rel, inner) => (d
    ? `<span aria-hidden="true">·</span><a href="${d.path}" rel="${rel}" aria-label="${word}: ${escapeHtml(d.title)}" title="${escapeHtml(d.title)}" data-visits-event="series-${d.slug}">${inner}</a>`
    : '');
  return `
        <nav class="series-line" aria-label="Series">
          <span>Part ${at + 1} of ${s.parts.length} in <strong>${escapeHtml(s.name)}</strong></span>${step('Previous', s.parts[at - 1], 'prev', '<span aria-hidden="true">←</span> Previous')}${step('Next', s.parts[at + 1], 'next', `Next ${ARROW}`)}
        </nav>`;
}

// The pill under the title, on the first screen: the video a doc is about (watch:, Cyrus,
// 2026-11-12, for The Well), or else the doc's own project, its game, app or film, in the doc's own
// words (pill:; Cyrus, 2026-11-15: the product line alone did not make the link out to his apps,
// films and game prominent enough, and the link's words must say something about the article). One
// on the site's own hosts opens in the same tab with a plain arrow, YouTube in a new tab with the
// external mark. Its event is top-<project slug>, the fourth place a doc links its project.
const PILL_HREF = { game: 'play', app: 'page', film: 'watch' };
function projectPill(doc, project) {
  const href = project[PILL_HREF[project.kind]];
  const own = OWN_HOST.test(href);
  return `<a class="play" href="${escapeHtml(href)}"${own ? '' : ' target="_blank" rel="noopener"'} data-visits-event="top-${project.slug}">${escapeHtml(doc.pill)}&nbsp;${own ? ARROW : EXTERNAL_ARROW}</a>`;
}
const watchLine = (doc, project) => {
  const pill = doc.watch
    ? `<a class="play" href="${escapeHtml(doc.watch.url)}" target="_blank" rel="noopener" data-visits-event="watch-${doc.slug}">Watch ${escapeHtml(doc.watch.title)} on YouTube&nbsp;${EXTERNAL_ARROW}</a>`
    : project && doc.pill ? projectPill(doc, project) : '';
  return pill ? `\n        <p class="watch-line">${pill}</p>` : '';
};

// The link that sends a doc's reader on to its project (2026-11-13), in words that say what the
// click gives: [the field that holds its address, the link's words] by kind. It took the place of
// the Play pill, which only a doc that named a playable game got, and only at its end.
// The last three words are joined (&nbsp;), so the paragraph never ends on a word or two and its
// full stop, in a browser without text-wrap: pretty too ("it does." alone is 59px wide).
const PROJECT_LINKS = { game: ['play', 'Play it in your browser,&nbsp;no&nbsp;install'], app: ['page', 'See what&nbsp;it&nbsp;does'], film: ['watch', 'Watch it&nbsp;on&nbsp;YouTube'] };
const projectFile = (p) => `docs/${{ game: 'games', app: APPS_DIR, film: 'films' }[p.kind]}/${p.slug}.md`;

// `place` is where on the page the link sits (lead, close or after), so the dashboard tells the
// three apart: <place>-<project slug>. A game or an app on one of the site's own hosts opens in
// the same tab; a film on YouTube opens a new one, as every link to another site does, but
// without the external mark (class="external"): its words already say YouTube, the product line
// carries no icon, and the mark could wrap to a line of its own with the full stop.
function projectLink(project, place) {
  const [field, words] = PROJECT_LINKS[project.kind];
  const href = project[field];
  return `<a href="${escapeHtml(href)}"${OWN_HOST.test(href) ? '' : ' target="_blank" rel="noopener"'} data-visits-event="${place}-${project.slug}">${words}</a>`;
}

// A project's title inside a sentence. One that ends in its own mark ("Who is standing in my
// hallway?") is quoted, as the docs write it, so no comma follows a question mark bare.
const ENDS_IN_MARK = /[.!?]$/;
const named = (title) => (ENDS_IN_MARK.test(title) ? `"${title}"` : title);

// The product line: one plain paragraph in the opening, the doc's own sentence (project-line) or
// one built from the project's title and blurb, then the link. No box, no pill, no icon: a block
// that looks like a promotion is skipped (NN/g, banner blindness).
function projectLine(doc, project) {
  if (!project) return '';
  const text = doc['project-line']
    // A film's default claims nothing about how the film was made (several film docs study someone
    // else's film, and how a film was made stays private): it only says whose it is.
    ?? (project.kind === 'film'
      ? `The author of this page also made ${named(project.title)}, ${project.blurb}.`
      : `This research was done for ${named(project.title)}, ${project.blurb}.`);
  return `<p class="project-line">${escapeHtml(text)} ${projectLink(project, 'lead')}.</p>\n`;
}

// Where the product line goes in the opening: after the last of its labelled paragraphs (so never
// before the Short answer, which a searcher gets first) and so before the figure and the In
// numbers list that follow them; in an opening with no labels, after its first paragraph. A
// paragraph inside a callout is not one of the opening's own.
const LABELLED = /^<p><strong>(?:Question|Short answer|What that leaves open):<\/strong>/gm;
function withProjectLine(opening, line) {
  if (!line) return opening;
  const quotes = [...opening.matchAll(/<blockquote>[\s\S]*?<\/blockquote>/g)].map((m) => [m.index, m.index + m[0].length]);
  const own = (m) => !quotes.some(([from, to]) => m.index > from && m.index < to);
  const at = [...opening.matchAll(LABELLED)].filter(own).at(-1) ?? [...opening.matchAll(/^<p>/gm)].find(own);
  if (!at) return line + opening;
  const end = opening.indexOf('</p>\n', at.index) + 5;
  return opening.slice(0, end) + line + opening.slice(end);
}

// What a link to a doc says where the page offers it as a next read: the question it answers, in a
// reader's words (its `asks`), or its title until that is written.
const askOf = (d) => (d.asks ? escapeHtml(d.asks) : d.titleHtml);

// The closing section, right under the last section's last paragraph and before Sources, in the
// text column and body type (2026-11-13; a boxed Keep reading block stood here and got 1 click in
// 172 page loads): the doc's closing paragraph with the project's link, up to three next questions
// (the next part of its series first, then links.related), where it sits in its series, and the
// feed. Its heading is an ordinary one, not a numbered section: it is not in the contents, and
// reading.js stops counting the last section here.
function whatNext(doc, links) {
  const p = links.project;
  const words = doc.closing
    ? escapeHtml(doc.closing)
    : p ? (p.kind === 'film'
      ? `${escapeHtml(named(p.title))} is ${escapeHtml(p.blurb)} by this page's author.`
      : `Everything on this page was worked out for ${escapeHtml(named(p.title))}, ${escapeHtml(p.blurb)}.`) : '';
  const closing = words ? `        <p>${words}${p ? ` ${projectLink(p, 'close')}.` : ''}</p>\n` : '';
  const s = links.series;
  const at = s ? s.parts.indexOf(doc) : -1;
  const before = s?.parts[at - 1];
  const after = s?.parts[at + 1];
  // Any part of the doc's own series counts as series-<slug>, wherever it came from: the next
  // part, or a part the doc names in `related`.
  const asks = [...(after ? [after] : []), ...links.related.filter((d) => d !== after)].slice(0, MAX_QUESTIONS).map((d) => [d, s?.parts.includes(d) ? 'series' : 'next']);
  const list = asks.length
    ? `        <ul>
${asks.map(([d, event]) => `          <li><a href="${d.path}" data-visits-event="${event}-${d.slug}">${askOf(d)}</a></li>`).join('\n')}
        </ul>
`
    : '';
  const step = (word, d, rel) => (d ? `<span>${word}: <a href="${d.path}" rel="${rel}" data-visits-event="series-${d.slug}">${d.titleHtml}</a></span>` : '');
  const series = s
    ? `        <p class="series-at"><span>Part ${at + 1} of ${s.parts.length} in <strong>${escapeHtml(s.name)}</strong></span>${step('Previous', before, 'prev')}${step('Next', after, 'next')}</p>\n`
    : '';
  return `      <section class="prose what-next" aria-labelledby="what-next">
        <h2 id="what-next">What next</h2>
${closing}${list}${series}        <p class="follow">New research as it lands: <a href="/${DOCS_DIR}/feed.xml">the feed</a> (RSS).</p>
      </section>
`;
}

// After the author box, where a reader who flicked to the bottom lands, one line: the project's
// link (after-<project slug>; end-<doc slug> is the next doc's), the one next question, and the
// way back to the list.
function afterward(doc, links) {
  const s = links.series;
  const next = (s && s.parts[s.parts.indexOf(doc) + 1]) || links.related[0];
  const p = links.project;
  const items = [
    p ? `<span>${escapeHtml(p.title)}${ENDS_IN_MARK.test(p.title) ? '' : ':'} ${projectLink(p, 'after')}</span>` : '',
    next ? `<a href="${next.path}" data-visits-event="end-${next.slug}">${askOf(next)}</a>` : '',
    `<a href="/${DOCS_DIR}">All research</a>`,
  ].filter(Boolean);
  return `      <nav class="afterward" aria-label="Read next">
        ${items.join('\n        ')}
      </nav>
`;
}

// Only doc pages carry these rules (the lists share DOCS_CSS and sit nearer their budgets). The
// 2026-11-13 rules are explained here, not in the CSS, since every doc page ships these bytes:
// - .series-line is one line at every width: the series name gives way (an ellipsis) before the
//   links do.
// - scroll-margin-top: a heading reached by a link clears the sticky nav, its number label too
//   (html's scroll-padding-top alone left the label under the bar).
// - ::target-text is the sentence a text-fragment link lands on (Google's AI answers link
//   mid-page): the accent tint under --text, 6.2:1 or better on every surface in both themes.
// - .toc: beside the rail (1060px up) the list would say the same thing twice, so it is hidden
//   there. Below that it stays, unboxed, and no rule or wide gap stands between it and section 1:
//   both read as the end of the page.
// - .what-next follows the last paragraph with no rule and no box; .series-at is where the doc
//   sits in its series, then each neighbour by title, and a part wraps whole.
// - .afterward is one row: the next question, the one long item, wraps inside its own place; a
//   phone stacks the three.
// - The 640px block is a phone's first screen: less air above the eyebrow and between the title,
//   the description and the tags, so the Question starts high and the Short answer is in view.
const DOC_CSS = `
    .doc-page .prose { font-size: 1.0625rem; }
    .doc-page .prose p, .doc-page .prose li { color: var(--prose); }
    .doc-header .lead { margin: 0 0 20px; color: var(--prose); }
    .series-line { display: flex; gap: 8px; margin: 18px 0 0; font-size: .90625rem; color: var(--muted); white-space: nowrap; }
    .series-line > * { flex: none; }
    .series-line > :first-child { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .series-line strong { color: var(--text); font-weight: 600; }
    .series-line a, .afterward a { color: var(--accent); text-decoration: underline; text-decoration-color: var(--accent-underline); text-underline-offset: 3px; }
    .rail a[aria-current] { color: var(--text); }
    .rail a[aria-current] .num { color: var(--accent); }
    .prose h2, .prose h3, .prose h4 { scroll-margin-top: 28px; }
    ::target-text { background: var(--accent-underline); color: var(--text); }
    .toc { margin: 32px 0 0; }
    .toc .section-label { margin: 0 0 6px; }
    .toc ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    .toc a { display: flex; gap: 10px; padding: 5px 0; color: var(--prose); font-size: .9375rem; line-height: 1.45; }
    .toc a:hover { color: var(--accent); }
    .toc .num { font-variant-numeric: lining-nums tabular-nums; font-size: .75rem; line-height: 1.8; color: var(--faint); flex: none; }
    @media (min-width: 1060px) { .toc { display: none; } }
    @media (max-width: 1059px) { .prose > .section-head:first-child:not([data-read-end]) { border-top: 0; padding-top: 0; margin-top: 36px; } }
    .figure { margin: 32px 0; }
    .figure img, .figure picture { display: block; width: 100%; height: auto; border-radius: 12px; border: 1px solid var(--border); background: var(--surface-2); }
    /* A tall figure (a portrait still, a diagram) keeps its shape inside one screen. */
    .figure img { max-height: 80vh; object-fit: contain; }
    .figure figcaption { margin-top: 10px; font-size: .90625rem; line-height: 1.55; color: var(--muted); }
    .prose blockquote strong:first-child { display: block; margin-bottom: 4px; font-size: .75rem; font-weight: 700; color: var(--accent); }
    .term { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: help; text-decoration: underline dotted var(--faint); text-underline-offset: 4px; }
    .term:hover, .term:focus-visible { text-decoration-color: var(--accent); }
    .term-def { max-width: min(92vw, 420px); margin: auto; padding: 16px 18px; color: var(--text); background: var(--surface-2); border: 1px solid var(--border-strong); border-radius: var(--radius); font-size: .9375rem; line-height: 1.55; }
    .term-def::backdrop { background: var(--nav-bg); }
    /* A definition fades and scales in from 0.96 (decelerating) and leaves faster than it came
       (accelerating); display and overlay are held through the exit so it does not vanish first. */
    .term-def, .term-def::backdrop { opacity: 0; transition-property: opacity, scale, display, overlay; transition-duration: var(--md-duration-short3); transition-timing-function: var(--md-easing-emphasized-accelerate); transition-behavior: allow-discrete; }
    .term-def { scale: 0.96; }
    .term-def:popover-open, .term-def:popover-open::backdrop { opacity: 1; transition-duration: var(--md-duration-short4); transition-timing-function: var(--md-easing-emphasized-decelerate); }
    .term-def:popover-open { scale: 1; }
    @starting-style { .term-def:popover-open, .term-def:popover-open::backdrop { opacity: 0; } .term-def:popover-open { scale: 0.96; } }
    /* A wide table or code block that scrolls sideways shows a shade at the edge it can scroll to. */
    .scroll { background:
      linear-gradient(to right, var(--surface) 30%, transparent) left / 40px 100% no-repeat local,
      linear-gradient(to left, var(--surface) 30%, transparent) right / 40px 100% no-repeat local,
      radial-gradient(farthest-side at 0 50%, var(--border-strong), transparent) left / 14px 100% no-repeat scroll,
      radial-gradient(farthest-side at 100% 50%, var(--border-strong), transparent) right / 14px 100% no-repeat scroll,
      var(--surface); }
    .what-next { margin-top: 48px; }
    .doc-page .prose .series-at, .doc-page .prose .follow { font-size: .90625rem; color: var(--muted); }
    .series-at { display: flex; flex-wrap: wrap; gap: 2px 20px; }
    .watch-line { display: flex; flex-wrap: wrap; gap: 10px; margin: 20px 0 0; }
    /* One block of text with the arrow after its last word, so a pill that wraps (a long pill: on a phone)
       ends on the arrow. Its first line fills the box (pretty, not balance: a balanced box keeps the unbalanced
       width and shows a gap at the right of every line). */
    .watch-line .play { display: inline-block; max-width: 100%; line-height: 1.4; text-wrap: pretty; }
    .watch-line .play svg { display: inline; vertical-align: -1px; }
    .play { display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 999px; background: var(--accent); color: var(--on-accent); font-size: .90625rem; font-weight: 600; transition: background var(--md-duration-short3) var(--md-easing-standard); }
    .play:hover { background: var(--accent-hover); }
    .play svg { width: 14px; height: 14px; }
    .afterward { display: flex; align-items: baseline; gap: 6px 22px; margin-top: 24px; font-size: .90625rem; color: var(--muted); text-wrap: balance; }
    .afterward > * { flex: none; }
    .afterward > a:not(:last-child) { flex: 0 1 auto; }
    @media (max-width: 640px) {
      .doc-page .shell { padding-top: 16px; }
      .doc-page .crumbs ol { padding-block: 8px; }
      .doc-page .eyebrow { margin-bottom: 8px; }
      .doc-page h1 { margin-bottom: 10px; font-size: 2rem; }
      .doc-header .lead { margin-bottom: 12px; font-size: 1rem; line-height: 1.5; }
      .doc-page .doc-header { padding-bottom: 12px; }
      .series-line { gap: 6px; margin-top: 8px; font-size: .8125rem; }
      .afterward { flex-direction: column; }
      .watch-line .play { padding: 10px 14px; font-size: .875rem; }
    }
    @media (max-width: 439px) { .series-line a span { display: none; } }
    @media (prefers-reduced-motion: reduce) { .play { transition: none; } }`;

export function docPage(doc, theme, links = { series: null, related: [], project: null }) {
  const trail = [HOME_CRUMB, [DOCS_NAV, `${SITE}/${DOCS_DIR}`], [doc.title, doc.url]];
  const og = ogImageOf(doc);
  const graph = [
    {
      '@type': 'TechArticle',
      '@id': `${doc.url}#article`,
      headline: doc.title,
      description: doc.description,
      datePublished: doc.published,
      dateModified: doc.modified,
      url: doc.url,
      mainEntityOfPage: doc.url,
      wordCount: doc.words,
      inLanguage: 'en',
      image: og ? og.url : OG_IMAGE,
      author: PERSON_NODE,
      publisher: PERSON_NODE,
      isPartOf: { '@id': WEBSITE },
      ...(doc.source ? { sameAs: [doc.source] } : {}),
    },
    breadcrumbs(trail),
  ];
  const extraMeta = `  <meta property="article:published_time" content="${doc.published}" />
  <meta property="article:modified_time" content="${doc.modified}" />
  <meta property="article:author" content="${SITE}/" />
${FEED_LINK}`;
  // The trail above already says Research, so the eyebrow carries only the dates.
  const eyebrow = `${formatDate(doc.published)}${doc.updated ? ` · Updated ${formatDate(doc.updated)}` : ''}`;
  const rail = doc.rail.length
    ? `    <aside class="rail" aria-label="Contents">
      <p class="section-label">Contents</p>
      <ol>
${doc.rail.map((s) => `        <li><a href="#${s.id}" data-visits-event="toc-rail">${s.number ? `<span class="num" aria-hidden="true">${s.number}</span>` : ''}<span>${escapeHtml(s.text)}</span></a></li>`).join('\n')}
      </ol>
    </aside>
`
    : '';
  const source = doc.source
    ? `\n          <li><a class="external" href="${escapeHtml(doc.source)}" target="_blank" rel="noopener">Also on GitHub</a></li>`
    : '';
  // The prose in three runs: the opening (the question and its answer, then the product line),
  // the sections, and Sources, with the contents list after the first and the closing section
  // (What next) before the last.
  const firstSection = doc.html.indexOf('<div class="section-head"');
  const opening = withProjectLine(firstSection < 0 ? doc.html : doc.html.slice(0, firstSection), projectLine(doc, links.project));
  const rest = firstSection < 0 ? '' : doc.html.slice(firstSection);
  const sourcesAt = rest.indexOf('<div class="section-head" data-read-end>');
  const sections = sourcesAt < 0 ? rest : rest.slice(0, sourcesAt);
  const sources = sourcesAt < 0 ? '' : rest.slice(sourcesAt);
  const prose = (html) => (html.trim() ? `      <div class="prose">\n${html}      </div>\n` : '');
  return `${head({ title: `${doc.title} · Cyrus Sarkosh`, ogTitle: doc.title, description: doc.description, canonical: doc.url, ogType: 'article', ogImage: og, extraMeta, extraCss: DOC_CSS + (doc.references ? REFERENCES_CSS : ''), graph, theme })}
<body class="doc-page">
${nav(null)}
${crumbs(trail, { homeEvent: 'crumb-home' })}

  <div class="wrap shell${doc.rail.length ? '' : ' no-rail'}">
${rail}    <main id="top" tabindex="-1">
      <header class="doc-header">
        <p class="eyebrow">${eyebrow}</p>
        <h1>${doc.titleHtml}</h1>
        <p class="lead">${escapeHtml(doc.description)}</p>
        <ul class="tags">
          <li>${readingMinutes(doc.readWords)} min read</li>${source}
        </ul>${seriesLine(doc, links)}${watchLine(doc, links.project)}
      </header>
${prose(opening)}${inlineContents(doc)}${prose(sections)}${whatNext(doc, links)}${prose(sources)}      <section class="author" aria-label="About the author"${doc.hasSources ? '' : ' data-read-end'}>
        <p class="section-label">Written by</p>
        <p class="author-name"><a href="/" data-visits-event="author-home">Cyrus Sarkosh</a></p>
        <p>Senior software engineer leading distributed systems and AI products.</p>
        <p class="author-links"><a href="/" data-visits-event="author-home">csarko.sh</a> · <a class="external" href="${LINKEDIN}" target="_blank" rel="noopener">LinkedIn</a></p>
      </section>
${afterward(doc, links)}    </main>
  </div>

${FOOTER}`;
}

export function indexPage(docs, theme) {
  const url = `${SITE}/${DOCS_DIR}`;
  const trail = [HOME_CRUMB, [DOCS_NAV, url]];
  const graph = [
    {
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      url,
      name: INDEX_TITLE,
      description: INDEX_DESCRIPTION,
      isPartOf: { '@id': WEBSITE },
      about: { '@id': PERSON },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: docs.map((d, i) => ({ '@type': 'ListItem', position: i + 1, url: d.url, name: d.title })),
      },
    },
    breadcrumbs(trail),
  ];
  return `${head({ title: `${INDEX_TITLE} · Cyrus Sarkosh`, ogTitle: INDEX_TITLE, description: INDEX_DESCRIPTION, canonical: url, ogType: 'website', extraMeta: FEED_LINK, extraCss: FILTER_CSS, graph, theme })}
<body>
${nav(`/${DOCS_DIR}`)}
${crumbs(trail)}

  <main id="top" class="wrap docs-index" tabindex="-1">
    <header class="doc-header">
      <p class="eyebrow">${DOCS_NAV}</p>
      <h1>${escapeHtml(INDEX_TITLE)}</h1>
      <p class="lead">${escapeHtml(INDEX_LEAD)}</p>
    </header>
${filters(docs, '    ')}
${docList(docs, 2, '    ', { cls: 'all-docs' })}
  </main>

${FOOTER}`;
}

const tagList = (tags, model) => `<ul class="tags" role="list">${model ? `<li class="tag-model">${escapeHtml(model)}</li>` : ''}${tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join('')}</ul>`;

// The chips above /projects: All, then one a kind with its count, built as /research's are and
// single select like them (Cyrus, 2026-10-29): radios sharing a name, so a kind replaces the last;
// All (the form's reset) clears it. The CSS rules are /research's (filterCss).
function projectFilters(projects, pad) {
  const chips = PROJECT_KINDS.map(([value, label, kind]) => `${pad}  <label class="chip"><input type="radio" name="kind" value="${value}" id="kind-${value}" data-visits-event="filter-${value}" />${escapeHtml(label)} <small>${projects.filter((p) => p.kind === kind).length}</small></label>`);
  return `${pad}<form class="filters" aria-label="Filter by kind">
${pad}  <button type="reset" class="chip all" data-visits-event="filter-all">All <small>${projects.length}</small></button>
${chips.join('\n')}
${pad}</form>`;
}

// A game's or an app's preview, as the markers build_assets.py fills with the hashed <picture>
// (light, and dark when assets/apps/<slug>-dark.png exists), the way a film's poster is filled.
// Until it runs, the plain <img> is the stable copy build_assets.py writes to
// public/projects/<slug>.jpg.
export const preview = (project, pad) => `${pad}<div class="project-media">
${pad}  <!-- generated:app-preview:${project.slug} -->
${pad}  <img src="/${PROJECTS_DIR}/${project.slug}.jpg" alt="${escapeHtml(project.alt)}" loading="lazy" decoding="async" />
${pad}  <!-- /generated:app-preview:${project.slug} -->
${pad}</div>`;

// The poster, as the markers build_assets.py fills with the hashed <picture> (see the portrait on
// the home page). Until it runs, and in any copy of the page that never goes through it, the plain
// <img> inside is already the right image at the right shape, and it carries the alt text the
// Markdown gave: build_assets.py reads that attribute back out rather than parsing the front matter.
// focus (0 to 1) is where the phone's landscape crop centres on the poster's height.
const focusStyle = (focus) => (focus === undefined ? '' : ` style="--focus: ${Number((focus * 100).toFixed(2))}%"`);
export const filmPoster = (film, pad) => `${pad}<div class="project-media film-poster"${focusStyle(film.focus)}>
${pad}  <!-- generated:film-poster:${film.slug} -->
${pad}  <img src="${film.poster}" width="1080" height="1920" alt="${escapeHtml(film.alt)}" loading="lazy" decoding="async" />
${pad}  <!-- /generated:film-poster:${film.slug} -->
${pad}</div>`;

// A card's one link, stretched over the whole card, so the card is the click target. The title is
// not a link: the link's words say where it goes, which a repeated title never does. Each counts
// in the visits log under the name it had on its old page: play-<slug> (a visitor who went on to
// play), app-<slug> (to the app's own page, which carries the downloads and the docs) and
// watch-<slug> (to the film on YouTube).
export function cardLink(project) {
  if (project.kind === 'game') {
    return project.play
      ? `<a class="card-link stretch" href="${escapeHtml(project.play)}" target="_blank" rel="noopener" data-visits-event="play-${project.slug}">Play in your browser ${EXTERNAL_ARROW}</a>`
      : '';
  }
  if (project.kind === 'app') {
    return `<a class="card-link stretch" href="${escapeHtml(project.page)}" data-visits-event="app-${project.slug}">${escapeHtml(project.link ?? 'Download and docs')} ${EXTERNAL_ARROW}</a>`;
  }
  return `<a class="card-link stretch" href="${escapeHtml(project.watch)}" target="_blank" rel="noopener" data-visits-event="watch-${project.slug}">Watch on YouTube ${EXTERNAL_ARROW}</a>`;
}

// The code, for a project with a public repo (Cyrus, 2026-10-26: the cards should show the work to
// engineers reading them): a small, faint GitHub mark in the card's top right corner, not a second
// link in the row (Cyrus, 2026-10-31: quieter), named "Source on GitHub" for screen readers and in
// its tooltip. It sits above the stretched link's overlay, so it stays its own click target, and
// counts as source-<slug>.
function sourceLink(project, pad) {
  return project.repo
    ? `${pad}<a class="card-source" href="${escapeHtml(project.repo)}" target="_blank" rel="noopener" aria-label="Source on GitHub" title="Source on GitHub" data-visits-event="source-${project.slug}">${GITHUB_ICON}</a>\n`
    : '';
}

// One card, whatever the kind: its picture (a film's poster, or a game's or an app's preview when
// it has an alt), the kicker (a game's status, an app's status and licence, a film's runtime), the
// title, a film's content warning, the copy, the tags and the link. Its id is the slug, so
// /projects#<slug> lands on it.
function projectCard(project, pad) {
  const media = project.kind === 'film' ? filmPoster(project, `${pad}  `) : project.alt ? preview(project, `${pad}  `) : '';
  const own = cardLink(project);
  const link = own ? `<div class="card-links">${own}</div>` : '';
  const notice = project.kind === 'film' ? `${pad}    <p class="film-notice">${WARNING_ICON}${escapeHtml(FILM_NOTICE)}</p>\n` : '';
  return `${pad}<li class="card${media ? ' project-card' : ''}" id="${project.slug}" data-kind="${kindValue(project.kind)}">
${sourceLink(project, `${pad}  `)}${media ? `${media}\n` : ''}${pad}  <div class="project-body">
${pad}    <p class="project-kicker">${escapeHtml(project.kicker)}</p>
${pad}    <h2 class="project-title">${project.titleHtml}</h2>
${notice}${pad}    <div class="project-desc prose">
${project.html}${pad}    </div>
${pad}    ${tagList(project.tags, project.model)}
${link ? `${pad}    ${link}\n` : ''}${pad}  </div>
${pad}</li>`;
}

// Each project's node in the page's ItemList, typed by its kind.
export function projectItem(project) {
  const common = { name: project.title, description: project.description, author: PERSON_NODE };
  if (project.kind === 'game') {
    return {
      '@type': 'VideoGame',
      ...common,
      url: project.play ?? project.repo ?? `${SITE}/${PROJECTS_DIR}`,
      gamePlatform: 'Web browser',
      ...(project.released ? { datePublished: project.released } : {}),
      ...(project.playtime ? { timeRequired: `PT${project.playtime.at(-1)}M` } : {}),
    };
  }
  if (project.kind === 'app') {
    return {
      '@type': 'SoftwareApplication',
      ...common,
      url: project.page,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: project.platforms,
      ...(project.license ? { license: project.license } : {}),
    };
  }
  return {
    '@type': 'VideoObject',
    ...common,
    thumbnailUrl: `${SITE}${project.poster}`,
    uploadDate: project.released,
    duration: project.duration,
    url: project.watch,
    embedUrl: `https://www.youtube.com/embed/${project.videoId}`,
  };
}

export function projectsPage(projects, theme) {
  const url = `${SITE}/${PROJECTS_DIR}`;
  const trail = [HOME_CRUMB, [PROJECTS_TITLE, url]];
  const graph = [
    {
      '@type': 'CollectionPage',
      '@id': `${url}#page`,
      url,
      name: PROJECTS_TITLE,
      description: PROJECTS_DESCRIPTION,
      isPartOf: { '@id': WEBSITE },
      about: { '@id': PERSON },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: projects.map((project, i) => ({ '@type': 'ListItem', position: i + 1, item: projectItem(project) })),
      },
    },
    breadcrumbs(trail),
  ];
  return `${head({ title: `${PROJECTS_HEADING} · Cyrus Sarkosh`, ogTitle: PROJECTS_TITLE, description: PROJECTS_DESCRIPTION, canonical: url, ogType: 'website', extraCss: filterCss('.project-list', 'kind', 'kind', PROJECT_KINDS.map(([v]) => v)) + PROJECTS_CSS + SKY_CSS, graph, theme, sky: true })}
<body>
${nav(`/${PROJECTS_DIR}`)}
${crumbs(trail)}

  <main id="top" tabindex="-1">
    <header class="sky">
      <div class="scene" data-scene="still" aria-hidden="true"></div>
      <div class="wrap" data-calm>
      <p class="eyebrow">${PROJECTS_TITLE}</p>
      <h1>${escapeHtml(PROJECTS_HEADING)}</h1>
      <p class="lead">${escapeHtml(PROJECTS_LEAD)}</p>
      </div>
    </header>
    <div class="wrap docs-index">
${projectFilters(projects, '    ')}
    ${GITHUB_DEF}
    <ul class="project-list" role="list">
${projects.map((project) => projectCard(project, '')).join('\n')}
    </ul>
    </div>
  </main>

${FOOTER.replace('  <!-- generated:analytics -->', `${SCENE_SLOT}$&`)}`;
}

/**
 * The bar of the pages that carry the logo in it: clear, so that a landscape may stand behind it (the header
 * under it then starts with `margin-top: -68px`), with the page you are on lit as in the site's own nav.
 */
export const BAR_CSS = `
    .app-bar { position: relative; z-index: 3; }
    .app-bar .wrap { display: flex; align-items: center; gap: 12px; height: 68px; }
    .app-bar .logo { display: block; flex: none; width: 34px; height: 34px; }
    .app-bar .logo img { display: block; width: 34px; height: 34px; border-radius: 9px; }
    .app-bar ul { display: flex; margin: 0; padding: 0; list-style: none; }
    /* The link is as tall as a finger needs, what lights up behind its word is smaller. */
    .app-bar ul a { position: relative; isolation: isolate; display: inline-flex; align-items: center; min-height: 44px; padding: 0 13px; font-size: .9375rem; font-weight: 500; }
    .app-bar ul a::before { content: ""; position: absolute; inset: 5px 0; z-index: -1; border-radius: 999px; transition: background-color var(--md-duration-short3) var(--md-easing-standard); }
    .app-bar ul a:hover::before { background: var(--accent-soft); }
    .app-bar ul a[aria-current] { color: var(--bg); }
    .app-bar ul a[aria-current]::before { background: var(--text); }`;

/**
 * A standalone page on another host (donate.csarko.sh's doors; apps.csarko.sh's pages wore it
 * until 2026-10-31 and now wear apps/store.mjs). It shares the site's head, tokens, fonts and type, but
 * none of its chrome: no nav, no trail, no wordmark. Its bar carries the app's name and a few
 * links of its own; its footer credits the maker once and names the licence. `main` is the
 * page's own markup inside <body>. A link is [label, href, external, icon], the icon's HTML
 * drawn inside the anchor before the label. `analytics` is the HTML of the visits scripts,
 * placed last in the body (the host's build makes it from the site's hashed files).
 *
 * What another host may ask for besides, each without any effect unless it is used:
 *   nameHref   where the name in the bar leads, if not to the page's own address
 *   nameAction what the name in the bar does, in words, for one that is a button of the page's script: it leads nowhere
 *   logo       a square picture's address: drawn at 34 px in the place of the name, which it then says (BAR_CSS)
 *   sky        true for a page with a landscape at its top (look/): its rules, and the browser's bar in its colour
 *   links      null for a bar without the list; true as a link's fifth value marks the page itself, and a
 *              word there is its aria-current
 *   barEnd     HTML that stands last in the bar
 *   footer     HTML in place of the two lines of the footer
 *   extraMeta, ogImage   as head() takes them
 *   bare       true for a page that stands in another's frame: its own markup alone, without the bar and the footer
 *   canonical, graph     null for a page without an address of its own, or without data
 */
export function standaloneShell({ title, ogTitle, description, canonical, ogType = 'website', ogImage = null, extraMeta = '', extraCss = '', graph, theme, name, nameHref = null, nameAction = null, logo = null, links = [], barEnd = '', licence = '', main, footer = null, bodyClass = '', analytics = '', compact = false, sky = false, bare = false }) {
  const bar = links?.map(([label, href, external, icon = '', current = false]) =>
    `        <li><a href="${escapeHtml(href)}"${external ? ' class="external" target="_blank" rel="noopener"' : ''}${current ? ` aria-current="${current === true ? 'page' : current}"` : ''}>${icon}${escapeHtml(label)}</a></li>`).join('\n');
  // A button says what it does, so its picture has nothing to add.
  const shown = logo === null ? escapeHtml(name) : `<span class="logo"><img src="${escapeHtml(logo)}" alt="${nameAction === null ? escapeHtml(name) : ''}" width="34" height="34" /></span>`;
  const top = `${head({ title, ogTitle, description, canonical, ogType, ogImage, extraMeta, extraCss: `${sky ? SCENE_CSS : ''}${extraCss}\n    ${ICON_CSS}`, graph, theme, compact, sky })}
<body${bodyClass ? ` class="${bodyClass}"` : ''}>`;
  if (bare) return `${top}
${main}
${analytics}</body>
</html>
`;
  return `${top}
  <a class="skip-link" href="#top">Skip to content</a>
  <header class="app-bar">
    <div class="wrap">
      ${nameAction === null ? `<a class="app-name" href="${escapeHtml(nameHref ?? canonical)}">${shown}</a>` : `<button type="button" class="app-name" aria-label="${escapeHtml(nameAction)}">${shown}</button>`}
${links === null ? '' : `      <ul>
${bar}
      </ul>\n`}${barEnd === '' ? '' : `      ${barEnd}\n`}    </div>
  </header>

${main}

  <footer>
    <div class="wrap">
${footer === null ? `      <span>${escapeHtml(name)}${licence ? ` · ${escapeHtml(licence)}` : ''}</span>
      <span>Made by <a class="maker" href="${SITE}/">Cyrus Sarkosh</a></span>` : `      ${footer}`}
    </div>
  </footer>
${analytics}</body>
</html>
`;
}

export function sitemap(docs, projects = []) {
  // /, /projects and /research get no <lastmod>: a home-page-only edit never moves it, so it was
  // unreliable. Each doc keeps its own (updated, else published), which is a real content date.
  const entries = [
    [`${SITE}/`, null],
    ...(projects.length ? [[`${SITE}/${PROJECTS_DIR}`, null]] : []),
    ...(docs.length ? [[`${SITE}/${DOCS_DIR}`, null]] : []),
    ...docs.map((d) => [d.url, d.modified]),
  ];
  const urls = entries.map(([loc, lastmod]) =>
    `  <url>\n    <loc>${loc}</loc>\n${lastmod ? `    <lastmod>${lastmod}</lastmod>\n` : ''}  </url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

// ---------------------------------------------------------------- everything

// The research feed, Atom: every doc, newest first, with its description as the summary.
export function feed(docs) {
  const updated = docs.reduce((max, d) => (d.modified > max ? d.modified : max), '');
  const entries = docs.map((d) => `  <entry>
    <title>${escapeHtml(d.title)}</title>
    <link href="${d.url}" />
    <id>${d.url}</id>
    <published>${d.published}T00:00:00Z</published>
    <updated>${d.modified}T00:00:00Z</updated>
    <summary>${escapeHtml(d.description)}</summary>
${d.categories.map((c) => `    <category term="${escapeHtml(c)}" />`).join('\n')}
  </entry>`);
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeHtml(INDEX_TITLE)} · Cyrus Sarkosh</title>
  <subtitle>${escapeHtml(INDEX_DESCRIPTION)}</subtitle>
  <link href="${SITE}/${DOCS_DIR}" />
  <link rel="self" href="${SITE}/${DOCS_DIR}/feed.xml" />
  <id>${SITE}/${DOCS_DIR}</id>
  <updated>${updated}T00:00:00Z</updated>
  <author><name>Cyrus Sarkosh</name><uri>${SITE}/</uri></author>
${entries.join('\n')}
</feed>
`;
}

const RELATED_AUTO = MAX_QUESTIONS;

/**
 * What each doc links on to (2026-10-23): its series (every doc sharing the name, oldest first),
 * the docs it names in `related` or, without that, the ones sharing the most categories with it
 * (newest first among equals, none from its own series, which is listed apart), and its project
 * (2026-11-13): the game, app or film its `project` names, which must exist, carry a blurb for
 * the sentence that introduces it, and have somewhere to send the reader. null for `none`, and for
 * a doc that does not say yet. Until then a doc got a Play link when its text named a playable game.
 */
export function docLinks(docs, projects = []) {
  const bySlug = new Map(docs.map((d) => [d.slug, d]));
  const series = new Map();
  for (const d of docs.filter((x) => x.series)) series.set(d.series, [...(series.get(d.series) ?? []), d]);
  for (const [name, parts] of series) {
    if (parts.length < 2) throw new DocError(`docs/published/: the series "${name}" has one doc (${parts[0].slug}); a series needs two or more`);
    parts.sort((a, b) => (a.published === b.published ? (a.slug < b.slug ? -1 : 1) : a.published < b.published ? -1 : 1));
  }
  const bySlugProject = new Map(projects.map((p) => [p.slug, p]));
  const projectOf = (doc) => {
    if (doc.project === undefined || doc.project === 'none') return null;
    const file = `docs/published/${doc.published}-${doc.slug}.md`;
    const project = bySlugProject.get(doc.project);
    if (!project) throw new DocError(`${file}: project "${doc.project}" is not a game, app or film (a slug in docs/games, docs/${APPS_DIR} or docs/films, or none)`);
    if (!project.blurb) throw new DocError(`${file}: its project, ${projectFile(project)}, needs a "blurb", the phrase that follows its name`);
    const [field] = PROJECT_LINKS[project.kind];
    if (!project[field]) throw new DocError(`${file}: its project, ${projectFile(project)}, has no "${field}" address to send a reader to`);
    return project;
  };
  const links = new Map();
  for (const doc of docs) {
    let related;
    if (doc.related) {
      related = doc.related.map((slug) => {
        if (slug === doc.slug) throw new DocError(`docs/published/${doc.published}-${doc.slug}.md: related names the doc itself`);
        const other = bySlug.get(slug);
        if (!other) throw new DocError(`docs/published/${doc.published}-${doc.slug}.md: related "${slug}" is not a published doc`);
        return other;
      });
    } else {
      const shared = (d) => d.categories.filter((c) => doc.categories.includes(c)).length;
      related = docs
        .filter((d) => d !== doc && !(doc.series && d.series === doc.series) && shared(d) > 0)
        .map((d, i) => ({ d, score: shared(d), i }))
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, doc.series ? RELATED_AUTO - 1 : RELATED_AUTO)
        .map((x) => x.d);
    }
    links.set(doc.slug, {
      series: doc.series ? { name: doc.series, parts: series.get(doc.series) } : null,
      related,
      project: projectOf(doc),
    });
  }
  return links;
}

// `figures` maps a doc's slug to its figure files (name -> { width, height }); build_docs.mjs
// reads them from the site-quality skill's assets/research/<slug>/.
export function buildSite({ sources, gameSources = [], filmSources = [], appSources = [], indexHtml, figures = new Map() }) {
  const docs = sortDocs(sources.map(({ name, text }) => loadDoc(name, text, figures.get(parseDocFileName(name).slug))));
  const projects = sortProjects([
    ...gameSources.map(({ name, text }) => loadGame(name, text)),
    ...appSources.map(({ name, text }) => loadApp(name, text)),
    ...filmSources.map(({ name, text }) => loadFilm(name, text)),
  ]);
  // The date lives in the file name, so the directory no longer keeps slugs unique: two dates can
  // claim one URL, and the second page would silently overwrite the first.
  const bySlug = new Map();
  for (const doc of docs) {
    const name = `${doc.published}-${doc.slug}.md`;
    if (bySlug.has(doc.slug)) {
      throw new DocError(`docs/published/: ${bySlug.get(doc.slug)} and ${name} both build /${DOCS_DIR}/${doc.slug}`);
    }
    bySlug.set(doc.slug, name);
  }
  // Every project shares one page, so a slug is its card's #anchor and its picture's
  // /projects/<slug>.jpg across all three folders, and an order is one place in one list.
  const projectSlugs = new Map();
  const projectOrders = new Map();
  for (const p of projects) {
    if (projectSlugs.has(p.slug)) throw new DocError(`${projectSlugs.get(p.slug)} and ${projectFile(p)} share the slug "${p.slug}" on /${PROJECTS_DIR}`);
    projectSlugs.set(p.slug, projectFile(p));
    if (p.order === undefined) continue;
    if (projectOrders.has(p.order)) throw new DocError(`${projectOrders.get(p.order)} and ${projectFile(p)} both have order: ${p.order}`);
    projectOrders.set(p.order, projectFile(p));
  }
  const theme = themeBlocks(indexHtml);
  const files = new Map();
  const links = docLinks(docs, projects);
  for (const doc of docs) files.set(`${DOCS_DIR}/${doc.slug}.html`, docPage(doc, theme, links.get(doc.slug)));
  if (docs.length) {
    files.set(`${DOCS_DIR}/index.html`, indexPage(docs, theme));
    files.set(`${DOCS_DIR}/feed.xml`, feed(docs));
  }
  if (projects.length) files.set(`${PROJECTS_DIR}/index.html`, projectsPage(projects, theme));
  files.set('sitemap.xml', sitemap(docs, projects));
  return files;
}
