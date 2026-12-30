#!/usr/bin/env node
/**
 * build.mjs: writes a front page into fronts/public/<store|games|films>, which git ignores.
 *
 *   node fronts/build.mjs <store|games|films> [--copy local|test|live]     the copy of accounts it uses; live
 *
 * The store's page lists games and then films, and takes the place of the two pages of games. and films.
 * The cards come from docs/games and docs/films, what a title costs from accounts/titles.mjs, and the
 * pictures, fonts, colours, icons and visit scripts from the site's own public/ folder, as it is committed
 * (generate-assets.sh). The script of each landscape comes from look/. The page of games. and all its files
 * but the icons stand under /home/, since that host is shared with the games themselves. Its root gets a copy
 * of the page, the page for unknown addresses (stray.mjs) and robots.txt. store. and films. have a 404 page, a
 * robots.txt and a sitemap.xml.
 *
 * Each page is written in English, and again in every language of words/ under l/<code>/ (for games., home/l/),
 * from where Hosting serves it at the same address to a browser that asks for that language. A sentence
 * without its translation stops the build; WORDS_MISSING=mark, for development, marks it instead.
 */

import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { escapeHtml, loadFilm, loadGame, logoSvg, siteHead, sortProjects } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { copyOf } from '../accounts/copies.mjs';
import { TITLES, titleOf } from '../accounts/titles.mjs';
import { sceneScript } from '../look/build.mjs';
import { LANGUAGES } from '../words/languages.mjs';
import { translatePage } from '../words/translate.mjs';
import { fitPicture, frontPage, PAGES, STORE } from './page.mjs';
import { strayPage } from './stray.mjs';

const from = (file) => new URL(file, import.meta.url);
const SITE_PUBLIC = from('../public/');
const ICONS = ['favicon.ico', 'favicon.svg', 'favicon-96x96.png', 'apple-touch-icon.png'];
// The robots.txt of games. names Day Hike's sitemap. The root has no sitemap.xml of its own: admin would
// judge every path visited on the host against it, those of the games among them.
const ROBOTS = 'User-agent: *\nAllow: /\n\nSitemap: https://games.csarko.sh/dayhike/sitemap.xml\n';
// store. and films. have a sitemap of their one page, since csarko.sh's admin checks the paths visited on a host
// against that host's sitemap. Both files name the copy's own address.
const ownRobots = (url) => `User-agent: *\nAllow: /\n\nSitemap: ${url}/sitemap.xml\n`;
const ownSitemap = (url) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${url}/</loc>
  </url>
