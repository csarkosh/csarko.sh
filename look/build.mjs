// Puts together one module script per place, from the modules here: `node look/build.mjs city` prints it. The days
// that have a file of their own (days/) become one small module each, which a place's script fetches on that day:
// `node look/build.mjs days` prints them all, as JSON of name and script. With them are the days' banners, hi-<day>.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GREETINGS } from './greetings.js';

export const PLACES = ['city', 'harbor', 'drivein', 'cabin'];

// The sky's stops stand as low as the drawn sky has them, or lower: before the script and without it, words keep
// their contrast.
export const SCENE_CSS = `.scene { position: absolute; inset: 0; overflow: hidden; z-index: 0; pointer-events: none; background: linear-gradient(var(--sky-1), var(--sky-2) 63%, var(--sky-3) 79%, var(--bg)); }
.scene canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity var(--md-duration-medium2) var(--md-easing-standard); }
.scene.on canvas { opacity: 1; }
.logo { position: relative; }
.hat { position: absolute; left: 50%; bottom: 74%; width: 31px; height: 24px; transform: translateX(-44%) rotate(8deg); overflow: visible; pointer-events: none; }
@media print { .scene { display: none; } }
`;

// The script is made small without a dependency, on what these modules keep to: comments stand on lines of their
// own, every statement ends with its semicolon, no string runs over more than one line, there is no regular
// expression, and a function at the top level closes with a brace at the start of a line.
const TOKEN = /'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|[\w$]+(?:\.\d+)?|\s+|./g;
const WORD = /[\w$]/;

// As the source writes strings, which the squeezing keeps to.
const list = (pairs) => `[${pairs.map((pair) => `[${pair.map((text) => `'${text.replace(/['\\]/g, '\\$&')}'`).join(', ')}]`).join(', ')}]`;

// All modules end up in one scope, so their imports and exports go, with the comments.
const plain = (source) => source
  .replace(/^import\s[^;]*;\n/gm, '')
  .replace(/^export \{.*\n/gm, '')
  .replace(/^export (?!default)/gm, '')
  .replace(/^\s*(\/\/.*|\/\*\*.*\*\/)\n/gm, '');

// A place does not carry what only other places call.
function shake(code) {
  for (const [whole, name] of code.matchAll(/^function (\w+)\(.*?^}\n/gms)) {
    if (code.split(new RegExp(`\\b${name}\\b`)).length === 2) return shake(code.replace(whole, ''));
  }
  return code;
}

// Drops the space that no reading needs, and says `const` once where declarations follow one another. A line break
// stays wherever it may end a statement.
function squeeze(code) {
  const tokens = code.match(TOKEN);
  let out = '';
  // At each depth of brackets, whether the statement in hand declares constants, and whether one just ended.
  const constants = [];
  let depth = 0;
  let ended = false;
  tokens.forEach((token, i) => {
    if (token.trim()) {
      const joins = ended && token === 'const';
      ended = false;
      if (token === 'const') constants[depth] = true;
      else if ('{(['.includes(token)) constants[++depth] = false;
      else if ('})]'.includes(token)) depth--;
      else if (token === ';') [ended, constants[depth]] = [constants[depth], false];
      if (joins) out = `${out.slice(0, -1)},`;
      else out += token.startsWith('0.') ? token.slice(1) : token;
      return;
    }
    const before = out.slice(-1);
    const after = tokens[i + 1]?.[0] ?? '';
    const line = token.includes('\n');
    if (WORD.test(before) && WORD.test(after)) out += line ? '\n' : ' ';
    else if (before === after && '+-'.includes(before)) out += ' ';
    else if (line && !'{([,;:?=&|'.includes(before) && !'}]).,?:=&|'.includes(after)) out += '\n';
  });
  return out;
}

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
// What kit.js hands to the days.
const KIT = [...read('kit.js').matchAll(/^export (?:\{ (.*) \} from|const (\w+)|function (\w+))/gm)].flatMap(([, list, ...one]) => list?.split(', ') ?? one.filter(Boolean));

// [date, name] of the games and films in docs/, by the day they came out, from the year that began to celebrate them.
export function releases() {
  return ['films', 'games'].flatMap((kind) => {
    const folder = new URL(`../docs/${kind}/`, import.meta.url);
    return readdirSync(folder).filter((name) => name.endsWith('.md')).flatMap((name) => {
      const text = readFileSync(new URL(name, folder), 'utf8');
      const date = /^released: (\S+)$/m.exec(text)?.[1];
      const title = /^# (.+)$/m.exec(text)?.[1];
      return date >= '2027' && title ? [[date, title]] : [];
    });
  }).sort();
}

/** The days' own scripts by the name they are served under, beside the scenes'. One hash stands for them all. */
export function dayScripts() {
  const made = readdirSync(new URL('days/', import.meta.url)).filter((name) => name.endsWith('.js')).sort().map((name) => {
    const source = plain(read(`days/${name}`)).replace(/^export default /m, 'return ');
    return [name.slice(0, -3), `export default({${KIT}})=>{${squeeze(shake(source)).trim()}};\n`];
  });
  const banner = squeeze(plain(read('banner.js')).replace(/^export default .*\n/m, '')).trim();
  for (const [day, greeting] of Object.entries(GREETINGS)) made.push([`hi-${day}`, `${banner}\nexport default make(${JSON.stringify(greeting)});\n`]);
  made.sort(([a], [b]) => (a < b ? -1 : 1));
  const hash = createHash('sha256').update(JSON.stringify(made)).digest('hex').slice(0, 8);
  return new Map(made.map(([name, code]) => [`day-${name}.${hash}.js`, code]));
}

export function sceneScript(place) {
  if (!PLACES.includes(place)) throw new Error(`no such place: ${place}`);
  const modules = ['seasons.js', 'draw.js', 'kit.js', 'life.js', `places/${place}.js`, 'hats.js', 'scene.js'];
  const hash = [...dayScripts().keys()][0].split('.')[1];
  const source = modules.map(read).join('')
    .replace('RELEASES = []', () => `RELEASES = ${list(releases())}`)
    .replace('`./days/${file}.js${again}`', `\`./day-\${file}.${hash}.js\${again}\``)
    .replace("import('./banner.js').then((made) => made.default(say))", `import(\`./day-hi-\${say}.${hash}.js\${again}\`).then((made) => made.default)`)
    .replace('made.default)', `made.default({ ${KIT.join(', ')} }))`);
  return `${squeeze(shake(`${plain(source)}mount(PLACE, '${place}');\n`)).trim()}\n`;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , what] = process.argv;
  process.stdout.write(what === 'days' ? JSON.stringify(Object.fromEntries(dayScripts())) : sceneScript(what));
}
