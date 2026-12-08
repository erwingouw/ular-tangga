'use strict';

const crypto = require('crypto');
const config = require('../config');
const { withTransaction } = require('../database/pool');

class GameEngine {
  /**
   * @param {import('../rooms/roomManager').RoomManager} roomManager
   */
  constructor(roomManager) {
    this.roomManager = roomManager;
    this.roomManager.setTurnGraceExpiredHandler((roomCode, offlineUserId) =>
      this.handleTurnGraceExpired(roomCode, offlineUserId)
    );
  }

  /**
   * Select next active player in seat order, skipping players who exceeded offline grace.
   */
  selectNextTurnPlayer(room, currentUserId) {
    const sorted = room.players.slice().sort((a, b) => a.seatNumber - b.seatNumber);
    if (sorted.length === 0) return null;

    const currentIndex = sorted.findIndex((p) => p.userId === currentUserId);
    const startIdx = currentIndex === -1 ? 0 : currentIndex;

    // Pass 1: prefer ONLINE players or offline players still within grace period
    for (let offset = 1; offset <= sorted.length; offset += 1) {
      const candidate = sorted[(startIdx + offset) % sorted.length];
      if (candidate.connectionStatus === 'ONLINE' || !candidate.offlinePastGrace) {
        return candidate;
      }
    }

    // Pass 2: fallback to any ONLINE player
    const anyOnline = sorted.find((p) => p.connectionStatus === 'ONLINE');
    return anyOnline || null;
  }

  /**
   * Compute server-side dice value (1..6), respecting per-room admin target if configured.
   */
  computeDiceRoll(room, forcedSeat, playerSeat, previousPosition) {
    if (!Number.isInteger(forcedSeat) || forcedSeat <= 0) {
      return crypto.randomInt(1, 7);
    }

    const targetPlayer = room.players.find((p) => p.seatNumber === forcedSeat);
    if (!targetPlayer || targetPlayer.offlinePastGrace) {
      return crypto.randomInt(1, 7);
    }

    const boardSize = config.game.boardSize;
    if (playerSeat === forcedSeat) {
      const remaining = boardSize - previousPosition;
      if (remaining <= 6) {
        return Math.max(1, remaining);
      }
      return crypto.randomInt(5, 7);
    }

    const maxSafePos = boardSize - 1;
    if (previousPosition >= maxSafePos) {
      return 1;
    }
    const maxStep = Math.min(2, maxSafePos - previousPosition);
    return crypto.randomInt(1, maxStep + 1);
  }

