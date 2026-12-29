#!/usr/bin/env node
// build_docs.mjs — build csarko.sh's docs pages from docs/published/*.md, and /projects from
// docs/games/*.md, docs/apps/*.md and docs/films/*.md.
//
//   node build_docs.mjs              write into public/ (generate-assets.sh runs this first)
//   node build_docs.mjs --out <dir>  write the same files under <dir> and leave the repo alone (check.py uses this)
//
// Writes public/research/<slug>.html, public/research/index.html, public/projects/index.html,
// public/logo.svg and public/sitemap.xml; public/index.html is only read, for its theme
// tokens. Doc pages carry empty generated:head,
// generated:fonts and generated:analytics markers, which build_assets.py fills next.
// The logic lives in docs_lib.mjs; this file only reads and writes.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS_DIR, buildSite, DocError, DOCS_DIR, logoSvg, PROJECTS_DIR } from './docs_lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const PUBLIC = join(ROOT, 'public');
const CONTENT = join(ROOT, 'docs/published');
const GAMES = join(ROOT, 'docs/games');
const FILMS = join(ROOT, 'docs/films');
const APPS = join(ROOT, `docs/${APPS_DIR}`);
// A doc's figures: .agents/skills/site-quality/assets/research/<slug>/<name>.{png,svg}.
const FIGURES = join(ROOT, '.agents/skills/site-quality/assets/research');

const args = process.argv.slice(2);
if (!(args.length === 0 || (args.length === 2 && args[0] === '--out'))) {
  console.error('usage: build_docs.mjs [--out <dir>]');
  process.exit(2);
}
const out = args.length ? resolve(args[1]) : PUBLIC;

const read = (dir) => (existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort()
    .map((f) => ({ name: f, text: readFileSync(join(dir, f), 'utf8') }))
  : []);

// A figure's pixel size, which its <img> carries so the page does not shift as it loads: a PNG's
// from its IHDR chunk, an SVG's from its width and height attributes or else its viewBox.
function figureSize(path) {
  const data = readFileSync(path);
  if (path.endsWith('.png')) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  const svg = /<svg\b[^>]*>/.exec(data.toString('utf8'))?.[0] ?? '';
  const attr = (name) => Number(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`).exec(svg)?.[1]);
  const box = /viewBox="[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)"/.exec(svg);
  const width = attr('width') || Number(box?.[1]);
  const height = attr('height') || Number(box?.[2]);
  if (!width || !height) throw new DocError(`${path}: an SVG figure needs width and height, or a viewBox`);
  return { width: Math.round(width), height: Math.round(height) };
}

const figures = new Map();
if (existsSync(FIGURES)) {
  for (const slug of readdirSync(FIGURES).sort()) {
    const dir = join(FIGURES, slug);
    const files = readdirSync(dir).filter((f) => /\.(png|svg)$/.test(f)).sort();
    figures.set(slug, new Map(files.map((f) => [f, figureSize(join(dir, f))])));
  }
}

const sources = read(CONTENT);
const gameSources = read(GAMES);
const filmSources = read(FILMS);
// An app's optional `<slug>.install.md` is its page's install block (apps/build.mjs), not an app.
const appSources = read(APPS).filter((s) => !s.name.endsWith('.install.md'));

let files;
try {
  files = buildSite({ sources, gameSources, filmSources, appSources, figures, indexHtml: readFileSync(join(PUBLIC, 'index.html'), 'utf8') });
  files.set('logo.svg', logoSvg(readFileSync(join(ROOT, '.agents/skills/site-quality/assets/favicon.svg'), 'utf8')));
} catch (e) {
  if (!(e instanceof DocError)) throw e;
  console.error(`error: ${e.message}`);
  process.exit(1);
}

for (const [rel, content] of files) {
  mkdirSync(dirname(join(out, rel)), { recursive: true });
  writeFileSync(join(out, rel), content);
}

if (out === PUBLIC) {
  // games/, film/ and apps/ are the old list pages (until 2026-10-26), now folded into projects/.
  for (const dir of [DOCS_DIR, PROJECTS_DIR, 'games', 'film', 'apps']) {
    const built = join(PUBLIC, dir);
    if (!existsSync(built)) continue;
    for (const f of readdirSync(built)) {
      if (f.endsWith('.html') && !files.has(`${dir}/${f}`)) {
        rmSync(join(built, f));
        console.log(`removed public/${dir}/${f}`);
      }
    }
    if (!readdirSync(built).length) rmSync(built, { recursive: true });
  }
}

const pages = [...files.keys()].filter((k) => k.startsWith(`${DOCS_DIR}/`) && k.endsWith(".html") && k !== `${DOCS_DIR}/index.html`).length;
const where = out === PUBLIC ? 'public/' : out;
const extra = files.has(`${PROJECTS_DIR}/index.html`)
  ? [`${gameSources.length + appSources.length + filmSources.length} project(s)`]
  : [];
console.log(`docs: ${pages} page(s)${extra.length ? ` + ${extra.join(' + ')}` : ''} → ${where}`);
