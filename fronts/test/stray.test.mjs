// The page every unknown address on games.csarko.sh gets, and where it sends the visitor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { strayPage, strayTarget } from '../stray.mjs';

const at = (host, pathname, search = '') => strayTarget({ host, pathname, search });
// Day Hike's two addresses with an id: a hike's own, and the invitation to join someone on one.
const HIKE = '/game/3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const INVITE = '/party/3f2504e0-4f89-41d3-9a0c-0305e82c3301';

test('a path of the old address goes to Day Hike, with its query', () => {
  assert.equal(at('game.csarko.sh', '/party/x', '?a=1'), 'https://games.csarko.sh/dayhike/party/x?a=1');
});

test('an old address of a hike opens that hike', () => {
  assert.equal(at('games.csarko.sh', HIKE, '?cmd=x'), `https://games.csarko.sh/dayhike${HIKE}?cmd=x`);
});

// The old address is to redirect here with its path, so its invitations arrive on this host.
test('an old invitation still joins', () => {
  assert.equal(at('games.csarko.sh', INVITE, '?cmd=x'), `https://games.csarko.sh/dayhike${INVITE}?cmd=x`);
});

test('any other address nobody has leads to the front page, on this site only', () => {
  assert.equal(at('games.csarko.sh', '/nope'), 'https://games.csarko.sh/');
  assert.equal(at('games.csarko.sh', '//evil.example/x'), 'https://games.csarko.sh/');
});

test('the page is not for search engines, and has a plain link for people without scripts', () => {
  const html = strayPage('');
  assert.ok(html.includes('<meta name="robots" content="noindex" />'));
  assert.ok(html.includes('<meta http-equiv="refresh" content="0;url=https://games.csarko.sh/" />'));
  assert.ok(/<a href="https:\/\/games\.csarko\.sh\/">/.test(html));
});

// The function goes into the page as its own text, so it must need nothing from this module.
test('the script of the page sends the visitor where the function says', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(strayPage(''))[1];
  for (const [host, pathname, search] of [['game.csarko.sh', '/party/x', '?a=1'], ['games.csarko.sh', HIKE, ''], ['games.csarko.sh', INVITE, ''], ['games.csarko.sh', '/nope', '']]) {
    const went = [];
    runInNewContext(script, { location: { host, pathname, search, replace: (to) => went.push(to) } });
    assert.deepEqual(went, [at(host, pathname, search)], `${host}${pathname}`);
  }
});
