/** notfound.mjs: what Hosting answers for an address that is not there. */

import { accountPage } from './shell.mjs';

export function notFoundPage({ copy, theme, scripts }) {
  return accountPage({
    title: 'Page not found',
    description: 'There is nothing at this address.',
    path: null,
    noindex: true,
    copy,
    theme,
    scripts,
    // Its way back to the account is a plain link.
    waits: false,
    main: `<h1>Page not found</h1>
<p>There is nothing at this address.</p>
<a class="btn quiet" href="/">Your account</a>`,
  });
}
