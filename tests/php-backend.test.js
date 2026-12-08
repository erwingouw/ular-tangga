'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

const config = require('../websocket/src/config');
const { getPool, closePool } = require('../websocket/src/database/pool');
const { verifyWsToken } = require('../websocket/src/auth/tokenVerifier');

const BASE_URL =
  process.env.TEST_BASE_URL ||
  (path.basename(path.resolve(__dirname, '..')) === 'ular-tangga'
    ? 'http://127.0.0.1/ular-tangga'
    : 'http://127.0.0.1/' + path.basename(path.resolve(__dirname, '..')));

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  updateFromResponse(res) {
    const setCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];
    for (const raw of setCookies) {
      const first = raw.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) {
        this.cookies.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
      }
    }
  }
  headerValue() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function fetchWithJar(jar, path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  const cookieHeader = jar.headerValue();
  if (cookieHeader) headers.Cookie = cookieHeader;
  const res = await fetch(`${BASE_URL}/${path.replace(/^\/+/, '')}`, {
    ...opts,
    headers,
    redirect: 'manual',
  });
  jar.updateFromResponse(res);
  return res;
}

function extractCsrfFromHtml(html) {
  const m = /<meta\s+name="csrf-token"\s+content="([^"]+)"/i.exec(html);
  return m ? m[1] : null;
}

test('PHP Backend over Apache: Register, Login, CSRF, WS-Token, Profile, Leaderboard, History, Logout', async (t) => {
  const pool = getPool();
  const runTag = crypto.randomBytes(3).toString('hex');
  const username = `php_${runTag}_u1`;
  const password = 'Password123!';
  const newPassword = 'NewPassword456!';
  const jar = new CookieJar();

  let pageRes;
  try {
    pageRes = await fetchWithJar(jar, 'pages/register.php');
  } catch (err) {
    t.skip(`Apache HTTP server not reachable at ${BASE_URL}: ${err.message}`);
    return;
  }

  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  let csrf = extractCsrfFromHtml(html);
  assert.ok(csrf, 'CSRF meta token must be present on register.php');

  try {
    // 1. Validation errors
    const badUser = await fetchWithJar(jar, 'api/auth/register.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username: 'ab', password, confirm_password: password }),
    });
    assert.equal(badUser.status, 422);

    const badPass = await fetchWithJar(jar, 'api/auth/register.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username, password: '123', confirm_password: '123' }),
    });
    assert.equal(badPass.status, 422);

    // 2. Valid registration
    const regRes = await fetchWithJar(jar, 'api/auth/register.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username, password, confirm_password: password }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.ok, true);
    assert.equal(regJson.user.username, username);
    csrf = regJson.csrf_token;

    // 3. Logout
    const outRes = await fetchWithJar(jar, 'api/auth/logout.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: '{}',
    });
    assert.equal(outRes.status, 200);

    // Fetch fresh login page CSRF
    const loginPage = await fetchWithJar(jar, 'pages/login.php');
    csrf = extractCsrfFromHtml(await loginPage.text());

    // 4. Duplicate registration fails with 409
    const dupRes = await fetchWithJar(jar, 'api/auth/register.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username, password, confirm_password: password }),
    });
    assert.equal(dupRes.status, 409);

    // 5. Wrong password fails with 401
    const wrongLogin = await fetchWithJar(jar, 'api/auth/login.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username, password: 'WrongPassword!' }),
    });
    assert.equal(wrongLogin.status, 401);

    // 6. Valid login
    const loginRes = await fetchWithJar(jar, 'api/auth/login.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ username, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.equal(loginJson.ok, true);
    csrf = loginJson.csrf_token;

    // 7. Authenticated endpoints
    const meRes = await fetchWithJar(jar, 'api/auth/me.php');
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.username, username);

    const wsTokRes = await fetchWithJar(jar, 'api/auth/ws-token.php');
    assert.equal(wsTokRes.status, 200);
    const wsTokJson = await wsTokRes.json();
    assert.ok(wsTokJson.token);

    // Cross-language HMAC check: Node.js verifies token issued by PHP!
    const verified = verifyWsToken(wsTokJson.token, config.auth.sharedSecret);
    assert.equal(verified.valid, true);
    assert.equal(verified.user.username, username);

    const roomsRes = await fetchWithJar(jar, 'api/room/list.php');
    assert.equal(roomsRes.status, 200);

    const lbRes = await fetchWithJar(jar, 'api/history/leaderboard.php');
    assert.equal(lbRes.status, 200);

    const histRes = await fetchWithJar(jar, 'api/history/matches.php');
    assert.equal(histRes.status, 200);

    const profRes = await fetchWithJar(jar, 'api/player/profile.php');
    assert.equal(profRes.status, 200);

    // 8. Change password
    const chgRes = await fetchWithJar(jar, 'api/player/profile.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        current_password: password,
        new_password: newPassword,
        confirm_password: newPassword,
      }),
    });
    assert.equal(chgRes.status, 200);

    // 9. Verify protected .env is blocked by Apache .htaccess
    const envProbe = await fetch(`${BASE_URL}/.env`);
    assert.ok(envProbe.status === 403 || envProbe.status === 404);
  } finally {
    await pool.execute('DELETE FROM users WHERE username = ?', [username]).catch(() => {});
    await closePool();
  }
});