  async startGame(user, rawRoomCode) {
    const userId = Number(user.id);
    const roomCode = String(rawRoomCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      return { ok: false, code: 'INVALID_ROOM_CODE', error: 'Kode room tidak valid.' };
    }

    return this.roomManager.withRoomLock(roomCode, async () => {
      const room = await this.roomManager.loadRoomFromDb(roomCode);
      if (!room) {
        return { ok: false, code: 'ROOM_NOT_FOUND', error: `Room ${roomCode} tidak ditemukan.` };
      }

      if (room.hostUserId !== userId) {
        return { ok: false, code: 'NOT_HOST', error: 'Hanya host yang dapat memulai permainan.' };
      }

      if (room.status !== 'WAITING') {
        return { ok: false, code: 'INVALID_STATE', error: 'Permainan sudah dimulai atau telah selesai.' };
      }

      if (room.players.length < config.game.minPlayers) {
        return {
          ok: false,
          code: 'NOT_ENOUGH_PLAYERS',
          error: `Minimal ${config.game.minPlayers} pemain untuk memulai permainan.`,
        };
      }

      const onlinePlayers = room.players.filter((p) => p.connectionStatus === 'ONLINE');
      const poolCandidates = onlinePlayers.length > 0 ? onlinePlayers : room.players;
      const firstPlayer = poolCandidates[crypto.randomInt(0, poolCandidates.length)];

      const session = await withTransaction(async (conn) => {
        const [lockedRows] = await conn.execute(
          'SELECT status FROM rooms WHERE id = ? FOR UPDATE',
          [room.id]
        );
        if (lockedRows.length === 0 || lockedRows[0].status !== 'WAITING') {
          throw new Error('ROOM_STATE_CHANGED');
        }

        await conn.execute(
          `UPDATE rooms SET status = 'PLAYING', started_at = NOW() WHERE id = ?`,
          [room.id]
        );
        await conn.execute(
          'UPDATE room_players SET position = 0 WHERE room_id = ?',
          [room.id]
        );
        const [gsRes] = await conn.execute(
          `INSERT INTO game_sessions (room_id, status, current_turn_user_id, turn_number, started_at)
           VALUES (?, 'PLAYING', ?, 1, NOW())`,
          [room.id, firstPlayer.userId]
        );
        return {
          id: Number(gsRes.insertId),
          status: 'PLAYING',
          currentTurnUserId: firstPlayer.userId,
          turnNumber: 1,
          winnerUserId: null,
          startedAt: new Date().toISOString(),
          finishedAt: null,
        };
      });

      room.status = 'PLAYING';
      room.startedAt = session.startedAt;
      room.turnGraceEndsAt = null;
      for (const p of room.players) {
        p.position = 0;
        p.offlinePastGrace = false;
      }
      room.gameSession = session;

      const serialized = this.roomManager.serializeRoom(room);
      this.roomManager.broadcastToRoom(roomCode, {
        type: 'game_started',
        roomCode,
        firstTurnUserId: firstPlayer.userId,
        firstTurnUsername: firstPlayer.username,
        room: serialized,
      });

      if (firstPlayer.connectionStatus !== 'ONLINE') {
        this.roomManager.scheduleTurnGrace(roomCode, firstPlayer.userId);
      }

      return { ok: true, room: serialized };
    });
  }

