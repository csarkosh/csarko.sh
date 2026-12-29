/**
 * tickets.mjs: the signed pass to a title's paid files, in the form CloudFront checks: a policy that
 * names the folder and when it ends, and our signature over it. It goes after a file's address as its query.
 */

import { createPrivateKey, sign } from 'node:crypto';

const DAY = 86_400_000;

// base64 with the three characters that CloudFront has a query carry in another form.
const OTHER = { '+': '-', '=': '_', '/': '~' };
const encoded = (bytes) => bytes.toString('base64').replace(/[+=/]/g, (character) => OTHER[character]);

/** `origin` is where the files are served, `keyId` CloudFront's name for the public half of `key`. */
export function createTickets({ origin, keyId, key, now }) {
  const signingKey = createPrivateKey(key);
  return {
    ticket(folder) {
      // The end of the next day, UTC, so that a day's tickets are the same letter for letter and a
      // browser's own cache keeps working.
      const ends = ((Math.floor(now() / DAY) + 2) * DAY) / 1000;
      const files = `${origin}/${folder}/`;
      const policy = Buffer.from(JSON.stringify({
        Statement: [{ Resource: `${files}*`, Condition: { DateLessThan: { 'AWS:EpochTime': ends } } }],
      }));
      const ticket = `Policy=${encoded(policy)}&Signature=${encoded(sign('sha256', policy, signingKey))}`
        + `&Key-Pair-Id=${keyId}&Hash-Algorithm=SHA256`;
      return { files, ticket, ends };
    },
  };
}
