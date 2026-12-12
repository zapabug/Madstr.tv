import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALLBACK_PARAM, PENDING_MS, STATE_PARAM, hasAnswer, loginLink, nonceFrom, parsePending, readAnswer, safeReturn, storePending,
  type PendingLogin,
} from './signerCallback.ts';

const HEX = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d';
const NPUB = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6';
const NONCE = nonceFrom(Uint8Array.from({ length: 16 }, (_, i) => i * 17));
const NOW = 1_765_500_000_000;
const PENDING: PendingLogin = { nonce: NONCE, route: '#/people/follow', at: NOW - 30_000 };
// What Amber opens: the callback with the key appended.
const answer = (key: string, nonce = NONCE) => `?${STATE_PARAM}=${nonce}&${CALLBACK_PARAM}=${key}`;

test('the nonce is 32 hex characters', () => {
  assert.match(NONCE, /^[0-9a-f]{32}$/);
  assert.equal(nonceFrom(new Uint8Array(16)), '0'.repeat(32));
});

test('the login link asks for the public key and comes back to the page with its nonce, the key last', () => {
  const link = loginLink('https://pleb.world/jukestr/', NONCE);
  assert.ok(link.startsWith('nostrsigner:?'));
  const query = new URLSearchParams(link.slice('nostrsigner:?'.length));
  assert.equal(query.get('type'), 'get_public_key');
  assert.equal(query.get('returnType'), 'signature');
  assert.equal(query.get('compressionType'), 'none');
  assert.equal(query.get('callbackUrl'), `https://pleb.world/jukestr/?${STATE_PARAM}=${NONCE}&${CALLBACK_PARAM}=`);
});

test('the answer to the login started here: hex or npub becomes hex', () => {
  assert.equal(readAnswer(answer(HEX), PENDING, NOW), HEX);
  assert.equal(readAnswer(answer(NPUB), PENDING, NOW), HEX);
});

test('an answer with no login waiting is ignored: a link cannot swap the saved login', () => {
  assert.equal(readAnswer(answer(HEX), null, NOW), null);
  assert.equal(readAnswer(`?${CALLBACK_PARAM}=${HEX}`, PENDING, NOW), null, 'no nonce (the old link shape)');
  assert.equal(readAnswer(answer(HEX, 'f'.repeat(32)), PENDING, NOW), null, 'another login’s nonce');
});

test('a started login waits ten minutes, not for ever', () => {
  assert.equal(readAnswer(answer(HEX), { ...PENDING, at: NOW - PENDING_MS }, NOW), HEX);
  assert.equal(readAnswer(answer(HEX), { ...PENDING, at: NOW - PENDING_MS - 1 }, NOW), null);
  assert.equal(readAnswer(answer(HEX), { ...PENDING, at: NOW + 3_600_000 }, NOW), null, 'a time from the future');
});

test('anything else in the answer is ignored', () => {
  assert.equal(readAnswer('', PENDING, NOW), null);
  assert.equal(readAnswer('?other=1', PENDING, NOW), null);
  assert.equal(readAnswer(answer(''), PENDING, NOW), null);
  assert.equal(readAnswer(answer('nsec1secret'), PENDING, NOW), null, 'never a private key');
  assert.equal(readAnswer(answer('npub1broken'), PENDING, NOW), null);
  assert.equal(readAnswer(answer(HEX.toUpperCase()), PENDING, NOW), null);
  assert.equal(readAnswer(answer('a'.repeat(5000)), PENDING, NOW), null);
});

test('the started login is stored and read back; anything else is no login', () => {
  assert.deepEqual(parsePending(storePending(PENDING)), PENDING);
  assert.equal(parsePending(null), null);
  assert.equal(parsePending('#/people/follow'), null, 'the old format: a bare route');
  assert.equal(parsePending('{"nonce":"short","route":"#/","at":1}'), null);
  assert.equal(parsePending(`{"nonce":"${NONCE}","route":"#/"}`), null, 'no time');
  assert.equal(parsePending(`{"nonce":"${NONCE}","route":"https://evil.example","at":1}`)?.route, '#/');
});

test('an address carrying a signer answer is recognised, so it can be tidied away', () => {
  assert.equal(hasAnswer(answer(HEX)), true);
  assert.equal(hasAnswer(`?${CALLBACK_PARAM}=${HEX}`), true);
  assert.equal(hasAnswer(''), false);
  assert.equal(hasAnswer('?other=1'), false);
});

test('only a plain hash route is restored after the trip', () => {
  assert.equal(safeReturn('#/people/follow'), '#/people/follow');
  assert.equal(safeReturn(null), '#/');
  assert.equal(safeReturn('https://evil.example'), '#/');
  assert.equal(safeReturn('#/x"><script>'), '#/');
});
