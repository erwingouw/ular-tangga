'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const WebSocket = require(require.resolve('ws', {
  paths: [__dirname, path.resolve(__dirname, '../websocket')],
}));

const config = require('../websocket/src/config');
const { getPool, closePool } = require('../websocket/src/database/pool');
const { signWsToken } = require('../websocket/src/auth/tokenVerifier');
const { startServer } = require('../websocket/server');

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
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const first = raw.split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) this.cookies.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    }
  }
  header() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function fetchJar(jar, relPath, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (jar.header()) headers.Cookie = jar.header();
  const res = await fetch(`${BASE_URL}/${relPath}`, { ...opts, headers, redirect: 'manual' });
  jar.updateFromResponse(res);
  return res;
}

function connectWs(port, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const pending = new Map();
    let seq = 1;
    const state = { lastDice: null };

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'dice_rolled') state.lastDice = msg;
      if (msg.requestId && pending.has(msg.requestId)) {
        const p = pending.get(msg.requestId);
        pending.delete(msg.requestId);
        p.resolve(msg);
      }
    });
    ws.on('error', reject);
    ws.state = state;
    ws.request = (type, payload = {}) => {
      const requestId = `adm_${seq++}`;
      return new Promise((res, rej) => {
        const t = setTimeout(() => {
          pending.delete(requestId);
          rej(new Error(`Timeout on ${type}`));
        }, 5000);
        pending.set(requestId, {
          resolve: (m) => {
            clearTimeout(t);
            res(m);
          },
        });
        ws.send(JSON.stringify({ type, ...payload, requestId }));
      });
    };

    ws.once('open', async () => {
      const auth = await ws.request('auth', { token });
      assert.equal(auth.type, 'auth_ok');
      resolve(ws);
    });
  });
}

async function playToFinish(clientsById, roomCode, initialTurnUserId, initialTurnNumber) {
  let turnUserId = initialTurnUserId;
  let turnNumber = initialTurnNumber;
  for (let i = 0; i < 40; i += 1) {
    const roller = clientsById.get(turnUserId);
    const res = await roller.request('roll_dice', { roomCode, turnNumber });
    assert.equal(res.type, 'roll_dice_ok');
    if (res.newPosition === 30) {
      return roller;
    }
    const deadline = Date.now() + 2000;
    while ((!roller.state.lastDice || roller.state.lastDice.turnNumber !== turnNumber) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 5));
    }
    turnUserId = roller.state.lastDice.nextTurnUserId;
    turnNumber = roller.state.lastDice.nextTurnNumber;
  }
  throw new Error('Game did not finish in 40 turns');
}

