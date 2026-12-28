/**
 * mail.mjs: gives each of the three tenants that send the codes its own list of addresses that no
 * mail goes to, those that bounced or complained, and reads each back. Neither Terraform nor the aws
 * command can set this. It uses the login that the aws command has, and may be run again.
 *
 *   node accounts/tools/mail.mjs lists
 */

import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { signRequest } from '../src/mail/sender.mjs';

export const usage = 'usage: node accounts/tools/mail.mjs lists';

// The names accounts/_infra gives the region and its three tenants.
const REGION = 'us-east-2';
const HOST = `https://email.${REGION}.amazonaws.com`;
const TENANTS = ['accounts-known', 'accounts-other', 'accounts-test'];
const REASONS = ['BOUNCE', 'COMPLAINT'];
const SCOPE = 'TENANT';
const NO_LOGIN = 'Sign in to Amazon until aws configure export-credentials hands out a login, then run this again.';

/** The login of the aws command, kept in memory only. */
export async function awsLogin({ env = process.env } = {}) {
  let found = null;
  try {
    const { stdout } = await promisify(execFile)('aws', ['configure', 'export-credentials', '--format', 'process'],
      { env, timeout: 30_000 });
    found = JSON.parse(stdout);
  } catch {
    // Said below. The parser's own message would quote the text, which holds the key.
  }
  const { AccessKeyId: id, SecretAccessKey: secret, SessionToken: token } = found ?? {};
  if (!id || !secret) throw new Error(NO_LOGIN);
  return { id, secret, token };
}

// Amazon's name for an error, and nothing else of its answer.
function nameOf(response, text) {
  let type = response.headers.get('x-amzn-errortype');
  try {
    type ??= JSON.parse(text).__type;
  } catch {
    // An answer that is not Amazon's: the status is all there is to say.
  }
  const name = String(type ?? '').split(':')[0].split('#').at(-1);
  return /^[A-Za-z]+$/.test(name) ? name : `HTTP ${response.status}`;
}

// One signed call. Resolves to the text of a 200.
async function call(path, body, { key, fetch }) {
  const request = {
    method: 'POST', url: `${HOST}${path}`, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  };
  const headers = signRequest(request, key, { service: 'ses', region: REGION });
  const response = await fetch(request.url, {
    method: request.method, headers, body: request.body, signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (response.status !== 200) throw Object.assign(new Error('Amazon refused'), { name: nameOf(response, text) });
  return text;
}

// Gives one tenant its list. Resolves to whether it reads back as asked, and to the words for that.
async function giveList(TenantName, how) {
  await call('/v2/email/tenant/suppression', { SuppressedReasons: REASONS, SuppressionScope: SCOPE, TenantName }, how);
  const read = JSON.parse(await call('/v2/email/tenants/get', { TenantName }, how)).Tenant?.SuppressionAttributes;
  const scope = read?.SuppressionScope ?? 'none';
  const reasons = [...(read?.SuppressedReasons ?? [])].sort();
  const same = scope === SCOPE && reasons.join() === REASONS.join();
  return {
    same,
    said: same
      ? `has its own list, for ${REASONS.join(' and ')}`
      : `reads back differently: scope ${scope}, reasons ${reasons.join(', ') || 'none'}`,
  };
}

/** `argv` is the tool's words. Resolves to the exit code, which is 1 if any tenant differs or fails. */
export async function run(argv, { print = console.log, fetch = globalThis.fetch, login = awsLogin } = {}) {
  if (argv.length !== 1 || argv[0] !== 'lists') {
    print(usage);
    return 1;
  }
  let key;
  try {
    key = await login();
  } catch {
    print(NO_LOGIN);
    return 1;
  }
  let code = 0;
  for (const tenant of TENANTS) {
    try {
      const { same, said } = await giveList(tenant, { key, fetch });
      if (!same) code = 1;
      print(`${tenant}: ${said}`);
    } catch (error) {
      code = 1;
      // Never the message: that of fetch may quote a header, and a header holds the key.
      const name = error?.cause?.code ?? error?.name;
      print(`${tenant}: failed: ${name}${name === 'NotFoundException' ? ' (is accounts/_infra applied?)' : ''}`);
    }
  }
  return code;
}

// The real path, or a run through a symbolic link would quietly do nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await run(process.argv.slice(2));
}
