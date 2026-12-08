'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  signWsToken,
  verifyWsToken,
  isOriginAllowed,
  isPrivateLanHostname,
} = require('../websocket/src/auth/tokenVerifier');
const { validateChatText } = require('../websocket/src/chat/chatManager');
const { SlidingWindowRateLimiter } = require('../websocket/src/utils/rateLimiter');
const { getColorForSeat, PLAYER_COLORS } = require('../websocket/src/utils/colors');
const { generateRoomCode } = require('../websocket/src/rooms/roomManager');

const TEST_SECRET = 'unit_test_secret_key_0123456789abcdef0123456789abcdef';

test('Token verification: accepts valid HMAC token', () => {
  const now = Math.floor(Date.now() / 1000);
  const token = signWsToken({ sub: 42, username: 'player_01', iat: now, exp: now + 300 }, TEST_SECRET);
  const res = verifyWsToken(token, TEST_SECRET);
  assert.equal(res.valid, true);
  assert.deepEqual(res.user, { id: 42, username: 'player_01' });
});

test('Token verification: rejects tampered signature and expired tokens', () => {
  const now = Math.floor(Date.now() / 1000);
  const validToken = signWsToken({ sub: 10, username: 'alice_1', iat: now, exp: now + 300 }, TEST_SECRET);
  const tampered = validToken.slice(0, -4) + 'AAAA';
  assert.equal(verifyWsToken(tampered, TEST_SECRET).valid, false);

  const expired = signWsToken({ sub: 10, username: 'alice_1', iat: now - 600, exp: now - 10 }, TEST_SECRET);
  assert.equal(verifyWsToken(expired, TEST_SECRET).valid, false);

  const badUser = signWsToken({ sub: 10, username: 'x', iat: now, exp: now + 300 }, TEST_SECRET);
  assert.equal(verifyWsToken(badUser, TEST_SECRET).valid, false);
});

test('Origin validation: allows LAN origins and configured static publicHost', () => {
  const wsCfg = {
    allowLanOrigins: true,
    allowedOrigins: ['http://localhost'],
    publicHost: '103.55.10.20',
  };
  assert.equal(isPrivateLanHostname('192.168.1.10'), true);
  assert.equal(isPrivateLanHostname('10.0.0.5'), true);
  assert.equal(isPrivateLanHostname('172.16.4.2'), true);
  assert.equal(isPrivateLanHostname('8.8.8.8'), false);

  assert.equal(isOriginAllowed('http://192.168.1.10', wsCfg), true);
  assert.equal(isOriginAllowed('http://192.168.1.25:80', wsCfg), true);
  assert.equal(isOriginAllowed('http://localhost', wsCfg), true);
  assert.equal(isOriginAllowed('http://103.55.10.20', wsCfg), true);
  assert.equal(isOriginAllowed('https://103.55.10.20', wsCfg), true);
  assert.equal(isOriginAllowed('https://evil-attacker.example', wsCfg), false);
  assert.equal(isOriginAllowed('not-a-url', wsCfg), false);
});

test('Chat validation: enforces length and trims control characters', () => {
  assert.equal(validateChatText('').ok, false);
  assert.equal(validateChatText('   \n\t  ').ok, false);
  assert.equal(validateChatText('a'.repeat(501)).ok, false);

  const okRes = validateChatText('  Halo\x00 semua\x07 pemain!  ');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.text, 'Halo semua pemain!');
});

test('Rate limiter: blocks excess events within window', () => {
  const limiter = new SlidingWindowRateLimiter();
  for (let i = 0; i < 5; i += 1) {
    assert.equal(limiter.allow('u1', 5, 5000), true);
  }
  assert.equal(limiter.allow('u1', 5, 5000), false);
  assert.equal(limiter.allow('u2', 5, 5000), true);
});

test('Player colors and room codes: 20 unique colors and 6-char codes', () => {
  assert.equal(new Set(PLAYER_COLORS).size, 20);
  for (let s = 1; s <= 20; s += 1) {
    assert.match(getColorForSeat(s), /^#[0-9a-f]{6}$/i);
  }
  for (let i = 0; i < 50; i += 1) {
    assert.match(generateRoomCode(), /^[A-Z0-9]{6}$/);
  }
});
