// The calls to Amazon that send the mails, their signature, and the mails' words. Amazon is a stand-in here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { createSender, signRequest } from '../src/mail/sender.mjs';
import { codeMail, refundMail } from '../src/mail/text.mjs';
import { createFakeMail } from './fakes/mail.mjs';

// Amazon's published example, its made-up key among it.
const KEY = { id: 'AKIDEXAMPLE', secret: ['wJalrXUtnFEMI', 'K7MDENG+bPxRfiCYEXAMPLEKEY'].join('/') };
const LIST_USERS = {
  method: 'GET',
  url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08',
  headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
};
const now = () => Date.parse('2015-08-30T12:36:00Z');

test('Amazon\'s published example', () => {
  assert.deepEqual(signRequest(LIST_USERS, KEY, { service: 'iam', region: 'us-east-1', now }), {
    'content-type': 'application/x-www-form-urlencoded; charset=utf-8',
    host: 'iam.amazonaws.com',
    'x-amz-date': '20150830T123600Z',
    authorization: 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, '
      + 'SignedHeaders=content-type;host;x-amz-date, '
      + 'Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7',
  });
});

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

test('a token, a body, a query to be encoded, and a path with "@" and ":", which is encoded twice', () => {
  const token = ['made', 'up', 'token+/='].join('-');
  const body = '{"TenantName":"accounts-test"}';
  const headers = signRequest({
    method: 'POST',
    url: 'https://email.us-east-2.amazonaws.com/v2/email/a%20b/someone@example.com/x:y'
      + '?b=2&b=1&B=one+two&q=%C3%A9*()%26%3D%2F~&empty',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body,
  }, { ...KEY, token }, { service: 'ses', region: 'us-east-2', now });

  // The request as Amazon writes it down before signing it.
  const canonical = [
    'POST',
    '/v2/email/a%2520b/someone%40example.com/x%3Ay',
    'B=one%20two&b=1&b=2&empty=&q=%C3%A9%2A%28%29%26%3D%2F~',
    'content-type:application/json',
    'host:email.us-east-2.amazonaws.com',
    'x-amz-date:20150830T123600Z',
    `x-amz-security-token:${token}`,
    '',
    'content-type;host;x-amz-date;x-amz-security-token',
    sha256(body),
  ].join('\n');
  const scope = '20150830/us-east-2/ses/aws4_request';
  const signingKey = scope.split('/').reduce((key, part) => hmac(key, part), `AWS4${KEY.secret}`);
  const signature = hmac(signingKey, ['AWS4-HMAC-SHA256', '20150830T123600Z', scope, sha256(canonical)].join('\n'));

  assert.deepEqual(headers, {
    'content-type': 'application/json',
    accept: 'application/json', // sent, and not signed
    host: 'email.us-east-2.amazonaws.com',
    'x-amz-date': '20150830T123600Z',
    'x-amz-security-token': token,
    authorization: `AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/${scope}, `
      + `SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=${signature.toString('hex')}`,
  });
});

test('without a content type, a body or a token, only the host and the date are signed', () => {
  const headers = signRequest({ method: 'GET', url: 'https://email.us-east-2.amazonaws.com/' }, KEY,
    { service: 'ses', region: 'us-east-2', now });
  assert.deepEqual(Object.keys(headers), ['host', 'x-amz-date', 'authorization']);
  assert.match(headers.authorization, /SignedHeaders=host;x-amz-date, Signature=[0-9a-f]{64}$/);
});

const SIMULATOR = 'success@simulator.amazonses.com';
const TO = 'Sam.Doe+x@example.com';
const MAIL = { subject: '042917 is your csarko.sh code', text: 'Zwölf\n042917' };
const MINUTE = 60_000;

const servers = [];
after(() => servers.forEach((server) => { server.closeAllConnections(); server.close(); }));

