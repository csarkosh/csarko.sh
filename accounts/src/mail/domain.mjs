/**
 * domain.mjs: asks the name servers whether a domain takes mail, so that a mistyped one is caught before
 * anything is paid. Only a clear no counts: where nothing answers, the address passes.
 */

import { Resolver } from 'node:dns/promises';

const WITHIN = 2000;
// What a name server says when there is no such record, or no such domain.
const NONE = ['ENODATA', 'ENOTFOUND'];

const system = new Resolver({ timeout: WITHIN, tries: 1 });

// The records, [] where there are none, null where the lookup failed.
const records = (lookup) => lookup.then((found) => found, (error) => (NONE.includes(error.code) ? [] : null));

async function asked(domain, resolver) {
  const mx = await records(resolver.resolveMx(domain));
  if (mx === null) return null;
  // A single MX that names no host is the domain saying that it takes no mail (RFC 7505).
  if (mx.length > 0) return mx.some(({ exchange }) => exchange !== '' && exchange !== '.');
  // Without an MX, mail goes to the domain's own address.
  const both = await Promise.all([records(resolver.resolve4(domain)), records(resolver.resolve6(domain))]);
  if (both.some((found) => found?.length)) return true;
  return both.includes(null) ? null : false;
}

/** true, false, or null when nothing has answered within `within` milliseconds. */
export async function takesMail(domain, { resolver = system, within = WITHIN } = {}) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, within, null); });
  try {
    return await Promise.race([asked(domain, resolver), late]);
  } finally {
    clearTimeout(timer);
  }
}
