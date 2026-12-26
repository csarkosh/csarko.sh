/**
 * legal.mjs: /terms, /privacy and /refunds. Every page links to them. Until their texts are approved, each
 * says that it is being written, and a search engine is told to leave it out.
 */

import { accountPage } from './shell.mjs';

const PAGES = { terms: 'Terms', privacy: 'Privacy', refunds: 'Refunds' };

const SUPPORT = `<h2 id="support">Support</h2>
<p><a href="mailto:support@csarko.sh">support@csarko.sh</a></p>`;

/** A page for each name, as { name, html }. */
export function legalPages({ copy, theme }) {
  return Object.entries(PAGES).map(([name, title]) => ({
    name,
    html: accountPage({
      title,
      description: `${title} of the csarko.sh account, its games and its films.`,
      path: `/${name}`,
      noindex: true,
      copy,
      theme,
      main: `<h1>${title}</h1>
<p>This page is still being written.</p>${name === 'terms' ? `\n${SUPPORT}` : ''}`,
    }),
  }));
}
