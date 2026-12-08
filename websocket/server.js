'use strict';

const http = require('http');
const WebSocket = require('ws');
const config = require('./src/config');
const logger = require('./src/utils/logger');
const { verifyWsToken, isOriginAllowed } = require('./src/auth/tokenVerifier');
const { SlidingWindowRateLimiter } = require('./src/utils/rateLimiter');
const { testConnection, closePool } = require('./src/database/pool');
const { RoomManager } = require('./src/rooms/roomManager');
const { GameEngine } = require('./src/game/gameEngine');
const { saveChatMessage } = require('./src/chat/chatManager');

function sendReply(ws, payload, requestId = null) {
  if (ws.readyState !== WebSocket.OPEN) return;
  const out = requestId ? { ...payload, requestId } : payload;
  ws.send(JSON.stringify(out));
}

function sendError(ws, code, error, extra = {}, requestId = null) {
  sendReply(ws, { type: 'error', code, error, ...extra }, requestId);
}

async function startServer(overrideOpts = {}) {
  const host = overrideOpts.host ?? config.ws.host;
  const port = overrideOpts.port ?? config.ws.port;

  if (!config.auth.sharedSecret) {
    logger.warn('WS_SHARED_SECRET is empty! Set WS_SHARED_SECRET in .env before accepting connections.');
  }

  await testConnection();
  logger.info('Connected to MySQL database pool.');

  const roomManager = new RoomManager();
  await roomManager.initializeOnStartup();
  const gameEngine = new GameEngine(roomManager);
  const rateLimiter = new SlidingWindowRateLimiter();

  const httpServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'lan-board-race-ws', uptime: process.uptime() }));
      return;
    }
    res.writeHead(426, { 'Content-Type': 'text/plain' });
    res.end('WebSocket upgrade required.');
  });

  const wss = new WebSocket.Server({
    server: httpServer,
    maxPayload: config.ws.maxPayloadBytes,
    verifyClient: (info, done) => {
      if (!isOriginAllowed(info.origin, config.ws)) {
        logger.warn('Rejected WebSocket connection from disallowed origin', { origin: info.origin });
        done(false, 403, 'Forbidden Origin');
        return;
      }
      done(true);
    },
  });

  wss.on('error', (err) => {
    // Handled by httpServer listen promise or logged cleanly
    if (err && err.code !== 'EADDRINUSE') {
      logger.warn('WebSocket server error', { code: err.code, message: err.message });
    }
  });

  wss.on('connection', (ws, req) => {
    // Reject if someone attempts to pass token in URL
    if (req.url && req.url.includes('token=')) {
      sendError(ws, 'TOKEN_IN_URL_FORBIDDEN', 'Token tidak boleh dikirim melalui URL.');
      ws.close(4001, 'Token in URL is not allowed');
      return;
    }

    ws.isAlive = true;
    ws.user = null;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const authTimer = setTimeout(() => {
      if (!ws.user && ws.readyState === WebSocket.OPEN) {
        sendError(ws, 'AUTH_TIMEOUT', 'Autentikasi WebSocket melebihi batas waktu.');
        ws.close(4002, 'Authentication timeout');
      }
    }, config.ws.authTimeoutMs);
    if (authTimer.unref) authTimer.unref();

    ws.on('message', async (rawData, isBinary) => {
      if (isBinary) {
        sendError(ws, 'INVALID_FORMAT', 'Format pesan biner tidak didukung.');
        return;
      }

      let msg;
      try {
        msg = JSON.parse(rawData.toString('utf8'));
      } catch {
        sendError(ws, 'INVALID_JSON', 'Format pesan JSON tidak valid.');
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        sendError(ws, 'INVALID_MESSAGE', 'Tipe pesan WebSocket tidak valid.');
        return;
      }

      const requestId = typeof msg.requestId === 'string' || typeof msg.requestId === 'number'
        ? msg.requestId
        : null;

      try {
        // First message MUST be auth
        if (!ws.user) {
          if (msg.type !== 'auth') {
            sendError(ws, 'UNAUTHENTICATED', 'Koneksi harus diautentikasi terlebih dahulu.', {}, requestId);
            return;
          }

          const verified = verifyWsToken(msg.token, config.auth.sharedSecret);
          if (!verified.valid) {
            sendError(ws, 'AUTH_FAILED', verified.error, {}, requestId);
            ws.close(4003, 'Authentication failed');
            return;
          }

          clearTimeout(authTimer);
          ws.user = verified.user;

          const regResult = await roomManager.registerConnection(ws.user, ws);
          sendReply(
            ws,
            {
              type: 'auth_ok',
              user: ws.user,
              activeRoom: regResult.activeRoom,
            },
            requestId
          );
          return;
        }

        const user = ws.user;

        if (msg.type === 'ping_app') {
          sendReply(ws, { type: 'pong_app', ts: Date.now() }, requestId);
          return;
        }

        // General action rate limit: max 30 actions per 5 seconds per user
        if (!rateLimiter.allow(`act:${user.id}`, 30, 5000)) {
          sendError(ws, 'RATE_LIMITED', 'Terlalu banyak aksi dalam waktu singkat. Tunggu sebentar.', {}, requestId);
          return;
        }

        switch (msg.type) {
          case 'create_room': {
            const res = await roomManager.createRoom(user, {
              roomName: msg.roomName,
              maxPlayers: msg.maxPlayers,
            });
            if (!res.ok) {
              sendError(ws, res.code, res.error, { activeRoomCode: res.activeRoomCode || null }, requestId);
              return;
            }
            sendReply(
              ws,
              { type: 'room_created', room: res.room, chatHistory: res.chatHistory },
              requestId
            );
            break;
          }

          case 'join_room': {
            const res = await roomManager.joinRoom(user, msg.roomCode);
            if (!res.ok) {
              sendError(ws, res.code, res.error, { activeRoomCode: res.activeRoomCode || null }, requestId);
              return;
            }
            sendReply(
              ws,
              {
                type: 'room_joined',
                reconnected: res.reconnected,
                room: res.room,
                chatHistory: res.chatHistory,
              },
              requestId
            );
            break;
          }

          case 'get_room_state': {
            const res = await roomManager.getRoomState(user, msg.roomCode);
            if (!res.ok) {
              sendError(ws, res.code, res.error, {}, requestId);
              return;
            }
            sendReply(
              ws,
              {
                type: 'room_state',
                room: res.room,
                chatHistory: res.chatHistory,
              },
              requestId
            );
            break;
          }

          case 'leave_room': {
            const res = await roomManager.leaveRoom(user, msg.roomCode);
            if (!res.ok) {
              sendError(ws, res.code, res.error, {}, requestId);
              return;
            }
            sendReply(ws, { type: 'room_left', roomCode: res.roomCode }, requestId);
            break;
          }

          case 'start_game': {
            const res = await gameEngine.startGame(user, msg.roomCode);
            if (!res.ok) {
              sendError(ws, res.code, res.error, {}, requestId);
              return;
            }
            sendReply(ws, { type: 'start_game_ok', roomCode: res.room.roomCode }, requestId);
            break;
          }

          case 'roll_dice': {
            const res = await gameEngine.rollDice(user, msg.roomCode, msg.turnNumber);
            if (!res.ok) {
              sendError(ws, res.code, res.error, {}, requestId);
              return;
            }
            sendReply(
              ws,
              {
                type: 'roll_dice_ok',
                diceValue: res.diceValue,
                previousPosition: res.previousPosition,
                newPosition: res.newPosition,
                turnNumber: res.turnNumber,
              },
              requestId
            );
            break;
          }

          case 'chat_message': {
            if (!rateLimiter.allow(`chat:${user.id}`, 5, 5000)) {
              sendError(
                ws,
                'CHAT_RATE_LIMITED',
                'Anda mengirim pesan terlalu cepat. Tunggu beberapa detik.',
                {},
                requestId
              );
              return;
            }
            const code = String(msg.roomCode || '').trim().toUpperCase();
            if (!/^[A-Z0-9]{6}$/.test(code)) {
              sendError(ws, 'INVALID_ROOM_CODE', 'Kode room tidak valid.', {}, requestId);
              return;
            }
            const room = await roomManager.loadRoomFromDb(code);
            if (!room) {
              sendError(ws, 'ROOM_NOT_FOUND', 'Room tidak ditemukan.', {}, requestId);
              return;
            }
            if (!room.players.some((p) => p.userId === user.id)) {
              sendError(ws, 'NOT_ROOM_MEMBER', 'Anda tidak berada dalam room ini.', {}, requestId);
              return;
            }
            const saved = await saveChatMessage(room.id, user.id, user.username, msg.text);
            if (!saved.ok) {
              sendError(ws, 'INVALID_CHAT', saved.error, {}, requestId);
              return;
            }
            roomManager.broadcastToRoom(code, {
              type: 'chat_message',
              roomCode: code,
              message: saved.message,
            });
            sendReply(ws, { type: 'chat_sent', messageId: saved.message.id }, requestId);
            break;
          }

          default:
            sendError(ws, 'UNKNOWN_EVENT', `Perintah '${msg.type}' tidak dikenali.`, {}, requestId);
        }
      } catch (err) {
        logger.error('WebSocket message handling error', {
          type: msg.type,
          userId: ws.user?.id,
          message: err.message,
        });
        sendError(
          ws,
          'INTERNAL_ERROR',
          'Terjadi gangguan pada server permainan. Coba lagi.',
          {},
          requestId
        );
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (ws.user) {
        roomManager.handleDisconnect(ws.user, ws).catch((err) => {
          logger.error('handleDisconnect error', { userId: ws.user?.id, message: err.message });
        });
      }
    });

    ws.on('error', (err) => {
      logger.warn('WebSocket socket error', { message: err.message });
    });
  });

  // Heartbeat ping/pong to detect dead connections
  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
    rateLimiter.cleanup();
  }, config.ws.heartbeatIntervalMs);
  if (heartbeatInterval.unref) heartbeatInterval.unref();

  const listenWithOpts = (listenOpts) =>
    new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(listenOpts, () => {
        httpServer.removeListener('error', reject);
        resolve();
      });
    });

  try {
    if (host === '0.0.0.0') {
      try {
        await listenWithOpts({ port, host: '::', ipv6Only: false });
      } catch (err) {
        if (err && err.code === 'EADDRINUSE') {
          throw err;
        }
        await listenWithOpts({ port, host: '0.0.0.0' });
      }
    } else {
      await listenWithOpts({ port, host });
    }
  } catch (err) {
    clearInterval(heartbeatInterval);
    await new Promise((resolve) => wss.close(() => resolve())).catch(() => {});
    await closePool().catch(() => {});
    throw err;
  }

  const addr = httpServer.address();
  logger.info(`LAN Ular Tangga WebSocket server listening on ws://${host}:${addr.port} (bound ${addr.address})`);

  async function shutdown() {
    roomManager.prepareShutdown();
    clearInterval(heartbeatInterval);
    for (const client of wss.clients) {
      client.close(1001, 'Server shutting down');
    }
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => httpServer.close(() => resolve()));
    await Promise.allSettled([...roomManager.roomLocks.values()]);
    await closePool();
    logger.info('WebSocket server stopped cleanly.');
  }

  return { httpServer, wss, roomManager, gameEngine, shutdown, port: addr.port };
}

function runCli() {
  startServer()
    .then(({ shutdown }) => {
      const handleSignal = (sig) => {
        logger.info(`Received ${sig}, shutting down...`);
        shutdown()
          .then(() => process.exit(0))
          .catch(() => process.exit(1));
      };
      process.on('SIGINT', () => handleSignal('SIGINT'));
      process.on('SIGTERM', () => handleSignal('SIGTERM'));
    })
    .catch((err) => {
      if (err && err.code === 'EADDRINUSE') {
        logger.warn(
          `Port ${config.ws.port} sudah digunakan (server WebSocket kemungkinan sudah aktif). Jalankan stop-server.bat terlebih dahulu jika ingin restart.`
        );
        process.exit(1);
      }
      logger.error('Failed to start WebSocket server', { code: err?.code, message: err?.message });
      process.exit(1);
    });
}

if (require.main === module) {
  runCli();
}

module.exports = { startServer, runCli };