</urlset>
`;
// Where front.js holds the address of the copy's account.js.
const ACCOUNT_PLACE = '__ACCOUNT_JS__';
// The dancer in the bar's logo, which front.js fetches once somebody points at it.
const DANCE = readdirSync(from('dance/')).filter((name) => name.endsWith('.js'));

// What differs between the builds: `under` is the page's path below the root, `beacon` where visits go (the
// games' host is another project's Hosting, with no rewrite of its own) and `lists` whose projects it has.
const BUILDS = {
  store: { under: '', beacon: '/v', lists: ['games', 'films'] },
  games: { under: 'home/', beacon: 'https://csarko.sh/v', lists: ['games'] },
  films: { under: '', beacon: '/v', lists: ['films'] },
};
// By the folder of docs/: how a project of the kind is read, and what /projects calls its pictures.
const KINDS = {
  games: { load: loadGame, marker: 'app-preview' },
  films: { load: loadFilm, marker: 'film-poster' },
};

// What is wrong with the title a project names, or nothing. A game without its own title would show "Free"
// whatever it costs. A film may name none: it costs nothing.
function titleProblem({ kind, account, play }, copy) {
  if (account === undefined) {
    return kind === 'game' ? 'a game names its title: add "account: <id>", an id of accounts/titles.mjs' : null;
  }
  const title = titleOf(account, copy.name);
  if (!title) return `account "${account}" names no title of the ${copy.name} copy in accounts/titles.mjs`;
  if (title.kind !== kind) return `account "${account}" names a title that is a ${title.kind}, not a ${kind}`;
  // Only the paths: a game may still be played at an older address of the same host.
  if (play && new URL(play).pathname !== title.path) {
    return `play is at ${new URL(play).pathname}, but the title "${account}" is at ${title.path}`;
  }
  return null;
}

/** The projects of `kind`, in their order, from its folder in `docs`. */
function loadProjects(kind, copy, docs) {
  const dir = new URL(`${kind}/`, docs);
  return sortProjects(readdirSync(dir).filter((name) => name.endsWith('.md')).map((name) => {
    const project = KINDS[kind].load(name, readFileSync(new URL(name, dir), 'utf8'));
    const problem = titleProblem(project, copy);
    if (problem) throw new Error(`docs/${kind}/${name}: ${problem}`);
    return project;
  }));
}

/**
 * Each project's finished <picture> as /projects has it, fitted to a card here, its files named under
 * `assets`, and the names of those files. A film without a source picture has no finished one, and stops the build.
 */
function pictures(projects, assets) {
  const html = readFileSync(new URL('projects/index.html', SITE_PUBLIC), 'utf8');
  const found = new Map();
  const files = new Set();
  for (const { slug, kind, alt } of projects) {
    // A game without an alt has no preview.
    if (kind === 'game' && !alt) continue;
    const { marker } = KINDS[`${kind}s`];
    const block = new RegExp(`<!-- generated:${marker}:${slug} -->\\s*(<picture[\\s\\S]*?</picture>)\\s*<!-- /generated:${marker}:${slug} -->`).exec(html);
    if (!block) throw new Error(`public/projects/index.html has no finished picture of ${slug} (run generate-assets.sh)`);
    // Else a card would keep the old words after its file's changed.
    if (/<img\b[^>]*?\salt="([^"]*)"/.exec(block[1])?.[1] !== escapeHtml(alt)) {
      throw new Error(`public/projects/index.html has another alt for the picture of ${slug} than its file (run generate-assets.sh)`);
    }
    found.set(slug, fitPicture(block[1], kind).replace(/(?<=["\s])\/assets\/([\w.-]+)/g, (_, name) => {
      files.add(name);
      return `${assets}${name}`;
    }));
  }
  return { found, files };
}

/**
 * front.js as the copy's page loads it. The store's page has the code of its sections ahead of it, in the one
 * file, so that what is first there runs before the visit counter reads the address. The lines that are only a
 * comment are left out, for the page's budget of script.
 */
function frontScript(which, copy) {
  const sources = which === 'store' ? ['sections.js', 'front.js'] : ['front.js'];
  const parts = sources.map((name) => readFileSync(from(name), 'utf8')).join('\n').split(ACCOUNT_PLACE);
  if (parts.length !== 2) throw new Error(`front.js needs its marked place, ${ACCOUNT_PLACE}, exactly once`);
  return parts.join(`${copy.origin}/v1/account.js`).replace(/^\s*\/\/.*\n/gm, '');
}

// The site's 404 page, so a wrong address here looks like one on csarko.sh, but its button leads to this
// host's own page. Its sentence about csarko.sh's home page goes, its analytics tags go, and any other link
// of it is made absolute.
function notFoundPage(name) {
  const html = readFileSync(new URL('404.html', SITE_PUBLIC), 'utf8');
  const button = /<a class="home" href="\/">[^<]*<\/a>/;
  if (!button.test(html)) throw new Error('public/404.html has no button that leads home');
  const out = html
    .replace(/<p>The link may be old[^<]*<\/p>/, '<p>The link may be old.</p>')
    .replace(/(<!-- generated:analytics -->)[\s\S]*?(\s*<!-- \/generated:analytics -->)/, '$1$2')
    .replace(/href="\/(?!assets\/|favicon|apple-touch)/g, 'href="https://csarko.sh/')
    .replace(/<a class="home" href="[^"]*">[^<]*<\/a>/, `<a class="home" href="/">${name}</a>`);
  if (/<script\b(?![^>]*application\/ld\+json)/.test(out)) throw new Error('404.html: a script survived the copy');
  return out;
}

/**
 * The pages in every language, by their path below the folder that holds l/: `render(lang)` gives each English
 * page by name, its dates written in `lang`. Throws with everything that is missing, in every language.
 */
function translations(render, keep) {
  const pages = new Map();
  const problems = [];
  for (const { code, html: lang } of LANGUAGES) {
    for (const [name, html] of Object.entries(render(lang))) {
      try {
        pages.set(`l/${code}/${name}`, translatePage(html, code, { keep }));
      } catch (error) {
        problems.push(error.message);
      }
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return pages;
}

/**
 * Empties public/<which> and writes its page and files. `copy` is the copy of accounts it uses, `base` the
 * folder that holds public/, and `docs` the one that holds games/ and films/, both file: addresses.
 */
export async function build(which, copy, base = from('./'), docs = from('../docs/')) {
  const { under, beacon, lists } = BUILDS[which];
  const assets = `/${under}assets/`;
  const projects = lists.flatMap((kind) => loadProjects(kind, copy, docs));
  const site = siteHead(readFileSync(new URL('index.html', SITE_PUBLIC), 'utf8'), { assets });
  const { found, files } = pictures(projects, assets);
  const siteAssets = readdirSync(new URL('assets/', SITE_PUBLIC));
  // lib-visits, the same hashed files csarko.sh serves (check.py holds them to the vendored bytes).
  const visits = siteAssets.find((name) => /^visits\.[0-9a-f]{8}\.js$/.test(name));
  const vitals = siteAssets.find((name) => /^vitals\.[0-9a-f]{8}\.js$/.test(name));
  if (!visits || !vitals) throw new Error('public/assets has no hashed visits.js and vitals.js (run generate-assets.sh)');
  const analytics = `  <script defer src="${assets}${visits}" data-visits="${beacon}"></script>\n  <script defer src="${assets}${vitals}"></script>\n`;
  const scenes = lists.map((list) => {
    const { place } = PAGES[list];
    const code = sceneScript(place);
    return { code, file: `scene-${place}.${createHash('sha256').update(code).digest('hex').slice(0, 8)}.js` };
  });
  const scene = scenes.map(({ file }) => `${assets}${file}`);
  const render = (lang) => site.fill(frontPage(which, { projects, copy, theme: site.theme, pictures: found, scene, analytics, lang }));
  const html = render('en');
  const script = frontScript(which, copy);
  const logo = logoSvg(readFileSync(new URL('favicon.svg', SITE_PUBLIC), 'utf8'));
  // The hosts that are this repository's alone. games. has stray.html in the place of a 404 page.
  const own = which !== 'games';
  const notFound = own ? notFoundPage((which === 'store' ? STORE : PAGES[which]).name) : null;
  // Names that are the same in every language. "Games" and "Films" are words.
  const keep = [...TITLES.filter((title) => title.kind !== 'front').map((title) => title.name), ...projects.map((project) => project.title)];
  // Before anything is emptied, so that a missing translation leaves the last build as it was.
  const translated = translations((lang) => {
    const page = lang === 'en' ? html : render(lang);
    // games. serves its page at / and at /home/, and the site tool publishes only what stands under home/.
    return own ? { 'index.html': page, '404.html': notFound } : { 'index.html': page, 'home/index.html': page };
  }, keep);

  const folder = new URL(`public/${which}/`, base);
  rmSync(folder, { recursive: true, force: true });
  for (const part of ['assets/', 'dance/']) mkdirSync(new URL(under + part, folder), { recursive: true });
  writeFileSync(new URL(`${under}index.html`, folder), html);
  writeFileSync(new URL(`${under}front.js`, folder), script);
  for (const { code, file } of scenes) writeFileSync(new URL(`${under}assets/${file}`, folder), code);
  writeFileSync(new URL(`${under}logo.svg`, folder), logo);
  for (const name of DANCE) copyFileSync(from(`dance/${name}`), new URL(`${under}dance/${name}`, folder));
  // The 404 page names the site's fonts where the films page has them.
  if (notFound) writeFileSync(new URL('404.html', folder), notFound);
  if (own) {
    writeFileSync(new URL('robots.txt', folder), ownRobots(copy[which]));
    writeFileSync(new URL('sitemap.xml', folder), ownSitemap(copy[which]));
  }
  for (const [name, page] of translated) {
    const file = new URL(under + name, folder);
    mkdirSync(new URL('./', file), { recursive: true });
    writeFileSync(file, page);
  }
  if (which === 'games') {
    writeFileSync(new URL('index.html', folder), html);
    // The page's own font rules, whose files stand under /home/.
    const fonts = /\/\* generated:fonts \*\/[\s\S]*?\/\* \/generated:fonts \*\//.exec(html)[0];
    writeFileSync(new URL('stray.html', folder), strayPage(site.theme, fonts));
    writeFileSync(new URL('robots.txt', folder), ROBOTS);
  }
  for (const name of new Set([...site.fontFiles, ...files, visits, vitals])) {
    copyFileSync(new URL(`assets/${name}`, SITE_PUBLIC), new URL(`${under}assets/${name}`, folder));
  }
  for (const icon of ICONS) copyFileSync(new URL(icon, SITE_PUBLIC), new URL(icon, folder));
}

// The real path, or a run through a symbolic link would quietly build nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [which, ...options] = process.argv.slice(2);
  // A --copy without its name must not quietly build the live one.
  const name = options.length === 0 ? 'live' : options.length === 2 && options[0] === '--copy' ? options[1] : null;
  if (!Object.hasOwn(BUILDS, which) || !name) {
    console.error('usage: node fronts/build.mjs <store|games|films> [--copy local|test|live]');
    process.exit(2);
  }
  await build(which, copyOf(name));
  console.log(`fronts/public/${which}: built for the ${name} copy of accounts`);
}
