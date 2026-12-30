// The store page's two sections, games and films, under a bar that stays at the top of the window. The build puts
// this at the head of the page's script, so that what is first here runs before the visit counter reads the address.

// Hosting puts the query of an old address behind the fragment of the address it sends a visitor on to, as in
// /#games?ref=x. It goes back before the fragment.
const late = /^#(games|films)\?(.*)$/.exec(location.hash);
if (late) {
  const query = [location.search.slice(1), late[2]].filter(Boolean).join('&');
  history.replaceState(history.state, '', `${location.pathname}?${query}#${late[1]}`);
  document.getElementById(late[1]).scrollIntoView({ behavior: 'instant' });
}

const bar = document.querySelector('.app-bar');
const links = [...bar.querySelectorAll('ul a')];
const films = document.getElementById('films');
// The section a pressed link leads to, while the page scrolls to it, and how far off it still was.
let pressed = null;
let off = 0;
let idle = 0;

const mark = (id) => links.forEach((link) => {
  if (link.hash === `#${id}`) link.setAttribute('aria-current', 'true');
  else link.removeAttribute('aria-current');
});

// How far the page has yet to scroll to show `section` where its link puts it: below the style sheet's padding
// for a fragment, or as near to that as the page goes.
function away(section) {
  const root = document.documentElement;
  const to = section.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(root).scrollPaddingTop) || 0);
  return Math.abs(Math.max(0, Math.min(to, root.scrollHeight - innerHeight)) - scrollY);
}

// Films is the section on screen once its top is above 40 % of the window, or the page is at its end.
function look() {
  bar.classList.toggle('stuck', scrollY > 0);
  if (pressed) return;
  const end = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
  mark(end || films.getBoundingClientRect().top < innerHeight * 0.4 ? 'films' : 'games');
}

function release() {
  pressed = null;
  clearTimeout(idle);
  look();
}

// A pressed link is marked at once, and stays so until the page is there or the visitor scrolls elsewhere: what
// lies on the way is not marked in passing.
for (const link of links) {
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    pressed = document.querySelector(link.hash);
    off = away(pressed);
    mark(pressed.id);
    clearTimeout(idle);
    idle = setTimeout(release, 1000);
  });
}

addEventListener('scroll', () => {
  if (pressed) {
    const left = away(pressed);
    clearTimeout(idle);
    // There, or further off than before, which the scroll of a press never is.
    if (left < 2 || left > off + 2) pressed = null;
    else idle = setTimeout(release, 1000);
    off = left;
  }
  look();
}, { passive: true });
for (const type of ['wheel', 'touchstart']) addEventListener(type, release, { passive: true });
// A press tells of its own new address this way too: only another one, as Back gives, ends the press.
addEventListener('popstate', () => {
  if (location.hash !== `#${pressed?.id}`) release();
});
addEventListener('keydown', (event) => {
  if (/^(Arrow|Page|Home|End| )/.test(event.key)) release();
});
addEventListener('resize', look);
look();