// A stand-in of its own for each test, on its own port, and a sender that speaks to it. `calls` is what
// arrived there, and `clock.at` is the time of both.
async function amazon(options = {}) {
  const clock = { at: Date.parse('2027-01-01T00:00:00Z') };
  const calls = [];
  let fake;
  const server = http.createServer((req, res) => {
    const call = { method: req.method, url: req.url, headers: req.headers, body: '' };
    calls.push(call);
    fake.handle(req, res);
    req.on('data', (chunk) => { call.body += chunk; });
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  fake = createFakeMail({ origin, now: () => clock.at });
  const sender = createSender({
    role: 'arn:aws:iam::000000000000:role/accounts-mail',
    audience: 'https://accounts.example.com/mail',
    from: 'codes@code.example.com',
    replyTo: 'support@csarko.sh',
    set: 'accounts-codes',
    tenants: { known: 'accounts-known', other: 'accounts-other' },
    endpoints: fake.endpoints,
    now: () => clock.at,
    ...options,
  });
  const paths = () => calls.map((call) => `${call.method} ${call.url.split('?')[0]}`);
  return { fake, sender, calls, clock, paths, sends: () => calls.filter((call) => call.url === '/v2/email/outbound-emails') };
}

test('send posts to /v2/email/outbound-emails exactly FromEmailAddress, Destination, ReplyToAddresses, Content.Simple, ConfigurationSetName and TenantName; known and other pick their tenants', async () => {
  const { fake, sender, sends } = await amazon();
  await sender.send({ to: TO, mail: MAIL, known: true });
  await sender.send({ to: TO, mail: MAIL, known: false });
  const [first, second] = sends().map((call) => JSON.parse(call.body));
  assert.equal(sends()[0].method, 'POST');
  assert.deepEqual(first, {
    FromEmailAddress: 'codes@code.example.com',
    Destination: { ToAddresses: [TO] },
    ReplyToAddresses: ['support@csarko.sh'],
    Content: {
      Simple: {
        Subject: { Data: MAIL.subject, Charset: 'UTF-8' },
        Body: { Text: { Data: MAIL.text, Charset: 'UTF-8' } },
      },
    },
    ConfigurationSetName: 'accounts-codes',
    TenantName: 'accounts-known',
  });
  assert.equal(second.TenantName, 'accounts-other');
  assert.deepEqual(fake.mailsTo(TO).map((mail) => [mail.subject, mail.text, mail.tenant]),
    [[MAIL.subject, MAIL.text, 'accounts-known'], [MAIL.subject, MAIL.text, 'accounts-other']]);
});

test('the key is borrowed with the identity token of this service, and no key is sent to get it', async () => {
  const { sender, calls } = await amazon();
  await sender.send({ to: TO, mail: MAIL, known: true });
  const [metadata, sts] = calls;
  const asked = new URL(metadata.url, 'http://x');
  assert.equal(asked.searchParams.get('audience'), 'https://accounts.example.com/mail');
  assert.equal(asked.searchParams.get('format'), 'full');
  assert.equal(metadata.headers['metadata-flavor'], 'Google');
  const form = Object.fromEntries(new URLSearchParams(sts.body));
  assert.equal(form.Action, 'AssumeRoleWithWebIdentity');
  assert.equal(form.Version, '2011-06-15');
  assert.equal(form.RoleArn, 'arn:aws:iam::000000000000:role/accounts-mail');
  assert.ok(form.RoleSessionName);
  assert.equal(sts.headers.accept, 'application/json');
  assert.equal(sts.headers.authorization, undefined);
});

test('the borrowed key is asked for once and used until five minutes before its end', async () => {
  const { sender, clock, paths } = await amazon();
  const asked = () => paths().filter((path) => path === 'POST /sts').length;
  await Promise.all([sender.send({ to: TO, mail: MAIL, known: true }), sender.cameBack(TO, { known: true })]);
  assert.equal(asked(), 1);
  clock.at += 55 * MINUTE - 1000;
  await sender.send({ to: TO, mail: MAIL, known: true });
  assert.equal(asked(), 1);
  clock.at += 1000;
  await sender.send({ to: TO, mail: MAIL, known: true });
  assert.equal(asked(), 2);
});

test('a refusal of the key asks anew, once', async () => {
  const { fake, sender, paths, sends } = await amazon();
  await sender.send({ to: TO, mail: MAIL, known: true });
  fake.forgetKeys();
  await sender.send({ to: TO, mail: MAIL, known: true });
  assert.equal(paths().filter((path) => path === 'POST /sts').length, 2);
  assert.equal(sends().length, 3);
  assert.equal(fake.mailsTo(TO).length, 2);

  fake.refusesKeys = true;
  await assert.rejects(sender.send({ to: TO, mail: MAIL, known: true }), { name: 'UnrecognizedClientException' });
  assert.equal(sends().length, 5);
  assert.equal(paths().filter((path) => path === 'POST /sts').length, 3);
});

test('a mail that joins a borrowing has its own time: it is not given up with the mail that began it', async () => {
  const { fake, sender } = await amazon({ timeout: 600 });
  const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
  fake.mood = 'slow';
  const first = sender.send({ to: TO, mail: MAIL, known: true }).catch((thrown) => thrown);
  await pause(300);
  const second = sender.send({ to: TO, mail: MAIL, known: false });
  await pause(100);
  fake.mood = 'ok'; // the first borrowing still hangs, a new one answers
  await second;
  assert.equal((await first).name, 'TimeoutError');
  assert.deepEqual(fake.mailsTo(TO).map((mail) => mail.tenant), ['accounts-other']);
});

test('cameBack asks the list of the tenant: BOUNCE and COMPLAINT are true, 404 is false', async () => {
  const { fake, sender, calls } = await amazon();
  assert.equal(await sender.cameBack(TO, { known: false }), false);
  fake.comesBack(TO);
  assert.equal(await sender.cameBack(TO, { known: true }), true);
  fake.comesBack('other@example.com', 'COMPLAINT');
  assert.equal(await sender.cameBack('other@example.com', { known: true }), true);
  const asked = calls.filter((call) => call.url.startsWith('/v2/email/suppression/'));
  assert.equal(asked[0].url, `/v2/email/suppression/addresses/${encodeURIComponent(TO)}?TenantName=accounts-other`);
  assert.match(asked[1].url, /\?TenantName=accounts-known$/);
});

test('test() sends one mail through each tenant to Amazon\'s simulator', async () => {
  const { fake, sender } = await amazon();
  await sender.test();
  assert.deepEqual(fake.mailsTo(SIMULATOR).map((mail) => mail.tenant), ['accounts-known', 'accounts-other']);
});

// Everything an error could be read from.
const told = (error) => `${error.name} ${error.message} ${error.stack} ${JSON.stringify(error)} ${error.cause ?? ''}`;

test('every other answer than 200 throws with Amazon\'s error name, and the error holds no address, code or key', async () => {
  for (const [mood, name] of [['paused', 'SendingPausedException'], ['down', 'ServiceUnavailableException']]) {
    const { fake, sender } = await amazon();
    await sender.send({ to: TO, mail: MAIL, known: true });
    fake.mood = mood;
    const error = await sender.send({ to: TO, mail: MAIL, known: true }).catch((thrown) => thrown);
    assert.equal(error.name, name, mood);
    for (const secret of [TO, '042917', ...fake.secrets()]) assert.ok(!told(error).includes(secret), mood);
  }
  const { fake, sender } = await amazon();
  fake.mood = 'down';
  await assert.rejects(sender.cameBack(TO, { known: true }), { name: 'ServiceUnavailableException' });
});

test('a refusal before the key, by Google or by Amazon, throws with its name', async () => {
  const wrong = await amazon({ audience: '' });
  await assert.rejects(wrong.sender.send({ to: TO, mail: MAIL, known: true }), { name: 'Status400' });
  const role = await amazon({ role: 'not-a-role' });
  await assert.rejects(role.sender.send({ to: TO, mail: MAIL, known: true }), { name: 'AccessDenied' });
});

test('a key that could not be borrowed is asked for again at the next call', async () => {
  const { fake, sender } = await amazon();
  fake.mood = 'down';
  await assert.rejects(sender.send({ to: TO, mail: MAIL, known: true }));
  fake.mood = 'ok';
  await sender.send({ to: TO, mail: MAIL, known: true });
  assert.equal(fake.mailsTo(TO).length, 1);
});

test('Amazon slow: the call is given up after its time, and the error holds no address', async () => {
  const { fake, sender } = await amazon({ timeout: 200 });
  await sender.send({ to: TO, mail: MAIL, known: true });
  fake.mood = 'slow';
  for (const call of [sender.send({ to: TO, mail: MAIL, known: true }), sender.cameBack(TO, { known: true })]) {
    const error = await call.catch((thrown) => thrown);
    assert.equal(error.name, 'TimeoutError');
    assert.ok(!told(error).includes('example.com'));
  }
});

test('nothing listening: the error holds neither the address nor where it was sent', async () => {
  const gone = 'http://127.0.0.1:1';
  const { sender } = await amazon({ endpoints: { metadata: `${gone}/identity`, sts: `${gone}/sts`, ses: gone } });
  const error = await sender.cameBack(TO, { known: true }).catch((thrown) => thrown);
  assert.equal(error.name, 'NetworkError');
  assert.ok(!told(error).includes('example.com'));
});

test('the stand-in shows each address\'s mails on a page, as text', async () => {
  const { fake, sender } = await amazon();
  await sender.send({ to: TO, mail: { subject: 'a <b>', text: 'body & more' }, known: true });
  const page = await (await fetch(`${fake.endpoints.ses}/`)).text();
  assert.ok(page.includes(TO));
  assert.ok(page.includes('a &lt;b&gt;'));
  assert.ok(page.includes('body &amp; more'));
});

test('codeMail', () => {
  assert.deepEqual(codeMail('042917'), {
    subject: '042917 is your csarko.sh code',
    text: [
      '042917',
      '',
      'Type it on the csarko.sh page that asked for it. It works there for ten minutes.',
      '',
      'Nobody from csarko.sh, support included, will ever ask you for this code.',
      'If you did not ask for it, you can ignore this mail.',
    ].join('\n'),
  });
});

const BOUGHT = {
  name: 'Noise Floor',
  paid: { amount: 299, currency: 'usd' },
  paidAt: Date.parse('2027-01-01T23:59:00Z'),
  withdrawnAt: Date.parse('2027-01-03T18:05:40Z'),
};

test('refundMail in full', () => {
  assert.deepEqual(refundMail({ ...BOUGHT, country: 'US' }), {
    subject: 'Your refund for Noise Floor',
    text: [
      'You cancelled this purchase on csarko.sh:',
      '',
      'Noise Floor, $2.99, paid on January 1, 2027',
      'Sent with the button "Confirm cancellation and refund" on January 3, 2027 at 18:05 UTC',
      '',
      'The whole price goes back to the card or account you paid with. Link emails you the refund notice. When you see',
      'the money there depends on your bank. The title is locked again, unless another payment for it is still there.',
      '',
      'If this was not you, or something is not right, answer this email.',
    ].join('\n'),
  });
});

test('refundMail names the price in the currency the buyer saw, from Stripe\'s smallest unit', () => {
  const line = (amount, currency, country = 'DE') => refundMail({ ...BOUGHT, country, paid: { amount, currency } }).text.split('\n')[2];
  assert.equal(line(299, 'usd', 'US'), 'Noise Floor, $2.99, paid on January 1, 2027');
  assert.equal(line(299, 'usd'), 'Noise Floor, US$2.99, paid on January 1, 2027');
  assert.equal(line(299, 'usd', null), 'Noise Floor, US$2.99, paid on January 1, 2027');
  assert.equal(line(275, 'eur'), 'Noise Floor, €2.75, paid on January 1, 2027');
  assert.equal(line(249, 'gbp'), 'Noise Floor, £2.49, paid on January 1, 2027');
  assert.equal(line(450, 'jpy'), 'Noise Floor, ¥450, paid on January 1, 2027');
  assert.equal(line(920, 'kwd').replace(/\s/g, ' '), 'Noise Floor, KWD 0.920, paid on January 1, 2027');
});
