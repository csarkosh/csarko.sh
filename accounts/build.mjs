/**
 * build.mjs: writes the pages of the account sites into accounts/public/<copy>, which git ignores, and the script
 * that titles load, v1/account.js.
 *
 *   node accounts/build.mjs [local|test|live]     without a name, all three
 *
 * The words and the markup are in pages/, the legal texts in legal/, the scripts in pages/client/ and, for
 * titles, in script/. The colours, the fonts and the icons come from the site's own public/ folder, as it is committed.
 *
 * The pages are tested with `npm run test:pages`, and by the site-quality skill's `check.py --pages
 * accounts/public/<copy>`, which takes `--except try/index.html` for local and test.
 */

import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { siteHead } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { COPIES, copyOf } from './copies.mjs';
import { finishPage } from './pages/finish.mjs';
import { homePage } from './pages/home.mjs';
import { LEGAL, legalPages } from './pages/legal.mjs';
import { notFoundPage } from './pages/notfound.mjs';
import { withGoogle } from './pages/shell.mjs';
import { signinPage } from './pages/signin.mjs';

const from = (file) => new URL(file, import.meta.url);

const ICONS = ['favicon.ico', 'favicon.svg', 'favicon-96x96.png', 'apple-touch-icon.png'];
// What the service and the pages both go by. A browser gets them as modules beside the pages' own.
const LISTS = ['copies', 'titles', 'countries'];
// The page for the first tries on phones. It goes away when they are done.
const TRY_FILES = ['try/index.html', 'try/try.js'];

/** The code without the comments that have lines to themselves, which nobody's browser needs. */
export const withoutComments = (code) => code
  .replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\n/gm, '')
  .replace(/^[ \t]*\/\/.*\n/gm, '')
  .replace(/\n{2,}/g, '\n')
  .replace(/^\n/, '');

/** Each script by its name, as a browser gets it. */
async function clientFiles() {
  const own = (await readdir(from('pages/client/'))).filter((file) => file.endsWith('.js'));
  const files = [
    ...own.map((file) => [file, `pages/client/${file}`]),
    ...LISTS.map((name) => [`${name}.js`, `${name}.mjs`]),
  ];
  return new Map(await Promise.all(files.map(async ([name, source]) => (
    [name, withoutComments(await readFile(from(source), 'utf8'))]
  ))));
}

// The import that stands for the file whose code the script for titles takes into itself.
const MARK_IMPORT = /^import \{[^}]*\} from '\.\.\/pages\/client\/mark\.js';\n/m;
// Where that script holds what it needs to know of its copy.
const COPY_PLACE = '__COPY__';

// The script for titles has few bytes to spare, so it also loses the indentation, the spaces beside most signs, the
// ends of lines where a statement cannot end and the brackets round a lone parameter. Its styles lose the spaces beside
// braces and after colons and commas.
const tight = (css) => css.replace(/\s+/g, ' ').replace(/ ?([{};]) ?/g, '$1').replace(/([:,]) /g, '$1')
  .replace(/;\}/g, '}').replace(/ ([!+]) ?/g, '$1');
