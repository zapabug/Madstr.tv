import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { ProxyError, handleRssRequest, isPrivateAddress, readBody, xmlStart } from './rssProxy.ts';

// No internet needed: every case is refused before or at the address check.

test('private, loopback, link-local, carrier-grade NAT, multicast and mapped addresses are refused', () => {
  for (const ip of ['0.0.0.0', '10.1.2.3', '127.0.0.1', '100.64.0.1', '100.127.255.255', '169.254.169.254', '172.16.0.1',
    '172.31.255.255', '192.168.1.1', '224.0.0.1', '255.255.255.255', '::', '::1', 'fe80::1', 'FEBF::1', 'fc00::1', 'fd12::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test('public addresses pass', () => {
  for (const ip of ['1.1.1.1', '8.8.8.8', '100.63.255.255', '100.128.0.1', '172.15.0.1', '172.32.0.1', '192.169.0.1',
    '2606:4700:4700::1111', '::ffff:1.1.1.1']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

test('the proxy refuses a missing URL, other schemes and private targets, labelled as plain text', async () => {
  const cases: Array<[string | null, number]> = [
    [null, 400],
    ['not a url', 400],
    ['file:///etc/passwd', 400],
    ['ftp://example.com/feed', 400],
    ['http://127.0.0.1/', 403],
    ['http://[::1]:8080/', 403],
    ['http://169.254.169.254/latest/meta-data/', 403],
    ['http://localhost/', 403], // a name that resolves to loopback
  ];
  for (const [url, status] of cases) {
    const res = await handleRssRequest(url);
    assert.equal(res.status, status, String(url));
    assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['content-security-policy'], 'sandbox');
  }
});

test('only a body that starts like XML is a feed', () => {
  const b = (s: string | number[]) => (typeof s === 'string' ? Buffer.from(s) : Buffer.from(s));
  assert.equal(xmlStart(b('<?xml version="1.0"?><rss>')), 'xml');
  assert.equal(xmlStart(b('\r\n  \t<rss>')), 'xml');
  assert.equal(xmlStart(b([0xef, 0xbb, 0xbf, 0x3c, 0x72])), 'xml', 'a UTF-8 byte-order mark first');
  assert.equal(xmlStart(b([0xff, 0xfe, 0x3c, 0x00])), 'xml', 'UTF-16: left to the browser');
  assert.equal(xmlStart(b('{"version":"https://jsonfeed.org"}')), 'not');
  assert.equal(xmlStart(b([0x1f, 0x8b, 0x08])), 'not', 'gzip bytes');
  assert.equal(xmlStart(b('ID3')), 'not', 'an mp3');
  assert.equal(xmlStart(b('')), 'more');
  assert.equal(xmlStart(b('   \n')), 'more');
  assert.equal(xmlStart(b(' '.repeat(2000))), 'not', 'endless whitespace');
});

const refusal = async (body: Promise<Buffer>): Promise<ProxyError> => {
  try {
    await body;
  } catch (error) {
    assert.ok(error instanceof ProxyError);
    return error;
  }
  assert.fail('expected a refusal');
};

test('a feed body is read whole', async () => {
  const res = new PassThrough();
  const body = readBody(res, Date.now() + 5000);
  res.write('  <rss>');
  res.end('<channel/></rss>');
  assert.equal(String(await body), '  <rss><channel/></rss>');
});

test('a body that is not XML is refused at its first bytes, without reading the rest', async () => {
  const res = new PassThrough();
  const body = readBody(res, Date.now() + 5000);
  res.write('ID3\x04 an mp3 file');
  const error = await refusal(body);
  assert.equal(error.status, 502);
  assert.equal(res.destroyed, true);
});

test('a host that drips its feed past the deadline is cut off', async () => {
  const res = new PassThrough();
  const body = readBody(res, Date.now() + 150);
  const drip = setInterval(() => res.write('<item/>'), 20); // never idle, never done
  const error = await refusal(body);
  clearInterval(drip);
  assert.equal(error.status, 504);
  assert.equal(res.destroyed, true);
});
