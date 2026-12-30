// Words of other languages are longer than English ones. Every state of every translated page, with its words
// made long, must still fit a screen of 320 px.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../../build.mjs';
import { copyOf } from '../../copies.mjs';
import { startLocal } from '../../dev.mjs';
import { freePort } from '../helpers.mjs';
import { launch } from './chrome.mjs';

const folder = mkdtempSync(path.join(tmpdir(), 'accounts-long-words-'));
let local;
let chrome;

before(async () => {
  await build(copyOf('local'), pathToFileURL(`${folder}/`));
  local = await startLocal({ port: await freePort(), folder });
  chrome = await launch();
});
after(async () => {
  await chrome?.close();
  await local?.close();
  rmSync(folder, { recursive: true, force: true });
});

// Runs in the page: shows everything, and makes each word half as long again. The words of the page's own part
// end in a word as long as German makes them.
function lengthen() {
  document.querySelectorAll('noscript').forEach((each) => each.remove());
  document.querySelectorAll('[hidden]').forEach((each) => { each.hidden = false; });
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walk.nextNode()) {
    if (walk.currentNode.data.trim() && !walk.currentNode.parentElement.closest('option, script, style, .number')) {
      texts.push(walk.currentNode);
    }
  }
  for (const node of texts) {
    node.data = node.data.replace(/\p{L}{4,}/gu, (word) => word + word.slice(0, Math.ceil(word.length / 2)));
    if (node.parentElement.closest('main button, main a, main label, main h1, main h2, main .row, main p')) {
      node.data += ' Rückerstattungsbestätigungsschreiben';
    }
  }
}

// Runs in the page: what is wider than the screen.
function wide() {
  const root = document.documentElement;
  const found = root.scrollWidth > root.clientWidth ? [`the page is ${root.scrollWidth} px wide`] : [];
  for (const element of document.querySelectorAll('body *:not(.skip-link)')) {
    const box = element.getBoundingClientRect();
    if (!element.checkVisibility({ visibilityProperty: true }) || !box.width) continue;
    const out = box.left < -0.5 || box.right > root.clientWidth + 0.5;
    const cut = element.matches('button, a.btn') && element.scrollWidth > element.clientWidth;
    if (out || cut) {
      found.push(`<${element.localName} id="${element.id}" class="${element.className}"> ${element.textContent.trim().slice(0, 30)}`);
    }
  }
  return found;
}

test('no page with long words is wider than 320 px', async () => {
  for (const pathname of ['/', '/signin', '/finish', '/bought', '/buy/sample', '/404']) {
    const tab = await chrome.open(`${local.origin}${pathname}`, { width: 320, scripts: false });
    await tab.eval(`(${lengthen})()`);
    assert.deepEqual(await tab.eval(`(${wide})()`), [], pathname);
    await tab.close();
  }
});
