// The command that gives each tenant at Amazon its own list of addresses that no mail goes to.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { awsLogin, run } from '../tools/mail.mjs';

const KEY = {
  id: ['MADE', 'UP', 'ID'].join(''), secret: ['made', 'up', 'secret'].join('-'), token: ['made', 'up', 'token'].join('-'),
};
const SECRETS = new RegExp(`${KEY.id}|${KEY.secret}|${KEY.token}`);
const TENANTS = ['accounts-known', 'accounts-other', 'accounts-test'];
const HOST = 'https://email.us-east-2.amazonaws.com';
const PUT = `${HOST}/v2/email/tenant/suppression`;
const GET = `${HOST}/v2/email/tenants/get`;
const OWN = { SuppressedReasons: ['BOUNCE', 'COMPLAINT'], SuppressionScope: 'TENANT' };
const USAGE = /^usage: .*mail\.mjs lists$/;

/**
 * Amazon's two calls. `reads` says what a tenant's list reads back as, where that is not what was stored;
 * `fails` what a call answers, by its address and the tenant.
 */
function amazon({ reads = {}, fails = {} } = {}) {
  const calls = [];
  const stored = new Map();
  const fetch = async (url, { method, headers, body }) => {
    const sent = JSON.parse(body);
    const name = sent.TenantName;
    calls.push({ url, method, headers, sent });
    const fail = fails[`${url} ${name}`];
    if (fail) return fail();
    if (url === PUT) {
      const { TenantName, ...attributes } = sent;
      stored.set(name, attributes);
      return new Response('', { status: 200 });
    }
    assert.equal(url, GET);
    // Amazon may give the reasons back in any order.
    const kept = stored.get(name);
    const attributes = Object.hasOwn(reads, name)
      ? reads[name]
      : { ...kept, SuppressedReasons: kept.SuppressedReasons.toReversed() };
    return Response.json({ Tenant: { TenantName: name, SuppressionAttributes: attributes } });
  };
  return { fetch, calls };
}

async function lists({ argv = ['lists'], login = async () => KEY, ...how } = {}) {
  const lines = [];
  const fake = amazon(how);
  const code = await run(argv, { print: (line) => lines.push(line), fetch: fake.fetch, login });
  return { code, lines, calls: fake.calls };
}

test('lists sends one call per tenant, with exactly these fields, and reads each list back', async () => {
  let logins = 0;
  const { code, lines, calls } = await lists({ login: async () => { logins += 1; return KEY; } });
  assert.deepEqual([code, logins], [0, 1]);
  assert.deepEqual(lines, TENANTS.map((name) => `${name}: has its own list, for BOUNCE and COMPLAINT`));
  assert.deepEqual(calls.map(({ url, method, sent }) => [method, url, sent]), TENANTS.flatMap((TenantName) => [
    ['POST', PUT, { ...OWN, TenantName }],
    ['POST', GET, { TenantName }],
  ]));
  for (const { headers } of calls) {
    assert.match(headers.authorization, /Credential=MADEUPID\/\d{8}\/us-east-2\/ses\/aws4_request, /);
    assert.equal(headers['x-amz-security-token'], KEY.token);
    assert.equal(headers['content-type'], 'application/json');
  }
});

test('a list that reads back differently fails, and every tenant is still tried', async () => {
  const { code, lines, calls } = await lists({
    reads: {
      'accounts-known': { ...OWN, SuppressionScope: 'ACCOUNT' },
      'accounts-other': { ...OWN, SuppressedReasons: ['BOUNCE'] },
      'accounts-test': undefined, // the field may be missing
    },
  });
  assert.equal(code, 1);
  assert.equal(calls.length, 6);
  assert.deepEqual(lines, [
    'accounts-known: reads back differently: scope ACCOUNT, reasons BOUNCE, COMPLAINT',
    'accounts-other: reads back differently: scope TENANT, reasons BOUNCE',
    'accounts-test: reads back differently: scope none, reasons none',
  ]);
});

test('one that differs among good ones is enough for 1', async () => {
  const { code, lines } = await lists({
    reads: { 'accounts-other': { ...OWN, SuppressedReasons: ['BOUNCE', 'BOUNCE'] } },
  });
  assert.equal(code, 1);
  assert.equal(lines.filter((line) => line.endsWith('has its own list, for BOUNCE and COMPLAINT')).length, 2);
  assert.match(lines[1], /^accounts-other: reads back differently/);
});

