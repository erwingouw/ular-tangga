'use strict';

const crypto = require('crypto');
const WebSocket = require('ws');
const config = require('../config');
const logger = require('../utils/logger');
const { getColorForSeat } = require('../utils/colors');
const { getPool, withTransaction } = require('../database/pool');
const { getRecentChatMessages } = require('../chat/chatManager');

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

class RoomManager {
  constructor() {
    /** @type {Map<string, object>} roomCode -> room object */
    this.roomsByCode = new Map();
    /** @type {Map<number, string>} userId -> active roomCode */
    this.userRoomMap = new Map();
    /** @type {Map<number, Set<WebSocket>>} userId -> connected sockets */
    this.userSockets = new Map();
    /** @type {Map<string, Promise<any>>} roomCode -> tail promise for mutex */
    this.roomLocks = new Map();
    /** @type {Map<string, NodeJS.Timeout>} */
    this.hostTimers = new Map();
    /** @type {Map<string, NodeJS.Timeout>} */
    this.turnTimers = new Map();
    /** @type {Map<number, NodeJS.Timeout>} pending offline debounce timers */
    this.offlineGraceTrackers = new Map();
    /** @type {Function|null} */
    this.onTurnGraceExpired = null;
    this.shuttingDown = false;
  }

  prepareShutdown() {
    this.shuttingDown = true;
    for (const timer of this.hostTimers.values()) clearTimeout(timer);
    for (const timer of this.turnTimers.values()) clearTimeout(timer);
    this.hostTimers.clear();
    this.turnTimers.clear();
  }

  setTurnGraceExpiredHandler(fn) {
    this.onTurnGraceExpired = fn;
  }

  async initializeOnStartup() {
    const pool = getPool();
    await pool.execute(
      `UPDATE room_players rp
       INNER JOIN rooms r ON r.id = rp.room_id
       SET rp.connection_status = 'OFFLINE'
       WHERE r.status IN ('WAITING', 'PLAYING') AND rp.connection_status = 'ONLINE'`
    );
    logger.info('Reset stale ONLINE statuses on startup.');
  }

  withRoomLock(roomCode, work) {
    const key = String(roomCode || '').toUpperCase();
    const prev = this.roomLocks.get(key) || Promise.resolve();
    const next = prev.then(work, work);
    const cleanup = next.finally(() => {
      if (this.roomLocks.get(key) === cleanup) {
        this.roomLocks.delete(key);
      }
    });
    this.roomLocks.set(key, cleanup);
    return next;
  }

