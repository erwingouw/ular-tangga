<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Dashboard Pemain', $user);
render_navbar($user, 'dashboard');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">Selamat Datang, <?= html_escape($user['username']) ?></h1>
      <p class="page-subtitle">Siap balapan dadu hingga 20 pemain melalui jaringan LAN / Wi-Fi lokal.</p>
    </div>
    <div style="display:flex; flex-wrap:wrap; gap:0.75rem;">
      <a href="<?= html_escape(url_for('pages/lobby.php')) ?>" class="btn btn-primary btn-lg">
        🎮 Play Game (Lobby)
      </a>
      <a href="<?= html_escape(url_for('pages/create-room.php')) ?>" class="btn btn-success btn-lg">
        ➕ Create Room
      </a>
    </div>
  </section>

  <div id="activeRoomBanner" class="alert alert-info" style="display:none; justify-content:space-between; align-items:center; gap:1rem; flex-wrap:wrap;">
    <div>
      <strong>Anda masih memiliki room aktif:</strong>
      <span id="activeRoomInfo"></span>
    </div>
    <a id="resumeRoomLink" href="#" class="btn btn-primary btn-sm">Lanjutkan Room</a>
  </div>

  <section class="grid-4" style="margin-bottom:1.25rem;">
    <div class="stat-card">
      <div class="stat-label">Pemain Aktif</div>
      <div class="stat-value" style="font-size:1.35rem;"><?= html_escape($user['username']) ?></div>
      <div style="margin-top:0.35rem;"><span class="badge badge-online">● Online</span></div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Pertandingan</div>
      <div class="stat-value" id="statMatches">0</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Total Kemenangan</div>
      <div class="stat-value" id="statWins" style="color:var(--accent-amber);">0</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Persentase Menang</div>
      <div class="stat-value" id="statWinRate" style="color:var(--accent-cyan);">0%</div>
    </div>
  </section>

  <section class="grid-2" style="margin-bottom:1.25rem;">
    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🚪 Room Tersedia</h2>
        <div style="display:flex; gap:0.5rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="refreshRoomsBtn">Segarkan</button>
          <a href="<?= html_escape(url_for('pages/lobby.php')) ?>" class="btn btn-ghost btn-sm">Lihat Semua</a>
        </div>
      </div>
      <div id="dashboardRoomsList" style="display:flex; flex-direction:column; gap:0.65rem;">
        <p style="color:var(--text-secondary);">Memuat daftar room...</p>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">🏆 Top Leaderboard</h2>
        <a href="<?= html_escape(url_for('pages/leaderboard.php')) ?>" class="btn btn-ghost btn-sm">Lengkap</a>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Username</th>
              <th>Menang</th>
              <th>Main</th>
              <th>Win %</th>
            </tr>
          </thead>
          <tbody id="dashboardLeaderboardBody">
            <tr><td colspan="5" style="color:var(--text-secondary);">Memuat leaderboard...</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="card">
    <div class="card-header">
      <h2 class="card-title">📜 Riwayat Pertandingan Terbaru</h2>
      <a href="<?= html_escape(url_for('pages/history.php')) ?>" class="btn btn-ghost btn-sm">Semua Riwayat</a>
    </div>
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Kode Room</th>
            <th>Nama Room</th>
            <th>Pemenang</th>
            <th>Jumlah Pemain</th>
            <th>Waktu Selesai</th>
          </tr>
        </thead>
        <tbody id="dashboardHistoryBody">
          <tr><td colspan="5" style="color:var(--text-secondary);">Memuat riwayat pertandingan...</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</main>
