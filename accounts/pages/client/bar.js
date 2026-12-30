/**
 * bar.js: the circle in the bar of an account page, for somebody who is signed in. It is all that a page which is
 * only read runs, so it needs nothing of a page but its bar and the copy that it is of.
 */

import { copyOf } from './copies.js';
import { draw, drawing, isSomebody, markIn } from './mark.js';

const box = document.getElementById('me');
const { hintCookie } = copyOf(document.querySelector('main').dataset.copy);
let letter = null; // of the circle that is drawn

/** Draws the circle by the cookie. Where nobody is signed in any more it fades out with its letter still in it. */
export function showMark() {
  // A page of the window has no bar.
  if (!box) return;
  const mark = markIn(document.cookie, hintCookie);
  const on = isSomebody(mark);
  if (on && mark.letter !== letter) {
    letter = mark.letter;
    draw(box, drawing(letter));
  }
  box.classList.toggle('on', on);
}

addEventListener('focus', showMark);
document.addEventListener('visibilitychange', showMark);
showMark();
