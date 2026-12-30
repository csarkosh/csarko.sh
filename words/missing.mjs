#!/usr/bin/env node
/**
 * missing.mjs: what words/<code>.json lacks for some pages, or holds and they do not need.
 *
 *   node words/missing.mjs [--lang <code>] [--unused] <file.html ...>
 *
 * Prints JSON: { "<English>": "" } for what at least one language lacks, to fill in; with --unused, the
 * list of entries that none of the files needs. Titles of games, apps and films need no entry.
 */

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TITLES } from '../accounts/titles.mjs';
import { LANGUAGES } from './languages.mjs';
import { dataStringsOf, isKept, segmentsOf, wordsOf } from './translate.mjs';

/** The titles that stay as they are. The front pages' names, "Games" and "Films", are words. */
export function titlesToKeep() {
  const docs = ['games', 'films', 'apps'].flatMap((kind) => {
    const dir = new URL(`../docs/${kind}/`, import.meta.url);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((name) => name.endsWith('.md')).map((name) => (
      // A project's title is the "# " heading of its file.
      /^# (.+?)[ \t]*$/m.exec(readFileSync(new URL(name, dir), 'utf8'))?.[1]
    ));
  });
  return [...new Set([...TITLES.filter((title) => title.kind !== 'front').map((title) => title.name), ...docs.filter(Boolean)])];
}

export function missing(pages, codes, { keep = [], words = wordsOf } = {}) {
  const keys = [...new Set(pages.flatMap(segmentsOf))];
  const lacks = (key) => codes.some((code) => !(Object.hasOwn(words(code), key) && words(code)[key] !== ''));
  return Object.fromEntries(keys.filter((key) => !isKept(key, keep) && lacks(key)).map((key) => [key, '']));
}

export function unused(pages, codes, { words = wordsOf } = {}) {
  const needed = new Set(pages.flatMap((page) => [...segmentsOf(page), ...dataStringsOf(page)]));
  return [...new Set(codes.flatMap((code) => Object.keys(words(code))))].filter((key) => !needed.has(key));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = args.indexOf('--lang');
  const code = flag === -1 ? null : args.splice(flag, 2)[1] ?? '';
  const spare = args.includes('--unused');
  const names = args.filter((arg) => arg !== '--unused');
  const codes = LANGUAGES.map((language) => language.code).filter((one) => one !== 'en');
  if (!names.length || names.some((name) => name.startsWith('--')) || (code !== null && !codes.includes(code))) {
    console.error(`usage: node words/missing.mjs [--lang ${codes.join('|')}] [--unused] <file.html ...>`);
    process.exit(2);
  }
  const pages = names.map((name) => readFileSync(name, 'utf8'));
  const chosen = code === null ? codes : [code];
  const result = spare ? unused(pages, chosen) : missing(pages, chosen, { keep: titlesToKeep() });
  console.log(JSON.stringify(result, null, 2));
}
