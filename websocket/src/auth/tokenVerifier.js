'use strict';

const crypto = require('crypto');

function base64urlEncode(buffer) {
  return Buffer.from(buffer)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64urlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

/**
 * Sign a WebSocket auth token (used by tests/helpers; in production PHP issues tokens).
 */
function signWsToken(payloadObj, secret) {
  const payloadB64 = base64urlEncode(JSON.stringify(payloadObj));
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  return `${payloadB64}.${base64urlEncode(sig)}`;
}

/**
 * Verify HMAC-SHA256 signed token issued by PHP api/auth/ws-token.php.
 * Returns { valid: true, user: { id, username }, payload } or { valid: false, error }.
 */
function verifyWsToken(token, secret) {
  if (!secret || typeof secret !== 'string') {
    return { valid: false, error: 'Server token secret is not configured.' };
  }
  if (typeof token !== 'string' || token.length < 20 || token.length > 2048) {
    return { valid: false, error: 'Token tidak valid.' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, error: 'Format token tidak valid.' };
  }

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) {
    return { valid: false, error: 'Token tidak lengkap.' };
  }

  let providedSig;
  try {
    providedSig = base64urlDecode(sigB64);
  } catch {
    return { valid: false, error: 'Signature token rusak.' };
  }

  const expectedSig = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
    return { valid: false, error: 'Tanda tangan token tidak valid.' };
  }

  let payload;
  try {
    payload = JSON.parse(base64urlDecode(payloadB64).toString('utf8'));
  } catch {
    return { valid: false, error: 'Payload token tidak dapat dibaca.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { valid: false, error: 'Token WebSocket sudah kedaluwarsa. Muat ulang halaman.' };
  }

  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    return { valid: false, error: 'Identitas pengguna pada token tidak valid.' };
  }

  const username = String(payload.username || '');
  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
    return { valid: false, error: 'Username pada token tidak valid.' };
  }

  return {
    valid: true,
    user: { id: userId, username },
    payload,
  };
}

function isPrivateLanHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local')) {
    return true;
  }
  // 10.0.0.0/8
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  // 192.168.0.0/16
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  // 172.16.0.0/12
  const m = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Validate WebSocket Origin header.
 * Allows local LAN origins (when allowLanOrigins=true) and explicitly listed origins.
 */
function isOriginAllowed(origin, wsConfig) {
  if (!origin) {
    // Non-browser clients (e.g. Node.js automated test runner) do not send Origin.
    return true;
  }

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const normalized = `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, '');
  const baseOrigin = `${parsed.protocol}//${parsed.hostname}`.replace(/\/+$/, '');

  if (
    wsConfig.publicHost &&
    (parsed.hostname.toLowerCase() === wsConfig.publicHost.toLowerCase())
  ) {
    return true;
  }

  if (
    Array.isArray(wsConfig.allowedOrigins) &&
    wsConfig.allowedOrigins.some((allowed) => allowed === normalized || allowed === baseOrigin)
  ) {
    return true;
  }

  if (wsConfig.allowLanOrigins && isPrivateLanHostname(parsed.hostname)) {
    return true;
  }

  return false;
}

module.exports = {
  signWsToken,
  verifyWsToken,
  isOriginAllowed,
  isPrivateLanHostname,
};
