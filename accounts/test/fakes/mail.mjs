/**
 * mail.mjs: a stand-in for Amazon's sending of mail on this computer, for the tests and the local copy:
 * Google's metadata address, Amazon's STS and SES, and a page with the mails of each address. It is as
 * strict about the identity token, the borrowed key and the signature as they are, and it sends nothing.
 *
 * `mood` ('ok', 'slow', 'down' or 'paused') and `delay` are for what the service calls, and `refusesKeys`
 * makes every borrowed key refused.
 */

import { signRequest } from '../../src/mail/sender.mjs';
import { random } from './shared.mjs';

const IDENTITY = '/computeMetadata/v1/instance/service-accounts/default/identity';
const SUPPRESSED = '/v2/email/suppression/addresses/';
const HOUR = 3_600_000;
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escaped = (text) => String(text).replace(/[&<>"]/g, (character) => ENTITIES[character]);

export function createFakeMail({ origin, now = Date.now }) {
  const tokens = new Set(); // identity tokens given out
  const keys = new Map(); // session token -> { id, secret, token, end }
  const mails = []; // { to, from, replyTo, subject, text, tenant }
  const returned = new Map(); // address -> reason
  const fake = {
    endpoints: { metadata: `${origin}${IDENTITY}`, sts: `${origin}/sts`, ses: origin },
    mood: 'ok',
    delay: 10_000,
    refusesKeys: false,
    mailsTo: (address) => mails.filter((mail) => mail.to === address),
    /** Forgets the mails that have come. */
    clear: () => mails.splice(0),
    comesBack: (address, reason = 'BOUNCE') => returned.set(address, reason),
    forgetKeys: () => keys.clear(),
    secrets: () => [...tokens, ...[...keys.values()].flatMap(({ secret, token }) => [secret, token])],
    handle,
  };

  const answer = (res, status, body, type) => {
    res.writeHead(status, { 'content-type': 'application/json', ...(type && { 'x-amzn-errortype': type }) })
      .end(JSON.stringify(body));
  };
  // The message repeats what was asked, so that a test sees that no error of the sender passes it on.
  const refuse = (res, status, name, message = '') => answer(res, status, { message }, `${name}:http://internal.example/`);

  function identity(req, res, url) {
    if (req.headers['metadata-flavor'] !== 'Google' || !url.searchParams.get('audience')) return res.writeHead(400).end('no');
    const token = `identity.${random()}`;
    tokens.add(token);
    res.writeHead(200, { 'content-type': 'text/plain' }).end(token);
  }

  function lend(res, body) {
    const sent = Object.fromEntries(new URLSearchParams(body));
    const right = sent.Action === 'AssumeRoleWithWebIdentity' && sent.Version === '2011-06-15'
      && sent.RoleArn?.startsWith('arn:aws:iam::') && sent.RoleSessionName && tokens.has(sent.WebIdentityToken);
    if (!right) return answer(res, 403, { Error: { Code: 'AccessDenied', Message: body, Type: 'Sender' } });
    const key = { id: `FAKE${keys.size}`, secret: random(), token: random(), end: now() + HOUR };
    keys.set(key.token, key);
    answer(res, 200, {
      AssumeRoleWithWebIdentityResponse: {
        AssumeRoleWithWebIdentityResult: {
          Credentials: { AccessKeyId: key.id, SecretAccessKey: key.secret, SessionToken: key.token, Expiration: key.end / 1000 },
        },
      },
    });
  }

  // Signs the request again with the key that was lent, and compares.
  function signed(req, body) {
    const key = keys.get(req.headers['x-amz-security-token']);
    const time = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(req.headers['x-amz-date'] ?? '');
    if (!key || !time || fake.refusesKeys || now() >= key.end) return false;
    const [, year, month, day, hour, minute, second] = time;
    const type = req.headers['content-type'];
    const meant = signRequest(
      { method: req.method, url: `${origin}${req.url}`, headers: type ? { 'content-type': type } : {}, body },
      key,
      { service: 'ses', region: 'us-east-2', now: () => Date.UTC(year, month - 1, day, hour, minute, second) },
    );
    return meant.authorization === req.headers.authorization;
  }

  function send(res, body) {
    if (fake.mood === 'paused') return refuse(res, 400, 'SendingPausedException', body);
    const sent = JSON.parse(body);
    const { Subject, Body } = sent.Content.Simple;
    if (!sent.TenantName || !sent.ConfigurationSetName) return refuse(res, 400, 'BadRequestException');
    for (const to of sent.Destination.ToAddresses) {
      mails.push({
        to, from: sent.FromEmailAddress, replyTo: sent.ReplyToAddresses?.[0],
        subject: Subject.Data, text: Body.Text.Data, tenant: sent.TenantName,
      });
    }
    answer(res, 200, { MessageId: random() });
  }

  function suppressed(res, url) {
    const address = decodeURIComponent(url.pathname.slice(SUPPRESSED.length));
    if (!url.searchParams.get('TenantName')) return refuse(res, 400, 'BadRequestException', address);
    if (!returned.has(address)) return refuse(res, 404, 'NotFoundException', address);
    answer(res, 200, { SuppressedDestination: { EmailAddress: address, Reason: returned.get(address) } });
  }

  function mailbox(res) {
    const addresses = [...new Set(mails.map((mail) => mail.to))];
    const list = addresses.map((address) => [
      `<h2>${escaped(address)}</h2>`,
      ...fake.mailsTo(address).map((mail) => `<h3>${escaped(mail.subject)}</h3>\n<pre>${escaped(mail.text)}</pre>`).reverse(),
    ].join('\n'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stand-in for mail</title>
<h1>The mails of this computer</h1>
<p>Nothing is sent anywhere. Reload for new ones.</p>
${list.join('\n') || '<p>None yet.</p>'}
</html>
`);
  }

  // What the service calls, as the mood has it. The page of the mails is never slow or down.
  function called(req, res, url, body) {
    if (req.method === 'GET' && url.pathname === IDENTITY) return identity(req, res, url);
    if (req.method === 'POST' && url.pathname === '/sts') return lend(res, body);
    if (!signed(req, body)) return refuse(res, 403, 'UnrecognizedClientException', req.url);
    if (req.method === 'POST' && url.pathname === '/v2/email/outbound-emails') return send(res, body);
    if (req.method === 'GET' && url.pathname.startsWith(SUPPRESSED)) return suppressed(res, url);
    refuse(res, 404, 'NotFoundException');
  }

  async function handle(req, res) {
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/') return mailbox(res);
    let body = '';
    try {
      for await (const chunk of req.setEncoding('utf8')) body += chunk;
    } catch {
      return res.destroy();
    }
    if (fake.mood === 'down') return refuse(res, 503, 'ServiceUnavailableException', req.url);
    if (fake.mood !== 'slow') return called(req, res, url, body);
    const timer = setTimeout(called, fake.delay, req, res, url, body);
    // A caller that has given up leaves nothing waiting here.
    res.on('close', () => clearTimeout(timer));
  }

  return fake;
}
