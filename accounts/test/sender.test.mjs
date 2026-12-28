// Amazon's signature, version 4, on the calls to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { signRequest } from '../src/mail/sender.mjs';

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