  sendToSocket(ws, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  sendToUser(userId, payload) {
    const sockets = this.userSockets.get(Number(userId));
    if (!sockets) return;
    const raw = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(raw);
      }
    }
  }

  broadcastToRoom(roomCode, payload, excludeUserId = null) {
    const room = this.roomsByCode.get(String(roomCode).toUpperCase());
    if (!room) return;
    const raw = JSON.stringify(payload);
    for (const player of room.players) {
      if (excludeUserId !== null && player.userId === excludeUserId) continue;
      const sockets = this.userSockets.get(player.userId);
      if (!sockets) continue;
      for (const ws of sockets) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(raw);
        }
      }
    }
  }

  serializeRoom(room) {
    return {
      id: room.id,
      roomCode: room.roomCode,
      roomName: room.roomName,
      hostUserId: room.hostUserId,
      status: room.status,
      maxPlayers: room.maxPlayers,
      createdAt: room.createdAt,
      startedAt: room.startedAt,
      finishedAt: room.finishedAt,
      players: room.players
        .slice()
        .sort((a, b) => a.seatNumber - b.seatNumber)
        .map((p) => ({
          userId: p.userId,
          username: p.username,
          seatNumber: p.seatNumber,
          position: p.position,
          playerColor: p.playerColor,
          connectionStatus: p.connectionStatus,
          isHost: p.userId === room.hostUserId,
          offlinePastGrace: Boolean(p.offlinePastGrace),
        })),
      gameSession: room.gameSession
        ? {
            id: room.gameSession.id,
            status: room.gameSession.status,
            currentTurnUserId: room.gameSession.currentTurnUserId,
            turnNumber: room.gameSession.turnNumber,
            winnerUserId: room.gameSession.winnerUserId,
            startedAt: room.gameSession.startedAt,
            finishedAt: room.gameSession.finishedAt,
            turnGraceEndsAt: room.turnGraceEndsAt || null,
          }
        : null,
    };
  }

  /**
   * Load room + players + gameSession from MySQL into memory if not already cached.
   */
  async loadRoomFromDb(roomCode) {
    const code = String(roomCode || '').trim().toUpperCase();
    if (!code) return null;

    if (this.roomsByCode.has(code)) {
      return this.roomsByCode.get(code);
    }

    const pool = getPool();
    const [roomRows] = await pool.execute(
      `SELECT id, room_code, room_name, host_user_id, status, max_players, created_at, started_at, finished_at
       FROM rooms WHERE room_code = ? LIMIT 1`,
      [code]
    );
    if (roomRows.length === 0) {
      return null;
    }

    const r = roomRows[0];
    const [playerRows] = await pool.execute(
      `SELECT rp.user_id, u.username, rp.seat_number, rp.position, rp.player_color, rp.connection_status, rp.last_seen_at
       FROM room_players rp
       INNER JOIN users u ON u.id = rp.user_id
       WHERE rp.room_id = ?
       ORDER BY rp.seat_number ASC`,
      [r.id]
    );

    const [sessionRows] = await pool.execute(
      `SELECT id, status, current_turn_user_id, turn_number, winner_user_id, started_at, finished_at
       FROM game_sessions WHERE room_id = ? LIMIT 1`,
      [r.id]
    );

    const players = playerRows.map((p) => {
      const hasLiveSocket = (this.userSockets.get(Number(p.user_id))?.size || 0) > 0;
      const status = hasLiveSocket ? 'ONLINE' : String(p.connection_status || 'OFFLINE');
      return {
        userId: Number(p.user_id),
        username: String(p.username),
        seatNumber: Number(p.seat_number),
        position: Number(p.position),
        playerColor: String(p.player_color),
        connectionStatus: status,
        offlineSince: status === 'OFFLINE' ? Date.now() : null,
        offlinePastGrace: false,
      };
    });

    const gs = sessionRows.length > 0 ? sessionRows[0] : null;
    const room = {
      id: Number(r.id),
      roomCode: String(r.room_code),
      roomName: String(r.room_name),
      hostUserId: Number(r.host_user_id),
      status: String(r.status),
      maxPlayers: Number(r.max_players),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      startedAt: r.started_at ? (r.started_at instanceof Date ? r.started_at.toISOString() : String(r.started_at)) : null,
      finishedAt: r.finished_at ? (r.finished_at instanceof Date ? r.finished_at.toISOString() : String(r.finished_at)) : null,
      players,
      gameSession: gs
        ? {
            id: Number(gs.id),
            status: String(gs.status),
            currentTurnUserId: gs.current_turn_user_id ? Number(gs.current_turn_user_id) : null,
            turnNumber: Number(gs.turn_number),
            winnerUserId: gs.winner_user_id ? Number(gs.winner_user_id) : null,
            startedAt: gs.started_at instanceof Date ? gs.started_at.toISOString() : String(gs.started_at),
            finishedAt: gs.finished_at ? (gs.finished_at instanceof Date ? gs.finished_at.toISOString() : String(gs.finished_at)) : null,
          }
        : null,
      turnGraceEndsAt: null,
    };

    this.roomsByCode.set(room.roomCode, room);
    if (room.status === 'WAITING' || room.status === 'PLAYING') {
      for (const p of room.players) {
        this.userRoomMap.set(p.userId, room.roomCode);
      }
    }
    return room;
  }

  async findUserActiveRoomCode(userId) {
    const cached = this.userRoomMap.get(Number(userId));
    if (cached) {
      const room = await this.loadRoomFromDb(cached);
      if (room && (room.status === 'WAITING' || room.status === 'PLAYING')) {
        if (room.players.some((p) => p.userId === Number(userId))) {
          return room.roomCode;
        }
      }
      this.userRoomMap.delete(Number(userId));
    }

    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT r.room_code
       FROM room_players rp
       INNER JOIN rooms r ON r.id = rp.room_id
       WHERE rp.user_id = ? AND r.status IN ('WAITING', 'PLAYING')
       ORDER BY r.id DESC
       LIMIT 1`,
      [userId]
    );
    if (rows.length === 0) return null;
    const code = String(rows[0].room_code);
    await this.loadRoomFromDb(code);
    this.userRoomMap.set(Number(userId), code);
    return code;
  }

  /**
   * Register an authenticated WebSocket for userId.
   */
  async registerConnection(user, ws) {
    const userId = Number(user.id);
    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(ws);

    const activeCode = await this.findUserActiveRoomCode(userId);
    if (!activeCode) {
      return { activeRoom: null };
    }

    return this.withRoomLock(activeCode, async () => {
      const room = await this.loadRoomFromDb(activeCode);
      if (!room || (room.status !== 'WAITING' && room.status !== 'PLAYING')) {
        return { activeRoom: null };
      }

      const player = room.players.find((p) => p.userId === userId);
      if (!player) {
        return { activeRoom: null };
      }

      const wasOffline = player.connectionStatus !== 'ONLINE';
      player.connectionStatus = 'ONLINE';
      player.offlineSince = null;
      player.offlinePastGrace = false;

      const pool = getPool();
      await pool.execute(
        `UPDATE room_players SET connection_status = 'ONLINE', last_seen_at = NOW()
         WHERE room_id = ? AND user_id = ?`,
        [room.id, userId]
      );

      // Clear grace timers if applicable
      if (room.hostUserId === userId) {
        this.clearHostTimer(room.roomCode);
      }
      if (room.gameSession && room.gameSession.currentTurnUserId === userId) {
        this.clearTurnTimer(room.roomCode);
        if (room.turnGraceEndsAt) {
          room.turnGraceEndsAt = null;
          this.broadcastToRoom(room.roomCode, {
            type: 'turn_grace_cleared',
            roomCode: room.roomCode,
            userId,
            username: player.username,
          });
        }
      }

      if (wasOffline) {
        this.broadcastToRoom(
          room.roomCode,
          {
            type: 'player_status',
            roomCode: room.roomCode,
            userId,
            username: player.username,
            connectionStatus: 'ONLINE',
          },
          userId
        );
      }

      return { activeRoom: this.serializeRoom(room) };
    });
  }

  /**
   * Handle socket disconnection for userId.
   */
  async handleDisconnect(user, ws) {
    if (!user || this.shuttingDown) return;
    const userId = Number(user.id);
    const set = this.userSockets.get(userId);
    if (set) {
      set.delete(ws);
      if (set.size > 0) {
        // Still has another open tab/socket
        return;
      }
      this.userSockets.delete(userId);
    }

    const activeCode = await this.findUserActiveRoomCode(userId);
    if (!activeCode) return;

    await this.withRoomLock(activeCode, async () => {
      if (this.shuttingDown) return;
      // Double-check user didn't reconnect while waiting for lock
      if ((this.userSockets.get(userId)?.size || 0) > 0) {
        return;
      }

      const room = await this.loadRoomFromDb(activeCode);
      if (!room || (room.status !== 'WAITING' && room.status !== 'PLAYING')) {
        return;
      }

      const player = room.players.find((p) => p.userId === userId);
      if (!player) return;

      player.connectionStatus = 'OFFLINE';
      player.offlineSince = Date.now();

      if (this.shuttingDown) return;
      const pool = getPool();
      await pool.execute(
        `UPDATE room_players SET connection_status = 'OFFLINE', last_seen_at = NOW()
         WHERE room_id = ? AND user_id = ?`,
        [room.id, userId]
      );

      this.broadcastToRoom(room.roomCode, {
        type: 'player_status',
        roomCode: room.roomCode,
        userId,
        username: player.username,
        connectionStatus: 'OFFLINE',
      });

      const anyOnline = room.players.some((p) => p.connectionStatus === 'ONLINE');
      if (!anyOnline) {
        // Pause timers if everyone disconnected — keep state intact!
        this.clearHostTimer(room.roomCode);
        this.clearTurnTimer(room.roomCode);
        room.turnGraceEndsAt = null;
        logger.info('All players offline; preserving room state', { roomCode: room.roomCode });
        return;
      }

      if (room.hostUserId === userId) {
        this.scheduleHostTransfer(room.roomCode, userId);
      }

      if (
        room.status === 'PLAYING' &&
        room.gameSession &&
        room.gameSession.currentTurnUserId === userId
      ) {
        this.scheduleTurnGrace(room.roomCode, userId);
      }
    });
  }

  clearHostTimer(roomCode) {
    const t = this.hostTimers.get(roomCode);
    if (t) {
      clearTimeout(t);
      this.hostTimers.delete(roomCode);
    }
  }

  clearTurnTimer(roomCode) {
    const t = this.turnTimers.get(roomCode);
    if (t) {
      clearTimeout(t);
      this.turnTimers.delete(roomCode);
    }
  }

  scheduleHostTransfer(roomCode, disconnectedHostId) {
    this.clearHostTimer(roomCode);
    const delay = config.game.reconnectGraceMs;
    const timer = setTimeout(() => {
      this.hostTimers.delete(roomCode);
      this.withRoomLock(roomCode, async () => {
        const room = this.roomsByCode.get(roomCode);
        if (!room || (room.status !== 'WAITING' && room.status !== 'PLAYING')) return;
        if (room.hostUserId !== disconnectedHostId) return;

        const oldHost = room.players.find((p) => p.userId === disconnectedHostId);
        if (oldHost && oldHost.connectionStatus === 'ONLINE') return;

        const nextHost = room.players
          .slice()
          .sort((a, b) => a.seatNumber - b.seatNumber)
          .find((p) => p.userId !== disconnectedHostId && p.connectionStatus === 'ONLINE');

        if (!nextHost) return;

        room.hostUserId = nextHost.userId;
        const pool = getPool();
        await pool.execute('UPDATE rooms SET host_user_id = ? WHERE id = ?', [
          nextHost.userId,
          room.id,
        ]);

        this.broadcastToRoom(roomCode, {
          type: 'host_changed',
          roomCode,
          newHostUserId: nextHost.userId,
          newHostUsername: nextHost.username,
          reason: 'Host sebelumnya tidak terhubung kembali dalam masa toleransi.',
        });
      }).catch((err) => {
        logger.error('Host transfer timer error', { roomCode, message: err.message });
      });
    }, delay);
    if (timer.unref) timer.unref();
    this.hostTimers.set(roomCode, timer);
  }

  scheduleTurnGrace(roomCode, offlineUserId) {
    this.clearTurnTimer(roomCode);
    const delay = config.game.reconnectGraceMs;
    const room = this.roomsByCode.get(roomCode);
    if (!room) return;

    const endsAt = Date.now() + delay;
    room.turnGraceEndsAt = endsAt;
    const player = room.players.find((p) => p.userId === offlineUserId);

    this.broadcastToRoom(roomCode, {
      type: 'turn_grace_started',
      roomCode,
      userId: offlineUserId,
      username: player ? player.username : 'Player',
      graceMs: delay,
      graceEndsAt: endsAt,
    });

    const timer = setTimeout(() => {
      this.turnTimers.delete(roomCode);
      if (this.onTurnGraceExpired) {
        this.onTurnGraceExpired(roomCode, offlineUserId).catch((err) => {
          logger.error('Turn grace expiry error', { roomCode, message: err.message });
        });
      }
    }, delay);
    if (timer.unref) timer.unref();
    this.turnTimers.set(roomCode, timer);
  }

  async createRoom(user, payload = {}) {
    const userId = Number(user.id);
    const existingCode = await this.findUserActiveRoomCode(userId);
    if (existingCode) {
      return {
        ok: false,
        code: 'ALREADY_IN_ROOM',
        error: `Anda masih terdaftar di room aktif (${existingCode}). Kembali ke room tersebut atau keluar terlebih dahulu.`,
        activeRoomCode: existingCode,
      };
    }

    const rawName = typeof payload.roomName === 'string' ? payload.roomName.trim() : '';
    const roomName = rawName.length >= 2 ? rawName.slice(0, 60) : `Room ${user.username}`;
    let maxPlayers = Number(payload.maxPlayers ?? config.game.maxPlayers);
    if (!Number.isInteger(maxPlayers) || maxPlayers < config.game.minPlayers || maxPlayers > config.game.maxPlayers) {
      maxPlayers = config.game.maxPlayers;
    }

    const pool = getPool();
    let roomCode = '';
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const candidate = generateRoomCode();
      const [rows] = await pool.execute('SELECT id FROM rooms WHERE room_code = ? LIMIT 1', [candidate]);
      if (rows.length === 0 && !this.roomsByCode.has(candidate)) {
        roomCode = candidate;
        break;
      }
    }
    if (!roomCode) {
      return { ok: false, code: 'CODE_GENERATION_FAILED', error: 'Gagal membuat kode room unik.' };
    }

    const color = getColorForSeat(1);
    const created = await withTransaction(async (conn) => {
      const [rRes] = await conn.execute(
        `INSERT INTO rooms (room_code, room_name, host_user_id, status, max_players)
         VALUES (?, ?, ?, 'WAITING', ?)`,
        [roomCode, roomName, userId, maxPlayers]
      );
      const roomId = Number(rRes.insertId);
      await conn.execute(
        `INSERT INTO room_players (room_id, user_id, seat_number, position, player_color, connection_status)
         VALUES (?, ?, 1, 0, ?, 'ONLINE')`,
        [roomId, userId, color]
      );
      return roomId;
    });

    const room = {
      id: created,
      roomCode,
      roomName,
      hostUserId: userId,
      status: 'WAITING',
      maxPlayers,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      players: [
        {
          userId,
          username: user.username,
          seatNumber: 1,
          position: 0,
          playerColor: color,
          connectionStatus: 'ONLINE',
          offlineSince: null,
          offlinePastGrace: false,
        },
      ],
      gameSession: null,
      turnGraceEndsAt: null,
    };

    this.roomsByCode.set(roomCode, room);
    this.userRoomMap.set(userId, roomCode);

    return {
      ok: true,
      room: this.serializeRoom(room),
      chatHistory: [],
    };
  }

  async joinRoom(user, rawRoomCode) {
    const userId = Number(user.id);
    const roomCode = String(rawRoomCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      return { ok: false, code: 'INVALID_ROOM_CODE', error: 'Kode room harus terdiri dari 6 huruf/angka.' };
    }

    const activeCode = await this.findUserActiveRoomCode(userId);
    if (activeCode && activeCode !== roomCode) {
      return {
        ok: false,
        code: 'ALREADY_IN_ROOM',
        error: `Anda masih tergabung dalam room aktif (${activeCode}). Keluar dari room tersebut sebelum bergabung ke room lain.`,
        activeRoomCode: activeCode,
      };
    }

    return this.withRoomLock(roomCode, async () => {
      const room = await this.loadRoomFromDb(roomCode);
      if (!room) {
        return { ok: false, code: 'ROOM_NOT_FOUND', error: `Room ${roomCode} tidak ditemukan.` };
      }

      const existingMember = room.players.find((p) => p.userId === userId);
      if (existingMember) {
        existingMember.connectionStatus = 'ONLINE';
        existingMember.offlineSince = null;
        existingMember.offlinePastGrace = false;

        const pool = getPool();
        await pool.execute(
          `UPDATE room_players SET connection_status = 'ONLINE', last_seen_at = NOW()
           WHERE room_id = ? AND user_id = ?`,
          [room.id, userId]
        );

        if (room.hostUserId === userId) {
          this.clearHostTimer(roomCode);
        }
        if (room.gameSession && room.gameSession.currentTurnUserId === userId) {
          this.clearTurnTimer(roomCode);
          room.turnGraceEndsAt = null;
        }

        const chatHistory = await getRecentChatMessages(room.id);
        this.broadcastToRoom(
          roomCode,
          {
            type: 'player_status',
            roomCode,
            userId,
            username: existingMember.username,
            connectionStatus: 'ONLINE',
          },
          userId
        );

        return {
          ok: true,
          reconnected: true,
          room: this.serializeRoom(room),
          chatHistory,
        };
      }

      if (room.status === 'FINISHED') {
        return { ok: false, code: 'ROOM_FINISHED', error: 'Permainan di room ini sudah selesai.' };
      }
      if (room.status === 'PLAYING') {
        return { ok: false, code: 'ROOM_ALREADY_STARTED', error: 'Permainan sudah dimulai. Pemain baru tidak dapat masuk.' };
      }

      const joinedPlayer = await withTransaction(async (conn) => {
        const [lockedRows] = await conn.execute(
          'SELECT id, status, max_players FROM rooms WHERE id = ? FOR UPDATE',
          [room.id]
        );
        if (lockedRows.length === 0) {
          return { err: { code: 'ROOM_NOT_FOUND', error: 'Room tidak ditemukan.' } };
        }
        if (lockedRows[0].status !== 'WAITING') {
          return { err: { code: 'ROOM_ALREADY_STARTED', error: 'Permainan sudah dimulai.' } };
        }

        const [seatRows] = await conn.execute(
          'SELECT seat_number FROM room_players WHERE room_id = ? ORDER BY seat_number ASC FOR UPDATE',
          [room.id]
        );
        if (seatRows.length >= Number(lockedRows[0].max_players)) {
          return { err: { code: 'ROOM_FULL', error: `Room penuh (maksimal ${lockedRows[0].max_players} pemain).` } };
        }

        const usedSeats = new Set(seatRows.map((s) => Number(s.seat_number)));
        let seatNumber = 1;
        while (usedSeats.has(seatNumber)) {
          seatNumber += 1;
        }
        const playerColor = getColorForSeat(seatNumber);

        await conn.execute(
          `INSERT INTO room_players (room_id, user_id, seat_number, position, player_color, connection_status)
           VALUES (?, ?, ?, 0, ?, 'ONLINE')`,
          [room.id, userId, seatNumber, playerColor]
        );

        return {
          player: {
            userId,
            username: user.username,
            seatNumber,
            position: 0,
            playerColor,
            connectionStatus: 'ONLINE',
            offlineSince: null,
            offlinePastGrace: false,
          },
        };
      });

      if (joinedPlayer.err) {
        return { ok: false, ...joinedPlayer.err };
      }

      room.players.push(joinedPlayer.player);
      this.userRoomMap.set(userId, roomCode);

      const chatHistory = await getRecentChatMessages(room.id);
      const serialized = this.serializeRoom(room);

      this.broadcastToRoom(
        roomCode,
        {
          type: 'player_joined',
          roomCode,
          player: {
            userId: joinedPlayer.player.userId,
            username: joinedPlayer.player.username,
            seatNumber: joinedPlayer.player.seatNumber,
            position: 0,
            playerColor: joinedPlayer.player.playerColor,
            connectionStatus: 'ONLINE',
            isHost: false,
          },
          room: serialized,
        },
        userId
      );

      return {
        ok: true,
        reconnected: false,
        room: serialized,
        chatHistory,
      };
    });
  }

  async getRoomState(user, rawRoomCode) {
    const userId = Number(user.id);
    const roomCode = String(rawRoomCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      return { ok: false, code: 'INVALID_ROOM_CODE', error: 'Kode room tidak valid.' };
    }

    return this.withRoomLock(roomCode, async () => {
      const room = await this.loadRoomFromDb(roomCode);
      if (!room) {
        return { ok: false, code: 'ROOM_NOT_FOUND', error: `Room ${roomCode} tidak ditemukan.` };
      }

      const member = room.players.find((p) => p.userId === userId);
      if (!member) {
        return { ok: false, code: 'NOT_ROOM_MEMBER', error: 'Anda bukan anggota room ini.' };
      }

      member.connectionStatus = 'ONLINE';
      member.offlineSince = null;
      member.offlinePastGrace = false;

      const pool = getPool();
      await pool.execute(
        `UPDATE room_players SET connection_status = 'ONLINE', last_seen_at = NOW()
         WHERE room_id = ? AND user_id = ?`,
        [room.id, userId]
      );

      const chatHistory = await getRecentChatMessages(room.id);
      return {
        ok: true,
        room: this.serializeRoom(room),
        chatHistory,
      };
    });
  }

  async leaveRoom(user, rawRoomCode) {
    const userId = Number(user.id);
    const roomCode = String(rawRoomCode || '').trim().toUpperCase() || (await this.findUserActiveRoomCode(userId));
    if (!roomCode) {
      return { ok: false, code: 'NOT_IN_ROOM', error: 'Anda tidak sedang berada di room manapun.' };
    }

    return this.withRoomLock(roomCode, async () => {
      const room = await this.loadRoomFromDb(roomCode);
      if (!room) {
        this.userRoomMap.delete(userId);
        return { ok: false, code: 'ROOM_NOT_FOUND', error: 'Room tidak ditemukan.' };
      }

      const idx = room.players.findIndex((p) => p.userId === userId);
      if (idx === -1) {
        this.userRoomMap.delete(userId);
        return { ok: false, code: 'NOT_ROOM_MEMBER', error: 'Anda tidak berada di room ini.' };
      }

      if (room.status === 'FINISHED') {
        this.userRoomMap.delete(userId);
        return { ok: true, roomCode, leftFinished: true };
      }

      const leavingPlayer = room.players[idx];

      const outcome = await withTransaction(async (conn) => {
        await conn.execute('SELECT id FROM rooms WHERE id = ? FOR UPDATE', [room.id]);

        if (room.status === 'WAITING') {
          await conn.execute('DELETE FROM room_players WHERE room_id = ? AND user_id = ?', [room.id, userId]);
          const remaining = room.players.filter((p) => p.userId !== userId);

          if (remaining.length === 0) {
            await conn.execute(
              `UPDATE rooms SET status = 'FINISHED', finished_at = NOW() WHERE id = ?`,
              [room.id]
            );
            return { closedEmpty: true, remaining: [] };
          }

          let newHostId = room.hostUserId;
          if (room.hostUserId === userId) {
            const sorted = remaining.slice().sort((a, b) => a.seatNumber - b.seatNumber);
            const onlineCandidate = sorted.find((p) => p.connectionStatus === 'ONLINE') || sorted[0];
            newHostId = onlineCandidate.userId;
            await conn.execute('UPDATE rooms SET host_user_id = ? WHERE id = ?', [newHostId, room.id]);
          }
          return { closedEmpty: false, remaining, newHostId };
        }

        // Leaving during PLAYING
        await conn.execute('DELETE FROM room_players WHERE room_id = ? AND user_id = ?', [room.id, userId]);
        const remaining = room.players.filter((p) => p.userId !== userId);

        if (remaining.length === 0) {
          await conn.execute(
            `UPDATE rooms SET status = 'FINISHED', finished_at = NOW() WHERE id = ?`,
            [room.id]
          );
          if (room.gameSession) {
            await conn.execute(
              `UPDATE game_sessions SET status = 'FINISHED', finished_at = NOW() WHERE id = ?`,
              [room.gameSession.id]
            );
          }
          return { closedEmpty: true, remaining: [] };
        }

        let newHostId = room.hostUserId;
        if (room.hostUserId === userId) {
          const sorted = remaining.slice().sort((a, b) => a.seatNumber - b.seatNumber);
          const onlineCandidate = sorted.find((p) => p.connectionStatus === 'ONLINE') || sorted[0];
          newHostId = onlineCandidate.userId;
          await conn.execute('UPDATE rooms SET host_user_id = ? WHERE id = ?', [newHostId, room.id]);
        }

        if (remaining.length === 1 && room.gameSession) {
          // Last player remaining wins by forfeit
          const winner = remaining[0];
          await conn.execute(
            `UPDATE game_sessions SET status = 'FINISHED', winner_user_id = ?, finished_at = NOW() WHERE id = ?`,
            [winner.userId, room.gameSession.id]
          );
          await conn.execute(
            `UPDATE rooms SET status = 'FINISHED', finished_at = NOW() WHERE id = ?`,
            [room.id]
          );
          await conn.execute(
            `INSERT INTO game_history (game_session_id, winner_user_id, total_players, finished_at)
             VALUES (?, ?, ?, NOW())`,
            [room.gameSession.id, winner.userId, remaining.length + 1]
          );
          return { closedEmpty: false, remaining, newHostId, forfeitWinner: winner };
        }

        let nextTurnUserId = room.gameSession ? room.gameSession.currentTurnUserId : null;
        let nextTurnNumber = room.gameSession ? room.gameSession.turnNumber : 1;
        if (room.gameSession && room.gameSession.currentTurnUserId === userId) {
          const sorted = remaining.slice().sort((a, b) => a.seatNumber - b.seatNumber);
          const candidate =
            sorted.find((p) => p.seatNumber > leavingPlayer.seatNumber && !p.offlinePastGrace) ||
            sorted.find((p) => !p.offlinePastGrace) ||
            sorted[0];
          nextTurnUserId = candidate.userId;
          nextTurnNumber += 1;
          await conn.execute(
            'UPDATE game_sessions SET current_turn_user_id = ?, turn_number = ? WHERE id = ?',
            [nextTurnUserId, nextTurnNumber, room.gameSession.id]
          );
        }

        return {
          closedEmpty: false,
          remaining,
          newHostId,
          nextTurnUserId,
          nextTurnNumber,
        };
      });

      this.userRoomMap.delete(userId);
      room.players = outcome.remaining;

      if (room.hostUserId === userId) {
        this.clearHostTimer(roomCode);
      }
      if (room.gameSession && room.gameSession.currentTurnUserId === userId) {
        this.clearTurnTimer(roomCode);
        room.turnGraceEndsAt = null;
      }

      if (outcome.closedEmpty) {
        room.status = 'FINISHED';
        room.finishedAt = new Date().toISOString();
        this.clearHostTimer(roomCode);
        this.clearTurnTimer(roomCode);
        return { ok: true, roomCode, closedEmpty: true };
      }

      room.hostUserId = outcome.newHostId;

      if (outcome.forfeitWinner) {
        room.status = 'FINISHED';
        room.finishedAt = new Date().toISOString();
        if (room.gameSession) {
          room.gameSession.status = 'FINISHED';
          room.gameSession.winnerUserId = outcome.forfeitWinner.userId;
          room.gameSession.finishedAt = room.finishedAt;
        }
        this.clearHostTimer(roomCode);
        this.clearTurnTimer(roomCode);
        this.userRoomMap.delete(outcome.forfeitWinner.userId);
        this.broadcastToRoom(roomCode, {
          type: 'game_finished',
          roomCode,
          winnerUserId: outcome.forfeitWinner.userId,
          winnerUsername: outcome.forfeitWinner.username,
          reason: `${leavingPlayer.username} keluar dari permainan. ${outcome.forfeitWinner.username} menang!`,
          room: this.serializeRoom(room),
        });
        return { ok: true, roomCode };
      }

      if (room.gameSession && outcome.nextTurnUserId) {
        room.gameSession.currentTurnUserId = outcome.nextTurnUserId;
        room.gameSession.turnNumber = outcome.nextTurnNumber;
      }

      this.broadcastToRoom(roomCode, {
        type: 'player_left',
        roomCode,
        userId,
        username: leavingPlayer.username,
        newHostUserId: room.hostUserId,
        room: this.serializeRoom(room),
      });

      return { ok: true, roomCode };
    });
  }
}

module.exports = { RoomManager, generateRoomCode };
