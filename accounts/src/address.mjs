/**
 * address.mjs: reads an email address: the form that mail goes to, and the form in which accounts
 * are compared. It takes less than the mail standards allow, so that one text is never read in two
 * ways.
 */

import { domainToASCII } from 'node:url';

const MOST = 254;
const LOCAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
// domainToASCII reads its text like the host of a web address: it would quietly cut it at "/", "?"
// or "#", decode "%61" and drop a tab or a line break.
const NOT_IN_A_DOMAIN = /[\s\p{Cc}/?#%:\\[\]<>^|"]/u;
const PART = /^[a-z0-9-]{1,63}$/; // one part of a domain, between its dots

/**
 * `{ address, key }`, or null when the text is no address. `address` is as it was typed, with the
 * domain in small ASCII letters: mail and Stripe get this one. `key` is what accounts are compared by.
 */
export function readAddress(text) {
  if (typeof text !== 'string' || text.length > MOST) return null;
  const [local, host, ...rest] = text.split('@');
  // Asked before anything is made small: a Kelvin sign would become a k.
  if (host === undefined || rest.length > 0 || !LOCAL.test(local) || NOT_IN_A_DOMAIN.test(host)) return null;
  // Mail takes a dot only between two other characters.
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;

  const domain = domainToASCII(host);
  const parts = domain.split('.');
  if (parts.length < 2 || !parts.every((part) => PART.test(part)) || !/^[a-z]/.test(parts.at(-1))) return null;
  // A domain in other letters grows when it becomes ASCII, so the length is asked again.
  if (`${local}@${domain}`.length > MOST) return null;

  let name = local.toLowerCase();
  const at = domain === 'googlemail.com' ? 'gmail.com' : domain;
  // Gmail itself takes no notice of dots, or of a "+" and what follows it.
  if (at === 'gmail.com') name = name.split('+')[0].replaceAll('.', '');
  return name ? { address: `${local}@${domain}`, key: `${name}@${at}` } : null;
}
