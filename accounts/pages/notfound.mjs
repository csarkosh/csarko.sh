/** notfound.mjs: what Hosting answers for an address that is not there. */

import { accountPage } from './shell.mjs';

export function notFoundPage({ copy, theme }) {
  return accountPage({
    title: 'Page not found',
    description: 'There is nothing at this address.',
    path: null,
    noindex: true,
    copy,
    theme,
    main: `<h1>Page not found</h1>
<p>There is nothing at this address.</p>
<a class="btn quiet" href="/">Your account</a>`,
  });
}
