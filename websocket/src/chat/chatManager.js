'use strict';

const config = require('../config');
const { getPool } = require('../database/pool');

/**
 * Sanitize and validate chat message text.
 */
function validateChatText(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, error: 'Pesan chat harus berupa teks.' };
  }
  // Remove ASCII control characters except standard space
  const cleaned = rawText.replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) {
    return { ok: false, error: 'Pesan chat tidak boleh kosong.' };
  }
  if (cleaned.length > config.game.chatMaxLength) {
    return {
      ok: false,
      error: `Pesan maksimal ${config.game.chatMaxLength} karakter.`,
    };
  }
  return { ok: true, text: cleaned };
}

async function saveChatMessage(roomId, userId, username, rawText) {
  const checked = validateChatText(rawText);
  if (!checked.ok) {
    return checked;
  }

  const pool = getPool();
  const [result] = await pool.execute(
    'INSERT INTO chat_messages (room_id, user_id, message) VALUES (?, ?, ?)',
    [roomId, userId, checked.text]
  );

  const [rows] = await pool.execute(
    'SELECT id, room_id, user_id, message, created_at FROM chat_messages WHERE id = ? LIMIT 1',
    [result.insertId]
  );

  const row = rows[0];
  return {
    ok: true,
    message: {
      id: Number(row.id),
      roomId: Number(row.room_id),
      userId: Number(row.user_id),
      username,
      text: String(row.message),
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    },
  };
}

async function getRecentChatMessages(roomId, limit = config.game.chatHistoryLimit) {
  const pool = getPool();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const [rows] = await pool.query(
    `SELECT cm.id, cm.room_id, cm.user_id, u.username, cm.message, cm.created_at
     FROM chat_messages cm
     INNER JOIN users u ON u.id = cm.user_id
     WHERE cm.room_id = ?
     ORDER BY cm.id DESC
     LIMIT ?`,
    [roomId, safeLimit]
  );

  return rows.reverse().map((r) => ({
    id: Number(r.id),
    roomId: Number(r.room_id),
    userId: Number(r.user_id),
    username: String(r.username),
    text: String(r.message),
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }));
}

module.exports = {
  validateChatText,
  saveChatMessage,
  getRecentChatMessages,
};
