import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANGUAGES, pickLanguage } from '../languages.mjs';

test('the languages, with what a page says of itself in each', () => {
  assert.deepEqual(LANGUAGES.map(({ code, html, og }) => `${code} ${html} ${og}`), [
    'en en en_US', 'de de de_DE', 'es es es_ES', 'fr fr fr_FR', 'ja ja ja_JP', 'ko ko ko_KR', 'ru ru ru_RU', 'zh zh-Hans zh_CN',
  ]);
});

test('the highest q wins, and the order of the header among equals', () => {
  assert.equal(pickLanguage('de,en;q=0.9'), 'de');
  assert.equal(pickLanguage('en, de'), 'en');
  assert.equal(pickLanguage('de, en'), 'de');
  assert.equal(pickLanguage('en;q=0.5, fr;q=0.8'), 'fr');
  assert.equal(pickLanguage('es;q=0.8, ru;q=0.8'), 'es');
});

test('regions and scripts are dropped, whatever the case', () => {
  assert.equal(pickLanguage('de-CH'), 'de');
  assert.equal(pickLanguage('ZH-hant-TW,en'), 'zh');
  assert.equal(pickLanguage('pt-BR, ja-JP;Q=0.4'), 'ja');
});

test('English when nothing fits, or there is no header', () => {
  for (const header of [undefined, '', '*', 'pt, it;q=0.9', 'de;q=0', 'de;q=x', ';;,,']) assert.equal(pickLanguage(header), 'en', String(header));
});
