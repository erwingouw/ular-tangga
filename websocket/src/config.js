'use strict';

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const wsEnvPath = path.resolve(__dirname, '../.env');
const rootEnvPath = path.resolve(__dirname, '../../.env');

if (fs.existsSync(wsEnvPath)) {
  dotenv.config({ path: wsEnvPath });
}
if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, override: false });
}

function parseBool(val, fallback) {
  if (val === undefined || val === '') return fallback;
  return String(val).toLowerCase() === 'true' || String(val) === '1';
}

function parseList(val) {
  if (!val) return [];
  return String(val)
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const config = {
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'lan_board_race',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? process.env.DB_PASS ?? '',
    connectionLimit: Number(process.env.DB_POOL_LIMIT || 25),
  },
  ws: {
    host: process.env.WS_HOST || '0.0.0.0',
    port: Number(process.env.WS_PORT || 8080),
    maxPayloadBytes: Number(process.env.WS_MAX_PAYLOAD_BYTES || 16384),
    heartbeatIntervalMs: Number(process.env.HEARTBEAT_INTERVAL_MS || 15000),
    authTimeoutMs: Number(process.env.AUTH_TIMEOUT_MS || 8000),
    allowLanOrigins: parseBool(process.env.ALLOW_LAN_ORIGINS, true),
    allowedOrigins: parseList(process.env.ALLOWED_ORIGINS),
    publicHost: String(process.env.APP_PUBLIC_HOST || '').trim(),
  },
  auth: {
    sharedSecret: process.env.WS_SHARED_SECRET || '',
  },
  game: {
    boardSize: 30,
    minPlayers: 2,
    maxPlayers: 20,
    reconnectGraceMs: Number(process.env.RECONNECT_GRACE_MS || 60000),
    chatMaxLength: 500,
    chatHistoryLimit: 50,
  },
};

module.exports = config;