test('an error is told by its name alone, from the header or the body, and never a key', async () => {
  const answer = (status, body, headers) => () => new Response(body, { status, headers });
  const { code, lines, calls } = await lists({
    fails: {
      [`${PUT} accounts-known`]: answer(404, `{"message":"no ${KEY.secret}"}`,
        { 'x-amzn-errortype': 'NotFoundException:http://internal.example/' }),
      [`${PUT} accounts-other`]: answer(403, `{"__type":"com.amazonaws.ses#AccessDeniedException","message":"${KEY.token}"}`),
      [`${GET} accounts-test`]: answer(500, `<h1>${KEY.id}</h1>`),
    },
  });
  assert.equal(code, 1);
  assert.deepEqual(lines, [
    'accounts-known: failed: NotFoundException (is accounts/_infra applied?)',
    'accounts-other: failed: AccessDeniedException',
    'accounts-test: failed: HTTP 500',
  ]);
  // A list that was not stored is not read.
  assert.deepEqual(calls.map(({ url }) => url), [PUT, PUT, PUT, GET]);
});

test('a call that gets no answer, or one that cannot be read, is told without its message', async () => {
  const { code, lines } = await lists({
    fails: {
      // fetch's own messages may quote a header.
      [`${PUT} accounts-known`]: () => {
        throw new TypeError(`bad header ${KEY.token}`, { cause: Object.assign(new Error(KEY.secret), { code: 'ECONNRESET' }) });
      },
      [`${PUT} accounts-other`]: () => { throw new DOMException(KEY.secret, 'TimeoutError'); },
      [`${GET} accounts-test`]: () => new Response(`not JSON ${KEY.secret}`),
    },
  });
  assert.equal(code, 1);
  assert.deepEqual(lines, [
    'accounts-known: failed: ECONNRESET',
    'accounts-other: failed: TimeoutError',
    'accounts-test: failed: SyntaxError',
  ]);
  assert.doesNotMatch(lines.join('\n'), SECRETS);
});

test('without a login nothing is sent, and the line says what to do', async () => {
  const { code, lines, calls } = await lists({ login: async () => { throw new Error(KEY.secret); } });
  assert.deepEqual([code, lines.length, calls.length], [1, 1, 0]);
  assert.match(lines[0], /Sign in .*aws .*run this again/);
  assert.doesNotMatch(lines[0], SECRETS);
});

test('any other words print the usage, and nothing is asked for', async () => {
  for (const argv of [[], ['list'], ['lists', 'test'], ['test', 'lists']]) {
    const login = async () => assert.fail('a login was asked for');
    const { code, lines, calls } = await lists({ argv, login });
    assert.deepEqual([code, lines.length, calls.length], [1, 1, 0], argv.join(' '));
    assert.match(lines[0], USAGE);
  }
});

const scratch = mkdtempSync(path.join(tmpdir(), 'accounts-mail-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

// An `aws` that writes down what it was asked and prints `output`.
function standIn(name, output) {
  const bin = mkdtempSync(path.join(scratch, `${name}-`));
  const [aws, asked, said] = ['aws', 'asked', 'said'].map((file) => path.join(bin, file));
  writeFileSync(said, output);
  writeFileSync(aws, `#!/bin/sh\nprintf '%s\\n' "$@" > '${asked}'\n/bin/cat '${said}'\n`);
  chmodSync(aws, 0o755);
  return { env: { PATH: bin }, asked: () => readFileSync(asked, 'utf8').trim().split('\n') };
}

test('the login is the one that the aws command hands out', async () => {
  const aws = standIn('good', JSON.stringify({
    Version: 1, AccessKeyId: KEY.id, SecretAccessKey: KEY.secret, SessionToken: KEY.token,
  }));
  assert.deepEqual(await awsLogin({ env: aws.env }), KEY);
  assert.deepEqual(aws.asked(), ['configure', 'export-credentials', '--format', 'process']);
});

test('an answer that is no login is not quoted', async () => {
  for (const output of [`{"SecretAccessKey":"${KEY.secret}",`, `{"SecretAccessKey":"${KEY.secret}"}`, KEY.secret]) {
    const aws = standIn('bad', output);
    await assert.rejects(awsLogin({ env: aws.env }), (error) => {
      assert.doesNotMatch(`${error.stack} ${error.cause}`, SECRETS);
      return true;
    }, output);
  }
});

test('as a command it ends with its code: the usage, and advice where there is no aws', async () => {
  const tool = fileURLToPath(new URL('../tools/mail.mjs', import.meta.url));
  // A PATH with no `aws` in it: nothing gets as far as Amazon.
  const env = { PATH: scratch, HOME: scratch };
  const command = (...args) => new Promise((resolve) => {
    execFile(process.execPath, [tool, ...args], { env, timeout: 30_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
  const [bare, without] = await Promise.all([command(), command('lists')]);
  assert.deepEqual([bare.code, bare.stderr], [1, '']);
  assert.match(bare.stdout.trim(), USAGE);
  assert.deepEqual([without.code, without.stderr], [1, '']);
  assert.match(without.stdout, /Sign in .*run this again/);
});
