'use strict';

/**
 * Resilient WebSocket client for LAN Board Race.
 * - Dynamically resolves ws:// or wss:// using window.location.hostname
 * - Fetches HMAC token from PHP api/auth/ws-token.php
 * - Authenticates via first WS message (never in URL)
 * - Auto-reconnects with exponential backoff
 */
class LBRWebSocketClient {
  constructor() {
    this.ws = null;
    this.authenticated = false;
    this.manuallyClosed = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pendingRequests = new Map();
    this.listeners = new Map();
    this.seq = 1;
    this.connectPromise = null;
  }

  on(eventType, handler) {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType).add(handler);
    return () => this.listeners.get(eventType)?.delete(handler);
  }

  emit(eventType, payload) {
    const handlers = this.listeners.get(eventType);
    if (handlers) {
      for (const fn of handlers) {
        try {
          fn(payload);
        } catch (err) {
          console.error('WS listener error:', err);
        }
      }
    }
  }

  buildWsUrl(wsPort) {
    const cfg = window.LBR?.config || {};
    if (cfg.wsPublicUrl) {
      return cfg.wsPublicUrl;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = cfg.publicHost || window.location.hostname || 'localhost';
    return `${proto}//${host}:${wsPort}`;
  }

  async connect() {
    if (this.authenticated && this.ws && this.ws.readyState === WebSocket.OPEN) {
      return true;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.manuallyClosed = false;
    this.connectPromise = this._doConnect().finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
  }

  async _doConnect() {
    window.LBR.setGlobalWsStatus('connecting', 'Menghubungkan...');
    this.emit('status', { state: 'connecting' });

    const tokenRes = await window.LBR.apiFetch('api/auth/ws-token.php');
    if (tokenRes.ws_online === false) {
      window.LBR.setGlobalWsStatus('reconnecting', 'Server WS Off');
      this.emit('status', { state: 'reconnecting' });
      this.scheduleReconnect();
      throw new Error('Server WebSocket (port 8080) belum aktif. Jalankan start-server.bat di komputer server.');
    }
    const wsUrl = this.buildWsUrl(tokenRes.ws_port || window.LBR.config.wsPort || 8080);

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error('Koneksi WebSocket timeout. Pastikan server Node.js berjalan di port 8080.'));
        }
      }, 8000);

      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({
          type: 'auth',
          token: tokenRes.token,
          requestId: 'auth_init',
        }));
      });

      ws.addEventListener('message', (event) => {
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        if (data.type === 'auth_ok') {
          clearTimeout(timeout);
          this.authenticated = true;
          this.reconnectAttempts = 0;
          window.LBR.setGlobalWsStatus('connected', 'Terhubung');
          this.emit('status', { state: 'connected' });
          this.emit('auth_ok', data);
          if (!settled) {
            settled = true;
            resolve(data);
          }
          return;
        }

        if (!this.authenticated && data.type === 'error') {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            reject(new Error(data.error || 'Autentikasi WebSocket gagal.'));
          }
          return;
        }

        if (data.requestId && this.pendingRequests.has(data.requestId)) {
          const pending = this.pendingRequests.get(data.requestId);
          this.pendingRequests.delete(data.requestId);
          clearTimeout(pending.timer);
          if (data.type === 'error') {
            const err = new Error(data.error || 'Permintaan ditolak server.');
            err.code = data.code;
            err.data = data;
            pending.reject(err);
          } else {
            pending.resolve(data);
          }
        }

        this.emit(data.type, data);
        this.emit('*', data);
      });

      ws.addEventListener('close', () => {
        clearTimeout(timeout);
        const wasAuth = this.authenticated;
        this.authenticated = false;
        this.rejectAllPending('Koneksi WebSocket terputus.');

        if (!settled) {
          settled = true;
          reject(new Error('Gagal terhubung ke server WebSocket. Pastikan start-server.bat sedang aktif.'));
        }

        if (!this.manuallyClosed) {
          window.LBR.setGlobalWsStatus('reconnecting', 'Menghubungkan ulang...');
          this.emit('status', { state: 'reconnecting', wasAuthenticated: wasAuth });
          this.scheduleReconnect();
        } else {
          window.LBR.setGlobalWsStatus('offline', 'Terputus');
          this.emit('status', { state: 'offline' });
        }
      });

      ws.addEventListener('error', () => {
        // Close event handles reconnect
      });
    });
  }

  rejectAllPending(reason) {
    for (const [, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pendingRequests.clear();
  }

  scheduleReconnect() {
    if (this.reconnectTimer || this.manuallyClosed) return;
    const attempt = this.reconnectAttempts;
    this.reconnectAttempts += 1;
    const baseDelay = Math.min(15000, 1000 * Math.pow(2, attempt));
    const jitter = Math.floor(Math.random() * 400);
    const delay = baseDelay + jitter;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => {
        // close listener will schedule next attempt
      });
    }, delay);
  }

  async request(type, payload = {}, timeoutMs = 10000) {
    if (!this.authenticated || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      await this.connect();
    }
    const requestId = `req_${Date.now()}_${this.seq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error('Waktu tunggu respons server habis.'));
      }, timeoutMs);

      this.pendingRequests.set(requestId, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ type, ...payload, requestId }));
    });
  }

  close() {
    this.manuallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

window.LBRSocket = new LBRWebSocketClient();
