/**
 * build.mjs: writes the pages of the account sites into accounts/public/<copy>, which git ignores, and the script
 * that titles load, v1/account.js.
 *
 *   node accounts/build.mjs [local|test|live]     without a name, all three
 *
 * The words and the markup are in pages/, the legal texts in legal/, the scripts in pages/client/ and, for
 * titles, in script/. The colours, the fonts and the icons come from the site's own public/ folder, as it is committed,
 * and the landscape behind /signin from look/.
 *
 * The pages are tested with `npm run test:pages`, and by the site-quality skill's `check.py --pages
 * accounts/public/<copy>`.
 */

import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { logoSvg, siteHead } from '../.agents/skills/site-quality/scripts/docs_lib.mjs';
import { sceneScript } from '../look/build.mjs';
import { COPIES, copyOf } from './copies.mjs';
import { US_ZONES } from './countries.mjs';
import { boughtPage } from './pages/bought.mjs';
import { buyPage } from './pages/buy.mjs';
import { finishPage } from './pages/finish.mjs';
import { homePage } from './pages/home.mjs';
import { LEGAL, legalPages } from './pages/legal.mjs';
import { notFoundPage } from './pages/notfound.mjs';
import { wasSold, withGoogle } from './pages/shell.mjs';
import { signinPage } from './pages/signin.mjs';
import { TITLES } from './titles.mjs';

const from = (file) => new URL(file, import.meta.url);

const ICONS = ['favicon.ico', 'favicon.svg', 'favicon-96x96.png', 'apple-touch-icon.png'];
// What the service and the pages both go by. A browser gets them as modules beside the pages' own.
const LISTS = ['copies.mjs', 'titles.mjs', 'countries.mjs', 'place.js'];
// The page for the first tries on phones. It goes away when they are done.
const TRY_FILES = ['try/index.html', 'try/try.js'];

/** The code without the comments that have lines to themselves, which nobody's browser needs. */
export const withoutComments = (code) => code
  .replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\n/gm, '')
  .replace(/^[ \t]*\/\/.*\n/gm, '')
  .replace(/\n{2,}/g, '\n')
  .replace(/^\n/, '')
  // Indentation too, but for what stands in a string or a template.
  .split(LITERAL)
  .map((part, i) => (i % 2 ? part : part.replace(/(?<=\n)[ \t]+/g, '')))
  .join('');

