'use strict';

window.LBR = (() => {
  const cfg = window.LBR_CONFIG || { baseUrl: '', wsPort: 8080, csrfToken: '', user: null };

  function urlFor(path) {
    const clean = String(path || '').replace(/^\/+/, '');
    return (cfg.baseUrl || '') + '/' + clean;
  }

  function showToast(message, type = 'info', durationMs = 4200) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = String(message || '');
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, durationMs);
  }

  async function apiFetch(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      headers['X-CSRF-Token'] = cfg.csrfToken || document.querySelector('meta[name="csrf-token"]')?.content || '';
    }

    const res = await fetch(urlFor(path), {
      ...options,
      method,
      headers,
      credentials: 'same-origin',
    });

    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error('Respons server tidak valid.');
    }

    if (data && data.csrf_token) {
      cfg.csrfToken = data.csrf_token;
      const meta = document.querySelector('meta[name="csrf-token"]');
      if (meta) meta.content = data.csrf_token;
    }

    if (!res.ok || !data.ok) {
      const err = new Error(data?.error || `Request gagal (${res.status}).`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function setGlobalWsStatus(state, text) {
    const pill = document.getElementById('globalWsStatus');
    if (!pill) return;
    const dot = pill.querySelector('.dot');
    const label = pill.querySelector('.ws-pill-text');
    if (dot) {
      dot.className = 'dot ' + (
        state === 'connected' ? 'dot-online' :
        state === 'reconnecting' || state === 'connecting' ? 'dot-warn' :
        state === 'offline' ? 'dot-offline' : 'dot-muted'
      );
    }
    if (label) {
      label.textContent = text;
    }
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr.includes('T') || isoStr.endsWith('Z') ? isoStr : isoStr.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatTimeOnly(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr.includes('T') || isoStr.endsWith('Z') ? isoStr : isoStr.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }

  function initChrome() {
    const toggleBtn = document.getElementById('navToggleBtn');
    const navMenu = document.getElementById('topNavMenu');
    if (toggleBtn && navMenu) {
      toggleBtn.addEventListener('click', () => {
        navMenu.classList.toggle('open');
      });
    }

    const soundBtn = document.getElementById('soundToggleBtn');
    if (soundBtn && window.LBRSound) {
      const updateSoundIcon = () => {
        soundBtn.textContent = window.LBRSound.isMuted() ? '🔇' : '🔊';
      };
      updateSoundIcon();
      soundBtn.addEventListener('click', () => {
        window.LBRSound.toggleMute();
        updateSoundIcon();
      });
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        logoutBtn.disabled = true;
        try {
          const res = await apiFetch('api/auth/logout.php', { method: 'POST', body: '{}' });
          window.location.href = res.redirect || urlFor('pages/login.php');
        } catch (err) {
          showToast(err.message, 'error');
          logoutBtn.disabled = false;
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', initChrome);

  return {
    config: cfg,
    urlFor,
    apiFetch,
    showToast,
    setGlobalWsStatus,
    formatDateTime,
    formatTimeOnly,
  };
})();
