// Puts together one module script per place, from the modules here: `node look/build.mjs city` prints it.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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

// All modules end up in one scope, so their imports and exports go, with the comments.
const plain = (source) => source
  .replace(/^import\s[^;]*;\n/gm, '')
  .replace(/^export /gm, '')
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

export function sceneScript(place) {
  if (!PLACES.includes(place)) throw new Error(`no such place: ${place}`);
  const modules = ['seasons.js', 'draw.js', 'life.js', `places/${place}.js`, 'hats.js', 'scene.js'];
  const source = modules.map((name) => readFileSync(new URL(name, import.meta.url), 'utf8')).join('');
  return `${squeeze(shake(`${plain(source)}mount(PLACE, '${place}');\n`)).trim()}\n`;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(sceneScript(process.argv[2]));
}