/** Each script by its name, as a browser gets it. */
async function clientFiles() {
  const own = (await readdir(from('pages/client/'))).filter((file) => file.endsWith('.js'));
  const files = [
    ...own.map((file) => [file, `pages/client/${file}`]),
    ...LISTS.map((source) => [source.replace('.mjs', '.js'), source]),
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

// Last, the script's own names get short ones: what it declares, and nothing else, so that what the browser gives it
// keeps its name. Properties, the keys and methods of objects and the names of the exports stay as they are.
const TOKEN = new RegExp([
  LITERAL.source.slice(1, -1), /[A-Za-z_$][\w$]*/.source, /\d[\w.]*/.source,
  /\.\.\.|\?\.|=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\+=|-=|\n|[^\s]|[ \t]+/.source,
].join('|'), 'g');
const NAME = /^[A-Za-z_$]/;
const CLOSES = { '}': '{', ')': '(', ']': '[' };
// What a `{` comes after when it opens an object or a pattern, and not a block.
const BEFORE_OBJECT = new Set(['=', '(', ',', ':', '[', 'return', 'throw', 'const', 'let', '?', '&&', '||', '??', '...']);
const RESERVED = ['do', 'if', 'in', 'of'];
// The words that may stand in a default value: they are no names.
const WORDS = ['false', 'null', 'true', 'undefined'];
// A shape whose names cannot be told apart stops the build, as other code would come out of it without a word.
const unread = (what) => new Error(`script/account.js has ${what}, which the build cannot read`);

const tokensOf = (code) => (code.match(TOKEN) ?? []).flatMap((token) => {
  if (token[0] !== '`' || !token.includes('${')) return [token];
  // A template is cut where it holds code.
  return token.split(/\$\{([^{}]*)\}/).flatMap((part, i) => {
    if (i % 2) return ['${', ...tokensOf(part), '}'];
    if (part.includes('${')) throw new Error('script/account.js has braces in a template, which the build cannot read');
    return [part];
  });
});

export function shortNames(code) {
  const all = tokensOf(code);
  // Where the tokens that are not blank stand.
  const at = all.flatMap((token, i) => (token.trim() ? [i] : []));
  const token = (n) => all[at[n]] ?? '';
  const open = [];
  const pairs = new Map();
  const inside = at.map((_, n) => {
    const here = token(n);
    const around = open.at(-1);
    if (here === '{' || here === '${' || here === '(' || here === '[') {
      const object = here === '{' && (BEFORE_OBJECT.has(token(n - 1)));
      open.push({ sign: here === '${' ? '{' : here, object, from: n });
    } else if (CLOSES[here]) {
      pairs.set(open.pop().from, n);
    }
    return around;
  });

  const declared = new Set();
  const exported = new Set();
  const bind = (from, to) => {
    for (let n = from; n <= to; n += 1) {
      if (NAME.test(token(n)) && token(n + 1) !== ':') declared.add(token(n));
      if (token(n) !== '=') continue;
      for (const around = inside[n]; n < to && !(token(n + 1) === ',' && inside[n + 1] === around); n += 1) {
        if (NAME.test(token(n + 1)) && !WORDS.includes(token(n + 1))) throw unread('a name in a default value');
      }
    }
  };
  for (let n = 0; n < at.length; n += 1) {
    const here = token(n);
    // `{ class: ... }` is a key; `{ get(...) }` is a method and `{ get, set }` are shorthands.
    if (here === 'class' && token(n + 1) !== ':' && token(n - 1) !== '.') throw unread('a class');
    if (inside[n]?.object) {
      if ((here === 'get' || here === 'set') && ['{', ','].includes(token(n - 1))
        && ![':', '(', ',', '}', '='].includes(token(n + 1))) throw unread('a getter or a setter');
      if (here === '=' && NAME.test(token(n - 1))) throw unread('a default in the pattern of an object');
    }
    if (here === 'function' && NAME.test(token(n + 1))) {
      (token(n - 1) === 'export' || token(n - 2) === 'export' ? exported : declared).add(token(n + 1));
    } else if (here === 'const' || here === 'let') {
      // Each name that the statement declares, up to its end.
      const around = inside[n];
      for (let m = n + 1; m < at.length && inside[m] === around; m += 1) {
        if (m === n + 1 || token(m - 1) === ',') {
          if (pairs.has(m)) bind(m + 1, pairs.get(m) - 1);
          else if (NAME.test(token(m))) declared.add(token(m));
        }
        if (token(m) === ';' || all[at[m] + 1] === '\n') break;
        if (pairs.has(m)) m = pairs.get(m);
      }
    } else if (here === '(' && !['if', 'for', 'while', 'switch'].includes(token(n - 1))) {
      const end = pairs.get(n);
      if (token(end + 1) === '=>' || token(end + 1) === '{') bind(n + 1, end - 1);
    } else if (NAME.test(here) && token(n + 1) === '=>') {
      declared.add(here);
    }
  }
  for (const name of [...exported, 'async']) declared.delete(name);

  const times = new Map();
  const uses = [];
  for (let n = 0; n < at.length; n += 1) {
    const name = token(n);
    if (!declared.has(name) || token(n - 1) === '.' || token(n - 1) === '?.') continue;
    let shorthand = false;
    const first = token(n - 1) === '{' || token(n - 1) === ',' || token(n - 1) === 'async';
    if (inside[n]?.object && first) {
      // A key or a method keeps its name; a shorthand is written out.
      if (token(n + 1) === ':' || token(n + 1) === '(') continue;
      shorthand = token(n + 1) === ',' || token(n + 1) === '}';
    }
    times.set(name, (times.get(name) ?? 0) + 1);
    uses.push({ n, name, shorthand });
  }

  const taken = new Set([...all.filter((each) => NAME.test(each)), ...RESERVED]);
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const spare = [...letters, ...[...letters].flatMap((a) => [...letters].map((b) => a + b))]
    .filter((each) => !taken.has(each));
  const names = new Map([...times].sort((a, b) => b[1] - a[1]).map(([name], i) => [name, spare[i]]));
  for (const { n, name, shorthand } of uses) {
    all[at[n]] = shorthand ? `${name}:${names.get(name)}` : names.get(name);
  }
  // One `const` for those that follow each other.
  const stated = [];
  for (let n = 0; n < at.length; n += 1) {
    const around = inside[n];
    if (token(n) === 'const' && token(n - 1) === ';' && stated[around?.from ?? -1] === 'const') {
      all[at[n - 1]] = ',';
      all[at[n]] = '';
      all[at[n] + 1] = '';
    } else if (!stated[around?.from ?? -1] || [';', '}', '{'].includes(token(n - 1))) {
      stated[around?.from ?? -1] = token(n);
    }
  }
  return all.join('');
}

// The lines that export keep their names, for whoever reads what the file gives.
const small = (code) => shortNames(withoutComments(code)
  .replace(/^const STYLE = `[^`]*`/m, tight)
  .split(/^(export .*)$/m)
  .map((part, i) => (i % 2 ? part : part.split(LITERAL).map((each, j) => (j % 2 ? each : squeeze(each))).join('')))
  .join(''));

// What the script for titles holds instead of the lists: what each title of the copy costs, and the zones of the
// US as one line, which `price` needs.
function tableOf({ name, origin, hintCookie, prefix }) {
  const cents = Object.fromEntries(TITLES.filter((title) => title.copies.includes(name) && title.cents !== null)
    .map((title) => [title.id, title.cents]));
  // Every zone of these states is of the US, so the script holds the state alone.
  const zones = [...new Set([...US_ZONES].map((zone) => zone.replace('America/', '').replace(/(?<=Indiana|Kentucky|North_Dakota)\/.*/, '')))]
    .join(' ');
  return { origin, hintCookie, prefix, cents, zones };
}

/** The script for titles as one file: `source` with the code of `marks` in the place of its import. */
export function accountScript(source, marks, copy) {
  const parts = source.split(COPY_PLACE);
  if (parts.length !== 2) throw new Error(`script/account.js needs its marked place, ${COPY_PLACE}, exactly once`);
  // Its own keys need no quotes. Those of `cents` are ids, which may need them.
  const table = JSON.stringify(tableOf(copy)).replace(/"(origin|hintCookie|prefix|cents|zones)":/g, '$1:');
  const script = parts.join(table)
    .replace(MARK_IMPORT, () => marks.replace(/^export /gm, ''));
  if (/^\s*import\b/m.test(script)) throw new Error('script/account.js has an import that the build cannot take in');
  return small(script);
}

/** The addresses of a script and of all that it loads, itself first, so that a page can ask for them at once. */
function loadedBy(files, name) {
  const names = new Set([name]);
  for (const each of names) {
    if (!files.has(each)) throw new Error(`no script is called ${each}`);
    for (const [, file] of files.get(each).matchAll(/(?:\bfrom|^import) '\.\/([^']+)'/gm)) names.add(file);
  }
  return [...names].map((each) => `/client/${each}`);
}

// Named by their own bytes, because a browser may keep whatever is in /assets/ for a year.
const hashed = (name, type, bytes) => (
  `/assets/${name}.${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.${type}`
);

async function googleLogos() {
  const logos = await Promise.all(['dark', 'light'].map(async (scheme) => {
    const bytes = await readFile(from(`pages/google/${scheme}.png`));
    return [scheme, { address: hashed(`google-${scheme}`, 'png', bytes), bytes }];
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

  const [index, favicon, client, logos, texts, titles, marks] = await Promise.all([
    readFile(from('../public/index.html'), 'utf8'), readFile(from('../public/favicon.svg'), 'utf8'), clientFiles(),
    googleLogos(), legalTexts(), readFile(from('script/account.js'), 'utf8'),
    readFile(from('pages/client/mark.js'), 'utf8'),
  ]);
  const cabin = sceneScript('cabin');
  const scene = hashed('scene-cabin', 'js', cabin);
  const script = accountScript(titles, marks, copy);
  const site = siteHead(index);
  const theme = withGoogle(site.theme, { dark: logos.dark.address, light: logos.light.address });
  // All that a page which is only read runs: it draws the circle in the bar.
  const bar = loadedBy(client, 'bar.js');
  const pages = {
    'index.html': homePage({ copy, theme, scripts: loadedBy(client, 'home.js') }),
    'signin/index.html': signinPage({ copy, theme, scripts: loadedBy(client, 'signin.js'), scene }),
    'finish/index.html': finishPage({ copy, theme, scripts: loadedBy(client, 'finish.js') }),
    'bought/index.html': boughtPage({ copy, theme, scripts: loadedBy(client, 'bought.js') }),
    ...Object.fromEntries(TITLES.filter((title) => title.copies.includes(copy.name) && wasSold(title, copy))
      .map((title) => [`buy/${title.id}/index.html`,
        buyPage({ copy, theme, scripts: loadedBy(client, 'buy.js'), title })])),
    '404.html': notFoundPage({ copy, theme, scripts: bar }),
    ...Object.fromEntries(legalPages({ copy, theme, texts, scripts: bar })
      .map(({ name, html }) => [`${name}/index.html`, html])),
  };

  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  // The styles go without their comments and indentation, which only weigh on a page.
  const flush = (html) => html.replace(/<style>[\s\S]*?<\/style>/g, (css) => (
    css.replace(/\/\*[\s\S]*?\*\/\n?/g, '').replace(/\n[ \t]+/g, '\n')
  ));
  for (const [file, html] of Object.entries(pages)) await write(file, flush(site.fill(html)));
  for (const [name, code] of client) await write(`client/${name}`, code);
  await write('v1/account.js', script);
  await write(scene.slice(1), cabin);
  await write('logo.svg', logoSvg(favicon));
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
