<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Lobby Multiplayer', $user);
render_navbar($user, 'lobby');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">Lobby Multiplayer</h1>
      <p class="page-subtitle">Gabung dengan kode room 6 karakter atau pilih room yang sedang menunggu pemain.</p>
    </div>
    <div style="display:flex; gap:0.65rem; flex-wrap:wrap;">
      <button type="button" class="btn btn-secondary" id="refreshLobbyBtn">↻ Refresh</button>
      <a href="<?= html_escape(url_for('pages/create-room.php')) ?>" class="btn btn-success">➕ Buat Room Baru</a>
    </div>
  </section>

  <section class="card" style="margin-bottom:1.25rem;">
    <div class="card-header">
      <h2 class="card-title">🔑 Gabung Menggunakan Kode Room</h2>
    </div>
    <form id="joinByCodeForm" style="display:flex; flex-wrap:wrap; gap:0.75rem; align-items:flex-end;">
      <div style="flex:1; min-width:220px;">
        <label class="form-label" for="roomCodeInput">Kode Room (6 Karakter)</label>
        <input class="form-control" id="roomCodeInput" type="text" maxlength="6"
               placeholder="Contoh: A7K9P2" style="text-transform:uppercase; letter-spacing:0.15em; font-weight:800;">
      </div>
      <button type="submit" class="btn btn-primary" id="joinCodeBtn">Gabung ke Room</button>
    </form>
  </section>

  <section class="card">
    <div class="card-header">
      <h2 class="card-title">🏟️ Daftar Room Aktif</h2>
      <span id="roomTotalBadge" class="badge badge-waiting">0 Room</span>
    </div>
    <div id="lobbyRoomsGrid" class="room-grid">
      <p style="color:var(--text-secondary);">Memuat daftar room...</p>
    </div>
  </section>
</main>
<?php render_footer(['assets/js/ws-client.js']); ?>
<script>
(() => {
  const grid = document.getElementById('lobbyRoomsGrid');
  const countBadge = document.getElementById('roomTotalBadge');
  const myUserId = Number(window.LBR.config.user?.id || 0);

  async function loadRooms() {
    try {
      const res = await window.LBR.apiFetch('api/room/list.php');
      const rooms = res.rooms || [];
      const activeCode = res.my_active_room?.room_code || null;
      countBadge.textContent = `${rooms.length} Room`;
      renderRoomCards(rooms, activeCode);
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  function renderRoomCards(rooms, myActiveCode) {
    grid.innerHTML = '';
    if (rooms.length === 0) {
      const empty = document.createElement('p');
      empty.style.color = 'var(--text-secondary)';
      empty.textContent = 'Belum ada room tersedia. Buat room pertama Anda sekarang!';
      grid.appendChild(empty);
      return;
    }

    rooms.forEach((r) => {
      const card = document.createElement('article');
      card.className = 'room-card';

      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.alignItems = 'center';
      top.style.gap = '0.5rem';

      const code = document.createElement('span');
      code.className = 'room-code-pill';
      code.textContent = r.room_code;

      const status = document.createElement('span');
      status.className = `badge ${r.status === 'WAITING' ? 'badge-waiting' : 'badge-playing'}`;
      status.textContent = r.status;

      top.appendChild(code);
      top.appendChild(status);

      const mid = document.createElement('div');
      const title = document.createElement('h3');
      title.style.margin = '0 0 0.35rem';
      title.style.fontSize = '1.05rem';
      title.textContent = r.room_name;

      const meta = document.createElement('div');
      meta.style.fontSize = '0.84rem';
      meta.style.color = 'var(--text-secondary)';
      meta.textContent = `Host: ${r.host_username} • Pemain: ${r.player_count}/${r.max_players} (${r.online_count} online)`;

      mid.appendChild(title);
      mid.appendChild(meta);

      const btn = document.createElement('button');
      btn.type = 'button';
      const isMyRoom = myActiveCode === r.room_code;
      const isFull = r.player_count >= r.max_players;

      if (isMyRoom) {
        btn.className = 'btn btn-amber';
        btn.textContent = 'Lanjutkan Room';
        btn.addEventListener('click', () => navigateToRoom(r.room_code, r.status));
      } else if (r.status === 'WAITING' && !isFull) {
        btn.className = 'btn btn-primary';
        btn.textContent = 'Gabung Room';
        btn.addEventListener('click', () => joinRoom(r.room_code, btn));
      } else if (r.status === 'PLAYING') {
        btn.className = 'btn btn-secondary';
        btn.disabled = true;
        btn.textContent = 'Sedang Bermain';
      } else {
        btn.className = 'btn btn-secondary';
        btn.disabled = true;
        btn.textContent = 'Room Penuh';
      }

      card.appendChild(top);
      card.appendChild(mid);
      card.appendChild(btn);
      grid.appendChild(card);
    });
  }

  function navigateToRoom(roomCode, status) {
    const path = status === 'WAITING'
      ? `pages/waiting-room.php?code=${encodeURIComponent(roomCode)}`
      : `pages/game.php?code=${encodeURIComponent(roomCode)}`;
    window.location.href = window.LBR.urlFor(path);
  }

  async function joinRoom(roomCode, btnEl = null) {
    const clean = String(roomCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(clean)) {
      window.LBR.showToast('Kode room harus 6 huruf/angka.', 'error');
      return;
    }
    if (btnEl) btnEl.disabled = true;
    try {
      const res = await window.LBRSocket.request('join_room', { roomCode: clean });
      navigateToRoom(res.room.roomCode, res.room.status);
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
      if (btnEl) btnEl.disabled = false;
    }
  }

  document.getElementById('joinByCodeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = document.getElementById('roomCodeInput').value;
    joinRoom(code, document.getElementById('joinCodeBtn'));
  });

  document.getElementById('refreshLobbyBtn').addEventListener('click', loadRooms);

  window.LBRSocket.connect().catch((err) => window.LBR.showToast(err.message, 'error'));
  loadRooms();
})();
</script>