// A string, a template or a regular expression, which are left as they are. A `/` opens an expression only where a
// value may begin, after a sign or `return`; elsewhere it divides.
const LITERAL = new RegExp(`(${[
  /'(?:\\.|[^'\\\n])*'/, /"(?:\\.|[^"\\\n])*"/, /`(?:\\.|[^`\\])*`/,
  /(?<=(?:[(=,:[!&|?{};>+*%-]|\breturn)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+\//,
].map((each) => each.source).join('|')})`);

// What stands between the literals. No `+` or `-` is moved up to another, which would make one sign of the two.
function squeeze(between) {
  if (/\/[/*]/.test(between)) throw new Error('script/account.js has a comment after code, which the build keeps');
  return between
    .replace(/^[ \t]+/gm, '')
    .replace(/ *([{}()[\],;:?=<>!&|*%]) */g, '$1')
    .replace(/([{([,;=]|&&|\|\||=>)\n/g, '$1')
    .replace(/\n(?=[})\].?:]|&&|\|\||\+ )/g, '')
    .replace(/ *([+-]) (?![+-])/g, '$1')
    .replace(/;\}/g, '}')
    .replace(/,(?=[})\]])/g, '')
    // Not after a name, as of `async (a) =>`, which would become one word.
    .replace(/(?<![\w$])\((\w+)\)=>/g, '$1=>');
}

// The lines that export stay whole, for whoever reads what the file gives.
const small = (code) => withoutComments(code)
  .replace(/^const STYLE = `[^`]*`/m, tight)
  .split(/^(export .*)$/m)
  .map((part, i) => (i % 2 ? part : part.split(LITERAL).map((each, j) => (j % 2 ? each : squeeze(each))).join('')))
  .join('');

/** The script for titles as one file: `source` with the code of `marks` in the place of its import. */
export function accountScript(source, marks, { origin, hintCookie }) {
  const parts = source.split(COPY_PLACE);
  if (parts.length !== 2) throw new Error(`script/account.js needs its marked place, ${COPY_PLACE}, exactly once`);
  const script = parts.join(JSON.stringify({ origin, hintCookie }))
    .replace(MARK_IMPORT, () => marks.replace(/^export /gm, ''));
  if (/^\s*import\b/m.test(script)) throw new Error('script/account.js has an import that the build cannot take in');
  return small(script);
}

/** The addresses of a script and of all that it loads, itself first, so that a page can ask for them at once. */
function loadedBy(files, name) {
  const names = new Set([name]);
  for (const each of names) {
    if (!files.has(each)) throw new Error(`no script is called ${each}`);
    for (const [, file] of files.get(each).matchAll(/\bfrom '\.\/([^']+)'/g)) names.add(file);
  }
  return [...names].map((each) => `/client/${each}`);
}

// Named by their own bytes, because a browser may keep whatever is in /assets/ for a year.
async function googleLogos() {
  const logos = await Promise.all(['dark', 'light'].map(async (scheme) => {
    const bytes = await readFile(from(`pages/google/${scheme}.png`));
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
    return [scheme, { address: `/assets/google-${scheme}.${hash}.png`, bytes }];
  }));
  return Object.fromEntries(logos);
}

/** The Markdown of each legal page by its name. */
async function legalTexts() {
  const texts = LEGAL.map(async (name) => [name, await readFile(from(`legal/${name}.md`), 'utf8')]);
  return Object.fromEntries(await Promise.all(texts));
}

/** Empties the copy's folder and writes its pages. The folder is public/<copy> in `base`, a file: address. */
export async function build(copy, base = from('./')) {
  const folder = new URL(`public/${copyOf(copy.name).name}/`, base);
  /** Where a file of the copy goes, its folder made. */
  const place = async (file) => {
    const to = new URL(file, folder);
    await mkdir(new URL('./', to), { recursive: true });
    return to;
  };
  const write = async (file, content) => writeFile(await place(file), content);
  const copyTo = async (source, file) => copyFile(from(source), await place(file));

  const [index, client, logos, texts, titles, marks] = await Promise.all([
    readFile(from('../public/index.html'), 'utf8'), clientFiles(), googleLogos(), legalTexts(),
    readFile(from('script/account.js'), 'utf8'), readFile(from('pages/client/mark.js'), 'utf8'),
  ]);
  const script = accountScript(titles, marks, copy);
  const site = siteHead(index);
  const theme = withGoogle(site.theme, { dark: logos.dark.address, light: logos.light.address });
  // All that a page which is only read runs: it draws the circle in the bar.
  const bar = loadedBy(client, 'bar.js');
  const pages = {
    'index.html': homePage({ copy, theme, scripts: loadedBy(client, 'home.js') }),
    'signin/index.html': signinPage({ copy, theme, scripts: loadedBy(client, 'signin.js') }),
    'finish/index.html': finishPage({ copy, theme, scripts: loadedBy(client, 'finish.js') }),
    '404.html': notFoundPage({ copy, theme, scripts: bar }),
    ...Object.fromEntries(legalPages({ copy, theme, texts, scripts: bar })
      .map(({ name, html }) => [`${name}/index.html`, html])),
  };

  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  for (const [file, html] of Object.entries(pages)) await write(file, site.fill(html));
  for (const [name, code] of client) await write(`client/${name}`, code);
  await write('v1/account.js', script);
  for (const { address, bytes } of Object.values(logos)) await write(address.slice(1), bytes);
  for (const file of site.fontFiles) await copyTo(`../public/assets/${file}`, `assets/${file}`);
  for (const file of ICONS) await copyTo(`../public/${file}`, file);
  if (copy.name !== 'live') for (const file of TRY_FILES) await copyTo(file, file);
}

// The real path, or a run through a symbolic link would quietly build nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const named = process.argv.slice(2);
  for (const name of named.length ? named : Object.keys(COPIES)) await build(copyOf(name));
}
