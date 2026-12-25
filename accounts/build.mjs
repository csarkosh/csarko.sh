/**
 * build.mjs: writes the pages of the account sites into accounts/public/<copy>, which git ignores.
 *
 *   node accounts/build.mjs [local|test|live]     without a name, all three
 */

import { realpathSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { COPIES, copyOf } from './copies.mjs';

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="robots" content="noindex">
<title>csarko.sh accounts</title>
</head>
<body>
<h1>csarko.sh accounts</h1>
<p>One account for the games and films of csarko.sh.</p>
</body>
</html>
`;

// The page for the first tries on phones, at each address a try can land on, and what it loads.
const TRY_FILES = [
  ['try/index.html', 'try/index.html'],
  ['try/index.html', 'finish/index.html'],
  ['try/index.html', 'signin/index.html'],
  ['try/try.js', 'try/try.js'],
  ['copies.mjs', 'try/copies.js'],
  ['countries.mjs', 'try/countries.js'],
];

/** Empties the copy's folder and writes its pages. */
export async function build(copy) {
  const folder = new URL(`./public/${copyOf(copy.name).name}/`, import.meta.url);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await writeFile(new URL('index.html', folder), PAGE);
  if (copy.name === 'live') return;
  for (const [from, to] of TRY_FILES) {
    await mkdir(new URL('./', new URL(to, folder)), { recursive: true });
    await copyFile(new URL(from, import.meta.url), new URL(to, folder));
  }
}

// The real path, or a run through a symbolic link would quietly build nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const named = process.argv.slice(2);
  for (const name of named.length ? named : Object.keys(COPIES)) await build(copyOf(name));
}
