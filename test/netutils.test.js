'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isLan, isLocal, isPairingAddress, escapeHtml, parseCookies, sameOrigin } = require('../src/netutils');

test('isLan aceita redes privadas e recusa enderecos publicos', () => {
  for (const ok of ['127.0.0.1', '10.0.0.5', '192.168.1.20', '172.16.0.1', '172.31.255.255', '::1', '::ffff:192.168.0.9']) assert.equal(isLan(ok), true, ok);
  for (const bad of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.0.1', '11.0.0.1', '', undefined]) assert.equal(isLan(bad), false, String(bad));
});

test('isLocal so aceita loopback', () => {
  assert.equal(isLocal('127.0.0.1'), true);
  assert.equal(isLocal('::ffff:127.0.0.1'), true);
  assert.equal(isLocal('192.168.1.20'), false);
});

test('isPairingAddress exige IPv4 de rede local que nao seja loopback', () => {
  assert.equal(isPairingAddress('192.168.1.20'), true);
  assert.equal(isPairingAddress('127.0.0.1'), false);
  assert.equal(isPairingAddress('8.8.8.8'), false);
  assert.equal(isPairingAddress('<script>'), false);
});

test('escapeHtml neutraliza caracteres perigosos', () => {
  assert.equal(escapeHtml('<img src=x onerror="a()">&\''), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
});

test('parseCookies le varios cookies e ignora lixo', () => {
  assert.deepEqual(parseCookies('a=1; atalaia_t=abc; b=2'), { a: '1', atalaia_t: 'abc', b: '2' });
  assert.deepEqual(parseCookies(''), {});
  assert.deepEqual(parseCookies(undefined), {});
  assert.deepEqual(parseCookies('semigual; =x; ok=1'), { ok: '1' });
});

test('sameOrigin compara Origin com Host', () => {
  assert.equal(sameOrigin({ host: '192.168.1.5:3000' }), true);
  assert.equal(sameOrigin({ host: '192.168.1.5:3000', origin: 'http://192.168.1.5:3000' }), true);
  assert.equal(sameOrigin({ host: '192.168.1.5:3000', origin: 'http://evil.example' }), false);
  assert.equal(sameOrigin({ host: '192.168.1.5:3000', origin: 'null' }), false);
});
