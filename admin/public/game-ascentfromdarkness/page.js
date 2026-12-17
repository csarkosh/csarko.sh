import { accountMenu, requireSession } from '/auth.js';
import { el, errorLine, table, tile } from '/charts.js';
import { RANGES, loadApps, preview, readParam, readRange, source, writeParam, writeRange } from '/data.js';

const grid = document.getElementById('cards');
const account = document.getElementById('account');
const data = source();
let days = readRange();
let who = readParam('who') === 'you' ? 'you' : 'players';
let generation = 0;
let rows = [];

function render() {
  const events = rows.filter(r => r.who === who);
  const count = (name, detail) => Number(events.find(r => r.event_name === name && (!detail || r.detail === detail))?.sessions ?? 0);
  const card = (heading, note, body) => el('section', { class: 'card' },
    el('h2', {}, heading), el('p', { class: 'sub' }, note), body);
  const columns = [{ key: 'event_name', label: 'Event' }, { key: 'detail', label: 'Detail' },
    { key: 'sessions', label: 'Sessions', num: true }, { key: 'occurrences', label: 'Events', num: true }];
  const group = (title, note, list) => card(title, note, table(columns, list));
  const lights = new Set(events.filter(r => ['checkpoint', 'respawn'].includes(r.event_name) && r.detail != null)
    .map(r => String(r.detail)));
  if (count('way')) lights.add('0');
  const stops = [...lights].sort((a, b) => Number(a) - Number(b)).map(light => ({
    light: light === '0' ? 'Dock' : 'Light ' + light,
    sessions: light === '0' ? count('way') : count('checkpoint', light),
    retries: Number(events.find(r => r.event_name === 'respawn' && r.detail === light)?.occurrences ?? 0),
  }));
  grid.replaceChildren(
    card('The walk home', 'Each session counts once per milestone, even after a retry.',
      el('div', { class: 'tiles' }, tile('Visited', count('page')), tile('Started', count('match_start')),
        tile('At the door', count('phase', 'door')), tile('Home', count('win')))),
    card('Safe lights', 'Sessions that reached each light and the number of times players respawned there.',
      table([{ key: 'light', label: 'Light' }, { key: 'sessions', label: 'Sessions', num: true },
        { key: 'retries', label: 'Respawns', num: true }],
        stops)),
    group('Encounters', 'Stages and causes of death. One session can include several deaths.',
      events.filter(r => ['phase', 'death'].includes(r.event_name))),
    group('Co-op', 'Invites, connections and departures on each device.',
      events.filter(r => /^(invite|join|lobby|continue_offline)/.test(r.event_name))),
    group('All events', 'Every event type recorded in the selected sessions, including loading, movement and errors.', events));
}

async function load() {
  const current = ++generation;
  rows = [];
  grid.replaceChildren(el('p', { class: 'note' }, 'Loading sessions…'));
  try {
    const app = (await loadApps()).find(a => a.slug === 'game-ascentfromdarkness');
    const result = await data.query(app, 'progress', days);
    if (current !== generation) return;
    rows = result.rows;
    render();
  } catch (error) {
    if (current === generation) grid.replaceChildren(errorLine('Could not load sessions.', error.message));
  }
}

function buttons(id, choices, selected, change) {
  const buttons = choices.map(([value, label]) => {
    const button = el('button', { type: 'button', 'aria-pressed': String(selected === value) }, label);
    button.onclick = () => {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b === button));
      change(value);
    };
    return button;
  });
  document.getElementById(id).append(...buttons);
}

function start(user) {
  accountMenu(account, preview ? { preview: true } : { account: user });
  buttons('range', RANGES.map(r => [r.days, r.label]), days, value => {
    days = value;
    writeRange(days);
    load();
  });
  buttons('who', [['players', 'Players'], ['you', 'You']], who, value => {
    who = value;
    writeParam('who', who === 'players' ? null : who);
    if (rows.length) render();
  });
  document.getElementById('who-note').textContent = 'Owner play is separate. Automation, previews and marked testers are excluded.';
  load();
}
if (preview) start();
else requireSession(document.getElementById('top'), start);
