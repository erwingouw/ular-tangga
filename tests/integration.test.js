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

function connectClient(port, token, query = '') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${query}`);
    const events = [];
    const pending = new Map();
    let seq = 1;

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      events.push(msg);
      if (msg.requestId && pending.has(msg.requestId)) {
        const p = pending.get(msg.requestId);
        pending.delete(msg.requestId);
        p.resolve(msg);
      }
    });

    ws.on('error', reject);

    ws.request = (type, payload = {}) => {
      const requestId = `t_${seq++}`;
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          rej(new Error(`Timeout waiting for response to ${type}`));
        }, 5000);
        pending.set(requestId, {
          resolve: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
        ws.send(JSON.stringify({ type, ...payload, requestId }));
      });
    };

    ws.events = events;
    ws.once('open', async () => {
      if (!token) {
        resolve(ws);
        return;
      }
      const authRes = await ws.request('auth', { token });
      resolve({ ws, authRes });
    });
  });
}

test('Integration: Full WebSocket + MySQL multiplayer lifecycle', async (t) => {
  const pool = getPool();
  const runTag = crypto.randomBytes(3).toString('hex');
  const createdUserIds = [];
  const createdRoomCodes = [];

  if (!config.auth.sharedSecret) {
    config.auth.sharedSecret = 'integration_test_secret_0123456789abcdef';
  }

  let server;
  try {
    server = await startServer({ host: '127.0.0.1', port: 0 });
  } catch (err) {
    t.skip(`MySQL not reachable for integration test: ${err.message}`);
    return;
  }

  const port = server.port;

  try {
    // Seed 3 temporary test users in MySQL
    const users = [];
    for (let i = 1; i <= 3; i += 1) {
      const username = `test_${runTag}_p${i}`;
      const [res] = await pool.execute(
        'INSERT INTO users (username, password_hash) VALUES (?, ?)',
        [username, '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234']
      );
      const id = Number(res.insertId);
      createdUserIds.push(id);
      const now = Math.floor(Date.now() / 1000);
      const token = signWsToken({ sub: id, username, iat: now, exp: now + 600 }, config.auth.sharedSecret);
      users.push({ id, username, token });
    }

    // 1. Reject token in URL
    const urlTokenWs = await connectClient(port, null, '?token=abc');
    await new Promise((r) => urlTokenWs.once('close', r));

    // 2. Reject invalid auth token
    const badWs = await connectClient(port, null);
    const badAuth = await badWs.request('auth', { token: 'invalid.token' });
    assert.equal(badAuth.type, 'error');
    assert.equal(badAuth.code, 'AUTH_FAILED');

    // 3. Connect 3 valid players
    const c1 = await connectClient(port, users[0].token);
    const c2 = await connectClient(port, users[1].token);
    const c3 = await connectClient(port, users[2].token);

    assert.equal(c1.authRes.type, 'auth_ok');

    // 4. Create room & enforce single active room
    const createRes = await c1.ws.request('create_room', { roomName: 'Test Race', maxPlayers: 2 });
    assert.equal(createRes.type, 'room_created');
    const roomCode = createRes.room.roomCode;
    createdRoomCodes.push(roomCode);

    const dupCreate = await c1.ws.request('create_room', { roomName: 'Second Room' });
    assert.equal(dupCreate.type, 'error');
    assert.equal(dupCreate.code, 'ALREADY_IN_ROOM');

    // 5. Non-host cannot start, <2 cannot start
    const tooFew = await c1.ws.request('start_game', { roomCode });
    assert.equal(tooFew.code, 'NOT_ENOUGH_PLAYERS');

    // 6. Player 2 joins; Player 3 rejected because maxPlayers=2
    const join2 = await c2.ws.request('join_room', { roomCode });
    assert.equal(join2.type, 'room_joined');
    assert.equal(join2.room.players.length, 2);

    const join3 = await c3.ws.request('join_room', { roomCode });
    assert.equal(join3.type, 'error');
    assert.equal(join3.code, 'ROOM_FULL');

    // Non-host start rejected
    const nonHostStart = await c2.ws.request('start_game', { roomCode });
    assert.equal(nonHostStart.code, 'NOT_HOST');

    // 7. Chat test + room isolation
    const chatRes = await c1.ws.request('chat_message', { roomCode, text: '<script>alert(1)</script> Halo!' });
    assert.equal(chatRes.type, 'chat_sent');
    await new Promise((r) => setTimeout(r, 60));
    const c2Chat = c2.ws.events.find((e) => e.type === 'chat_message');
    assert.ok(c2Chat);
    assert.equal(c2Chat.message.text, '<script>alert(1)</script> Halo!');
    assert.equal(c3.ws.events.some((e) => e.type === 'chat_message'), false);

    // 8. Start game
    const startRes = await c1.ws.request('start_game', { roomCode });
    assert.equal(startRes.type, 'start_game_ok');
    await new Promise((r) => setTimeout(r, 60));

    const startEv = c1.ws.events.find((e) => e.type === 'game_started');
    assert.ok(startEv);
    let currentTurnUserId = startEv.firstTurnUserId;
    let turnNumber = 1;

    // 9. Non-turn player roll rejected
    const nonTurnClient = currentTurnUserId === users[0].id ? c2.ws : c1.ws;
    const wrongTurnRes = await nonTurnClient.request('roll_dice', { roomCode, turnNumber });
    assert.equal(wrongTurnRes.code, 'NOT_YOUR_TURN');

    // 10. Simultaneous double roll on active turn -> only 1 succeeds
    const activeClient = currentTurnUserId === users[0].id ? c1.ws : c2.ws;
    const [rA, rB] = await Promise.all([
      activeClient.request('roll_dice', { roomCode, turnNumber }),
      activeClient.request('roll_dice', { roomCode, turnNumber }),
    ]);
    const okRolls = [rA, rB].filter((r) => r.type === 'roll_dice_ok');
    const errRolls = [rA, rB].filter((r) => r.type === 'error');
    assert.equal(okRolls.length, 1);
    assert.equal(errRolls.length, 1);

    // 11. Reconnect test: c2 disconnects and reconnects, keeps membership & position
    c2.ws.close();
    await new Promise((r) => setTimeout(r, 80));
    const c2Reconn = await connectClient(port, users[1].token);
    const stateSync = await c2Reconn.ws.request('get_room_state', { roomCode });
    assert.equal(stateSync.type, 'room_state');
    assert.equal(stateSync.room.players.length, 2);
    assert.equal(stateSync.chatHistory.length, 1);

    // 12. Play until winner
    const clientById = new Map([
      [users[0].id, c1.ws],
      [users[1].id, c2Reconn.ws],
    ]);

    let latestState = stateSync.room;
    currentTurnUserId = latestState.gameSession.currentTurnUserId;
    turnNumber = latestState.gameSession.turnNumber;

    let finished = false;
    for (let step = 0; step < 60 && !finished; step += 1) {
      const roller = clientById.get(currentTurnUserId);
      const rollRes = await roller.request('roll_dice', { roomCode, turnNumber });
      assert.equal(rollRes.type, 'roll_dice_ok');
      assert.ok(rollRes.diceValue >= 1 && rollRes.diceValue <= 6);
      assert.ok(rollRes.newPosition <= 30);

      if (rollRes.newPosition === 30) {
        finished = true;
      } else {
        await new Promise((r) => setTimeout(r, 20));
        const st = await roller.request('get_room_state', { roomCode });
        currentTurnUserId = st.room.gameSession.currentTurnUserId;
        turnNumber = st.room.gameSession.turnNumber;
      }
    }

    assert.equal(finished, true);
    await new Promise((r) => setTimeout(r, 60));

    // Verify DB game_history recorded
    const [histRows] = await pool.execute(
      `SELECT gh.winner_user_id, gh.total_players
       FROM game_history gh
       INNER JOIN game_sessions gs ON gs.id = gh.game_session_id
       INNER JOIN rooms r ON r.id = gs.room_id
       WHERE r.room_code = ?`,
      [roomCode]
    );
    assert.equal(histRows.length, 1);
    assert.equal(Number(histRows[0].total_players), 2);

    c1.ws.close();
    c2Reconn.ws.close();
    c3.ws.close();
  } finally {
    // Clean up test rows so production data stays untouched
    if (createdRoomCodes.length > 0) {
      await pool.query('DELETE FROM rooms WHERE room_code IN (?)', [createdRoomCodes]).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await pool.query('DELETE FROM users WHERE id IN (?)', [createdUserIds]).catch(() => {});
    }
    await server.shutdown();
    await closePool();
  }
});
