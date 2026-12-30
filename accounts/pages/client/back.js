/**
 * back.js: the way back to the game, on the pages somebody comes to from one. The page that a tab opens at says
 * here, as it loads, whether the tab is the game's own.
 */

import { at, copy, onPress, rest, say, slim } from './page.js';
import { playUrl } from './titles.js';

// A tab that shows its first page was opened for the account site. One that had a page before the first of these is
// the one the game was in, and has no tab to close. A new tab may carry over what another had noted, so a first page
// notes afresh.
const HERE = `${copy.prefix}here`;
let inPlace = false;
// A page of the window is in no tab of its own, and notes nothing of one.
if (!slim) try {
  const held = history.length > 1 ? sessionStorage.getItem(HERE) ?? '1' : '0';
  sessionStorage.setItem(HERE, held);
  inPlace = held === '1';
} catch {
  // Storage is refused: the button tries to close the tab.
}

/**
 * A button that closes the tab, to go back to the game in the one before it. Where the browser will not let it,
 * the place `back-says` says so, with a link to the game. In the game's own tab it goes back to the game.
 */
export function backToGame(button, title, chapter) {
  const url = playUrl(title, copy, chapter);
  at('play').href = url;
  onPress(button, async () => {
    if (inPlace) {
      location.assign(url);
      return;
    }
    say('back-says');
    window.close();
    await rest(1500);
    await say('back-says', 'close');
  });
}