  async rollDice(user, rawRoomCode, expectedTurnNumber = null) {
    const userId = Number(user.id);
    const roomCode = String(rawRoomCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
      return { ok: false, code: 'INVALID_ROOM_CODE', error: 'Kode room tidak valid.' };
    }

    return this.roomManager.withRoomLock(roomCode, async () => {
      const room = await this.roomManager.loadRoomFromDb(roomCode);
      if (!room) {
        return { ok: false, code: 'ROOM_NOT_FOUND', error: `Room ${roomCode} tidak ditemukan.` };
      }
      if (room.status !== 'PLAYING' || !room.gameSession || room.gameSession.status !== 'PLAYING') {
        return { ok: false, code: 'GAME_NOT_PLAYING', error: 'Permainan belum dimulai atau sudah selesai.' };
      }

      const player = room.players.find((p) => p.userId === userId);
      if (!player) {
        return { ok: false, code: 'NOT_ROOM_MEMBER', error: 'Anda bukan anggota room ini.' };
      }

      if (room.gameSession.currentTurnUserId !== userId) {
        return { ok: false, code: 'NOT_YOUR_TURN', error: 'Belum giliran Anda untuk melempar dadu.' };
      }

      if (
        expectedTurnNumber !== null &&
        expectedTurnNumber !== undefined &&
        Number(expectedTurnNumber) !== room.gameSession.turnNumber
      ) {
        return { ok: false, code: 'STALE_TURN_ACTION', error: 'Aksi giliran sudah diproses.' };
      }

      const currentTurnNumber = room.gameSession.turnNumber;

      const result = await withTransaction(async (conn) => {
        const [gsRows] = await conn.execute(
          `SELECT id, status, current_turn_user_id, turn_number
           FROM game_sessions WHERE id = ? FOR UPDATE`,
          [room.gameSession.id]
        );
        if (gsRows.length === 0 || gsRows[0].status !== 'PLAYING') {
          return { err: { code: 'GAME_NOT_PLAYING', error: 'Permainan sudah berakhir.' } };
        }
        if (Number(gsRows[0].current_turn_user_id) !== userId) {
          return { err: { code: 'NOT_YOUR_TURN', error: 'Bukan giliran Anda.' } };
        }
        if (Number(gsRows[0].turn_number) !== currentTurnNumber) {
          return { err: { code: 'STALE_TURN_ACTION', error: 'Giliran ini sudah diproses.' } };
        }

        const [rpRows] = await conn.execute(
          `SELECT position, seat_number FROM room_players WHERE room_id = ? AND user_id = ? FOR UPDATE`,
          [room.id, userId]
        );
        if (rpRows.length === 0) {
          return { err: { code: 'NOT_ROOM_MEMBER', error: 'Pemain tidak ditemukan di room.' } };
        }

        const [roomMetaRows] = await conn.execute(
          'SELECT forced_winner_seat FROM rooms WHERE id = ? LIMIT 1',
          [room.id]
        );
        const forcedSeat =
          roomMetaRows.length > 0 && roomMetaRows[0].forced_winner_seat !== null
            ? Number(roomMetaRows[0].forced_winner_seat)
            : null;

        const previousPosition = Number(rpRows[0].position);
        const playerSeat = Number(rpRows[0].seat_number);
        const diceValue = this.computeDiceRoll(room, forcedSeat, playerSeat, previousPosition);
        const newPosition = Math.min(config.game.boardSize, previousPosition + diceValue);
        const isWinner = newPosition >= config.game.boardSize;

        await conn.execute(
          `UPDATE room_players SET position = ?, last_seen_at = NOW() WHERE room_id = ? AND user_id = ?`,
          [newPosition, room.id, userId]
        );

        await conn.execute(
          `INSERT INTO game_moves (game_session_id, user_id, turn_number, dice_value, previous_position, new_position)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [room.gameSession.id, userId, currentTurnNumber, diceValue, previousPosition, newPosition]
        );

        if (isWinner) {
          await conn.execute(
            `UPDATE game_sessions
             SET status = 'FINISHED', winner_user_id = ?, finished_at = NOW()
             WHERE id = ?`,
            [userId, room.gameSession.id]
          );
          await conn.execute(
            `UPDATE rooms SET status = 'FINISHED', finished_at = NOW() WHERE id = ?`,
            [room.id]
          );
          await conn.execute(
            `INSERT INTO game_history (game_session_id, winner_user_id, total_players, finished_at)
             VALUES (?, ?, ?, NOW())`,
            [room.gameSession.id, userId, room.players.length]
          );

          return {
            diceValue,
            previousPosition,
            newPosition,
            isWinner: true,
            nextTurnUserId: null,
            nextTurnUsername: null,
            nextTurnNumber: currentTurnNumber,
          };
        }

        const nextPlayer = this.selectNextTurnPlayer(room, userId) || player;
        const nextTurnNumber = currentTurnNumber + 1;

        await conn.execute(
          `UPDATE game_sessions SET current_turn_user_id = ?, turn_number = ? WHERE id = ?`,
          [nextPlayer.userId, nextTurnNumber, room.gameSession.id]
        );

        return {
          diceValue,
          previousPosition,
          newPosition,
          isWinner: false,
          nextTurnUserId: nextPlayer.userId,
          nextTurnUsername: nextPlayer.username,
          nextTurnNumber,
          nextPlayerOffline: nextPlayer.connectionStatus !== 'ONLINE',
        };
      });

      if (result.err) {
        return { ok: false, ...result.err };
      }

      // Sync in-memory state after successful DB commit
      this.roomManager.clearTurnTimer(roomCode);
      room.turnGraceEndsAt = null;
      player.position = result.newPosition;

      const moveEvent = {
        type: 'dice_rolled',
        roomCode,
        userId,
        username: player.username,
        playerColor: player.playerColor,
        diceValue: result.diceValue,
        previousPosition: result.previousPosition,
        newPosition: result.newPosition,
        turnNumber: currentTurnNumber,
        nextTurnUserId: result.nextTurnUserId,
        nextTurnUsername: result.nextTurnUsername,
        nextTurnNumber: result.nextTurnNumber,
        isWinner: result.isWinner,
      };

      if (result.isWinner) {
        const finishedAt = new Date().toISOString();
        room.status = 'FINISHED';
        room.finishedAt = finishedAt;
        room.gameSession.status = 'FINISHED';
        room.gameSession.winnerUserId = userId;
        room.gameSession.finishedAt = finishedAt;

        this.roomManager.clearHostTimer(roomCode);
        for (const p of room.players) {
          this.roomManager.userRoomMap.delete(p.userId);
        }

        this.roomManager.broadcastToRoom(roomCode, moveEvent);
        this.roomManager.broadcastToRoom(roomCode, {
          type: 'game_finished',
          roomCode,
          winnerUserId: userId,
          winnerUsername: player.username,
          winnerColor: player.playerColor,
          totalTurns: currentTurnNumber,
          finishedAt,
          room: this.roomManager.serializeRoom(room),
        });

        return { ok: true, ...moveEvent, finished: true };
      }

      room.gameSession.currentTurnUserId = result.nextTurnUserId;
      room.gameSession.turnNumber = result.nextTurnNumber;

      this.roomManager.broadcastToRoom(roomCode, moveEvent);

      if (result.nextPlayerOffline && result.nextTurnUserId !== userId) {
        this.roomManager.scheduleTurnGrace(roomCode, result.nextTurnUserId);
      }

      return { ok: true, ...moveEvent, finished: false };
    });
  }

  async handleTurnGraceExpired(roomCode, offlineUserId) {
    return this.roomManager.withRoomLock(roomCode, async () => {
      const room = await this.roomManager.loadRoomFromDb(roomCode);
      if (!room || room.status !== 'PLAYING' || !room.gameSession) return;
      if (room.gameSession.currentTurnUserId !== offlineUserId) return;

      const offlinePlayer = room.players.find((p) => p.userId === offlineUserId);
      if (offlinePlayer && offlinePlayer.connectionStatus === 'ONLINE') return;

      if (offlinePlayer) {
        offlinePlayer.offlinePastGrace = true;
      }

      const nextPlayer = this.selectNextTurnPlayer(room, offlineUserId);
      if (!nextPlayer || nextPlayer.userId === offlineUserId) {
        // No other active players online; keep paused
        room.turnGraceEndsAt = null;
        return;
      }

      const nextTurnNumber = room.gameSession.turnNumber + 1;

      await withTransaction(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT status, current_turn_user_id FROM game_sessions WHERE id = ? FOR UPDATE`,
          [room.gameSession.id]
        );
        if (rows.length === 0 || rows[0].status !== 'PLAYING') return;
        if (Number(rows[0].current_turn_user_id) !== offlineUserId) return;

        await conn.execute(
          `UPDATE game_sessions SET current_turn_user_id = ?, turn_number = ? WHERE id = ?`,
          [nextPlayer.userId, nextTurnNumber, room.gameSession.id]
        );
      });

      room.gameSession.currentTurnUserId = nextPlayer.userId;
      room.gameSession.turnNumber = nextTurnNumber;
      room.turnGraceEndsAt = null;

      this.roomManager.broadcastToRoom(roomCode, {
        type: 'turn_skipped',
        roomCode,
        skippedUserId: offlineUserId,
        skippedUsername: offlinePlayer ? offlinePlayer.username : 'Player',
        nextTurnUserId: nextPlayer.userId,
        nextTurnUsername: nextPlayer.username,
        turnNumber: nextTurnNumber,
        reason: 'Pemain tidak terhubung kembali sebelum batas waktu toleransi.',
      });

      if (nextPlayer.connectionStatus !== 'ONLINE') {
        this.roomManager.scheduleTurnGrace(roomCode, nextPlayer.userId);
      }
    });
  }
}

module.exports = { GameEngine };
