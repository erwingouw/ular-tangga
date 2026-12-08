<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/config.php';
require_once __DIR__ . '/_layout.php';

$user = require_auth_page();
render_head('Leaderboard Pemain', $user);
render_navbar($user, 'leaderboard');
?>
<main class="page-container">
  <section class="page-header">
    <div>
      <h1 class="page-title">🏆 Leaderboard Global LAN</h1>
      <p class="page-subtitle">Peringkat resmi berdasarkan jumlah kemenangan dan persentase menang dari database MySQL.</p>
    </div>
    <button type="button" class="btn btn-secondary" id="refreshLbBtn">↻ Segarkan</button>
  </section>

  <section class="card">
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Peringkat</th>
            <th>Username</th>
            <th>Jumlah Pertandingan</th>
            <th>Jumlah Kemenangan</th>
            <th>Persentase Kemenangan</th>
          </tr>
        </thead>
        <tbody id="leaderboardTableBody">
          <tr><td colspan="5" style="color:var(--text-secondary);">Memuat data leaderboard...</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</main>
<?php render_footer(); ?>
<script>
(() => {
  const tbody = document.getElementById('leaderboardTableBody');
  const myUserId = Number(window.LBR.config.user?.id || 0);

  async function loadLeaderboard() {
    try {
      const res = await window.LBR.apiFetch('api/history/leaderboard.php?limit=100');
      const rows = res.leaderboard || [];
      tbody.innerHTML = '';

      if (rows.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.color = 'var(--text-secondary)';
        td.textContent = 'Belum ada pertandingan yang selesai.';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      rows.forEach((r) => {
        const tr = document.createElement('tr');
        if (r.user_id === myUserId) {
          tr.style.background = 'rgba(34, 211, 238, 0.08)';
        }

        const medal = r.rank === 1 ? '🥇 #1' : r.rank === 2 ? '🥈 #2' : r.rank === 3 ? '🥉 #3' : `#${r.rank}`;
        const cells = [
          medal,
          r.username + (r.user_id === myUserId ? ' (Anda)' : ''),
          String(r.total_matches),
          String(r.total_wins),
          `${r.win_rate}%`,
        ];
        cells.forEach((val, idx) => {
          const td = document.createElement('td');
          if (idx === 0 || idx === 3) td.style.fontWeight = '800';
          td.textContent = val;
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
    } catch (err) {
      window.LBR.showToast(err.message, 'error');
    }
  }

  document.getElementById('refreshLbBtn').addEventListener('click', loadLeaderboard);
  loadLeaderboard();
})();
</script>