test('Admin Control: Admin login and per-room predetermined winner seat', async (t) => {
  const pool = getPool();
  const runTag = crypto.randomBytes(3).toString('hex');
  const createdUsers = [];
  const createdRooms = [];

  if (!config.auth.sharedSecret) {
    config.auth.sharedSecret = 'admin_test_secret_0123456789abcdef';
  }

  let server;
  try {
    server = await startServer({ host: '127.0.0.1', port: 0 });
  } catch (err) {
    t.skip(`MySQL/WS not available: ${err.message}`);
    return;
  }

  try {
    // Verify Apache admin-login page reachable
    const adminPageRes = await fetch(`${BASE_URL}/pages/admin-login.php`);
    assert.equal(adminPageRes.status, 200);
    const adminHtml = await adminPageRes.text();
    const csrfMatch = /<meta\s+name="csrf-token"\s+content="([^"]+)"/i.exec(adminHtml);
    assert.ok(csrfMatch);

    // Seed 4 players + 1 temporary admin user via DB/register
    const jar = new CookieJar();
    const regPage = await fetchJar(jar, 'pages/register.php');
    const regCsrf = /<meta\s+name="csrf-token"\s+content="([^"]+)"/i.exec(await regPage.text())[1];

    const playerName = `adm_pl_${runTag}`;
    const regRes = await fetchJar(jar, 'api/auth/register.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': regCsrf },
      body: JSON.stringify({ username: playerName, password: 'Password123!', confirm_password: 'Password123!' }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    createdUsers.push(regJson.user.id);

    // Normal player must be rejected by api/admin/rooms.php (403) and api/admin/login.php (403)
    const deniedRooms = await fetchJar(jar, 'api/admin/rooms.php');
    assert.equal(deniedRooms.status, 403);

    const adminJar = new CookieJar();
    const admLoginPage = await fetchJar(adminJar, 'pages/admin-login.php');
    let admCsrf = /<meta\s+name="csrf-token"\s+content="([^"]+)"/i.exec(await admLoginPage.text())[1];

    const playerToAdminLogin = await fetchJar(adminJar, 'api/admin/login.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': admCsrf },
      body: JSON.stringify({ username: playerName, password: 'Password123!' }),
    });
    assert.equal(playerToAdminLogin.status, 403);

    // Log in as seeded admin ('admin' / 'Admin1234!')
    const adminLoginRes = await fetchJar(adminJar, 'api/admin/login.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': admCsrf },
      body: JSON.stringify({ username: 'admin', password: 'Admin1234!' }),
    });
    assert.equal(adminLoginRes.status, 200);
    admCsrf = (await adminLoginRes.json()).csrf_token;

    // Seed 4 WS players (2 for Room A, 2 for Room B)
    const wsUsers = [];
    const now = Math.floor(Date.now() / 1000);
    for (let i = 1; i <= 4; i += 1) {
      const uname = `adm_ws_${runTag}_${i}`;
      const [ins] = await pool.execute(
        'INSERT INTO users (username, password_hash) VALUES (?, ?)',
        [uname, '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234']
      );
      const id = Number(ins.insertId);
      createdUsers.push(id);
      const token = signWsToken({ sub: id, username: uname, iat: now, exp: now + 600 }, config.auth.sharedSecret);
      const ws = await connectWs(server.port, token);
      ws.userId = id;
      wsUsers.push(ws);
    }

    // Room A: Seat 1 & Seat 2 -> Admin picks Player #2
    const roomA = (await wsUsers[0].request('create_room', { roomName: 'Admin Room A', maxPlayers: 4 })).room.roomCode;
    createdRooms.push(roomA);
    await wsUsers[1].request('join_room', { roomCode: roomA });

    // Room B: Seat 1 & Seat 2 -> Admin picks Player #1
    const roomB = (await wsUsers[2].request('create_room', { roomName: 'Admin Room B', maxPlayers: 4 })).room.roomCode;
    createdRooms.push(roomB);
    await wsUsers[3].request('join_room', { roomCode: roomB });

    const setARes = await fetchJar(adminJar, 'api/admin/set-winner.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': admCsrf },
      body: JSON.stringify({ room_code: roomA, forced_winner_seat: 2 }),
    });
    assert.equal(setARes.status, 200);

    const setBRes = await fetchJar(adminJar, 'api/admin/set-winner.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': admCsrf },
      body: JSON.stringify({ room_code: roomB, forced_winner_seat: 1 }),
    });
    assert.equal(setBRes.status, 200);

    // Verify api/admin/rooms.php reflects per-room settings
    const admRoomsJson = await (await fetchJar(adminJar, 'api/admin/rooms.php')).json();
    const recA = admRoomsJson.rooms.find((r) => r.room_code === roomA);
    const recB = admRoomsJson.rooms.find((r) => r.room_code === roomB);
    assert.equal(recA.forced_winner_seat, 2);
    assert.equal(recB.forced_winner_seat, 1);

    // Start both rooms and verify Seat 2 wins Room A while Seat 1 wins Room B
    await wsUsers[0].request('start_game', { roomCode: roomA });
    const stateA = (await wsUsers[0].request('get_room_state', { roomCode: roomA })).room;
    const winnerA = await playToFinish(
      new Map([[wsUsers[0].userId, wsUsers[0]], [wsUsers[1].userId, wsUsers[1]]]),
      roomA,
      stateA.gameSession.currentTurnUserId,
      stateA.gameSession.turnNumber
    );
    assert.equal(winnerA.userId, wsUsers[1].userId, 'Room A must be won by Player #2');

    await wsUsers[2].request('start_game', { roomCode: roomB });
    const stateB = (await wsUsers[2].request('get_room_state', { roomCode: roomB })).room;
    const winnerB = await playToFinish(
      new Map([[wsUsers[2].userId, wsUsers[2]], [wsUsers[3].userId, wsUsers[3]]]),
      roomB,
      stateB.gameSession.currentTurnUserId,
      stateB.gameSession.turnNumber
    );
    assert.equal(winnerB.userId, wsUsers[2].userId, 'Room B must be won by Player #1');

    for (const ws of wsUsers) ws.close();
  } finally {
    if (createdRooms.length > 0) {
      await pool.query('DELETE FROM rooms WHERE room_code IN (?)', [createdRooms]).catch(() => {});
    }
    if (createdUsers.length > 0) {
      await pool.query('DELETE FROM users WHERE id IN (?)', [createdUsers]).catch(() => {});
    }
    await server.shutdown();
    await closePool();
  }
});