<?php render_footer(['assets/js/ws-client.js']); ?>
<script>
(() => {
  async function loadDashboard() {
    try {
      const [meRes, roomsRes, lbRes, histRes] = await Promise.all([
        window.LBR.apiFetch('api/auth/me.php'),
        window.LBR.apiFetch('api/room/list.php'),
        window.LBR.apiFetch('api/history/leaderboard.php?limit=6'),
        window.LBR.apiFetch('api/history/matches.php?limit=6'),
      ]);

      document.getElementById('statMatches').textContent = String(meRes.stats.total_matches);
      document.getElementById('statWins').textContent = String(meRes.stats.total_wins);
      document.getElementById('statWinRate').textContent = `${meRes.stats.win_rate}%`;

      const banner = document.getElementById('activeRoomBanner');
      if (meRes.active_room) {
        const ar = meRes.active_room;
        document.getElementById('activeRoomInfo').textContent = `${ar.room_name} (${ar.room_code}) — Status ${ar.status}`;
        const target = ar.status === 'WAITING'
          ? `pages/waiting-room.php?code=${encodeURIComponent(ar.room_code)}`
          : `pages/game.php?code=${encodeURIComponent(ar.room_code)}`;
        document.getElementById('resumeRoomLink').href = window.LBR.urlFor(target);
        banner.style.display = 'flex';
      } else {
        banner.style.display = 'none';
      }

      renderRooms(roomsRes.rooms || []);
      renderLeaderboard(lbRes.leaderboard || []);
      renderHistory(histRes.matches || []);
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  function renderRooms(rooms) {
    const wrap = document.getElementById('dashboardRoomsList');
    wrap.innerHTML = '';
    if (rooms.length === 0) {
      const p = document.createElement('p');
      p.style.color = 'var(--text-secondary)';
      p.textContent = 'Belum ada room aktif saat ini. Klik "Create Room" untuk membuat arena baru.';
      wrap.appendChild(p);
      return;
    }

    rooms.slice(0, 5).forEach((r) => {
      const item = document.createElement('div');
      item.className = 'seat-card';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.style.fontWeight = '700';
      title.textContent = `${r.room_name} `;
      const code = document.createElement('span');
      code.className = 'room-code-pill';
      code.style.fontSize = '0.75rem';
      code.textContent = r.room_code;
      title.appendChild(code);

      const meta = document.createElement('div');
      meta.style.fontSize = '0.78rem';
      meta.style.color = 'var(--text-secondary)';
      meta.textContent = `Host: ${r.host_username} • ${r.player_count}/${r.max_players} pemain`;

      info.appendChild(title);
      info.appendChild(meta);

      const action = document.createElement('a');
      action.className = r.status === 'WAITING' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
      action.textContent = r.status === 'WAITING' ? 'Gabung' : 'Playing';
      action.href = window.LBR.urlFor(
        r.status === 'WAITING'
          ? `pages/waiting-room.php?code=${encodeURIComponent(r.room_code)}`
          : `pages/game.php?code=${encodeURIComponent(r.room_code)}`
      );

      item.appendChild(info);
      item.appendChild(action);
      wrap.appendChild(item);
    });
  }

  function renderLeaderboard(rows) {
    const tbody = document.getElementById('dashboardLeaderboardBody');
    tbody.innerHTML = '';
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.style.color = 'var(--text-secondary)';
      td.textContent = 'Belum ada pertandingan selesai.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    rows.forEach((row) => {
      const tr = document.createElement('tr');
      [
        `#${row.rank}`,
        row.username,
        String(row.total_wins),
        String(row.total_matches),
        `${row.win_rate}%`,
      ].forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function renderHistory(matches) {
    const tbody = document.getElementById('dashboardHistoryBody');
    tbody.innerHTML = '';
    if (matches.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.style.color = 'var(--text-secondary)';
      td.textContent = 'Belum ada riwayat pertandingan.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    matches.forEach((m) => {
      const tr = document.createElement('tr');
      [
        m.room_code,
        m.room_name,
        `🏆 ${m.winner_username}`,
        `${m.total_players} pemain`,
        window.LBR.formatDateTime(m.finished_at),
      ].forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  document.getElementById('refreshRoomsBtn').addEventListener('click', loadDashboard);
  window.LBRSocket.connect().catch(() => {});
  loadDashboard();
})();
</script>
