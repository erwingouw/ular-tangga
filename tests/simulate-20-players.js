'use strict';

/**
 * Automated 20-Player Multiplayer Load & Synchronization Simulation
 * Tests 2, 5, 10, and 20 concurrent WebSocket clients end-to-end against MySQL.
 */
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

async function spawnClient(port, user) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const pending = new Map();
    let seq = 1;
    const state = { room: null, finishedEvent: null, lastDiceEvent: null, diceEvents: 0 };

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.room) state.room = msg.room;
      if (msg.type === 'dice_rolled') {
        state.diceEvents += 1;
        state.lastDiceEvent = msg;
      }
      if (msg.type === 'game_finished') state.finishedEvent = msg;

      if (msg.requestId && pending.has(msg.requestId)) {
        const p = pending.get(msg.requestId);
        pending.delete(msg.requestId);
        p.resolve(msg);
      }
    });
    ws.on('error', reject);

    ws.request = (type, payload = {}) => {
      const requestId = `sim_${user.id}_${seq++}`;
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          rej(new Error(`Timeout on ${type} for ${user.username}`));
        }, 8000);
        pending.set(requestId, {
          resolve: (m) => {
            clearTimeout(timer);
            res(m);
          },
        });
        ws.send(JSON.stringify({ type, ...payload, requestId }));
      });
    };

    ws.simState = state;
    ws.user = user;
    ws.once('open', async () => {
      const auth = await ws.request('auth', { token: user.token });
      assert.equal(auth.type, 'auth_ok');
      resolve(ws);
    });
  });
}

async function runGroupSimulation(port, clients) {
  for (const c of clients) {
    c.simState.diceEvents = 0;
    c.simState.finishedEvent = null;
    c.simState.lastDiceEvent = null;
    c.simState.room = null;
  }
  const count = clients.length;
  const host = clients[0];

  const createRes = await host.request('create_room', {
    roomName: `Sim ${count} Players`,
    maxPlayers: count,
  });
  assert.equal(createRes.type, 'room_created');
  const roomCode = createRes.room.roomCode;

  // All remaining players join concurrently
  const joinResults = await Promise.all(
    clients.slice(1).map((c) => c.request('join_room', { roomCode }))
  );
  for (const jr of joinResults) {
    assert.equal(jr.type, 'room_joined');
  }

  const stateRes = await host.request('get_room_state', { roomCode });
  assert.equal(stateRes.room.players.length, count);

  const seats = new Set(stateRes.room.players.map((p) => p.seatNumber));
  const colors = new Set(stateRes.room.players.map((p) => p.playerColor));
  assert.equal(seats.size, count);
  assert.equal(colors.size, count);

  const startRes = await host.request('start_game', { roomCode });
  assert.equal(startRes.type, 'start_game_ok');

  let roomState = (await host.request('get_room_state', { roomCode })).room;
  const clientById = new Map(clients.map((c) => [c.user.id, c]));

  let turnUserId = roomState.gameSession.currentTurnUserId;
  let turnNumber = roomState.gameSession.turnNumber;
  let turns = 0;

  while (turns < count * 20) {
    const roller = clientById.get(turnUserId);
    assert.ok(roller, 'Active turn player must exist');

    const rollRes = await roller.request('roll_dice', { roomCode, turnNumber });
    assert.equal(rollRes.type, 'roll_dice_ok', `Unexpected roll response: ${JSON.stringify(rollRes)}`);
    turns += 1;

    if (rollRes.newPosition === 30) {
      break;
    }

    // Wait briefly for broadcast event carrying nextTurnUserId
    const deadline = Date.now() + 2000;
    while (
      (!host.simState.lastDiceEvent || host.simState.lastDiceEvent.turnNumber !== turnNumber) &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.ok(
      host.simState.lastDiceEvent && host.simState.lastDiceEvent.turnNumber === turnNumber,
      'Host must receive dice_rolled broadcast'
    );
    turnUserId = host.simState.lastDiceEvent.nextTurnUserId;
    turnNumber = host.simState.lastDiceEvent.nextTurnNumber;
  }

  await new Promise((r) => setTimeout(r, 100));
  const finalState = (await host.request('get_room_state', { roomCode })).room;
  assert.equal(finalState.status, 'FINISHED');
  assert.ok(finalState.gameSession.winnerUserId);

  // Verify every client received the game_finished broadcast and all dice events
  for (const c of clients) {
    assert.ok(c.simState.finishedEvent, `${c.user.username} missed game_finished`);
    assert.equal(
      c.simState.finishedEvent.winnerUserId,
      finalState.gameSession.winnerUserId
    );
    assert.equal(c.simState.diceEvents >= turns, true, `${c.user.username} missed dice_rolled broadcasts`);
  }

  console.log(
    `[PASS] ${count}-player simulation finished in ${turns} turns. Winner userId=${finalState.gameSession.winnerUserId} (Room ${roomCode})`
  );
  return roomCode;
}

async function main() {
  if (!config.auth.sharedSecret) {
    config.auth.sharedSecret = 'sim20_test_secret_0123456789abcdef0123456789';
  }

  const pool = getPool();
  const server = await startServer({ host: '127.0.0.1', port: 0 });
  const runTag = crypto.randomBytes(3).toString('hex');
  const userIds = [];
  const roomCodes = [];
  const clients = [];

  try {
    const now = Math.floor(Date.now() / 1000);
    const groupSizes = [2, 5, 10, 20];
    const totalUsers = groupSizes.reduce((a, b) => a + b, 0);

    for (let i = 1; i <= totalUsers; i += 1) {
      const username = `sim_${runTag}_p${i}`;
      const [res] = await pool.execute(
        'INSERT INTO users (username, password_hash) VALUES (?, ?)',
        [username, '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234']
      );
      const id = Number(res.insertId);
      userIds.push(id);
      const token = signWsToken({ sub: id, username, iat: now, exp: now + 900 }, config.auth.sharedSecret);
      clients.push(await spawnClient(server.port, { id, username, token }));
    }

    let offset = 0;
    for (const size of groupSizes) {
      const groupClients = clients.slice(offset, offset + size);
      offset += size;
      const code = await runGroupSimulation(server.port, groupClients);
      roomCodes.push(code);
    }

    console.log('All 2, 5, 10, and 20 player multiplayer simulations PASSED.');
  } finally {
    if (roomCodes.length > 0) {
      await pool.query('DELETE FROM rooms WHERE room_code IN (?)', [roomCodes]).catch(() => {});
    }
    if (userIds.length > 0) {
      await pool.query('DELETE FROM users WHERE id IN (?)', [userIds]).catch(() => {});
    }
    await server.shutdown();
    for (const c of clients) {
      try { c.close(); } catch {}
    }
    await closePool();
  }
}

main().catch((err) => {
  console.error('Simulation failed:', err);
  process.exit(1);
});
